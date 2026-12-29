// Handelsdagen på låseskærmen, i Dynamic Island og (via iPhonen) i menulinjen på en Mac: plads i dag og tiden til close.
// Lysene skal slukke uden at appen kører. Systemet flytter kun en ProgressView med timerInterval, så den bruges som maske over lysene.
#if os(iOS)
import ActivityKit
import SwiftUI
import WidgetKit

struct SessionLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: SessionAttributes.self) { c in
            LockView(s: c.state, close: c.state.close, stale: c.isStale)
                .activityBackgroundTint(QS.bg)
                .activitySystemActionForegroundColor(QS.bone)
        } dynamicIsland: { c in
            let s = c.state, close = c.state.close
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Judgement(s: s, stale: c.isStale, close: close, size: 26).padding(.leading, 10) }
                DynamicIslandExpandedRegion(.trailing) { Countdown(close: close, size: 22).padding(.trailing, 10) }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        RoomSentence(s: s, stale: c.isStale)
                        LiveLights(close: close, count: 48).frame(height: 24)
                    }
                    // Øens hjørner er runde. Tærsklen skal stå fri af dem.
                    .padding(.horizontal, 10).padding(.bottom, 8)
                }
            } compactLeading: {
                Text(s.roomShort ?? s.word).font(.system(size: 15, weight: .bold)).monospacedDigit()
                    .foregroundStyle(s.broken ? QS.down : c.isStale ? QS.dim : QS.bone).privacySensitive()
            } compactTrailing: {
                LiveLights(close: close, count: 10, threshold: false).frame(width: 44, height: 16)
            } minimal: {
                Text(s.roomShort ?? s.word).font(.system(size: 12, weight: .bold)).monospacedDigit().minimumScaleFactor(0.5)
                    .foregroundStyle(s.broken ? QS.down : c.isStale ? QS.dim : QS.bone).privacySensitive()
            }
            .keylineTint(QS.bone)
        }
    }
}

private struct LockView: View {
    let s: SessionAttributes.ContentState
    let close: Date
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Judgement(s: s, stale: stale, close: close, size: 34)
                Spacer(minLength: 12)
                Countdown(close: close, size: 22)
            }
            RoomSentence(s: s, stale: stale).padding(.top, 2)
            LiveLights(close: close, count: 48).frame(height: 26).padding(.top, 12)
        }
        .foregroundStyle(QS.bone)
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
    }
}

/// Dommen. Er tallene gamle, eller er dagen slut, kan den ikke bruges længere.
private struct Judgement: View {
    let s: SessionAttributes.ContentState
    let stale: Bool
    let close: Date
    let size: CGFloat
    var body: some View {
        let word = stale ? "Check" : s.word, urgent = stale || s.urgent
        Text(word).font(.system(size: size, weight: .black)).fontWidth(.expanded).tracking(size * -0.035).lineLimit(1).minimumScaleFactor(0.6)
            .foregroundStyle(QS.verdict(word, urgent: urgent))
    }
}

private struct RoomSentence: View {
    let s: SessionAttributes.ContentState
    let stale: Bool
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if let room = s.room { Text(room).font(.system(size: 17, weight: .bold)).foregroundStyle(s.broken ? QS.down : stale ? QS.dim : QS.bone) }
            Text(s.roomName + (s.account.map { ", \($0)" } ?? "")).font(.system(size: 14, weight: .medium)).foregroundStyle(s.broken ? QS.down : QS.dim)
            Spacer(minLength: 8)
            Text(stale ? "From \(Fmt.clock(s.taken))" : "Updated \(Fmt.clock(s.taken))").font(.system(size: 13, weight: .medium)).foregroundStyle(stale ? QS.amber : QS.dim)
        }
        .monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
        .privacySensitive()
    }
}

private struct Countdown: View {
    let close: Date
    let size: CGFloat
    var body: some View {
        // Gul den sidste time. Den lyse udgave ligger over og forsvinder af sig selv.
        ZStack(alignment: .trailing) {
            clock.foregroundStyle(QS.amber)
            clock.foregroundStyle(QS.bone).background(QS.bg).mask { Until(date: close.addingTimeInterval(-RunwayPlan.lastHour)) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Closes at \(Fmt.clock(close))")
    }
    private var clock: some View {
        VStack(alignment: .trailing, spacing: 0) {
            Text(timerInterval: Date(timeInterval: -RunwayPlan.day, since: close)...close, countsDown: true).font(.system(size: size, weight: .bold)).monospacedDigit().multilineTextAlignment(.trailing)
            Text("to daily close, \(Fmt.clock(close))").font(.system(size: 12, weight: .medium)).opacity(0.8).lineLimit(1).minimumScaleFactor(0.85)
        }
        .frame(width: 132, alignment: .trailing)
    }
}

/// Dækker alt indtil tidspunktet og intet derefter
private struct Until: View {
    let date: Date
    var body: some View { Bar(range: date.addingTimeInterval(-1)...date) }
}

/// Systemets egen bjælke, trukket ud så den fylder hele højden. Den tømmes fra venstre mod højre.
private struct Bar: View {
    let range: ClosedRange<Date>
    var body: some View {
        GeometryReader { g in
            ProgressView(timerInterval: range, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                .progressViewStyle(.linear)
                .tint(.white)
                .labelsHidden()
                .frame(width: g.size.width)
                .scaleEffect(x: -1, y: max(1, g.size.height), anchor: .center)
                .frame(width: g.size.width, height: g.size.height)
                // Bjælkens bund er halvgennemsigtig og ville farve de slukkede lys. Kun det helt hvide må blive til maske.
                .background(.black)
                .compositingGroup()
                .contrast(6)
                .luminanceToAlpha()
        }
    }
}

/// Banen med lys, der slukker af sig selv
private struct LiveLights: View {
    let close: Date
    let count: Int
    var threshold = true

    var body: some View {
        GeometryReader { g in
            // Uden tærskel må lysene fylde hele bredden
            let s = CGSize(width: threshold ? g.size.width : g.size.width + 44, height: g.size.height)
            let lights = Path { p in for i in 0..<count { p.addPath(RunwayPlan.path(RunwayPlan.light(i, of: count, in: s))) } }
            let remaining = Bar(range: close.addingTimeInterval(-RunwayPlan.day)...close).frame(width: s.width - 44)
            ZStack(alignment: .topLeading) {
                lights.fill(QS.bone.opacity(0.24))
                lights.fill(QS.amber).mask(alignment: .leading) { remaining }
                lights.fill(QS.bone).mask(alignment: .leading) { remaining }.mask { Until(date: close.addingTimeInterval(-RunwayPlan.lastHour)) }
                if threshold { RunwayPlan.threshold(in: s).fill(QS.bone) }
            }
        }
        .accessibilityHidden(true)
    }
}
#endif
