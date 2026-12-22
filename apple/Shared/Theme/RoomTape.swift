// Pladsen som et bånd: grænsen til venstre i orange, flyet er kontoen nu, og hver streg er en tiendedel af dagens grænse.
// Samme sprog som handlernes bånd (Tape.swift). Bruges i widgets, hvor figuren ikke kan være der.
import SwiftUI

struct RoomLine: View {
    let account: Glance.Account
    var old = false

    var body: some View {
        // Uden begge tal er der ingen skala, og så tegnes intet
        if let room = account.room, let limit = account.limit, limit > 0 {
            Canvas { c, s in
                let mid = s.height / 2, size = min(5.5, s.height / 3.2), share = max(0, min(1, room / limit))
                let ink = room <= 0 ? QS.orange : QS.bone
                let first: CGFloat = 3 + AircraftMark.tail * size + 3, last = s.width - AircraftMark.nose * size
                let plane = first + (last - first) * share
                let free = (plane - AircraftMark.tail * size - 3)...(plane + AircraftMark.nose * size + 3)
                for k in 1...10 {
                    let x = first + (last - first) * CGFloat(k) / 10
                    if free.contains(x) { continue }
                    let h = s.height * (k % 5 == 0 ? 0.36 : 0.2)
                    c.fill(Path(CGRect(x: x - 0.5, y: mid - h, width: 1, height: h * 2)), with: .color(QS.bone.opacity(x < plane && !old ? 0.9 : 0.34)))
                }
                c.fill(Path(CGRect(x: 0, y: 0, width: 3, height: s.height)), with: .color(QS.orange))
                let mark = AircraftMark.path(at: CGPoint(x: plane, y: mid), size: size)
                if old { c.stroke(mark, with: .color(ink), lineWidth: 1.1) } else { c.fill(mark, with: .color(ink)) }
            }
            .accessibilityHidden(true)
        }
    }
}
