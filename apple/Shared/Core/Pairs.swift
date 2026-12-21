// Valutaparrene terminalen handler. Samme tabel som LIVE_SYMBOLS i src/lib/config.ts.
import Foundation

struct Pair: Identifiable, Hashable, Sendable {
    let sym: String
    /// 1 pip i prisenheder
    let pip: Double
    /// Decimaler i kursvisning
    let digits: Int
    var id: String { sym }
    var base: String { String(sym.prefix(3)) }
    var quote: String { String(sym.suffix(3)) }
}

enum Pairs {
    /// Kernepar først, derefter hold-out-parrene (samme rækkefølge som på nettet)
    static let all: [Pair] = [
        "EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD", "EURJPY", "GBPJPY", "EURGBP",
        "EURCHF", "EURAUD", "EURCAD", "GBPCHF", "GBPAUD", "AUDNZD", "AUDJPY", "CADJPY", "CHFJPY", "NZDJPY",
    ].map { $0.hasSuffix("JPY") ? Pair(sym: $0, pip: 0.01, digits: 3) : Pair(sym: $0, pip: 0.0001, digits: 5) }

    private static let map = Dictionary(uniqueKeysWithValues: all.map { ($0.sym, $0) })

    static func find(_ sym: String) -> Pair? { map[sym] }
    /// Decimaler for et par; 5 hvis parret er ukendt
    static func digits(_ sym: String) -> Int { map[sym]?.digits ?? 5 }
}
