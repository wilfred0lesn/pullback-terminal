// Båndet: en handel på en skala med streger for hver 0,1R. Samme skala til alle handler, så de kan sammenlignes.
// Stoppet er altid -1R til venstre, og gevinst er altid mod højre, også når der er solgt.
import SwiftUI

struct TradeTape: View {
    let side: Int
    let digits: Int
    let stop: Double
    let entry: Double
    /// Kursen nu. nil = et signal, eller at serveren ikke har en kurs.
    var now: Double?
    /// Forventet udgang for et signal
    var exit: Double?
    var held = true

    private nonisolated static let far = 2.2

    /// Afstanden fra indgang til stop. Er stoppet ikke på tabssiden, findes der ingen R.
    private var unit: Double? {
        let u = (entry - stop) * (side >= 0 ? 1 : -1)
        return u.isFinite && u > 0 ? u : nil
    }
    private func r(_ p: Double, _ unit: Double) -> Double { (p - entry) * (side >= 0 ? 1 : -1) / unit }
    private nonisolated static func at(_ r: Double) -> Double { (max(-1, min(far, r)) + 1) / (far + 1) }

    var body: some View {
        if let unit, [now, exit].allSatisfy({ $0?.isFinite ?? true }) {
            let n = now.map { r($0, unit) }, e = exit.map { r($0, unit) }
            VStack(spacing: 5) {
                Ruler(now: n, exit: e, held: held).equatable().frame(height: 26)
                TapeLabels {
                    price(stop, "Stop", QS.orange).layoutValue(key: Spot.self, value: 0)
                    price(entry, held ? "Entry" : "Signal").layoutValue(key: Spot.self, value: Self.at(0))
                    if let now, let n { price(now, "Now").layoutValue(key: Spot.self, value: Self.at(n)) }
                    if let exit, let e { price(exit, "Expected exit").layoutValue(key: Spot.self, value: Self.at(e)) }
                    if let n {
                        Text(Self.left(n)).qsMono(12, .semibold).foregroundStyle(n <= -1 ? QS.orange : QS.bone).fixedSize().layoutValue(key: Spot.self, value: 1)
                    }
                }
            }
            .help(side >= 0 ? "Right is profit: the price is rising." : "Right is profit: the price is falling.")
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spoken(unit))
        } else {
            // Kan ikke tegnes i forhold. Tallene står stadig.
            HStack(alignment: .top, spacing: 24) {
                price(stop, "Stop", QS.orange)
                price(entry, held ? "Entry" : "Signal")
                if let now { price(now, "Now") }
                if let exit { price(exit, "Expected exit") }
            }
        }
    }

    private static func left(_ r: Double) -> String { r <= -1 ? "At or past the stop" : "\(Fmt.number(r + 1, digits: 1))R to stop" }

    private func price(_ v: Double, _ name: String, _ color: Color = QS.dim) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(Fmt.price(v, digits: digits)).qsMono(12, .semibold)
            Text(name).qsText(11, .medium).foregroundStyle(color)
        }
        .fixedSize()
    }

    private func spoken(_ unit: Double) -> String {
        var s = ["Stop \(Fmt.price(stop, digits: digits))", "\(held ? "Entry" : "Signal") \(Fmt.price(entry, digits: digits))"]
        if let now { let n = r(now, unit); s.append("Now \(Fmt.price(now, digits: digits)), \(n >= 0 ? "in profit" : "in loss"), \(Self.left(n))") }
        if let exit { s.append("Expected exit \(Fmt.price(exit, digits: digits))") }
        return s.joined(separator: ". ") + "."
    }

    private struct Ruler: View, Equatable {
        let now, exit: Double?
        let held: Bool

        var body: some View {
            Canvas { c, s in
                let mid = s.height / 2, size: CGFloat = 6
                func x(_ r: Double) -> CGFloat { 1.5 + CGFloat(TradeTape.at(r)) * (s.width - 3) }
                // Flyet er kursen nu. For et signal er det et tomt omrids ved indgangen.
                let off = now.map { $0 > TradeTape.far || $0 < -1 } ?? false
                let spot = now ?? (held ? nil : 0)
                let plane = spot.map { v in off && v > 0 ? s.width - AircraftMark.nose * size : max(AircraftMark.tail * size, min(s.width - AircraftMark.nose * size, x(v))) }
                let free = plane.map { ($0 - AircraftMark.tail * size - 4)...($0 + AircraftMark.nose * size + 4) }
                let reached = now ?? 0
                for k in 1...Int((TradeTape.far + 1) * 10) {
                    let r = -1 + Double(k) / 10, whole = k % 10 == 0, xx = x(r)
                    if let free, free.contains(xx) { continue }
                    let h: CGFloat = whole ? 9 : 4.5
                    c.fill(Path(CGRect(x: xx - 0.5, y: mid - h, width: 1, height: h * 2)), with: .color(QS.bone.opacity(r <= reached ? 0.9 : 0.34)))
                }
                c.fill(Path(CGRect(x: 0, y: mid - 12, width: 3, height: 24)), with: .color(QS.orange))
                if let exit {
                    c.fill(Path(CGRect(x: x(exit) - 1.5, y: mid - 12, width: 3, height: 24)), with: .color(QS.bone))
                }
                if let plane, let spot {
                    let p = AircraftMark.path(at: CGPoint(x: plane, y: mid), size: size)
                    if now == nil { c.stroke(p, with: .color(QS.bone), lineWidth: 1.2) } else { c.fill(p, with: .color(spot <= -1 ? QS.orange : QS.bone)) }
                }
            }
        }
    }
}

struct Spot: LayoutValueKey { static let defaultValue: Double = 0 }

/// Sætter hver tekst under sit mærke. Tekster skubbes fra hinanden, og er der ikke plads, bruges flere linjer.
struct TapeLabels: Layout {
    var gap: CGFloat = 12

    private func place(_ width: CGFloat, _ subs: Subviews) -> (points: [CGPoint], height: CGFloat) {
        let sizes = subs.map { $0.sizeThatFits(.unspecified) }
        // Fra venstre mod højre, uanset rækkefølgen de er skrevet i
        let order = subs.indices.sorted { (subs[$0][Spot.self], $0) < (subs[$1][Spot.self], $1) }
        var rows: [[Int]] = [[]], used: CGFloat = 0
        for i in order {
            if let last = rows.last, !last.isEmpty, used + gap + sizes[i].width > width { rows.append([]); used = 0 }
            used += (rows[rows.count - 1].isEmpty ? 0 : gap) + sizes[i].width
            rows[rows.count - 1].append(i)
        }
        var points = [CGPoint](repeating: .zero, count: subs.count), y: CGFloat = 0
        for row in rows {
            var from: CGFloat = 0
            for i in row {
                // På flere linjer kan de ikke stå under deres mærke alligevel. Så står de lige til venstre.
                let ideal = rows.count > 1 ? 0 : CGFloat(subs[i][Spot.self]) * width - sizes[i].width / 2
                points[i] = CGPoint(x: max(from, ideal), y: y)
                from = points[i].x + sizes[i].width + gap
            }
            var to = width
            for i in row.reversed() {
                points[i].x = max(0, min(points[i].x, to - sizes[i].width))
                to = points[i].x - gap
            }
            y += (row.map { sizes[$0].height }.max() ?? 0) + 6
        }
        return (points, max(0, y - 6))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let natural = subviews.reduce(0) { $0 + $1.sizeThatFits(.unspecified).width + gap }
        let w = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? natural
        return CGSize(width: w, height: place(w, subviews).height)
    }

    func placeSubviews(in b: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        for (s, p) in zip(subviews, place(b.width, subviews).points) { s.place(at: CGPoint(x: b.minX + p.x, y: b.minY + p.y), proposal: .unspecified) }
    }
}
