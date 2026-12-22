// Landingslysene: handelsdagen som en bane. Hvert lys er en fast del af døgnet, og tærsklen er lukketid.
import SwiftUI

/// Tid til close som tekst og lys. Holder selv øje med uret.
struct RunwayLights: View {
    let session: SessionInfo
    var compact = false
    @State private var width: CGFloat = 0

    private var end: Date { session.activeRollover?.end.date ?? session.nextClose.date }

    var body: some View {
        // Talt fra slutningen, så minuttet skifter præcis når det skal
        TimelineView(.periodic(from: end.addingTimeInterval(-864_000), by: 60)) { t in
            let left = end.timeIntervalSince(t.date)
            VStack(alignment: .leading, spacing: compact ? 4 : 8) {
                HStack(alignment: .center, spacing: compact ? 12 : wide ? 32 : 16) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(left > 0 ? Fmt.countdown(left) : "Closed").qsText(compact ? 15 : wide ? 30 : 22, .bold)
                        Text(name(left)).qsText(compact ? 10 : wide ? 14 : 11, .medium).foregroundStyle(QS.dim)
                    }
                    .fixedSize()
                    Runway(count: wide ? 96 : 48, lit: lit(left), alert: left <= 3600 || session.activeRollover != nil).equatable()
                        .frame(height: compact ? 18 : wide ? 40 : 26)
                }
                if let advice = advice(left) {
                    Text(advice).qsText(compact ? 11 : 15, .medium).foregroundStyle(QS.orange).fixedSize(horizontal: false, vertical: true)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel([left > 0 ? "\(Fmt.countdown(left)) \(name(left))" : name(left), advice(left)].compactMap { $0 }.joined(separator: ". "))
        }
        .background(GeometryReader { g in Color.clear.onAppear { width = g.size.width }.onChange(of: g.size.width) { _, w in width = w } })
    }

    private var wide: Bool { width >= 620 }

    private func name(_ left: TimeInterval) -> String {
        if left <= 0 { return "Waiting for new numbers" }
        if session.activeRollover != nil { return "to the end of rollover, \(Fmt.clock(end))" }
        return "to close, \(left > 86_400 ? Fmt.stamp(end) : Fmt.clock(end))" + (session.marketOpen ? "" : "\nMarket closed")
    }

    /// Hvor stor en del af døgnet der er tilbage. Under rollover er dagen brugt op.
    private func lit(_ left: TimeInterval) -> Double { session.activeRollover != nil ? 0 : max(0, min(1, left / 86_400)) }

    private func advice(_ left: TimeInterval) -> String? {
        guard left > 0, left <= 3600 || session.activeRollover != nil else { return nil }
        return session.adviceDk.map(ServerText.english) ?? "Do not trade from \(Fmt.clock(session.rolloverWindow.start.date)) to \(Fmt.clock(session.rolloverWindow.end.date)). Spreads are wide."
    }
}

private struct Runway: View, Equatable {
    let count: Int
    let lit: Double
    let alert: Bool

    nonisolated static func == (a: Runway, b: Runway) -> Bool { a.count == b.count && a.alert == b.alert && ceil(a.lit * Double(a.count)) == ceil(b.lit * Double(b.count)) }

    var body: some View {
        Canvas { c, s in
            let on = Int(ceil(lit * Double(count))), run = s.width - 34, slim: CGFloat = count > 60 ? 2.6 : 2.2
            // Lysene vokser mod tærsklen, som når man nærmer sig en bane
            for i in 0..<count {
                let t = CGFloat(i) / CGFloat(count - 1), h = s.height * (0.16 + 0.62 * pow(t, 2.2))
                let r = CGRect(x: t * (run - 12), y: (s.height - h) / 2, width: slim, height: h)
                c.fill(Path(roundedRect: r, cornerRadius: slim / 2), with: .color(count - i > on ? QS.bone.opacity(0.24) : alert ? QS.orange : QS.bone))
            }
            for k in 0..<6 { c.fill(Path(CGRect(x: s.width - 33 + CGFloat(k) * 6, y: s.height * 0.06, width: 3, height: s.height * 0.88)), with: .color(alert && lit == 0 ? QS.orange : QS.bone)) }
        }
        .accessibilityHidden(true)
    }
}
