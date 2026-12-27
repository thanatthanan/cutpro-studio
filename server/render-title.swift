import Accelerate
import AppKit
import Foundation
import ImageIO

// วาดข้อความลงไฟล์ PNG พื้นใสสำหรับ Export · หน้าตาทั้งหมดคิดมาแล้วจาก shared/titleScene.mjs ที่นี่วาดตามรายการอย่างเดียว
//   render-title --list-fonts                รายชื่อฟอนต์ในเครื่อง
//   render-title --measure  < [{ text, family, weight, italic, size }]   ขนาดของข้อความ (ดู layoutTitle)
//   render-title --draw     < { titles: [{ w, h, fonts, runs, frames }] }   วาดทุกภาพ (ดู server/titles.mjs)

typealias Item = [String: Any]
func number(_ v: Any?, _ d: CGFloat = 0) -> CGFloat { (v as? NSNumber).map { CGFloat($0.doubleValue) } ?? d }
func numbers(_ v: Any?) -> [CGFloat]? { (v as? [NSNumber])?.map { CGFloat($0.doubleValue) } }
func readInput() -> Any { (try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile())) ?? [] }
func answer(_ v: Any) throws { FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: v)) }

// ---------- ฟอนต์: เลือกแบบเดียวกับที่ Chrome เลือกในหน้าแอป ----------

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

struct Face {
    let font: CTFont
    let bolder: CGFloat // ฟอนต์ที่ไม่มีตัวหนา: ความหนาที่เบราว์เซอร์เติมให้ (px)
    let italic: Bool
}

/// แบบหนึ่งของตระกูลฟอนต์ · weight = น้ำหนักแบบ CSS · kit = น้ำหนักของ AppKit (ตั้งแต่ 7 คือตัวหนา)
struct Style { let name: String, weight: Int, kit: Int, italic: Bool, narrow: Bool }

/// น้ำหนักที่ตัวไฟล์บอก · ฟอนต์ปรับน้ำหนักได้ทุกแบบอยู่ในไฟล์เดียวกัน จึงใช้น้ำหนักของแบบนั้นแทน
func cssWeight(_ font: CTFont) -> Int {
    if CTFontCopyVariationAxes(font) == nil, let os2 = CTFontCopyTable(font, CTFontTableTag(kCTFontTableOS2), []) as Data?, os2.count > 5 {
        return Int(os2[4]) << 8 | Int(os2[5])
    }
    let w = ((CTFontCopyTraits(font) as NSDictionary)[kCTFontWeightTrait] as? NSNumber)?.doubleValue ?? 0
    let steps = [-1, -0.8, -0.6, -0.4, 0, 0.23, 0.3, 0.4, 0.56, 0.62, 1] // น้ำหนัก 0, 100, … 1000 · ค่าที่อยู่ระหว่างขั้นคิดตามสัดส่วน
    let i = max(1, steps.firstIndex { $0 >= w } ?? 10)
    return Int((100 * (Double(i) - (steps[i] - w) / (steps[i] - steps[i - 1]))).rounded())
}

var families: [String: [Style]] = [:]
func styles(_ family: String) -> [Style] {
    if let known = families[family] { return known }
    let found = (NSFontManager.shared.availableMembers(ofFontFamily: family) ?? []).compactMap { m -> Style? in
        guard m.count > 3, let name = m[0] as? String, let kit = (m[2] as? NSNumber)?.intValue, let raw = (m[3] as? NSNumber)?.uintValue else { return nil }
        let traits = NSFontTraitMask(rawValue: raw)
        let narrow = !traits.isDisjoint(with: [.condensedFontMask, .expandedFontMask, .compressedFontMask, .narrowFontMask])
        return Style(name: name, weight: cssWeight(CTFontCreateWithName(name as CFString, 12, nil)), kit: kit, italic: traits.contains(.italicFontMask), narrow: narrow)
    }
    families[family] = found
    return found
}

/// เลือกแบบเดียวกับเบราว์เซอร์: ความกว้างปกติก่อน แล้วไล่น้ำหนักตามกติกาของ CSS
func style(_ family: String, weight: Int, italic: Bool) -> Style? {
    let same = styles(family).filter { $0.italic == italic }
    let list = same.contains { !$0.narrow } ? same.filter { !$0.narrow } : same
    let have = list.map(\.weight)
    let (below, above) = (have.filter { $0 <= weight }.max(), have.filter { $0 >= weight }.min())
    let best = weight < 400 ? below ?? above : weight <= 500 ? have.filter { weight...500 ~= $0 }.min() ?? below ?? above : above ?? below
    return list.first { $0.weight == best }
}

func face(family: String, weight: Int, italic: Bool, size: CGFloat) -> Face {
    let level: NSFont.Weight = weight >= 900 ? .black : weight >= 800 ? .heavy : weight >= 700 ? .bold : weight >= 600 ? .semibold : weight >= 500 ? .medium : weight >= 400 ? .regular : weight >= 300 ? .light : .thin
    let system = NSFont.systemFont(ofSize: size, weight: level)
    var (font, bolder) = (system as CTFont, CGFloat(0))
    if !family.isEmpty, let found = style(family, weight: weight, italic: italic) ?? style(family, weight: weight, italic: !italic) {
        font = CTFontCreateWithName(found.name as CFString, size, nil)
        if weight >= 600 && found.kit < 7 {
            let t = max(0, min(1, (size - 9) / 27))
            bolder = size * (1 / 24 + (1 / 32 - 1 / 24) * t)
        }
    } else if italic {
        font = NSFontManager.shared.convert(system, toHaveTrait: .italicFontMask) as CTFont
    }
    // ตัวที่ฟอนต์นี้ไม่มี: ฟอนต์ระบบ แล้ว Thonburi (ลำดับเดียวกับ cssFontFamily ในหน้าแอป)
    let thai = CTFontDescriptorCreateWithNameAndSize((style("Thonburi", weight: weight, italic: false)?.name ?? "Thonburi") as CFString, size)
    let emoji = CTFontDescriptorCreateWithNameAndSize("AppleColorEmoji" as CFString, size) // ฟอนต์ระบบมีอีโมจิชุดของตัวเองที่กว้างกว่าในเบราว์เซอร์
    let next = family.isEmpty ? [emoji, thai] : [CTFontCopyFontDescriptor(system), thai]
    font = CTFontCreateCopyWithAttributes(font, size, nil, CTFontDescriptorCreateWithAttributes([kCTFontCascadeListAttribute: next] as CFDictionary))
    return Face(font: font, bolder: bolder, italic: italic)
}
func face(_ v: Item) -> Face {
    face(family: v["family"] as? String ?? "", weight: Int(number(v["weight"], 700)), italic: v["italic"] as? Bool ?? false, size: number(v["size"], 64))
}
func shaped(_ text: String, _ face: Face) -> CTLine {
    CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [
        .init(kCTFontAttributeName as String): face.font, .init(kCTForegroundColorFromContextAttributeName as String): true,
    ]))
}

// ฟอนต์ไทยรุ่นเก่าของ Mac: macOS กับเบราว์เซอร์เลือกวรรณยุกต์คนละแบบ จึงเปลี่ยนให้ตรงกับที่เห็นในแอป

/// เบราว์เซอร์ดึงวรรณยุกต์ลงมาชิดพยัญชนะเฉพาะในคำ (คั่นด้วยเว้นวรรคหรืออักษรอังกฤษ) ที่มี า ำ ญ ฎ ฏ ฐ ป ฝ ฟ ฤ ฦ ฬ
func raised(_ ids: [CGGlyph], _ font: CTFont) -> [CGGlyph] {
    let names = ids.map { CTFontCopyNameForGlyph(font, $0) as String? ?? "" }
    let lowering = ["saraaathai", "yoying", "dochada", "topatak", "thothan", "popla", "fofa", "ruthai", "luthai", "lochula"]
    var (out, start) = (ids, 0)
    for end in 0...names.count where end == names.count || names[end] == "space" || names[end].count == 1 {
        let word = start..<end
        if !names[word].contains(where: { name in lowering.contains(where: name.hasPrefix) }) {
            for i in word where names[i].hasSuffix("lowrightthai") {
                out[i] = CTFontGetGlyphWithName(font, names[i].replacingOccurrences(of: "lowright", with: "") as CFString)
            }
        }
        start = end + 1
    }
    return out
}

/// แบบที่ขยับให้ชิดพยัญชนะอยู่ที่รหัส F700–F71A เบราว์เซอร์หยิบมาใช้ แต่ macOS ไม่หยิบ
func fitted(_ ids: [CGGlyph], _ font: CTFont) -> [CGGlyph] {
    let glyph = { (code: Int) -> CGGlyph in
        var (c, g) = (UniChar(code), CGGlyph())
        CTFontGetGlyphsForCharacters(font, &c, &g, 1)
        return g
    }
    let thai = Dictionary((0xE01...0xE4E).map { (glyph($0), $0) }, uniquingKeysWith: { a, _ in a })
    var out = ids
    var (base, tall, full) = (-1, false, true) // พยัญชนะล่าสุด · หางยาวขึ้นข้างบนไหม · ข้างบนมีสระหรือวรรณยุกต์แล้วหรือยัง
    for (i, id) in ids.enumerated() {
        let c = thai[id] ?? 0
        switch c {
        case 0xE01...0xE2E: (base, tall, full) = (i, [0xE1B, 0xE1D, 0xE1F].contains(c), false)
        case 0xE31, 0xE34...0xE37, 0xE47, 0xE4D:
            if tall && !full { out[i] = glyph([0xE31: 0xF710, 0xE47: 0xF712, 0xE4D: 0xF711][c] ?? 0xF701 + c - 0xE34) }
            full = true
        case 0xE48...0xE4C:
            if tall || !full { out[i] = glyph((!tall ? 0xF70A : full ? 0xF713 : 0xF705) + c - 0xE48) }
            full = true
        case 0xE38...0xE3A where base >= 0:
            let under = thai[ids[base]] ?? 0
            if let bare = [0xE0D: 0xF70F, 0xE10: 0xF700][under] { out[base] = glyph(bare) }
            if under == 0xE0E || under == 0xE0F { out[i] = glyph(0xF718 + c - 0xE38) }
        default: (base, tall, full) = (-1, false, true)
        }
    }
    return out
}
let adjusted: [String: ([CGGlyph], CTFont) -> [CGGlyph]] = ["Krungthep": raised, "Silom": raised, "Sathu": raised, "Ayuthaya": raised, "ArialUnicodeMS": fitted]

/// น้ำหนักที่เลือกแล้วได้ตัวอักษรต่างกันจริง
func weights(_ family: String) -> [Int] {
    var best: [String: Int] = [:]
    for w in stride(from: 100, through: 900, by: 100) {
        guard let found = style(family, weight: w, italic: false) ?? style(family, weight: w, italic: true) else { continue }
        let real = found.kit >= 7 && found.weight < 600 ? 700 : found.weight // ฟอนต์ที่หนาอยู่แล้วแต่ไฟล์บอกว่าปกติ
        if let old = best[found.name], abs(old - real) <= abs(w - real) { continue }
        best[found.name] = w
    }
    return best.values.sorted()
}

func listFonts() -> [Item] {
    let thai = Unicode.Scalar(0x0E01)!
    return NSFontManager.shared.availableFontFamilies.compactMap { family in
        if family.hasPrefix(".") || family.contains("Braille") || family == "LastResort" { return nil }
        guard let first = styles(family).first, let font = NSFont(name: first.name, size: 12) else { return nil }
        // ข้ามฟอนต์สัญลักษณ์ที่ไม่มีตัวอักษรละตินพื้นฐาน
        let has = font.coveredCharacterSet
        if !has.contains(Unicode.Scalar(0x41)!) && !has.contains(thai) { return nil }
        return ["family": family, "thai": has.contains(thai), "weights": weights(family)]
    }
}

/// ที่ของตัวอักษรแต่ละตัวเมื่อเขียนติดกันทั้งบรรทัด ตัวที่ฟอนต์ดึงให้ชิดกันจึงอยู่ที่เดิมตอนวาดแยกทีละตัว
func places(_ line: CTLine, _ count: Int) -> [Double] {
    var at = (0...count).map { Double(CTLineGetOffsetForStringIndex(line, $0, nil)) }
    for run in CTLineGetGlyphRuns(line) as! [CTRun] where !CTRunGetStatus(run).contains(.rightToLeft) {
        let n = CTRunGetGlyphCount(run)
        var (chars, spots) = ([CFIndex](repeating: 0, count: n), [CGPoint](repeating: .zero, count: n))
        CTRunGetStringIndices(run, CFRange(), &chars)
        CTRunGetPositions(run, CFRange(), &spots)
        for (char, spot) in zip(chars, spots).reversed() { at[char] = Double(spot.x) }
    }
    return at
}

func measure(_ v: Item) -> Item {
    let text = v["text"] as? String ?? ""
    let f = face(v)
    let line = shaped(text, f)
    let old = adjusted[CTFontCopyPostScriptName(f.font) as String] != nil
    let ink = old ? glyphs(line, italic: false).0.boundingBoxOfPath.applying(CGAffineTransform(scaleX: 1, y: -1)) : CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
    let seen = ink.isNull || ink.isInfinite ? .zero : ink
    return [
        "at": places(line, text.utf16.count),
        "ascent": Double(CTFontGetAscent(f.font)), "descent": Double(CTFontGetDescent(f.font)),
        "ink": [seen.minX, -seen.maxY, seen.maxX, -seen.minY].map(Double.init),
    ]
}

// ---------- สี ----------

func color(_ hex: String) -> CGColor {
    var v: UInt64 = 0
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    Scanner(string: digits).scanHexInt64(&v)
    if digits.count <= 6 { v = v << 8 | 0xFF }
    let part = { (shift: UInt64) in CGFloat((v >> shift) & 0xFF) / 255 }
    return CGColor(colorSpace: sRGB, components: [part(24), part(16), part(8), part(0)])!
}
enum Paint {
    case solid(CGColor)
    case blend(CGGradient, CGPoint, CGPoint)
    var plain: CGColor? { if case .solid(let c) = self { return c } else { return nil } }
    init?(_ v: Any?) {
        if let hex = v as? String { self = .solid(color(hex)); return }
        guard let g = v as? Item, let a = numbers(g["from"]), let b = numbers(g["to"]), let stops = g["stops"] as? [[Any]] else { return nil }
        let colors = stops.map { color($0[1] as? String ?? "#000000") } as CFArray
        guard let gradient = CGGradient(colorsSpace: sRGB, colors: colors, locations: stops.map { number($0[0]) }) else { return nil }
        self = .blend(gradient, CGPoint(x: a[0], y: a[1]), CGPoint(x: b[0], y: b[1]))
    }
}

/// เส้นทางแบบ SVG ที่มีแค่ M L C Z (ดู titleShapes.mjs)
func path(_ d: String) -> CGPath {
    let out = CGMutablePath()
    var (command, v): (UInt8, [CGFloat]) = (0, [])
    func add() {
        let p = stride(from: 0, to: v.count - 1, by: 2).map { CGPoint(x: v[$0], y: v[$0 + 1]) }
        switch command {
        case UInt8(ascii: "M"): if let a = p.first { out.move(to: a) }
        case UInt8(ascii: "L"): p.forEach { out.addLine(to: $0) }
        case UInt8(ascii: "C"): stride(from: 0, to: p.count - 2, by: 3).forEach { out.addCurve(to: p[$0 + 2], control1: p[$0], control2: p[$0 + 1]) }
        case UInt8(ascii: "Z"): out.closeSubpath()
        default: break
        }
        v = []
    }
    let bytes = Array(d.utf8) + [0]
    var i = 0
    while i < bytes.count - 1 {
        let c = bytes[i]
        if c >= 65 && c <= 90 { add(); command = c; i += 1 }
        else if c == 32 { i += 1 }
        else {
            var end = 0
            bytes.withUnsafeBufferPointer { buffer in
                buffer.baseAddress!.withMemoryRebound(to: CChar.self, capacity: bytes.count) { base in
                    var stop: UnsafeMutablePointer<CChar>?
                    v.append(CGFloat(strtod(base + i, &stop)))
                    end = stop.map { UnsafePointer($0) - base } ?? i
                }
            }
            i = max(i + 1, end)
        }
    }
    add()
    return out
}

func matrix(_ v: Any?) -> CGAffineTransform? {
    numbers(v).flatMap { $0.count == 6 ? CGAffineTransform(a: $0[0], b: $0[1], c: $0[2], d: $0[3], tx: $0[4], ty: $0[5]) : nil }
}

// ---------- วาด ----------

struct Run {
    let line: CTLine
    let shape: CGPath // เส้นขอบตัวอักษร แกน y ชี้ลงแล้ว นับจากจุดเริ่มของเส้นฐาน
    let redrawn: Bool // ตัวอักษรถูกเอียงหรือเปลี่ยนแบบให้เอง จึงต้องวาดจากเส้นขอบ
    let at: CGPoint
    let bolder: CGFloat
    let emoji: Bool
}

func glyphs(_ line: CTLine, italic: Bool) -> (CGPath, redrawn: Bool) {
    let out = CGMutablePath()
    var redrawn = false
    for run in CTLineGetGlyphRuns(line) as! [CTRun] {
        let font = (CTRunGetAttributes(run) as NSDictionary)[kCTFontAttributeName] as! CTFont
        let slanted = italic && !CTFontGetSymbolicTraits(font).contains(.traitItalic)
        let adjust = adjusted[CTFontCopyPostScriptName(font) as String]
        redrawn = redrawn || slanted || adjust != nil
        let n = CTRunGetGlyphCount(run)
        var (ids, spots) = ([CGGlyph](repeating: 0, count: n), [CGPoint](repeating: .zero, count: n))
        CTRunGetGlyphs(run, CFRange(), &ids)
        CTRunGetPositions(run, CFRange(), &spots)
        if let adjust { ids = adjust(ids, font) }
        for (id, spot) in zip(ids, spots) {
            guard let glyph = CTFontCreatePathForGlyph(font, id, nil) else { continue }
            out.addPath(glyph, transform: CGAffineTransform(a: 1, b: 0, c: slanted ? 0.25 : 0, d: -1, tx: spot.x, ty: -spot.y))
        }
    }
    return (out, redrawn)
}

/// แผ่นที่วาดทับกันได้ พิกัดเป็น px แกน y ชี้ลง
final class Sheet {
    let (w, h): (Int, Int)
    let ctx: CGContext
    init(_ w: Int, _ h: Int) {
        (self.w, self.h) = (w, h)
        ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: sRGB, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.setAllowsFontSmoothing(false)
        // วางตัวอักษรที่เศษพิกเซลได้พอดี ข้อความที่เลื่อนช้า ๆ จึงไม่กระตุก
        ctx.setAllowsFontSubpixelPositioning(true)
        ctx.setShouldSubpixelPositionFonts(true)
        ctx.setAllowsFontSubpixelQuantization(false)
        ctx.setShouldSubpixelQuantizeFonts(false)
        ctx.translateBy(x: 0, y: CGFloat(h))
        ctx.scaleBy(x: 1, y: -1)
    }

    /// ทำให้ทั้งแผ่นเบลอ (กล่องเฉลี่ยสามรอบ ใกล้เคียงเกาส์เซียน)
    func blur(_ sigma: CGFloat) {
        let size = UInt32(max(1, (sigma * 3 * sqrt(2 * .pi) / 4 + 0.5).rounded(.down))) | 1
        if size < 3 { return }
        var a = vImage_Buffer(data: ctx.data!, height: vImagePixelCount(h), width: vImagePixelCount(w), rowBytes: w * 4)
        let spare = UnsafeMutableRawPointer.allocate(byteCount: w * h * 4, alignment: 16)
        defer { spare.deallocate() }
        var b = vImage_Buffer(data: spare, height: a.height, width: a.width, rowBytes: w * 4)
        for _ in 0..<3 {
            vImageBoxConvolve_ARGB8888(&a, &b, nil, 0, 0, size, size, nil, vImage_Flags(kvImageEdgeExtend))
            memcpy(a.data, b.data, w * h * 4)
        }
    }
}

struct Frame {
    let runs: [Run]
    let inks: [Item]
    let units: [(run: Int, ink: Int, m: CGAffineTransform?, a: CGFloat, clip: CGRect?)]

    func paint(_ ctx: CGContext, _ shape: CGPath, _ paint: Paint) {
        switch paint {
        case .solid(let c):
            ctx.setFillColor(c)
            ctx.addPath(shape)
            ctx.fillPath()
        case .blend(let gradient, let a, let b):
            ctx.saveGState()
            ctx.addPath(shape)
            ctx.clip()
            ctx.drawLinearGradient(gradient, start: a, end: b, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
            ctx.restoreGState()
        }
    }

    func text(_ node: Item, on ctx: CGContext) {
        let kind = node["text"] as! String
        let given = node["paint"].flatMap { Paint($0) }
        let shift = CGPoint(x: number(node["dx"]), y: number(node["dy"]))
        for u in units {
            let run = runs[u.run]
            let ink = inks[u.ink]
            let plain = kind == "fill" && given == nil
            if run.emoji && !plain { continue }
            ctx.saveGState()
            ctx.translateBy(x: shift.x, y: shift.y)
            if let c = u.clip { ctx.clip(to: c) }
            if let m = u.m { ctx.concatenate(m) }
            ctx.setAlpha(u.a)
            let outline = kind == "line" || kind == "line2"
            let wide = kind == "line" ? number(ink["w"]) : number(ink["w2"])
            if outline ? wide > 0 : true, let paint = given ?? (kind == "cut" ? .solid(color("#000000")) : Paint(ink[kind])) {
                if kind == "cut" { ctx.setBlendMode(.destinationOut) }
                ctx.setLineJoin(.round)
                ctx.setLineCap(.butt)
                // สีไล่เฉดนับจากกลางกล่อง จึงย้ายตัวอักษรไปที่ของมันแทนการย้ายแผ่น
                var place = CGAffineTransform(translationX: run.at.x, y: run.at.y)
                if outline {
                    if case .solid(let c) = paint {
                        ctx.setStrokeColor(c)
                        ctx.setLineWidth(wide + run.bolder)
                        ctx.addPath(run.shape.copy(using: &place)!)
                        ctx.strokePath()
                    }
                } else if run.emoji || !run.redrawn, let c = paint.plain ?? (run.emoji ? color("#000000") : nil) {
                    ctx.setFillColor(c)
                    ctx.saveGState()
                    ctx.translateBy(x: run.at.x, y: run.at.y)
                    ctx.scaleBy(x: 1, y: -1)
                    ctx.textMatrix = .identity
                    ctx.textPosition = .zero
                    CTLineDraw(run.line, ctx)
                    ctx.restoreGState()
                    if run.bolder > 0 && !run.emoji {
                        ctx.setStrokeColor(c)
                        ctx.setLineWidth(run.bolder)
                        ctx.addPath(run.shape.copy(using: &place)!)
                        ctx.strokePath()
                    }
                } else {
                    let shape = run.shape.copy(using: &place)!
                    self.paint(ctx, shape, paint)
                    if run.bolder > 0 { self.paint(ctx, shape.copy(strokingWithWidth: run.bolder, lineCap: .butt, lineJoin: .miter, miterLimit: 4), paint) }
                }
            }
            ctx.restoreGState()
        }
    }

    func draw(_ node: Item, on sheet: Sheet, _ m: CGAffineTransform) {
        let ctx = sheet.ctx
        if node["text"] != nil { return text(node, on: ctx) }
        if let d = node["d"] as? String {
            let shape = path(d)
            if let fill = node["fill"].flatMap({ Paint($0) }) { paint(ctx, shape, fill) }
            if let line = node["line"].flatMap({ Paint($0) }), case .solid(let c) = line {
                ctx.saveGState()
                ctx.setStrokeColor(c)
                ctx.setLineWidth(number(node["w"], 1))
                ctx.setLineJoin(.round)
                ctx.setLineCap(.round)
                if let dash = numbers(node["dash"]) { ctx.setLineCap(.butt); ctx.setLineDash(phase: 0, lengths: dash) }
                ctx.addPath(shape)
                ctx.strokePath()
                ctx.restoreGState()
            }
            return
        }
        let kids = node["kids"] as? [Item] ?? []
        let shadows = node["shadow"] as? [Item] ?? []
        let over = node["over"] as? [Item] ?? []
        let a = number(node["a"], 1)
        let soft = number(node["blur"])
        let own = matrix(node["m"])
        let inside = own.map { $0.concatenating(m) } ?? m
        ctx.saveGState()
        defer { ctx.restoreGState() }
        if let clip = node["clip"] as? String {
            ctx.addPath(path(clip))
            ctx.clip()
        }
        if let own { ctx.concatenate(own) }
        guard !shadows.isEmpty || !over.isEmpty || a < 1 || soft > 0 || node["alone"] as? Bool == true else {
            kids.forEach { draw($0, on: sheet, inside) }
            return
        }
        // วาดกลุ่มนี้ลงแผ่นของตัวเองก่อน แล้วค่อยวางทั้งแผ่น เงากับความทึบจึงคิดจากทั้งกลุ่ม
        let layer = Sheet(sheet.w, sheet.h)
        layer.ctx.concatenate(inside)
        kids.forEach { draw($0, on: layer, inside) }
        for o in over {
            guard let d = o["d"] as? String, let fill = o["fill"].flatMap({ Paint($0) }) else { continue }
            layer.ctx.saveGState()
            layer.ctx.setBlendMode(.sourceAtop)
            paint(layer.ctx, path(d), fill)
            layer.ctx.restoreGState()
        }
        let zoom = sqrt(abs(inside.a * inside.d - inside.b * inside.c))
        if soft > 0 { layer.blur(soft * zoom) }
        guard let image = layer.ctx.makeImage() else { return }
        ctx.concatenate(ctx.ctm.inverted())
        ctx.setAlpha(a)
        let area = CGRect(x: 0, y: 0, width: sheet.w, height: sheet.h)
        // เงาอย่างเดียว: วาดตัวจริงไว้นอกแผ่น แล้วเลื่อนเงากลับเข้ามา
        let away = CGFloat(sheet.w * 2)
        for s in shadows {
            let (x, y) = (number(s["x"]), number(s["y"]))
            ctx.saveGState()
            ctx.setShadow(offset: CGSize(width: inside.a * x + inside.c * y + away, height: -(inside.b * x + inside.d * y)), blur: number(s["blur"]) * zoom, color: color(s["color"] as? String ?? "#000000"))
            ctx.draw(image, in: area.offsetBy(dx: -away, dy: 0))
            ctx.restoreGState()
        }
        ctx.draw(image, in: area)
    }
}

func drawAll(_ input: Item) throws -> Int {
    var jobs: [() -> Bool] = []
    // วาดทีละภาพ: CoreGraphics ที่วาดหลายเธรดพร้อมกันบางครั้งใส่สีของภาพอื่นให้เงา ส่วนการเขียน PNG ทำพร้อมกันได้
    let pen = NSLock()
    for title in input["titles"] as? [Item] ?? [] {
        let faces = (title["fonts"] as? [Item] ?? []).map(face)
        let runs = (title["runs"] as? [Item] ?? []).map { r -> Run in
            let f = faces[Int(number(r["font"]))]
            let line = shaped(r["text"] as? String ?? "", f)
            let (shape, redrawn) = glyphs(line, italic: f.italic)
            return Run(line: line, shape: shape, redrawn: redrawn, at: CGPoint(x: number(r["x"]), y: number(r["y"])), bolder: f.bolder, emoji: r["emoji"] as? Bool ?? false)
        }
        let (w, h) = (Int(number(title["w"])), Int(number(title["h"])))
        for f in title["frames"] as? [Item] ?? [] {
            guard let file = f["file"] as? String, let tree = f["tree"] as? Item else { continue }
            jobs.append {
                let units = (f["units"] as? [Item] ?? []).map { u in
                    (run: Int(number(u["r"])), ink: Int(number(u["k"])), m: matrix(u["m"]), a: number(u["a"], 1), clip: numbers(u["c"]).map { CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) })
                }
                let image = pen.withLock { () -> CGImage? in
                    let sheet = Sheet(w, h)
                    let m = matrix(f["m"]) ?? .identity
                    sheet.ctx.concatenate(m)
                    Frame(runs: runs, inks: f["inks"] as? [Item] ?? [], units: units).draw(["kids": [tree], "a": number(f["a"], 1)], on: sheet, m)
                    return sheet.ctx.makeImage()
                }
                guard let image, let out = CGImageDestinationCreateWithURL(URL(fileURLWithPath: file) as CFURL, "public.png" as CFString, 1, nil) else { return false }
                CGImageDestinationAddImage(out, image, nil)
                return CGImageDestinationFinalize(out)
            }
        }
    }
    let queue = OperationQueue()
    queue.maxConcurrentOperationCount = 4
    let lock = NSLock()
    var failed = 0
    for job in jobs {
        queue.addOperation { autoreleasepool { if !job() { lock.withLock { failed += 1 } } } }
    }
    queue.waitUntilAllOperationsAreFinished()
    if failed > 0 { throw NSError(domain: "render-title", code: 1, userInfo: [NSLocalizedDescriptionKey: "\(failed) of \(jobs.count) pictures could not be written"]) }
    return jobs.count
}

do {
    switch CommandLine.arguments.dropFirst().first {
    case "--list-fonts": try answer(listFonts())
    case "--measure": try answer((readInput() as? [Item] ?? []).map(measure))
    case "--draw": try answer(["drawn": try drawAll(readInput() as? Item ?? [:])])
    default:
        fputs("Usage: render-title --list-fonts | --measure | --draw\n", stderr)
        exit(1)
    }
} catch {
    fputs("\(error.localizedDescription)\n", stderr)
    exit(1)
}
