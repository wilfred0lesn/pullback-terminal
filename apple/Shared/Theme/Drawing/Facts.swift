// Fakta til tegningen fra serverens tal: hvem der har handlen, hvad der kan tabes, tidsstoppet og parrets egne tal.
import Foundation

extension TradeFacts {
    /// `subject` vælger handlen. Findes der ingen, bliver det parrets egne tal.
    init(_ subject: ChartSubject, in snap: ModelSnapshot, _ d: Dashboard?) {
        let sym = subject.sym, pair = snap.pairs.first { $0.sym == sym }, accounts = d?.accounts.value ?? []
        pip = pair?.pip ?? Pairs.find(sym)?.pip ?? 0.0001
        detail = true
        let z = pair?.live?.z ?? pair?.z.last ?? nil
        let depth = z.map { "\(Fmt.number(abs($0))) ATR \($0 < 0 ? "below" : "above") the 10-day average" }
        switch subject {
        case .position(let p, _):
            slices = accounts.flatMap { a in (a.positions.value ?? []).filter { $0.sym == sym && $0.side == p.side }.map { Slice(name: a.name, lots: $0.lots, risk: $0.riskUsd, pnl: $0.pnlUsd, entry: $0.entryPx, stop: $0.bare ? nil : $0.stopPx) } }
            closing = p.step != "hold"
            let owner = accounts.first { a in (a.positions.value ?? []).contains { $0.id == p.id } }?.name
            facts = [Fact(at: .trade, lines: ["\(p.side >= 0 ? "Bought" : "Sold") \(Fmt.lots(p.lots)) lots" + (owner.map { ", \($0)" } ?? ""), "opened \(DayNo.parse(String(p.openedAt.prefix(10))).map(Draw.day) ?? "earlier"), risk \(p.bare ? "not known" : Fmt.money(p.riskUsd))"])]
            if closing { facts.append(Fact(at: .last, lines: p.step == "stop" ? ["The stop may be hit", "check it in MT5"] : ["The model is out", "close it in MT5"])) }
        case .signal(let s, _):
            slices = accounts.compactMap { a in
                guard let x = a.signals.value?.first(where: { $0.sym == sym && $0.side == s.side && !$0.taken }) else { return nil }
                return Slice(name: a.name, lots: x.lots, risk: x.riskUsd, wait: a.waits(x), stop: s.stop)
            }
            timeStop = s.timeStopDay.flatMap(DayNo.parse)
            facts = [Fact(at: .last, lines: ["\(Fmt.side(s.side)) signal \(DayNo.parse(s.signalDay).map(Draw.day) ?? "")"] + (depth.map { [$0] } ?? []))]
        case .pair:
            let mark = pair.map { PairMark($0, snap) }, own = pair.flatMap { $0.pos ?? 0 } ?? 0
            if let pair, own != 0, let e = pair.entryPx, let s = pair.stop {
                ghost = Ghost(side: own, entry: e, stop: s, exit: pair.exitTrig, waiting: false)
            } else if let pair, let next = mark?.next, let limit = mark?.limit, pair.stopDistNext > 0 {
                ghost = Ghost(side: next, entry: limit, stop: limit - Double(next) * pair.stopDistNext)
            } else if mark?.next == 0 { buyLimit = pair?.longTrig; sellLimit = pair?.shortTrig }
            let head = own != 0 ? "The model has \(own > 0 ? "bought" : "sold")" : mark?.limit != nil ? "Waiting for a \(mark?.next == 1 ? "buy" : "sell")" : mark?.next == 0 ? "No trend, no signal" : "No signal today"
            facts = depth.map { [Fact(at: .last, lines: [head, $0])] } ?? []
        }
        guard let pair else { return }
        let trades = snap.trades.filter { snap.name($0) == sym }
        let record = trades.isEmpty ? nil : "\(trades.count), \(trades.count { $0.r > 0 }) won"
        let mark = PairMark(pair, snap), mean = trades.isEmpty ? nil : trades.reduce(0) { $0 + $1.r } / Double(trades.count)
        // Står der en handel, er det dens snit, der står i spalten
        about = [snap.trendText(pair.regime).map { Line(name: "Trend today", value: $0) }, snap.trendText(pair.score).map { Line(name: "Next close", value: $0) },
                 mark.pips.map { Line(name: "To the signal", value: $0 > 0 ? "\(Fmt.number($0, digits: 0)) pips" : "past the limit") },
                 mark.limit.map { Line(name: mark.next == 1 ? "Buy below" : "Sell above", value: Fmt.price($0, digits: pair.digits)) },
                 pair.stopDistNext > 0 ? Line(name: "Next stop", value: "\(Fmt.number(pair.stopDistNext / pair.pip, digits: 0)) pips") : nil,
                 pair.atr.map { Line(name: "ATR, a day's range", value: "\(Fmt.number($0 / pair.pip, digits: 0)) pips") },
                 z.map { Line(name: "From the average", value: "\(Fmt.number(abs($0))) ATR") }, mark.next == nil ? snap.zIn.map { Line(name: "Signal from", value: "\(Fmt.number($0)) ATR") } : nil,
                 record.map { Line(name: "Model trades", value: $0) }, mean.map { Line(name: "Mean per trade", value: QS.minus(Draw.r($0))) }].compactMap { $0 }
        if let record, !slices.isEmpty { foot = ["Model trades in the pair: \(record)"] }
    }

    /// Målestokken: hvor mange pips 1 R er. `next` = der er ingen handel, og det er afstanden, en ny ville få.
    static func scale(_ subject: ChartSubject, in snap: ModelSnapshot?) -> (pips: String, next: Bool)? {
        let sym = subject.sym, pair = snap?.pairs.first { $0.sym == sym }, pip = pair?.pip ?? Pairs.find(sym)?.pip ?? 0.0001
        switch subject {
        case .position(let p, _): return p.stopPx > 0 ? (Fmt.number(abs(p.entryPx - p.stopPx) / pip, digits: 0), false) : nil
        case .signal(let s, _): return (Fmt.number(abs(s.entryRef - s.stop) / pip, digits: 0), false)
        case .pair: return pair.flatMap { $0.stopDistNext > 0 ? (Fmt.number($0.stopDistNext / pip, digits: 0), true) : nil }
        }
    }
}

extension ModelSnapshot {
    /// "+0.71, up". nil, når serveren ikke har sendt trenden.
    func trendText(_ score: Double?) -> String? {
        guard let score, let t = trend(score) else { return nil }
        return "\(score > 0 ? "+" : "")\(QS.minus(Fmt.number(score))), \(t > 0 ? "up" : t < 0 ? "down" : "no trend")"
    }
}

extension ChartSubject {
    /// Det, der skal vises for et par: din handel, ellers signalet, ellers parret selv
    static func of(_ sym: String, _ d: Dashboard?, account: DashboardAccount?) -> ChartSubject {
        guard let d else { return .pair(sym) }
        if let s = all(d, account: account).first(where: { $0.sym == sym }) { return s }
        return (d.signals.value ?? []).first { $0.sym == sym }.map { .signal($0, lots: nil) } ?? .pair(sym)
    }
}
