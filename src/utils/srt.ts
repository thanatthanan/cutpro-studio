import { TimelineClip } from '../types/editor';

export interface SrtCue {
  start: number;
  end: number;
  text: string;
}

function parseSrtTime(tc: string): number {
  const m = tc.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return 0;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const sec = parseInt(m[3], 10);
  const ms = parseInt(m[4].padEnd(3, '0'), 10);
  return h * 3600 + min * 60 + sec + ms / 1000;
}

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const totalMs = Math.round(safe * 1000);
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseSrt(raw: string): SrtCue[] {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!cleaned) return [];

  const blocks = cleaned.split(/\n{2,}/);
  const cues: SrtCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    let timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;

    const [rawStart, rawEnd] = lines[timeLineIdx].split('-->').map((s) => s.trim().split(' ')[0]);
    const start = parseSrtTime(rawStart);
    const end = parseSrtTime(rawEnd);
    const text = lines.slice(timeLineIdx + 1).join('\n').trim();
    if (text && end > start + 0.05) {
      cues.push({ start, end, text });
    }
  }

  return cues;
}

export function exportClipsToSrt(clips: TimelineClip[]): string {
  const textClips = clips
    .filter((c) => c.type === 'text' && c.enabled)
    .sort((a, b) => a.startTime - b.startTime);

  return textClips
    .map((c, idx) => {
      const content = c.textStyle?.content || c.name || '';
      return `${idx + 1}\n${formatSrtTime(c.startTime)} --> ${formatSrtTime(c.startTime + c.duration)}\n${content}`;
    })
    .join('\n\n');
}

export function cuesToSrt(cues: SrtCue[]): string {
  return cues
    .map((c, idx) => `${idx + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}`)
    .join('\n\n');
}

// แปลงเวลาซับจากเวลาในไฟล์ → เวลาบนไทม์ไลน์ของคลิปที่ตัดไว้ (เก็บเฉพาะช่วงที่อยู่ในคลิป)
export function mapCuesToClip(
  cues: SrtCue[],
  clip: { startTime: number; sourceStart: number; duration: number; speed: number }
): SrtCue[] {
  const srcEnd = clip.sourceStart + clip.duration * clip.speed;
  return cues
    .filter((c) => c.end > clip.sourceStart && c.start < srcEnd)
    .map((c) => ({
      text: c.text,
      start: clip.startTime + (Math.max(c.start, clip.sourceStart) - clip.sourceStart) / clip.speed,
      end: clip.startTime + (Math.min(c.end, srcEnd) - clip.sourceStart) / clip.speed,
    }))
    .filter((c) => c.end - c.start > 0.05);
}
