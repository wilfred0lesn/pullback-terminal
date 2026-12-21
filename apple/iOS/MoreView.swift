// "Mere" som fliser: nyheder øverst, så websiderne og indstillingerne.
import SwiftUI

extension WebPage {
    static func visible(owner: Bool) -> [WebPage] { all.filter { owner || !$0.ownerOnly } }

    /// Lille farvet ikonfelt. Farven er kun til at finde siden igen, den betyder ikke noget.
    var tint: Color {
        switch id {
        case "terminal", "tid": QS.slate
        case "aktier", "crypto": QS.ochre
        case "kant", "held": QS.up
        case "lab", "blind": QS.short
        default: QS.text
        }
    }
}

struct MoreView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: TileShape.gap) {
                news
                PackedRows() {
                    ForEach(WebPage.visible(owner: model.isOwner)) { p in tile(.web(p.id), p.title, p.symbol, p.tint) }
                    tile(.settings, "Settings", "gearshape", QS.text)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        .background(QS.bg)
        .navigationTitle("More")
    }

    private var news: some View {
        NavigationLink(value: Place.screen(.news)) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) {
                    TileIcon(symbol: Screen.news.symbol, color: QS.long)
                    Text("News").font(.body.weight(.semibold)).foregroundStyle(QS.ink)
                    Spacer(minLength: 0)
                    if let n = model.news?.items.first {
                        TimelineView(.periodic(from: .now, by: 60)) { t in
                            Text(Fmt.age(Date(timeIntervalSince1970: n.t / 1000), now: t.date)).font(.footnote).foregroundStyle(QS.mute)
                        }
                    }
                }
                Text(model.news?.items.first?.title ?? "No news loaded yet.")
                    .font(.subheadline).foregroundStyle(QS.text).lineLimit(2).multilineTextAlignment(.leading)
            }
            .shellTile(minHeight: 96)
        }
        .buttonStyle(TilePress())
        .accessibilityElement(children: .combine)
    }

    private func tile(_ place: Place, _ title: String, _ symbol: String, _ color: Color) -> some View {
        NavigationLink(value: place) {
            HStack(spacing: 10) {
                TileIcon(symbol: symbol, color: color)
                Text(title).font(.body.weight(.semibold)).foregroundStyle(QS.ink).lineLimit(1)
            }
            .shellTile()
        }
        .buttonStyle(TilePress())
    }
}

// MARK: Flisens dele

struct TileIcon: View {
    let symbol: String
    let color: Color
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 32

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: side * 0.47, weight: .semibold))
            .foregroundStyle(color)
            .frame(width: side, height: side)
            .background(color.opacity(0.16), in: .rect(cornerRadius: side * 0.28, style: .continuous))
            .accessibilityHidden(true)
    }
}

extension View {
    /// Lav flise til skallen, med samme flade og kant som skærmenes Tile
    func shellTile(minHeight: CGFloat = 60) -> some View {
        padding(.horizontal, 14)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: minHeight, maxHeight: .infinity, alignment: .leading)
            .tileSurface()
            .contentShape(TileShape.shape)
    }
}

struct TilePress: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var still
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .brightness(configuration.isPressed ? 0.06 : 0)
            .scaleEffect(configuration.isPressed && !still ? 0.97 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
            .hoverEffect(.highlight)
    }
}

/// Pakker fliser i rækker efter deres egen bredde og strækker hver række ud til kanten.
/// Rækkerne bliver derfor forskellige, og stor skrift giver bare færre fliser pr. række.
struct PackedRows: Layout {
    var spacing = TileShape.gap

    private struct Row { var items: [(index: Int, width: CGFloat)] = []; var height: CGFloat = 0 }

    private func rows(_ width: CGFloat, _ views: Subviews) -> [Row] {
        var out: [Row] = [], row = Row(), used: CGFloat = 0
        func close() {
            guard !row.items.isEmpty else { return }
            let extra = max(0, width - used) / CGFloat(row.items.count)
            for i in row.items.indices {
                row.items[i].width += extra
                row.height = max(row.height, views[row.items[i].index].sizeThatFits(.init(width: row.items[i].width, height: nil)).height)
            }
            out.append(row)
            row = Row(); used = 0
        }
        for i in views.indices {
            let w = min(width, views[i].sizeThatFits(.unspecified).width)
            if !row.items.isEmpty, used + spacing + w > width { close() }
            used += w + (row.items.isEmpty ? 0 : spacing)
            row.items.append((i, w))
        }
        close()
        return out
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions(by: CGSize(width: 360, height: 0)).width
        let all = rows(width, subviews)
        return CGSize(width: width, height: all.map(\.height).reduce(0, +) + spacing * CGFloat(max(0, all.count - 1)))
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        var y = bounds.minY
        for row in rows(bounds.width, subviews) {
            var x = bounds.minX
            for item in row.items {
                subviews[item.index].place(at: CGPoint(x: x, y: y), proposal: .init(width: item.width, height: row.height))
                x += item.width + spacing
            }
            y += row.height + spacing
        }
    }
}
