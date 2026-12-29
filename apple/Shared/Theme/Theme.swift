// Farver, skrift og mål til hele appen. Reglerne står i docs/design.md. Filen bygges også ind i widgets, så den må ikke bruge andre dele af temaet.
import CoreText
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
    }
}

enum QS {
    // Flader
    static let bg = Color(hex: 0x060606), panel = bg
    /// Rækken under markøren
    static let base = Color(hex: 0x141414)
    /// Den valgte række
    static let raised = Color(hex: 0x242424)

    // Streger
    /// Hårstreg: rækker, net og områder
    static let rule = Color(hex: 0x2B2B2B)
    /// Arkets kant, akser og kanten på en knap
    static let edge = Color(hex: 0x5C5C5C)

    // Tekst
    static let dim = Color(hex: 0x969696)
    static let text = Color(hex: 0xC8C8C8)
    /// Blæk: tal, overskrifter og det valgte
    static let bone = Color(hex: 0xF4F4F4)
    /// Kun en brudt tabsgrænse og en åben handel uden stop. Altid med et ord ved.
    static let alarm = Color(hex: 0xD8483E)

    // Ældre navne. Betydningen ligger i fortegn, form og ord, aldrig i farven.
    static let up = bone, amber = bone, gain = bone
    static let loss = Color(hex: 0xA8A8A8)
    #if WIDGETS
    /// I widgets bruges navnet kun til en brudt grænse
    static let down = alarm
    #else
    static let down = loss
    #endif
    static let ice = dim, faint = edge

    // Serier i diagrammer, altid i den rækkefølge. Den tredje er altid stiplet (`thirdDash`).
    static let series = [bone, dim, Color(hex: 0x7C7C7C)]
    static let thirdDash: [CGFloat] = [5, 4]

    // Stregernes slags
    /// Midterlinje: 10-dages snittet eller nul
    static let centre: [CGFloat] = [9, 3, 2, 3]
    /// Ikke nået endnu: grænse, udgang eller mål
    static let ahead: [CGFloat] = [5, 4]

    /// Ingen runde hjørner. Navnene bliver, så skærmene ikke skal skrives om.
    static let corner: CGFloat = 0, panelCorner: CGFloat = 0

    /// Et tal med fortegn. Tab er lidt mørkere, og fortegnet står altid ved.
    static func sign(_ x: Double?) -> Color { x.map { $0 < 0 ? loss : bone } ?? dim }
    static func verdict(_ word: String, urgent: Bool) -> Color { urgent && word == "Stop" ? alarm : bone }
    static func side(_: Int) -> Color { bone }

    static func money(_ x: Double?, plus: Bool = false) -> String { Fmt.money(x, plus: plus) }

    /// Et rigtigt minus foran tal. En bindestreg i et ord eller en dato bliver stående.
    static func minus(_ s: String) -> String {
        guard s.contains("-") else { return s }
        let a = Array(s)
        return String(a.indices.map { i in
            let next = i + 1 < a.count ? a[i + 1] : " ", last = i > 0 ? a[i - 1] : " "
            return a[i] == "-" && (next.isNumber || next == "$") && !last.isNumber && !last.isLetter && last != "-" ? "−" : a[i]
        })
    }
}

// MARK: Skrift

/// Iosevka Charon Mono i to vægte, med kursiv til mål. Findes filerne ikke, bruges systemets faste skrift.
enum QSFont {
    static let regular = "IosevkaCharonMono-Regular", medium = "IosevkaCharonMono-Medium", italic = "IosevkaCharonMono-Italic", mediumItalic = "IosevkaCharonMono-MediumItalic"
    /// Kun til skærmbilleder fra et program uden bundt. Sættes, før den første tekst tegnes.
    nonisolated(unsafe) static var folder: URL?

    /// Meldes til systemet én gang, første gang en tekst skal bruge skriften. Sand, når alle fire virkelig er fundet på deres eget navn.
    static let ready: Bool = {
        let names = [regular, medium, italic, mediumItalic]
        for n in names {
            guard let u = folder?.appending(path: n + ".woff2") ?? Bundle.main.url(forResource: n, withExtension: "woff2") ?? Bundle.main.url(forResource: n, withExtension: "woff2", subdirectory: "Fonts") else { return false }
            // Svaret bruges ikke: er skriften allerede meldt til, er det også i orden
            CTFontManagerRegisterFontsForURL(u as CFURL, .process, nil)
        }
        return names.allSatisfy { CTFontCopyPostScriptName(CTFontCreateWithName($0 as CFString, 12, nil)) as String == $0 }
    }()

    /// Et tegns bredde som en del af størrelsen
    static var advance: CGFloat { ready ? 0.5 : 0.602 }

    static func font(_ size: CGFloat, medium heavy: Bool = false, italic slanted: Bool = false) -> Font {
        guard ready else {
            let f = Font.system(size: size, weight: heavy ? .medium : .regular, design: .monospaced)
            return slanted ? f.italic() : f
        }
        return .custom(slanted ? (heavy ? mediumItalic : italic) : heavy ? medium : regular, fixedSize: size)
    }
    static func width(_ s: String, _ size: CGFloat) -> CGFloat { CGFloat(s.count) * size * advance }
}

// MARK: Mål

/// Arkets mål. Et lille vindue bliver tættere, før skriften bliver mindre, og et stort får et trin større skrift.
struct SheetSize: Equatable, Sendable {
    /// Højre spalte, tegningshoved, kommandolinje, øverste række, nederste bånd og rækker i en liste
    var column: CGFloat = 412, title: CGFloat = 166, command: CGFloat = 30, top: CGFloat = 70, band: CGFloat = 202, row: CGFloat = 24
    /// Den flade strimmel under et langt ark
    var strip: CGFloat = 34
    var label: CGFloat = 12, data: CGFloat = 13, value: CGFloat = 16, price: CGFloat = 18, head: CGFloat = 22, big: CGFloat = 28, hero: CGFloat = 44
    /// Luft fra en streg til teksten
    var pad: CGFloat = 14
    /// Plads til vinduets tre knapper i den øverste række. 0, hvor der ingen er.
    var lights: CGFloat = 0

    static let regular = SheetSize()
    static let tight = SheetSize(column: 388, title: 156, top: 58, band: 168, row: 20, hero: 36, pad: 12)
    static let narrow = SheetSize(column: 344, title: 156, top: 56, band: 150, row: 20, hero: 34, pad: 11)
    static let large = SheetSize(column: 480, title: 184, command: 34, top: 80, band: 240, row: 29, strip: 38, label: 13, data: 14, value: 18, price: 20, head: 24, big: 32, pad: 16)

    static func fitting(_ s: CGSize) -> SheetSize {
        if s.width >= 1700, s.height >= 950 { return .large }
        if s.width < 1100 || s.height < 700 { return .narrow }
        return s.width < 1340 || s.height < 820 ? .tight : .regular
    }

    /// Det nærmeste trin på skalaen. Intet er under 12.
    func step(_ size: CGFloat) -> CGFloat { size < 12.6 ? label : size < 14.6 ? data : size < 17.1 ? value : size < 20 ? price : size < 25 ? head : big }
}

extension EnvironmentValues {
    /// Sættes af vinduet. Skærmene læser den, når de selv lægger et ark ud.
    @Entry var sheet = SheetSize.regular
}

private struct Lettering: ViewModifier {
    @Environment(\.sheet) private var sheet
    /// Følger brugerens tekststørrelse på iPhone. På Mac er den altid 1.
    @ScaledMetric(relativeTo: .body) private var unit: CGFloat = 1
    let size: CGFloat
    let heavy: Bool
    var italic = false
    func body(content: Content) -> some View { content.font(QSFont.font(sheet.step(size) * unit, medium: heavy, italic: italic)) }
}

extension View {
    /// Al tekst går herigennem. Størrelsen rammer det nærmeste trin, og der er to vægte: almindelig, og medium fra `.semibold` og op.
    func qsText(_ size: CGFloat = 13, _ weight: Font.Weight = .regular) -> some View { modifier(Lettering(size: size, heavy: weight.isMedium)) }
    func qsMono(_ size: CGFloat = 13, _ weight: Font.Weight = .regular) -> some View { modifier(Lettering(size: size, heavy: weight.isMedium)) }
    /// Navne på felter, spalter og aflæsninger: 12, som en almindelig sætning
    func qsLabel(_ size: CGFloat = 12) -> some View { modifier(Lettering(size: size, heavy: false)) }
    /// Dagens handling og parnavne
    func qsVoice(_ size: CGFloat) -> some View { modifier(Lettering(size: size, heavy: false)).lineLimit(1).minimumScaleFactor(0.5) }
    /// Et mål: kursiv
    func qsMeasure(_ size: CGFloat = 13) -> some View { modifier(Lettering(size: size, heavy: false, italic: true)) }
}

private extension Font.Weight { var isMedium: Bool { [Font.Weight.semibold, .bold, .heavy, .black].contains(self) } }

/// Den ene kurve til al bevægelse
extension Animation {
    static func qs(_ seconds: Double) -> Animation { .timingCurve(0.2, 0.8, 0.2, 1, duration: seconds) }
}
