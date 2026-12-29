// Tiden til close som et mål på døgnet.
import SwiftUI

/// Døgnet frem til close: det, der er gået, er en hårstreg, og resten er et mål med tiden på. Holder selv øje med uret.
struct RunwayLights: View {
    let session: SessionInfo
    var compact = false

    private var end: Date { session.activeRollover?.end.date ?? session.nextClose.date }

    var body: some View {
        // Talt fra slutningen, så minuttet skifter præcis når det skal
        TimelineView(.periodic(from: end.addingTimeInterval(-864_000), by: 60)) { t in
            let left = end.timeIntervalSince(t.date)
            VStack(alignment: .leading, spacing: compact ? 4 : 8) {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(left > 0 ? Fmt.countdown(left) : "Closed").qsText(compact ? 16 : 22).foregroundStyle(QS.bone)
                    Text(name(left)).qsLabel().foregroundStyle(QS.dim)
                }
                DayLine(left: share(left)).frame(height: 18)
                if let advice = advice(left) {
                    Text(advice).qsText(13, .semibold).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel([left > 0 ? "\(Fmt.countdown(left)) \(name(left))" : name(left), advice(left)].compactMap { $0 }.joined(separator: ". "))
        }
    }

    private func name(_ left: TimeInterval) -> String {
        if left <= 0 { return "Waiting for new numbers" }
        if session.activeRollover != nil { return "to the end of rollover, \(Fmt.clock(end))" }
        return "to daily close, \(left > 86_400 ? Fmt.stamp(end) : Fmt.clock(end))" + (session.marketOpen ? "" : ", market closed")
    }

    /// Hvor stor en del af døgnet der er tilbage. Under rollover er dagen brugt op.
    private func share(_ left: TimeInterval) -> Double { session.activeRollover != nil ? 0 : max(0, min(1, left / RunwayPlan.day)) }

    private func advice(_ left: TimeInterval) -> String? {
        guard left > 0, left <= RunwayPlan.lastHour || session.activeRollover != nil else { return nil }
        return session.adviceDk.map(ServerText.english) ?? "Do not trade from \(Fmt.clock(session.rolloverWindow.start.date)) to \(Fmt.clock(session.rolloverWindow.end.date)). Spreads are wide."
    }
}

private struct DayLine: View {
    /// 0–1: den del af døgnet, der er tilbage
    let left: Double
    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c), m = s.height / 2, end = s.width - 1, x = end - CGFloat(left) * (end - 1)
            for i in 0...24 { pen.v(1 + CGFloat(i) / 24 * (end - 1), m - (i % 6 == 0 ? 4 : 2), m, QS.edge) }
            pen.h(m, 1, x, QS.edge)
            pen.v(end, 0, s.height, QS.bone, 2)
            if left > 0 { pen.v(x, m - 6, m + 6, QS.bone); pen.dimH(m, x, end - 1, "") }
        }
        .accessibilityHidden(true)
    }
}
