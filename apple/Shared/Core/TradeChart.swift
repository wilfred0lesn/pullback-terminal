// Det, diagrammet på Overview viser: den åbne handel, ellers signalet, ellers et par, og dagene med niveauerne.
// Kurserne er serverens. Her vælges og flettes der kun; intet niveau regnes ud.
import Foundation

enum ChartSubject: Identifiable, Sendable {
    /// `account`: kontoens navn, når handlen ikke hører til den valgte konto
    case position(PositionItem, account: String?), signal(SignalToday, lots: Double?), pair(String)

    var id: String {
        switch self {
        case .position(let p, let a): "trade-\(a ?? "")-\(p.id)"
        case .signal(let s, _): "signal-\(s.id)"
        case .pair(let s): "pair-\(s)"
        }
    }
    var bare: Bool { if case .position(let p, _) = self { p.bare } else { false } }
    var sym: String {
        switch self {
        case .position(let p, _): p.sym
        case .signal(let s, _): s.sym
        case .pair(let s): s
        }
    }

    /// En handel uden stop på en hvilken som helst konto, så den valgte kontos handler, så de signaler, den kan tage, så de andre kontis handler
    static func all(_ d: Dashboard, account: DashboardAccount?) -> [ChartSubject] {
        let mine = (account?.positions.value ?? []).map { ChartSubject.position($0, account: nil) }
        let signals = (d.signals.value ?? []).ranked(for: account).filter { account?.canTake($0) == true }.map { s in
            ChartSubject.signal(s, lots: account?.signals.value?.first { $0.sym == s.sym && $0.side == s.side }?.lots)
        }
        let rest = (d.accounts.value ?? []).filter { $0.id != account?.id }.flatMap { a in (a.positions.value ?? []).map { ChartSubject.position($0, account: a.name) } }
        let out = mine + signals + rest
        return out.filter(\.bare) + out.filter { !$0.bare }
    }
}

struct TradeChart: Sendable, Equatable {
    struct Bar: Sendable, Equatable { let day: Int; var o, h, l, c: Double; let mean, exit, z: Double?; var live = false }
    enum Kind: String, Sendable { case entry = "Entry", stop = "Stop", exit = "Exit", now = "Now" }
    struct Level: Sendable, Equatable { let kind: Kind; let price: Double }

    let sym: String
    let digits: Int
    /// 1 = købt, -1 = solgt, 0 = kun kursen
    let side: Int
    let bars: [Bar]
    let levels: [Level]
    /// Den dag, handlen blev åbnet, eller signalet kom. nil = før vinduet, eller der er ingen handel.
    let start: Int?
    let isSignal: Bool

    /// nil = serveren har ingen kurser for parret
    init?(_ subject: ChartSubject, in snap: ModelSnapshot) {
        guard let p = snap.pairs.first(where: { $0.sym == subject.sym }), p.d.count > 1 else { return nil }
        sym = p.sym
        digits = p.digits
        var bars = p.d.indices.map { Bar(day: p.d[$0], o: p.o[$0], h: p.h[$0], l: p.l[$0], c: p.c[$0], mean: p.m10[$0], exit: p.exitMean.isEmpty ? nil : p.exitMean[$0], z: p.z[$0]) }
        var price: Double?
        if case .position(let t, _) = subject { price = t.nowPx }
        if let x = p.live, let day = DayNo.parse(x.day), day > bars[bars.count - 1].day {
            // Handlens kurs er nyere end dagens bar
            let c = price ?? x.c
            bars.append(Bar(day: day, o: x.o, h: max(x.h, c), l: min(x.l, c), c: c, mean: nil, exit: nil, z: x.z, live: true))
        }
        self.bars = bars
        func index(_ day: Int?) -> Int? {
            guard let day, day >= bars[0].day else { return nil }
            return bars.firstIndex { $0.day >= day } ?? bars.count - 1
        }
        switch subject {
        case .position(let t, _):
            side = t.side
            isSignal = false
            start = index(Self.tradingDay(t.openedAt))
            levels = [Level(kind: .entry, price: t.entryPx)] + (t.bare ? [] : [Level(kind: .stop, price: t.stopPx)]) + (p.exitTrig.map { [Level(kind: .exit, price: $0)] } ?? []) + [Level(kind: .now, price: t.nowPx ?? bars[bars.count - 1].c)]
        case .signal(let s, _):
            side = s.side
            isSignal = true
            start = index(DayNo.parse(s.signalDay))
            levels = [Level(kind: .stop, price: s.stop)] + (p.exitTrig.map { [Level(kind: .exit, price: $0)] } ?? []) + [Level(kind: .now, price: bars[bars.count - 1].c)]
        case .pair:
            side = 0
            isSignal = false
            start = nil
            levels = [Level(kind: .now, price: bars[bars.count - 1].c)]
        }
    }

    func price(_ k: Kind) -> Double? { levels.first { $0.kind == k }?.price }

    /// Handelsdagen skifter 17.00 i New York, som er 21 eller 22 UTC. Et tidspunkt efter hører til næste dag.
    static func tradingDay(_ openedAt: String) -> Int? {
        guard let day = DayNo.parse(String(openedAt.prefix(10))) else { return nil }
        let hm = openedAt.dropFirst(11).prefix(5).split(separator: ":").compactMap { Int($0) }
        guard openedAt.hasSuffix("Z") || openedAt.hasSuffix("+00:00"), hm.count == 2, let ny = TimeZone(identifier: "America/New_York") else { return day }
        let at = Date(timeIntervalSince1970: Double(day * 86400 + hm[0] * 3600 + hm[1] * 60)), local = at.addingTimeInterval(Double(ny.secondsFromGMT(for: at)))
        // 17.00 lægges frem til midnat, så dagen kan læses direkte
        return Int(floor((local.timeIntervalSince1970 + 7 * 3600) / 86400))
    }

    /// Mærkerne holdes fra hinanden og inden for diagrammet. Stregen bliver, hvor prisen er; kun mærket flytter sig.
    static func spread(_ ys: [Double], gap: Double, in range: ClosedRange<Double>) -> [Double] {
        let order = ys.indices.sorted { ys[$0] < ys[$1] }
        var out = ys, last = -Double.infinity
        for i in order { out[i] = max(range.lowerBound, max(ys[i], last + gap)); last = out[i] }
        // Nået bunden: skub opad igen
        var next = Double.infinity
        for i in order.reversed() { out[i] = min(range.upperBound, min(out[i], next - gap)); next = out[i] }
        return out
    }

    /// Runde kurser til aksen
    static func ticks(_ lo: Double, _ hi: Double, count: Int) -> [Double] {
        guard hi > lo, count > 0 else { return [] }
        let raw = (hi - lo) / Double(count), p = pow(10, floor(log10(raw))), step = [1, 2, 2.5, 5, 10].map { $0 * p }.first { $0 >= raw } ?? raw
        return stride(from: (lo / step).rounded(.up) * step, through: hi, by: step).map { $0 }
    }

    func spoken(old: Bool) -> String {
        let last = bars[bars.count - 1]
        let head = side == 0 ? "\(sym) daily candles" : "\(sym), \(isSignal ? "\(Fmt.side(side)) signal" : side > 0 ? "bought" : "sold")"
        return ([(old ? "Old numbers. " : "") + head] + levels.map { "\($0.kind.rawValue) \(Fmt.price($0.price, digits: digits))" } + (last.live ? ["Today is not closed"] : [])).joined(separator: ". ") + "."
    }
}
