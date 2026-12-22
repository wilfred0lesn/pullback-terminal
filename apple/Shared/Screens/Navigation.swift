// Dele til navigationen: sidebjælkens top og rækker (Mac og iPad) og antallet af ting at gøre.
import SwiftUI

extension Todo {
    /// Det, der skal handles på nu, på hver skærm. 0 viser intet mærke.
    static func count(_ items: [TodoItem], _ s: Screen) -> Int {
        items.filter {
            switch $0.kind {
            case .signal: s == .signals
            case .close, .limit: s == .overview
            default: false
            }
        }.count
    }
}

extension AppModel {
    /// Skærmens egne tal, ud over dashboardet. Brugeren har selv bedt om dem.
    func reload(_ s: Screen?) async {
        guard let s else { return }
        if s == .news { await refreshNews() } else { await desk.load(s, force: true) }
    }
}

/// Appens mærke og forbindelsen til serveren
struct BrandHeader: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        TimelineView(.periodic(from: .now, by: 10)) { t in
            let link = LinkState(model, now: t.date)
            HStack(spacing: 10) {
                AircraftMark().fill(QS.bone).frame(width: 22, height: 13).rotationEffect(.degrees(-23))
                    .frame(width: 32, height: 32)
                    .background(QS.bg, in: .rect(cornerRadius: QS.corner))
                    .overlay { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(QS.edge) }
                VStack(alignment: .leading, spacing: 1) {
                    Text("Pullback").qsLabel(12).foregroundStyle(QS.bone)
                    HStack(spacing: 2) {
                        Pip(tone: link.tone, busy: model.loading).padding(.leading, -3)
                        Text(link.text).qsMono(10.5).foregroundStyle(link.tone == .up ? QS.dim : link.tone.color).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Pullback Terminal. Server: \(link.text)")
        }
    }
}

struct SidebarRow: View {
    let screen: Screen
    let count: Int
    let on: Bool
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: screen.symbol).font(.system(size: 12, weight: .medium)).foregroundStyle(on ? QS.bone : QS.dim).frame(width: 18).accessibilityHidden(true)
            Text(screen.title).qsText(13, on ? .semibold : .medium).foregroundStyle(on ? QS.bone : QS.dim).lineLimit(1)
            Spacer(minLength: 0)
            if count > 0 { Text("\(count)").qsMono(10, .bold).foregroundStyle(QS.bg).padding(.horizontal, 5).padding(.vertical, 1).background(QS.bone, in: .rect(cornerRadius: 3)).accessibilityLabel("\(count) to act on") }
        }
        .padding(.vertical, 2)
    }
}
