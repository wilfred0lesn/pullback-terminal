// Fælles byggeklodser til skærmene: skrift, side, knapper, prisskala og tilstande.
import SwiftUI

// MARK: Skrift

/// Skrift der følger brugerens tekststørrelse (Dynamic Type)
private struct ScaledFont: ViewModifier {
    @ScaledMetric private var size: CGFloat
    let weight: Font.Weight
    let digits: Bool

    init(_ size: CGFloat, _ weight: Font.Weight, _ digits: Bool) {
        _size = ScaledMetric(wrappedValue: size, relativeTo: size >= 34 ? .largeTitle : size >= 22 ? .title : size >= 15 ? .body : .footnote)
        self.weight = weight
        self.digits = digits
    }

    func body(content: Content) -> some View {
        content.font(digits ? QS.mono(size, weight) : .system(size: size, weight: weight))
    }
}

/// Skærmens ene store linje
private struct Hero: ViewModifier {
    @Environment(\.qsSpace) private var space
    func body(content: Content) -> some View {
        content
            .qsNum(space == .narrow ? 40 : 56, .bold)
            .lineLimit(2)
            .minimumScaleFactor(0.6)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Cifrene ruller, når tallet skifter. Slået fra ved Reducer bevægelse.
private struct Roll<V: Equatable>: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var still
    let value: V
    let down: Bool
    func body(content: Content) -> some View {
        content
            .contentTransition(still ? .identity : .numericText(countsDown: down))
            .animation(still ? nil : .smooth(duration: 0.35), value: value)
    }
}

extension View {
    func qsText(_ size: CGFloat = 15, _ weight: Font.Weight = .regular) -> some View { modifier(ScaledFont(size, weight, false)) }
    /// Tal: samme skrift med faste cifre
    func qsNum(_ size: CGFloat = 15, _ weight: Font.Weight = .regular) -> some View { modifier(ScaledFont(size, weight, true)) }
    func qsHero() -> some View { modifier(Hero()) }
    func qsRoll(_ value: some Equatable, down: Bool = false) -> some View { modifier(Roll(value: value, down: down)) }

    /// Bund til noget der svæver over indholdet. Glas på nye systemer, ellers et almindeligt materiale.
    @ViewBuilder func qsFloating() -> some View {
        if #available(macOS 26, iOS 26, *) {
            glassEffect(.regular, in: TileShape.shape)
        } else {
            background(.regularMaterial, in: TileShape.shape).overlay(TileShape.shape.strokeBorder(QS.line2))
        }
    }

    /// Ens bund til alle native skærme
    func qsScreen(_ title: String) -> some View {
        self
            .scrollContentBackground(.hidden)
            .background(QS.bg)
            .foregroundStyle(QS.text)
            .tint(QS.slate)
            .navigationTitle(title)
    }
}

// MARK: Knapper

/// Svarer hurtigt på et tryk
struct PressStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(!enabled ? 0.45 : configuration.isPressed ? 0.6 : 1)
            .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

/// Den ene vigtigste knap på en skærm
struct PrimaryButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    var fill = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .qsText(16, .semibold)
            .foregroundStyle(enabled ? Color.black : QS.mute)
            .padding(.horizontal, 20)
            .frame(maxWidth: fill ? .infinity : nil, minHeight: 46)
            .background(enabled ? QS.ink : QS.surface2, in: Capsule())
            .opacity(configuration.isPressed ? 0.75 : 1)
            .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
            .contentShape(Capsule())
    }
}

/// Lille valgknap: filter eller genvej
struct Chip: View {
    let title: String
    var on = false
    var stretch = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title).qsNum(14, .medium).lineLimit(1).minimumScaleFactor(0.8)
                .foregroundStyle(on ? Color.black : QS.ink)
                .padding(.horizontal, stretch ? 4 : 14)
                .frame(maxWidth: stretch ? .infinity : nil, minHeight: stretch ? 44 : 36)
                .background(on ? QS.ink : QS.line, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

// MARK: Side

/// Rullende side med fliser. Fortæller indholdet, hvor meget plads der er.
struct Page<Content: View>: View {
    var maxWidth: CGFloat = 1360
    @ViewBuilder var content: Content

    private func space(_ w: CGFloat) -> TileSpace { w >= 960 ? .wide : w >= 620 ? .mid : .narrow }

    var body: some View {
        GeometryReader { g in
            let space = space(g.size.width)
            ScrollView {
                VStack(alignment: .leading, spacing: TileShape.gap) { content }
                    .frame(maxWidth: maxWidth, alignment: .leading)
                    .padding(.horizontal, space == .narrow ? 14 : 20)
                    .padding(.top, 10)
                    .padding(.bottom, 32)
                    .frame(maxWidth: .infinity)
            }
            .environment(\.qsSpace, space)
        }
    }
}

struct Hairline: View {
    var body: some View { Rectangle().fill(QS.line).frame(height: 1).accessibilityHidden(true) }
}

/// Venstre og højre på én linje, når der er plads. Ved stor skrift under hinanden.
struct Split<A: View, B: View>: View {
    var align: VerticalAlignment = .top
    @ViewBuilder var a: A
    @ViewBuilder var b: B
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: align, spacing: 10) { a.fixedSize(); Spacer(minLength: 0); b.fixedSize() }
            VStack(alignment: .leading, spacing: 6) { a; b }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Navn til venstre, tal til højre.
struct ValueRow: View {
    let label: String
    let value: String
    var color: Color = QS.ink

    var body: some View {
        Split(align: .firstTextBaseline) { Text(label).qsText(15).foregroundStyle(QS.text) } b: { Text(value).qsNum(15, .semibold).foregroundStyle(color) }
            .accessibilityElement(children: .combine)
    }
}

/// Små oplysninger på én linje: dæmpet navn, tydeligt tal.
struct Facts: View {
    let items: [(name: String, value: String)]

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 18) { rows }
            VStack(alignment: .leading, spacing: 5) { rows }
        }
    }

    private var rows: some View {
        ForEach(items, id: \.name) { i in
            HStack(spacing: 6) {
                Text(i.name).foregroundStyle(QS.mute)
                Text(i.value).foregroundStyle(QS.ink)
            }
            .qsNum(14)
            .fixedSize()
            .accessibilityElement(children: .combine)
        }
    }
}

/// Retning står altid som ord og pil, ikke kun farve.
struct SideTag: View {
    let side: Int
    var size: CGFloat = 15
    /// Sandt for en åben position: "Bought" i stedet for "Buy"
    var held = false
    private var word: String { side >= 0 ? (held ? "Bought" : "Buy") : held ? "Sold" : "Sell" }
    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: side >= 0 ? "arrow.up" : "arrow.down").imageScale(.small)
            Text(word)
        }
        .qsText(size, .semibold)
        .foregroundStyle(QS.side(side))
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(word)
    }
}

/// Linje med symbol og tekst: et råd, en advarsel eller en status
struct Note: View {
    let symbol: String
    let text: String
    var color: Color = QS.text
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: symbol).imageScale(.small).accessibilityHidden(true)
            Text(text).fixedSize(horizontal: false, vertical: true)
        }
        .qsNum(15, .medium)
        .foregroundStyle(color)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Prisskalaen

/// Alle rækker har samme skala i R: stoppet er -1R til venstre, indgangen er 0. Så kan rækker sammenlignes direkte.
/// Gevinst er altid mod højre, også når der er solgt. Det der ligger længere ude end skalaen, får en pil ved kanten.
struct PriceLadder: View {
    let side: Int
    let digits: Int
    let stop: Double
    let entry: Double
    var now: Double?
    var exit: Double?
    var entryName = "Signal"
    /// Serveren siger, at positionen kræver handling
    var alert = false

    private nonisolated static let far = 2.0
    /// Afstanden fra indgang til stop. Er stoppet ikke på tabssiden, findes der ingen R.
    private var unit: Double? {
        let u = (entry - stop) * (side >= 0 ? 1 : -1)
        return u.isFinite && u > 0 ? u : nil
    }
    private func r(_ p: Double, _ unit: Double) -> Double { (p - entry) * (side >= 0 ? 1 : -1) / unit }
    private nonisolated static func at(_ r: Double) -> Double { (max(-1, min(far, r)) + 1) / (far + 1) }

    var body: some View {
        if let unit, [now, exit].allSatisfy({ $0?.isFinite ?? true }) {
            VStack(spacing: 1) {
                if let now {
                    let n = r(now, unit)
                    LadderLabels {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            label("Now", now, QS.ink)
                            Text(Self.left(n)).qsNum(13, .semibold).foregroundStyle(n <= -1 ? QS.down : QS.text)
                        }
                        .layoutValue(key: Spot.self, value: Self.at(n))
                    }
                }
                bar(unit)
                LadderLabels {
                    label("Stop", stop, QS.down).layoutValue(key: Spot.self, value: 0)
                    label(entryName, entry, QS.ink).layoutValue(key: Spot.self, value: Self.at(0))
                    if let exit { label("Exit zone", exit, QS.side(side)).layoutValue(key: Spot.self, value: Self.at(r(exit, unit))) }
                }
            }
            .help(side >= 0 ? "Right is profit. The dot moves right when the price rises." : "Right is profit. For a sell, the dot moves right when the price falls.")
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spoken(unit))
        } else {
            // Kan ikke tegnes i forhold; tallene står stadig
            Facts(items: [("Stop", stop), (entryName, entry), ("Now", now), ("Exit zone", exit)].compactMap { n, p in p.map { (n, Fmt.price($0, digits: digits)) } })
        }
    }

    /// Afstanden til stoppet i ord
    private static func left(_ r: Double) -> String { r <= -1 ? "At or past the stop" : "\(Fmt.number(r + 1, digits: 1))R to stop" }

    private func label(_ name: String, _ price: Double, _ color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            Text(name).qsText(13, .medium).foregroundStyle(color == QS.ink ? QS.text : color)
            Text(Fmt.price(price, digits: digits)).qsNum(13, .semibold).foregroundStyle(QS.ink).qsRoll(price)
        }
        .fixedSize()
    }

    private func bar(_ unit: Double) -> some View {
        Canvas { ctx, size in
            let inset: CGFloat = 8, w = size.width - inset * 2, mid = size.height / 2
            func x(_ r: Double) -> CGFloat { inset + CGFloat(Self.at(r)) * w }
            func band(_ a: Double, _ b: Double, _ c: Color) {
                let l = x(a), r = x(b)
                guard r - l > 0.5 else { return }
                ctx.fill(Path(roundedRect: CGRect(x: l, y: mid - 5, width: r - l, height: 10), cornerRadius: 3), with: .color(c))
            }
            func tick(_ r: Double, _ c: Color) {
                let box = CGRect(x: x(r) - 1.5, y: mid - 11, width: 3, height: 22)
                ctx.fill(Path(roundedRect: box.insetBy(dx: -2, dy: 0), cornerRadius: 2), with: .color(QS.tile))
                ctx.fill(Path(roundedRect: box, cornerRadius: 1.5), with: .color(c))
            }
            /// Ligger uden for skalaen: to vinkler ved kanten i stedet for et mærke
            func beyond(_ r: Double, _ c: Color) {
                let d: CGFloat = r > 0 ? 1 : -1
                ctx.fill(Path(CGRect(x: x(r) - 9, y: mid - 8, width: 18, height: 16)), with: .color(QS.tile))
                for k in [CGFloat(-6), 0] {
                    var p = Path()
                    p.move(to: CGPoint(x: x(r) + d * k, y: mid - 6))
                    p.addLine(to: CGPoint(x: x(r) + d * (k + 5), y: mid))
                    p.addLine(to: CGPoint(x: x(r) + d * k, y: mid + 6))
                    ctx.stroke(p, with: .color(c), style: .init(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                }
            }
            ctx.fill(Path(roundedRect: CGRect(x: inset, y: mid - 1, width: w, height: 2), cornerRadius: 1), with: .color(QS.line2))
            if let now {
                // Fyldet er det, der er tilbage til stoppet
                let n = r(now, unit)
                band(-1, n, alert ? QS.ochre : QS.mute)
                tick(-1, QS.down)
                tick(0, QS.ink)
                if n > Self.far || n < -1 {
                    beyond(n, n < 0 ? QS.down : QS.ink)
                } else {
                    let c = CGPoint(x: x(n), y: mid)
                    ctx.fill(Path(ellipseIn: CGRect(x: c.x - 10, y: c.y - 10, width: 20, height: 20)), with: .color(QS.tile))
                    ctx.fill(Path(ellipseIn: CGRect(x: c.x - 7.5, y: c.y - 7.5, width: 15, height: 15)), with: .color(n <= -1 ? QS.down : QS.ink))
                }
            } else {
                tick(-1, QS.down)
                if let exit {
                    band(-1, 0, QS.down.opacity(0.75))
                    let e = r(exit, unit)
                    band(0, e, QS.side(side))
                    if e > Self.far { beyond(e, QS.side(side)) } else { tick(e, QS.side(side)) }
                }
                tick(0, QS.ink)
            }
        }
        .frame(height: 24)
    }

    private func spoken(_ unit: Double) -> String {
        var s = ["Stop \(Fmt.price(stop, digits: digits))", "\(entryName) \(Fmt.price(entry, digits: digits))"]
        if let now { let n = r(now, unit); s.append("Now \(Fmt.price(now, digits: digits)), \(n >= 0 ? "in profit" : "in loss"), \(Self.left(n))") }
        if let exit { s.append("Expected exit \(Fmt.price(exit, digits: digits))") }
        return s.joined(separator: ". ")
    }
}

private struct Spot: LayoutValueKey { static let defaultValue: Double = 0 }

/// Sætter hver tekst under sit mærke. Tekster skubbes fra hinanden, og er der ikke plads, bruges flere linjer.
private struct LadderLabels: Layout {
    var gap: CGFloat = 12

    private func place(_ width: CGFloat, _ subs: Subviews) -> (points: [CGPoint], height: CGFloat) {
        let sizes = subs.map { $0.sizeThatFits(.unspecified) }
        var rows: [[Int]] = [[]], used: CGFloat = 0
        for i in subs.indices {
            if let last = rows.last, !last.isEmpty, used + gap + sizes[i].width > width { rows.append([]); used = 0 }
            used += (rows[rows.count - 1].isEmpty ? 0 : gap) + sizes[i].width
            rows[rows.count - 1].append(i)
        }
        var points = [CGPoint](repeating: .zero, count: subs.count), y: CGFloat = 0
        for row in rows {
            var from: CGFloat = 0
            for i in row {
                let ideal = 8 + CGFloat(subs[i][Spot.self]) * (width - 16) - sizes[i].width / 2
                points[i] = CGPoint(x: max(from, ideal), y: y)
                from = points[i].x + sizes[i].width + gap
            }
            var to = width
            for i in row.reversed() {
                points[i].x = max(0, min(points[i].x, to - sizes[i].width))
                to = points[i].x - gap
            }
            y += (row.map { sizes[$0].height }.max() ?? 0) + 6
        }
        return (points, max(0, y - 6))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let natural = subviews.reduce(0) { $0 + $1.sizeThatFits(.unspecified).width + gap }
        let w = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? natural
        return CGSize(width: w, height: place(w, subviews).height)
    }

    func placeSubviews(in b: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        for (s, p) in zip(subviews, place(b.width, subviews).points) { s.place(at: CGPoint(x: b.minX + p.x, y: b.minY + p.y), proposal: .unspecified) }
    }
}

// MARK: Tilstande

/// Serverens egen besked for en tom eller fejlet sektion. Oversættes af ServerText; ukendt tekst vises uændret.
struct SectionMessage: View {
    let text: String
    var isError = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            if isError { Image(systemName: "exclamationmark.triangle").imageScale(.small).foregroundStyle(QS.ochre).accessibilityLabel("Error") }
            Text(ServerText.english(text)).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
        }
        .qsText(15)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Flise for en sektion uden data: navnet og serverens besked
struct MessageTile: View {
    let title: String
    let text: String
    var isError = false
    var body: some View {
        Tile {
            VStack(alignment: .leading, spacing: 6) {
                Text(title).qsText(15, .semibold).foregroundStyle(QS.ink)
                SectionMessage(text: text, isError: isError)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Serverens forbehold, alle sammen.
struct Captions: View {
    let title: String
    let lines: [String]
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).qsText(13, .semibold).foregroundStyle(QS.text)
            ForEach(Array(lines.enumerated()), id: \.offset) { _, s in
                Text(ServerText.english(s)).qsText(13).foregroundStyle(QS.mute).fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

/// Når der slet ikke er hentet data endnu
struct NoData: View {
    let loading: Bool
    let notice: String?
    let retry: () -> Void

    var body: some View {
        Tile(tint: loading ? nil : QS.ochre, padding: 24) {
            VStack(alignment: .leading, spacing: 12) {
                Text(loading ? "Loading" : "Could not load").qsHero().foregroundStyle(QS.ink)
                if loading {
                    ProgressView().controlSize(.regular)
                } else {
                    Text(notice ?? "No numbers have been loaded yet.").qsText(17).fixedSize(horizontal: false, vertical: true)
                    Button("Try again", action: retry).buttonStyle(PrimaryButton()).padding(.top, 8)
                }
            }
        }
        .frame(minHeight: 260)
    }
}
