// En handel eller et signal: parnavnet, båndet og én sætning. Bruges på Overblik og Signaler.
import SwiftUI

struct PositionRow: View {
    let position: PositionItem
    /// Kontoens navn, når handlen ikke hører til den valgte konto
    var account: String?
    @Environment(\.qsRoom) private var room

    var body: some View {
        let p = position, wide = room != .narrow
        VStack(alignment: .leading, spacing: 8) {
            TradeHead(sym: p.sym, size: 20, account: account) {
                Text("\(p.side >= 0 ? "Bought" : "Sold") \(Fmt.lots(p.lots))").qsText(wide ? 15 : 13, .medium).foregroundStyle(QS.side(p.side))
            } value: {
                if let pnl = p.pnlUsd {
                    Text(QS.money(pnl, plus: true)).qsMono(wide ? 20 : 18, .bold).foregroundStyle(QS.sign(pnl)).fixedSize()
                } else {
                    Text("No price now").qsText(13, .medium).foregroundStyle(QS.dim).fixedSize()
                }
            }
            TradeTape(side: p.side, digits: Pairs.digits(p.sym), stop: p.stopPx, entry: p.entryPx, now: p.nowPx)
            // Skal handlen lukkes, eller sker det måske ved close, står grunden allerede i sætningerne øverst
            let why = p.status == "hold" && !p.exitAtClose ? ServerText.english(p.why) : ""
            if !why.isEmpty {
                Text(why).qsText(13, .medium).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct SignalRow: View {
    let signal: SignalToday
    let account: DashboardAccount?
    /// På Signaler er lots det største tal, fordi det er det, der skal tastes i MT5
    var large = false
    /// Skriv kontoens navn, når signalet er til en anden konto end den valgte
    var named = false
    @Environment(\.qsRoom) private var room

    private var mine: AccountSignal? { account?.signals.value?.first { $0.sym == signal.sym && $0.side == signal.side } }

    var body: some View {
        let s = signal, m = mine, wide = room != .narrow
        let usable = account?.canTake(s) ?? false
        VStack(alignment: .leading, spacing: 8) {
            TradeHead(sym: s.sym, size: large ? 26 : 20, account: named ? account?.name : nil) {
                Text(Fmt.side(s.side)).qsText(large || wide ? 15 : 13, .medium).foregroundStyle(QS.side(s.side))
            } value: {
                if let m, m.sizingOk {
                    Text(Fmt.lots(m.lots)).qsMono(large && usable ? 34 : 20, .bold).foregroundStyle(usable ? QS.bone : QS.dim).fixedSize()
                    Text("lots").qsText(13, .medium).foregroundStyle(QS.dim).fixedSize()
                } else {
                    Text("No lots").qsText(13, .medium).foregroundStyle(QS.dim).fixedSize()
                }
            }
            TradeTape(side: s.side, digits: s.digits, stop: s.stop, entry: s.entryRef, exit: s.tpZone, held: false)
            if large { Text(sentence(m)).qsText(wide ? 15 : 14, .medium).foregroundStyle(usable ? QS.bone : QS.dim).fixedSize(horizontal: false, vertical: true) }
        }
        .accessibilityElement(children: .combine)
    }

    private func sentence(_ m: AccountSignal?) -> String {
        guard let m else { return account?.signals.text ?? "The server has not sized this for the account." }
        var s: [String] = []
        if m.taken { s.append("Taken on this account.") } else if account?.limitReached == true { s.append("Skip it. The loss limit is reached.") } else if !m.sizingOk { s.append("Skip it. The buffer is too small for the smallest lot.") } else if let c = m.clash {
            s.append("Skip it. You already have a trade the same way in \(c).")
        } else { s.append(m.rank == 1 ? "Take this one first." : m.rank > 1 ? "Number \(m.rank) in line." : "Not taken yet.") }
        if m.sizingOk { s.append("The risk is \(QS.money(m.riskUsd))" + (signal.timeStopDay.map { ", and it must be out by \(Fmt.day($0))." } ?? ".")) }
        if m.gapAdjusted { s.append("Lots are reduced because the price has moved since the signal.") }
        return s.joined(separator: " ")
    }
}

/// Parnavnet, retningen og tallet. Er der ikke plads på én linje, fx ved meget stor tekst, får tallet sin egen: det må aldrig blive kortet af.
private struct TradeHead<Side: View, Value: View>: View {
    let sym: String
    let size: CGFloat
    /// Står kun, når handlen er på en anden konto end den valgte
    let account: String?
    @ViewBuilder let side: Side
    @ViewBuilder let value: Value

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 9) {
                    Text(sym).qsVoice(size).fixedSize()
                    side.fixedSize()
                    Spacer(minLength: 12)
                    value
                }
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        Text(sym).qsVoice(size).fixedSize()
                        side.fixedSize()
                    }
                    number
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(sym).qsVoice(size)
                    side
                    number
                }
            }
            if let account { Text("On \(account)").qsText(13, .medium).foregroundStyle(QS.dim) }
        }
    }

    private var number: some View { HStack(alignment: .firstTextBaseline, spacing: 9) { value } }
}

extension [SignalToday] {
    /// Serverens rækkefølge for kontoen: 1 først, 0 (ikke relevant) sidst
    func ranked(for a: DashboardAccount?) -> [SignalToday] {
        func key(_ s: SignalToday) -> Int { a?.signals.value?.first { $0.sym == s.sym && $0.side == s.side }.map { $0.rank > 0 ? $0.rank : 999 } ?? 1000 }
        return enumerated().sorted { (key($0.element), $0.offset) < (key($1.element), $1.offset) }.map(\.element)
    }
}

/// Hvad signalerne bygger på, og hvornår serveren ser efter igen
struct CheckedLine: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let f = model.dashboard?.freshness.value {
            let checked = f.lastRefreshOk.map { " Checked \(Self.when($0.date))." } ?? ""
            let next = f.nextCron.map { " Next check \(Self.when(Date(timeIntervalSince1970: $0.ms / 1000)))." } ?? ""
            Text("Based on \(Self.close(f.lastClosed)).\(checked)\(next)").qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Klokkeslæt alene, når det er i dag
    static func when(_ d: Date) -> String { Fmt.isoDay(d) == Fmt.isoDay(Date()) ? Fmt.clock(d) : Fmt.stamp(d) }

    /// "Friday's close"; ældre end en uge skrives datoen, så ugedagen ikke kan misforstås
    static func close(_ iso: String) -> String {
        let recent = (0...6).contains { Fmt.isoDay(Date(timeIntervalSinceNow: -86_400 * Double($0))) == iso }
        let days = ["Mon": "Monday", "Tue": "Tuesday", "Wed": "Wednesday", "Thu": "Thursday", "Fri": "Friday", "Sat": "Saturday", "Sun": "Sunday"]
        return recent ? days[String(Fmt.day(iso).prefix(3))].map { "\($0)'s close" } ?? "the close of \(Fmt.day(iso))" : "the close of \(Fmt.day(iso))"
    }
}
