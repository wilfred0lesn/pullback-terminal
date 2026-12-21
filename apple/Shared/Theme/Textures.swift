// Målerne. Skærmene siger kun hvad der måles (Gauge); alt om udseendet ligger i GaugeFill og ChanceGauge herunder.
// Et nyt udtryk laves ved at skifte indholdet af de to, uden at røre skærmene.
import SwiftUI

/// Det en måler viser. Tallene er serverens eller urets.
struct Gauge: Equatable {
    enum Kind { case day, dayRoom, totalRoom }
    /// alert = snart eller skal ses på nu, broken = en grænse er eller bliver brudt
    enum State { case normal, alert, broken }

    let kind: Kind
    let value: Double
    let range: ClosedRange<Double>
    /// Et punkt på skalaen, fx grænsen, når der er mere plads end den
    var mark: Double?
    var state = State.normal

    /// Andel af skalaen, 0...1
    func share(_ x: Double) -> Double {
        let length = range.upperBound - range.lowerBound
        return length > 0 && x.isFinite ? max(0, min(1, (x - range.lowerBound) / length)) : 0
    }
    /// Kanten på en flise, der skal ses på
    var tint: Color? {
        switch state {
        case .normal: nil
        case .alert: QS.ochre
        case .broken: QS.down
        }
    }
}

/// Selve tegningen bag teksten. Står stille og tegnes kun igen, når værdien har flyttet sig et halvt procentpoint, eller størrelsen ændres.
struct GaugeFill: View {
    let gauge: Gauge
    /// Hvor der står tekst, og i hvilken farve, så tegningen kan holde sig mørk nok bag den
    var text: [(rect: CGRect, color: Color)] = []

    private var texture: FillTexture {
        switch gauge.kind {
        case .day: .grain
        case .dayRoom: .liquid
        case .totalRoom: .bands
        }
    }
    private var color: Color {
        if let tint = gauge.tint { return tint }
        switch gauge.kind {
        case .day: return QS.slate
        case .dayRoom: return QS.calm
        case .totalRoom: return QS.haze
        }
    }

    var body: some View {
        TextureFill(texture: texture, fill: (gauge.share(gauge.value) * 200).rounded() / 200, tint: color, protected: text)
            .overlay {
                if let mark = gauge.mark {
                    GeometryReader { g in
                        Capsule().fill(QS.ink).frame(width: 3, height: 18)
                            .background(QS.bg.opacity(0.6), in: Capsule().inset(by: -2))
                            .position(x: g.size.width * gauge.share(mark), y: g.size.height - 24)
                    }
                }
            }
            .accessibilityHidden(true)
    }
}

/// Chancen som præcis 100 felter med spændet vist
struct ChanceGauge: View {
    let value: Double
    let range: ClosedRange<Double>
    var body: some View { ProbabilityGrid(probability: value, range: range, tint: QS.slate).frame(maxWidth: 520, minHeight: 72).accessibilityHidden(true) }
}

/// Flise med en måler bag teksten. Tekst oven på den skal bruge .textureProtected, så den altid kan læses.
struct GaugeTile<Content: View>: View {
    /// nil = der findes ingen skala, og så tegnes kun flisen
    let gauge: Gauge?
    /// Mindste højde uden tekst
    var clear: CGFloat = 24
    /// Indholdet fordeler selv højden
    var fills = false
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) { content }.frame(maxWidth: .infinity, maxHeight: fills ? .infinity : nil, alignment: .topLeading)
            if !fills { Spacer(minLength: gauge == nil ? 0 : clear) }
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .backgroundPreferenceValue(ProtectedTextKey.self) { items in
            if let gauge {
                GeometryReader { g in GaugeFill(gauge: gauge, text: items.map { (g[$0.bounds], $0.color) }) }
            }
        }
        .tileSurface(tint: gauge?.tint)
    }
}


/// Ring med indhold i midten. `share` 0–1; `outline` er en dæmpet andel bagved, fx tab ved et gap.
struct RingGauge<Center: View>: View {
    let share: Double
    var outline: Double?
    var color: Color = QS.calm
    var line: CGFloat = 8
    @ViewBuilder var center: Center

    private func cut(_ x: Double) -> CGFloat { x.isFinite ? CGFloat(max(0, min(1, x))) : 0 }

    var body: some View {
        ZStack {
            Circle().stroke(QS.line2.opacity(0.6), lineWidth: line)
            if let outline { Circle().trim(from: 0, to: cut(outline)).stroke(color.opacity(0.42), lineWidth: line).rotationEffect(.degrees(-90)) }
            Circle().trim(from: 0, to: cut(share)).stroke(color, style: .init(lineWidth: line, lineCap: .round)).rotationEffect(.degrees(-90))
            center.padding(line + 4)
        }
        .padding(line / 2)
        .aspectRatio(1, contentMode: .fit)
    }
}

/// Pladser til handler: ét punkt pr. plads. Fyldt = brugt, ring = ledig.
struct SlotDots: View {
    let used: Int
    let total: Int
    var size: CGFloat = 18

    var body: some View {
        // Mange pladser kan ikke tælles med øjet; så siger tallet det hele
        if (1...10).contains(total) {
            HStack(spacing: size * 0.4) {
                ForEach(0..<total, id: \.self) { i in
                    if i < used { Circle().fill(QS.ink).frame(width: size, height: size) } else { Circle().strokeBorder(QS.mute, lineWidth: 1.5).frame(width: size, height: size) }
                }
            }
            .accessibilityHidden(true)
        }
    }
}

/// Ur: tre plader med to cifre. Cifrene skifter uden animation, for rullende sekunder koster en hel processorkerne.
struct FlipClock: View {
    let seconds: TimeInterval
    var size: CGFloat = 34

    private var parts: [(value: String, unit: String)] {
        let n = max(0, Int(seconds))
        func two(_ x: Int) -> String { x < 10 ? "0\(x)" : "\(x)" }
        // Over et døgn er sekunder ligegyldige
        return n >= 86_400
            ? [("\(n / 86_400)", n < 172_800 ? "day" : "days"), (two(n % 86_400 / 3600), "hr"), (two(n % 3600 / 60), "min")]
            : [(two(n / 3600), "hr"), (two(n % 3600 / 60), "min"), (two(n % 60), "sec")]
    }

    var body: some View {
        HStack(spacing: 6) {
            ForEach(parts, id: \.unit) { p in
                VStack(spacing: 4) {
                    Text(p.value)
                        .font(QS.mono(size, .bold))
                        .foregroundStyle(QS.ink)
                        .frame(minWidth: size * 1.5, minHeight: size * 1.36)
                        .background { Rectangle().fill(QS.line).frame(height: 1) }
                        .background(QS.bg, in: RoundedRectangle(cornerRadius: size * 0.26, style: .continuous))
                    Text(p.unit).font(.system(size: max(11, size * 0.33), weight: .medium)).foregroundStyle(QS.ink)
                }
            }
        }
        .fixedSize()
        .accessibilityHidden(true)
    }
}

/// Nedtælling. Kun cifrene tegnes om hvert sekund; flisen omkring rører sig ikke.
struct Countdown: View {
    let end: Date
    var size: CGFloat = 34
    var body: some View {
        // Slag på hele sekunder før `end`, så uret rammer 0 præcist
        TimelineView(.periodic(from: end.addingTimeInterval(-864_000), by: 1)) { t in FlipClock(seconds: end.timeIntervalSince(t.date).rounded(), size: size) }
    }
}
