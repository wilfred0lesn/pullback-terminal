// Altitude: tre blæk på sort. Se apple/DESIGN.md.
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
    }
}

enum QS {
    static let bg = Color(hex: 0x000000)
    static let bone = Color(hex: 0xEDE6D6)
    static let dim = Color(hex: 0x9A968C)
    /// En grænse, et stop eller noget, der kræver dig nu. Aldrig pynt.
    static let orange = Color(hex: 0xFF5A1F)
    /// Kun ordene Sell og Sold
    static let ice = Color(hex: 0x7FB6D9)
    static let rule = Color(hex: 0xEDE6D6).opacity(0.16)

    static func side(_ s: Int) -> Color { s >= 0 ? bone : ice }

    /// Beløb til visning: hele beløb vises uden ".00". Er der cent, vises de altid.
    static func money(_ x: Double?, plus: Bool = false) -> String {
        let whole = x.map { abs($0 - $0.rounded()) < 0.005 } ?? false
        return plus ? Fmt.signedUsd(x, digits: whole ? 0 : 2) : Fmt.usd(x, digits: whole ? 0 : 2)
    }
}

// MARK: To stemmer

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
    func qsVoice(_ size: CGFloat) -> some View { modifier(Voice(size)) }

    /// Ens bund til alle native skærme
    func qsScreen(_ title: String) -> some View {
        self.scrollContentBackground(.hidden).background(QS.bg).foregroundStyle(QS.bone).tint(QS.bone).navigationTitle(title)
    }
}
