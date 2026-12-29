// Blindtesten: signalet uden navn, dato og kurs. Kortet må aldrig røbe noget, før svaret er givet, heller ikke til VoiceOver.
import SwiftUI

struct BlindView: View {
    let snapshot: ModelSnapshot
    let book: BlindBook
    let size: CGSize
    @State private var rounds = false
    @State private var setups: [Blind.Setup] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Choice(name: "Way to play", options: [(false, "One by one"), (true, "Round of 12")], chosen: rounds) { rounds = $0 }.padding(.bottom, 10).qsInset()
            if setups.isEmpty {
                Blank(title: "No signals to judge", text: "The last 260 trading days have no closed signals with enough history for a chart.")
            } else if rounds { BlindRound(setups: setups, book: book, size: size) } else { BlindSingle(setups: setups, book: book, size: size) }
        }
        .containerValue(\.flush, true)
        .task(id: snapshot.lastClosed) { setups = Blind.setups(snapshot) }
        .onAppear { if setups.isEmpty { setups = Blind.setups(snapshot) } }
    }
}

/// Tegningen til venstre og regnskabet i højre spalte. På en smal skærm ligger de under hinanden.
private struct Beside<Main: View, Side: View>: View {
    let size: CGSize
    @ViewBuilder let main: Main
    @ViewBuilder let side: Side
    @Environment(\.sheet) private var sheet
    var body: some View {
        if size.width >= 860 {
            HStack(alignment: .top, spacing: 0) {
                main.frame(maxWidth: .infinity)
                Hairline(vertical: true)
                VStack(spacing: 0) { side }.frame(width: min(sheet.column, size.width * 0.36))
            }
            .fixedSize(horizontal: false, vertical: true)
        } else { main; side }
    }
}

// MARK: Ét ad gangen

private struct BlindSingle: View {
    let setups: [Blind.Setup]
    let book: BlindBook
    let size: CGSize
    @AppStorage("blind.flip") private var mayFlip = true
    @State private var current: Blind.Setup?
    @State private var flipped = false
    @State private var asShown = true
    @State private var shownAt = Date.distantPast
    @State private var asking = false

    private var pick: Blind.Pick? { book.picks.first { $0.id == current?.id } }

    var body: some View {
        let t = Blind.tally(book.picks), left = setups.filter { !book.seen.contains($0.id) }.count
        Beside(size: size) {
            if let s = current {
                card(s)
            } else {
                Blank(title: "You have judged them all", text: "There are no unseen signals left. New ones come as the model finds them. You can also clear your answers and start again, but then you may remember some.") { clear }
            }
        } side: {
            Area("Your answers", note: "\(left) left") {
                Telemetry([
                    TelemetryRow("Answered", "\(t.n)", tone: t.n == 0 ? .quiet : .plain),
                    TelemetryRow("You took", t.n == 0 ? "No answers yet" : "\(t.taken) of \(t.n), \(Fmt.share(Double(t.taken) / Double(t.n)))", tone: t.n == 0 ? .quiet : .plain),
                    TelemetryRow("Your result, skipped count as 0", t.n == 0 ? Fmt.missing : QS.minus(Fmt.r(t.mine)), tone: t.n == 0 ? .quiet : .plain),
                    TelemetryRow("Take every signal", t.n == 0 ? Fmt.missing : QS.minus(Fmt.r(t.model)), tone: t.n == 0 ? .quiet : .plain),
                ])
            }
            .fixedSize(horizontal: false, vertical: true)
            if t.n > 0 { score(t) }
        }
        Color.clear.frame(height: 0).onAppear { if current == nil { next() } }
    }

    private func next() {
        // Ved en genstart uden svar må kortet gerne være et andet. Trækkes tilfældigt og aldrig efter udfald.
        current = setups.filter { !book.seen.contains($0.id) }.randomElement()
        flipped = mayFlip && Bool.random()
        asShown = true
        shownAt = Date()
    }
    private func answer(_ took: Bool) {
        // Et dobbelttryk må ikke besvare et kort, man ikke har set
        guard let s = current, pick == nil, Date().timeIntervalSince(shownAt) > 0.35 else { return }
        book.pick(s, took: took, flipped: flipped)
    }

    private func card(_ s: Blind.Setup) -> some View {
        let done = pick, turn = flipped && (done == nil || asShown), side = turn ? -s.q.side : s.q.side
        return Area(done == nil ? "Hidden signal" : "\(s.sym), \(DayNo.text(s.day))") {
            if done == nil {
                Button { mayFlip.toggle(); next() } label: {
                    HStack(spacing: 7) {
                        Rectangle().strokeBorder(mayFlip ? QS.bone : QS.dim).frame(width: 13, height: 13).overlay { if mayFlip { Check().stroke(QS.bone, lineWidth: 1.5).padding(3) } }
                        Text("Random flip").qsLabel().foregroundStyle(QS.text)
                    }
                    .touchTarget()
                }
                .buttonStyle(PressStyle()).accessibilityAddTraits(mayFlip ? .isSelected : []).help("Half the charts are turned upside down, so you cannot recognise them")
            } else if flipped {
                Choice(name: "Chart", options: [(true, "As you saw it"), (false, "As it was")], chosen: asShown) { asShown = $0 }
            }
        } content: {
            VStack(alignment: .leading, spacing: 12) {
                Ask(side: side)
                CandleChart(q: s.q, flip: turn ? -1 : 1, out: done == nil ? nil : s.out, height: tall(size))
                if let done { reveal(s, done) } else { Answers(answer: answer) }
            }
        }
    }

    @ViewBuilder private func reveal(_ s: Blind.Setup, _ p: Blind.Pick) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if let o = s.out {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    num(Fmt.r(o.r)).qsText(28).foregroundStyle(QS.bone)
                    Text("\(p.took ? "You took it" : "You skipped it"). \(p.took == (o.r > 0) ? "That was the better choice this time." : "The other choice was better this time.")").qsText(16).fixedSize(horizontal: false, vertical: true)
                }
                Text("\(s.q.side > 0 ? "Buy" : "Sell") \(s.sym) on \(DayNo.text(s.day)), \(o.why).\(flipped ? " The chart you judged was upside down." : "")").qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
            } else {
                Text("This one is not history. It is a signal from the newest close.").qsText(16)
                Text("\(s.q.side > 0 ? "Buy" : "Sell") \(s.sym). Nobody knows the outcome yet. Your answer gets its result when the model has closed the trade. This is a measurement, not advice.").qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
            }
        }
        Button("Next signal") { next() }.buttonStyle(GoStyle()).frame(maxWidth: 360).keyboardShortcut(.defaultAction)
    }

    private func score(_ t: Blind.Tally) -> some View {
        Area("You against the strategy", note: t.open > 0 ? "\(t.open) still open" : nil) {
            VStack(alignment: .leading, spacing: 14) {
                if t.path.count > 2 { TallyChart(path: t.path, edge: t.edge) } else { TelemetryRow("Difference", QS.minus(Fmt.r(t.edge))) }
                GroupRows(rows: [("Trades you took", t.yes), ("Trades you skipped", t.no), ("Every signal", t.all)])
                Note(t.n < Blind.minVetos ? "With \(t.n) answers the difference is mostly chance. Keep going past \(Blind.minVetos) before you read anything into it." : "The ranges are about 95%. If they overlap, your choices are not shown to add anything. The strategy's own edge is not proven either: \(Fmt.r(ModelEdge.mean)) per trade, range \(QS.minus(Fmt.r(ModelEdge.lo))) to \(Fmt.r(ModelEdge.hi)).")
                clear
            }
        }
    }
    @ViewBuilder private var clear: some View {
        if !book.picks.isEmpty {
            Button("Clear my answers") { asking = true }.buttonStyle(EdgeStyle())
                .confirmationDialog("Clear all \(book.picks.count) answers on this device?", isPresented: $asking, titleVisibility: .visible) { Button("Clear", role: .destructive) { book.forgetPicks(); next() } }
        }
    }
}

// MARK: En runde

private struct BlindRound: View {
    let setups: [Blind.Setup]
    let book: BlindBook
    let size: CGSize
    @State private var chosen: String?
    @State private var shownAt = Date.distantPast
    @State private var asking = false

    var body: some View {
        let round = book.round(in: setups)
        if let r = round, !r.done, let s = setups.first(where: { $0.id == r.deck[r.taken.count].id }) {
            play(r, s)
        } else {
            if let r = round, r.done { report(r) }
            start(first: round == nil)
            if !book.answers.isEmpty { score }
        }
    }

    private func start(first: Bool) -> some View {
        let n = Blind.roundSize(setups, seen: Set(book.answers.map(\.id)).union(book.picks.map(\.id)))
        return Blank(title: n == 0 ? "No new signals for a round" : first ? "Can you agree with yourself?" : "Take another round",
              text: n == 0 ? "A round needs at least \(Blind.minRound) signals you have not seen. New ones come as the model finds them."
                  : "\(2 * n) charts from \(n) signals. Each signal comes twice, once upside down, and nothing is shown until the end. If you see something real in a chart, you should give the same answer both times.") {
            if n > 0 { Button("Start the round") { book.start(setups); shownAt = Date() }.buttonStyle(GoStyle()).frame(maxWidth: 360) }
        }
    }

    private func play(_ r: Blind.Round, _ s: Blind.Setup) -> some View {
        let i = r.taken.count, flip: Double = r.deck[i].mirror ? -1 : 1
        return Area("Chart \(i + 1) of \(r.deck.count)") {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 3) { ForEach(r.deck.indices, id: \.self) { Rectangle().fill($0 < i ? QS.dim : $0 == i ? QS.bone : QS.edge).frame(height: 3) } }.accessibilityHidden(true)
                Ask(side: Int(flip) * s.q.side)
                CandleChart(q: s.q, flip: flip, out: nil, height: tall(size)).id(i)
                Answers { yes in
                    guard Date().timeIntervalSince(shownAt) > 0.35 else { return }
                    shownAt = Date()
                    book.answer(yes, setups)
                }
            }
        }
        .onAppear { shownAt = Date() }
    }

    @ViewBuilder private func report(_ r: Blind.Round) -> some View {
        let a = Blind.answers(r, setups), clash = a.filter { $0.real != $0.mirror }.count, on = a.first { $0.id == chosen } ?? a.first
        if let on, let s = setups.first(where: { $0.id == on.id }) {
            Area("Your round", note: "\(a.count) signals") {
                Text(clash == 0 ? "You gave the same answer both times on all \(a.count)." : "You contradicted yourself on \(clash) of \(a.count).").qsText(18).fixedSize(horizontal: false, vertical: true)
            }
            Beside(size: size) {
                Area("\(s.sym), \(DayNo.text(s.day))") {
                    VStack(alignment: .leading, spacing: 12) {
                        CandleChart(q: s.q, flip: 1, out: s.out, height: max(260, tall(size) - 40))
                        Note(QS.minus("\(s.q.side > 0 ? "Buy" : "Sell") \(s.sym), " + (s.out.map { "\($0.why): \(Fmt.r($0.r))." } ?? "from the newest close. The outcome is not known yet.")))
                    }
                }
            } side: {
                Area("Signals", padded: false) {
                    PartsTable(columns: [PartsColumn("Pair", 60, right: false), PartsColumn("Your answers", right: false), PartsColumn("Result", 64)], rows: a, chosen: on.id, height: 30, pick: { chosen = $0.id }) { x, i in
                        switch i {
                        case 0: Text(String(x.id.prefix(6))).foregroundStyle(QS.bone)
                        case 1: Text(x.real == x.mirror ? "\(x.real ? "Take" : "Skip") both times" : "Opposite answers").foregroundStyle(x.real == x.mirror ? QS.dim : QS.bone)
                        default: num(x.r.map { Fmt.r($0) } ?? "Open").foregroundStyle(QS.sign(x.r))
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder private var score: some View {
        let s = Blind.score(book.answers)
        Area("All rounds", note: "\(s.n) signals") {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 5) {
                    Text(s.verdict.title).qsText(18)
                    Text(s.verdict.text).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                }
                Telemetry([
                    TelemetryRow("Opposite answers", "\(s.clash) of \(s.n)"),
                    TelemetryRow("Expected from guessing", Fmt.number(s.clashByChance, digits: 1)),
                    TelemetryRow("Said take", "Buy \(s.buyYes), sell \(s.sellYes)", tone: s.lean ? .warn : .plain),
                ])
                GroupRows(rows: [("Trades you took", s.yes), ("Trades you skipped", s.no)])
                if s.lean { Note("You say yes to one direction far more often. The charts are mirrored, so this comes from you and not from the prices.", .warn) }
                Note("Only the chart that was the right way up counts in R. Trades open at the same time count as one in the ranges.")
                Button("Clear all rounds") { asking = true }.buttonStyle(EdgeStyle())
                    .confirmationDialog("Clear all rounds on this device?", isPresented: $asking, titleVisibility: .visible) { Button("Clear", role: .destructive) { book.forgetAnswers(); chosen = nil } }
            }
        }
    }
}

// MARK: Dele

/// Plads til tegningen, så svarene kan ses uden at rulle
@MainActor private func tall(_ size: CGSize) -> CGFloat { size.width < 620 ? 260 : max(270, min(620, size.height - 330)) }

/// Gennemsnit med deres spænd på én akse. For få svar står som tekst.
private struct GroupRows: View {
    let rows: [(name: String, group: Blind.Group)]
    var body: some View {
        let known = rows.filter { $0.group.enough }, few = rows.filter { !$0.group.enough }
        VStack(alignment: .leading, spacing: 8) {
            Text("Average result per trade").qsLabel().foregroundStyle(QS.dim)
            if !known.isEmpty { SpanRows(label: "Average result per trade", rows: known.map { .init(name: $0.name, value: $0.group.mean, span: $0.group.ci) }, zeroText: "0 = no result", show: { Fmt.r($0) }) }
            if !few.isEmpty { Telemetry(few.map { TelemetryRow($0.name, $0.group.n == 0 ? "None yet" : "\($0.group.n) of \(Blind.minGroup) needed", tone: .quiet) }) }
        }
    }
}

/// Hvad modellen siger, og hvorfor
private struct Ask: View {
    let side: Int
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            SideMark(side).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("The model says \(side > 0 ? "buy" : "sell")").qsText(18)
                Text(side > 0 ? "Up trend. The price has fallen below its average." : "Down trend. The price has risen above its average.").qsText(13).foregroundStyle(QS.text)
            }
        }
    }
}

/// De to svar ser ens ud med vilje: en forskel ville påvirke svaret
private struct Answers: View {
    let answer: (Bool) -> Void
    var body: some View {
        HStack(spacing: -1) {
            button("Skip", false).keyboardShortcut(.leftArrow, modifiers: [])
            button("Take the trade", true).keyboardShortcut(.rightArrow, modifiers: [])
        }
        .frame(maxWidth: 520)
    }
    private func button(_ title: String, _ yes: Bool) -> some View {
        Button { answer(yes) } label: {
            HStack(spacing: 12) {
                if !yes { key(-90) }
                Text(title).qsText(16)
                if yes { key(90) }
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(EdgeStyle())
    }
    /// Piletasten, der gør det samme
    private func key(_ turn: Double) -> some View {
        Triangle(up: true).rotation(.degrees(turn)).fill(QS.text).frame(width: 9, height: 7).frame(width: 20, height: 20).overlay { Rectangle().strokeBorder(QS.edge) }.accessibilityHidden(true)
    }
}

/// 60 dage før signalet og plads til resten. Pladsen er altid den samme, så bredden ikke røber, hvor længe handlen varede.
struct CandleChart: View {
    let q: Blind.Question
    let flip: Double
    /// Kun når svaret er givet
    let out: Blind.Outcome?
    var height: CGFloat = 320
    static let ahead = 13
    @Environment(\.sheet) private var sheet

    private var mean: Double? { q.mean.last.flatMap { $0 }.map { $0 * flip } }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Canvas { c, s in draw(Pen(c: c, sheet: sheet), s) }
                .frame(height: height)
                // Skærmlæseren får det samme som øjet: formen i tal, og intet om, hvad det er
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Hidden price chart, \(q.bars.count) days. The price is \(Fmt.number(abs(mean ?? 0), digits: 1)) typical daily moves \((mean ?? 0) > 0 ? "below" : "above") its 10-day average. The stop is 1 R from the last close." + (out.map { " After the signal: \($0.why), \(Fmt.r($0.r))." } ?? ""))
            Note("Height in typical daily moves (ATR), 0 is the last close. The width is days from the signal. The dash-dot line is the 10-day average.")
        }
    }

    private func draw(_ pen: Pen, _ s: CGSize) {
        let n = q.bars.count, before = q.bars.map { $0.flipped(flip) }, after = (out?.after ?? []).prefix(Self.ahead).map { $0.flipped(flip) }, means = q.mean.map { $0.map { $0 * flip } }, stop = q.stop * flip
        let all = before + after, values = all.flatMap { [$0.l, $0.h] } + means.compactMap { $0 } + [stop], lo = values.min() ?? -1, hi = values.max() ?? 1, air = max(hi - lo, 0.1) * 0.06
        let numbers = pen.width("+10") + 14, x0: CGFloat = 1, x1 = s.width - numbers - 62, y0: CGFloat = 6, y1 = s.height - 26, slot = (x1 - x0) / CGFloat(n + Self.ahead)
        guard slot > 0, y1 > y0 else { return }
        func x(_ i: Int) -> CGFloat { x0 + (CGFloat(i) + 0.5) * slot }
        func y(_ v: Double) -> CGFloat { Draw.mix(y1, y0, (v - lo + air) / (hi - lo + air * 2)) }

        let step = Profile.Plot.nice(hi - lo, max(2, Double(y1 - y0) / 52)), digits = Draw.digits(step, max: 2)
        for v in Profile.Plot.ticks(lo - air, hi + air, step) {
            pen.h(y(v), x0, x1, Pen.grid)
            pen.h(y(v), x1, x1 + 4, QS.dim)
            pen.text((v > 0 ? "+" : "") + Fmt.number(v, digits: digits), x1 + 9, y(v), QS.dim)
        }
        pen.v(x1, y0, y1)
        pen.h(y1, x0, x1)
        for d in [-40, -20, 0, 10] where d <= 0 || slot * 10 > 72 { pen.v(x(n - 1 + d), y1, y1 + 5, QS.dim); pen.text(d == 0 ? "signal" : d > 0 ? "+\(d) days" : "\(d) days", x(n - 1 + d), y1 + 15, QS.dim, .middle) }

        // Det, der kan tabes: lige bredt og 1R højt på alle kort. Enden kendes ikke.
        let now = x(n - 1) + slot / 2, close = y(0), low = y(stop), below = low > close, r = CGRect(x: now, y: min(close, low), width: x1 - now, height: abs(low - close))
        pen.hatch(r, out == nil ? Pen.loss : Pen.faded)
        pen.v(now, close, low, QS.bone)
        pen.poly(means.enumerated().compactMap { i, m in m.map { CGPoint(x: x(i), y: y($0)) } }, QS.dim, 1.2, dash: QS.centre)
        for (i, b) in all.enumerated() { pen.candle(x(i), open: y(b.o), high: y(b.h), low: y(b.l), close: y(b.c), half: max(1, slot * 0.32)) }
        for at in [close, low] { pen.h(at, now, x1, QS.bone, 2) }
        pen.text("Close", x1 - 6, close + (below ? -12 : 12), QS.bone, .right, on: QS.bg)
        pen.text("Stop", x1 - 6, low + (below ? 12 : -12), QS.bone, .right, on: QS.bg)
        if r.height > 14 { pen.brk(x1, r.minY, r.maxY) }
        let dx = s.width - 24
        for at in [close, low] { pen.h(at, x1 + numbers, dx + 8) }
        pen.dimV(dx, close, low, ["1 R"], below: below)
        if let out {
            let p = CGPoint(x: x(n - 1 + min(after.count, Self.ahead)), y: y(out.exit * flip)), text = "Exit \(Fmt.r(out.r))", wide = pen.width(text), left = p.x + wide + 20 > x1
            pen.dot(p, 4.5, QS.bone, hollow: out.r <= 0)
            pen.text(text, left ? p.x - 12 : p.x + 12, p.y, QS.bone, left ? .right : .left, on: QS.bg)
        }
    }
}

/// Løbende sum i R: dine valg og alle signaler, med forskellen som et mål
private struct TallyChart: View {
    let path: [(mine: Double, model: Double)]
    let edge: Double
    var body: some View {
        let last = path.last ?? (0, 0)
        func points(_ v: (Int) -> Double) -> [Profile.Point] { path.indices.map { .init(x: Double($0), y: v($0)) } }
        return Profile(label: "Total after \(path.count - 1) answers: you \(Fmt.r(last.mine)), every signal \(Fmt.r(last.model))",
                       series: [.init(name: "You", points: points { path[$0].mine }, stroke: .main, step: true), .init(name: "Every signal", points: points { path[$0].model }, step: true)],
                       refs: [.init(y: 0, label: "", kind: .zero)], measure: (last.model, last.mine, [Fmt.r(edge)]), height: 170, ticks: .numbers, long: { "Answer \(Int($0))" }, show: { Fmt.r($0) }, named: false)
    }
}
