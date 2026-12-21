# Native app: fælles aftale

Mål: rigtige apps til macOS og iPhone/iPad. Overblik, Signaler, Konti, Lotberegner og Nyheder er native SwiftUI.
De tunge sider (Lab, Min kant, Aktier osv.) vises i en indbygget WKWebView med samme login.

## Faste regler
- KUN læsning. Ingen kode må handle, ændre konti, starte /api/refresh eller røre MT5. Login/logout er eneste POST.
- Appen genberegner aldrig buffer, tabsgrænser eller sandsynligheder. Undtagelse: lotberegneren, som er en tro port af src/lib/lotcalc.ts.
- Al brugertekst i appen er på engelsk. Serveren sender stadig dansk: alt fra den (`message`, `captions`, `why`, `adviceDk`, `lastError`, login-fejl)
  vises gennem `ServerText.english(_:)` eller `section.text`. Oversatte forbehold skal beholde hele deres betydning, og tal og tider bevares.
  En ukendt tekst vises, som den er; den skjules eller gættes aldrig. Gammel eller manglende data skal kunne ses.
- Repoet er OFFENTLIGT: ingen live-URL, navne, e-mail, kontonumre, nøgler eller hjemmemappe-stier i committede filer.
  Serveradressen læses fra Info.plist-nøglen `QSServerURL`, som build-scriptet fylder fra `apple/.server-url` (gitignored).
  Er den tom, spørger login-skærmen om adressen. Kun https (http kun for localhost).
- Session = cookien `qs_session` (httpOnly, 30 dage) fra POST /api/login. Gemmes i Keychain, aldrig i UserDefaults eller filer.
  Adgangskoden gemmes ALDRIG. 401 → log ud og vis login. 429 → vent Retry-After.
- WKWebView: kun terminalens egen vært i appen; andre links åbnes i systemets browser. Ingen JS-broer.
- Engelsk brugertekst: naturligt, almindelige bogstaver, korte sætninger. Danske kommentarer som i resten af repoet.
- Ingen tredjepartspakker i apple/.

## Teknik (vigtigt)
- Denne Mac har IKKE Xcode. macOS bygges med swiftc og SDK'et /Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk
  (SDK 27 mangler SwiftUI-makro-plugin). -swift-version 6, -parse-as-library, target arm64-apple-macosx14.0. Min. iOS 17, macOS 14.
- Brug ObservableObject/@Published. IKKE @Observable, #Preview, SwiftData eller andet der kræver Xcode-makroer.
- Alt ligger i ét modul: macOS = Shared/** + macOS/**, iOS = Shared/** + iOS/**. Shared skal kompilere på begge; brug #if os(...).
- iOS kan ikke kompileres lokalt. Skriv konservativt mod iOS 17-API'er.

## AppModel (apple/Shared/Core/AppModel.swift, ejes af Kerne)
```swift
@MainActor final class AppModel: ObservableObject {
  enum Phase: Equatable { case needsServer, loggedOut, loggedIn }
  @Published private(set) var phase: Phase
  @Published private(set) var isOwner: Bool            // mt5() svarer 403 → false
  @Published private(set) var dashboard: Dashboard?
  @Published private(set) var mt5: Mt5Watch?
  @Published private(set) var news: NewsData?
  @Published private(set) var lastUpdated: Date?       // sidste vellykkede dashboard-hentning
  @Published private(set) var notice: String?          // engelsk fejl/ventetekst, nil når alt er godt
  @Published private(set) var loading: Bool
  @Published var selectedAccountId: String?
  var serverURL: URL? { get }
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
  func sessionCookie() -> HTTPCookie?                  // til WKWebView
}
```
Rene hjælpere i Shared/Core (Kerne ejer): `mt5Problem(_:now:)`, `LotCalc`, `Pairs`, `Fmt` (engelsk format: usd "$9,640.00", signedUsd, pct "24%", share, r "+0.35R", countdown, age, day "Mon 7 Dec"; price og lots uden tusindkomma som i MT5; tider er 24-timers dansk tid, "23:00"; kurser læses med Fmt.parse, beløb med Fmt.parseMoney, og begge tager komma og punktum), `ServerText`,
og `AlertRules.events(old:new:oldMt5:newMt5:now:) -> [AppAlert]` (AppAlert: id, title, body) for nye signaler, positioner der skal lukkes, og MT5 der ikke kan handle.

## Skærme (apple/Shared/Screens, ejes af Skærme)
`RootLoginView()`, `OverviewScreen()`, `SignalsScreen()`, `AccountsScreen()`, `CalculatorScreen()`, `NewsScreen()`,
`ScreenView(screen: Screen)` (vælger skærm) og `StatusStrip()` (friskhed + MT5). Alle bruger `@EnvironmentObject var model: AppModel`.
`TerminalWebView(path: String)` (apple/Shared/Screens/TerminalWebView.swift, ejes af macOS-skal) virker på begge platforme.
`Notifier` (apple/Shared/Core/Notifier.swift, ejes af iOS-skal): `static let shared`, `func requestPermission() async -> Bool`, `func send(_ alerts: [AppAlert])`.
