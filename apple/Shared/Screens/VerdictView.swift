// Dommen på skærmen: ordet, sætningen og det øvrige, der skal gøres.
import SwiftUI

extension Verdict {
    /// Kun en grænse, der er nået eller ville blive brudt, og en handel uden stop er røde
    var color: Color { breach || word == "Stop" ? QS.alarm : QS.bone }
}

/// Ordet, sætningen og resten. På en bred skærm står sætningen ved siden af ordet.
struct VerdictView: View {
    let verdict: Verdict
    let width: CGFloat
    @Environment(\.openScreen) private var open

    private var wide: Bool { width >= 620 }

    var body: some View {
        let layout = wide ? AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 20)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
        layout {
            VerdictWord(verdict: verdict, size: 28).fixedSize(horizontal: wide, vertical: false)
            sentences.frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 14)
        .qsInset()
    }

    private var sentences: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(verdict.sentence).qsText(16).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
            ForEach(verdict.more) { line($0) }
        }
        .accessibilitySortPriority(1)
    }

    @ViewBuilder private func line(_ i: TodoItem) -> some View {
        let text = Text("\(Text("\(i.title).").foregroundStyle(i.alarm ? QS.alarm : QS.bone)) \(Text(i.detail).foregroundStyle(QS.text))")
        let label = text.qsText(13).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        if let open, let s = i.screen {
            Button { open(s) } label: { label }.buttonStyle(PressStyle()).accessibilityHint("Opens \(s.title)")
        } else { label }
    }
}

struct VerdictWord: View {
    let verdict: Verdict
    /// Ordet er 28 som dagens handling, uanset hvad skærmen beder om
    let size: CGFloat
    var body: some View { Text(verdict.word).qsVoice(size).foregroundStyle(verdict.color).accessibilityAddTraits(.isHeader) }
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
