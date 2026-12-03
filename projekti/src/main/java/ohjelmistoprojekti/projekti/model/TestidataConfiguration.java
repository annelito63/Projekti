package ohjelmistoprojekti.projekti.model;

import java.util.List;

import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Luo käynnistyksessä yhden testitapahtuman, yhden lipputyypin ja kolme lippua.
 * Muistinvarainen kanta tyhjenee jokaisella käynnistyksellä, joten tämä ajetaan
 * aina uudelleen. Jos tapahtuma on jo olemassa (esim. tiedostokanta), mitään ei
 * lisätä.
 */
@Configuration
public class TestidataConfiguration {

    private static final String TAPAHTUMAN_NIMI = "Testitapahtuma";

    @Bean
    CommandLineRunner luoTestidata(
            TapahtumaRepository tapahtumaRepository,
            LipputyyppiRepository lipputyyppiRepository,
            LippuRepository lippuRepository) {
        return args -> {
            if (!tapahtumaRepository.findByNimi(TAPAHTUMAN_NIMI).isEmpty()) {
                return;
            }

            Tapahtuma tapahtuma = new Tapahtuma();
            tapahtuma.setNimi(TAPAHTUMAN_NIMI);
            tapahtuma.setTyyppi("Konsertti");
            tapahtuma.setAika("2027-06-01 19:00");
            tapahtuma.setKaupunki("Helsinki");
            tapahtuma.setPaikka("Testihalli");
            tapahtuma.setKuvaus("Kovakoodattu testitapahtuma kehitystä ja testausta varten");
            tapahtuma.setMaara(100);
            tapahtuma = tapahtumaRepository.save(tapahtuma);

            Lipputyyppi tyyppi = new Lipputyyppi();
            tyyppi.setTapahtuma(tapahtuma);
            tyyppi.setNimi("Aikuinen");
            tyyppi.setKuvaus("Aikuisen lippu");
            tyyppi.setHinta(25.0);
            tyyppi = lipputyyppiRepository.save(tyyppi);

            for (String koodi : List.of("TESTI-001", "TESTI-002", "TESTI-003")) {
                Lippu lippu = new Lippu(null, tapahtuma, koodi, "Testilippu", 25.0, tyyppi);
                lippuRepository.save(lippu);
            }
        };
    }
}