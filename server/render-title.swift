import AppKit
import Foundation

// Usage: render-title <output.png> <width> <height> <fontSize> <textHex> <bgEnabled 0|1> <bgHex> <posX> <posY> <opacity 0..1> <textFilePath>
let args = CommandLine.arguments
guard args.count >= 12 else {
    fputs("Usage: render-title out.png w h fontSize textHex bgEnabled bgHex posX posY opacity textFile\n", stderr)
    exit(1)
}

let outPath = args[1]
let width = Int(args[2]) ?? 1080
let height = Int(args[3]) ?? 1920
let fontSize = CGFloat(Double(args[4]) ?? 56)
let textHex = args[5]
let bgEnabled = args[6] == "1"
let bgHex = args[7]
let posX = CGFloat(Double(args[8]) ?? 0)
let posY = CGFloat(Double(args[9]) ?? 0)
let opacity = CGFloat(Double(args[10]) ?? 1.0)
let textFile = args[11]

let text = (try? String(contentsOfFile: textFile, encoding: .utf8)) ?? "Title"

func colorFromHex(_ hex: String, alpha: CGFloat = 1.0) -> NSColor {
    var clean = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if clean.hasPrefix("#") { clean.removeFirst() }
    var rgb: UInt64 = 0
    Scanner(string: clean).scanHexInt64(&rgb)
    let r = CGFloat((rgb >> 16) & 0xFF) / 255.0
    let g = CGFloat((rgb >> 8) & 0xFF) / 255.0
    let b = CGFloat(rgb & 0xFF) / 255.0
    return NSColor(calibratedRed: r, green: g, blue: b, alpha: alpha)
}

guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: width,
    pixelsHigh: height,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .calibratedRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
) else {
    fputs("Failed to create bitmap\n", stderr)
    exit(1)
}

NSGraphicsContext.saveGraphicsState()
guard let ctx = NSGraphicsContext(bitmapImageRep: rep) else {
    fputs("Failed to create graphics context\n", stderr)
    exit(1)
}
NSGraphicsContext.current = ctx
NSColor.clear.setFill()
NSRect(x: 0, y: 0, width: width, height: height).fill()

let paragraph = NSMutableParagraphStyle()
paragraph.alignment = .center
paragraph.lineSpacing = fontSize * 0.2

let shadow = NSShadow()
shadow.shadowColor = NSColor(calibratedRed: 0, green: 0, blue: 0, alpha: 0.85 * opacity)
shadow.shadowOffset = NSSize(width: 0, height: -2)
shadow.shadowBlurRadius = 6

let font = NSFont.systemFont(ofSize: fontSize, weight: .bold)
let attrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: colorFromHex(textHex, alpha: opacity),
    .paragraphStyle: paragraph,
    .shadow: shadow,
]

let attrStr = NSAttributedString(string: text, attributes: attrs)
let maxW = CGFloat(width) * 0.88
let bounds = attrStr.boundingRect(
    with: NSSize(width: maxW, height: CGFloat(height) * 0.8),
    options: [.usesLineFragmentOrigin, .usesFontLeading]
)

let padX: CGFloat = 28
let padY: CGFloat = 16
let boxW = ceil(bounds.width) + padX * 2
let boxH = ceil(bounds.height) + padY * 2

// macOS CoreGraphics Y=0 is bottom; CSS posY positive is DOWN, so subtract posY!
let centerX = CGFloat(width) / 2.0 + posX
let centerY = CGFloat(height) / 2.0 - posY
let boxRect = NSRect(x: centerX - boxW / 2.0, y: centerY - boxH / 2.0, width: boxW, height: boxH)

if bgEnabled {
    let bgPath = NSBezierPath(roundedRect: boxRect, xRadius: 14, yRadius: 14)
    colorFromHex(bgHex, alpha: 0.68 * opacity).setFill()
    bgPath.fill()
}

let textRect = NSRect(
    x: centerX - ceil(bounds.width) / 2.0,
    y: centerY - ceil(bounds.height) / 2.0,
    width: ceil(bounds.width),
    height: ceil(bounds.height)
)
attrStr.draw(in: textRect)

NSGraphicsContext.restoreGraphicsState()

guard let pngData = rep.representation(using: .png, properties: [:]) else {
    fputs("Failed to encode PNG\n", stderr)
    exit(1)
}
try pngData.write(to: URL(fileURLWithPath: outPath))
