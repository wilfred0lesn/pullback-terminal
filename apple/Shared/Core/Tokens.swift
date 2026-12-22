// Tokenforbrug: port af src/lib/tokens/usage.ts og læsning af tallene på siden /tokens.
// Optællingen har kun dage og slags tokens. Den kender hverken model, funktion eller pris, så det vises ikke.
import Foundation

struct TokenDay: Decodable, Sendable, Hashable, Identifiable {
    let day: String
    let input, output, cacheWrite, cacheRead, replies: Int
    var id: String { day }
    init(day: String, input: Int, output: Int, cacheWrite: Int, cacheRead: Int, replies: Int) {
        self.day = day; self.input = input; self.output = output; self.cacheWrite = cacheWrite; self.cacheRead = cacheRead; self.replies = replies
    }
    /// [dag, input, output, cache skrevet, cache læst, svar]
    init(from d: Decoder) throws {
        var c = try d.unkeyedContainer()
        day = try c.decode(String.self)
        guard day.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil else { throw DecodingError.dataCorruptedError(in: c, debugDescription: "Ugyldig dag") }
        input = try c.decode(Int.self); output = try c.decode(Int.self); cacheWrite = try c.decode(Int.self); cacheRead = try c.decode(Int.self)
        replies = try c.isAtEnd ? 0 : c.decode(Int.self)
    }
    func total(cache: Bool) -> Int { input + output + cacheWrite + (cache ? cacheRead : 0) }
}

/// Modsat de andre lister springes ingen dag over: en dag, der ikke kan læses, ville gøre summen for lille i stilhed.
struct TokenUsage: Decodable, Sendable {
    let v: Int
    /// Hvornår loggene blev talt, ms
    let asOf: Double
    let days: [TokenDay]
}

enum TokenPeriods {
    struct Period: Sendable, Identifiable, Hashable {
        /// Dagen eller ugens mandag
        let from: String
        let tokens: Int
        /// Perioden før. Den igangværende uge måles kun mod de samme ugedage. nil = før første optalte dag.
        let prev: Int?
        var id: String { from }
        var date: Date { TokenPeriods.date(from) ?? .distantPast }

        /// Mere forbrug er ikke i sig selv et tab, så ændringen har ingen god eller dårlig farve
        var change: String {
            guard let prev else { return Fmt.missing }
            if prev == 0 { return tokens > 0 ? "from 0" : "0%" }
            let p = Double(tokens - prev) / Double(prev) * 100
            return p >= 1000 ? "×\(Fmt.number(Double(tokens) / Double(prev), digits: 0))" : (p > 0 ? "+" : "") + Fmt.pct(p)
        }
    }

    private static let calendar: Calendar = {
        var c = Calendar(identifier: .iso8601)
        c.timeZone = .gmt
        return c
    }()
    private static let style = Date.ISO8601FormatStyle(timeZone: .gmt).year().month().day()
    static func date(_ day: String) -> Date? { try? Date(day, strategy: style) }
    static func add(_ day: String, _ n: Int) -> String { date(day).map { $0.addingTimeInterval(Double(n) * 86_400).formatted(style) } ?? day }
    static func monday(_ day: String) -> String { date(day).map { add(day, -((calendar.component(.weekday, from: $0) + 5) % 7)) } ?? day }
    static func week(_ day: String) -> Int { date(day).map { calendar.component(.weekOfYear, from: $0) } ?? 0 }

    /// Alle dage fra den første til optællingsdagen, også dage uden forbrug, så "dagen før" altid er den rigtige
    static func days(_ u: TokenUsage, cache: Bool) -> [Period] {
        guard let first = u.days.first?.day, let end = u.days.last?.day, date(first) != nil else { return [] }
        let m = Dictionary(u.days.map { ($0.day, $0.total(cache: cache)) }) { $1 }
        let last = max(Fmt.isoDay(Date(timeIntervalSince1970: u.asOf / 1000)), end)
        var out: [Period] = [], d = first
        // Loftet stopper en forkert dato i at give en uendelig liste
        while d <= last, out.count < 4000 {
            out.append(Period(from: d, tokens: m[d] ?? 0, prev: out.last?.tokens))
            d = add(d, 1)
        }
        return out
    }

    static func weeks(_ days: [Period]) -> [Period] {
        guard let first = days.first?.from, let last = days.last?.from else { return [] }
        func sum(_ a: String, _ b: String) -> Int { days.reduce(0) { $1.from >= a && $1.from <= b ? $0 + $1.tokens : $0 } }
        var out: [Period] = [], w = monday(first)
        while w <= last {
            let end = min(add(w, 6), last)
            out.append(Period(from: w, tokens: sum(w, end), prev: w <= first ? nil : sum(add(w, -7), add(end, -7))))
            w = add(w, 7)
        }
        return out
    }

    /// 412345678 → "412.3M"
    static func compact(_ n: Int) -> String {
        let x = Double(n)
        return x >= 1e9 ? "\(Fmt.fixed(x / 1e9, 2))B" : x >= 1e6 ? "\(Fmt.fixed(x / 1e6, 1))M" : x >= 1e3 ? "\(Fmt.fixed(x / 1e3, 0))k" : String(n)
    }
}

/// Next.js lægger sidens data ind som tekst i `self.__next_f.push([1,"…"])`. Her læses kun feltet `usage`; intet køres.
enum TokenPage {
    private static let unreadable = APIError.server("The token page has a new format. Update the app.")

    @concurrent static func read(_ data: Data) async throws -> TokenUsage? { try parse(String(decoding: data, as: UTF8.self)) }

    static func parse(_ html: String) throws -> TokenUsage? {
        let text = payload(html)
        guard let at = text.range(of: #""usage":"#), let raw = value(text[at.upperBound...]) else {
            throw text.contains(#""owner":false"#) ? APIError.forbidden : unreadable
        }
        let json = resolve(raw, text, depth: 0)
        if json == "null" {
            if text.contains(#""owner":false"#) { throw APIError.forbidden }
            return nil
        }
        guard let u = try? JSONDecoder().decode(TokenUsage.self, from: Data(json.utf8)), u.v == 1, zip(u.days, u.days.dropFirst()).allSatisfy({ $0.day < $1.day }) else { throw unreadable }
        return u
    }

    /// Alle tekststykker i rækkefølge
    private static func payload(_ html: String) -> String {
        var out = "", rest = html[...]
        while let a = rest.range(of: "self.__next_f.push(") {
            rest = rest[a.upperBound...]
            guard let b = rest.range(of: ")</script>") else { break }
            struct Chunk: Decodable {
                let text: String?
                init(from d: Decoder) throws { var c = try d.unkeyedContainer(); let kind = try c.decode(Int.self); text = kind == 1 ? try c.decode(String.self) : nil }
            }
            if let c = try? JSONDecoder().decode(Chunk.self, from: Data(rest[..<b.lowerBound].utf8)), let t = c.text { out += t }
            rest = rest[b.upperBound...]
        }
        return out
    }

    /// Én hel JSON-værdi fra begyndelsen af teksten
    private static func value(_ s: Substring) -> String? {
        var depth = 0, quoted = false, escaped = false
        for i in s.indices {
            let ch = s[i]
            if quoted {
                if escaped { escaped = false } else if ch == "\\" { escaped = true } else if ch == "\"" { quoted = false; if depth == 0 { return String(s[...i]) } }
                continue
            }
            switch ch {
            case "\"": quoted = true
            case "{", "[": depth += 1
            case "}", "]":
                if depth == 0 { return String(s[..<i]) }
                depth -= 1
                if depth == 0 { return String(s[...i]) }
            case ",", "\n": if depth == 0 { return String(s[..<i]) }
            default: break
            }
        }
        return nil
    }

    /// Store værdier kan stå på deres egen linje, "1a:{…}", med henvisningen "$1a" i stedet
    private static func resolve(_ json: String, _ text: String, depth: Int) -> String {
        guard depth < 4 else { return json }
        var out = json
        for m in json.matches(of: /"\$([0-9a-f]+)"/) {
            let key = String(m.1)
            guard let line = text.range(of: "\n\(key):") ?? (text.hasPrefix("\(key):") ? text.range(of: "\(key):") : nil), let v = value(text[line.upperBound...]) else { continue }
            out = out.replacingOccurrences(of: String(m.0), with: resolve(v, text, depth: depth + 1))
        }
        return out
    }
}
