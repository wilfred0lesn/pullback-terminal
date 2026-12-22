// Starter, opdaterer og afslutter Live Activity'en for handelsdagen. Alt sker lokalt efter appens egen læsning; ingen push.
import ActivityKit
import Foundation

@MainActor final class SessionTracker {
    static let shared = SessionTracker()
    private typealias Session = Activity<SessionAttributes>
    private static let startedKey = "liveAktivitetStartet", closeKey = "liveAktivitetClose"
    /// Systemet stopper selv en Live Activity efter otte timer
    private static let longest: TimeInterval = 8 * 3600

    /// Kører dagen allerede? Bruges til at bede om opdatering i baggrunden.
    var running: Bool { Session.activities.contains { $0.activityState == .active || $0.activityState == .stale } }

    /// Kaldene lægges i kø, så en afslutning aldrig overhales af en ældre opdatering
    private var queue: Task<Void, Never>?
    private var ending: Task<Void, Never>?

    func changed(_ g: Glance?) {
        let before = queue
        queue = Task { await before?.value; await apply(g, now: Date()) }
    }

    func settle() async { await queue?.value }

    private func apply(_ g: Glance?, now: Date) async {
        // Kun mens markedet er åbent, og mindst én handel er åben på en af kontiene
        guard let g, let close = g.close, close > now, g.openTrades > 0 else { return await end() }
        let state = SessionAttributes.ContentState(g, close: close, at: now)
        let content = ActivityContent(state: state, staleDate: min(close, g.taken.addingTimeInterval(Glance.staleSeconds)))
        await Self.finish(except: close)
        if running { await Self.update(content) } else { start(close, content, now) }
        // Er appen åben ved close, slutter den til tiden. Ellers viser den selv, at tallene er gamle, til appen vågner.
        ending?.cancel()
        ending = Task { [weak self] in
            try? await Task.sleep(for: .seconds(close.timeIntervalSinceNow))
            if !Task.isCancelled { self?.changed(nil) }
        }
    }

    private func start(_ close: Date, _ content: ActivityContent<SessionAttributes.ContentState>, _ now: Date) {
        let d = UserDefaults.standard, started = d.double(forKey: Self.startedKey)
        // Har brugeren selv fjernet den i dag, kommer den ikke igen af sig selv
        if Self.same(Date(timeIntervalSince1970: d.double(forKey: Self.closeKey)), close), now.timeIntervalSince1970 - started < Self.longest { return }
        // Fejler det, fx fordi appen er i baggrunden eller Live Activities er slået fra, prøves der igen ved næste hentning
        guard ActivityAuthorizationInfo().areActivitiesEnabled, (try? Session.request(attributes: SessionAttributes(day: close), content: content)) != nil else { return }
        d.set(now.timeIntervalSince1970, forKey: Self.startedKey)
        d.set(close.timeIntervalSince1970, forKey: Self.closeKey)
    }

    /// Dagen er slut, handlerne er lukket, eller der er logget ud
    private func end() async {
        ending?.cancel()
        guard !Session.activities.isEmpty else { return }
        await Self.finish(except: nil)
        // Appen sluttede den selv, så en ny handel samme dag må gerne starte den igen
        UserDefaults.standard.removeObject(forKey: Self.startedKey)
        UserDefaults.standard.removeObject(forKey: Self.closeKey)
    }

    // En Activity må ikke deles mellem aktører. Derfor hentes og bruges de samme sted.
    @concurrent private static func update(_ content: ActivityContent<SessionAttributes.ContentState>) async {
        for a in Session.activities where a.activityState == .active || a.activityState == .stale { await a.update(content) }
    }
    /// Slutter alle, eller alle fra en anden handelsdag
    @concurrent private static func finish(except day: Date?) async {
        for a in Session.activities where day.map({ !same(a.attributes.day, $0) }) ?? true { await a.end(nil, dismissalPolicy: .immediate) }
    }

    /// Serverens klokkeslæt kan flytte sig lidt mellem to svar
    private nonisolated static func same(_ a: Date, _ b: Date) -> Bool { abs(a.timeIntervalSince(b)) < 1800 }
}
