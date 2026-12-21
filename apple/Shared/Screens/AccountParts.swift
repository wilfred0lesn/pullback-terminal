// Kontoens fliser: vælger, tabsplads, chance og pladser. Bruges på Overblik, Signaler og Konti.
import SwiftUI

/// Navnet er selv vælgeren, når der er flere konti. Skallerne sætter den i værktøjslinjen.
struct AccountPicker: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        let all = model.dashboard?.accounts.value ?? []
        if let a = model.selectedAccount {
            if all.count > 1 {
                Menu {
                    Picker("Account", selection: Binding(get: { a.id }, set: { model.selectedAccountId = $0 })) {
                        ForEach(all) { Text("\($0.name), \($0.phase)").tag($0.id) }
                    }
                    .pickerStyle(.inline)
                } label: {
                    HStack(spacing: 6) {
                        Text(a.name).qsText(17, .semibold)
                        Image(systemName: "chevron.up.chevron.down").qsText(12, .semibold).foregroundStyle(QS.mute)
                    }
                    .foregroundStyle(QS.ink)
                    .contentShape(Rectangle())
                }
                .menuStyle(.button)
                .buttonStyle(.plain)
                .menuIndicator(.hidden)
                .fixedSize()
                .accessibilityLabel("Account: \(a.name)")
                .accessibilityHint("Choose another account")
            } else {
                Text(a.name).qsText(17, .semibold).foregroundStyle(QS.ink)
            }
        }
    }
}

/// Hvilken konto tallene nedenunder hører til
struct AccountName: View {
    let account: DashboardAccount
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(account.name).qsText(17, .semibold).foregroundStyle(QS.ink)
            Text([account.phase, account.accType].filter { !$0.isEmpty }.joined(separator: ", ")).qsText(14).foregroundStyle(QS.mute)
        }
        .padding(.horizontal, 4)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

// MARK: Tabsplads

extension LossLimits {
    /// Samme forbehold som på nettet, når åbne handler ikke er talt med
    private static let floatCaveat = "Beregnet på lukket balance uden flydende P/L. FTMO måler på equity – tjek equity i MT5, før du handler."
    /// På engelsk og uden gentagelser
    var allCaptions: [String] {
        let lines = captions.map(ServerText.english), caveat = ServerText.english(Self.floatCaveat)
        return includesFloating || lines.contains(caveat) ? lines : [caveat] + lines
    }
}

/// Alle beløb er serverens. Andelen bruges kun til fyldet og procenten ved siden af.
struct RoomTile: View {
    enum Kind { case day, total }
    let kind: Kind
    let limits: LossLimits
    let buffer: AccountBuffer?

    private var room: Double { kind == .day ? limits.dailyLossRoomUsd : limits.maxLossRoomUsd }
    private var atStops: Double { kind == .day ? limits.dailyLossRoomAtStopsUsd : limits.maxLossRoomAtStopsUsd }
    /// Skalaens fulde længde. Uden kontostørrelse findes den ikke.
    private var full: Double? { kind == .day ? limits.dailyLossLimitUsd : buffer.map { $0.acctSize - limits.maxLossFloorUsd } }
    /// Efter en gevinst i dag er der mere plads end grænsen. Så går skalaen op til pladsen, og grænsen mærkes af.
    private var over: Bool { kind == .day && limits.dailyLossLimitUsd > 0 && room > limits.dailyLossLimitUsd }
    /// Kontoens samlede plads begynder ved gulvet, så skalaen går fra 0 til afstanden mellem gulv og start
    private var gauge: Gauge {
        let end = max(full ?? 0, over ? room : 0)
        return Gauge(kind: kind == .day ? .dayRoom : .totalRoom, value: end > 0 ? room : 0, range: 0...max(end, 0), mark: over ? limits.dailyLossLimitUsd : nil, state: warning == nil ? .normal : .broken)
    }
    /// Kun serverens egne beløb afgør, om noget er galt. nil = alt normalt.
    private var warning: String? { room <= 0 ? "Limit broken" : atStops <= 0 ? "Hitting every stop would break it" : nil }

    var body: some View {
        let ink = QS.ink
        GaugeTile(gauge: gauge, clear: over ? 30 : 24) {
            VStack(alignment: .leading, spacing: 6) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(QS.money(room)).qsNum(28, .bold).qsRoll(room)
                    Text(kind == .day ? "loss room left today" : "loss room left in total").qsText(14, .medium)
                }
                .textureProtected(ink)
                if let warning {
                    Note(symbol: room <= 0 ? "xmark.octagon.fill" : "exclamationmark.triangle.fill", text: warning, color: ink).textureProtected(ink)
                }
                if over, limits.currentValueUsd > limits.dayStartBalanceUsd {
                    Text("You are up today, so this is more than the \(QS.money(limits.dailyLossLimitUsd)) limit.").qsNum(13).fixedSize(horizontal: false, vertical: true).textureProtected(ink)
                }
                if limits.openRiskUsd > 0 { Text("\(QS.money(atStops)) if every stop is hit").qsNum(13).textureProtected(ink) }
                HStack {
                    Text(kind == .day ? "$0" : "Floor \(QS.money(limits.maxLossFloorUsd))").textureProtected(ink)
                    Spacer(minLength: 8)
                    if kind == .day { Text("Limit \(QS.money(limits.dailyLossLimitUsd))").textureProtected(ink) } else if let size = buffer?.acctSize { Text("Start \(QS.money(size))").textureProtected(ink) }
                }
                .qsNum(12)
                .padding(.top, 4)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Chance

struct PassTile: View {
    let section: Section<PassProbability>
    static func title(_ s: Section<PassProbability>) -> String { s.value?.metric == "survive" ? "Chance of surviving" : "Chance of passing" }

    var body: some View {
        if let v = section.value {
            let p = whole(v.p), lo = whole(v.lo), hi = whole(v.hi)
            Tile {
                VStack(alignment: .leading, spacing: 12) {
                    Split {
                        VStack(alignment: .leading, spacing: 0) {
                            Text(Self.title(section)).qsText(14, .medium)
                            Text("\(p) in 100").qsNum(28, .bold)
                        }
                    } b: {
                        VStack(alignment: .trailing, spacing: 0) {
                            Text("range \(lo) to \(hi)").qsNum(17, .semibold)
                            Text("lighter and outlined").qsText(13).foregroundStyle(QS.text)
                        }
                    }
                    ChanceGauge(value: v.p, range: min(v.lo, v.hi)...max(v.lo, v.hi))
                }
                .foregroundStyle(QS.ink)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(Self.title(section)): \(p) in 100. Range \(lo) to \(hi).")
        } else {
            MessageTile(title: Self.title(section), text: section.text ?? "", isError: section.isError)
        }
    }

    private func whole(_ x: Double) -> Int { x.isFinite ? Int((max(0, min(1, x)) * 100).rounded()) : 0 }
}

// MARK: Pladser og risiko

struct SlotsTile: View {
    let buffer: AccountBuffer
    var body: some View {
        Tile(padding: 14, alignment: .leading) {
            VStack(alignment: .leading, spacing: 8) {
                SlotDots(used: buffer.slotsUsed, total: buffer.maxOpen)
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(buffer.slotsUsed) of \(buffer.maxOpen)").qsNum(20, .bold).foregroundStyle(QS.ink)
                    Text("trades open").qsText(13).foregroundStyle(QS.mute)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct RiskTile: View {
    let buffer: AccountBuffer
    var body: some View { ValueTile(label: "risk per new trade", value: QS.money(buffer.riskPerNewTradeUsd)) }
}

/// Plads til tab, chance, pladser og risiko samlet
struct AccountGauges: View {
    @Environment(\.qsSpace) private var space
    let account: DashboardAccount

    var body: some View {
        let b = account.buffer.value
        VStack(spacing: TileShape.gap) {
            switch space {
            case .wide:
                TileRow {
                    LossRooms(account: account)
                    PassTile(section: account.pass).tileWeight(1.2)
                    if let b { VStack(spacing: TileShape.gap) { SlotsTile(buffer: b); RiskTile(buffer: b) }.tileWeight(0.62) }
                }
            case .mid:
                TileRow { LossRooms(account: account) }
                TileRow {
                    PassTile(section: account.pass).tileWeight(2)
                    if let b { VStack(spacing: TileShape.gap) { SlotsTile(buffer: b); RiskTile(buffer: b) } }
                }
            case .narrow:
                LossRooms(account: account)
                PassTile(section: account.pass)
                if let b { TileRow { RiskTile(buffer: b).tileWeight(1.35); SlotsTile(buffer: b) } }
            }
            if b == nil { MessageTile(title: "Buffer", text: account.buffer.text ?? "", isError: account.buffer.isError) }
        }
    }
}

struct LossRooms: View {
    let account: DashboardAccount
    var body: some View {
        if let l = account.limits.value {
            RoomTile(kind: .day, limits: l, buffer: account.buffer.value)
            RoomTile(kind: .total, limits: l, buffer: account.buffer.value)
        } else {
            MessageTile(title: "Loss room", text: account.limits.text ?? "", isError: account.limits.isError)
        }
    }
}

/// Forbeholdene samlet nederst
struct AccountNotes: View {
    @Environment(\.qsSpace) private var space
    let account: DashboardAccount

    var body: some View {
        let layout = space == .narrow ? AnyLayout(VStackLayout(alignment: .leading, spacing: 16)) : AnyLayout(HStackLayout(alignment: .top, spacing: 32))
        layout {
            if let l = account.limits.value, !l.allCaptions.isEmpty { Captions(title: "About loss room", lines: l.allCaptions) }
            if let p = account.pass.value, !p.captions.isEmpty { Captions(title: "About the chance", lines: p.captions) }
        }
        .padding(.horizontal, 4)
        .padding(.top, 14)
    }
}
