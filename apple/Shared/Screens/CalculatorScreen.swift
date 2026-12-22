// Lotberegner: samme felter som src/components/calc/LotCalculator.tsx. Regner kun lokalt og gemmer intet.
import SwiftUI

struct CalculatorScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var type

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
            let narrow = g.size.width < 620
            // Ved meget stor tekst ville et fast svar dække felterne. Så ruller det med.
            let pinned = narrow && !type.isAccessibilitySize
            VStack(spacing: 0) {
                // På iPhone står svaret fast øverst, så det kan ses, mens du taster
                if pinned {
                    answer(g.size.width).padding(.bottom, 14)
                    Hairline()
                }
                ScrollViewReader { scroll in
                    Page { size in
                        if !pinned { answer(size.width).id(Self.top) }
                        Deck {
                            Panel("Order") { inputs(narrow ? 2 : size.width < 960 ? 3 : 4) }
                            if let r = result { Panel("Risk") { Telemetry(sheet(r)) } }
                            Note("Check the price in MT5 before you order. Swap and commission are not in the risk at the stop.")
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
        .qsScreen(Screen.calculator.title)
        .onChange(of: model.selectedAccount?.id) { lost = nil; balance = nil; size = nil; risk = nil; dayPct = nil }
        .onChange(of: model.wantedPair, initial: true) { _, wanted in
            guard let wanted else { return }
            if Pairs.find(wanted) != nil, wanted != sym { pick(wanted) }
            model.wantedPair = nil
        }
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

    // MARK: Svaret

    private func answer(_ width: CGFloat) -> some View {
        let r = result, wide = width >= 620, bad = r.map { $0.status != .ok } ?? false
        // Mens tastaturet er fremme på iPhone, fylder svaret mindre
        let small = !wide && focus != nil
        let lots = Verdict(word: r.map { Fmt.lots($0.lots) } ?? "Lots", sentence: "", urgent: r?.status == .breach || r?.status == .tooSmall, breach: r?.status == .breach)
        let word = HStack(alignment: .lastTextBaseline, spacing: 10) {
            VerdictWord(verdict: lots, size: wide ? 76 : width * (small ? 0.12 : 0.18)).opacity(r == nil ? 0.5 : 1)
            if r != nil { Text("lots").qsText(17, .semibold).foregroundStyle(QS.dim).fixedSize() }
        }
        .accessibilityElement(children: .combine)
        let text = VStack(alignment: .leading, spacing: 4) {
            if let r {
                Text("\(Fmt.side(side)) \(sym), stop at \(Fmt.price(r.stopPx, digits: pair.digits)).").qsText(wide ? 17 : 15, .medium)
                Text(Self.verdict(r.status)).qsText(wide ? 17 : 15, .medium).foregroundStyle(r.status == .breach ? QS.down : bad ? QS.amber : QS.dim)
            } else if let missing {
                Text(missing).qsText(wide ? 17 : 15, .medium).foregroundStyle(QS.amber)
            } else if let wrong {
                Text(wrong).qsText(wide ? 17 : 15, .medium).foregroundStyle(QS.amber)
            } else {
                Text("Fill in every empty field to see how many lots to trade.").qsText(wide ? 17 : 15, .medium)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        return VStack(alignment: .leading, spacing: wide ? 22 : 14) {
            if wide {
                HStack(alignment: .center, spacing: 28) {
                    word.frame(minWidth: 300, alignment: .leading)
                    text.frame(maxWidth: .infinity, alignment: .leading)
                }
            } else {
                word
                text
            }
            if let r, !small { RoomTape(room: min(r.dayRoom, r.totalRoom), daily: r.dayRoom <= r.totalRoom, risk: r.riskUsd, gap: r.gapLoss) }
        }
        .padding(.top, wide ? 22 : 14)
        .padding(.horizontal, wide ? 24 : 16)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func sheet(_ r: LotCalc.Result) -> [TelemetryRow] {
        [TelemetryRow("Stop price", Fmt.price(r.stopPx, digits: pair.digits)), TelemetryRow("Risk at the stop, \(Fmt.pct(r.riskPct, digits: 2))", QS.money(r.riskUsd)), TelemetryRow("Value per pip", QS.money(r.pipUsd)),
         TelemetryRow("Loss in a gap, 2.2R", QS.money(r.gapLoss)), TelemetryRow("Room today if every stop is hit", QS.money(r.dayRoom)), TelemetryRow("Room to the floor if every stop is hit", QS.money(r.totalRoom))]
    }

    // MARK: Felter

    private func inputs(_ columns: Int) -> some View {
        VStack(alignment: .leading, spacing: 22) {
            if let all = model.dashboard?.signals.value, !all.isEmpty {
                VStack(alignment: .leading, spacing: 5) {
                    Text("Fill in from a signal").qsText(12, .medium).foregroundStyle(QS.dim)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) { ForEach(all) { signalButton($0) } }
                    }
                }
            }
            if buffer == nil, let s = model.selectedAccount?.buffer { Missing("Buffer", s) }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 14, alignment: .topLeading), count: type.isAccessibilitySize ? 1 : columns), alignment: .leading, spacing: 20) {
                labeled("Pair", framed: true) {
                    Menu {
                        Picker("Pair", selection: Binding(get: { sym }, set: pick)) { ForEach(Pairs.all) { Text($0.sym).tag($0.sym) } }.pickerStyle(.inline).labelsHidden()
                    } label: {
                        HStack(spacing: 7) {
                            Text(sym).qsMono(17, .semibold)
                            Spacer(minLength: 0)
                            Image(systemName: "chevron.down").qsText(12, .bold).foregroundStyle(QS.dim)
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
                field("Lost today in $", edit($lost, lostText), .lost, hint: hint(lost), reset: reset($lost))
                labeled("Daily loss limit in %") { Choice(name: "Daily loss limit in percent", options: dayOptions.map { ($0, Fmt.number($0, digits: $0 == $0.rounded() ? 0 : 1)) }, chosen: usedDayPct) { dayPct = $0 } }
                field("Balance in $", edit($balance, balanceText), .balance, hint: hint(balance), reset: reset($balance))
                field("Account size in $", bind($size, sizeText), .size)
            }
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
    private func hint(_ e: CalcPrefill.Edit?) -> String { !own(e) && server.limits != nil ? "From the server, counts open trades at their stops." : "Count open trades at their stops." }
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
            Text("\(Text(Fmt.side(s.side)).foregroundStyle(QS.side(s.side))) \(s.sym)").qsMono(13, .semibold)
        }
        .buttonStyle(EdgeStyle())
        .accessibilityLabel("Fill in \(Fmt.side(s.side).lowercased()) \(s.sym)")
    }

    /// Nyt par: den gamle kurs og det gamle stop gælder ikke længere
    private func pick(_ s: String) { sym = s; entry = ""; pips = ""; rate = "" }

    private func bind(_ own: Binding<String?>, _ shown: String) -> Binding<String> { Binding(get: { shown }, set: { if $0 != shown { own.wrappedValue = $0 } }) }

    /// Navnet og værdien i en ramme. Rammen bliver lys, når feltet er aktivt.
    private func labeled(_ title: String, on: Bool = false, framed: Bool = false, hint: String? = nil, reset: (() -> Void)? = nil, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).qsText(12, .medium).foregroundStyle(QS.dim).lineLimit(1).minimumScaleFactor(0.85)
            content().padding(.horizontal, framed ? 11 : 0).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .background { if framed { RoundedRectangle(cornerRadius: QS.corner).fill(QS.base) } }
                .overlay { if framed { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(on ? QS.bone : QS.rule).allowsHitTesting(false) } }
            if let hint { Text(hint).qsText(12).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true) }
            if let reset {
                Button(action: reset) { Text("Use server value").qsText(13, .semibold).underline().frame(minHeight: 44).contentShape(Rectangle()) }
                    .buttonStyle(PressStyle())
                    .accessibilityLabel("Use server value for \(title)")
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func field(_ title: String, _ text: Binding<String>, _ id: Field, hint: String? = nil, reset: (() -> Void)? = nil) -> some View {
        labeled(title, on: focus == id, framed: true, hint: hint, reset: reset) {
            // Et gråt 0 kunne læses som "intet tabt"
            TextField(title, text: text, prompt: Text(id == .lost || id == .balance ? "Missing" : "0").foregroundStyle(QS.dim.opacity(0.8)))
                .textFieldStyle(.plain)
                .qsMono(17, .semibold)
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
        case .ok: "Within both loss limits, even with a 1R gap."
        case .gap: "The stop stays within the limit, but a 1R gap past the stop can break it."
        case .breach: "Stop. This trade can break a loss limit. Lower the risk or do not trade."
        case .tooSmall: "The smallest lot (0.01) risks more than your amount at this stop distance."
        }
    }

    // MARK: Tal

    private static func round4(_ x: Double) -> Double { (x * 10_000).rounded() / 10_000 }
}

/// Pladsen, der er tilbage, på en lige skala: grænsen til venstre, kontoen nu til højre, og hvor stoppet og et gap ville efterlade den.
private struct RoomTape: View {
    let room: Double
    let daily: Bool
    let risk: Double
    let gap: Double

    private nonisolated static func at(_ v: Double, of room: Double) -> Double { room > 0 ? max(0, min(1, v / room)) : 0 }

    var body: some View {
        VStack(spacing: 5) {
            Canvas { c, s in
                let mid = s.height / 2, size: CGFloat = 6, plane = s.width - AircraftMark.nose * size
                func x(_ v: Double) -> CGFloat { 1.5 + CGFloat(Self.at(v, of: room)) * (plane - 1.5) }
                if room > 0 {
                    let raw = room / 40, ten = pow(10, Foundation.floor(log10(raw))), step = ten * ([1, 2, 5].first { $0 * ten >= raw } ?? 10)
                    for k in 1...80 {
                        let v = Double(k) * step, h: CGFloat = k % 10 == 0 ? 9 : 4.5
                        guard x(v) < plane - AircraftMark.tail * size - 4 else { break }
                        c.fill(Path(CGRect(x: x(v) - 0.5, y: mid - h, width: 1, height: h * 2)), with: .color(v <= room - risk ? QS.faint : QS.bone.opacity(0.9)))
                    }
                }
                c.fill(Path(CGRect(x: 0, y: mid - 12, width: 3, height: 24)), with: .color(QS.down))
                if room > gap { c.fill(Path(CGRect(x: x(room - gap) - 0.75, y: mid - 12, width: 1.5, height: 24)), with: .color(QS.bone)) }
                if room > risk { c.fill(Path(CGRect(x: x(room - risk) - 1.5, y: mid - 12, width: 3, height: 24)), with: .color(QS.bone)) }
                c.fill(AircraftMark.path(at: CGPoint(x: plane, y: mid), size: size), with: .color(room > 0 ? QS.bone : QS.down))
            }
            .frame(height: 26)
            TapeLabels {
                label(daily ? "Day limit" : "Floor", nil, QS.down).layoutValue(key: Spot.self, value: 0)
                label("After a gap", room - gap, room > gap ? QS.dim : QS.down).layoutValue(key: Spot.self, value: Self.at(room - gap, of: room))
                label("After the stop", room - risk, room > risk ? QS.dim : QS.down).layoutValue(key: Spot.self, value: Self.at(room - risk, of: room))
                label("Room left", room, room > 0 ? QS.dim : QS.down).layoutValue(key: Spot.self, value: 1)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Room left with open trades at their stops \(QS.money(room)). After the stop \(QS.money(room - risk)). After a gap \(QS.money(room - gap)).")
    }

    private func label(_ name: String, _ value: Double?, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(QS.money(value ?? 0)).qsMono(12, .semibold)
            Text(name).qsText(11, .medium).foregroundStyle(color)
        }
        .fixedSize()
    }
}
