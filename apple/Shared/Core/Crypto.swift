// Krypto: svarene fra /api/crypto/rates, /sol-price og /solana. Kun offentlige data og kun læsning.
// Robotterne på nettet kører i browseren og gemmer deres konti dér. Serveren kender dem ikke, så her står kun reglerne.
import Foundation

/// Nationalbankens dagskurs: kroner for 1 dollar
struct UsdRates: Decodable, Sendable {
    struct Day: Decodable, Sendable, Hashable, Identifiable {
        let day: String
        let rate: Double
        var id: String { day }
        init(day: String, rate: Double) { self.day = day; self.rate = rate }
        init(from d: Decoder) throws {
            var c = try d.unkeyedContainer()
            day = try c.decode(String.self)
            rate = try c.decode(Double.self)
        }
    }
    let source: String
    let asOf: Double?
    /// Ældste først
    let days: [Day]
    private enum K: String, CodingKey { case source, asOf, rates }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        source = c.text(.source); asOf = c.maybe(.asOf)
        days = try c.decode(Lossy<Day>.self, forKey: .rates).items.filter { $0.rate > 0 }.sorted { $0.day < $1.day }
    }
    init(source: String, asOf: Double?, days: [Day]) { self.source = source; self.asOf = asOf; self.days = days }

    /// De seneste `count` bankdage, tyndet ud til højst `limit` punkter. Det nyeste er altid med.
    func recent(_ count: Int, limit: Int = 320) -> [Day] {
        let x = Array(days.suffix(count)), step = max(1, Int((Double(x.count) / Double(limit)).rounded(.up)))
        return x.enumerated().filter { (x.count - 1 - $0.offset) % step == 0 }.map(\.element)
    }
}

/// SOL i dollars pr. fem minutter
struct SolPrices: Decodable, Sendable {
    struct Point: Sendable, Hashable, Identifiable {
        let t: Double
        let px: Double
        var id: Double { t }
        var date: Date { Date(timeIntervalSince1970: t) }
    }
    let source: String
    let points: [Point]
    private enum K: String, CodingKey { case source, prices }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        source = c.text(.source)
        points = try c.decode([String: Lossy<[Double]>].self, forKey: .prices).values.flatMap(\.items)
            .filter { $0.count == 2 && $0[1] > 0 }.map { Point(t: $0[0], px: $0[1]) }.sorted { $0.t < $1.t }
    }
    init(source: String, points: [Point]) { self.source = source; self.points = points }

    var last: Point? { points.last }
    /// Det seneste døgn op til sidste kurs
    var day: [Point] { last.map { end in points.filter { $0.t >= end.t - 86_400 } } ?? [] }
    /// Ændring i procent over det seneste døgn. nil, når der ikke er et helt døgn at måle på.
    var change: Double? {
        guard let end = last, let start = day.first, end.t - start.t > 82_800 else { return nil }
        return (end.px / start.px - 1) * 100
    }
    /// UTC-dagene, der dækker det seneste døgn
    static func days(_ now: Date) -> [String] {
        let f = Date.ISO8601FormatStyle(timeZone: .gmt).year().month().day()
        return [now.addingTimeInterval(-86_400), now].map { $0.formatted(f) }
    }
}

struct SolLeg: Decodable, Sendable, Hashable {
    let a: String
    let q: Double
    /// Navne på kendte tokens efter mint-adressen, som i tax.ts. Ukendte vises med adressen, så et falsk navn ikke kan snyde.
    private static let known = [
        "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263": "BONK", "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm": "WIF", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN": "JUP",
        "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv": "PENGU", "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN": "TRUMP",
    ]
    var amount: String { q.formatted(.number.precision(.significantDigits(1...6)).locale(Locale(identifier: "en_US"))) }
    var symbol: String { Self.known[a] ?? (a.count > 30 ? "\(a.prefix(4))…\(a.suffix(4))" : a) }
}

struct SolEntry: Decodable, Sendable, Identifiable {
    let id: String
    let t: Double
    /// swap, in, out, fee eller other
    let kind: String
    let out, got, fees: [SolLeg]
    let note: String?
    private enum K: String, CodingKey { case id, t, kind, out, `in`, fees, note }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        t = try c.decode(Double.self, forKey: .t)
        kind = c.text(.kind)
        out = c.list(.out); got = c.list(.in); fees = c.list(.fees); note = c.maybe(.note)
    }
    var date: Date { Date(timeIntervalSince1970: t / 1000) }
    var title: String {
        switch kind {
        case "swap": "Swap"
        case "in": "Received"
        case "out": "Sent"
        case "fee": "Fee"
        default: "Other"
        }
    }
    private static func side(_ l: [SolLeg]) -> String { l.map { "\($0.amount) \($0.symbol)" }.joined(separator: " + ") }
    var line: String {
        let a = Self.side(out), b = Self.side(got)
        if !a.isEmpty, !b.isEmpty { return "\(a) → \(b)" }
        return a.isEmpty ? b.isEmpty ? Self.side(fees) : b : a
    }
}

struct SolPage: Decodable, Sendable {
    let entries: [SolEntry]
    /// Fortsæt herfra. nil = der er ikke mere.
    let next: String?
    private enum K: String, CodingKey { case entries, next }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        entries = try c.decode(Lossy<SolEntry>.self, forKey: .entries).items
        next = c.maybe(.next)
    }
    init(entries: [SolEntry], next: String?) { self.entries = entries; self.next = next }
}

/// Hvad der ligger på adressen lige nu
struct SolBalance: Decodable, Sendable {
    let sol: Double
    let tokens: [SolLeg]
    private enum K: String, CodingKey { case sol, tokens }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        sol = try c.decode(Double.self, forKey: .sol)
        tokens = c.list(.tokens)
    }
    init(sol: Double, tokens: [SolLeg]) { self.sol = sol; self.tokens = tokens }
}

/// Port af classifyInput i tax.ts. Alt, der kan være en seed phrase eller en privat nøgle, afvises og gemmes aldrig.
enum SolAddress: Equatable {
    case address(String), secret, bad

    init(_ raw: String) {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if (32...44).contains(s.count), Self.bytes(s) == 32 { self = .address(s) }
        else if s.contains(where: { $0.isWhitespace || ",;[]".contains($0) }) || s.count > 50 { self = .secret }
        else { self = .bad }
    }

    /// Antal bytes i en base58-tekst. nil = ikke base58.
    private static func bytes(_ s: String) -> Int? {
        let alphabet = Array("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz")
        var out: [UInt8] = []
        for ch in s {
            guard var carry = alphabet.firstIndex(of: ch) else { return nil }
            for i in out.indices {
                carry += Int(out[i]) * 58
                out[i] = UInt8(carry & 0xff)
                carry >>= 8
            }
            while carry > 0 { out.append(UInt8(carry & 0xff)); carry >>= 8 }
        }
        return s.prefix { $0 == "1" }.count + out.count
    }
}

/// Robotternes regler og antagelser fra src/lib/crypto/paper.ts og turbo.ts. Faste tekster, ikke resultater.
struct CryptoBot: Identifiable, Sendable {
    let id, name, tempo, rule, proof: String

    static let calm: [CryptoBot] = [
        .init(id: "trend", name: "TREND", tempo: "Days", rule: "Holds BTC, ETH and SOL after new highs in nine windows from 5 to 360 days. Sells below the middle of the window.", proof: "Passed a sealed test, 2022–2026"),
        .init(id: "hour", name: "BREAKOUT", tempo: "Hours", rule: "Buys when an hour closes above the last 24 and the price is higher than a week ago. Sells below the middle.", proof: "Little evidence"),
        .init(id: "spurt", name: "SPURT", tempo: "Minutes", rule: "Buys memecoins that jump to a new hourly high. Out at +1.5%, −1% or after 30 minutes.", proof: "No evidence"),
        .init(id: "flash", name: "FLASH", tempo: "Seconds", rule: "Buys when the order book is full of buyers and the price rises. Out after 20 seconds or when the pressure turns.", proof: "Expected to lose"),
        .init(id: "coin", name: "COIN TOSS", tempo: "Seconds", rule: "Buys at random and sells after 20 seconds. Same coins and amounts as FLASH.", proof: "Pure chance"),
    ]
    static let turbo: [CryptoBot] = [
        .init(id: "lynx", name: "FLASH X", tempo: "8 s", rule: "Follows the order book: up when buyers dominate, down when sellers do.", proof: "Leveraged, both ways"),
        .init(id: "jagt", name: "CHASE", tempo: "15 s", rule: "Jumps on a sudden move in the same direction.", proof: "Leveraged, both ways"),
        .init(id: "mod", name: "COUNTER", tempo: "15 s", rule: "Does the exact opposite of CHASE and bets that the move turns.", proof: "Leveraged, both ways"),
        .init(id: "flok", name: "FLOCK", tempo: "5 s", rule: "When BTC moves first, trades the coins that have not followed yet.", proof: "Leveraged, both ways"),
        .init(id: "terning", name: "DICE", tempo: "8 s", rule: "Random coin, random direction. The yardstick for pure luck.", proof: "Pure chance"),
    ]
}

/// Hvad en handel koster pr. side i robotternes regnestykke, i procent
struct CryptoFee: Identifiable, Sendable {
    let name: String
    let pct: Double
    var id: String { name }
    static let all: [CryptoFee] = [.init(name: "SOL spot", pct: 0.02), .init(name: "Perps", pct: 0.095), .init(name: "Other spot", pct: 0.1)]
}
