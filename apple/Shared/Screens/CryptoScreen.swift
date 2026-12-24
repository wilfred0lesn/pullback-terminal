// Krypto: SOL, dollarkursen, robotternes regler og udgifter, og en offentlig adresses historik. Kun læsning.
import SwiftUI

struct CryptoScreen: View {
    @Environment(AppModel.self) private var model
    @State private var span = 250

    var body: some View {
        let desk = model.desk
        Page { _ in
            if !model.isOwner {
                Deck { Blank(title: "Owner only", text: "Crypto needs the owner's login.") }
            } else {
                Deck {
                    KPIStrip(strip(desk.sol.value, desk.rates.value))
                    WalletPanel(desk: desk)
                    Columns {
                        Feed(name: "The SOL price", remote: desk.sol, retry: reload) { s in sol(s) }
                        Feed(name: "The dollar rate", remote: desk.rates, retry: reload) { r in dollar(r) }
                    }
                    BotPanel(title: "Robots", meta: "spot, no leverage", bots: CryptoBot.calm)
                    BotPanel(title: "Turbo robots", meta: "leveraged, both ways", bots: CryptoBot.turbo)
                    Note("Paper trading only. The robots run in the web terminal's browser tab and keep their accounts there, so the app has no results to show.")
                    fees
                }
            }
        }
        .task { if model.isOwner { await desk.load(.crypto) } }
        .qsScreen(Screen.crypto.title)
    }

    private func reload() { Task { await model.desk.load(.crypto, force: true) } }

    private func strip(_ s: SolPrices?, _ r: UsdRates?) -> [KPI] {
        let rate = r?.days.last, before = r.flatMap { $0.days.dropLast().last }
        let move = rate.flatMap { a in before.map { (a.rate / $0.rate - 1) * 100 } }
        return [
            KPI("SOL / USD", s?.last.map { "$\(Fmt.number($0.px))" } ?? Fmt.missing, s?.last.map { "At \(Fmt.clock($0.date))" }, tone: s?.last == nil ? .quiet : .plain),
            KPI("SOL 24 hours", ChangeBadge.text(s?.change), s.flatMap { x in x.day.map(\.px).min().flatMap { lo in x.day.map(\.px).max().map { "\(Fmt.number(lo)) – \(Fmt.number($0))" } } }, tone: .sign(s?.change)),
            KPI("SOL / DKK", s?.last.flatMap { p in rate.map { "\(Fmt.number(p.px * $0.rate)) kr." } } ?? Fmt.missing, "Price × dollar rate", tone: s?.last == nil || rate == nil ? .quiet : .plain),
            KPI("USD / DKK", Fmt.number(rate?.rate, digits: 4), rate.map { "\(ChangeBadge.text(move)), \(Fmt.day($0.day))" }, tone: rate == nil ? .quiet : .plain),
        ]
    }

    private func sol(_ s: SolPrices) -> some View {
        Panel("SOL / USD", meta: "5 min") {
            if s.day.count > 1 {
                TimeChart(name: "SOL", points: s.day.map { .init(date: $0.date, value: $0.px) }, dates: Fmt.axisClock, time: { Fmt.stamp($0) }, show: { "$\(Fmt.number($0))" }, axis: { "$\(Fmt.number($0, digits: $0 == $0.rounded() ? 0 : 1))" })
                Note("Source: \(s.source)").padding(.top, 10)
            } else { Text("No prices for the last day.").qsText(14).foregroundStyle(QS.dim) }
        }
    }

    private func dollar(_ r: UsdRates) -> some View {
        Panel("USD / DKK") {
            Choice(name: "Range", options: [(63, "3M"), (250, "1Y"), (1250, "5Y"), (100_000, "All")], chosen: span) { span = $0 }
        } content: {
            let days = r.recent(span)
            if days.count > 1 {
                TimeChart(name: "USD/DKK", points: days.map { .init(date: Fmt.axisDate($0.day), value: $0.rate) }, color: QS.series[1], time: { $0.formatted(Fmt.axisDay) + " \(Calendar(identifier: .iso8601).component(.year, from: $0))" }, show: { Fmt.number($0, digits: 4) }, axis: { Fmt.number($0, digits: 2) })
                Note("Source: \(r.source), one rate per bank day.").padding(.top, 10)
            } else { Text("No rates.").qsText(14).foregroundStyle(QS.dim) }
        }
    }

    private var fees: some View {
        Panel("Costs in the robots' sums", meta: "per side / round trip") {
            VStack(spacing: 10) {
                ForEach(CryptoFee.all) { f in
                    HStack(spacing: 12) {
                        Text(f.name).qsText(13).foregroundStyle(QS.dim).frame(width: 84, alignment: .leading)
                        Meter(share: f.pct / 0.1, color: QS.series[2])
                        Text(Fmt.pct(f.pct, digits: 3)).qsMono(12, .semibold).frame(width: 62, alignment: .trailing)
                        Text(Fmt.pct(f.pct * 2, digits: 3)).qsMono(12).foregroundStyle(QS.dim).frame(width: 62, alignment: .trailing)
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(f.name): \(Fmt.pct(f.pct, digits: 3)) per side, \(Fmt.pct(f.pct * 2, digits: 3)) for a round trip")
                }
            }
            Note("A trade must move more than the round trip to earn anything. The spread comes on top. Funding is not reported by the server, so it is not shown.").padding(.top, 14)
        }
    }
}

/// Reglerne, ikke resultater: robotterne kører i browseren, og deres konti findes kun dér
private struct BotPanel: View {
    let title, meta: String
    let bots: [CryptoBot]
    @Environment(\.qsRoom) private var room

    var body: some View {
        Panel(title, meta: meta, padded: false) {
            ForEach(bots) { b in
                if b.id != bots.first?.id { Hairline() }
                let layout = room == .narrow ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 14))
                layout {
                    HStack(spacing: 8) {
                        Text(b.name).qsMono(13, .bold).fixedSize()
                        if room == .narrow { Tag(b.tempo); Spacer(minLength: 0); proof(b) }
                    }
                    .frame(width: room == .narrow ? nil : 100, alignment: .leading)
                    if room != .narrow { Text(b.tempo).qsMono(11).foregroundStyle(QS.dim).frame(width: 60, alignment: .leading) }
                    Text(b.rule).qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
                    if room != .narrow { proof(b) }
                }
                .padding(.horizontal, 14).padding(.vertical, 10)
                .accessibilityElement(children: .combine)
            }
        }
    }
    /// Det, der gælder for hele panelet, står kun i toppen
    @ViewBuilder private func proof(_ b: CryptoBot) -> some View { if b.proof.lowercased() != meta { Tag(b.proof, tone(b)) } }
    private func tone(_ b: CryptoBot) -> Tone { b.id == "trend" ? .up : ["spurt", "flash", "hour"].contains(b.id) ? .warn : .quiet }
}

private struct WalletPanel: View {
    let desk: Desk
    @State private var text = ""
    @State private var wrong: String?
    @Environment(\.openURL) private var openURL

    var body: some View {
        Panel("Solana wallet", meta: desk.walletLoaded ? "\(desk.walletEntries.count) entries" : nil, padded: false) {
            VStack(alignment: .leading, spacing: 10) {
                if let a = desk.walletAddress {
                    HStack(spacing: 8) {
                        Text(a).qsMono(12).foregroundStyle(QS.dim).lineLimit(1).truncationMode(.middle)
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
                            .textFieldStyle(.plain).qsMono(13).autocorrectionDisabled()
                            #if os(iOS)
                            .textInputAutocapitalization(.never)
                            #endif
                            .padding(.horizontal, 11).frame(minHeight: 34)
                            .background(QS.base, in: .rect(cornerRadius: QS.corner))
                            .overlay { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(QS.rule).allowsHitTesting(false) }
                            .onSubmit(add)
                        Button("Show", action: add).buttonStyle(EdgeStyle()).disabled(text.isEmpty)
                    }
                    Note("Only the public address, never a seed phrase or a private key. It stays on this device and is sent to your own server.")
                }
                if let p = wrong ?? desk.walletProblem { Note(p, .warn) }
            }
            .padding(14)
            ForEach(desk.walletEntries) { e in
                Hairline()
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(Fmt.stamp(e.date)).qsMono(11).foregroundStyle(QS.dim).frame(width: 92, alignment: .leading)
                    Text(e.title).qsText(13, .semibold).frame(width: 64, alignment: .leading)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(e.line.isEmpty ? Fmt.missing : e.line).qsMono(12).fixedSize(horizontal: false, vertical: true)
                        if let n = e.note { Note(ServerText.english(n), .warn) }
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 14).padding(.vertical, 9)
                .accessibilityElement(children: .combine)
            }
            if desk.walletLoaded, desk.walletEntries.isEmpty { Hairline(); Text("This address has no history.").qsText(13).foregroundStyle(QS.dim).padding(14) }
            if desk.walletNext != nil {
                Hairline()
                Button(desk.walletLoading ? "Loading" : "Load more") { Task { await desk.loadWallet(more: true) } }.buttonStyle(EdgeStyle()).disabled(desk.walletLoading).padding(14)
            }
        }
    }

    @ViewBuilder private var holdings: some View {
        if let b = desk.balance.value {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text("\(SolLeg(a: "SOL", q: b.sol).amount) SOL").qsMono(20, .bold)
                    Spacer(minLength: 0)
                    if let p = desk.sol.value?.last { Text("$\(Fmt.number(b.sol * p.px))").qsMono(13).foregroundStyle(QS.dim) }
                }
                ForEach(b.tokens, id: \.a) { t in
                    HStack { Text(t.symbol).qsText(13).foregroundStyle(QS.dim); Spacer(minLength: 0); Text(t.amount).qsMono(12) }
                        .accessibilityElement(children: .combine)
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
