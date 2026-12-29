// Den importerede journal ved siden af en konto, der handles på nu. Serveren regner nøgletal, interval og dom;
// her trækkes kun fra, lægges sammen og skrives ud. Forskellen er altid nuværende minus importeret, regnet før afrunding.
import Foundation

enum EdgeCompare {
    /// Serveren sender højst så mange handler pr. konto, åbne og lukkede tilsammen
    static let mostTrades = 500

    // MARK: Konto

    /// Den valgte konto, ellers den første med lukkede handler, ellers den første. Samme regel som defaultAccount på nettet, så begge åbner på samme konto.
    static func account(_ all: [CurrentAccount], picked: String?) -> CurrentAccount? {
        all.first { $0.id == picked } ?? all.first { $0.summary.n > 0 } ?? all.first
    }

    // MARK: Dommen

    struct Finding: Equatable, Sendable { let title, text: String; let few: Bool }

    static func finding(_ d: EdgeDiff?, account: String, journalR: Double? = nil, currentR: Double? = nil) -> Finding {
        guard let d else { return Finding(title: "No comparison", text: "The server did not send a comparison for \(account).", few: true) }
        let range = d.expR?.ci.map { "\(Fmt.r($0[0])) to \(Fmt.r($0[1]))" } ?? "", size = Fmt.number(d.expR.map { abs($0.value) })
        let same = Double(size) == 0, gap = "\(size) R \((d.expR?.value ?? 0) < 0 ? "below" : "above") the journal"
        switch d.verdict {
        case .tooFew:
            // Snittene står med, ellers siger den vigtigste sætning intet om, hvordan det går
            let far = journalR.flatMap { j in currentR.map { "So far the journal averages \(Fmt.r(j)) a trade and \(account) \(Fmt.r($0)). " } } ?? ""
            return Finding(title: "Too few trades to compare", text: far + "Each side needs \(d.minTrades) trades with a known risk. The journal has \(d.nImported) and \(account) has \(d.nCurrent), so a difference can be pure chance.", few: true)
        case .unclear where d.withheld:
            return Finding(title: "Cannot be decided", text: "The average trade on \(account) is \(gap), and the 95% range is \(range). But \(count(d.movedImported, "journal trade")) with the stop moved to the entry or into profit \(d.movedImported == 1 ? "is" : "are") missing in the journal's R, and that often pulls its average down.", few: false)
        case .unclear:
            return Finding(title: "No clear difference", text: range.isEmpty ? "The uncertainty cannot be measured, so the results cannot be told apart." : same ? "The average trade on \(account) is about the same as in the journal. The 95% range of the difference is \(range)." : "The average trade on \(account) is \(gap), but the 95% range is \(range), so it can be chance.", few: false)
        case .better:
            return Finding(title: "Better than the journal", text: "The average trade on \(account) is \(gap), and the whole 95% range, \(range), is above zero.", few: false)
        case .worse:
            return Finding(title: "Worse than the journal", text: "The average trade on \(account) is \(gap), and the whole 95% range, \(range), is below zero.", few: false)
        }
    }

    // MARK: Tabellen

    struct Cell: Equatable, Sendable {
        let value: String
        /// 95 %-interval eller en kort tilføjelse
        var detail: String?
    }
    struct Row: Identifiable, Sendable {
        let name: String
        /// nil, når der ingen journal er
        let imported: Cell?
        let current: Cell
        let change: Cell?
        var id: String { name }
        /// Hele rækken til VoiceOver
        func spoken(_ account: String) -> String {
            func say(_ c: Cell) -> String { ([c.value == Fmt.missing ? "not known" : c.value] + (c.detail.map { [$0.contains(" to ") ? "95% range \($0)" : $0] } ?? [])).joined(separator: ", ").replacingOccurrences(of: " pp", with: " percentage points") }
            return (["\(name)."] + (imported.map { ["Imported: \(say($0))."] } ?? []) + ["\(account): \(say(current))."] + (change.map { ["Difference: \(say($0))."] } ?? [])).joined(separator: " ")
        }
    }

    /// Det, tabellen skal bruge fra den ene side
    struct Side: Sendable {
        let summary: PersonalSummary
        let trades: [PersonalTrade]
        let r, usd: [EdgeStats.Point]
        /// Den journal, der er importeret. nil, når der ingen handler er.
        init?(_ report: PersonalReport?) {
            guard let report, report.summary.n > 0 else { return nil }
            self.init(report.summary, report.trades)
        }
        init(_ a: CurrentAccount) { self.init(a.summary, a.trades) }
        private init(_ s: PersonalSummary, _ t: [PersonalTrade]) {
            summary = s; trades = t
            r = EdgeStats.curve(t, inR: true); usd = EdgeStats.curve(t, inR: false)
        }
        /// Fald skrives som på resten af skærmen: med minus. nil, når der ingen handler er at regne på.
        func fall(inR: Bool) -> Double? { let c = inR ? r : usd; return c.isEmpty ? nil : 0 - EdgeStats.drawdown(c) }
    }

    /// "+5 pp", "-0.12", "0"
    static func signed(_ x: Double?, digits: Int, unit: String = "") -> String {
        let s = Fmt.number(x, digits: digits)
        guard s != Fmt.missing else { return s }
        return (s.hasPrefix("-") || s.allSatisfy { "0.".contains($0) } ? "" : "+") + s + unit
    }

    static func rows(imported a: Side?, current b: Side, diff: EdgeDiff?) -> [Row] {
        func row(_ name: String, _ get: (Side) -> Double?, _ show: (Double?) -> String, _ change: (Double?) -> String, detail: (Side) -> String? = { _ in nil }) -> Row {
            let y = get(b), x = a.flatMap(get), gap = x.flatMap { x in y.map { $0 - x } }
            return Row(name: name, imported: a.map { Cell(value: show(get($0)), detail: detail($0)) }, current: Cell(value: show(y), detail: detail(b)), change: a.map { _ in Cell(value: change(gap)) })
        }
        func range(_ e: Estimate?, _ f: (Double) -> String) -> String? { e?.ci.map { "\(f($0[0])) to \(f($0[1]))" } }
        func share(_ x: Double?) -> String { Fmt.share(x) }
        func points(_ x: Double?) -> String { signed(x.map { $0 * 100 }, digits: 0, unit: " pp") }
        func money(_ x: Double?) -> String { Fmt.money(x, plus: true) }

        // To tal med minus: fortegnet på forskellen siger ikke af sig selv, hvilket fald der er størst. Ordet står under tallet, så tallet ikke skrumper.
        func fall(_ name: String, inR: Bool, _ show: (Double?) -> String) -> Row {
            let x = a?.fall(inR: inR), y = b.fall(inR: inR), gap = x.flatMap { x in y.map { $0 - x } }
            let s = show(gap.map { -abs($0) }).replacingOccurrences(of: "-", with: ""), some = s.contains { ("1"..."9").contains($0) }
            return Row(name: name, imported: a.map { _ in Cell(value: show(x)) }, current: Cell(value: show(y)), change: a.map { _ in Cell(value: s, detail: some ? (gap ?? 0) < 0 ? "deeper" : "smaller" : nil) })
        }

        // Forskellen i gennemsnit er serverens egen, for kun den har et interval
        let mean = row("Average R", { $0.summary.expR?.value }, Fmt.r, Fmt.r) { range($0.summary.expR) { Fmt.r($0) } }
        let gap = a.map { _ in Cell(value: Fmt.r(diff?.expR?.value), detail: range(diff?.expR) { Fmt.r($0) }) }
        return [
            row("Trades", { Double($0.summary.n) }, { Fmt.number($0, digits: 0) }, { signed($0, digits: 0) }) { "\($0.summary.nWithR) with R" },
            Row(name: mean.name, imported: mean.imported, current: mean.current, change: gap),
            row("Win rate", { $0.summary.win?.value }, share, points) { range($0.summary.win) { Fmt.share($0) } },
            row("Profit factor", { $0.summary.pf?.value }, { Fmt.number($0) }, { signed($0, digits: 2) }) { range($0.summary.pf) { Fmt.number($0) } },
            fall("Max drawdown, R", inR: true) { signed($0, digits: 2, unit: " R") },
            fall("Max drawdown, $", inR: false) { Fmt.money($0) },
            row("Net result", { $0.summary.netUsd }, money, money),
            row("Trades per month", { $0.summary.tradesPerMonth }, { Fmt.number($0, digits: 1) }, { signed($0, digits: 1) }),
            row("Median risk", { $0.summary.riskPct?.median }, { Fmt.pct($0, digits: 2) }, { signed($0, digits: 2, unit: " pp") }),
            row("Top 3 share of gains", { $0.summary.top3Share }, share, points),
        ]
    }

    // MARK: Kurverne

    struct Step: Sendable, Identifiable { let n: Int; let value: Double; var id: Int { n } }
    /// Løbende sum efter handelens nummer. Begge kurver begynder i nul før den første handel.
    static func steps(_ c: [EdgeStats.Point]) -> [Step] { c.isEmpty ? [] : [Step(n: 0, value: 0)] + c.enumerated().map { Step(n: $0.offset + 1, value: $0.element.value) } }

    // MARK: Parrene

    struct Pair: Sendable, Identifiable {
        let name: String
        let imported, current: EdgeStats.Group?
        var id: String { name }
        /// Nuværende minus importeret, når der er handler på begge sider. R er nil, når den ene side ikke har nogen i R.
        var change: (r: Double?, usd: Double)? {
            guard let a = imported, let b = current else { return nil }
            return (a.avgR.flatMap { x in b.avgR.map { $0 - x } }, b.netUsd - a.netUsd)
        }
    }
    /// Alle par fra begge sider, de mest handlede først. Journalen skriver symboler med store bogstaver, kontoen ikke altid (US100.cash), så de samles uden forskel.
    static func pairs(imported a: [PersonalTrade], current b: [PersonalTrade]) -> [Pair] {
        func sums(_ t: [PersonalTrade]) -> [String: EdgeStats.Group] { Dictionary(grouping: t) { $0.symbol.uppercased() }.mapValues { EdgeStats.group("", $0) } }
        let x = sums(a), y = sums(b)
        func n(_ p: Pair) -> Int { (p.imported?.n ?? 0) + (p.current?.n ?? 0) }
        return Set(x.keys).union(y.keys).map { Pair(name: $0, imported: x[$0], current: y[$0]) }.sorted { n($0) == n($1) ? $0.name < $1.name : n($0) > n($1) }
    }

    // MARK: Forbehold

    /// Samme regel som overlaps i Compare.tsx
    static func overlap(_ a: PersonalSummary, _ b: PersonalSummary) -> Bool {
        func day(_ s: String?) -> Date? { s.flatMap(PersonalTrade.date) }
        guard let a0 = day(a.from), let a1 = day(a.to), let b0 = day(b.from), let b1 = day(b.to) else { return false }
        return a0 <= b1 && b0 <= a1
    }
    static let overlapText = "The two periods overlap. If the same trades are in both the journal and the account, they count on both sides and the difference is misleading."

    static func caveats(_ report: PersonalReport?, _ a: CurrentAccount) -> [String] {
        var out: [String] = []
        if let r = report, r.summary.n > 0 {
            out.append("R is not measured the same way on both sides. The journal file only has the last stop, so if a stop was moved closer, both wins and losses look too large in R, and if it was moved away, too small. \(a.name) uses the stop and risk registered with each trade.")
            if let m = a.diff?.movedImported, m > 0, a.diff?.withheld != true { out.append("\(count(m, "journal trade")) with the stop moved to the entry or into profit \(m == 1 ? "has" : "have") no R in the journal, but such trades count on \(a.name). That often makes the journal's average too low.") }
            if let x = r.account, let y = a.size {
                let own = "The journal is set to a \(Fmt.money(x.size)) account\(x.assumed ? " (assumed)" : "")"
                out.append(x.size == y ? "\(own), the same size as \(a.name)." : "\(own) and \(a.name) is \(Fmt.money(y)). Dollar results follow the size of the account, so compare in R.")
            } else { out.append("The accounts can have different sizes. Dollar results follow the size of the account, so compare in R.") }
            let out1 = r.summary.n - r.summary.nWithR
            if out1 > 0 { out.append("\(count(out1, "imported trade")) without a usable stop or risk, or at 0.01 lots or under a minute: counted in dollars, not in R.") }
            if r.unread > 0 { out.append("\(count(r.unread, "imported trade")) could not be read and \(r.unread == 1 ? "is" : "are") missing in the curve, drawdown and pairs.") }
        }
        out.append("\(a.name) only shows trades registered on the terminal: the 20 currency pairs, and from MT5 only trades opened after the sync was set up. Gold, indices, crypto, other pairs and older trades can be missing.")
        let left = a.summary.n - a.summary.nWithR
        if left > 0 { out.append("\(count(left, "trade")) on \(a.name) without a usable stop, risk or result, or at 0.01 lots or under a minute: not in R." + (a.trades.contains { $0.flags.contains("no-value") && $0.profitUsd == 0 } ? " A missing result counts as $0." : "")) }
        out.append("Results typed in by hand are used as they are and can lack swap and commission. Risk in percent is calculated back from the balance now, so it can be slightly off.")
        if a.openCount > 0 { out.append("Only closed trades count. \(a.name) has \(a.openCount) open.") }
        if a.summary.n + a.openCount >= mostTrades { out.append("The server sends the newest \(mostTrades) trades of an account, so older ones can be missing.") }
        if a.unread > 0 { out.append("\(count(a.unread, "trade")) on \(a.name) could not be read and \(a.unread == 1 ? "is" : "are") missing in the curve, drawdown and pairs.") }
        return out
    }
    static func count(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }
}
