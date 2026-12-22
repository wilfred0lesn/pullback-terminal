// Fra dashboard til øjebliksbillede. Alle beløb er serverens og kopieres uændret.
import Foundation

extension Glance {
    /// Uden AppModel: widget'en henter selv og regner dommen med de samme regler. Den første konto er valgt, som i appen fra start.
    init(_ d: Dashboard, mt5: Mt5Problem?, taken: Date) {
        let accounts = d.accounts.value ?? []
        let items = Todo.items(d, mt5: mt5, updated: taken, now: taken)
        self.init(d, verdict: Verdict.make(items, accounts: accounts, selected: accounts.first, session: d.session.value), taken: taken)
    }

    init(_ d: Dashboard, verdict: Verdict, taken: Date) {
        let all = d.accounts.value ?? []
        let positions = all.flatMap { a in (a.positions.value ?? []).map { (a.id, $0) } }
        self.init(taken: taken, word: verdict.word, sentence: verdict.sentence, urgent: verdict.urgent,
                  accounts: Self.closestFirst(all.map(Account.init)),
                  signals: (d.signals.value ?? []).map { Signal(id: $0.id, sym: $0.sym, side: $0.side, day: $0.signalDay) },
                  openTrades: positions.count, held: Dictionary(positions.map { ($0.1.sym, $0.0) }) { first, _ in first },
                  close: d.session.value.flatMap { $0.marketOpen && $0.activeRollover == nil ? $0.nextClose.date : nil })
    }

    /// Tættest på grænsen er den mindste plads målt i kontoens egen daglige grænse: $400 er lidt på en stor konto og meget på en lille.
    /// Forholdet bruges kun til rækkefølgen og vises aldrig.
    static func closestFirst(_ all: [Account]) -> [Account] {
        func share(_ a: Account) -> Double {
            guard let room = a.room else { return .infinity }
            return room / max(a.limit ?? 1, 1)
        }
        return all.enumerated().sorted { (share($0.element), $0.offset) < (share($1.element), $1.offset) }.map(\.element)
    }
}

extension Glance.Account {
    init(_ a: DashboardAccount) {
        self.init(id: a.id, name: a.name, phase: a.phase)
        let l = a.limits.value, b = a.buffer.value
        now = l?.currentValueUsd ?? b?.balanceUsd
        floor = l?.maxLossFloorUsd ?? b?.hardFloorUsd
        size = b?.acctSize
        // Samme regel som figuren i appen (Altitude)
        if let b, let need = b.needToTargetUsd, need != 0 { target = b.balanceUsd + need }
        if let l {
            dayLimit = l.dailyLossFloorUsd
            dayStart = l.dayStartBalanceUsd
            limit = l.dailyLossLimitUsd
            roomIsDaily = l.dailyLossRoomUsd <= l.maxLossRoomUsd
            room = roomIsDaily ? l.dailyLossRoomUsd : l.maxLossRoomUsd
        } else {
            missing = a.limits.text
        }
    }
}
