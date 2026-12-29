// Lotberegner: samme felter og samme tegning som src/components/calc. Regner kun lokalt og gemmer intet.
import SwiftUI

struct CalculatorScreen: View {
    @Environment(AppModel.self) private var model
    /// Det valgte par i Mac-vinduet. Findes ikke på iPhone.
    @Environment(Chosen.self) private var chosen: Chosen?
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.sheet) private var sheet

    @State private var sym = "EURUSD"
    @State private var side = 1
    @State private var entry = ""
    @State private var pips = ""
    @State private var rate = ""
    // nil = følg den valgte konto; ellers har brugeren selv skrevet
    @State private var lost: CalcPrefill.Edit?
    @State private var balance: CalcPrefill.Edit?
    @State private var size: String?
    @State private var risk: String?
    @State private var dayPct: Double?
    /// Hentningen, der er blevet for gammel, mens skærmen stod åben
    @State private var expired: Date?
    @FocusState private var focus: Field?
    private static let top = "answer"

    private enum Field: Hashable, CaseIterable { case entry, pips, rate, balance, size, risk, lost }

    private var pair: Pair { Pairs.find(sym) ?? Pairs.all[0] }
    private var buffer: AccountBuffer? { model.selectedAccount?.buffer.value }

    private var server: CalcPrefill.Source {
        CalcPrefill.source(model.selectedAccount, updated: model.lastUpdated, now: expired != nil && expired == model.lastUpdated ? .distantFuture : Date())
    }
    private var lostText: String { CalcPrefill.text(lost, account: model.selectedAccount?.id, server: server.limits.map(CalcPrefill.lostToday)) }
    private var balanceText: String { CalcPrefill.text(balance, account: model.selectedAccount?.id, server: server.limits.map(CalcPrefill.balance)) }
    private var sizeText: String { size ?? buffer.map { CalcPrefill.plain($0.acctSize) } ?? "" }
    private var riskText: String {
        risk ?? buffer.map { CalcPrefill.plain($0.riskPerNewTradeUsd) } ?? Fmt.parseMoney(sizeText).map { CalcPrefill.plain($0 * 0.005) } ?? ""
    }
    /// Kontoens egne lofter, når serveren kender dem; ellers standard 5 % og 10 %
    private var accountDayPct: Double? {
        guard let b = buffer, b.acctSize > 0, let l = model.selectedAccount?.limits.value else { return nil }
        return Self.round4(l.dailyLossLimitUsd / b.acctSize * 100)
    }
    private var maxPct: Double {
        guard let b = buffer, b.acctSize > 0 else { return 10 }
        return Self.round4((1 - b.hardFloorUsd / b.acctSize) * 100)
    }
    private var usedDayPct: Double { dayPct ?? accountDayPct ?? 5 }

    private var needsRate: Bool { pair.base != "USD" && pair.quote != "USD" }

    private var result: LotCalc.Result? {
        guard let e = Fmt.parse(entry), let p = Fmt.parse(pips), let r = Fmt.parseMoney(riskText), let b = Fmt.parseMoney(balanceText),
              let s = Fmt.parseMoney(sizeText), let l = Fmt.parseMoney(lostText),
              let usd = LotCalc.usdPerUnitFromPrice(sym, e) ?? Fmt.parse(rate) else { return nil }
        return LotCalc.calc(.init(sym: sym, side: side, entry: e, stopPips: p, riskUsd: r, usdPerUnit: usd, balance: b, acctSize: s,
                                  dayLossPct: usedDayPct, maxLossPct: maxPct, lostToday: l))
    }

    var body: some View {
        GeometryReader { g in
            // Felterne til venstre og tegningen til højre. På en smal skærm ligger de under hinanden.
            if g.size.width >= 820, !type.isAccessibilitySize { split(g.size) } else { stack(g.size) }
        }
        .qsScreen(Screen.calculator.title)
        .onChange(of: model.selectedAccount?.id) { lost = nil; balance = nil; size = nil; risk = nil; dayPct = nil }
        .onChange(of: model.wantedPair, initial: true) { _, wanted in
            guard let wanted else { return }
            if Pairs.find(wanted) != nil, wanted != sym { pick(wanted) }
            model.wantedPair = nil
        }
        // Parret er det samme på alle ark
        .onAppear { if entry.isEmpty, let s = chosen?.sym(model.dashboard, account: model.selectedAccount), Pairs.find(s) != nil { sym = s } }
        .onChange(of: chosen?.picked) { _, s in if let s, s != sym, Pairs.find(s) != nil { pick(s) } }
        .task(id: model.lastUpdated) {
            guard let at = model.lastUpdated else { return }
            try? await Task.sleep(for: .seconds(max(0, CalcPrefill.staleSeconds - Date().timeIntervalSince(at)) + 0.1))
            if !Task.isCancelled { expired = at }
        }
        #if os(iOS)
        .toolbar {
            // Taltastaturet har ingen retur-tast
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") { focus = nil }
            }
        }
        #endif
    }

    private func split(_ size: CGSize) -> some View {
        HStack(spacing: 0) {
            ScrollView {
                inputs(2).padding(sheet.pad)
                Hairline()
                Note(Self.reservation).padding(sheet.pad).frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(width: max(286, min(sheet.column, size.width * 0.27)))
            Edge(vertical: true)
            VStack(spacing: 0) {
                answer.padding(.horizontal, sheet.pad).frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
                Hairline()
                drawing
                Hairline()
                rooms.padding(.horizontal, sheet.pad).padding(.vertical, 10)
            }
        }
    }

    private func stack(_ size: CGSize) -> some View {
        // Ved meget stor tekst ville et fast svar dække felterne. Så ruller det med.
        let narrow = size.width < 620, pinned = narrow && !type.isAccessibilitySize
        return VStack(spacing: 0) {
            // På iPhone står svaret fast øverst, så det kan ses, mens du taster
            if pinned {
                answer.padding(.vertical, 12).qsInset()
                Hairline()
            }
            ScrollViewReader { scroll in
                Page { _ in
                    if !pinned { answer.padding(.vertical, 12).qsInset().id(Self.top) }
                    Deck {
                        Area("Order") { inputs(narrow ? 2 : 3) }
                        Area("The trade", padded: false) { drawing.frame(height: 320) }
                        rooms
                        Note(Self.reservation)
                    }
                }
                #if os(iOS)
                .scrollDismissesKeyboard(.interactively)
                #endif
                // Ruller svaret med, skal det frem igen, når tastaturet lukkes
                .onChange(of: focus) { _, now in
                    if narrow, !pinned, now == nil, result != nil { scroll.scrollTo(Self.top, anchor: .top) }
                }
            }
        }
    }
    private static let reservation = "Check the price in MT5 before you order. Swap and commission are not in the risk at the stop."

    // MARK: Svaret

    private var answer: some View {
        let r = result, lots = Verdict(word: r.map { "\(Fmt.lots($0.lots)) lots" } ?? "Lots", sentence: "", urgent: r?.status == .breach || r?.status == .tooSmall, breach: r?.status == .breach)
        let word = VerdictWord(verdict: lots, size: 28).opacity(r == nil ? 0.6 : 1).fixedSize()
        let text = VStack(alignment: .leading, spacing: 3) {
            if let r {
                HStack(spacing: 7) { SideMark(side).accessibilityHidden(true); Text("\(Fmt.side(side)) \(sym), stop at \(Fmt.price(r.stopPx, digits: pair.digits)).").qsText(16) }.foregroundStyle(QS.bone)
                status(Self.verdict(r.status), act: r.status == .gap || r.status == .tooSmall, alarm: r.status == .breach)
            } else if let problem = missing ?? wrong { status(problem, act: true) } else { status("Fill in every empty field to see how many lots to trade.") }
        }
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 26) { word; text.frame(minWidth: 320, idealWidth: 320, maxWidth: .infinity, alignment: .leading) }
            VStack(alignment: .leading, spacing: 6) { word; text }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    /// En advarsel får et omvendt mærke foran sig, og kun en brudt grænse er rød
    private func status(_ text: String, act: Bool = false, alarm: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            if act { Act("Check").accessibilityHidden(true) }
            Text(text).qsText(13, act || alarm ? .semibold : .regular).foregroundStyle(alarm ? QS.alarm : act ? QS.bone : QS.text).fixedSize(horizontal: false, vertical: true)
        }
    }

    private var drawing: some View {
        LotDrawing(sym: sym, digits: pair.digits, pip: pair.pip, side: side, entry: Fmt.parse(entry) ?? 0, pips: Fmt.parse(pips) ?? 0, result: result)
    }
    private var rooms: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Room to the loss limits, if every open stop is hit").qsText(13).foregroundStyle(QS.bone).accessibilityAddTraits(.isHeader)
            if let r = result {
                let far = max(r.dayRoom, r.totalRoom, r.riskUsd)
                LotRoom(name: "Today", room: r.dayRoom, risk: r.riskUsd, gap: r.gapLoss, far: far)
                Hairline()
                LotRoom(name: "Total", room: r.totalRoom, risk: r.riskUsd, gap: r.gapLoss, far: far)
            } else { Text("Shown when the lots are calculated.").qsLabel().foregroundStyle(QS.dim) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Felter

    private func inputs(_ columns: Int) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            if let all = model.dashboard?.signals.value, !all.isEmpty {
                VStack(alignment: .leading, spacing: 5) {
                    Text("Fill in from a signal").qsLabel().foregroundStyle(QS.dim)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: -1) { ForEach(all) { signalButton($0) } }
                    }
                }
            }
            if buffer == nil, let s = model.selectedAccount?.buffer { Missing("Buffer", s) }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 14, alignment: .topLeading), count: type.isAccessibilitySize ? 1 : columns), alignment: .leading, spacing: 14) {
                labeled("Pair", framed: true) {
                    Menu {
                        Picker("Pair", selection: Binding(get: { sym }, set: pick)) { ForEach(Pairs.all) { Text($0.sym).tag($0.sym) } }.pickerStyle(.inline).labelsHidden()
                    } label: {
                        HStack(spacing: 7) {
                            Text(sym).qsText(16)
                            Spacer(minLength: 0)
                            Triangle(up: false).fill(QS.dim).frame(width: 8, height: 6).accessibilityHidden(true)
                        }
                        .foregroundStyle(QS.bone)
                        .contentShape(Rectangle())
                    }
                    .menuStyle(.button)
                    .buttonStyle(.plain)
                    .menuIndicator(.hidden)
                    .accessibilityLabel("Pair: \(sym)")
                }
                labeled("Direction") { Choice(name: "Direction", options: [(1, "Buy"), (-1, "Sell")], chosen: side) { side = $0 } }
                field("Entry price", $entry, .entry)
                field("Stop in pips", $pips, .pips)
                if needsRate { field("Dollars for 1 \(pair.quote)", $rate, .rate, hint: rateHint) }
                field("Risk in $", bind($risk, riskText), .risk)
                labeled("Risk as % of account") {
                    Choice(name: "Risk as percent of account", options: [(0.25, "0.25"), (0.5, "0.5"), (1.0, "1")], chosen: chosenRisk) { p in
                        if let s = Fmt.parseMoney(sizeText) { risk = CalcPrefill.plain(s * p / 100) }
                    }
                    .disabled((Fmt.parseMoney(sizeText) ?? 0) <= 0)
                }
                field("Lost today in $", edit($lost, lostText), .lost, reset: reset($lost))
                labeled("Day limit in %") { Choice(name: "Daily loss limit in percent", options: dayOptions.map { ($0, Fmt.number($0, digits: $0 == $0.rounded() ? 0 : 1)) }, chosen: usedDayPct) { dayPct = $0 } }
                field("Balance in $", edit($balance, balanceText), .balance, reset: reset($balance))
                field("Account size in $", bind($size, sizeText), .size)
            }
            Note(origin)
        }
    }

    /// Hvilken procent beløbet svarer til, hvis det er en af de tre
    private var chosenRisk: Double? {
        guard let s = Fmt.parseMoney(sizeText), let r = Fmt.parseMoney(riskText) else { return nil }
        return [0.25, 0.5, 1].first { abs(s * $0 / 100 - r) < 0.005 }
    }
    private var dayOptions: [Double] { Array(Set([5, 3, accountDayPct ?? 5])).sorted(by: >) }
    /// Uden dagens tab og saldoen kan ingen sige, om handlen holder sig inden for grænserne
    private var missing: String? {
        let empty = [lostText.isEmpty ? "what you have lost today" : nil, balanceText.isEmpty ? "your balance" : nil].compactMap { $0 }
        return empty.isEmpty ? nil : "The loss limits cannot be checked. \(server.reason.map { "\($0) " } ?? "")Type \(empty.joined(separator: " and "))."
    }
    /// Det første felt, der ikke kan læses. "1.0.85" må ikke blive til et tal, vi har gættet.
    private var wrong: String? {
        let fields: [(name: String, text: String, money: Bool, zero: Bool)] = [
            ("entry price", entry, false, false), ("stop", pips, false, false), ("value of 1 \(pair.quote)", needsRate ? rate : "", false, false), ("risk", riskText, true, false),
            ("loss today", lostText, true, true), ("balance", balanceText, true, false), ("account size", sizeText, true, false),
        ]
        return fields.first { CalcPrefill.unreadable($0.text, money: $0.money, zero: $0.zero) }.map { "The \($0.name) is not a number that can be used. Check what you typed." }
    }
    private func own(_ e: CalcPrefill.Edit?) -> Bool { e != nil && e?.account == model.selectedAccount?.id }
    /// Hvor tabet i dag og saldoen kommer fra
    private var origin: String {
        let theirs = server.limits == nil ? [] : [own(lost) ? nil : "Lost today", own(balance) ? nil : "balance"].compactMap { $0 }, both = "Lost today and balance must count open trades at their stops."
        guard let first = theirs.first else { return both }
        let name = theirs.count == 2 ? "Lost today and balance come" : "\(first.prefix(1).uppercased() + first.dropFirst()) comes"
        return "\(name) from the server and count\(theirs.count == 2 ? "" : "s") open trades at their stops." + (theirs.count == 2 ? "" : " Yours must do the same.")
    }
    private func edit(_ e: Binding<CalcPrefill.Edit?>, _ shown: String) -> Binding<String> {
        Binding(get: { shown }, set: { if $0 != shown { e.wrappedValue = .init(account: model.selectedAccount?.id, text: $0) } })
    }
    /// Kun når brugeren har rettet feltet, og serveren har et brugbart tal
    private func reset(_ e: Binding<CalcPrefill.Edit?>) -> (() -> Void)? { own(e.wrappedValue) && server.limits != nil ? { e.wrappedValue = nil } : nil }
    private var rateHint: String {
        ["JPY", "CHF", "CAD"].contains(pair.quote) ? "1 divided by the USD\(pair.quote) price in MT5" : "The \(pair.quote)USD price in MT5"
    }

    private func signalButton(_ s: SignalToday) -> some View {
        Button {
            pick(s.sym)
            side = s.side
            entry = Fmt.price(s.entryRef, digits: s.digits)
            pips = Fmt.price(s.dist / s.pip, digits: 1) // samme decimaltegn som kursen
        } label: {
            HStack(spacing: 6) { SideMark(s.side); Text("\(Fmt.side(s.side)) \(s.sym)") }
        }
        .buttonStyle(EdgeStyle())
        .accessibilityLabel("Fill in \(Fmt.side(s.side).lowercased()) \(s.sym)")
    }

    /// Nyt par: den gamle kurs og det gamle stop gælder ikke længere
    private func pick(_ s: String) {
        sym = s; entry = ""; pips = ""; rate = ""
        if let chosen, chosen.picked != s { chosen.picked = s }
    }

    private func bind(_ own: Binding<String?>, _ shown: String) -> Binding<String> { Binding(get: { shown }, set: { if $0 != shown { own.wrappedValue = $0 } }) }

    #if os(iOS)
    private static let tall: CGFloat = 44
    #else
    private static let tall: CGFloat = 32
    #endif

    /// Navnet over værdien. Kanten bliver hvid, når feltet er aktivt.
    private func labeled(_ title: String, on: Bool = false, framed: Bool = false, hint: String? = nil, reset: (() -> Void)? = nil, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).qsLabel().foregroundStyle(QS.dim).lineLimit(1)
            content().padding(.horizontal, framed ? 10 : 0).frame(maxWidth: .infinity, minHeight: Self.tall, alignment: .leading)
                .overlay { if framed { Rectangle().strokeBorder(on ? QS.bone : QS.edge).allowsHitTesting(false) } }
            if let hint { Text(hint).qsLabel().foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true) }
            if let reset {
                Button(action: reset) { Text("Use server value").qsText(12).foregroundStyle(QS.bone).underline().frame(minHeight: Self.tall - 6).contentShape(Rectangle()) }
                    .buttonStyle(PressStyle())
                    .accessibilityLabel("Use server value for \(title)")
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func field(_ title: String, _ text: Binding<String>, _ id: Field, hint: String? = nil, reset: (() -> Void)? = nil) -> some View {
        labeled(title, on: focus == id, framed: true, hint: hint, reset: reset) {
            // Et gråt 0 kunne læses som "intet tabt"
            TextField(title, text: text, prompt: Text(id == .lost || id == .balance ? "Missing" : "0").foregroundStyle(QS.dim))
                .textFieldStyle(.plain)
                .qsText(16)
                .focused($focus, equals: id)
                .onSubmit { next(id) }
                .submitLabel(.next)
                #if os(iOS)
                .keyboardType(.decimalPad)
                #endif
        }
    }

    private func next(_ id: Field) {
        let order = Field.allCases.filter { $0 != .rate || needsRate }
        focus = order.firstIndex(of: id).flatMap { $0 + 1 < order.count ? order[$0 + 1] : nil }
    }

    private static func verdict(_ s: LotCalc.Status) -> String {
        switch s {
        case .ok: "Within both loss limits, even with a 1 R gap."
        case .gap: "The stop stays within the limit, but a 1 R gap past the stop can break it."
        case .breach: "Stop. This trade can break a loss limit. Lower the risk or do not trade."
        case .tooSmall: "The smallest lot (0.01) risks more than your amount at this stop distance."
        }
    }

    // MARK: Tal

    private static func round4(_ x: Double) -> Double { (x * 10_000).rounded() / 10_000 }
}

// MARK: Tegningen

/// Beregningen som emne: højden er afstanden fra entry i pips, og bredden er lots, så den skraverede flade er pengene, der kan tabes
struct LotDrawing: View {
    let sym: String
    let digits: Int
    let pip: Double
    let side: Int
    let entry, pips: Double
    /// nil = noget mangler endnu
    let result: LotCalc.Result?
    @Environment(\.sheet) private var sheet

    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c, sheet: sheet)
            if let r = result, r.pipUsd > 0, r.lots > 0 { draw(pen, s, r) } else { blank(pen, s) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
    }

    private var spoken: String {
        guard let r = result, r.lots > 0 else { return "The drawing is empty until every field is filled in." }
        return "\(Fmt.side(side)) \(sym), \(Fmt.lots(r.lots)) lots. Entry \(Fmt.price(entry, digits: digits)), stop \(Fmt.price(r.stopPx, digits: digits)), \(Fmt.number(pips, digits: 1)) pips. Loss at the stop \(Fmt.usd(r.riskUsd)), \(Fmt.pct(r.riskPct, digits: 2)) of the account. Loss in a gap \(Fmt.usd(r.gapLoss)). One pip is \(Fmt.usd(r.pipUsd))."
    }

    /// Omridset, til tallene er der
    private func blank(_ pen: Pen, _ s: CGSize) {
        let t = s.height * 0.22, b = s.height * 0.78, l = s.width * (s.width < 620 ? 0.08 : 0.12), r = s.width * (s.width < 620 ? 0.92 : 0.62), m = CGPoint(x: (l + r) / 2, y: s.height / 2)
        for y in [t, b] { pen.h(y, sheet.pad, s.width - sheet.pad, QS.dim, dash: QS.ahead) }
        for x in [l, r] { pen.v(x, t, b, QS.dim, dash: QS.ahead) }
        pen.text("Entry", s.width - sheet.pad, side > 0 ? t - 12 : b + 14, QS.dim, .right)
        pen.text("Stop", s.width - sheet.pad, side > 0 ? b + 14 : t - 12, QS.dim, .right)
        let small = result == nil ? "Type the numbers to measure the trade" : "No lot size fits this risk"
        pen.text(small, m.x, m.y, QS.text, size: sheet.data, .middle, on: QS.bg)
    }

    private struct Limit { let name: String; let room, at: Double; let broken: Bool }

    private func draw(_ pen: Pen, _ s: CGSize, _ r: LotCalc.Result) {
        // Alt måles i pips fra entry. Grænserne regnes om med værdien af én pip.
        let gap = pips * LotCalc.stressStopR, d = Double(side), wide = s.width >= 520
        let limits = [("Day limit", r.dayRoom), ("Total limit", r.totalRoom)].map { Limit(name: $0.0, room: $0.1, at: max(0, $0.1 / r.pipUsd), broken: r.riskUsd >= $0.1) }
        let near = limits.filter { $0.at <= gap * 1.8 }, far = limits.filter { $0.at > gap * 1.8 }, deep = max(gap, near.map(\.at).max() ?? 0)
        let number = pen.width(Fmt.price(entry, digits: digits), sheet.data), scale = number + (wide ? pen.width("Total limit") + 42 : 32)
        let x0 = sheet.pad, x1 = s.width - scale, y0: CGFloat = 14, y1 = s.height - 48
        guard y1 - y0 > 90, x1 - x0 > 120 else { return }
        // Handlen ligger øverst ved køb og nederst ved salg, som på et diagram
        let lead: CGFloat = 46, from = side > 0 ? y0 + lead : y1 - lead, to = side > 0 ? y1 - 14 : y0 + 14
        func y(_ p: Double) -> CGFloat { Draw.mix(from, to, p / deep) }
        func price(_ at: CGFloat) -> Double { entry - d * Double((at - from) / (to - from)) * deep * pip }
        func y(price p: Double) -> CGFloat { y((entry - p) * d / pip) }

        // Kursens skala
        let lo = price(y1), hi = price(y0), step = Profile.Plot.nice(hi - lo, max(2, Double(y1 - y0) / 56)), stop = y(pips), after = y(gap)
        var tags: [(y: CGFloat, price: String?, name: String, ink: Color, on: Bool)] = [(from, Fmt.price(entry, digits: digits), "Entry", QS.bone, true), (stop, Fmt.price(r.stopPx, digits: digits), "Stop", QS.bone, false), (after, nil, wide ? "Gap \(Fmt.number(LotCalc.stressStopR, digits: 1)) R" : "Gap", QS.text, false)]
        tags += near.map { (y($0.at), nil, wide ? $0.name : $0.name == "Day limit" ? "Day" : "Total", $0.broken ? QS.alarm : QS.bone, false) }
        for t in Profile.Plot.ticks(lo, hi, step) {
            let at = y(price: t)
            pen.h(at, x0, x1, Pen.grid)
            pen.h(at, x1, x1 + 5, QS.dim)
            if !tags.contains(where: { abs($0.y - at) < 20 }) { pen.text(Fmt.price(t, digits: digits), x1 + 11, at, QS.dim) }
        }
        pen.v(x1, y0, y1)

        // Lots på den vandrette akse. Den slutter på et rundt tal over de lots, der er regnet ud.
        let share: CGFloat = wide ? 0.58 : 0.6, w = (x1 - x0) * share, tick = Profile.Plot.nice(r.lots * 1.2, min(4, Double(w) / 72)), top = (r.lots * 1.05 / tick).rounded(.up) * tick
        func x(_ lots: Double) -> CGFloat { x0 + CGFloat(lots / top) * w }
        let bx = max(x0 + 2, x(r.lots))
        for v in Profile.Plot.ticks(0, top, tick) {
            pen.v(x(v), y1, y1 + 5, QS.dim)
            let word = Fmt.number(v, digits: max(2, Draw.digits(tick, max: 3))) + (v >= top - tick / 2 ? " lots" : "")
            pen.text(v == 0 ? "0" : word, x(v), y1 + 15, QS.dim, v == 0 ? .left : .middle)
        }
        pen.h(y1, x0, x1)

        // Grænserne
        for l in near {
            let at = y(l.at)
            pen.h(at, x0, x1, l.broken ? QS.alarm : QS.bone, 2)
        }
        // Et gap er ikke sket endnu, og derfor er kanten stiplet
        pen.hatch(CGRect(x: x0, y: min(stop, after), width: bx - x0, height: abs(after - stop)), Pen.faded)
        pen.v(bx, stop, after, QS.dim, dash: QS.ahead)
        pen.h(after, x0, x1, QS.dim, dash: QS.ahead)
        // Handlen
        let box = CGRect(x: x0, y: min(from, stop), width: bx - x0, height: abs(stop - from))
        pen.box(box, nil, fill: QS.bg)
        pen.hatch(box)
        for at in [from, stop] { pen.h(at, bx, x1, QS.edge); pen.h(at, x0, bx, QS.bone, 2) }
        pen.v(x0, from, stop, QS.bone); pen.v(bx, from, stop, QS.bone)
        // En brudt grænse må ikke gemme sig under entry eller stop
        for l in near where l.broken { pen.h(y(l.at), bx, x1, QS.alarm, 2) }

        // Mål
        pen.dimH(from - CGFloat(d) * 22, x0, bx, "\(Fmt.lots(r.lots)) lots", size: sheet.data)
        for x in [x0, bx] { pen.v(x, from - CGFloat(d) * 4, from - CGFloat(d) * 28, QS.dim) }
        let dx = min(bx + 54, x1 - (wide ? 150 : 40)), money = Fmt.money(-r.riskUsd)
        pen.dimV(dx, from, stop, ["\(Fmt.number(pips, digits: 1)) pips", "1 R"], below: side > 0)
        if wide { pen.dimV(dx + 92, from, after, [Fmt.money(-r.gapLoss), "in a gap"], QS.text, below: side > 0) }
        if box.width > pen.width(money, sheet.value) + 20, box.height > 26 {
            pen.text(money, box.midX, box.midY, QS.bone, size: sheet.value, .middle, on: QS.bg)
        } else { pen.text("\(money) at the stop", x0 + 4, stop + CGFloat(d) * 14, QS.bone, size: sheet.data, on: QS.bg) }
        for l in near where wide {
            let words = l.room <= 0 ? "\(l.name) broken" : "\(l.name), \(Fmt.money(l.room)) away"
            pen.text(words, x1 - 8, y(l.at) - CGFloat(d) * 12, l.broken ? QS.alarm : QS.text, .right, on: QS.bg)
        }

        // Mærkerne skubbes fra hinanden, når de ligger tæt
        let tall: CGFloat = 19, put = TradeChart.spread(tags.map { Double($0.y) }, gap: Double(tall) + 2, in: Double(y0)...Double(y1))
        for (t, at) in zip(tags, put) {
            let at = CGFloat(at), left = x1 + 8, frame = CGRect(x: left, y: (at - tall / 2).rounded() + 0.5, width: scale - 8 - sheet.pad, height: tall - 1)
            pen.line(CGPoint(x: x1, y: t.y), CGPoint(x: left, y: at), t.ink)
            pen.box(frame, t.on ? QS.bone : t.ink == QS.alarm ? QS.alarm : QS.edge, fill: t.on ? QS.bone : QS.bg)
            var q = left + 5
            if let p = t.price { q += pen.text(p, q, at, t.on ? QS.bg : QS.bone, size: sheet.data, medium: true) + 9 }
            if t.price == nil || wide { pen.text(t.name, q, at, t.on ? Color(hex: 0x333333) : t.ink) }
        }

        // Under tegningen: det, der ikke er en afstand
        let foot = "1 pip = \(Fmt.usd(r.pipUsd)), risk \(Fmt.pct(r.riskPct, digits: 2)) of the account", away = far.isEmpty ? "" : "Off the drawing: " + far.map { "\($0.name.lowercased()), \(Fmt.money($0.room)) away" }.joined(separator: ", ")
        pen.text(foot, x0, y1 + 34, QS.text)
        if x0 + pen.width(foot) + 24 + pen.width(away) < s.width - sheet.pad { pen.text(away, s.width - sheet.pad, y1 + 34, QS.dim, .right) }
    }
}

/// Pladsen til én grænse: grænsen til venstre, kontoen nu til højre, og hvad stoppet og et gap ville efterlade. Begge linjer har samme skala.
private struct LotRoom: View {
    let name: String
    let room, risk, gap, far: Double
    @Environment(\.sheet) private var sheet
    private var left: Double { room - risk }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 18) { head.frame(minWidth: 126, alignment: .leading); bar.frame(minWidth: 130, maxWidth: .infinity); rest.frame(minWidth: 246, alignment: .trailing) }
            VStack(alignment: .leading, spacing: 4) { HStack { head; Spacer(minLength: 8) }; bar; rest }
        }
        .frame(minHeight: 30)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name): room left \(Fmt.usd(room)). After the stop \(Fmt.usd(left)). After a gap \(Fmt.usd(room - gap)).\(left <= 0 ? " This trade can break the limit." : "")")
    }

    private var head: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(name).qsText(13).foregroundStyle(QS.text)
            Text(QS.minus(Fmt.money(room))).qsText(16).foregroundStyle(room <= 0 ? QS.alarm : QS.bone)
        }
        .lineLimit(1).fixedSize()
    }
    private var rest: some View {
        Text("\(Text("after the stop").foregroundStyle(QS.dim)) \(Text(QS.minus(Fmt.money(left))).foregroundStyle(left <= 0 ? QS.alarm : QS.bone))\(Text(", after a gap").foregroundStyle(QS.dim)) \(Text(QS.minus(Fmt.money(room - gap))).foregroundStyle(QS.bone))")
            .qsLabel().lineLimit(1).fixedSize()
    }
    private var bar: some View {
        Canvas { c, s in
            let pen = Pen(c: c, sheet: sheet), y: CGFloat = s.height / 2 - 6, tall: CGFloat = 12, k = (s.width - 8) / CGFloat(max(far, 1e-9))
            func x(_ v: Double) -> CGFloat { 3 + CGFloat(max(0, v)) * k }
            if room > 0 {
                let now = x(room), cut = x(left)
                pen.box(CGRect(x: 3, y: y, width: cut - 3, height: tall), nil, fill: Color(hex: 0xD6D6D6))
                pen.box(CGRect(x: 3, y: y, width: now - 3, height: tall), QS.dim)
                let lost = CGRect(x: cut, y: y, width: max(2, now - cut), height: tall)
                pen.box(lost, nil, fill: QS.bg)
                pen.hatch(lost, QS.bone, gap: 4)
                pen.box(lost, QS.bone)
                // Hvor et gap ville ende
                if room > gap { pen.v(x(room - gap), y - 5, y + tall + 5, QS.bg, 3); pen.v(x(room - gap), y - 5, y + tall + 5, QS.bone, dash: [3, 2]) }
            }
            pen.v(2, y - 5, y + tall + 5, left <= 0 ? QS.alarm : QS.bone, 4)
        }
        .frame(height: 24)
    }
}
