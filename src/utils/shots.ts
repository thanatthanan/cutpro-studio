// ช็อตจากคลังฟุตเทจ: วางเป็นภาพแทรกบนไทม์ไลน์ หรือใช้แทนช็อตที่วางไว้แล้ว
import {
  DEFAULT_EFFECTS,
  type ClipKeyframes,
  type ClipTransition,
  type MediaAsset,
  type ProjectData,
  type SequenceSettings,
  type TimelineClip,
  type Track,
} from '../types/editor';
import { fillFactor, fillScale } from './autoCrop';
import { planProjectInsert } from './insertProject';
import { endOf, isLibraryFile, joinWords, type SpokenItem } from './transcript';

/** ช็อตที่เซิร์ฟเวอร์เสนอ: ช่วงหนึ่งของคลิปในคลัง */
export interface Shot {
  id: string;
  /** ชื่อภาพตัวอย่างของคลิป: /api/shots/thumb/<key>-<ลำดับ>.jpg */
  key: string;
  path: string;
  name: string;
  /** ทริปหรืองานที่ถ่าย */
  title: string;
  date: string;
  width: number;
  height: number;
  duration: number;
  /** ลำดับภาพที่ตรงกับที่หา และเวลาของทุกภาพในคลิป */
  frame: number;
  times: number[];
  /** ช่วงที่แนะนำให้ใช้ */
  start: number;
  length: number;
  /** คำในประโยคที่ทำให้เสนอช็อตนี้ และตำแหน่งในประโยค */
  word: string | null;
  at: number;
}

export interface Project {
  sequence: SequenceSettings;
  clips: TimelineClip[];
  tracks: Track[];
  assets: Record<string, MediaAsset>;
}

export interface Placement {
  asset: MediaAsset;
  /** เวลาบนไทม์ไลน์ */
  start: number;
  duration: number;
  sourceStart: number;
}

const EPS = 0.01;
const speedOf = (c: TimelineClip) => c.effects.speed || 1;
const during = (c: TimelineClip, start: number, end: number) => c.startTime < end - EPS && endOf(c) > start + EPS;
const orderOf = (tracks: Track[]) => new Map(tracks.map((t) => [t.id, t.order]));

/** ฟุตเทจที่วางทับคลิปหลักอยู่ (ไม่นับโลโก้ กราฟิก และซับ) */
export function cutaways({ clips, tracks, assets }: Project): TimelineClip[] {
  const order = orderOf(tracks);
  const isFootage = (c: TimelineClip) => c.type === 'video' && c.enabled && Boolean(assets[c.assetId]) && !isLibraryFile(assets[c.assetId]);
  const footage = clips.filter(isFootage);
  return footage.filter((c) => footage.some((o) => o !== c && (order.get(o.trackId) ?? 0) < (order.get(c.trackId) ?? 0) && during(o, c.startTime, endOf(c))));
}

/** ทรานซิชันที่ภาพแทรกในโปรเจกต์นี้ใช้บ่อยที่สุด จะได้หน้าตาเหมือนที่วางไว้แล้ว */
function usualTransitions(project: Project): Pick<TimelineClip, 'transitionIn' | 'transitionOut'> {
  const count = new Map<string, number>();
  for (const c of cutaways(project)) {
    const look = JSON.stringify([c.transitionIn ?? null, c.transitionOut ?? null]);
    count.set(look, (count.get(look) ?? 0) + 1);
  }
  const [top] = [...count].sort((a, b) => b[1] - a[1]);
  if (!top) return {};
  const [transitionIn, transitionOut] = JSON.parse(top[0]) as (ClipTransition | null)[];
  return { transitionIn: transitionIn ?? undefined, transitionOut: transitionOut ?? undefined };
}

const shorten = (t: ClipTransition | undefined, duration: number) => t && { ...t, duration: Math.min(t.duration, duration / 3) };

/**
 * วางช็อตเป็นภาพแทรก เต็มเฟรม ปิดเสียง: อยู่เหนือฟุตเทจทุกชั้นในช่วงนั้น แต่ใต้ซับ ข้อความ และโลโก้
 * แทร็กที่มีอยู่ไม่ว่างค่อยสร้างใหม่ · ไม่แก้คลิปเดิม
 */
export function placeShots(project: Project, shots: Placement[], uid: (prefix: string) => string) {
  const look = usualTransitions(project);
  let { tracks, clips } = project;
  const assets = { ...project.assets };
  const added: TimelineClip[] = [];
  for (const { asset, start, duration, sourceStart } of shots) {
    const order = orderOf(tracks);
    const isGraphic = (c: TimelineClip) => c.type === 'image' || (c.type === 'video' && isLibraryFile(assets[c.assetId]));
    const footage = clips.filter((c) => c.type === 'video' && c.enabled && during(c, start, start + duration) && !isGraphic(c));
    const above = Math.max(0, ...footage.map((c) => order.get(c.trackId) ?? 0));
    const clip: TimelineClip = {
      id: 'shot',
      assetId: asset.id,
      type: 'video',
      name: asset.name,
      trackId: 'shots',
      startTime: start,
      duration,
      sourceStart,
      sourceDuration: asset.duration,
      enabled: true,
      effects: { ...DEFAULT_EFFECTS, muted: true, scale: fillScale(asset, project.sequence) },
      transitionIn: shorten(look.transitionIn, duration),
      transitionOut: shorten(look.transitionOut, duration),
    };
    const insert: ProjectData = {
      version: 1,
      sequence: project.sequence,
      tracks: [{ id: 'shots', name: 'V2', type: 'video', order: 1, muted: false, solo: false, locked: false }],
      clips: [clip],
      assets: { [asset.id]: asset },
      markers: [],
      inPoint: null,
      outPoint: null,
    };
    const plan = planProjectInsert({ tracks, clips, assets }, insert, start, uid, { above, onTop: isGraphic });
    tracks = plan.tracks;
    clips = [...clips, ...plan.clips];
    for (const a of plan.newAssets) assets[a.id] = a;
    added.push(...plan.clips);
  }
  return { tracks, clips, added };
}

// ค่าสีที่ "จับคู่สี" คำนวณให้ช็อตเดิมโดยเฉพาะ ใช้กับภาพอื่นแล้วเพี้ยน
const MATCHED_COLOR = ['gainR', 'gainG', 'gainB', 'liftR', 'liftG', 'liftB'] as const;

/**
 * ใส่ช็อตใหม่ลงในคลิปเดิม: ตำแหน่ง ความยาว ความเร็ว ทรานซิชัน และสีที่ปรับมือไว้คงเดิม
 * ช็อตเดิมเต็มเฟรม → ช็อตใหม่ก็เต็มเฟรม (ซูมเพิ่มเท่าเดิม) · วางเป็นช่องเล็ก → กินพื้นที่ช่องเดิม
 */
export function swapShot(clip: TimelineClip, before: MediaAsset, asset: MediaAsset, sourceStart: number, sequence: SequenceSettings): TimelineClip {
  const effects = { ...clip.effects };
  for (const k of MATCHED_COLOR) delete effects[k];

  const fit = (a: MediaAsset) => Math.min(sequence.width / a.width, sequence.height / a.height);
  const fills = (v: number) => v >= 100 * fillFactor(before, sequence) - 1.5;
  const full = fills(effects.scale);
  const boxed = Math.max((before.width * fit(before)) / (asset.width * fit(asset)), (before.height * fit(before)) / (asset.height * fit(asset)));
  const ratio = full ? fillFactor(asset, sequence) / fillFactor(before, sequence) : boxed;
  const least = full ? fillScale(asset, sequence) : 0; // ค่าที่เต็มจออยู่แล้ว ปัดเศษแล้วต้องยังเต็ม
  const scaled = (v: number) => Math.max(fills(v) ? least : 0, Math.min(400, Math.round(v * ratio)));
  effects.scale = scaled(effects.scale);
  const keyframes: ClipKeyframes | undefined = clip.keyframes && { ...clip.keyframes };
  if (keyframes?.scale) keyframes.scale = keyframes.scale.map((k) => ({ ...k, value: scaled(k.value) }));
  if (full) {
    // ตำแหน่งที่เลื่อนไว้คือการจัดกรอบของภาพเดิม
    effects.posX = 0;
    effects.posY = 0;
    if (effects.zoomPunch) Object.assign(effects, { zoomPunchDx: 0, zoomPunchDy: 0 });
    delete keyframes?.posX;
    delete keyframes?.posY;
  }

  const need = clip.duration * speedOf(clip);
  return {
    ...clip,
    assetId: asset.id,
    name: asset.name,
    sourceStart: Math.max(0, Math.min(sourceStart, asset.duration - need)),
    sourceDuration: asset.duration,
    effects,
    keyframes: keyframes && Object.keys(keyframes).length ? keyframes : undefined,
  };
}

/** ไฟล์เดียวกันเล่นตรงจังหวะกัน: ภาพกับเสียงของมันเอง แม้โปรเจกต์ไม่ได้ผูก (linkId) ไว้ */
const inSync = (a: TimelineClip, b: TimelineClip) =>
  a.assetId === b.assetId &&
  speedOf(a) === speedOf(b) &&
  during(a, b.startTime, endOf(b)) &&
  Math.abs(a.sourceStart - b.sourceStart - (a.startTime - b.startTime) * speedOf(a)) < 0.15;

/** เสียงของคลิปภาพนี้: อยู่ในตัว ผูกกันไว้ หรือแยกแทร็กแต่ตรงจังหวะกัน */
export const isSoundOf = (sound: TimelineClip, clip: TimelineClip) =>
  sound.id === clip.id || (Boolean(clip.linkId) && sound.linkId === clip.linkId) || inSync(sound, clip);

/** มีคำพูดอยู่ในคลิปภาพนี้ */
export const speaks = (clip: TimelineClip, lines: SpokenText[]) =>
  lines.some(
    (l) =>
      l.start < endOf(clip) &&
      l.end > clip.startTime &&
      l.words.some((w) => w.clip && isSoundOf(w.clip, clip))
  );

/** เสียงบรรยากาศของภาพนี้ */
const soundOf = (clip: TimelineClip, clips: TimelineClip[]) =>
  clips.filter(
    (c) =>
      c.type === 'audio' &&
      c.assetId === clip.assetId &&
      (clip.linkId ? c.linkId === clip.linkId : !c.linkId && inSync(c, clip) && Math.abs(c.startTime - clip.startTime) < 0.05 && Math.abs(c.duration - clip.duration) < 0.05)
  );

/** คลิปและเสียงที่ผูกอยู่ เก็บไว้ก่อนเปลี่ยนช็อต */
export const withSound = (clip: TimelineClip, clips: TimelineClip[]) => [clip, ...soundOf(clip, clips)];

/** คืนคลิปที่เก็บไว้กลับที่เดิม */
export function restoreClips(clips: TimelineClip[], saved: TimelineClip[]): TimelineClip[] {
  const byId = new Map(saved.map((c) => [c.id, c]));
  const kept = clips.map((c) => byId.get(c.id) ?? c);
  return [...kept, ...saved.filter((c) => !clips.some((x) => x.id === c.id))];
}

/** เปลี่ยนช็อตของคลิปหนึ่ง พร้อมเสียงบรรยากาศที่ผูกไว้ */
export function replaceShot(project: Project, clipId: string, asset: MediaAsset, sourceStart: number): TimelineClip[] | null {
  const clip = project.clips.find((c) => c.id === clipId);
  const before = clip && project.assets[clip.assetId];
  if (!clip || !before) return null;
  const next = swapShot(clip, before, asset, sourceStart, project.sequence);
  const sound = soundOf(clip, project.clips);
  return project.clips.flatMap((c) => {
    if (c === clip) return [next];
    if (!sound.includes(c)) return [c];
    if (!asset.hasAudio) return [];
    const offset = (c.startTime - clip.startTime) * speedOf(clip);
    return [{ ...c, assetId: asset.id, name: asset.name, sourceStart: Math.max(0, next.sourceStart + offset), sourceDuration: asset.duration }];
  });
}

// ---------- ภาพแทรกจากคำพูด ----------

/** ประโยคที่พูดบนไทม์ไลน์ */
export interface SpokenText {
  id: string;
  words: SpokenItem[];
  text: string;
  start: number;
  end: number;
  /** พูดใหม่อีกครั้งทีหลัง: เทคนี้น่าจะถูกตัดทิ้ง */
  retake: boolean;
}

/**
 * จังหวะภาพแทรกในคลิปที่ทำเสร็จแล้วของช่อง: คลิปยาว ภาพละ ~6 วิ ทุก ~15 วิ · คลิปแนวตั้ง ภาพละ ~3.3 วิ ทุก ~7 วิ
 * gap = เริ่มห่างกันอย่างน้อยกี่วินาที
 */
export const paceOf = ({ width, height }: SequenceSettings) => (height > width ? { length: 3.3, gap: 4.5 } : { length: 6, gap: 12 });

/** เรื่องหลักของคลิป: ชื่อคลิป และหัวข้อที่ค้างบนจอเกินครึ่งคลิป */
export function themeOf(sequence: SequenceSettings, clips: TimelineClip[]): string {
  const end = Math.max(0, ...clips.map(endOf));
  const headlines = clips.filter((c) => c.type === 'text' && c.enabled && c.duration > end / 2).map((c) => c.textStyle?.content ?? '');
  return [...new Set([sequence.name, ...headlines])].join(' ').replace(/_/g, ' ');
}

/** เวลาที่เริ่มพูดตัวอักษรที่ตำแหน่ง at ของประโยค */
export function timeOf(line: SpokenText, at: number): number {
  if (at <= 0) return line.start;
  const texts = line.words.map((w) => w.text);
  for (let i = 0; i < texts.length; i++) if (joinWords(texts.slice(0, i + 1)).length > at) return line.words[i].start;
  return line.start;
}

/** ช่วงที่จะใช้เมื่อเลือกภาพหนึ่งในคลิป: ให้ภาพนั้นอยู่ช่วงต้น */
export const startAt = (shot: Shot, frame: number, length: number) =>
  Math.max(0, Math.min(frame === shot.frame ? shot.start : shot.times[frame] - length * 0.35, shot.duration - length));

const FLASH = 1.2; // เห็นคนพูดแวบสั้นกว่านี้ระหว่างภาพแทรกสองภาพ ดูเหมือนกระตุก: ต่อให้ชิดกันแทน
/**
 * ช่วงของภาพแทรกแต่ละจุด: เริ่มตรงคำที่พูดถึง จบตรงท้ายประโยคที่ใกล้ความยาวปกติที่สุด
 * ไม่ทับจุดถัดไปและไม่ทับภาพแทรกที่วางไว้แล้ว (there)
 */
export function spansFor(
  spots: { line: SpokenText; at: number }[],
  lines: SpokenText[],
  length: number,
  there: { startTime: number; duration: number }[] = []
): { start: number; end: number }[] {
  const starts = spots.map(({ line, at }) => Math.max(0, timeOf(line, at) - 0.15));
  const stops = [...starts, ...there.map((c) => c.startTime)].sort((a, b) => a - b);
  let last = -Infinity;
  return starts.map((said) => {
    const before = Math.max(last, ...there.map((c) => c.startTime + c.duration).filter((e) => e < said + FLASH));
    const start = Math.abs(said - before) < FLASH ? before : said;
    const ideal = start + length;
    const ends = lines.map((l) => l.end + 0.1).filter((e) => e > start + length * 0.6 && e < start + length * 1.4);
    const end = ends.reduce((a, b) => (Math.abs(b - ideal) < Math.abs(a - ideal) ? b : a), ends[0] ?? ideal);
    const stop = stops.find((t) => t > Math.max(start, said) + EPS) ?? Infinity;
    last = stop - end < FLASH ? stop : end;
    return { start, end: last };
  });
}

/** ประโยคที่ยังไม่มีภาพแทรก และมีที่ว่างพอให้วาง */
export const hasRoom = (line: SpokenText, there: { startTime: number; duration: number }[], length: number) =>
  !there.some((c) => c.startTime < line.end + length * 0.35 && c.startTime + c.duration > line.start);
