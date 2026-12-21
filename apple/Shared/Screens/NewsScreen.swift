// Nyheder: overskrifter fra serveren. Et tryk åbner kilden i browseren.
import SwiftUI

struct NewsScreen: View {
    @EnvironmentObject private var model: AppModel
    /// nil = alle
    @State private var ccy: String?

    private static let currencies = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"]

    var body: some View {
        Page {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    Chip(title: "All", on: ccy == nil) { ccy = nil }
                    ForEach(Self.currencies, id: \.self) { c in Chip(title: c, on: ccy == c) { ccy = c } }
                }
            }
            if let news = model.news {
                TimelineView(.periodic(from: .now, by: 60)) { NewsTiles(news: news, ccy: ccy, now: $0.date) }
            } else {
                NoData(loading: model.notice == nil, notice: model.notice) { Task { await model.refreshNews() } }
            }
        }
        .task { if model.news == nil { await model.refreshNews() } }
        .qsScreen(Screen.news.title)
    }
}

private struct NewsTiles: View {
    @Environment(\.qsSpace) private var space
    let news: NewsData
    let ccy: String?
    let now: Date

    var body: some View {
        let items = news.items.filter { n in ccy.map(n.ccy.contains) ?? true }
        VStack(alignment: .leading, spacing: TileShape.gap) {
            if let first = items.first {
                NewsTile(item: first, lead: true, now: now)
                TileRows(items: Array(items.dropFirst()), perRow: space == .narrow ? 1 : space == .mid ? 2 : 3, weights: space == .mid ? [1.3, 1] : [1.4, 1, 1.15]) {
                    NewsTile(item: $0, lead: false, now: now)
                }
            } else {
                Tile(padding: 24) {
                    Text(ccy.map { "No headlines about \($0) right now" } ?? "No headlines right now").qsText(20, .semibold).foregroundStyle(QS.ink)
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("Loaded \(Fmt.stamp(Date(timeIntervalSince1970: news.asof / 1000)))")
                if !news.failed.isEmpty { Text("Did not answer: \(news.failed.joined(separator: ", "))").foregroundStyle(QS.ochre) }
            }
            .qsNum(13).foregroundStyle(QS.mute).padding(.horizontal, 4).padding(.top, 6)
        }
    }
}

private struct NewsTile: View {
    let item: NewsItem
    /// Den nyeste overskrift står stort
    let lead: Bool
    let now: Date
    @Environment(\.qsSpace) private var space
    @State private var over = false

    /// Overskrifter kommer udefra: kun almindelige weblinks må åbnes
    private var link: URL? {
        guard let u = URL(string: item.url), let s = u.scheme?.lowercased(), s == "https" || s == "http", u.host?.isEmpty == false else { return nil }
        return u
    }

    var body: some View {
        if let link {
            Link(destination: link) { label }
                .buttonStyle(PressStyle())
                .onHover { over = $0 }
                .animation(.easeOut(duration: 0.1), value: over)
                .accessibilityHint("Opens in the browser")
                .contextMenu { ShareLink("Share", item: link) }
        } else { label }
    }

    private var label: some View {
        Tile(tint: over ? QS.slate : nil, padding: lead ? 22 : 16) {
            VStack(alignment: .leading, spacing: 12) {
                Text(item.title).qsText(lead ? (space == .narrow ? 26 : 36) : 17, lead ? .bold : .semibold)
                    .foregroundStyle(QS.ink).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: 900, alignment: .leading)
                Spacer(minLength: 0)
                HStack(spacing: 9) {
                    if !item.ccy.isEmpty { Text(item.ccy.joined(separator: " ")).qsText(13, .semibold).foregroundStyle(QS.ink) }
                    Text(item.src).qsText(13)
                    Text(Fmt.age(Date(timeIntervalSince1970: item.t / 1000), now: now)).qsNum(13)
                }
                .foregroundStyle(QS.mute)
                .lineLimit(1)
            }
        }
        .contentShape(TileShape.shape)
        .accessibilityElement(children: .combine)
    }
}
