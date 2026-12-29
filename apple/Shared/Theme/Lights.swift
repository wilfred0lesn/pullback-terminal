// Lysene i Live Activity på iPhone. Appens egne skærme bruger målet i Drawing/DayMeasure.swift.
import SwiftUI

/// Hvor lysene og tærsklen står. Bruges af Live Activity.
enum RunwayPlan {
    static func light(_ i: Int, of count: Int, in s: CGSize) -> CGRect {
        let slim: CGFloat = count > 60 ? 2.6 : 2.2, t = CGFloat(i) / CGFloat(max(1, count - 1))
        // Lysene vokser mod tærsklen, som når man nærmer sig en bane
        let h = s.height * (0.16 + 0.62 * pow(t, 2.2))
        return CGRect(x: t * (s.width - 46), y: (s.height - h) / 2, width: slim, height: h)
    }
    /// Et lys er et rundet mærke
    static func path(_ r: CGRect) -> Path { Path(roundedRect: r, cornerRadius: r.width / 2) }
    static func threshold(in s: CGSize) -> Path {
        Path { p in for k in 0..<6 { p.addRect(CGRect(x: s.width - 33 + CGFloat(k) * 6, y: s.height * 0.06, width: 3, height: s.height * 0.88)) } }
    }
    /// Dagens lys er et døgn frem til lukketid. I den sidste time er de gule.
    static let day: TimeInterval = 86_400, lastHour: TimeInterval = 3600
}
