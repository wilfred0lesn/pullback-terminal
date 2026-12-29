// Tegneredskaberne på et Canvas. En skærm sættes sammen af dem og tegner ikke sine egne udgaver. Betydningen af hver streg står i docs/design.md.
import SwiftUI

/// `p` er hvor meget af stregen der er tegnet, 0–1.
struct Pen {
    var c: GraphicsContext
    var sheet = SheetSize.regular

    static let grid = QS.rule.opacity(0.55)
    /// Skravering: `loss` er din egen handel, `faded` en, der ikke er din
    static let loss = Color(hex: 0x858585), faded = Color(hex: 0x4B4B4B)

    // MARK: Streger

    /// Lige streger lægges på hele pixels, så de står skarpt
    func line(_ a: CGPoint, _ b: CGPoint, _ ink: Color = QS.edge, _ w: CGFloat = 1, dash: [CGFloat] = [], p: Double = 1) {
        guard p > 0 else { return }
        func crisp(_ z: CGFloat) -> CGFloat { w.truncatingRemainder(dividingBy: 2) == 1 ? (z - 0.5).rounded() + 0.5 : z.rounded() }
        var a = a, b = b
        if a.x == b.x { a.x = crisp(a.x); b.x = a.x }
        if a.y == b.y { a.y = crisp(a.y); b.y = a.y }
        let end = CGPoint(x: Draw.mix(a.x, b.x, p), y: Draw.mix(a.y, b.y, p))
        c.stroke(Path { $0.move(to: a); $0.addLine(to: end) }, with: .color(ink), style: StrokeStyle(lineWidth: w, dash: dash))
    }
    func h(_ y: CGFloat, _ x1: CGFloat, _ x2: CGFloat, _ ink: Color = QS.edge, _ w: CGFloat = 1, dash: [CGFloat] = [], p: Double = 1) { line(CGPoint(x: x1, y: y), CGPoint(x: x2, y: y), ink, w, dash: dash, p: p) }
    func v(_ x: CGFloat, _ y1: CGFloat, _ y2: CGFloat, _ ink: Color = QS.edge, _ w: CGFloat = 1, dash: [CGFloat] = [], p: Double = 1) { line(CGPoint(x: x, y: y1), CGPoint(x: x, y: y2), ink, w, dash: dash, p: p) }

    static func path(_ pts: [CGPoint], closed: Bool = false) -> Path {
        Path { q in
            guard let f = pts.first else { return }
            q.move(to: f)
            for z in pts.dropFirst() { q.addLine(to: z) }
            if closed { q.closeSubpath() }
        }
    }
    func poly(_ pts: [CGPoint], _ ink: Color? = QS.bone, _ w: CGFloat = 1, dash: [CGFloat] = [], closed: Bool = false, fill: Color? = nil, p: Double = 1) {
        guard pts.count > 1, p > 0 else { return }
        let q = Self.path(p >= 1 ? pts : Array(pts.prefix(max(2, Int((Double(pts.count) * p).rounded(.up))))), closed: closed)
        if let fill { c.fill(q, with: .color(fill)) }
        if let ink { c.stroke(q, with: .color(ink), style: StrokeStyle(lineWidth: w, lineJoin: .round, dash: dash)) }
    }
    func box(_ r: CGRect, _ ink: Color? = QS.bone, _ w: CGFloat = 1, dash: [CGFloat] = [], fill: Color? = nil) {
        guard r.width > 0, r.height > 0 else { return }
        if let fill { c.fill(Path(r), with: .color(fill)) }
        if let ink { c.stroke(Path(r), with: .color(ink), style: StrokeStyle(lineWidth: w, dash: dash)) }
    }

    // MARK: Tekst

    enum Side { case left, middle, right }
    func width(_ s: String, _ size: CGFloat? = nil) -> CGFloat { QSFont.width(s, size ?? sheet.label) }
    /// `y` er midten af teksten. Svaret er bredden.
    @discardableResult
    func text(_ s: String, _ x: CGFloat, _ y: CGFloat, _ ink: Color = QS.text, size: CGFloat? = nil, _ side: Side = .left, medium: Bool = false, italic: Bool = false, on ground: Color? = nil, a: Double = 1) -> CGFloat {
        let size = size ?? sheet.label, w = width(s, size)
        guard a > 0, !s.isEmpty else { return w }
        let left = side == .right ? x - w : side == .middle ? x - w / 2 : x
        var g = c
        g.opacity *= a
        if let ground { g.fill(Path(CGRect(x: left - 4, y: y - size * 0.62, width: w + 8, height: size * 1.24)), with: .color(ground)) }
        g.draw(Text(QS.minus(s)).font(QSFont.font(size, medium: medium, italic: italic)).foregroundStyle(ink), at: CGPoint(x: left.rounded(), y: y.rounded()), anchor: .leading)
        return w
    }

    // MARK: Pile, former og tal i en ring

    func arrow(_ x: CGFloat, _ y: CGFloat, _ angle: Double, _ ink: Color = QS.bone) {
        let l: CGFloat = 8, b: CGFloat = 2.4, co = CGFloat(cos(angle)), si = CGFloat(sin(angle))
        c.fill(Self.path([CGPoint(x: x, y: y), CGPoint(x: x - l * co + b * si, y: y - l * si - b * co), CGPoint(x: x - l * co - b * si, y: y - l * si + b * co)], closed: true), with: .color(ink))
    }
    /// Køb peger op, salg ned. Skriften har ikke tegnene, så de tegnes.
    func triangle(_ p: CGPoint, up: Bool, _ ink: Color = QS.bone, size: CGFloat = 9) { c.fill(Triangle(up: up).path(in: CGRect(x: p.x - size / 2, y: p.y - size * 0.42, width: size, height: size * 0.84)), with: .color(ink)) }
    /// Modellen på en skala
    func diamond(_ p: CGPoint, size: CGFloat = 7, _ ink: Color = QS.bone, fill: Color = QS.bg) {
        poly([CGPoint(x: p.x, y: p.y - size), CGPoint(x: p.x + size * 0.72, y: p.y), CGPoint(x: p.x, y: p.y + size), CGPoint(x: p.x - size * 0.72, y: p.y)], ink, closed: true, fill: fill)
    }
    func dot(_ p: CGPoint, _ r: CGFloat = 2.4, _ ink: Color = QS.bone, hollow: Bool = false) {
        let q = Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
        c.fill(q, with: .color(hollow ? QS.bg : ink))
        if hollow { c.stroke(q, with: .color(ink), lineWidth: 1.2) }
    }
    /// Et trins nummer. Det første, der venter på dig, er fyldt.
    func number(_ n: Int, _ p: CGPoint, r: CGFloat = 11, filled: Bool) {
        let q = Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
        c.fill(q, with: .color(filled ? QS.bone : QS.bg))
        c.stroke(q, with: .color(filled ? QS.bone : QS.dim), lineWidth: 1)
        text("\(n)", p.x, p.y, filled ? QS.bg : QS.text, .middle, medium: filled)
    }

    // MARK: Skravering og brud

    /// 45 grader: kan tabes, eller er tabt fra toppen. Bruges ikke til andet.
    func hatch(_ pts: [CGPoint], _ ink: Color = Pen.loss, gap: CGFloat = 6, p: Double = 1) {
        let r = Self.path(pts, closed: true).boundingRect
        guard p > 0, r.width >= 1, r.height >= 1 else { return }
        var g = c
        g.clip(to: Self.path(pts, closed: true))
        // Stregerne følger lærredet og ikke fladen, så to flader ved siden af hinanden hænger sammen
        let from = ((r.minX - r.height + r.maxY) / gap).rounded(.up) * gap - r.maxY, to = Draw.mix(from, r.maxX, p)
        var q = Path(), x = from
        while x < to { q.move(to: CGPoint(x: x, y: r.maxY)); q.addLine(to: CGPoint(x: x + r.height, y: r.minY)); x += gap }
        g.stroke(q, with: .color(ink), lineWidth: 1)
    }
    func hatch(_ r: CGRect, _ ink: Color = Pen.loss, gap: CGFloat = 6, p: Double = 1) { hatch(Self.corners(r), ink, gap: gap, p: p) }
    static func corners(_ r: CGRect) -> [CGPoint] { [CGPoint(x: r.minX, y: r.minY), CGPoint(x: r.maxX, y: r.minY), CGPoint(x: r.maxX, y: r.maxY), CGPoint(x: r.minX, y: r.maxY)] }

    /// En kant med et knæk: længden kendes ikke
    func brk(_ x: CGFloat, _ a: CGFloat, _ b: CGFloat, _ ink: Color = QS.bone) {
        let k = (a + b) / 2
        poly([CGPoint(x: x, y: a - 5), CGPoint(x: x, y: k - 7), CGPoint(x: x - 5, y: k - 3), CGPoint(x: x + 5, y: k + 3), CGPoint(x: x, y: k + 7), CGPoint(x: x, y: b + 5)], ink)
    }

    // MARK: Mål

    /// Lodret mål med tallet på linjen. Er der ikke plads, står pilene og tallet udenfor.
    func dimV(_ x: CGFloat, _ a: CGFloat, _ b: CGFloat, _ lines: [String], _ ink: Color = QS.bone, size: CGFloat? = nil, below: Bool = false, p: Double = 1) {
        guard p > 0 else { return }
        let y1 = min(a, b), y2 = max(a, b), m = (y1 + y2) / 2, s = size ?? sheet.data, row = s * 1.22, tall = CGFloat(lines.count) * row, show = Draw.part(p, 0.5, 1)
        func numbers(_ at: CGFloat) { for (i, q) in lines.enumerated() { text(q, x, at + (CGFloat(i) - CGFloat(lines.count - 1) / 2) * row, i == 0 ? ink : QS.text, size: s, .middle, italic: true, on: QS.bg, a: show) } }
        if y2 - y1 > tall + (sheet.column < 380 ? 16 : 26) {
            v(x, m, y1, ink, p: p); v(x, m, y2, ink, p: p)
            if p > 0.95 { arrow(x, y1, -.pi / 2, ink); arrow(x, y2, .pi / 2, ink) }
            numbers(m)
        } else {
            v(x, y1 - 18, y1, ink, p: p); v(x, y2 + 18, y2, ink, p: p); v(x, y1, y2, ink, p: p)
            if p > 0.95 { arrow(x, y1, .pi / 2, ink); arrow(x, y2, -.pi / 2, ink) }
            numbers(below ? y2 + 18 + tall / 2 : y1 - 18 - tall / 2)
        }
    }

    func dimH(_ y: CGFloat, _ a: CGFloat, _ b: CGFloat, _ s: String, _ ink: Color = QS.bone, size: CGFloat? = nil, before: Bool = false, p: Double = 1) {
        guard p > 0 else { return }
        let x1 = min(a, b), x2 = max(a, b), m = (x1 + x2) / 2, z = size ?? sheet.label, show = Draw.part(p, 0.5, 1)
        if x2 - x1 > 18 {
            h(y, m, x1, ink, p: p); h(y, m, x2, ink, p: p)
            if p > 0.95 { arrow(x1, y, .pi, ink); arrow(x2, y, 0, ink) }
        } else {
            h(y, x1 - 14, x1, ink, p: p); h(y, x2 + 14, x2, ink, p: p); h(y, x1, x2, ink, p: p)
            if p > 0.95 { arrow(x1, y, 0, ink); arrow(x2, y, .pi, ink) }
        }
        guard !s.isEmpty else { return }
        if x2 - x1 > width(s, z) + 34 { text(s, m, y, ink, size: z, .middle, italic: true, on: QS.bg, a: show) } else { text(s, before ? x1 - 20 : x2 + 20, y, ink, size: z, before ? .right : .left, italic: true, a: show) }
    }

    /// Et faktum med en streg ind til stedet. Stregen går ud fra tekstens nærmeste kant.
    func leader(_ l: TradePlan.Leader, p: Double = 1) {
        let ty = l.box.minY + sheet.data * 0.5, right = l.foot.x > l.box.maxX, edge = right ? l.box.maxX : l.box.minX, knee = edge + (right ? 14 : -14)
        dot(l.foot)
        line(l.foot, CGPoint(x: knee, y: ty), QS.text, p: Draw.part(p, 0, 0.6))
        if p > 0.6 { h(ty, knee, edge, QS.text) }
        for (i, s) in l.lines.enumerated() {
            text(s, right ? l.box.maxX - 6 : l.box.minX + 6, ty + (i > 0 ? sheet.data * 0.35 + CGFloat(i) * sheet.label * 1.3 : 0), i == 0 ? QS.bone : QS.text, size: i == 0 ? sheet.data : sheet.label, right ? .right : .left, a: Draw.part(p, 0.4, 1))
        }
    }

    // MARK: Kurser

    /// Op er fyldt og hvid, ned er hul og grå. Dagen i gang er stiplet, for den er ikke lukket.
    func candle(_ x: CGFloat, open: CGFloat, high: CGFloat, low: CGFloat, close: CGFloat, half: CGFloat, live: Bool = false, t: Double = 1) {
        guard t > 0 else { return }
        let up = close <= open, ink = up ? Color(hex: 0xECECEC) : Color(hex: 0x8C8C8C), m = (high + low) / 2
        func y(_ v: CGFloat) -> CGFloat { Draw.mix(m, v, t) }
        c.stroke(Path { $0.move(to: CGPoint(x: x, y: y(high))); $0.addLine(to: CGPoint(x: x, y: y(low))) }, with: .color(ink), lineWidth: 1)
        let top = y(min(open, close)), r = CGRect(x: x - half, y: top, width: half * 2, height: max(1, y(max(open, close)) - top))
        box(r, ink, dash: live ? [2, 2] : [], fill: up && !live ? ink : QS.bg)
    }
}

// MARK: Former til almindelige visninger

/// Køb op, salg ned
struct Triangle: Shape {
    let up: Bool
    func path(in r: CGRect) -> Path {
        let a = up ? r.maxY : r.minY, b = up ? r.minY : r.maxY
        return Pen.path([CGPoint(x: r.minX, y: a), CGPoint(x: r.maxX, y: a), CGPoint(x: r.midX, y: b)], closed: true)
    }
}
struct SideMark: View {
    let side: Int
    init(_ side: Int) { self.side = side }
    var body: some View { Triangle(up: side >= 0).fill(.foreground).frame(width: 9, height: 8).accessibilityLabel(side >= 0 ? "Buy" : "Sell") }
}
struct Diamond: Shape {
    func path(in r: CGRect) -> Path { Pen.path([CGPoint(x: r.midX, y: r.minY), CGPoint(x: r.maxX, y: r.midY), CGPoint(x: r.midX, y: r.maxY), CGPoint(x: r.minX, y: r.midY)], closed: true) }
}
/// Et flueben, tegnet med samme streg som resten
struct Check: Shape {
    func path(in r: CGRect) -> Path { Pen.path([CGPoint(x: r.minX, y: r.minY + r.height * 0.55), CGPoint(x: r.minX + r.width * 0.35, y: r.maxY), CGPoint(x: r.maxX, y: r.minY)]) }
}
struct Hatch: View {
    var ink = Pen.loss
    var gap: CGFloat = 6
    var body: some View { Canvas { c, s in Pen(c: c).hatch(CGRect(origin: .zero, size: s), ink, gap: gap) }.accessibilityHidden(true) }
}
