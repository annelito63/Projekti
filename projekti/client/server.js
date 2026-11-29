const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const QRCode = require("qrcode");

const root = __dirname;
const apiOrigin = process.env.API_ORIGIN || "https://lippupalvelu-uons.onrender.com";
const port = Number(process.env.PORT) || 4173;
const host = process.env.PORT ? "0.0.0.0" : "127.0.0.1";
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};

function replyError(response, status, message) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify({ message }));
}

async function proxyApi(request, response) {
  const target = new URL(request.url.slice(4), `${apiOrigin}/`);
  if (target.origin !== new URL(apiOrigin).origin) {
    replyError(response, 400, "Virheellinen API-polku.");
    return;
  }
  const headers = {};
  for (const name of ["accept", "authorization", "content-type"]) {
    if (request.headers[name]) headers[name] = request.headers[name];
  }

  const options = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    options.body = Buffer.concat(chunks);
  }

  try {
    const upstream = await fetch(target, {
      ...options,
      signal: AbortSignal.timeout(60000)
    });
    const responseHeaders = {};
    for (const name of ["content-type", "cache-control"]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders[name] = value;
    }
    response.writeHead(upstream.status, responseHeaders);
    response.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("API proxy request failed:", error.message);
    replyError(response, 502, "API-palveluun ei saatu yhteyttä.");
  }
}

async function serveQr(request, response, url) {
  const value = url.searchParams.get("value");
  if (!value || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    replyError(response, 400, "Virheellinen lipun koodi.");
    return;
  }

  try {
    const image = await QRCode.toBuffer(value, {
      errorCorrectionLevel: "M",
      margin: 2,
      type: "png",
      width: 256
    });
    response.writeHead(200, {
      "Cache-Control": "private, no-store",
      "Content-Type": "image/png"
    });
    response.end(image);
  } catch (error) {
    console.error("QR code generation failed:", error.message);
    replyError(response, 500, "QR-koodin luominen epäonnistui.");
  }
}

http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  const pathname = url.pathname;
  if (pathname === "/qr") {
    if (request.method !== "GET") {
      replyError(response, 405, "Metodia ei tueta.");
      return;
    }
    serveQr(request, response, url);
    return;
  }

  if (pathname.startsWith("/api/")) {
    proxyApi(request, response);
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    replyError(response, 405, "Metodia ei tueta.");
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    replyError(response, 400, "Virheellinen polku.");
    return;
  }

  const requestedFile = decodedPath === "/" ? "index.html" : decodedPath.slice(1);
  const file = path.resolve(root, requestedFile);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
    replyError(response, 403, "Pääsy estetty.");
    return;
  }

  fs.readFile(file, (error, content) => {
    if (error) {
      replyError(response, error.code === "ENOENT" ? 404 : 500, "Tiedostoa ei voitu lukea.");
      return;
    }
    response.writeHead(200, {
      "Content-Type": contentTypes[path.extname(file)] || "application/octet-stream"
    });
    response.end(request.method === "HEAD" ? undefined : content);
  });
}).listen(port, host, () => {
  console.log(`Lippupalvelu client: http://${host}:${port}`);
});
