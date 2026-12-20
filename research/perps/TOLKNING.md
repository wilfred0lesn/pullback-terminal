# Tolkninger af PROTOKOL.md (skrevet før noget resultat er set, 20. dec 2026)

Protokollen er ikke ændret. Hvor den kan læses på flere måder, er dette valgt:

**Data**
- Lysets tid er dets åbning. En time er "lukket", når næste time åbner. Tidslinjen er BTC's.
- Mangler en mønt en time, kan den ikke handles, før den igen har de nødvendige timer i træk. En åben handel holdes til næste lys (slutter møntens data, lukkes ved sidste kendte kurs).
- ATR 24 t = simpelt snit af true range over de 24 seneste lukkede timer. Kræver 25 timer i træk.
- Er der færre end 20 egnede mønter, bruges dem der er. "Nr. 19-20" er så de to svageste. C kræver mindst 4 mønter med N timers historik; ellers haves ingen positioner.

**Signaler**
- A: lukkekursen er over højeste høj (under laveste lav) i de N timer før signaltimen. Omsætning mindst 2x snittet af de 24 timer før signaltimen.
- B: timens bevægelse er |luk − åbning|, målt mod ATR fra timen før, så timen ikke udvander sig selv.
- C: afkast = luk nu / luk for N timer siden. Tjek når UTC-timen går op i H. Ved tjek lukkes positioner, som ikke længere er i gruppen med samme retning; resten beholdes uændret. En mønt der er stoppet ud, kan først købes igen ved næste tjek.
- Alle stop og mål bruger ATR ved signaltimens lukning (inkl. signaltimen), låst ved indgang og regnet fra indgangskursen.
- Er der flere signaler end pladser: højeste udsving først (A, B); C i rækkefølgen køb 1, short 20, køb 2, short 19. Højst én position pr. mønt, og nye signaler i en mønt man har, ignoreres.

**Udførelse, i denne rækkefølge hver time**
1. Åbner kursen forbi stoppet: ud på åbningen som stop. 2. Tidsudgang / skift på åbningen. 3. Nye handler på åbningen. 4. Stop inde i timen, også i indgangstimen. 5. Gevinstmål (kun B); rammes stop og mål i samme time, tæller stoppet, og målet giver aldrig bedre end målkursen.
- As følgende stop: bedste høj/lav siden indgang minus/plus 2 ATR. Flyttes først efter timen er lukket og kun i gevinstens retning.
- H timer = ud på åbningen H timer efter indgang.

**Omkostning**
- 0,125 % af handelsværdien pr. side, 0,175 % ved stop. Funding 0,125 bp af værdien for hver påbegyndt time, også når short burde modtage.

**Sikkerhed**
- 1 % tab ved stop er inklusive begge siders omkostninger. Springer kursen forbi stoppet, kan tabet blive større.
- 5x gælder samlet handelsværdi / konto på indgangstidspunktet; en for stor handel skæres ned. Den enkelte mønts egen gearingsgrænse hos Hyperliquid er ikke i protokollen og er ikke modelleret.
- −3 % måles på kontoens værdi inkl. åbne handler, mod værdien ved døgnets start (UTC), ved hver åbning og lukning. Når den er ramt, gælder den resten af døgnet. Åbne handler kører videre.

**Måling**
- Én konto på 10.000 $ pr. variant, med renters rente. Skillet ved 60 % af tidslinjen rundes ned til UTC-midnat. Første 168 timer er kun opvarmning; alle varianter starter ved første UTC-midnat derefter.
- Valgperioden køres på data, der fysisk er skåret af ved skillet. Domsperioden starter med ny konto og uden åbne handler, men må bruge ældre timer som historik. Det der er åbent til sidst, lukkes på sidste lukkekurs med normal omkostning.
- t = snit / standardafvigelse × √dage for daglige afkast (UTC), dage uden handel tæller som 0.
- Halvdele: domsperiodens døgn delt i to; begge skal ende over deres start. Uden 5 bedste: samlet netto i dollars minus de fem største gevinster i dollars. Største fald: på kontoens værdi ved hver times lukning.
- Netto pr. handel i bp = nettoresultat / indgangsværdi, simpelt snit.

**Kontrol (indgår ikke i dommen)**
- Tilfældig indgang: samme antal handler, tilfældige timer, tilfældig mønt fra universet i den time, samme andel køb som varianten, samme udgange, størrelser og spærringer. Er der ikke plads, venter handlen til næste ledige time. C har ingen fast holdetid; her trækkes den fra variantens egne holdetider, rundet op til hele H, og indgang sker kun på tjektimer. 200 frø.
- BTC: køb på første åbning, sælg på sidste luk, 1x, samme omkostninger og funding.
