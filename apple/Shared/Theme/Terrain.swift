// Terrænet: den eneste kulisse i appen. Hver konto får sit eget bjergland, og den højeste top ligger præcis på billedets øverste kant.
// Landskabet hæves og slides ned af vand, som rigtige bjerge. Derfor kommer der lange kamme, sidegrater og dale af sig selv.
import SwiftUI

/// Terræn til et vilkårligt sted. Kræver kun en tekst og en størrelse.
/// Toppen af bjerget rører den øverste kant, så figuren kan lægge kanten på gulvet.
struct TerrainImage: View {
    let seed: String
    /// Mørkner mod højre, så tekst dér kan læses
    var clearsRight: CGFloat = 0
    @Environment(\.displayScale) private var scale
    @State private var image: CGImage?

    var body: some View {
        GeometryReader { g in
            // Hele trin på 32 punkter, så billedet ikke tegnes om for hver lille ændring af vinduet
            let key = Terrain.Key(seed: seed, width: max(1, Int((g.size.width / 32).rounded(.up)) * 32), height: Int(g.size.height), clear: Int(clearsRight), scale: Int(max(1, scale)))
            ZStack {
                // Farven holder pladsen, så opgaven også starter, før billedet findes
                Color.clear
                if let image = Terrain.cached(key) ?? image { Image(decorative: image, scale: CGFloat(key.scale)).resizable() }
            }
            .frame(width: g.size.width, height: g.size.height)
            .task(id: key) { if let new = await Terrain.image(key) { image = new } }
        }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }
}

enum Terrain {
    struct Key: Hashable, Sendable { let seed: String; let width, height, clear, scale: Int }

    @MainActor private static var images: [Key: CGImage] = [:]
    /// Et land laves kun én gang, også når figuren skifter størrelse, mens det bliver til
    @MainActor private static var lands: [String: Task<Land, Never>] = [:]

    @MainActor static func cached(_ k: Key) -> CGImage? { images[k] }

    @MainActor static func image(_ k: Key) async -> CGImage? {
        if let done = images[k] { return done }
        guard k.width > 1, k.height > 1 else { return nil }
        let making = lands[k.seed] ?? Task.detached(priority: .userInitiated) { Land(seed: k.seed) }
        lands[k.seed] = making
        let land = await making.value
        // Størrelsen er allerede en anden: tegn kun den, der skal bruges
        guard !Task.isCancelled else { return images[k] }
        let image = await Task.detached(priority: .userInitiated) { land.draw(k) }.value
        // Nogle få størrelser er nok. Et vindue, der trækkes i, må ikke samle billeder op.
        if images.count > 12 { images.removeAll() }
        images[k] = image
        return image
    }
}

/// Et færdigt bjergland: højder 0–1 i et gitter. Række 0 er bagest.
struct Land: Sendable {
    static let columns = 460, rows = 100
    private let h: [Float]

    init(seed: String) {
        let w = Self.columns, d = Self.rows, n = w * d
        // FNV-1a: samme tekst giver altid samme land, også efter en genstart
        var s = seed.utf8.reduce(UInt64(14_695_981_039_346_656_037)) { ($0 ^ UInt64($1)) &* 1_099_511_628_211 }
        func random() -> Float {
            s &+= 0x9E37_79B9_7F4A_7C15
            var z = s
            z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
            z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
            return Float((z ^ (z >> 31)) >> 40) / Float(1 << 24)
        }
        // Løftet: en bugtet kæde på langs med tinder og pas
        let waves = (0..<5).map { k in (f: (Float(k) + 0.6 + random() * 0.8) * 0.0125, p: random() * 6.283, a: 1 / (1 + Float(k) * 0.7)) }
        let bends = (0..<3).map { k in (f: (Float(k) + 0.7 + random() * 0.6) * 0.011, p: random() * 6.283) }
        var lift = [Float](repeating: 0, count: n), h = lift
        for x in 0..<w {
            let fx = Float(x)
            let peak = waves.reduce(Float(0)) { $0 + sin(fx * $1.f * 6.283 + $1.p) * $1.a } / 2.6
            let crest = Float(d) * (0.40 + 0.10 * bends.reduce(Float(0)) { $0 + sin(fx * $1.f * 6.283 + $1.p) } / 1.6)
            for y in 0..<d {
                let off = (Float(y) - crest) / (Float(d) * 0.30)
                lift[y * w + x] = (0.22 + 0.78 * exp(-off * off)) * (0.70 + 0.40 * peak)
                h[y * w + x] = random() * 0.6
            }
        }
        Self.erode(&h, lift: lift)
        let top = h.max() ?? 1
        for i in 0..<n { h[i] = max(0, h[i] / max(top, 0.001)) }
        self.h = h
    }

    /// Vand løber mod den stejleste nabo og graver mere, jo større opland det har. Løses fra dalen og op, så store skridt er stabile.
    private static func erode(_ h: inout [Float], lift: [Float]) {
        let w = columns, d = rows, n = w * d
        let steps: [(o: Int, x: Int, y: Int, l: Float)] = [(-1, -1, 0, 1), (1, 1, 0, 1), (-w, 0, -1, 1), (w, 0, 1, 1), (-w - 1, -1, -1, 1.414), (-w + 1, 1, -1, 1.414), (w - 1, -1, 1, 1.414), (w + 1, 1, 1, 1.414)]
        var to = [Int32](repeating: 0, count: n), dist = [Float](repeating: 1, count: n), area = dist
        var first = [Int32](repeating: 0, count: n + 1), donors = to, order = to
        for round in 0..<46 {
            for y in 0..<d {
                for x in 0..<w {
                    let i = y * w + x
                    to[i] = Int32(i)
                    dist[i] = 1
                    if y == 0 || y == d - 1 { continue }
                    var best: Float = 0
                    for s in steps where x + s.x >= 0 && x + s.x < w {
                        let fall = (h[i] - h[i + s.o]) / s.l
                        if fall > best { best = fall; to[i] = Int32(i + s.o); dist[i] = s.l }
                    }
                }
            }
            // Rækkefølge hvor modtageren altid kommer før giverne
            for i in 0...n { first[i] = 0 }
            for i in 0..<n where Int(to[i]) != i { first[Int(to[i]) + 1] += 1 }
            for i in 0..<n { first[i + 1] += first[i] }
            var fill = first
            for i in 0..<n where Int(to[i]) != i { let r = Int(to[i]); donors[Int(fill[r])] = Int32(i); fill[r] += 1 }
            var count = 0
            for i in 0..<n where Int(to[i]) == i { order[count] = Int32(i); count += 1 }
            var k = 0
            while k < count {
                let i = Int(order[k])
                for j in Int(first[i])..<Int(first[i + 1]) { order[count] = donors[j]; count += 1 }
                k += 1
            }
            for i in 0..<n { area[i] = 1 }
            for k in stride(from: n - 1, through: 0, by: -1) { let i = Int(order[k]), r = Int(to[i]); if r != i { area[r] += area[i] } }
            for k in 0..<n {
                let i = Int(order[k]), r = Int(to[i]), y = i / w
                if y == 0 || y == d - 1 { h[i] = 0; continue }
                let up = h[i] + lift[i] * 1.6
                if r == i { h[i] = up; continue }
                let f = 0.24 * area[i].squareRoot() / dist[i]
                h[i] = (up + f * h[r]) / (1 + f)
            }
            // En anelse skred, så bunden af dalene ikke bliver til hak
            if round % 3 == 2 || round > 43 {
                let old = h
                for y in 1..<(d - 1) { for x in 1..<(w - 1) { let i = y * w + x; h[i] += 0.16 * (old[i - 1] + old[i + 1] + old[i - w] + old[i + w] - 4 * old[i]) } }
            }
        }
    }

    /// Kubisk mellem punkterne på langs og på tværs, så kurverne bliver bløde
    private func height(_ p: UnsafeBufferPointer<Float>, _ x: Float, _ y: Float) -> Float {
        let w = Self.columns, d = Self.rows
        let i = Int(x), j = Int(y), u = x - Float(i), v = y - Float(j)
        func weights(_ t: Float) -> SIMD4<Float> {
            let a = 1 - t
            return SIMD4(a * a * a, 3 * t * t * t - 6 * t * t + 4, 3 * a * a * a - 6 * a * a + 4, t * t * t) / 6
        }
        let a = weights(u), b = weights(v)
        var sum: Float = 0
        for r in 0..<4 {
            let row = min(d - 1, max(0, j + r - 1)) * w
            let q = SIMD4(p[row + min(w - 1, max(0, i - 1))], p[row + min(w - 1, i)], p[row + min(w - 1, i + 1)], p[row + min(w - 1, i + 2)])
            sum += b[r] * (q * a).sum()
        }
        return sum
    }

    /// Højdekurver set skråt fra luften. Det forreste dækker det bagved, og kammene får deres egen streg.
    func draw(_ k: Terrain.Key) -> CGImage? {
        // Tegnes i dobbelt størrelse og halveres til sidst, så stregerne bliver glatte
        let pw = k.width * k.scale * 2, ph = k.height * k.scale * 2, scale = Float(k.scale * 2)
        let levels = min(40, max(24, Float(k.height) / 5)), deep = 280
        let far: Float = 0.34, tall = Float(ph)
        // Ét gitterfelt er lige bredt på alle skærme. En bredere figur viser mere land, ikke et strakt land.
        let cell = max(tall / (k.height < 150 ? 54 : 74), 1.18 * Float(pw) / Float(Self.columns - 16))
        let left = 8 + 0.09 * Float(pw) / cell
        var ground = [Float](repeating: 0, count: pw * ph), depth = [Float](repeating: -1, count: pw * ph)

        h.withUnsafeBufferPointer { p in
            func column(_ px: Int, _ t: Float) -> Float {
                // Let perspektiv: det fjerne ligger tættere sammen, målt fra midten af billedet
                let s = 1.18 - 0.30 * t, mid = Float(pw) / 2
                return min(Float(Self.columns - 2), max(1, left + (mid + (Float(px) - mid) * s) / cell))
            }
            func base(_ t: Float) -> Float { tall * (far + (1 - far) * t) }
            // Højden vælges, så den højeste synlige top rammer den øverste kant
            var lift: Float = .infinity
            for px in stride(from: 0, to: pw, by: 2) {
                for r in 1..<deep {
                    let t = Float(r) / Float(deep), v = height(p, column(px, t), t * Float(Self.rows - 2))
                    if v > 0.02 { lift = min(lift, (base(t) - 0.75 * scale) / (v * (0.80 + 0.20 * t))) }
                }
            }
            guard lift.isFinite else { return }
            for px in 0..<pw {
                var top = tall, before: Float = 0, last: Float = 0
                for r in stride(from: deep, through: 1, by: -1) {
                    let t = Float(r) / Float(deep), v = height(p, column(px, t), t * Float(Self.rows - 2))
                    let y = base(t) - v * lift * (0.80 + 0.20 * t)
                    if y < top {
                        // Var landet skjult lige før, er kanten under os en kam
                        let hidden = r < deep && before > top + 0.4
                        let from = max(0, Int(y.rounded(.up))), to = min(ph, Int(top.rounded(.up)))
                        let span = max(top - y, 0.001)
                        if from < to {
                            for row in from..<to {
                                let i = row * pw + px, f = hidden || r == deep ? 0 : (Float(row) - y) / span
                                ground[i] = v + (last - v) * f
                                depth[i] = t
                            }
                        }
                        top = y
                    }
                    before = y
                    last = v
                }
            }
        }

        let ow = pw / 2, oh = ph / 2, clear = Float(k.clear) * scale
        var out = [UInt8](repeating: 0, count: ow * oh * 4)
        func ink(_ x: Int, _ y: Int) -> Float {
            let i = y * pw + x, here = depth[i], tone = ground[i], v = tone * levels
            guard here >= 0 else { return 0 }
            var gx: Float = 0, gy: Float = 0, crest = false
            func look(_ a: Int, _ ok: Bool, _ g: inout Float) {
                guard ok else { return }
                // Naboen er himmel eller meget længere væk: her er en kam
                if depth[a] < here - 0.05 { crest = true } else if depth[a] < here + 0.05 { g = max(g, abs(ground[a] * levels - v)) }
            }
            look(i - 1, x > 0, &gx); look(i + 1, x < pw - 1, &gx); look(i - pw, y > 0, &gy); look(i + pw, y < ph - 1, &gy)
            let slope = max((gx * gx + gy * gy).squareRoot(), 0.0001), near = v.rounded()
            var line = near < 1 ? 0 : max(0, min(1, scale * (Int(near) % 5 == 0 ? 0.46 : 0.29) + 0.5 - abs(v - near) / slope))
            // Ligger kurverne tættere end stregen er bred, dæmpes de i stedet for at flyde sammen
            line *= min(1, 0.5 / (slope * scale * 0.5)) * (0.16 + 0.84 * tone)
            return max(line, crest ? 0.10 + 0.9 * tone : 0)
        }
        for y in 0..<oh {
            // Ud i mørket forrest og dér, hvor der står tekst
            let below = min(1, (1 - Float(y) / Float(oh)) / 0.45)
            for x in 0..<ow {
                var a = (ink(2 * x, 2 * y) + ink(2 * x + 1, 2 * y) + ink(2 * x, 2 * y + 1) + ink(2 * x + 1, 2 * y + 1)) / 4 * below
                if clear > 0 { a *= max(0, min(1, (Float(pw) - clear - Float(2 * x)) / (36 * scale))) }
                let c = max(0, min(255, a * 255)), i = (y * ow + x) * 4
                out[i] = UInt8(c * 0.929); out[i + 1] = UInt8(c * 0.902); out[i + 2] = UInt8(c * 0.839); out[i + 3] = UInt8(c)
            }
        }
        guard let data = CGDataProvider(data: Data(out) as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return CGImage(width: ow, height: oh, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: ow * 4, space: space,
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: data, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }
}
