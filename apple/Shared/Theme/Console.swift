// Dele til de lange ark: områder, nøgletal, aflæsninger, mærker og diagrammernes akser. Se apple/DESIGN.md.
import Charts
import SwiftUI

// MARK: Panel

/// Et område på arket med det navn, skærmene kender. Samme som `Area`.
struct Panel<Content: View, Accessory: View>: View {
    let title: String
    var meta: String?
    /// Falsk, når indholdet selv går til kanten, fx en tabel
    var padded: Bool
    @ViewBuilder let accessory: Accessory
    @ViewBuilder let content: Content

    init(_ title: String, meta: String? = nil, padded: Bool = true, @ViewBuilder accessory: () -> Accessory, @ViewBuilder content: () -> Content) {
        self.title = title; self.meta = meta; self.padded = padded
        self.accessory = accessory(); self.content = content()
    }
    var body: some View { Area(title, note: meta, padded: padded, accessory: { accessory }, content: { content }) }
}
extension Panel where Accessory == EmptyView {
    init(_ title: String, meta: String? = nil, padded: Bool = true, @ViewBuilder content: () -> Content) {
        self.init(title, meta: meta, padded: padded, accessory: { EmptyView() }, content: content)
    }
}

extension View {
    /// Et område, der går til kanten og deler sin øverste streg med det, der ligger over
    func surface() -> some View {
        // Højden følger naboen i Columns. Alene i en rullende side er den bare indholdets egen.
        frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .overlay(alignment: .top) { Hairline() }
            .containerValue(\.flush, true)
    }
}

/// Områder under hinanden uden mellemrum. Løse dele, fx et valg eller en bemærkning, får luft til kanten.
struct Deck<Content: View>: View {
    @ViewBuilder let content: Content
    @Environment(\.sheet) private var sheet
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Group(subviews: content) { all in
                ForEach(all) { s in
                    if s.containerValues.flush { s } else { s.padding(.horizontal, sheet.pad).padding(.vertical, 10).frame(maxWidth: .infinity, alignment: .leading) }
                }
            }
        }
        // Den øverste streg er arkets egen
        .padding(.top, -1)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// To områder ved siden af hinanden og lige høje, når der er plads, med en streg imellem
struct Columns<Content: View>: View {
    var from: Room = .mid
    @ViewBuilder let content: Content
    @Environment(\.qsRoom) private var room
    var body: some View {
        let wide = room == .wide || (from == .mid && room == .mid)
        Group(subviews: content) { all in
            if wide {
                HStack(alignment: .top, spacing: 0) {
                    ForEach(all) { s in
                        if s.id != all.first?.id { Hairline(vertical: true) }
                        s.frame(maxWidth: .infinity)
                    }
                }
            } else { VStack(alignment: .leading, spacing: 0) { all } }
        }
        .fixedSize(horizontal: false, vertical: true)
        .containerValue(\.flush, true)
    }
}

// MARK: Nøgletal

enum Tone {
    /// `alarm` er kun til en brudt tabsgrænse og en åben handel uden stop
    case plain, quiet, up, down, warn, alarm
    var color: Color {
        switch self {
        case .plain: QS.bone
        case .quiet: QS.dim
        case .up: QS.up
        case .down: QS.down
        case .warn: QS.amber
        case .alarm: QS.alarm
        }
    }
    static func sign(_ x: Double?) -> Tone { x.map { $0 > 0 ? .up : $0 < 0 ? .down : .plain } ?? .quiet }
}

struct KPI: Identifiable {
    let name, value: String
    var detail: String?
    var tone = Tone.plain
    var id: String { name }
    init(_ name: String, _ value: String, _ detail: String? = nil, tone: Tone = .plain) { self.name = name; self.value = value; self.detail = detail; self.tone = tone }
}

/// Skærmens vigtigste tal på én række, eller to spalter på en telefon
struct KPIStrip: View {
    let items: [KPI]
    init(_ items: [KPI]) { self.items = items }
    @Environment(\.qsRoom) private var room
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.sheet) private var sheet

    var body: some View {
        let columns = type.isAccessibilitySize ? 1 : room == .narrow ? 2 : room == .mid && items.count > 4 ? 3 : items.count
        // Mellemrummene er stregerne: fladen bag er stregens farve
        VStack(spacing: 1) {
            ForEach(Array(stride(from: 0, to: items.count, by: max(1, columns))), id: \.self) { start in
                HStack(spacing: 1) {
                    ForEach(start..<min(start + columns, items.count), id: \.self) { cell(items[$0]) }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .background(QS.rule)
        .surface()
    }

    private func cell(_ k: KPI) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(k.name).qsLabel().foregroundStyle(QS.dim).lineLimit(1)
            Text(k.value).qsMono(18).foregroundStyle(k.tone.color).lineLimit(1).minimumScaleFactor(0.6)
            if let d = k.detail { Text(d).qsLabel().foregroundStyle(QS.dim).lineLimit(2) }
        }
        .padding(.horizontal, sheet.pad)
        .padding(.vertical, 9)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(QS.panel)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([k.name, k.value, k.detail].compactMap { $0 }.joined(separator: ", "))
    }
}

// MARK: Aflæsninger

/// En prik: fyldt, når det er i orden, og en tom ring, når det ikke er. Den pulserer kun, mens noget er i gang.
struct Pip: View {
    var tone = Tone.up
    var busy = false
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        Circle().fill(tone == .up || tone == .alarm ? tone.color : QS.bg)
            .overlay { Circle().strokeBorder(tone == .quiet ? QS.dim : tone.color, lineWidth: 1.2) }
            .frame(width: 7, height: 7)
            .phaseAnimator(busy && !still ? [1, 0.3] : [1]) { v, o in v.opacity(o) } animation: { _ in .easeInOut(duration: 0.6) }
            .frame(width: 12, height: 12)
            .accessibilityHidden(true)
    }
}

/// Navn til venstre, aflæsning til højre
struct TelemetryRow: View {
    let name, value: String
    var tone = Tone.plain
    var pip: Tone?
    init(_ name: String, _ value: String, tone: Tone = .plain, pip: Tone? = nil) { self.name = name; self.value = value; self.tone = tone; self.pip = pip }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { label.fixedSize(); Spacer(minLength: 8); reading.fixedSize() }
            HStack(alignment: .firstTextBaseline, spacing: 12) { label.fixedSize(horizontal: false, vertical: true); Spacer(minLength: 8); reading.fixedSize() }
            VStack(alignment: .leading, spacing: 2) { label; reading.frame(maxWidth: .infinity, alignment: .trailing) }.frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 4)
        .frame(minHeight: 26)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name): \(value)")
    }
    private var label: some View { Text(name).qsText(13).foregroundStyle(QS.dim) }
    private var reading: some View {
        HStack(spacing: 5) {
            if let pip { Pip(tone: pip) }
            Text(value).qsMono(13).foregroundStyle(tone.color)
        }
    }
}

/// Rækker med en streg imellem
struct Telemetry: View {
    let rows: [TelemetryRow]
    init(_ rows: [TelemetryRow]) { self.rows = rows }
    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
                if i > 0 { Hairline() }
                r
            }
        }
    }
}

/// Ændring i procent. Fortegnet står altid, så farven ikke er alene om at sige det.
struct ChangeBadge: View {
    let value: Double?
    var digits = 2
    var width: CGFloat? = 76
    @ScaledMetric(relativeTo: .footnote) private var unit: CGFloat = 1

    static func text(_ x: Double?, _ digits: Int = 2) -> String { x.map { ($0 > 0 ? "+" : "") + Fmt.pct($0, digits: digits) } ?? Fmt.missing }
    var body: some View {
        Text(QS.minus(Self.text(value, digits))).qsMono(13).foregroundStyle(QS.sign(value)).lineLimit(1).minimumScaleFactor(0.8)
            .frame(width: width.map { $0 * unit }, alignment: .trailing)
    }
}

struct Tag: View {
    let text: String
    var tone = Tone.quiet
    init(_ text: String, _ tone: Tone = .quiet) { self.text = text; self.tone = tone }
    var body: some View {
        Text(text).qsLabel().foregroundStyle(tone.color).lineLimit(1).fixedSize()
            .padding(.horizontal, 5)
            .frame(height: 18)
            .overlay { Rectangle().strokeBorder(QS.edge) }
    }
}

/// Forklaring eller forbehold under et tal
struct Note: View {
    let text: String
    var tone = Tone.quiet
    init(_ text: String, _ tone: Tone = .quiet) { self.text = text; self.tone = tone }
    var body: some View { Text(text).qsLabel().foregroundStyle(tone.color).fixedSize(horizontal: false, vertical: true) }
}

// MARK: Hentede tal

/// Tallene, eller hvorfor de ikke er der. Fejler en ny hentning, bliver de gamle stående med en besked over.
struct Feed<Value: Sendable, Content: View>: View {
    let name: String
    let remote: Remote<Value>
    let retry: () -> Void
    @ViewBuilder let content: (Value) -> Content

    var body: some View {
        if let v = remote.value {
            if let p = remote.problem { Trouble(text: "\(p) These numbers are from \(Fmt.stamp(remote.fetchedAt)).", busy: remote.loading, retry: retry) }
            content(v)
        } else if let p = remote.problem {
            Trouble(text: "\(name) could not be loaded. \(p)", busy: remote.loading, retry: retry)
        } else {
            Loading(name: name)
        }
    }
}

struct Loading: View {
    let name: String
    var body: some View {
        HStack(spacing: 10) {
            ProgressView().controlSize(.small)
            Text("Loading \(name.lowercased())").qsText(13, .medium).foregroundStyle(QS.dim)
        }
        .padding(14)
        .surface()
        .accessibilityElement(children: .combine)
    }
}

/// En hentning, der gik galt. Teksten siger, hvad der mangler.
struct Trouble: View {
    let text: String
    var busy = false
    let retry: () -> Void
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Pip(tone: .warn)
            Text(text).qsText(13, .medium).foregroundStyle(QS.amber).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button(busy ? "Trying" : "Try again", action: retry).buttonStyle(EdgeStyle()).disabled(busy)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .surface()
    }
}

/// Der er intet at vise, og hvad man kan gøre ved det
struct Blank<Action: View>: View {
    let title, text: String
    @ViewBuilder let action: Action
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).qsText(16)
            Text(text).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true).frame(maxWidth: 560, alignment: .leading)
            action.padding(.top, 6)
        }
        .padding(14)
        .surface()
    }
}
extension Blank where Action == EmptyView {
    init(title: String, text: String) { self.init(title: title, text: text) { EmptyView() } }
}

/// Åbner serverens egen side i browseren
struct ServerLink: View {
    let title, path: String
    @Environment(AppModel.self) private var model
    var body: some View {
        if let u = model.serverURL?.appending(path: path) { Link(title, destination: u).buttonStyle(EdgeStyle()) }
    }
}

// MARK: Diagrammer

/// Ét navn og én farve pr. serie, over diagrammet
struct Legend: View {
    let items: [(name: String, color: Color)]
    var body: some View {
        HStack(spacing: 16) {
            ForEach(items, id: \.name) { i in
                HStack(spacing: 6) {
                    // Den tredje serie er stiplet i diagrammet, og så er den det også her
                    HStack(spacing: 2) {
                        if i.color == QS.series[2] { ForEach(0..<2, id: \.self) { _ in Rectangle().fill(i.color).frame(width: 6, height: 1.5) } } else { Rectangle().fill(i.color).frame(width: 14, height: 1.5) }
                    }
                    Text(i.name).qsLabel().foregroundStyle(QS.dim)
                }
            }
        }
        .accessibilityHidden(true)
    }
}

/// Det, der står over diagrammet: navn og tal for det valgte punkt, ellers det nyeste
struct Readout: View {
    let time: String
    let values: [(name: String, value: String)]
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 14) {
            Text(time).foregroundStyle(QS.dim)
            ForEach(values, id: \.name) { v in
                Text("\(Text(v.name).foregroundStyle(QS.dim)) \(Text(v.value).foregroundStyle(QS.bone))")
            }
        }
        .qsLabel()
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }
}

extension View {
    /// Tynde streger og små tal på begge akser. `y` skriver værdien. `numbers`: den vandrette akse er tal og ikke datoer.
    /// Det skal siges, for Charts læser gerne et tal som en dato. `labels`: samme plads til tallene i to diagrammer under hinanden, så dagene flugter.
    func qsAxes(ticks: Int = 5, dates: Date.FormatStyle = Fmt.axisMonth, numbers: Bool = false, labels: CGFloat? = nil, y: @escaping (Double) -> String) -> some View {
        // Charts sætter dagenes og månedernes streger ved midnat i enhedens tidszone. Læst i GMT ville 1. december hedde november.
        var dates = dates
        if dates.timeZone == .gmt { dates.timeZone = .current }
        let label = dates
        return chartYAxis {
            AxisMarks(position: .trailing, values: .automatic(desiredCount: 4)) { v in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(QS.rule)
                AxisValueLabel { if let x = v.as(Double.self) { Text(QS.minus(y(x))).qsLabel().foregroundStyle(QS.dim).frame(minWidth: labels, alignment: .leading) } }
            }
        }
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: ticks)) { v in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(QS.rule.opacity(0.5))
                AxisValueLabel {
                    if !numbers, let d = v.as(Date.self) { Text(d.formatted(label)).qsLabel().foregroundStyle(QS.dim) } else if numbers, let x = v.as(Double.self) { Text(Fmt.number(x, digits: x == x.rounded() ? 0 : 1)).qsLabel().foregroundStyle(QS.dim) }
                }
            }
        }
    }
}

extension Fmt {
    private static let axis = Date.FormatStyle(locale: Locale(identifier: "en_US"), timeZone: .gmt)
    /// "Mar 26"
    static let axisMonth = axis.month(.abbreviated).year(.twoDigits)
    /// "22 Mar"
    static let axisDay = Date.FormatStyle(locale: Locale(identifier: "en_GB"), timeZone: .gmt).day().month(.abbreviated)
    /// Klokkeslæt i dansk tid, som resten af appen
    static let axisClock = Date.FormatStyle(locale: Locale(identifier: "en_GB"), timeZone: Fmt.timeZone).hour(.twoDigits(amPM: .omitted)).minute(.twoDigits)
    /// "2026-12-22" som tidspunkt på en akse
    static func axisDate(_ day: String) -> Date { TokenPeriods.date(day) ?? .distantPast }
}

extension Collection {
    /// Punktet nærmest den valgte dato
    func nearest(_ d: Date?, _ at: (Element) -> Date) -> Element? {
        d.flatMap { d in self.min { abs(at($0).timeIntervalSince(d)) < abs(at($1).timeIntervalSince(d)) } }
    }
}

/// En kurve over tid med sigtekorn
struct TimeChart: View {
    struct Point: Identifiable { let date: Date; let value: Double; var id: Date { date } }
    let name: String
    let points: [Point]
    var color = QS.series[0]
    var height: CGFloat = 200
    /// Tegn arealet ned til nul og ikke til bunden
    var fromZero = false
    var dates = Fmt.axisMonth
    let time: (Date) -> String
    let show: (Double) -> String
    /// Kortere skrift på aksen. nil = samme som `show`.
    var axis: ((Double) -> String)?
    @Environment(\.qsRoom) private var room
    @State private var at: Date?

    var body: some View {
        let pick = points.nearest(at) { $0.date }, low = points.map(\.value).min() ?? 0, high = points.map(\.value).max() ?? 1
        let pad = max((high - low) * 0.08, abs(high) * 0.0005, 0.0001), bottom = fromZero ? min(0, low) - pad : low - pad, top = fromZero ? max(0, high) + pad : high + pad
        VStack(alignment: .leading, spacing: 10) {
            if let p = pick ?? points.last { Readout(time: time(p.date), values: [(name, show(p.value))]) }
            Chart {
                ForEach(points) { p in
                    LineMark(x: .value("Time", p.date), y: .value(name, p.value)).foregroundStyle(color).lineStyle(StrokeStyle(lineWidth: 1.5, lineJoin: .round))
                }
                if fromZero { RuleMark(y: .value("Zero", 0)).foregroundStyle(QS.dim).lineStyle(StrokeStyle(lineWidth: 1, dash: QS.centre)) }
                if let pick {
                    RuleMark(x: .value("Time", pick.date)).foregroundStyle(QS.dim.opacity(0.7)).lineStyle(StrokeStyle(lineWidth: 1))
                    PointMark(x: .value("Time", pick.date), y: .value(name, pick.value)).foregroundStyle(QS.bone).symbolSize(24)
                }
            }
            .chartYScale(domain: bottom...top)
            .chartXScale(domain: (points.first?.date ?? .now)...max(points.last?.date ?? .now, (points.first?.date ?? .now).addingTimeInterval(1)))
            .chartXSelection(value: $at)
            .qsAxes(ticks: room == .narrow ? 3 : 5, dates: dates, y: axis ?? show)
            .frame(height: height)
            .accessibilityLabel(name)
        }
    }
}

/// En lille kurve i en tabel, uden akser. Farven følger tallet ved siden af.
struct Spark: View {
    let values: [Double]
    let color: Color
    var body: some View {
        Canvas { c, s in
            guard values.count > 1, let lo = values.min(), let hi = values.max() else { return }
            let span = max(hi - lo, 1e-9)
            var p = Path()
            for (i, v) in values.enumerated() {
                let q = CGPoint(x: CGFloat(i) / CGFloat(values.count - 1) * s.width, y: 2 + (1 - CGFloat((v - lo) / span)) * (s.height - 4))
                if i == 0 { p.move(to: q) } else { p.addLine(to: q) }
            }
            c.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: 1.3, lineCap: .round, lineJoin: .round))
        }
        .accessibilityHidden(true)
    }
}

/// En andel som en tynd bjælke
struct Meter: View {
    /// 0–1
    let share: Double
    var color = QS.series[0]
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Rectangle().strokeBorder(QS.edge)
                Rectangle().fill(color).frame(width: g.size.width * max(0, min(1, share)))
            }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
}
