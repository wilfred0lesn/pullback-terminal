// Exactly 100 countable squares for a probability, with an optional range. macOS 14+ / iOS 17+.
// Lit squares = probability in percent. Squares fill column by column from the left.
// Solid: below the range. Lighter solid: inside the range, up to the estimate.
// Outline only: inside the range, above the estimate. Keep text outside this view.
import SwiftUI

struct ProbabilityGrid: View {
    var probability: Double
    var range: ClosedRange<Double>?
    var tint: Color
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        Canvas { context, size in
            let grid = Layout(size: size, scale: displayScale)
            let lit = Self.squares(probability)
            let low = range.map { min(Self.squares($0.lowerBound), lit) } ?? lit
            let high = range.map { max(Self.squares($0.upperBound), lit) } ?? lit
            for index in 0..<100 {
                let rect = grid.rect(index)
                let shape = Path(roundedRect: rect, cornerRadius: grid.side * 0.16)
                let checker = (index / grid.rows + index % grid.rows) % 2 == 0
                let wobble = Double(TextureMath.hash(index, 7, 91))
                if index < low {
                    context.fill(shape, with: .color(tint.opacity((checker ? 0.66 : 0.50) + wobble * 0.10)))
                } else if index < lit {
                    context.fill(shape, with: .color(tint))
                    context.fill(shape, with: .color(.white.opacity((checker ? 0.30 : 0.20) + wobble * 0.08)))
                } else if index < high {
                    let line = max(1 / displayScale, (grid.side * 0.10 * displayScale).rounded() / displayScale)
                    context.fill(shape, with: .color(tint.opacity(0.14)))
                    context.stroke(Path(roundedRect: rect.insetBy(dx: line / 2, dy: line / 2),
                                        cornerRadius: grid.side * 0.14),
                                   with: .color(tint.opacity(0.95)), lineWidth: line)
                } else {
                    context.fill(shape, with: .color(.white.opacity(checker ? 0.085 : 0.06)))
                }
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Probability")
        .accessibilityValue(spoken)
    }

    static func squares(_ value: Double) -> Int { Int((min(max(value, 0), 1) * 100).rounded()) }

    private var spoken: String {
        let base = "\(Self.squares(probability)) percent"
        guard let range else { return base }
        return base + ", range \(Self.squares(range.lowerBound)) to \(Self.squares(range.upperBound)) percent"
    }

    /// Picks the 100-square arrangement with the largest squares; all edges sit on whole pixels.
    /// Wider gaps split the squares into equal groups of ten or twenty, so they can be counted.
    struct Layout {
        let rows: Int, side: CGFloat, gap: CGFloat, group: CGFloat, origin: CGPoint, perGroup: Int

        init(size: CGSize, scale: CGFloat) {
            var best: Layout?
            for (columns, rows, perGroup) in [(50, 2, 5), (25, 4, 5), (20, 5, 2), (10, 10, 1)] {
                let candidate = Layout(size: size, scale: scale, columns: columns, rows: rows, perGroup: perGroup)
                if candidate.side > (best?.side ?? -1) { best = candidate }
            }
            self = best!
        }

        private init(size: CGSize, scale: CGFloat, columns: Int, rows: Int, perGroup: Int) {
            let groups = columns / perGroup
            let snap = { (v: CGFloat) in (v * scale).rounded(.down) / scale }
            let rough = min(size.width / CGFloat(columns), size.height / CGFloat(rows))
            let gap = max(1 / scale, snap(rough * 0.14))
            let group = perGroup == 1 ? 0 : max(1 / scale, snap(rough * 0.22))
            let wide = (size.width - gap * CGFloat(columns - 1) - group * CGFloat(groups - 1)) / CGFloat(columns)
            let tall = (size.height - gap * CGFloat(rows - 1)) / CGFloat(rows)
            let side = max(snap(min(wide, tall)), 0)
            let used = CGSize(width: side * CGFloat(columns) + gap * CGFloat(columns - 1) + group * CGFloat(groups - 1),
                              height: side * CGFloat(rows) + gap * CGFloat(rows - 1))
            // Spare width goes into the group gaps, so the grid reaches both edges when it can.
            let spare = groups > 1 && group > 0 ? (size.width - used.width) / CGFloat(groups - 1) : 0
            let wider = group + snap(min(max(spare, 0), side * 0.7))
            (self.rows, self.side, self.gap, self.group, self.perGroup) = (rows, side, gap, wider, perGroup)
            origin = CGPoint(x: 0, y: snap((size.height - used.height) / 2))
        }

        func rect(_ index: Int) -> CGRect {
            let column = index / rows, row = index % rows
            return CGRect(x: origin.x + CGFloat(column) * (side + gap) + CGFloat(column / perGroup) * group,
                          y: origin.y + CGFloat(row) * (side + gap), width: side, height: side)
        }
    }
}
