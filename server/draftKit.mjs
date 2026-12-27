// ============================================================
// ของที่การร่างคลิปสั้น (draft.mjs) และคลิปยาว (draftLong.mjs) ใช้ร่วมกัน:
// ตรวจแผนที่แชตเขียน หาไฟล์และเพลง ตัดตรงจังหวะ ผสมเสียง ย่อข้อความให้พอดีจอ และประกอบเป็นไทม์ไลน์
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inParallel } from './parallel.mjs';

export const FPS = 30;
const EFFECTS = {
  posX: 0, posY: 0, scale: 100, rotation: 0, opacity: 100, speed: 1, brightness: 100, contrast: 100,
  saturation: 100, hue: 0, volume: 100, fadeIn: 0, fadeOut: 0, muted: false,
};
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const r1 = (n) => Math.round(n * 10) / 10;
export const r3 = (n) => Math.round(n * 1000) / 1000;
export const onFrame = (t) => r3(Math.round(t * FPS) / FPS);
export const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
/** ชื่องานจากที่อยู่ของไฟล์โปรเจกต์ */
export const nameOf = (file) => path.basename(file).replace(/(\.cutpro)?\.json$/i, '');

// ---------- แผนที่แชตส่งมา ----------

export const isText = (v) => typeof v === 'string';
export const isTexts = (most) => (v) => Array.isArray(v) && v.length <= most && v.every(isText);
export const isYesNo = (v) => typeof v === 'boolean';
export const isFrom = (min, max) => (v) => typeof v === 'number' && v >= min && v <= max;
export const isList = (v) => Array.isArray(v) && v.length > 0;
/** ช่องที่ใส่ได้ → [ค่าแบบไหนถูก, อธิบาย] */
export const FIELDS = {
  save: [isText, 'ที่อยู่ของไฟล์ที่จะสร้าง'],
  song: [(v) => isText(v) || v === false, 'ชื่อเพลง ชื่อโฟลเดอร์แนวเพลง หรือ false'],
  songAt: [isFrom(0, 3600), 'วินาทีในเพลง'],
  shots: [isList, 'รายการช็อต'],
  // ของหนึ่งช็อต
  file: [isText, 'ชื่อไฟล์ในคลังช็อต หรือที่อยู่เต็ม'],
  at: [isFrom(0, 1e6), 'วินาทีเริ่มในไฟล์'],
  speed: [isFrom(0.25, 4), '0.25 ถึง 4'],
  text: [isText, 'ข้อความ'],
  small: [isText, 'ข้อความ'],
  strong: [isYesNo, 'true หรือ false'],
  x: [isFrom(0, 100), '0 (ซ้ายสุด) ถึง 100 (ขวาสุด)'],
  y: [isFrom(0, 100), '0 (บนสุด) ถึง 100 (ล่างสุด)'],
  zoom: [isFrom(100, 250), '100 ถึง 250'],
};
/** เลือกจาก FIELDS ตามชื่อ */
export const fields = (names, more = {}) => ({ ...Object.fromEntries(names.split(' ').map((n) => [n, FIELDS[n]])), ...more });

/** ที่เขียนผิดทั้งหมดในครั้งเดียว จะได้แก้รอบเดียวจบ */
export function mistakes(given, allowed, required, where) {
  const out = [];
  for (const [key, value] of Object.entries(given ?? {})) {
    if (!allowed[key]) out.push(`${where}ไม่มีช่องชื่อ "${key}" (ที่มี: ${Object.keys(allowed).join(', ')})`);
    else if (value !== null && !allowed[key][0](value)) out.push(`${where}${key} ต้องเป็น${allowed[key][1]}`);
  }
  for (const key of required) if (given?.[key] === undefined || given[key] === null) out.push(`${where}ขาด ${key}`);
  return out;
}
/** ช่องที่เป็น null = ไม่ได้ใส่ */
export const filled = (given) => Object.fromEntries(Object.entries(given).filter(([, v]) => v !== null));

// ---------- จังหวะ ----------

const SHORTEST = 0.7;
/** จุดตัดถัดจาก from: ยาวตามที่ขอ (จบราว wanted) แล้วขยับไปตรงจังหวะเพลงที่ใกล้ที่สุด · ตรงเฟรมเสมอ */
export function nextCut(from, seconds, beats, wanted = from + seconds) {
  const near = beats.filter((b) => b - from >= Math.max(SHORTEST, seconds * 0.55)).reduce((x, y) => (x === null || Math.abs(y - wanted) < Math.abs(x - wanted) ? y : x), null);
  return onFrame(near !== null && Math.abs(near - wanted) <= 0.6 ? near : Math.max(wanted, from + SHORTEST));
}

// ---------- ข้อความ ----------

export const [WHITE, YELLOW, MINT] = ['#ffffff', '#ffd833', '#3df0d0'];
export const INK = {
  bgEnabled: false, bgColor: '#000000', fontFamily: 'Chakra Petch', fontWeight: 'bold', strokeEnabled: true, strokeColor: '#000000',
  shadowEnabled: true, shadowColor: '#000000', shadowBlur: 2, shadowOffsetX: 0, shadowOffsetY: 7, shadowOpacity: 100,
};
export const LINE = 1.25;
export const lineCount = (s) => s.split('\n').length;
/** จำนวนตัวที่ต้องอ่าน (ไม่นับสระบนล่างและวรรณยุกต์) */
export const letters = (s) => (s ?? '').replace(/[\p{M}\s\p{Extended_Pictographic}]/gu, '').length;
/** วินาทีที่ใช้พากย์ประโยคนี้ (วัดจากเสียงพูดของช่อง) */
export const sayTime = (text) => text.replace(/\s+/g, '').length / 12.5 + 0.5;
export const tooWide = (t) => `ข้อความ "${oneLine(t.content)}" ยาวเกินจอ ย่อสุดแล้วยังไม่พอดี ตัดให้สั้นลงหรือใส่ \\n แบ่งบรรทัด`;

// ---------- เสียง ----------

export const FAINT = -29; // เบากว่านี้แล้วแทบไม่ได้ยิน (LUFS)
export const volumeFor = (measured, wanted, max) => Math.round(clamp(100 * 10 ** ((wanted - measured) / 20), 5, max));
export const levelAt = (measured, volume) => measured + 20 * Math.log10(volume / 100);
/** เพลงที่เปิดอยู่ volume (ดัง level) ต้องเบาเหลือเท่าไร เสียงจริงที่ดัง natural จึงดังกว่าอยู่ clear dB · range = ลดได้มากสุดและน้อยสุดกี่เท่า */
export const quieter = (volume, level, natural, { clear, range }) => Math.round(volume * clamp(10 ** ((natural - clear - level) / 20), ...range));

/** ความดังของเพลงตามเวลา นับจากต้นคลิปเพลงที่ยาว total วิ · quiet = [[เริ่ม, จบ, ความดังช่วงนั้น]] เรียงตามเวลา */
export function duck(volume, quiet, total) {
  const points = [];
  for (const [a, b, low] of quiet) {
    if (a <= 0.05) points.push([0, low]);
    else points.push([a - 0.2, volume], [a + 0.05, low]);
    if (b >= total - 0.05) points.push([total, low]);
    else points.push([b - 0.15, low], [b + 0.2, volume]);
  }
  return points.map(([time, value]) => ({ time: r3(time), value }));
}

// ---------- ไทม์ไลน์ ----------

export function newTimeline() {
  const clips = [];
  const assets = {};
  const add = (trackId, type, start, end, asset, given, effects) => {
    if (asset) assets[asset.id] = asset;
    const source = asset ? { assetId: asset.id, name: asset.name, sourceDuration: asset.duration } : { assetId: '', sourceDuration: 60 };
    clips.push({ id: `c${clips.length + 1}`, trackId, type, startTime: r3(start), duration: r3(end - start), sourceStart: 0, enabled: true, ...source, ...given, effects: { ...EFFECTS, ...effects } });
  };
  return {
    add,
    /** t = { content, start, end, trackId, size, stroke, color, posX, posY, rotation, ink } · fade = วินาทีที่ค่อย ๆ ขึ้นและหาย */
    addText(t, fade) {
      const { size, stroke, color, posX = 0, posY, rotation = 0 } = t;
      const slow = { type: 'dissolve', duration: fade };
      const textStyle = { ...INK, ...t.ink, content: t.content, fontSize: size, strokeWidth: stroke, color };
      add(t.trackId, 'text', t.start, t.end - 1 / FPS, null, { name: oneLine(t.content).slice(0, 24), textStyle, transitionIn: t.start ? slow : undefined, transitionOut: slow }, { posX: Math.round(posX), posY: Math.round(posY), rotation });
    },
    project(file, { width, height }, [pictures, sounds], markers = []) {
      const track = (type, n) => ({ id: `${type[0]}${n}`, name: `${type[0].toUpperCase()}${n}`, type, order: n - 1, muted: false, solo: false, locked: false });
      const tracks = [...Array.from({ length: pictures }, (_, i) => track('video', pictures - i)), ...Array.from({ length: sounds }, (_, i) => track('audio', i + 1))];
      return { version: 1, sequence: { name: nameOf(file), width, height, fps: FPS }, tracks, clips, assets, markers, inPoint: null, outPoint: null };
    },
  };
}

/** importMedia, shots, shorts, music = ของแอปตัวที่เปิดอยู่ · titles = ตัววัดข้อความ (titles.mjs) */
export function createKit({ importMedia, shots, shorts, music, titles }) {
  async function locate(name) {
    if (name.startsWith('/')) {
      if (!fs.existsSync(name)) throw new Error(`ไม่พบไฟล์ ${name}`);
      return name;
    }
    const found = await shots.locate(name);
    if (found.length === 1) return found[0];
    throw new Error(found.length ? `มีไฟล์ชื่อ ${name} หลายที่ ใส่ที่อยู่เต็ม: ${found.join(' · ')}` : `ไม่พบ ${name} ในคลังช็อต ดูชื่อจาก cutpro trip หรือใส่ที่อยู่เต็ม`);
  }

  return {
    /** หาไฟล์ของทุกช็อต ใส่ข้อมูลไฟล์ให้ที่ช่อง asset · ที่หาไม่พบบอกครบทุกช็อต */
    async findFiles(asked) {
      const wrong = [];
      const paths = await Promise.all(asked.map((s) => locate(s.file).catch((err) => void wrong.push(`${s.where}: ${err.message}`))));
      if (wrong.length) throw new Error(wrong.join('\n'));
      const files = [...new Set(paths)];
      const media = await inParallel(files, 4, (p) => importMedia(p, { transcribe: false }));
      asked.forEach((s, i) => (s.asset = media[files.indexOf(paths[i])]));
    },

    /**
     * เพลงที่ขอ: ชื่อเพลง หรือชื่อโฟลเดอร์แนวเพลง → { named: เพลงที่ระบุชื่อ, others(): เพลงในโฟลเดอร์เดียวกันที่ใช้ได้ }
     * ใช้ได้ = รู้ที่มา และงานล่าสุดแนวจอเดียวกัน (vertical) ยังไม่ได้ใช้
     */
    async songsFor(wanted, file, vertical) {
      const plain = (s) => s.normalize('NFC').toLowerCase().replace(/\.[^.]+$/, '');
      const library = await shorts.library();
      const text = plain(wanted);
      const same = library.filter((s) => plain(s.name) === text);
      const close = same.length ? same : library.filter((s) => plain(s.name).includes(text));
      const named = close.length === 1 ? close[0] : null;
      const folder = library.filter((s) => (named ? s.folder === named.folder && s !== named : s.folder.toLowerCase().includes(text)));
      if (!named && !folder.length) {
        if (close.length) throw new Error(`มีหลายเพลงที่ชื่อคล้าย "${wanted}": ${close.map((s) => s.name).join(', ')}`);
        throw new Error(`ไม่พบเพลงหรือโฟลเดอร์ชื่อ "${wanted}" โฟลเดอร์ที่มี: ${[...new Set(library.map((s) => s.folder))].join(', ')}`);
      }
      return {
        named: named?.path ?? null,
        async others() {
          const jobs = await music.recentJobs(file, vertical);
          const good = await inParallel(folder, 4, async (s) => !music.usedIn(jobs, s.path).length && (await music.originOf(s.path)).known);
          const usable = folder.filter((_, i) => good[i]).map((s) => s.path);
          // แต่ละงานเริ่มหยิบคนละที่ในโฟลเดอร์ ร่างหลายแบบจะได้คนละเพลง · ร่างงานเดิมซ้ำได้เพลงเดิม
          const job = crypto.createHash('md5').update(nameOf(file).replace(/_v\d+$/i, '')).digest('hex');
          const from = parseInt(job.slice(0, 6), 16) % Math.max(1, usable.length);
          return [...usable.slice(from), ...usable.slice(0, from)];
        },
      };
    },

    /** ย่อข้อความที่กว้างเกินช่องของมัน (fit) จนพอดี แต่ไม่เล็กกว่า least · จดความกว้างจริงไว้ที่ width และ wrapped = ยังต้องตัดบรรทัด */
    async shrink(texts, { width, height }) {
      const clips = () => texts.map((t) => ({ textStyle: { ...INK, ...t.ink, content: t.content, fontSize: t.size, strokeWidth: t.stroke } }));
      for (let round = 0; round < 10 && texts.length; round++) {
        const sizes = await titles.measure(clips(), { width, height });
        let done = true;
        texts.forEach((t, i) => {
          t.width = sizes[i].right - sizes[i].left;
          t.wrapped = sizes[i].wrapped;
          if ((t.width <= t.fit && !t.wrapped) || t.size <= t.least) return;
          t.size = Math.max(t.least, Math.floor(t.size * Math.min(0.97, t.wrapped ? 0.88 : t.fit / t.width)));
          done = false;
        });
        if (done) break;
      }
      return texts.filter((t) => t.wrapped || t.width > t.fit * 1.03);
    },
  };
}
