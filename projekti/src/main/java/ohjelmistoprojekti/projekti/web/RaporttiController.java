package ohjelmistoprojekti.projekti.web;

import java.util.ArrayList;
import java.util.List;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import ohjelmistoprojekti.projekti.model.Myyntitapahtuma;
import ohjelmistoprojekti.projekti.model.MyyntitapahtumaRepository;
import ohjelmistoprojekti.projekti.model.Tapahtuma;
import ohjelmistoprojekti.projekti.model.TapahtumaRepository;
import ohjelmistoprojekti.projekti.web.dto.RaporttiDto;

@RestController
@RequestMapping("/raportti")
@CrossOrigin(origins = "*")

public class RaporttiController {

    private final TapahtumaRepository tapahtumaRepository;
    private final MyyntitapahtumaRepository myyntitapahtumaRepository;

    public RaporttiController(
            TapahtumaRepository tapahtumaRepository,
            MyyntitapahtumaRepository myyntitapahtumaRepository) {

        this.tapahtumaRepository = tapahtumaRepository;
        this.myyntitapahtumaRepository = myyntitapahtumaRepository;
    }

    @GetMapping
    @PreAuthorize("hasRole('YLLAPITAJA')")
    public List<RaporttiDto> haeRaportti() {

        List<RaporttiDto> raportti = new ArrayList<>();

        for (Tapahtuma tapahtuma : tapahtumaRepository.findAll()) {

            List<Myyntitapahtuma> myynnit = myyntitapahtumaRepository.findByTapahtuma(tapahtuma);

            int myydytLiput = myynnit.stream()
                    .mapToInt(myynti -> myynti.getLiput().size())
                    .sum();

            double myyntiEuroina = myynnit.stream()
                    .mapToDouble(Myyntitapahtuma::getKokonaissumma)
                    .sum();

            raportti.add(new RaporttiDto(
                    tapahtuma.getTapahtumaid(),
                    tapahtuma.getNimi(),
                    myydytLiput,
                    myyntiEuroina));
        }

        return raportti;
    }

}
