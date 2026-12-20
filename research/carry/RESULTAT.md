# Funding-høst på Hyperliquid: resultat (20. dec 2026)

**Dom: GODKENDT efter protokollens fem krav, men ikke værd at bruge.** Strategien tjente 1,5 % om året på kapitalen i domsperioden. Det er mindre end det dumme alternativ "køb BTC+ETH og short dem én gang" (1,7 %) og langt under, hvad kontanter giver i en bank. Protokollen satte kontanter til 0 %, så kravene blev for lette at klare.

Regler: `PROTOKOL.md` (låst, commit a19e319, ikke ændret). Tolkninger: `TOLKNING.md`, skrevet før noget resultat blev set. Kode: `backtest.ts`, prøver: `backtest.test.ts` (7 syntetiske prøver, alle grønne). Data: `hent.mjs` -> `.data/carry/` (hash 33e661946c7b86bd).

## Data
- Hyperliquids offentlige `fundingHistory` for de 12 mønter. Børsens første række: 12. maj 2023 (de første 27 dage betales funding hver 8. time, derefter hver time). XRP starter 18. juni 2023 og LINK 18. maj 2023; de kommer med efter 30 dage.
- Testen løber 12. juni 2023 til 20. dec 2026 = 1.287 døgn. Skel ved 60 %: 23. juli 2025.
- Daglige lys fra `candleSnapshot` til kursniveau og tvangsluk-tjek. Ingen manglende dagslys.

## Valg (12. jun 2023 til 23. jul 2025, 772 døgn, data fysisk skåret af ved skellet)

| Variant | Årligt | t | Største fald | Handler åbnet |
|---|---|---|---|---|
| L3-E15-X0 | 11,3 % | 10,3 | 1,2 % | 185 |
| L3-E15-X7.5 | 11,2 % | 10,2 | 1,2 % | 186 |
| L3-E30-X0 | 11,0 % | 10,8 | 0,3 % | 132 |
| L3-E30-X15 | 9,6 % | 9,4 | 0,6 % | 141 |
| **L14-E15-X0** | **17,9 %** | **13,7** | **0,3 %** | **69** |
| L14-E15-X7.5 | 17,8 % | 13,6 | 0,2 % | 71 |
| L14-E30-X0 | 15,1 % | 12,2 | 0,2 % | 45 |
| L14-E30-X15 | 13,9 % | 11,8 | 0,3 % | 46 |
| Altid BTC+ETH | 12,1 % | 19,8 | 0,2 % | 2 |

Valgt: **L14-E15-X0** (14 dages snit, åbn over 15 % om året, luk under 0 %). Den lange gennemsnitsperiode vandt, fordi den handler sjældnere og betaler færre omkostninger.

## Dom (23. jul 2025 til 20. dec 2026, 515 døgn, kørt én gang)

| Krav | Resultat | |
|---|---|---|
| Netto over 0 | +213 $ på 10.000 $ | ok |
| t mindst 1,65 | 5,33 | ok |
| Begge halvdele positive | +127 $ og +87 $ | ok |
| Positiv uden 5 bedste døgn | +173 $ | ok |
| Største fald under 10 % | 0,23 % | ok |

- Årligt afkast på kapitalen: **1,5 %** (17,9 % i valgperioden).
- Funding modtaget i alt: 365 $; omkostninger og præmieændring tog 151 $ af det (41 %).
- Døgn med negativ funding: 16 af 476 døgn med positioner. 22 positioner åbnet.
- Tvangsluk (kurs +45 % inden for et døgn): **0**.

## Sammenligning (domsperioden)
| | Årligt | t | Største fald | Netto |
|---|---|---|---|---|
| Strategien L14-E15-X0 | 1,5 % | 5,3 | 0,23 % | +213 $ |
| Altid BTC+ETH (kun 1/3 af kapitalen i brug) | 1,7 % | 12,4 | 0,08 % | +241 $ |
| Kontanter (0 % i protokollen) | 0 % | – | 0 % | 0 $ |

Strategien slog ikke det passive alternativ, selv om BTC+ETH kun havde en tredjedel af kontoen i spil. Rotationen mellem mønter tilførte intet efter skellet.

## Hvad det betyder
- Funding-renten faldt kraftigt fra 2023-25 til 2025-26. Det, der så ud som 18 % om året, blev til 1,5 %. Kanten var en markedsfase (meget gearede købere), ikke en regel, man kan stole på.
- De høje t-værdier skyldes, at funding kommer jævnt i små bidder. Testen kan ikke se de risici, der betyder noget her: at børsen går ned eller fryser udbetalinger, at et hop inde i døgnet tvangslukker perp-benet (vi ser kun dagslys), at spot-benet ikke kan købes til samme pris som perp'en.
- 1,5 % om året er under en almindelig bankrente. Med det tal er der ingen grund til at tage børs- og tvangslukrisikoen.

## Største svaghed
Kontanter tæller 0 % i protokollen, så "netto over 0" er et for lavt krav. Med en realistisk rente på kontanterne (2-4 %) havde strategien tabt til at lade pengene stå. Desuden er tvangsluk kun tjekket på dagslys; hop inde i døgnet, der vender igen, kan ikke ses.

Ingen ekstra varianter eller justeringer er kørt efter dommen.
