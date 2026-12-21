// Smal linje øverst: hvor friske tallene er, og om MT5 kan handle.
import SwiftUI

struct StatusStrip: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        TimelineView(.periodic(from: .now, by: 10)) { t in
            VStack(alignment: .leading, spacing: 6) {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 18) { fresh(t.date); closed; Spacer(minLength: 0); mt5(t.date) }
                    HStack(spacing: 12) { fresh(t.date); Spacer(minLength: 0); mt5(t.date) }
                    VStack(alignment: .leading, spacing: 4) { fresh(t.date); mt5(t.date) }
                }
                if let notice = model.notice {
                    Label(notice, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(QS.ochre)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .qsText(13)
            .foregroundStyle(QS.text)
            .padding(.horizontal, 20)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(QS.bg)
        }
    }

    private func item(_ text: String, _ color: Color) -> some View {
        HStack(spacing: 7) {
            Circle().fill(color).frame(width: 7, height: 7).accessibilityHidden(true)
            Text(text).monospacedDigit().lineLimit(1)
        }
        .fixedSize()
    }

    @ViewBuilder private func fresh(_ now: Date) -> some View {
        if let at = model.lastUpdated {
            let old = now.timeIntervalSince(at) > Todo.staleSeconds
            item(old ? "Old numbers, loaded \(Fmt.stamp(at))" : "Loaded \(Fmt.age(at, now: now))", old ? QS.ochre : QS.up)
        } else {
            item(model.loading ? "Loading" : "No numbers yet", QS.line2)
        }
    }

    @ViewBuilder private var closed: some View {
        if let f = model.dashboard?.freshness.value {
            Text("Signals from \(Fmt.day(f.lastClosed))" + (f.dataFinal ? "" : ", not final")).foregroundStyle(f.dataFinal ? QS.mute : QS.ochre).fixedSize()
        }
    }

    /// MT5-status er kun for ejeren
    @ViewBuilder private func mt5(_ now: Date) -> some View {
        if model.isOwner {
            if model.mt5CheckedAt == nil {
                item("MT5 unknown", QS.line2)
            } else if let p = mt5Problem(model.mt5, now: now) {
                item(p.short, QS.ochre)
            } else if model.mt5?.algo == nil || model.mt5?.ea == nil {
                item("MT5 running, Algo Trading unknown", QS.ochre)
            } else {
                item("MT5 ready", QS.up)
            }
        }
    }
}
