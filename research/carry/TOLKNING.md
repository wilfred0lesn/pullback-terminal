# Tolkninger af PROTOKOL.md (skrevet før noget resultat er set, 20. dec 2026)

Protokollen er ikke ændret. Hvor den kan læses på flere måder, er dette valgt. Det eneste set af data, før dette blev skrevet, er formatet på ét enkelt svar fra `fundingHistory` (BTC): felterne `fundingRate`, `premium`, `time`, og at de ældste rækker ligger med 8 timers mellemrum, de nyere med 1 time.

**Data**
- Hver række i `fundingHistory` er én betaling: short-perp modtager `fundingRate` × positionens værdi (negativ rate = short betaler). Det gælder, uanset om rækkerne ligger med 8 eller 1 times mellemrum. Rækkens tid rundes ned til hel time ("timeslot"). To rækker i samme timeslot: den første bruges.
- `premium` i rækken er præmien mellem perp og orakelkurs for den time. Præmien "på et tidspunkt" er præmien i rækken i det timeslot; mangler den, bruges den seneste kendte.
- Børsens start = tidligste række blandt de 12 mønter. En mønt er med fra den dag, hvor dens første række er mindst 30 dage gammel (gælder også mønter, der var med fra start). Testen begynder ved første UTC-midnat, hvor mindst én mønt er med.
- Sidste dag: den seneste UTC-midnat, hvor BTC har en række i timeslottet kl. 00. Tidslinjen er hele UTC-døgn mellem start og slut.
- Dagslys bruges til kursniveau (åbning) og til tvangsluk-tjekket (høj/åbning). Mangler et dagslys, bruges seneste kendte kurs, og tvangsluk-tjek springes over den dag (antal oplyses).

**Regel**
- Beslutning kl. 00 UTC på dag d bruger kun rækker med tid før kl. 00 på dag d. Rækken stemplet 00:00 på dag d er altså ikke med i beslutningen.
- Årlig rente = summen af fundingRate i timeslots i de L døgn før dag d × 365 / L. Manglende rækker tæller som 0.
- Rækkefølge hver dag: (1) bogfør det forgangne døgn, (2) luk, (3) åbn.
- Luk: en åben position lukkes, når dens årlige rente er under X (X = 0 %: strengt under 0), eller når den ikke længere er blandt de 6 højest rangerede mønter (rang blandt alle mønter, der er med den dag).
- Åbn: kandidater er de 4 højest rangerede mønter, der har årlig rente over E. Ikke-ejede kandidater åbnes i rangorden, så længe der er under 4 positioner. (Der åbnes ikke i rang 5-6, da de straks kunne ryge ud igen; rang 5-6 er kun "hold"-zone.) Lige rente: alfabetisk.
- En mønt kan lukkes og åbnes igen samme dag kun hvis den både fejler lukkereglen og består åbnereglen, hvilket ikke kan ske; altså ikke.

**Konto og bogføring**
- Én konto på 10.000 $ pr. kørsel, med renters rente. N = kontoens værdi / 6 på åbningstidspunktet (4 positioner × 1,5N = 6N). Er kontanterne for små, bruges N = kontanter / 1,5. Positioner gøres ikke større eller mindre undervejs.
- Spot og perp holdes i samme antal mønter. Kursbevægelser udligner sig, så positionens værdi er 1,5N + modtaget funding − præmietab − omkostninger.
- Funding: en position åbnet kl. 00 dag d modtager betalinger i timeslots efter kl. 00 dag d til og med kl. 00 den dag, den lukkes. Beløbet er rate × N × (dagens åbningskurs / åbningskursen ved indgang), fordi positionen er fast i mønter.
- Præmie: positionens værdi ændres hvert døgn med −N × kursfaktor × (præmie kl. 00 i dag − præmie kl. 00 i går). Summen over holdetiden er præmieændringen fra åbning til lukning.
- Omkostning: 0,25 % af N ved åbning og igen ved lukning.
- Kontanter giver 0 %.

**Tvangsluk**
- Tjekkes for hvert døgn, positionen er åben: hvis dagens høj / dagens åbning > 1,45. Indgangsdøgnet tæller med.
- Sker det: perp-sikkerheden N/2 er tabt, positionen lukkes ved døgnets slutning med normal lukkeomkostning, og der modtages ingen funding og ingen præmieændring det døgn. Spot-benets kursgevinst den dag tælles ikke med (forsigtigt). Mønten kan åbnes igen efter reglen fra næste dag.

**Måling**
- Afkast pr. døgn = kontoværdi kl. 00 næste dag / kontoværdi kl. 00 i dag − 1. Døgn uden positioner tæller som 0.
- t = snit / standardafvigelse (n − 1) × √antal døgn.
- Skillet ved 60 % af døgnene rundes ned til helt døgn. Valgperioden køres på data, der fysisk er skåret af: rækker til og med timeslottet kl. 00 på skilledagen og dagslys før skilledagen. Alt åbent lukkes kl. 00 på skilledagen (præmie fra det timeslot, normal omkostning).
- Domsperioden starter med ny konto på skilledagen, uden åbne positioner, men må bruge ældre rækker som historik. Det åbne lukkes kl. 00 på sidste dag med normal omkostning.
- Valg: højeste t i valgperioden. Lige t: første i rækkefølgen L, E, X som skrevet i protokollen (3 før 14, 15 før 30, 0 før E/2).
- Årligt afkast på kapitalen = (slut / start)^(365 / døgn) − 1.
- Halvdele: domsperiodens døgn delt i to (første halvdel får det ulige døgn); hver skal ende over sin start.
- Uden 5 bedste: samlet netto i dollars minus de fem største daglige gevinster i dollars.
- Største fald: på kontoværdien kl. 00 hver dag (fald inde i døgnet kan ikke ses).
- "Døgn med negativ funding": døgn, hvor den samlede modtagne funding på åbne positioner var under 0.

**Sammenligning (indgår ikke i dommen)**
- "Altid BTC+ETH": samme konto og regler for størrelse, omkostning, præmie og tvangsluk: BTC og ETH åbnes kl. 00 på periodens første dag med N = 10.000 / 6 hver og lukkes først på sidste dag (eller ved tvangsluk; så genåbnes ikke). Resten (2/3) står i kontanter.
- Kontanter: 0 %.
