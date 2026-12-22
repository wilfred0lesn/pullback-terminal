// Nyheder: tid, overskrift, kilde og valutaer. Et tryk åbner kilden i browseren.
import SwiftUI

struct NewsScreen: View {
    @Environment(AppModel.self) private var model
    /// Tom = alle
    @State private var ccy = ""

    private static let currencies = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"]

    var body: some View {
        Page { size in
            if let news = model.news {
                Deck {
                    let hour = news.items.filter { $0.t > news.asof - 3.6e6 }.count, top = Self.currencies.map { c in (c, news.items.filter { $0.ccy.contains(c) }.count) }.max { $0.1 < $1.1 }
                    KPIStrip([
                        KPI("Headlines", "\(news.items.count)", "Loaded \(Fmt.clock(Date(timeIntervalSince1970: news.asof / 1000)))"),
                        KPI("Last hour", "\(hour)"),
                        KPI("Most mentioned", top.map { $0.1 > 0 ? $0.0 : Fmt.missing } ?? Fmt.missing, top.map { "\($0.1) headline\($0.1 == 1 ? "" : "s")" }),
                        KPI("Sources", "\(Set(news.items.map(\.src)).count)", news.failed.isEmpty ? "All answered" : "\(news.failed.count) did not answer", tone: news.failed.isEmpty ? .plain : .warn),
                    ])
                    ScrollView(.horizontal, showsIndicators: false) {
                        Choice(name: "Currency", options: [("", "All")] + Self.currencies.map { ($0, $0) }, chosen: ccy) { ccy = $0 }
                    }
                    list(news)
                }
            } else {
                NoData(loading: model.notice == nil, notice: model.notice, width: size.width) { Task { await model.refreshNews() } }
            }
        }
        .task { if model.news == nil { await model.refreshNews() } }
        .qsScreen(Screen.news.title)
    }

    private func list(_ news: NewsData) -> some View {
        let items = news.items.filter { ccy.isEmpty || $0.ccy.contains(ccy) }
        return Group {
            Panel("Headlines", meta: "\(items.count)", padded: false) {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(items) { n in
                        if n.id != items.first?.id { Hairline() }
                        NewsRow(item: n)
                    }
                }
                if items.isEmpty { Text(ccy.isEmpty ? "No headlines right now." : "No headlines about \(ccy) right now.").qsText(14).foregroundStyle(QS.dim).padding(14) }
            }
            if !news.failed.isEmpty { Note("Did not answer: \(news.failed.joined(separator: ", ")).", .warn) }
        }
    }
}

private struct NewsRow: View {
    let item: NewsItem
    @Environment(\.qsRoom) private var room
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
                .accessibilityHint("Opens in the browser")
                .contextMenu { ShareLink("Share", item: link) }
        } else { label }
    }

    private var label: some View {
        let date = Date(timeIntervalSince1970: item.t / 1000), today = Fmt.isoDay(date) == Fmt.isoDay(Date()), wide = room != .narrow
        return HStack(alignment: .firstTextBaseline, spacing: wide ? 20 : 12) {
            VStack(alignment: .leading, spacing: 1) {
                Text(Fmt.clock(date)).qsMono(13, .semibold)
                if !today { Text(Fmt.day(Fmt.isoDay(date))).qsMono(10).foregroundStyle(QS.dim) }
            }
            .frame(width: wide ? 84 : 62, alignment: .leading)
            VStack(alignment: .leading, spacing: 4) {
                Text(item.title).qsText(15, .medium).underline(over).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true).frame(maxWidth: 820, alignment: .leading)
                HStack(spacing: 6) {
                    Text(item.src).qsText(12, .medium).foregroundStyle(QS.dim)
                    ForEach(item.ccy, id: \.self) { Tag($0) }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 11)
        .padding(.horizontal, 14)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
