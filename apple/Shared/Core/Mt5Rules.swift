// Port af src/lib/mt5watch.ts. Kun aflæsning: intet her kan slå Algo Trading til eller røre en ordre.
import Foundation

struct Mt5Problem: Sendable, Equatable {
    enum Kind: String, Sendable { case silent, closed, algo, ea }
    let kind: Kind
    let short: String
    let fix: String
}

/// Ældre meldinger tæller ikke: Mac'en sover eller er slukket, og så handler MT5 heller ikke
let mt5FreshSeconds: TimeInterval = 30 * 60

/// Hvad forhindrer MT5 i at handle lige nu? nil = intet kendt problem.
/// Bemærk: `algo` eller `ea` = nil betyder "kunne ikke aflæses", og det skal vises som ukendt, ikke som godt.
func mt5Problem(_ w: Mt5Watch?, now: Date = Date()) -> Mt5Problem? {
    guard let w, now.timeIntervalSince1970 * 1000 - w.at <= mt5FreshSeconds * 1000 else {
        return .init(kind: .silent, short: "The Mac has not checked in", fix: "Turn on the Mac, open MT5 and check that Algo Trading is green.")
    }
    if !w.running { return .init(kind: .closed, short: "MT5 is not running", fix: "Open MT5 on the Mac and check that Algo Trading is green.") }
    if w.algo == false { return .init(kind: .algo, short: "Algo Trading is off", fix: "Click Algo Trading in MT5 so the button turns green.") }
    if w.ea == false { return .init(kind: .ea, short: "The EA is not on a chart", fix: "Drag FTMO-QS onto a chart in MT5.") }
    return nil
}

/// Handelsdag i dansk tid: mandag-fredag, undtagen 25/12 og 1/1, hvor valutamarkedet er lukket.
func isTradingDay(_ now: Date) -> Bool {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = Fmt.timeZone
    let p = cal.dateComponents([.weekday, .month, .day], from: now)
    if p.weekday == 1 || p.weekday == 7 { return false }
    return !(p.month == 12 && p.day == 25) && !(p.month == 1 && p.day == 1)
}
