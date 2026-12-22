// Tegner app-ikonet: flyet i knoglehvid over én skarp kam på sort. Afstanden mellem dem er ideen (se DESIGN.md).
// Brug: icon <ud.png> <master|mac|small>
//   master  1024 px, fyldt og uden alfa (iOS runder selv hjørnerne)
//   mac     1024 px med macOS' faste plade (824 px) og margin
//   small   som mac, men med tykkere kam og større fly, til 16 og 32 px
import AppKit

let out = CommandLine.arguments[1], mode = CommandLine.arguments[2]
let master = mode == "master", small = mode == "small"
let bone = CGColor(srgbRed: 0xED / 255, green: 0xE6 / 255, blue: 0xD6 / 255, alpha: 1)
let black = CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1)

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

let info = master ? CGImageAlphaInfo.noneSkipLast : .premultipliedLast
let c = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: info.rawValue)!
let plate = master ? CGRect(x: 0, y: 0, width: 1024, height: 1024) : CGRect(x: 100, y: 100, width: 824, height: 824)
c.saveGState()
c.addPath(master ? CGPath(rect: plate, transform: nil) : CGPath(roundedRect: plate, cornerWidth: 185, cornerHeight: 185, transform: nil))
c.clip()
c.setFillColor(black)
c.fill(plate)
c.translateBy(x: plate.minX, y: plate.minY)
c.scaleBy(x: plate.width / 1024, y: plate.height / 1024)

c.setStrokeColor(bone)
c.setLineJoin(.miter)
if small {
    c.setLineWidth(56)
    c.addLines(between: [P(-40, 90), P(400, 130), P(700, 330), P(850, 140), P(1064, 90)])
} else {
    c.setLineWidth(22)
    c.move(to: P(-40, 120))
    c.addCurve(to: P(700, 400), control1: P(330, 140), control2: P(590, 220))
    c.addCurve(to: P(1064, 90), control1: P(770, 230), control2: P(900, 130))
}
c.strokePath()
c.setFillColor(bone)
c.addPath(small ? aircraft(center: P(515, 730), size: 184, degrees: 23) : aircraft(center: P(492, 735), size: 162, degrees: 23))
c.fillPath()
c.restoreGState()

if !master {
    // Tynd kant, så den sorte plade kan ses på en mørk Dock
    c.addPath(CGPath(roundedRect: plate.insetBy(dx: 2, dy: 2), cornerWidth: 183, cornerHeight: 183, transform: nil))
    c.setStrokeColor(CGColor(srgbRed: 0.24, green: 0.23, blue: 0.21, alpha: 1))
    c.setLineWidth(4)
    c.strokePath()
}
try! NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
