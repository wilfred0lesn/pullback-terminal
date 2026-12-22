// Tegner lagene til app-ikonet: flyet i knoglehvid, gulvet i orange og én skarp kam på sort. Afstanden mellem dem er ideen (se DESIGN.md).
// Brug: icon apple/icon/AppIcon.icon   (skriver Assets/*.svg). icon.json ved siden af styrer rækkefølge og bund og kan åbnes i Icon Composer.
import AppKit

let out = CommandLine.arguments[1]

func P(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x, y: y) }

/// Flyet set ovenfra med næsen mod højre: én slank ogive uden haleplan. Enhed: halvt vingefang = 1.
/// Øverste halvdel som kubiske kurver. Skal være den samme som AircraftMark i Shared/Theme/Aircraft.swift.
let start = P(2.34, 0)
let half: [(CGPoint, CGPoint, CGPoint)] = [
    (P(1.09, 0.14), P(-0.03, 0.30), P(-0.91, 0.62)),
    (P(-1.41, 0.80), P(-1.84, 0.92), P(-2.34, 1.00)),
    (P(-2.24, 0.60), P(-2.18, 0.30), P(-2.18, 0)),
]
func aircraft(center: CGPoint, size: Double, degrees: Double) -> CGPath {
    let wing = CGMutablePath()
    wing.move(to: start)
    for q in half { wing.addCurve(to: q.2, control1: q.0, control2: q.1) }
    wing.closeSubpath()
    var up = CGAffineTransform(translationX: center.x, y: center.y).rotated(by: degrees * .pi / 180).scaledBy(x: size, y: size)
    var down = up.scaledBy(x: 1, y: -1)
    return wing.copy(using: &up)!.union(wing.copy(using: &down)!)
}

/// Kammen fra kant til kant, og hvor dens spids ender
func ridge() -> CGPath {
    let p = CGMutablePath()
    p.move(to: P(-40, 120))
    p.addCurve(to: P(700, 400), control1: P(330, 140), control2: P(590, 220))
    p.addCurve(to: P(1064, 90), control1: P(770, 230), control2: P(900, 130))
    return p.copy(strokingWithWidth: 22, lineCap: .butt, lineJoin: .miter, miterLimit: 10)
}

// Kun udfyldte flader, så lagene ser ens ud i alle systemets udgaver (lys, mørk, tonet, klar)
func svg(_ path: CGPath, _ color: String) -> String {
    // SVG tæller nedad
    var flip = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 1024)
    var d = ""
    path.copy(using: &flip)!.applyWithBlock { e in
        let n = [CGPathElementType.moveToPoint: 1, .addLineToPoint: 1, .addQuadCurveToPoint: 2, .addCurveToPoint: 3][e.pointee.type] ?? 0
        let points = (0..<n).map { String(format: "%.2f %.2f", e.pointee.points[$0].x, e.pointee.points[$0].y) }.joined(separator: " ")
        d += [CGPathElementType.moveToPoint: "M", .addLineToPoint: "L", .addQuadCurveToPoint: "Q", .addCurveToPoint: "C"][e.pointee.type].map { $0 + points } ?? "Z"
    }
    return "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1024\" height=\"1024\" viewBox=\"0 0 1024 1024\"><path fill=\"\(color)\" d=\"\(d)\"/></svg>\n"
}
// Gulvstregen fylder også, så landet ligger lavere end i det gamle ikon, og flyet får luft under sig
var lower = CGAffineTransform(translationX: 0, y: -70)
let land = ridge().copy(using: &lower)!
// Gulvet ligger præcis på toppen af bjerget, som i figuren
let summit = land.boundingBoxOfPath.maxY
let floor = CGPath(rect: CGRect(x: -40, y: summit - 9, width: 1104, height: 18), transform: nil)
let assets = URL(fileURLWithPath: out).appendingPathComponent("Assets")
try! FileManager.default.createDirectory(at: assets, withIntermediateDirectories: true)
for (name, art) in [("terrain", svg(land, "#EDE6D6")), ("floor", svg(floor, "#FF5A1F")), ("aircraft", svg(aircraft(center: P(500, 715), size: 152, degrees: 23), "#EDE6D6"))] {
    try! art.write(to: assets.appendingPathComponent(name + ".svg"), atomically: true, encoding: .utf8)
}
