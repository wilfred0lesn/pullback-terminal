// "Mere": en liste i ren skrift. Hver side har én linje, der siger, hvad man får at se.
import SwiftUI

extension TerminalPage {
    static func visible(owner: Bool) -> [TerminalPage] { all.filter { owner || !$0.ownerOnly } }

    var line: String {
        switch id {
        case "terminal": "The full terminal, as on the website"
        case "aktier": "Your watchlist, a screener and analysis. No signals"
        case "kant": "Your own manual trades, kept apart from the model"
        case "lab": "What was tested, and what held up"
        case "blind": "Judge signals on hidden charts, then see the answer"
        case "tid": "What if you had started in another month?"
        case "held": "How good pure chance can look"
        case "crypto": "Five robots, one market, and the fees"
        case "tokens": "How much AI you have used"
        default: ""
        }
    }
}

struct MoreView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                row(.screen(.news), Screen.news.title, "Headlines for your pairs")
                ForEach(TerminalPage.visible(owner: model.isOwner)) { p in row(.web(p.id), p.title, p.line) }
                row(.settings, "Settings", "Alerts, lock and server", last: true)
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
        }
        .background(QS.bg)
        .navigationTitle("More")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func row(_ place: Place, _ title: String, _ line: String, last: Bool = false) -> some View {
        NavigationLink(value: place) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).qsText(20, .semibold).foregroundStyle(QS.bone)
                Text(line).qsText(14).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, 8)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(PressStyle())
        .overlay(alignment: .bottom) { if !last { Rectangle().fill(QS.rule).frame(height: 1) } }
        .accessibilityElement(children: .combine)
    }
}

/// Kort besked i stedet for en side: overskrift og en sætning, øverst til venstre som resten af appen
struct PageNote<Action: View>: View {
    let title: String
    let text: String
    @ViewBuilder var action: Action

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).qsText(20, .semibold).foregroundStyle(QS.bone)
            Text(text).qsText(16).foregroundStyle(QS.dim)
            action
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(QS.bg)
    }
}
