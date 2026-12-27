// ทำ Shorts 9:16 จากบทพูดของคลิปยาว: เลือกบรรทัด → ได้โปรเจกต์ใหม่ที่ตัดต่อไว้ให้ครบ
// ค่าต่าง ๆ (ขนาด ตำแหน่ง จังหวะ ความดังเพลง) มาจาก Shorts ที่ทำเสร็จแล้วของช่อง · ไม่แตะคลิปยาวเลย
import { DEFAULT_EFFECTS, type ClipEffects, type Marker, type MediaAsset, type ProjectData, type SequenceSettings, type TimelineClip, type Track } from '../types/editor';
import { fillFactor } from './autoCrop';
import { applyPunch } from './jumpZoom';
import { mergeRanges, removeTimeRanges, subtractRanges, type Range } from './silence';
import { buildCues, commonLook, defaultLook, existingSubtitles, measurer, textClip, type SubtitleLook } from './subtitles';
import {
  AFTER,
  BEFORE,
  endOf,
  gapBetween,
  isLibraryFile,
  joinWords,
  markFillers,
  planCut,
  soundEnd,
  soundStart,
  spokenItems,
  spokenLines,
  voiceClips,
  type SpokenItem,
  type SpokenLine,
  type Transcripts,
} from './transcript';
import { uid } from './timecode';

export const SHORT_FRAME = { width: 1080, height: 1920 };

const speedOf = (c: TimelineClip) => c.effects.speed || 1;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const lengthOf = (ranges: Range[]) => ranges.reduce((n, [s, e]) => n + e - s, 0);

// ---------- เสนอหัวข้อ ----------

export interface Topic {
  id: string;
  title: string;
  lines: SpokenLine[];
  seconds: number;
}

/** ความยาวของ Short หนึ่งคลิป (วินาที) */
const LENGTH = { min: 25, ideal: 45, max: 62 };
const OPENING = /^(แต่|ส่วน|อีก|ต่อมา|ในเรื่อง|เรื่อง|พูดถึง|มาพูด|ทีนี้|นอกจาก|รวมถึง|แล้วก็|ถ้า|สำหรับ|โดย|ต่อไป|สุดท้าย|สรุป|เวลา|ปกติ)/;
const NEW_SUBJECT = /^(แต่ถ้า|ส่วน|อีกส่วน|ต่อมา|ในเรื่อง|เรื่อง|พูดถึง|สำหรับ|สรุป)/;

const thaiWords = new Intl.Segmenter('th', { granularity: 'word' });
/** ตัดข้อความให้สั้นลงโดยไม่หั่นกลางคำ */
function shorten(text: string, max: number): string {
  let out = '';
  for (const { segment } of thaiWords.segment(text)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return out.trim() || text.slice(0, max);
}

const isSpoken = (l: SpokenLine) => l.items[0].kind === 'word';
export const lineText = (l: SpokenLine) => joinWords(l.items.filter((w) => w.kind === 'word' && w.flag !== 'filler').map((w) => w.text));

/** เวลาที่บรรทัดนี้ใช้ใน Short (ช่วงเว้นยาวถูกตัดให้สั้นลงแล้ว) */
const lineSeconds = ({ items }: SpokenLine) =>
  items.reduce((n, w, i) => n + w.end - w.start + (items[i + 1] ? Math.min(LONG_PAUSE, Math.max(0, items[i + 1].start - w.end)) : 0.2), 0);

/** ขึ้นหัวข้อใหม่ตรงบรรทัดนี้ได้ดีแค่ไหน: เว้นจังหวะนาน เปลี่ยนไฟล์ จบประโยคก่อนหน้า หรือเปิดเรื่องใหม่ */
function topicBreak(before: SpokenLine, line: SpokenLine): number {
  const last = before.items[before.items.length - 1];
  const text = lineText(line);
  return (
    Math.min(1.2, line.items[0].start - last.end) * 1.2 +
    (last.clip!.assetId !== line.items[0].clip!.assetId ? 2 : 0) +
    (/(ครับ|ค่ะ|คะ|นะ)$/.test(last.text) ? 0.8 : 0) +
    (OPENING.test(text) ? 0.5 : 0) +
    (NEW_SUBJECT.test(text) ? 0.7 : 0)
  );
}

/** แบ่งบรรทัดเป็นช่วงที่ยาวพอดีหนึ่ง Short (หาทางแบ่งที่ดีที่สุดทั้งชุด) */
function splitTopics(lines: SpokenLine[]): SpokenLine[][] {
  const upTo = [0];
  for (const l of lines) upTo.push(upTo[upTo.length - 1] + lineSeconds(l));
  if (upTo[lines.length] <= LENGTH.max * 1.12) return [lines];
  const best = [0];
  const from = [0];
  for (let end = 1; end <= lines.length; end++) {
    best[end] = Infinity;
    for (let start = end - 1; start >= 0; start--) {
      const length = upTo[end] - upTo[start];
      if (length > LENGTH.max * 1.6 && start < end - 1) break;
      const cost =
        best[start] +
        1.2 +
        Math.max(0, (LENGTH.min - length) / LENGTH.min) * 6 +
        Math.max(0, (length - LENGTH.max) / LENGTH.max) * 14 +
        ((length - LENGTH.ideal) / LENGTH.ideal) ** 2 -
        (start ? topicBreak(lines[start - 1], lines[start]) : 0);
      if (cost < best[end]) {
        best[end] = cost;
        from[end] = start;
      }
    }
  }
  const out: SpokenLine[][] = [];
  for (let end = lines.length; end > 0; end = from[end]) out.unshift(lines.slice(from[end], end));
  return out;
}

/** หัวข้อที่น่าทำเป็น Short: ตาม Marker ของคลิปยาว (หัวข้อที่ยาวเกินแบ่งเป็นตอน) · ไม่มี Marker แบ่งจากจังหวะพูด */
export function suggestTopics(lines: SpokenLine[], markers: Marker[]): Topic[] {
  const spoken = lines.filter(isSpoken);
  const marks = markers.slice().sort((x, y) => x.time - y.time);
  const chapters = marks.length
    ? marks.map((m, i) => ({
        title: m.label.trim(),
        lines: spoken.filter((l) => l.items[0].start >= m.time - 0.3 && l.items[0].start < (marks[i + 1]?.time ?? Infinity) - 0.3),
      }))
    : [{ title: '', lines: spoken }];
  return chapters.flatMap(({ title, lines: chapter }) => {
    const parts = chapter.length ? splitTopics(chapter) : [];
    return parts
      .map((part, i): Topic => ({
        id: part[0].id,
        title: !title ? shorten(lineText(part[0]), 48) : parts.length > 1 ? `${title} (${i + 1}/${parts.length})` : title,
        lines: part,
        seconds: part.reduce((n, l) => n + lineSeconds(l), 0),
      }))
      .filter((t) => t.seconds >= 15);
  });
}

// ---------- Shorts ที่ทำไปแล้ว ----------

export interface MadeShort {
  name: string; // ชื่อไฟล์ เช่น Short_05_Home_vs_Public_Charging_v1
  category: string; // โฟลเดอร์หมวด เช่น 01_Cost_Charging ('' = ไม่แยกหมวด)
  here: boolean; // ของทริปนี้ (false = ทริปอื่นของช่อง)
  project: ProjectData;
}

const shortNumber = (name: string) => Number(/^Short[_ -]*(\d+)/i.exec(name)?.[1] ?? 0);
export const shortLabel = (name: string) => (shortNumber(name) ? `Short ${String(shortNumber(name)).padStart(2, '0')}` : name.slice(0, 24));

const withoutVersion = (name: string) => name.replace(/_v\d+$/, '');

/**
 * ชื่อไฟล์ของ Short ถัดไป เช่น Short_10_โหมดถนนลื่น (lastNumber = เลขมากสุดของช่อง)
 * หัวข้อที่เคยทำด้วยชื่อนี้แล้ว (done = "Short 10") ใช้ชื่อเดิม ได้เป็นเวอร์ชันถัดไป
 */
export function nextName(made: MadeShort[], lastNumber: number, title: string, done?: string): string {
  const words = title.replace(/\(\d+\/\d+\)\s*$/, '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  let slug = '';
  for (const word of words) if (`${slug}_${word}`.length <= 40) slug += `_${word}`;
  slug ||= `_${shorten(words[0] ?? 'คลิปสั้น', 28)}`;
  const before = made
    .filter((s) => s.here)
    .map((s) => withoutVersion(s.name))
    .find((name) => shortLabel(name) === done && name.replace(/^Short[_ -]*\d+/i, '') === slug);
  return before ?? `Short_${String(lastNumber + 1).padStart(2, '0')}${slug}`;
}

/** คำในหัวข้อที่บอกหมวด เทียบกับชื่อโฟลเดอร์หมวดของช่อง · ทริปมาก่อน เพราะ "ทริปไกล ชาร์จกี่รอบ" เป็นเรื่องทริป */
const CATEGORY_WORDS: [folder: RegExp, title: RegExp][] = [
  [/trip/i, /ทริป|เที่ยว/],
  [/camp/i, /แคมป์|นอน|เต็นท์|ท้ายรถ|V2L/i],
  [/cost|charg/i, /ชาร์จ|แบต|ระยะทาง|บาท|ค่า(ไฟ|น้ำมัน|ใช้จ่าย|เช็ก|เช็ค)/],
];

/** หมวดที่จะเก็บ Short นี้: หมวดเดิมของเวอร์ชันก่อน · คำในหัวข้อ · ชื่อทริป (…_Review_… = 03_Car_Review) · หมวดที่เพิ่งใช้ */
export function pickCategory({ dir, categories, shorts }: { dir: string; categories: string[]; shorts: MadeShort[] }, name: string, title: string): string {
  const here = shorts.filter((s) => s.here);
  const before = here.find((s) => withoutVersion(s.name) === withoutVersion(name));
  if (before) return before.category;
  if (here.length > 0 && here.every((s) => !s.category)) return ''; // ทริปนี้เก็บรวมกัน ไม่แยกหมวด

  const topic = CATEGORY_WORDS.filter(([, words]) => words.test(title)).map(([folder]) => categories.find((c) => folder.test(c)));
  const wordsOf = (s: string) => s.toLowerCase().match(/[a-z]+/g) ?? [];
  const trip = new Set(wordsOf(dir.split('/').at(-2) ?? ''));
  const inTrip = (c: string) => wordsOf(c).filter((w) => trip.has(w)).length;
  const best = categories.reduce((x, y) => (inTrip(y) > inTrip(x) ? y : x), categories[0] ?? '');
  return topic.find(Boolean) ?? (inTrip(best) ? best : here[0]?.category || best);
}

const fileName = (a: MediaAsset) => a.name.replace(/^\d{13}_/, ''); // ไฟล์ที่อัปโหลดมีเลขเวลานำหน้า

/** คำไหนของคลิปยาวอยู่ใน Short ไหนแล้ว (word id → "Short 05") */
export function usedWords({ timeline, items, transcripts }: ShortSource, made: MadeShort[]): Map<string, string> {
  const spans = new Map<string, { from: number; to: number; label: string }[]>();
  for (const { name, project } of made) {
    for (const c of voiceClips(project.clips, project.tracks, project.assets)) {
      const file = fileName(project.assets[c.assetId]);
      if (!spans.has(file)) spans.set(file, []);
      spans.get(file)!.push({ from: c.sourceStart, to: c.sourceStart + c.duration * speedOf(c), label: shortLabel(name) });
    }
  }
  const out = new Map<string, string>();
  for (const w of items) {
    if (w.kind !== 'word') continue;
    const { a, b } = transcripts[w.clip!.assetId]!.words[w.index];
    const span = spans.get(fileName(timeline.assets[w.clip!.assetId]))?.find((s) => (a + b) / 2 >= s.from && (a + b) / 2 < s.to);
    if (span) out.set(w.id, span.label);
  }
  return out;
}

/** หัวข้อนี้ทำเป็น Short ไปแล้วหรือยัง: ใช้คำไปเกินหนึ่งในสาม */
export function doneIn(topic: Topic, used: Map<string, string>): string | undefined {
  const words = topic.lines.flatMap((l) => l.items);
  const count = new Map<string, number>();
  for (const w of words) {
    const label = used.get(w.id);
    if (label) count.set(label, (count.get(label) ?? 0) + 1);
  }
  return [...count].sort((x, y) => y[1] - x[1]).find(([, n]) => n >= words.length / 3)?.[0];
}

/** เพลงไหนอยู่ใน Short ไหนแล้ว (path → "Short 05") เรียงจากที่เพิ่งใช้ */
export function usedSongs(made: MadeShort[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const { name, project } of made) {
    for (const c of project.clips) {
      const path = c.type === 'audio' ? project.assets[c.assetId]?.path.normalize('NFC') : undefined;
      if (path && !out.has(path)) out.set(path, shortLabel(name));
    }
  }
  return out;
}

/** เพลงที่หยิบให้เอง: โฟลเดอร์ที่ใช้ประจำ (00–02 ไม่มีเสียงร้อง) เพลงที่ยังไม่เคยใช้ · ใช้ครบแล้วเอาเพลงที่ใช้ไปนานที่สุด */
export function pickSong(songs: { folder: string; path: string }[], used: Map<string, string>): string | null {
  const usual = new Map(songs.filter((s) => /^0[0-2]_/.test(s.folder)).map((s) => [s.path.normalize('NFC'), s.path]));
  const fresh = [...usual.keys()].find((path) => !used.has(path));
  const oldest = [...used.keys()].reverse().find((path) => usual.has(path));
  return usual.get(fresh ?? oldest ?? '') ?? null;
}

// ---------- คำที่จะใช้ ----------

/** คำเกินที่ตัดออกได้เนียน (มีช่วงเงียบทั้งสองข้าง) · คำเกินที่พูดติดกับคำอื่นตัดแล้วสะดุด เก็บไว้ดีกว่า */
export function cleanFillers(items: SpokenItem[], transcripts: Transcripts): Set<string> {
  const words = items.filter((i) => i.kind === 'word');
  const apart = (x?: SpokenItem, y?: SpokenItem) => {
    if (!x || !y || x.clip !== y.clip || y.index !== x.index + 1) return true;
    const [a, b] = gapBetween(transcripts[x.clip!.assetId]!, x.index);
    return b - a >= 0.05;
  };
  const out = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    if (words[i].flag !== 'filler') continue;
    let j = i;
    while (words[j + 1]?.flag === 'filler') j++;
    if (apart(words[i - 1], words[i]) && apart(words[j], words[j + 1])) words.slice(i, j + 1).forEach((w) => out.add(w.id));
    i = j;
  }
  return out;
}

// ---------- ตัด ----------

const LONG_PAUSE = 0.37; // เงียบนานกว่านี้ตัดให้เหลือ AFTER + BEFORE
const SHORT_PIECE = 0.5; // ชิ้นที่สั้นกว่านี้ระหว่างรอยตัดสองรอยดูกระตุก

export interface ShortSource {
  timeline: { sequence: SequenceSettings; clips: TimelineClip[]; tracks: Track[]; assets: Record<string, MediaAsset> };
  items: SpokenItem[]; // บทพูดทั้งคลิปยาว
  transcripts: Transcripts;
}

interface Section {
  ranges: Range[]; // ช่วงของคลิปยาวที่ใช้
  voice: Set<string>; // คลิปเสียงของคำที่เลือก
  keepWhole: Set<string>;
}

export interface ShortPlan {
  sections: Section[];
  seconds: number;
}

/** จุดที่เริ่ม/เลิกใช้ภาพและเสียงของคำนี้ เผื่อจังหวะหายใจไว้นิดหน่อย (ไม่ล้ำไปในคลิปข้าง ๆ) */
const opensAt = (w: SpokenItem, transcripts: Transcripts) => Math.max(w.clip!.startTime, soundStart(w, transcripts) - BEFORE);
const closesAt = (w: SpokenItem, transcripts: Transcripts) => Math.min(endOf(w.clip!), soundEnd(w, transcripts) + AFTER);

/** ช่วงเงียบระหว่างคำที่เลือกซึ่งนานเกินไป */
function longPauses(words: SpokenItem[], transcripts: Transcripts): Range[] {
  const out: Range[] = [];
  for (let i = 1; i < words.length; i++) {
    const cut: Range = [closesAt(words[i - 1], transcripts), opensAt(words[i], transcripts)];
    if (cut[1] - cut[0] >= LONG_PAUSE - AFTER - BEFORE) out.push(cut);
  }
  for (let i = 1; i < out.length; ) {
    if (out[i][0] - out[i - 1][1] >= SHORT_PIECE) {
      i++;
      continue;
    }
    out.splice(lengthOf([out[i - 1]]) < lengthOf([out[i]]) ? i - 1 : i, 1);
    i = Math.max(1, i - 1);
  }
  return out;
}

/** ปรับท้ายช่วงให้ยาวเต็มเฟรม (ไม่เลยขอบคลิป) · คำเดี่ยวสั้น ๆ ปัดขึ้นเสมอ ไม่งั้นหายไปครึ่งคำ */
function wholeFrames([s, e]: Range, limit: number, fps: number): Range {
  const frames = (e - s) * fps;
  const end = s + (frames < 8 ? Math.ceil(frames - 0.02) : Math.round(frames)) / fps;
  return [s, end <= limit + 1e-6 ? end : s + Math.floor(frames) / fps];
}

function planSection({ timeline, items, transcripts }: ShortSource, chosen: Set<string>, tight: boolean): Section {
  const words = items.filter((i) => i.kind === 'word' && chosen.has(i.id));
  const rest = new Set(items.filter((i) => i.kind === 'pause' || !chosen.has(i.id)).map((i) => i.id));
  const { ranges: dropped, keepWhole } = planCut(timeline, items, rest, transcripts);
  const cuts = mergeRanges([...dropped, ...(tight ? longPauses(words, transcripts) : [])]);
  const heard = mergeRanges(
    voiceClips(timeline.clips, timeline.tracks, timeline.assets)
      .filter((c) => transcripts[c.assetId])
      .map((c): Range => [c.startTime, endOf(c)])
  );
  const ranges = heard
    .flatMap((span) => subtractRanges(span, cuts))
    .flatMap(([s, e]): Range[] => {
      const inside = words.filter((w) => w.start + w.end > s * 2 && w.start + w.end < e * 2);
      if (!inside.length) return [];
      const [first, last] = [inside[0], inside[inside.length - 1]];
      return [wholeFrames([Math.max(s, opensAt(first, transcripts)), Math.min(e, closesAt(last, transcripts))], endOf(last.clip!), timeline.sequence.fps)];
    });
  return { ranges, voice: new Set(words.map((w) => w.clip!.id)), keepWhole };
}

/**
 * ช่วงของคลิปยาวที่จะใช้ ตามลำดับที่เล่น
 * @param order ชุดคำที่เล่นต่อกันไป เช่น [ประโยคเปิด, ที่เหลือ] · ในแต่ละชุดเรียงตามคลิปยาว
 * @param tight ตัดจังหวะเงียบให้กระชับ
 */
export function planShort(source: ShortSource, order: Set<string>[], tight: boolean): ShortPlan {
  const sections = order.filter((s) => s.size > 0).map((chosen) => planSection(source, chosen, tight));
  return { sections, seconds: sections.reduce((n, s) => n + lengthOf(s.ranges), 0) };
}

// ---------- หน้าตา ----------

export interface ShortStyle {
  subtitle: SubtitleLook;
  headline: SubtitleLook;
  box: SubtitleLook;
}

const boldOn = (bgColor: string, fontSize: number) => ({ fontSize, color: '#ffffff', bgEnabled: true, bgColor, fontWeight: 'bold' as const });
const dissolve = (duration: number) => ({ transitionIn: { type: 'dissolve' as const, duration }, transitionOut: { type: 'dissolve' as const, duration } });
const SHORT_STYLE: ShortStyle = {
  subtitle: { ...defaultLook(SHORT_FRAME), ...dissolve(0.05) },
  headline: { textStyle: boldOn('#0e4d4a', 58), effects: { posX: 0, posY: -690 }, ...dissolve(0.2) },
  box: { textStyle: boldOn('#15803d', 64), effects: { posX: 0, posY: 320 }, ...dissolve(0.15) },
};

const BOX_ABOVE_SUBTITLE = 200; // กล่องตัวเลขอยู่เหนือซับอย่างน้อยเท่านี้ (px)

const visibleTracks = (tracks: Track[]) => new Map(tracks.filter((t) => t.type === 'video' && !t.muted).map((t) => [t.id, t]));
const projectEnd = (clips: TimelineClip[]) => clips.reduce((n, c) => Math.max(n, endOf(c)), 0);
const plain = (s: string) => s.replace(/\s+/g, ' ').trim();

/** กล่องข้อความที่มีตัวเลข (ไม่ใช่ซับ ชื่อหัวข้อ หรือพาดหัวที่ค้างตลอดคลิป) */
function numberBoxes({ clips, tracks, markers, sequence }: Pick<ProjectData, 'clips' | 'tracks' | 'markers' | 'sequence'>): TimelineClip[] {
  const visible = visibleTracks(tracks);
  const subtitles = new Set(existingSubtitles(clips, sequence).map((c) => c.id));
  const titles = new Set(markers.map((m) => plain(m.label)));
  const end = projectEnd(clips);
  return clips.filter(
    (c) =>
      c.type === 'text' &&
      c.enabled &&
      visible.has(c.trackId) &&
      !subtitles.has(c.id) &&
      c.duration < end / 2 &&
      /\d/.test(c.textStyle?.content ?? '') &&
      !titles.has(plain(c.textStyle!.content))
  );
}

/** พาดหัวที่ค้างอยู่ด้านบนตลอดคลิป */
export const headlineOf = ({ clips }: ProjectData): TimelineClip | undefined =>
  clips.find((c) => c.type === 'text' && c.startTime < 0.1 && c.effects.posY < 0 && c.duration > projectEnd(clips) * 0.6);

/** หน้าตาเดียวกับ Short ล่าสุดที่มีซับ (projects เรียงใหม่สุดก่อน) · ส่วนที่หาไม่เจอใช้ค่าที่ช่องใช้ประจำ */
export function styleOf(projects: ProjectData[]): ShortStyle {
  const models = projects.map((p) => ({ p, subtitles: existingSubtitles(p.clips, p.sequence) })).filter((m) => m.subtitles.length > 0);
  const subtitle = commonLook(models[0]?.subtitles ?? []) ?? SHORT_STYLE.subtitle;
  const headline = models.map((m) => headlineOf(m.p)).find(Boolean);
  // ข้อความที่วางชิดซับ (เช่นชื่อสถานที่) ใช้เป็นแบบของกล่องตัวเลขสองบรรทัดไม่ได้ จะทับซับ
  const above = (subtitle.effects.posY ?? 0) - BOX_ABOVE_SUBTITLE;
  const boxes = models.map((m) => numberBoxes({ ...m.p, markers: m.p.markers ?? [] }).filter((c) => c.effects.posY > 0 && c.effects.posY <= above));
  const { box } = SHORT_STYLE;
  return {
    subtitle,
    headline: commonLook(headline ? [headline] : []) ?? SHORT_STYLE.headline,
    box: commonLook(boxes.find((b) => b.length > 0) ?? []) ?? { ...box, effects: { ...box.effects, posY: Math.min(box.effects.posY ?? 0, above) } },
  };
}

// ---------- สร้างโปรเจกต์ ----------

/** ปุ่มติดตามจาก server/shorts.mjs · audio = null คือปุ่มไม่มีเสียง */
export interface SubscribeButton {
  video: MediaAsset;
  audio: MediaAsset | null;
  posY: number;
}

export interface ShortOptions {
  name: string;
  headline: string;
  style: ShortStyle;
  zoom: boolean; // ซูมสลับที่รอยตัด
  boxes: boolean; // กล่องตัวเลขของคลิปยาว
  broll: boolean; // ภาพแทรกของคลิปยาว
  song?: { asset: MediaAsset; lufs: number } | null;
  subscribe?: SubscribeButton | null;
  measure?: typeof measurer; // วิธีวัดความกว้างข้อความ
}

const ZOOM = { zoomPercent: 12, focus: 'upper' as const };
const LONG_SHOT = 8; // ภาพเดิมนานกว่านี้แบ่งที่ต้นบรรทัดเพื่อสลับซูม
const SHORTEST_INSERT = 1; // ภาพแทรกที่เหลือสั้นกว่านี้จะแค่แวบผ่าน ไม่เอา
const SUBSCRIBE = 4; // ปุ่มติดตามขึ้นท้ายคลิป ไม่เกิน 4 วินาที
const MUSIC_UNDER_VOICE = 15; // dB
const TEXT_WIDTH = 860; // พื้นที่วางข้อความที่ปุ่มของแพลตฟอร์มไม่บัง (px ของจอกว้าง 1080)

/** คลิปจากคลิปยาวพร้อมหน้าที่ใน Short */
interface Part extends TimelineClip {
  role: 'voice' | 'face' | 'camera' | 'broll' | 'box'; // face = ภาพของเสียงนั้นเอง · camera = คนพูดจากกล้องอื่น
  z: number; // ลำดับชั้นในคลิปยาว
  from: string; // คลิปเดิม
}

const isTalking = (c: Part) => c.role === 'face' || c.role === 'camera';

/** เสียงพูด ภาพคนพูด ภาพแทรก และกล่องตัวเลขของคลิปยาว (เพลง โลโก้ ซับ และชื่อหัวข้อไม่เอา) */
function partsOf({ timeline, transcripts }: ShortSource, markers: Marker[], section: Section): Part[] {
  const { clips, tracks, assets, sequence } = timeline;
  const visible = visibleTracks(tracks);
  const everyVoice = voiceClips(clips, tracks, assets);
  const voice = everyVoice.filter((c) => section.voice.has(c.id));
  const boxes = new Set(numberBoxes({ clips, tracks, markers, sequence }).map((c) => c.id));
  const pictures = clips.filter((c) => c.enabled && visible.has(c.trackId) && (c.type === 'video' || c.type === 'image') && !isLibraryFile(assets[c.assetId]));

  const during = (x: TimelineClip, y: TimelineClip) => Math.min(endOf(x), endOf(y)) - Math.max(x.startTime, y.startTime);
  const fileStart = (c: TimelineClip) => c.startTime - c.sourceStart / speedOf(c); // ต้นไฟล์ตรงกับเวลาไหนบนไทม์ไลน์
  const sameFile = (v: TimelineClip, c: TimelineClip) => v.assetId === c.assetId && during(v, c) > 0.01;
  /** ภาพของเสียงนี้เอง: ไฟล์เดียวกันและเล่นตรงกัน */
  const pictureOf = new Map(
    voice.map((v) => {
      const own = pictures.filter((c) => sameFile(v, c) && Math.abs(fileStart(v) - fileStart(c)) < 0.05);
      return [v, own.sort((x, y) => during(v, y) - during(v, x))[0]];
    })
  );
  const owned = new Set(pictureOf.values());
  /** ภาพคนพูดจากกล้องอื่นหรือที่ใช้ไมค์แยก (บทพูดตรงกัน หรือเสียงนั้นไม่มีภาพของตัวเอง) · ภาพของเสียงพูดช่วงอื่นไม่ใช่ */
  const otherCamera = (c: TimelineClip) =>
    !section.keepWhole.has(c.id) &&
    !everyVoice.some((v) => sameFile(v, c)) &&
    (transcripts[c.assetId] !== undefined || voice.some((v) => !pictureOf.get(v) && during(v, c) > 0.01));

  const part = (c: TimelineClip, role: Part['role']): Part => ({ ...c, role, z: visible.get(c.trackId)?.order ?? 0, from: c.id });
  return [
    ...voice.map((c): Part => ({ ...part(c, 'voice'), type: 'audio' })),
    ...voice.flatMap((v): Part[] => {
      const own = pictureOf.get(v);
      // ยาวเท่าเสียงพอดี ปากตรงเสมอ แม้ในคลิปยาวจะมีภาพอื่นคั่นอยู่
      return own ? [{ ...part(own, 'face'), startTime: v.startTime, duration: v.duration, sourceStart: v.sourceStart, linkId: v.linkId, effects: { ...own.effects, speed: speedOf(v) } }] : [];
    }),
    ...pictures.filter((c) => !owned.has(c)).map((c) => part(c, otherCamera(c) ? 'camera' : 'broll')),
    ...clips.filter((c) => boxes.has(c.id)).map((c) => part(c, 'box')),
  ];
}

/** เอาเฉพาะช่วงที่ใช้มาต่อกันตามลำดับ */
function assemble(source: ShortSource, markers: Marker[], { sections }: ShortPlan): Part[] {
  const { clips, tracks } = source.timeline;
  const whole: Range = [Math.min(0, ...clips.map((c) => c.startTime)), projectEnd(clips) + 1];
  const everyTrack = new Set(tracks.map((t) => t.id));
  let at = 0;
  return sections.flatMap((section) => {
    const { ranges } = section;
    const parts = partsOf(source, markers, section);
    const inserts = new Set(parts.filter((c) => c.role === 'broll').map((c) => c.id)); // เล่นต่อเนื่องข้ามรอยตัด
    const { clips: used } = removeTimeRanges(parts, [], null, null, subtractRanges(whole, ranges), everyTrack, inserts);
    const start = at;
    at += lengthOf(ranges);
    return (used as Part[]).map((c) => ({ ...c, id: uid('clip'), startTime: c.startTime + start }));
  });
}

const slice = <T extends TimelineClip>(c: T, s: number, e: number): T => ({
  ...c,
  id: uid('clip'),
  startTime: s,
  duration: e - s,
  sourceStart: c.sourceStart + (s - c.startTime) * speedOf(c),
});

/** สิ่งที่มองเห็นในช่วงเวลานี้ (ชั้นบนบังชั้นล่าง) และช่วงที่ไม่มีภาพเลย */
function topmost(parts: Part[], span: Range): { shown: Part[]; empty: Range[] } {
  const shown: Part[] = [];
  let empty: Range[] = [span];
  for (const c of parts.slice().sort((x, y) => y.z - x.z)) {
    empty = empty.flatMap((gap): Range[] => {
      const [s, e] = [Math.max(gap[0], c.startTime), Math.min(gap[1], endOf(c))];
      if (e - s < 0.04) return [gap];
      shown.push(slice(c, s, e));
      return subtractRanges(gap, [[s, e]]);
    });
  }
  return { shown: shown.sort((x, y) => x.startTime - y.startTime), empty };
}

/** ภาพเต็มจอ 9:16 · สีที่ปรับไว้ยังอยู่ ส่วนขนาด ตำแหน่ง และครอปของจอแนวนอนไม่เอา */
function fullScreen(c: Part, asset: MediaAsset): Part {
  const { zoomPunch: _z, zoomPunchDx: _x, zoomPunchDy: _y, cropLeft: _l, cropRight: _r, cropTop: _t, cropBottom: _b, ...effects } = c.effects;
  const scale = Math.min(400, Math.ceil(100 * fillFactor(asset, { ...SHORT_FRAME, name: '', fps: 30 })));
  return { ...c, keyframes: undefined, transitionIn: undefined, transitionOut: undefined, effects: { ...effects, posX: 0, posY: 0, scale, fadeIn: 0, fadeOut: 0, muted: true } };
}

/** ชิ้นนี้เล่นต่อจากชิ้นก่อนพอดี (ไม่มีอะไรถูกตัดออกตรงรอยต่อ) */
const continues = (prev: TimelineClip | undefined, c: TimelineClip) =>
  prev !== undefined &&
  prev.assetId === c.assetId &&
  Math.abs(endOf(prev) - c.startTime) < 0.005 &&
  Math.abs(prev.sourceStart + prev.duration * speedOf(prev) - c.sourceStart) < 0.02;

const splitAt = (clips: Part[], times: number[]): Part[] =>
  clips.flatMap((c) => {
    const inside = times.filter((t) => t > c.startTime + 0.04 && t < endOf(c) - 0.04);
    return inside.length ? [c.startTime, ...inside].map((s, i) => slice(c, s, inside[i] ?? endOf(c))) : [c];
  });

/** จุดแบ่งภาพเดิมที่นานเกินไป: ตรงช่วงเงียบก่อนขึ้นบรรทัดใหม่ */
function zoomPoints(shots: Part[], items: SpokenItem[], transcripts: Transcripts): number[] {
  const starts = spokenLines(items, transcripts).flatMap(({ items: [first] }) => {
    const before = items[items.indexOf(first) - 1];
    if (!before || before.clip !== first.clip) return [];
    return [(soundEnd(before, transcripts) + soundStart(first, transcripts)) / 2];
  });
  return shots.flatMap((c) => {
    const points: number[] = [];
    let at = c.startTime;
    while (endOf(c) - at > LONG_SHOT) {
      const options = starts.filter((t) => t >= at + 3 && t <= endOf(c) - 3);
      if (!options.length) break;
      at = options.reduce((best, t) => (Math.abs(t - at - 5) < Math.abs(best - at - 5) ? t : best));
      points.push(at);
    }
    return points;
  });
}

/** สลับซูมทุกครั้งที่ภาพเปลี่ยนจังหวะ · ชิ้นสั้นกว่า 1 วินาทีคงขนาดเดิมไว้ จะได้ไม่วูบวาบ */
function alternateZoom(shots: Part[], points: number[]): Part[] {
  let zoomed = false;
  return shots.map((c, i) => {
    const prev = shots[i - 1];
    if (!prev || !isTalking(prev) || !isTalking(c)) zoomed = false;
    else if (points.some((t) => Math.abs(t - c.startTime) < 0.01) || (!continues(prev, c) && c.duration >= 1)) zoomed = !zoomed;
    return zoomed ? { ...c, ...applyPunch(c, ZOOM, SHORT_FRAME.height) } : c;
  });
}

/** ย่อตัวอักษรให้บรรทัดที่ยาวที่สุดไม่ล้นจอ */
function fitText(look: SubtitleLook, text: string, measure: (text: string) => number, smallest: number): SubtitleLook {
  const { fontSize } = look.textStyle;
  const widest = Math.max(1, ...text.split('\n').map(measure));
  return { ...look, textStyle: { ...look.textStyle, fontSize: Math.max(smallest, Math.min(fontSize, Math.floor((fontSize * TEXT_WIDTH) / widest))) } };
}

/** กล่องตัวเลขที่ยังเห็นนานพออ่าน วางไม่ทับกัน · ช่วงที่มีปุ่มติดตามย้ายไปไว้ด้านบน */
function placeBoxes(parts: Part[], originals: TimelineClip[], look: SubtitleLook, measure: (text: string) => number, total: number, buttonAt: number): TimelineClip[] {
  const longest = new Map<string, Part>();
  for (const c of parts) if (c.duration > (longest.get(c.from)?.duration ?? 0)) longest.set(c.from, c);
  const boxes = [...longest.values()]
    .filter((c) => c.duration >= 1.5 || c.duration >= originals.find((o) => o.id === c.from)!.duration / 2)
    .sort((x, y) => x.startTime - y.startTime);
  return boxes.map((c, i) => {
    const limit = boxes[i + 1]?.startTime ?? total;
    const end = Math.min(limit, Math.max(endOf(c), c.startTime + 2));
    const text = c.textStyle!.content;
    const posY = end > buttonAt ? -440 : look.effects.posY;
    return textClip({ ...fitText(look, text, measure, 44), effects: { ...look.effects, posY } }, 'v5', { start: c.startTime, end, text }, 'txt');
  });
}

/** ปัดเวลาให้ตรงเฟรม · รอยต่อเดียวกันที่คลาดกันเสี้ยวมิลลิวินาทีจากการปัดเศษ ต้องไปเฟรมเดียวกัน ไม่งั้นภาพจะดำไปหนึ่งเฟรม */
function frameGrid(edges: number[], fps: number): (t: number) => number {
  const joints: number[] = [];
  for (const t of edges.sort((x, y) => x - y)) if (!joints.length || t - joints[joints.length - 1] > 0.005) joints.push(t);
  return (t) => r3(Math.round((joints.find((j) => Math.abs(j - t) <= 0.005) ?? t) * fps) / fps);
}

/** ความดังเฉลี่ยของเสียงพูดที่ใช้ (dB) ไม่นับช่วงเงียบ */
function voiceLevel(voice: TimelineClip[], transcripts: Transcripts): number {
  const frames = voice.flatMap((c) => {
    const { levels } = transcripts[c.assetId]!;
    const gain = 20 * Math.log10(c.effects.volume / 100);
    return [...levels.slice(Math.round(c.sourceStart * 100), Math.round((c.sourceStart + c.duration * speedOf(c)) * 100))].map((l) => l - 100 + gain);
  });
  const loud = frames.sort((x, y) => x - y).slice(Math.floor(frames.length * 0.3));
  return 10 * Math.log10(loud.reduce((n, db) => n + 10 ** (db / 10), 0) / Math.max(1, loud.length));
}

const track = (type: 'video' | 'audio', n: number): Track => ({
  id: `${type[0]}${n}`,
  name: `${type[0].toUpperCase()}${n}`,
  type,
  order: n - 1,
  muted: false,
  solo: false,
  locked: false,
});

/** โปรเจกต์ 9:16: V1 ภาพพูด · V2 ภาพแทรก · V3 ซับ · V4 พาดหัว · V5 กล่องตัวเลข · V6 ปุ่มติดตาม · A1 เสียงพูด · A2 เพลง · A3 เสียงปุ่ม */
export function buildShort(source: ShortSource, markers: Marker[], plan: ShortPlan, options: ShortOptions): ProjectData {
  const { timeline, transcripts } = source;
  const { fps } = timeline.sequence;
  const { style, song, subscribe, measure = measurer } = options;
  const parts = assemble(source, markers, plan);
  const byRole = (role: Part['role']) => parts.filter((c) => c.role === role);

  // ---------- เสียงพูดกับภาพ ----------
  const spokenOn = new Map<string, number>();
  for (const c of byRole('voice')) spokenOn.set(c.trackId, (spokenOn.get(c.trackId) ?? 0) + c.duration);
  const microphones = [...spokenOn].sort((x, y) => y[1] - x[1]).map(([id]) => id);
  const voiceTrack = (id: string) => (microphones[0] === id ? 'a1' : `a${microphones.indexOf(id) + 3}`);
  let voice = byRole('voice').map((c): Part => ({ ...c, trackId: voiceTrack(c.trackId), keyframes: c.keyframes?.volume && { volume: c.keyframes.volume } }));

  const [faces, cameras, inserts] = [byRole('face'), byRole('camera'), byRole('broll')];
  const picture = topmost(faces, [0, plan.seconds]);
  // ช่วงที่เสียงไม่มีภาพของตัวเอง ใช้กล้องอื่นที่ถ่ายพร้อมกัน ถ้าไม่มีอีกจึงใช้ภาพแทรก
  const others = picture.empty.map((gap) => topmost(cameras, gap));
  const empty = others.flatMap((o) => o.empty);
  const onV1 = [...picture.shown, ...others.flatMap((o) => o.shown), ...empty.flatMap((gap) => topmost(inserts, gap).shown)].sort((x, y) => x.startTime - y.startTime);
  let shots = onV1.map((c): Part => ({ ...fullScreen(c, timeline.assets[c.assetId]), trackId: 'v1' }));
  const overlay = !options.broll
    ? []
    : topmost([...faces, ...cameras, ...inserts], [0, plan.seconds])
        .shown.filter((c) => c.role === 'broll' && c.duration >= SHORTEST_INSERT && !empty.some(([s, e]) => c.startTime < e - 0.01 && endOf(c) > s + 0.01))
        .map((c): Part => ({ ...fullScreen(c, timeline.assets[c.assetId]), trackId: 'v2' }));

  if (options.zoom) {
    const said = spokenItems(voice, transcripts);
    const points = zoomPoints(shots.filter(isTalking), said, transcripts);
    voice = splitAt(voice, points);
    shots = alternateZoom(splitAt(shots, points), points);
  }

  // ---------- ลงล็อกเฟรม ----------
  const frame = frameGrid([...voice, ...shots].flatMap((c) => [c.startTime, endOf(c)]), fps);
  const onFrames = (clips: Part[]) =>
    clips
      .map((c): Part => {
        const [s, e] = [frame(c.startTime), frame(endOf(c))];
        return { ...c, startTime: s, duration: r3(e - s), sourceStart: Math.max(0, r3(c.sourceStart + (s - c.startTime) * speedOf(c))) };
      })
      .filter((c) => c.duration > 0);
  shots = onFrames(shots);
  voice = onFrames(voice);
  const total = r3(projectEnd([...voice, ...shots]));
  voice = voice.map((c, i) => {
    // เสียงที่เล่นต่อเนื่องข้ามรอยแบ่ง (แบ่งไว้แค่สลับซูม) ไม่ต้องเฟด
    const [before, after] = [voice.slice(0, i).reverse(), voice.slice(i + 1)].map((near) => near.find((v) => v.trackId === c.trackId));
    return { ...c, effects: { ...c.effects, muted: false, fadeIn: continues(before, c) ? 0 : 0.02, fadeOut: after && continues(c, after) ? 0 : 0.03 } };
  });
  // ลิงก์ภาพกับเสียงของช่วงเดียวกันเป็นคู่ จะได้ย้ายและตัดไปด้วยกัน
  const links = new Map(voice.map((c) => [`${c.startTime}+${c.duration}`, uid('lnk')]));
  const linkOf = (c: Part) => links.get(`${c.startTime}+${c.duration}`);
  const paired = new Set(shots.map(linkOf));
  voice = voice.map((c) => ({ ...c, linkId: paired.has(linkOf(c)) ? linkOf(c) : undefined }));
  shots = shots.map((c) => ({ ...c, linkId: linkOf(c) }));

  // ---------- ข้อความ ----------
  const tracks = [6, 5, 4, 3, 2, 1].map((n) => track('video', n)).concat(Array.from({ length: Math.max(3, microphones.length + 2) }, (_, i) => track('audio', i + 1)));
  const said = markFillers(spokenItems(voiceClips(voice, tracks, timeline.assets), transcripts));
  const cues = buildCues(said, SHORT_FRAME, style.subtitle, measure(style.subtitle));
  const buttonAt = subscribe && total > SUBSCRIBE * 2 ? frame(total - Math.min(SUBSCRIBE, subscribe.video.duration)) : total;
  const headline = options.headline.trim();
  const texts = [
    ...cues.map((cue) => textClip(style.subtitle, 'v3', { ...cue, start: r3(cue.start), end: r3(Math.min(cue.end, total)) })),
    ...(headline ? [textClip(fitText(style.headline, headline, measure(style.headline), 40), 'v4', { start: 0, end: total, text: headline }, 'txt')] : []),
    ...(options.boxes ? placeBoxes(onFrames(byRole('box')), timeline.clips, style.box, measure(style.box), total, buttonAt) : []),
  ];

  // ---------- เพลงและปุ่มติดตาม ----------
  const media = (asset: MediaAsset, trackId: string, startTime: number, duration: number, sourceStart: number, effects: Partial<ClipEffects>): TimelineClip => ({
    id: uid('clip'),
    assetId: asset.id,
    type: trackId[0] === 'a' ? 'audio' : 'video',
    name: asset.name,
    trackId,
    startTime,
    duration: r3(duration),
    sourceStart,
    sourceDuration: asset.duration,
    enabled: true,
    effects: { ...DEFAULT_EFFECTS, ...effects },
  });
  const extras: TimelineClip[] = [];
  if (song) {
    const sourceStart = song.asset.duration >= total + 4 ? 4 : 0;
    const once = Math.max(1, Math.floor((song.asset.duration - sourceStart) * fps) / fps);
    const volume = Math.round(100 * 10 ** ((voiceLevel(voice, transcripts) - MUSIC_UNDER_VOICE - song.lufs) / 20));
    // เพลงที่สั้นกว่าคลิปเล่นวนต่อกันจนจบ
    for (let from = 0; total - from > 0.5; from = r3(from + once)) {
      const last = from + once >= total - 0.5;
      const fades = { fadeIn: from ? 0.2 : 0.5, fadeOut: last ? 1.5 : 0.2 };
      extras.push(media(song.asset, 'a2', from, Math.min(total - from, once), sourceStart, { volume: Math.max(3, Math.min(100, volume)), ...fades }));
    }
  }
  if (subscribe && buttonAt < total) {
    extras.push(media(subscribe.video, 'v6', buttonAt, total - buttonAt, 0, { posY: subscribe.posY, volume: 60, muted: true }));
    if (subscribe.audio) extras.push(media(subscribe.audio, 'a3', buttonAt, Math.min(total - buttonAt, subscribe.audio.duration), 0, { volume: 60 }));
  }

  const pictures = [...shots, ...onFrames(overlay), ...voice].map(({ role: _role, z: _z, from: _from, ...c }): TimelineClip => c);
  const clips = [...pictures, ...texts, ...extras];
  const known: Record<string, MediaAsset> = { ...timeline.assets };
  for (const a of [song?.asset, subscribe?.video, subscribe?.audio]) if (a) known[a.id] = a;
  const used = [...new Set(clips.map((c) => c.assetId).filter(Boolean))];
  return {
    version: 1,
    sequence: { name: options.name, ...SHORT_FRAME, fps },
    tracks,
    clips,
    assets: Object.fromEntries(used.map((id) => [id, known[id]])),
    markers: [],
    inPoint: null,
    outPoint: null,
  };
}
