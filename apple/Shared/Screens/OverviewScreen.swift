// Terminalen: dagens skridt, handlen som måltegning, plads til tabsgrænserne, de 20 par og handlerne. Telefonen har stadig det samme under hinanden.
import SwiftUI

struct OverviewScreen: View {
    @Environment(\.framed) private var framed
    var body: some View { if framed { TerminalSheet() } else { PhoneOverview() } }
}

// MARK: Terminalarket

private struct TerminalSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(Chosen.self) private var chosen: Chosen?
    @Environment(\.sheet) private var sheet

    var body: some View {
        // Uret afgør, om tallene er for gamle til at bruge
        GeometryReader { g in TimelineView(.periodic(from: .now, by: 15)) { t in
            let d = model.dashboard, account = model.selectedAccount, sym = chosen?.sym(d, account: account) ?? Chosen.first(d, account: account)
            let old = model.lastUpdated.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true, steps = TodayStep.all(model, now: t.date), plan = StepRow.plan(steps, model, t.date, width: g.size.width - sheet.column - sheet.lights - 1, sheet: sheet)
            DrawingSheet(rows: plan.rows.count) {
                StepRow(steps: steps, sym: sym, now: t.date, plan: plan) { chosen?.picked = $0 }
            } drawing: {
                DrawingArea(sym: sym, old: old)
            } column: {
                PairColumn(sym: sym, first: steps.first?.sym) { chosen?.picked = $0 }
            }
        } }
        .keepsCandles(model)
    }
}

/// Tegningen med sin overskrift og det nederste bånd
private struct DrawingArea: View {
    let sym: String
    let old: Bool
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet

    var body: some View {
        let d = model.dashboard, account = model.selectedAccount, snap = model.desk.market.value ?? nil, subject = ChartSubject.of(sym, d, account: account), chart = snap.flatMap { TradeChart(subject, in: $0) }
        GeometryReader { g in
            let all = (d?.accounts.value ?? []).map(LimitsFacts.init), full = 29 + CGFloat(all.count) * 44, band = max(sheet.band, min(full, g.size.height * 0.42))
            // Ruller listen, står en brudt grænse og en handel uden stop øverst, så de ikke kan rulle væk
            let accounts = full > band ? all.filter(\.broken) + all.filter { !$0.broken && $0.noStop } + all.filter { !$0.broken && !$0.noStop } : all
            VStack(spacing: 0) {
                if let snap, let chart {
                    ChartWithHead(chart: chart, subject: subject, facts: TradeFacts(subject, in: snap, d), old: old)
                } else {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(sym).qsText(28).foregroundStyle(QS.bone)
                        candles
                    }
                    .padding(sheet.pad).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                }
                Edge()
                HStack(spacing: 0) {
                    if let chart {
                        DetailDrawing(chart: chart, limit: snap.flatMap { s in s.pair(sym).flatMap { PairMark($0, s).closest } }).frame(width: min(250, g.size.width * 0.36))
                        Hairline(vertical: true)
                    }
                    limits(accounts, full: full, band: band).padding(.horizontal, sheet.pad)
                }
                .frame(height: band)
            }
        }
    }

    /// Hvorfor der ingen kurser er
    @ViewBuilder private var candles: some View {
        if let p = model.desk.market.problem {
            Text("The candles could not be loaded. \(p)").qsText(16).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
            Button(model.desk.market.loading ? "Trying" : "Try again") { Task { await model.loadCandles() } }.buttonStyle(EdgeStyle()).disabled(model.desk.market.loading)
        } else if model.desk.market.fetchedAt == nil {
            HStack(spacing: 10) { ProgressView().controlSize(.small); Text("Loading candles").qsText(16).foregroundStyle(QS.text) }
        } else { Text("The server has no candles for \(sym) yet.").qsText(16).foregroundStyle(QS.text) }
    }

    @ViewBuilder private func limits(_ accounts: [LimitsFacts], full: CGFloat, band: CGFloat) -> some View {
        if accounts.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("Room to the loss limits").qsText(13).foregroundStyle(QS.bone).frame(height: 28)
                Text(model.dashboard?.accounts.text ?? (model.loading ? "Loading accounts" : "No accounts have been loaded yet.")).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            let table = LimitsTable(accounts: accounts, chosen: model.selectedAccountId ?? model.selectedAccount?.id) { model.selectedAccountId = $0 }
            // Mange konti ruller. De bliver ikke presset sammen.
            if full > band { ScrollView { table.frame(height: full) }.scrollIndicators(.never).moreBelow(row: 44, head: 29, "accounts") } else { table }
        }
    }
}

/// Overskriften og tegningen deler dagen under markøren
private struct ChartWithHead: View {
    let chart: TradeChart
    let subject: ChartSubject
    let facts: TradeFacts
    let old: Bool
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet
    @State private var at: Int?

    var body: some View {
        let n = chart.bars.count, i = at.flatMap { chart.bars.indices.contains($0) ? $0 : nil } ?? n - 1, b = chart.bars[i], last = chart.bars[n - 1], said = said
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 14) {
                    Text(chart.sym).qsText(28).foregroundStyle(QS.bone).fixedSize().accessibilityAddTraits(.isHeader)
                    Text(price(last.c)).qsText(18).foregroundStyle(QS.bone).fixedSize()
                    ChangeBadge(value: n > 1 ? (last.c / chart.bars[n - 2].c - 1) * 100 : nil, width: nil).fixedSize()
                    if !said.isEmpty { Text(said).qsText(13).foregroundStyle(QS.text).lineLimit(2).help(said) }
                    Spacer(minLength: 0)
                }
                HStack(spacing: 14) {
                    Text(Draw.day(b.day) + (b.live ? ", not closed" : old ? ", old numbers" : "")).foregroundStyle(old ? QS.bone : QS.dim)
                    ForEach([("O", b.o), ("H", b.h), ("L", b.l), ("C", b.c)], id: \.0) { v in Text("\(Text(v.0).foregroundStyle(QS.dim)) \(Text(price(v.1)).foregroundStyle(at == nil ? QS.dim : QS.bone))") }
                    if let z = b.z { Text("\(Fmt.number(abs(z))) ATR \(z < 0 ? "below" : "above") the average").foregroundStyle(QS.dim) }
                }
                .qsLabel().lineLimit(1)
            }
            .padding(.horizontal, sheet.pad).padding(.top, 8)
            if model.desk.market.problem != nil {
                HStack(spacing: 10) {
                    Text("New candles could not be loaded. These are from \(Fmt.stamp(model.desk.market.fetchedAt)).").qsText(13, .semibold).foregroundStyle(QS.bone)
                    Button("Try again") { Task { await model.loadCandles() } }.buttonStyle(QuietStyle(border: true))
                }
                .padding(.horizontal, sheet.pad).padding(.top, 4)
            }
            TradeDrawing(chart, facts, old: old, at: $at).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func price(_ p: Double) -> String { Fmt.price(p, digits: chart.digits) }

    /// Én sætning om parret. Tallene om handlen står på deres streger i tegningen.
    private var said: String {
        switch subject {
        case .position(let p, let name):
            let why = p.reason, r = p.r.map { ", \(QS.minus(($0 > 0 ? "+" : "") + Fmt.number($0))) of the money at risk" } ?? ""
            let own = p.bare ? "\(name.map { "On \($0): t" } ?? "T")his trade has no stop. Set one in MT5 now." + (p.pnlUsd.map { " \(QS.minus(Fmt.money($0, plus: true))) now." } ?? "") : p.pnlUsd.map { "\(name.map { "On \($0): " } ?? "")\(QS.minus(Fmt.money($0, plus: true))) now\(r)." } ?? "The server has no price for the trade now."
            return [own, p.exitAtClose && p.step == "hold" ? "It may exit at the daily close." : "", why].filter { !$0.isEmpty }.joined(separator: " ")
        case .signal(let s, _): return s.sentence(for: model.selectedAccount)
        case .pair(let sym):
            // Kunne serveren ikke svare, ved vi ikke, om der er en handel
            let snap = model.desk.market.value ?? nil, unseen = model.dashboard == nil ? "Your trades and signals have not been loaded yet." : model.dashboard?.unseen, none = unseen ?? "No open trade and no signal."
            guard let snap, let m = snap.pair(sym).map({ PairMark($0, snap) }), let next = m.next else { return none }
            if let pos = m.pair.pos, pos != 0 { return "\(none) The model has \(pos > 0 ? "bought" : "sold")." }
            guard next != 0 else { return unseen.map { "\($0) No trend." } ?? "No trend and no signal." }
            return (unseen.map { "\($0) " } ?? "") + "The trend is \(next > 0 ? "up" : "down"). A \(next > 0 ? "buy" : "sell") needs a close \(next > 0 ? "below" : "above") \(m.limit.map(price) ?? "the limit")."
        }
    }
}

// MARK: Dagens skridt

/// Et skridt i øverste række. Bygger på `DayStep`, så velkomsten, menulinjen og terminalen har de samme skridt i den samme rækkefølge.
private struct TodayStep: Identifiable {
    let id, title, detail, full: String
    let sym: String?
    var alarm = false
    /// Kræver noget af dig, så det må aldrig gemmes bag "more"
    var must = false
    var screen: Screen?

    @MainActor static func all(_ m: AppModel, now: Date) -> [TodayStep] {
        guard m.dashboard != nil else { return [] }
        let days = DayStep.all(Todo.items(m, now: now)).map { s in
            TodayStep(id: s.id, title: s.title, detail: short(s, m), full: s.item.kind == .close ? "\(s.detail). \(s.item.detail)" : s.item.detail, sym: s.trade ? s.sym : nil, alarm: s.alarm, must: s.item.needsYou, screen: s.trade ? nil : s.item.screen)
        }
        // Med gamle tal gælder ingen af de andre skridt, før de er hentet igen
        return days.filter { $0.id == Todo.oldID } + days.filter { $0.id != Todo.oldID }
    }

    /// Lots pr. konto og stop for et signal, ellers skridtets egen forklaring
    @MainActor private static func short(_ s: DayStep, _ m: AppModel) -> String {
        // Hele forklaringen står i listen over alle skridt og på velkomsten
        if s.item.kind == .bare || s.item.reached { return s.detail.components(separatedBy: ". ").prefix(2).joined(separator: ". ") + (s.item.kind == .bare || s.item.reached ? "." : "") }
        guard case .signal = s.item.kind, let x = m.dashboard?.signals.value?.first(where: { $0.id == s.item.id }) else { return s.detail }
        let accounts = m.dashboard?.accounts.value ?? [], names = accounts.shortNames
        let all = accounts.compactMap { a in a.signals.value?.first { $0.sym == x.sym && $0.side == x.side }.map { "\(names[a.id] ?? a.name) \(OrderState(a, $0).word(lots: $0.lots))" } }
        return (all + ["stop \(Fmt.price(x.stop, digits: x.digits))"]).joined(separator: " | ")
    }
}

private extension DayStep {
    /// Skridtet handler om ét par: en handel, der skal lukkes eller mangler et stop, eller et signal
    var trade: Bool { if case .signal = item.kind { true } else { item.kind == .close || item.kind == .bare } }
}

/// Hvor skridtene står i øverste række. Ren funktion, så det kan prøves af, at en advarsel aldrig bliver gemt.
struct StepPlan: Equatable {
    struct Step { let title, detail: String; var alarm = false, must = false }
    struct Cell: Equatable, Identifiable { let index: Int; let width: CGFloat; let big: Bool; var id: Int { index } }
    /// `index` = -1 er pausen: rollover, eller at dagen lukker snart
    static let pause = -1
    private(set) var rows: [[Cell]] = [[]]
    /// Skridt, der kun står i listen
    private(set) var hidden = 0

    /// Det, der skal gøres, står der altid, om nødvendigt i en række mere. Kun signaler samles bag "more".
    init(_ steps: [Step], pause: Step?, other: Int, width: CGFloat, sheet: SheetSize) {
        let order = steps.indices.filter { steps[$0].alarm } + (pause == nil ? [] : [Self.pause]) + steps.indices.filter { !steps[$0].alarm }, more: CGFloat = 78
        func wide(_ i: Int, big: Bool) -> CGFloat {
            guard i >= 0 else { return min(250, width) }
            let s = steps[i], letter = QSFont.width("0", 1), title = CGFloat(s.title.count) * letter * (big ? sheet.head : sheet.value)
            // To linjer med plads til, at et langt ord flytter ned
            let one = CGFloat(s.detail.count) * letter * sheet.label, two = one > title && one > 150 ? one / 2 + 48 : one
            return min(width, (big ? 48 : 39) + sheet.pad * 2 + max(title, two) + 3)
        }
        // Den store titel, når den kan stå der med to linjer under og resten på samme række
        for big in sheet.top >= 66 ? [true, false] : [false] {
            let all = order.map { Cell(index: $0, width: wide($0, big: big && $0 == order.first), big: big && $0 == order.first) }
            if all.reduce(0, { $0 + $1.width }) + (other > 0 ? more : 0) <= width { rows = [all]; return }
        }
        // Her er der ikke plads til alt. Advarslerne og dagens lukninger får deres plads først, og signalerne det, der er tilbage.
        let must = order.filter { $0 < 0 || steps[$0].must }, rest = order.filter { $0 >= 0 && !steps[$0].must }
        var used: CGFloat = 0
        func put(_ i: Int) {
            let first = i == order.first && steps.indices.contains(i) && steps[i].alarm && sheet.top >= 66, w = wide(i, big: first)
            if used > 0, used + w > width { rows.append([]); used = 0 }
            rows[rows.count - 1].append(Cell(index: i, width: w, big: first)); used += w
        }
        must.forEach(put)
        for i in rest {
            let w = wide(i, big: false), last = i == rest.last && other == 0
            if hidden == 0, used + w + (last ? 0 : more) <= width { put(i) } else { hidden += 1 }
        }
        // Knappen skal også have plads
        if hidden + other > 0, used + more > width {
            if let i = rows[rows.count - 1].last?.index, i >= 0, !steps[i].must { rows[rows.count - 1].removeLast(); hidden += 1 } else { rows.append([]) }
        }
    }
}

private struct StepRow: View {
    let steps: [TodayStep]
    let sym: String
    let now: Date
    let plan: StepPlan
    let pick: (String) -> Void
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet
    @State private var all = false

    /// Det, der måske sker, og signaler, ingen bør tage, er ikke skridt, men de må ikke blive væk
    @MainActor static func other(_ m: AppModel, _ now: Date) -> [TodoItem] { m.dashboard == nil ? [] : Todo.items(m, now: now).filter { $0.kind == .soon || $0.kind == .skip } }
    @MainActor static func plan(_ steps: [TodayStep], _ m: AppModel, _ now: Date, width: CGFloat, sheet: SheetSize) -> StepPlan {
        StepPlan(steps.map { .init(title: $0.title, detail: $0.detail, alarm: $0.alarm, must: $0.must) }, pause: steps.isEmpty ? nil : pause(m, now).map { .init(title: $0.title, detail: $0.detail) }, other: other(m, now).count, width: width, sheet: sheet)
    }

    var body: some View {
        let other = Self.other(model, now), stop = Self.pause(model, now)
        Group {
            if steps.isEmpty {
                HStack(spacing: 0) {
                    if let stop { StepWords(title: stop.title, detail: stop.detail, big: false) }
                    calm
                    if !other.isEmpty { more(other.count) }
                    Spacer(minLength: 0)
                }
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(plan.rows.indices, id: \.self) { r in
                        if r > 0 { Hairline() }
                        HStack(spacing: 0) {
                            ForEach(plan.rows[r]) { c in
                                if c.index < 0 { if let stop { StepWords(title: stop.title, detail: stop.detail, big: false) } } else { tab(c, steps[c.index]) }
                            }
                            if r == plan.rows.count - 1, plan.hidden + other.count > 0 { more(plan.hidden + other.count) }
                            Spacer(minLength: 0)
                        }
                        .frame(maxHeight: .infinity)
                    }
                }
            }
        }
        .popover(isPresented: $all, arrowEdge: .bottom) { AllSteps(steps: steps, other: other, pick: pick) }
    }

    private func tab(_ c: StepPlan.Cell, _ s: TodayStep) -> some View {
        StepTab(number: c.index + 1, title: s.title, detail: s.detail, first: c.index == 0, chosen: s.sym == sym, alarm: s.alarm, tight: !c.big, width: c.width) {
            if let y = s.sym { pick(y) } else { all = true }
        }
        .help("\(s.title). \(s.full)")
    }

    private func more(_ n: Int) -> some View {
        Button { all = true } label: { Text("\(n) more").fixedSize() }.buttonStyle(QuietStyle()).padding(.horizontal, 8).accessibilityHint("Shows every step in full")
    }

    /// Intet at gøre, eller at tallene mangler
    @ViewBuilder private var calm: some View {
        if let v = Verdict.now(model, now: now) {
            StepWords(title: v.word, detail: v.sentence + (near.map { " Nearest: \($0)." } ?? ""), big: true)
        } else {
            StepWords(title: model.loading ? "Loading" : "Check", detail: model.loading ? "Loading numbers from the server" : model.notice ?? "No numbers have been loaded yet.", big: true)
            if !model.loading { Button("Try again") { Task { await model.refresh() } }.buttonStyle(EdgeStyle()).padding(.leading, 8) }
        }
    }

    /// Parret, der har kortest vej til den grænse, trenden tillader. Kender serveren ikke trenden, nævnes intet par.
    private var near: String? {
        guard let snap = model.desk.market.value ?? nil, let m = PairMark.nearest(snap), let pips = m.pips else { return nil }
        let side = m.next == 1 ? "buy" : "sell"
        return pips > 0 ? "\(m.pair.sym), \(Fmt.number(pips, digits: 0)) pips from its \(side) limit" : "\(m.pair.sym), past its \(side) limit before the daily close"
    }

    /// Rollover og den sidste time før close
    @MainActor static func pause(_ m: AppModel, _ now: Date) -> (title: String, detail: String)? {
        guard let s = m.dashboard?.session.value else { return nil }
        let end = s.activeRollover?.end.date ?? s.nextClose.date, left = end.timeIntervalSince(now)
        guard left > 0, s.activeRollover != nil || left <= RunwayPlan.lastHour else { return nil }
        return (s.activeRollover != nil ? "Rollover" : "Closes soon", s.adviceDk.map(ServerText.english) ?? "Do not trade from \(Fmt.clock(s.rolloverWindow.start.date)) to \(Fmt.clock(s.rolloverWindow.end.date)). Spreads are wide.")
    }
}

private struct StepWords: View {
    let title, detail: String
    let big: Bool
    @Environment(\.sheet) private var sheet
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(title).qsText(big && sheet.top >= 66 ? 22 : 16).foregroundStyle(QS.bone).lineLimit(1)
            Text(detail).qsLabel().foregroundStyle(QS.text).lineLimit(2).help(detail)
        }
        .padding(.horizontal, sheet.pad)
        .frame(maxWidth: big ? .infinity : 250, maxHeight: .infinity, alignment: .leading)
        .overlay(alignment: .trailing) { if !big { Hairline(vertical: true) } }
        .accessibilityElement(children: .combine)
    }
}

/// Alle skridt med hele teksten. Åbnes fra rækken, når noget ikke kan stå der.
private struct AllSteps: View {
    let steps: [TodayStep]
    let other: [TodoItem]
    let pick: (String) -> Void
    @Environment(AppModel.self) private var model
    @Environment(\.openScreen) private var open
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(steps.enumerated()), id: \.element.id) { i, s in
                HStack(alignment: .top, spacing: 12) {
                    StepCircle(number: i + 1, filled: i == 0)
                    words(s.title, s.full, s.alarm)
                    if let y = s.sym { act("Show") { pick(y) } } else if s.id == Todo.oldID { act("Load again") { Task { await model.refresh() } } } else if let to = s.screen, to != .overview, let open { act("Open \(to.title)") { open(to) } }
                }
                .padding(.vertical, 10)
                Hairline()
            }
            ForEach(other) { t in words(t.title, t.detail, false).padding(.vertical, 10); Hairline() }
        }
        .padding(.horizontal, 16).padding(.vertical, 6).frame(width: 460).background(QS.bg)
    }
    private func words(_ title: String, _ text: String, _ alarm: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).qsText(16).foregroundStyle(alarm ? QS.alarm : QS.bone)
            Text(text).qsText(13).foregroundStyle(QS.text)
        }
        .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
    }
    private func act(_ name: String, _ go: @escaping () -> Void) -> some View { Button(name) { dismiss(); go() }.buttonStyle(EdgeStyle()).fixedSize() }
}

// MARK: Højre spalte

/// De 20 par med faste numre, og under dem handler og ordrer. Handlerne får den plads, de skal bruge, og parrene ruller, hvis vinduet er lavt.
private struct PairColumn: View {
    let sym: String
    /// Parret i dagens første skridt. Kun det har det omvendte mærke.
    let first: String?
    let pick: (String) -> Void
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet

    var body: some View {
        let rows = PairRow.all(model), lists = TradeLists(d: model.dashboard, loading: model.loading, sym: sym, pick: pick)
        GeometryReader { g in
            let full = 27 + CGFloat(rows.count) * sheet.row, need = lists.height(sheet), low = min(need, max(g.size.height - full - 1, g.size.height * 0.4))
            VStack(spacing: 0) {
                ScrollViewReader { to in
                    ScrollView { table(rows) }
                        .scrollIndicators(.never).moreBelow(row: sheet.row, head: 27, "pairs")
                        .scrollDisabled(full + low <= g.size.height)
                        .onChange(of: sym) { to.scrollTo(sym) }
                        // Står parret uden for listen fra start, rulles der hen til det
                        .task { if g.size.height > 200, let i = rows.firstIndex(where: { $0.sym == sym }), 27 + CGFloat(i + 1) * sheet.row > g.size.height - low { to.scrollTo(sym, anchor: .center) } }
                }
                .frame(height: min(full, g.size.height - low - 1))
                Spacer(minLength: 0)
                Edge()
                ScrollView { lists }.scrollIndicators(.never).moreBelow(row: sheet.row, head: 54 + 36 * CGFloat(lists.gaps.count), "rows").scrollDisabled(need <= low).frame(height: low)
            }
        }
    }

    private func table(_ rows: [PairRow]) -> some View {
        let small = sheet.column < 380, gauge: CGFloat = small ? 36 : sheet.column < 400 ? 58 : 66, limit = (model.desk.market.value ?? nil)?.zIn ?? 1.5
        return PartsTable(columns: [PartsColumn("No.", 15, right: false), PartsColumn("Pair", small ? 41 : 43, right: false), PartsColumn("Close", small ? 47 : 50), PartsColumn("Day %", 34), PartsColumn("Trend", 34), PartsColumn(small ? "Limits" : "Buy, sell", gauge, right: false), PartsColumn("Status")],
                          rows: rows, chosen: sym, spoken: { $0.spoken(limit) }, pick: { pick($0.sym) }) { r, i in
            switch i {
            case 0: Text("\(r.number)").foregroundStyle(QS.dim)
            case 1: Text(r.sym).foregroundStyle(QS.bone)
            case 2: Text(r.close).foregroundStyle(r.z == nil ? QS.dim : QS.bone)
            case 3: Text(r.change.map { QS.minus(($0 > 0 ? "+" : "") + Fmt.number($0)) } ?? Fmt.missing).foregroundStyle(QS.sign(r.change))
            case 4: Text(r.today.map { QS.minus(($0 > 0 ? "+" : "") + Fmt.number($0)) } ?? Fmt.missing).foregroundStyle((r.mark?.trend ?? 0) == 0 ? QS.dim : QS.bone)
            case 5: PositionGauge(z: r.z, limit: limit, trend: r.side ?? r.mark?.next, width: gauge)
            default: if r.act, !r.alarm, r.sym == first { Act(r.status) } else if let m = r.model { HStack(spacing: 5) { Text(r.status); SideMark(m) }.foregroundStyle(QS.dim) } else { Text(r.status).foregroundStyle(r.alarm ? QS.alarm : r.act || r.held ? QS.bone : QS.dim) }
            }
        }
    }
}

/// Ét af de 20 par i listen, med det, der gælder for det nu. Bruges også på Market.
struct PairRow: Identifiable {
    let number: Int
    let sym, close: String
    /// Ændringen mellem de to seneste lukkekurser
    var change: Double?
    /// Afstanden til 10-dages snittet nu, i ATR
    var z: Double?
    /// De seneste lukkede dages afstande
    var path: [Double] = []
    /// Signalets retning. nil = intet signal.
    var side: Int?
    /// Parret mod sin grænse: trend, grænse og pips. nil uden kurser.
    var mark: PairMark?
    /// Modellens egen handel, når den ikke er din
    var model: Int?
    /// Trenden i dag, som vælger parrets gruppe. Status handler om næste lukning.
    var today: Double? { mark?.pair.regime }
    var status = Fmt.missing
    /// Skal lukkes, eller et signal, en konto kan tage
    var act = false, held = false, alarm = false
    var id: String { sym }

    @MainActor static func all(_ m: AppModel) -> [PairRow] {
        let snap = m.desk.market.value ?? nil, d = m.dashboard, limit = snap?.zIn ?? 1.5, accounts = d?.accounts.value ?? [], open = accounts.flatMap { $0.positions.value ?? [] }
        return Pairs.all.enumerated().map { i, pair in
            let p = snap?.pairs.first { $0.sym == pair.sym }, last = p?.c.last
            var r = PairRow(number: i + 1, sym: pair.sym, close: last.map { Fmt.price($0, digits: p?.digits ?? pair.digits) } ?? Fmt.missing)
            if let p, let last {
                r.change = p.c.count > 1 ? (last / p.c[p.c.count - 2] - 1) * 100 : nil
                r.z = p.z.last ?? nil
                r.path = p.z.suffix(20).compactMap { $0 }
                if let snap {
                    let m = PairMark(p, snap)
                    r.mark = m
                    // Dagen i gang tæller med, for grænsens pips måles fra den samme kurs
                    if let live = p.live?.z { r.z = live; r.path.append(live) }
                    if let pos = p.pos, pos != 0 { r.model = pos; r.status = "model" } else if let pips = m.pips { r.status = pips > 0 ? "\(Fmt.number(pips, digits: 0)) pips" : "past limit" } else if m.next == 0 { r.status = "no trend" } else {
                        // En ældre server sender ikke trenden. Så er det kun afstanden til den nærmeste grænse.
                        r.status = r.z.map { abs($0) >= limit ? "past limit" : "\(Fmt.number(limit - abs($0))) ATR" } ?? Fmt.missing
                    }
                }
            }
            let mine = open.filter { $0.sym == pair.sym }
            if let s = d?.signals.value?.first(where: { $0.sym == pair.sym }) {
                r.side = s.side
                r.model = nil
                r.act = accounts.contains { $0.canTake(s) }
                r.status = r.act ? Fmt.side(s.side) : "\(Fmt.side(s.side).lowercased()), wait"
            }
            if let t = mine.first(where: \.bare) ?? mine.first(where: { $0.step != "hold" }) ?? mine.first {
                r.held = true
                r.model = nil
                r.alarm = t.bare
                r.act = r.alarm || t.step != "hold"
                r.status = r.alarm ? "no stop" : t.step == "stop" ? "Check stop" : r.act ? "Close" : t.side >= 0 ? "bought" : "sold"
            }
            return r
        }
    }

    @MainActor func spoken(_ limit: Double) -> String {
        "\(number), \(sym), close \(close), \(ChangeBadge.text(change)), " + (today.map { "trend today \(QS.minus(Fmt.number($0))), \(mark?.trend == 1 ? "up" : mark?.trend == -1 ? "down" : "no trend"), " } ?? "") + (z.map { "\(Fmt.number(abs($0))) ATR \($0 < 0 ? "below" : "above") the 10-day average, the limit is \(Fmt.number(limit))" } ?? "no candles") + ", \(status)"
    }
}

/// Hvad der gælder for et signal på én konto
struct OrderState {
    let text: String
    let ready: Bool
    init(_ a: DashboardAccount, _ s: AccountSignal) {
        (text, ready) = s.taken ? ("taken", false) : a.waits(s).map { ($0, false) } ?? ("ready", true)
    }
    func word(lots: Double) -> String { ready ? Fmt.lots(lots) : text }
}

private extension [DashboardAccount] {
    /// "TEST 10K" bliver til "10K", hvis kontiene stadig kan kendes fra hinanden
    var shortNames: [String: String] {
        let words = map { String($0.name.split(separator: " ").last ?? "") }, clear = Set(words).count == count
        return Dictionary(zip(map(\.id), clear ? words : map(\.name)), uniquingKeysWith: { a, _ in a })
    }
}

/// Åbne handler og ordrer fra signaler på alle konti
private struct TradeLists: View {
    let d: Dashboard?
    let loading: Bool
    let sym: String
    let pick: (String) -> Void
    @Environment(\.sheet) private var sheet

    private struct Row: Identifiable {
        let id, sym, account: String
        let side: Int
        let lots, stop, risk, end: String
        var dim = false, bare = false
        var loss: Double?
    }

    /// Hele navnet, når det kan stå der, ellers det sidste ord
    private var names: [String: String] {
        let all = d?.accounts.value ?? [], room = Int((sheet.column < 380 ? 38 : sheet.column - 346) / QSFont.width("0", sheet.data))
        return all.contains { $0.name.count > room } ? all.shortNames : [:]
    }
    private var open: [Row] {
        let name = names
        // Det, der er galt, står først, så det ikke kan rulle ud af listen
        func order(_ a: DashboardAccount, _ p: PositionItem) -> Int { p.bare ? 0 : a.limitReached ? 1 : p.step != "hold" ? 2 : 3 }
        let all = (d?.accounts.value ?? []).flatMap { a in (a.positions.value ?? []).map { (order: order(a, $0), a: a, p: $0) } }
        return (0...3).flatMap { n in all.filter { $0.order == n } }.map { _, a, p in
            Row(id: "\(a.id)-\(p.id)", sym: p.sym, account: name[a.id] ?? a.name, side: p.side, lots: Fmt.lots(p.lots), stop: p.bare ? "none" : Fmt.price(p.stopPx, digits: Pairs.digits(p.sym)), risk: p.bare ? Fmt.missing : Fmt.usd(p.riskUsd, digits: 0),
                end: p.pnlUsd.map { QS.minus(Fmt.money($0, plus: true)) } ?? "no price", bare: p.bare, loss: p.pnlUsd)
        }
    }
    private var orders: [Row] {
        let name = names
        return (d?.signals.value ?? []).flatMap { s -> [Row] in
            let stop = Fmt.price(s.stop, digits: s.digits)
            let mine = (d?.accounts.value ?? []).compactMap { a in a.signals.value?.first { $0.sym == s.sym && $0.side == s.side }.map { x -> Row in
                let state = OrderState(a, x)
                return Row(id: "\(a.id)-\(s.id)", sym: s.sym, account: name[a.id] ?? a.name, side: s.side, lots: x.sizingOk ? Fmt.lots(x.lots) : Fmt.missing, stop: stop, risk: x.sizingOk ? Fmt.usd(x.riskUsd, digits: 0) : Fmt.missing, end: state.text, dim: !state.ready)
            } }
            // Serveren har ikke regnet signalet ud for nogen konto endnu
            return mine.isEmpty ? [Row(id: s.id, sym: s.sym, account: "", side: s.side, lots: Fmt.missing, stop: stop, risk: Fmt.missing, end: "not sized", dim: true)] : mine
        }
    }
    /// Det, serveren ikke kunne svare på
    var gaps: [String] {
        guard let d else { return [] }
        return (d.accounts.isError ? ["Accounts: \(d.accounts.text ?? "no answer")"] : []) + (d.accounts.value ?? []).filter { $0.positions.isError }.map { "Trades on \($0.name): \($0.positions.text ?? "no answer")" }
            + (d.signals.isError ? ["Signals: \(d.signals.text ?? "no answer")"] : [])
            + (d.accounts.value ?? []).filter { $0.signals.isError && d.signals.value?.isEmpty == false }.map { "Lots on \($0.name): \($0.signals.text ?? "no answer")" }
    }

    func height(_ s: SheetSize) -> CGFloat { 54 + CGFloat(max(1, open.count) + max(1, orders.count)) * s.row + CGFloat(gaps.count) * 36 }

    var body: some View {
        let open = open, orders = orders
        VStack(alignment: .leading, spacing: 0) {
            ForEach(gaps, id: \.self) { g in Text(g).qsText(12, .semibold).foregroundStyle(QS.bone).lineLimit(2).help(g).padding(.horizontal, sheet.pad).frame(height: 35, alignment: .leading); Hairline() }
            table("Open trades", "Result", open, risk: sheet.column >= 380 || open.allSatisfy { $0.account.count < 6 })
            if open.isEmpty { none(d == nil ? (loading ? "Loading" : "Not known") : gaps.isEmpty ? "None" : d?.accounts.isError == true ? "Not known" : "No other trades known") }
            table("Signal orders", "", orders, risk: sheet.column >= 380)
            if orders.isEmpty { none(d == nil ? (loading ? "Loading" : "Not known") : d?.signals.isError == true ? "Not known" : "No new signals") }
        }
    }
    private func none(_ s: String) -> some View { Text(s).qsText(13).foregroundStyle(QS.dim).padding(.horizontal, sheet.pad).frame(height: sheet.row, alignment: .leading) }

    /// Uden plads til risikoen giver den plads til, hvorfor en ordre skal vente. Den står på Market og i det, der læses op.
    private func table(_ name: String, _ end: String, _ rows: [Row], risk: Bool) -> some View {
        let small = sheet.column < 380
        return PartsTable(columns: [PartsColumn(name, small ? 58 : 66, right: false), PartsColumn("", right: false), PartsColumn("Lots", 34), PartsColumn("Stop", 54)] + (risk ? [PartsColumn("Risk", 44)] : []) + [PartsColumn(end, small && risk ? 62 : 80)], rows: rows, chosen: nil,
                          spoken: { "\(Fmt.side($0.side)) \($0.sym) \($0.account), \($0.lots) lots, stop \($0.stop), risk \($0.bare ? "not known" : $0.risk), \($0.end)" }, pick: { pick($0.sym) }) { r, i in
            Group {
                switch i == 4 && !risk ? 5 : i {
                case 0: HStack(spacing: 7) { SideMark(r.side); Text(r.sym) }.foregroundStyle(r.dim ? QS.dim : r.sym == sym ? QS.bone : QS.text)
                case 1: Text(r.account)
                case 2: Text(r.lots)
                case 3: Text(r.stop).foregroundStyle(r.bare ? QS.alarm : r.dim ? QS.dim : QS.text)
                case 4: Text(r.risk)
                default: Text(r.end).foregroundStyle(r.dim ? QS.dim : r.loss.map { QS.sign($0) } ?? QS.bone)
                }
            }
            .foregroundStyle(r.dim ? QS.dim : QS.text)
        }
    }
}

// MARK: iPhone og iPad

private struct PhoneOverview: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                // Uret afgør, om tallene er for gamle til at bruge
                TimelineView(.periodic(from: .now, by: 15)) { t in
                    let old = model.lastUpdated.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true
                    VStack(alignment: .leading, spacing: 0) {
                        if let v = Verdict.now(model, now: t.date) { VerdictView(verdict: v, width: size.width) }
                        Deck {
                            if let a = model.selectedAccount { KPIStrip(AccountNumbers.strip(a)) }
                            // Handlerne før forbindelserne på en telefon. På en bred skærm står forbindelserne ved siden af.
                            if size.width >= 960 {
                                HStack(alignment: .top, spacing: 12) {
                                    VStack(spacing: 12) { figure(d, old, max(320, min(440, size.height - 330))); trades(d) }
                                    VStack(spacing: 12) { session(d); links(t.date) }.frame(width: 320)
                                }
                            } else {
                                figure(d, old, size.width < 620 ? 310 : 360)
                                trades(d)
                                session(d)
                                Columns { links(t.date) }
                            }
                        }
                    }
                }
            } else {
                NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.overview.title)
    }

    private func figure(_ d: Dashboard, _ old: Bool, _ height: CGFloat) -> some View {
        TradeChartPanel(dashboard: d, old: old, height: height)
    }
    private func trades(_ d: Dashboard) -> some View {
        Panel("Trades and signals", padded: false) { Trades(d: d, account: model.selectedAccount) }
    }
    private func session(_ d: Dashboard) -> some View {
        Panel("Session") {
            if let s = d.session.value { RunwayLights(session: s) } else { Missing("Next close", d.session) }
        }
    }
    @ViewBuilder private func links(_ now: Date) -> some View {
        // MT5-status er kun for ejeren
        if model.isOwner { Mt5Panel(now: now) }
        DataLinkPanel(now: now)
    }
}

/// Kontoens vigtigste tal. Alle er serverens; det, den ikke kunne levere, vises som en streg.
enum AccountNumbers {
    static func strip(_ a: DashboardAccount) -> [KPI] {
        let b = a.buffer.value, l = a.limits.value
        func room(_ x: Double?, of limit: Double?) -> Tone { x.map { $0 <= 0 ? .alarm : limit.map { l in x! < l * 0.25 } == true ? .warn : .plain } ?? .quiet }
        return [
            KPI("Balance", QS.money(b?.balanceUsd), b.map { "Size \(QS.money($0.acctSize))" }, tone: b == nil ? .quiet : .plain),
            KPI("Open P/L", QS.money(b?.floatingUsd, plus: true), b.map { "\($0.slotsUsed) of \($0.maxOpen) trades" }, tone: .sign(b?.floatingUsd)),
            KPI("Room today", QS.money(l?.dailyLossRoomUsd), l.map { "Limit \(QS.money($0.dailyLossLimitUsd))" }, tone: room(l?.dailyLossRoomUsd, of: l?.dailyLossLimitUsd)),
            KPI("Room to floor", QS.money(l?.maxLossRoomUsd), l.map { "Floor \(QS.money($0.maxLossFloorUsd))" }, tone: room(l?.maxLossRoomUsd, of: nil)),
            KPI("Open risk", (a.positions.value ?? []).contains(where: \.bare) ? "Not known" : QS.money(b?.openRiskUsd), b.map { "Next \(QS.money($0.riskPerNewTradeUsd))" }, tone: b == nil ? .quiet : .plain),
        ] + (b?.needToTargetUsd.map { [KPI("To target", $0 <= 0 ? "Reached" : QS.money($0), a.phase)] } ?? [KPI("Phase", a.phase, a.accType)])
    }
}

private struct Trades: View {
    let d: Dashboard
    let account: DashboardAccount?
    @Environment(\.openScreen) private var open

    private enum Item: Identifiable {
        case signal(SignalToday, DashboardAccount?, other: Bool), position(PositionItem, account: String?)
        var id: String {
            switch self {
            case .signal(let s, _, _): "signal-\(s.id)"
            case .position(let p, let a): "position-\(a ?? "")-\(p.id)"
            }
        }
    }

    /// Signaler der kan tages på en konto, og alle åbne handler. Det, der kræver noget, står først, ellers den valgte kontos.
    private var items: [Item] {
        let others = (d.accounts.value ?? []).filter { $0.id != account?.id }
        let signals = (d.signals.value ?? []).ranked(for: account).compactMap { s -> Item? in
            if account?.canTake(s) == true { return .signal(s, account, other: false) }
            return others.first { $0.canTake(s) }.map { .signal(s, $0, other: true) }
        }
        let mine = (account?.positions.value ?? []).map { ($0, String?.none) }, rest = others.flatMap { a in (a.positions.value ?? []).map { ($0, Optional(a.name)) } }
        let trades = mine + rest
        return trades.filter { $0.0.bare || $0.0.step != "hold" }.map { .position($0.0, account: $0.1) } + signals + trades.filter { !$0.0.bare && $0.0.step == "hold" }.map { .position($0.0, account: $0.1) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { k, i in
                if k > 0 { Hairline() }
                Group { switch i {
                case .signal(let s, let a, let other):
                    let row = SignalRow(signal: s, account: a, named: other)
                    if let open {
                        Button { open(.signals) } label: { row }.buttonStyle(PressStyle()).accessibilityHint("Opens Signals")
                    } else { row }
                case .position(let p, let name): PositionRow(position: p, account: name)
                } }
                .padding(14)
            }
            if let a = account, a.positions.isError { Missing("Open trades", a.positions).padding(14) }
            else if items.isEmpty { Text("No open trades and no signals to take.").qsText(14).foregroundStyle(QS.dim).padding(14) }
        }
    }
}
