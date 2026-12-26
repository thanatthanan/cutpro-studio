// ตัดช่วงเงียบอัตโนมัติ — คำนวณช่วงเวลาบนไทม์ไลน์ที่เงียบ แล้วตัดออกแบบ Ripple ทุกแทร็กที่เลือก
import { ClipKeyframes, Keyframe, Marker, TimelineClip } from '../types/editor';
import { evaluateKeyframeTrack } from './clipEvaluation';
import { cutMotion } from './textStyle';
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
function coverageAndSpeech(drivers: SilenceDriver[]) {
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
  return { covered, speechM: mergeRanges(speech) };
}

export function computeSilentRanges(drivers: SilenceDriver[], opts: SilenceOptions): Range[] {
  const { covered, speechM } = coverageAndSpeech(drivers);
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
  /** เวลาเดิม → เวลาใหม่ */
  mapTime: (t: number) => number;
}

/** keyframe ของคลิปที่สั้นลงทั้งชิ้น: ยังตรงกับเนื้อหาเดิม ส่วนที่อยู่ในช่วงที่ตัดยุบเหลือค่าก่อนและหลังรอยตัด */
function remapKeyframes(keyframes: ClipKeyframes, clip: TimelineClip, cuts: Range[], mapTime: (t: number) => number): ClipKeyframes {
  const origin = mapTime(clip.startTime);
  const at = (local: number) => r3(mapTime(clip.startTime + local) - origin);
  const inside = cuts
    .map(([s, e]): Range => [s - clip.startTime, e - clip.startTime])
    .filter(([s, e]) => e > 0 && s < clip.duration);
  const remap = (kfs: Keyframe[]) => {
    const points = kfs.filter((k) => !inside.some(([s, e]) => k.time > s && k.time < e)).map((k) => ({ ...k, time: at(k.time) }));
    for (const [s, e] of inside) {
      const [before, after] = [s, e].map((t) => evaluateKeyframeTrack(kfs, t, 0));
      if (s > 0) points.push({ time: at(s), value: before });
      if (e < clip.duration && (s <= 0 || before !== after)) points.push({ time: s > 0 ? r3(at(s) + 0.04) : 0, value: after });
    }
    points.sort((x, y) => x.time - y.time);
    return points.filter((p, i) => points[i + 1]?.time !== p.time);
  };
  return Object.fromEntries(Object.entries(keyframes).map(([prop, kfs]) => [prop, kfs?.length ? remap(kfs) : kfs]));
}

/**
 * ตัดช่วงเวลาออกจากไทม์ไลน์แบบ Ripple บนแทร็กที่อยู่ใน cutTrackIds
 * - วิดีโอ/เสียง: แยกเป็นชิ้นตามช่วงที่เหลือ (ชิ้นแรกใช้ id เดิม) คลิปที่ลิงก์กันได้ linkId ใหม่ร่วมกันต่อชิ้น
 * - ข้อความ/ภาพนิ่ง และคลิปใน keepWhole: เป็นคลิปเดียวที่สั้นลง (ไม่หั่นเป็นท่อน ๆ) เล่นต่อเนื่องข้ามรอยตัด
 * แทร็กที่ไม่ได้เลือกไม่ถูกแตะเลย
 */
export function removeTimeRanges(
  clips: TimelineClip[],
  markers: Marker[],
  inPoint: number | null,
  outPoint: number | null,
  ranges: Range[],
  cutTrackIds: Set<string>,
  keepWhole: Set<string> = new Set()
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

    if (c.type === 'text' || c.type === 'image' || keepWhole.has(c.id)) {
      const startTime = map(a);
      const duration = r3(map(b) - startTime);
      // ข้อความที่เหลือแค่แวบเดียวอ่านไม่ทัน เอาออกไปเลย
      const sliver = c.type === 'text' && duration < 0.3 && duration < c.duration / 2;
      if (duration < 0.04 || sliver) continue;
      const shorter = duration < r3(c.duration) - EPS;
      out.push({ ...c, startTime, duration, keyframes: shorter && c.keyframes ? remapKeyframes(c.keyframes, c, cuts, map) : c.keyframes });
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
        textStyle: cutMotion(c.textStyle, first, last),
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
    mapTime: map,
  };
}

// ============================================================
// ลดเสียงเพลงอัตโนมัติ (Auto Ducking)
// ============================================================

export interface DuckOptions {
  duckPercent: number; // ระดับเพลงตอนมีเสียงพูด (% ของระดับปกติของคลิป)
  attack: number; // วินาที — เริ่มหรี่ก่อนเสียงพูด
  release: number; // วินาที — ค่อย ๆ ดังกลับหลังเสียงพูดจบ
  holdGap: number; // วินาที — ช่วงเงียบระหว่างประโยคที่สั้นกว่านี้ เพลงไม่ดังขึ้นมา (กันเพลงกระพือ)
}

/** ช่วงเวลาบนไทม์ไลน์ที่มีเสียงพูด (รวมช่วงเว้นสั้น ๆ ระหว่างคำเข้าด้วยกัน) */
export function computeSpeechRanges(drivers: SilenceDriver[], holdGap: number): Range[] {
  const { speechM } = coverageAndSpeech(drivers);
  const out: Range[] = [];
  for (const [s, e] of speechM) {
    const last = out[out.length - 1];
    if (last && s - last[1] < holdGap) last[1] = e;
    else out.push([s, e]);
  }
  return out.filter(([s, e]) => e - s >= 0.15).map(([s, e]) => [r3(s), r3(e)] as Range);
}

/**
 * Keyframe ระดับเสียง (เวลาเทียบกับต้นคลิป) ของคลิปเพลง 1 คลิป
 * คืน null ถ้าคลิปไม่ทับกับช่วงเสียงพูดเลย
 */
export function buildDuckKeyframes(clip: TimelineClip, speech: Range[], opts: DuckOptions): Keyframe[] | null {
  const base = clip.effects.volume ?? 100;
  const duck = Math.round(base * Math.max(0, Math.min(100, opts.duckPercent)) / 100);
  const a = clip.startTime;
  const b = clip.startTime + clip.duration;
  // ขยายช่วงด้วย attack/release แล้วรวมช่วงที่ต่อกัน
  const zones = mergeRanges(
    speech
      .map(([s, e]) => [s - opts.attack, e + opts.release] as Range)
      .filter(([s, e]) => s < b && e > a)
  );
  if (zones.length === 0) return null;
  const kfs: Keyframe[] = [];
  const push = (t: number, v: number) => {
    const time = r3(Math.max(0, Math.min(clip.duration, t - a)));
    const last = kfs[kfs.length - 1];
    if (last && Math.abs(last.time - time) < 0.002) last.value = v;
    else kfs.push({ time, value: v });
  };
  for (const [zs, ze] of zones) {
    const downEnd = zs + opts.attack; // ถึงระดับหรี่ตอนเสียงพูดเริ่ม
    const upStart = ze - opts.release; // เริ่มดังกลับตอนเสียงพูดจบ
    if (zs > a) push(zs, base);
    push(Math.max(a, downEnd), duck);
    push(Math.min(b, Math.max(downEnd, upStart)), duck);
    if (ze < b) push(ze, base);
  }
  if (kfs[0].time > 0.001) kfs.unshift({ time: 0, value: base });
  return kfs;
}

/** เรียก /api/silence-detect แล้วรอผล — คืนช่วงเงียบต่อคลิป (key = clip.id) */
export async function detectSilencesRemote(
  items: { key: string; name: string; assetId: string; path: string; sourceStart: number; duration: number }[],
  noiseDb: number,
  onProgress: (progress: number, message: string) => void
): Promise<{ silences: Record<string, Range[]>; errors: string[] }> {
  const res = await fetch('/api/silence-detect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, noiseDb }),
  });
  const { jobId, error } = await res.json();
  if (!jobId) throw new Error(error || 'เริ่มงานไม่สำเร็จ');
  for (;;) {
    await new Promise((r) => setTimeout(r, 600));
    const job = await (await fetch(`/api/silence-detect/${jobId}`)).json();
    onProgress(job.progress || 0, job.message || '');
    if (job.status === 'error') throw new Error(job.error);
    if (job.status !== 'done') continue;
    const silences: Record<string, Range[]> = {};
    const errors: string[] = [];
    for (const [id, r] of Object.entries(job.result.results as Record<string, { silences?: Range[]; error?: string }>)) {
      if (r.silences) silences[id] = r.silences;
      else errors.push(`${items.find((i) => i.key === id)?.name || id}: ${r.error}`);
    }
    return { silences, errors };
  }
}
