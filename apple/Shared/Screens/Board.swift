// Tavlen: én handel pr. række med samme spalter hele vejen ned. Bruges til signaler og åbne positioner.
import SwiftUI

struct Board<Rows: View>: View {
    let title: String
    var note: String?
    @ViewBuilder var rows: Rows
    var body: some View {
        Tile(padding: 0) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline) {
                    Text(title).qsText(15, .semibold).foregroundStyle(QS.ink).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 12)
                    if let note { Text(note).qsNum(13).foregroundStyle(QS.mute) }
                }
                .padding(.top, 14)
                .padding(.bottom, 2)
                rows
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 4)
        }
    }
}

/// Mac: hvem, skala, resultat på én linje. iPhone: skalaen får sin egen linje. En besked står altid nederst i rækken.
struct BoardRow<Main: View, Remark: View>: View {
    @Environment(\.qsSpace) private var space
    @Environment(\.dynamicTypeSize) private var typeSize
    let sym: String
    let side: Int
    var held = false
    /// Står efter parret, fx "0.20 lots"
    var size: String?
    let facts: [(name: String, value: String)]
    let ladder: PriceLadder
    /// Lille tal under resultatet, fx R
    var sub: String?
    @ViewBuilder var main: Main
    @ViewBuilder var remark: Remark

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if space == .narrow {
                VStack(spacing: 3) {
                    if typeSize.isAccessibilitySize {
                        Split { name } b: { main }
                    } else {
                        // Resultatet må krympe lidt på den smalleste iPhone i stedet for at falde ned på næste linje
                        HStack(alignment: .firstTextBaseline, spacing: 8) { name; Spacer(minLength: 0); main }
                    }
                    Split(align: .firstTextBaseline) { Facts(items: facts) } b: { under }
                }
                ladder
            } else {
                HStack(alignment: .center, spacing: space == .wide ? 32 : 20) {
                    VStack(alignment: .leading, spacing: 3) { name; Facts(items: facts) }.frame(width: space == .wide ? 270 : 230, alignment: .leading)
                    ladder.frame(maxWidth: .infinity)
                    VStack(alignment: .trailing, spacing: 0) { main; under }.frame(width: space == .wide ? 130 : 110, alignment: .trailing)
                }
            }
            remark
        }
        .padding(.vertical, 13)
        .accessibilityElement(children: .combine)
    }

    private var name: some View {
        HStack(alignment: .firstTextBaseline, spacing: 7) {
            SideTag(side: side, size: 15, held: held)
            Text(sym).qsText(18, .bold).foregroundStyle(QS.ink)
            if let size { Text(size).qsNum(14).foregroundStyle(QS.text) }
        }
        .fixedSize()
    }

    @ViewBuilder private var under: some View { if let sub { Text(sub).qsNum(14).foregroundStyle(QS.text) } }
}

struct PositionsBoard: View {
    let account: DashboardAccount

    var body: some View {
        if let all = account.positions.value, !all.isEmpty {
            Board(title: "Open positions", note: account.buffer.value.map { "\($0.slotsUsed) of \($0.maxOpen) allowed" }) {
                ForEach(Array(all.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Hairline() }
                    row(p)
                }
            }
        } else {
            MessageTile(title: "Open positions", text: account.positions.text ?? "No open positions", isError: account.positions.isError)
        }
    }

    private func row(_ p: PositionItem) -> some View {
        let act = p.status != "hold", why = ServerText.english(p.why)
        let order = p.status == "stop" ? "Check the stop. " : act ? "Close it. " : ""
        return BoardRow(sym: p.sym, side: p.side, held: true, size: "\(Fmt.lots(p.lots)) lots",
                        // Serveren sender enten en dag eller et fuldt tidspunkt
                        facts: [("Risk", QS.money(p.riskUsd)), ("Opened", Fmt.day(String(p.openedAt.prefix(10))))],
                        ladder: PriceLadder(side: p.side, digits: Pairs.digits(p.sym), stop: p.stopPx, entry: p.entryPx, now: p.nowPx, entryName: "Entry", alert: act),
                        sub: p.pnlUsd == nil ? nil : p.r.map { Fmt.r($0) }) {
            if let pnl = p.pnlUsd {
                Text(QS.money(pnl, plus: true)).qsNum(22, .bold).foregroundStyle(QS.pnl(pnl)).lineLimit(1).minimumScaleFactor(0.6).qsRoll(pnl)
            } else {
                Text("No price now").qsText(14).foregroundStyle(QS.text)
            }
        } remark: {
            if act || !why.isEmpty {
                Note(symbol: act ? "xmark.circle.fill" : p.exitAtClose ? "clock" : "arrow.turn.down.right", text: order + why, color: act || p.exitAtClose ? QS.ochre : QS.text)
            }
        }
    }
}

struct SignalsBoard: View {
    @Environment(\.accessibilityReduceMotion) private var still
    let signals: [SignalToday]
    let account: DashboardAccount?

    var body: some View {
        let rows = sorted
        Board(title: "Signals", note: account?.name) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { i, s in
                VStack(spacing: 0) { if i > 0 { Hairline() }; row(s, mine(s)) }.transition(still ? .identity : .opacity)
            }
        }
        .animation(still ? nil : .smooth(duration: 0.4), value: rows.map(\.id))
    }

    private func mine(_ s: SignalToday) -> AccountSignal? { account?.signals.value?.first { $0.sym == s.sym && $0.side == s.side } }

    /// Serverens rækkefølge: 1 først, 0 (ikke relevant) sidst
    private var sorted: [SignalToday] {
        func key(_ s: SignalToday) -> Int { mine(s).map { $0.rank > 0 ? $0.rank : 999 } ?? 1000 }
        return signals.enumerated().sorted { (key($0.element), $0.offset) < (key($1.element), $1.offset) }.map(\.element)
    }

    private func row(_ s: SignalToday, _ m: AccountSignal?) -> some View {
        let usable = m.map { !$0.taken && $0.sizingOk && $0.clash == nil } ?? false
        let risk = m.flatMap { $0.sizingOk ? [("Risk", QS.money($0.riskUsd))] : nil } ?? []
        return BoardRow(sym: s.sym, side: s.side, facts: risk + (s.timeStopDay.map { [("Out by", Fmt.day($0))] } ?? []),
                        ladder: PriceLadder(side: s.side, digits: s.digits, stop: s.stop, entry: s.entryRef, exit: s.tpZone)) {
            if let m, m.sizingOk {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(Fmt.lots(m.lots)).qsNum(26, .bold).foregroundStyle(usable ? QS.ink : QS.mute).qsRoll(m.lots)
                    Text("lots").qsText(14).foregroundStyle(QS.text)
                }
            } else {
                Text("No lots").qsText(14).foregroundStyle(QS.text)
            }
        } remark: {
            VStack(alignment: .leading, spacing: 4) {
                if let m {
                    if m.taken { Note(symbol: "checkmark.circle.fill", text: "Taken on this account", color: QS.up) }
                    if !m.sizingOk { Note(symbol: "minus.circle", text: "Skip. The buffer is too small for the smallest lot.", color: QS.ochre) }
                    if let c = m.clash { Note(symbol: "minus.circle", text: "Skip. You already have a trade the same way in \(c).", color: QS.ochre) }
                    if usable { Note(symbol: "arrow.right.circle.fill", text: m.rank == 1 ? "Take this one first" : m.rank > 1 ? "Number \(m.rank) in line" : "Not taken yet", color: QS.ink) }
                    if m.gapAdjusted { Note(symbol: "arrow.left.and.right", text: "Lots reduced because the price has moved since the signal.") }
                } else if let a = account?.signals {
                    SectionMessage(text: a.text ?? "The server has not sized this for the account.", isError: a.isError)
                }
            }
        }
    }
}
