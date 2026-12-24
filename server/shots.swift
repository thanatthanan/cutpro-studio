// ตัวช่วยอ่านภาพในคลิปดิบด้วยของที่มากับ macOS (ไม่ส่งภาพออกนอกเครื่อง ไม่ต้องลงโปรแกรมเพิ่ม)
// รับงานทีละบรรทัดทาง stdin ตอบทีละบรรทัดทาง stdout เป็น JSON
//   {"path":…, "thumbs":…}   → ภาพตัวอย่างทุกไม่กี่วินาที: ป้ายฉาก ตัวหนังสือในภาพ จำนวนคน ความสวย ลายนิ้วมือภาพ
//   {"path":…, "at":[วินาที], "size":768} → ภาพ JPEG (base64) ณ เวลานั้น ให้ AI บรรยาย
import AVFoundation
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

func round3(_ x: Double) -> Double { (x * 1000).rounded() / 1000 }

func jpeg(_ image: CGImage, quality: Double) -> Data? {
  let data = NSMutableData()
  guard let out = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
  CGImageDestinationAddImage(out, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
  return CGImageDestinationFinalize(out) ? data as Data : nil
}

func shrink(_ image: CGImage, to side: Int) -> CGImage? {
  let k = min(1, Double(side) / Double(max(image.width, image.height)))
  let (w, h) = (max(1, Int(Double(image.width) * k)), max(1, Int(Double(image.height) * k)))
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
  ctx.interpolationQuality = .medium
  ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
  return ctx.makeImage()
}

/// ความสว่างเฉลี่ย 0–1 และความคมของภาพ (ภาพเบลอหรือสั่นค่าน้อย)
func lightAndDetail(_ image: CGImage) -> (Double, Double) {
  let (w, h) = (96, 54)
  var px = [UInt8](repeating: 0, count: w * h)
  guard let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) else { return (0, 0) }
  ctx.interpolationQuality = .low
  ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
  var (sum, edge) = (0.0, 0.0)
  for y in 0..<h - 1 { for x in 0..<w - 1 {
    let p = Double(px[y * w + x])
    sum += p
    edge += abs(p - Double(px[y * w + x + 1])) + abs(p - Double(px[(y + 1) * w + x]))
  } }
  let n = Double((w - 1) * (h - 1))
  return (sum / n / 255, edge / n / 255)
}

/// ห่างกันกี่วินาทีต่อภาพ: คลิปสั้นดูถี่ คลิปยาวดูห่าง
func times(_ duration: Double) -> [Double] {
  let step = min(max(duration / 6, 2), duration > 600 ? 10 : duration > 300 ? 8 : 6)
  let n = max(1, Int(duration / step))
  return (0..<n).map { (Double($0) + 0.5) * duration / Double(n) }
}

func generator(_ asset: AVAsset, side: Double, slack: Double) -> AVAssetImageGenerator {
  let gen = AVAssetImageGenerator(asset: asset)
  gen.appliesPreferredTrackTransform = true
  gen.maximumSize = CGSize(width: side, height: side)
  gen.dynamicRangePolicy = .forceSDR
  // เอาภาพหลัก (keyframe) ที่ใกล้ที่สุด ไม่ต้องถอดรหัสทั้งช่วง — เร็วกว่ามากเมื่ออ่านจาก NAS
  gen.requestedTimeToleranceBefore = CMTime(seconds: slack, preferredTimescale: 600)
  gen.requestedTimeToleranceAfter = CMTime(seconds: slack, preferredTimescale: 600)
  return gen
}

func look(_ image: CGImage) -> [String: Any] {
  let labels = VNClassifyImageRequest(), print = VNGenerateImageFeaturePrintRequest(), beauty = VNCalculateImageAestheticsScoresRequest()
  let people = VNDetectHumanRectanglesRequest(), faces = VNDetectFaceRectanglesRequest(), text = VNRecognizeTextRequest()
  people.upperBodyOnly = false
  text.recognitionLanguages = ["th-TH", "en-US"]
  let handler = VNImageRequestHandler(cgImage: image)
  try? handler.perform([labels, print, beauty, people, faces])
  try? handler.perform([text])

  var out: [String: Any] = ["score": round3(Double(beauty.results?.first?.overallScore ?? 0))]
  out["labels"] = (labels.results ?? []).filter { $0.confidence > 0.05 }.sorted { $0.confidence > $1.confidence }.prefix(24)
    .map { [$0.identifier, round3(Double($0.confidence))] as [Any] }
  let words = (text.results ?? []).compactMap { $0.topCandidates(1).first }.filter { $0.confidence >= 0.4 && $0.string.count > 2 }.map(\.string)
  if !words.isEmpty { out["text"] = Array(words.prefix(12)) }
  if let n = people.results?.count, n > 0 { out["people"] = n }
  if let f = faces.results, !f.isEmpty { out["face"] = round3(Double(f.map { $0.boundingBox.width * $0.boundingBox.height }.max()!)) }
  // ลายนิ้วมือภาพ 768 ค่า ย่อเหลือค่าละไบต์ ใช้วัดว่าภาพสองภาพคล้ายกันแค่ไหน
  if let p = print.results?.first, p.elementType == .float {
    let v = p.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    let size = max(1e-6, v.reduce(0) { $0 + $1 * $1 }.squareRoot())
    out["print"] = Data(v.map { UInt8(bitPattern: Int8(max(-127, min(127, ($0 / size * 1000).rounded())))) }).base64EncodedString()
  }
  let (light, detail) = lightAndDetail(image)
  out["light"] = round3(light)
  out["detail"] = round3(detail)
  return out
}

func index(_ path: String, thumbs: String) async throws -> [String: Any] {
  let asset = AVURLAsset(url: URL(fileURLWithPath: path))
  let duration = try await asset.load(.duration).seconds
  guard duration.isFinite, duration > 0, let track = try await asset.loadTracks(withMediaType: .video).first else { throw CocoaError(.fileReadCorruptFile) }
  let (natural, turn) = try await track.load(.naturalSize, .preferredTransform)
  let size = natural.applying(turn)
  let gen = generator(asset, side: 768, slack: 1.6)
  var frames: [[String: Any]] = []
  var last = -1.0
  for want in times(duration) {
    guard let (image, at) = try? await gen.image(at: CMTime(seconds: want, preferredTimescale: 600)), at.seconds > last else { continue }
    last = at.seconds
    var frame = look(image)
    frame["t"] = round3(at.seconds)
    if let small = shrink(image, to: 288), let data = jpeg(small, quality: 0.5) { try data.write(to: URL(fileURLWithPath: "\(thumbs)-\(frames.count).jpg")) }
    frames.append(frame)
  }
  if frames.isEmpty { throw CocoaError(.fileReadCorruptFile) }
  return ["duration": round3(duration), "width": Int(abs(size.width)), "height": Int(abs(size.height)), "frames": frames]
}

func grab(_ path: String, at: [Double], side: Double) async -> [String: Any] {
  let gen = generator(AVURLAsset(url: URL(fileURLWithPath: path)), side: side, slack: 0.4)
  var out: [String] = []
  for t in at {
    let image = try? await gen.image(at: CMTime(seconds: t, preferredTimescale: 600)).image
    out.append(image.flatMap { jpeg($0, quality: 0.8) }?.base64EncodedString() ?? "")
  }
  return ["pictures": out]
}

@main struct Shots {
  static func main() async {
    while let line = readLine() {
      guard let job = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any], let path = job["path"] as? String else { continue }
      var answer: [String: Any]
      do {
        if let at = job["at"] as? [Double] { answer = await grab(path, at: at, side: job["size"] as? Double ?? 768) }
        else { answer = try await index(path, thumbs: job["thumbs"] as! String) }
      } catch { answer = ["error": error.localizedDescription] }
      let data = try! JSONSerialization.data(withJSONObject: answer)
      FileHandle.standardOutput.write(data + Data("\n".utf8))
    }
  }
}
