// Blindtesten: signalet uden navn, dato og kurs. Kortet må aldrig røbe noget, før svaret er givet, heller ikke til VoiceOver.
import Charts
import SwiftUI

struct BlindView: View {
    let snapshot: ModelSnapshot
    let book: BlindBook
    @State private var rounds = false
    @State private var setups: [Blind.Setup] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            WideChoice(name: "Way to play", options: [(false, "One by one"), (true, "Round of 12")], chosen: rounds) { rounds = $0 }
            if setups.isEmpty {
                Blank(title: "No signals to judge", text: "The last 260 trading days have no closed signals with enough history for a chart.")
            } else if rounds { BlindRound(setups: setups, book: book) } else { BlindSingle(setups: setups, book: book) }
        }
        .task(id: snapshot.lastClosed) { setups = Blind.setups(snapshot) }
        .onAppear { if setups.isEmpty { setups = Blind.setups(snapshot) } }
    }
}

// MARK: Ét ad gangen

private struct BlindSingle: View {
    let setups: [Blind.Setup]
    let book: BlindBook
    @AppStorage("blind.flip") private var mayFlip = true
    @State private var current: Blind.Setup?
    @State private var flipped = false
    @State private var asShown = true
    @State private var shownAt = Date.distantPast
    @State private var asking = false

    private var pick: Blind.Pick? { book.picks.first { $0.id == current?.id } }

    var body: some View {
        let t = Blind.tally(book.picks), left = setups.filter { !book.seen.contains($0.id) }.count
        KPIStrip([
            KPI("Answered", "\(t.n)", "\(left) left", tone: t.n == 0 ? .quiet : .plain),
            KPI("You took", t.n == 0 ? Fmt.missing : Fmt.share(Double(t.taken) / Double(t.n)), t.n == 0 ? "No answers yet" : "\(t.taken) of \(t.n)", tone: t.n == 0 ? .quiet : .plain),
            KPI("Your result", t.n == 0 ? Fmt.missing : Fmt.r(t.mine), "Skipped trades count as 0", tone: t.n == 0 ? .quiet : .sign(t.mine)),
            KPI("Take every signal", t.n == 0 ? Fmt.missing : Fmt.r(t.model), "What the model did", tone: t.n == 0 ? .quiet : .sign(t.model)),
        ])
        if let s = current {
            card(s)
        } else {
            Blank(title: "You have judged them all", text: "There are no unseen signals left. New ones come as the model finds them. You can also clear your answers and start again, but then you may remember some.") { clear }
        }
        if t.n > 0 { score(t) }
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
        return Panel(done == nil ? "Hidden signal" : "\(s.sym), \(DayNo.text(s.day))") {
            if done == nil {
                Button { mayFlip.toggle(); next() } label: {
                    HStack(spacing: 6) { Image(systemName: mayFlip ? "checkmark.square.fill" : "square").foregroundStyle(mayFlip ? QS.orange : QS.dim); Text("Random flip").qsText(12, .medium).foregroundStyle(QS.dim) }.touchTarget()
                }
                .buttonStyle(PressStyle()).accessibilityAddTraits(mayFlip ? .isSelected : []).help("Half the charts are turned upside down, so you cannot recognise them")
            } else if flipped {
                Choice(name: "Chart", options: [(true, "As you saw it"), (false, "As it was")], chosen: asShown) { asShown = $0 }
            }
        } content: {
            VStack(alignment: .leading, spacing: 14) {
                Ask(side: side)
                CandleChart(q: s.q, flip: turn ? -1 : 1, out: done == nil ? nil : s.out)
                if let done { reveal(s, done) } else { Answers(answer: answer) }
            }
        }
    }

    @ViewBuilder private func reveal(_ s: Blind.Setup, _ p: Blind.Pick) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if let o = s.out {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(Fmt.r(o.r)).qsMono(26, .bold).foregroundStyle(QS.sign(o.r))
                    Text("\(p.took ? "You took it" : "You skipped it"). \(p.took == (o.r > 0) ? "That was the better choice this time." : "The other choice was better this time.")").qsText(15, .semibold).fixedSize(horizontal: false, vertical: true)
                }
                Text("\(s.q.side > 0 ? "Buy" : "Sell") \(s.sym) on \(DayNo.text(s.day)), \(o.why).\(flipped ? " The chart you judged was upside down." : "")").qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            } else {
                Text("This one is not history. It is a signal from the newest close.").qsText(15, .semibold)
                Text("\(s.q.side > 0 ? "Buy" : "Sell") \(s.sym). Nobody knows the outcome yet. Your answer gets its result when the model has closed the trade. This is a measurement, not advice.").qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            }
        }
        Button("Next signal") { next() }.buttonStyle(GoStyle()).frame(maxWidth: 360).keyboardShortcut(.defaultAction)
    }

    private func score(_ t: Blind.Tally) -> some View {
        Panel("You against the strategy", meta: t.open > 0 ? "\(t.open) still open" : nil) {
            VStack(alignment: .leading, spacing: 14) {
                if t.path.count > 2 { TallyChart(path: t.path) }
                Telemetry([
                    TelemetryRow("Difference", Fmt.r(t.edge), tone: .plain),
                    TelemetryRow("Average, trades you took", BlindText.group(t.yes)),
                    TelemetryRow("Average, trades you skipped", BlindText.group(t.no)),
                    TelemetryRow("Average, every signal", BlindText.group(t.all)),
                ])
                Note(t.n < Blind.minVetos ? "With \(t.n) answers the difference is mostly chance. Keep going past \(Blind.minVetos) before you read anything into it." : "The ranges are about 95 %. If they overlap, your choices are not shown to add anything. The strategy's own edge is not proven either: \(Fmt.r(ModelEdge.mean)) per trade, range \(Fmt.r(ModelEdge.lo)) to \(Fmt.r(ModelEdge.hi)).")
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
        return Panel("Chart \(i + 1) of \(r.deck.count)") {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 3) { ForEach(r.deck.indices, id: \.self) { Rectangle().fill($0 < i ? QS.dim : $0 == i ? QS.orange : QS.edge).frame(height: 3) } }.accessibilityHidden(true)
                Ask(side: Int(flip) * s.q.side)
                CandleChart(q: s.q, flip: flip, out: nil).id(i)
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
            Panel("Your round", meta: "\(a.count) signals") {
                Text(clash == 0 ? "You gave the same answer both times on all \(a.count)." : "You contradicted yourself on \(clash) of \(a.count).").qsText(20, .semibold).fixedSize(horizontal: false, vertical: true)
            }
            Columns(from: .wide) {
                Panel("Signals", padded: false) {
                    ForEach(a) { x in
                        if x.id != a.first?.id { Hairline() }
                        Button { chosen = x.id } label: {
                            HStack(spacing: 12) {
                                Text(String(x.id.prefix(6))).fontWeight(.bold)
                                Text(x.real == x.mirror ? "\(x.real ? "Take" : "Skip") both times" : "Opposite answers").foregroundStyle(x.real == x.mirror ? QS.dim : QS.amber)
                                Spacer(minLength: 0)
                                Text(x.r.map { Fmt.r($0) } ?? "Open").foregroundStyle(QS.sign(x.r))
                            }
                            .qsMono(12).lineLimit(1).padding(.horizontal, 14).padding(.vertical, 11).background(x.id == on.id ? QS.raised : .clear)
                            .overlay(alignment: .leading) { if x.id == on.id { QS.orange.frame(width: 2) } }.contentShape(Rectangle())
                        }
                        .buttonStyle(RowStyle()).accessibilityAddTraits(x.id == on.id ? .isSelected : [])
                    }
                }
                Panel("\(s.sym), \(DayNo.text(s.day))") {
                    VStack(alignment: .leading, spacing: 12) {
                        CandleChart(q: s.q, flip: 1, out: s.out)
                        Note("\(s.q.side > 0 ? "Buy" : "Sell") \(s.sym), " + (s.out.map { "\($0.why): \(Fmt.r($0.r))." } ?? "from the newest close. The outcome is not known yet."))
                    }
                }
            }
        }
    }

    @ViewBuilder private var score: some View {
        let s = Blind.score(book.answers), tone: Tone = s.verdict == .cost ? .down : s.verdict == .guess || s.verdict == .early ? .warn : .plain
        Panel("All rounds", meta: "\(s.n) signals") {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 5) {
                    Text(s.verdict.title).qsText(20, .semibold).foregroundStyle(tone.color)
                    Text(s.verdict.text).qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                }
                Telemetry([
                    TelemetryRow("Opposite answers", "\(s.clash) of \(s.n)"),
                    TelemetryRow("Expected from guessing", Fmt.number(s.clashByChance, digits: 1)),
                    TelemetryRow("Said take", "Buy \(s.buyYes), sell \(s.sellYes)", tone: s.lean ? .warn : .plain),
                    TelemetryRow("Average, trades you took", BlindText.group(s.yes)),
                    TelemetryRow("Average, trades you skipped", BlindText.group(s.no)),
                ])
                if s.lean { Note("You say yes to one direction far more often. The charts are mirrored, so this comes from you and not from the prices.", .warn) }
                Note("Only the chart that was the right way up counts in R. Trades open at the same time count as one in the ranges.")
                Button("Clear all rounds") { asking = true }.buttonStyle(EdgeStyle())
                    .confirmationDialog("Clear all rounds on this device?", isPresented: $asking, titleVisibility: .visible) { Button("Clear", role: .destructive) { book.forgetAnswers(); chosen = nil } }
            }
        }
    }
}

// MARK: Dele

private enum BlindText {
    static func group(_ g: Blind.Group) -> String {
        guard g.enough else { return g.n == 0 ? "None yet" : "\(g.n) of \(Blind.minGroup) needed" }
        return "\(Fmt.r(g.mean))" + (g.ci.map { " (\(Fmt.r($0.lowerBound)) to \(Fmt.r($0.upperBound)))" } ?? "")
    }
}

/// Hvad modellen siger, og hvorfor
private struct Ask: View {
    let side: Int
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text("The model says \(Text(side > 0 ? "buy" : "sell").foregroundStyle(QS.side(side)))").qsText(18, .semibold)
            Text(side > 0 ? "Up trend. The price has fallen below its average." : "Down trend. The price has risen above its average.").qsText(13).foregroundStyle(QS.dim)
        }
    }
}

/// De to svar ser ens ud med vilje: en farve på det ene ville påvirke svaret
private struct Answers: View {
    let answer: (Bool) -> Void
    var body: some View {
        HStack(spacing: 10) {
            button("Skip", "arrow.left", false).keyboardShortcut(.leftArrow, modifiers: [])
            button("Take", "arrow.right", true).keyboardShortcut(.rightArrow, modifiers: [])
        }
        .frame(maxWidth: 520)
    }
    private func button(_ title: String, _ symbol: String, _ yes: Bool) -> some View {
        Button { answer(yes) } label: {
            HStack(spacing: 10) {
                if !yes { Image(systemName: symbol).font(.system(size: 12, weight: .semibold)).foregroundStyle(QS.dim) }
                Text(title).qsText(16, .bold)
                if yes { Image(systemName: symbol).font(.system(size: 12, weight: .semibold)).foregroundStyle(QS.dim) }
            }
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(QS.raised, in: .rect(cornerRadius: QS.corner))
            .overlay { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(QS.edge) }
        }
        .buttonStyle(PressStyle())
    }
}

/// 60 dage før signalet og plads til resten. Pladsen er altid den samme, så bredden ikke røber, hvor længe handlen varede.
struct CandleChart: View {
    let q: Blind.Question
    let flip: Double
    /// Kun når svaret er givet
    let out: Blind.Outcome?
    static let ahead = 13
    @Environment(\.qsRoom) private var room
    private struct Candle: Identifiable { let id: Int; let b: Blind.Bar; var x: Double { Double(id) } }
    private struct Dot: Identifiable { let id: Int; let y: Double; var x: Double { Double(id) } }

    var body: some View {
        let n = q.bars.count, before = q.bars.enumerated().map { Candle(id: $0.offset - n + 1, b: $0.element.flipped(flip)) }
        let after = (out?.after ?? []).prefix(Self.ahead).enumerated().map { Candle(id: $0.offset + 1, b: $0.element.flipped(flip)) }
        let mean = q.mean.enumerated().compactMap { i, m in m.map { Dot(id: i - n + 1, y: $0 * flip) } }, stop = q.stop * flip
        let all = before + after, low = min(stop, all.map(\.b.l).min() ?? 0, mean.map(\.y).min() ?? 0), high = max(stop, all.map(\.b.h).max() ?? 0, mean.map(\.y).max() ?? 0), pad = (high - low) * 0.05
        let wick: CGFloat = 1, body: CGFloat = room == .narrow ? 3 : room == .mid ? 5 : 8
        VStack(alignment: .leading, spacing: 10) {
            Chart {
                RectangleMark(xStart: .value("From", 0.5), xEnd: .value("To", Double(Self.ahead) + 0.5), yStart: .value("Low", low - pad), yEnd: .value("High", high + pad)).foregroundStyle(QS.base)
                RuleMark(xStart: .value("From", 0), xEnd: .value("To", Double(Self.ahead) + 0.5), y: .value("Stop", stop)).foregroundStyle(QS.orange).lineStyle(StrokeStyle(lineWidth: 1, dash: [6, 4]))
                    .annotation(position: stop < 0 ? .top : .bottom, alignment: .trailing, spacing: 3) { Text("Stop").qsMono(10).foregroundStyle(QS.orange) }
                RuleMark(x: .value("Signal", 0.5)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                ForEach(mean) { LineMark(x: .value("Day", $0.x), y: .value("Average", $0.y)).foregroundStyle(QS.series[1]).lineStyle(StrokeStyle(lineWidth: 1.4, lineJoin: .round)) }
                ForEach(all) { c in
                    let up = c.b.c >= c.b.o, ink = up ? QS.bone : QS.dim
                    RectangleMark(x: .value("Day", c.x), yStart: .value("Low", c.b.l), yEnd: .value("High", c.b.h), width: .fixed(wick)).foregroundStyle(ink)
                    // En dag uden bevægelse skal stadig kunne ses
                    RectangleMark(x: .value("Day", c.x), yStart: .value("Open", min(c.b.o, c.b.c) - 0.01), yEnd: .value("Close", max(c.b.o, c.b.c) + 0.01), width: .fixed(body)).foregroundStyle(ink)
                }
                if let out {
                    PointMark(x: .value("Day", Double(min(after.count, Self.ahead))), y: .value("Exit", out.exit * flip)).foregroundStyle(QS.panel).symbolSize(120)
                    PointMark(x: .value("Day", Double(min(after.count, Self.ahead))), y: .value("Exit", out.exit * flip)).foregroundStyle(out.r > 0 ? QS.gain : QS.loss).symbolSize(60)
                }
            }
            .chartXScale(domain: Double(1 - n) - 0.6...Double(Self.ahead) + 0.6)
            .chartYScale(domain: (low - pad)...(high + pad))
            .qsAxes(ticks: 5, numbers: true) { Fmt.number($0, digits: 0) }
            .frame(height: room == .narrow ? 250 : 320)
            // Skærmlæseren får det samme som øjet: formen i tal, og intet om, hvad det er
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Hidden price chart, \(n) days. The price is \(Fmt.number(abs((mean.last?.y ?? 0)), digits: 1)) typical daily moves \((mean.last?.y ?? 0) > 0 ? "below" : "above") its 10-day average." + (out.map { " After the signal: \($0.why), \(Fmt.r($0.r))." } ?? ""))
            Text("Days from the signal. Height in typical daily moves (ATR), 0 = the last close. Bright days closed up. Blue is the 10-day average.").qsText(11).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Løbende sum i R: dine valg og alle signaler
private struct TallyChart: View {
    let path: [(mine: Double, model: Double)]
    private struct P: Identifiable { let id: String; let x, y: Double; let mine: Bool }
    var body: some View {
        let points = path.enumerated().flatMap { [P(id: "m\($0.offset)", x: Double($0.offset), y: $0.element.model, mine: false), P(id: "y\($0.offset)", x: Double($0.offset), y: $0.element.mine, mine: true)] }
        VStack(alignment: .leading, spacing: 8) {
            Legend(items: [("You", QS.series[0]), ("Every signal", QS.series[1])])
            Chart {
                RuleMark(y: .value("Zero", 0)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                ForEach(points) { p in
                    LineMark(x: .value("Answer", p.x), y: .value("R", p.y), series: .value("Who", p.mine ? "You" : "Every signal")).foregroundStyle(p.mine ? QS.series[0] : QS.series[1]).lineStyle(StrokeStyle(lineWidth: 1.8, lineJoin: .round))
                }
            }
            .chartXScale(domain: 0...Double(max(1, path.count - 1)))
            .qsAxes(numbers: true) { "\(Fmt.number($0, digits: 1))R" }
            .frame(height: 170)
            .accessibilityLabel("Total after \(path.count - 1) answers: you \(Fmt.r(path.last?.mine)), every signal \(Fmt.r(path.last?.model))")
        }
    }
}
