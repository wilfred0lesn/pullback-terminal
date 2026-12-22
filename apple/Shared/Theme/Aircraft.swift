// Flyet: kontoen i figuren og kursen på båndet. Samme omrids som app-ikonet (apple/scripts/icon.swift).
import SwiftUI

/// Næsen peger mod højre. Udfylder rammen uden at ændre formen.
struct AircraftMark: Shape {
    static let nose: CGFloat = 2.34, tail: CGFloat = 2.34

    /// `size` er det halve vingefang i punkter
    static func path(at p: CGPoint, size: CGFloat, angle: Angle = .zero) -> Path {
        let q = Path { q in
            q.move(to: CGPoint(x: 2.34, y: 0))
            q.addCurve(to: CGPoint(x: -0.91, y: -0.62), control1: CGPoint(x: 1.09, y: -0.14), control2: CGPoint(x: -0.03, y: -0.30))
            q.addCurve(to: CGPoint(x: -2.34, y: -1), control1: CGPoint(x: -1.41, y: -0.80), control2: CGPoint(x: -1.84, y: -0.92))
            q.addCurve(to: CGPoint(x: -2.18, y: 0), control1: CGPoint(x: -2.24, y: -0.60), control2: CGPoint(x: -2.18, y: -0.30))
            q.addCurve(to: CGPoint(x: -2.34, y: 1), control1: CGPoint(x: -2.18, y: 0.30), control2: CGPoint(x: -2.24, y: 0.60))
            q.addCurve(to: CGPoint(x: -0.91, y: 0.62), control1: CGPoint(x: -1.84, y: 0.92), control2: CGPoint(x: -1.41, y: 0.80))
            q.addCurve(to: CGPoint(x: 2.34, y: 0), control1: CGPoint(x: -0.03, y: 0.30), control2: CGPoint(x: 1.09, y: 0.14))
            q.closeSubpath()
        }
        return q.applying(CGAffineTransform(translationX: p.x, y: p.y).rotated(by: angle.radians).scaledBy(x: size, y: size))
    }

    func path(in r: CGRect) -> Path { Self.path(at: CGPoint(x: r.midX, y: r.midY), size: min(r.width / 4.68, r.height / 2)) }
}
