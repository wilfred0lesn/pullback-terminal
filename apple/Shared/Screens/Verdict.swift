// Dommen: ét ord og én sætning om, hvad du skal gøre nu. Bygger på de samme regler som Todo.
import SwiftUI

struct Verdict: Equatable {
    let word: String
    /// Præcis hvad og hvorfor
    let sentence: String
    /// Kræver noget af dig nu
    var urgent = false
    /// Det øvrige, vigtigste først
    var more: [TodoItem] = []

    /// nil = der er ikke hentet tal endnu
    @MainActor static func now(_ model: AppModel, now: Date) -> Verdict? {
        guard let d = model.dashboard else { return nil }
        return make(Todo.items(model, now: now), open: (d.accounts.value ?? []).reduce(0) { $0 + ($1.positions.value?.count ?? 0) }, session: d.session.value)
    }

    static func make(_ items: [TodoItem], open: Int, session: SessionInfo?) -> Verdict {
        // Er tallene gamle, kan ingen af de andre råd bruges, før de er hentet igen
        let first = items.first { $0.id == Todo.oldID } ?? items.first(where: \.reached) ?? items.first { $0.kind != .skip && $0.kind != .soon }
        guard let i = first else {
            let end = session?.activeRollover != nil ? "during rollover" : session?.marketOpen == false ? "while the market is closed" : "before the close"
            if open > 0 { return Verdict(word: "Hold", sentence: "\(open == 1 ? "One trade is" : "\(["Two", "Three", "Four", "Five"].dropFirst(open - 2).first ?? "\(open)") trades are") open. Nothing to do \(end).", more: items) }
            return Verdict(word: "Wait", sentence: items.contains { $0.kind == .skip } ? "No trades are open, and no signal is worth taking." : "No trades are open, and there are no new signals.", more: items)
        }
        let word = switch i.kind {
        case .close: i.checksStop ? "Check" : "Close"
        case .signal(let side): Fmt.side(side)
        case .limit where i.reached: "Stop"
        default: "Check"
        }
        let signal = if case .signal = i.kind { true } else { false }
        return Verdict(word: word, sentence: "\(i.title). \(i.detail)", urgent: !signal, more: items.filter { $0.id != i.id })
    }

    var color: Color { urgent ? QS.orange : word == Fmt.side(-1) ? QS.ice : QS.bone }
}

/// Ordet, sætningen og resten. På en bred skærm står sætningen ved siden af ordet.
struct VerdictView: View {
    let verdict: Verdict
    let width: CGFloat
    @Environment(\.openScreen) private var open

    /// Hvor højre spalte begynder på en bred skærm
    static let split: CGFloat = 0.5
    private var wide: Bool { width >= 620 }

    var body: some View {
        if wide {
            HStack(alignment: .lastTextBaseline, spacing: 0) {
                VerdictWord(verdict: verdict, size: min(172, width * 0.115)).frame(width: width * Self.split - 62, alignment: .leading).padding(.trailing, 30)
                sentences.frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.top, 22)
            .qsInset()
        } else {
            VStack(alignment: .leading, spacing: 0) {
                VerdictWord(verdict: verdict, size: width * 0.24)
                sentences.padding(.top, 16)
            }
            .padding(.top, 14)
            .qsInset()
        }
    }

    private var sentences: some View {
        VStack(alignment: .leading, spacing: wide ? 9 : 7) {
            Text(verdict.sentence).qsText(wide ? 20 : 15, .medium).fixedSize(horizontal: false, vertical: true)
            ForEach(verdict.more) { line($0) }
        }
        .accessibilitySortPriority(1)
    }

    @ViewBuilder private func line(_ i: TodoItem) -> some View {
        let text = Text("\(i.title). ").foregroundStyle(i.needsYou ? QS.orange : QS.bone) + Text(i.detail).foregroundStyle(QS.dim)
        let label = text.qsText(wide ? 15 : 13, .medium).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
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
