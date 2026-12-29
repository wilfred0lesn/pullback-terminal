// Hvad der skal gøres nu. Rene funktioner: læser kun det serveren har beregnet, og siger til når noget ikke kan ses.
import Foundation

struct TodoItem: Identifiable, Equatable {
    enum Kind: Equatable {
        case close            // position der skal lukkes
        case bare             // åben handel uden stop
        case limit            // en tabsgrænse er nået, eller de åbne stop ville bryde den
        case signal(side: Int)
        case mt5
        case skip             // signal ingen konto bør tage
        case soon             // lukkes måske ved dagens close
        case unknown          // data mangler eller er gammel, så vi kan ikke love noget
    }
    let id: String
    let kind: Kind
    let title: String
    let detail: String
    var screen: Screen?

    /// Serveren har set, at stoppet er nået. Se efter i MT5 i stedet for at lukke.
    var checksStop = false
    /// Grænsen er nået. Så er dommen "Stop".
    var reached = false

    /// Rødt: en grænse er nået, eller en åben handel har intet stop
    var alarm: Bool { reached || kind == .bare }

    /// Farvet: en grænse, et stop eller noget, der kræver dig nu
    var needsYou: Bool {
        switch kind {
        case .close, .bare, .limit, .mt5, .unknown: true
        case .signal, .soon, .skip: false
        }
    }
}

enum Todo {
    /// Ældre tal end det her må ikke bruges til at sige "intet at gøre"
    static let staleSeconds = CalcPrefill.staleSeconds
    static let oldID = "old"
    static func limitID(_ a: DashboardAccount?) -> String { "limit-\(a?.id ?? "")" }

    /// Tom liste (eller kun .skip) = alt er set, og der er intet at gøre
    static func items(_ d: Dashboard, mt5: Mt5Problem?, updated: Date?, now: Date) -> [TodoItem] {
        let accounts = d.accounts.value ?? []
        let many = accounts.count > 1
        var close: [TodoItem] = [], bare: [TodoItem] = [], limit: [TodoItem] = [], soon: [TodoItem] = [], unknown: [TodoItem] = []

        for a in accounts {
            let on = many ? " on \(a.name)" : ""
            for p in a.positions.value ?? [] {
                if p.bare {
                    bare.append(.init(id: "stop-\(a.id)-\(p.id)", kind: .bare, title: "No stop on \(p.sym)", detail: "\(a.name): the trade of \(Fmt.lots(p.lots)) lots has no stop. Set one in MT5 now. It can lose more than planned.", screen: .overview))
                }
                if p.step != "hold" {
                    let verb = p.step == "stop" ? "Check stop on" : "Close"
                    close.append(.init(id: "close-\(a.id)-\(p.id)", kind: .close, title: "\(verb) \(p.sym), \(Fmt.lots(p.lots)) lots \(p.side >= 0 ? "bought" : "sold")\(on)",
                                       detail: sentence(p.reason), screen: .overview, checksStop: p.step == "stop"))
                } else if p.exitAtClose {
                    soon.append(.init(id: "soon-\(a.id)-\(p.id)", kind: .soon, title: "\(p.sym) may exit at the daily close\(on)", detail: sentence(ServerText.english(p.why)), screen: .overview))
                }
            }
            if let l = a.limits.value, let i = limitItem(l, a) { limit.append(i) }
            if a.positions.isError {
                unknown.append(.init(id: "pos-\(a.id)", kind: .unknown, title: "Positions unavailable\(on)", detail: (a.positions.text ?? ""), screen: .accounts))
            }
        }
        if d.accounts.isError { unknown.append(.init(id: "accounts", kind: .unknown, title: "Accounts unavailable", detail: d.accounts.text ?? "")) }

        var signals: [(rank: Int, item: TodoItem)] = [], skip: [TodoItem] = []
        for s in d.signals.value ?? [] {
            let mine = accounts.compactMap { a in a.signals.value?.first { $0.sym == s.sym && $0.side == s.side }.map { (account: a, signal: $0) } }
            let left = mine.filter { !$0.signal.taken }
            if !mine.isEmpty, left.isEmpty { continue }
            let lines = left.map { (many ? "\($0.account.name): " : "") + advice($0.signal, reached: $0.account.limitReached) }
            let detail = (["Stop \(Fmt.price(s.stop, digits: s.digits))."] + lines).joined(separator: " ")
            // Et signal alle konti bør springe over, må ikke stå som en ordre
            if !left.isEmpty, left.allSatisfy({ $0.account.limitReached || !$0.signal.sizingOk || $0.signal.clash != nil }) {
                skip.append(.init(id: s.id, kind: .skip, title: "Skip the \(s.sym) signal", detail: lines.joined(separator: " "), screen: .signals))
            } else {
                let rank = left.map(\.signal.rank).filter { $0 > 0 }.min() ?? 999
                signals.append((rank, .init(id: s.id, kind: .signal(side: s.side), title: "\(Fmt.side(s.side)) \(s.sym)", detail: detail, screen: .signals)))
            }
        }
        signals.sort { $0.rank < $1.rank }
        if d.signals.isError { unknown.append(.init(id: "signals", kind: .unknown, title: "Signals unavailable", detail: d.signals.text ?? "")) }

        if let updated, now.timeIntervalSince(updated) > staleSeconds {
            unknown.append(.init(id: oldID, kind: .unknown, title: "These numbers are old", detail: "Last loaded \(Fmt.stamp(updated)). Refresh before you trade."))
        }
        switch d.freshness {
        case .ok(let f):
            // Signalerne er først gyldige, når serveren har den sidste lukkede dag for alle par
            let behind = d.session.value.map { $0.lastClosed != f.lastClosed } ?? false
            if behind || !f.dataFinal {
                let pairs = f.stalePairs.isEmpty ? "" : " Missing \(f.stalePairs.joined(separator: ", "))."
                unknown.append(.init(id: "close-data", kind: .unknown, title: f.refreshing ? "Loading today's close" : "Waiting for today's close",
                                     detail: "Signals are from \(Fmt.day(f.lastClosed)).\(pairs)"))
            } else if let e = f.lastError {
                unknown.append(.init(id: "refresh-error", kind: .unknown, title: "The last update failed", detail: ServerText.english(e)))
            }
        case .empty(_, let m), .error(_, let m):
            unknown.append(.init(id: "freshness", kind: .unknown, title: "Data age unknown", detail: ServerText.english(m)))
        }

        let trade = mt5.map { [TodoItem(id: "mt5", kind: .mt5, title: "MT5 is not trading", detail: "\($0.short). \($0.fix)")] } ?? []
        // Samme rækkefølge som på nettet: først det, der er galt, så det, vi ikke ved, og til sidst dagens handler
        return limit.filter(\.reached) + bare + unknown + trade + close + limit.filter { !$0.reached } + signals.map(\.item) + soon + skip
    }

    /// Kun serverens egne beløb afgør, om en grænse er nået
    private static func limitItem(_ l: LossLimits, _ a: DashboardAccount) -> TodoItem? {
        // Den samlede grænse nævnes altid først. Er den brudt, er kontoen tabt, også når dagens grænse er brudt mere.
        if a.limitReached {
            let total = l.maxLossRoomUsd <= 0
            return .init(id: limitID(a), kind: .limit, title: "The loss limit is broken", detail: "\(a.name): there is no room left \(total ? "to the account's total limit" : "today"). Do not open new trades. The account is at \(Fmt.money(l.currentValueUsd)). The limit is \(Fmt.money(total ? l.maxLossFloorUsd : l.dailyLossFloorUsd)).", screen: .accounts, reached: true)
        }
        if l.openRiskUsd > 0, min(l.dailyLossRoomAtStopsUsd, l.maxLossRoomAtStopsUsd) <= 0 {
            let total = l.maxLossRoomAtStopsUsd <= 0
            return .init(id: limitID(a), kind: .limit, title: "The open stops can break the loss limit", detail: "\(a.name): there is \(Fmt.money(total ? l.maxLossRoomUsd : l.dailyLossRoomUsd)) of room \(total ? "to the account's total limit" : "today"), and \(Fmt.money(l.openRiskUsd)) is lost if every stop is hit.", screen: .accounts)
        }
        return nil
    }

    /// Serverens korte grunde har ikke altid punktum
    private static func sentence(_ s: String) -> String { s.isEmpty || s.last.map { ".!?".contains($0) } == true ? s : s + "." }

    /// Hvad et signal betyder for én konto. Tallene er serverens.
    static func advice(_ s: AccountSignal, reached: Bool) -> String {
        if s.taken { return "Taken." }
        if reached { return "The loss limit is broken." }
        if !s.sizingOk { return "The buffer is too small for the smallest lot." }
        let size = "\(Fmt.lots(s.lots)) lots, risk \(Fmt.money(s.riskUsd))."
        if let c = s.clash { return "You already have a trade the same way in \(c)." }
        return size
    }
}

extension Dashboard {
    /// Det, der ikke kunne hentes om handler og signaler. Så må der ikke stå, at der ingen er.
    var unseen: String? {
        let trades = accounts.isError || (accounts.value ?? []).contains { $0.positions.isError }
        return trades && signals.isError ? "Open trades and signals could not be loaded. Check MT5." : trades ? "Open trades could not be loaded. Check MT5." : signals.isError ? "Signals could not be loaded." : nil
    }
}

extension PositionItem {
    /// Handlen har intet stop, så tabet kendes ikke
    var bare: Bool { stopPx <= 0 }
    /// Et salg med stop 0 får status "stop" fra serveren, fordi kursen altid er over 0. Så er der intet stop at se efter, kun et, der mangler.
    var step: String { bare && status == "stop" ? "hold" : status }
    var reason: String { bare && status == "stop" ? "" : ServerText.english(why) }
}

extension DashboardAccount {
    /// Hvorfor kontoen ikke skal tage signalet nu. nil = den er klar.
    func waits(_ s: AccountSignal) -> String? { limitReached ? "limit broken" : !s.sizingOk ? "too small" : s.clash.map { "wait, \($0)" } }
    /// Dagens grænse eller gulvet er nået: ingen nye handler på kontoen
    var limitReached: Bool { limits.value.map { min($0.dailyLossRoomUsd, $0.maxLossRoomUsd) <= 0 } ?? false }
    /// Serveren har fundet en størrelse, og intet taler imod at tage signalet på kontoen
    func canTake(_ s: SignalToday) -> Bool {
        !limitReached && signals.value?.contains { $0.sym == s.sym && $0.side == s.side && !$0.taken && $0.sizingOk && $0.clash == nil } == true
    }
}

extension [SignalToday] {
    /// Serverens rækkefølge for kontoen: 1 først, 0 (ikke relevant) sidst
    func ranked(for a: DashboardAccount?) -> [SignalToday] {
        func key(_ s: SignalToday) -> Int { a?.signals.value?.first { $0.sym == s.sym && $0.side == s.side }.map { $0.rank > 0 ? $0.rank : 999 } ?? 1000 }
        return enumerated().sorted { (key($0.element), $0.offset) < (key($1.element), $1.offset) }.map(\.element)
    }
}
