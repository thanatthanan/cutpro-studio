// ตัดช่วงเงียบอัตโนมัติ — คำนวณช่วงเวลาบนไทม์ไลน์ที่เงียบ แล้วตัดออกแบบ Ripple ทุกแทร็กที่เลือก
import { Marker, TimelineClip } from '../types/editor';
import { uid } from './timecode';

export type Range = [number, number];

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const EPS = 0.001;

/** รวมช่วงที่ทับ/ติดกัน แล้วเรียงตามเวลา */
export function mergeRanges(ranges: Range[]): Range[] {
  const sorted = ranges.filter(([s, e]) => e - s > EPS).sort((a, b) => a[0] - b[0]);
  const out: Range[] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + EPS) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** ช่วง [a,b] ลบด้วยชุดช่วง (ที่ merge แล้ว) */
export function subtractRanges([a, b]: Range, cuts: Range[]): Range[] {
  const out: Range[] = [];
  let cur = a;
  for (const [s, e] of cuts) {
    if (e <= cur + EPS) continue;
    if (s >= b - EPS) break;
    if (s > cur + EPS) out.push([cur, Math.min(s, b)]);
    cur = Math.max(cur, e);
    if (cur >= b - EPS) break;
  }
  if (b - cur > EPS) out.push([cur, b]);
  return out;
}

export interface SilenceDriver {
  clip: TimelineClip;
  /** ช่วงเงียบเป็นวินาทีของไฟล์ต้นฉบับ นับจาก clip.sourceStart */
  silences: Range[];
}

export interface SilenceOptions {
  minSilence: number; // วินาที — ช่วงเงียบที่สั้นกว่านี้ (หลังเผื่อขอบ) ไม่ตัด
  padding: number; // วินาที — เว้นไว้ก่อน/หลังเสียงพูด จะได้ไม่ตัดชิดคำ
}

/**
 * ช่วงไทม์ไลน์ที่ "เงียบจริง" = ช่วงที่มีคลิปเสียงที่ใช้ฟังอยู่ แต่ไม่มีคลิปไหนมีเสียงพูดเลย
 * (ถ้าสองไมค์ทับกัน ต้องเงียบทั้งคู่) ช่วงที่ไม่มีคลิปเสียงเลยจะไม่ถูกแตะ
 */
export function computeSilentRanges(drivers: SilenceDriver[], opts: SilenceOptions): Range[] {
  const covered: Range[] = [];
  const speech: Range[] = [];
  for (const { clip, silences } of drivers) {
    const speed = clip.effects.speed || 1;
    const a = clip.startTime;
    const b = clip.startTime + clip.duration;
    covered.push([a, b]);
    const silentTl = mergeRanges(
      silences.map(([s, e]) => [Math.max(a, a + s / speed), Math.min(b, a + e / speed)] as Range)
    );
    speech.push(...subtractRanges([a, b], silentTl));
  }
  const speechM = mergeRanges(speech);
  const silent: Range[] = [];
  for (const span of mergeRanges(covered)) silent.push(...subtractRanges(span, speechM));

  const pad = Math.max(0, opts.padding);
  const timelineStart = Math.min(...drivers.map((d) => d.clip.startTime));
  const timelineEnd = Math.max(...drivers.map((d) => d.clip.startTime + d.clip.duration));
  return silent
    .map(([s, e]) => {
      // ไม่ต้องเผื่อขอบที่ต้น/ท้ายไทม์ไลน์ (ไม่มีเสียงพูดฝั่งนั้น)
      const ns = s <= timelineStart + EPS ? s : s + pad;
      const ne = e >= timelineEnd - EPS ? e : e - pad;
      return [r3(ns), r3(ne)] as Range;
    })
    .filter(([s, e]) => e - s >= Math.max(0.05, opts.minSilence));
}

/** เวลาเดิม → เวลาใหม่หลังตัดช่วง (เวลาในช่วงที่ตัด = จุดเริ่มของช่วงนั้น) */
export function makeTimeMapper(ranges: Range[]) {
  const cuts = mergeRanges(ranges);
  return (t: number) => {
    let removed = 0;
    for (const [s, e] of cuts) {
      if (t <= s) break;
      removed += Math.min(t, e) - s;
    }
    return r3(Math.max(0, t - removed));
  };
}

export interface RemoveRangesResult {
  clips: TimelineClip[];
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
  removedSeconds: number;
}

/**
 * ตัดช่วงเวลาออกจากไทม์ไลน์แบบ Ripple บนแทร็กที่อยู่ใน cutTrackIds
 * - วิดีโอ/เสียง: แยกเป็นชิ้นตามช่วงที่เหลือ (ชิ้นแรกใช้ id เดิม) คลิปที่ลิงก์กันได้ linkId ใหม่ร่วมกันต่อชิ้น
 * - ข้อความ/ภาพนิ่ง: เป็นคลิปเดียวที่สั้นลง (ไม่หั่นเป็นท่อน ๆ)
 * แทร็กที่ไม่ได้เลือกไม่ถูกแตะเลย
 */
export function removeTimeRanges(
  clips: TimelineClip[],
  markers: Marker[],
  inPoint: number | null,
  outPoint: number | null,
  ranges: Range[],
  cutTrackIds: Set<string>
): RemoveRangesResult {
  const cuts = mergeRanges(ranges);
  const map = makeTimeMapper(cuts);
  const removedSeconds = r3(cuts.reduce((sum, [s, e]) => sum + (e - s), 0));
  const linkMap = new Map<string, string>();
  const out: TimelineClip[] = [];

  for (const c of clips) {
    if (!cutTrackIds.has(c.trackId)) {
      out.push(c);
      continue;
    }
    const a = c.startTime;
    const b = c.startTime + c.duration;
    const parts = subtractRanges([a, b], cuts).filter(([s, e]) => e - s >= 0.04);
    if (parts.length === 0) continue;

    if (c.type === 'text' || c.type === 'image') {
      const ns = map(a);
      const ne = map(b);
      if (ne - ns >= 0.04) out.push({ ...c, startTime: ns, duration: r3(ne - ns) });
      continue;
    }

    const untouched = parts.length === 1 && Math.abs(parts[0][0] - a) < EPS && Math.abs(parts[0][1] - b) < EPS;
    if (untouched) {
      out.push({ ...c, startTime: map(a) });
      continue;
    }

    const speed = c.effects.speed || 1;
    parts.forEach(([s, e], i) => {
      const first = i === 0;
      const last = i === parts.length - 1;
      const newStart = map(s);
      let linkId = c.linkId;
      if (c.linkId) {
        const key = `${c.linkId}@${newStart.toFixed(2)}`;
        if (!linkMap.has(key)) linkMap.set(key, uid('lnk'));
        linkId = linkMap.get(key);
      }
      const offset = s - a;
      let keyframes = c.keyframes;
      if (keyframes && offset > EPS) {
        keyframes = Object.fromEntries(
          Object.entries(keyframes).map(([k, kfs]) => [k, (kfs || []).map((kf) => ({ ...kf, time: r3(kf.time - offset) }))])
        );
      }
      out.push({
        ...c,
        id: first ? c.id : uid('clip'),
        startTime: newStart,
        duration: r3(e - s),
        sourceStart: r3(c.sourceStart + offset * speed),
        linkId,
        effects: {
          ...c.effects,
          fadeIn: first ? c.effects.fadeIn : 0,
          fadeOut: last ? c.effects.fadeOut : 0,
        },
        textStyle: c.textStyle ? { ...c.textStyle } : undefined,
        transitionIn: first ? c.transitionIn : undefined,
        transitionOut: last ? c.transitionOut : undefined,
        keyframes,
      });
    });
  }

  const inCut = (t: number) => cuts.some(([s, e]) => t > s + EPS && t < e - EPS);
  return {
    clips: out,
    markers: markers.filter((m) => !inCut(m.time)).map((m) => ({ ...m, time: map(m.time) })),
    inPoint: inPoint === null ? null : map(inPoint),
    outPoint: outPoint === null ? null : map(outPoint),
    removedSeconds,
  };
}
