# FTMO-QS Terminal

> **Ansvarsfraskrivelse:** Uafhængigt hobbyprojekt. Ikke tilknyttet, godkendt af eller sponsoreret af FTMO, Bloomberg, TradingView, MetaQuotes eller Twelve Data; navnene bruges kun beskrivende. Repoet indeholder ingen markedsdata. Intet her er investeringsrådgivning, og backtestene viser ingen dokumenteret edge.

Swing-terminal til FTMO-kontoen: trend-pullback-signaler for 10 FX-par, lots efter
buffer-baseret risiko (CPPI), journal, backtest og Monte Carlo af challenge-forløbet.
Port af Pine-scriptene "FTMO-QS" og "FTMO-QS Scanner".

- Live: https://<din-app>.vercel.app (adgangskode i `.env.local` → `TERMINAL_PASSCODE`)
- Hosting: Vercel (region `arn1`), database: et Supabase-projekt (`eu-north-1`)
- Kurser: Twelve Data timebars, samlet til dagsbars med close 17:00 New York

## Sådan hænger det sammen

| Del | Sted |
| --- | --- |
| Signalmotor + backtest (1:1 med `f_engine` i scanneren) | `src/lib/quant/engine.ts` |
| CPPI-sizing, Monte Carlo, statistik | `src/lib/quant/` |
| Timebars → NY-close-dage | `src/lib/data/aggregate.ts`, `src/lib/time.ts` |
| Opdateringsjob (hent → gem → genberegn snapshot) | `src/lib/refresh.ts` |
| Det færdigberegnede øjebliksbillede UI'et viser | `src/lib/snapshot.ts` |
| UI | `src/components/` |
| Skema (RLS lukket, kun server-nøgle) | `supabase/migrations/` |

Vercel Cron kalder `/api/cron/refresh` fire gange pr. hverdag (se `vercel.json`).
Siden starter også selv en opdatering, hvis data er forældede, når den åbnes.
Hver opdatering koster 10 API-credits (gratisplan: 800/dag, 8/minut — derfor ca. 65 s).

## Kommandoer

```bash
npm run dev          # lokal udvikling (bruger .env.local)
npm test             # motor, tidszoner, sizing, Monte Carlo
npm run e2e          # browser-røgtest mod http://localhost:3111 (TERMINAL_PASSCODE= npx next dev -p 3111)
npm run deploy       # udgiv til Vercel

npm run data:fetch   # hent rå timebars til .data/raw (caches på disk)
npm run data:build   # flet til .data/bars.json + valider + backtest i terminalen
npm run data:seed    # læg dagsbars + første snapshot i Supabase
```

## Data

- 2012-11 → 2022-03: åbent datasæt `ejtraderLabs/historical-data` (Apache-2.0, Dukascopy-timebars)
- 2020-01 → nu: Twelve Data timebars (NZDUSD findes kun herfra)
- I overlappet afviger high/low under 1 pip og close 1–3 pips mellem kilderne.
- Twelve Datas egne dagsbars bruges ikke: de lukker ikke kl. 17:00 New York.

Backtesten dækker derfor ca. 2013 → nu, ikke 2004 → nu som i TradingView.

## Forskning (research/)

Strategien evalueres efter en forhåndsregistreret protokol:

- `research/protocol.json` — kandidater, omkostninger, test og karakterskala, forseglet med SHA-256 i `protocol.sha256` før hold-out-data blev hentet.
- `npx tsx scripts/research.ts train` — træningsdata (de 10 par). `holdout` åbner de 10 forseglede par (logges i `holdout-opened.json`).
- `npx tsx scripts/research-round2.ts` — risikostørrelse og univers uden at røre signalet.
- `research/grade.js` — mekanisk karaktergivning efter den låste skala.

Runde 2 (14. nov. 2026): model C1 (z 1,5 · stop 2 ATR · exit SMA7) og 25 % af bufferen pr. handel er standard.
Signalet må ikke ændres igen, før der er nye data — ellers er hold-out-testen ikke længere uafhængig.

Sizing-optimering (14. nov. 2026, kun risikoregler): `npx tsx scripts/optimize-sizing.ts` (fuldt gitter, ~5 min) eller
`… probe` (nu mod ny under tre modelvarianter). Hver måned startes en frisk 100k-challenge på den faktiske historik
(10 par fra 2013, 20 par fra 2020). Krav: 0 FTMO-brud, også når hvert stop koster 1R ekstra. Simulatoren regner nu som
FTMO: dagligt tab måles fra saldoen ved midnat, og pass-TP'en lukker på target inden for dagen.
Resultat: **maks 1 åben handel · 25 % af bufferen** (før 2 % · maks 2). Loftet pr. handel blev først sat til 2,25 %
og i runde 3 rettet til **2,2 %**: et stop med 1R gap koster op til 2,20R inkl. omkostninger (ikke 2,15R), og
2,20 × 2,2 % < 5 % − 0,15 %. `riskBudget` og begge Pine-scripts holder desuden den samlede åbne risiko under
(dagligt loft − 0,15 %) / 2,20, hvis man selv sætter flere åbne handler.

## Runde 3 · ekstern gennemgang (14. nov. 2026)

Plan forseglet før data: `research/protocol-round3.json` (+ `.sha256`). Resultat: `research/results-round3.json`,
åbning logget i `research/fresh-opened.json`. Kør igen: `npx tsx scripts/round3-confirm.ts` (nægter, hvis planen er ændret).
Udforskning på de 20 sete par: `npx tsx scripts/round3-explore.ts diag|variants`.

- **Frisk test (8 par, aldrig set: EURNZD GBPCAD GBPNZD AUDCAD AUDCHF NZDCAD NZDCHF CADCHF, 2020–2026):**
  C1 gav −0,023R (n = 106, t −0,36) → parrene tilføjes IKKE. Samlet out-of-sample (hold-out + friske): +0,039R, t 0,93.
  Alle 28 par: +0,055R, t 1,88. Læs det som: edgen er lille og ikke bevist.
- **Exit SMA9 mod SMA7:** samme retning i alle tre datasæt (træning +0,026R, hold-out +0,016R, friske +0,015R; samlet
  parret t 2,35 over 618 handler), men den forhåndsregistrerede tærskel på de friske par blev ikke nået (t 0,79 < 1,0)
  → exit forbliver SMA7. Kan tages op igen, når der er nye handler; må ikke indføres på de samme data.
- **Afvist efter udforskning (ca. 60 varianter):** kortere/længere tidsstop, andre trend-/SMA-/ATR-længder, volatilitets-
  og ugedagsfiltre, omkostningsfilter, signal-klynger og en konto nr. 2 til oversprungne signaler.
- **Indført (kræver ingen statistik):**
  - *Gap-justerede lots* (`derive.ts`, `gapAwareSizing` i simulatoren): ligger kursen længere fra stoppet end ved
    signalet (weekend-gap), regnes lots ud fra den faktiske afstand. Værste handel i historikken går fra −1,41R til
    −1,09R; gennemsnittet er uændret. Lots sættes aldrig op.
  - *Billigst først*: flere signaler samme dag og kun én plads → tag det med lavest omkostning i R (spread ÷ stop).
  - Pine-scanneren bruger ét valutaopslag pr. valuta (N par + 7 opslag i stedet for 2 × N; TradingViews grænse er 40).
- **Måleusikkerhed:** de rullende challenge-tal afhænger stærkt af, hvilket af flere samtidige signaler der tages
  (≤ 2 år på 20 par: 31–72 % over tilfældige rækkefølger). Brug dem som størrelsesorden, ikke som prognose.

## 20 par og Pine-scripts (14. nov. 2026)

- Terminalen handler `LIVE_SYMBOLS` = de 10 kernepar + de 10 hold-out-par. `SYMBOLS` er stadig forskningens træningssæt.
- Kursopdateringen henter i hold á 8 symboler (Twelve Datas minutgrænse): 20 par ≈ 2 minutter, 20 credits pr. kørsel.
- PINE-SCRIPTS-knappen (eller kommandoen `PINE`) genererer FTMO-QS og FTMO-QS Scanner i det øjeblik, man åbner vinduet,
  ud fra terminalens aktuelle model, par, omkostninger og konto (`src/lib/pine.ts`). Versionen (fx `v2.3-xxxxx`) står i
  vinduet, i scriptets top og i TradingView-tabellen. Filerne i `pine/` er kun et øjebliksbillede til reference.

## Funktionsskærme i Bloomberg-stil (15. nov. 2026)

Skriv en kode i den gule kommandolinje og tryk Enter (`<GO>`). Et par foran koden vælger parret (`EURUSD HP`).
Forslag vises, mens man skriver. Koderne står samlet i `src/lib/functions.ts`, og alle beregninger i `src/lib/screens.ts`.

| Kode | Skærm | Data |
|---|---|---|
| `FXC` | Krydskursmatrix for de 8 valutaer med varmekort (1D–1Å) | snapshot (dollarparrene) |
| `WCRS` | Valutaer rangeret efter afkast mod en basisvaluta eller kurven | snapshot |
| `ECO` | Ugens økonomiske kalender i dansk tid, filter på betydning og egne valutaer | Forex Factorys ugeeksport |
| `CORR` | Fuld korrelationsmatrix (60 dage) | snapshot |
| `HP` | Dagskurser for et par som tabel, CSV-eksport | snapshot (260 dage) |
| `BTST` | Alle modellens handler med filter, statistik og CSV | snapshot (`model`) |
| `PORT` | Journalen pr. par og måned, og mod modellens handel for samme signal (R og slippage i pips) | journal + snapshot |
| `ALRT` | Notifikation ved daglig close (web push) | se nedenfor |

- **Snapshot v7** har alle modelhandler (`model`) og kalenderen (`eco`). Kalenderen hentes højst hver 6. time under
  refresh (`src/lib/data/calendar.ts`), renses som eksterne data (kun kendte felter, faste længder, kun vores valutaer)
  og ligger også i sin egen række (`snapshots.id = 'eco'`), så den overlever at snapshot genopbygges.
- **Ordresedler** viser de næste nøgletal med høj betydning i parrets valutaer (5 døgn frem).
- **Sektion 8 · MARKED**: kommende nøgletal, valutaafkast og funktionsliste.
- **CSV** bruger semikolon og komma som decimaltegn (dansk Excel), og tekst der ligner en formel uskadeliggøres.

### ALRT (notifikationer)

- Slås til pr. enhed i `ALRT`-skærmen. Intet sendes, før brugeren selv har gjort det.
- `public/sw.js` viser beskeden; `src/lib/alerts.ts` bygger den (ordrer med lots og stop, exits, signaler uden plads);
  `src/lib/push.ts` sender den, første gang en ny dag er lukket med endelige kurser (`system_state.alert_day`).
- Abonnementer ligger i `push_subs` (migration `20261115000000_push.sql`). Kun adresser hos kendte push-tjenester accepteres.
- Kræver `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` og `VAPID_SUBJECT` (i `.env.local` og på Vercel).
- På iPhone skal terminalen først føjes til hjemmeskærmen (manifest i `src/app/manifest.ts`).
- Testet: beskedens indhold (enhedstest), kryptering og afsendelse mod en lokal test-tjeneste, og at service workeren viser
  beskeden (browsertest). Det sidste led — en rigtig push-tjeneste til en rigtig enhed — prøves med SEND PRØVEBESKED.

## Nyheder, fasevælger og Launchpad (16. nov. 2026)

| Kode | Hvad | Sted |
|---|---|---|
| `TOP` | Overskrifter fra Bloomberg (markets og economics), investingLive (ForexLive), FXStreet, CNBC, Fed og ECB. Filter på kilde og "kun valuta"; overskrifter om dine valutaer markeres | `src/lib/data/news.ts`, `src/app/api/news/route.ts`, `src/components/news.tsx` |
| `TV` | Live-TV: Bloomberg TV, Sky News, DW, France 24, Al Jazeera, Euronews eller et indsat YouTube-link | `src/components/news.tsx` |
| `FASE` | Skift fase (Challenge → Verification → Funded), evt. med ny balance og fasens anbefalede risikoregler | `PhaseModal` i `src/components/modals.tsx`, `recommendedRules`/`phasePatch` i `src/lib/config.ts` |
| `BLP [1–4]` | Launchpad: egne skærmbilleder med op til 4 × 4 felter | `src/lib/launchpad.ts`, `src/components/Launchpad.tsx` |

- **Nyheder**: kun overskrift, tidspunkt og link til kilden vises (ingen artikeltekst). RSS behandles som utroværdige data:
  tags og styretegn fjernes, links accepteres kun som https til kildens eget domæne, og længder er begrænset. Kilderne
  kaldes højst hvert 3. minut, uanset hvor mange bokse der er åbne (cache i `snapshots.id = 'news'`). Svarer ingen kilder,
  vises de seneste overskrifter. Sektion 9 i standardvisningen viser nyheder og TV side om side.
- **Live-TV** henter intet fra YouTube, før man trykker start (youtube-nocookie, lyden slået fra). Der indsættes aldrig en
  fri adresse i siden: kun kanal-id'er fra listen eller et video-id på 11 tegn, udtrukket af et YouTube-link.
- **Fase**: trinene øverst i risikopanelet viser, hvor kontoen er; klik på dem for at skifte. "Ny konto fra FTMO" sætter
  balancen til kontostørrelsen. Anbefalede regler: Challenge og Verification 3 % loft, 33 % af bufferen, uden gap-sikring
  (67 % af bufferen, når under en tredjedel er tilbage); Funded 2,2 % loft, 25 % af bufferen, gap-sikring til.
- **Launchpad**: skærmbillede 1 = fire charts, 2 = handel, 3 = marked og nyheder, 4 = nyhedsvæg. Vælg antal rækker og
  kolonner, vælg boks (og par for charts) i hvert felt under VÆLG BOKSE, og træk i skillelinjerne (eller brug piletasterne
  på en markeret skillelinje). Layoutet gemmes i browseren (`localStorage` `qs_pad_N`) og deles af vinduer i samme browser.
  NYT VINDUE åbner skærmbilledet som `/?ws=N` i sit eget vindue, der kan trækkes over på en anden skærm. FULD SKÆRM og
  KOMPAKT (skjuler toplinje og kursbånd) giver mere plads. Et chart-felt husker sit eget par; de øvrige bokse følger
  terminalens valgte par. På en telefon stables felterne under hinanden.
- Browsertesten (`npm run e2e`) dækker fasevælgeren på en testkonto, nyheder, TV og Launchpad (træk i skillelinje,
  genindlæsning, valg af bokse, direkte adresse, telefonbredde).

## Brugere, invitationer og LinkedIn (16. nov. 2026)

- **Ejer** logger ind med `TERMINAL_PASSCODE` ("Ejer-login"). **Inviterede brugere** har brugernavn + egen adgangskode (scrypt) og
  ser kun deres egne konti, handler og enheder. Ejerens data har `user_id = null`. Afgrænsningen ligger i `repo(uid)` (`src/lib/repo.ts`).
- **INVITÉR** (kun ejer) laver et engangslink `/register?invite=KODE` (14 dage). Kun kodens hash gemmes (`invites`).
- **/register**: invitation → profil (navn, brugernavn, adgangskode, billede) → FTMO-konto (størrelse, fase, type, balance) → bekræft.
  Profilbilledet beskæres i browseren til 160 px JPEG og gemmes som data-URL i `users.avatar` (aldrig en fremmed adresse).
- **LinkedIn** (valgfrit, OpenID Connect): sæt `LINKEDIN_CLIENT_ID` og `LINKEDIN_CLIENT_SECRET`, og tilføj
  `https://<din-app>.vercel.app/api/linkedin/callback` som redirect-URL i LinkedIn-appen (produkt: "Sign In with LinkedIn using
  OpenID Connect"). Giver login, og navn/billede ved registrering og under PROFIL. Uden nøglerne vises knapperne ikke.
- Skema: `supabase/migrations/20261116000000_users.sql` (kun tilføjelser). Kode: `src/lib/users.ts`, `src/lib/linkedin.ts`,
  `src/app/register/`, `src/app/api/{register,invite,linkedin}/`, `src/components/{profile,avatar}.tsx`.
- Kildekoden blev 16/11 gendannet fra Vercel-deploymentet; `scripts/`, `tests/` og de ældre migrationer var ikke med.

## Aktier (16. nov. 2026)

| Kode | Skærm |
|---|---|
| `IMAP` | Varmekort: aktier som felter efter markedsværdi (skøn), farvet efter afkast, samlet pr. branche |
| `EQS` | Screener: sortér på alle kolonner; filtrér på branche, SMA200, RSI og 52 ugers høj/lav; søg |
| `SECT` | Brancher rangeret efter vægtet afkast i alle perioder |
| `MOV` | Største stigninger/fald, usædvanlig volumen, 52-ugers yderpunkter |
| `DES AAPL` | Én aktie: lyschart med SMA50/200 og volumen, nøgletal, afkast mod branchen |

- Kontrakt mellem data og skærme: `src/lib/equity/types.ts`. Skærme: `src/components/equity.tsx`, visningslogik (sortering,
  farver, treemap): `src/lib/equity/view.ts`. Data, univers (124 amerikanske aktier), ruter og cron: `src/lib/equity/{universe,source,build}.ts`,
  `src/app/api/equity/`.
- Kilde: Twelve Data gratisplan, dagskurser. Ingen regnskabstal (P/E og udbytte er altid null, og kolonnerne skjules).
  Markedsværdi er et skøn (antal aktier × kurs). Lokal udvikling læser `.data/equity.json`.
- Varmekortets højde styres af CSS og må ikke afhænge af den målte bredde (gav en uendelig målesløjfe).
