// Aktier: markedets bredde, favoritter, bevægelser, sektorer og en screener. Beskrivende tal, ikke signaler.
import SwiftUI

/// Den aktie, der er åbnet
struct StockPick: Hashable, Identifiable { let sym: String; var id: String { sym } }

struct StocksScreen: View {
    @Environment(AppModel.self) private var model
    @State private var mode = Mode.watchlist
    @State private var period = EqPeriod.d1
    @State private var query = ""
    @State private var filter = StockFilter()
    @State private var pick = DemoData.stock.map(StockPick.init)

    enum Mode: String, CaseIterable { case watchlist = "Watchlist", movers = "Movers", sectors = "Sectors", screener = "Screener" }

    var body: some View {
        Page { size in
            Deck {
                Feed(name: "Stock prices", remote: model.desk.snapshot, retry: reload) { s in
                    if let s { content(s, narrow: size.width < 620) } else {
                        Blank(title: "No snapshot yet", text: "The server has not built its first stock snapshot. It is made after the US market closes.")
                    }
                }
            }
        }
        #if os(iOS)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Symbol or company")
        .textInputAutocapitalization(.characters)
        #else
        .searchable(text: $query, prompt: "Symbol or company")
        #endif
        .autocorrectionDisabled()
        .task { await model.desk.load(.stocks) }
        .navigationDestination(item: $pick) { StockDetail(sym: $0.sym) }
        .qsScreen(Screen.stocks.title)
    }

    private func reload() { Task { await model.desk.load(.stocks, force: true) } }
    private func open(_ sym: String) { pick = StockPick(sym: sym) }

    @ViewBuilder private func content(_ s: EqSnapshot, narrow: Bool) -> some View {
        let b = EqBreadth(s.rows, period), hits = search(s.rows)
        KPIStrip([
            KPI("Regime", Self.regime(b.shareAbove200), b.with200 > 0 ? "\(Fmt.share(b.shareAbove200)) above 200-day avg" : "No averages yet"),
            KPI("Advancers", "\(b.up)", period.title, tone: .up),
            KPI("Decliners", "\(b.down)", b.flat > 0 ? "\(b.flat) unchanged" : period.title, tone: .down),
            KPI("Median move", ChangeBadge.text(b.median), period.title, tone: .sign(b.median)),
        ])
        if !hits.isEmpty || !query.trimmingCharacters(in: .whitespaces).isEmpty {
            StockTable(title: "Search", rows: hits, period: period, empty: "No stock matches “\(query)”.", open: open)
        } else {
            controls(narrow)
            switch mode {
            case .watchlist: watchlist(s)
            case .movers: movers(s)
            case .sectors:
                SectorPanel(sectors: s.sectors, period: period) { filter = StockFilter(sector: $0); mode = .screener }
            case .screener: Screener(rows: s.rows, period: period, filter: $filter, open: open)
            }
        }
        Note("Prices from the close of \(Fmt.day(s.lastClosed)). Source: \(s.source)." + (s.missing.isEmpty ? "" : " Missing now: \(s.missing.prefix(8).joined(separator: ", "))\(s.missing.count > 8 ? " and \(s.missing.count - 8) more" : "").") + " Descriptions of the market, not signals.")
    }

    @ViewBuilder private func controls(_ narrow: Bool) -> some View {
        let modes = Choice(name: "View", options: Mode.allCases.map { ($0, $0.rawValue) }, chosen: mode) { mode = $0 }
        let periods = Choice(name: "Period", options: EqPeriod.allCases.map { ($0, $0.title) }, chosen: period) { period = $0 }
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { modes; Spacer(minLength: 0); periods }
            VStack(alignment: .leading, spacing: narrow ? 2 : 8) { modes; periods }
            VStack(alignment: .leading, spacing: narrow ? 2 : 8) {
                ScrollView(.horizontal, showsIndicators: false) { modes }
                ScrollView(.horizontal, showsIndicators: false) { periods }
            }
        }
    }

    /// Kun et ord for, hvor stor en del af aktierne der ligger over deres 200-dages snit. Andelen står altid ved siden af.
    static func regime(_ share: Double?) -> String { share.map { $0 >= 0.6 ? "Broad" : $0 > 0.4 ? "Mixed" : "Weak" } ?? Fmt.missing }

    /// Symbolet først, så navnet
    private func search(_ rows: [EqRow]) -> [EqRow] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return [] }
        func rank(_ r: EqRow) -> Int? { let s = r.sym.lowercased(), n = r.name.lowercased(); return s == q ? 0 : s.hasPrefix(q) ? 1 : n.hasPrefix(q) ? 2 : n.contains(q) || s.contains(q) ? 3 : nil }
        return rows.compactMap { r in rank(r).map { ($0, r) } }.sorted { ($0.0, $0.1.sym) < ($1.0, $1.1.sym) }.map(\.1)
    }

    private func watchlist(_ s: EqSnapshot) -> some View {
        Feed(name: "Your watchlist", remote: model.desk.watchlist, retry: reload) { w in
            // SPY har analyser, men ingen række i snapshottet
            StockTable(title: "Watchlist", rows: w.items.compactMap { s.row($0.sym) }, period: period, extra: w.items.filter { s.row($0.sym) == nil }.map(\.sym),
                       empty: "Your watchlist is empty. Add stocks on the web terminal.", open: open)
            if let p = w.structure { AnalysisCard(panel: p) }
        }
    }

    @ViewBuilder private func movers(_ s: EqSnapshot) -> some View {
        let up = EqSort.change.sorted(s.rows, period).filter { ($0.chg[period] ?? 0) > 0 }, down = EqSort.change.sorted(s.rows, period, descending: false).filter { ($0.chg[period] ?? 0) < 0 }
        Columns {
            StockTable(title: "Gainers", rows: Array(up.prefix(8)), period: period, slim: true, empty: "No stock is up over this period.", open: open)
            StockTable(title: "Losers", rows: Array(down.prefix(8)), period: period, slim: true, empty: "No stock is down over this period.", open: open)
        }
        StockTable(title: "Unusual volume", meta: "last day against 20-day average", rows: Array(EqSort.volume.sorted(s.rows, period).filter { ($0.relVol ?? 0) >= 1.5 }.prefix(6)), period: period, empty: "No stock traded more than 1.5 times its normal volume.", open: open)
    }
}

// MARK: Tabellen

struct StockTable: View {
    let title: String
    var meta: String?
    let rows: [EqRow]
    let period: EqPeriod
    /// Symboler uden kurser i snapshottet
    var extra: [String] = []
    /// Uden de brede spalter, når to tabeller står ved siden af hinanden
    var slim = false
    let empty: String
    let open: (String) -> Void
    @Environment(\.qsRoom) private var room

    private var wide: Bool { room != .narrow && !slim }

    var body: some View {
        Panel(title, meta: meta ?? "\(rows.count + extra.count)", padded: false) {
            if rows.isEmpty, extra.isEmpty { Text(empty).qsText(14).foregroundStyle(QS.dim).padding(14) }
            if wide, !rows.isEmpty { header; Hairline() }
            LazyVStack(spacing: 0) {
                ForEach(rows) { r in
                    if r.id != rows.first?.id { Hairline() }
                    Button { open(r.sym) } label: { row(r) }.buttonStyle(RowStyle())
                }
                ForEach(extra, id: \.self) { sym in
                    if !rows.isEmpty || sym != extra.first { Hairline() }
                    Button { open(sym) } label: {
                        HStack { symbol(sym, sym == Desk.benchmark ? "S&P 500 fund, the benchmark" : "No price in the snapshot"); Spacer(); Text("Analysis").qsText(12, .medium).foregroundStyle(QS.dim); chevron }.pad()
                    }
                    .buttonStyle(RowStyle())
                }
            }
        }
    }

    private var chevron: some View { Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(QS.dim).accessibilityHidden(true) }

    private var header: some View {
        HStack(spacing: 14) {
            Text("Symbol").frame(maxWidth: .infinity, alignment: .leading)
            if room == .wide { Text("30 days").frame(width: 90, alignment: .leading) }
            Text("Price").frame(width: 84, alignment: .trailing)
            Text(period.title).frame(width: 76, alignment: .trailing)
            Text("Rel vol").frame(width: 58, alignment: .trailing)
            Text("RSI").frame(width: 34, alignment: .trailing)
            if room == .wide { Text("vs 200D").frame(width: 66, alignment: .trailing); Text("52W range").frame(width: 80, alignment: .leading) }
            Color.clear.frame(width: 8, height: 1)
        }
        .qsLabel(9.5).foregroundStyle(QS.dim).lineLimit(1)
        .padding(.horizontal, 14).padding(.vertical, 8)
        .accessibilityHidden(true)
    }

    private func symbol(_ sym: String, _ name: String, tags: [String] = []) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text(sym).qsMono(14, .bold).foregroundStyle(QS.bone).fixedSize()
                ForEach(tags, id: \.self) { Tag($0) }
            }
            Text(name).qsText(12).foregroundStyle(QS.dim).lineLimit(1)
        }
    }

    @ViewBuilder private func row(_ r: EqRow) -> some View {
        let change = r.chg[period]
        Group {
            if wide {
                HStack(spacing: 14) {
                    symbol(r.sym, r.name, tags: r.tags).frame(maxWidth: .infinity, alignment: .leading)
                    if room == .wide { Spark(values: r.spark, color: QS.dim).frame(width: 90, height: 24) }
                    Text(Fmt.number(r.px)).qsMono(13, .semibold).frame(width: 84, alignment: .trailing)
                    ChangeBadge(value: change)
                    Text(r.relVol.map { Fmt.number($0, digits: 1) + "×" } ?? Fmt.missing).qsMono(12).foregroundStyle(QS.dim).frame(width: 58, alignment: .trailing)
                    Text(Fmt.number(r.rsi14, digits: 0)).qsMono(12).foregroundStyle(QS.dim).frame(width: 34, alignment: .trailing)
                    if room == .wide {
                        Text(ChangeBadge.text(r.vsSma200, 1)).qsMono(12).foregroundStyle(QS.dim).frame(width: 66, alignment: .trailing)
                        RangeBar(at: r.pos52).frame(width: 80)
                    }
                    chevron
                }
            } else {
                HStack(spacing: 10) {
                    symbol(r.sym, r.name, tags: Array(r.tags.prefix(1))).frame(maxWidth: .infinity, alignment: .leading)
                    if !slim || room == .narrow { Spark(values: r.spark, color: QS.dim).frame(width: 48, height: 22) }
                    VStack(alignment: .trailing, spacing: 3) {
                        Text(Fmt.number(r.px)).qsMono(13, .semibold).lineLimit(1)
                        ChangeBadge(value: change)
                    }
                }
            }
        }
        .foregroundStyle(QS.bone)
        .pad()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(r.name), \(Fmt.number(r.px)), \(ChangeBadge.text(change)) over \(period.title)" + (r.tags.isEmpty ? "" : ", \(r.tags.joined(separator: ", "))"))
        .accessibilityAddTraits(.isButton)
    }
}

private extension View {
    func pad() -> some View { padding(.horizontal, 14).padding(.vertical, 9).contentShape(Rectangle()) }
}

/// En række, der kan trykkes på: lysere under musen
struct RowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { Row(configuration: configuration) }
    private struct Row: View {
        let configuration: Configuration
        @State private var over = false
        var body: some View { configuration.label.background(configuration.isPressed || over ? QS.raised : .clear).onHover { over = $0 } }
    }
}

/// Kursens plads mellem årets laveste og højeste
struct RangeBar: View {
    let at: Double?
    var body: some View {
        GeometryReader { g in
            Rectangle().fill(QS.edge).frame(height: 2).frame(maxHeight: .infinity)
            if let at { Rectangle().fill(QS.bone).frame(width: 3, height: 10).position(x: 1.5 + (g.size.width - 3) * max(0, min(1, at / 100)), y: g.size.height / 2) }
        }
        .frame(height: 12)
        .accessibilityHidden(true)
    }
}

// MARK: Sektorer

private struct SectorPanel: View {
    let sectors: [EqSector]
    let period: EqPeriod
    let open: (String) -> Void

    var body: some View {
        let rows = sectors.sorted { ($0.chg[period] ?? -.infinity) > ($1.chg[period] ?? -.infinity) }, far = max(0.01, rows.compactMap { $0.chg[period].map(abs) }.max() ?? 1)
        Panel("Sectors", meta: "weighted by market cap", padded: false) {
            if rows.isEmpty { Text("The snapshot has no sectors.").qsText(14).foregroundStyle(QS.dim).padding(14) }
            ForEach(rows) { s in
                if s.id != rows.first?.id { Hairline() }
                Button { open(s.sector) } label: {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(s.sector).qsText(14, .medium).lineLimit(1).minimumScaleFactor(0.8)
                            Text("\(s.n) \(s.n == 1 ? "stock" : "stocks")").qsMono(11).foregroundStyle(QS.dim)
                        }
                        .frame(width: 150, alignment: .leading)
                        bar(s.chg[period], far)
                        ChangeBadge(value: s.chg[period])
                    }
                    .foregroundStyle(QS.bone)
                    .pad()
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(s.sector), \(s.n) stocks, \(ChangeBadge.text(s.chg[period]))")
                    .accessibilityHint("Shows the stocks")
                }
                .buttonStyle(RowStyle())
            }
        }
    }

    /// Nul er i midten. Gevinst går mod højre, tab mod venstre.
    private func bar(_ x: Double?, _ far: Double) -> some View {
        GeometryReader { g in
            let half = g.size.width / 2, w = half * CGFloat(abs(x ?? 0) / far)
            Rectangle().fill(QS.edge).frame(width: 1, height: g.size.height).position(x: half, y: g.size.height / 2)
            if let x, x != 0 { Rectangle().fill(x > 0 ? QS.gain : QS.loss).frame(width: max(1, w), height: 8).position(x: half + (x > 0 ? w / 2 : -w / 2), y: g.size.height / 2) }
        }
        .frame(height: 20)
        .accessibilityHidden(true)
    }
}

// MARK: Screener

struct StockFilter: Equatable {
    enum Preset: String, CaseIterable {
        case all = "All", uptrend = "Above 200D", overbought = "RSI 70+", oversold = "RSI 30−", high = "Near 52W high", volume = "Volume 1.5×"
        func fits(_ r: EqRow) -> Bool {
            switch self {
            case .all: true
            case .uptrend: (r.vsSma200 ?? -1) > 0
            case .overbought: (r.rsi14 ?? 0) >= 70
            case .oversold: (r.rsi14 ?? 100) <= 30
            case .high: (r.pos52 ?? 0) >= 95
            case .volume: (r.relVol ?? 0) >= 1.5
            }
        }
    }
    var sector: String?
    var preset = Preset.all
    var sort = EqSort.change
    var descending = true

    func rows(_ all: [EqRow], _ p: EqPeriod) -> [EqRow] { sort.sorted(all.filter { (sector == nil || $0.sector == sector) && preset.fits($0) }, p, descending: descending) }
}

private struct Screener: View {
    let rows: [EqRow]
    let period: EqPeriod
    @Binding var filter: StockFilter
    let open: (String) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Choice(name: "Filter", options: StockFilter.Preset.allCases.map { ($0, $0.rawValue) }, chosen: filter.preset) { filter.preset = $0 }
                menu(filter.sector ?? "All sectors") {
                    Picker("Sector", selection: $filter.sector) {
                        Text("All sectors").tag(String?.none)
                        ForEach(Set(rows.map(\.sector)).filter { !$0.isEmpty }.sorted(), id: \.self) { Text($0).tag(Optional($0)) }
                    }
                }
                menu("Sort: \(filter.sort.title)") { Picker("Sort by", selection: $filter.sort) { ForEach(EqSort.allCases) { Text($0.title).tag($0) } } }
                Button { filter.descending.toggle() } label: { Image(systemName: filter.descending ? "arrow.down" : "arrow.up") }
                    .buttonStyle(EdgeStyle())
                    .accessibilityLabel(filter.descending ? "Highest first" : "Lowest first")
            }
        }
        StockTable(title: "Screener", rows: filter.rows(rows, period), period: period, empty: "No stock fits these filters.", open: open)
    }

    private func menu(_ title: String, @ViewBuilder _ content: () -> some View) -> some View {
        Menu { content().pickerStyle(.inline).labelsHidden() } label: { Text(title) }
            .menuStyle(.button).buttonStyle(EdgeStyle()).menuIndicator(.hidden).fixedSize()
    }
}
