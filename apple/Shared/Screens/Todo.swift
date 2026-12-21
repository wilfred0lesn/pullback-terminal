// Hvad der skal gøres nu. Rene funktioner: læser kun det serveren har beregnet, og siger til når noget ikke kan ses.
import SwiftUI

struct TodoItem: Identifiable, Equatable {
    enum Kind: Equatable {
        case close            // position der skal lukkes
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
    /// Signalet bag, så Overblik kan tegne dets skala
    var signal: SignalToday?

    var color: Color {
        switch kind {
        case .close, .mt5, .soon, .unknown: QS.ochre
        case .skip: QS.mute
        case .signal(let side): QS.side(side)
        }
    }
    var symbol: String {
        switch kind {
        case .close: "xmark.circle"
        case .signal(let side): side >= 0 ? "arrow.up" : "arrow.down"
        case .mt5: "bolt.slash"
        case .skip: "minus.circle"
        case .soon: "clock"
        case .unknown: "questionmark.circle"
        }
    }
}

enum Todo {
    /// Ældre tal end det her må ikke bruges til at sige "intet at gøre"
    static let staleSeconds: TimeInterval = 5 * 60

    /// Tom liste (eller kun .skip) = alt er set, og der er intet at gøre
    @MainActor static func items(_ model: AppModel, now: Date) -> [TodoItem] {
        guard let d = model.dashboard else { return [] }
        let mt5: Mt5Problem? = model.isOwner && model.mt5CheckedAt != nil && isTradingDay(now) ? mt5Problem(model.mt5, now: now) : nil
        return items(d, mt5: mt5, updated: model.lastUpdated, now: now)
    }

    static func items(_ d: Dashboard, mt5: Mt5Problem?, updated: Date?, now: Date) -> [TodoItem] {
        let accounts = d.accounts.value ?? []
        let many = accounts.count > 1
        var close: [TodoItem] = [], soon: [TodoItem] = [], unknown: [TodoItem] = []

        for a in accounts {
            let on = many ? "\(a.name). " : ""
            for p in a.positions.value ?? [] {
                if p.status != "hold" {
                    let verb = p.status == "stop" ? "Check stop on" : "Close"
                    close.append(.init(id: "close-\(a.id)-\(p.id)", kind: .close, title: "\(verb) \(p.sym)",
                                       detail: "\(on)\(p.side >= 0 ? "Bought" : "Sold") \(Fmt.lots(p.lots)) lots. \(ServerText.english(p.why))", screen: .accounts))
                } else if p.exitAtClose {
                    soon.append(.init(id: "soon-\(a.id)-\(p.id)", kind: .soon, title: "\(p.sym) may exit at the close", detail: on + ServerText.english(p.why), screen: .accounts))
                }
            }
            if a.positions.isError {
                unknown.append(.init(id: "pos-\(a.id)", kind: .unknown, title: "Positions unavailable", detail: on + (a.positions.text ?? ""), screen: .accounts))
            }
        }
        if d.accounts.isError { unknown.append(.init(id: "accounts", kind: .unknown, title: "Accounts unavailable", detail: d.accounts.text ?? "")) }

        var signals: [(rank: Int, item: TodoItem)] = [], skip: [TodoItem] = []
        for s in d.signals.value ?? [] {
            let mine = accounts.compactMap { a in a.signals.value?.first { $0.sym == s.sym && $0.side == s.side }.map { (account: a, signal: $0) } }
            let left = mine.filter { !$0.signal.taken }
            if !mine.isEmpty, left.isEmpty { continue }
            let lines = left.map { (many ? "\($0.account.name): " : "") + advice($0.signal) }
            let detail = (["Stop \(Fmt.price(s.stop, digits: s.digits))."] + lines).joined(separator: " ")
            // Et signal alle konti bør springe over, må ikke stå som en ordre
            if !left.isEmpty, left.allSatisfy({ !$0.signal.sizingOk || $0.signal.clash != nil }) {
                skip.append(.init(id: s.id, kind: .skip, title: "Skip the \(s.sym) signal", detail: lines.joined(separator: " "), screen: .signals))
            } else {
                let rank = left.map(\.signal.rank).filter { $0 > 0 }.min() ?? 999
                signals.append((rank, .init(id: s.id, kind: .signal(side: s.side), title: "\(Fmt.side(s.side)) \(s.sym)", detail: detail, screen: .signals, signal: s)))
            }
        }
        signals.sort { $0.rank < $1.rank }
        if d.signals.isError { unknown.append(.init(id: "signals", kind: .unknown, title: "Signals unavailable", detail: d.signals.text ?? "")) }

        if let updated, now.timeIntervalSince(updated) > staleSeconds {
            unknown.append(.init(id: "old", kind: .unknown, title: "These numbers are old", detail: "Last loaded \(Fmt.stamp(updated)). Refresh before you trade."))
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
        return close + signals.map(\.item) + trade + soon + unknown + skip
    }

    /// Hvad et signal betyder for én konto. Tallene er serverens.
    static func advice(_ s: AccountSignal) -> String {
        if s.taken { return "Taken." }
        if !s.sizingOk { return "The buffer is too small for the smallest lot." }
        let size = "\(Fmt.lots(s.lots)) lots, risk \(QS.money(s.riskUsd))."
        if let c = s.clash { return "You already have a trade the same way in \(c)." }
        return size
    }
}

/// Skallen kan sætte den, så knapper på Overblik skifter skærm. Uden den vises knapperne ikke.
private struct OpenScreenKey: EnvironmentKey {
    static let defaultValue: (@MainActor @Sendable (Screen) -> Void)? = nil
}
extension EnvironmentValues {
    var openScreen: (@MainActor @Sendable (Screen) -> Void)? {
        get { self[OpenScreenKey.self] }
        set { self[OpenScreenKey.self] = newValue }
    }
}
