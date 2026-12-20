# Tolkninger af PROTOKOL.md (skrevet før noget resultat er set, 20. dec 2026)

Protokollen er ikke ændret. Hvor den kan læses på flere måder, er dette valgt:

**Data**
- Coinbase Exchange, `granularity=86400`. Lysets tid er dets åbning (UTC-midnat). Dagens lys (20. dec 2026) er ikke lukket og bruges ikke; sidste dag er 19. dec 2026.
- Hver mønt starter på sit første lys. Tidslinjen er hele dage fra BTC's første lys.
- Ugyldigt lys (pris ≤ 0, lav > høj, åbning eller luk uden for lav-høj) tæller som manglende.
- Manglende dag midt i en mønts historik: lukkekursen føres frem fra dagen før (alle fire priser = forrige luk), så vinduer tæller kalenderdage. Den dag kan mønten ikke handles; en handel, der skulle ske på en manglende åbning, sker på næste rigtige åbning (ønsket position regnes igen ved hver luk, så den nyeste beslutning gælder).

**Regel pr. vindue (pr. mønt, pr. N)**
- "Højeste/laveste lukkekurs i N dage" = de N lukkekurser til og med i dag. Et vindue kræver N lukkekurser.
- Ude → købt, når dagens luk ≥ højeste luk i N dage (altså dagens luk er en ny N-dages top). Stoppet sættes da til (højeste + laveste luk i N dage) / 2 for den dag.
- Købt: først tjekkes dagens luk mod stoppet fra i går. Er luk < stop, er vinduet ude fra i dag (og kan tidligst købes igen på en senere dag). Ellers hæves stoppet til max(stop, dagens midte).
- Vinduernes tilstand regnes på hele møntens historik, uafhængigt af kontoen.

**Størrelse**
- Udsving = standardafvigelse (n−1) af de 90 seneste daglige log-afkast (91 lukkekurser til og med i dag) × √365. Før der er 91 lukkekurser, er møntens ønskede position 0.
- "Findes på dagen" = mønten har haft mindst ét lys til og med i dag. M = antal sådanne mønter.
- Ønsket vægt for mønt k = (1/M) × (købte vinduer / 9) × min(1, 25 % / udsving). Sum ≤ 1, så aldrig gearing.
- Kontanter giver 0 % rente. "Netto over kontanter" = slutværdi over startværdi.

**Handel**
- Ved dagens luk: ønsket antal mønter = vægt × kontoens værdi (til lukkekurs) / lukkekurs. Afvigelse = |ønsket − nuværende antal| × lukkekurs.
- Bånd pr. mønt: der handles kun, når afvigelsen er større end 5 % af kontoens værdi. Undtagelse: er ønsket vægt 0 (alle ni vinduer ude, eller ingen udsving endnu), sælges hele beholdningen, uanset størrelse. Ellers handles helt op/ned til ønsket antal.
- Handlen sker på næste dags åbning med det antal mønter, der blev besluttet ved luk. Omkostning 0,3 % af |antal × åbning|, trukket fra kontanter. Er der ikke kontanter nok til et køb (fordi kursen er steget fra luk til åbning), skæres købet ned, så kontanter aldrig går under 0: sælg først, køb derefter.
- En handel = én ordre i én mønt. "Handler pr. år" = antal ordrer / år.

**Perioder og konto**
- Konto 10.000 $. Træning: dag 1 = BTC's første dag, data fysisk skåret af efter 31. dec 2021. Alt der ejes til sidst, sælges på sidste lukkekurs med 0,3 %.
- Dom: ny konto, kun kontanter, ved åbning 1. jan 2022. Beslutningen fra luk 31. dec 2021 (regnet på ældre historik) handles på denne åbning. Slut: luk 19. dec 2026, alt sælges på luk med 0,3 %.
- Køb og hold af kurven: samme omkostning. Køber lige dele af de mønter, der findes, på første åbning. Kommer en ny mønt til (kun i træning: ETH, SOL), rebalanceres til lige dele på dens første åbning. Ellers ingen rebalancering. Sælges til sidst på luk med 0,3 %.

**Måling**
- Daglige afkast = kontoens værdi ved luk / værdi ved forrige luk (første dag: mod startværdi). Sidste dags værdi er efter salgsomkostning.
- CAGR = (slut/start)^(365,25/dage) − 1. Sharpe = snit / std (n−1) af daglige afkast × √365, uden rente.
- Største fald: på værdien ved hvert dagligt luk. Krav: strategiens største fald < ½ × køb og holds største fald i samme periode.
- Halvdele: domsperiodens dage delt i to (første halvdel = floor(dage/2)); hver halvdel skal have samlet afkast > 0.
- Månedsafkast: kalendermåneder (UTC), sidste måned er delvis og tæller med. t = snit / std (n−1) × √antal måneder. Krav t ≥ 1,65.
- Tid investeret: andel af dage hvor kontoen ejer noget ved luk. Også snit af investeret andel (værdi i mønter / konto).
