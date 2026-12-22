// Farver og skrift til hele appen. Se apple/DESIGN.md. Filen bygges også ind i widgets, så den må ikke bruge andre dele af temaet.
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
    }
}

enum QS {
    // Flader, mørkest først
    static let bg = Color(hex: 0x07080A)
    static let base = Color(hex: 0x0B0D10)
    static let panel = Color(hex: 0x101318)
    static let raised = Color(hex: 0x181C23)
    static let rule = Color.white.opacity(0.10)
    static let edge = Color.white.opacity(0.18)

    // Tekst
    static let bone = Color(hex: 0xEFEAE0)
    static let dim = Color(hex: 0x929AA6)

    /// Det aktive valg, skærmens ene handling, og en grænse eller noget, der kræver dig nu. Aldrig pynt.
    static let orange = Color(hex: 0xFF5A1F)
    /// Positivt, tændt og i orden
    static let up = Color(hex: 0x3ECF9A)
    /// Tab og fald
    static let down = Color(hex: 0xF25F6B)
    /// Usikkert, få data eller gammelt
    static let amber = Color(hex: 0xF2B33D)
    /// Ordene Sell og Sold, og oplysninger uden god eller dårlig side
    static let ice = Color(hex: 0x6FC3DC)

    // Serier i diagrammer, altid i den rækkefølge. Prøvet mod panelets farve for farveblindhed og kontrast.
    static let series = [Color(hex: 0xF0592B), Color(hex: 0x2E9DBD), Color(hex: 0xB08D2E)]
    /// Søjler over og under nul. Fortegnet står altid også som tekst eller retning.
    static let gain = Color(hex: 0x22B07D), loss = Color(hex: 0xE5484D)

    /// Hjørner: 4 på mærker og knapper, 6 på paneler
    static let corner: CGFloat = 4, panelCorner: CGFloat = 6

    /// Farven til et tal med fortegn
    static func sign(_ x: Double?) -> Color { x.map { $0 > 0 ? up : $0 < 0 ? down : bone } ?? dim }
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
        self.scrollContentBackground(.hidden).background(QS.bg).foregroundStyle(QS.bone).tint(QS.orange).navigationTitle(title)
    }
}
