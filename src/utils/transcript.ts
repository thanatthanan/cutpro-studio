// บทพูดบนไทม์ไลน์: แปลงคำที่ถอดได้ในแต่ละไฟล์เป็นบรรทัดตามลำดับไทม์ไลน์ และคำนวณช่วงที่จะตัดเมื่อลบคำ
// ไม่มีข้อมูลของตัวเอง — คำนวณจากคลิปที่วางอยู่เสมอ ตัด ย้าย หรือ Undo ที่ไหนบทพูดก็ตามไปเอง
import type { MediaAsset, TimelineClip, Track } from '../types/editor';
import { mergeRanges, subtractRanges, type Range } from './silence';

export interface Word {
  t: string;
  a: number; // วินาทีในไฟล์
  b: number;
}

export interface Transcript {
  key: string;
  rev: string;
  words: Word[];
  lines: number[]; // คำที่ i อยู่บรรทัดไหนของไฟล์
  levels: Uint8Array; // ความดังทุก 10 ms (dB + 100)
}

/** เงียบนานเท่านี้ขึ้นไปแสดงเป็นรายการให้เลือกตัดเองได้ (สั้นกว่านี้ถือเป็นจังหวะพูดของประโยค) */
export const PAUSE = 1;

// ---------- แบ่งบรรทัด ----------

const list = (s: string) => new Set(s.split(' '));
const ENDERS = /(ครับ|ครับผม|ค่ะ|คะ|จ้ะ|จ้า)$/;
const STARTERS = list(
  'แต่ แล้ว แล้วก็ แล้วมี ซึ่ง เพราะ เพราะว่า เพราะฉะนั้น ถ้า ส่วน อันนี้ อันนั้น โดย โดยปกติ หรือ หรือว่า ก็คือ คือ เวลา เวลาที่ พอ แต่พอ จน ต่อมา ตอนนี้ อย่างเช่น เช่น รวมถึง สำหรับ จริงๆ'
);
const LEANING = list('ที่ ของ ใน ว่า ก็ ก็คือ ซึ่ง และ หรือ หรือว่า กับ จะ ก็จะ ที่จะ เป็น ให้ จาก การ ความ โดย ถ้า แต่ ผม ผมก็ เรา มัน ไป แบบ เพราะ เวลาที่ ประมาณ ต้อง ไม่ อาจจะ ค่อนข้าง ต่อ');
export const TRAILING = /^(?=.)(ๆ|ด้วย|เลย|แล้ว|อยู่|ได้|กว่า|อ่ะ|อะ|เนี่ย|เงี้ย)?(นะ|น่ะ)?(ครับ|ค่ะ|คะ|ฮะ)?$/;

export const DIGITS: Record<string, string> = { สอง: '2', สาม: '3', สี่: '4', ห้า: '5', หก: '6', เจ็ด: '7', แปด: '8', เก้า: '9', สิบ: '10' };

/** ตรงรอยต่อระหว่างคำ x กับ y ที่เว้นจังหวะ pause วินาที เหมาะจะขึ้นบรรทัดใหม่แค่ไหน (มาก = เหมาะ) */
function breakScore(x: string, y: string, pause: number): number {
  return (
    (Math.max(0, Math.min(0.8, pause)) / 0.8) * 2 +
    (ENDERS.test(x) ? 0.9 : 0) +
    (x === 'ละ' ? (/^\d/.test(y) ? -1 : 0.5) : 0) +
    (STARTERS.has(y) ? 0.5 : 0) -
    (LEANING.has(x) || /\d$/.test(x) ? 1 : 0) -
    (TRAILING.test(y) ? 1.2 : 0)
  );
}

/** ความกว้างของข้อความโดยประมาณ — สระบน/ล่างและวรรณยุกต์ไม่กินที่ */
export const textWidth = (s: string) => s.replace(/\p{M}/gu, '').length;

/** ความยาวบรรทัด (หน่วยเดียวกับที่ width วัด) */
interface LineShape {
  min: number;
  ideal: number;
  max: number;
}
const TRANSCRIPT_LINE: LineShape = { min: 14, ideal: 36, max: 60 };

/**
 * แบ่งคำเป็นบรรทัดให้ความยาวพอดีและขึ้นบรรทัดตรงจังหวะพูดที่สุด (หาทางที่ดีที่สุดทั้งชุด ไม่ใช่ไล่ตัดทีละบรรทัด)
 * pauses[i] = เว้นจังหวะก่อนคำที่ i กี่วินาที · width = วิธีวัดความกว้างของคำ · คืนเลขบรรทัดของแต่ละคำ
 */
export function splitLines(
  words: Word[],
  { min, ideal, max }: LineShape = TRANSCRIPT_LINE,
  pauses = words.map((w, i) => (i ? w.a - words[i - 1].b : 0)),
  width = textWidth
): number[] {
  const n = words.length;
  const upTo = [0];
  for (const w of words) upTo.push(upTo[upTo.length - 1] + width(w.t));
  const best = [0];
  const from = [0];
  for (let end = 1; end <= n; end++) {
    best[end] = Infinity;
    for (let start = end - 1; start >= 0; start--) {
      const length = upTo[end] - upTo[start];
      if (length > max * 1.6 && start < end - 1) break;
      const short = Math.max(0, min - length) / min;
      const long = length > max ? 3 + ((length - max) / max) * 12 : 0;
      const off = (length - ideal) / ideal;
      const brief = Math.max(0, 1.3 - (words[end - 1].b - words[start].a)); // วาบเดียวหาย อ่านไม่ทัน
      const cost = best[start] + 0.3 + short * short * 1.5 + long + off * off * 0.3 + brief - (start ? breakScore(words[start - 1].t, words[start].t, pauses[start]) : 0);
      if (cost < best[end]) {
        best[end] = cost;
        from[end] = start;
      }
    }
  }
  const lines = new Array<number>(n);
  const starts: number[] = [];
  for (let end = n; end > 0; end = from[end]) starts.push(from[end]);
  starts.reverse().forEach((s, i) => lines.fill(i, s, starts[i + 1] ?? n));
  return lines;
}

/** ต้องเว้นวรรคระหว่างสองคำนี้ไหม — ไทยติดกันได้ แต่ตัวเลข/อังกฤษต้องเว้น */
const spaced = (x: string, y: string) => /[A-Za-z0-9%ๆ]$/.test(x) || /^[A-Za-z0-9]/.test(y);
export const joinWords = (words: string[]) => words.reduce((s, w) => (s && !s.endsWith(' ') && spaced(s, w) ? `${s} ${w}` : s + w), '');

// ---------- บทพูดบนไทม์ไลน์ ----------

export type Flag = 'filler' | 'repeat';

export interface SpokenItem {
  id: string;
  kind: 'word' | 'pause';
  text: string;
  start: number; // วินาทีบนไทม์ไลน์
  end: number;
  clip?: TimelineClip; // คลิปเสียงของคำนี้ (ช่วงไม่มีคำพูดอาจคาบเกี่ยวหลายคลิป จึงไม่มี)
  index: number; // ลำดับคำในไฟล์
  flag?: Flag;
}

export interface SpokenLine {
  id: string;
  items: SpokenItem[];
  /** เวลาบนไทม์ไลน์ของบรรทัดที่พูดเรื่องเดียวกันนี้ใหม่อีกครั้ง */
  retakeAt?: number;
}

export type Transcripts = Record<string, Transcript | undefined>; // key = asset id

/** คลิปที่ได้ยินเสียงจริงและไม่ใช่เพลง/SFX จากคลัง เรียงตามเวลา */
export function voiceClips(clips: TimelineClip[], tracks: Track[], assets: Record<string, MediaAsset>): TimelineClip[] {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const anySolo = tracks.some((t) => t.type === 'audio' && t.solo);
  return clips
    .filter((c) => {
      const asset = assets[c.assetId];
      const track = byId.get(c.trackId);
      if (!asset?.hasAudio || !track || track.muted || (anySolo && !track.solo)) return false;
      if (!c.enabled || c.effects.muted || c.effects.volume === 0) return false;
      return (c.type === 'audio' || c.type === 'video') && !isLibraryFile(asset);
    })
    .sort((x, y) => x.startTime - y.startTime);
}

/** เพลง SFX โลโก้ จากคลังของช่อง */
export const isLibraryFile = (asset?: MediaAsset) => Boolean(asset?.path.includes('/03_Assets/'));

/**
 * ชิ้นที่ AI Local ของแอปใส่ให้ (เพลง SFX แฟลช ข้อความ) เครื่องมืออื่นข้ามไป และแทนที่ได้เมื่อรันซ้ำ
 * แชตที่เขียนไฟล์โปรเจกต์มักติดป้ายเดียวกันให้ฟุตเทจของผู้ใช้ด้วย อันนั้นไม่นับ
 */
export const addedByAi = (c: TimelineClip, asset?: MediaAsset) => c.aiTag === 'ai' && (c.type === 'text' || isLibraryFile(asset));

const speedOf = (c: TimelineClip) => c.effects.speed || 1;
export const endOf = (c: TimelineClip) => c.startTime + c.duration;
export const toTimeline = (c: TimelineClip, t: number) =>
  Math.min(endOf(c), Math.max(c.startTime, c.startTime + (t - c.sourceStart) / speedOf(c)));

/** ลำดับคำแรกที่จบหลังเวลา t */
function firstWordAfter(words: Word[], t: number): number {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].b <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** คำที่ได้ยินในคลิป (คำที่โดนตัดเหลือไม่ถึงครึ่งไม่นับ) */
function wordsIn(clip: TimelineClip, source: Transcript): SpokenItem[] {
  const from = clip.sourceStart;
  const to = from + clip.duration * speedOf(clip);
  const out: SpokenItem[] = [];
  for (let i = firstWordAfter(source.words, from); i < source.words.length && source.words[i].a < to; i++) {
    const w = source.words[i];
    if (Math.min(w.b, to) - Math.max(w.a, from) < (w.b - w.a) / 2) continue;
    out.push({ id: `${clip.id}:${i}`, kind: 'word', text: w.t, start: toTimeline(clip, w.a), end: toTimeline(clip, w.b), clip, index: i });
  }
  return out;
}

/** รวมคำที่ห่างกันไม่ถึง PAUSE เป็นช่วงที่กำลังพูด */
function speechRanges(words: SpokenItem[]): Range[] {
  const out: Range[] = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last && w.start - last[1] < PAUSE) last[1] = Math.max(last[1], w.end);
    else out.push([w.start, w.end]);
  }
  return out;
}

/** คำพูดและช่วงที่ไม่มีคำพูดทั้งไทม์ไลน์ เรียงตามเวลา */
export function spokenItems(voice: TimelineClip[], transcripts: Transcripts): SpokenItem[] {
  const byTrack = new Map<string, SpokenItem[]>();
  const heard: Range[] = [];
  for (const clip of voice) {
    const source = transcripts[clip.assetId];
    if (!source) continue;
    heard.push([clip.startTime, endOf(clip)]);
    byTrack.set(clip.trackId, [...(byTrack.get(clip.trackId) || []), ...wordsIn(clip, source)]);
  }
  // หลายแทร็กพูดพร้อมกัน (เช่นไมค์สองตัว) ยึดแทร็กที่พูดมากสุด แทร็กอื่นเติมเฉพาะช่วงที่แทร็กนั้นไม่ได้พูด
  let words: SpokenItem[] = [];
  for (const track of [...byTrack.values()].sort((x, y) => y.length - x.length)) {
    const busy = speechRanges(words);
    let at = 0;
    const free = track.filter((w) => {
      const mid = (w.start + w.end) / 2;
      while (at < busy.length && busy[at][1] < mid) at++;
      return at >= busy.length || busy[at][0] > mid;
    });
    words = [...words, ...free].sort((x, y) => x.start - y.start);
  }
  const pauses = mergeRanges(heard)
    .flatMap((span) => subtractRanges(span, mergeRanges(words.map((w) => [w.start, w.end] as Range))))
    .filter(([s, e]) => e - s >= PAUSE)
    .map(([start, end]): SpokenItem => ({ id: `pause:${start.toFixed(3)}`, kind: 'pause', text: '', start, end, index: -1 }));
  return [...words, ...pauses].sort((x, y) => x.start - y.start);
}

// ---------- คำเกิน และประโยคที่พูดซ้ำ ----------

const FILLERS = list('เอ่อ เอ้อ เออ เอิ่ม อืม อื้ม อื่ม อ่า อ้า');
const PARTICLES = list('อ่ะ อะ เนี่ย เงี้ย น่ะ ครับ นะครับ ค่ะ คะ นะคะ นะ ไร');
// คำที่พูดซ้ำเพื่อเน้น ("ยาวยาว" = ยาว ๆ) — คำอื่นที่ซ้ำติดกันคือพูดติด
const DOUBLED = list(
  'ยาว สั้น ใหญ่ เล็ก กว้าง แคบ สูง ต่ำ ลึก ไกล ใกล้ หนัก เบา ง่าย ยาก ช้า เร็ว ไว มาก น้อย เยอะ หลาย ต่าง เรื่อย บ่อย ดี สวย คร่าว จริง นาน ชัน เก่า ใหม่ เดิม ร้อน เย็น เงียบ ดัง แน่น หลัง แรก หลัก ตรง แถว ข้าง รอบ ริม กลาง ต้น กลม แป๊บ ใคร ชิล ชิลล์ นิด ค่อย เต็ม พวก เด็ก เพื่อน อื่น ทั่ว ทุก นุ่ม แข็ง บาง หนา เข้ม อ่อน มืด ชัด เกือบ เฉย สบาย ปกติ ธรรมดา อร่อย สนุก ดึก เช้า ลูก พี่ น้อง'
);
const PRONOUNS = list('ผม เรา เค้า เขา มัน คุณ');
const COMMON = list(
  'ก็ มัน ที่ ผม เรา ใน ว่า เป็น จะ ก็จะ แล้ว แล้วก็ ก็คือ คือ ซึ่ง หรือ หรือว่า แบบ โดย ถ้า ต้อง การ เรื่อง อันนี้ ตัว ให้ จาก กับ และ แต่ ผมก็ เวลา เวลาที่ อาจจะ ไม่ ได้ มี ไป มา ของ อยู่ อะไร พวกนี้ นี้ เลย เกิด ค่อนข้าง ที่จะ ประมาณ นึง ไม่ได้ เค้า รถ รถคัน'
);

/** พูดได้แค่ต้นคำแล้วเริ่มคำนั้นใหม่: "เพราะ เพราะฉะนั้น" · "สาม 3,500" */
function restarted(word: string, next: string): boolean {
  if (DIGITS[word]?.length === 1 && /^\d{2}|^\d,/.test(next)) return next.startsWith(DIGITS[word]);
  return next !== `${word}ๆ` && next.startsWith(word) && textWidth(word) > 1 && !PRONOUNS.has(word);
}

/** ทำเครื่องหมาย "เอ่อ" และคำที่พูดติด (ท่อนแรกของคำหรือวลีที่พูดซ้ำทันที) */
export function markFillers(items: SpokenItem[]): SpokenItem[] {
  const words = items.filter((i) => i.kind === 'word');
  const extra = new Set(words.filter((w) => FILLERS.has(w.text)));
  const said = words.filter((w) => !extra.has(w));
  for (let i = 0; i < said.length; i++) {
    for (let k = Math.min(5, said.length - i - 1); k >= 1; k--) {
      const next = said[i + k];
      if (i + 2 * k > said.length || next.start - said[i + k - 1].end > PAUSE) continue;
      const word = said[i].text;
      const again =
        k > 1
          ? said.slice(i, i + k).every((w, n) => w.text === said[i + k + n].text)
          : word === next.text
            ? !DOUBLED.has(word)
            : restarted(word, next.text);
      if (!again) continue;
      said.slice(i, i + k).forEach((w) => extra.add(w));
      break;
    }
  }
  return items.map((i) => (extra.has(i) ? { ...i, flag: 'filler' } : i));
}

/** จัดเป็นบรรทัดตามบรรทัดของไฟล์ต้นทาง — ตัดบรรทัดหนึ่งออก บรรทัดอื่นยังอยู่เหมือนเดิม */
export function spokenLines(items: SpokenItem[], transcripts: Transcripts): SpokenLine[] {
  const lines: SpokenLine[] = [];
  let lineKey = '';
  let last: SpokenItem | undefined;
  for (const item of items) {
    const source = item.clip && transcripts[item.clip.assetId];
    const key = source ? `${source.key}:${source.lines[item.index]}` : item.id;
    const goesOn = key === lineKey && last && item.index > last.index && item.start - last.end < PAUSE;
    if (goesOn) lines[lines.length - 1].items.push(item);
    else lines.push({ id: item.id, items: [item] });
    lineKey = key;
    last = item;
  }
  return markRetakes(lines);
}

/** บรรทัดที่พูดใหม่อีกครั้งในไม่กี่บรรทัดถัดไป (หรือเทคถัดไป ถ้าเหมือนกันมากพอ) */
function markRetakes(lines: SpokenLine[]): SpokenLine[] {
  const spoken = lines.filter((l) => l.items[0].kind === 'word');
  const keywords = spoken.map((l) => l.items.filter((w) => !w.flag && !PARTICLES.has(w.text)).map((w) => w.text));
  const following = keywords.map((_, j) => keywords.slice(j, j + 3).flat());
  const inFollowing = following.map((ws) => new Set(ws));
  const weight = (t: string) => (COMMON.has(t) ? 0.25 : 1);
  const sum = (ws: string[]) => ws.reduce((n, t) => n + weight(t), 0);
  const total = keywords.map(sum);
  const retakes = new Map<SpokenLine, number>();
  for (let i = 0; i < spoken.length; i++) {
    // บรรทัดสั้น ๆ พูดถึงเรื่องเดิมอีกครั้งเป็นเรื่องปกติ ไม่ใช่เทคใหม่
    if (total[i] < 3 || textWidth(keywords[i].join('')) < 12) continue;
    for (let j = i + 1; j < Math.min(spoken.length, i + 60); j++) {
      const near = j - i <= 3;
      if (!near && total[i] < 4) break;
      const enough = total[i] * (near ? 0.75 : 0.85);
      const shared = keywords[i].filter((t) => inFollowing[j].has(t));
      if (sum(shared) < enough || keywords[i].some((t) => /\d/.test(t) && !shared.includes(t))) continue; // คนละตัวเลข คือคนละเรื่อง
      const later = following[j].slice(0, Math.ceil(keywords[i].length * 1.5) + 2);
      if (sharedInOrder(keywords[i], later, weight) < enough) continue;
      retakes.set(spoken[i], spoken[j].items[0].start);
      break;
    }
  }
  return lines.map((l) =>
    retakes.has(l) ? { ...l, retakeAt: retakes.get(l), items: l.items.map((w) => ({ ...w, flag: w.flag ?? 'repeat' })) } : l
  );
}

/** น้ำหนักรวมของคำที่ตรงกันตามลำดับ (longest common subsequence) */
function sharedInOrder(x: string[], y: string[], weight: (t: string) => number): number {
  const best = new Array<number>(y.length + 1).fill(0);
  for (const t of x) {
    let diagonal = 0;
    for (let k = 1; k <= y.length; k++) {
      const above = best[k];
      best[k] = t === y[k - 1] ? diagonal + weight(t) : Math.max(above, best[k - 1]);
      diagonal = above;
    }
  }
  return best[y.length];
}

// ---------- ตัด ----------

export const AFTER = 0.12; // เว้นหลังคำที่เก็บไว้
export const BEFORE = 0.1; // เว้นก่อนคำที่เก็บไว้
const NIBBLE = 0.24; // จุดตัดกินเข้าไปในคำข้าง ๆ ได้ไม่เกินสัดส่วนนี้ (โดนทั้งสองฝั่งก็ยังเหลือเกินครึ่งคำ)
const REACH = 45; // เสียงจริงอาจเริ่มก่อน/จบหลังเวลาที่ถอดได้ไม่เกินนี้ (หน่วย 10 ms)

/**
 * ระดับเสียงที่ถือว่าเงียบแถว ๆ เฟรมนี้ เทียบกับเสียงรอบข้างของช่วงนั้นเอง (นอกสถานที่มีเสียงพื้นหลังดังกว่าในห้อง)
 * เสียงพื้นหลังดังเกือบเท่าเสียงพูดจนแยกไม่ออก คืน null
 */
function quietLevel(levels: Uint8Array, frame: number): number | null {
  const near = levels.slice(Math.max(0, frame - 800), frame + 800).sort();
  const floor = near[Math.floor(near.length * 0.1)] ?? 0;
  const speech = near[Math.floor(near.length * 0.8)] ?? 0;
  return speech - floor < 8 ? null : floor + (speech - floor) * 0.35;
}

/** เฟรมที่เบาที่สุดในช่วง (เฉลี่ย 3 เฟรม) */
function quietest(levels: Uint8Array, from: number, to: number): number {
  let best = from;
  let min = Infinity;
  for (let f = from; f <= to; f++) {
    const sum = (levels[f - 1] ?? 0) + (levels[f] ?? 0) + (levels[f + 1] ?? 0);
    if (sum < min) [min, best] = [sum, f];
  }
  return best;
}

/** ช่วงเงียบระหว่างคำที่ i กับ i+1 ของไฟล์ [เสียงคำแรกจบจริง, เสียงคำหลังเริ่มจริง] · พูดติดกันจนไม่มีช่วงเงียบจะได้จุดที่เบาที่สุดจุดเดียว */
export function gapBetween(source: Transcript, i: number): Range {
  const { words, levels } = source;
  const [x, y] = [words[i], words[i + 1]];
  const [xEnd, yStart] = [Math.round(x.b * 100), Math.round(y.a * 100)];
  // ขยับเข้าไปในคำได้ไม่เกินเศษเสี้ยวของคำนั้น — คำสั้น ๆ ที่เก็บไว้ต้องไม่หาย คำที่ตัดต้องไม่เหลือ
  const earliest = xEnd - Math.min(6, Math.floor((x.b - x.a) * 100 * NIBBLE));
  const latest = yStart + Math.min(6, Math.floor((y.b - y.a) * 100 * NIBBLE));
  const quiet = quietLevel(levels, xEnd);
  if (quiet === null && yStart - xEnd >= 5) return [x.b, y.a];
  const walk = (start: number, step: 1 | -1, limit: number) => {
    let edge = start;
    for (let f = start, still = 0; still < 5 && (limit - f) * step >= 0; f += step) {
      if (quiet === null || levels[f] > quiet) [edge, still] = [f, 0];
      else still++;
    }
    return edge;
  };
  const soundEnd = walk(Math.max(earliest, xEnd - 3), 1, Math.min(yStart, xEnd + REACH)) + 1;
  const soundStart = walk(Math.min(latest, yStart + 3), -1, Math.max(xEnd, yStart - REACH));
  if (soundStart - soundEnd >= 5) return [soundEnd / 100, soundStart / 100];
  const middle = quietest(levels, earliest, Math.max(earliest, latest)) / 100;
  return [middle, middle];
}

/** เสียงของคำนี้เริ่ม/จบจริงตรงไหนบนไทม์ไลน์ (ไม่เลยขอบคลิป) */
export const soundStart = (w: SpokenItem, transcripts: Transcripts) =>
  w.index > 0 ? toTimeline(w.clip!, gapBetween(transcripts[w.clip!.assetId]!, w.index - 1)[1]) : w.start;
export const soundEnd = (w: SpokenItem, transcripts: Transcripts) => {
  const source = transcripts[w.clip!.assetId]!;
  return w.index + 1 < source.words.length ? toTimeline(w.clip!, gapBetween(source, w.index)[0]) : w.end;
};

/**
 * ช่วงบนไทม์ไลน์ที่ต้องตัดเมื่อเอารายการที่เลือกออก
 * ตัดตรงช่วงเงียบข้างคำ เหลือจังหวะหายใจสั้น ๆ ไว้ · ช่วงไม่มีคำพูดยาว ๆ ที่ไม่ได้เลือกยังอยู่ครบ
 */
function rangesToCut(items: SpokenItem[], selected: Set<string>, voice: TimelineClip[], transcripts: Transcripts): Range[] {
  const gap = (x: SpokenItem, y: SpokenItem): Range | null => {
    if (!x.clip || x.clip !== y.clip || y.index !== x.index + 1) return null;
    const [e, s] = gapBetween(transcripts[x.clip.assetId]!, x.index);
    return [toTimeline(x.clip, e), toTimeline(x.clip, s)];
  };
  /**
   * คำที่เก็บไว้โดนกินได้อีกข้างละกี่วินาที — คำที่ขอบคลิปตัดไปแล้วบางส่วนเหลือให้กินน้อยลง
   * และคำสั้นมากต้องเหลืออย่างน้อย 0.06 วิ ไม่งั้นจะหายไปทั้งคำ
   */
  const spare = (w: SpokenItem) => {
    const { a, b } = transcripts[w.clip!.assetId]!.words[w.index];
    const keep = Math.max(0.06, ((b - a) / speedOf(w.clip!)) * (1 - 2 * NIBBLE));
    return Math.max(0, (w.end - w.start - keep) / 2);
  };

  const ranges: Range[] = [];
  for (let i = 0; i < items.length; i++) {
    if (!selected.has(items[i].id)) continue;
    let j = i;
    while (j + 1 < items.length && selected.has(items[j + 1].id)) j++;
    const [before, first, last, after] = [items[i - 1], items[i], items[j], items[j + 1]];

    let start: number;
    if (first.kind === 'pause') {
      start = before?.clip && first.start - before.end < 0.001 ? soundEnd(before, transcripts) + AFTER : first.start;
    } else {
      const quiet = before && gap(before, first);
      if (quiet) start = Math.max(Math.min(quiet[0] + AFTER, quiet[1]), before.end - spare(before));
      else if (before?.kind === 'pause' && first.start - before.end < 0.001) start = Math.max(before.start, soundStart(first, transcripts) - 0.05);
      else start = Math.max(first.clip!.startTime, before?.end ?? 0);
      start = Math.min(start, first.start + (first.end - first.start) * NIBBLE);
    }

    let end: number;
    if (last.kind === 'pause') {
      end = after?.clip && after.start - last.end < 0.001 ? soundStart(after, transcripts) - BEFORE : last.end;
    } else {
      const quiet = after && gap(last, after);
      if (quiet) end = Math.min(Math.max(quiet[1] - BEFORE, quiet[0]), after.start + spare(after));
      else if (after?.kind === 'pause' && after.start - last.end < 0.001) end = Math.min(after.end, soundEnd(last, transcripts) + 0.05);
      else end = Math.min(endOf(last.clip!), after?.start ?? Infinity);
      end = Math.max(end, last.end - (last.end - last.start) * NIBBLE);
    }
    ranges.push([start, end]);
    i = j;
  }
  // ช่วงที่ไม่มีเสียง (เช่นภาพไตเติลคั่น) หรือยังถอดเสียงไม่เสร็จ ไม่เห็นในบทพูด จึงไม่ตัด แม้คำทั้งสองข้างถูกเลือก
  const slack = 0.15;
  const heard = mergeRanges(voice.filter((c) => transcripts[c.assetId]).map((c) => [c.startTime - slack, endOf(c) + slack] as Range));
  return mergeRanges(ranges).flatMap(([a, b]) =>
    heard.map(([s, e]): Range => [Math.max(a, s + slack), Math.min(b, e - slack)]).filter(([s, e]) => e - s > 0.02)
  );
}

/** ช่วงเวลาที่ถ่ายไฟล์นี้ (มิลลิวินาที) จากชื่อไฟล์ เช่น DJI_20261216145258_…, 20261216_145230 · ชื่อแบบ PXL_ เป็นเวลา UTC เทียบกันไม่ได้ */
function recordedDuring({ name, duration }: MediaAsset): Range | null {
  const m = /(?<!\d)(20\d\d)(\d\d)(\d\d)[_-]?(\d\d)(\d\d)(\d\d)/.exec(name);
  if (!m || name.includes('PXL_')) return null;
  const [year, month, ...rest] = m.slice(1).map(Number);
  const from = Date.UTC(year, month - 1, ...(rest as [number, number, number, number]));
  return [from, from + (duration || 0) * 1000];
}

/** ถ่ายคนละเวลากันแน่ ๆ (ห่างกันเกิน 10 นาที เผื่อนาฬิกากล้องไม่ตรงกัน) */
function recordedApart(x: MediaAsset, y: MediaAsset): boolean {
  const [a, b] = [recordedDuring(x), recordedDuring(y)];
  return Boolean(a && b) && Math.max(a![0], b![0]) - Math.min(a![1], b![1]) > 600_000;
}

/**
 * คลิปที่ให้สั้นลงทั้งชิ้นแทนการหั่น: เพลง SFX และภาพ B-roll จะได้เล่นต่อเนื่องไม่กระโดดตรงรอยตัด
 * เสียงพูดกับภาพของเสียงนั้น (ลิงก์กัน ไฟล์เดียวกัน หรือถ่ายพร้อมกันแต่ใช้เสียงจากไมค์แยก) ต้องหั่นตามเสียง ไม่งั้นปากไม่ตรง
 */
function clipsToKeepWhole(
  clips: TimelineClip[],
  voice: TimelineClip[],
  items: SpokenItem[],
  assets: Record<string, MediaAsset>,
  transcripts: Transcripts
): Set<string> {
  const speaking = voice.filter((c) => !transcripts[c.assetId] || wordsIn(c, transcripts[c.assetId]!).length > 0);
  const links = new Set(speaking.map((c) => c.linkId).filter(Boolean));
  const spokenAt = new Map<string, number[]>();
  for (const w of items) if (w.kind === 'word') spokenAt.set(w.text, [...(spokenAt.get(w.text) || []), w.start]);

  /** เสียงในไฟล์นี้พูดเหมือนกับที่ได้ยินบนไทม์ไลน์ตรงเวลาเดียวกัน = กล้องที่ถ่ายพร้อมเสียงพูดนั้น */
  const sameTake = (c: TimelineClip) => {
    const source = transcripts[c.assetId];
    // ยังไม่ได้ถอดเสียง ถือว่าใช่ไว้ก่อน เว้นแต่ชื่อไฟล์บอกว่าถ่ายคนละเวลา
    if (!source) return speaking.some((v) => v.startTime < endOf(c) && endOf(v) > c.startTime && !recordedApart(assets[v.assetId], assets[c.assetId]));
    const own = wordsIn(c, source);
    const matching = own.filter((w) => spokenAt.get(w.text)?.some((t) => Math.abs(t - w.start) < 0.4)).length;
    return matching >= 3 && matching > own.length * 0.3;
  };
  const follows = (c: TimelineClip) => {
    if (speaking.includes(c) || (c.linkId && links.has(c.linkId))) return true;
    if (voice.includes(c) || !assets[c.assetId]?.hasAudio || isLibraryFile(assets[c.assetId])) return false;
    return speaking.some((v) => v.assetId === c.assetId && v.startTime < endOf(c) && endOf(v) > c.startTime) || sameTake(c);
  };
  return new Set(clips.filter((c) => !follows(c)).map((c) => c.id));
}

/** จุดตัดที่เกือบชนขอบคลิปให้ตรงขอบพอดี และรวมช่วงที่เกือบติดกัน ไม่ให้เหลือเศษภาพแวบเดียวหรือช่องดำ */
function withoutSlivers(ranges: Range[], clips: TimelineClip[]): Range[] {
  const near = 0.07;
  const edges = clips.flatMap((c) => [c.startTime, endOf(c)]);
  const out: Range[] = [];
  for (const [s, e] of ranges) {
    const start = Math.min(s, ...edges.filter((t) => t < s && s - t <= near));
    const end = Math.max(e, ...edges.filter((t) => t > e && t - e <= near));
    const last = out[out.length - 1];
    if (last && start - last[1] < 0.05) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

export interface CutPlan {
  ranges: Range[];
  keepWhole: Set<string>;
  /** แทร็กล็อกที่มีภาพ/เสียงพูด — ตัดทั้งที่ล็อกอยู่ ปากกับเสียงจะไม่ตรงกัน */
  blockedBy: Track[];
  /** แทร็กล็อกอื่น ๆ ที่จะไม่ขยับตาม */
  leftBehind: Track[];
}

/** วางแผนตัดรายการที่เลือกออกจากทั้งไทม์ไลน์ */
export function planCut(
  timeline: { clips: TimelineClip[]; tracks: Track[]; assets: Record<string, MediaAsset> },
  items: SpokenItem[],
  selected: Set<string>,
  transcripts: Transcripts
): CutPlan {
  const { clips, tracks, assets } = timeline;
  const voice = voiceClips(clips, tracks, assets);
  const keepWhole = clipsToKeepWhole(clips, voice, items, assets, transcripts);
  const talking = clips.filter((c) => !keepWhole.has(c.id));
  const ranges = withoutSlivers(rangesToCut(items, selected, voice, transcripts), talking);
  const locked = tracks.filter((t) => t.locked && clips.some((c) => c.trackId === t.id && ranges.length > 0 && endOf(c) > ranges[0][0] + 0.01));
  const blockedBy = locked.filter((t) => talking.some((c) => c.trackId === t.id));
  return { ranges, keepWhole, blockedBy, leftBehind: locked.filter((t) => !blockedBy.includes(t)) };
}
