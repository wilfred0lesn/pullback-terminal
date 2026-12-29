// Krypto: SOL, dollarkursen, robotternes regler og udgifter, og en offentlig adresses historik. Kun læsning.
import SwiftUI

struct CryptoScreen: View {
    @Environment(AppModel.self) private var model
    @State private var span = 250

    var body: some View {
        let desk = model.desk
        LongSheet(Screen.crypto.title) { Page { _ in
            if !model.isOwner {
                Deck { Blank(title: "Owner only", text: "Crypto needs the owner's login.") }
            } else {
                Deck {
                    KPIStrip(strip(desk.sol.value, desk.rates.value))
                    Columns {
                        Feed(name: "The SOL price", remote: desk.sol, retry: reload) { s in sol(s) }
                        Feed(name: "The dollar rate", remote: desk.rates, retry: reload) { r in dollar(r) }
                    }
                    Columns(from: .wide) { WalletPanel(desk: desk); fees }
                    BotPanel(title: "Robots", meta: "spot, no leverage", bots: CryptoBot.calm)
                    BotPanel(title: "Turbo robots", meta: "leveraged, both ways", bots: CryptoBot.turbo)
                    Note("Paper trading only. The robots run in the web terminal's browser tab and keep their accounts there, so the app has no results to show.")
                }
            }
        } }
        .task { if model.isOwner { await desk.load(.crypto) } }
    }

    private func reload() { Task { await model.desk.load(.crypto, force: true) } }

    private func strip(_ s: SolPrices?, _ r: UsdRates?) -> [KPI] {
        let rate = r?.days.last, before = r.flatMap { $0.days.dropLast().last }
        let move = rate.flatMap { a in before.map { (a.rate / $0.rate - 1) * 100 } }
        return [
            KPI("SOL / USD", s?.last.map { "$\(Fmt.number($0.px))" } ?? Fmt.missing, s?.last.map { "At \(Fmt.clock($0.date))" }, tone: s?.last == nil ? .quiet : .plain),
            KPI("SOL 24 hours", QS.minus(ChangeBadge.text(s?.change)), s.flatMap { x in x.day.map(\.px).min().flatMap { lo in x.day.map(\.px).max().map { "\(Fmt.number(lo)) – \(Fmt.number($0))" } } }),
            KPI("SOL / DKK", s?.last.flatMap { p in rate.map { "\(Fmt.number(p.px * $0.rate)) kr." } } ?? Fmt.missing, "Price × dollar rate", tone: s?.last == nil || rate == nil ? .quiet : .plain),
            KPI("USD / DKK", Fmt.number(rate?.rate, digits: 4), rate.map { "\(QS.minus(ChangeBadge.text(move))), \(Fmt.day($0.day))" }, tone: rate == nil ? .quiet : .plain),
        ]
    }

    private func sol(_ s: SolPrices) -> some View {
        Panel("SOL / USD", meta: "5 min") {
            if s.day.count > 1 {
                Profile(label: "SOL over the last day", series: [.init(name: "SOL", points: s.day.map { .init(x: $0.t, y: $0.px) }, stroke: .main)], height: 210, scaleRight: true,
                        short: { Self.hour.string(from: Date(timeIntervalSince1970: $0)) }, long: { Fmt.stamp(Date(timeIntervalSince1970: $0)) }, idle: "Latest", show: { "$\(Fmt.number($0))" })
                Note("Source: \(s.source)").padding(.top, 8)
            } else { Text("No prices for the last day.").qsText(13).foregroundStyle(QS.dim) }
        }
    }
    /// Kun timen: teksten skal skifte én gang i timen, så hver time får sit mærke
    private static let hour: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_GB"); f.dateFormat = "HH':00'"; return f }()

    private func dollar(_ r: UsdRates) -> some View {
        Panel("USD / DKK") {
            Choice(name: "Range", options: [(63, "3M"), (250, "1Y"), (1250, "5Y"), (100_000, "All")], chosen: span) { span = $0 }
        } content: {
            let days = r.recent(span)
            if days.count > 1 {
                let at = days.map { DayNo.parse($0.day) ?? 0 }, axis = Profile.days(Double(at[0]), Double(at[at.count - 1]))
                Profile(label: "USD/DKK, \(days.count) bank days", series: [.init(name: "USD/DKK", points: days.indices.map { .init(x: Double($0), y: days[$0].rate) }, stroke: .main)], height: 210, scaleRight: true,
                        short: { axis(Double(at[Int($0)])) }, long: { DayNo.text(at[Int($0)]) }, idle: "Latest", show: { Fmt.number($0, digits: 4) }, axis: { v, d in Fmt.number(v, digits: max(2, d)) })
                Note("Source: \(r.source), one rate per bank day.").padding(.top, 8)
            } else { Text("No rates.").qsText(13).foregroundStyle(QS.dim) }
        }
    }

    private var fees: some View {
        Panel("Costs in the robots' sums", meta: "part of the trade") {
            FeeDrawing()
            Note("A trade must move more than the round trip to earn anything. The spread comes on top. Funding is not reported by the server, so it is not shown.").padding(.top, 8)
        }
    }
}

/// Købets og salgets udgift efter hinanden, og et mål over dem begge: så meget skal kursen flytte sig, før der er tjent noget
private struct FeeDrawing: View {
    @Environment(\.sheet) private var sheet
    private let tall: CGFloat = 52
    var body: some View {
        let far = CryptoFee.all.map(\.pct).max() ?? 0.1
        Canvas { c, s in
            let pen = Pen(c: c, sheet: sheet), x0: CGFloat = 92, x1 = s.width - (s.width < 480 ? 124 : 96)
            for (i, f) in CryptoFee.all.enumerated() {
                let y = tall * CGFloat(i), half = (x1 - x0) * CGFloat(f.pct / far) / 2, r = CGRect(x: x0, y: y + 27, width: half * 2, height: 12)
                pen.text(f.name, 0, y + 33, QS.text, size: sheet.data)
                pen.hatch(r, Pen.loss, gap: 4)
                pen.box(r, QS.dim); pen.v(x0 + half, r.minY, r.maxY, QS.dim)
                for x in [x0, x0 + half * 2] { pen.v(x, y + 8, y + 25, QS.edge) }
                let wide = half * 2 > 170
                if wide { pen.dimH(y + 14, x0, x0 + half * 2, "round trip \(Fmt.pct(f.pct * 2, digits: 3))") } else {
                    pen.h(y + 14, x0, x0 + half * 2, QS.text); pen.text("round trip \(Fmt.pct(f.pct * 2, digits: 3))", x0 + half * 2 + 8, y + 14, QS.bone, size: sheet.data, italic: true)
                }
                pen.text("\(Fmt.pct(f.pct, digits: 3)) a side", x0 + half * 2 + 8, y + 33, QS.text)
            }
        }
        .frame(height: tall * CGFloat(CryptoFee.all.count))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(CryptoFee.all.map { "\($0.name): \(Fmt.pct($0.pct, digits: 3)) per side, \(Fmt.pct($0.pct * 2, digits: 3)) for a round trip" }.joined(separator: ". "))
    }
}

/// Reglerne, ikke resultater: robotterne kører i browseren, og deres konti findes kun dér
private struct BotPanel: View {
    let title, meta: String
    let bots: [CryptoBot]
    @Environment(\.qsRoom) private var room
    @Environment(\.sheet) private var sheet

    var body: some View {
        Panel(title, meta: meta, padded: false) {
            Hairline()
            ForEach(bots) { b in
                if b.id != bots.first?.id { Hairline() }
                let layout = room == .narrow ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 14))
                layout {
                    HStack(spacing: 8) {
                        Text(b.name).foregroundStyle(QS.bone).fixedSize()
                        if room == .narrow { Text(b.tempo).foregroundStyle(QS.dim); Spacer(minLength: 0); proof(b) }
                    }
                    .frame(width: room == .narrow ? nil : 84, alignment: .leading)
                    if room != .narrow { Text(b.tempo).foregroundStyle(QS.dim).frame(width: 60, alignment: .leading) }
                    Text(b.rule).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
                    if room != .narrow { proof(b).frame(width: 240, alignment: .trailing) }
                }
                .qsText(13)
                .padding(.horizontal, sheet.pad).padding(.vertical, 5)
                .accessibilityElement(children: .combine)
            }
        }
    }
    /// Det, der gælder for hele panelet, står kun i toppen
    @ViewBuilder private func proof(_ b: CryptoBot) -> some View {
        if b.proof.lowercased() != meta {
            HStack(spacing: 6) { if weak(b) { Pip(tone: .warn) }; Text(b.proof).foregroundStyle(b.id == "trend" || weak(b) ? QS.bone : QS.text) }.fixedSize()
        }
    }
    private func weak(_ b: CryptoBot) -> Bool { ["spurt", "flash", "hour"].contains(b.id) }
}

private struct WalletPanel: View {
    let desk: Desk
    @State private var text = ""
    @State private var wrong: String?
    @FocusState private var typing: Bool
    @Environment(\.sheet) private var sheet
    @Environment(\.openURL) private var openURL

    var body: some View {
        Panel("Solana wallet", meta: desk.walletLoaded ? "\(desk.walletEntries.count) entries" : nil, padded: false) {
            VStack(alignment: .leading, spacing: 10) {
                if let a = desk.walletAddress {
                    HStack(spacing: 8) {
                        Text(a).qsText(13).foregroundStyle(QS.text).lineLimit(1).truncationMode(.middle)
                        Spacer(minLength: 0)
                        if !desk.walletLoaded { Button(desk.walletLoading ? "Loading" : "Load history") { load() }.buttonStyle(EdgeStyle()).disabled(desk.walletLoading) }
                        Button("Forget") { desk.forgetWallet() }.buttonStyle(EdgeStyle())
                    }
                    holdings
                    Note("View only. The app cannot trade or move anything, and the robots stay on paper money.")
                } else {
                    #if os(iOS)
                    Button("Connect Phantom") { wrong = nil; openURL(desk.connectPhantom()) }.buttonStyle(EdgeStyle())
                    #endif
                    HStack(spacing: 8) {
                        TextField("Public address", text: $text, prompt: Text("Public Solana address").foregroundStyle(QS.dim))
                            .focused($typing).qsField(typing).autocorrectionDisabled()
                            #if os(iOS)
                            .textInputAutocapitalization(.never)
                            #endif
                            .onSubmit(add)
                        Button("Show", action: add).buttonStyle(EdgeStyle()).disabled(text.isEmpty)
                    }
                    Note("Only the public address, never a seed phrase or a private key. It stays on this device and is sent to your own server.")
                }
                if let p = wrong ?? desk.walletProblem { Note(p, .warn) }
            }
            .padding(sheet.pad)
            ForEach(desk.walletEntries) { e in
                Hairline()
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(Fmt.stamp(e.date)).foregroundStyle(QS.dim).frame(width: 100, alignment: .leading)
                    Text(e.title).foregroundStyle(QS.bone).frame(width: 64, alignment: .leading)
                    VStack(alignment: .leading, spacing: 2) {
                        num(e.line.isEmpty ? Fmt.missing : e.line).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                        if let n = e.note { Note(ServerText.english(n), .warn) }
                    }
                    Spacer(minLength: 0)
                }
                .qsText(13).padding(.horizontal, sheet.pad).padding(.vertical, 5)
                .accessibilityElement(children: .combine)
            }
            if desk.walletLoaded, desk.walletEntries.isEmpty { Hairline(); Text("This address has no history.").qsText(13).foregroundStyle(QS.dim).padding(sheet.pad) }
            if desk.walletNext != nil {
                Hairline()
                Button(desk.walletLoading ? "Loading" : "Load more") { Task { await desk.loadWallet(more: true) } }.buttonStyle(EdgeStyle()).disabled(desk.walletLoading).padding(sheet.pad)
            }
        }
    }

    @ViewBuilder private var holdings: some View {
        if let b = desk.balance.value {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text("\(SolLeg(a: "SOL", q: b.sol).amount) SOL").qsText(22).foregroundStyle(QS.bone)
                    Spacer(minLength: 0)
                    if let p = desk.sol.value?.last { Text("$\(Fmt.number(b.sol * p.px))").qsText(16).foregroundStyle(QS.text) }
                }
                ForEach(b.tokens, id: \.a) { t in
                    HStack { Text(t.symbol).foregroundStyle(QS.text); Spacer(minLength: 0); Text(t.amount).foregroundStyle(QS.bone) }
                        .qsText(13).accessibilityElement(children: .combine)
                }
            }
        } else if desk.balance.loading { Text("Loading the balance").qsText(13).foregroundStyle(QS.dim) }
        if let p = desk.balance.problem { Note("Balance: \(p)", .warn) }
    }

    private func add() {
        wrong = desk.setWallet(text)
        // Også en afvist tekst fjernes: den kan være en nøgle
        text = ""
        if wrong == nil { load(); Task { await desk.loadBalance() } }
    }
    private func load() { Task { await desk.loadWallet() } }
}
