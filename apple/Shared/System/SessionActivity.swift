// Live Activity for en handelsdag med åbne handler: plads i dag og tiden til close. Kun iPhone og iPad.
// En iPhones Live Activities vises af systemet i menulinjen på en Mac med samme Apple-konto; det kræver ingen kode her.
#if os(iOS)
import ActivityKit
import Foundation

struct SessionAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var word: String
        var urgent: Bool
        var account: String?
        /// Færdig tekst, så figuren ikke regner: "$542"
        var room, roomShort: String?
        var roomName: String
        var broken: Bool
        var openTrades: Int
        var taken: Date
        /// Serverens lukketid. Den kan blive rettet i løbet af dagen.
        var close: Date
    }
    /// Lukketiden ved starten. En ny handelsdag er en ny Live Activity.
    let day: Date
}

extension SessionAttributes.ContentState {
    init(_ g: Glance, close: Date, at now: Date) {
        let a = g.closest
        self.init(word: g.word(at: now), urgent: g.urgent(at: now), account: a?.name, room: a?.roomText, roomShort: a?.roomShort,
                  roomName: a?.roomName ?? "room not measured", broken: (a?.room ?? 1) <= 0, openTrades: g.openTrades, taken: g.taken, close: close)
    }
}
#endif
