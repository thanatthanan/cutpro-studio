import type { TimelineClip, Track } from '../types/editor';

/**
 * เลื่อนช่วงภาพของช็อต (Slip): ตำแหน่งกับความยาวบนไทม์ไลน์คงเดิม เปลี่ยนแค่ว่าใช้ช่วงไหนของไฟล์
 * คลิปที่เลื่อนไปด้วยกันคือภาพกับเสียงที่ลิงก์กัน เสียงจึงยังตรงกับภาพ · alone = เฉพาะคลิปที่จับ · แทร็กที่ล็อกไม่ขยับ
 */
export function slipGroup(clip: TimelineClip, clips: TimelineClip[], tracks: Track[], alone = false): TimelineClip[] {
  const locked = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
  const together = (c: TimelineClip) => c.id === clip.id || (!alone && Boolean(clip.linkId) && c.linkId === clip.linkId);
  return clips.filter((c) => together(c) && (c.type === 'video' || c.type === 'audio') && !locked.has(c.trackId));
}

/** เลื่อนได้กี่วินาทีของไฟล์ ก่อนที่คลิปใดในกลุ่มจะชนต้นไฟล์ (min) หรือท้ายไฟล์ (max) */
export function slipRoom(group: TimelineClip[]): { min: number; max: number } {
  if (!group.length) return { min: 0, max: 0 };
  return {
    min: Math.min(0, Math.max(...group.map((c) => -c.sourceStart))),
    max: Math.max(0, Math.min(...group.map((c) => (c.sourceDuration || 0) - c.sourceStart - c.duration * (c.effects.speed || 1)))),
  };
}

/** เวลาในไฟล์ นาที:วินาที.ทศนิยม */
export function fileTime(seconds: number): string {
  const hundredths = Math.max(0, Math.round(seconds * 100));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(hundredths / 6000))}:${pad(Math.floor(hundredths / 100) % 60)}.${pad(hundredths % 100)}`;
}

/** เลื่อนไป by วินาทีของไฟล์ นับจากจุดที่ group จำไว้ ทุกคลิปไปเท่ากันและไม่เลยขอบไฟล์ */
export function slipBy(group: TimelineClip[], by: number): (c: TimelineClip) => TimelineClip {
  const { min, max } = slipRoom(group);
  const to = Math.max(min, Math.min(max, by));
  const from = new Map(group.map((c) => [c.id, c.sourceStart]));
  return (c) => (from.has(c.id) ? { ...c, sourceStart: from.get(c.id)! + to } : c);
}
