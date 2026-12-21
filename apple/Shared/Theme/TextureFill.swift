// Textured progress fills. macOS 14+ / iOS 17+. No Metal, no dependencies.
//
//   VStack { Text("TRADING DAY").textureProtected(ink) ... }
//       .padding(14)
//       .texturedTile(.grain, fill: 0.62, tint: slate)
//
// Pixels are computed on the CPU in linear light at the exact device scale, then shown as a CGImage.
// At rest it is one cached still image. It moves for 0.7 s on first appearance and when `fill` changes.
import SwiftUI
import simd
import Dispatch

enum FillTexture: UInt32, Hashable, Sendable { case grain = 11, liquid = 23, bands = 37 }

// MARK: - Text protection

struct ProtectedText { let bounds: Anchor<CGRect>; let color: Color }

struct ProtectedTextKey: PreferenceKey {
    static var defaultValue: [ProtectedText] { [] }
    static func reduce(value: inout [ProtectedText], nextValue: () -> [ProtectedText]) { value += nextValue() }
}

extension View {
    /// Paints this text in `color` and tells the texture behind it to stay dark enough for 4.5:1.
    func textureProtected(_ color: Color) -> some View {
        foregroundStyle(color)
            .anchorPreference(key: ProtectedTextKey.self, value: .bounds) { [ProtectedText(bounds: $0, color: color)] }
    }

    /// Dark rounded tile whose background fills from the left with a texture.
    func texturedTile(_ texture: FillTexture, fill: Double, tint: Color, radius: CGFloat = 16,
                      settles: Bool = true) -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity)
            .backgroundPreferenceValue(ProtectedTextKey.self) { items in
                GeometryReader { geo in
                    TextureFill(texture: texture, fill: fill, tint: tint, settles: settles,
                                protected: items.map { (geo[$0.bounds], $0.color) })
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous)
                .strokeBorder(.white.opacity(0.06), lineWidth: 1))
    }
}

// MARK: - View

/// Shows the still image and runs the short settle. Reduce Motion: jumps straight to the still image.
struct TextureFill: View {
    var texture: FillTexture
    var fill: Double
    var tint: Color
    var settles = true
    var protected: [(rect: CGRect, color: Color)] = []

    /// Nil means "at rest on `fill`", so snapshots and ImageRenderer always get the final picture.
    @State private var shown: Double?
    @State private var appeared = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    static let settle = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.7)

    var body: some View {
        TextureFrame(shown: shown ?? fill, target: fill, texture: texture, tint: tint, protected: protected)
            .onAppear {
                guard !appeared else { return }
                appeared = true
                guard settles, !reduceMotion else { return }
                shown = max(fill - 0.14, fill * 0.5)
                // The start value must be committed before the animated change.
                Task { @MainActor in withAnimation(Self.settle) { shown = fill } }
            }
            .onChange(of: fill) { old, new in
                // Small live ticks move without animation, so a ticking price never causes constant motion.
                if settles, !reduceMotion, abs(new - (shown ?? old)) >= 0.005 {
                    if shown == nil { shown = old }
                    withAnimation(Self.settle) { shown = new }
                } else {
                    shown = new
                }
            }
    }
}

private struct TextureFrame: View, Animatable {
    var shown: Double
    var target: Double
    var texture: FillTexture
    var tint: Color
    var protected: [(rect: CGRect, color: Color)]

    nonisolated var animatableData: Double { get { shown } set { shown = newValue } }

    @Environment(\.self) private var environment
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        GeometryReader { geo in
            let spec = makeSpec(geo.size)
            if spec.width > 0, spec.height > 0 {
                // Drift is tied to the distance left, so it eases out with the fill and ends on the still image.
                let left = Float(target - shown)
                picture(abs(left) < 0.0001 ? TextureCache.shared.image(spec) : spec.render(drift: left * 9), spec)
            }
        }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }

    @ViewBuilder private func picture(_ image: CGImage?, _ spec: TextureSpec) -> some View {
        if let image { Image(decorative: image, scale: CGFloat(spec.scale)).interpolation(.none) }
    }

    private func makeSpec(_ size: CGSize) -> TextureSpec {
        let c = tint.resolve(in: environment)
        return TextureSpec(
            texture: texture,
            width: Int((size.width * displayScale).rounded(.up)),
            height: Int((size.height * displayScale).rounded(.up)),
            scale: Float(displayScale),
            fill: Float(min(max(shown, 0), 1)),
            tint: SIMD3(c.linearRed, c.linearGreen, c.linearBlue),
            zones: protected.map { item in
                let t = item.color.resolve(in: environment)
                let lum = TextureMath.luminance(SIMD3(t.linearRed, t.linearGreen, t.linearBlue))
                // 4.75 instead of 4.5 leaves room for dithering and 8-bit rounding.
                return .init(x0: Float(item.rect.minX), y0: Float(item.rect.minY),
                             x1: Float(item.rect.maxX), y1: Float(item.rect.maxY),
                             cap: max((lum + 0.05) / 4.75 - 0.05, 0.012))
            })
    }
}

@MainActor private final class TextureCache {
    static let shared = TextureCache()
    private var images: [TextureSpec: CGImage] = [:]
    private var order: [TextureSpec] = []

    func image(_ spec: TextureSpec) -> CGImage? {
        if let hit = images[spec] { return hit }
        guard let made = spec.render() else { return nil }
        images[spec] = made
        order.append(spec)
        if order.count > 10 { images[order.removeFirst()] = nil }
        return made
    }
}

// MARK: - Math

enum TextureMath {
    static func luminance(_ c: SIMD3<Float>) -> Float { 0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z }

    @inline(__always) static func hash(_ x: Int, _ y: Int, _ seed: UInt32) -> Float {
        var h = UInt32(truncatingIfNeeded: x) &* 0x9E37_79B1
        h ^= UInt32(truncatingIfNeeded: y) &* 0x85EB_CA77
        h ^= seed &* 0xC2B2_AE3D
        h ^= h >> 15; h = h &* 0x2C1B_3C6D
        h ^= h >> 12; h = h &* 0x297A_2D39
        h ^= h >> 15
        return Float(h >> 8) * (1 / 16_777_216)
    }

    @inline(__always) static func smooth(_ a: Float, _ b: Float, _ x: Float) -> Float {
        let t = min(max((x - a) / (b - a), 0), 1)
        return t * t * (3 - 2 * t)
    }

    /// Smooth value noise, 0...1.
    @inline(__always) static func noise(_ x: Float, _ y: Float, _ seed: UInt32) -> Float {
        let fx = x.rounded(.down), fy = y.rounded(.down)
        let ix = Int(fx), iy = Int(fy)
        var u = x - fx, v = y - fy
        u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
        let a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed)
        let c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed)
        return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v
    }

    static func toLab(_ c: SIMD3<Float>) -> SIMD3<Float> {
        let l = cbrtf(0.41222147 * c.x + 0.53633254 * c.y + 0.05144599 * c.z)
        let m = cbrtf(0.21190350 * c.x + 0.68069955 * c.y + 0.10739696 * c.z)
        let s = cbrtf(0.08830246 * c.x + 0.28171884 * c.y + 0.62997870 * c.z)
        return SIMD3(0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
                     1.97799850 * l - 2.42859221 * m + 0.45059371 * s,
                     0.02590404 * l + 0.78277177 * m - 0.80867577 * s)
    }

    static func fromLab(_ c: SIMD3<Float>) -> SIMD3<Float> {
        let l = c.x + 0.39633778 * c.y + 0.21580376 * c.z
        let m = c.x - 0.10556135 * c.y - 0.06385417 * c.z
        let s = c.x - 0.08948418 * c.y - 1.29148555 * c.z
        let q = SIMD3(l * l * l, m * m * m, s * s * s)
        let rgb = SIMD3(4.07674166 * q.x - 3.30771159 * q.y + 0.23096993 * q.z,
                        -1.26843800 * q.x + 2.60975740 * q.y - 0.34131940 * q.z,
                        -0.00419609 * q.x - 0.70341861 * q.y + 1.70761470 * q.z)
        return simd_clamp(rgb, SIMD3(repeating: 0), SIMD3(repeating: 1))
    }

    /// Linear 0...1 to sRGB 0...255, 4096 steps with interpolation done by the caller's dither.
    static let encode: [Float] = (0...4096).map { i in
        // The table is indexed by the square root, so dark tones get most of the steps.
        let r = Float(i) / 4096, v = r * r
        return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * powf(v, 1 / 2.4) - 0.055)
    }
}

// MARK: - Raster

struct TextureSpec: Hashable, Sendable {
    struct Zone: Hashable, Sendable { var x0, y0, x1, y1, cap: Float }

    var texture: FillTexture
    var width: Int
    var height: Int
    var scale: Float
    var fill: Float
    var tint: SIMD3<Float>
    var zones: [Zone] = []

    private var w: Float { Float(width) / scale }
    private var h: Float { Float(height) / scale }
    private var front: Float { fill * w }
    /// Shrinks the ragged front near 0 and 100 % so empty is empty and full is full.
    private var ease: Float { min(1, min(fill, 1 - fill) / 0.12) }
    private var reach: Float {
        switch texture {
        case .grain: min(max(w * 0.20, 30), 90) * (0.35 + 0.65 * ease)
        case .liquid: min(max(h * 0.11, 7), 15) * ease
        case .bands: min(max(w * 0.11, 16), 46) * ease
        }
    }

    /// `drift` shifts waves, grains and band ends a little during the settle. 0 is the still image.
    func render(drift: Float = 0) -> CGImage? {
        guard width > 0, height > 0, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        let width = width, height = height
        var pixels = [UInt32](repeating: 0, count: width * height)
        let ramp = makeRamp(), darker = zones.isEmpty ? [] : makeDimTable(ramp)
        pixels.withUnsafeMutableBufferPointer { buffer in
            // Rows are independent and never overlap, so the threads cannot write to the same pixel.
            nonisolated(unsafe) let out = buffer
            let chunk = 24
            DispatchQueue.concurrentPerform(iterations: (height + chunk - 1) / chunk) { part in
                var row = [Float](repeating: 0, count: width)
                row.withUnsafeMutableBufferPointer { row in
                    ramp.withUnsafeBufferPointer { ramp in
                        darker.withUnsafeBufferPointer { darker in
                            TextureMath.encode.withUnsafeBufferPointer { encode in
                                for y in part * chunk..<min((part + 1) * chunk, height) {
                                    switch texture {
                                    case .grain: grain(y, drift, row)
                                    case .liquid: liquid(y, drift, row)
                                    case .bands: bands(y, drift, row)
                                    }
                                    shade(y, row, ramp, darker, encode, out)
                                }
                            }
                        }
                    }
                }
            }
        }
        let data = pixels.withUnsafeBytes { Data($0) }
        guard let provider = CGDataProvider(data: data as CFData) else { return nil }
        let info = CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipFirst.rawValue
            | CGBitmapInfo.byteOrder32Little.rawValue)
        return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32,
                       bytesPerRow: width * 4, space: space, bitmapInfo: info, provider: provider,
                       decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    }

    /// 0 is the empty tile, 1 the brightest tip. Interpolated in OKLab, stored as linear light.
    private func makeRamp() -> [SIMD3<Float>] {
        let base = TextureMath.toLab(SIMD3(0.0070, 0.0070, 0.0080)) // #141416
        let ink = TextureMath.toLab(tint)
        let empty = base + (ink - base) * 0.05
        let deep = SIMD3(ink.x * 0.52, ink.y * 0.68, ink.z * 0.68)
        let light = SIMD3(ink.x + (1 - ink.x) * 0.62, ink.y * 0.60, ink.z * 0.60)
        let stops: [(Float, SIMD3<Float>)] = [(0, empty), (0.30, deep), (0.72, ink), (1, light)]
        return (0...512).map { i in
            let t = Float(i) / 512
            let k = t < 0.30 ? 0 : (t < 0.72 ? 1 : 2)
            let u = (t - stops[k].0) / (stops[k + 1].0 - stops[k].0)
            return TextureMath.fromLab(stops[k].1 + (stops[k + 1].1 - stops[k].1) * u)
        }
    }

    /// Brightest ramp colour that does not exceed a luminance; indexed by its square root.
    private func makeDimTable(_ ramp: [SIMD3<Float>]) -> [SIMD3<Float>] {
        var k = 0
        return (0..<512).map { i in
            let target = Float(i * i) / (512 * 512)
            while k < 511, TextureMath.luminance(ramp[k + 1]) <= target { k += 1 }
            let a = TextureMath.luminance(ramp[k]), b = TextureMath.luminance(ramp[k + 1])
            guard b > a else { return ramp[k] }
            return ramp[k] + (ramp[k + 1] - ramp[k]) * min(max((target - a) / (b - a), 0), 1)
        }
    }

    // MARK: Textures. Each writes intensity 0...1 for one pixel row. Units are points.

    private func grain(_ y: Int, _ time: Float, _ out: UnsafeMutableBufferPointer<Float>) {
        let cell = max(1, Int((scale * 0.6).rounded())) // 1 px at 2x, 2 px at 3x: always whole pixels
        let cy = y / cell, py = Float(cy * cell) / scale
        let reach = reach, front = front, inv = 1 / scale
        for x in 0..<width {
            if x % cell != 0 { out[x] = out[x - 1]; continue } // one grain covers whole cells
            let cx = x / cell, px = Float(x) * inv
            if px > front + reach * 2.6 { out[x] = 0; continue }
            let dust = TextureMath.noise(px / 15, py / 11, 3) - 0.5
            let wisp = TextureMath.noise(px / 42, py / 12, 5) - 0.5
            let s = (px - front) / reach + dust * 0.55 + wisp * 0.75 * ease
            var keep = 1 - TextureMath.smooth(-1.0, 0.75, s)
            keep = keep * keep * (3 - 2 * keep) + 0.035 * (1 - TextureMath.smooth(0.2, 1.5, s)) * ease
            if fill >= 0.999 { keep = 1 } else if fill <= 0.001 { keep = 0 }
            var pick = TextureMath.hash(cx, cy, 17)
            if time != 0 {
                // Single grains swap in and out while the front settles.
                let phase = 6.2832 * TextureMath.hash(cx, cy, 71)
                pick += 0.10 * (sinf(time * 2 + phase) - sinf(phase))
            }
            guard pick < keep else { out[x] = 0; continue }
            let tone = TextureMath.hash(cx, cy, 29)
            let cloud = TextureMath.noise(px / 34, py / 22, 8) * 0.6 + TextureMath.noise(px / 13, py / 10, 9) * 0.4
            let spark: Float = tone > 0.965 ? 0.20 : 0
            let lift = 0.34 * TextureMath.smooth(-2.6, 0.5, s)
            out[x] = 0.29 + (cloud - 0.5) * 0.20 + (tone - 0.5) * 0.26 + spark + lift
        }
    }

    private func liquid(_ y: Int, _ time: Float, _ out: UnsafeMutableBufferPointer<Float>) {
        let py = Float(y) / scale, v = py / h, inv = 1 / scale
        func wave(_ t: Float) -> Float {
            reach * (0.62 * sinf(6.2832 * (v * 0.8 + 0.62) + t * 0.55)
                + 0.32 * sinf(6.2832 * (v * 1.55 + 0.32) - t * 0.8)
                + 0.08 * sinf(6.2832 * (v * 3.1 + 0.7) + t * 1.1))
        }
        let edge = front + wave(time)
        let depth = max(front * 0.42, 24)
        let empty = fill <= 0.001
        /// Two warped, rotated noises: no axis-aligned lattice shows through.
        func currents(_ px: Float) -> (Float, Float) {
            let u = px * 0.8 + py * 0.6, k = py * 0.8 - px * 0.6
            let warp = TextureMath.noise(u / 58, k / 58, 47) - 0.5
            let swirl = TextureMath.noise(u / 74 + warp * 1.3, k / 50 - warp, 41) - 0.5
            return (swirl, TextureMath.noise(k / 40 + warp * 1.6, u / 64 + swirl, 43) - 0.5)
        }
        let stride = 4
        var next = 0, swirl0: Float = 0, swirl1: Float = 0, fine0: Float = 0, fine1: Float = 0
        for x in 0..<width {
            let px = (Float(x) + 0.5) * inv
            let q = edge - px
            let cover = min(max(q * scale + 0.5, 0), 1)
            guard cover > 0, !empty else { out[x] = 0; continue }
            // The noise is very smooth, so it is sampled every fourth pixel and interpolated.
            if x >= next {
                (swirl0, fine0) = next == 0 ? currents(px) : (swirl1, fine1)
                (swirl1, fine1) = currents(px + Float(stride) * inv)
                next = x + stride
            }
            let mix = 1 - Float(next - x) / Float(stride)
            let swirl = swirl0 + (swirl1 - swirl0) * mix, fine = fine0 + (fine1 - fine0) * mix
            let body = expf(-(max(q, 0) / depth) * (1 + swirl * 0.7))
            // Soft light folds that echo the front and fade with depth.
            let fold = sinf(q * 0.17 + swirl * 5) * 0.045 * expf(-q / 60) * TextureMath.smooth(3, 16, q)
            let rim = 0.26 * expf(-q / 1.6) + 0.10 * expf(-q / 7)
            out[x] = cover * (0.12 + 0.56 * body + fine * 0.10 + fold + rim)
        }
    }

    private func bands(_ y: Int, _ time: Float, _ out: UnsafeMutableBufferPointer<Float>) {
        let rows = max(6, Int((h / min(max(h / 13, 5), 9)).rounded()))
        let pos = (Float(y) + 0.5) / Float(height) * Float(rows)
        let r = min(Int(pos), rows - 1), frac = pos - Float(r)
        let near = frac < 0.5 ? r - 1 : r + 1
        let inv = 1 / scale, full = fill >= 0.999, empty = fill <= 0.001
        func end(_ i: Int, _ t: Float) -> Float {
            let a = TextureMath.hash(i, 1, 53) - 0.5, b = TextureMath.noise(Float(i) / 2.6, 0.5, 59) - 0.5
            let step = max(reach / 4, 0.01)
            let offset = ((a * 1.1 + b * 1.3) * reach / step).rounded() * step
            // During the settle each row trails by its own amount.
            let drift = -t * 7 * ease * TextureMath.hash(i, 2, 61)
            return ((front + offset) * scale).rounded() * inv + drift
        }
        struct Row { var end, tone, length, ghost: Float }
        func row(_ i: Int) -> Row {
            return Row(end: end(i, time),
                       tone: TextureMath.hash(i, 4, 73), length: 26 + 70 * TextureMath.hash(i, 5, 79),
                       ghost: ((0.25 + TextureMath.hash(i, 6, 83)) * reach * scale).rounded() * inv)
        }
        func level(_ k: Row, _ q: Float) -> Float {
            let glow = expf(-q / k.length)
            return 0.13 + 0.17 * k.tone + (0.42 + 0.22 * k.tone) * glow
        }
        let a = row(r), b = row(near)
        let mix = abs(frac - 0.5) // 0 in the middle of a row, 0.5 at its edge
        let sheen = 0.07 * (0.5 - frac)
        for x in 0..<width {
            let px = (Float(x) + 0.5) * inv
            let q = a.end - px
            if empty { out[x] = 0; continue }
            if full { out[x] = level(a, max(w - px, 0)) + sheen; continue }
            let cover = min(max(q * scale + 0.5, 0), 1)
            // A dim step ahead of each row gives the front depth.
            let ghost = min(max((q + a.ghost) * scale + 0.5, 0), 1) * 0.075
            guard cover > 0 else { out[x] = ghost; continue }
            let own = level(a, max(q, 0))
            let qb = b.end - px
            // Rows are sharp at the front and melt together further back.
            let melt = TextureMath.smooth(4, 90, min(q, qb)) * TextureMath.smooth(0, 0.5, mix)
            let other = level(b, max(qb, 0))
            let tip = 0.10 * expf(-max(q, 0) / 2)
            out[x] = ghost + cover * (own + (other - own) * melt * 0.5 + sheen + tip - ghost)
        }
    }

    // MARK: Shading: ramp, text protection, sRGB, dither

    private func shade(_ y: Int, _ row: UnsafeMutableBufferPointer<Float>,
                       _ ramp: UnsafeBufferPointer<SIMD3<Float>>, _ dim: UnsafeBufferPointer<SIMD3<Float>>,
                       _ encode: UnsafeBufferPointer<Float>,
                       _ out: UnsafeMutableBufferPointer<UInt32>) {
        let inv = 1 / scale, py = (Float(y) + 0.5) * inv, feather = min(max(h * 0.30, 22), 40)
        let near = zones.filter { py > $0.y0 - feather && py < $0.y1 + feather }
        var o = y * width
        for x in 0..<width {
            let t = min(max(row[x], 0), 1) * 512
            let i = min(Int(t), 511)
            var c = ramp[i] + (ramp[i + 1] - ramp[i]) * (t - Float(i))
            if !near.isEmpty {
                let px = (Float(x) + 0.5) * inv
                var limit = Float.infinity
                for z in near {
                    let dx = max(z.x0 - 2 - px, px - z.x1 - 2, 0), dy = max(z.y0 - 1 - py, py - z.y1 - 1, 0)
                    let far = TextureMath.smooth(0, feather, (dx * dx * 0.6 + dy * dy).squareRoot())
                    if far < 1 { limit = min(limit, z.cap / (1 - far)) }
                }
                if limit < .infinity {
                    // Soft limiter: dark tones pass, bright tones approach the cap but never cross it.
                    let lum = TextureMath.luminance(c)
                    let k = lum / limit
                    if k > 0.01 {
                        // Walk down the ramp instead of scaling, so pale tips turn to tint and not to grey.
                        let j = min((limit * (1 - expf(-k))).squareRoot() * 512, 511)
                        c = dim[Int(j)]
                    }
                }
            }
            let d = TextureMath.hash(x, y, 97)
            let s = (c.squareRoot() * 4096)
            let r = UInt32(min(encode[Int(s.x)] + d, 255))
            let g = UInt32(min(encode[Int(s.y)] + d, 255))
            let b = UInt32(min(encode[Int(s.z)] + d, 255))
            out[o] = 0xFF00_0000 | r << 16 | g << 8 | b
            o += 1
        }
    }
}
