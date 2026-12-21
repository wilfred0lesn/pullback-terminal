// Lotberegner: samme felter som src/components/calc/LotCalculator.tsx. Regner kun lokalt og gemmer intet.
import SwiftUI

struct CalculatorScreen: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dynamicTypeSize) private var typeSize

    @State private var sym = "EURUSD"
    @State private var side = 1
    @State private var entry = ""
    @State private var pips = ""
    @State private var rate = ""
    @State private var lost = "0"
    // nil = følg den valgte konto; tekst = brugeren har selv skrevet
    @State private var balance: String?
    @State private var size: String?
    @State private var risk: String?
    @State private var dayPct: Double?
    @State private var signalId: String?
    @FocusState private var focus: Field?

    private enum Field: Hashable, CaseIterable { case entry, pips, rate, balance, size, risk, lost }

    private var pair: Pair { Pairs.find(sym) ?? Pairs.all[0] }
    private var buffer: AccountBuffer? { model.selectedAccount?.buffer.value }

    private var balanceText: String { balance ?? buffer.map { Self.plain($0.balanceUsd) } ?? "" }
    private var sizeText: String { size ?? buffer.map { Self.plain($0.acctSize) } ?? "" }
    private var riskText: String {
        risk ?? buffer.map { Self.plain($0.riskPerNewTradeUsd) } ?? Fmt.parseMoney(sizeText).map { Self.plain($0 * 0.005) } ?? ""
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
              let s = Fmt.parseMoney(sizeText), let l = Fmt.parseMoney(lost),
              let usd = LotCalc.usdPerUnitFromPrice(sym, e) ?? Fmt.parse(rate) else { return nil }
        return LotCalc.calc(.init(sym: sym, side: side, entry: e, stopPips: p, riskUsd: r, usdPerUnit: usd, balance: b, acctSize: s,
                                  dayLossPct: usedDayPct, maxLossPct: maxPct, lostToday: l))
    }

    var body: some View {
        GeometryReader { g in
            let wide = g.size.width >= 820
            Page(maxWidth: 1180) {
                if wide {
                    TileRow {
                        inputs.tileWeight(1.5)
                        output
                    }
                } else {
                    inputs
                    output
                }
            }
            #if os(iOS)
            .scrollDismissesKeyboard(.interactively)
            #endif
            // På smal skærm følger resultatet med, mens du taster
            .safeAreaInset(edge: .bottom, spacing: 0) { if !wide { bar } }
        }
        .qsScreen(Screen.calculator.title)
        .onChange(of: model.selectedAccount?.id) { balance = nil; size = nil; risk = nil; dayPct = nil }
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

    // MARK: Felter

    private var inputs: some View {
        VStack(spacing: TileShape.gap) {
            group("Trade") {
                if let all = model.dashboard?.signals.value, !all.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Fill in from a signal").qsText(13).foregroundStyle(QS.text)
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) { ForEach(all) { signalButton($0) } }
                        }
                    }
                }
                pairOf(
                    labeled("Pair") {
                        Picker("Pair", selection: Binding(get: { sym }, set: pick)) { ForEach(Pairs.all) { Text($0.sym).tag($0.sym) } }
                            .labelsHidden()
                            .pickerStyle(.menu)
                            .tint(QS.ink)
                    },
                    labeled("Direction") {
                        Picker("Direction", selection: $side) { Text("Buy").tag(1); Text("Sell").tag(-1) }
                            .labelsHidden()
                            .pickerStyle(.segmented)
                    }
                )
                pairOf(field("Entry price", $entry, .entry), field("Stop in pips", $pips, .pips))
                if needsRate {
                    field("Dollars for 1 \(pair.quote)", $rate, .rate, hint: rateHint)
                }
            }
            group("Account", aside: model.selectedAccount?.name) {
                if buffer == nil, let s = model.selectedAccount?.buffer, let m = s.text {
                    SectionMessage(text: m, isError: s.isError)
                    Text("Type the numbers yourself.").qsText(14)
                }
                pairOf(field("Balance in $", bind($balance, balanceText), .balance), field("Account size in $", bind($size, sizeText), .size))
                pairOf(field("Risk in $", bind($risk, riskText), .risk), labeled("Risk as % of account") {
                    HStack(spacing: 6) {
                        ForEach([0.25, 0.5, 1], id: \.self) { p in
                            Chip(title: Fmt.pct(p, digits: p == 0.25 ? 2 : p == 0.5 ? 1 : 0), stretch: true) {
                                if let s = Fmt.parseMoney(sizeText) { risk = Self.plain(s * p / 100) }
                            }
                            .disabled((Fmt.parseMoney(sizeText) ?? 0) <= 0)
                        }
                    }
                })
                pairOf(field("Lost today in $", $lost, .lost, hint: serverRoom), labeled("Daily loss limit") {
                    Picker("Daily loss limit", selection: Binding(get: { usedDayPct }, set: { dayPct = $0 })) {
                        ForEach(dayOptions, id: \.self) { Text(Fmt.pct($0, digits: $0 == $0.rounded() ? 0 : 1)).tag($0) }
                    }
                    .labelsHidden()
                    .pickerStyle(.segmented)
                })
            }
        }
    }

    private func group(_ title: String, aside: String? = nil, @ViewBuilder _ content: () -> some View) -> some View {
        Tile {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .firstTextBaseline) {
                    Text(title).qsText(17, .semibold).foregroundStyle(QS.ink).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 8)
                    if let aside { Text(aside).qsText(14).foregroundStyle(QS.mute) }
                }
                content()
            }
        }
    }

    private var dayOptions: [Double] { Array(Set([5, 3, accountDayPct ?? 5])).sorted(by: >) }
    private var serverRoom: String { model.selectedAccount?.limits.value.map { "Include open trades. Server: \(QS.money($0.dailyLossRoomUsd)) left" } ?? "Include open trades" }
    private var rateHint: String {
        ["JPY", "CHF", "CAD"].contains(pair.quote) ? "1 divided by the USD\(pair.quote) price in MT5" : "The \(pair.quote)USD price in MT5"
    }

    private func signalButton(_ s: SignalToday) -> some View {
        Button {
            pick(s.sym)
            side = s.side
            entry = Fmt.price(s.entryRef, digits: s.digits)
            pips = Fmt.price(s.dist / s.pip, digits: 1) // samme decimaltegn som kursen
            signalId = s.id
        } label: {
            HStack(spacing: 8) { SideTag(side: s.side, size: 14); Text(s.sym).qsText(14, .medium).foregroundStyle(QS.ink) }
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .background(QS.line, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(signalId == s.id ? QS.side(s.side) : .clear, lineWidth: 1.5))
                .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel("Fill in \(Fmt.side(s.side).lowercased()) \(s.sym)")
    }

    /// Nyt par: den gamle kurs og det gamle stop gælder ikke længere
    private func pick(_ s: String) { sym = s; entry = ""; pips = ""; rate = ""; signalId = nil }

    private func bind(_ own: Binding<String?>, _ shown: String) -> Binding<String> { Binding(get: { shown }, set: { if $0 != shown { own.wrappedValue = $0 } }) }

    private func pairOf(_ a: some View, _ b: some View) -> some View {
        // Ved meget stor skrift er der ikke plads til to felter ved siden af hinanden
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14)) : AnyLayout(HStackLayout(alignment: .top, spacing: 14))
        return layout { a; b }.fixedSize(horizontal: false, vertical: true)
    }

    private func labeled(_ title: String, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).qsText(13).foregroundStyle(QS.text).lineLimit(1).minimumScaleFactor(0.85)
            content().frame(minHeight: 44)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func field(_ title: String, _ text: Binding<String>, _ id: Field, hint: String? = nil) -> some View {
        labeled(title) {
            VStack(alignment: .leading, spacing: 5) {
                TextField(title, text: text, prompt: Text("0").foregroundStyle(QS.mute.opacity(0.5)))
                    .textFieldStyle(.plain)
                    .qsNum(18, .medium)
                    .foregroundStyle(QS.ink)
                    .focused($focus, equals: id)
                    .onSubmit { next(id) }
                    .submitLabel(.next)
                    #if os(iOS)
                    .keyboardType(.decimalPad)
                    #endif
                    .padding(.horizontal, 12)
                    .frame(minHeight: 44)
                    .background(QS.bg, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(focus == id ? QS.slate : QS.line2))
                if let hint { Text(hint).qsText(12).foregroundStyle(QS.mute).fixedSize(horizontal: false, vertical: true) }
            }
        }
    }

    private func next(_ id: Field) {
        let order = Field.allCases.filter { $0 != .rate || needsRate }
        focus = order.firstIndex(of: id).flatMap { $0 + 1 < order.count ? order[$0 + 1] : nil }
    }

    // MARK: Resultat

    @ViewBuilder private var output: some View {
        if let r = result {
            Tile(tint: r.status == .ok ? nil : Self.color(r.status), padding: 22) {
                VStack(alignment: .leading, spacing: 20) {
                    Split(align: .center) {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(alignment: .firstTextBaseline, spacing: 7) {
                                Text(Fmt.lots(r.lots)).qsNum(56, .bold).foregroundStyle(QS.ink)
                                Text("lots").qsText(20).foregroundStyle(QS.text)
                            }
                            HStack(spacing: 7) { SideTag(side: side); Text(sym).qsText(15, .semibold).foregroundStyle(QS.ink) }
                        }
                    } b: { ring(r) }
                    Note(symbol: Self.symbol(r.status), text: Self.verdict(r.status), color: Self.color(r.status))
                    VStack(spacing: 12) {
                        ValueRow(label: "Stop price", value: Fmt.price(r.stopPx, digits: pair.digits))
                        ValueRow(label: "Risk at the stop", value: "\(QS.money(r.riskUsd)), \(Fmt.pct(r.riskPct, digits: 2))")
                        ValueRow(label: "Value per pip", value: QS.money(r.pipUsd))
                        ValueRow(label: "Loss in a gap (2.2R)", value: QS.money(r.gapLoss))
                        ValueRow(label: "Room today", value: QS.money(r.dayRoom))
                        ValueRow(label: "Room in total", value: QS.money(r.totalRoom))
                    }
                    foot
                }
            }
        } else {
            Tile(padding: 22) {
                VStack(alignment: .leading, spacing: 12) {
                    Text("How many lots?").qsText(28, .bold).foregroundStyle(QS.ink)
                    Text("Fill in every field with a number above 0.").qsText(16).fixedSize(horizontal: false, vertical: true)
                    foot
                }
            }
        }
    }

    /// Hvor stor en del af den mindste plads stoppet bruger. Dæmpet: ved et gap.
    @ViewBuilder private func ring(_ r: LotCalc.Result) -> some View {
        let room = min(r.dayRoom, r.totalRoom)
        if room > 0 {
            let share = r.riskUsd / room
            RingGauge(share: share, outline: r.gapLoss / room, color: r.status == .breach ? QS.down : r.status == .ok ? QS.calm : QS.ochre, line: 9) {
                VStack(spacing: 0) {
                    Text(Fmt.share(share)).qsNum(20, .bold).foregroundStyle(QS.ink).lineLimit(1).minimumScaleFactor(0.5)
                    Text("of room").qsText(12).foregroundStyle(QS.text)
                }
            }
            .frame(width: 104, height: 104)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("The stop uses \(Fmt.share(share)) of the room you have left")
        }
    }

    private var foot: some View {
        Text("Check the price in MT5 before you order. Swap and commission are not in the risk at the stop.").qsText(13).foregroundStyle(QS.mute).fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private var bar: some View {
        if let r = result {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text("\(Fmt.lots(r.lots)) lots").qsNum(22, .bold).foregroundStyle(QS.ink)
                Spacer(minLength: 0)
                Text(Self.short(r.status)).qsText(14, .semibold).foregroundStyle(Self.color(r.status))
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 13)
            .qsFloating()
            .padding(.horizontal, 14)
            .padding(.bottom, 8)
            .accessibilityElement(children: .combine)
        }
    }

    private static func color(_ s: LotCalc.Status) -> Color { s == .ok ? QS.up : s == .breach ? QS.down : QS.ochre }
    private static func symbol(_ s: LotCalc.Status) -> String { s == .ok ? "checkmark.circle.fill" : s == .breach ? "xmark.octagon.fill" : "exclamationmark.triangle.fill" }

    private static func short(_ s: LotCalc.Status) -> String {
        switch s {
        case .ok: "Within both limits"
        case .gap: "A gap can break the limit"
        case .breach: "Can break a loss limit"
        case .tooSmall: "Below the smallest lot"
        }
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
    /// Uden tusindpunktum, så teksten kan rettes direkte
    private static func plain(_ x: Double) -> String { Fmt.number(x, digits: x == x.rounded() ? 0 : 2, grouped: false) }
}
