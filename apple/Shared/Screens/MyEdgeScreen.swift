// Min kant: brugerens egne lukkede handler som tegning, tallene bag og sammenligningen (EdgeCompareView.swift). Serveren regner nøgletal og usikkerhed; appen lægger kun de viste handler sammen.
import SwiftUI

/// De handler, tegningen viser: den importerede journal eller en konto, der handles på nu
struct EdgeSource: Identifiable {
    static let journal = "journal"
    let id, name: String
    let side: EdgeCompare.Side
    /// Kun journalen har advarsler og chancen for at bestå
    var report: PersonalReport?
    var account: CurrentAccount?
    /// Ældste først. Nummeret er det samme i tegningen og i listen.
    let trades: [PersonalTrade]
    var summary: PersonalSummary { side.summary }

    init?(_ r: PersonalReport?) {
        guard let side = EdgeCompare.Side(r) else { return nil }
        id = Self.journal; name = "Journal"; report = r; self.side = side; trades = side.trades.sorted { $0.close < $1.close }
    }
    init(_ a: CurrentAccount) { id = a.id; name = a.name; account = a; side = .init(a); trades = side.trades.sorted { $0.close < $1.close } }

    static func all(_ p: Personal) -> [EdgeSource] { (EdgeSource(p.report).map { [$0] } ?? []) + (p.current?.accounts ?? []).map(EdgeSource.init) }
}

struct MyEdgeScreen: View {
    enum Part: String, CaseIterable { case drawing = "Drawing", numbers = "Numbers", compare = "Compare" }

    @Environment(AppModel.self) private var model
    @Environment(Chosen.self) private var chosen: Chosen?
    @Environment(\.sheet) private var sheet
    @Environment(\.framed) private var framed
    @State private var part = DemoData.edge == nil ? Part.drawing : .compare
    @State private var picked = DemoData.edge
    @State private var inR = true
    /// Den fremhævede handel i tegningen og i listen
    @State private var hot: Int?
    /// Handlen, listen skal rulle hen til
    @State private var reveal: String?

    var body: some View {
        let p = model.desk.personal.value, all = p.map(EdgeSource.all) ?? [], on = source(all)
        Group {
            if framed {
                DrawingSheet {
                    head(p, all, on)
                } drawing: {
                    if let p { sheetBody(p, on) } else { Page { _ in Deck { Feed(name: "Your trades", remote: model.desk.personal, retry: reload) { _ in EmptyView() } } } }
                } column: {
                    if let on, !on.trades.isEmpty { TradeColumn(source: on, pair: pair, hot: $hot, reveal: reveal) { choose($0) } } else { Text("No closed trades to list.").qsText(13).foregroundStyle(QS.dim).padding(sheet.pad) }
                }
            } else { phone(p, all, on).qsScreen(Screen.edge.title) }
        }
        .task { await model.desk.load(.edge) }
        .onChange(of: on?.id) { hot = nil; reveal = nil }
    }

    // MARK: Valg

    private func reload() { Task { await model.desk.load(.edge, force: true) } }
    /// Journalen først, når den er der. I sammenligningen er det altid en konto.
    private func source(_ all: [EdgeSource]) -> EdgeSource? {
        if part == .compare { return EdgeCompare.account(all.compactMap(\.account), picked: picked).flatMap { a in all.first { $0.id == a.id } } ?? all.first }
        return all.first { $0.id == picked } ?? all.first { $0.summary.n > 0 } ?? all.first
    }
    /// Det valgte par på alle ark
    private var pair: String? { chosen?.sym(model.dashboard, account: model.selectedAccount) }
    private func choose(_ t: PersonalTrade) {
        let s = t.symbol.uppercased()
        if Pairs.all.contains(where: { $0.sym == s }) { chosen?.picked = s }
    }

    // MARK: Hoved

    @ViewBuilder private func head(_ p: Personal?, _ all: [EdgeSource], _ on: EdgeSource?) -> some View {
        HStack(spacing: 20) {
            Text(Screen.edge.title).qsText(22).foregroundStyle(QS.bone).fixedSize().accessibilityAddTraits(.isHeader)
            sources(all, on)
            Spacer(minLength: 0)
            if sheet.column > 380, let on { state(on).frame(width: 292, alignment: .leading) }
        }
        .padding(.horizontal, sheet.pad)
    }
    @ViewBuilder private func sources(_ all: [EdgeSource], _ on: EdgeSource?) -> some View {
        let shown = part == .compare ? all.filter { $0.account != nil } : all
        if shown.count > 1 { WideChoice(name: "Trades from", options: shown.map { ($0.id, $0.name) }, chosen: on?.id) { picked = $0 } }
    }

    /// Hvor sikkert det er. For få handler er en advarsel og står altid i blæk med sin ring.
    @ViewBuilder private func state(_ s: EdgeSource) -> some View {
        let x = s.summary
        if x.n > 0 {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                if x.fewTrades { Pip(tone: .warn) }
                Text(x.fewTrades ? "Only \(x.nWithR) trades with a known risk. Too few to know if there is an edge: read the ranges, not the numbers." : "\(x.nWithR) trades with a known risk. The ranges say how sure the numbers are.")
                    .qsLabel().foregroundStyle(x.fewTrades ? QS.bone : QS.text).fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine)
        }
    }

    // MARK: Arket

    @ViewBuilder private func sheetBody(_ p: Personal, _ on: EdgeSource?) -> some View {
        VStack(spacing: 0) {
            if let problem = model.desk.personal.problem { Trouble(text: "\(problem) These numbers are from \(Fmt.stamp(model.desk.personal.fetchedAt)).", busy: model.desk.personal.loading, retry: reload).fixedSize(horizontal: false, vertical: true) }
            HStack(spacing: 12) {
                parts
                Spacer(minLength: 0)
                if part == .drawing, let on, on.summary.n > 0 { units }
            }
            .padding(.horizontal, sheet.pad - 10).frame(height: 34)
            Hairline()
            if sheet.column <= 380, let on, on.summary.fewTrades { state(on).padding(.horizontal, sheet.pad).padding(.vertical, 5).frame(maxWidth: .infinity, alignment: .leading); Hairline() }
            switch part {
            case .drawing:
                if let on, on.summary.n > 0 {
                    drawing(on)
                    Hairline()
                    EdgeMeasures(source: on).frame(height: min(sheet.band, 172))
                } else { Page { _ in Deck { empty(p, on) } } }
            case .numbers: Page { _ in Deck { if let on, on.summary.n > 0 { EdgeNumbers(personal: p, source: on) } else { empty(p, on) } } }
            case .compare: Page { _ in Deck { EdgeCompareView(personal: p, picked: on?.account?.id, retry: reload) } }
            }
        }
    }

    private var parts: some View { Choice(name: "View", options: Part.allCases.map { ($0, $0.rawValue) }, chosen: part) { part = $0 } }
    private var units: some View { Choice(name: "Unit", options: [(true, "R"), (false, "$")], chosen: inR) { inR = $0 } }
    private func drawing(_ s: EdgeSource) -> some View {
        EdgeDrawing(source: s, inR: inR, pair: pair, hot: $hot, reveal: { reveal = $0.id }) { t in reveal = t.id; choose(t) }.id(s.id)
    }

    @ViewBuilder private func empty(_ p: Personal, _ on: EdgeSource?) -> some View {
        if let on, let a = on.account {
            Blank(title: "No closed trades on \(on.name)", text: (a.openCount > 0 ? "\(EdgeCompare.count(a.openCount, "trade")) \(a.openCount == 1 ? "is" : "are") still open. " : "") + "The drawing starts when the first trade closes.") { again }
        } else {
            Blank(title: p.count == 0 ? "No trades yet" : "The report is not ready", text: p.count == 0
                  ? "This screen measures your own closed trades: win rate, average R and how certain the numbers are. Import the journal from FTMO on the web terminal, and it will show here."
                  : "\(p.count) trades are imported, but the server has no report for them yet. Try again in a moment.") {
                HStack(spacing: 8) {
                    if p.count == 0 { ServerLink(title: "Import in the browser", path: "kant") }
                    again
                }
            }
        }
    }
    private var again: some View { Button("Check again", action: reload).buttonStyle(EdgeStyle()) }

    // MARK: Uden tegningshoved

    /// På en telefon ligger delene under hinanden og ruller
    private func phone(_ p: Personal?, _ all: [EdgeSource], _ on: EdgeSource?) -> some View {
        Page { size in
            Deck {
                Feed(name: "Your trades", remote: model.desk.personal, retry: reload) { p in
                    parts
                    sources(all, on)
                    switch part {
                    case .drawing:
                        if let on, on.summary.n > 0 {
                            state(on)
                            units
                            drawing(on).frame(height: 400).containerValue(\.flush, true)
                            EdgeMeasures(source: on).containerValue(\.flush, true)
                        } else { empty(p, on) }
                    case .numbers: if let on, on.summary.n > 0 { EdgeNumbers(personal: p, source: on) } else { empty(p, on) }
                    case .compare: EdgeCompareView(personal: p, picked: on?.account?.id, retry: reload)
                    }
                }
            }
        }
    }
}

// MARK: Profilen

/// Løbende sum over de viste handler. En handel uden kendt risiko har ingen R og flytter ikke summen.
struct EdgeRun {
    let each: [Double?]
    /// Summen og den højeste sum, begge fra nul før den første handel
    private(set) var sum = [0.0], top = [0.0]
    /// Det største fald fra toppen, og efter hvilken handel det var der
    private(set) var fall = 0.0, at = 0
    init(_ t: [PersonalTrade], inR: Bool) {
        each = t.map { inR ? ($0.inR ? $0.r : nil) : $0.profitUsd }
        for (i, x) in each.enumerated() {
            let v = sum[i] + (x ?? 0)
            sum.append(v); top.append(max(top[i], v))
            if top[i + 1] - v > fall { fall = top[i + 1] - v; at = i + 1 }
        }
    }
    var known: Int { each.count { $0 != nil } }
}

/// Det samlede resultat som trappe, faldet fra toppen skraveret og målt, og hver handel som søjle på samme akse
private struct EdgeDrawing: View {
    let source: EdgeSource
    let inR: Bool
    let pair: String?
    @Binding var hot: Int?
    /// Rul listen hen til handlen uden at vælge dens par
    let reveal: (PersonalTrade) -> Void
    let pick: (PersonalTrade) -> Void
    @Environment(\.sheet) private var sheet
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var shown = 0.0
    @FocusState private var focused: Bool

    var body: some View {
        let run = EdgeRun(source.trades, inR: inR), n = source.trades.count
        GeometryReader { g in
            let plan = Plan(run, g.size)
            Sheet(source: source, run: run, plan: plan, inR: inR, pair: pair, hot: hot, sheet: sheet, p: still ? 1 : shown)
                .contentShape(.rect)
                .onContinuousHover { if case .active(let p) = $0 { let i = plan.index(p.x, n); if i != hot { hot = i } } else { hot = nil } }
                .onTapGesture { p in if let i = plan.index(p.x, n) { hot = i; pick(source.trades[i]) } }
        }
        .overlay { if focused { Rectangle().strokeBorder(QS.bone) } }
        .focusable(interactions: .activate).focusEffectDisabled().focused($focused)
        .onKeyPress(.leftArrow) { move(-1); return .handled }
        .onKeyPress(.rightArrow) { move(1); return .handled }
        .onKeyPress(.return) { guard let hot, source.trades.indices.contains(hot) else { return .ignored }; pick(source.trades[hot]); return .handled }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cumulative result after each closed trade, \(source.name): \(text(run.sum[n])) after \(n) trades. Largest fall from the top: \(text(-run.fall)).")
        .accessibilityValue(hot.map { Self.line(source.trades[$0], $0) } ?? "")
        .accessibilityAdjustableAction { move($0 == .increment ? 1 : -1) }
        .onAppear { draw() }
        .onChange(of: inR) { draw() }
    }

    private func text(_ x: Double) -> String { inR ? Fmt.r(x) : Fmt.money(x, plus: true) }
    private func move(_ by: Int) {
        let n = source.trades.count, to = max(0, min(n - 1, (hot ?? (by > 0 ? -1 : n)) + by))
        guard source.trades.indices.contains(to) else { return }
        hot = to
        reveal(source.trades[to])
    }
    private func draw() {
        guard !still else { shown = 1; return }
        shown = 0
        withAnimation(.linear(duration: 0.7)) { shown = 1 }
    }
    static func line(_ t: PersonalTrade, _ i: Int) -> String { "\(i + 1)  \(t.symbol) \(t.side > 0 ? "buy" : "sell")  \(t.inR && t.r != nil ? Fmt.r(t.r) : "no R")  \(Fmt.money(t.profitUsd, plus: true))" }

    /// Hvor trappen og søjlerne står
    struct Plan {
        let x0, x1, y0, h1, b0, b1, cw: CGFloat
        let lo, hi: Double
        let wide: Bool
        init(_ run: EdgeRun, _ s: CGSize) {
            wide = s.width >= 500
            x0 = 54; x1 = max(x0 + 40, s.width - (wide ? 122 : 14))
            y0 = 42; h1 = ((s.height - 24) * 0.68).rounded(); b0 = h1 + 26; b1 = s.height - 24
            cw = (x1 - x0) / CGFloat(max(1, run.each.count))
            let a = run.sum.min() ?? 0, b = max(run.top.last ?? 0, (run.top.last ?? 0) - a > 0 ? 0 : 1), air = (b - a) * 0.06
            lo = a - air; hi = b + air
        }
        func y(_ v: Double) -> CGFloat { h1 - CGFloat((v - lo) / (hi - lo)) * (h1 - y0) }
        func index(_ x: CGFloat, _ n: Int) -> Int? { n > 0 && x > x0 - 10 && x < x1 + 10 ? max(0, min(n - 1, Int((x - x0) / cw))) : nil }
    }

    private struct Sheet: View, Animatable {
        let source: EdgeSource
        let run: EdgeRun
        let plan: Plan
        let inR: Bool
        let pair: String?
        let hot: Int?
        let sheet: SheetSize
        var p: Double
        nonisolated var animatableData: Double { get { p } set { p = newValue } }

        private func text(_ x: Double) -> String { inR ? Draw.r(x) : Fmt.money(x, plus: true) }
        private func box(_ x: CGFloat, _ a: CGFloat, _ w: CGFloat, _ b: CGFloat) -> CGRect { CGRect(x: x, y: min(a, b), width: w, height: abs(b - a)) }

        var body: some View {
            Canvas { c, s in
                let pen = Pen(c: c, sheet: sheet)
                profile(pen)
                bars(pen, s)
                read(pen)
            }
        }

        private func profile(_ pen: Pen) {
            let g = plan, n = run.each.count, q = Draw.out(Draw.part(p, 0.05, 0.6)), marks = Draw.part(p, 0.55, 0.9)
            pen.text("Cumulative result in \(inR ? "R" : "dollars") after each closed trade", g.wide ? g.x0 : 14, 18, QS.bone, size: sheet.data)
            let step = Profile.Plot.nice(g.hi - g.lo, max(3, (Double(g.h1 - g.y0) / 62).rounded())), digits = Draw.digits(step, max: 2)
            for v in Profile.Plot.ticks(g.lo, g.hi, step) {
                pen.h(g.y(v), g.x0, g.x1, v == 0 ? QS.dim : Pen.grid, dash: v == 0 ? QS.centre : [], p: Draw.part(p, 0, 0.3))
                pen.text(v == 0 ? "0" : inR ? (v > 0 ? "+" : "") + Fmt.number(v, digits: digits) : Fmt.number(v, digits: digits), g.x0 - 8, g.y(v), QS.dim, .right)
            }
            if let hot { pen.v(g.x0 + g.cw * (CGFloat(hot) + 0.5), g.y0, g.b1, QS.edge) }
            // Skraveret: det, der er givet tilbage fra toppen
            for i in 0..<n where run.top[i + 1] - run.sum[i + 1] > 1e-9 && q * Double(n) > Double(i) {
                let x = g.x0 + g.cw * CGFloat(i), top = g.y(run.top[i + 1])
                pen.hatch(box(x, top, g.cw, g.y(run.sum[i + 1])), Pen.faded, gap: 8)
                pen.h(top, x, x + g.cw, QS.edge)
            }
            var stairs = [CGPoint(x: g.x0, y: g.y(0))]
            for i in 0..<n { let y = g.y(run.sum[i + 1]); stairs.append(CGPoint(x: g.x0 + g.cw * CGFloat(i), y: y)); stairs.append(CGPoint(x: g.x0 + g.cw * CGFloat(i + 1), y: y)) }
            pen.poly(stairs, QS.bone, 2, p: q)

            if run.fall > 0 {
                let x = g.x0 + g.cw * (CGFloat(run.at) - 0.5), a = g.y(run.top[run.at]), b = g.y(run.sum[run.at]), short = b - a < 60
                if short {
                    // Målet er for kort til ordene. De står under kurven, eller over den, når der ikke er plads under.
                    let half = pen.width("largest fall") / 2 + 4, mid = min(g.x1 - half, max(g.x0 + half, x)), row = sheet.data * 1.22
                    let near = (0...n).filter { abs(g.x0 + g.cw * CGFloat($0) - mid) <= half + g.cw }, low = max(b, near.map { g.y(run.sum[$0]) }.max() ?? b), top = min(a, near.map { g.y(run.top[$0]) }.min() ?? a)
                    let under = low + 12 + row * 2 < g.h1, m = under ? low + 12 + row : max(28 + row, top - 12 - row)
                    pen.v(x, a, b, QS.bone, p: marks)
                    if marks > 0.95, b - a > 16 { pen.arrow(x, a, -.pi / 2); pen.arrow(x, b, .pi / 2) }
                    pen.v(x, under ? b : a, under ? m - row : m + row, QS.dim, p: marks)
                    for (i, s) in [text(-run.fall), "largest fall"].enumerated() { pen.text(s, mid, m + (CGFloat(i) - 0.5) * row, i == 0 ? QS.bone : QS.text, size: sheet.data, .middle, italic: true, on: QS.bg, a: marks) }
                } else { pen.dimV(x, a, b, [text(-run.fall)], p: marks) }
                if !short { pen.text("largest fall", min(g.x1 - 40, max(g.x0 + 40, x)), a - 11, QS.text, .middle, on: QS.bg, a: marks) }
            }
            let end = run.sum[n]
            if g.wide {
                for v in [0, end] { pen.h(g.y(v), g.x1, g.x1 + 58, QS.edge, p: marks) }
                // Den anden enhed står kun med, når det er de samme handler, der er talt
                let other = run.known < n ? "\(run.known) of \(n) trades" : inR ? source.summary.netUsd.map { Fmt.money($0, plus: true) } ?? "\(n) trades" : "\(n) trades"
                pen.dimV(g.x1 + 56, g.y(0), g.y(end), [text(end), other], below: end < 0, p: marks)
            } else { pen.text(text(end), g.x1, 18, QS.bone, size: sheet.data, .right, italic: true, a: marks) }
        }

        /// Hver handel for sig i flugt med sit trin
        private func bars(_ pen: Pen, _ s: CGSize) {
            let g = plan, v = run.each.map { $0 ?? 0 }, up = max(0, v.max() ?? 0), down = max(0, -(v.min() ?? 0)), far = max(up, down, 1e-9)
            let share = up + down > 0 ? CGFloat(Draw.clamp(up / (up + down), 0.2, 0.8)) : 0.5, z = (g.b0 + (g.b1 - g.b0) * share).rounded()
            let k = min((z - g.b0) / CGFloat(max(up, far * 0.2)), (g.b1 - z) / CGFloat(max(down, far * 0.2))), w = max(1, min(g.cw * 0.62, 22)), n = v.count
            pen.h(z, g.x0, g.x1, QS.dim)
            pen.text(inR ? "R" : "$", g.x0 - 8, z, QS.dim, .right)
            for i in 0..<n {
                guard run.each[i] != nil else { continue }
                let from = 0.2 + Double(i) / Double(n) * 0.4, e = Draw.out(Draw.part(p, from, from + 0.25)), r = box(g.x0 + g.cw * (CGFloat(i) + 0.5) - w / 2, z, w, z - CGFloat(v[i]) * k * CGFloat(e))
                let lit = i == hot || source.trades[i].symbol.uppercased() == pair
                if v[i] > 0 || g.cw < 5 { pen.box(r, nil, fill: lit ? QS.bone : QS.dim) } else {
                    pen.hatch(r, lit ? QS.bone : Pen.loss, gap: 4)
                    pen.box(r, lit ? QS.bone : QS.dim)
                }
            }
            pen.text("trade no.", g.wide ? g.x0 : 14, s.height - 11, QS.dim)
            let step = max(1, Profile.Plot.nice(Double(n), max(2, Double(g.x1 - g.x0) / 90)))
            for t in Profile.Plot.ticks(step, Double(n), step) {
                let x = g.x0 + g.cw * (CGFloat(t) - 0.5)
                if x > g.x0 + 74 { pen.text(Fmt.number(t, digits: 0), x, s.height - 11, QS.dim, .middle) }
            }
        }

        private func read(_ pen: Pen) {
            guard let hot, source.trades.indices.contains(hot) else { return }
            let g = plan, s = EdgeDrawing.line(source.trades[hot], hot), half = pen.width(s, sheet.data) / 2, x = g.x0 + g.cw * (CGFloat(hot) + 0.5)
            pen.text(s, min(max(g.x0 + half, g.x1 - half), max(g.x0 + half, x)), g.h1 + 13, QS.bone, size: sheet.data, .middle, on: QS.bg)
        }
    }
}

// MARK: De tre tal

/// Forventning, vundne handler og profitfaktor, hver med sit spænd og det punkt, hvor det går i nul
private struct EdgeMeasures: View {
    let source: EdgeSource
    @Environment(\.framed) private var framed

    private struct One: Identifiable {
        let name, text, range, note: String
        let value: Double?
        let span: ClosedRange<Double>?
        let reference: Double?
        let scale: ClosedRange<Double>
        let ticks: [Double]
        let show: (Double) -> String
        var id: String { name }
    }

    private static func span(_ e: Estimate?, _ f: (Double) -> Double = { $0 }) -> ClosedRange<Double>? { e?.ci.flatMap { $0[0] <= $0[1] ? f($0[0])...f($0[1]) : nil } }
    private static func range(_ e: Estimate?, _ f: (Double) -> String) -> String { e == nil ? "" : e?.ci.map { "\(f($0[0])) to \(f($0[1]))" } ?? "range not known" }

    /// Den andel vundne, hvor gevinst og tab går lige op med de viste handlers snit
    private static func even(_ t: [PersonalTrade]) -> Double? {
        let r = t.compactMap { $0.inR ? $0.r : nil }, won = r.filter { $0 > 0 }, lost = r.filter { $0 <= 0 }
        guard !won.isEmpty, !lost.isEmpty else { return nil }
        let a = won.reduce(0, +) / Double(won.count), b = -lost.reduce(0, +) / Double(lost.count)
        return a + b > 0 ? b / (a + b) : nil
    }

    private var list: [One] {
        let s = source.summary, even = Self.even(source.trades), log2 = { (x: Double) in log(max(x, 1e-3)) }
        let lo = min(-1, s.expR?.ci?[0] ?? 0), hi = max(1.25, s.expR?.ci?[1] ?? 0), step = Profile.Plot.nice(hi - lo, 5)
        let signed = { (x: Double) in (x > 0 ? "+" : "") + Fmt.number(x) }
        return [
            One(name: "Average per trade", text: s.expR.map { Draw.r($0.value) } ?? Fmt.missing, range: Self.range(s.expR, signed), note: "0 = breaks even", value: s.expR?.value, span: Self.span(s.expR), reference: 0, scale: lo...hi,
                ticks: Profile.Plot.ticks(lo, hi, step), show: { $0 == 0 ? "0" : signed($0) }),
            One(name: "Trades won", text: Fmt.share(s.win?.value), range: Self.range(s.win) { Fmt.share($0) }, note: even.map { "breaks even at \(Fmt.share($0))" } ?? "", value: s.win?.value, span: Self.span(s.win), reference: even, scale: 0...1, ticks: [0, 0.25, 0.5, 0.75, 1], show: { Fmt.share($0) }),
            // Skalaen er logaritmisk, så 0.5 og 2 ligger lige langt fra 1
            One(name: "Profit factor", text: Fmt.number(s.pf?.value), range: Self.range(s.pf) { Fmt.number($0) }, note: "1 = breaks even", value: s.pf.map { log2($0.value) }, span: Self.span(s.pf, log2), reference: 0, scale: log(0.25)...log(16), ticks: [0.25, 0.5, 1, 2, 4, 8, 16].map { log($0) }, show: { let x = exp($0); return Fmt.number(x, digits: x < 0.99 ? 2 : abs(x - x.rounded()) < 1e-6 ? 0 : 1) }),
        ]
    }

    var body: some View {
        let list = list
        if framed {
            HStack(spacing: 0) { ForEach(list) { m in if m.id != list.first?.id { Hairline(vertical: true).padding(.vertical, 10) }; cell(m) } }
        } else { VStack(spacing: 0) { ForEach(list) { m in cell(m).frame(height: 176); Hairline() } } }
    }

    private func cell(_ m: One) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(m.name).qsText(13).foregroundStyle(QS.text)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 10) { num(m.text).qsText(28).foregroundStyle(QS.bone); num(m.range).qsText(16).foregroundStyle(QS.text) }.fixedSize()
                HStack(alignment: .firstTextBaseline, spacing: 8) { num(m.text).qsText(22).foregroundStyle(QS.bone); num(m.range).qsLabel().foregroundStyle(QS.text) }.fixedSize()
                VStack(alignment: .leading, spacing: 0) { num(m.text).qsText(18).foregroundStyle(QS.bone); num(m.range).qsLabel().foregroundStyle(QS.text) }.fixedSize()
            }
            .lineLimit(1)
            if let v = m.value {
                GeometryReader { g in
                    // Skalaen har hvert andet tal, når der er trangt
                    let need = (m.ticks.map { CGFloat(m.show($0).count) }.max() ?? 1) * 6 + 12, every = CGFloat(m.ticks.count) * need > g.size.width ? 2 : 1
                    SpanBar(value: v, span: m.span, reference: m.reference, scale: m.scale, ticks: m.ticks.enumerated().filter { $0.offset % every == 0 }.map(\.element), label: m.name, show: m.show)
                }
                .padding(.horizontal, -8)
            } else { Text("Too few trades with a known risk").qsText(13).foregroundStyle(QS.dim).frame(maxHeight: .infinity) }
            Text(m.note).qsLabel().foregroundStyle(QS.text)
        }
        .padding(.horizontal, 16).padding(.vertical, 9)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([m.name, m.text, m.range.isEmpty ? "" : "95% range \(m.range)", m.note].filter { !$0.isEmpty }.joined(separator: ", "))
    }
}

// MARK: Listen

private struct TradeColumn: View {
    let source: EdgeSource
    let pair: String?
    @Binding var hot: Int?
    let reveal: String?
    let pick: (PersonalTrade) -> Void
    @Environment(\.sheet) private var sheet
    /// Flere rækker gør listen langsom. Resten står i Numbers.
    private static let most = 150

    var body: some View {
        let n = source.trades.count, shown = min(n, Self.most)
        ScrollViewReader { reader in
            ScrollView {
                TradeRows(source: source, pair: pair, count: shown, narrow: sheet.column < 380, pick: pick).equatable().overlayScroller()
                    // Tonen ligger bag rækkerne, så listen ikke skal bygges om, når markøren flytter sig
                    .background(alignment: .topLeading) {
                        if let hot, n - 1 - hot < shown { QS.raised.frame(height: sheet.row).offset(y: 27 + CGFloat(n - 1 - hot) * sheet.row) }
                    }
                    .onContinuousHover {
                        guard case .active(let p) = $0 else { hot = nil; return }
                        let i = Int((p.y - 27) / sheet.row), to = p.y > 27 && i < shown ? n - 1 - i : nil
                        if to != hot { hot = to }
                    }
                if n > shown { Note("The newest \(shown) of \(n) trades. All of them are under Numbers.").padding(sheet.pad) }
            }
            .onChange(of: reveal) { _, id in if let id { reader.scrollTo(id) } }
        }
    }
}

private struct TradeRows: View, Equatable {
    let source: EdgeSource
    let pair: String?
    let count: Int
    let narrow: Bool
    let pick: (PersonalTrade) -> Void
    nonisolated static func == (a: Self, b: Self) -> Bool { a.source.id == b.source.id && a.source.trades.count == b.source.trades.count && a.source.trades.last?.id == b.source.trades.last?.id && a.pair == b.pair && a.count == b.count && a.narrow == b.narrow }

    private struct Row: Identifiable { let number: Int; let t: PersonalTrade; var id: String { t.id } }

    var body: some View {
        let rows = source.trades.enumerated().suffix(count).reversed().map { Row(number: $0.offset + 1, t: $0.element) }
        PartsTable(columns: [PartsColumn("No.", 22), PartsColumn("Pair", right: false), PartsColumn("Side", 42, right: false), PartsColumn("Closed", 42)] + (narrow ? [] : [PartsColumn("Days", 28)]) + [PartsColumn("USD", 66), PartsColumn("R", 40)],
                   rows: rows, spoken: { "\($0.number), \($0.t.symbol) \($0.t.side > 0 ? "buy" : "sell"), closed \(Fmt.stamp($0.t.close)), \(Fmt.money($0.t.profitUsd, plus: true)), \($0.t.inR ? Fmt.r($0.t.r) : "no R")" }, pick: { pick($0.t) }) { r, i in
            let lit = r.t.symbol.uppercased() == pair
            Group {
                switch narrow && i > 3 ? i + 1 : i {
                case 0: Text("\(r.number)").foregroundStyle(QS.dim)
                case 1: Text(r.t.symbol)
                case 2: HStack(spacing: 5) { SideMark(r.t.side); Text(r.t.side > 0 ? "buy" : "sell") }
                case 3: Text(Draw.day(Self.day(r.t.close)))
                case 4: Text("\(Self.day(r.t.close) - Self.day(r.t.open))")
                case 5: num(Fmt.money(r.t.profitUsd, plus: true))
                default: num(r.t.inR ? r.t.r.map { ($0 > 0 ? "+" : "") + Fmt.number($0) } ?? Fmt.missing : Fmt.missing)
                }
            }
            .foregroundStyle(lit ? QS.bone : QS.text)
        }
    }
    static func day(_ d: Date) -> Int { DayNo.parse(Fmt.isoDay(d)) ?? 0 }
}

// MARK: Tallene bag

/// Det, tegningen ikke viser: opdelinger, chancen for at bestå, advarsler og hele loggen
private struct EdgeNumbers: View {
    let personal: Personal
    let source: EdgeSource
    @State private var split = EdgeStats.Split.pair
    @State private var count = 12
    @Environment(\.qsRoom) private var room
    @Environment(\.sheet) private var sheet

    var body: some View {
        let s = source.summary, r = source.side.fall(inR: true), usd = source.side.fall(inR: false)
        KPIStrip([
            KPI("Trades", "\(s.n)", "\(s.nWithR) with a known risk" + (s.tradesPerMonth.map { ", \(Fmt.number($0, digits: 0)) a month" } ?? "")),
            KPI("Net result", QS.minus(Fmt.money(s.netUsd, plus: true)), s.top3Share.map { "Top 3 trades: \(Fmt.share($0)) of the gains" }, tone: s.netUsd == nil ? .quiet : .plain),
            KPI("Max drawdown", QS.minus(r.map { Fmt.r($0) } ?? Fmt.money(usd)), QS.minus(Fmt.money(usd))),
            KPI("Risk per trade", Fmt.pct(s.riskPct?.median, digits: 2), s.riskPct.map { "Middle trade. From \(Fmt.pct($0.min, digits: 2)) to \(Fmt.pct($0.max, digits: 2))" }, tone: s.riskPct == nil ? .quiet : .plain),
            KPI("Period", [s.from, s.to].compactMap { $0.flatMap(PersonalTrade.date).map { Draw.day(TradeRows.day($0)) } }.joined(separator: " – "), source.report?.account.map { "\(Fmt.money($0.size)) account\($0.assumed ? " (assumed)" : "")\($0.phaseTitle.isEmpty ? "" : ", \($0.phaseTitle)")" } ?? source.account?.phase),
        ])
        if let w = source.report?.warnings, !w.highRisk.isEmpty || !w.dailyLoss.isEmpty || !w.noSl.isEmpty { checks(w) }
        if let g = source.report?.pass { Columns(from: .wide) { breakdown; PassPanel(grid: g) } } else { breakdown }
        log
        if !s.notes.isEmpty { Panel("Notes") { VStack(alignment: .leading, spacing: 6) { ForEach(s.notes, id: \.self) { Note(ServerText.english($0)) } } } }
        if source.report != nil, let i = personal.importedAt { Note("Imported \(Fmt.day(String(i.prefix(10))))." + unread, source.report?.unread ?? 0 > 0 ? .warn : .quiet) } else if !unread.isEmpty { Note(unread, .warn) }
    }
    private var unread: String { let n = source.report?.unread ?? source.account?.unread ?? 0; return n > 0 ? " \(EdgeCompare.count(n, "trade")) could not be read and \(n == 1 ? "is" : "are") missing here." : "" }

    private var breakdown: some View {
        let g = EdgeStats.groups(source.trades, by: split), far = max(0.01, g.map { abs($0.netUsd) }.max() ?? 1), narrow = room == .narrow
        return Panel("Breakdown", padded: false) {
            Choice(name: "Split by", options: EdgeStats.Split.allCases.map { ($0, $0.rawValue) }, chosen: split) { split = $0 }
        } content: {
            PartsTable(columns: [PartsColumn(split.rawValue, 72, right: false), PartsColumn("Trades", 46), PartsColumn("Won", 40), PartsColumn("Average", 60)] + (narrow ? [] : [PartsColumn("", right: false)]) + [PartsColumn("Net", narrow ? nil : 82)], rows: g,
                       spoken: { "\($0.name): \($0.n) trades, \(Fmt.share($0.winRate)) won, average \(Fmt.r($0.avgR)), \(Fmt.money($0.netUsd, plus: true))" }) { x, i in
                switch narrow && i > 3 ? 5 : i {
                case 0: Text(x.name).foregroundStyle(QS.bone)
                case 1: Text("\(x.n)").foregroundStyle(QS.text)
                case 2: Text(Fmt.share(x.winRate)).foregroundStyle(QS.text)
                case 3: num(Fmt.r(x.avgR)).foregroundStyle(QS.bone)
                case 4: SignBar(value: x.netUsd, far: far).frame(maxWidth: .infinity).frame(height: 16)
                default: num(Fmt.money(x.netUsd, plus: true)).foregroundStyle(QS.bone)
                }
            }
            Note((split == .session ? "By opening time in UTC: Asia 0–7, London 7–13, New York 13–21. " : "") + "Small groups are mostly chance.").padding(sheet.pad)
        }
    }

    private func checks(_ w: PersonalWarnings) -> some View {
        Panel("Rule checks") {
            Telemetry([
                TelemetryRow("Trades with over 2% risk", "\(w.highRisk.count)", tone: w.highRisk.isEmpty ? .plain : .warn, pip: w.highRisk.isEmpty ? nil : .warn),
                TelemetryRow("Trades without a stop", "\(w.noSl.count)", tone: w.noSl.isEmpty ? .plain : .warn, pip: w.noSl.isEmpty ? nil : .warn),
            ] + w.dailyLoss.prefix(5).map { d in
                let reached = abs(d.lossUsd) >= d.limitUsd
                return TelemetryRow("Day loss, \(Fmt.day(d.date))", QS.minus("\(Fmt.money(-abs(d.lossUsd))) of \(Fmt.money(d.limitUsd))") + (reached ? ", limit broken" : ""), tone: reached ? .alarm : .warn, pip: reached ? .alarm : .warn)
            })
            if w.dailyLoss.count > 5 { Note("\(w.dailyLoss.count - 5) more days close to or past the limit.", .warn).padding(.top, 8) }
        }
    }

    private struct Line: Identifiable { let number: Int; let t: PersonalTrade; var id: String { t.id } }
    private var log: some View {
        let n = source.trades.count, rows = source.trades.enumerated().suffix(count).reversed().map { Line(number: $0.offset + 1, t: $0.element) }
        return Panel("Trade log", meta: "\(rows.count) of \(n), newest first", padded: false) {
            if room == .narrow { ForEach(rows) { x in short(x.t); Hairline() } } else {
                PartsTable(columns: [PartsColumn("No.", 32), PartsColumn("Closed", 96, right: false), PartsColumn("Pair", 72, right: false), PartsColumn("Side", 46, right: false), PartsColumn("Lots", 44), PartsColumn("Risk", 48), PartsColumn("Marks", right: false), PartsColumn("R", 58), PartsColumn("Result", 88)], rows: rows) { x, i in
                    let t = x.t
                    switch i {
                    case 0: Text("\(x.number)").foregroundStyle(QS.dim)
                    case 1: Text(Fmt.stamp(t.close)).foregroundStyle(QS.text)
                    case 2: Text(t.symbol).foregroundStyle(QS.bone)
                    case 3: HStack(spacing: 5) { SideMark(t.side); Text(t.side > 0 ? "buy" : "sell") }.foregroundStyle(QS.text)
                    case 4: Text(Fmt.lots(t.volume)).foregroundStyle(QS.text)
                    case 5: Text(Fmt.pct(t.riskPct, digits: 2)).foregroundStyle(QS.text)
                    case 6: Text(t.flags.map(PersonalTrade.flag).joined(separator: ", ")).foregroundStyle(QS.bone)
                    case 7: num(Fmt.r(t.inR ? t.r : nil)).foregroundStyle(QS.bone)
                    default: num(Fmt.money(t.profitUsd, plus: true)).foregroundStyle(QS.bone)
                    }
                }
            }
            if n > 12 {
                HStack(spacing: 8) {
                    if n > count { Button("Show \(min(100, n - count)) more") { count += 100 }.buttonStyle(EdgeStyle()) }
                    if count > 12 { Button("Show fewer") { count = 12 }.buttonStyle(EdgeStyle()) }
                }
                .padding(sheet.pad)
            }
        }
    }

    private func short(_ t: PersonalTrade) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) { Text(t.symbol).foregroundStyle(QS.bone); SideMark(t.side); Text(t.side > 0 ? "buy" : "sell").foregroundStyle(QS.text) }
                Text(Fmt.stamp(t.close)).qsLabel().foregroundStyle(QS.dim)
            }
            Spacer(minLength: 0)
            ForEach(t.flags.prefix(1), id: \.self) { Tag(PersonalTrade.flag($0), .warn) }
            VStack(alignment: .trailing, spacing: 3) { num(Fmt.money(t.profitUsd, plus: true)).foregroundStyle(QS.bone); num(Fmt.r(t.inR ? t.r : nil)).qsLabel().foregroundStyle(QS.text) }
        }
        .qsText(13).lineLimit(1).padding(.horizontal, 14).padding(.vertical, 8)
        .accessibilityElement(children: .combine)
    }
}

/// Serverens chance for at bestå, hvis kanten er hel, halv eller væk. Lysere er en større chance.
private struct PassPanel: View {
    let grid: PassGrid
    var body: some View {
        Panel("Chance to pass", meta: grid.horizonMonths.map { "within \(Fmt.number($0, digits: 0)) months" }) {
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                GridRow {
                    Text("Risk").qsLabel().foregroundStyle(QS.dim).gridColumnAlignment(.leading)
                    ForEach(grid.edgeFracs, id: \.self) { Text($0 == 0 ? "No edge" : $0 == 1 ? "Your edge" : "\(Fmt.share($0)) of it").qsLabel().foregroundStyle(QS.dim).frame(maxWidth: .infinity, minHeight: 24) }
                }
                ForEach(grid.riskPcts, id: \.self) { risk in
                    GridRow {
                        Text(Fmt.pct(risk, digits: 2)).qsText(13).foregroundStyle(QS.text).padding(.trailing, 10)
                        ForEach(grid.edgeFracs, id: \.self) { e in
                            let c = grid.cell(e, risk), chosen = grid.chosen.map { $0.edgeFrac == e && $0.riskPct == risk } ?? false
                            Text(Fmt.share(c?.pPass)).qsText(13).foregroundStyle(QS.bone).frame(maxWidth: .infinity, minHeight: 28)
                                .background(QS.bone.opacity((c?.pPass ?? 0) * 0.32))
                                .overlay { Rectangle().strokeBorder(chosen ? QS.bone : QS.rule, lineWidth: chosen ? 2 : 0.5) }
                                .accessibilityLabel("\(Fmt.share(c?.pPass)) with \(Fmt.share(e)) of the edge\(chosen ? ", the case used now" : "")")
                        }
                    }
                }
            }
            if let n = grid.note { Note(ServerText.english(n)).padding(.top, 12) }
        }
    }
}
