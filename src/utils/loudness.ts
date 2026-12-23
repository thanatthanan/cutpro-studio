import type { ExportLoudnessResult } from '../components/ExportModal';

export function loudnessSummary(l: ExportLoudnessResult): string {
  if (l.skipped) return `ไม่ได้ปรับความดัง: ${l.skipped}`;
  const peak = l.outputTP != null ? ` · Peak ${l.outputTP.toFixed(1)} dBTP` : '';
  return `ความดัง ${l.inputI?.toFixed(1)} → ${(l.outputI ?? l.targetI).toFixed(1)} LUFS${peak}`;
}
