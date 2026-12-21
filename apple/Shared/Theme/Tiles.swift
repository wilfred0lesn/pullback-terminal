// Fliserne: alle skærme er bygget af dem. Flad mørk flade, næsten usynlig kant, én ting pr. flise.
import SwiftUI

/// Hvor bred indholdsfladen er. Sættes af Page.
enum TileSpace: Sendable { case narrow, mid, wide }

private struct SpaceKey: EnvironmentKey { static let defaultValue = TileSpace.narrow }
extension EnvironmentValues {
    var qsSpace: TileSpace {
        get { self[SpaceKey.self] }
        set { self[SpaceKey.self] = newValue }
    }
}

/// En flise fylder den bredde og højde, den får tilbudt.
struct Tile<Content: View>: View {
    /// Giver flisen et svagt skær og en tydeligere kant. Kun til noget, der kræver handling.
    var tint: Color?
    var padding: CGFloat = 16
    var alignment: Alignment = .topLeading
    @ViewBuilder var content: Content

    var body: some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: alignment)
            .tileSurface(tint: tint)
    }
}

enum TileShape {
    static let radius: CGFloat = 22
    static let gap: CGFloat = 10
    static var shape: RoundedRectangle { RoundedRectangle(cornerRadius: radius, style: .continuous) }
}

extension View {
    /// Flisens flade og kant uden indhold og luft
    func tileSurface(tint: Color? = nil) -> some View {
        background { TileShape.shape.fill(QS.tile).overlay { if let tint { TileShape.shape.fill(tint.opacity(0.1)) } } }
            .overlay { TileShape.shape.strokeBorder(tint?.opacity(0.4) ?? QS.edge) }
            .clipShape(TileShape.shape)
    }

    /// Flisens andel af rækkens bredde
    func tileWeight(_ w: CGFloat) -> some View { layoutValue(key: Weight.self, value: w) }
}

private struct Weight: LayoutValueKey { static let defaultValue: CGFloat = 1 }

/// Fliser på række: bredde efter vægt, og alle får rækkens største højde.
struct TileRow: Layout {
    var gap = TileShape.gap

    private func widths(_ total: CGFloat, _ subs: Subviews) -> [CGFloat] {
        let sum = max(0.001, subs.reduce(0) { $0 + $1[Weight.self] })
        let room = max(0, total - gap * CGFloat(max(0, subs.count - 1)))
        return subs.map { room * $0[Weight.self] / sum }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let w = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? 600
        let need = zip(subviews, widths(w, subviews)).map { $0.sizeThatFits(.init(width: $1, height: nil)).height }.max() ?? 0
        // Ligger rækken i en højere spalte, strækker den sig med
        let offered = proposal.height.flatMap { $0.isFinite ? $0 : nil } ?? 0
        return CGSize(width: w, height: max(need, offered))
    }

    func placeSubviews(in b: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        var x = b.minX
        for (s, w) in zip(subviews, widths(b.width, subviews)) {
            s.place(at: CGPoint(x: x, y: b.minY), proposal: .init(width: w, height: b.height))
            x += w + gap
        }
    }
}

/// Lille flise: ét hvidt tal og et gråt navn
struct ValueTile: View {
    let label: String
    let value: String
    var note: String?
    var color: Color = QS.ink
    var size: CGFloat = 22

    var body: some View {
        Tile(padding: 14, alignment: .leading) {
            VStack(alignment: .leading, spacing: 3) {
                Text(value).qsNum(size, .bold).foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.6).qsRoll(value)
                Text(label).qsText(13).foregroundStyle(QS.mute).fixedSize(horizontal: false, vertical: true)
                if let note { Text(note).qsNum(12).foregroundStyle(QS.mute).fixedSize(horizontal: false, vertical: true) }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Fliser i rækker med et fast antal pr. række; den sidste række fyldes ud.
struct TileRows<Data: RandomAccessCollection, Content: View>: View where Data.Element: Identifiable {
    @Environment(\.accessibilityReduceMotion) private var still
    let items: Data
    let perRow: Int
    /// Vægte pr. plads. Hver anden række vendes, så fladen ikke bliver et ensartet net.
    var weights: [CGFloat] = []
    @ViewBuilder var content: (Data.Element) -> Content

    private struct Row: Identifiable { let id: Int; let items: [Data.Element] }

    var body: some View {
        let all = Array(items), n = max(1, perRow)
        let rows = stride(from: 0, to: all.count, by: n).map { Row(id: $0 / n, items: Array(all[$0..<min(all.count, $0 + n)])) }
        LazyVStack(spacing: TileShape.gap) {
            ForEach(rows) { row in
                TileRow {
                    ForEach(Array(row.items.enumerated()), id: \.element.id) { i, x in
                        content(x)
                            .tileWeight(weight(i, row.id))
                            .transition(still ? .identity : .opacity.combined(with: .scale(scale: 0.96)))
                    }
                }
            }
        }
        .animation(still ? nil : .smooth(duration: 0.4), value: all.map(\.id))
    }

    private func weight(_ i: Int, _ row: Int) -> CGFloat {
        guard weights.count == perRow else { return 1 }
        return row.isMultiple(of: 2) ? weights[i] : weights[perRow - 1 - i]
    }
}
