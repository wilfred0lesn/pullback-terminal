// Nyheder: tid, overskrift, kilde og valutaer. Et tryk åbner kilden i browseren.
import SwiftUI

struct NewsScreen: View {
    @Environment(AppModel.self) private var model
    /// Tom = alle
    @State private var ccy = ""

    @Environment(\.framed) private var framed
    @Environment(\.sheet) private var sheet

    private static let currencies = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"]

    var body: some View {
        Group { if framed { rows } else { phone } }.task { if model.news == nil { await model.refreshNews() } }
    }

    // MARK: Mac: én linje pr. overskrift

    private var rows: some View {
        LongSheet(Screen.news.title, sentence: model.news.map(summary)) { choice } content: {
            Page { size in
                if let news = model.news {
                    let items = shown(news)
                    if !news.failed.isEmpty { Text("Did not answer: \(news.failed.joined(separator: ", ")).").qsText(13, .semibold).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true).padding(.horizontal, sheet.pad).padding(.vertical, 8); Hairline() }
                    LazyVStack(alignment: .leading, spacing: 0) { ForEach(items) { n in NewsLine(item: n, wide: size.width > 1000); Hairline() } }
                    if items.isEmpty { none.padding(sheet.pad) }
                } else {
                    NoData(loading: model.notice == nil, notice: model.notice, width: size.width) { Task { await model.refreshNews() } }
                }
            }
        }
    }
    private func summary(_ news: NewsData) -> String {
        let top = most(news), sources = Set(news.items.map(\.src)).count
        return "\(news.items.count) headlines from \(sources) source\(sources == 1 ? "" : "s"), \(hour(news)) in the last hour" + (top.map { ", most about \($0.name) (\($0.count))" } ?? "") + ". Loaded \(Fmt.clock(Date(timeIntervalSince1970: news.asof / 1000)))."
    }
    private func hour(_ news: NewsData) -> Int { news.items.count { $0.t > news.asof - 3.6e6 } }
    private func most(_ news: NewsData) -> (name: String, count: Int)? {
        Self.currencies.map { c in (c, news.items.count { $0.ccy.contains(c) }) }.max { $0.1 < $1.1 }.flatMap { $0.1 > 0 ? $0 : nil }
    }
    private func shown(_ news: NewsData) -> [NewsItem] { news.items.filter { ccy.isEmpty || $0.ccy.contains(ccy) } }
    private var none: some View { Text(ccy.isEmpty ? "No headlines right now." : "No headlines about \(ccy) right now.").qsText(13).foregroundStyle(QS.dim) }
    private var choice: some View { Choice(name: "Currency", options: [("", "All")] + Self.currencies.map { ($0, $0) }, chosen: ccy) { ccy = $0 } }

    // MARK: iPhone og iPad

    private var phone: some View {
        Page { size in
            if let news = model.news {
                Deck {
                    let top = most(news)
                    KPIStrip([
                        KPI("Headlines", "\(news.items.count)", "Loaded \(Fmt.clock(Date(timeIntervalSince1970: news.asof / 1000)))"),
                        KPI("Last hour", "\(hour(news))"),
                        KPI("Most mentioned", top?.name ?? Fmt.missing, top.map { "\($0.count) headline\($0.count == 1 ? "" : "s")" }),
                        KPI("Sources", "\(Set(news.items.map(\.src)).count)", news.failed.isEmpty ? "All answered" : "\(news.failed.count) did not answer", tone: news.failed.isEmpty ? .plain : .warn),
                    ])
                    ScrollView(.horizontal, showsIndicators: false) { choice }
                    list(news)
                }
            } else {
                NoData(loading: model.notice == nil, notice: model.notice, width: size.width) { Task { await model.refreshNews() } }
            }
        }
        .qsScreen(Screen.news.title)
    }

    private func list(_ news: NewsData) -> some View {
        let items = shown(news)
        return Group {
            Panel("Headlines", meta: "\(items.count)", padded: false) {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(items) { n in
                        if n.id != items.first?.id { Hairline() }
                        NewsRow(item: n)
                    }
                }
                if items.isEmpty { none.padding(14) }
            }
            if !news.failed.isEmpty { Note("Did not answer: \(news.failed.joined(separator: ", ")).", .warn) }
        }
    }
}

private extension NewsItem {
    /// Overskrifter kommer udefra: kun almindelige weblinks må åbnes
    var link: URL? {
        guard let u = URL(string: url), let s = u.scheme?.lowercased(), s == "https" || s == "http", u.host?.isEmpty == false else { return nil }
        return u
    }
    var date: Date { Date(timeIntervalSince1970: t / 1000) }
    var today: Bool { Fmt.isoDay(date) == Fmt.isoDay(Date()) }
}

private struct NewsLine: View {
    let item: NewsItem
    let wide: Bool
    @Environment(\.sheet) private var sheet

    var body: some View {
        if let link = item.link {
            Link(destination: link) { label }.buttonStyle(PartsRowStyle()).accessibilityHint("Opens in the browser").contextMenu { ShareLink("Share", item: link) }
        } else { label }
    }
    private var label: some View {
        HStack(spacing: 14) {
            Text((item.today ? "" : "\(Fmt.day(Fmt.isoDay(item.date))) ") + Fmt.clock(item.date)).foregroundStyle(QS.text).frame(width: 104, alignment: .leading)
            Text(item.ccy.joined(separator: " ")).foregroundStyle(QS.bone).frame(width: wide ? 130 : 80, alignment: .leading)
            Text(item.title).foregroundStyle(QS.bone).frame(maxWidth: .infinity, alignment: .leading).help(item.title)
            Text(item.src).foregroundStyle(QS.dim).frame(width: wide ? 180 : 110, alignment: .trailing)
        }
        .qsText(13).lineLimit(1)
        .padding(.horizontal, sheet.pad).frame(height: sheet.row + 5)
        .accessibilityElement(children: .combine)
    }
}

private struct NewsRow: View {
    let item: NewsItem
    @Environment(\.qsRoom) private var room
    @State private var over = false

    var body: some View {
        if let link = item.link {
            Link(destination: link) { label }
                .buttonStyle(PressStyle())
                .onHover { over = $0 }
                .accessibilityHint("Opens in the browser")
                .contextMenu { ShareLink("Share", item: link) }
        } else { label }
    }

    private var label: some View {
        let date = item.date, today = item.today, wide = room != .narrow
        return HStack(alignment: .firstTextBaseline, spacing: wide ? 20 : 12) {
            VStack(alignment: .leading, spacing: 1) {
                Text(Fmt.clock(date)).qsMono(13, .semibold)
                if !today { Text(Fmt.day(Fmt.isoDay(date))).qsLabel().foregroundStyle(QS.dim) }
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
