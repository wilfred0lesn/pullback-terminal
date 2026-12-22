// Linjen øverst på hver skærm: konto til venstre, MT5 og tidspunkt til højre. Kun tekst.
// Orange betyder, at noget kræver dig. Så står der også en hel sætning under linjen.
import SwiftUI

struct PhoneStatus: Equatable {
    /// "MT5 ready". Tom for en inviteret bruger, som ikke kan se MT5.
    var word = ""
    var wordAlarm = false
    /// Hvornår tallene sidst blev hentet
    var time = ""
    var timeAlarm = false
    /// Hvad der er galt, og hvad det betyder. nil = alt er friskt.
    var sentence: String?
    /// Sidste hentning gik galt. Det ved dommen ikke noget om, så det skal altid stå her.
    var failed = false
    /// Intet er hentet endnu. Så siger skærmen selv hvorfor.
    var empty = false

    /// Samme grænse for gamle tal som dommen (Todo.staleSeconds), så de to aldrig siger hver sit
    @MainActor static func read(_ model: AppModel, now: Date) -> PhoneStatus {
        var s = PhoneStatus()
        func old(_ d: Date) -> Bool { now.timeIntervalSince(d) > Todo.staleSeconds }

        var mt5: Mt5Problem?
        if model.isOwner {
            if let at = model.mt5CheckedAt, !old(at) {
                mt5 = mt5Problem(model.mt5, now: now)
                if mt5 != nil {
                    // I weekenden er det normalt, at Mac'en sover. Så er det ikke noget, der kræver dig.
                    s.wordAlarm = isTradingDay(now)
                    s.word = s.wordAlarm ? "MT5 not trading" : "MT5 off"
                } else {
                    s.word = model.mt5?.algo == nil || model.mt5?.ea == nil ? "MT5 unknown" : "MT5 ready"
                }
            } else {
                s.word = "MT5 unknown"
            }
        }

        s.failed = model.notice != nil
        guard let at = model.lastUpdated else {
            s.empty = true
            s.time = model.loading ? "Loading" : "No data"
            s.sentence = model.notice
            s.timeAlarm = model.notice != nil
            return s
        }
        s.time = Fmt.clock(at)
        if old(at) {
            s.timeAlarm = true
            s.sentence = model.notice ?? "These numbers are from \(Fmt.stamp(at)). Refresh before you trade."
        } else if let n = model.notice {
            s.timeAlarm = true
            s.sentence = n
        } else if s.wordAlarm, let mt5 {
            s.sentence = "\(mt5.short). \(mt5.fix)"
        }
        return s
    }
}

struct HeaderLine: View {
    let status: PhoneStatus
    /// Skærmens dom siger det allerede. Den samme sætning skal ikke stå to gange.
    let judged: Bool
    /// Falsk, når StatusStrip allerede viser alderen
    var showsTime = true
    @Binding var showStatus: Bool
    /// Tandhjulet, når systemets linje ikke er der til at bære det
    var settings: Binding<Bool>?
    @State private var width: CGFloat = 0
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Med meget stor skrift er der ikke plads til begge på én linje
            if type.isAccessibilitySize {
                AccountMenu()
                HStack { state; Spacer(minLength: 0); gear }
            } else {
                HStack(spacing: 16) {
                    AccountMenu()
                    Spacer(minLength: 0)
                    state
                    gear
                }
            }
            if !judged || (status.failed && !status.empty) { AlarmLine(status: status, showStatus: $showStatus) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // Samme kant som skærmen under linjen (qsInset)
        .padding(.horizontal, width >= 620 ? 24 : 16)
        .background(GeometryReader { g in Color.clear.onAppear { width = g.size.width }.onChange(of: g.size.width) { _, w in width = w } })
    }

    @ViewBuilder private var gear: some View {
        if let settings {
            Button { settings.wrappedValue = true } label: {
                Image(systemName: Screen.settings.symbol).font(.system(size: 16, weight: .medium)).foregroundStyle(QS.dim).frame(width: 32, height: 44, alignment: .trailing).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Settings")
        }
    }

    private var state: some View {
        Button { showStatus = true } label: {
            HStack(spacing: 8) {
                if !status.word.isEmpty { Pip(tone: status.wordAlarm ? .act : status.word == "MT5 ready" ? .up : .quiet).padding(.trailing, -5); Text(status.word).foregroundStyle(status.wordAlarm ? QS.orange : QS.dim) }
                if showsTime { Text(status.time).fontWeight(.semibold).foregroundStyle(status.timeAlarm ? QS.orange : QS.bone) }
            }
            .qsText(14, .medium).monospacedDigit().lineLimit(1).fixedSize()
            .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel([status.word, "Updated \(status.time)"].filter { !$0.isEmpty }.joined(separator: ". "))
        .accessibilityHint("Shows data age and MT5")
        .popover(isPresented: $showStatus) { StatusDetail() }
    }
}

/// Én orange sætning. Den bliver stående, til problemet er væk.
struct AlarmLine: View {
    let status: PhoneStatus
    @Binding var showStatus: Bool

    var body: some View {
        if let t = status.sentence {
            Button { showStatus = true } label: {
                Text(t).qsText(16, .semibold).foregroundStyle(QS.orange).multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.bottom, 10)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint("Shows data age and MT5")
        }
    }
}

/// Kontoens navn er selv vælgeren
struct AccountMenu: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let all = model.dashboard?.accounts.value ?? []
        if let a = model.selectedAccount {
            if all.count > 1 {
                Menu {
                    Picker("Account", selection: Binding { a.id } set: { model.selectedAccountId = $0 }) {
                        ForEach(all) { x in Text([x.name, x.phase, x.accType].filter { !$0.isEmpty }.joined(separator: ", ")).tag(x.id) }
                    }
                } label: { name(a) }
                .menuStyle(.button)
                .buttonStyle(.plain)
                .accessibilityLabel("Account: \(a.name), \(a.phase)")
                .accessibilityHint("Choose another account")
            } else {
                name(a).accessibilityElement(children: .combine)
            }
        }
    }

    private func name(_ a: DashboardAccount) -> some View {
        // Er der ikke plads til fasen, falder den væk. Navnet bliver.
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                Text(a.name).fontWeight(.semibold).foregroundStyle(QS.bone).fixedSize()
                Text(a.phase).foregroundStyle(QS.dim).fixedSize()
            }
            Text(a.name).fontWeight(.semibold).foregroundStyle(QS.bone).truncationMode(.middle)
        }
        .qsText(14, .medium)
        .lineLimit(1)
        .frame(minHeight: 44)
        .contentShape(.rect)
    }
}

// MARK: Over fanebladene

/// Dommen med ét ord og tallenes alder, på alle faner. Glasset er systemets eget; her er kun tekst.
struct StatusStrip: View {
    @Environment(AppModel.self) private var model
    @Environment(\.tabViewBottomAccessoryPlacement) private var placement
    @State private var showStatus = false

    var body: some View {
        // Alderen tæller, også når der ikke kommer nyt
        TimelineView(.periodic(from: .now, by: 10)) { t in
            let status = PhoneStatus.read(model, now: t.date), verdict = Verdict.now(model, now: t.date)
            let age = model.lastUpdated.map { Fmt.age($0, now: t.date) }
            Button { showStatus = true } label: {
                HStack(spacing: 12) {
                    if let verdict { Text(verdict.word).qsVoice(17).foregroundStyle(verdict.color) }
                    Spacer(minLength: 0)
                    // Trukket sammen ved siden af fanebladet er der kun plads til selve alderen
                    Text(age.map { placement == .inline ? $0 : "Updated \($0)" } ?? status.time).qsText(14, .medium).monospacedDigit()
                        .foregroundStyle(status.timeAlarm ? QS.orange : QS.dim)
                }
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                // Linjen har systemets faste højde
                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                .padding(.horizontal, 18)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel([verdict?.word, age.map { "Updated \($0)" } ?? status.time].compactMap { $0 }.joined(separator: ". "))
            .accessibilityHint("Shows data age and MT5")
        }
        .popover(isPresented: $showStatus) { StatusDetail() }
    }
}

// MARK: Detaljer

struct StatusDetail: View {
    @Environment(PhoneShell.self) private var shell
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 10)) { t in
                List {
                    if let n = PhoneStatus.read(model, now: t.date).sentence { Text(n).fontWeight(.semibold).foregroundStyle(QS.orange).plainRow() }
                    row("Updated", model.lastUpdated.map { Fmt.age($0, now: t.date) } ?? "Not yet")
                    if let f = model.dashboard?.freshness.value {
                        row("Signals from", Fmt.day(f.lastClosed))
                        if !f.dataFinal { Text("Today's numbers are not final yet.").plainRow() }
                        if let e = f.lastError { Text("The last server update failed: \(ServerText.english(e))").foregroundStyle(QS.orange).plainRow() }
                    } else if let m = model.dashboard?.freshness.text {
                        Text(m).plainRow()
                    }
                    if model.isOwner { mt5(t.date) }
                    Button(model.loading ? "Refreshing" : "Refresh now") { Task { await shell.refresh() } }
                        .fontWeight(.semibold).disabled(model.loading).plainRow()
                    if model.isOwner { Text("This app only shows the status. It cannot control MT5.").qsText(13).foregroundStyle(QS.dim).plainRow(last: true) }
                }
                .plainList()
            }
            .navigationTitle("Status")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() }.fontWeight(.semibold) } }
        }
        .frame(minWidth: 340, minHeight: 440)
        .presentationDetents([.medium, .large])
        .presentationBackground(QS.bg)
        .tint(QS.orange)
        .preferredColorScheme(.dark)
    }

    @ViewBuilder private func mt5(_ now: Date) -> some View {
        if model.mt5CheckedAt == nil {
            row("MT5", "Unknown")
        } else if let p = mt5Problem(model.mt5, now: now) {
            row("MT5", p.short)
            Text(p.fix).foregroundStyle(QS.dim).plainRow()
        } else {
            row("MT5", "Running")
            row("Algo Trading", Self.word(model.mt5?.algo))
            row("EA on chart", Self.word(model.mt5?.ea))
        }
    }

    private func row(_ name: String, _ value: String) -> some View {
        LabeledContent {
            Text(value).qsMono(14, .semibold).foregroundStyle(QS.bone)
        } label: { Text(name).foregroundStyle(QS.dim) }
        .plainRow()
    }

    private static func word(_ b: Bool?) -> String { b.map { $0 ? "On" : "Off" } ?? "Cannot be read" }
}

// MARK: Lister uden flader

extension View {
    /// Systemets liste, men med sort hele vejen ud og kun en tynd streg mellem rækkerne
    func plainList() -> some View {
        listStyle(.plain).scrollEdgeEffectStyle(.soft, for: .top).scrollEdgeEffectStyle(.hard, for: .bottom).scrollContentBackground(.hidden).background(QS.bg).foregroundStyle(QS.bone).environment(\.defaultMinListRowHeight, 52)
    }

    func plainRow(last: Bool = false) -> some View {
        listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 12, leading: 20, bottom: 12, trailing: 20))
            .listRowSeparatorTint(QS.rule)
            // Ellers begynder stregen ved rækkens tekst, som et tekstfelt og en knap måler forskelligt
            .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
            .listRowSeparator(last ? .hidden : .visible, edges: .bottom)
    }
}
