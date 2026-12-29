// Aktier: markedets bredde, favoritter, bevægelser, sektorer og en screener. Beskrivende tal, ikke signaler.
import SwiftUI

/// Den aktie, der er åbnet
struct StockPick: Hashable, Identifiable { let sym: String; var id: String { sym } }

struct StocksScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.framed) private var framed
    @State private var mode = Mode.watchlist
    @State private var period = EqPeriod.d1
    @State private var query = ""
    @State private var filter = StockFilter()
    @State private var pick = DemoData.stock.map(StockPick.init)
    @FocusState private var searching: Bool

    enum Mode: String, CaseIterable { case watchlist = "Watchlist", movers = "Movers", sectors = "Sectors", screener = "Screener" }

    var body: some View {
        LongSheet(Screen.stocks.title) { controls } content: {
            Page { size in
                Deck {
                    Feed(name: "Stock prices", remote: model.desk.snapshot, retry: reload) { s in
                        if let s { content(s) } else {
                            Blank(title: "No snapshot yet", text: "The server has not built its first stock snapshot. It is made after the US market closes.")
                        }
                    }
                }
            }
        }
        #if os(iOS)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Symbol or company")
        .textInputAutocapitalization(.characters)
        #endif
        .autocorrectionDisabled()
        .task { await model.desk.load(.stocks) }
        .navigationDestination(item: $pick) { StockDetail(sym: $0.sym) }
    }

    private func reload() { Task { await model.desk.load(.stocks, force: true) } }
    private func open(_ sym: String) { pick = StockPick(sym: sym) }

    @ViewBuilder private var controls: some View {
        let modes = Choice(name: "View", options: Mode.allCases.map { ($0, $0.rawValue) }, chosen: mode) { mode = $0; query = "" }
        let periods = Choice(name: "Period", options: EqPeriod.allCases.map { ($0, $0.title) }, chosen: period) { period = $0 }
        if framed {
            HStack(spacing: 16) {
                modes
                periods
                TextField("Search stocks", text: $query, prompt: Text("Symbol or company").foregroundStyle(QS.dim))
                    .focused($searching).qsField(searching, height: 28).frame(width: 170)
                    .onExitCommandOnMac { query = ""; searching = false }
                    .background { Button("Search stocks") { searching = true }.keyboardShortcut("f", modifiers: .command).opacity(0).accessibilityHidden(true) }
            }
        } else {
            VStack(alignment: .leading, spacing: 2) { ScrollView(.horizontal, showsIndicators: false) { modes }; ScrollView(.horizontal, showsIndicators: false) { periods } }
        }
    }

    @ViewBuilder private func content(_ s: EqSnapshot) -> some View {
        Breadth(b: EqBreadth(s.rows, period), period: period)
        if !query.trimmingCharacters(in: .whitespaces).isEmpty {
            StockTable(title: "Search", rows: search(s.rows), period: period, empty: "No stock matches “\(query)”.", open: open)
        } else {
            switch mode {
            case .watchlist: watchlist(s)
            case .movers: movers(s)
            case .sectors: SectorPanel(sectors: s.sectors, period: period) { filter = StockFilter(sector: $0); mode = .screener }
            case .screener: Screener(rows: s.rows, period: period, filter: $filter, open: open)
            }
        }
        Note("Prices from the close of \(Fmt.day(s.lastClosed)). Source: \(s.source)." + (s.missing.isEmpty ? "" : " Missing now: \(s.missing.prefix(8).joined(separator: ", "))\(s.missing.count > 8 ? " and \(s.missing.count - 8) more" : "").") + " Descriptions of the market, not signals.")
    }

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
            StockTable(title: "Gainers", rows: Array(up.prefix(12)), period: period, slim: true, empty: "No stock is up over this period.", open: open)
            StockTable(title: "Losers", rows: Array(down.prefix(12)), period: period, slim: true, empty: "No stock is down over this period.", open: open)
        }
        StockTable(title: "Unusual volume", meta: "last day against 20-day average", rows: Array(EqSort.volume.sorted(s.rows, period).filter { ($0.relVol ?? 0) >= 1.5 }.prefix(8)), period: period, empty: "No stock traded more than 1.5 times its normal volume.", open: open)
    }
}

private extension View {
    @ViewBuilder func onExitCommandOnMac(_ go: @escaping () -> Void) -> some View {
        #if os(macOS)
        onExitCommand(perform: go)
        #else
        self
        #endif
    }
}

// MARK: Bredden

/// Hvor mange aktier der trækker op og ned: andelen over 200-dages snittet med ordets grænser, og stigninger mod fald
private struct Breadth: View {
    let b: EqBreadth
    let period: EqPeriod
    @Environment(\.qsRoom) private var room
    @Environment(\.sheet) private var sheet

    var body: some View {
        let row = room == .narrow ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14)) : AnyLayout(HStackLayout(alignment: .top, spacing: 28))
        row {
            part("Market", Self.regime(b.shareAbove200), b.with200 > 0 ? "\(Fmt.share(b.shareAbove200)) above their 200-day average" : "No averages yet") { pen, w in
                pen.h(6, 0, w, QS.edge)
                for x in [0.4, 0.6] { pen.v(w * x, 1, 11, QS.dim) }
                if let s = b.shareAbove200 { pen.box(CGRect(x: 0, y: 3, width: max(1, w * s), height: 6), nil, fill: QS.dim); pen.v(w * s, 0, 12, QS.bone, 3) }
                pen.text("weak", w * 0.2, 22, QS.dim, .middle); pen.text("mixed", w * 0.5, 22, QS.dim, .middle); pen.text("broad", w * 0.8, 22, QS.dim, .middle)
            }
            part("Up and down, \(period.title)", "\(b.up) up", "\(b.down) down" + (b.flat > 0 ? ", \(b.flat) unchanged" : "")) { pen, w in
                let n = Double(max(1, b.up + b.down + b.flat)), a = w * Double(b.up) / n, c = w * Double(b.flat) / n
                pen.box(CGRect(x: 0, y: 2, width: a, height: 9), nil, fill: QS.dim)
                pen.box(CGRect(x: a, y: 2.5, width: max(0, w - a), height: 8), QS.dim)
                if c > 0 { pen.v(a + c, 2, 11, QS.dim) }
                pen.v(w / 2, 0, 14, QS.bone)
                pen.text("half", w / 2, 22, QS.dim, .middle)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text("Median move, \(period.title)").qsLabel().foregroundStyle(QS.text)
                num(ChangeBadge.text(b.median)).qsText(22).foregroundStyle(QS.bone)
                Text("Half of the stocks did better").qsLabel().foregroundStyle(QS.dim)
            }
            .frame(width: 180, alignment: .leading)
        }
        .padding(sheet.pad)
        .surface()
    }

    private func part(_ name: String, _ value: String, _ detail: String, _ draw: @escaping (Pen, CGFloat) -> Void) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).qsLabel().foregroundStyle(QS.text)
            HStack(alignment: .firstTextBaseline, spacing: 10) { Text(value).qsText(22).foregroundStyle(QS.bone); Text(detail).qsLabel().foregroundStyle(QS.text) }.lineLimit(1)
            Canvas { c, s in draw(Pen(c: c, sheet: sheet), s.width) }.frame(height: 30).padding(.top, 5).accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    /// Kun et ord for, hvor stor en del af aktierne der ligger over deres 200-dages snit. Andelen står altid ved siden af.
    static func regime(_ share: Double?) -> String { share.map { $0 >= 0.6 ? "Broad" : $0 > 0.4 ? "Mixed" : "Weak" } ?? Fmt.missing }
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
    @Environment(\.sheet) private var sheet
    /// Listen tegnes ikke doven, så den vokser i trin
    @State private var most = 60

    private enum Part { case sym, name, spark, price, change, volume, rsi, trend, range, cap }
    private var parts: [(Part, PartsColumn)] {
        let wide = room == .wide && !slim, mid = room != .narrow && !slim
        var p: [(Part, PartsColumn)] = [(.sym, PartsColumn("Symbol", 62, right: false)), (.name, PartsColumn("Company", right: false))]
        if mid { p.append((.spark, PartsColumn("30 days", 80, right: false))) }
        p.append((.price, PartsColumn("Price", 76)))
        p.append((.change, PartsColumn(period.title, 72)))
        if mid { p.append((.volume, PartsColumn("Volume", 54))); p.append((.rsi, PartsColumn("RSI", 34))) }
        if wide { p.append((.trend, PartsColumn("200 days", 66))); p.append((.range, PartsColumn("52 weeks", 92))); p.append((.cap, PartsColumn("Market cap", 72))) }
        return p
    }

    var body: some View {
        let parts = parts
        Panel(title, meta: meta ?? "\(rows.count + extra.count)", padded: false) {
            if rows.isEmpty, extra.isEmpty { Text(empty).qsText(13).foregroundStyle(QS.dim).padding(sheet.pad) }
            if !rows.isEmpty { PartsTable(columns: parts.map(\.1), rows: Array(rows.prefix(most)), spoken: spoken, pick: { open($0.sym) }) { r, i in cell(r, parts[i].0) } }
            ForEach(extra, id: \.self) { sym in
                PartsRow(pick: { open(sym) }) {
                    HStack(spacing: 8) {
                        Text(sym).foregroundStyle(QS.bone).frame(width: 62, alignment: .leading)
                        Text(sym == Desk.benchmark ? "S&P 500 fund, the benchmark" : "No price in the snapshot").foregroundStyle(QS.text)
                        Spacer(minLength: 0)
                        Text("Analysis only").foregroundStyle(QS.dim)
                    }
                    .qsText(13).lineLimit(1).padding(.horizontal, sheet.pad).frame(height: sheet.row - 1)
                }
                Hairline()
            }
            if rows.count > most { Button("Show \(min(100, rows.count - most)) more of \(rows.count)") { most += 100 }.buttonStyle(EdgeStyle()).padding(sheet.pad) }
        }
    }

    @ViewBuilder private func cell(_ r: EqRow, _ p: Part) -> some View {
        switch p {
        case .sym: Text(r.sym).foregroundStyle(QS.bone)
        case .name: Text("\(Text(r.name).foregroundStyle(QS.text))\(Text(r.tags.isEmpty || slim ? "" : "  \(r.tags.joined(separator: ", "))").foregroundStyle(QS.dim))")
        case .spark: Spark(values: r.spark, color: QS.dim).frame(height: 14)
        case .price: Text(Fmt.number(r.px)).foregroundStyle(QS.bone)
        case .change: ChangeBadge(value: r.chg[period], width: nil)
        case .volume: Text(r.relVol.map { Fmt.number($0, digits: 1) + "×" } ?? Fmt.missing).foregroundStyle((r.relVol ?? 0) >= 1.5 ? QS.bone : QS.text)
        case .rsi: Text(Fmt.number(r.rsi14, digits: 0)).foregroundStyle(QS.text)
        case .trend: num(ChangeBadge.text(r.vsSma200, 1)).foregroundStyle(QS.text)
        case .range: RangeBar(at: r.pos52)
        case .cap: Text(StockDetail.big(r.mcapUsd)).foregroundStyle(QS.text)
        }
    }
    private func spoken(_ r: EqRow) -> String { "\(r.name), \(Fmt.number(r.px)), \(ChangeBadge.text(r.chg[period])) over \(period.title)" + (r.tags.isEmpty ? "" : ", \(r.tags.joined(separator: ", "))") }
}

/// En række, der kan trykkes på: lysere under musen
struct RowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { Hovering { over in configuration.label.background(configuration.isPressed ? QS.raised : over ? QS.base : .clear).contentShape(.rect) } }
}

/// Kursens plads mellem årets laveste og højeste
struct RangeBar: View {
    let at: Double?
    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c), y = s.height / 2, x = 1.5 + (s.width - 3) * max(0, min(1, (at ?? 0) / 100))
            pen.h(y, 0, s.width, QS.edge)
            for e in [0.5, s.width - 0.5] { pen.v(e, y - 3, y + 3, QS.edge) }
            if at != nil { pen.v(x, y - 5, y + 5, QS.bone, 3) }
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
    @Environment(\.sheet) private var sheet

    var body: some View {
        let rows = sectors.sorted { ($0.chg[period] ?? -.infinity) > ($1.chg[period] ?? -.infinity) }, far = max(0.01, rows.compactMap { $0.chg[period].map(abs) }.max() ?? 1)
        Panel("Sectors", meta: "weighted by market cap", padded: false) {
            if rows.isEmpty { Text("The snapshot has no sectors.").qsText(13).foregroundStyle(QS.dim).padding(sheet.pad) } else {
                PartsTable(columns: [PartsColumn("Sector", 170, right: false), PartsColumn("Stocks", 50), PartsColumn("", right: false), PartsColumn(period.title, 72)], rows: rows,
                           spoken: { "\($0.sector), \($0.n) stocks, \(ChangeBadge.text($0.chg[period])). Shows the stocks" }, pick: { open($0.sector) }) { s, i in
                    switch i {
                    case 0: Text(s.sector).foregroundStyle(QS.bone)
                    case 1: Text("\(s.n)").foregroundStyle(QS.text)
                    case 2: SignBar(value: s.chg[period], far: far, lost: false).frame(maxWidth: .infinity).frame(height: 18)
                    default: ChangeBadge(value: s.chg[period], width: nil)
                    }
                }
            }
        }
    }
}

// MARK: Screener

struct StockFilter: Hashable {
    enum Preset: String, CaseIterable {
        case all = "All", uptrend = "Above 200 days", overbought = "RSI 70+", oversold = "RSI 30−", high = "Near 52-week high", volume = "Volume 1.5×"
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
                Button { filter.descending.toggle() } label: { HStack(spacing: 7) { Triangle(up: !filter.descending).frame(width: 8, height: 6); Text(filter.descending ? "Highest first" : "Lowest first") } }
                    .buttonStyle(EdgeStyle())
            }
        }
        StockTable(title: "Screener", rows: filter.rows(rows, period), period: period, empty: "No stock fits these filters.", open: open).id(filter)
    }

    private func menu(_ title: String, @ViewBuilder _ content: () -> some View) -> some View {
        Menu { content().pickerStyle(.inline).labelsHidden() } label: { Text(title) }
            .menuStyle(.button).buttonStyle(EdgeStyle()).menuIndicator(.hidden).fixedSize()
    }
}
