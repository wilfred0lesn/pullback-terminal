// Min kant: brugerens egne handler fra FTMO's journal og fra de konti, der handles på nu (src/lib/quant/personal/types.ts). Helt adskilt fra modellen.
// Serveren regner nøgletal og usikkerhed. Appen lægger kun lukkede handler sammen til kurven og opdelingerne.
import Foundation

struct Estimate: Decodable, Sendable {
    let value: Double
    let ci: [Double]?
    let t: Double?
    private enum K: String, CodingKey { case value, ci, t }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        value = try c.decode(Double.self, forKey: .value)
        ci = c.maybe(.ci, [Double].self).flatMap { $0.count == 2 ? $0 : nil }
        t = c.maybe(.t)
    }
}

struct PersonalAccount: Decodable, Sendable {
    let size: Double
    /// "1", "2" eller "funded"
    let phase: String
    let dailyLossPct, maxLossPct: Double?
    let assumed: Bool
    private enum K: String, CodingKey { case size, phase, dailyLossPct, maxLossPct, assumed }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        size = try c.decode(Double.self, forKey: .size)
        phase = c.maybe(.phase, Int.self).map(String.init) ?? c.text(.phase)
        dailyLossPct = c.maybe(.dailyLossPct); maxLossPct = c.maybe(.maxLossPct)
        assumed = c.maybe(.assumed) ?? false
    }
    var phaseTitle: String { phase == "funded" ? "Funded" : phase.isEmpty ? "" : "Phase \(phase)" }
}

struct PersonalSummary: Decodable, Sendable {
    struct Risk: Decodable, Sendable { let min, median, max: Double }
    let n, nWithR: Int
    let fewTrades: Bool
    let netUsd: Double?
    let expR, win, pf: Estimate?
    let tradesPerMonth: Double?
    let riskPct: Risk?
    let top3Share: Double?
    let from, to: String?
    let notes: [String]
    private enum K: String, CodingKey { case n, nWithR, fewTrades, netUsd, expR, win, pf, tradesPerMonth, riskPct, top3Share, from, to, notes }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        n = try c.decode(Int.self, forKey: .n)
        nWithR = c.maybe(.nWithR) ?? 0
        // Samme grænse som serveren, hvis feltet mangler: hellere en advarsel for meget
        fewTrades = c.maybe(.fewTrades) ?? (nWithR < 30)
        netUsd = c.maybe(.netUsd); expR = c.maybe(.expR); win = c.maybe(.win); pf = c.maybe(.pf); tradesPerMonth = c.maybe(.tradesPerMonth)
        riskPct = c.maybe(.riskPct); top3Share = c.maybe(.top3Share); from = c.maybe(.from); to = c.maybe(.to); notes = c.list(.notes)
    }
}

struct PersonalTrade: Decodable, Sendable, Identifiable {
    let id, symbol: String
    /// 1 = køb, -1 = salg
    let side: Int
    let open, close: Date
    let volume: Double?
    let entry, exit: Double?
    let profitUsd: Double
    let riskPct, r: Double?
    let inR: Bool
    let flags: [String]
    private enum K: String, CodingKey { case id, symbol, side, openTime, closeTime, volume, entry, exit, profitUsd, riskPct, r, inR, flags }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        symbol = c.text(.symbol)
        side = c.text(.side) == "sell" ? -1 : 1
        guard let o = Self.date(c.text(.openTime)), let e = Self.date(c.text(.closeTime)) else {
            throw DecodingError.dataCorruptedError(forKey: .closeTime, in: c, debugDescription: "Ugyldigt tidspunkt")
        }
        open = o; close = e
        volume = c.maybe(.volume); entry = c.maybe(.entry); exit = c.maybe(.exit)
        profitUsd = try c.decode(Double.self, forKey: .profitUsd)
        riskPct = c.maybe(.riskPct); r = c.maybe(.r); inR = c.maybe(.inR) ?? false; flags = c.list(.flags)
    }
    static func date(_ s: String) -> Date? { (try? Date(s, strategy: .iso8601)) ?? (try? Date(s, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))) }

    static func flag(_ f: String) -> String {
        switch f {
        case "no-sl": "No stop"
        case "scratch": "Scratch"
        case "sl-moved": "Stop moved"
        case "no-value": "No value"
        case "risk-high": "Over 2%"
        default: f
        }
    }
}

struct PersonalWarnings: Decodable, Sendable {
    struct Risk: Decodable, Sendable { let id: String; let riskPct: Double }
    struct Day: Decodable, Sendable { let date: String; let lossUsd, limitUsd: Double }
    let highRisk: [Risk]
    let dailyLoss: [Day]
    let noSl: [String]
    private enum K: String, CodingKey { case highRisk, dailyLoss, noSl }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        highRisk = c.list(.highRisk); dailyLoss = c.list(.dailyLoss); noSl = c.list(.noSl)
    }
}

struct PassGrid: Decodable, Sendable {
    struct Cell: Decodable, Sendable { let edgeFrac, riskPct, pPass, pLose: Double }
    struct Chosen: Decodable, Sendable { let riskPct: Double?; let edgeFrac: Double }
    let horizonMonths: Double?
    let edgeFracs, riskPcts: [Double]
    let cells: [Cell]
    let chosen: Chosen?
    let note: String?
    func cell(_ edge: Double, _ risk: Double) -> Cell? { cells.first { $0.edgeFrac == edge && $0.riskPct == risk } }
}

struct PersonalReport: Decodable, Sendable {
    let account: PersonalAccount?
    let summary: PersonalSummary
    let warnings: PersonalWarnings?
    let pass: PassGrid?
    let trades: [PersonalTrade]
    /// Handler i svaret, som ikke kunne læses. De mangler i kurven, så det skal siges.
    let unread: Int
    private enum K: String, CodingKey { case account, summary, warnings, pass, trades }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        summary = try c.decode(PersonalSummary.self, forKey: .summary)
        account = c.maybe(.account); warnings = c.maybe(.warnings); pass = c.maybe(.pass)
        let t = c.maybe(.trades, Lossy<PersonalTrade>.self)
        trades = (t?.items ?? []).sorted { $0.close < $1.close }
        unread = max(t?.skipped ?? 0, summary.n - trades.count)
    }
}

/// Forskellen i gennemsnitlig R, nuværende minus importeret, med serverens 95 %-interval
struct EdgeDiff: Decodable, Sendable {
    enum Verdict: String, Sendable { case tooFew = "too-few", unclear = "no-clear-difference", better, worse }
    let nImported, nCurrent, minTrades: Int
    let expR: Estimate?
    let verdict: Verdict
    /// Handler i journalen med stoppet flyttet til entry eller i plus. De har ingen R der.
    let movedImported: Int
    /// Tallene pegede på "better", men serveren holdt dommen tilbage på grund af `movedImported`
    let withheld: Bool
    private enum K: String, CodingKey { case nImported, nCurrent, minTrades, expR, verdict, movedImported, withheld }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        nImported = try c.decode(Int.self, forKey: .nImported)
        nCurrent = try c.decode(Int.self, forKey: .nCurrent)
        minTrades = max(30, c.maybe(.minTrades) ?? 30)
        expR = c.maybe(.expR)
        // Serverens dom gælder, men bedre og værre vises kun, når handlerne og intervallet siger det samme
        let own = Self.rule(min(nImported, nCurrent), minTrades, expR?.ci), served = Verdict(rawValue: c.text(.verdict))
        verdict = own == .tooFew || served == .tooFew ? .tooFew : served == own ? own : .unclear
        movedImported = c.maybe(.movedImported) ?? 0
        withheld = verdict == .unclear && own == .better && c.maybe(.withheld) == true
    }
    /// Samme regel som edgeDiff i src/lib/quant/personal/current.ts, på nær `withheld`
    static func rule(_ n: Int, _ least: Int, _ ci: [Double]?) -> Verdict {
        if n < least { return .tooFew }
        guard let ci else { return .unclear }
        return ci[0] > 0 ? .better : ci[1] < 0 ? .worse : .unclear
    }
}

/// En konto, der handles på nu, og dens lukkede handler (accounts og trades på serveren)
struct CurrentAccount: Decodable, Sendable, Identifiable {
    let id, name, phase: String
    let size, balance: Double?
    let openCount: Int
    let summary: PersonalSummary
    let trades: [PersonalTrade]
    let unread: Int
    let diff: EdgeDiff?
    private enum K: String, CodingKey { case id, name, phase, acctSize, balance, openCount, summary, trades, diff }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        name = c.text(.name).isEmpty ? "Account" : c.text(.name)
        phase = c.text(.phase)
        size = c.maybe(.acctSize); balance = c.maybe(.balance); openCount = c.maybe(.openCount) ?? 0
        summary = try c.decode(PersonalSummary.self, forKey: .summary)
        let t = c.maybe(.trades, Lossy<PersonalTrade>.self)
        trades = (t?.items ?? []).sorted { $0.close < $1.close }
        unread = max(t?.skipped ?? 0, summary.n - trades.count)
        diff = c.maybe(.diff)
    }
}

struct CurrentTrading: Decodable, Sendable {
    let accounts: [CurrentAccount]
    let unread: Int
    private enum K: String, CodingKey { case accounts }
    init(from d: Decoder) throws {
        let l = try d.container(keyedBy: K.self).decode(Lossy<CurrentAccount>.self, forKey: .accounts)
        accounts = l.items; unread = l.skipped
    }
}

struct Personal: Decodable, Sendable {
    let count: Int
    let importedAt: String?
    /// nil = intet importeret, eller rapporten er ikke klar endnu
    let report: PersonalReport?
    /// nil = serveren er ældre, eller kontiene kunne ikke læses. `sendsCurrent` skiller de to.
    let current: CurrentTrading?
    let sendsCurrent: Bool
    private enum K: String, CodingKey { case count, importedAt, report, current }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        count = try c.decode(Int.self, forKey: .count)
        importedAt = c.maybe(.importedAt)
        report = c.maybe(.report)
        current = c.maybe(.current)
        sendsCurrent = c.contains(.current)
    }
}

/// Summer over lukkede handler
enum EdgeStats {
    struct Point: Sendable, Identifiable { let id: Int; let date: Date; let value: Double }

    /// Løbende sum i lukkerækkefølge. `inR`: kun handler med kendt risiko, målt i R. Ellers netto i dollars.
    static func curve(_ trades: [PersonalTrade], inR: Bool) -> [Point] {
        var sum = 0.0, out: [Point] = []
        for t in trades.sorted(by: { $0.close < $1.close }) {
            guard let x = inR ? (t.inR ? t.r : nil) : t.profitUsd else { continue }
            sum += x
            out.append(Point(id: out.count, date: t.close, value: sum))
        }
        return out
    }

    /// Det største fald fra en top, regnet fra nul før første handel. Altid 0 eller derover.
    static func drawdown(_ curve: [Point]) -> Double {
        var top = 0.0, worst = 0.0
        for p in curve { top = max(top, p.value); worst = max(worst, top - p.value) }
        return worst
    }

    enum Split: String, CaseIterable, Identifiable, Sendable {
        case pair = "Pair", session = "Session", side = "Direction"
        var id: String { rawValue }
        func key(_ t: PersonalTrade) -> String {
            switch self {
            case .pair: t.symbol
            case .side: t.side > 0 ? "Buy" : "Sell"
            case .session: Self.session(t.open)
            }
        }
        /// Efter åbningstidspunktet i UTC
        static func session(_ d: Date) -> String {
            switch Int(d.timeIntervalSince1970 / 3600) % 24 {
            case 0..<7: "Asia"
            case 7..<13: "London"
            case 13..<21: "New York"
            default: "Late"
            }
        }
    }

    struct Group: Sendable, Identifiable {
        let name: String
        let n, wins: Int
        let netUsd: Double
        /// Gennemsnit over handler med kendt risiko
        let avgR: Double?
        let nWithR: Int
        var id: String { name }
        var winRate: Double { n > 0 ? Double(wins) / Double(n) : 0 }
    }

    static func group(_ name: String, _ t: [PersonalTrade]) -> Group {
        let r = t.compactMap { $0.inR ? $0.r : nil }
        return Group(name: name, n: t.count, wins: t.filter { $0.profitUsd > 0 }.count, netUsd: t.reduce(0) { $0 + $1.profitUsd }, avgR: r.isEmpty ? nil : r.reduce(0, +) / Double(r.count), nWithR: r.count)
    }

    static func groups(_ trades: [PersonalTrade], by split: Split) -> [Group] {
        Dictionary(grouping: trades, by: split.key).map(group).sorted { $0.n == $1.n ? $0.name < $1.name : $0.n > $1.n }
    }
}
