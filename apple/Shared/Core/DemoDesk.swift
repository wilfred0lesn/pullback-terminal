// Opdigtede tal til de nye skærme. Lab og simulatorerne har deres i DemoResearch.swift. Bygges som serverens JSON og læses med de rigtige afkodere, så demoen også prøver dem.
import Foundation

enum DemoDesk {
    struct Dice {
        var s: UInt64
        init(_ seed: String) { s = seed.utf8.reduce(UInt64(1469)) { $0 &* 31 &+ UInt64($1) } }
        mutating func next() -> Double { s = s &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407; return Double((s >> 33) & 0xFFFFFF) / Double(0xFFFFFF) }
        /// Omtrent normalfordelt
        mutating func bell() -> Double { (0..<6).reduce(0) { a, _ in a + next() } * 1.414 - 4.243 }
    }

    /// Demodata er bygget i filen her, så en fejl er en programfejl
    static func decode<T: Decodable>(_ json: [String: Any], _: T.Type = T.self) -> T {
        do { return try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: json)) } catch { fatalError("Demo: \(error)") }
    }
    static func r2(_ x: Double) -> Double { (x * 100).rounded() / 100 }
    static func r4(_ x: Double) -> Double { (x * 10_000).rounded() / 10_000 }

    /// Hverdage, ældste først, til og med i går
    private static func weekdays(_ n: Int, now: Date) -> [String] {
        var out: [String] = [], t = now.addingTimeInterval(-86_400)
        while out.count < n {
            if isTradingDay(t) { out.append(Fmt.isoDay(t)) }
            t.addTimeInterval(-86_400)
        }
        return out.reversed()
    }

    // MARK: Aktier

    private static let universe: [(String, String, String, Double)] = [
        ("AAPL", "Apple", "Technology", 14.8), ("MSFT", "Microsoft", "Technology", 7.4), ("NVDA", "NVIDIA", "Technology", 24.3), ("AVGO", "Broadcom", "Technology", 4.7), ("ORCL", "Oracle", "Technology", 2.8), ("AMD", "AMD", "Technology", 1.6),
        ("GOOGL", "Alphabet", "Communication Services", 12.1), ("META", "Meta Platforms", "Communication Services", 2.5), ("NFLX", "Netflix", "Communication Services", 0.4),
        ("AMZN", "Amazon", "Consumer Discretionary", 10.6), ("TSLA", "Tesla", "Consumer Discretionary", 3.2), ("HD", "Home Depot", "Consumer Discretionary", 1.0),
        ("COST", "Costco", "Consumer Staples", 0.44), ("KO", "Coca-Cola", "Consumer Staples", 4.3), ("LLY", "Eli Lilly", "Health Care", 0.95), ("UNH", "UnitedHealth", "Health Care", 0.91), ("JNJ", "Johnson & Johnson", "Health Care", 2.4),
        ("JPM", "JPMorgan Chase", "Financials", 2.75), ("V", "Visa", "Financials", 1.95), ("BAC", "Bank of America", "Financials", 7.5), ("CAT", "Caterpillar", "Industrials", 0.47), ("GE", "GE Aerospace", "Industrials", 1.06),
        ("XOM", "Exxon Mobil", "Energy", 4.3), ("CVX", "Chevron", "Energy", 2.0), ("LIN", "Linde", "Materials", 0.47), ("NEE", "NextEra Energy", "Utilities", 2.06), ("PLD", "Prologis", "Real Estate", 0.93),
    ]

    static func bars(_ sym: String, now: Date) -> [EqBar] {
        var d = Dice(sym), px = 60 + d.next() * 380
        let vol = 0.009 + d.next() * 0.011, drift = (d.next() - 0.32) * 0.0016
        return weekdays(510, now: now).map { day in
            let o = px
            px *= exp(drift + vol * d.bell())
            return EqBar(d: day, o: r2(o), h: r2(max(o, px) * (1 + 0.006 * d.next())), l: r2(min(o, px) * (1 - 0.006 * d.next())), c: r2(px), v: (2e7 * (0.5 + d.next() * (d.next() > 0.94 ? 3 : 1))).rounded())
        }
    }

    static func snapshot(now: Date) -> EqSnapshot {
        var rows: [[String: Any]] = [], sums: [String: (w: Double, n: Int, chg: [String: Double])] = [:]
        for (sym, name, sector, shares) in universe {
            let b = bars(sym, now: now), c = b.map(\.c), n = c.count, last = c[n - 1], cap = shares * 1e9 * last
            func back(_ k: Int) -> Double { r2((last / c[n - 1 - k] - 1) * 100) }
            let year = b.lastIndex { $0.d.prefix(4) < b[n - 1].d.prefix(4) }.map { r2((last / c[$0] - 1) * 100) } ?? back(200)
            let chg = ["d1": back(1), "w1": back(5), "m1": back(21), "m3": back(63), "ytd": year, "y1": back(252)]
            let moves = zip(c.suffix(15), c.suffix(14)).map { $1 - $0 }, up = moves.filter { $0 > 0 }.reduce(0, +), down = -moves.filter { $0 < 0 }.reduce(0, +)
            let volumes = b.suffix(20).compactMap(\.v), year252 = b.suffix(252)
            let avgVol: Double = volumes.reduce(0, +) / 20
            let hi: Double = year252.map(\.h).max() ?? last, lo: Double = year252.map(\.l).min() ?? last
            let sma50: Double = c.suffix(50).reduce(0, +) / 50, sma200: Double = c.suffix(200).reduce(0, +) / 200
            let rsi: Double = r2(100 * up / max(0.01, up + down)), volume: Double = b[n - 1].v ?? 0
            var row: [String: Any] = ["sym": sym, "name": name, "sector": sector, "industry": sector, "exchange": "DEMO", "ccy": "USD"]
            row["px"] = last; row["prevClose"] = c[n - 2]; row["chg"] = chg; row["mcapUsd"] = cap
            row["vol"] = volume; row["avgVol20"] = avgVol; row["hi52"] = hi; row["lo52"] = lo
            row["rsi14"] = rsi; row["sma50"] = sma50; row["sma200"] = sma200; row["spark"] = Array(c.suffix(30))
            rows.append(row)
            var s = sums[sector] ?? (0, 0, [:])
            s.w += cap; s.n += 1
            for (k, v) in chg { s.chg[k, default: 0] += v * cap }
            sums[sector] = s
        }
        return decode(["v": 1, "asof": now.timeIntervalSince1970 * 1000 - 3.6e6, "lastClosed": weekdays(1, now: now)[0], "source": "Demo", "rows": rows, "missing": [String](),
                       "sectors": sums.map { ["sector": $0.key, "n": $0.value.n, "mcapUsd": $0.value.w, "chg": $0.value.chg.mapValues { [w = $0.value.w] in r2($0 / w) }] as [String: Any] }])
    }

    static func watchlist() -> EqWatchlist {
        let s = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "TSLA", "JPM", "XOM"]
        let m = s.indices.map { i in s.indices.map { j in i == j ? 1 : r2(0.72 - 0.07 * Double(abs(i - j))) } }
        return decode(["items": [["sym": "SPY", "benchmark": true]] + s.map { ["sym": $0] },
                       "structure": ["id": "pca", "title": "Watchlist structure (PCA)", "status": "ok", "views": [["kind": "matrix", "labels": s, "m": m, "min": -1, "max": 1]]] as [String: Any]])
    }

    static func analysis(_ sym: String, now: Date) -> EqAnalysis {
        let b = Array(bars(sym, now: now).suffix(252)), days = b.map(\.d), base = b[0].c
        var top = 0.0, bins = [Int](repeating: 0, count: 21), d = Dice(sym + "spy"), spy = 100.0
        let ret = zip(b, b.dropFirst()).map { ($1.c / $0.c - 1) * 100 }, sd = sqrt(ret.map { $0 * $0 }.reduce(0, +) / Double(ret.count))
        let falls = b.map { x -> Double in top = max(top, x.c); return r4((x.c / top - 1) * 100) }
        for x in ret { bins[max(0, min(20, Int((x / sd + 3.5) / 7 * 21)))] += 1 }
        let market = days.map { _ in spy *= exp(0.0004 + 0.008 * d.bell()); return r4(spy) }
        func stat(_ l: String, _ v: Double, _ u: String = "%", _ n: Int = 1, ci: [Double]? = nil) -> [String: Any] {
            var r: [String: Any] = ["label": l, "value": v, "unit": u, "digits": n]
            if let ci { r["ci"] = ci }
            return r
        }
        func panel(_ id: String, _ title: String, _ views: [[String: Any]]) -> [String: Any] { ["id": id, "title": title, "status": "ok", "note": "Demo: made-up numbers.", "views": views] }
        let annual = sd * sqrt(252)
        return decode(["sym": sym, "asof": days.last ?? "", "n": 510, "analyses": [
            panel("perf", "Return and drawdown", [
                ["kind": "stats", "rows": [stat("1 month", (b[251].c / b[230].c - 1) * 100), stat("6 months", (b[251].c / b[125].c - 1) * 100), stat("1 year", (b[251].c / base - 1) * 100), stat("Max drawdown", falls.min() ?? 0)]],
                ["kind": "line", "d": days, "unit": "index", "refLines": [["y": 100, "label": "start"]], "series": [["name": sym, "v": b.map { r4($0.c / base * 100) }, "color": "amber"], ["name": "SPY", "v": market, "color": "dim"]]],
                ["kind": "line", "d": days, "unit": "%", "series": [["name": "Drawdown", "v": falls, "color": "dn"]]],
            ]),
            panel("vol", "Volatility and GARCH forecast", [
                ["kind": "stats", "rows": [stat("Conditional vol now", annual), stat("Forecast, 5 days", annual * 1.02, ci: [annual * 0.5, annual * 1.6]), stat("Forecast, 21 days", annual * 1.04, ci: [annual * 0.7, annual * 1.5])]],
                ["kind": "bands", "d": (5...21).map { "+\($0)d" }, "mid": (5...21).map { annual * (1.02 + Double($0) * 0.001) }, "lo": (5...21).map { annual * (0.42 + Double($0) * 0.013) }, "hi": (5...21).map { annual * (1.68 - Double($0) * 0.008) }, "unit": "%"],
            ]),
            panel("dist", "Distribution and tail risk", [
                ["kind": "stats", "rows": [stat("VaR 95% (1 day)", sd * 1.62, "%", 2), stat("ES 95%", sd * 2.1, "%", 2)]],
                ["kind": "hist", "unit": "%", "bins": bins.indices.map { i in ["x0": (Double(i) / 3 - 3.5) * sd, "x1": (Double(i + 1) / 3 - 3.5) * sd, "n": bins[i]] as [String: Any] }],
            ]),
        ]])
    }

    // MARK: Krypto

    static func rates(now: Date) -> UsdRates {
        var d = Dice("USDDKK"), x = 6.9
        return UsdRates(source: "Demo", asOf: now.timeIntervalSince1970 * 1000, days: weekdays(1300, now: now).map { x += (6.6 - x) * 0.004 + 0.028 * d.bell(); return .init(day: $0, rate: r4(x)) })
    }
    static func sol(now: Date) -> SolPrices {
        var d = Dice("SOL"), x = 142.0
        let end = (now.timeIntervalSince1970 / 300).rounded(.down) * 300
        return SolPrices(source: "Demo", points: (0...300).map { i in x *= exp(0.0022 * d.bell()); return .init(t: end - Double(300 - i) * 300, px: r2(x)) })
    }
    static func wallet(now: Date) -> SolPage {
        let ms = now.timeIntervalSince1970 * 1000
        func e(_ i: Int, _ h: Double, _ kind: String, _ out: [(String, Double)], _ got: [(String, Double)]) -> [String: Any] {
            ["id": "demo-\(i)", "t": ms - h * 3.6e6, "kind": kind, "out": out.map { ["a": $0.0, "q": $0.1] }, "in": got.map { ["a": $0.0, "q": $0.1] }, "fees": [["a": "SOL", "q": 0.000005]]]
        }
        return decode(["entries": [e(1, 2, "swap", [("SOL", 1.5)], [("USDC", 214.2)]), e(2, 27, "swap", [("USDC", 90)], [("SOL", 0.634)]), e(3, 75, "in", [], [("SOL", 2)]), e(4, 76, "fee", [], [])]])
    }

    // MARK: Min kant

    /// Intet importeret. Kontiene er der stadig.
    static func noTrades(now: Date = Date()) -> Personal { decode(["count": 0, "current": current(now: now, imported: [])]) }

    /// Opdigtede lukkede handler fra `days` dage siden til i går, højst `most`
    private static func journal(_ seed: String, days: Double, most: Int, dollars: Double, now: Date) -> (trades: [[String: Any]], rs: [Double], summary: [String: Any]) {
        var d = Dice(seed), t = now.addingTimeInterval(-days * 86_400), trades: [[String: Any]] = [], rs: [Double] = [], risks: [Double] = [], start = now, end = t, net = 0.0, won = 0.0, lost = 0.0, wins = 0, id = 81_000
        let pairs = ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD"]
        while trades.count < most {
            t.addTimeInterval((12 + d.next() * 58) * 3600)
            guard t < now.addingTimeInterval(-86_400) else { break }
            id += 7
            let sell = d.next() < 0.45, risk = 40 + d.next() * 70, scratch = d.next() < 0.07, win = d.next() < 0.45
            let r = r2(win ? 0.5 + d.next() * 2.1 : -1 + (d.next() < 0.2 ? 0.5 : 0) - 0.03), usd = r2(scratch ? 1.2 : risk * dollars * r)
            net += usd
            if usd > 0 { won += usd } else { lost -= usd }
            if !scratch { rs.append(r); if r > 0 { wins += 1 } }
            if trades.isEmpty { start = t }
            func closed() -> Date { let c = t.addingTimeInterval((1 + d.next() * 9) * 3600); end = max(end, c); return c }
            var x: [String: Any] = ["id": "\(id)", "symbol": pairs[min(3, Int(d.next() * 4.4))], "side": sell ? "sell" : "buy", "openTime": t.formatted(.iso8601), "closeTime": closed().formatted(.iso8601),
                                   "volume": r2(0.05 + d.next() * 0.3), "profitUsd": usd, "inR": !scratch, "flags": scratch ? ["scratch"] : risk > 106 ? ["risk-high"] : []]
            if !scratch { x["r"] = r; x["riskPct"] = r2(risk / 100); risks.append(r2(risk / 100)) }
            trades.append(x)
        }
        var s: [String: Any] = ["n": trades.count, "nWithR": rs.count, "fewTrades": rs.count < 30, "netUsd": r2(net), "notes": ["Demo: made-up numbers."]]
        if rs.count > 1, let (mean, v) = spread(rs) {
            let se = sqrt(v), p = Double(wins) / Double(rs.count), h = 1.96 * sqrt(p * (1 - p) / Double(rs.count))
            s["expR"] = ["value": mean, "ci": [mean - 2 * se, mean + 2 * se], "t": mean / se]
            s["win"] = ["value": p, "ci": [max(0, p - h), min(1, p + h)]]
            s["pf"] = ["value": won / lost, "ci": [won / lost * 0.6, won / lost * 1.7]]
            // Samme regnestykker som summarize på serveren
            risks.sort()
            s["tradesPerMonth"] = Double(rs.count) / (max(1, end.timeIntervalSince(start) / 86_400) / 30.4375)
            s["riskPct"] = ["min": risks[0], "median": (risks[(risks.count - 1) / 2] + risks[risks.count / 2]) / 2, "max": risks[risks.count - 1]]
            let top = trades.compactMap { $0["profitUsd"] as? Double }.sorted(by: >).prefix(3).reduce(0, +)
            s["top3Share"] = top / won
            s["from"] = start.formatted(.iso8601); s["to"] = end.formatted(.iso8601)
        }
        return (trades, rs, s)
    }

    /// Gennemsnit og gennemsnittets varians
    private static func spread(_ x: [Double]) -> (Double, Double)? {
        guard x.count > 1 else { return nil }
        let n = Double(x.count), m = x.reduce(0, +) / n
        return (m, x.map { ($0 - m) * ($0 - m) }.reduce(0, +) / (n - 1) / n)
    }

    /// Tre opdigtede konti: nok handler, for få handler og ingen lukkede handler. Navnene siger, at de er demo.
    private static func current(now: Date, imported: [Double]) -> [String: Any] {
        let list: [(String, String, String, Double, Int, Double)] = [("demo-a", "Demo 10K", "Verification", 10_000, 36, 85), ("demo-b", "Demo 25K", "Challenge", 25_000, 8, 20), ("demo-c", "Demo new", "Challenge", 10_000, 0, 1)]
        return ["accounts": list.map { id, name, phase, size, most, days in
            let j = journal(id, days: days, most: most, dollars: size / 10_000, now: now)
            var diff: [String: Any] = ["nImported": imported.count, "nCurrent": j.rs.count, "minTrades": 30, "verdict": "too-few"]
            if let a = spread(imported), let b = spread(j.rs) {
                let value = b.0 - a.0, h = 2 * sqrt(a.1 + b.1), ci = [value - h, value + h]
                diff["expR"] = ["value": value, "se": h / 2, "ci": ci]
                diff["verdict"] = EdgeDiff.rule(min(imported.count, j.rs.count), 30, ci).rawValue
            }
            return ["id": id, "name": name, "phase": phase, "acctSize": size, "balance": r2(size + (j.summary["netUsd"] as? Double ?? 0)), "openCount": 1, "summary": j.summary, "trades": j.trades, "diff": diff] as [String: Any]
        }]
    }

    static func personal(now: Date) -> Personal {
        let j = journal("journal-7", days: 112, most: 64, dollars: 1, now: now)
        let risks = [0.5, 1, 1.5, 2], edges = [0, 0.5, 1]
        return decode(["count": j.trades.count, "importedAt": now.addingTimeInterval(-3 * 86_400).formatted(.iso8601), "report": [
            "account": ["size": 10000, "phase": 1, "dailyLossPct": 5, "maxLossPct": 10, "assumed": false],
            "summary": j.summary,
            "warnings": ["highRisk": [Any](), "dailyLoss": [Any](), "noSl": [Any]()],
            "pass": ["horizonMonths": 6, "edgeFracs": edges, "riskPcts": risks, "chosen": ["riskPct": 0.5, "edgeFrac": 0.5], "note": "Demo: made-up numbers, not a simulation.",
                     "cells": edges.flatMap { e in risks.map { r in ["edgeFrac": e, "riskPct": r, "pPass": min(0.9, 0.08 + e * 0.42 + r * 0.09), "pLose": min(0.9, r * 0.2 * (1.3 - e))] } }] as [String: Any],
            "trades": j.trades,
        ] as [String: Any], "current": current(now: now, imported: j.rs)])
    }

    // MARK: Tokens

    static func tokens(now: Date) -> TokenUsage {
        var d = Dice("tokens")
        let days = (0..<58).reversed().compactMap { i -> TokenDay? in
            guard d.next() > 0.12 else { return nil }
            let x = d.next()
            return TokenDay(day: Fmt.isoDay(now.addingTimeInterval(-Double(i) * 86_400)), input: Int(2e5 * x), output: Int(9e5 * d.next()), cacheWrite: Int(9e6 * x), cacheRead: Int(2.6e8 * x * d.next()), replies: Int(800 * x))
        }
        return TokenUsage(v: 1, asOf: now.timeIntervalSince1970 * 1000 - 9e5, days: days)
    }
}
