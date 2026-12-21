// Swift-udgaven af src/lib/dashboard-types.ts (DashboardV1), src/lib/mt5watch.ts og src/lib/data/news.ts.
// Principper fra kontrakten: serveren beregner alle tal; appen viser dem kun.
import Foundation

/// ok | empty | error. Én fejlet sektion vælter ikke resten. `message` er dansk og klar til visning.
enum Section<T: Decodable & Sendable>: Decodable, Sendable {
    case ok(T)
    case empty(reason: String, message: String)
    case error(code: String, message: String)

    private enum K: String, CodingKey { case state, data, reason, code, message }

    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        switch try c.decode(String.self, forKey: .state) {
        case "ok": self = .ok(try c.decode(T.self, forKey: .data))
        case "empty": self = .empty(reason: try c.decode(String.self, forKey: .reason), message: try c.decode(String.self, forKey: .message))
        case "error": self = .error(code: try c.decode(String.self, forKey: .code), message: try c.decode(String.self, forKey: .message))
        case let s: throw DecodingError.dataCorruptedError(forKey: .state, in: c, debugDescription: "Ukendt tilstand \(s)")
        }
    }

    var value: T? { if case .ok(let v) = self { v } else { nil } }
    /// Besked når sektionen er tom eller fejlet
    var message: String? {
        switch self {
        case .ok: nil
        case .empty(_, let m), .error(_, let m): m
        }
    }
    var isError: Bool { if case .error = self { true } else { false } }
}

struct Instant: Decodable, Sendable, Hashable {
    let ms: Double
    let dkClock: String
    let dkStamp: String
    var date: Date { Date(timeIntervalSince1970: ms / 1000) }
}

struct PairFreshness: Decodable, Sendable { let sym: String; let lastClosedDay: String; let final: Bool; let liveHourOpenMs: Double?; let liveHourOpenDk: String? }

struct NextCron: Decodable, Sendable { let ms: Double; let dkClock: String; let dkStamp: String; let slot: String }

struct DataFreshness: Decodable, Sendable {
    let lastRefreshOkAt: Double?
    let lastRefreshOkDk: String?
    let lastRefreshOk: Instant?
    let snapshotAsof: Double
    let lastClosed: String
    let dataFinal: Bool
    let stalePairs: [String]
    let stale: Bool
    let refreshing: Bool
    let lastError: String?
    let pairs: [PairFreshness]
    let nextCron: NextCron?
}

struct TimeWindow: Decodable, Sendable { let start: Instant; let end: Instant }

struct SessionInfo: Decodable, Sendable {
    /// "open" | "pre_close" | "rollover" | "weekend"
    let phase: String
    let marketOpen: Bool
    let forming: String?
    let lastClosed: String
    let nextClose: Instant
    let rolloverWindow: TimeWindow
    let activeRollover: TimeWindow?
    let adviceDk: String?
}

struct SignalToday: Decodable, Sendable, Identifiable, Hashable {
    let sym: String
    /// 1 = køb, -1 = sælg
    let side: Int
    let sig: Int
    let signalDay: String
    let entryRef: Double
    let stop: Double
    let dist: Double
    let digits: Int
    let pip: Double
    let tpZone: Double
    let timeStopDay: String?
    var id: String { "\(sym)-\(side)-\(signalDay)" }
}

struct AccountSignal: Decodable, Sendable, Identifiable {
    let sym: String
    let side: Int
    let lots: Double
    let riskUsd: Double
    let sizingOk: Bool
    let taken: Bool
    let clash: String?
    let gapAdjusted: Bool
    let rank: Int
    var id: String { "\(sym)-\(side)" }
}

struct PositionItem: Decodable, Sendable, Identifiable {
    let tradeId: String
    let sym: String
    let side: Int
    let lots: Double
    let entryPx: Double
    let stopPx: Double
    let riskUsd: Double
    let openedAt: String
    let nowPx: Double?
    let pnlUsd: Double?
    let r: Double?
    /// "hold" | "exit" | "stop" | "flat"
    let status: String
    let why: String
    let exitAtClose: Bool
    let pendingReason: String?
    var id: String { tradeId }
}

struct AccountBuffer: Decodable, Sendable {
    let balanceUsd: Double
    let acctSize: Double
    let hardFloorUsd: Double
    let softFloorUsd: Double
    let cushionUsd: Double
    let riskPerNewTradeUsd: Double
    let needToTargetUsd: Double?
    let openRiskUsd: Double
    let floatingUsd: Double
    let slotsUsed: Int
    let maxOpen: Int
    let capped: Bool
    let stressRoomUsd: Double?
    let stressCapped: Bool
}

struct LossLimits: Decodable, Sendable {
    let dayStartBalanceUsd: Double
    let dayStartDk: String
    let currentValueUsd: Double
    let dailyLossLimitUsd: Double
    let dailyLossFloorUsd: Double
    let dailyLossRoomUsd: Double
    let maxLossFloorUsd: Double
    let maxLossRoomUsd: Double
    let openRiskUsd: Double
    let dailyLossRoomAtStopsUsd: Double
    let maxLossRoomAtStopsUsd: Double
    let includesFloating: Bool
    /// Forbehold, vises uændret
    let captions: [String]
}

struct EdgeR: Decodable, Sendable { let mean: Double; let lo: Double; let hi: Double; let n: Int }

struct PassProbability: Decodable, Sendable {
    /// "pass" | "survive"
    let metric: String
    let p: Double
    let lo: Double
    let hi: Double
    let edgeR: EdgeR
    let horizonTrades: Int
    /// Vises uændret; første linje er horisonten
    let captions: [String]
}

struct DashboardAccount: Decodable, Sendable, Identifiable {
    let id: String
    let name: String
    let phase: String
    let accType: String
    let buffer: Section<AccountBuffer>
    let limits: Section<LossLimits>
    let pass: Section<PassProbability>
    let positions: Section<[PositionItem]>
    let signals: Section<[AccountSignal]>
}

struct Dashboard: Decodable, Sendable {
    let version: Int
    let asOf: Instant
    let freshness: Section<DataFreshness>
    let session: Section<SessionInfo>
    let signals: Section<[SignalToday]>
    let accounts: Section<[DashboardAccount]>
}

struct Mt5Watch: Decodable, Sendable, Equatable {
    let v: Int
    let at: Double
    let running: Bool
    let algo: Bool?
    let ea: Bool?
}

struct NewsItem: Decodable, Sendable, Identifiable, Hashable {
    let t: Double
    let src: String
    let title: String
    let url: String
    let ccy: [String]
    var id: String { url + String(t) }
}

struct NewsData: Decodable, Sendable { let asof: Double; let items: [NewsItem]; let failed: [String] }
