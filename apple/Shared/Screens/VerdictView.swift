// Dommen på skærmen: ordet, sætningen og det øvrige, der skal gøres.
import SwiftUI

extension Verdict {
    var color: Color { urgent ? QS.orange : word == Fmt.side(-1) ? QS.ice : QS.bone }
}

/// Ordet, sætningen og resten. På en bred skærm står sætningen ved siden af ordet.
struct VerdictView: View {
    let verdict: Verdict
    let width: CGFloat
    @Environment(\.openScreen) private var open

    private var wide: Bool { width >= 620 }

    var body: some View {
        let layout = wide ? AnyLayout(HStackLayout(alignment: .center, spacing: 28)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
        layout {
            VerdictWord(verdict: verdict, size: wide ? 62 : min(66, width * 0.165)).fixedSize(horizontal: wide, vertical: false)
            sentences.frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.top, wide ? 22 : 12)
        .padding(.bottom, wide ? 8 : 4)
        .qsInset()
    }

    private var sentences: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(verdict.sentence).qsText(wide ? 17 : 15, .medium).fixedSize(horizontal: false, vertical: true)
            ForEach(verdict.more) { line($0) }
        }
        .accessibilitySortPriority(1)
    }

    @ViewBuilder private func line(_ i: TodoItem) -> some View {
        let text = Text("\(Text("\(i.title).").foregroundStyle(i.needsYou ? QS.orange : QS.bone)) \(Text(i.detail).foregroundStyle(QS.dim))")
        let label = text.qsText(wide ? 14 : 13, .medium).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        if let open, let s = i.screen {
            Button { open(s) } label: { label }.buttonStyle(PressStyle()).accessibilityHint("Opens \(s.title)")
        } else { label }
    }
}

struct VerdictWord: View {
    let verdict: Verdict
    let size: CGFloat

    /// Luften til venstre for første bogstavs streg, som en del af størrelsen. T har næsten ingen, H har meget.
    @MainActor private static var bearings: [Character: CGFloat] = [:]
    @MainActor private static func bearing(_ word: String) -> CGFloat {
        guard let c = word.first else { return 0 }
        if let known = bearings[c] { return known }
        #if os(macOS)
        let font = NSFont.systemFont(ofSize: 200, weight: .black, width: .expanded)
        #else
        let font = UIFont.systemFont(ofSize: 200, weight: .black, width: .expanded)
        #endif
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: String(c), attributes: [.font: font]))
        let b = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds).minX / 200
        bearings[c] = b
        return b
    }
    var body: some View {
        Text(verdict.word)
            .font(.system(size: size, weight: .black)).fontWidth(.expanded).tracking(size * -0.04)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .foregroundStyle(verdict.color)
            // Rammen følger versalhøjden, så ordet flugter med kanten og teksten under. y og p får plads til halen.
            .padding(.leading, -Self.bearing(verdict.word) * size)
            .fixedSize(horizontal: false, vertical: true)
            .frame(height: size * 0.74)
            .padding(.bottom, verdict.word.contains { "yp".contains($0) } ? size * 0.16 : 0)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Skallen kan sætte den, så knapper på Overblik skifter skærm. Uden den vises knapperne ikke.
private struct OpenScreenKey: EnvironmentKey {
    static let defaultValue: (@MainActor @Sendable (Screen) -> Void)? = nil
}
extension EnvironmentValues {
    var openScreen: (@MainActor @Sendable (Screen) -> Void)? {
        get { self[OpenScreenKey.self] }
        set { self[OpenScreenKey.self] = newValue }
    }
}
