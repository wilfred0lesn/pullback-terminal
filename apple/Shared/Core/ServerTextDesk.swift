// Engelske udgaver af serverens danske tekster om aktier, egne handler og krypto.
// En lang note er bygget af faste sætninger med tal i. Hver sætning oversættes for sig, og en ukendt sætning bliver stående på dansk:
// den vises hellere uoversat end gættet. apple/Tests/gen-desk.ts samler teksterne, og testen kræver dem alle oversat.
import Foundation

extension ServerText {
    /// Overskrifter, navne på tal og korte fejl
    static let desk: [String: String] = [
        // Fejl fra ruterne
        "Ukendt symbol": "Unknown symbol", "Kunne ikke hente aktiedata": "Stock data could not be loaded", "Kunne ikke hente kurser": "Prices could not be loaded",
        "Kunne ikke beregne analyserne": "The analyses could not be calculated", "Kunne ikke hente listen": "The list could not be loaded", "Kunne ikke gemme listen": "The list could not be saved",
        "Kunne ikke hente dine handler": "Your trades could not be loaded", "Kun ejeren": "Only the owner can see this", "Ugyldige dage": "Invalid days", "Ugyldig adresse": "Invalid address",
        "Kurserne kunne ikke hentes": "The prices could not be loaded", "Nationalbanken svarer ikke. Prøv igen om lidt.": "The Danish central bank is not answering. Try again shortly.",
        "Solana-netværket beder os vente. Prøv igen om et minut.": "The Solana network asks us to wait. Try again in a minute.", "Solana svarer ikke lige nu": "Solana is not answering right now",
        "Transaktionen kunne ikke læses. Slå den op selv": "The transaction could not be read. Look it up yourself", "Transaktionen mislykkedes, men kostede gebyr": "The transaction failed but still cost a fee",
        // Paneler
        "Afkast og drawdown": "Return and drawdown", "Markedsrisiko mod SPY": "Market risk against SPY", "Volatilitet og GARCH-prognose": "Volatility and GARCH forecast", "Fordeling og halerisiko": "Distribution and tail risk",
        "Sharpe med usikkerhed": "Sharpe with uncertainty", "Trend og random walk-test": "Trend and random walk test", "Volatilitetsregime (HMM)": "Volatility regime (HMM)", "Watchlist-struktur (PCA)": "Watchlist structure (PCA)",
        // Tal
        "1 måned": "1 month", "3 måneder": "3 months", "6 måneder": "6 months", "År til dato": "Year to date", "1 år": "1 year", "Maks. drawdown": "Max drawdown", "Nuværende drawdown": "Drawdown now", "Dage siden top": "Since the high",
        "Alpha (år)": "Alpha (year)", "Korrelation": "Correlation", "R² (andel forklaret af SPY)": "R² (share explained by SPY)", "Idiosynkratisk vol": "Idiosyncratic vol",
        "Realiseret vol 3 mdr.": "Realised vol, 3 months", "Betinget vol nu": "Conditional vol now", "Prognose 1 dag": "Forecast, 1 day", "Prognose 5 dage": "Forecast, 5 days", "Prognose 21 dage": "Forecast, 21 days",
        "Yang-Zhang vol 3 mdr.": "Yang-Zhang vol, 3 months", "α · β (persistens)": "α · β (persistence)", "Realiseret 21d": "Realised 21d", "GARCH betinget": "GARCH conditional",
        "VaR 95 % (1 dag)": "VaR 95% (1 day)", "ES 95 %": "ES 95%", "VaR 99 %": "VaR 99%", "ES 99 %": "ES 99%", "Skævhed": "Skewness", "Sharpe (år)": "Sharpe (year)", "P(sand Sharpe > 0)": "P(true Sharpe > 0)", "År for SE ±0.25": "Years for SE ±0.25",
        "Momentum 12-1 mdr.": "Momentum 12-1 months", "Afstand til SMA200": "Distance to SMA200", "p-værdi (robust z)": "p-value (robust z)",
        "P(urolig tilstand) i dag": "P(turbulent state) today", "Vol i rolig tilstand": "Vol in the calm state", "Vol i urolig tilstand": "Vol in the turbulent state", "Forventet varighed, urolig": "Expected length, turbulent",
        "Forventet varighed, rolig": "Expected length, calm", "P(urolig)": "P(turbulent)", "Komponenter over støj": "Components above noise", "Dage i beregningen": "Days in the calculation", "indeks": "index",
        // Hjælpetekster
        "intet interval: én dags udsving er for støjende": "no interval: a single day is too noisy", "tab overskredet ca. 1 dag ud af 20": "loss exceeded on about 1 day in 20", "gennemsnitstab de dage": "average loss on those days",
        "0 = normalfordeling": "0 = normal distribution", "data der skal til for et interval på ±0.5": "data needed for an interval of ±0.5", "i ATR(14)": "in ATR(14)",
    ]

    /// Sætninger og faste bidder med tal i
    static let deskSentences: [(NSRegularExpression, String)] = [
        (#"^over (\d+) dage$"#, "over $1 days"),
        (#"^Percentil \(([\d.]+) år\)$"#, "Percentile ($1 years)"),
        (#"^(PC\d) forklarer$"#, "$1 explains"),
        (#"^grænse λ > ([\d.]+)$"#, "limit λ > $1"),
        (#"^(\S+) dagsafkast %$"#, "$1 daily return %"),
        (#"Kræver mindst (\d+) handelsdage; der er (\d+) \(mangler (\d+)\)\."#, "Needs at least $1 trading days; there are $2 ($3 missing)."),
        (#"Kræver mindst 3 aktier med ≥ 60 fælles handelsdage\."#, "Needs at least 3 stocks with ≥ 60 trading days in common."),
        (#"Historiske afkast\. De siger intet om fremtidige afkast\."#, "Historical returns. They say nothing about future returns."),
        (#"Kurser er splitjusteret, men ikke udbyttejusteret: alle afkast er kursafkast uden udbytte \(for udbyttebetalende aktier undervurderes totalafkastet typisk 0\.5–3 % om året\)\."#,
         "Prices are adjusted for splits but not for dividends: all returns are price returns without dividends (for dividend stocks the total return is typically understated by 0.5–3% a year)."),
        (#"Data så ujusterede ud: "#, "The data looked unadjusted: "),
        (#" er justeret automatisk\."#, " was adjusted automatically."),
        (#"Benchmark \(SPY\) mangler\."#, "The benchmark (SPY) is missing."),
        (#"Beta: hvor meget aktien typisk bevæger sig, når SPY bevæger sig 1 %\."#, "Beta: how much the stock typically moves when SPY moves 1%."),
        (#"Alpha er næsten aldrig statistisk forskellig fra 0"#, "Alpha is almost never statistically different from 0"),
        (#"\(heller ikke her: intervallet indeholder 0\)"#, "(nor here: the interval contains 0)"),
        (#"Seneste (\d+) dage, robuste \(HC1\) standardfejl\."#, "Latest $1 days, robust (HC1) standard errors."),
        (#"GARCH-modellen konvergerede ikke til et brugbart fit \(fx ingen målbar volatilitetsklyngning\)\. Ingen prognose vises\."#, "The GARCH model did not converge to a usable fit (e.g. no measurable volatility clustering). No forecast is shown."),
        (#"volatilitet klumper sig og vender hurtigt tilbage mod sit gennemsnit"#, "volatility clusters and returns quickly to its average"),
        (#"volatilitet klumper sig og vender langsomt tilbage mod sit gennemsnit"#, "volatility clusters and returns slowly to its average"),
        (#"\(halveringstid (\d+) dage\)"#, "(half-life $1 days)"),
        (#"\(halveringstid n/a\)"#, "(half-life n/a)"),
        (#"Båndet \(5–21 dage\) er 95 % af simulerede udfald for den realiserede vol, ikke en garanti\."#, "The band (5–21 days) is 95% of simulated outcomes for realised vol, not a guarantee."),
        (#"Historisk VaR/ES på dagsafkast \(seneste (\d+) dage\)\."#, "Historical VaR/ES on daily returns (latest $1 days)."),
        (#"Afkastene er tydeligt ikke normalfordelte: halerne er federe, end normalfordelingen \(grå\) forudsiger\."#, "The returns are clearly not normally distributed: the tails are fatter than the normal distribution (grey) predicts."),
        (#"Sharpe over ([\d.]+) år \(rente sat til 0\)\."#, "Sharpe over $1 years (interest rate set to 0)."),
        (#"Standardfejlen \(Mertens\) tager højde for skævhed og fede haler\."#, "The standard error (Mertens) accounts for skewness and fat tails."),
        (#"Intervallet viser, hvor lidt få års data siger om den "sande" Sharpe\."#, "The interval shows how little a few years of data say about the \"true\" Sharpe."),
        (#"Variance ratio > 1 betyder, at afkast har haft tendens til at fortsætte, og < 1, at de har haft tendens til at vende\."#, "A variance ratio > 1 means returns have tended to continue, and < 1 that they have tended to reverse."),
        (#"Her kan random walk ikke afvises \(p > 0\.05\)\."#, "A random walk cannot be rejected here (p > 0.05)."),
        (#"Tester 7 horisonter: enkelte lave p-værdier kan være held\."#, "This tests 7 horizons: single low p-values can be luck."),
        (#"Modellen fandt ikke to tydeligt adskilte regimer \(eller konvergerede ikke\), så der vises intet regime\."#, "The model did not find two clearly separate regimes (or did not converge), so no regime is shown."),
        (#"To skjulte tilstande \(rolig/urolig\) fittet på ([\d.]+) års dagsafkast\."#, "Two hidden states (calm/turbulent) fitted on $1 years of daily returns."),
        (#"Sandsynligheden er filtreret \(bruger kun data til og med hver dag\)\."#, "The probability is filtered (uses only data up to and including each day)."),
        (#"Beskrivende, ikke et handelssignal\."#, "Descriptive, not a trading signal."),
        (#"PC1 er typisk "markedet": hvor meget aktierne bevæger sig sammen\."#, "PC1 is typically \"the market\": how much the stocks move together."),
        (#"Kun (\d+) af (\d+) komponenter ligger over støjgrænsen \(Marchenko-Pastur\); resten kan ikke skelnes fra tilfældighed med (\d+) dage\."#,
         "Only $1 of $2 components are above the noise limit (Marchenko-Pastur); the rest cannot be told from chance with $3 days."),
        // Min kant
        (#"For få handler til at kende din kant: (\d+) handler med kendt risiko \(mindst (\d+) skal der til, og først ved flere hundrede bliver tallet sikkert\)\."#,
         "Too few trades to know your edge: $1 trades with known risk (at least $2 are needed, and the number only becomes reliable at several hundred)."),
        (#"(\d+) handel\(er\) har SL flyttet til break-even eller i plus\. Filen har kun det sidste SL, så den oprindelige risiko kendes ikke, og handlen er udeladt af R\."#,
         "$1 trade(s) had the stop moved to break-even or into profit. The file only has the last stop, so the initial risk is unknown and the trade is left out of R."),
        (#"R regnes med det SL, der står i filen \(det sidste\)\. Er SL strammet undervejs, bliver R for den handel overvurderet\."#, "R uses the stop in the file (the last one). If the stop was tightened along the way, R for that trade is overstated."),
        (#"(\d+) % af gevinsterne kommer fra de 3 største handler\. Resultatet hviler på få handler\."#, "$1% of the profit comes from the 3 largest trades. The result rests on few trades."),
        (#"Antagelse om tidszoner: filens tider læses som (\S+) \(MT5-platformtid\) og gemmes i UTC; det daglige tabsloft nulstilles ved midnat (\S+)\. Kan ændres på kontoen\."#,
         "Time zone assumption: the file's times are read as $1 (MT5 platform time) and stored in UTC; the daily loss limit resets at midnight $2. This can be changed on the account."),
        (#"Ingen konto valgt: regnet med en 10k-konto i fase 1 \(5 % dagligt tab, 10 % maks tab\)\."#, "No account chosen: calculated with a 10k account in phase 1 (5% daily loss, 10% max loss)."),
        (#"For få handler til at kende din kant \((\d+)\)\. Tabellen viser, hvad der sker HVIS din historik er repræsentativ, ikke hvad du kan forvente\."#,
         "Too few trades to know your edge ($1). The table shows what happens IF your history is representative, not what you can expect."),
        (#"(\d+) handler med kendt risiko, gennemsnit (\S+)R, ca\. ([\d.]+) handler pr\. måned\."#, "$1 trades with known risk, average $2R, about $3 trades a month."),
        (#"Hver handel risikerer en fast procent af kontostørrelsen\. Edge 50 % er standardbuddet, fordi få handler næsten altid overvurderer kanten\. Edge 0 % viser, hvad held alene giver\."#,
         "Each trade risks a fixed percentage of the account size. Edge 50% is the standard estimate, because few trades almost always overstate the edge. Edge 0% shows what luck alone gives."),
        (#"Handler i samme dag simuleres én ad gangen \(ikke samtidigt\), og FTMO's minimum på 4 handelsdage er ikke modelleret\."#,
         "Trades on the same day are simulated one at a time (not simultaneously), and FTMO's minimum of 4 trading days is not modelled."),
    ].map { (try! NSRegularExpression(pattern: $0.0), $0.1) }
}
