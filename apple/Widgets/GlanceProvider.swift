// Øjebliksbilledet som tidslinje: ét billede pr. minut, til tallene er for gamle til at bruge.
import SwiftUI
import WidgetKit

struct GlanceEntry: TimelineEntry {
    let date: Date
    /// nil = appen har ikke lagt tal endnu, eller der er logget ud
    let glance: Glance?
    var terrain: CGImage?
    var scale = 2

    var old: Bool { glance?.old(at: date) ?? false }
    var word: String { glance?.word(at: date) ?? "Check" }
    /// Uden login er der intet, der haster
    var urgent: Bool { glance?.urgent(at: date) ?? false }
    /// Friske tal har en alder. Gamle har et tidspunkt, som ikke bliver forkert, når widget'en står stille.
    var age: String {
        guard let g = glance else { return "" }
        return old ? "From \(Fmt.stamp(g.taken))" : "Updated \(Fmt.age(g.taken, now: date))"
    }
}

struct GlanceProvider: TimelineProvider {
    /// Kun til galleriet, så ingen ser rigtige tal, før widget'en er lagt på skærmen
    static let sample = Glance(taken: Date(), word: "Hold", sentence: "One trade is open. Nothing to do before the close.", urgent: false,
                               accounts: [.init(id: "sample", name: "Sample 10k", phase: "", now: 9682, floor: 9000, dayLimit: 9140, dayStart: 9640, target: 10500, size: 10000, room: 542, limit: 500)],
                               signals: [], openTrades: 1, held: [:])

    func placeholder(in _: Context) -> GlanceEntry { GlanceEntry(date: .now, glance: Self.sample) }

    func getSnapshot(in context: Context, completion: @escaping @Sendable (GlanceEntry) -> Void) {
        let glance = context.isPreview ? Self.sample : GlanceStore.shared.read(), size = figure(context), scale = scale(context)
        Task { @MainActor in completion(GlanceEntry(date: .now, glance: glance, terrain: await Self.terrain(glance, size, scale), scale: scale)) }
    }

    func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<GlanceEntry>) -> Void) {
        let glance = GlanceStore.shared.read(), size = figure(context), scale = scale(context), now = Date()
        Task { @MainActor in
            let terrain = await Self.terrain(glance, size, scale)
            // Ét billede pr. minut, til tallene er gamle. Derefter ændrer intet sig, før appen skriver igen.
            var dates: [Date] = []
            if let taken = glance?.taken {
                for minute in 0..<5 { dates.append(taken.addingTimeInterval(Double(minute) * 60)) }
                dates.append(taken.addingTimeInterval(Glance.staleSeconds + 1))
                dates.removeAll { $0 <= now }
            }
            let entries = ([now] + dates).map { GlanceEntry(date: $0, glance: glance, terrain: terrain, scale: scale) }
            completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(15 * 60))))
        }
    }

    private func scale(_ c: Context) -> Int { Int(max(1, min(3, c.environmentVariants.displayScale?.max() ?? 2))) }
    /// Kun den mellemste har plads til figuren
    private func figure(_ c: Context) -> CGSize? { c.family == .systemMedium ? MediumView.figure(in: c.displaySize) : nil }

    /// Landskabet hører til kontoen og tegnes én gang pr. størrelse (Terrain husker det)
    @MainActor private static func terrain(_ g: Glance?, _ size: CGSize?, _ scale: Int) async -> CGImage? {
        guard let size, let a = g?.closest, Altitude(a) != nil else { return nil }
        return await Terrain.image(AltitudeStill.ground(size, seed: a.id, scale: scale))
    }
}
