const API = "/api";
const state = {
  events: [],
  event: null,
  ticketTypes: [],
  quantities: {},
  credentials: null,
  role: null,
  authMode: "login",
  tickets: []
};

const CHECKER_ROLES = ["OVELLA_TARKASTAVA_HENKILO", "YLLAPITAJA"];

const $ = (selector) => document.querySelector(selector);
const eventList = $("#event-list");
const eventSearch = $("#event-search");
const eventsStatus = $("#events-status");
const ticketTypes = $("#ticket-types");
const orderEmpty = $("#order-empty");
const orderTotal = $("#order-total");
const checkoutButton = $("#checkout-button");
const purchaseStatus = $("#purchase-status");
const ticketList = $("#ticket-list");
const ticketsStatus = $("#tickets-status");

function price(value) {
  return new Intl.NumberFormat("fi-FI", { style: "currency", currency: "EUR" })
    .format(Number(value) || 0);
}

function date(value) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value || ""
    : new Intl.DateTimeFormat("fi-FI", { dateStyle: "medium", timeStyle: "short" }).format(parsed);
}

function eventId(event) {
  return event.tapahtumaid ?? event.tapahtumaId ?? event.id;
}

function typeId(type) {
  return type.lipputyyppiId ?? type.lipputyyppi_id ?? type.id;
}

async function request(path, options = {}) {
  const headers = { Accept: "application/json" };
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.auth && state.credentials) {
    const bytes = new TextEncoder().encode(`${state.credentials.email}:${state.credentials.password}`);
    headers.Authorization = `Basic ${btoa(String.fromCharCode(...bytes))}`;
  }

  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    });
  } catch {
    throw new Error("Palveluun ei saatu yhteyttä. Yritä uudelleen.");
  }

  if (!response.ok) {
    const body = await response.text();
    let detail = body;
    try {
      const error = JSON.parse(body);
      detail = error.message || error.detail || error.virhe || body;
    } catch {
      detail = body;
    }
    if (response.status === 401) throw new Error("Sähköposti tai salasana on väärä.");
    if (response.status === 409) {
      throw new Error(path === "/auth/register"
        ? "Sähköpostiosoite on jo käytössä. Kirjaudu sisään."
        : detail || "Tapahtuman lippukapasiteetti ei riitä tilaukseen.");
    }
    if (response.status === 503) throw new Error("Palvelu ei vastaa juuri nyt. Yritä uudelleen.");
    if (response.status === 404) {
      throw new Error(options.notFound || "Tietoa ei löytynyt. Päivitä sivu ja yritä uudelleen.");
    }
    if (response.status >= 500 && path.endsWith("/lipputyypit")) {
      throw new Error("Lipputyyppien haku epäonnistui palvelimella. Päivitä backend-palvelu.");
    }
    throw new Error(detail || `Pyyntö epäonnistui (HTTP ${response.status}).`);
  }

  if (response.status === 204) return null;
  return response.json();
}

function showEventError(message) {
  eventsStatus.textContent = message;
  eventsStatus.classList.add("is-error");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = "Yritä uudelleen";
  retry.addEventListener("click", loadEvents);
  eventsStatus.append(" ", retry);
}

function renderEvents() {
  eventList.replaceChildren();
  const search = eventSearch.value.trim().toLocaleLowerCase("fi");
  const events = state.events.filter((event) =>
    [event.nimi, event.tyyppi, event.kaupunki, event.paikka]
      .some((value) => String(value || "").toLocaleLowerCase("fi").includes(search))
  );
  $("#event-count").textContent = `${events.length} tapahtumaa`;

  if (!events.length) {
    const empty = document.createElement("p");
    empty.className = "event-empty";
    empty.textContent = state.events.length ? "Tapahtumia ei löytynyt." : "Ei tapahtumia.";
    eventList.append(empty);
    return;
  }

  for (const event of events) {
    const card = document.createElement("article");
    card.className = "event-card";
    if (state.event && String(eventId(event)) === String(eventId(state.event))) {
      card.classList.add("is-selected");
    }

    const title = document.createElement("h3");
    title.textContent = event.nimi || "Tapahtuma";
    const details = document.createElement("p");
    details.textContent = [event.tyyppi, event.kaupunki, event.paikka, date(event.aika)]
      .filter(Boolean)
      .join(" · ");
    const choose = document.createElement("button");
    choose.type = "button";
    choose.textContent = "Valitse";
    choose.addEventListener("click", () => selectEvent(event));
    card.append(title, details, choose);
    eventList.append(card);
  }
}

async function loadEvents() {
  eventsStatus.classList.remove("is-error");
  eventsStatus.textContent = "Haetaan tapahtumia…";
  try {
    const events = await request("/tapahtumat");
    if (!Array.isArray(events)) throw new Error("Tapahtumia ei voitu näyttää.");
    state.events = events;
    eventsStatus.textContent = "";
    renderEvents();
  } catch (error) {
    eventList.replaceChildren();
    $("#event-count").textContent = "";
    showEventError(error.message);
  }
}

function renderEvent() {
  const selected = $("#selected-event");
  selected.replaceChildren();
  $("#ticket-type-form").hidden = state.role !== "YLLAPITAJA" || !state.event;
  if (!state.event) {
    selected.textContent = "Valitse tapahtuma.";
    return;
  }
  const name = document.createElement("strong");
  name.textContent = state.event.nimi || "Tapahtuma";
  const details = document.createElement("div");
  const detail = document.createElement("span");
  detail.textContent = [state.event.kaupunki, date(state.event.aika)].filter(Boolean).join(" · ");
  details.append(detail);
  selected.append(name, details);
}

async function selectEvent(event) {
  state.event = event;
  state.ticketTypes = [];
  state.quantities = {};
  purchaseStatus.textContent = "";
  purchaseStatus.classList.remove("is-error");
  renderEvents();
  renderEvent();
  ticketTypes.replaceChildren();
  orderEmpty.hidden = false;
  orderEmpty.querySelector("p").textContent = "Haetaan lippuja…";
  updateTotal();

  try {
    const types = await request(`/tapahtumat/${encodeURIComponent(eventId(event))}/lipputyypit`);
    if (!Array.isArray(types)) throw new Error("Lipputyyppejä ei voitu näyttää.");
    if (String(eventId(state.event)) !== String(eventId(event))) return;
    state.ticketTypes = types.filter((type) => typeId(type) != null);
    for (const type of state.ticketTypes) state.quantities[typeId(type)] = 0;
    renderTicketTypes();
  } catch (error) {
    if (String(eventId(state.event)) !== String(eventId(event))) return;
    orderEmpty.hidden = false;
    orderEmpty.querySelector("p").textContent = error.message;
  }
}

function renderTicketTypes() {
  ticketTypes.replaceChildren();
  orderEmpty.hidden = state.ticketTypes.length > 0;
  if (!state.ticketTypes.length) {
    orderEmpty.querySelector("p").textContent = "Tapahtumalle ei ole lippuja.";
  }

  for (const type of state.ticketTypes) {
    const id = typeId(type);
    const row = document.createElement("div");
    row.className = "ticket-type-row";
    const details = document.createElement("div");
    const name = document.createElement("p");
    name.className = "ticket-type-name";
    name.textContent = type.nimi || "Lippu";
    const description = document.createElement("p");
    description.className = "ticket-type-description";
    description.textContent = type.kuvaus || "";
    details.append(name, description);

    const controls = document.createElement("div");
    controls.className = "quantity-controls";
    const minus = document.createElement("button");
    minus.type = "button";
    minus.textContent = "−";
    minus.disabled = state.quantities[id] === 0;
    minus.setAttribute("aria-label", `Vähennä ${type.nimi || "lippua"}`);
    minus.addEventListener("click", () => changeQuantity(id, -1));
    const amount = document.createElement("span");
    amount.textContent = state.quantities[id];
    const plus = document.createElement("button");
    plus.type = "button";
    plus.textContent = "+";
    plus.setAttribute("aria-label", `Lisää ${type.nimi || "lippu"}`);
    plus.addEventListener("click", () => changeQuantity(id, 1));
    controls.append(minus, amount, plus);

    const purchase = document.createElement("div");
    purchase.className = "ticket-type-price";
    purchase.append(document.createTextNode(price(type.hinta)), controls);
    row.append(details, purchase);
    ticketTypes.append(row);
  }
  updateTotal();
}

function changeQuantity(id, change) {
  state.quantities[id] = Math.max(0, state.quantities[id] + change);
  renderTicketTypes();
}

function selectedLines() {
  return state.ticketTypes
    .map((type) => ({ lipputyyppiId: typeId(type), maara: state.quantities[typeId(type)] }))
    .filter((line) => line.maara > 0);
}

function updateTotal() {
  const total = state.ticketTypes.reduce((sum, type) =>
    sum + Number(type.hinta || 0) * (state.quantities[typeId(type)] || 0), 0);
  orderTotal.textContent = price(total);
  checkoutButton.disabled = total <= 0;
}

function setAuthMode(mode) {
  state.authMode = mode;
  const registering = mode === "register";
  $("#name-field").hidden = !registering;
  $("#auth-name").required = registering;
  $("#auth-password").autocomplete = registering ? "new-password" : "current-password";
  $("#auth-title").textContent = registering ? "Luo tili" : "Kirjaudu";
  $("#auth-submit").textContent = registering ? "Luo tili" : "Kirjaudu sisään";
  $("#login-tab").classList.toggle("is-active", !registering);
  $("#register-tab").classList.toggle("is-active", registering);
  $("#auth-error").textContent = "";
}

async function authenticate(email, password) {
  const previous = state.credentials;
  state.credentials = { email, password };
  try {
    const user = await request("/auth/me", { auth: true });
    if (!["VERKKOKAUPAN_ASIAKAS", "YLLAPITAJA", "OVELLA_TARKASTAVA_HENKILO"].includes(user.rooli)) {
      throw new Error("Kirjaudu asiakastilillä, ylläpitäjänä tai tarkastajana.");
    }
    state.role = user.rooli;
    $("#admin-panel").hidden = state.role !== "YLLAPITAJA";
    checkoutButton.hidden = state.role !== "VERKKOKAUPAN_ASIAKAS";
    $("#tickets-button").hidden = state.role !== "VERKKOKAUPAN_ASIAKAS";
    $("#report-button").hidden = state.role !== "YLLAPITAJA";
    $("#check-button").hidden = !CHECKER_ROLES.includes(state.role);
    $("#account-button").textContent = state.role === "YLLAPITAJA" ? "Kirjaudu ulos (ylläpito)" : "Kirjaudu ulos";
    renderEvent();
  } catch (error) {
    state.credentials = previous;
    throw error;
  }
}

async function submitAuth(event) {
  event.preventDefault();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const button = $("#auth-submit");
  const errorMessage = $("#auth-error");
  button.disabled = true;
  errorMessage.textContent = "";
  try {
    if (state.authMode === "register") {
      await request("/auth/register", {
        method: "POST",
        body: { nimi: $("#auth-name").value.trim(), sahkoposti: email, salasana: password }
      });
    }
    await authenticate(email, password);
    $("#auth-dialog").close();
    $("#auth-form").reset();
  } catch (error) {
    errorMessage.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = state.authMode === "register" ? "Luo tili" : "Kirjaudu sisään";
  }
}

async function checkout() {
  if (!state.credentials || state.role !== "VERKKOKAUPAN_ASIAKAS") {
    $("#auth-dialog").showModal();
    return;
  }
  const lines = selectedLines();
  if (!state.event || !lines.length) return;

  checkoutButton.disabled = true;
  purchaseStatus.classList.remove("is-error");
  purchaseStatus.textContent = "Tallennetaan tilausta…";
  try {
    const sale = await request("/myynnit", {
      method: "POST",
      auth: true,
      body: { tapahtumaId: eventId(state.event), rivit: lines }
    });
    const total = sale?.kokonaissumma ?? lines.reduce((sum, line) => {
      const type = state.ticketTypes.find((item) => typeId(item) === line.lipputyyppiId);
      return sum + Number(type.hinta) * line.maara;
    }, 0);
    const codes = (sale?.liput || []).map((ticket) => ticket.koodi).filter(Boolean);
    $("#success-message").textContent = `${state.event.nimi}: ${price(total)}. Liput: ${codes.join(", ") || "ei palautettuja lippukoodeja"}. Maksua ei käsitelty.`;
    $("#success-dialog").showModal();
    if (Array.isArray(sale?.liput)) {
      state.tickets.push(...sale.liput.map((ticket) => ({ ...ticket, tapahtuma: sale.tapahtuma || state.event })));
    }
    for (const id of Object.keys(state.quantities)) state.quantities[id] = 0;
    renderTicketTypes();
    purchaseStatus.textContent = "";
  } catch (error) {
    purchaseStatus.textContent = error.message;
    purchaseStatus.classList.add("is-error");
  } finally {
    updateTotal();
  }
}

function renderTickets() {
  ticketList.replaceChildren();
  if (!state.tickets.length) {
    const empty = document.createElement("p");
    empty.textContent = "Et ole vielä ostanut lippuja.";
    ticketList.append(empty);
    return;
  }

  for (const ticket of state.tickets) {
    const card = document.createElement("article");
    card.className = "ticket-card";
    if (ticket.kaytetty) card.classList.add("is-used");

    const event = ticket.tapahtuma || {};
    const heading = document.createElement("h2");
    heading.textContent = event.nimi || ticket.kuvaus || "Tapahtumalippu";
    const details = document.createElement("p");
    details.textContent = [event.kaupunki, date(event.aika), price(ticket.hinta)]
      .filter(Boolean)
      .join(" · ");

    const code = document.createElement("p");
    code.className = "ticket-code";
    code.textContent = `Lipun tunniste: ${ticket.koodi || ticket.id}`;

    card.append(heading, details, code);
    if (ticket.koodi) {
      const qr = document.createElement("img");
      qr.className = "ticket-qr";
      qr.alt = `QR-koodi lipulle ${ticket.koodi}`;
      qr.src = `/qr?value=${encodeURIComponent(ticket.koodi)}`;
      qr.addEventListener("error", () => {
        qr.replaceWith(document.createTextNode("QR-koodin luominen epäonnistui."));
      }, { once: true });
      card.append(qr);
    }

    const status = document.createElement("p");
    status.className = "ticket-status";
    status.setAttribute("role", "status");
    const useButton = document.createElement("button");
    useButton.type = "button";
    useButton.textContent = ticket.kaytetty ? "Lippu käytetty" : "Käytä lippu";
    useButton.disabled = ticket.kaytetty || !ticket.id;
    useButton.addEventListener("click", () => useTicket(ticket, useButton, status));
    card.append(useButton, status);
    ticketList.append(card);
  }
}

async function loadTickets() {
  ticketsStatus.classList.remove("is-error");
  ticketsStatus.textContent = "Haetaan lippuja…";
  ticketList.replaceChildren();
  try {
    const sales = await request("/myynnit", { auth: true });
    if (!Array.isArray(sales)) throw new Error("Lippuja ei voitu näyttää.");
    state.tickets = sales.flatMap((sale) =>
      (Array.isArray(sale.liput) ? sale.liput : [])
        .map((ticket) => ({ ...ticket, tapahtuma: sale.tapahtuma }))
    );
    ticketsStatus.textContent = "";
    renderTickets();
  } catch (error) {
    ticketsStatus.textContent = error.message;
    ticketsStatus.classList.add("is-error");
  }
}

async function useTicket(ticket, button, status) {
  button.disabled = true;
  status.classList.remove("is-error");
  status.textContent = "Merkitään lippua käytetyksi…";
  try {
    const usedTicket = await request(`/ticket/${encodeURIComponent(ticket.id)}`, {
      method: "PATCH",
      auth: true,
      body: { kaytetty: true }
    });
    if (usedTicket?.kaytetty !== true) {
      throw new Error("Palvelin ei vahvistanut lipun käyttämistä.");
    }
    ticket.kaytetty = true;
    renderTickets();
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("is-error");
    button.disabled = false;
  }
}

function showTickets() {
  $("#shop-section").hidden = true;
  $("#report-section").hidden = true;
  $("#check-section").hidden = true;
  $("#tickets-section").hidden = false;
  loadTickets();
}

function showShop() {
  $("#tickets-section").hidden = true;
  $("#report-section").hidden = true;
  $("#check-section").hidden = true;
  $("#shop-section").hidden = false;
}

function showReport() {
  if (state.role !== "YLLAPITAJA") return;
  $("#shop-section").hidden = true;
  $("#tickets-section").hidden = true;
  $("#check-section").hidden = true;
  $("#report-section").hidden = false;
  loadReport();
}

function showCheck() {
  if (!CHECKER_ROLES.includes(state.role)) return;
  $("#shop-section").hidden = true;
  $("#tickets-section").hidden = true;
  $("#report-section").hidden = true;
  $("#check-section").hidden = false;
  $("#check-code").focus();
}

async function loadReport() {
  const status = $("#report-status");
  const table = $("#report-table");
  const body = $("#report-body");
  status.classList.remove("is-error");
  status.textContent = "Haetaan raporttia…";
  table.hidden = true;
  body.replaceChildren();
  try {
    const rows = await request("/raportti", { auth: true });
    if (!Array.isArray(rows)) throw new Error("Raporttia ei voitu näyttää.");
    let tickets = 0;
    let sales = 0;
    for (const row of rows) {
      const tr = document.createElement("tr");
      const name = document.createElement("td");
      name.textContent = row.tapahtumaNimi || "Tapahtuma";
      const sold = document.createElement("td");
      sold.textContent = row.myydytLiput ?? 0;
      const money = document.createElement("td");
      money.textContent = price(row.myyntiEuroina);
      tr.append(name, sold, money);
      body.append(tr);
      tickets += Number(row.myydytLiput) || 0;
      sales += Number(row.myyntiEuroina) || 0;
    }
    $("#report-total-tickets").textContent = tickets;
    $("#report-total-sales").textContent = price(sales);
    status.textContent = rows.length ? "" : "Ei tapahtumia raportoitavaksi.";
    table.hidden = !rows.length;
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("is-error");
  }
}

async function lookupTicket(event) {
  event.preventDefault();
  const status = $("#check-status");
  $("#check-result").replaceChildren();
  status.classList.remove("is-error");
  status.textContent = "Haetaan lippua…";
  try {
    const code = $("#check-code").value.trim();
    const ticket = await request(`/ticket/ticket?koodi=${encodeURIComponent(code)}`, {
      auth: true,
      notFound: "Lippua ei löytynyt."
    });
    status.textContent = "";
    renderChecked(ticket);
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("is-error");
  }
}

function renderChecked(ticket) {
  const result = $("#check-result");
  result.replaceChildren();

  const card = document.createElement("article");
  card.className = ticket.kaytetty ? "ticket-card is-used" : "ticket-card";

  const heading = document.createElement("h2");
  heading.textContent = ticket.kaytetty ? "Lippu on jo käytetty" : "Lippu kelpaa";

  const eventName = ticket.tapahtuma?.nimi ?? ticket.tapahtumaid?.nimi;
  const details = document.createElement("p");
  details.textContent = [eventName, ticket.lipputyyppi?.nimi, ticket.koodi, price(ticket.hinta)]
    .filter(Boolean)
    .join(" · ");

  const message = document.createElement("p");
  message.setAttribute("role", "status");

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = ticket.kaytetty ? "Lippu käytetty" : "Merkitse käytetyksi";
  button.disabled = ticket.kaytetty;
  button.addEventListener("click", async () => {
    button.disabled = true;
    message.classList.remove("is-error");
    message.textContent = "Merkitään lippua käytetyksi…";
    try {
      const used = await request(`/ticket/${encodeURIComponent(ticket.id)}`, {
        method: "PATCH",
        auth: true,
        body: { kaytetty: true }
      });
      if (used?.kaytetty !== true) {
        throw new Error("Palvelin ei vahvistanut merkintää.");
      }
      ticket.kaytetty = true;
      renderChecked(ticket);
    } catch (error) {
      message.textContent = error.message;
      message.classList.add("is-error");
      button.disabled = false;
    }
  });

  card.append(heading, details, button, message);
  result.append(card);
}

async function createEvent(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const status = $("#admin-status");
  status.textContent = "";
  try {
    const created = await request("/tapahtumat", {
      method: "POST",
      auth: true,
      body: {
        nimi: data.get("nimi").trim(),
        tyyppi: data.get("tyyppi").trim(),
        aika: data.get("aika"),
        kaupunki: data.get("kaupunki").trim(),
        paikka: data.get("paikka").trim(),
        kuvaus: data.get("kuvaus").trim(),
        maara: Number(data.get("maara"))
      }
    });
    form.reset();
    await loadEvents();
    const saved = state.events.find((item) => String(eventId(item)) === String(eventId(created)));
    if (saved) await selectEvent(saved);
    status.textContent = "Tapahtuma luotu.";
  } catch (error) {
    status.textContent = error.message;
  }
}

async function createTicketType(event) {
  event.preventDefault();
  if (!state.event) return;
  const form = event.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const type = await request(`/tapahtumat/${encodeURIComponent(eventId(state.event))}/lipputyypit`, {
      method: "POST",
      auth: true,
      body: {
        nimi: data.get("nimi").trim(),
        kuvaus: data.get("kuvaus").trim(),
        hinta: Number(data.get("hinta"))
      }
    });
    form.reset();
    state.ticketTypes.push(type);
    state.quantities[typeId(type)] = 0;
    renderTicketTypes();
  } catch (error) {
    purchaseStatus.textContent = error.message;
    purchaseStatus.classList.add("is-error");
  } finally {
    button.disabled = false;
  }
}

eventSearch.addEventListener("input", renderEvents);
$("#account-button").addEventListener("click", () => {
  if (!state.credentials) {
    setAuthMode("login");
    $("#auth-dialog").showModal();
    return;
  }
  state.credentials = null;
  state.role = null;
  state.tickets = [];
  $("#admin-panel").hidden = true;
  checkoutButton.hidden = false;
  $("#tickets-button").hidden = true;
  $("#report-button").hidden = true;
  $("#check-button").hidden = true;
  $("#check-result").replaceChildren();
  $("#check-status").textContent = "";
  $("#check-code").value = "";
  $("#account-button").textContent = "Kirjaudu";
  showShop();
  renderEvent();
});
$("#tickets-button").addEventListener("click", showTickets);
$("#back-to-shop").addEventListener("click", showShop);
$("#report-button").addEventListener("click", showReport);
$("#report-cta").addEventListener("click", showReport);
$("#report-refresh").addEventListener("click", loadReport);
$("#back-from-report").addEventListener("click", showShop);
$("#check-button").addEventListener("click", showCheck);
$("#check-form").addEventListener("submit", lookupTicket);
$("#back-from-check").addEventListener("click", showShop);
checkoutButton.addEventListener("click", checkout);
$("#auth-form").addEventListener("submit", submitAuth);
$("#event-form").addEventListener("submit", createEvent);
$("#ticket-type-form").addEventListener("submit", createTicketType);
$("#login-tab").addEventListener("click", () => setAuthMode("login"));
$("#register-tab").addEventListener("click", () => setAuthMode("register"));
$("#close-auth").addEventListener("click", () => $("#auth-dialog").close());
$("#close-success").addEventListener("click", () => $("#success-dialog").close());
$("#success-done").addEventListener("click", () => $("#success-dialog").close());

loadEvents();