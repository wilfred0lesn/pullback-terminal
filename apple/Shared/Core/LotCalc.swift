// Lotberegneren: tro port af calcLots i src/lib/lotcalc.ts og sizeLots i src/lib/quant/sizing.ts.
// Ret aldrig her alene. Testene sammenligner med tal fra den rigtige TypeScript.
import Foundation

enum LotCalc {
    /// Tab i R ved et stop med 1R gap plus omkostninger (STRESS_STOP_R i config.ts)
    static let stressStopR = 2.2

    enum Status: String, Sendable {
        case ok
        /// Kun et gap bryder et loft
        case gap
        /// Stoppet bryder et loft
        case breach
        /// Mindste lot er over budgettet
        case tooSmall = "too-small"
    }

    struct Input: Sendable, Equatable {
        var sym: String
        /// 1 = køb, -1 = sælg
        var side: Int
        var entry: Double
        var stopPips: Double
        var riskUsd: Double
        /// USD-værdi af én enhed quote-valuta
        var usdPerUnit: Double
        var balance: Double
        var acctSize: Double
        var dayLossPct: Double = 5
        var maxLossPct: Double = 10
        /// Tabt i dag, inkl. åbne handlers urealiserede tab (positivt tal)
        var lostToday: Double = 0
        var lotUnits: Double = 100_000
        var lotStep: Double = 0.01
    }

    struct Result: Sendable, Equatable {
        let lots: Double
        /// Faktisk risiko efter nedrunding til lot-step
        let riskUsd: Double
        /// I procent af kontostørrelsen (2,2 = 2,2 %)
        let riskPct: Double
        let stopPx: Double
        let pipUsd: Double
        /// Plads tilbage før det daglige og det samlede tabsloft
        let dayRoom: Double
        let totalRoom: Double
        /// Tab hvis stoppet springes over med 1R gap plus omkostninger
        let gapLoss: Double
        let status: Status
    }

    private static func pos(_ x: Double) -> Bool { x.isFinite && x > 0 }

    /// nil = noget mangler eller er ugyldigt
    static func calc(_ i: Input) -> Result? {
        guard let p = Pairs.find(i.sym), i.side == 1 || i.side == -1,
              [i.entry, i.stopPips, i.riskUsd, i.usdPerUnit, i.balance, i.acctSize, i.dayLossPct, i.maxLossPct, i.lotUnits, i.lotStep].allSatisfy(pos),
              i.lostToday >= 0, i.lostToday.isFinite else { return nil }
        let dist = i.stopPips * p.pip
        let stopPx = i.entry - Double(i.side) * dist
        guard stopPx > 0 else { return nil }
        let z = sizeLots(riskBudgetUsd: i.riskUsd, stopDist: dist, usdPerUnit: i.usdPerUnit, lotUnits: i.lotUnits, lotStep: i.lotStep)
        let dayRoom = (i.acctSize * i.dayLossPct) / 100 - i.lostToday
        let totalRoom = i.balance - i.acctSize * (1 - i.maxLossPct / 100)
        let room = min(dayRoom, totalRoom)
        let gapLoss = z.riskUsd * stressStopR
        // FTMO's loft er brudt, når tabet NÅR grænsen, så lig med tæller som brud
        let status: Status = room <= 0 || z.riskUsd >= room ? .breach : !z.ok ? .tooSmall : gapLoss >= room ? .gap : .ok
        return Result(lots: z.lots, riskUsd: z.riskUsd, riskPct: (z.riskUsd / i.acctSize) * 100, stopPx: stopPx,
                      pipUsd: z.lots * i.lotUnits * p.pip * i.usdPerUnit, dayRoom: dayRoom, totalRoom: totalRoom, gapLoss: gapLoss, status: status)
    }

    /// USD-værdi af én enhed quote-valuta, når den kan udledes af parrets egen kurs; ellers nil (brugeren taster selv).
    static func usdPerUnitFromPrice(_ sym: String, _ px: Double) -> Double? {
        guard let p = Pairs.find(sym) else { return nil }
        if p.quote == "USD" { return 1 }
        return p.base == "USD" && px > 0 ? 1 / px : nil
    }

    /// Rund ned til lot-step uden flydende-komma-fejl (0.03 / 0.01 = 2.9999999999999996).
    static func floorToStep(_ x: Double, _ step: Double) -> Double {
        guard x > 0, step > 0 else { return 0 }
        let k = (x / step + 1e-9).rounded(.down)
        let decimals = max(0, Int((-log10(step) - 1e-9).rounded(.up)))
        return Double(Fmt.fixed(k * step, decimals)) ?? 0
    }

    static func sizeLots(riskBudgetUsd: Double, stopDist: Double, usdPerUnit: Double, lotUnits: Double, lotStep: Double) -> (lots: Double, riskUsd: Double, riskPerLot: Double, ok: Bool) {
        let riskPerLot = stopDist * usdPerUnit * lotUnits
        guard riskPerLot > 0 else { return (0, 0, .nan, false) }
        let lots = floorToStep(riskBudgetUsd / riskPerLot, lotStep)
        return (lots, lots * riskPerLot, riskPerLot, lots >= lotStep - 1e-12)
    }
}
