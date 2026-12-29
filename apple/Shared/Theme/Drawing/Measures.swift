// De øvrige tegninger: detalje B, bjælken for plads til tabsgrænserne, spænd med mærker, den lille måler og nøglen til stregerne.
import SwiftUI

// MARK: Detalje B

/// De seneste fem dage i stort, med snittet og grænsen for et signal
struct DetailDrawing: View {
    let chart: TradeChart
    /// Kursen, hvor et signal ville komme. nil = den tegnes ikke.
    var limit: Double?
    @Environment(\.sheet) private var sheet

    var body: some View {
        Canvas { c, s in draw(Pen(c: c, sheet: sheet), s) }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spoken)
    }

    private var five: ArraySlice<TradeChart.Bar> { chart.bars.suffix(5) }
    private var mean: Double? { chart.bars.last { $0.mean != nil }?.mean }
    private func price(_ p: Double) -> String { Fmt.price(p, digits: chart.digits) }
    private var spoken: String {
        (["Detail B, the last five days of \(chart.sym)"] + five.map { "\(Draw.day($0.day)) close \(price($0.c))" } + (mean.map { ["10-day average \(price($0))"] } ?? []) + (limit.map { ["signal limit \(price($0))"] } ?? [])).joined(separator: ", ")
    }

    private func draw(_ pen: Pen, _ s: CGSize) {
        guard five.count > 1, s.width > 120, s.height > 70, let last = five.last else { return }
        let room = pen.width("0.00000") + 20, r = max(30, min((s.height - 20) / 2, (s.width - room - 18) / 2)), c = CGPoint(x: r + 12, y: s.height / 2)
        var lo = five.map { min($0.l, $0.mean ?? $0.l) }.min() ?? 0, hi = five.map { max($0.h, $0.mean ?? $0.h) }.max() ?? 1
        let spread = hi - lo
        var limit = limit
        // Ligger grænsen langt væk, ville den gøre dagene små
        if let g = limit { if g > lo - spread * 0.5, g < hi + spread * 0.5 { lo = min(lo, g); hi = max(hi, g) } else { limit = nil } }
        let mid = (lo + hi) / 2, k = r * 1.36 / CGFloat(max(hi - lo, 1e-9)), step = r * 1.62 / CGFloat(five.count)
        func x(_ i: Int) -> CGFloat { c.x - r * 0.84 + (CGFloat(i) + 0.5) * step }
        func y(_ p: Double) -> CGFloat { c.y - CGFloat(p - mid) * k }
        let ring = Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2))
        pen.c.stroke(ring, with: .color(QS.edge), lineWidth: 1.5)
        var inside = pen
        inside.c.clip(to: ring)
        for (i, b) in five.enumerated() { inside.candle(x(i), open: y(b.o), high: y(b.h), low: y(b.l), close: y(b.c), half: step * 0.3, live: b.live) }
        inside.poly(five.enumerated().compactMap { i, b in b.mean.map { CGPoint(x: x(i), y: y($0)) } }, QS.dim, dash: QS.centre)
        if let limit { inside.h(y(limit), c.x - r, c.x + r, QS.text, dash: QS.ahead) }
        pen.text("B", 8, 12, QS.bone, size: sheet.data, medium: true)

        let n = five.count - 1
        var marks: [(name: String, p: Double, x: CGFloat)] = [("Price", last.c, x(n) + step * 0.3)]
        if let m = mean { marks.append(("Average", m, x(last.mean == nil ? n - 1 : n))) }
        if let limit { marks.append(("Limit", limit, c.x + sqrt(max(0, r * r - pow(y(limit) - c.y, 2))))) }
        let gap = Double(sheet.label * 2.5), put = TradeChart.spread(marks.map { Double(y($0.p)) }, gap: gap, in: gap / 2...max(gap / 2, Double(s.height) - gap / 2)), tx = c.x + r + 16
        for (m, t) in zip(marks, put) {
            let t = CGFloat(t)
            pen.line(CGPoint(x: m.x, y: y(m.p)), CGPoint(x: tx - 10, y: t), QS.dim)
            pen.h(t, tx - 10, tx - 3, QS.dim)
            pen.text(m.name, tx, t - sheet.label * 0.55, QS.dim)
            pen.text(price(m.p), tx, t + sheet.label * 0.65, m.name == "Price" ? QS.bone : QS.text)
        }
    }
}

// MARK: Plads til tabsgrænserne

/// Serverens tal for én konto. Det, der mangler, står som manglende.
struct LimitsFacts: Equatable, Identifiable {
    struct Odds: Equatable { let p, lo, hi: Double; let survive: Bool }
    let id, name, phase: String
    let size: Double
    var balance, now, floor, dayFloor, roomDay, roomTotal, risk, target, need: Double?
    var odds: Odds?
    /// En åben handel på kontoen har intet stop
    var noStop = false
    /// Hvad serveren ikke kunne levere
    var missing: String?
    /// Hvorfor tabsgrænserne mangler. Bufferen kan stadig give et gulv, og så er resten kun balancen.
    var unlimited: String?

    init(id: String, name: String, phase: String, size: Double) { self.id = id; self.name = name; self.phase = phase; self.size = size }
    init(_ a: DashboardAccount) {
        let l = a.limits.value, b = a.buffer.value
        self.init(id: a.id, name: a.name, phase: a.phase, size: b?.acctSize ?? l?.dayStartBalanceUsd ?? 0)
        balance = b?.balanceUsd
        now = l?.currentValueUsd ?? b?.balanceUsd
        floor = l?.maxLossFloorUsd ?? b?.hardFloorUsd
        dayFloor = l?.dailyLossFloorUsd; roomDay = l?.dailyLossRoomUsd; roomTotal = l?.maxLossRoomUsd
        risk = l?.openRiskUsd ?? b?.openRiskUsd
        need = b?.needToTargetUsd
        if let b, let need { target = b.balanceUsd + need }
        odds = a.pass.value.map { Odds(p: $0.p, lo: $0.lo, hi: $0.hi, survive: $0.metric == "survive") }
        noStop = (a.positions.value ?? []).contains(where: \.bare)
        missing = a.limits.text ?? a.buffer.text
        unlimited = a.limits.value == nil ? a.limits.text ?? "No limits from the server." : nil
    }
    var broken: Bool { [roomDay, roomTotal].contains { ($0 ?? 1) <= 0 } }
    var word: String? { broken ? ((roomTotal ?? 1) <= 0 ? "limit broken in total" : "limit broken today") : noStop ? "trade without stop" : nil }
    var chance: String? { odds.map { "\(Fmt.share($0.p)) \($0.survive ? "survive" : "pass")" } }
    var span: String? { odds.map { "\(Fmt.number($0.lo * 100, digits: 1))–\(Fmt.number($0.hi * 100, digits: 1))%" } }
    var spoken: String {
        var s = [name, phase]
        if let word { s.append(word) }
        s.append(roomDay.map { "\(Fmt.money($0)) left today" } ?? "room today not known")
        s.append(roomTotal.map { "\(Fmt.money($0)) left in total" } ?? "total room not known")
        if broken, noStop { s.append("trade without stop") }
        // Uden et stop kendes tabet ikke, og så er summen af de andre ikke svaret
        if noStop { s.append("money at stake not known") } else if let risk, risk > 0 { s.append("\(Fmt.money(risk)) at stake in open trades") }
        if let need { s.append(need <= 0 ? "target reached" : "\(Fmt.money(need)) to target") }
        if let chance, let span { s.append("chance to \(chance), between \(span)") }
        return s.joined(separator: ", ")
    }
}

/// Alene bjælken. Den lyse del er dagens plads, resten pladsen derunder, og skraveringen er penge i spil.
struct LimitsBar: View {
    let facts: LimitsFacts
    /// Skalaen i procent af kontoens størrelse. Samme skala på alle konti, så de kan sammenlignes.
    var scale: ClosedRange<Double> = 90...110
    @Environment(\.sheet) private var sheet

    /// Ét spænd, der har alle konti med
    static func scale(_ all: [LimitsFacts]) -> ClosedRange<Double> {
        let v = all.filter { $0.size > 0 }.flatMap { a in [a.floor, a.now, a.target].compactMap { $0 }.map { $0 / a.size * 100 } }
        return min(90, (v.min() ?? 90).rounded(.down))...max(110, (v.max() ?? 110).rounded(.up))
    }

    var body: some View {
        Canvas { c, s in
            guard let floor = facts.floor, let now = facts.now, facts.size > 0 else { return }
            let pen = Pen(c: c, sheet: sheet), names = pen.width("$100,000 to target") + 10, small = s.width < 260, right = s.width - (small ? 6 : names)
            func x(_ v: Double) -> CGFloat { 4 + CGFloat((v / facts.size * 100 - scale.lowerBound) / (scale.upperBound - scale.lowerBound)) * (right - 4) }
            let tall: CGFloat = min(18, s.height * 0.36), y = max(8, (s.height - tall) / 2 - (small ? 0 : 5)), a = x(floor), b = max(a, x(now)), risk = facts.noStop ? 0 : facts.risk ?? 0, stake = max(a, x(now - risk))
            if let d = facts.dayFloor, now > d { pen.box(CGRect(x: max(a, x(d)), y: y, width: max(0, stake - max(a, x(d))), height: tall), nil, fill: Color(hex: 0xD6D6D6)) }
            pen.box(CGRect(x: a, y: y, width: b - a, height: tall), QS.dim)
            if risk > 0 {
                let r = CGRect(x: stake, y: y, width: max(2, b - stake), height: tall)
                pen.hatch(r, QS.bone, gap: 4)
                pen.box(r, QS.bone)
                if !small {
                    pen.v(b - 2, y + tall, y + tall + 6, QS.dim)
                    let w = "\(Fmt.money(risk)) at stake"
                    pen.text(w, max(b, a + pen.width(w)), y + tall + 13, QS.text, .right)
                }
            }
            if facts.noStop, !small {
                let w = "at stake: not known"
                pen.text(w, max(b, a + pen.width(w)), y + tall + 13, QS.text, .right)
            }
            pen.v(a, y - 5, y + tall + 5, facts.broken ? QS.alarm : QS.bone, 4)
            if !facts.broken, let t = facts.target, let need = facts.need {
                let tx = x(t)
                pen.v(tx, y - 6, y + tall + 6, QS.bone, dash: QS.ahead)
                if !small { pen.text(need <= 0 ? "target reached" : "\(Fmt.money(need)) to target", max(tx, b) + 8, y + tall / 2) }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(facts.spoken)
    }
}

/// Alle konti under hinanden: to faste tal, bjælken og chancen med sit spænd
struct LimitsTable: View {
    let accounts: [LimitsFacts]
    var chosen: String?
    var pick: ((String) -> Void)?
    @Environment(\.sheet) private var sheet

    var body: some View {
        let scale = LimitsBar.scale(accounts)
        GeometryReader { g in
            let wide = g.size.width >= 560
            VStack(spacing: 0) {
                HStack(spacing: 0) {
                    Text(wide ? "Room to the loss limits" : "Loss room").qsText(13).foregroundStyle(QS.bone).accessibilityAddTraits(.isHeader).accessibilityLabel("Room to the loss limits").frame(width: wide ? 168 : 112, alignment: .leading)
                    Text("Today").frame(width: wide ? 74 : 60, alignment: .trailing)
                    Text("In total").frame(width: wide ? 90 : 72, alignment: .trailing)
                    Spacer(minLength: 4)
                    Text("Chance")
                }
                .qsLabel().lineLimit(1).foregroundStyle(QS.dim).frame(height: 28)
                ForEach(accounts) { a in
                    Hairline()
                    row(a, scale, wide: wide).frame(maxHeight: .infinity)
                }
            }
        }
    }

    private func row(_ a: LimitsFacts, _ scale: ClosedRange<Double>, wide: Bool) -> some View {
        // Uden plads til bjælken står kun tallene, og en manglende grænse forklares under navnet
        let missing = a.floor == nil || a.now == nil ? ServerText.english(a.missing ?? "No limits from the server.") : a.unlimited.map(ServerText.english)
        return HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 2) {
                Text(a.name).qsText(13).foregroundStyle(QS.bone)
                if let w = a.word { Text(wide ? w : w.replacingOccurrences(of: " in total", with: "")).qsText(12, .semibold).foregroundStyle(QS.alarm) } else if !wide, let missing { Text(missing).qsLabel().foregroundStyle(QS.text).lineLimit(3).fixedSize(horizontal: false, vertical: true) } else { Text([wide || a.balance == nil ? a.phase : nil, a.balance.map { Fmt.money($0) }].compactMap { $0 }.joined(separator: ", ")).qsLabel().foregroundStyle(QS.text) }
            }
            .lineLimit(wide ? 1 : 2).frame(width: wide ? 168 : 112, alignment: .leading)
            money(a.roomDay, wide).frame(width: wide ? 74 : 60, alignment: .trailing)
            money(a.roomTotal, wide).frame(width: wide ? 90 : 72, alignment: .trailing)
            if !wide { Spacer(minLength: 4) } else if let missing { Text(missing).qsLabel().foregroundStyle(QS.text).lineLimit(2).padding(.leading, 20).frame(maxWidth: .infinity, alignment: .leading) } else { LimitsBar(facts: a, scale: scale).padding(.leading, 20).padding(.trailing, 8).frame(maxHeight: 60) }
            VStack(alignment: .trailing, spacing: 2) {
                if let o = a.odds {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(o.survive ? "survive" : "pass").qsLabel().foregroundStyle(QS.text)
                        Text(Fmt.share(o.p)).qsText(16).foregroundStyle(QS.bone)
                    }
                    Text(a.span ?? "").qsLabel().foregroundStyle(QS.text)
                } else { Text("not known").qsLabel().foregroundStyle(QS.dim) }
            }
            .fixedSize()
        }
        .contentShape(.rect)
        .background { if a.id == chosen, accounts.count > 1, pick != nil { QS.raised.opacity(0.6).padding(.horizontal, -8) } }
        .onTapGesture { pick?(a.id) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(a.spoken)
        .accessibilityAddTraits(pick == nil ? [] : a.id == chosen ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction { pick?(a.id) }
    }
    private func money(_ x: Double?, _ wide: Bool) -> some View {
        Text(QS.minus(x.map { Fmt.money($0) } ?? Fmt.missing)).qsText(wide ? 16 : 13).foregroundStyle((x ?? 1) <= 0 ? QS.alarm : QS.bone).lineLimit(1).minimumScaleFactor(0.75)
    }
}

// MARK: Spænd med mærker

/// En værdi med sit spænd på en skala: bjælken er spændet, stregen er værdien, den stiplede er målet at slå, og ruden er modellen
struct SpanBar: View {
    let value: Double
    var span: ClosedRange<Double>?
    var reference: Double?
    var model: Double?
    let scale: ClosedRange<Double>
    var ticks: [Double] = []
    let label: String
    let show: (Double) -> String
    @Environment(\.sheet) private var sheet

    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c, sheet: sheet), a: CGFloat = 8, b = s.width - 8, y = s.height - (ticks.isEmpty ? 8 : 24), tall = max(8, min(20, y - 14)), top = y - tall - 6
            func x(_ v: Double) -> CGFloat { Draw.mix(a, b, Draw.clamp((v - scale.lowerBound) / (scale.upperBound - scale.lowerBound))) }
            pen.h(y, a, b, QS.dim)
            for t in ticks { pen.v(x(t), y, y + 5, QS.dim); pen.text(show(t), min(b - 8, max(a + 8, x(t))), y + 16, QS.dim, .middle) }
            if let span {
                pen.box(CGRect(x: x(span.lowerBound), y: top, width: max(1, x(span.upperBound) - x(span.lowerBound)), height: tall), nil, fill: Color(hex: 0x4A4A4A))
                for q in [span.lowerBound, span.upperBound] where scale.contains(q) { pen.v(x(q), top - 4, top + tall + 4, QS.text) }
            }
            if let reference { pen.v(x(reference), top - 6, y + 5, QS.bone, dash: QS.ahead) }
            pen.v(x(value), top - 4, top + tall + 4, QS.bone, 4)
            if let model { pen.diamond(CGPoint(x: x(model), y: y)) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
    }
    private var spoken: String {
        ([label, show(value)] + (span.map { ["between \(show($0.lowerBound)) and \(show($0.upperBound))"] } ?? ["the span is not known"]) + (reference.map { ["reference \(show($0))"] } ?? []) + (model.map { ["model \(show($0))"] } ?? [])).joined(separator: ", ")
    }
}

/// Hvor kursen står mellem et køb og et salg, i ATR fra 10-dages snittet. Feltet, hvor trenden tillader et signal, er udfyldt.
struct PositionGauge: View {
    let z: Double?
    let limit: Double
    /// 1 = kun køb, -1 = kun salg, 0 = ingen. nil = det vides ikke, og begge felter er omrids.
    var trend: Int?
    var width: CGFloat = 76
    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c), m = s.height / 2, top = max(3, limit * 1.6)
            func x(_ v: Double) -> CGFloat { s.width / 2 + CGFloat(max(-top, min(top, v)) / top) * (s.width / 2 - 3) }
            pen.h(m, 3, s.width - 3, QS.edge)
            pen.v(x(0), m - 3, m + 4, QS.dim)
            for d in [-1.0, 1] {
                let a = x(d * limit), b = x(d * top), r = CGRect(x: min(a, b), y: m - 3, width: abs(a - b), height: 6), on = trend == Int(-d)
                if on { pen.box(r, nil, fill: Color(hex: 0x8C8C8C)) } else { pen.v(a, m - 3, m + 4, QS.dim) }
            }
            if let z { pen.dot(CGPoint(x: x(z), y: m), 2.6) }
        }
        .frame(width: width, height: 14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(z.map { "\(Fmt.number(abs($0))) ATR \($0 < 0 ? "below" : "above") the 10-day average" } ?? "distance not known")
    }
}

// MARK: Nøglen til stregerne

struct StrokeKey: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Key").qsText(16).foregroundStyle(QS.bone).accessibilityAddTraits(.isHeader)
            row("the trade, a loss limit, the chosen thing") { p, m, w in p.h(m, 0, w, QS.bone, 2) }
            row("a measurement, with its number on the line") { p, m, w in p.dimH(m, 0, w, "", QS.bone) }
            row("the 10-day average, or zero") { p, m, w in p.h(m, 0, w, QS.dim, dash: QS.centre) }
            row("not reached yet: signal limit, exit, target") { p, m, w in p.h(m, 0, w, QS.bone, dash: QS.ahead) }
            row("can be lost, or has been lost from the top") { p, m, w in let r = CGRect(x: 0.5, y: m - 7, width: w - 1, height: 14); p.hatch(r); p.box(r) }
            row("red: a loss limit is broken, or an open trade has no stop") { p, m, w in p.v(2, m - 8, m + 8, QS.alarm, 4); p.v(w * 0.5, m - 7, m + 8, QS.alarm, 1.5); p.v(w - 2, m - 7, m + 8, QS.alarm, 1.5); p.h(m - 7, w * 0.5, w - 2, QS.alarm, 2) }
            row("the end is not known") { p, m, w in p.h(m - 7, 0, w / 2, QS.bone); p.h(m + 7, 0, w / 2, QS.bone); p.brk(w / 2, m - 7, m + 7) }
            row("a fact about exactly that spot") { p, m, w in p.dot(CGPoint(x: 4, y: m + 5)); p.line(CGPoint(x: 4, y: m + 5), CGPoint(x: 22, y: m - 4), QS.text); p.h(m - 4, 22, w, QS.text) }
            row("the day closed up, down, or is not closed yet") { p, m, _ in
                p.candle(8, open: m + 5, high: m - 8, low: m + 8, close: m - 5, half: 4)
                p.candle(30, open: m - 5, high: m - 8, low: m + 8, close: m + 5, half: 4)
                p.candle(52, open: m + 5, high: m - 8, low: m + 8, close: m - 5, half: 4, live: true)
            }
            row("buy, sell") { p, m, _ in p.triangle(CGPoint(x: 8, y: m), up: true); p.triangle(CGPoint(x: 30, y: m), up: false) }
            row("the model on a scale") { p, m, _ in p.diamond(CGPoint(x: 8, y: m)) }
        }
        .fixedSize()
    }
    private func row(_ text: String, _ draw: @escaping (Pen, CGFloat, CGFloat) -> Void) -> some View {
        HStack(spacing: 14) {
            Canvas { c, s in draw(Pen(c: c), s.height / 2, s.width) }.frame(width: 62, height: 20).accessibilityHidden(true)
            Text(text).qsText(13).foregroundStyle(QS.text)
        }
        .accessibilityElement(children: .combine)
    }
}
