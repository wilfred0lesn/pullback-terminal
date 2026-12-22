// Widgets til hjemmeskærm, låseskærm og Mac'ens skrivebord. Tallene kommer fra App Group'en, serveren eller demoen: se GlanceSource.swift.
import SwiftUI
import WidgetKit

@main struct PullbackWidgets: WidgetBundle {
    var body: some Widget {
        VerdictWidget()
        #if os(iOS)
        SessionLiveActivity()
        #endif
    }
}

struct VerdictWidget: Widget {
    private var families: [WidgetFamily] {
        #if os(iOS)
        [.systemSmall, .systemMedium, .accessoryInline, .accessoryCircular, .accessoryRectangular]
        #else
        [.systemSmall, .systemMedium]
        #endif
    }

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "verdict", intent: VerdictWidgetIntent.self, provider: GlanceProvider()) { VerdictWidgetView(entry: $0) }
            .configurationDisplayName("Verdict")
            .description("What to do now, and the room left on the account closest to its limit.")
            .supportedFamilies(families)
            // Figuren går til kanten, og teksten sætter sin egen luft
            .contentMarginsDisabled()
    }
}
