// Engelsk talformat: komma mellem tusinder, punktum før decimaler. "–" når tallet mangler.
// Kurser og lots har ingen tusindkomma, så de matcher MT5 og nettet tegn for tegn. Tider er 24-timers dansk tid.
import Foundation

enum Fmt {
    static let missing = "–"
    static let timeZone = TimeZone(identifier: "Europe/Copenhagen") ?? .current

    /// Som JavaScripts toFixed for positive tal: står værdien præcis midt imellem, rundes der op (C runder til lige).
    static func fixed(_ x: Double, _ digits: Int) -> String {
        // Uden locale: med en locale regner Foundation på et afrundet tal, og 1.005 ville blive 1.01
        let d = max(0, digits)
        let tail = String(format: "%.\(d + 70)f", x).suffix(70)
        let tie = tail.first == "5" && tail.dropFirst().allSatisfy { $0 == "0" }
        return String(format: "%.\(d)f", tie ? x.nextUp : x)
    }

    /// Fast antal decimaler, evt. med tusindkomma. Fortegn kun ved negative tal, aldrig "-0.00".
    static func number(_ x: Double?, digits: Int = 2, grouped: Bool = true) -> String {
        guard let x, x.isFinite else { return missing }
        let raw = fixed(abs(x), digits)
        let parts = raw.split(separator: ".", omittingEmptySubsequences: false)
        var whole = String(parts[0])
        if grouped {
            var out = ""
            for (n, ch) in whole.reversed().enumerated() {
                if n > 0, n % 3 == 0 { out.append(",") }
                out.append(ch)
            }
            whole = String(out.reversed())
        }
        let negative = x < 0 && raw.contains { $0 != "0" && $0 != "." }
        return (negative ? "-" : "") + whole + (parts.count > 1 ? "." + parts[1] : "")
    }

    private static func dollars(_ x: Double?, _ digits: Int, plus: Bool) -> String {
        let s = number(x, digits: digits)
        if s == missing { return s }
        return s.hasPrefix("-") ? "-$" + s.dropFirst() : (plus ? "+$" : "$") + s
    }

    /// 9110.65 → "$9,110.65"
    static func usd(_ x: Double?, digits: Int = 2) -> String { dollars(x, digits, plus: false) }
    /// Beløb til visning: hele beløb vises uden ".00". Er der cent, vises de altid.
    /// Nul har intet fortegn.
    static func money(_ x: Double?, plus: Bool = false) -> String {
        let plus = plus && x.map { abs($0) >= 0.005 } ?? true
        let whole = x.map { abs($0 - $0.rounded()) < 0.005 } ?? false
        return plus ? signedUsd(x, digits: whole ? 0 : 2) : usd(x, digits: whole ? 0 : 2)
    }
    /// 12.5 → "+$12.50"
    static func signedUsd(_ x: Double?, digits: Int = 2) -> String { dollars(x, digits, plus: true) }
    /// Tallet ER procent: 2.2 → "2.2%" med digits: 1. Brug `share` til andele 0–1.
    static func pct(_ x: Double?, digits: Int = 0) -> String {
        let s = number(x, digits: digits)
        return s == missing ? s : s + "%"
    }
    /// Andel 0–1, fx PassProbability.p: 0.04 → "4%"
    static func share(_ x: Double?, digits: Int = 0) -> String { pct(x.map { $0 * 100 }, digits: digits) }
    /// Kurs som i MT5: 1.0835 → "1.08350"
    static func price(_ x: Double?, digits: Int) -> String { number(x, digits: digits, grouped: false) }
    /// Lots som i MT5: 0.16 → "0.16"
    static func lots(_ x: Double?) -> String { price(x, digits: 2) }
    /// 0.52 → "+0.52 R"
    static func r(_ x: Double?) -> String {
        let s = number(x, digits: 2)
        return s == missing ? s : (s.hasPrefix("-") ? "" : "+") + s + " R"
    }
    static func side(_ side: Int) -> String { side >= 0 ? "Buy" : "Sell" }

    /// Tid tilbage: "2 d 3 h", "1 h 05 min", "12 min", "under 1 min", "now"
    static func countdown(_ seconds: TimeInterval?) -> String {
        guard let seconds, seconds.isFinite else { return missing }
        if seconds <= 0 { return "now" }
        if seconds < 60 { return "under 1 min" }
        let min = Int(Swift.min(seconds, 1e9) / 60)
        if min < 60 { return "\(min) min" }
        if min < 1440 { return "\(min / 60) h \(min % 60 < 10 ? "0" : "")\(min % 60) min" }
        return "\(min / 1440) d \(min % 1440 / 60) h"
    }
    static func countdown(to date: Date?, now: Date = Date()) -> String { countdown(date?.timeIntervalSince(now)) }

    /// Alder: "just now", "12 min ago", "3 h 10 min ago"
    static func age(_ date: Date?, now: Date = Date()) -> String {
        guard let date else { return missing }
        let s = now.timeIntervalSince(date)
        return s < 60 ? "just now" : countdown(s) + " ago"
    }

    private static func parts(_ date: Date) -> DateComponents {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        return cal.dateComponents([.year, .month, .day, .hour, .minute, .weekday], from: date)
    }
    private static func two(_ n: Int?) -> String { (n ?? 0) < 10 ? "0\(n ?? 0)" : "\(n ?? 0)" }

    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    /// Dansk tid: "23:04"
    static func clock(_ date: Date?) -> String {
        guard let date else { return missing }
        let p = parts(date)
        return "\(two(p.hour)):\(two(p.minute))"
    }
    /// Dansk tid: "8 Dec 23:04"
    static func stamp(_ date: Date?) -> String {
        guard let date else { return missing }
        let p = parts(date)
        return "\(p.day ?? 0) \(months[(p.month ?? 1) - 1]) \(clock(date))"
    }
    /// Dansk dato: "2026-12-08"
    static func isoDay(_ date: Date) -> String {
        let p = parts(date)
        return "\(p.year ?? 0)-\(two(p.month))-\(two(p.day))"
    }
    /// "2026-11-13" → "Fri 13 Nov"
    static func day(_ iso: String?) -> String {
        guard let iso else { return missing }
        let n = iso.split(separator: "-").compactMap { Int($0) }
        guard n.count == 3, (1...12).contains(n[1]) else { return iso }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        guard let date = cal.date(from: DateComponents(year: n[0], month: n[1], day: n[2])) else { return iso }
        let wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][cal.component(.weekday, from: date) - 1]
        return "\(wd) \(n[2]) \(months[n[1] - 1])"
    }

    /// Læs en tastet kurs, pips eller lots. Ét skilletegn er altid decimaltegnet: "1,0835" og "1.0835", også "154,320".
    /// Er begge der, er det sidste decimaltegnet. Skæve grupper som "1,00.5" og "1.2.3" afvises i stedet for at blive gættet.
    static func parse(_ text: String) -> Double? {
        let s = text.filter { !$0.isWhitespace && $0 != "$" && $0 != "%" }
        for (re, group) in [(#"^-?\d{1,3}(,\d{3})+\.\d+$"#, ","), (#"^-?\d{1,3}(\.\d{3})+,\d+$"#, ".")] where s.range(of: re, options: .regularExpression) != nil {
            return Double(s.replacingOccurrences(of: group, with: "").replacingOccurrences(of: ",", with: "."))
        }
        guard s.range(of: #"^-?(\d+([.,]\d*)?|[.,]\d+)$"#, options: .regularExpression) != nil, let x = Double(s.replacingOccurrences(of: ",", with: ".")), x.isFinite else { return nil }
        return x
    }

    /// Læs et tastet beløb. Som `parse`, men hele grupper à tre er tusinder: "10,000", "10.000" og "1,234,567".
    /// "0.500" er stadig en halv, og "10.50" er ti en halv.
    static func parseMoney(_ text: String) -> Double? {
        let s = text.filter { !$0.isWhitespace && $0 != "$" }
        if s.range(of: #"^-?[1-9]\d{0,2}(,\d{3})+$|^-?[1-9]\d{0,2}(\.\d{3})+$"#, options: .regularExpression) != nil { return Double(s.filter { $0 != "," && $0 != "." }) }
        return parse(s)
    }
}
