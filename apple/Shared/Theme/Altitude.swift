// Figuren: kontoen er flyet, og tabsgulvet er jorden. Højde er penge på en lige skala.
// Alle beløb er serverens. Mangler et tal, tegnes det ikke.
import SwiftUI

/// Det figuren kan vise for en konto
struct Altitude: Equatable {
    struct Odds: Equatable { let p, lo, hi: Int; let survive: Bool }
    let seed: String
    let now: Double
    let floor: Double
    var dayLimit: Double?
    var target: Double?
    /// Kontoens størrelse. Bruges som øverste linje, når der ikke er et mål.
    var start: Double?
    /// Saldoen ved dagens start. Sporet bag flyet begynder her.
    var dayStart: Double?
    /// Den mindste plads tilbage: til dagens grænse eller til gulvet
    var room: Double?
    var roomIsDaily = true
    var odds: Odds?
    /// Kun saldoen kendes, ikke værdien med åbne handler
    var isBalance = false

    /// nil = serveren har hverken gulv eller værdi til kontoen
    init?(_ a: DashboardAccount) {
        let l = a.limits.value, b = a.buffer.value
        guard let floor = l?.maxLossFloorUsd ?? b?.hardFloorUsd, let now = l?.currentValueUsd ?? b?.balanceUsd, floor.isFinite, now.isFinite else { return nil }
        seed = a.id
        self.floor = floor
        self.now = now
        isBalance = l == nil
        if let l {
            dayLimit = l.dailyLossFloorUsd
            dayStart = l.dayStartBalanceUsd
            roomIsDaily = l.dailyLossRoomUsd <= l.maxLossRoomUsd
            room = roomIsDaily ? l.dailyLossRoomUsd : l.maxLossRoomUsd
        }
        if let b {
            start = b.acctSize
            if let need = b.needToTargetUsd, need != 0 { target = b.balanceUsd + need }
        }
        if let p = a.pass.value {
            func whole(_ x: Double) -> Int { x.isFinite ? Int((max(0, min(1, x)) * 100).rounded()) : 0 }
            odds = Odds(p: whole(p.p), lo: min(whole(p.lo), whole(p.p)), hi: max(whole(p.hi), whole(p.p)), survive: p.metric == "survive")
        }
    }

    /// Fra øjebliksbilledet uden for appen. Chancen følger ikke med, så der er ingen veje.
    init?(_ a: Glance.Account) {
        guard let floor = a.floor, let now = a.now, floor.isFinite, now.isFinite else { return nil }
        seed = a.id
        self.floor = floor
        self.now = now
        dayLimit = a.dayLimit
        dayStart = a.dayStart
        target = a.target
        start = a.size
        room = a.room
        roomIsDaily = a.roomIsDaily
        isBalance = a.room == nil
    }

    /// Serverens egne tal siger, at en grænse er nået
    var broken: Bool { (room ?? 1) <= 0 || now <= floor }
    var chance: String? {
        guard let o = odds else { return nil }
        return "\(o.p) in 100 \(o.survive ? "stay above the floor" : "reach the target"), range \(o.lo) to \(o.hi)"
    }
    var roomText: String? {
        guard let room else { return nil }
        return room < 0 ? (roomIsDaily ? "past the day limit" : "below the floor") : roomIsDaily ? "room today" : "room to the floor"
    }

    var spoken: String {
        var s = ["\(isBalance ? "Balance" : "Account value") \(QS.money(now))"]
        if let room, let roomText { s.append("\(QS.money(abs(room))) \(roomText)") }
        if let dayLimit { s.append("Day limit \(QS.money(dayLimit))") }
        s.append("Floor \(QS.money(floor))")
        if let target { s.append("Target \(QS.money(target))") }
        if let chance { s.append(chance) }
        return s.joined(separator: ". ") + "."
    }
}

struct AltitudeFigure: View {
    let account: DashboardAccount
    /// Lille udgave uden veje og uden skala, fx i menulinjens panel
    var compact = false
    /// Gamle tal: flyet bliver et omrids, og vejene forsvinder
    var old = false

    @Environment(\.accessibilityReduceMotion) private var still
    @ScaledMetric(relativeTo: .footnote) private var unit: CGFloat = 1
    @State private var flown = Launch.done

    /// Turen ind over landet flyves én gang, når appen åbner
    @MainActor private enum Launch { static var done = false }

    var body: some View {
        if let a = Altitude(account) {
            GeometryReader { g in
                let wide = g.size.width >= 620
                let plan = Plan(a: a, size: g.size, compact: compact, wide: wide, unit: min(1.25, unit))
                ZStack(alignment: .topLeading) {
                    TerrainImage(seed: a.seed, clearsRight: plan.column - 14)
                        .frame(height: max(1, g.size.height - plan.floorY))
                        .offset(y: plan.floorY)
                    Flight(plan: plan, old: old, fly: flown || still ? 1 : 0, now: a.now).equatable()
                }
                .animation(still ? nil : .smooth(duration: 0.6), value: a.now)
            }
            .onAppear {
                guard !flown else { return }
                Launch.done = true
                withAnimation(.easeOut(duration: 0.9)) { flown = true }
            }
            .help(a.odds == nil || compact ? "" : "The lines ahead show the server's probability. They are not forecasts.")
            .accessibilityElement(children: .ignore)
            .accessibilityLabel((old ? "Old numbers. " : "") + a.spoken)
        }
    }
}

/// Den lille figur uden bevægelse, til widgets. Terrænet er tegnet på forhånd, for en widget kan ikke vente på det.
struct AltitudeStill: View {
    let altitude: Altitude
    var old = false
    var terrain: CGImage?
    /// Pixels pr. punkt i `terrain`
    var scale: CGFloat = 2

    /// Terrænets mål i en figur på den størrelse. Skal passe med det, `body` lægger ud.
    static func ground(_ size: CGSize, _ a: Altitude, scale: Int) -> Terrain.Key {
        let plan = Plan(a: a, size: size, compact: true, wide: false, unit: 1)
        return Terrain.Key(seed: a.seed, width: Int(size.width), height: Int(size.height - plan.floorY), clear: Int(plan.column) - 14, scale: scale)
    }

    var body: some View {
        GeometryReader { g in
            let plan = Plan(a: altitude, size: g.size, compact: true, wide: false, unit: 1)
            ZStack(alignment: .topLeading) {
                if let terrain {
                    Image(decorative: terrain, scale: scale).resizable()
                        .frame(width: g.size.width, height: max(1, g.size.height - plan.floorY))
                        .offset(y: plan.floorY)
                }
                Flight(plan: plan, old: old, fly: 1, now: altitude.now)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel((old ? "Old numbers. " : "") + altitude.spoken)
    }
}

/// Hvor alting står i figuren
private struct Plan: Equatable {
    let a: Altitude
    let size: CGSize
    let compact, wide: Bool
    let unit: CGFloat
    /// Spalten med beløb til højre. Et beløb med cents eller seks cifre får den til at vokse, så intet når skærmens kant.
    let column: CGFloat

    init(a: Altitude, size: CGSize, compact: Bool, wide: Bool, unit: CGFloat) {
        self.a = a
        self.size = size
        self.compact = compact
        self.wide = wide
        self.unit = unit
        let big = (compact ? 12 : wide ? 17 : 14) * unit
        let widest = [a.now, a.floor, a.target ?? a.start, a.dayLimit].compactMap { $0 }.map { CGFloat(QS.money($0).count) * big * Self.monoWidth }.max() ?? 0
        column = max((compact ? 78 : wide ? 150 : 104) * unit, (Self.labelX(compact: compact, wide: wide) + widest + (compact ? 2 : 14)).rounded(.up))
    }

    /// SF Mono: alle tegn er lige brede, godt 0,62 af størrelsen
    static let monoWidth: CGFloat = 0.625
    /// Fra skalaen til beløbene
    static func labelX(compact: Bool, wide: Bool) -> CGFloat { compact ? 10 : wide ? 32 : 28 }

    static func width(_ text: String, _ size: CGFloat) -> CGFloat {
        let font = CTFontCreateUIFontForLanguage(.emphasizedSystem, size, nil) ?? CTFontCreateWithName("Helvetica-Bold" as CFString, size, nil)
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font]))
        return CTLineGetTypographicBounds(line, nil, nil, nil)
    }

    var inset: CGFloat { compact ? 0 : wide ? 24 : 14 }
    var end: CGFloat { size.width - column }
    var planeX: CGFloat { (size.width * (wide ? 0.32 : 0.30)).rounded() }
    var topY: CGFloat { compact ? 12 : wide ? 44 : (chance.count > 1 ? 50 : 34) * unit }
    var chanceSize: CGFloat { (wide ? 15 : 12) * unit }
    /// Teksten om chancen. Når den ellers ville løbe ind i beløbene, deles den ved kommaet.
    var chance: [String] {
        guard !compact, let text = a.chance else { return [] }
        guard Self.width(text, chanceSize) > end + 6 - inset, let cut = text.range(of: ", ") else { return [text] }
        return [String(text[..<cut.lowerBound]) + ",", String(text[cut.upperBound...])]
    }
    static let compactFloor: CGFloat = 0.74
    var floorY: CGFloat { (size.height * (compact ? Self.compactFloor : wide ? 0.68 : 0.70)).rounded() }
    /// Beløbet øverst i figuren. Uden mål er der luft over flyet, så vejene kan ses.
    var top: Double {
        let high = max(a.target ?? a.start ?? a.now, a.now, a.dayStart ?? a.now, a.floor + 1)
        return a.target == nil ? high + (high - a.floor) * 0.3 : high
    }

    func y(_ v: Double) -> CGFloat {
        let y = floorY - CGFloat((v - a.floor) / (top - a.floor)) * (floorY - topY)
        return min(size.height - 14, max(6, y))
    }

    /// Skalaens trin: 1, 2 eller 5 gange en tier, så der bliver mellem 15 og 40 streger
    var step: Double {
        let raw = (top - a.floor) / 34, ten = pow(10, Foundation.floor(log10(max(raw, 0.01))))
        return ten * ([1, 2, 5].first { $0 * ten >= raw } ?? 10)
    }
}

@Animatable private struct Flight: View, Equatable {
    @AnimatableIgnored var plan: Plan
    @AnimatableIgnored var old: Bool
    /// 0–1: flyets vej ind og vejenes udfoldning
    var fly: Double
    var now: Double

    nonisolated static func == (a: Flight, b: Flight) -> Bool { a.plan == b.plan && a.old == b.old && a.fly == b.fly && a.now == b.now }

    private var a: Altitude { plan.a }
    private var orange: Bool { a.broken }

    var body: some View {
        Canvas { c, _ in
            let y = plan.y(now), home = CGPoint(x: plan.planeX, y: y)
            let arrive = min(1, fly / 0.6), open = max(0, (fly - 0.45) / 0.55)
            let from = CGPoint(x: 0, y: plan.y(a.dayStart ?? now))
            let plane = trail(from, home, arrive)
            if !plan.compact, !old, !a.broken { paths(c, home, open) }
            rules(c)
            draw(trailIn: c, from, home, arrive)
            if arrive >= 1 { room(c, home, from) }
            let mark = AircraftMark.path(at: plane.at, size: plan.compact ? 5 : plan.wide ? 9.5 : 7.5, angle: plane.angle)
            let ink = orange ? QS.orange : QS.bone
            if old {
                c.fill(mark, with: .color(QS.base))
                c.stroke(mark, with: .color(ink), lineWidth: 1.3)
            } else {
                c.fill(mark, with: .color(ink))
            }
        }
    }

    // MARK: Fly og spor

    /// Sporet stiger eller falder fra dagens start og flader ud ved flyet
    private func trail(_ a: CGPoint, _ b: CGPoint, _ t: Double) -> (at: CGPoint, angle: Angle) {
        let m = CGPoint(x: b.x * 0.5, y: b.y), u = 1 - t
        let at = CGPoint(x: u * u * a.x + 2 * u * t * m.x + t * t * b.x, y: u * u * a.y + 2 * u * t * m.y + t * t * b.y)
        let dx = 2 * u * (m.x - a.x) + 2 * t * (b.x - m.x), dy = 2 * u * (m.y - a.y) + 2 * t * (b.y - m.y)
        return (at, .radians(atan2(dy, dx)))
    }

    private func draw(trailIn c: GraphicsContext, _ from: CGPoint, _ to: CGPoint, _ t: Double) {
        guard a.dayStart != nil else { return }
        var p = Path()
        p.move(to: from)
        p.addQuadCurve(to: to, control: CGPoint(x: to.x * 0.5, y: to.y))
        let stop = max(0.001, t - (plan.compact ? 11 : 17) / to.x)
        c.stroke(p.trimmedPath(from: 0, to: stop), with: .color(QS.bone.opacity(old ? 0.5 : 0.8)), lineWidth: plan.compact ? 1.2 : 1.5)
    }

    // MARK: Hundrede veje

    private func paths(_ c: GraphicsContext, _ jet: CGPoint, _ open: Double) {
        guard let o = a.odds, open > 0, let goal = o.survive ? jet.y : a.target.map(plan.y), o.survive || goal < jet.y - 8 else { return }
        var seed = a.seed.utf8.reduce(UInt64(7)) { $0 &* 31 &+ UInt64($1) }
        func random() -> Double { seed = seed &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407; return Double((seed >> 33) & 0xFFFFFF) / Double(0xFFFFFF) }
        let start = CGPoint(x: jet.x + (plan.wide ? 25 : 20), y: jet.y), reach = plan.end - start.x
        let drop = max(18, plan.floorY - jet.y)
        // Det gyldne snit fordeler dem, der når frem, jævnt langs stregen, uanset hvor mange der er af hver slags.
        for i in 0..<100 {
            let r1 = random(), r2 = random(), r3 = random(), r4 = random()
            let hit = i < o.hi, slot = (0.5 + Double(i) * 0.618_034).truncatingRemainder(dividingBy: 1)
            var to: CGPoint
            if hit {
                to = CGPoint(x: start.x + reach * (0.50 + 0.50 * slot), y: goal)
                // Uden mål er det at blive i luften, der tæller: vejene slutter i kanten, spredt over gulvet
                if o.survive { to = CGPoint(x: plan.end - 4, y: plan.topY + 8 + slot * (plan.floorY - plan.topY - 22)) }
            } else {
                to = CGPoint(x: start.x + reach * (0.38 + 0.5 * r1), y: min(plan.floorY - 6, jet.y + drop * (o.survive ? 0.55 + 0.35 * r2 : 0.10 + 0.66 * r2) - (o.survive ? 0 : 26 * r3)))
            }
            let dx = to.x - start.x, sway = plan.wide ? 1.5 : 1.0
            var p = Path()
            p.move(to: start)
            p.addCurve(to: to, control1: CGPoint(x: start.x + dx * 0.36, y: start.y + (r3 - 0.5) * 26 * sway),
                       control2: CGPoint(x: start.x + dx * 0.68, y: (start.y + to.y) / 2 + (r4 - 0.5) * 46 * sway))
            if open < 1 { p = p.trimmedPath(from: 0, to: open) }
            if i < o.lo {
                c.stroke(p, with: .color(QS.bone), lineWidth: o.survive ? 0.7 : 0.95)
            } else if i < o.p {
                c.stroke(p, with: .color(QS.bone.opacity(0.75)), lineWidth: o.survive ? 0.45 : 0.6)
            } else if hit {
                c.stroke(p, with: .color(QS.bone.opacity(0.62)), style: StrokeStyle(lineWidth: 0.8, lineCap: .round, dash: [0.1, 3.4]))
            } else {
                c.stroke(p, with: .linearGradient(Gradient(colors: [QS.bone.opacity(0.34), QS.bone.opacity(0)]), startPoint: start, endPoint: to), lineWidth: 0.6)
            }
            if i < o.p, open >= 1, !o.survive { c.fill(Path(ellipseIn: CGRect(x: to.x - 1.7, y: to.y - 1.7, width: 3.4, height: 3.4)), with: .color(QS.bone)) }
        }
    }

    // MARK: Streger, skala og beløb

    private func rules(_ c: GraphicsContext) {
        let end = plan.end
        func rule(_ v: Double, _ color: Color, _ width: CGFloat, dash: [CGFloat] = []) {
            var p = Path()
            p.move(to: CGPoint(x: plan.inset, y: plan.y(v)))
            p.addLine(to: CGPoint(x: end, y: plan.y(v)))
            c.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: width, dash: dash))
        }
        if let t = a.target { rule(t, QS.bone, 1) }
        rule(a.floor, QS.bone.opacity(0.8), 1)
        if let d = a.dayLimit { rule(d, QS.orange, 1.2, dash: [5, 4]) }

        if !plan.compact {
            var minor = Path(), major = Path()
            for k in 0...60 {
                let v = a.floor + Double(k) * plan.step
                guard v <= plan.top + 0.01 else { break }
                let long = k % 10 == 0, yy = plan.y(v)
                let line = Path { $0.move(to: CGPoint(x: end + 9, y: yy)); $0.addLine(to: CGPoint(x: end + (long ? 19 : 14), y: yy)) }
                if long { major.addPath(line) } else { minor.addPath(line) }
            }
            c.stroke(minor, with: .color(QS.bone.opacity(0.36)), lineWidth: 0.8)
            c.stroke(major, with: .color(QS.bone.opacity(0.9)), lineWidth: 0.8)
        }

        var marks: [(v: Double, name: String, color: Color)] = [(now, a.isBalance ? "Balance" : old ? "Last seen" : "Now", orange ? QS.orange : QS.bone), (a.floor, "Floor", QS.bone)]
        if let t = a.target { marks.append((t, "Target", QS.bone)) } else if let s = a.start { marks.append((s, "Start", QS.bone)) }
        if let d = a.dayLimit { marks.append((d, "Day limit", QS.orange)) }
        marks.sort { $0.v > $1.v }
        let u = plan.unit, big = (plan.compact ? 12 : plan.wide ? 17 : 14) * u, small = (plan.compact ? 10 : plan.wide ? 12.5 : 11) * u
        let tall = big + small + (plan.compact ? 5 : 7)
        let spots = Self.spread(marks.map { plan.y($0.v) }, gap: tall, in: (tall / 2 - 4)...(plan.size.height - tall / 2))
        let x = end + Plan.labelX(compact: plan.compact, wide: plan.wide)
        for (m, spot) in zip(marks, spots) {
            let yy = plan.y(m.v)
            // Måtte teksten flytte sig, viser en streg, hvor beløbet hører til
            if abs(spot - yy) > 3 {
                var p = Path()
                p.move(to: CGPoint(x: end + (plan.compact ? 0 : 9), y: yy))
                p.addLine(to: CGPoint(x: x - (plan.compact ? 6 : 8), y: yy))
                p.addLine(to: CGPoint(x: x - 3, y: spot))
                c.stroke(p, with: .color(m.color.opacity(0.8)), lineWidth: 0.8)
            }
            let shown = m.name == "Now" || m.name == "Last seen" || m.name == "Balance" ? a.now : m.v
            c.draw(Text(QS.money(shown)).font(.system(size: big, weight: .semibold, design: .monospaced)).foregroundStyle(m.color), at: CGPoint(x: x, y: spot - small / 2 - 0.5), anchor: .leading)
            c.draw(Text(m.name).font(.system(size: small, weight: .medium)).foregroundStyle(m.color == QS.bone ? QS.dim : m.color), at: CGPoint(x: x, y: spot + big / 2 + 0.5), anchor: .leading)
        }

        if !old, !a.broken {
            for (k, text) in plan.chance.reversed().enumerated() {
                c.draw(Text(text).font(.system(size: plan.chanceSize, weight: .semibold)).monospacedDigit().foregroundStyle(QS.bone), at: CGPoint(x: plan.inset, y: plan.topY - (plan.wide ? 18 : 15 * u) - CGFloat(k) * plan.chanceSize * 1.25), anchor: .leading)
            }
        }
    }

    /// Beløbene skubbes fra hinanden, men bliver så tæt på deres streg som muligt
    static func spread(_ ys: [CGFloat], gap: CGFloat, in range: ClosedRange<CGFloat>) -> [CGFloat] {
        // Grupper, der rører hinanden, slås sammen om deres fælles midte
        var groups: [(sum: CGFloat, count: Int)] = []
        func top(_ g: (sum: CGFloat, count: Int)) -> CGFloat {
            let half = CGFloat(g.count - 1) * gap / 2
            return max(range.lowerBound, min(range.upperBound - 2 * half, g.sum / CGFloat(g.count) - half))
        }
        for y in ys {
            groups.append((y, 1))
            while groups.count > 1, top(groups[groups.count - 2]) + CGFloat(groups[groups.count - 2].count) * gap > top(groups[groups.count - 1]) {
                let last = groups.removeLast()
                groups[groups.count - 1] = (groups[groups.count - 1].sum + last.sum, groups[groups.count - 1].count + last.count)
            }
        }
        return groups.flatMap { g in (0..<g.count).map { top(g) + CGFloat($0) * gap } }
    }

    // MARK: Pladsen under flyet

    private func room(_ c: GraphicsContext, _ jet: CGPoint, _ from: CGPoint) {
        guard let room = a.room, let text = a.roomText else { return }
        let limit = plan.y(a.roomIsDaily ? a.dayLimit ?? a.floor : a.floor), below = limit > jet.y, ink = room <= 0 ? QS.orange : old ? QS.dim : QS.bone
        let clear: CGFloat = plan.compact ? 9 : plan.wide ? 17 : 14
        if abs(limit - jet.y) > clear {
            var p = Path()
            p.move(to: CGPoint(x: jet.x, y: jet.y + (below ? clear : -clear)))
            p.addLine(to: CGPoint(x: jet.x, y: limit + (below ? -1 : 1)))
            c.stroke(p, with: .color(ink.opacity(0.75)), lineWidth: 0.9)
        }
        let u = plan.unit
        func amount(_ size: CGFloat) -> GraphicsContext.ResolvedText {
            c.resolve(Text(QS.money(abs(room))).font(.system(size: size * u, weight: .bold, design: .monospaced)).foregroundStyle(ink))
        }
        var number = amount(plan.compact ? 15 : plan.wide ? 34 : 20)
        let name = c.resolve(Text(text).font(.system(size: (plan.compact ? 10 : plan.wide ? 14 : 11) * u, weight: .medium)).foregroundStyle(room <= 0 ? QS.orange : QS.dim))
        let ts = name.measure(in: plan.size)
        // Teksten står midt på stregen. Er stregen for kort, står den lige over flyet, fri af sporet og vejene.
        let low = max(jet.y, from.y) + 8, high = limit - 4
        // Hellere et lidt mindre tal ved stregen end et stort tal oppe i teksten om chancen
        if plan.wide, below, let size = [34, 28, 22].first(where: { high - low >= amount($0).measure(in: plan.size).height + ts.height - 3 }) { number = amount(size) }
        let ns = number.measure(in: plan.size), tall = ns.height + ts.height - 3
        let fits = below && high - low >= tall
        let across = max(ns.width, ts.width)
        // Er der ikke plads til venstre for stregen, står teksten til højre, hvor den lille figur ingen veje har
        let right = fits && jet.x - 10 < across
        let x = right ? jet.x + 10 : max(across + 2, jet.x + (fits ? (plan.wide ? -14 : -10) : clear))
        // Sporet er en parabel, hvor afstanden langs x er jævn. Her er dets højde over tekstens venstre kant.
        let t = max(0, (x - across) / jet.x), track = jet.y + (from.y - jet.y) * (1 - t) * (1 - t)
        let y = fits ? max(low, (jet.y + limit - tall) / 2 + 2) : min(jet.y, track, limit) - tall - (plan.compact ? 7 : 11)
        c.draw(number, at: CGPoint(x: x, y: y), anchor: right ? .topLeading : .topTrailing)
        c.draw(name, at: CGPoint(x: x, y: y + ns.height - 3), anchor: right ? .topLeading : .topTrailing)
    }
}
