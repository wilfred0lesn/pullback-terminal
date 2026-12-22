// Lab og Simulators: de native udgaver kommer i runde 2. Indtil da siger skærmen, hvad der kommer, og åbner serverens egen side i browseren.
import SwiftUI

struct ResearchModule: Identifiable, Hashable {
    let id, title, line, path: String
    let parts: [String]

    static let lab = ResearchModule(id: "lab", title: "Lab", line: "The research behind the strategy: the settings that were tried and how certain the results are.", path: "lab",
                                    parts: ["Overview of the candidates", "Results across settings", "How the test account ran", "Time to a decision", "The test protocol"])
    static let simulators: [ResearchModule] = [
        .init(id: "blind", title: "Blind Test", line: "Judge the strategy's own signals without the pair, date or price, and see if your gut adds anything.", path: "blind",
              parts: ["Charts with names hidden, some upside down", "What happened after each signal", "Your score"]),
        .init(id: "tid", title: "Time Machine", line: "See what would have happened if your account had started in another month, with the model's real trades.", path: "tid",
              parts: ["Any starting month", "Your account's own risk rules", "How often the target or the floor was reached"]),
        .init(id: "held", title: "Luck Machine", line: "Try random strategies on real prices and see how good the best one looks by luck alone.", path: "held",
              parts: ["Random strategies on real prices", "The best one, found by luck", "How it does on prices it has not seen"]),
    ]
}

struct LabScreen: View {
    var body: some View {
        Page { _ in Deck { ModuleBody(module: .lab) } }.qsScreen(Screen.lab.title)
    }
}

struct SimulatorsScreen: View {
    @State private var pick: ResearchModule?

    var body: some View {
        Page { _ in
            Deck {
                Panel("Simulators", meta: "\(ResearchModule.simulators.count)", padded: false) {
                    ForEach(ResearchModule.simulators) { m in
                        if m.id != ResearchModule.simulators.first?.id { Hairline() }
                        Button { pick = m } label: {
                            HStack(spacing: 14) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(m.title).qsText(16, .semibold)
                                    Text(m.line).qsText(13).foregroundStyle(QS.dim).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                                }
                                Spacer(minLength: 0)
                                Tag("ROUND 2")
                                Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(QS.dim).accessibilityHidden(true)
                            }
                            .foregroundStyle(QS.bone).padding(14).contentShape(Rectangle())
                        }
                        .buttonStyle(RowStyle())
                    }
                }
            }
        }
        .navigationDestination(item: $pick) { m in
            Page { _ in Deck { ModuleBody(module: m) } }.qsScreen(m.title)
                #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
                #endif
        }
        .qsScreen(Screen.simulators.title)
    }
}

private struct ModuleBody: View {
    let module: ResearchModule
    @Environment(AppModel.self) private var model
    var body: some View {
        Blank(title: "\(module.title) is not in the app yet", text: "\(module.line) The native version comes in round 2.\(model.serverURL == nil ? "" : " Until then it runs on the web terminal.")") {
            ServerLink(title: "Open in the browser", path: module.path)
        }
        Panel("Planned") { Telemetry(module.parts.map { TelemetryRow($0, "Round 2", tone: .quiet, pip: .quiet) }) }
    }
}
