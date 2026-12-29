// Handlen som måltegning: kurserne, entry, stop og udgang, afstandene på deres egne linjer og snit A–A med beløbene pr. konto.
import SwiftUI

struct TradeDrawing: View {
    let chart: TradeChart
    var facts = TradeFacts()
    /// Tallene er for gamle til at handle på
    var old = false
    /// Uden akser, mål og snit, fx i menulinjens panel
    var compact = false
    /// Vis + og − og nøglen til stregerne under skalaen
    var controls = true
    /// Dagen under markøren
    @Binding var at: Int?

    @Environment(\.sheet) private var sheet
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var days: Int?
    @State private var key = false
    @State private var shown = 0.0
    @State private var run: Task<Void, Never>?
    @State private var memory = PlanMemory()
    /// Velkomsten ligger over: tegningen venter, til pladen er landet
    @Environment(\.drawingWaits) private var waits

    init(_ chart: TradeChart, _ facts: TradeFacts = TradeFacts(), old: Bool = false, compact: Bool = false, controls: Bool = true, at: Binding<Int?> = .constant(nil)) {
        self.chart = chart; self.facts = facts; self.old = old; self.compact = compact; self.controls = controls; _at = at
    }

    var body: some View {
        GeometryReader { g in
            if g.size.width > 80, g.size.height > 60 {
                let plan = memory.plan(chart, facts, g.size, days: days, compact: compact, sheet: sheet)
                ZStack(alignment: .topLeading) {
                    TradeSheet(plan: plan, sheet: sheet, old: old, p: still ? 1 : shown)
                    if !compact {
                        TradePointer(plan: plan, sheet: sheet, at: $at)
                        if controls { buttons(plan) }
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(plan.spoken(old: old))
                .preference(key: DrawingFrame.self, value: compact ? nil : g.frame(in: .global))
            }
        }
        // Ét sted for begge dele. Skifter ventetiden, mens tegningen kommer frem, må den ikke blive stående tom.
        .onChange(of: waits, initial: true) { was, now in if now { run?.cancel(); shown = 0 } else if was { draw(0.5, from: 0.5) } else { draw(0.8) } }
        .onDisappear { run?.cancel(); shown = 1 }
        // Et nyt par måles op igen: først stregerne, så tallene
        .onChange(of: chart.sym) { draw(0.4); at = nil; days = nil }
    }

    private func draw(_ seconds: Double, from: Double = 0) {
        guard !still else { shown = 1; return }
        shown = from
        // Skridt for skridt og ikke withAnimation: den kunne gå i stå på 0 i et smalt vindue, så tegningen stod tom
        run?.cancel()
        run = Task { @MainActor in
            let start = Date()
            while !Task.isCancelled, shown < 1 {
                try? await Task.sleep(for: .milliseconds(16))
                if !Task.isCancelled { shown = min(1, from + (1 - from) * Date().timeIntervalSince(start) / seconds) }
            }
        }
    }

    private func buttons(_ plan: TradePlan) -> some View {
        let all = TradePlan.windows, fewer = all.last { $0 < plan.count }, more = all.first { $0 > plan.count && plan.count < chart.bars.count }
        return HStack(spacing: 0) {
            Button { days = fewer } label: { Sign(plus: true) }.disabled(fewer == nil)
                .keyboardShortcut("+", modifiers: .command).help("Show fewer days (⌘+)").accessibilityLabel("Show fewer days")
            Button { days = more } label: { Sign(plus: false) }.disabled(more == nil)
                .keyboardShortcut("-", modifiers: .command).help("Show more days (⌘−)").accessibilityLabel("Show more days")
            if plan.scale > 120 {
                Text("\(plan.count) d").qsLabel().foregroundStyle(QS.dim).fixedSize().padding(.leading, 4).accessibilityLabel("\(plan.count) days")
                Button("Key") { key.toggle() }
                    .popover(isPresented: $key, arrowEdge: .bottom) { StrokeKey().padding(18).background(QS.bg) }
                    .help("What the strokes mean").accessibilityLabel("Key to the strokes")
            }
        }
        .buttonStyle(QuietStyle())
        .frame(height: 28)
        .offset(x: plan.axis + 2, y: plan.y1 + 6)
    }

    private struct Sign: View {
        let plus: Bool
        var body: some View {
            Path { p in
                p.move(to: CGPoint(x: 0, y: 4.5)); p.addLine(to: CGPoint(x: 9, y: 4.5))
                if plus { p.move(to: CGPoint(x: 4.5, y: 0)); p.addLine(to: CGPoint(x: 4.5, y: 9)) }
            }
            .stroke(.foreground, lineWidth: 1).frame(width: 9, height: 9)
        }
    }
}

/// Hvor hovedtegningen står i vinduet. Velkomstens plade lander her.
struct DrawingFrame: PreferenceKey {
    static let defaultValue: CGRect? = nil
    static func reduce(value: inout CGRect?, nextValue: () -> CGRect?) { value = value ?? nextValue() }
}
extension EnvironmentValues { @Entry var drawingWaits = false }

/// Planen regnes kun om, når noget i den har ændret sig. Det koster at finde plads til henvisningerne.
private final class PlanMemory {
    private struct Key: Equatable { let chart: TradeChart, facts: TradeFacts, size: CGSize, days: Int?, compact: Bool, sheet: SheetSize }
    private var last: (key: Key, plan: TradePlan)?
    func plan(_ chart: TradeChart, _ facts: TradeFacts, _ size: CGSize, days: Int?, compact: Bool, sheet: SheetSize) -> TradePlan {
        let key = Key(chart: chart, facts: facts, size: size, days: days, compact: compact, sheet: sheet)
        if let last, last.key == key { return last.plan }
        let plan = TradePlan(chart, facts, size: size, days: days, compact: compact, label: sheet.label, data: sheet.data, advance: QSFont.advance)
        last = (key, plan)
        return plan
    }
}

extension TradePlan {
    /// Hele tegningen i ord
    func spoken(old: Bool) -> String {
        var s = [chart.spoken(old: old)]
        if noStop { s.append("This trade has no stop. The money at stake is not known.") }
        if let entry, let stop, side != 0 {
            s.append("\(Draw.pips(entry - stop, facts.pip)) pips from \(kind == .waiting ? "the limit" : "entry") to the stop, which is 1 R.")
            if let v = second, let r = r(v) { s.append("\(Draw.pips(v - entry, facts.pip)) pips from entry to \(v == now ? "the price" : "the exit"), \(Fmt.r(r)).") }
        }
        if kind == .waiting, let entry { s.append("The price is \(Draw.pips(now - entry, facts.pip)) pips from the \(side > 0 ? "buy" : "sell") limit \(text(entry)).") }
        if let t = facts.timeStop { s.append("Time stop \(DayNo.text(t)).") }
        s += facts.slices.map { "\($0.name), \(Fmt.lots($0.lots)) lots, \($0.stop == nil ? "no stop, the loss is not known" : "\(Fmt.money($0.risk)) lost at the stop")" + ($0.pnl.map { ", now \(Fmt.money($0, plus: true))" } ?? "") + ($0.wait.map { ", \($0)" } ?? "") + "." }
        s += leaders.map { $0.lines.joined(separator: ", ") + "." } + facts.about.map { "\($0.name) \($0.value)." } + foot.map { $0.hasSuffix(".") ? $0 : $0 + "." }
        return s.joined(separator: " ")
    }
    func name(_ t: Tag, old: Bool) -> String {
        switch t.name {
        case .entry: "Entry"
        case .stop: "Stop"
        case .exit: "Exit"
        case .limit: side != 0 ? "Limit" : t.price == facts.buyLimit ? "Buy limit" : "Sell limit"
        case .now: old ? "Old price" : kind == .signal ? "Entry" : chart.bars[chart.bars.count - 1].live || abs(t.price - chart.bars[chart.bars.count - 1].c) > facts.pip * 0.05 ? "Price now" : "Close \(Draw.day(chart.bars[chart.bars.count - 1].day))"
        }
    }
}

// MARK: Tegningen

private struct TradeSheet: View, Animatable {
    let plan: TradePlan
    let sheet: SheetSize
    let old: Bool
    var p: Double
    var animatableData: Double { get { p } set { p = newValue } }

    var body: some View {
        Canvas { c, _ in
            let pen = Pen(c: c, sheet: sheet)
            grid(pen)
            mean(pen)
            candles(pen)
            if let g = plan.ring { ring(pen, g) }
            trade(pen)
            tags(pen)
            if plan.compact { return }
            for l in plan.leaders { pen.leader(l, p: Draw.part(p, 0.66, 1)) }
            foot(pen)
            section(pen)
        }
    }

    private var line: Double { Draw.part(p, 0.3, 0.55) }
    private var measure: Double { Draw.part(p, 0.5, 0.78) }
    private var words: Double { Draw.part(p, 0.66, 1) }

    private func grid(_ pen: Pen) {
        guard !plan.compact else { return }
        let a = Draw.part(p, 0, 0.2), busy = plan.tags.map(\.at)
        for t in plan.ticks {
            pen.h(t.y, plan.x0, plan.x1, Pen.grid, p: a)
            pen.h(t.y, plan.axis, plan.axis + 5, QS.dim, p: a)
            if !busy.contains(where: { abs($0 - t.y) < plan.tagHeight * 0.85 }) { pen.text(t.text, plan.axis + 11, t.y, QS.dim, a: a) }
        }
        pen.v(plan.axis, plan.y0 - 8, plan.y1, p: a)
        pen.h(plan.y1, plan.x0, plan.sectionX, p: a)
        let stop = plan.facts.timeStop.map { _ in plan.to - pen.width("time stop 28 Dec") } ?? .infinity
        for m in plan.months where m.named {
            pen.v(m.x, plan.y1, plan.y1 + 6, QS.dim, p: a)
            if m.x + 30 < stop { pen.text(m.text, m.x + 4, plan.y1 + 13, QS.dim, a: a) }
        }
    }

    private func mean(_ pen: Pen) {
        let bars = plan.chart.bars
        // Tomme dage deler linjen, så den ikke går over et hul
        var run: [CGPoint] = []
        for i in plan.first..<bars.count {
            if let m = bars[i].mean { run.append(CGPoint(x: plan.x(i), y: min(plan.y1, max(plan.y0 - 8, plan.y(m))))) } else { pen.poly(run, QS.series[2], dash: QS.centre, p: Draw.part(p, 0.1, 0.45)); run = [] }
        }
        pen.poly(run, QS.series[2], dash: QS.centre, p: Draw.part(p, 0.1, 0.45))
    }

    private func candles(_ pen: Pen) {
        let q = Draw.part(p, 0, 0.5), half = max(1.2, plan.step * 0.32)
        for i in plan.first..<plan.chart.bars.count {
            let b = plan.chart.bars[i], from = Double(i - plan.first) / Double(plan.count) * 0.8
            pen.candle(plan.x(i), open: plan.y(b.o), high: plan.y(b.h), low: plan.y(b.l), close: plan.y(b.c), half: half, live: b.live, t: Draw.out(Draw.part(q, from, from + 0.2)))
        }
    }

    private func ring(_ pen: Pen, _ g: TradePlan.Ring) {
        pen.c.stroke(Path(ellipseIn: CGRect(x: g.centre.x - g.rx, y: g.centre.y - g.ry, width: g.rx * 2, height: g.ry * 2)).trimmedPath(from: 0, to: Draw.out(Draw.part(p, 0.45, 0.75))), with: .color(QS.dim), lineWidth: 1)
        pen.text("B", g.centre.x - g.rx - 9, g.label, QS.bone, .middle, medium: true, on: QS.bg, a: words)
    }

    /// Handlen som emne: pris gange tid
    private func trade(_ pen: Pen) {
        let now = plan.y(plan.now)
        pen.h(now, plan.lastX + plan.step * 0.4, plan.axis, QS.dim, dash: [2, 3], p: line)
        guard plan.side != 0, let entry = plan.entry else {
            for t in plan.tags where t.name == .limit { pen.h(t.y, plan.lastX + plan.step, plan.axis, QS.dim, dash: QS.ahead, p: line) }
            return
        }
        let a = plan.from, b = plan.to, yi = plan.y(entry)
        guard let stop = plan.stop else {
            pen.h(yi, a, b, QS.bone, 2, p: line)
            if let e = plan.exit { pen.h(plan.y(e), a, b, QS.bone, 2, dash: plan.facts.closing ? [] : QS.ahead, p: line) }
            // I det lille panel er der ingen fri plads. Der står det under tegningen.
            if plan.noStop, !plan.compact { pen.text("No stop on this trade", plan.axis - 8, yi + (plan.side > 0 ? 16 : -16), QS.alarm, size: sheet.data, .right, medium: true, on: QS.bg, a: words) }
            return
        }
        let ys = plan.y(stop), yu = plan.exit.map(plan.y), faded = plan.kind == .waiting || plan.kind == .model, ink = faded ? QS.dim : QS.bone, w: CGFloat = faded ? 1 : 2, dash = plan.kind == .waiting ? QS.ahead : []
        pen.hatch(CGRect(x: a, y: min(yi, ys), width: b - a, height: abs(yi - ys)), faded ? Pen.faded : Pen.loss, p: line)
        if plan.kind == .open, (now - ys) * (ys - yi) > 0 {
            // Kursen er forbi stoppet, så tabet går helt til kursen
            pen.hatch(CGRect(x: a, y: min(now, ys), width: b - a, height: abs(now - ys)), Pen.loss, p: line)
            pen.h(now, a, b, ink, dash: QS.ahead, p: line)
        }
        pen.h(yi, a, b, ink, w, dash: dash, p: line)
        pen.h(ys, a, b, ink, w, dash: dash, p: line)
        if !plan.cutLeft { pen.v(a, yi, ys, ink, dash: dash, p: line) }
        if let yu {
            pen.h(yu, a, b, ink, w, dash: plan.facts.closing ? [] : QS.ahead, p: line)
            if !plan.cutLeft { pen.v(a, yi, yu, ink, p: line) }
        }
        let top = min(yi, ys, yu ?? yi), low = max(yi, ys, yu ?? yi)
        if plan.openEnded { if line >= 1 { pen.brk(b, min(yi, ys), max(yi, ys), ink) } } else { pen.v(b, top, low, ink, p: line) }
        guard !plan.compact else { return }

        // Hjælpelinjer over skalaen og ind i snittet
        let end = plan.facts.slices.isEmpty || plan.section == 0 ? plan.axis : plan.size.width - 10
        for y in [yi, ys, yu].compactMap({ $0 }) { pen.h(y, b + 4, end, Pen.faded, p: measure) }
        if plan.gutter > 40, let unit = plan.unit {
            pen.dimV(plan.dimX, yi, ys, ["\(Draw.pips(unit, plan.facts.pip)) pips", "1 R"], below: ys > yi, p: measure)
            if let v = plan.second, let r = plan.r(v), r > 0, abs(plan.y(v) - yi) > 1 {
                pen.dimV(plan.dimX, yi, plan.y(v), ["\(Draw.pips(v - entry, plan.facts.pip)) pips", v == plan.now ? Draw.r(r) : "\(Fmt.number(r)) R"], below: plan.y(v) > yi, p: measure)
            }
            if plan.kind == .open, let r = plan.r(plan.now), r < 0 { inner(pen, yi, Draw.r(r)) }
        }
        if plan.kind == .waiting, abs(now - yi) > 14 { pen.dimV((a + b) / 2, now, yi, ["\(Draw.pips(plan.now - entry, plan.facts.pip)) pips"], below: plan.side < 0, p: measure) }
        if let stopDay = plan.facts.timeStop, plan.kind == .signal || plan.kind == .model {
            let under = low + 17 < plan.y1 - 12, y = under ? low + 17 : top - 17, from = under ? low : top, by: CGFloat = under ? 5 : -5
            pen.v(a, from, y + by, p: measure); pen.v(b, from, y + by, p: measure)
            // Er der kun plads til målet i pips under stoppet, står dagene på den anden side
            pen.dimH(y, a, b, "\(plan.ahead - 1) days", before: ys > yi && under && ys - yi < 48, p: measure)
            pen.text("time stop \(Draw.day(stopDay))", b + 6, plan.y1 + 13, QS.text, .right, a: words)
            pen.v(b, plan.y1, plan.y1 + 6, QS.bone, p: measure)
        }
    }
    /// Hvad handlen har tabt indtil nu, målt inde i det skraverede
    private func inner(_ pen: Pen, _ yi: CGFloat, _ r: String) {
        let y = plan.y(plan.now)
        guard abs(y - yi) > 6, plan.to - plan.from > 60 else { return }
        let x = plan.from + (plan.to - plan.from) * 0.55, dir: CGFloat = y > yi ? 1 : -1
        // Er der ikke plads til tallet mellem entry og kursen, står det lige på den anden side af kursen, stadig i det skraverede
        guard abs(y - yi) < sheet.data * 1.22 + (sheet.column < 380 ? 16 : 26) else { return pen.dimV(x, yi, y, [r], p: measure) }
        pen.v(x, yi, y, QS.bone, p: measure)
        if measure > 0.95 { pen.arrow(x, y, dir > 0 ? .pi / 2 : -.pi / 2) }
        pen.text(r, x, y + dir * 13, QS.bone, size: sheet.data, .middle, italic: true, on: QS.bg, a: measure)
    }

    private func tags(_ pen: Pen) {
        let h = plan.tagHeight, x = plan.axis + 7, w = plan.scale - 9
        if plan.compact { pen.v(plan.axis, plan.y0, plan.y1) }
        guard words > 0 else { return }
        var q = pen
        q.c.opacity = words
        for t in plan.tags {
            let on = t.name == .now && !plan.noStop, box = CGRect(x: x, y: (t.at - h / 2).rounded() + 0.5, width: w - 1, height: h - 1)
            q.line(CGPoint(x: plan.axis, y: t.y), CGPoint(x: x, y: t.at), QS.bone)
            q.box(box, on ? QS.bone : QS.edge, fill: on ? QS.bone : QS.bg)
            let used = q.text(plan.text(t.price), x + 4, t.at, on ? QS.bg : QS.bone, size: plan.compact ? sheet.label : sheet.data, medium: true)
            let name = plan.name(t, old: old)
            if q.width(name) < w - used - 14 { q.text(name, x + used + 12, t.at, on ? Color(hex: 0x333333) : QS.text) }
        }
    }

    private func foot(_ pen: Pen) {
        var x = plan.x0
        for (i, s) in plan.foot.enumerated() {
            let w = pen.width(s)
            // Første linje forkortes hellere, end den forsvinder
            if x + w < plan.axis - 8 { x += pen.text(s, x, plan.y1 + 31, i == 0 ? QS.text : QS.dim, a: words) + 26 } else if i == 0 {
                let fits = max(0, Int((plan.axis - 30 - x) / pen.width("0")))
                pen.text(s.prefix(fits) + "...", x, plan.y1 + 31, a: words)
                return
            }
        }
    }

    // MARK: Snit A–A

    /// Samme højder som i tegningen, nu i dollar pr. konto. Uden en handel står parrets egne tal her.
    private func section(_ pen: Pen) {
        guard plan.section > 0 else { return }
        let x0 = plan.sectionX + 12, x1 = plan.size.width - 12, all = plan.facts.slices
        guard !all.isEmpty, let entry = plan.entry else {
            guard !plan.facts.about.isEmpty else { return }
            var y = plan.y0 - 14
            pen.text("About \(plan.chart.sym)", x0, y, QS.bone, size: sheet.data, a: measure)
            y += 14
            for l in plan.facts.about {
                pen.h(y, x0, x1, QS.rule, p: measure)
                if pen.width(l.name) + pen.width(l.value, sheet.data) + 10 < x1 - x0 {
                    pen.text(l.name, x0, y + 14, QS.dim, a: words); pen.text(l.value, x1, y + 14, QS.bone, size: sheet.data, .right, a: words); y += 28
                } else {
                    pen.text(l.name, x0, y + 14, QS.dim, a: words)
                    for line in wrap(l.value, Int((x1 - x0) / pen.width("0", sheet.data))) { y += 17; pen.text(line, x0, y + 14, QS.bone, size: sheet.data, a: words) }
                    y += 28
                }
                if y > plan.y1 - 30 { break }
            }
            return
        }
        // Snittet lægges ved i dag
        let mx = plan.lastX + plan.step * 0.5
        for (y, d) in [(plan.y0 - 6, 1.0), (plan.y1, -1.0)] { pen.v(mx, y, y + 13 * d, QS.bone, 2, p: line) }
        pen.h(plan.y0 - 5, mx, mx + 13, QS.bone, p: line)
        if line > 0.95 { pen.arrow(mx + 15, plan.y0 - 5, 0); pen.text("A", mx + 21, plan.y0 - 5, QS.bone, medium: true) }
        pen.text("Section A–A", x0, plan.y0 - 14, QS.bone, size: sheet.data, a: measure)

        let own = plan.kind == .open, loss: CGFloat = plan.side > 0 ? 1 : -1, cw = (x1 - x0) / CGFloat(all.count)
        let cuts = all.map { Cut($0, plan, entry: entry, loss: loss) }
        // Navn og lots står på samme linje for alle konti, forbi det yderste mærke
        let far = cuts.map(\.end).max { $0 * loss < $1 * loss } ?? plan.y(entry), base = min(plan.y1 - 20, max(plan.y0 + 10, loss > 0 ? far + 20 : far - 34))
        for (j, c) in cuts.enumerated() {
            let x = x0 + cw * (CGFloat(j) + 0.5), half = min(26, cw * 0.34), k = c.slice, ink = k.wait == nil ? QS.bone : QS.dim
            // Mange konti ved siden af hinanden: først en mindre skrift, så tusinder, så to beløb aldrig løber sammen
            func number(_ usd: Double, _ y: CGFloat, _ ink: Color, exact: String? = nil) {
                let sign = usd < 0 ? "−" : "+", long = exact ?? sign + Fmt.usd(abs(usd), digits: 0), small = pen.width(long, sheet.data) > cw - 4
                let s = small && pen.width(long) > cw - 2 && abs(usd) >= 1000 ? sign + "$\(Fmt.number(abs(usd) / 1000, digits: 1))k" : long
                pen.text(s, x, y, ink, size: small ? sheet.label : sheet.data, .middle, on: QS.bg, a: words)
            }
            pen.v(x, plan.y0 + 8, plan.y1, QS.rule, dash: QS.centre, p: measure)
            if let ys = c.stop {
                let r = CGRect(x: x - half, y: min(c.entry, ys), width: half * 2, height: abs(c.entry - ys))
                pen.box(r, nil, fill: QS.bg)
                pen.hatch(r, k.wait == nil ? Pen.loss : Pen.faded, p: measure)
                pen.box(r, ink, 1.5, dash: k.wait == nil ? [] : QS.ahead)
                if let now = c.now, (now - ys) * loss > 0 {
                    // Kursen er forbi stoppet. Tabet er større end planlagt, så det skraverede går helt til kursen.
                    let more = CGRect(x: x - half, y: min(now, ys), width: half * 2, height: abs(now - ys))
                    pen.box(more, nil, fill: QS.bg)
                    pen.hatch(more, Pen.loss, p: measure)
                    pen.box(more, ink, dash: QS.ahead)
                }
            } else {
                // Uden et stop er snittet åbent nedad: ingen ved, hvor meget der kan tabes
                pen.box(CGRect(x: x - half, y: min(c.entry, c.open), width: half * 2, height: abs(c.open - c.entry)), nil, fill: QS.bg)
                for e in [x - half, x + half] { pen.v(e, c.entry, c.open, QS.alarm, 1.5, p: measure) }
                pen.h(c.entry, x - half, x + half, QS.alarm, 2, p: measure)
            }
            // Fyldt eller skraveret følger kursens side af entry. Beløbet kan have det modsatte fortegn, når swap er større end bevægelsen.
            if let y = c.gain, abs(y - c.entry) > 1 {
                let r = CGRect(x: x - half, y: min(c.entry, y), width: half * 2, height: abs(c.entry - y))
                if k.wait == nil { var q = pen; q.c.opacity = measure; q.box(r, nil, fill: Color(hex: 0xE8E8E8)) } else { pen.box(r, ink, dash: QS.ahead) }
            }
            if let now = c.now, c.gain == nil { pen.h(now, x - half - 4, x + half + 4, QS.bone, 2, p: measure) }
            if let y = c.lostAt { number(-abs(k.risk), y, ink) } else if c.stop == nil { pen.text("no stop", x, c.noStopAt, QS.alarm, size: sheet.data, .middle, medium: true, on: QS.bg, a: words) }
            if let m = c.money { number(m.usd, m.y, ink, exact: own ? QS.minus(Fmt.money(m.usd, plus: true)) : nil) }
            if let m = c.money, m.swap { pen.text(cw > pen.width("incl. swap") + 4 ? "incl. swap" : "swap", x, m.y + m.step, QS.text, .middle, on: QS.bg, a: words) }
            pen.text(short(k.name, Int((cw - 4) / pen.width("0"))), x, base, ink, .middle, on: QS.bg, a: words)
            let size = "\(Fmt.lots(k.lots)) lots"
            pen.text(k.wait.map { w in pen.width(w) < cw ? w : w.hasPrefix("wait") ? "wait" : w.components(separatedBy: " ").last ?? w } ?? (pen.width(size) < cw ? size : Fmt.lots(k.lots)), x, base + 15, ink, .middle, on: QS.bg, a: words)
        }
        let ahead = !own && (plan.exit.map { ($0 - entry) * Double(plan.side) <= 0 } ?? true), bare = own && all.allSatisfy { $0.stop == nil }, under = bare ? "now, there is no stop" : own ? "at the stop, and now" : ahead ? "at the stop" : "at the stop, and at the exit"
        pen.text(pen.width(under) < x1 - x0 ? under : own ? (bare ? "now" : "stop and now") : "stop and exit", x0, plan.y1 + 13, QS.dim, a: words)
    }

    /// Én konto i snittet: hvor dens egne kurser og tallene står. Tallene skubbes væk fra hinanden mod tabssiden.
    private struct Cut {
        let slice: TradeFacts.Slice
        let entry: CGFloat
        /// Kontoens stop, kursen nu for en åben handel, og kanten af det fyldte, når kursen er på gevinstens side
        var stop, now, gain: CGFloat?
        /// Tabet ved stoppet, og beløbet nu eller ved udgangen
        var lostAt: CGFloat?
        var money: (usd: Double, y: CGFloat, step: CGFloat, swap: Bool)?
        /// Enden på de åbne kanter, når der intet stop er, og ordene ved dem
        var open: CGFloat = 0, noStopAt: CGFloat = 0
        /// Det yderste mærke på tabssiden
        var end: CGFloat = 0

        init(_ k: TradeFacts.Slice, _ plan: TradePlan, entry shared: Double, loss: CGFloat) {
            slice = k
            let price = k.entry ?? shared, side = Double(plan.side), row: CGFloat = 16
            entry = plan.y(price)
            stop = k.stop.map(plan.y)
            func beyond(_ a: CGFloat, _ b: CGFloat) -> Bool { (a - b) * loss > 0 }
            if plan.kind == .open {
                let at = plan.y(plan.now), up = (plan.now - price) * side > 0
                now = at
                if up { gain = at }
                if let pnl = k.pnl {
                    let swap = abs(plan.now - price) > plan.facts.pip * 0.05 && abs(pnl) >= 0.005 && (pnl > 0) != up
                    money = (pnl, up ? at - loss * 14 : at, up ? -loss * 14 : loss * 15, swap)
                }
                if let s = stop {
                    lostAt = s + loss * 14
                    if !up, let m = money {
                        let low = m.y + (m.swap ? m.step : 0)
                        if beyond(at, s) {
                            // Tabet ved stoppet på selve stoppets linje, og beløbet nu på kursens
                            lostAt = s
                            if abs(at - s) < row { money!.y = s + loss * row }
                        } else if !beyond(lostAt!, low + loss * (row - 1)) { lostAt = low + loss * row }
                    }
                }
            } else if let exit = plan.exit, let s = k.stop, (exit - price) * side > 0 {
                // Ligger et signals udgang på tabssiden, står kun prisen. Tabet er allerede målt til stoppet.
                let at = plan.y(exit), usd = k.risk * abs(exit - price) / max(abs(price - s), 1e-12)
                gain = at
                money = (usd, at - loss * 14, 0, false)
                lostAt = plan.y(s) + loss * 14
            } else { lostAt = stop.map { $0 + loss * 14 } }
            if stop == nil {
                open = entry + loss * 40
                if gain == nil, let m = money { let low = m.y + (m.swap ? m.step : 0) + loss * 18; if beyond(low, open) { open = low } }
                noStopAt = open + loss * 10
                lostAt = nil
            }
            let last = [stop, lostAt, stop == nil ? noStopAt : nil, gain == nil ? money.map { $0.y + ($0.swap ? $0.step : 0) } : nil].compactMap { $0 }
            end = last.max { $0 * loss < $1 * loss } ?? entry
        }
    }
    private func short(_ s: String, _ n: Int) -> String { s.count <= n ? s : String((s.split(separator: " ").last ?? "").suffix(max(0, n))) }
    private func wrap(_ s: String, _ n: Int) -> [String] {
        s.split(separator: " ").reduce(into: [String]()) { a, w in if let l = a.last, l.count + w.count + 1 <= n { a[a.count - 1] = l + " " + w } else { a.append("\(w)") } }
    }
}

// MARK: Mus, tastatur og mål

/// Sigtekornet og målebåndet ligger i deres eget lag, så tegningen ikke tegnes om, hver gang markøren flytter sig
private struct TradePointer: View {
    let plan: TradePlan
    let sheet: SheetSize
    @Binding var at: Int?
    @State private var pointer: CGPoint?
    @State private var tape: (from: CGPoint, to: CGPoint)?
    @FocusState private var focused: Bool

    var body: some View {
        Canvas { c, _ in
            let pen = Pen(c: c, sheet: sheet)
            if let tape { measure(pen, tape.from, tape.to) } else if let i = at, plan.chart.bars.indices.contains(i), i >= plan.first { cross(pen, i) }
            if focused { pen.box(CGRect(x: plan.x0 - 4, y: plan.y0 - 12, width: plan.axis - plan.x0 + 2, height: plan.y1 - plan.y0 + 14), QS.bone) }
        }
        .contentShape(.rect)
        .onContinuousHover { h in
            if case .active(let q) = h, plan.contains(q), let i = plan.index(q.x) { pointer = q; at = i } else { pointer = nil; at = nil }
        }
        #if os(macOS)
        .gesture(DragGesture(minimumDistance: 5).onChanged { d in
            let from = tape?.from ?? plan.inside(d.startLocation)
            tape = (from, plan.inside(d.location))
        })
        .onTapGesture { tape = nil }
        #endif
        .focusable(interactions: .activate)
        .focused($focused)
        .focusEffectDisabled()
        .onDays { d in
            pointer = nil
            at = max(plan.first, min(plan.chart.bars.count - 1, (at ?? plan.chart.bars.count) + d))
        }
        .onChange(of: plan.chart.sym) { tape = nil; pointer = nil }
        .onChange(of: plan.count) { tape = nil }
        // Esc fjerner målebåndet, også når tegningen ikke har fokus. Uden et bånd er tasten vinduets.
        .background { if tape != nil { Button("Clear the measurement") { tape = nil }.keyboardShortcut(.cancelAction).opacity(0).accessibilityHidden(true) } }
        .accessibilityElement()
        .accessibilityLabel("Daily candles")
        .accessibilityValue(value)
        .accessibilityAdjustableAction { d in
            let i = at ?? plan.chart.bars.count - 1
            at = max(plan.first, min(plan.chart.bars.count - 1, i + (d == .increment ? 1 : -1)))
        }
    }

    private var value: String {
        let b = plan.chart.bars[at.flatMap { plan.chart.bars.indices.contains($0) ? $0 : nil } ?? plan.chart.bars.count - 1]
        return "\(DayNo.text(b.day)), open \(plan.text(b.o)), high \(plan.text(b.h)), low \(plan.text(b.l)), close \(plan.text(b.c))"
    }

    private func cross(_ pen: Pen, _ i: Int) {
        let x = plan.x(i), y = pointer?.y ?? plan.y(plan.chart.bars[i].c)
        pen.v(x, plan.y0 - 8, plan.y1, QS.dim)
        pen.h(y, plan.x0, plan.axis, QS.dim)
        pen.box(CGRect(x: plan.axis + 7, y: y - 9, width: plan.scale - 9, height: 18), nil, fill: QS.text)
        pen.text(plan.text(plan.price(y)), plan.axis + 11, y, QS.bg, size: sheet.data, medium: true)
        pen.text(Draw.day(plan.chart.bars[i].day), x, plan.y1 + 13, QS.bg, .middle, on: QS.text)
    }

    private func measure(_ pen: Pen, _ a: CGPoint, _ b: CGPoint) {
        let m = plan.measure(a, b), x = b.x + (b.x > a.x ? 26 : -26)
        pen.box(CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(b.x - a.x), height: abs(b.y - a.y)), QS.dim, dash: QS.ahead)
        pen.h(a.y, b.x, x, QS.dim)
        pen.h(b.y, b.x, x, QS.dim)
        let sign = m.pips < 0 ? "−" : "+"
        pen.dimV(x, a.y, b.y, ["\(sign)\(Fmt.number(abs(m.pips), digits: 1)) pips", m.r.map { "\(Fmt.number($0)) R" } ?? "\(sign)\(Fmt.number(abs(m.move)))%"])
        if m.days > 0 { pen.dimH(max(a.y, b.y) + 18, a.x, b.x, m.days == 1 ? "1 day" : "\(m.days) days") }
    }
}

private extension View {
    @ViewBuilder func onDays(_ go: @escaping (Int) -> Void) -> some View {
        onKeyPress(keys: [.leftArrow, .rightArrow]) { k in go(k.key == .leftArrow ? -1 : 1); return .handled }
    }
}
