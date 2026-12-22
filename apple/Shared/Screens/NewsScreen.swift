// Nyheder: tid, overskrift og kilde. Et tryk åbner kilden i browseren.
import SwiftUI

struct NewsScreen: View {
    @EnvironmentObject private var model: AppModel
    /// Tom = alle
    @State private var ccy = ""

    private static let currencies = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"]

    var body: some View {
        Page { size in
            if let news = model.news {
                ScrollView(.horizontal, showsIndicators: false) {
                    Choice(name: "Currency", options: [("", "All")] + Self.currencies.map { ($0, $0) }, chosen: ccy) { ccy = $0 }.padding(.horizontal, size.width < 620 ? 20 : 32)
                }
                .padding(.top, 6)
                .padding(.bottom, 12)
                list(news).qsInset()
            } else {
                NoData(loading: model.notice == nil, notice: model.notice, width: size.width) { Task { await model.refreshNews() } }
            }
        }
        .task { if model.news == nil { await model.refreshNews() } }
        .qsScreen(Screen.news.title)
    }

    private func list(_ news: NewsData) -> some View {
        let items = news.items.filter { ccy.isEmpty || $0.ccy.contains(ccy) }
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(items) { n in
                Hairline()
                NewsRow(item: n)
            }
            if items.isEmpty { Text(ccy.isEmpty ? "No headlines right now." : "No headlines about \(ccy) right now.").qsText(17, .medium).padding(.vertical, 24) }
            Hairline()
            VStack(alignment: .leading, spacing: 4) {
                Text("Loaded \(Fmt.stamp(Date(timeIntervalSince1970: news.asof / 1000))).").foregroundStyle(QS.dim)
                if !news.failed.isEmpty { Text("Did not answer: \(news.failed.joined(separator: ", ")).").foregroundStyle(QS.orange) }
            }
            .qsText(13)
            .padding(.top, 14)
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
        return HStack(alignment: .firstTextBaseline, spacing: wide ? 32 : 16) {
            VStack(alignment: .leading, spacing: 1) {
                Text(Fmt.clock(date)).qsText(wide ? 20 : 17, .semibold)
                if !today { Text(Fmt.day(Fmt.isoDay(date))).qsText(11, .medium).foregroundStyle(QS.dim) }
            }
            .frame(width: wide ? 84 : 66, alignment: .leading)
            VStack(alignment: .leading, spacing: 4) {
                Text(item.title).qsText(wide ? 20 : 17, .medium).underline(over).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true).frame(maxWidth: 820, alignment: .leading)
                Text(([item.src] + item.ccy).joined(separator: "  ")).qsText(13, .medium).foregroundStyle(QS.dim)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 14)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
