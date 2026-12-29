// Øjebliksbilledet som tidslinje: ét billede pr. minut, til tallene er for gamle til at bruge.
import SwiftUI
import WidgetKit

struct GlanceEntry: TimelineEntry {
    let date: Date
    /// nil = der er ingen tal, og `gap` siger hvorfor
    let glance: Glance?
    var gap = GlanceGap.noNumbers
    var terrain: CGImage?
    var scale = 2

    var old: Bool { glance?.old(at: date) ?? false }
    var word: String { glance?.word(at: date) ?? gap.word }
    /// Uden login er der intet, der haster
    var urgent: Bool { glance?.urgent(at: date) ?? false }
    /// Friske tal har en alder. Gamle har et tidspunkt, som ikke bliver forkert, når widget'en står stille.
    var age: String {
        guard let g = glance else { return "" }
        return old ? "From \(Fmt.stamp(g.taken))" : "Updated \(Fmt.age(g.taken, now: date))"
    }
}

struct GlanceProvider: AppIntentTimelineProvider {
    /// Kun til galleriet, så ingen ser rigtige tal, før widget'en er lagt på skærmen
    static let sample = Glance(taken: Date(), word: "Hold", sentence: "One trade is open. Nothing to do before the daily close.", urgent: false,
                               accounts: [.init(id: "sample", name: "Sample 10k", phase: "", now: 9682, floor: 9000, dayLimit: 9140, dayStart: 9640, target: 10500, size: 10000, room: 542, limit: 500)],
                               signals: [], openTrades: 1, held: [:])

    func placeholder(in _: Context) -> GlanceEntry { GlanceEntry(date: .now, glance: Self.sample) }

    func snapshot(for intent: VerdictWidgetIntent, in context: Context) async -> GlanceEntry {
        let reading = await context.isPreview ? GlanceReading(glance: Self.sample) : Self.read(intent.plan), scale = scale(context)
        return GlanceEntry(date: .now, glance: reading.glance, gap: reading.gap, terrain: await Self.terrain(reading.glance, figure(context), scale), scale: scale)
    }

    func timeline(for intent: VerdictWidgetIntent, in context: Context) async -> Timeline<GlanceEntry> {
        let plan = intent.plan, reading = await Self.read(plan), glance = reading.glance, scale = scale(context), now = Date()
        let terrain = await Self.terrain(glance, figure(context), scale)
        // Ét billede pr. minut, til tallene er gamle. Derefter ændrer intet sig, før der kommer nye.
        // Demoens tal hører til det øjeblik, de vises, så de får kun ét billede og bliver aldrig gamle.
        var dates: [Date] = []
        if let taken = glance?.taken, plan != .demo {
            for minute in 0..<5 { dates.append(taken.addingTimeInterval(Double(minute) * 60)) }
            dates.append(taken.addingTimeInterval(Glance.staleSeconds + 1))
            dates.removeAll { $0 <= now }
        }
        let entries = ([now] + dates).map { GlanceEntry(date: $0, glance: glance, gap: reading.gap, terrain: terrain, scale: scale) }
        return Timeline(entries: entries, policy: .after(now.addingTimeInterval((plan == .demo ? 60 : 15) * 60)))
    }

    private static func read(_ plan: GlancePlan) async -> GlanceReading {
        switch plan {
        case .shared(let g): GlanceReading(glance: g)
        case .live(let login): await GlanceFetcher.shared.read(login)
        case .demo: GlanceReading(glance: .demo(now: Date()))
        case .gap(let gap): GlanceReading(gap: gap)
        }
    }

    private func scale(_ c: Context) -> Int { Int(max(1, min(3, c.environmentVariants.displayScale?.max() ?? 2))) }
    /// Kun den mellemste har plads til figuren
    private func figure(_ c: Context) -> CGSize? { c.family == .systemMedium ? MediumView.figure(in: c.displaySize) : nil }

    /// Landskabet hører til kontoen og tegnes én gang pr. størrelse (Terrain husker det)
    @MainActor private static func terrain(_ g: Glance?, _ size: CGSize?, _ scale: Int) async -> CGImage? {
        guard let size, let a = g?.closest.flatMap(Altitude.init) else { return nil }
        return await Terrain.image(AltitudeStill.ground(size, a, scale: scale))
    }
}
