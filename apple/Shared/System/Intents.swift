// Genveje og Siri. Alle læser eller åbner en skærm. Ingen handler, ingen ændring af konti, og ingen starter serverens egen opdatering.
import AppIntents

struct RoomTodayIntent: AppIntent {
    static let title: LocalizedStringResource = "Room today"
    static let description = IntentDescription("Tells how much each account can lose before it reaches a loss limit. It only reads.")
    /// Beløb siges ikke højt på en låst telefon
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Account", description: "Leave empty for every account.") var account: AccountEntity?
    static var parameterSummary: some ParameterSummary { Summary("Room today on \(\.$account)") }

    @MainActor func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let text = GlanceAnswers.room(await Door.glance(), account: account?.id, now: Date())
        return .result(value: text, dialog: "\(text)")
    }
}

struct VerdictIntent: AppIntent {
    static let title: LocalizedStringResource = "Today's verdict"
    static let description = IntentDescription("Tells what to do now, in one word and one sentence. It only reads.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @MainActor func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let text = GlanceAnswers.verdict(await Door.glance(), now: Date())
        return .result(value: text, dialog: "\(text)")
    }
}

struct OpenPairIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open pair"
    static let description = IntentDescription("Opens today's signal or the open trade in a pair. Without either it opens the lot calculator with the pair chosen.")

    @Parameter(title: "Pair") var target: PairEntity
    static var parameterSummary: some ParameterSummary { Summary("Open \(\.$target)") }

    @MainActor func perform() async throws -> some IntentResult { Door.open(pair: target.id); return .result() }
}

/// Et tryk på en konto i Spotlight
struct OpenAccountIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open account"
    @Parameter(title: "Account") var target: AccountEntity
    @MainActor func perform() async throws -> some IntentResult { Door.open(account: target.id); return .result() }
}

/// Et tryk på et signal i Spotlight
struct OpenSignalIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open signal"
    @Parameter(title: "Signal") var target: SignalEntity
    @MainActor func perform() async throws -> some IntentResult { Door.show?(.signals); return .result() }
}

struct PullbackShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: RoomTodayIntent(), phrases: [
            "Room today in \(.applicationName)", "How much room do I have in \(.applicationName)", "How much can I lose today in \(.applicationName)",
        ], shortTitle: "Room today", systemImageName: "arrow.down.to.line")
        AppShortcut(intent: VerdictIntent(), phrases: [
            "Today's verdict in \(.applicationName)", "What is the verdict in \(.applicationName)", "What should I do in \(.applicationName)",
        ], shortTitle: "Today's verdict", systemImageName: "airplane")
        AppShortcut(intent: OpenPairIntent(), phrases: [
            "Open \(\.$target) in \(.applicationName)", "Show \(\.$target) in \(.applicationName)",
        ], shortTitle: "Open pair", systemImageName: "arrow.up.arrow.down")
    }
}
