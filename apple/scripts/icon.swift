// Tegner lagene til app-ikonet: en handel som teknisk tegning. Feltet med 45 graders skravering er det, der kan tabes,
// den tykke streg er entry, og målepilen er afstanden til stoppet. Samme mål som mark() i scripts/make-icons.mjs (nettets ikoner).
// Brug: icon apple/icon/AppIcon.icon [forhåndsvisning.png]   (skriver Assets/*.svg). icon.json ved siden af styrer rækkefølge og bund og kan åbnes i Icon Composer.
import AppKit

let out = CommandLine.arguments[1], px: CGFloat = 1024
let size = (px * 0.62).rounded(), line = (size * 0.1).rounded(), thin = (size * 0.036).rounded(), gap = (size * 0.155).rounded()
let x0 = ((px - size) / 2).rounded(), end = x0 + size, top = x0 + line, h = end - top
// Pilens hoved har samme lige/ulige bredde som skaftet, så den er symmetrisk på hele punkter
var head = (size * 0.18).rounded()
if (head - thin).truncatingRemainder(dividingBy: 2) != 0 { head += 1 }
let mid = end - head / 2, right = end - head - (size * 0.07).rounded(), tip = (head * 1.05).rounded(), from = top + (line * 0.4).rounded()

func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGPath { CGPath(rect: CGRect(x: x, y: y, width: w, height: h), transform: nil) }
func shape(_ points: [(CGFloat, CGFloat)]) -> CGPath {
    let p = CGMutablePath()
    p.addLines(between: points.map { CGPoint(x: $0.0, y: $0.1) })
    p.closeSubpath()
    return p
}

// Kun udfyldte flader, så lagene ser ens ud i alle systemets udgaver (lys, mørk, tonet, klar). y tæller nedad som i SVG.
var trade = box(x0, top, right - x0, h).subtracting(box(x0 + thin, top, right - x0 - 2 * thin, h - thin))
for x in stride(from: x0 - h + gap / 2, to: right, by: gap) {
    let stroke = CGMutablePath()
    stroke.move(to: CGPoint(x: x - gap, y: end + gap))
    stroke.addLine(to: CGPoint(x: x + h + gap, y: top - gap))
    trade = trade.union(stroke.copy(strokingWithWidth: thin, lineCap: .butt, lineJoin: .miter, miterLimit: 10).intersection(box(x0, top, right - x0, h)))
}
let entry = box(x0, x0, size, line)
let dimension = box(mid - thin / 2, from + tip - 1, thin, end - from - 2 * tip + 2)
    .union(shape([(mid, from), (mid + head / 2, from + tip), (mid - head / 2, from + tip)]))
    .union(shape([(mid, end), (mid + head / 2, end - tip), (mid - head / 2, end - tip)]))
let layers = [("trade", trade), ("entry", entry), ("dimension", dimension)]

func svg(_ path: CGPath) -> String {
    var d = ""
    path.applyWithBlock { e in
        let n = [CGPathElementType.moveToPoint: 1, .addLineToPoint: 1, .addQuadCurveToPoint: 2, .addCurveToPoint: 3][e.pointee.type] ?? 0
        let points = (0..<n).map { String(format: "%.2f %.2f", e.pointee.points[$0].x, e.pointee.points[$0].y) }.joined(separator: " ")
        d += [CGPathElementType.moveToPoint: "M", .addLineToPoint: "L", .addQuadCurveToPoint: "Q", .addCurveToPoint: "C"][e.pointee.type].map { $0 + points } ?? "Z"
    }
    return "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1024\" height=\"1024\" viewBox=\"0 0 1024 1024\"><path fill=\"#FFFFFF\" d=\"\(d)\"/></svg>\n"
}
let assets = URL(fileURLWithPath: out).appendingPathComponent("Assets")
try! FileManager.default.createDirectory(at: assets, withIntermediateDirectories: true)
for (name, path) in layers { try! svg(path).write(to: assets.appendingPathComponent(name + ".svg"), atomically: true, encoding: .utf8) }

// Hele fladen uden systemets afrunding
if CommandLine.arguments.count > 2 {
    let c = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    c.translateBy(x: 0, y: px)
    c.scaleBy(x: 1, y: -1)
    c.setFillColor(CGColor(srgbRed: 6 / 255, green: 6 / 255, blue: 6 / 255, alpha: 1))
    c.fill(CGRect(x: 0, y: 0, width: px, height: px))
    c.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
    for (_, path) in layers { c.addPath(path); c.fillPath() }
    try! NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
}
