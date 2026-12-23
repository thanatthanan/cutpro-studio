// ถอดเสียงพูดภาษาไทยเป็นคำพร้อมเวลา ด้วยตัวถอดเสียงของ macOS (ทำในเครื่องทั้งหมด ไม่ส่งเสียงออกไปไหน)
// ใช้: transcribe <ไฟล์ .wav> → พิมพ์ [[คำ, เริ่ม, จบ], ...] เป็น JSON
//      transcribe --check       → ออกด้วยรหัส 3 ถ้าเครื่องนี้ใช้ตัวถอดเสียงของ macOS ไม่ได้
import AVFoundation
import Foundation
import Speech

func stop(_ code: Int32, _ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(code)
}

guard CommandLine.arguments.count == 2 else { stop(2, "usage: transcribe <file.wav>") }
guard #available(macOS 26.0, *) else { stop(3, "ต้องใช้ macOS 26 ขึ้นไป") }
guard await DictationTranscriber.installedLocales.contains(where: { $0.language.languageCode == .thai }) else {
  stop(3, "เครื่องนี้ยังไม่มีชุดถอดเสียงภาษาไทยของ macOS")
}
if CommandLine.arguments[1] == "--check" { exit(0) }

do {
  let file = try AVAudioFile(forReading: URL(fileURLWithPath: CommandLine.arguments[1]))
  let transcriber = DictationTranscriber(locale: Locale(identifier: "th_TH"), preset: .timeIndexedLongDictation)
  let analyzer = SpeechAnalyzer(modules: [transcriber])
  let words = Task { () -> [[Any]] in
    var out: [[Any]] = []
    for try await result in transcriber.results {
      for run in result.text.runs {
        guard let range = run.audioTimeRange else { continue }
        out.append([String(result.text[run.range].characters), range.start.seconds, range.end.seconds])
      }
    }
    return out
  }
  if let last = try await analyzer.analyzeSequence(from: file) {
    try await analyzer.finalizeAndFinish(through: last)
  } else {
    await analyzer.cancelAndFinishNow()
  }
  FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: try await words.value))
} catch {
  stop(1, error.localizedDescription)
}
