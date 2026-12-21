// Overblik: hvad du skal gøre nu, hvor lang tid der er til close, åbne positioner og kontoens målere.
import SwiftUI

struct OverviewScreen: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Page {
            if let d = model.dashboard {
                Top(session: d.session)
                if d.accounts.value == nil {
                    MessageTile(title: "Account", text: d.accounts.text ?? "", isError: d.accounts.isError)
                } else if let a = model.selectedAccount {
                    PositionsBoard(account: a)
                    AccountName(account: a)
                    AccountGauges(account: a)
                    AccountNotes(account: a)
                } else {
                    MessageTile(title: "Account", text: "There are no accounts yet.")
                }
            } else {
                NoData(loading: model.loading, notice: model.notice) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.overview.title)
    }
}

private struct Top: View {
    @Environment(\.qsSpace) private var space
    let session: Section<SessionInfo>
    var body: some View {
        if space == .narrow {
            NowTile()
            CloseTile(session: session)
        } else {
            TileRow {
                NowTile().tileWeight(space == .wide ? 1.7 : 1.2)
                CloseTile(session: session)
            }
        }
    }
}

/// Tid til close: sand der fylder dagen op. Under rollover tælles der til det igen er fint at handle.
struct CloseTile: View {
    @Environment(\.qsSpace) private var space
    let session: Section<SessionInfo>

    var body: some View {
        if let s = session.value {
            // Sekunderne tikker i Countdown. Resten ses efter hvert tiende sekund, talt fra slutningen, så skiftet rammer præcist.
            TimelineView(.periodic(from: Self.end(s).addingTimeInterval(-864_000), by: 10)) { t in tile(s, t.date) }
        } else {
            MessageTile(title: "Next close", text: session.text ?? "", isError: session.isError)
        }
    }

    private func tile(_ s: SessionInfo, _ now: Date) -> some View {
        let ink = QS.ink, small = space == .narrow, rolling = s.activeRollover != nil
        let end = Self.end(s)
        let left = end.timeIntervalSince(now), whole: TimeInterval = rolling ? 3600 : 86_400
        let gone = left > 0 && left <= whole && s.marketOpen ? whole - left : 0
        let urgent = s.phase == "pre_close" || s.phase == "rollover"
        let advice = s.adviceDk.map(ServerText.english) ?? "Do not trade from \(Fmt.clock(s.rolloverWindow.start.date)) to \(Fmt.clock(s.rolloverWindow.end.date)). Spreads are wide."
        let title = "\(rolling ? "Rollover ends" : "Next close") at \(Fmt.clock(end))"
        return GaugeTile(gauge: Gauge(kind: .day, value: gone, range: 0...whole, state: urgent ? .alert : .normal), clear: 0, fills: !small) {
            let layout = small ? AnyLayout(HStackLayout(alignment: .center, spacing: 14)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            layout {
                if left <= 0 {
                    Note(symbol: "hourglass", text: "The day has closed. Waiting for new numbers.", color: ink).textureProtected(ink)
                } else {
                    Countdown(end: end, size: small ? 26 : space == .wide ? 54 : 38).textureProtected(ink)
                }
                if !small { Spacer(minLength: 12) }
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).qsNum(small ? 14 : 20, .semibold).textureProtected(ink)
                    Text(Self.phase(s.phase)).qsText(small ? 13 : 14).textureProtected(ink)
                }
            }
            if !small || urgent {
                // Smal spalte, så teksten holder sig fra teksturens kant på brede fliser
                Text(advice).qsNum(small ? 13 : 14).fixedSize(horizontal: false, vertical: true).frame(maxWidth: small ? nil : 270, alignment: .leading).textureProtected(ink).padding(.top, small ? 12 : 8)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(title), in \(Fmt.countdown(left)). \(Self.phase(s.phase)). \(advice)")
    }

    private static func end(_ s: SessionInfo) -> Date { s.activeRollover?.end.date ?? s.nextClose.date }

    static func phase(_ p: String) -> String {
        switch p {
        case "open": "Market open"
        case "pre_close": "Last hour before the close"
        case "rollover": "Rollover"
        case "weekend": "Market closed"
        default: "Market hours unknown"
        }
    }
}

/// Hvad serveren har tjekket, hvornår, og hvornår den tjekker igen
struct CheckLines: View {
    @EnvironmentObject private var model: AppModel
    /// Sande udsagn med flueben, fx "No positions to close"
    var done: [String] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            ForEach(done, id: \.self) { Note(symbol: "checkmark", text: $0, color: QS.ink) }
            if let f = model.dashboard?.freshness.value {
                Note(symbol: "calendar", text: "Based on \(Self.close(f.lastClosed))." + (f.lastRefreshOk.map { " Checked \(Self.when($0.date))." } ?? ""))
                if let n = f.nextCron { Note(symbol: "arrow.clockwise", text: "Next check \(Self.when(Date(timeIntervalSince1970: n.ms / 1000))).") }
            }
        }
    }

    /// Klokkeslæt alene, når det er i dag
    private static func when(_ d: Date) -> String { Fmt.isoDay(d) == Fmt.isoDay(Date()) ? Fmt.clock(d) : Fmt.stamp(d) }

    /// "Friday's close"; ældre end en uge skrives datoen, så ugedagen ikke kan misforstås
    private static func close(_ iso: String) -> String {
        let recent = (0...6).contains { Fmt.isoDay(Date(timeIntervalSinceNow: -86_400 * Double($0))) == iso }
        let days = ["Mon": "Monday", "Tue": "Tuesday", "Wed": "Wednesday", "Thu": "Thursday", "Fri": "Friday", "Sat": "Saturday", "Sun": "Sunday"]
        return recent ? days[String(Fmt.day(iso).prefix(3))].map { "\($0)'s close" } ?? "the close of \(Fmt.day(iso))" : "the close of \(Fmt.day(iso))"
    }
}

/// Den dominerende flise: svaret på "hvad skal jeg gøre nu"
private struct NowTile: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.openScreen) private var open
    @Environment(\.qsSpace) private var space
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        TimelineView(.periodic(from: .now, by: 15)) { t in
            let items = Todo.items(model, now: t.date)
            let first = items.first.flatMap { $0.kind == .skip ? nil : $0 }
            let rest = first == nil ? items : Array(items.dropFirst())
            Tile(tint: first?.color, padding: space == .narrow ? 18 : 26) {
                VStack(alignment: .leading, spacing: space == .narrow ? 16 : 22) {
                    if let first { lead(first) } else { calm(items, t.date) }
                    if !rest.isEmpty {
                        VStack(alignment: .leading, spacing: 12) { ForEach(rest) { row($0).transition(still ? .identity : .opacity) } }
                    }
                }
            }
            .animation(still ? nil : .smooth(duration: 0.4), value: items)
        }
        .accessibilitySortPriority(1)
    }

    private func calm(_ items: [TodoItem], _ now: Date) -> some View {
        VStack(alignment: .leading, spacing: space == .narrow ? 12 : 20) {
            Text("Nothing to do").qsHero().foregroundStyle(QS.ink).accessibilityAddTraits(.isHeader)
            CheckLines(done: (items.isEmpty ? ["No new signals"] : []) + ["No positions to close"] + (mt5Ready(now) ? ["MT5 is ready to trade"] : []))
        }
    }

    /// Kun når alt er aflæst og i orden
    private func mt5Ready(_ now: Date) -> Bool {
        guard model.isOwner, model.mt5CheckedAt != nil, let w = model.mt5 else { return false }
        return mt5Problem(w, now: now) == nil && w.algo == true && w.ea == true
    }

    private func lead(_ i: TodoItem) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(i.title).qsHero().foregroundStyle(i.color).accessibilityAddTraits(.isHeader)
            Text(i.detail).qsNum(space == .narrow ? 15 : 17).foregroundStyle(QS.ink).fixedSize(horizontal: false, vertical: true)
            if let s = i.signal {
                PriceLadder(side: s.side, digits: s.digits, stop: s.stop, entry: s.entryRef, exit: s.tpZone).frame(maxWidth: 620).padding(.top, 8)
            }
            if let open, let s = i.screen {
                Button(s == .signals ? "See the signal" : "See the position") { open(s) }.buttonStyle(PrimaryButton()).padding(.top, 6)
            }
        }
    }

    /// På iPhone står detaljen allerede på tavlen lige under eller på Signaler. Fejl og MT5 forklares altid her.
    private func row(_ i: TodoItem) -> some View {
        let short = space == .narrow && i.kind != .mt5 && i.kind != .unknown
        return HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: i.symbol).qsText(16, .semibold).foregroundStyle(i.color).frame(width: 20).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(i.title).qsText(16, .semibold).foregroundStyle(QS.ink)
                if !short { Text(i.detail).qsNum(14).foregroundStyle(QS.text) }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}
