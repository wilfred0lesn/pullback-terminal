// Tilgivende afkodning til markeder og analyse: et felt, der mangler eller har en ny form, må ikke vælte hele skærmen.
import Foundation

/// En liste, hvor de poster, der ikke kan læses, springes over
struct Lossy<T: Decodable & Sendable>: Decodable, Sendable {
    let items: [T]
    /// Så mange poster kunne ikke læses
    let skipped: Int
    private struct Anything: Decodable { init(from _: Decoder) throws {} }

    init(from d: Decoder) throws {
        var c = try d.unkeyedContainer(), out: [T] = [], bad = 0
        while !c.isAtEnd {
            if let x = try? c.decode(T.self) { out.append(x) } else { _ = try c.decode(Anything.self); bad += 1 }
        }
        items = out
        skipped = bad
    }
}

extension KeyedDecodingContainer {
    /// nil, når feltet mangler, er null eller har en anden type
    func maybe<T: Decodable>(_ key: Key, _: T.Type = T.self) -> T? { (try? decodeIfPresent(T.self, forKey: key)) ?? nil }
    func text(_ key: Key) -> String { maybe(key) ?? "" }
    func list<T: Decodable & Sendable>(_ key: Key, _: T.Type = T.self) -> [T] { maybe(key, Lossy<T>.self)?.items ?? [] }
}
