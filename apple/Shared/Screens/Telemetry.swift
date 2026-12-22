// Forbindelsen til serveren og MT5 som aflæsninger. Bruges på Overview og i sidebjælkens top.
import SwiftUI

/// Er tallene friske? Samme grænse som dommen (Todo.staleSeconds).
struct LinkState {
    let text: String
    let tone: Tone
    @MainActor init(_ model: AppModel, now: Date) {
        guard let at = model.lastUpdated else {
            (text, tone) = model.notice == nil ? (model.loading ? "Connecting" : "No data yet", .warn) : ("No connection", .warn)
            return
        }
        if model.notice != nil { (text, tone) = ("Update failed", .warn) }
        else if now.timeIntervalSince(at) > Todo.staleSeconds { (text, tone) = ("Old data", .warn) }
        else { (text, tone) = ("Online", .up) }
    }
}

/// Hvor tallene kommer fra, og hvornår serveren ser efter igen
struct DataLinkPanel: View {
    @Environment(AppModel.self) private var model
    let now: Date

    var body: some View {
        let link = LinkState(model, now: now), f = model.dashboard?.freshness.value
        Panel("Data link") {
            Pip(tone: link.tone, busy: model.loading)
        } content: {
            Telemetry([
                TelemetryRow("Server", link.text, tone: link.tone),
                TelemetryRow("Updated", model.lastUpdated.map { Fmt.age($0, now: now) } ?? "Not yet"),
            ] + (f.map { f in
                [TelemetryRow("Signals from", Fmt.day(f.lastClosed)),
                 TelemetryRow("Today's prices", f.dataFinal ? "Final" : "Not final", tone: f.dataFinal ? .plain : .warn),
                 f.lastRefreshOk.map { TelemetryRow("Last check", CheckedLine.when($0.date)) },
                 f.nextCron.map { TelemetryRow("Next check", CheckedLine.when(Date(timeIntervalSince1970: $0.ms / 1000))) }].compactMap { $0 }
            } ?? []))
            if let e = f?.lastError { Note("The last server update failed: \(ServerText.english(e))", .warn).padding(.top, 12) }
            else if f == nil, let m = model.dashboard?.freshness.text { Note(m, .warn).padding(.top, 12) }
        }
    }
}

extension AppModel {
    /// Er svaret om MT5 nyt nok til at sige noget om nu? Samme grænse som for de andre tal.
    func mt5Known(_ now: Date) -> Bool { mt5CheckedAt.map { now.timeIntervalSince($0) <= Todo.staleSeconds } ?? false }
}

/// MT5 på ejerens Mac. Kun aflæsning. Er meldingen gammel, ved vi ikke, hvordan det står til nu, og så gættes der ikke.
struct Mt5Panel: View {
    @Environment(AppModel.self) private var model
    let now: Date

    var body: some View {
        let checked = model.mt5Known(now), w = model.mt5, p = checked ? mt5Problem(w, now: now) : nil
        // I weekenden er det normalt, at Mac'en sover
        let alarm = p != nil && isTradingDay(now), silent = !checked || p?.kind == .silent
        Panel("MT5 link") {
            Pip(tone: p == nil && !silent ? (w?.algo == nil || w?.ea == nil ? .warn : .up) : alarm ? .warn : .quiet)
        } content: {
            Telemetry([
                TelemetryRow("Status", !checked ? "Unknown" : p != nil ? (alarm ? "Not trading" : "Off") : w?.algo == nil || w?.ea == nil ? "Unconfirmed" : "Ready",
                             tone: !checked ? .quiet : p != nil ? (alarm ? .warn : .quiet) : w?.algo == nil || w?.ea == nil ? .warn : .up),
                row("Terminal", silent ? nil : w?.running, on: "Running", off: "Closed"),
                row("Algo Trading", silent || w?.running != true ? nil : w?.algo, on: "On", off: "Off"),
                row("EA on chart", silent || w?.running != true ? nil : w?.ea, on: "On", off: "Missing"),
                TelemetryRow("Last report", w.map { Fmt.age(Date(timeIntervalSince1970: $0.at / 1000), now: now) } ?? "None"),
            ])
            if let p { Note("\(p.short). \(p.fix)", alarm ? .warn : .quiet).padding(.top, 12) }
        }
    }

    private func row(_ name: String, _ on: Bool?, on yes: String, off no: String) -> TelemetryRow {
        TelemetryRow(name, on.map { $0 ? yes : no } ?? "Unknown", tone: on.map { $0 ? .plain : .warn } ?? .quiet, pip: on.map { $0 ? .up : .warn } ?? .quiet)
    }
}
