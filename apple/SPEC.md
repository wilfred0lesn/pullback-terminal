# Native app: fælles aftale

Mål: rigtige apps til macOS og iPhone/iPad. Alle skærme er native SwiftUI. Ingen webside vises i appen.
Lab og Simulators er også native. Intet i navigationen åbner en webside.

## Faste regler
- KUN læsning. Ingen kode må handle, ændre konti, starte /api/refresh eller røre MT5. Login/logout er eneste POST.
- Appen genberegner aldrig buffer, tabsgrænser eller sandsynligheder for kontoen. Undtagelser: lotberegneren, som er en tro port af src/lib/lotcalc.ts,
  og simulatorerne, som regner på modellens gamle handler og aldrig bruges til råd om en ny handel. Status på en kandidat i Lab er altid serverens.
- Al brugertekst i appen er på engelsk. Serveren sender stadig dansk: alt fra den (`message`, `captions`, `why`, `adviceDk`, `lastError`, login-fejl)
  vises gennem `ServerText.english(_:)` eller `section.text`. Oversatte forbehold skal beholde hele deres betydning, og tal og tider bevares.
  En ukendt tekst vises, som den er; den skjules eller gættes aldrig. Gammel eller manglende data skal kunne ses.
- Repoet er OFFENTLIGT: ingen live-URL, navne, e-mail, kontonumre, nøgler eller hjemmemappe-stier i committede filer.
  Serveradressen læses fra Info.plist-nøglen `QSServerURL`, som build-scriptet fylder fra `apple/.server-url` (gitignored).
  Er den tom, spørger login-skærmen om adressen. Kun https (http kun for localhost).
- Session = cookien `qs_session` (httpOnly, 30 dage) fra POST /api/login. Gemmes i Keychain, aldrig i UserDefaults eller filer.
  Adgangskoden gemmes ALDRIG. 401 → log ud og vis login. 429 → vent Retry-After.
- Webvisningen (`TerminalWebView`) er ikke længere i navigationen, men reglerne gælder, hvis den bruges igen, og `TerminalWebStore.follow` sletter stadig dens cookie ved log ud og 401. Kun terminalens egen vært i appen (`WebRules`, brugt af `WebPage.NavigationDeciding`); andre links åbnes i systemets browser. Ingen JS-broer:
  siden kan ikke kalde ind i appen. Appen lægger to små scripts ind: ét gør `window.open` til et almindeligt link og husker navnet på filer, siden laver, og ét skjuler terminalens egen bjælke (`WebRules.hideHeader`), så der aldrig er to menuer.
- `Screen` er alle skærme, `ScreenGroup` sidebjælkens grupper og `Hub` de fem faneblade. De står i Contract.swift, og en test holder dem ens.
- Kald aldrig noget `WebPage`; det navn er WebKits.
- Engelsk brugertekst: naturligt, almindelige bogstaver, korte sætninger. Danske kommentarer som i resten af repoet.
- Ingen tredjepartspakker i apple/.

## Teknik (vigtigt)
- Xcode 27 er installeret. Projektet laves af XcodeGen ud fra `project.yml` (`apple/scripts/generate-xcode.sh`) og bygges med xcodebuild.
  CI bruger Xcode 26.6, så nyt fra SDK 27 skal have `#if compiler` eller undgås.
- Min. iOS 26 og macOS 26, uden reserveløsninger til ældre systemer. `SWIFT_VERSION` 6.2 (sprogtilstand 6) med "approachable concurrency":
  en async-funktion bliver på kalderens aktør, medmindre den er mærket `@concurrent`. JSON læses `@concurrent` i LiveAPI.
- Tilstand er `@Observable`. Den ejes af `@State` (eller et fast `shared`) og læses med `@Environment(Type.self)`; bindinger laves med `@Bindable`.
  Brug IKKE ObservableObject/@Published. En `@State`-startværdi kan blive lavet flere gange, så den skal være billig.
- Observation kan slå hurtige skift sammen. Oprydning ved log ud og sammenligning af gamle og nye tal går derfor gennem `AppModel.listen`, som kaldes straks.
- En visning uden eget ur bruger `model.now`, ikke `Date()`: så regnes den om efter hvert forsøg på at hente, også når det fejler.
- Animerede tegninger bruger `@Animatable`; det, der ikke skal glide, mærkes `@AnimatableIgnored`.
- Begge apps skal bygge uden advarsler.
- Glas er kun systemets egne linjer: faneblade, `tabViewBottomAccessory`, sidebjælke og værktøjslinje. Giv dem ingen egen baggrund, og brug aldrig `.glassEffect` på indhold.
  Rullende skærme har `.scrollEdgeEffectStyle(.soft, for: .top)`. På iOS er skærmene `.hard` dér, hvor der ligger noget under linjen, og lister `.hard` forneden, så store ord og tal ikke skinner igennem. Noget fast øverst sættes med `.safeAreaBar`, ellers virker udtoningen ikke.
- Alt ligger i ét modul: macOS = Shared/** + macOS/**, iOS = Shared/** + iOS/**. Shared skal kompilere på begge; brug #if os(...).

## AppModel (apple/Shared/Core/AppModel.swift, ejes af Kerne)
```swift
@MainActor @Observable final class AppModel {
  enum Phase: Equatable { case needsServer, loggedOut, loggedIn }
  private(set) var phase: Phase
  private(set) var isOwner: Bool            // mt5() svarer 403 → false
  private(set) var dashboard: Dashboard?
  private(set) var mt5: Mt5Watch?
  private(set) var news: NewsData?
  private(set) var lastUpdated: Date?       // sidste vellykkede dashboard-hentning
  private(set) var notice: String?          // engelsk fejl/ventetekst, nil når alt er godt
  private(set) var loading: Bool
  var selectedAccountId: String?
  private(set) var serverURL: URL?
  var now: Date { get }                                // til visninger uden eget ur
  func listen(_ f: @escaping (Change) -> Void)         // phase, dashboard og mt5, straks ved hver ændring
  var selectedAccount: DashboardAccount? { get }       // valgt konto, ellers den første
  init()                                               // rigtig API
  init(api: TerminalAPI)                               // til test
  static func demo() -> AppModel                       // indbygget testdata, ingen netværk, phase loggedIn
  func setServer(_ text: String) -> Bool               // false = ugyldig adresse
  func login(username: String?, passcode: String) async -> String?   // nil = ok, ellers fejl på engelsk
  func logout() async
  func refresh() async                                 // dashboard + mt5
  func refreshNews() async
  func setActive(_ active: Bool)                       // start/stop polling (dashboard 60 s, mt5 15 s, nyheder 180 s)
  func sessionCookie() -> HTTPCookie?                  // til webvisningen
}
```
Rene hjælpere i Shared/Core (Kerne ejer): `mt5Problem(_:now:)`, `LotCalc`, `Pairs`, `Fmt` (engelsk format: usd "$9,640.00", signedUsd, pct "24%", share, r "+0.35R", countdown, age, day "Mon 7 Dec"; price og lots uden tusindkomma som i MT5; tider er 24-timers dansk tid, "23:00"; kurser læses med Fmt.parse, beløb med Fmt.parseMoney, og begge tager komma og punktum), `ServerText`,
og `AlertRules.events(old:new:oldMt5:newMt5:now:) -> [AppAlert]` (AppAlert: id, title, body) for nye signaler, positioner der skal lukkes, og MT5 der ikke kan handle.

## Desk (apple/Shared/Core/Desk.swift): Stocks, Crypto, My Edge og Token Usage
- `model.desk` har ét `Remote<Value>` pr. kald: `value`, `problem`, `loading`, `fetchedAt`. Hentes, når skærmen åbnes, og højst hvert femte minut; ⌘R henter altid. Ingen fast takt.
- En fejl beholder de gamle tal og rører ikke dashboardet. 401 logger ud. Alt ryddes ved log ud, og et sent svar til den forrige bruger smides væk.
- Afkodningen er tilgivende (`Decoding.swift`): et ukendt felt eller en ødelagt række springes over. Handler, der ikke kan læses, tælles og nævnes. Tokens er strenge: en dag, der mangler, ville give en forkert sum.
- Endpoints, alle GET: `/api/equity/{snapshot,watchlist,analysis,bars}`, `/api/crypto/{rates,sol-price,solana,balance}`, `/api/personal` og siden `/tokens`.
  Der findes intet API til tokens, så `TokenPage` læser tallene i sidens indlejrede data. Skifter formatet, siger skærmen det. Data har ikke model, funktion eller pris.
- `/api/personal` har et valgfrit felt, `current`: de konti, der handles på nu. Mangler det, er serveren ældre; er det null, kunne kontiene ikke læses. Appen skelner. Dom og interval er serverens, og `EdgeDiff` viser aldrig bedre/værre uden 30 handler på hver side.
  `EdgeCompare.swift` trækker kun fra og skriver ud. Forskel = nuværende minus importeret, regnet før afrunding. Faldet står med minus. Skærmen åbner på den første konto med lukkede handler, som nettet gør, ikke på den konto, der er valgt i appen.
- Krypto-robotternes konti findes kun i browseren. Appen viser regler og udgifter (`CryptoBot`, `CryptoFee`), som skal følge src/lib/crypto.
- Wallet: kun en offentlig adresse, på enheden. Alt, der ligner en nøgle eller seed phrase, afvises, før det gemmes eller sendes.
- `Phantom.swift` (iPhone): Connect Phantom beder via Phantoms deeplink om den offentlige adresse. Sessionen kasseres. Ingen kode må bede om en underskrift.
- `Tests/gen-desk.ts` laver testens svar og tekster med den rigtige TypeScript. `test.sh` fejler, når serverens form eller tekster er ændret.

## Skærme (apple/Shared/Screens, ejes af Skærme)
`ScreenView(screen: Screen)` vælger skærm; den er den eneste vej ind i dem fra skallerne. Skærmene har aldrig deres egen menu, og detaljer åbnes med `navigationDestination`. `StatusStrip()` (kun iPhone og smalle iPad-vinduer: dommens ord og tallenes alder) ligger over fanebladene. Alle bruger `@Environment(AppModel.self) private var model`.
`TerminalWebView(path: String)` (apple/Shared/Screens/TerminalWebView.swift, ejes af macOS-skal) virker på begge platforme.
`Notifier` (apple/Shared/Core/Notifier.swift, ejes af iOS-skal): `static let shared`, `func requestPermission() async -> Bool`, `func send(_ alerts: [AppAlert])`.

## Lab og Simulators
- Data: `GET /api/lab`, `GET /api/lab/surface` og `GET /api/snapshot` (kun for indloggede). `Desk.market` er fælles for Lab og simulatorerne og hentes højst én gang i timen, fordi modellen kun regnes om én gang i døgnet.
- `Shared/Core/Market.swift` læser snapshottet, `Lab.swift` kandidater og overflade. `Blind.swift`, `TimeMachine.swift` og `Luck.swift` er tro porte af src/lib/blind.ts, timemachine.ts og luck.ts, også de tilfældige tal bit for bit.
  Ændres en af dem på serveren, fejler `gen-research.ts --check` i test.sh. Så skal porten rettes og fixtures laves igen, ikke omvendt.
- `Round4.swift` er resultatet af runde 4. Det er forseglet og sendes ikke af API'et, så appen har en kopi, som testen holder op mod research/results-round4-insample.json.
- Serveren sender ikke kontoens egne `kCush` og `capPct`. Tidsmaskinen foreslår derfor terminalens anbefalede regelsæt til kontoen (`RiskSet.advised`), og brugeren kan vælge et andet.
- Blindtestens "One by one" findes kun i appen; "Round of 12" er webterminalens. Svarene ligger i UserDefaults på enheden (`blind.*`), sendes aldrig, og bliver ved log ud, for de siger intet om kontoen. De deles ikke med webterminalens egne svar.
- Et kort bygges kun af kurserne til og med signaldagen. Hverken skærmen eller VoiceOver må røbe par, dato eller udfald før svaret.
- Regning ud over få millisekunder er `@concurrent` og kan afbrydes.

## Uden for appen: widgets, Live Activity og genveje
- `Glance` (Shared/Core/Glance.swift) er øjebliksbilledet: dom, konti, plads, signaler og alder. `AppModel.share(to:then:)` skriver det i App Group'en efter hver hentning
  og sletter det ved log ud, 401 og serverskift. Ingen session, adresse eller kode i gruppen.
- Widget'en (apple/Widgets) læser filen, når gruppen findes. Med et gratis Apple ID findes den ikke, og så vælges kilden under "Edit Widget" (`GlancePlan` i Shared/Core/GlanceSource.swift):
  Automatic (gruppen, ellers serveren, hvis der er en kode, ellers en besked om at sætte op), Live (altid serveren) eller Demo. `GlanceFetcher` logger ind med ejerens kode, henter kun
  /api/dashboard og /api/mt5, og gemmer sessionen i widget'ens egen Keychain. En afvist kode prøves ikke igen i en time, for serverens spærring deles med appen. Log ud i appen logger ikke widget'en ud.
- Tal ældre end `Glance.staleSeconds` (samme fem minutter som i appen) giver altid dommen "Check". De sidste beløb står dæmpet med deres tidspunkt.
- Kontoen "tættest på grænsen" er den med mindst plads i forhold til sin egen daglige grænse. Forholdet bruges kun til rækkefølgen og vises ikke.
- Live Activity (iOS/SessionTracker.swift): kører, mens markedet er åbent, og mindst én handel er åben. Lokalt, uden push. Slutter ved close, når handlerne er lukket, og ved log ud.
  Uden for appen kan kun systemets `ProgressView(timerInterval:)` flytte sig, så lysene er en maske over den. macOS viser selv iPhonens Live Activities i menulinjen.
- App Intents (Shared/System): Room today, Today's verdict og Open pair, og tryk på konti og signaler i Spotlight. Kun læsning og navigation; aldrig /api/refresh. Beløb lægges ikke i Spotlight.
- App Group på Mac kræver et team-id: macOS afviser gruppen, når appen er signeret uden. Sæt DEVELOPMENT_TEAM i Local.xcconfig og byg med Xcode.
  Uden team skriver appen intet, og widget'en beder om at blive sat op. `build-mac.sh` signerer ad hoc og har hverken widget eller genveje med.
- `--demo --close 45` lukker demodagen om 45 minutter. `--state limit|old|funded|sell|wait|close|login|server` viser de andre tilstande, `--state empty` de nye skærme uden data, `--screen stocks --stock AAPL` en bestemt skærm, `--screen simulators --simulator "Time Machine"` en bestemt simulator, `--edge compare` sammenligningen på My Edge (`--edge demo-b` vælger konto), `--size 1440x920` vinduet på Mac, og `--account demo-2` vælger konto. Demotal deles kun med widgets i simulatoren.
