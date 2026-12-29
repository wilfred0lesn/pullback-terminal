// Signaler fra sidste close, med serverens lots og risiko. I Mac-vinduet er det markedet: afstanden til et signal for alle par efter trend, det valgte pars samspil, valutaernes styrke, ordrerne pr. konto og det valgte par.
import SwiftUI

struct SignalsScreen: View {
    @Environment(\.framed) private var framed
    var body: some View { if framed { MarketSheet() } else { PhoneSignals() } }

    /// Det, der gør signalerne usikre: gamle tal, manglende close eller en fejlet opdatering
    @MainActor static func verdict(_ m: AppModel, _ d: Dashboard, now: Date) -> Verdict {
        let todo = Todo.items(m, now: now)
        let doubts = todo.filter { $0.kind == .unknown && $0.screen == nil && $0.id != "accounts" && $0.id != "signals" }
        let stop = todo.first { $0.reached && $0.id == Todo.limitID(m.selectedAccount) }
        return verdict(d.signals, account: m.selectedAccount, stop: stop, doubts: doubts)
    }

    /// Take, Skip eller None. Stop når en tabsgrænse er nået. Check når serveren ikke har et svar, eller tallene er gamle.
    static func verdict(_ section: Section<[SignalToday]>, account: DashboardAccount?, stop: TodoItem?, doubts: [TodoItem]) -> Verdict {
        if let i = doubts.first(where: { $0.id == Todo.oldID }) ?? (section.value?.isEmpty == false || section.isError ? nil : doubts.first) {
            return Verdict(word: "Check", sentence: "\(i.title). \(i.detail)", urgent: true)
        }
        // Er grænsen nået, må intet signal stå som noget, der kan tages
        if let stop { return Verdict(word: "Stop", sentence: "\(stop.title). \(stop.detail)", urgent: true, more: doubts) }
        var v = verdict(section, account: account)
        v.more = doubts
        return v
    }

    private static func verdict(_ section: Section<[SignalToday]>, account: DashboardAccount?) -> Verdict {
        if section.isError { return Verdict(word: "Check", sentence: "Signals are unavailable. \(section.text ?? "")", urgent: true) }
        let all = section.value ?? []
        // Serveren siger selv, hvorfor der ingen er. En tom liste uden besked er bare "ingen".
        if all.isEmpty { return Verdict(word: "None", sentence: section.text.map { $0.hasSuffix(".") ? $0 : "\($0)." } ?? "There are no new signals.") }
        let mine = all.compactMap { s in account?.signals.value?.first { $0.sym == s.sym && $0.side == s.side } }
        let name = account?.name ?? "this account", many = all.count > 1
        guard mine.count == all.count else {
            return Verdict(word: "Check", sentence: "The server has not sized \(many ? "all the signals" : "the signal") for \(name).", urgent: true)
        }
        let take = all.filter { account?.canTake($0) ?? false }.count, taken = mine.filter(\.taken).count, skip = mine.count - take - taken
        let done = taken == 0 ? "" : taken == 1 ? " One is already taken." : " \(taken) are already taken."
        if take > 0 {
            let more = skip == 0 ? "" : skip == 1 ? " Skip the other one." : " Skip the other \(skip)."
            return Verdict(word: "Take", sentence: (take == 1 ? "One signal to take for \(name)." : "\(take) signals to take for \(name).") + (taken == 0 ? more : skip == 0 ? "" : " Skip \(skip).") + done)
        }
        if skip > 0 { return Verdict(word: "Skip", sentence: (skip == 1 ? "The new signal does not fit \(name)." : "None of the \(skip) new signals fit \(name).") + done) }
        return Verdict(word: "None", sentence: many ? "You have already taken all the signals." : "You have already taken the signal.")
    }
}

// MARK: iPhone og iPad

private struct PhoneSignals: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                TimelineView(.periodic(from: .now, by: 15)) { t in
                    VerdictView(verdict: SignalsScreen.verdict(model, d, now: t.date), width: size.width)
                }
                Deck {
                    KPIStrip(Self.strip(d, model.selectedAccount))
                    if let all = d.signals.value, !all.isEmpty {
                        ForEach(all.ranked(for: model.selectedAccount)) { s in
                            Panel("Signal", meta: s.timeStopDay.map { "Out by \(Fmt.day($0))" }) { SignalRow(signal: s, account: model.selectedAccount, large: true) }
                        }
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        CheckedLine()
                        if d.signals.value?.isEmpty == false { Note("Prices are from the last close. Check them in MT5 before you trade.") }
                    }
                    .padding(.top, 4)
                }
            } else {
                NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.signals.title)
    }

    private static func strip(_ d: Dashboard, _ a: DashboardAccount?) -> [KPI] {
        let all = d.signals.value, b = a?.buffer.value, take = all.map { $0.filter { a?.canTake($0) ?? false }.count }
        return [
            KPI("New signals", all.map { "\($0.count)" } ?? (d.signals.isError ? Fmt.missing : "0"), d.freshness.value.map { "Close \(Fmt.day($0.lastClosed))" }),
            KPI("To take", take.map(String.init) ?? (d.signals.isError ? Fmt.missing : "0"), a?.name),
            KPI("Risk per trade", QS.money(b?.riskPerNewTradeUsd), b.map { Fmt.pct($0.riskPerNewTradeUsd / max(1, $0.acctSize) * 100, digits: 2) }, tone: b == nil ? .quiet : .plain),
            KPI("Trades open", b.map { "\($0.slotsUsed) of \($0.maxOpen)" } ?? Fmt.missing, b.map { "Risk \(QS.money($0.openRiskUsd))" }, tone: b == nil ? .quiet : .plain),
        ]
    }
}

// MARK: Markedet som ark

private struct MarketSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(Chosen.self) private var chosen: Chosen?
    @Environment(\.sheet) private var sheet
    /// Det nederste bånd: samspillet, eller ordrerne og modellens handler
    @State private var orders = false

    var body: some View {
        let snap = model.desk.market.value ?? nil, sym = chosen?.sym(model.dashboard, account: model.selectedAccount) ?? "EURUSD"
        GeometryReader { g in
            let low = max(sheet.title + (sheet.column < 380 ? 152 : 200), g.size.height * 0.38), wide = g.size.width - sheet.column
            VStack(spacing: 0) {
                head(snap).frame(height: sheet.top).background { WindowDrag() }
                Edge()
                board(snap, sym).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).clipped()
                Edge()
                HStack(spacing: 0) {
                    VStack(spacing: 0) {
                        choice(sym).frame(height: 27)
                        Hairline()
                        HStack(spacing: 0) {
                            if orders {
                                OrdersArea(sym: sym, pick: pick).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                                if wide > 860, let snap {
                                    Edge(vertical: true)
                                    RecordDrawing(sym: sym, trades: snap.trades.filter { snap.name($0) == sym }).frame(width: min(420, wide * 0.31))
                                }
                            } else {
                                TogetherArea(sym: sym, corr: snap?.corr, pick: pick).frame(width: max(280, wide * 0.36))
                                Edge(vertical: true)
                                StrengthDrawing(sym: sym, rows: snap?.strength ?? []).frame(maxWidth: .infinity, maxHeight: .infinity)
                            }
                        }
                        .frame(maxHeight: .infinity, alignment: .topLeading).clipped()
                        Edge()
                        Color.clear.frame(height: sheet.command)
                    }
                    Edge(vertical: true)
                    VStack(spacing: 0) {
                        PairFacts(sym: sym, snap: snap).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).clipped()
                        Edge()
                        Color.clear.frame(height: sheet.title)
                    }
                    .frame(width: sheet.column)
                }
                .frame(height: low)
            }
        }
        .background(QS.bg)
        .environment(\.inSheet, true)
        .preference(key: SheetKindKey.self, value: .drawing)
        .keepsCandles(model)
    }

    private func pick(_ sym: String) { chosen?.picked = sym }

    /// Overskriften, og til højre, hvad dagens signaler betyder for den valgte konto
    private func head(_ snap: ModelSnapshot?) -> some View {
        HStack(spacing: 20) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Distance to a signal").qsText(22).foregroundStyle(QS.bone).lineLimit(1).fixedSize().accessibilityAddTraits(.isHeader)
                let said = said(snap)
                Text(said).qsLabel().foregroundStyle(QS.text).lineLimit(1).help(said)
            }
            .layoutPriority(1)
            Spacer(minLength: 0)
            if let d = model.dashboard {
                TimelineView(.periodic(from: .now, by: 15)) { t in
                    let v = SignalsScreen.verdict(model, d, now: t.date)
                    Button { orders = true } label: {
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(v.word == "None" ? "No signals" : v.word).qsText(16).foregroundStyle(v.color)
                            Text(v.sentence.components(separatedBy: " The account is at ")[0]).qsLabel().foregroundStyle(QS.text).lineLimit(2).multilineTextAlignment(.trailing)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(PressStyle()).help(v.sentence).accessibilityHint("Shows today's signal orders")
                }
                // Hvad der gælder i dag, går forud for forklaringen til venstre
                .frame(maxWidth: sheet.column < 380 ? 290 : 380, alignment: .trailing).layoutPriority(2)
            }
        }
        .padding(.leading, max(sheet.pad, sheet.lights)).padding(.trailing, sheet.pad)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
    private func said(_ snap: ModelSnapshot?) -> String {
        guard let snap else { return "All pairs measured against their signal limit" }
        let days = snap.pairs.first?.d.suffix(20) ?? [], span = days.first.map { "\(Draw.day($0)) to \(Draw.day(snap.lastClosed))" } ?? Draw.day(snap.lastClosed)
        return (snap.regimeThr == nil ? "The server did not send the trend, which a signal also needs. " : sheet.column < 380 ? "" : "Nearest first in each group. ") + "The path is \(span), in ATR from the 10-day average."
    }

    private func choice(_ sym: String) -> some View {
        let n = model.dashboard?.signals.value?.count ?? 0
        return HStack(spacing: 0) {
            Button { orders = false } label: { Text("Together and strength").qsText(12).fixedSize().padding(.horizontal, sheet.pad).frame(maxHeight: .infinity) }
                .buttonStyle(ChoiceStyle(on: !orders)).accessibilityAddTraits(orders ? [] : .isSelected)
            Button { orders = true } label: { Text(n == 0 ? "Signal orders" : n == 1 ? "Signal orders, 1 signal" : "Signal orders, \(n) signals").qsText(12).fixedSize().padding(.horizontal, sheet.pad).frame(maxHeight: .infinity) }
                .buttonStyle(ChoiceStyle(on: orders)).accessibilityAddTraits(orders ? .isSelected : [])
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder private func board(_ snap: ModelSnapshot?, _ sym: String) -> some View {
        let desk = model.desk.market
        if let snap {
            let rows = PairRow.all(model), gone = rows.filter { $0.z == nil }.map(\.sym)
            VStack(alignment: .leading, spacing: 0) {
                if let p = desk.problem { Trouble(text: "\(p) These closes are from \(Fmt.stamp(desk.fetchedAt)).", busy: desk.loading) { reload() }.padding(.horizontal, sheet.pad).padding(.top, 6) }
                MarketBoardDrawing(rows: rows.filter { $0.z != nil }, limit: snap.zIn, sym: sym, pick: pick)
                if !gone.isEmpty { Text("No candles for \(gone.joined(separator: ", ")).").qsLabel().foregroundStyle(QS.text).lineLimit(1).help(gone.joined(separator: ", ")).padding(.horizontal, sheet.pad).padding(.bottom, 6) }
            }
        } else {
            VStack(alignment: .leading, spacing: 10) {
                if let p = desk.problem {
                    Text("The closes could not be loaded. \(p)").qsText(16).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
                    Button(desk.loading ? "Trying" : "Try again") { reload() }.buttonStyle(EdgeStyle()).disabled(desk.loading)
                } else if desk.fetchedAt == nil {
                    HStack(spacing: 10) { ProgressView().controlSize(.small); Text("Loading closes").qsText(16).foregroundStyle(QS.text) }
                } else { Text("The server has not built its first snapshot yet.").qsText(16).foregroundStyle(QS.text) }
            }
            .padding(sheet.pad)
        }
    }
    private func reload() { Task { await model.loadCandles() } }
}

/// Alle par side om side på samme skala, delt efter trenden i dag. Banen er de seneste 20 lukkede dage, prikken er kursen nu, og målet er pips til den grænse, trenden tillader.
private struct MarketBoardDrawing: View {
    let rows: [PairRow]
    let limit: Double?
    let sym: String
    let pick: (String) -> Void
    @Environment(\.sheet) private var sheet

    private static let top = 3.15

    private struct Group { let title, short: String; let rows: [PairRow] }
    private struct Spot { let row: PairRow; let x, w: CGFloat }

    /// Tættest på et signal først i hver gruppe. En ældre server sender ikke trenden, og så er der kun én gruppe.
    private var groups: [Group] {
        let at = limit.map { Fmt.number($0, digits: 1) }
        func near(_ r: PairRow) -> Double { r.act || r.side != nil ? 0 : r.mark?.nearness ?? 99 }
        func group(_ trend: Int?, _ title: String, _ short: String) -> Group { Group(title: title, short: short, rows: rows.filter { $0.mark?.trend == trend }.sorted { (near($0), $0.number) < (near($1), $1.number) }) }
        return [group(-1, "Trend down" + (at.map { ": sell only above +\($0)" } ?? ""), "Trend down"), group(0, "No trend today", "No trend"),
                group(1, "Trend up" + (at.map { ": buy only below −\($0)" } ?? ""), "Trend up"), group(nil, "Trend not known", "Not known")].filter { !$0.rows.isEmpty }
    }

    var body: some View {
        GeometryReader { g in
            let groups = groups, plan = spots(groups, g.size.width)
            ZStack(alignment: .topLeading) {
                Canvas { c, s in draw(Pen(c: c, sheet: sheet), s, groups, plan) }.accessibilityHidden(true)
                ForEach(plan, id: \.row.sym) { p in
                    Button { pick(p.row.sym) } label: { Color.clear.contentShape(.rect) }
                        .buttonStyle(ColumnStyle(chosen: p.row.sym == sym))
                        .frame(width: p.w, height: max(0, g.size.height - 30)).offset(x: p.x, y: 26)
                        .help(p.row.spoken(limit ?? 1.5))
                        .accessibilityLabel(p.row.spoken(limit ?? 1.5))
                        .accessibilityAddTraits(p.row.sym == sym ? .isSelected : [])
                }
            }
        }
    }

    private struct ColumnStyle: ButtonStyle {
        let chosen: Bool
        func makeBody(configuration: Configuration) -> some View { Hovering { over in
            configuration.label.overlay { Rectangle().strokeBorder(chosen ? QS.bone : over ? QS.edge : .clear) }.contentShape(.rect)
        } }
    }

    private func spots(_ groups: [Group], _ width: CGFloat) -> [Spot] {
        let left: CGFloat = 46, gap: CGFloat = 10, n = CGFloat(max(1, rows.count)), w = (width - left - sheet.pad - gap * CGFloat(max(0, groups.count - 1))) / n
        var x = left, out: [Spot] = []
        for g in groups { for r in g.rows { out.append(Spot(row: r, x: x, w: w)); x += w }; x += gap }
        return out
    }

    private func draw(_ pen: Pen, _ s: CGSize, _ groups: [Group], _ plan: [Spot]) {
        guard let first = plan.first, let last = plan.last else { return }
        let y0: CGFloat = 32, y1 = s.height - (plan.contains { said($0, pen).count > 1 } ? 62 : 48), end = last.x + last.w
        guard y1 - y0 > 60 else { return }
        func y(_ z: Double) -> CGFloat { y0 + CGFloat((Self.top - Draw.clamp(z, -Self.top, Self.top)) / (2 * Self.top)) * (y1 - y0) }
        // Skalaen
        for v in [-3.0, -2, -1, 1, 2, 3] {
            pen.h(y(v), first.x, end, Pen.grid)
            // Tallet viger, når grænsens tal står lige ved siden af
            if limit.map({ abs(y($0) - y(abs(v))) > sheet.label * 1.2 }) ?? true { pen.text((v > 0 ? "+" : "") + Fmt.number(v, digits: 0), first.x - 6, y(v), QS.dim, .right) }
        }
        pen.h(y(0), first.x, end, QS.dim, dash: QS.centre)
        pen.text("avg", first.x - 6, y(0), QS.text, .right)
        if let limit { for v in [limit, -limit] { pen.h(y(v), first.x, end, QS.edge); pen.text((v > 0 ? "+" : "") + Fmt.number(v, digits: 1), first.x - 6, y(v), QS.bone, .right) } }
        // Grupperne
        var i = 0
        for g in groups {
            let a = plan[i], b = plan[i + g.rows.count - 1], w = b.x + b.w - a.x
            // Er gruppen for smal til en målestreng med navn, står navnet alene
            if let name = [g.title, g.short].first(where: { pen.width($0) + 36 < w }) { pen.dimH(14, a.x, b.x + b.w, name, QS.text) } else if pen.width(g.short) + 8 < w {
                pen.text(g.short, a.x + w / 2, 14, QS.text, .middle, italic: true)
            } else { pen.dimH(14, a.x, b.x + b.w, "", QS.text) }
            pen.v(a.x, 8, y1, QS.rule); pen.v(b.x + b.w, 8, y1, QS.rule)
            i += g.rows.count
        }
        for p in plan { column(pen, p, y, y1) }
    }

    /// Hvad der skal gøres, eller hvem der har handlen. Kan det ikke stå på én linje, deles det i to, så et forbehold som "wait" aldrig falder ud.
    private func said(_ p: Spot, _ pen: Pen) -> [String] {
        guard p.row.act || p.row.held || p.row.side != nil else { return [] }
        return pen.width(p.row.status) + 8 <= p.w ? [p.row.status] : p.row.status.replacingOccurrences(of: ",", with: "").split(separator: " ").map(String.init)
    }

    private func column(_ pen: Pen, _ p: Spot, _ y: (Double) -> CGFloat, _ y1: CGFloat) {
        guard let z = p.row.z else { return }
        let on = p.row.sym == sym, m = p.x + p.w / 2, a = p.x + 5, tip = p.x + p.w * 0.52, x2 = p.x + p.w - 4, side = p.row.side ?? p.row.mark?.next ?? 0
        if let limit, side != 0 {
            // Feltet bag grænsen på den side, trenden tillader
            let edge = y(side < 0 ? limit : -limit), far = y(side < 0 ? Self.top : -Self.top)
            pen.box(CGRect(x: p.x + 2, y: min(edge, far), width: p.w - 4, height: abs(far - edge)), nil, fill: on ? Color(hex: 0x2E2E2E) : QS.raised)
            pen.h(edge, p.x + 2, p.x + p.w - 2, QS.bone, 2)
        }
        let n = p.row.path.count
        if n > 1 { pen.poly(p.row.path.enumerated().map { CGPoint(x: a + (tip - a) * CGFloat($0.offset) / CGFloat(n - 1), y: y($0.element)) }, on ? QS.bone : QS.dim, on ? 1.5 : 1) }
        let at = CGPoint(x: tip, y: y(z)), measured = p.row.side == nil && !p.row.held && p.row.mark?.pips != nil
        pen.dot(at, p.row.act ? 5.5 : 4, measured || p.row.act || p.row.held ? QS.bone : QS.text, hollow: !(measured || p.row.act))
        if let limit, measured, let pips = p.row.mark?.pips, pips > 0 {
            let label = Fmt.number(pips, digits: 0), x = min(p.x + p.w * 0.79, x2 - pen.width(label) / 2), edge = y(side < 0 ? limit : -limit)
            pen.h(at.y, tip + 6, x + 4, QS.dim)
            pen.dimV(x, at.y, edge, p.w > 52 ? [label, "pips"] : [label], on ? QS.bone : QS.text, size: sheet.label, below: side > 0 ? edge < at.y : at.y > edge)
        }
        // Navnet, og enten hvad der skal gøres, hvem der har en handel, eller kursen
        pen.text(p.row.sym, m, y1 + 14, on || p.row.act || p.row.held ? QS.bone : QS.text, .middle, medium: on)
        let words = said(p, pen)
        if !words.isEmpty {
            let w = (words.map { pen.width($0) }.max() ?? 0) + 8
            if p.row.act { pen.box(CGRect(x: m - w / 2, y: y1 + 23, width: w, height: 17 + CGFloat(words.count - 1) * 14), nil, fill: p.row.alarm ? QS.alarm : QS.bone) }
            for (i, s) in words.enumerated() { pen.text(s, m, y1 + 32 + CGFloat(i) * 14, p.row.act ? QS.bg : QS.text, .middle, medium: p.row.act) }
        } else if let own = p.row.model {
            let w = pen.width("model") + 14
            if w <= p.w { pen.text("model", m - w / 2, y1 + 32, QS.dim); pen.triangle(CGPoint(x: m + w / 2 - 4, y: y1 + 32), up: own > 0, QS.dim, size: 8) } else { pen.triangle(CGPoint(x: m, y: y1 + 32), up: own > 0, QS.dim, size: 8) }
        } else if pen.width("0.00000") + 4 <= p.w { pen.text(p.row.close, m, y1 + 32, QS.dim, .middle) }
    }
}

/// Det valgte par mod de andre over 60 dage. Fyldt bjælke følger, hul bjælke går modsat.
private struct TogetherArea: View {
    let sym: String
    let corr: ModelSnapshot.Correlation?
    let pick: (String) -> Void
    @Environment(\.sheet) private var sheet

    private struct Link: Identifiable { let sym: String; let v: Double; var id: String { sym } }
    private var links: (with: [Link], against: [Link], top: Double) {
        guard let corr, let i = corr.syms.firstIndex(of: sym) else { return ([], [], 1) }
        let all = corr.syms.indices.filter { $0 != i }.compactMap { j in corr.m[i][j].map { Link(sym: corr.syms[j], v: $0) } }
        // Samme skala for alle par, så en kort bjælke er svag, uanset hvem der er valgt
        let top = corr.m.indices.flatMap { r in corr.m[r].indices.compactMap { c in r == c ? nil : corr.m[r][c].map { abs($0) } } }.max() ?? 1
        return (all.filter { $0.v >= 0 }.sorted { $0.v > $1.v }, all.filter { $0.v < 0 }.sorted { $0.v < $1.v }, max(top, 0.01))
    }

    var body: some View {
        let all = links
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Text("Moves with \(sym)").qsText(13).foregroundStyle(QS.bone).accessibilityAddTraits(.isHeader)
                Text("60 days").qsLabel().foregroundStyle(QS.dim)
            }
            .lineLimit(1).frame(height: 28)
            if all.with.isEmpty, all.against.isEmpty {
                Text("The correlation is not known.").qsText(13).foregroundStyle(QS.text)
            } else {
                ScrollView {
                    HStack(alignment: .top, spacing: 18) { list("Follows", all.with, all.top); list("Goes the other way", all.against, all.top) }
                }
                .scrollBounceBehavior(.basedOnSize)
            }
        }
        .padding(.horizontal, sheet.pad)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func list(_ title: String, _ all: [Link], _ top: Double) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).qsLabel().foregroundStyle(QS.dim).lineLimit(1).frame(height: 20)
            Hairline()
            if all.isEmpty { Text("None").qsText(13).foregroundStyle(QS.dim).padding(.top, 4) }
            ForEach(all) { l in
                Button { pick(l.sym) } label: {
                    HStack(spacing: 8) {
                        Text(l.sym).foregroundStyle(QS.text).fixedSize()
                        Canvas { c, s in
                            let r = CGRect(x: 0.5, y: 0.5, width: max(1, (s.width - 1) * CGFloat(abs(l.v) / top)), height: s.height - 1), pen = Pen(c: c)
                            pen.box(r, l.v < 0 ? QS.text : nil, fill: l.v < 0 ? nil : QS.dim)
                        }
                        .frame(height: 8)
                        Text((l.v > 0 ? "+" : "") + QS.minus(Fmt.number(l.v))).foregroundStyle(QS.bone).fixedSize()
                    }
                    .qsText(13).frame(height: 21).contentShape(.rect)
                }
                .buttonStyle(PartsRowStyle())
                .accessibilityLabel("\(l.sym), \(QS.minus(Fmt.number(l.v)))").accessibilityHint("Chooses the pair")
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

/// Valutaerne som pile fra en nullinje. Det valgte pars to valutaer er i blæk, og forskellen mellem dem er målt.
private struct StrengthDrawing: View {
    let sym: String
    let rows: [ModelSnapshot.Strength]
    @Environment(\.sheet) private var sheet

    private static func text(_ v: Double) -> String { (v > 0 ? "+" : "") + QS.minus(Fmt.number(v)) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Text("Currency strength").qsText(13).foregroundStyle(QS.bone).fixedSize().accessibilityAddTraits(.isHeader)
                ViewThatFits(in: .horizontal) { Text("weaker to the left, stronger to the right"); Text("weak to strong") }.qsLabel().foregroundStyle(QS.dim).help("The average trend score of the pairs each currency is part of")
            }
            .lineLimit(1).padding(.horizontal, sheet.pad).frame(height: 28)
            if rows.isEmpty { Text("The strength is not known.").qsText(13).foregroundStyle(QS.text).padding(.horizontal, sheet.pad) } else {
                Canvas { c, s in draw(Pen(c: c, sheet: sheet), s) }
                    .accessibilityElement()
                    .accessibilityLabel("Currency strength: " + rows.map { "\($0.ccy) \(Self.text($0.v))" }.joined(separator: ", "))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func draw(_ pen: Pen, _ s: CGSize) {
        let top = max(1e-9, rows.map { abs($0.v) }.max() ?? 1) * 1.1, pair = [String(sym.prefix(3)), String(sym.suffix(3))], measure = s.width > 380
        let a: CGFloat = 58, b = s.width - (measure ? 124 : 58), zero = (a + b) / 2, foot = s.height - 26, row = (foot - 2) / CGFloat(rows.count)
        guard foot > 60, b - a > 80 else { return }
        func x(_ v: Double) -> CGFloat { zero + CGFloat(v / top) * (b - a) / 2 }
        for v in TradeChart.ticks(-top, top, count: s.width < 380 ? 3 : 5) {
            if abs(v) > 1e-9 { pen.v(x(v), 0, foot, Pen.grid) }
            pen.text(abs(v) < 1e-9 ? "0" : Self.text(v), x(v), s.height - 13, QS.dim, .middle)
        }
        pen.v(zero, 0, foot, QS.dim, dash: QS.centre)
        var at: [String: (y: CGFloat, v: Double)] = [:]
        for (i, r) in rows.enumerated() {
            let y = 2 + row * (CGFloat(i) + 0.5), on = pair.contains(r.ccy), up = r.v >= 0, tip = x(r.v), ink = on ? QS.bone : QS.dim
            at[r.ccy] = (y, r.v)
            pen.h(y, zero, tip, ink, on ? 2 : 1)
            if abs(tip - zero) > 9 { pen.arrow(tip, y, up ? 0 : .pi, ink) }
            pen.text(r.ccy, zero + (up ? -10 : 10), y, on ? QS.bone : QS.text, size: sheet.data, up ? .right : .left)
            pen.text(Self.text(r.v), tip + (up ? 9 : -9), y, on ? QS.bone : QS.dim, size: sheet.data, up ? .left : .right)
        }
        if measure, let p = at[pair[0]], let q = at[pair[1]] {
            let line = b + 74
            for e in [p, q] { pen.h(e.y, max(x(e.v) + (e.v >= 0 ? 54 : 0), zero + 44), line + 5, QS.edge) }
            pen.dimV(line, p.y, q.y, [Self.text(p.v - q.v)], size: sheet.data)
        }
    }
}

/// Ordrerne fra signalerne på hver konto, med alle tal, der skal tastes i MT5
private struct OrdersArea: View {
    let sym: String
    let pick: (String) -> Void
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet

    private struct Row: Identifiable {
        let id: String
        let s: SignalToday
        let account: String
        let mine: AccountSignal?
        let state: OrderState?
        let sentence: String
    }

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if let d = model.dashboard {
                        TimelineView(.periodic(from: .now, by: 15)) { t in verdict(SignalsScreen.verdict(model, d, now: t.date)) }
                        let rows = rows(d)
                        if !rows.isEmpty { Hairline(); table(rows, g.size.width) }
                        VStack(alignment: .leading, spacing: 4) {
                            ForEach((d.accounts.value ?? []).filter { $0.signals.isError && d.signals.value?.isEmpty == false }) { a in Text("Lots on \(a.name): \(a.signals.text ?? "no answer")").qsText(13, .semibold).foregroundStyle(QS.bone) }
                            if let a = model.selectedAccount { Text(risk(a)).foregroundStyle(QS.text) }
                            if !rows.isEmpty { Text("Prices are from the last close. Check them in MT5 before you trade.").foregroundStyle(QS.text) }
                            CheckedLine()
                        }
                        .qsText(13).fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, sheet.pad).padding(.vertical, 8)
                    } else {
                        Text(model.loading ? "Loading signals" : model.notice ?? "No signals have been loaded yet.").qsText(16).foregroundStyle(QS.text).padding(sheet.pad)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private func verdict(_ v: Verdict) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(v.word).qsText(16).foregroundStyle(v.color).fixedSize().accessibilityAddTraits(.isHeader)
                Text(v.sentence).qsText(13).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
            }
            ForEach(v.more) { i in Text("\(Text("\(i.title).").foregroundStyle(i.alarm ? QS.alarm : QS.bone)) \(Text(i.detail).foregroundStyle(QS.text))").qsText(13).fixedSize(horizontal: false, vertical: true) }
        }
        .padding(.horizontal, sheet.pad).padding(.vertical, 8)
    }

    private func risk(_ a: DashboardAccount) -> String {
        guard let b = a.buffer.value else { return "\(a.name): \(a.buffer.text ?? "the risk is not known")" }
        return "\(a.name) risks \(QS.money(b.riskPerNewTradeUsd)) per trade, \(Fmt.pct(b.riskPerNewTradeUsd / max(1, b.acctSize) * 100, digits: 2)) of its size. \(b.slotsUsed) of \(b.maxOpen) trades open, with \(QS.money(b.openRiskUsd)) at risk."
    }

    private func rows(_ d: Dashboard) -> [Row] {
        (d.signals.value ?? []).ranked(for: model.selectedAccount).flatMap { s -> [Row] in
            let accounts = d.accounts.value ?? []
            guard !accounts.isEmpty else { return [Row(id: s.id, s: s, account: "", mine: nil, state: nil, sentence: "The server has not sized this for an account.")] }
            return accounts.map { a in
                let x = a.signals.value?.first { $0.sym == s.sym && $0.side == s.side }
                return Row(id: "\(a.id)-\(s.id)", s: s, account: a.name, mine: x, state: x.map { OrderState(a, $0) }, sentence: s.sentence(for: a))
            }
        }
    }

    private func table(_ rows: [Row], _ width: CGFloat) -> some View {
        // Uden plads står risiko og tidsstop i sætningen, når man peger, og i parrets egne tal til højre
        let wide = width >= 610
        let columns = [PartsColumn("Signal", 66, right: false), PartsColumn("Account", right: false), PartsColumn("Lots", 38), PartsColumn("Entry", 56), PartsColumn("Stop", 56), PartsColumn("Exit", 56)]
            + (wide ? [PartsColumn("Risk", 52), PartsColumn("Out by", 50)] : []) + [PartsColumn("", 82)]
        return PartsTable(columns: columns, rows: rows, chosen: nil, spoken: { r in "\(Fmt.side(r.s.side)) \(r.s.sym), \(r.account). \(r.sentence) Lots \(lots(r)), entry \(price(r.s.entryRef, r)), stop \(price(r.s.stop, r)), exit \(price(r.s.tpZone, r))." }, pick: { pick($0.s.sym) }) { r, i in
            let ready = r.state?.ready == true
            Group {
                switch i {
                case 0: HStack(spacing: 7) { SideMark(r.s.side); Text(r.s.sym) }.foregroundStyle(ready || r.s.sym == sym ? QS.bone : QS.dim)
                case 1: Text(r.account)
                case 2: Text(lots(r)).foregroundStyle(ready ? QS.bone : QS.dim)
                case 3: Text(price(r.s.entryRef, r))
                case 4: Text(price(r.s.stop, r))
                case 5: Text(price(r.s.tpZone, r))
                case 6 where wide: Text(r.mine.flatMap { $0.sizingOk ? Fmt.usd($0.riskUsd, digits: 0) : nil } ?? Fmt.missing)
                case 7 where wide: Text(r.s.timeStopDay.flatMap(DayNo.parse).map(Draw.day) ?? Fmt.missing)
                default: Text(r.state?.text ?? "not sized").foregroundStyle(ready ? QS.bone : QS.dim)
                }
            }
            .foregroundStyle(ready ? QS.text : QS.dim)
            .help(r.sentence)
        }
    }
    private func lots(_ r: Row) -> String { r.mine.flatMap { $0.sizingOk ? Fmt.lots($0.lots) : nil } ?? Fmt.missing }
    private func price(_ p: Double?, _ r: Row) -> String { p.map { Fmt.price($0, digits: r.s.digits) } ?? Fmt.missing }
}

/// Det valgte par i tal
private struct PairFacts: View {
    let sym: String
    let snap: ModelSnapshot?
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet
    @Environment(\.openScreen) private var open

    var body: some View {
        let p = PairRow.all(model).first { $0.sym == sym }, d = model.dashboard, subject = ChartSubject.of(sym, d, account: model.selectedAccount), lines = lines()
        // Handlen og dens advarsel står fast. Kun tallene under dem kan rulle.
        VStack(alignment: .leading, spacing: 4) {
            VStack(alignment: .leading, spacing: sheet.column < 380 ? 3 : 6) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(sym).qsText(sheet.column < 380 ? 22 : 28).foregroundStyle(QS.bone).accessibilityAddTraits(.isHeader)
                    Text(p?.close ?? Fmt.missing).qsText(16).foregroundStyle(QS.bone)
                    ChangeBadge(value: p?.change, width: nil)
                    Spacer(minLength: 0)
                    if let open { Button("Chart") { open(.overview) }.buttonStyle(QuietStyle(border: true)).help("Show \(sym) on Terminal").accessibilityLabel("Show \(sym) on Terminal") }
                }
                .lineLimit(1)
                Text(state(subject)).qsText(13).foregroundStyle(alarm(subject) ? QS.alarm : QS.bone).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, sheet.pad)
            ScrollView {
                Grid(alignment: .leading, horizontalSpacing: 20, verticalSpacing: 0) {
                    ForEach(lines, id: \.name) { l in GridRow { Text(l.name).foregroundStyle(QS.dim); Text(l.value).foregroundStyle(QS.text) }.lineLimit(1).frame(height: 18) }
                }
                .qsText(13).accessibilityElement(children: .combine)
                .padding(.horizontal, sheet.pad)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize).scrollIndicators(.never).moreBelow(row: 18, "lines")
        }
        .padding(.top, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    /// Trenden og styrken først. Resten er de samme tal som ved tegningen på Terminal.
    private func lines() -> [TradeFacts.Line] {
        guard let snap, let p = snap.pair(sym) else { return [] }
        let about = TradeFacts(.pair(sym), in: snap, model.dashboard).about
        func ccy(_ c: String) -> String? { snap.strength.first { $0.ccy == c }.map { "\(c) \(($0.v > 0 ? "+" : "") + QS.minus(Fmt.number($0.v)))" } }
        let power = [ccy(String(sym.prefix(3))), ccy(String(sym.suffix(3)))].compactMap { $0 }, mine = snap.trades.filter { snap.name($0) == sym }
        let trend = [snap.trendText(p.regime).map { TradeFacts.Line(name: "Trend today", value: $0) }, snap.trendText(p.score).map { TradeFacts.Line(name: "At the next close", value: $0) },
                     power.count == 2 ? TradeFacts.Line(name: "Strength", value: power.joined(separator: ", ")) : nil,
                     mine.isEmpty ? nil : TradeFacts.Line(name: "Model's \(mine.count) trades", value: "\(QS.minus(Draw.r(mine.reduce(0) { $0 + $1.r } / Double(mine.count)))) on average")].compactMap { $0 }
        let rest = about.filter { !["Trend today", "Next close", "Model trades", "Mean per trade"].contains($0.name) }
        return trend + rest
    }

    private func alarm(_ s: ChartSubject) -> Bool { s.bare }
    /// Hvor langt der er til et signal, når der ingen handel er
    private var waiting: String {
        guard let snap, let m = snap.pair(sym).map({ PairMark($0, snap) }), let next = m.next else { return "No open trade and no signal." }
        if let pos = m.pair.pos, pos != 0 { return "No open trade and no signal. The model has \(pos > 0 ? "bought" : "sold")." }
        guard next != 0, let pips = m.pips else { return "No trend, so no signal at the next close." }
        let side = next > 0 ? "buy" : "sell"
        return pips > 0 ? "\(Fmt.number(pips, digits: 0)) pips to the \(side) limit." : "The price is past the \(side) limit. It counts only if the day closes there."
    }
    private func state(_ s: ChartSubject) -> String {
        switch s {
        case .position(let p, _):
            let own = "\(p.side >= 0 ? "Bought" : "Sold") \(Fmt.lots(p.lots)) lots" + (p.pnlUsd.map { ", \(QS.minus(Fmt.money($0, plus: true))) now." } ?? ".")
            return own + (p.bare ? " This trade has no stop. Set one in MT5 now." : p.step == "stop" ? " The stop may be hit. Check it in MT5." : p.step != "hold" ? " The model is out. Close it in MT5." : "")
        case .signal(let x, _): return "\(Fmt.side(x.side)) signal. " + x.sentence(for: model.selectedAccount)
        case .pair: return model.dashboard == nil ? "No numbers have been loaded yet." : model.dashboard?.unseen ?? waiting
        }
    }
}

/// Modellens handler i parret i rækkefølge, i R. Tabene er skraveret.
private struct RecordDrawing: View {
    let sym: String
    let trades: [ModelSnapshot.Trade]
    @Environment(\.sheet) private var sheet

    var body: some View {
        let mean = trades.isEmpty ? nil : trades.map(\.r).reduce(0, +) / Double(trades.count)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Text("Model trades in \(sym)").qsText(13).foregroundStyle(QS.bone).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if let mean { Text("\(trades.count), mean \(QS.minus(Draw.r(mean)))").qsLabel().foregroundStyle(QS.text) }
            }
            .lineLimit(1).padding(.horizontal, sheet.pad).frame(height: 34)
            if trades.isEmpty { Text("None in the server's list.").qsText(13).foregroundStyle(QS.dim).padding(.horizontal, sheet.pad) } else {
                Canvas { c, s in draw(Pen(c: c, sheet: sheet), s) }
                    .accessibilityElement()
                    .accessibilityLabel("\(trades.count) model trades in \(sym), \(trades.count { $0.r > 0 }) won, best \(Draw.r(trades.map(\.r).max() ?? 0)), worst \(Draw.r(trades.map(\.r).min() ?? 0))")
            }
        }
        .frame(maxHeight: .infinity, alignment: .topLeading)
    }

    private func draw(_ pen: Pen, _ s: CGSize) {
        let hi = max(1, (trades.map(\.r).max() ?? 1).rounded(.up)), lo = min(-1, (trades.map(\.r).min() ?? -1).rounded(.down)), y0: CGFloat = 8, y1 = s.height - 26, a: CGFloat = sheet.pad + pen.width("+3 R") + 8, b = s.width - sheet.pad
        guard y1 - y0 > 40 else { return }
        func y(_ r: Double) -> CGFloat { y0 + CGFloat((hi - r) / (hi - lo)) * (y1 - y0) }
        let step = max(1, ((hi - lo) / 5).rounded(.up))
        for v in stride(from: (lo / step).rounded(.up) * step, through: hi, by: step) {
            pen.h(y(v), a, b, v == 0 ? QS.dim : Pen.grid, dash: v == 0 ? QS.centre : [])
            pen.text((v > 0 ? "+" : "") + "\(Int(v)) R", a - 8, y(v), QS.dim, .right)
        }
        let w = (b - a) / CGFloat(trades.count), bar = max(1, min(14, w * 0.7))
        for (i, t) in trades.enumerated() {
            let x = a + (CGFloat(i) + 0.5) * w - bar / 2, r = CGRect(x: x, y: min(y(0), y(t.r)), width: bar, height: max(1, abs(y(t.r) - y(0))))
            if t.r > 0 { pen.box(r, nil, fill: Color(hex: 0xD6D6D6)) } else { pen.hatch(r, gap: 4); pen.box(r, QS.text) }
        }
        if let f = trades.first, let l = trades.last { pen.text(DayNo.text(f.exit), a, s.height - 12, QS.dim); pen.text(DayNo.text(l.exit), b, s.height - 12, QS.dim, .right) }
    }
}
