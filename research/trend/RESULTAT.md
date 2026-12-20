# Trend over dage på BTC, ETH og SOL: resultat (20. dec 2026)

## GODKENDT (knebent)

Protokol: `PROTOKOL.md` (uændret, commit a19e319). Tolkninger: `TOLKNING.md` (skrevet før noget resultat). Kode: `backtest.ts`, prøver: `backtest.test.ts`, hentning: `hent.mjs`. Rå tal: `traening.json`, `dom.json`.
Data: Coinbase Exchange, daglige lys (UTC). BTC fra 20. jul 2015, ETH fra 18. maj 2016, SOL fra 17. jun 2021, alle til 19. dec 2026 (dagens lys er ikke lukket). 0 huller, 0 ugyldige lys. Tre dage over 40 % bevægelse, alle ægte (BTC og ETH 12. mar 2020, SOL 9. nov 2022 under FTX).

**Syntetiske prøver (alle bestået):** stabil optrend køber efterhånden som vinduerne får historik og sælger aldrig (over 99 % investeret), nedtrend handler aldrig og står på 10.000 $; en håndregnet handel passer på øren; hver omkostning er præcis 0,3 % og kontanterne stemmer med handelslisten; at skære fremtiden væk ændrer ikke tidligere dage; der handles næste åbning hvis og kun hvis afvigelsen er over 5 % af kontoen (eller målet er 0).

## Træning: 20. jul 2015 til 31. dec 2021 (kun kontrol, intet valgt)
Strategi: +547 %, CAGR 33,6 %, Sharpe 2,08, største fald 13,1 %, månedlig t 4,31, 27 handler om året, ejer noget 70 % af dagene, i snit 13 % af kontoen i mønter.
Køb og hold af kurven: CAGR 163 %, Sharpe 1,56, største fald 90 %.

## Dom: 1. jan 2022 til 19. dec 2026 (1.814 dage), kørt én gang
| Krav | Resultat | |
|---|---|---|
| Netto over kontanter | +55,5 % (CAGR 9,3 %) mod 0 % | ja |
| Sharpe mindst 0,5 | 0,89 | ja |
| Største fald under halvdelen af køb og hold | 10,4 % mod 77,1 % | ja |
| Begge halvdele positive | +45,4 % / +6,9 % (skel 26. jun 2024) | ja |
| t mindst 1,65 på månedsafkast | 1,73 (60 måneder) | ja, lige akkurat |

161 handler (32 om året), omkostninger i alt 3,8 % af startkontoen. Ejer noget 69 % af dagene, men i snit kun 15 % af kontoen i mønter (højst 51 %).
År for år: 2022 −3,0 %, 2023 +31,0 %, 2024 +22,8 %, 2025 +1,3 %, 2026 −1,7 %.

**Køb og hold af kurven** (lige dele BTC/ETH/SOL, 0,3 % ind og ud): −40,4 %, CAGR −9,9 %, Sharpe 0,13, største fald 77 %, halvdele +1,9 % / −41,5 %.
**Kontanter:** 0 %.

## Største svagheder
- Månedlig t 1,73 er kun lige over kravet, og al gevinsten kom i 2023-2024. De sidste to år er flade (+1,3 % og −1,7 %). Kanten kan være ved at forsvinde.
- Lille eksponering: i snit 15 % af kontoen i mønter, fordi 25 % udsvingsmål på mønter med 50-80 % udsving skærer positionen ned. Afkastet er lavt i kroner; kontanter i dollars gav 4-5 % om året i 2023-2025, så over rente er det kun cirka 5 % om året.
- Reglen ligner en kendt, offentliggjort trendmodel. Domsperioden er ny for testen, men idéen er valgt af nogen, der vidste at trend virkede på krypto før 2022.
- Kun tre mønter, der alle overlevede. Omkostningen 0,3 % er et skøn; BTC og ETH på Solana er indpakkede mønter.

Ingen ændringer eller ekstra varianter efter dommen.
