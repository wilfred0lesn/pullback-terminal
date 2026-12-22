// Det, man kan vælge under "Edit Widget". Systemet gemmer valgene. Koden bruges kun til login og skrives aldrig ud.
import AppIntents
import WidgetKit

enum WidgetSource: String, AppEnum {
    case automatic, live, demo

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Source"
    static let caseDisplayRepresentations: [WidgetSource: DisplayRepresentation] = [
        .automatic: "Automatic",
        .live: "Live",
        .demo: "Demo",
    ]

    var mode: GlanceMode {
        switch self {
        case .automatic: .automatic
        case .live: .live
        case .demo: .demo
        }
    }
}

struct VerdictWidgetIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Verdict"
    static let description = IntentDescription("Choose where the widget gets its numbers. It only reads.")

    @Parameter(title: "Source", description: "Automatic uses the app's numbers when it can, and otherwise the server. Demo shows made-up numbers.", default: .automatic)
    var source: WidgetSource

    /// Tomt = QSServerURL fra Info.plist, ellers GlancePlan.fallbackServer. Et standardvalg her skal være en fast tekst og kan ikke læse Info.plist.
    @Parameter(title: "Server URL", description: "Leave empty to use the terminal's own address.")
    var server: String?

    @Parameter(title: "Passcode", description: "Only needed when the app cannot share its numbers with the widget.")
    var passcode: String?

    var plan: GlancePlan { GlancePlan.make(mode: source.mode, server: server, passcode: passcode) }
}
