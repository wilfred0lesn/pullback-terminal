// Farver og skrift til hele appen. Se apple/DESIGN.md. Filen bygges også ind i widgets, så den må ikke bruge andre dele af temaet.
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
    }
}

enum QS {
    // Flader: mat sort og mørkt metal
    static let bg = Color(hex: 0x030405)
    static let base = Color(hex: 0x06080B)
    static let panel = Color(hex: 0x0A0C10)
    static let raised = Color(hex: 0x141820)
    static let rule = Color.white.opacity(0.08)
    static let edge = Color.white.opacity(0.15)

    // Tekst: kold wolfram og stål. `bone` er også alt, der er valgt, og skærmens ene handling.
    static let bone = Color(hex: 0xF0F3F7)
    static let dim = Color(hex: 0x7C8594)
    /// Kun streger og ticks, der ikke er nået. For mørk til tekst, der skal læses.
    static let faint = Color(hex: 0x525B68)

    /// Positivt, tændt og i orden
    static let up = Color(hex: 0x2BB884)
    /// Tab, fald, og en tabsgrænse: stregen selv, og når den er nået
    static let down = Color(hex: 0xD94B57)
    /// Se efter: usikkert, få data, gammelt, eller noget der venter på dig. Aldrig på knapper, faner eller valg.
    static let amber = Color(hex: 0xC89232)
    /// Ordene Sell og Sold, og oplysninger uden god eller dårlig side
    static let ice = Color(hex: 0x6B93B8)

    // Serier i diagrammer, altid i den rækkefølge. Den anden og tredje er lige lyse, så den tredje er altid stiplet (`thirdDash`).
    static let series = [Color(hex: 0xE4E9F0), Color(hex: 0x6B93B8), Color(hex: 0x8A94A6)]
    static let thirdDash: [CGFloat] = [5, 3]
    /// Søjler over og under nul. Fortegnet står altid også som tekst eller retning.
    static let gain = Color(hex: 0x2BB884), loss = Color(hex: 0xD94B57)

    /// Hjørner: 4 på mærker og knapper, 6 på paneler
    static let corner: CGFloat = 4, panelCorner: CGFloat = 6

    /// Farven til et tal med fortegn
    static func sign(_ x: Double?) -> Color { x.map { $0 > 0 ? up : $0 < 0 ? down : bone } ?? dim }
    /// Dommens ord. Rødt kun, når en tabsgrænse er nået.
    static func verdict(_ word: String, urgent: Bool) -> Color { urgent ? (word == "Stop" ? down : amber) : word == Fmt.side(-1) ? ice : bone }
    static func side(_ s: Int) -> Color { s >= 0 ? bone : ice }

    static func money(_ x: Double?, plus: Bool = false) -> String { Fmt.money(x, plus: plus) }
}

// MARK: Fire stemmer

/// SF Pro med faste cifre. Følger brugerens tekststørrelse.
private struct Plain: ViewModifier {
    @ScaledMetric private var size: CGFloat
    let weight: Font.Weight
    init(_ size: CGFloat, _ weight: Font.Weight) {
        _size = ScaledMetric(wrappedValue: size, relativeTo: size >= 34 ? .largeTitle : size >= 22 ? .title : size >= 15 ? .body : .footnote)
        self.weight = weight
    }
    func body(content: Content) -> some View { content.font(.system(size: size, weight: weight)).monospacedDigit() }
}

/// SF Mono: alle priser, beløb, procenter, R, tidspunkter og aflæsninger
private struct Mono: ViewModifier {
    @ScaledMetric private var size: CGFloat
    let weight: Font.Weight
    init(_ size: CGFloat, _ weight: Font.Weight) {
        _size = ScaledMetric(wrappedValue: size, relativeTo: size >= 22 ? .title : size >= 15 ? .body : .footnote)
        self.weight = weight
    }
    func body(content: Content) -> some View { content.font(.system(size: size, weight: weight, design: .monospaced)).monospacedDigit() }
}

/// Små versaler med luft imellem: navne på paneler, spalter og aflæsninger
private struct MicroLabel: ViewModifier {
    @ScaledMetric private var size: CGFloat
    init(_ size: CGFloat) { _size = ScaledMetric(wrappedValue: size, relativeTo: .caption2) }
    func body(content: Content) -> some View { content.font(.system(size: size, weight: .semibold)).tracking(1.3).textCase(.uppercase) }
}

/// SF Pro Expanded Black: dommen, parnavne og lots
private struct Voice: ViewModifier {
    @ScaledMetric private var size: CGFloat
    init(_ size: CGFloat) { _size = ScaledMetric(wrappedValue: size, relativeTo: size >= 34 ? .largeTitle : .title2) }
    func body(content: Content) -> some View {
        content.font(.system(size: size, weight: .black)).fontWidth(.expanded).tracking(size * -0.025).lineLimit(1).minimumScaleFactor(0.5)
    }
}

extension View {
    func qsText(_ size: CGFloat = 15, _ weight: Font.Weight = .regular) -> some View { modifier(Plain(size, weight)) }
    func qsMono(_ size: CGFloat = 13, _ weight: Font.Weight = .medium) -> some View { modifier(Mono(size, weight)) }
    func qsLabel(_ size: CGFloat = 10.5) -> some View { modifier(MicroLabel(size)) }
    func qsVoice(_ size: CGFloat) -> some View { modifier(Voice(size)) }

    /// Ens bund til alle native skærme
    func qsScreen(_ title: String) -> some View {
        self.scrollContentBackground(.hidden).background(QS.bg).foregroundStyle(QS.bone).tint(QS.bone).navigationTitle(title)
    }
}
