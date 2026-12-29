// Velkomsten: markedet som 20 plader i dybden, dagens ene sætning og fire rigtige kontroller. Når man går videre, vokser dagens plade ind i tegningen.
import SwiftUI

struct WelcomeView: View {
    let size: CGSize
    /// Tegningens plads på arket. nil = arket har ingen, og så toner velkomsten bare ud.
    let target: CGRect?
    let done: () -> Void
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var p = 0.0
    @State private var turn = 0.0
    @State private var leaving = false

    var body: some View {
        // Øjebliksbilledet tages, når velkomsten er fremme, så pladerne ikke skifter, mens den ene vokser
        let steps = DayStep.all(Todo.items(model, now: model.now)), plates = plates(steps), grows = plates.contains { $0.sym == shell.sym && $0.plan != nil } && target != nil
        ZStack(alignment: .bottomLeading) {
            Stage(plates: plates, ends: ends(plates), p: still ? 1 : p, turn: turn, target: grows ? target : nil, grows: shell.sym)
            VStack(spacing: 0) { WindowDrag().frame(height: sheet.top); Spacer() }
            words(steps).padding(.leading, sheet.lights > 60 ? 44 : 30).padding(.bottom, sheet.column < 380 ? 28 : 40)
                .frame(maxWidth: max(300, size.width - sheet.column - 70), alignment: .leading).opacity(leaving ? 0 : 1)
            checks.frame(width: sheet.column).padding(.bottom, sheet.title + 1).frame(maxWidth: .infinity, alignment: .trailing).opacity(leaving ? 0 : 1)
        }
        .frame(width: size.width, height: size.height)
        .contentShape(.rect)
        .onTapGesture { shell.welcome = false }
        .allowsHitTesting(!leaving)
        .accessibilityHidden(leaving)
        .accessibilityElement(children: .contain)
        .onAppear { withAnimation(.linear(duration: 1)) { p = 1 } }
        .onChange(of: shell.welcome) { _, on in
            guard !on, !leaving else { return }
            guard !still else { return done() }
            withAnimation(.easeOut(duration: 0.15)) { leaving = true }
            withAnimation(.linear(duration: grows ? 0.8 : 0.3)) { p = 1; turn = 1 } completion: { done() }
        }
    }

    // MARK: Plader

    private func plates(_ steps: [DayStep]) -> [Plate] {
        guard let snap = model.desk.market.value ?? nil else { return Pairs.all.map { Plate(sym: $0.sym) } }
        let box = target?.size ?? CGSize(width: size.width - sheet.column, height: size.height - sheet.top - sheet.band - 90)
        let known = snap.pairs.filter { Pairs.find($0.sym) != nil }.sorted { Self.order($0, snap) < Self.order($1, snap) }
        // Et par uden kurser står bagerst som et tomt omrids
        let missing = Pairs.all.filter { q in !known.contains { $0.sym == q.sym } }.map { Plate(sym: $0.sym) }
        return known.map { q in
            var plate = Plate(sym: q.sym, closes: q.c.suffix(60), order: Self.order(q, snap))
            if let s = steps.first(where: { $0.sym == q.sym }) {
                let subject = ChartSubject.of(q.sym, model.dashboard, account: model.selectedAccount)
                plate.step = (s.number, s.title)
                plate.plan = TradeChart(subject, in: snap).map { TradePlan($0, TradeFacts(subject, in: snap, model.dashboard), size: box, label: sheet.label, data: sheet.data, advance: QSFont.advance) }
            }
            return plate
        } + missing
    }
    /// Fra den stærkeste trend ned til den stærkeste op. En ældre server sender ikke trenden, og så er det afstanden til 10-dages snittet.
    private static func trended(_ snap: ModelSnapshot) -> Bool { snap.regimeThr != nil && snap.pairs.contains { $0.score != nil } }
    private static func order(_ p: ModelSnapshot.Pair, _ snap: ModelSnapshot) -> Double { trended(snap) ? p.score ?? 0 : (p.z.last ?? nil) ?? 0 }
    private func ends(_ all: [Plate]) -> (low: String, high: String)? {
        let known = all.filter { !$0.closes.isEmpty }
        guard let a = known.first, let b = known.last, a.sym != b.sym else { return nil }
        if let snap = model.desk.market.value ?? nil, Self.trended(snap) {
            func trend(_ v: Double) -> String { (snap.trend(v) ?? 0) == 0 ? "no trend \(QS.minus(Fmt.number(v)))" : v < 0 ? "trend down \(QS.minus(Fmt.number(v)))" : "trend up +\(Fmt.number(v))" }
            return (trend(a.order), trend(b.order))
        }
        func text(_ z: Double) -> String { "\(Fmt.number(abs(z))) ATR \(z < 0 ? "below" : "above") the 10-day average" }
        return (text(a.order), text(b.order))
    }

    // MARK: Ord

    private func words(_ steps: [DayStep]) -> some View {
        let hour = Calendar.current.dateComponents(in: Fmt.timeZone, from: Date()).hour ?? 12
        let hello = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
        let calm = Verdict.now(model, now: model.now), rest = steps.dropFirst()
        let head = steps.first?.title ?? (model.dashboard == nil ? (model.loading ? "Loading numbers" : "No numbers yet") : "Nothing to do now")
        let line = steps.first.map { $0.detail + (rest.isEmpty ? "" : ". Then: \(rest.map(\.title).joined(separator: ", ")).") } ?? calm?.sentence ?? model.notice ?? "The terminal can be opened while they load."
        return VStack(alignment: .leading, spacing: 10) {
            Text("\(hello), \(Date().formatted(Date.FormatStyle(locale: Locale(identifier: "en_GB"), timeZone: Fmt.timeZone).weekday(.wide).day().month(.wide)))").qsText(16).foregroundStyle(QS.text)
            Text(head).font(QSFont.font(sheet.hero)).foregroundStyle(steps.first?.alarm == true ? QS.alarm : QS.bone).lineLimit(2).minimumScaleFactor(0.6).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
            Text(line.replacingOccurrences(of: "..", with: ".")).qsText(16).foregroundStyle(QS.text).lineLimit(3).fixedSize(horizontal: false, vertical: true)
            Button { shell.welcome = false } label: { HStack { Text("Open the terminal"); Spacer(); Text("↩").accessibilityHidden(true) } }.buttonStyle(GoStyle()).frame(width: 250).padding(.top, 8)
        }
    }

    // MARK: Kontroller

    private var checks: some View {
        let d = model.dashboard, now = model.now, f = d?.freshness.value, old = model.lastUpdated.map { now.timeIntervalSince($0) > Todo.staleSeconds } ?? true
        let accounts = d?.accounts.value, mt5 = Mt5State(model, now: now), session = d?.session.value
        var rows: [(name: String, text: String, ok: Bool)] = [
            ("Prices", f == nil ? "not loaded yet" : old ? "old, from \(Fmt.clock(model.lastUpdated))" : f?.dataFinal == true ? "close of \(Fmt.day(f?.lastClosed))" : "waiting for today's close", f?.dataFinal == true && !old),
            ("Accounts", accounts.map { a in let n = a.count { $0.limits.value != nil }; return n == a.count ? "\(n) measured" : "\(n) of \(a.count) measured" } ?? "not loaded yet", accounts.map { a in !a.isEmpty && a.allSatisfy { $0.limits.value != nil && !$0.limitReached } } ?? false),
        ]
        if model.isOwner { rows.append(("MT5", mt5.text == "MT5 ready" ? "ready" : mt5.text == "MT5 unknown" ? "not known yet" : mt5.text, mt5.text == "MT5 ready")) }
        rows.append(("Market", session.map { $0.activeRollover != nil ? "rollover, do not trade" : $0.marketOpen ? "open" : "closed" } ?? "not known yet", session.map { $0.marketOpen && $0.activeRollover == nil } ?? false))
        return VStack(spacing: 0) {
            ForEach(rows, id: \.name) { r in
                HStack(spacing: 10) {
                    Group { if r.ok { Check().stroke(QS.bone, lineWidth: 1.5).frame(width: 10, height: 8) } else { Circle().strokeBorder(QS.dim, lineWidth: 1.2).frame(width: 9, height: 9) } }.frame(width: 14)
                    Text(r.name).foregroundStyle(QS.dim).frame(width: 70, alignment: .leading)
                    Text(r.text).foregroundStyle(r.ok ? QS.text : QS.bone)
                    Spacer(minLength: 0)
                }
                .qsText(13).lineLimit(1).padding(.horizontal, 14).frame(height: 26)
                .accessibilityElement(children: .ignore).accessibilityLabel("\(r.name): \(r.text)")
            }
        }
        .padding(.bottom, 8)
        .background(QS.bg.opacity(0.9))
    }
}

/// Bunden og pladerne. Mens pladen vokser, er resten af arket frit, og kun tegningens plads er dækket.
private struct Stage: View, Animatable {
    let plates: [Plate]
    let ends: (low: String, high: String)?
    var p, turn: Double
    let target: CGRect?
    let grows: String
    var animatableData: AnimatablePair<Double, Double> { get { .init(p, turn) } set { p = newValue.first; turn = newValue.second } }

    var body: some View {
        let cover = target == nil ? 1 - turn : 1 - Draw.part(turn, 0, 0.25)
        ZStack {
            QS.bg.opacity(cover)
            if let target, turn > 0 { QS.bg.frame(width: target.width, height: target.height).position(x: target.midX, y: target.midY) }
            Plates(plates: plates, ends: ends, p: p, turn: target == nil ? 0 : turn, target: target, grows: grows).opacity(target == nil ? cover : 1)
        }
    }
}
