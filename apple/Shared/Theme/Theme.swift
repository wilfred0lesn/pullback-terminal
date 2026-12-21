// Obsidian-paletten fra src/app/globals.css. Kun mørkt tema.
// Retning (køb/sælg) er rav/is: long/short. Tilstand og resultat er up/down.
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
    }
}

enum QS {
    static let bg = Color(hex: 0x000000)
    static let surface = Color(hex: 0x0a0b0d)
    static let surface2 = Color(hex: 0x111316)
    static let card = Color(hex: 0x141416)
    static let line = Color(hex: 0x1e2228)
    static let line2 = Color(hex: 0x343a43)
    static let ink = Color(hex: 0xe8eaed)
    static let text = Color(hex: 0xb4bac3)
    static let mute = Color(hex: 0x8a919c)
    static let slate = Color(hex: 0x7f9cbd)
    static let ochre = Color(hex: 0xc48b3b)
    static let long = Color(hex: 0xd9944a)
    static let short = Color(hex: 0x63b3d1)
    static let up = Color(hex: 0xa9c46c)
    static let down = Color(hex: 0xe5604f)
    static let off = Color(hex: 0x1b1f24)

    static func side(_ s: Int) -> Color { s >= 0 ? long : short }
    static func pnl(_ x: Double) -> Color { x > 0 ? up : x < 0 ? down : text }

    /// Fliser på den sorte bund
    static let tile = Color(hex: 0x161618)
    static let edge = Color.white.opacity(0.09)
    /// Slate gjort lidt klarere, så teksturerne lyser. Betyder "alt normalt".
    static let calm = Color(hex: 0x6aa9ea)

    /// Gråviolet til det samlede tabsrum: roligt, og kan ikke forveksles med en advarsel
    static let haze = Color(hex: 0xa3a4c4)

    /// Tal: SF Pro med faste cifre, så de ikke hopper, når de skifter
    static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight).monospacedDigit() }

    /// Beløb til visning: hele beløb fra 100 vises uden ",00". Er der ører, vises de altid.
    static func money(_ x: Double?, plus: Bool = false) -> String {
        let whole = x.map { abs($0) >= 100 && abs($0 - $0.rounded()) < 0.005 } ?? false
        return plus ? Fmt.signedUsd(x, digits: whole ? 0 : 2) : Fmt.usd(x, digits: whole ? 0 : 2)
    }
}
