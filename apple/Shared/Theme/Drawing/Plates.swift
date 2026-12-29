// Markedet som plader i dybden, én pr. par. Et par, der skal gøres noget ved, er løftet ud af rækken med sine kurser og sin handel.
import SwiftUI

struct Plate: Identifiable {
    let sym: String
    /// Lukkekurserne, ældste først. Tom = pladen er et omrids, fordi kurserne ikke er kendt.
    var closes: [Double] = []
    /// Pladsen i rækken: den mindste ligger forrest
    var order = 0.0
    /// Sat for et løftet par. Regnet i den størrelse, tegningen har på arket, så pladen kan vokse ind i den.
    var plan: TradePlan?
    /// Trinnets nummer og ord, fx 1 og "Close AUDUSD"
    var step: (number: Int, text: String)?
    var id: String { sym }

    /// De 20 par uden kurser, til login
    static let empty = Pairs.all.map { _ in Plate(sym: "") }
}

struct Plates: View, Animatable {
    /// Sorteret, forreste først
    let plates: [Plate]
    /// Enderne af rækkefølgen, fx "below the average" og "above the average"
    var ends: (low: String, high: String)?
    /// 0–1: pladerne tegnes bagfra
    var p = 1.0
    /// 0–1: den valgte plade vender sig og vokser ind i `target`
    var turn = 0.0
    var target: CGRect?
    var grows: String?
    /// Lærredets top i vinduet
    var origin = CGPoint.zero
    @Environment(\.sheet) private var sheet

    var animatableData: AnimatablePair<Double, Double> { get { .init(p, turn) } set { p = newValue.first; turn = newValue.second } }

    var body: some View { Canvas { c, s in draw(c, s) }.accessibilityHidden(true) }

    private func draw(_ context: GraphicsContext, _ s: CGSize) {
        let n = plates.count
        guard n > 1 else { return }
        let w = s.width, h = s.height, tight = w < 700, last = CGFloat(n - 1)
        // Pladens bredde og skrå bund, højden, og skridtet til den næste
        let ux = tight ? 74 : w * 0.125, uy = tight ? 34 : h * 0.085, tall = tight ? min(150, h * 0.2) : h * 0.215
        // Uden kurser er det login, og felterne skal bruge mere plads
        let blank = plates.allSatisfy(\.closes.isEmpty), low = h < 700 || blank
        let kx = tight ? (w - 110) / last : (w * 0.815 - 114) / last, ky = tight ? -5 : -h * (low ? 0.009 : 0.0125)
        let ox = tight ? 14 : w * 0.06, oy = tight ? h * 0.54 : h * (blank ? 0.4 : low ? 0.45 : h < 800 ? 0.545 : 0.585), lift = tight ? min(110, h * 0.14) : h * 0.15
        let e = CGFloat(Draw.both(turn)), rest = 1 - Draw.part(turn, 0, 0.25), up = CGFloat(Draw.both(Draw.part(p, 0.4, 0.8))), words = Draw.part(p, 0.75, 1)
        var pen = Pen(c: context, sheet: sheet)

        if rest > 0, let ends, !tight {
            pen.c.opacity = rest
            let a = CGPoint(x: ox + ux + 6, y: oy + uy + 34), end = CGFloat(plates.lastIndex { !$0.closes.isEmpty } ?? n - 1), b = CGPoint(x: a.x + kx * end, y: a.y + ky * end), v = atan2(b.y - a.y, b.x - a.x)
            pen.line(a, b, p: Draw.out(Draw.part(p, 0, 0.5)))
            if words > 0 { pen.arrow(a.x, a.y, Double(v) + .pi, QS.dim); pen.arrow(b.x, b.y, Double(v), QS.dim) }
            pen.text(ends.low, a.x, a.y + 17, QS.dim, a: words)
            pen.text(ends.high, b.x, b.y + 17 + pen.width(ends.high) * abs(ky / kx), QS.dim, .right, a: words)
        }

        // Forreste plade ligger nederst til venstre. Der tegnes bagfra, og de løftede kommer sidst.
        let lifted = plates.indices.filter { plates[$0].plan != nil }
        var row = plates.indices.sorted { a, b in (plates[a].plan != nil) == (plates[b].plan != nil) ? a > b : plates[a].plan == nil }
        if turn > 0, let g = plates.firstIndex(where: { $0.sym == grows }) { row.removeAll { $0 == g }; row.append(g) }
        // To løftede naboer løftes forskudt, så teksterne ikke rammer hinanden
        func rise(_ k: Int) -> CGFloat {
            let foot = CGPoint(x: ox + kx * CGFloat(k), y: oy + ky * CGFloat(k)), near = lifted.contains { $0 > k && $0 - k < 4 }
            return min(lift * (near ? 0.55 : 1.05), max(0, foot.y - tall - (foot.x < 130 ? 76 : 50))) * up
        }
        for k in row {
            let plate = plates[k], growing = turn > 0 && plate.sym == grows, open = plate.plan != nil
            if !growing, rest <= 0 { continue }
            let back = Double(n - k) / Double(n), t = CGFloat(Draw.out(Draw.part(p, back * 0.35, back * 0.35 + 0.2)))
            guard t > 0 else { continue }
            pen.c.opacity = growing ? 1 : rest
            let foot = CGPoint(x: ox + kx * CGFloat(k), y: oy + ky * CGFloat(k))
            let by = open ? rise(k) : 0
            func at(_ u: CGFloat, _ v: CGFloat, _ lift: CGFloat) -> CGPoint { CGPoint(x: foot.x + ux * u, y: foot.y - lift + uy * u - tall * v * t) }

            if open, up > 0, !growing || rest > 0 {
                // Omridset, hvor pladen stod, og linjerne op til den
                var q = pen
                q.c.opacity = rest
                for u in [0.0, 1] { q.line(at(u, 1, 0), at(u, 0, by), QS.edge, dash: QS.centre) }
                q.poly([at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)], QS.edge, dash: QS.ahead, closed: true)
            }
            if let plan = plate.plan {
                func on(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
                    let q = at((x - plan.x0) / (plan.x1 - plan.x0), (plan.y1 - y) / (plan.y1 - plan.y0), by)
                    guard growing, let target else { return q }
                    return CGPoint(x: Draw.mix(q.x, target.minX - origin.x + x, Double(e)), y: Draw.mix(q.y, target.minY - origin.y + y, Double(e)))
                }
                var frame = pen
                if growing { frame.c.opacity = 1 - Draw.part(Double(e), 0.6, 1) }
                pen.poly([on(plan.x0, plan.y1), on(plan.x1, plan.y1), on(plan.x1, plan.y0), on(plan.x0, plan.y0)], nil, closed: true, fill: QS.bg)
                frame.poly([on(plan.x0, plan.y1), on(plan.x1, plan.y1), on(plan.x1, plan.y0), on(plan.x0, plan.y0)], QS.bone, 1.3, closed: true)
                candles(pen, plan, on)
                if plan.side != 0, let entry = plan.entry, let stop = plan.stop, words > 0 {
                    let a = plan.y(entry), b = plan.y(stop), z = [on(plan.from, a), on(plan.to, a), on(plan.to, b), on(plan.from, b)]
                    pen.hatch(z, gap: 5, p: words); pen.poly(z, QS.bone, closed: true, p: words)
                }
            } else {
                pen.poly([at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)], QS.edge, closed: true, fill: QS.bg)
                if let lo = plate.closes.min(), let hi = plate.closes.max(), plate.closes.count > 1 {
                    let m = CGFloat(plate.closes.count - 1), pts = plate.closes.enumerated().map { i, v in at(0.04 + 0.92 * CGFloat(i) / m, 0.08 + 0.84 * CGFloat((v - lo) / max(hi - lo, 1e-9)), 0) }
                    let from = 0.2 + Double(k) / Double(n) * 0.2
                    pen.poly(pts, Color(hex: 0xB0B0B0), p: Draw.out(Draw.part(p, from, from + 0.4)))
                }
            }
            guard rest > 0, !tight else { if tight, let step = plate.step { pen.number(step.number, at(0, 1, by), r: 10, filled: step.number == 1) }; continue }
            var q = pen
            q.c.opacity = rest
            // Er der for lidt plads til alle navne, står hvert andet
            if open || kx > 46 || k.isMultiple(of: 2) { q.text(plate.sym, foot.x + ux + 4, foot.y + uy + 11, open ? QS.bone : QS.dim, .middle, a: open ? words : Draw.part(p, 0.4, 0.7)) }
            if let step = plate.step, words > 0 {
                // Teksten står til venstre for pladen, eller over den, når der ikke er plads
                let corner = at(0, 1, by), beside = corner.x - 40 > pen.width(step.text, sheet.data)
                let c = CGPoint(x: corner.x + (beside ? -14 : 12), y: corner.y - (beside ? 4 : 18))
                q.c.opacity = rest * words
                q.number(step.number, c, r: 12, filled: step.number == 1)
                // Ligger en anden løftet plades tal i vejen, står kun tallet. Parret står under pladen, og skridtet i teksten nedenunder.
                let wide = pen.width(step.text, sheet.data) + 40
                let blocked = lifted.contains { j in
                    guard j != k, plates[j].step != nil else { return false }
                    let dx = corner.x - (ox + kx * CGFloat(j)), dy = corner.y - (oy + ky * CGFloat(j) - rise(j) - tall * t)
                    return abs(dy) < 26 && (beside ? dx > 0 && dx < wide : dx < 0 && -dx < wide)
                }
                if !blocked { q.text(step.text, c.x + (beside ? -19 : 19), c.y, step.number == 1 ? QS.bone : QS.text, size: sheet.data, beside ? .right : .left, on: QS.bg) }
            }
        }
    }

    private func candles(_ pen: Pen, _ plan: TradePlan, _ on: (CGFloat, CGFloat) -> CGPoint) {
        let q = Draw.part(p, 0.5, 0.95), half = max(1.2, plan.step * 0.32)
        for i in plan.first..<plan.chart.bars.count {
            let from = Double(i - plan.first) / Double(plan.count) * 0.8
            guard Draw.part(q, from, from + 0.2) > 0 else { break }
            let b = plan.chart.bars[i], x = plan.x(i), up = b.c >= b.o, ink = up ? Color(hex: 0xECECEC) : Color(hex: 0x8C8C8C), top = plan.y(max(b.o, b.c)), low = max(top + 1, plan.y(min(b.o, b.c)))
            pen.poly([on(x, plan.y(b.h)), on(x, plan.y(b.l))], ink)
            pen.poly([on(x - half, top), on(x + half, top), on(x + half, low), on(x - half, low)], ink, closed: true, fill: up && !b.live ? ink : QS.bg)
        }
    }
}
