// ============================================================
// ให้คะแนนว่าภาพไหนตรงกับคำค้น / คำพูด / ช็อตเดิม — คำนวณล้วน ไม่อ่านไฟล์ ไม่เรียก AI
// ภาพหนึ่งภาพ (frame) มี: labels ป้ายฉากของ macOS · says คำบรรยายจาก AI (บางภาพ) · text ตัวหนังสือในภาพ · print ลายนิ้วมือภาพ
// ============================================================
import { CONCEPTS, loose, NO_PICTURE, VAGUE_IN_SPEECH, wordsRegex } from './shotWords.mjs';

const norm = (s) => String(s ?? '').normalize('NFC').toLowerCase();
const isThai = (s) => /[\u0E00-\u0E7F]/.test(s);

const PHRASES = [...CONCEPTS.flatMap((concept) => concept.thai.map((word) => ({ word, concept }))), ...NO_PICTURE.map((word) => ({ word, concept: null }))].sort(
  (a, b) => b.word.length - a.word.length
);
const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
// คำที่ไม่บอกอะไรเกี่ยวกับภาพ
const EMPTY = new Set('ที่ ของ และ กับ ใน ไป มา มี เป็น จะ ก็ ได้ ให้ แล้ว นะ ครับ ค่ะ คือ ว่า ตอน ช่วง แบบ อยู่ กำลัง ภาพ ช็อต คลิป วิดีโอ การ ความ จาก ถึง หรือ ตัว อัน นี้ นั้น the a of in at on'.split(' '));

/** คำในพจนานุกรมที่กำลังพิมพ์อยู่ ("กางเต" → กางเต็นท์) */
const startedWord = (part) => (part.length > 2 ? PHRASES.findLast((p) => p.concept && p.word.startsWith(part)) : undefined);

/** ขอบคำของข้อความไทย (ไม่มีช่องว่างคั่น) — ใช้กันไม่ให้ "นา" ไปตรงกับกลางคำ "นาน" */
function wordEdges(text) {
  const edges = new Set([0, text.length]);
  for (const { index } of segmenter.segment(text)) edges.add(index);
  return edges;
}

/** คำในพจนานุกรมที่อยู่ในข้อความ คำยาวก่อนคำสั้น ไม่ซ้อนกัน → { found: [{ word, concept, at, end }], taken } */
function phrasesIn(s, edges = wordEdges(s)) {
  const taken = new Uint8Array(s.length);
  const found = [];
  for (const { word, concept } of PHRASES) {
    for (let at = s.indexOf(word); at >= 0; at = s.indexOf(word, at + 1)) {
      const end = at + word.length;
      if (!edges.has(at) || !edges.has(end) || taken.subarray(at, end).some(Boolean)) continue;
      if (word[0] === 'ย' && s[at - 1] === 'อ') continue; // อย่าง ไม่ใช่ ย่าง
      taken.fill(1, at, end);
      found.push({ word, concept, at, end });
    }
  }
  return { found, taken };
}

/**
 * แยกข้อความเป็นเรื่องที่มองหา: คำในพจนานุกรมก่อน ที่เหลือคือชื่อสถานที่หรือคำที่ไม่รู้จัก
 * → { concepts: [{ word, concept, at: ตำแหน่งในข้อความ }], rest: [คำ] }
 */
export function readQuery(text) {
  const s = norm(text);
  const { found, taken } = phrasesIn(s);
  const concepts = found.filter((f, i) => f.concept && found.findIndex((o) => o.concept === f.concept) === i);
  const rest = [];
  let from = -1;
  for (let i = 0; i <= s.length; i++) {
    const open = i < s.length && !taken[i] && !/[\s,./+]/.test(s[i]);
    if (open && from < 0) from = i;
    if (!open && from >= 0) {
      const piece = s.slice(from, i);
      if (piece.length > 1 && !EMPTY.has(piece)) rest.push(piece);
      from = -1;
    }
  }
  return { concepts: concepts.sort((a, b) => a.at - b.at), rest };
}

const parts = new Map();
/** คำบรรยายแยกเป็น เรื่องหลัก · สถานที่ ("Inside a car, …") · ส่วนประกอบ ("… with mountains in the distance") */
function partsOf(says) {
  let p = parts.get(says);
  if (!p) {
    const [place] = /^(?:inside|outside|outdoors?|indoors?)\b[^,:]*[,:]/i.exec(says) ?? [''];
    const rest = says.slice(place.length);
    const cut = rest.search(/,|\b(?:with|under|overlook\w*|against|near|during|while|suggesting|likely|visible)\b/i);
    p = { place, main: cut < 0 ? rest : rest.slice(0, cut) };
    parts.set(says, p);
  }
  return p;
}
/** คำบรรยายพูดถึงเรื่องนี้ชัดแค่ไหน: เรื่องหลักของภาพ = 1 · แค่อยู่ในฉากหลัง = 0.65 */
function toldBy(says, english) {
  if (!says || !english?.test(says)) return 0;
  const { place, main } = partsOf(says);
  return english.test(main) ? 1 : english.test(place) ? 0.85 : 0.65;
}

/** เรื่องเดียวกับภาพหนึ่งภาพ ได้ 0–1 */
export function conceptScore(frame, { english, labels, text }) {
  let seen = 0;
  for (const [name, weight] of labels) {
    const p = (frame.labels[name] ?? 0) * weight;
    if (p > seen) seen = p;
  }
  const written = frame.read && text?.test(frame.read) ? 0.8 : 0;
  if (frame.says === undefined) return Math.max(written, seen * 0.75); // ยังไม่มีคำบรรยาย: เชื่อป้ายอย่างเดียว
  const told = toldBy(frame.says, english);
  // คำบรรยายของภาพข้างเคียงในคลิปเดียวกัน เชื่อได้น้อยลงตามที่ภาพต่างกัน
  const trust = frame.near ?? 1;
  return Math.max(written, Math.min(1, 0.62 * told * trust + 0.38 * seen + (told && seen > 0.2 ? 0.1 : 0)));
}

export const similarity = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum / 1e6;
};

/** สวยและชัด: ใช้ตัดสินเมื่อตรงเรื่องพอ ๆ กัน */
export const quality = (f) => 0.6 * Math.max(-0.5, f.score) + 0.4 * Math.min(1, f.detail / 0.15);

/** คำที่พจนานุกรมไม่มี: หาในชื่อทริป ชื่อไฟล์ และตัวหนังสือในภาพ */
function textScore(clip, frame, word) {
  const w = loose(word);
  if (w.length < 2) return 0;
  if (clip.place.includes(w)) return 1;
  if (frame.read?.includes(w) && w.length > 2) return 0.9;
  return norm(clip.name).includes(norm(word)) ? 1 : 0;
}

export { loose, norm, isThai, wordsRegex };

// ---------- ชื่อสถานที่ ----------

/** "2026-10-24-อช.ทุ่งแสลงหลวง_หนองแม่นา" → { date: '2026-10-24', title: 'อช.ทุ่งแสลงหลวง หนองแม่นา' } */
export function tripTitle(folder) {
  const [, date = '', rest = folder] = /^(20\d\d(?:-\d\d){0,2}(?:-\d{1,2}(?=[-_ ]))?)[-_ ]*(.*)$/s.exec(folder) ?? [];
  return { date, title: rest.replace(/[_\s]+/g, ' ').trim() || folder };
}

/** คำที่อยู่ในชื่อทริปบ่อย แต่ไม่ใช่ชื่อสถานที่ */
const TRIP_WORDS = /^(ไป|มา|เที่ยว|ไปเที่ยว|เดิน|เดินดู|เดินเล่น|ขี่|ขับ|พัก|ที่พัก|ค้างคืน|รีวิว|ทดสอบ|ทดลอง|ลอง|ถ่าย|ซื้อ|รับ|ส่ง|งาน|บ้าน|ที่บ้าน|วันเกิด|วันหยุด|ปีใหม่|สงกรานต์|ครอบครัว|เพื่อน|นิทรรศการ|camp|camping|plaza|event|show|trip|test|review|vlog)+$/;

/**
 * หาชื่อสถานที่ในคำค้น: ท่อนที่ยาวที่สุดซึ่งอยู่ในชื่อทริป และไม่ใช่คำทั่วไปในพจนานุกรม ("ป่าละอู" ใช่ · "ทะเล" ไม่ใช่)
 * → { word, places: Set ของชื่อทริป, without: คำค้นที่เหลือ }
 * names = คำพูดยาว ๆ มีคำสั้นที่บังเอิญอยู่กลางชื่อทริปเสมอ จึงรับเฉพาะชื่อยาวที่ตรงหัวหรือท้ายของชื่อ (ดู namesOf)
 */
export function findPlace(text, places, names = null) {
  const s = norm(text);
  const bounds = wordEdges(s);
  const edges = [...bounds].sort((a, b) => a - b);
  const said = names ? phrasesIn(s, bounds).found : []; // "ไฟฟ้า" ใน "รถไฟฟ้า" ไม่ใช่ชื่อทริปที่ลงท้ายว่า ไฟฟ้า
  let best = null;
  for (let i = 0; i < edges.length; i++) {
    for (let j = edges.length - 1; j > i; j--) {
      const span = s.slice(edges[i], edges[j]).trim();
      const key = loose(span);
      if (key.length < (names ? 4 : 3) || (best && key.length <= best.key.length)) break;
      if (PHRASES.some((p) => p.word === span) || EMPTY.has(span)) continue;
      if (said.some((p) => p.at <= edges[i] && p.end >= edges[j])) continue;
      if (names && (TRIP_WORDS.test(span) || !names.some((n) => n.startsWith(span) || n.endsWith(span)))) continue;
      const hits = places.filter((p) => p.includes(key));
      if (hits.length) best = { key, word: span, places: new Set(hits), without: `${s.slice(0, edges[i])} ${s.slice(edges[j])}` };
    }
  }
  return best;
}

/** ชื่อแต่ละท่อนในชื่อทริป */
const namesOf = (titles) => [...new Set(titles.flatMap((t) => norm(t).split(/[\s_.()\-]+/)).filter((n) => n.length > 3))];

// ---------- ค้นหา ----------

const OWN_CAPTION_SCENE = 0.45; // ภาพในคลิปเดียวกันที่คล้ายกันเท่านี้ขึ้นไป ใช้คำบรรยายร่วมกันได้
/** แบ่งคลิปเป็นฉาก: ภาพติดกันที่คล้ายกันนับเป็นฉากเดียว แล้วเลือกภาพที่ดีที่สุดเป็นตัวแทน (ไม่เกิน max ฉาก) */
export function scenes(frames, max = 8) {
  for (let limit = 0.62; ; limit -= 0.06) {
    const groups = [];
    for (const [i, f] of frames.entries()) {
      const g = groups.at(-1);
      if (g && f.print && similarity(f.print, frames[g[0]].print ?? f.print) >= limit) g.push(i);
      else groups.push([i]);
    }
    if (groups.length <= max || limit < 0.1) {
      return groups.map((g) => ({ from: g[0], to: g.at(-1), best: g.reduce((a, b) => (quality(frames[b]) > quality(frames[a]) ? b : a)) }));
    }
  }
}

/** ภาพที่ AI ยังไม่ได้บรรยาย ยืมคำบรรยายของภาพที่คล้ายที่สุดในคลิปเดียวกัน */
export function shareCaptions(frames) {
  const told = frames.filter((f) => f.own);
  for (const f of frames) {
    if (f.own) {
      f.says = f.own;
      f.near = 1;
      continue;
    }
    let best = 0;
    for (const o of told) {
      const s = f.print && o.print ? similarity(f.print, o.print) : 0;
      if (s > best && s >= OWN_CAPTION_SCENE) [best, f.says] = [s, o.own];
    }
    f.near = best ? Math.min(1, 0.4 + (best - OWN_CAPTION_SCENE) * 1.6) : undefined;
  }
}

const FACE_CLOSE = 0.02; // หน้าคนใหญ่กว่านี้ (สัดส่วนของภาพ) = คนพูดกับกล้องหรือเซลฟี่ · ภาพแทรกที่ใช้จริงแทบไม่มีเลย
/** หักคะแนนภาพที่คนพูดกับกล้อง: ทั้งคลิปหักมาก เฉพาะช่วงหักน้อยกว่า */
const talking = (f) => (f.clip.talk ? 0.3 : 0) + (f.face > FACE_CLOSE ? 0.15 : 0);

const WEAK_ENGLISH = new Set('a an the of in on at to and or with for from by is are be being shot shots close-up closeup close up view image picture video camera person man woman people someone hands hand showing shows display detailed exterior interior'.split(' '));
/** คำอังกฤษในข้อความ ตัดท้ายพหูพจน์ให้เทียบกันได้ */
const englishWords = (s) => (norm(s).match(/[a-z][a-z-]+/g) ?? []).map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w));
const PEOPLE_WORDS = /^(คน|ผู้|พูด|เซลฟี่|รีวิว|vlog|ยิ้ม|ถ่ายรูป|โพส|เล่า|แนะนำตัว|แฟน|ภรรยา|เด็ก|ลูก|ครอบครัว)/;

const CARRY = 9; // พูดเรื่องหนึ่งแล้ว ภาพของเรื่องนั้นยังเข้ากันได้อีกกี่วินาที

const clampStart = (t, length, duration) => Math.max(0, Math.min(t, duration - length));

/**
 * คลังภาพที่ค้นได้ สร้างจากรายการคลิป [{ key, name, path, place, trip, date, duration, width, height, frames }]
 * คะแนนของแต่ละเรื่องคิดครั้งเดียวแล้วเก็บไว้ทั้งคอลัมน์ การค้นครั้งต่อ ๆ ไปจึงแค่บวกเลข
 */
export class ShotIndex {
  constructor(clips) {
    this.clips = clips;
    this.byKey = new Map(clips.map((c) => [c.key, c]));
    for (const c of clips) c.talk = c.frames.length > 2 && c.frames.filter((f) => f.face > FACE_CLOSE).length > c.frames.length / 2;
    this.frames = clips.flatMap((clip) => clip.frames.map((f, i) => Object.assign(f, { clip, i }))).map((f, n) => Object.assign(f, { n }));
    this.places = [...new Set(clips.map((c) => c.place))].filter(Boolean);
    this.names = namesOf(clips.filter((c) => c.place).map((c) => c.title));
    this.columns = new Map();
    this.bonuses = new Map();
  }

  /** ตัดสินเมื่อตรงเรื่องพอ ๆ กัน: สวยและชัด · แนวภาพเดียวกับคลิปที่ตัดอยู่ (vertical) จะได้ไม่ต้องครอปมาก */
  bonusFor(vertical) {
    if (!this.bonuses.has(vertical)) {
      const fits = (c) => vertical !== undefined && c.height > c.width === vertical;
      this.bonuses.set(vertical, Float32Array.from(this.frames, (f) => 0.08 * quality(f) + (fits(f.clip) ? 0.06 : 0)));
    }
    return this.bonuses.get(vertical);
  }

  /** คะแนนของเรื่องหนึ่งกับทุกภาพ */
  column(concept) {
    let col = this.columns.get(concept);
    if (!col) {
      col = Float32Array.from(this.frames, (f) => conceptScore(f, concept));
      let common = 0;
      for (const v of col) if (v > 0.3) common++;
      // เรื่องที่มีอยู่แทบทุกคลิป (รถ คน ท้องฟ้า) บอกอะไรได้น้อยกว่าเรื่องที่หายาก (ชาร์จรถ น้ำตก)
      col.weight = Math.log(1 + this.frames.length / (4 + common)) / Math.log(1 + this.frames.length / 4);
      this.columns.set(concept, col);
    }
    return col;
  }

  textColumn(word) {
    const byClip = new Map();
    const col = Float32Array.from(this.frames, (f) => {
      const s = textScore(f.clip, f, word);
      if (s) byClip.set(f.clip, true);
      return s;
    });
    col.found = byClip.size;
    return col;
  }

  /** เรียงตามคะแนน แล้วคัดไม่ให้ได้ภาพเดียวกันซ้ำ ๆ */
  pick(score, { limit, keep = () => true, perClip = 2, spread = 0.03, floor = 0.2, share = 0.45 }) {
    const order = [];
    let best = 0;
    for (let n = 0; n < score.length; n++) {
      if (score[n] < floor || !keep(this.frames[n].clip, this.frames[n])) continue;
      order.push(n);
      if (score[n] > best) best = score[n];
    }
    order.sort((a, b) => score[b] - score[a]);
    const chosen = [];
    const trips = new Map();
    const pool = order.filter((n) => score[n] >= best * share).slice(0, 600);
    while (chosen.length < limit && pool.length) {
      let at = 0;
      let top = -1;
      for (let i = 0; i < pool.length; i++) {
        const s = score[pool[i]] - spread * (trips.get(this.frames[pool[i]].clip.trip) ?? 0);
        if (s > top) [top, at] = [s, i];
        if (score[pool[i]] < top) break; // ที่เหลือคะแนนดิบต่ำกว่าตัวที่ดีที่สุดแล้ว
      }
      const [n] = pool.splice(at, 1);
      const f = this.frames[n];
      const sameClip = chosen.filter((c) => c.frame.clip === f.clip);
      if (sameClip.length >= perClip) continue;
      const twin = chosen.some(
        ({ frame }) => f.print && frame.print && (frame.clip === f.clip || frame.clip.trip === f.clip.trip) && similarity(f.print, frame.print) > (frame.clip === f.clip ? 0.62 : 0.84)
      );
      if (twin) continue;
      chosen.push({ frame: f, score: score[n] });
      trips.set(f.clip.trip, (trips.get(f.clip.trip) ?? 0) + 1);
    }
    return chosen;
  }

  /**
   * ค้นด้วยข้อความ · extra = เรื่องที่ AI แปลให้สำหรับคำที่ไม่รู้จัก { คำ: concept }
   * → { shots, unknown: [คำที่ไม่พบที่ไหนเลย], place }
   */
  search(text, { limit = 60, keep, extra = {}, vertical } = {}) {
    const bonus = this.bonusFor(vertical);
    const place = findPlace(text, this.places);
    const { concepts, rest } = readQuery(place ? place.without : text);
    const wantsPeople = concepts.some((c) => PEOPLE_WORDS.test(c.word));
    const needs = concepts.map((c) => this.column(c.concept));
    const unknown = [];
    for (const word of rest) {
      const typing = norm(text).endsWith(word) && startedWord(word);
      const known = extra[word] ?? (typing ? typing.concept : isThai(word) ? null : { english: wordsRegex([`${word}*`]), labels: [[word.replace(/\s+/g, '_'), 1]] });
      const col = known ? this.column(known) : this.textColumn(word);
      const written = known ? this.textColumn(word) : col;
      if (written.found) needs.push(known ? col.map((v, i) => Math.max(v, written[i])) : col);
      else if (known && col.some((v) => v > 0.3)) needs.push(col);
      else unknown.push(word);
    }
    if (!needs.length && !place) return { shots: [], unknown, place: null };
    const score = new Float32Array(this.frames.length);
    for (let n = 0; n < score.length; n++) {
      const f = this.frames[n];
      if (place && !place.places.has(f.clip.place)) continue;
      let sum = 0;
      let low = 1;
      for (const col of needs) {
        sum += col[n];
        if (col[n] < low) low = col[n];
      }
      const match = needs.length ? 0.7 * (sum / needs.length) + 0.3 * low : 0.5;
      if (match <= 0.02) continue;
      score[n] = match + bonus[n] - (wantsPeople ? 0 : 0.7 * talking(f));
    }
    return { shots: this.pick(score, { limit, keep, share: place && !needs.length ? 0 : 0.45 }), unknown, place: place?.word ?? null };
  }

  /**
   * คะแนนของวลีอังกฤษสั้น ๆ (ที่ AI คิดให้ เช่น "steep mountain road") กับทุกภาพ:
   * นับว่าคำในวลีอยู่ในคำบรรยายหรือป้ายของภาพกี่ส่วน คำที่หายากมีน้ำหนักมากกว่า
   */
  phrase(text) {
    const key = `phrase:${text}`;
    let col = this.columns.get(key);
    if (col) return col;
    this.vocabulary ??= this.countWords();
    const { df, bags } = this.vocabulary;
    const words = [...new Set(englishWords(text))].filter((w) => !WEAK_ENGLISH.has(w));
    const idf = words.map((w) => Math.log(1 + this.frames.length / (1 + (df.get(w) ?? 0))));
    const total = idf.reduce((a, b) => a + b, 0);
    const known = words.some((w) => df.has(w));
    col = Float32Array.from(this.frames, (f, n) => {
      if (!known) return 0;
      const sum = words.reduce((s, w, i) => s + (bags[n].get(w) ?? 0) * idf[i], 0) / total;
      return sum > 0.5 ? sum : 0; // ตรงไม่ถึงครึ่งวลี = คนละเรื่อง
    });
    this.columns.set(key, col);
    return col;
  }

  countWords() {
    const df = new Map();
    const bags = this.frames.map((f) => {
      const bag = new Map();
      for (const [name, p] of Object.entries(f.labels)) if (p > 0.3) for (const w of englishWords(name)) bag.set(w, Math.max(bag.get(w) ?? 0, 0.6 * p));
      if (f.says) for (const w of englishWords(f.says)) bag.set(w, f.near ?? 1);
      for (const w of bag.keys()) df.set(w, (df.get(w) ?? 0) + 1);
      return bag;
    });
    return { df, bags };
  }

  /**
   * เรื่องที่พูดถึงในประโยค: [{ word, at, col, weight }] เรียงจากเรื่องที่ควรได้ภาพที่สุด
   * · rare(word) = คำนี้พูดไม่บ่อยแค่ไหนทั้งคลิป (คำที่พูดทุกประโยคบอกอะไรได้น้อย) · shows = วลีอังกฤษที่ AI คิดให้
   */
  topics(text, { rare = () => 1, shows = [] } = {}) {
    const place = findPlace(text, this.places, this.names);
    const { concepts } = readQuery(place ? place.without : text);
    const list = concepts
      .filter((c) => !VAGUE_IN_SPEECH.has(c.word))
      .map((c) => {
        const col = this.column(c.concept);
        return { word: c.word, at: norm(text).indexOf(c.word), col, weight: (0.35 + 0.65 * col.weight) * rare(c.word) };
      });
    for (const [i, phrase] of shows.entries()) list.push({ word: null, phrase, at: -1, col: this.phrase(phrase), weight: 0.62 - 0.07 * i });
    if (place) {
      const here = Float32Array.from(this.frames, (f) => (place.places.has(f.clip.place) ? 0.8 : 0));
      list.push({ word: place.word, at: norm(text).indexOf(place.word), col: here, weight: 0.9 });
    }
    return list.sort((a, b) => b.weight - a.weight);
  }

  /** คะแนนรวมของทุกภาพกับประโยค: ตรงเรื่องที่เด่นที่สุดก่อน ตรงหลายเรื่องยิ่งดี */
  speechScore(topics) {
    const score = new Float32Array(this.frames.length);
    const total = topics.reduce((s, t) => s + t.weight, 0) || 1;
    for (let n = 0; n < score.length; n++) {
      let top = 0;
      let sum = 0;
      for (const { col, weight } of topics) {
        const s = col[n] * weight;
        sum += s;
        if (s > top) top = s;
      }
      score[n] = 0.7 * top + 0.3 * (sum / total);
    }
    return score;
  }

  /** คำนี้พูดบ่อยแค่ไหนทั้งคลิป: พูดครั้งสองครั้ง = 1 · คำที่พูดแทบทุกประโยคบอกอะไรได้น้อย */
  rarity(lines) {
    const said = new Map();
    for (const { text } of lines) for (const { word } of readQuery(text).concepts) said.set(word, (said.get(word) ?? 0) + 1);
    const most = Math.log(1 + Math.max(lines.length, 12));
    return (word) => Math.min(1, 0.35 + Math.log(1 + Math.max(lines.length, 12) / (said.get(word) ?? 1)) / most);
  }

  /**
   * ประโยคไหนควรมีภาพแทรก: พูดถึงสิ่งที่เห็นเป็นภาพได้ และในคลังมีภาพที่ตรงจริง
   * เลือกจากที่เด่นที่สุดก่อน ห่างกันอย่างน้อย gap วินาที
   * fill = คลิปที่แทรกภาพถี่ (Shorts): ช่วงที่ยังเห็นแต่คนพูดก็เติมภาพให้ ด้วยเรื่องที่เพิ่งพูดถึง หรือเรื่องหลักของคลิป (theme)
   * → ประโยคที่เลือก · about = ข้อความที่ใช้หาภาพแทน เมื่อประโยคนั้นไม่มีคำที่เห็นเป็นภาพ
   */
  chooseLines(lines, { gap = 15, keep = () => true, least = 0.36, fill = false, theme = '' } = {}) {
    const rare = this.rarity(lines);
    const best = new Map();
    const bestOf = (text) => {
      if (!best.has(text)) {
        const topics = this.topics(text, { rare });
        let top = 0;
        if (topics[0]?.weight >= 0.3) {
          const score = this.speechScore(topics);
          for (let n = 0; n < score.length; n++) if (score[n] > top && !this.frames[n].clip.talk && keep(this.frames[n].clip, this.frames[n])) top = score[n];
        }
        best.set(text, top);
      }
      return best.get(text);
    };
    const strong = lines.filter((l) => bestOf(l.text) >= least);
    const chosen = [];
    const free = (line) => !line.covered && chosen.every((c) => Math.abs(c.start - line.start) >= gap);
    for (const line of [...strong].sort((a, b) => bestOf(b.text) - bestOf(a.text))) if (free(line)) chosen.push(line);
    if (fill) {
      const near = (line, from, to) => strong.filter((l) => l.start - line.start >= from && l.start - line.start <= to);
      const main = bestOf(theme) >= least ? theme : [...strong].sort((a, b) => bestOf(b.text) - bestOf(a.text))[0]?.text;
      const there = lines.filter((l) => l.covered);
      for (const line of lines) {
        if (!free(line) || there.some((l) => Math.abs(l.start - line.start) < gap)) continue;
        const about = near(line, -CARRY, 0).at(-1)?.text ?? main ?? near(line, 0, CARRY)[0]?.text;
        if (about) chosen.push({ ...line, about });
      }
    }
    return chosen.sort((a, b) => a.start - b.start);
  }

  /**
   * เสนอช็อตให้แต่ละประโยค [{ text, about, shows }] → [{ shots: [{ frame, score, word, at }] }]
   * among = ทุกประโยคในคลิป ใช้ดูว่าคำไหนพูดบ่อย · theme = เรื่องหลักของคลิป: ภาพที่เข้ากับทั้งประโยคและเรื่องหลักขึ้นก่อน
   * คลิปที่เสนอให้ประโยคก่อนหน้าแล้วถูกเลื่อนไปท้ายแถว จะได้ไม่เห็นภาพเดิมทั้งหน้า และไม่วางคลิปเดิมซ้ำสองจุด
   */
  forLines(lines, { perLine = 4, keep, among = lines, theme = '', vertical } = {}) {
    const bonus = this.bonusFor(vertical);
    const rare = this.rarity(among);
    const mainTopics = this.topics(theme);
    const main = this.speechScore(mainTopics);
    const offered = new Map();
    return lines.map(({ text, about, shows }) => {
      const topics = this.topics(about ?? text, { rare, shows }).filter((t) => t.weight > 0.2);
      if (about) topics.push(...mainTopics.map((t) => ({ ...t, weight: 0.85 * t.weight }))); // ภาพของเรื่องที่เพิ่งพูดหมดแล้ว ใช้ภาพของเรื่องหลัก
      if (!topics.length) return { shots: [] };
      const score = this.speechScore(topics);
      for (let n = 0; n < score.length; n++) {
        if (score[n] < 0.12) continue;
        const f = this.frames[n];
        score[n] += bonus[n] + 0.25 * main[n] - talking(f) - 0.1 * (offered.get(f.clip.key) ?? 0);
      }
      const shots = this.pick(score, { limit: perLine, keep, perClip: 1, spread: 0.05, floor: 0.22, share: 0.55 }).map((s) => {
        const n = s.frame.n;
        const why = topics.reduce((a, b) => (b.col[n] * b.weight > a.col[n] * a.weight ? b : a));
        return { ...s, word: why.word, phrase: why.phrase, at: why.at };
      });
      for (const [i, s] of shots.entries()) offered.set(s.frame.clip.key, (offered.get(s.frame.clip.key) ?? 0) + (i ? 1 : 3));
      if (!about) return { shots, topic: null };
      return { shots: shots.map((s) => ({ ...s, word: null, at: -1 })), topic: shots[0]?.word ?? null };
    });
  }

  /**
   * หาช็อตแทน: เรื่องเดียวกับช็อตเดิม + ตรงกับคำที่พูดอยู่ตรงนั้น แต่ไม่ใช่ภาพเดิม
   * was = คลิปของช็อตเดิม { key, frames } (จะอยู่ในคลังหรือไม่ก็ได้) · t = วินาทีที่ใช้
   */
  instead({ old: was, t, text = '', shows, limit = 6, keep, vertical }) {
    const bonus = this.bonusFor(vertical);
    const old = was?.frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    const topics = this.topics(text, { shows }).filter((x) => x.weight > 0.2);
    if (!old && !topics.length) return [];
    const speech = this.speechScore(topics);
    // เรื่องที่เห็นในช็อตเดิม: เลือกเรื่องเด่นไม่กี่เรื่องที่ไม่ใช่ของที่มีทุกคลิป
    const subject = old
      ? CONCEPTS.map((concept) => ({ col: this.column(concept), v: conceptScore(old, concept) }))
          .map(({ col, v }) => ({ col, v: v * col.weight }))
          .filter((x) => x.v > 0.12)
          .sort((a, b) => b.v - a.v)
          .slice(0, 6)
      : [];
    const total = subject.reduce((s, x) => s + x.v, 0) || 1;
    const score = new Float32Array(this.frames.length);
    for (let n = 0; n < score.length; n++) {
      const f = this.frames[n];
      const alike = old?.print && f.print ? similarity(old.print, f.print) : 0;
      if (f.clip.key === was?.key && (Math.abs(f.t - old.t) < 4 || alike > 0.8)) continue; // ภาพเดิม
      let same = 0;
      for (const { col, v } of subject) same += Math.min(1, col[n] * 1.2) * v;
      const about = same / total;
      const parts = [
        [old ? 1 : 0, 0.65 * about + 0.35 * Math.max(0, Math.min(1, alike / 0.75))],
        [topics.length ? 0.6 : 0, speech[n]],
      ];
      const weight = parts.reduce((s, [w]) => s + w, 0);
      score[n] = parts.reduce((s, [w, v]) => s + w * v, 0) / weight + bonus[n] - (old?.face > FACE_CLOSE ? 0 : talking(f));
    }
    return this.pick(score, { limit, keep, perClip: 1, spread: 0.05, floor: 0.15, share: 0.5 });
  }
}

/** ช่วงที่ควรหยิบมาใช้ เมื่ออยากได้ยาว length วินาที: ให้ภาพที่เจออยู่ในช่วงต้น และเลี่ยงหัวท้ายคลิปที่มือยังขยับกล้อง */
export function rangeFor(frame, length) {
  const { duration } = frame.clip;
  const want = Math.min(length, duration);
  const room = duration - want;
  const edge = Math.min(0.6, room / 2);
  const start = clampStart(Math.min(Math.max(frame.t - want * 0.35, edge), room - edge), want, duration);
  return { start: Math.round(start * 100) / 100, length: Math.round(want * 100) / 100 };
}
