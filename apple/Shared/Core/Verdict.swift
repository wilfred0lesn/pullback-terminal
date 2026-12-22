// Dommen: ét ord og én sætning om, hvad du skal gøre nu. Bygger på de samme regler som Todo.
import Foundation

struct Verdict: Equatable {
    let word: String
    /// Præcis hvad og hvorfor
    let sentence: String
    /// Kræver noget af dig nu
    var urgent = false
    /// Det øvrige, vigtigste først
    var more: [TodoItem] = []
    /// En tabsgrænse er nået eller ville blive brudt
    var breach = false

    /// nil = der er ikke hentet tal endnu
    @MainActor static func now(_ model: AppModel, now: Date) -> Verdict? {
        guard let d = model.dashboard else { return nil }
        return make(Todo.items(model, now: now), accounts: d.accounts.value ?? [], selected: model.selectedAccount, session: d.session.value)
    }

    static func make(_ items: [TodoItem], accounts: [DashboardAccount], selected: DashboardAccount?, session: SessionInfo?) -> Verdict {
        // Er tallene gamle, kan ingen af de andre råd bruges, før de er hentet igen
        let first = items.first { $0.id == Todo.oldID } ?? items.first(where: \.reached) ?? items.first { $0.kind != .skip && $0.kind != .soon }
        guard let i = first else { return calm(items, accounts: accounts, selected: selected, session: session) }
        let word = switch i.kind {
        case .close: i.checksStop ? "Check" : "Close"
        case .signal(let side): Fmt.side(side)
        case .limit where i.reached: "Stop"
        default: "Check"
        }
        let signal = if case .signal = i.kind { true } else { false }
        return Verdict(word: word, sentence: "\(i.title). \(i.detail)", urgent: !signal, more: items.filter { $0.id != i.id })
    }

    /// Intet at gøre nogen steder. Sætningen handler om den valgte konto og nævner handler på de andre.
    private static func calm(_ items: [TodoItem], accounts: [DashboardAccount], selected: DashboardAccount?, session: SessionInfo?) -> Verdict {
        func open(_ a: DashboardAccount) -> Int { a.positions.value?.count ?? 0 }
        func count(_ n: Int) -> String { n == 1 ? "One" : ["Two", "Three", "Four", "Five"].dropFirst(n - 2).first ?? "\(n)" }
        let end = session?.activeRollover != nil ? "during rollover" : session?.marketOpen == false ? "while the market is closed" : "before the close"
        let mine = selected.map(open) ?? 0, many = accounts.count > 1
        let others = accounts.filter { $0.id != selected?.id && open($0) > 0 }
        if mine == 0, others.isEmpty {
            return Verdict(word: "Wait", sentence: items.contains { $0.kind == .skip } ? "No trades are open, and no signal is worth taking." : "No trades are open, and there are no new signals.", more: items)
        }
        let on = many ? selected.map { " on \($0.name)" } ?? "" : ""
        var s = [mine == 0 ? "No trades open\(on)." : "\(count(mine)) trade\(mine == 1 ? " is" : "s are") open\(on)."]
        s += others.map { "\(count(open($0))) \(open($0) == 1 ? "is" : "are") open on \($0.name)." }
        s.append("Nothing to do \(end).")
        return Verdict(word: mine == 0 ? "Wait" : "Hold", sentence: s.joined(separator: " "), more: items)
    }
}
