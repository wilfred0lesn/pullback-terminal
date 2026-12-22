// Runde 4: de 23 strategier, der blev prøvet på 2014–2026, mod de grænser, der var låst på forhånd.
// Resultatet er forseglet og ændrer sig ikke, og serveren har det kun i sin webside. Derfor ligger det her; testen holder det op mod research/results-round4-insample.json.
import Foundation

enum Round4 {
    struct Row: Identifiable, Sendable {
        let id, family, label: String
        /// Romano-Wolf-p og Deflated Sharpe tager højde for, at 23 er prøvet
        let sharpe, rwP, dsr, m4: Double
        let perYear: Double?
        /// Afgjort af reglerne på forhånd, ikke af appen
        let eligible: Bool
        var passes: (rw: Bool, dsr: Bool, m4: Bool) { (rwP < gate.rwP, dsr >= gate.dsr, m4 > bar) }
    }
    static let gate = (rwP: 0.05, dsr: 0.95, pbo: 0.2)
    static let from = "2014-01-02", to = "2026-11-13"
    static let seal = "f9bdcaa7c831e466a8a14b78f03c294bbed0acc3b817cdd75bba321fc1a98762", frozen = "3b7cf5e97759fbb250588a5139ae4b81305d3d8c7d0ca3e5336905142da241ee"
    /// Risikoen for, at det bedste valg er overtilpasset
    static let pbo = 0.1919
    /// C1, som den handles i dag. Kontrol, uden for de 23.
    static let control = (sharpe: 0.2153, m4: -0.008385)
    /// Den bedste C1. En strategi skal slå den.
    static let bar = max(control.m4, rows.first { $0.id == "T01" }?.m4 ?? control.m4)

    static let rows: [Row] = [
        .init(id: "T01", family: "F0", label: "C1 with lag", sharpe: 0.3202, rwP: 0.7339, dsr: 0.115, m4: -0.009708, perYear: 44.2, eligible: false),
        .init(id: "T02", family: "F1", label: "TSMOM 1 month", sharpe: -0.5364, rwP: 1, dsr: 0, m4: -0.008989, perYear: 87.5, eligible: false),
        .init(id: "T03", family: "F1", label: "TSMOM 3 months", sharpe: -0.5815, rwP: 1, dsr: 0, m4: -0.009027, perYear: 86.4, eligible: false),
        .init(id: "T04", family: "F1", label: "TSMOM 12 months", sharpe: -0.1272, rwP: 0.9988, dsr: 0.0024, m4: -0.009332, perYear: 81.7, eligible: false),
        .init(id: "T05", family: "F1", label: "TSMOM blend", sharpe: -0.3898, rwP: 1, dsr: 0.0001, m4: -0.009527, perYear: 81.7, eligible: false),
        .init(id: "T06", family: "F2", label: "Carry HML3", sharpe: -0.2332, rwP: 0.9994, dsr: 0.0006, m4: -0.009763, perYear: 65.1, eligible: false),
        .init(id: "T07", family: "F2", label: "Carry HML2", sharpe: -0.0676, rwP: 0.9952, dsr: 0.0046, m4: -0.009769, perYear: 44.3, eligible: false),
        .init(id: "T08", family: "F2", label: "Dollar carry", sharpe: -0.1295, rwP: 0.9988, dsr: 0.0024, m4: -0.008069, perYear: 87.7, eligible: false),
        .init(id: "T09", family: "F3", label: "Carry + trend 12", sharpe: -0.1721, rwP: 0.9988, dsr: 0.0013, m4: -0.009772, perYear: 36.2, eligible: false),
        .init(id: "T10", family: "F3", label: "Carry + trend 3", sharpe: -0.4943, rwP: 1, dsr: 0, m4: -0.0085, perYear: 42.4, eligible: false),
        .init(id: "T11", family: "F3", label: "Carry/TSMOM blend", sharpe: -0.3223, rwP: 1, dsr: 0.0002, m4: -0.0085, perYear: 146.7, eligible: false),
        .init(id: "T12", family: "F4", label: "XS momentum 1 month", sharpe: -0.5376, rwP: 1, dsr: 0, m4: -0.009769, perYear: 81.2, eligible: false),
        .init(id: "T13", family: "F4", label: "XS momentum 3 months", sharpe: -0.9246, rwP: 1, dsr: 0, m4: -0.008499, perYear: 78.3, eligible: false),
        .init(id: "T14", family: "F4", label: "XS momentum 12 months", sharpe: -0.4913, rwP: 1, dsr: 0, m4: -0.009772, perYear: 71.3, eligible: false),
        .init(id: "T15", family: "F5", label: "C1, vol scaled", sharpe: 0.4062, rwP: 0.6237, dsr: 0.1826, m4: -0.009358, perYear: 48, eligible: false),
        .init(id: "T16", family: "F5", label: "TSMOM 12, vol scaled", sharpe: -0.0192, rwP: 0.991, dsr: 0.0078, m4: -0.007726, perYear: 81.7, eligible: false),
        .init(id: "T17", family: "F5", label: "Carry HML3, vol scaled", sharpe: -0.2841, rwP: 1, dsr: 0.0003, m4: -0.009763, perYear: 65.1, eligible: false),
        .init(id: "T18", family: "F5", label: "Carry + trend, vol scaled", sharpe: -0.2293, rwP: 0.9988, dsr: 0.0007, m4: -0.0085, perYear: 36.2, eligible: false),
        .init(id: "T19", family: "F5", label: "XS momentum 1, vol scaled", sharpe: -0.5604, rwP: 1, dsr: 0, m4: -0.009772, perYear: 81.2, eligible: false),
        .init(id: "T20", family: "F6", label: "Equal-risk ensemble (4)", sharpe: -0.357, rwP: 1, dsr: 0.0001, m4: -0.0085, perYear: 275.9, eligible: false),
        .init(id: "T21", family: "F6", label: "50/50 C1 + best partner", sharpe: 0.2115, rwP: 0.8452, dsr: 0.0555, m4: -0.009763, perYear: 129.7, eligible: false),
        .init(id: "T22", family: "F7", label: "C1 on 28 pairs", sharpe: 0.3041, rwP: 0.7281, dsr: 0.1044, m4: -0.010402, perYear: 58.5, eligible: false),
        .init(id: "T23", family: "F7", label: "Vol-filtered carry", sharpe: -0.1646, rwP: 0.9988, dsr: 0.0015, m4: -0.009545, perYear: 44.3, eligible: false),
    ]
}
