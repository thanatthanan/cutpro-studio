import AppKit
import Foundation

// Usage: render-title <output.png> <width> <height> <style.json>
// style.json: { text, fontSize, color, fontWeight, fontFamily, italic, align, letterSpacing, lineHeight,
//   gradientEnabled, gradientColor, strokeEnabled, strokeColor, strokeWidth,
//   shadowEnabled, shadowColor, shadowBlur, shadowOffsetX, shadowOffsetY, shadowOpacity,
//   bgEnabled, bgColor, bgOpacity, bgRadius, bgPadding, boxBorderEnabled, boxBorderColor, boxBorderWidth,
//   posX, posY, rotation, opacity }  — ค่าที่เป็นขนาด (px) ถูกคูณ scale ของคลิปมาแล้วจากฝั่ง server (ดู titleStyle.mjs)
//
// render-title --measure <width> <height>  อ่าน [style.json, …] จาก stdin แล้วบอกว่าแต่ละข้อความจะวาดตรงไหน โดยไม่วาด
let args = CommandLine.arguments

// render-title --list-fonts → JSON รายชื่อตระกูลฟอนต์ในเครื่อง [{family, thai, styles}]
if args.count >= 2 && args[1] == "--list-fonts" {
    let fm = NSFontManager.shared
    let thaiChar = Unicode.Scalar(0x0E01)!
    var out: [[String: Any]] = []
    for fam in fm.availableFontFamilies {
        if fam.hasPrefix(".") || fam.contains("Braille") || fam == "LastResort" { continue }
        let members = fm.availableMembers(ofFontFamily: fam) ?? []
        guard let first = members.first, let psName = first[0] as? String,
              let font = NSFont(name: psName, size: 12) else { continue }
        // ข้ามฟอนต์สัญลักษณ์ที่ไม่มีตัวอักษรละตินพื้นฐาน
        let cs = font.coveredCharacterSet
        if !cs.contains(Unicode.Scalar(0x41)!) && !cs.contains(thaiChar) { continue }
        let styles = members.compactMap { $0.count > 1 ? $0[1] as? String : nil }
        out.append(["family": fam, "thai": cs.contains(thaiChar), "styles": styles])
    }
    let data = try JSONSerialization.data(withJSONObject: out)
    FileHandle.standardOutput.write(data)
    exit(0)
}

let measuring = args.count >= 4 && args[1] == "--measure"
guard measuring || args.count >= 5 else {
    fputs("Usage: render-title out.png w h style.json\n", stderr)
    exit(1)
}

let width = Int(args[2]) ?? 1080
let height = Int(args[3]) ?? 1920
var style: [String: Any] = [:]

func num(_ k: String, _ d: Double) -> CGFloat {
    if let v = style[k] as? NSNumber { return CGFloat(v.doubleValue) }
    if let s = style[k] as? String, let v = Double(s) { return CGFloat(v) }
    return CGFloat(d)
}
func bool(_ k: String, _ d: Bool) -> Bool { (style[k] as? Bool) ?? ((style[k] as? NSNumber)?.boolValue ?? d) }
func str(_ k: String, _ d: String) -> String { (style[k] as? String) ?? d }

func colorFromHex(_ hex: String, alpha: CGFloat = 1.0) -> NSColor {
    var clean = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if clean.hasPrefix("#") { clean.removeFirst() }
    var rgb: UInt64 = 0
    Scanner(string: String(clean.prefix(6))).scanHexInt64(&rgb)
    let r = CGFloat((rgb >> 16) & 0xFF) / 255.0
    let g = CGFloat((rgb >> 8) & 0xFF) / 255.0
    let b = CGFloat(rgb & 0xFF) / 255.0
    return NSColor(calibratedRed: r, green: g, blue: b, alpha: alpha)
}

/// ฟอนต์ ขนาด และตำแหน่งของข้อความใน style ปัจจุบัน ใช้ทั้งตอนวาดและตอนวัด ผลตรวจก่อน Export จึงตรงกับไฟล์จริง
struct Layout {
    let text: String
    let fontSize: CGFloat
    let font: NSFont
    let base: [NSAttributedString.Key: Any]
    let textW: CGFloat
    let textH: CGFloat
    let center: NSPoint
    let boxRect: NSRect
    let textRect: NSRect
}

func layoutTitle() -> Layout {
    let text = str("text", "Title")
    let fontSize = max(4, num("fontSize", 64))
    let bold = str("fontWeight", "bold") == "bold"
    let italic = bool("italic", false)
    let family = str("fontFamily", "")
    let alignName = str("align", "center")
    let lineHeight = max(0.6, num("lineHeight", 1.25))

    var font: NSFont = bold ? NSFont.systemFont(ofSize: fontSize, weight: .bold) : NSFont.systemFont(ofSize: fontSize, weight: .regular)
    if !family.isEmpty {
        var traits: NSFontTraitMask = []
        if bold { traits.insert(.boldFontMask) }
        if italic { traits.insert(.italicFontMask) }
        if let f = NSFontManager.shared.font(withFamily: family, traits: traits, weight: bold ? 9 : 5, size: fontSize) {
            font = f
        } else if let f = NSFontManager.shared.font(withFamily: family, traits: [], weight: bold ? 9 : 5, size: fontSize) {
            font = f
        }
    }
    if italic && !NSFontManager.shared.traits(of: font).contains(.italicFontMask) {
        font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask)
    }
    // ฟอนต์ที่ไม่มีตัวเอียงจริง → เอียงด้วย obliqueness ให้เหมือน CSS (synthetic italic)
    let needsOblique = italic && !NSFontManager.shared.traits(of: font).contains(.italicFontMask)

    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = alignName == "left" ? .left : (alignName == "right" ? .right : .center)
    paragraph.lineHeightMultiple = lineHeight / 1.2
    var base: [NSAttributedString.Key: Any] = [.font: font, .paragraphStyle: paragraph, .kern: num("letterSpacing", 0)]
    if needsOblique { base[.obliqueness] = 0.2 }

    let bounds = NSAttributedString(string: text, attributes: base).boundingRect(
        with: NSSize(width: CGFloat(width) * 0.88, height: CGFloat(height) * 0.9),
        options: [.usesLineFragmentOrigin, .usesFontLeading]
    )
    let textW = ceil(bounds.width)
    let textH = ceil(bounds.height)

    let padX: CGFloat = bool("bgEnabled", false) || bool("boxBorderEnabled", false) ? num("bgPadding", 24) : 0
    let padY: CGFloat = padX * 0.45
    let boxW = textW + padX * 2
    let boxH = textH + padY * 2

    // CoreGraphics Y=0 อยู่ล่าง; posY ของ CSS บวก = ลง จึงต้องลบ
    let centerX = CGFloat(width) / 2.0 + num("posX", 0)
    let centerY = CGFloat(height) / 2.0 - num("posY", 0)
    // เผื่อความกว้าง/สูงเล็กน้อย กันข้อความตัดบรรทัดเอง
    let slackW: CGFloat = 12
    return Layout(
        text: text, fontSize: fontSize, font: font, base: base, textW: textW, textH: textH, center: NSPoint(x: centerX, y: centerY),
        boxRect: NSRect(x: centerX - boxW / 2.0, y: centerY - boxH / 2.0, width: boxW, height: boxH),
        textRect: NSRect(
            x: centerX - textW / 2.0 - slackW / 2.0,
            y: centerY - textH / 2.0 - fontSize * 0.25,
            width: textW + slackW,
            height: textH + fontSize * 0.5
        )
    )
}

/// บรรทัดของข้อความในกรอบนี้: ข้อความ กรอบ (นับจากมุมบนซ้ายของ textRect) และจุดเริ่มของเส้นฐาน
/// ใช้ TextKit 2 เพราะวางบรรทัดตรงกับ draw(in:) แม้ตัวไทยมาจากฟอนต์สำรอง ส่วน NSLayoutManager คลาดแนวตั้งราว 12% ของขนาดฟอนต์
func rows(of t: Layout) -> [(text: NSAttributedString, frame: NSRect, baseline: NSPoint)] {
    let container = NSTextContainer(size: NSSize(width: t.textRect.width, height: 0))
    container.lineFragmentPadding = 0
    let content = NSTextContentStorage()
    let lm = NSTextLayoutManager()
    lm.textContainer = container
    content.addTextLayoutManager(lm)
    content.attributedString = NSAttributedString(string: t.text, attributes: t.base)
    var out: [(text: NSAttributedString, frame: NSRect, baseline: NSPoint)] = []
    lm.enumerateTextLayoutFragments(from: nil, options: .ensuresLayout) { block in
        for line in block.textLineFragments {
            let frame = line.typographicBounds.offsetBy(dx: block.layoutFragmentFrame.minX, dy: block.layoutFragmentFrame.minY)
            out.append((line.attributedString.attributedSubstring(from: line.characterRange), frame, NSPoint(x: frame.minX + line.glyphOrigin.x, y: frame.minY + line.glyphOrigin.y)))
        }
        return true
    }
    return out
}

/// เอียงรอบกลางข้อความแบบเดียวกับจอพรีวิว (องศา ตามเข็มนาฬิกา)
func tilt(around c: NSPoint) -> CGAffineTransform {
    CGAffineTransform(translationX: c.x, y: c.y).rotated(by: -num("rotation", 0) * .pi / 180).translatedBy(x: -c.x, y: -c.y)
}

if measuring {
    let styles = (try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile())) as? [[String: Any]] ?? []
    let out = styles.map { s -> [String: Any] in
        style = s
        let t = layoutTitle()
        let lines = rows(of: t)
        // ขอบของตัวอักษรที่เห็นจริง ไม่รวมกล่อง เส้นขอบ และเงา
        let ink = lines.reduce(NSRect.null) { sum, line in
            let glyphs = CTLineGetBoundsWithOptions(CTLineCreateWithAttributedString(line.text), .useGlyphPathBounds)
            return glyphs.width > 0 ? sum.union(glyphs.offsetBy(dx: t.textRect.minX + line.baseline.x, dy: t.textRect.maxY - line.baseline.y)) : sum
        }
        let seen = (ink.isNull ? t.boxRect : ink).applying(tilt(around: t.center))
        return [
            "lines": lines.map { $0.text.string.trimmingCharacters(in: .whitespacesAndNewlines) },
            "hidden": lines.filter { $0.frame.maxY > t.textRect.height + 1 }.count, // บรรทัดที่เลยกรอบ จึงไม่ถูกวาด
            // พิกเซลจากมุมบนซ้ายของจอ
            "left": seen.minX, "right": seen.maxX, "top": CGFloat(height) - seen.maxY, "bottom": CGFloat(height) - seen.minY,
        ]
    }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: out))
    exit(0)
}

let outPath = args[1]
style = ((try? JSONSerialization.jsonObject(with: (try? Data(contentsOf: URL(fileURLWithPath: args[4]))) ?? Data())) as? [String: Any]) ?? [:]
let title = layoutTitle()
// ข้อความที่ยาวเกินบรรทัด: ขึ้นบรรทัดใหม่ให้เองตามที่วัด ถ้าปล่อยให้ draw(in:) ตัด มันดันคำก่อนหน้าลงไปเป็นเพื่อนคำสุดท้าย จึงไม่ตรงกับจอพรีวิว
let lines = rows(of: title).map { $0.text.string.replacingOccurrences(of: "\\s+$", with: "", options: .regularExpression) }
let text = lines.count > title.text.components(separatedBy: "\n").count ? lines.joined(separator: "\n") : title.text
let fontSize = title.fontSize
let font = title.font
let (textW, textH) = (title.textW, title.textH)
let (centerX, centerY) = (title.center.x, title.center.y)
let boxRect = title.boxRect
let textRect = title.textRect
let opacity = max(0, min(1, num("opacity", 1)))
let radius = min(num("bgRadius", 8), min(boxRect.width, boxRect.height) / 2)

func attrs(_ extra: [NSAttributedString.Key: Any]) -> [NSAttributedString.Key: Any] {
    title.base.merging(extra) { $1 }
}

let gradientEnabled = bool("gradientEnabled", false)
let strokeEnabled = bool("strokeEnabled", false)
let strokeWidth = max(0, num("strokeWidth", 0))
let shadowEnabled = bool("shadowEnabled", true)
let bgEnabled = bool("bgEnabled", false)
let boxBorderEnabled = bool("boxBorderEnabled", false)
let boxBorderWidth = max(0, num("boxBorderWidth", 4))

// ---- Bitmap ----
guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8,
    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .calibratedRGB,
    bytesPerRow: 0, bitsPerPixel: 0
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
let cg = ctx.cgContext
NSColor.clear.setFill()
NSRect(x: 0, y: 0, width: width, height: height).fill()

cg.setAlpha(opacity)
cg.concatenate(tilt(around: title.center))

if bgEnabled {
    let bgPath = NSBezierPath(roundedRect: boxRect, xRadius: radius, yRadius: radius)
    colorFromHex(str("bgColor", "#000000"), alpha: max(0, min(1, num("bgOpacity", 65) / 100))).setFill()
    bgPath.fill()
}
if boxBorderEnabled && boxBorderWidth > 0 {
    // CSS border อยู่ด้านในกล่อง
    let inset = boxRect.insetBy(dx: boxBorderWidth / 2, dy: boxBorderWidth / 2)
    let r = max(0, radius - boxBorderWidth / 2)
    let path = NSBezierPath(roundedRect: inset, xRadius: r, yRadius: r)
    path.lineWidth = boxBorderWidth
    colorFromHex(str("boxBorderColor", "#ffffff")).setStroke()
    path.stroke()
}

// ---- Text: เงา → เส้นขอบ (ชั้นล่าง) → สีตัวอักษร/ไล่สี (ชั้นบน) ----
cg.saveGState()
if shadowEnabled {
    let sOpacity = max(0, min(1, num("shadowOpacity", 85) / 100))
    if sOpacity > 0 {
        // เงาของ CoreGraphics ไม่หมุนตามข้อความ แต่ใน CSS หมุน
        let turn = CGAffineTransform(rotationAngle: -num("rotation", 0) * .pi / 180)
        cg.setShadow(
            offset: CGSize(width: num("shadowOffsetX", 0), height: -num("shadowOffsetY", 2)).applying(turn),
            blur: num("shadowBlur", 6),
            color: colorFromHex(str("shadowColor", "#000000"), alpha: sOpacity).cgColor
        )
    }
}
cg.beginTransparencyLayer(auxiliaryInfo: nil)

if strokeEnabled && strokeWidth > 0 {
    cg.setLineJoin(.round)
    // strokeWidth ของ NSAttributedString เป็น % ของขนาดฟอนต์ และวาดคร่อมเส้นขอบ → คูณ 2 ให้ได้ความหนาด้านนอกตามที่ตั้ง
    let pct = strokeWidth * 2 / fontSize * 100
    NSAttributedString(string: text, attributes: attrs([
        .strokeWidth: pct,
        .strokeColor: colorFromHex(str("strokeColor", "#000000")),
        .foregroundColor: NSColor.clear,
    ])).draw(in: textRect)
}

let fillHex = str("color", "#ffffff")
if gradientEnabled {
    cg.beginTransparencyLayer(auxiliaryInfo: nil)
    NSAttributedString(string: text, attributes: attrs([.foregroundColor: NSColor.white])).draw(in: textRect)
    cg.setBlendMode(.sourceIn)
    if let grad = NSGradient(starting: colorFromHex(fillHex), ending: colorFromHex(str("gradientColor", "#ff9800"))) {
        // ไล่จากบนลงล่างตามกรอบข้อความ (เหมือน linear-gradient(to bottom))
        let gRect = NSRect(x: centerX - textW / 2, y: centerY - textH / 2, width: textW, height: textH)
        grad.draw(in: gRect, angle: -90)
        // ส่วนที่เกินกรอบ (หางสระ/วรรณยุกต์) ใช้สีปลายทาง
        colorFromHex(fillHex).setFill()
        NSRect(x: textRect.minX, y: gRect.maxY, width: textRect.width, height: textRect.maxY - gRect.maxY).fill(using: .sourceIn)
        colorFromHex(str("gradientColor", "#ff9800")).setFill()
        NSRect(x: textRect.minX, y: textRect.minY, width: textRect.width, height: gRect.minY - textRect.minY).fill(using: .sourceIn)
    }
    cg.setBlendMode(.normal)
    cg.endTransparencyLayer()
} else {
    NSAttributedString(string: text, attributes: attrs([.foregroundColor: colorFromHex(fillHex)])).draw(in: textRect)
}

// ขีดฆ่า: วางเส้นตามเส้นฐานจริงของแต่ละบรรทัด (TextKit จัดบรรทัดแบบเดียวกับตอนวาด)
if bool("strike", false) {
    let thickness = max(1, fontSize * 0.07)
    let storage = NSTextStorage(attributedString: NSAttributedString(string: text, attributes: attrs([:])))
    let lm = NSLayoutManager()
    let tc = NSTextContainer(size: NSSize(width: textRect.width, height: CGFloat.greatestFiniteMagnitude))
    tc.lineFragmentPadding = 0
    lm.addTextContainer(tc)
    storage.addLayoutManager(lm)
    lm.ensureLayout(for: tc)
    colorFromHex(str("strikeColor", "#ff1744")).setFill()
    // ตำแหน่งเส้นแบบเดียวกับ line-through ของเบราว์เซอร์ (ราวครึ่ง x-height เหนือเส้นฐาน)
    let lift = font.xHeight * 0.55
    lm.enumerateLineFragments(forGlyphRange: lm.glyphRange(for: tc)) { rect, used, _, glyphRange, _ in
        if used.width <= 0.5 { return }
        let baselineFromTop = rect.minY + lm.location(forGlyphAt: glyphRange.location).y
        let y = textRect.maxY - baselineFromTop + lift - thickness / 2
        NSRect(x: textRect.minX + used.minX, y: y, width: used.width, height: thickness).fill()
    }
}

cg.endTransparencyLayer()
cg.restoreGState()

NSGraphicsContext.restoreGraphicsState()

guard let pngData = rep.representation(using: .png, properties: [:]) else {
    fputs("Failed to encode PNG\n", stderr)
    exit(1)
}
try pngData.write(to: URL(fileURLWithPath: outPath))
