# Perps-test: resultat (20. dec 2026)

## DUMPET

Protokol: `PROTOKOL.md` (uændret). Tolkninger: `TOLKNING.md` (skrevet før noget resultat). Kode: `backtest.ts`, prøver: `backtest.test.ts`. Rå tal: `valg.json`, `dom.json`.
Data: Hyperliquid 1h, 178 aktive perps, 26. maj–20. dec 2026, 0 huller, 0 ugyldige lys.

**Syntetiske prøver (alle bestået):** tilfældig gang taber sine omkostninger (A brutto 0,0 bp, C 0,4 bp; B ligger mellem "stop først" og "mål først", som det skal), plantede kanter findes (t 6-20), håndregnede handler passer på øren (også et hul forbi stoppet), at skære fremtiden væk ændrer ikke tidligere handler, spærringerne (4 åbne, 5x, −3 % på døgnet) holder.

## Valg: første 60 % (2. jun–28. sep, 117 dage)
Alle 18 varianter taber efter omkostninger, også før omkostninger (brutto −28 til −161 bp pr. handel). t går fra −4,70 til −0,99.
Højeste t vælges uanset fortegn: **B-K5-H24**. Lukker en time mindst 5 ATR (|luk − åbning| mod ATR fra timen før) fra åbningen, handles imod på næste åbning. Stop 2 ATR, mål 2 ATR, ud efter 24 timer.
Valgperioden: 47 handler, −7,3 %, t −0,99, −85 bp pr. handel, 47 % vindere, største fald 7,3 %.

## Dom: sidste 40 % (28. sep–20. dec, 84 dage), kørt én gang
| Krav | Resultat | |
|---|---|---|
| Netto over nul | −14,2 % | nej |
| t mindst 1,65 | −2,00 | nej |
| Begge halvdele positive | +1,2 % / −15,2 % | nej |
| Positiv uden 5 bedste | −18,8 % | nej |
| Fald under 20 % | 16,0 % | ja |

48 handler, netto −228 bp pr. handel (brutto −200), 35 % vindere, 29 stop / 16 mål / 3 tid, højeste gearing 0,98x.

**Kontrol, tilfældig indgang** (samme udgange, 48 handler, 200 frø): median −2,9 % (5-95 %: −12,1 % til +5,3 %), median −26 bp pr. handel. Varianten var værre end 97,5 % af de tilfældige på netto og værre end alle 200 på bp pr. handel. At handle imod store timer var værre end at gætte.
**BTC køb og hold** i samme periode: −44,5 % i kurs, −46,8 % med omkostninger og funding, største fald 52 %.

## Største svagheder
- Få handler (47 og 48). Valget skete blandt varianter, der alle tabte, så "den bedste" var bare den, der handlede mindst.
- Kun mønter, der stadig er noteret, er med; det gør tallene for pæne, og de er alligevel negative.
- 1h-lys: rammer stop og mål i samme time, tæller stoppet (efter protokollen). Det koster B-varianterne lidt.

Ingen ændringer eller ekstra varianter efter dommen.
