// Widgettens visninger. Samme regler som appen: tre blæk, ingen kasser, ét ord og ét tal. Se apple/DESIGN.md.
import SwiftUI
import WidgetKit

struct VerdictWidgetView: View {
    let entry: GlanceEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            switch family {
            #if os(iOS)
            case .accessoryInline: InlineView(entry: entry)
            case .accessoryCircular: CircularView(entry: entry)
            case .accessoryRectangular: RectangularView(entry: entry)
            #endif
            case .systemMedium: MediumView(entry: entry)
            default: SmallView(entry: entry)
            }
        }
        .foregroundStyle(QS.bone)
        // En widget har fast størrelse. Meget stor tekst ville skubbe tallet ud.
        .dynamicTypeSize(...DynamicTypeSize.large)
        .containerBackground(QS.bg, for: .widget)
    }
}

// MARK: Fælles dele

/// Dommen. Farvet kun, når noget kræver dig.
private struct Word: View {
    let entry: GlanceEntry
    let size: CGFloat
    var body: some View {
        Text(entry.word)
            .font(.system(size: size, weight: .black)).fontWidth(.expanded).tracking(size * -0.035)
            .lineLimit(1).minimumScaleFactor(0.6)
            .foregroundStyle(QS.verdict(entry.word, urgent: entry.urgent))
            .widgetAccentable(entry.urgent)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Beløbet, og hvad det er. Gamle tal er dæmpede.
private struct RoomFigure: View {
    let account: Glance.Account
    let old: Bool
    let size: CGFloat
    var body: some View {
        let broken = (account.room ?? 1) <= 0
        VStack(alignment: .leading, spacing: 0) {
            Text(account.roomText).font(.system(size: size, weight: .bold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                .foregroundStyle(broken ? QS.down : old ? QS.dim : QS.bone)
            Text(account.roomName).font(.system(size: 12, weight: .medium)).lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(broken ? QS.down : QS.dim)
        }
        .privacySensitive()
        .accessibilityElement(children: .combine)
    }
}

private extension GlanceEntry {
    /// Hvad der står, når der ikke er et beløb at vise
    var gapText: String {
        guard let g = glance else { return gap.text }
        guard let a = g.unmeasured.first else { return "There are no account numbers." }
        return "\(a.name): \(a.missing ?? "Not available")"
    }
    /// Konti, der ikke kunne sammenlignes
    var unmeasured: String? {
        guard let g = glance, g.closest != nil, !g.unmeasured.isEmpty else { return nil }
        return g.unmeasured.count == 1 ? "\(g.unmeasured[0].name) not measured" : "\(g.unmeasured.count) accounts not measured"
    }
}

private struct Small: ViewModifier {
    let color: Color
    func body(content: Content) -> some View { content.font(.system(size: 12, weight: .medium)).monospacedDigit().foregroundStyle(color).minimumScaleFactor(0.75) }
}
private extension View { func small(_ color: Color = QS.dim) -> some View { modifier(Small(color: color)) } }

// MARK: Hjemmeskærm og skrivebord

struct SmallView: View {
    let entry: GlanceEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Word(entry: entry, size: 36).padding(.top, -5)
            Spacer(minLength: 4)
            if let a = entry.glance?.closest {
                RoomFigure(account: a, old: entry.old, size: 26)
                RoomLine(account: a, old: entry.old).frame(height: 16).padding(.top, 6).padding(.bottom, 7)
                Text(a.name).small(QS.bone).lineLimit(1).privacySensitive()
                Text(entry.age).small(entry.old ? QS.amber : QS.dim).lineLimit(1)
            } else {
                Text(entry.gapText).font(.system(size: 13, weight: .medium)).foregroundStyle(QS.dim).minimumScaleFactor(0.8)
                if entry.glance != nil { Text(entry.age).small(entry.old ? QS.amber : QS.dim).lineLimit(1).padding(.top, 4) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(16)
    }
}

struct MediumView: View {
    let entry: GlanceEntry
    /// Venstre spalte som andel, og luften over og til højre for figuren. Landet går helt ned til kanten.
    private nonisolated static let left: CGFloat = 0.40, top: CGFloat = 8, side: CGFloat = 10

    nonisolated static func figure(in s: CGSize) -> CGSize { CGSize(width: (s.width * (1 - left)).rounded(.down) - side, height: s.height - top) }

    var body: some View {
        GeometryReader { g in
            let size = Self.figure(in: g.size)
            HStack(alignment: .bottom, spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    Word(entry: entry, size: 32).padding(.top, -4)
                    Spacer(minLength: 4)
                    if let a = entry.glance?.closest {
                        Text(a.name).font(.system(size: 14, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7).privacySensitive()
                        if let u = entry.unmeasured { Text(u).small().lineLimit(2).fixedSize(horizontal: false, vertical: true).privacySensitive() }
                    } else {
                        Text(entry.gapText).font(.system(size: 13, weight: .medium)).foregroundStyle(QS.dim).minimumScaleFactor(0.8)
                    }
                    if entry.glance != nil { Text(entry.age).small(entry.old ? QS.amber : QS.dim).lineLimit(1) }
                }
                .padding(.leading, 16).padding(.trailing, 10).padding(.vertical, 16)
                .frame(width: g.size.width - size.width - Self.side, height: g.size.height, alignment: .leading)
                if let a = entry.glance?.closest, let altitude = Altitude(a) {
                    AltitudeStill(altitude: altitude, old: entry.old, terrain: entry.terrain, scale: CGFloat(entry.scale)).frame(width: size.width, height: size.height).privacySensitive()
                }
            }
        }
    }
}

// MARK: Låseskærm

#if os(iOS)
struct InlineView: View {
    let entry: GlanceEntry
    var body: some View {
        Text(line).privacySensitive()
    }
    private var line: String {
        guard entry.glance != nil else { return entry.gap.line }
        if entry.old { return "Check, numbers are old" }
        guard let a = entry.glance?.closest else { return "\(entry.word), room not measured" }
        return "\(entry.word), \((a.room ?? 0) < 0 ? a.roomText : a.roomShort) \(a.roomName)"
    }
}

struct CircularView: View {
    let entry: GlanceEntry
    var body: some View {
        VStack(spacing: 0) {
            Text(entry.word).font(.system(size: 15, weight: .black)).fontWidth(.expanded).tracking(-0.6)
            if let a = entry.glance?.closest {
                Text(a.roomShort).font(.system(size: 17, weight: .bold)).monospacedDigit().foregroundStyle(entry.old ? .secondary : .primary).privacySensitive()
            }
            if let g = entry.glance { Text(entry.old ? Fmt.clock(g.taken) : Fmt.age(g.taken, now: entry.date).replacingOccurrences(of: " ago", with: "")).font(.system(size: 11, weight: .medium)).monospacedDigit().foregroundStyle(.secondary) }
            else if entry.gap == .setup { Text("Edit widget").font(.system(size: 11, weight: .medium)).foregroundStyle(.secondary) }
        }
        .lineLimit(1).minimumScaleFactor(0.6)
        .accessibilityElement(children: .combine)
    }
}

struct RectangularView: View {
    let entry: GlanceEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(entry.word).font(.system(size: 19, weight: .black)).fontWidth(.expanded).tracking(-0.7).fixedSize()
                Spacer(minLength: 0)
                if let g = entry.glance { Text(entry.old ? Fmt.stamp(g.taken) : Fmt.age(g.taken, now: entry.date)).font(.system(size: 12, weight: .medium)).monospacedDigit().foregroundStyle(.secondary) }
            }
            if let a = entry.glance?.closest {
                Text("\(Text(a.roomText).fontWeight(.bold)) \(a.roomName)").font(.system(size: 14, weight: .medium)).monospacedDigit().foregroundStyle(entry.old ? .secondary : .primary).privacySensitive()
                HStack(spacing: 8) {
                    Text(a.name).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary).layoutPriority(1).privacySensitive()
                    RoomLine(account: a, old: entry.old).frame(height: 12)
                }
            } else {
                Text(entry.gapText).font(.system(size: 13, weight: .medium)).lineLimit(2)
            }
        }
        .lineLimit(1).minimumScaleFactor(0.75)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}
#endif
