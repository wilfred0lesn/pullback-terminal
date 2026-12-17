# FTMO-QS til MetaTrader 5

Eksperten er en porte af signalet C1 fra `src/lib/quant/engine.ts`. Den kører på ét chart og læser hele par-listen. Runde 1–5 fandt ingen påvist edge. Tallene fra et backtest er ikke en grund til at handle.

Filerne i `mt5/` kopieres samlet til `MQL5/Experts/FTMO-QS/` i terminalen. Include-stierne er relative til den mappe (`Engine.mqh`, `Sizing.mqh`, `Guard.mqh`, `Symbols.mqh`, `Session.mqh`).

## SIGNAL_ONLY er standard

`SIGNAL_ONLY` placerer, ændrer og lukker ingen ordrer. Det gælder også et stop, der mangler, og tabsikringens lukning. Spærringen sidder inde i `SendMarket`, `CloseTicket` og `EnsureStop`, før `Buy`, `Sell`, `PositionClose` og `PositionModify`. Kaldene ovenfra tjekker tilstanden en gang til.

`AUTO` på en konto, der ikke er demo, bliver afvist, medmindre **Tillad AUTO på live** er slået til. `CONFIRM` viser to knapper på chartet. I Strategy Tester har `CONFIRM` ingen knap og kører derfor som `SIGNAL_ONLY`.

## Hvad den gør

Hver handelsdag lukker kl. 17:00 New York. Dagen bygges af timebars, ikke af brokerens D1. Timebarernes åbningstid læses som FTMO-servertid (GMT+2, GMT+3 i europæisk sommertid) og skæres derefter ved 17:00 New York, også i de uger hvor USA og Europa skifter ur på forskellige søndage. Vægen i timen 17:00–18:00 New York klippes ned til kroppen, som i terminalens `aggregateDays`. Isolerede fejlticks fra `src/lib/data/clean.ts` fjernes ikke.

Beslutningen tages på første tick på eller efter kl. 18:00 New York, på den bar der lukkede kl. 17:00. Mellem kl. 17:00 og 18:00 New York sendes ingen ordre: hverken entry, exit, stop-ændring eller fladning.

Tabsikringen er ikke en undtagelse. Den lukker heller ikke i den time. En markedslukning dér betaler det brede spread og kan selv udløse det brud, sikringen vil undgå. Første tick efter kl. 18:00 lukker den, hvis egenkapitalen stadig er inde i marginen. Krydser egenkapitalen gulvet i selve timen, kan bruddet allerede være registreret, før eksperten må lukke.

Signalet, stoppet og exit-testen er C1. Fyldet er senere end i `engine.ts`: motoren dér fylder ved næste dags åbning (17:00 New York). Eksperten sender ordren efter kl. 18:00 med vilje.

Reglerne, uændrede:

- Regime er gårsdagens TSMOM-score, gennemsnit af tre led på 20, 60 og 120 dage, hver delt med volatiliteten og kørt gennem tanh. Tærsklen er 0,3.
- Long når regimet er over 0,3 og z er under −1,5. Short når regimet er under −0,3 og z er over 1,5. z er (close − SMA10) / ATR(20). Pullbacket ligger mod trenden.
- Stoppet er 2 × ATR(20) fra signalets close. Det flyttes ikke, og det trails ikke.
- Exit når close er over SMA7 i en long, eller under SMA7 i en short. Det er ikke et kryds: det er nok, at close er på den side.
- Tidsstop når der er gået 10 barer fra fyldningsbaren (`i - fill >= 10`).
- Højst én åben handel. Et par pr. valuta pr. retning, når den indstilling er slået til.
- På en bar hvor stop og et nyt signal begge kan ske, testes stoppet først. Et stop udelukker ikke et nyt signal på samme close. En mean-exit eller et tidsstop gør.

Risikoindstillingerne er ikke ændret i denne port: 67 % af bufferen, loft 3 % af kontostørrelsen, højst én åben handel, gap-stress fra. Gap-stress er en indstilling og står fra, som i udkastet.

## Strategy Tester

Ja. Eksperten kan køre i Strategy Tester.

- `SIGNAL_ONLY` (standard) sender ingen ordrer. Signalerne skrives i journalen.
- `AUTO` kan sende ordrer, fordi tester-kontoen er en demokonto.
- `CONFIRM` bliver til `SIGNAL_ONLY`.
- Der skal være et tick på eller efter kl. 18:00 New York. Kør testen på H1 eller lavere. På D1 ligger tickene i rollover-timen, og dagen bliver sprunget over.
- Dagsbarerne bygges af H1, så terminalen skal have timehistorik. Testeren simulerer kun ticks på chart-symbolet. Ordrer på de andre par er ikke et pålideligt backtest.
- I testeren følger uret den simulerede servertid, omregnet med FTMO-reglen GMT+2/+3. `TimeGMT()` bruges ikke dér, fordi den på nogle builds viser computerens ur og ikke testens ur.

MetaEditor-kompilering står i pull requesten. En fil i git er ikke det samme som et kompileringslog.

## Inputs

### 1. Signal (C1)

| Input | Standard | Betydning |
| --- | --- | --- |
| TSMOM lookback 1 | 20 | Første led i regime-scoren |
| TSMOM lookback 2 | 60 | Andet led |
| TSMOM lookback 3 | 120 | Tredje led |
| Volatility window | 60 | Populations-standardafvigelse af log-afkast |
| Regime threshold | 0,3 | Trend skal være mindst så stærk |
| Pullback SMA | 10 | Middel til z |
| Pullback depth | 1,5 | z mod trenden, i ATR |
| ATR length | 20 | Wilder-ATR |
| Catastrophe stop | 2,0 | Stopafstand i ATR |
| Exit when close crosses SMA | 7 | Exit-SMA. Koden tester close mod SMA, ikke et kryds |
| Time stop | 10 | Barer fra fyldning |

### 2. Risiko og størrelse

| Input | Standard | Betydning |
| --- | --- | --- |
| Account size | 10000 | Kontostørrelse i kontovaluta. Gulv og lofter regnes heraf |
| Profit target | 5 | Mål i procent. 0 slår det fra |
| Max loss | 10 | Største tab i procent af kontostørrelsen |
| Max daily loss | 5 | Dagligt tab i procent af kontostørrelsen |
| Safety margin | 15 | Ekstra margin over gulvet, i kontovaluta |
| Target buffer | 5 | Ekstra afstand på profitmålet, i kontovaluta |
| Risk per trade | 67 | Procent af bufferen pr. handel |
| Cap | 3 | Loft pr. handel, procent af kontostørrelsen |
| Gap stress cap | false | Gap-stress. Fra |
| Max notional / equity | 10 | Største nominelle eksponering delt med egenkapital |
| Lot step | 0,01 | Lot-trin. Brokerens trin vinder, hvis det er grovere |
| Max open trades | 1 | Højst én åben handel |
| One open trade per currency per direction | true | Én retning pr. valuta |
| Attach the verification target as a TP | true | Læg profitmålet på som take-profit |
| Close when equity reaches the target | true | Luk når egenkapitalen når målet |
| Shrink lots on a gap | true | Mindre lot, hvis fyldet er længere fra stoppet end planlagt |
| Sizing balance | 0 | 0 bruger kontoens balance |
| Day-start balance | 0 | 0 forsøger at genopbygge midnatsbalancen i Prag |
| Cost/side for pairs not in the table | 0,8 | Omkostning i pips pr. side, kun til rangordning |

### 3. FTMO-vagt

| Input | Standard | Betydning |
| --- | --- | --- |
| Flatten before a daily or max-loss breach | true | Luk egne positioner, når egenkapitalen er inde i marginen. Ikke i timen 17:00–18:00 New York |
| Also flatten positions this EA did not open | false | Luk også andres positioner. Fra |

### 4. Udførelse

| Input | Standard | Betydning |
| --- | --- | --- |
| Mode | SIGNAL_ONLY | `SIGNAL_ONLY`, `CONFIRM` eller `AUTO` |
| Allow AUTO on a non-demo account | false | Kræves før `AUTO` på en live-konto |
| Magic number | 20261208 | Kun positioner med dette nummer lukkes af eksperten |
| Max slippage | 30 | Afvigelse i points |
| Send entries only this long after 18:00 New York | 120 | Minutter. Exit sendes stadig senere. 0 betyder kun de første 5 sekunder |
| CONFIRM button timeout | 30 | Minutter, før knappen udløber |
| Guard timer | 10 | Sekunder mellem vagttjek |
| New York daily bars to replay | 8000 | Lukkede New York-dage i afspilningen. Minimum 300 |
| Write MQL5/Files/FTMO-QS.log | true | Journalfil i terminalens `MQL5/Files` |

### 5. Symboler

| Input | Standard | Betydning |
| --- | --- | --- |
| Pairs | EURUSD, GBPUSD, USDJPY, AUDUSD, USDCAD, USDCHF, NZDUSD, EURJPY, GBPJPY, EURGBP, EURCHF, EURAUD, EURCAD, GBPCHF, GBPAUD, AUDNZD, AUDJPY, CADJPY, CHFJPY, NZDJPY | Par der scannes |
| Broker suffix | tom | For eksempel `.m` eller `+` |
| Ignore the list and use this chart only | false | Brug kun chartets symbol |

## Dagligt tab

FTMO nulstiller det daglige tab ved midnat Europe/Prague. Det ur er ikke det samme som 17:00 New York. Gulvet er dagens startbalance minus 5 % af kontostørrelsen, plus sikkerhedsmarginen, og det samlede tabgulv er 10 % af kontostørrelsen. Kan startbalancen ikke genopbygges, blokeres nye handler, indtil den kan. **Day-start balance** overskriver kun den aktuelle Prag-dag.
