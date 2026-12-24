// ============================================================
// ร่างคลิปสั้น 9:16 จากเรื่องที่แชตเขียน: ใช้ช็อตไหน เริ่มวินาทีที่เท่าไร ขึ้นข้อความอะไร
// แชตเลือกเรื่องและช็อต ที่นี่ทำส่วนที่คำนวณได้: ภาพเต็มจอ ตัดตรงจังหวะเพลง ปรับสี วางข้อความ ผสมเสียง
// ขนาด สี และตำแหน่งมาจากคลิปสั้นของช่องที่ผ่านแล้ว · ไม่เขียนไฟล์เอง (คำสั่ง ./cutpro draft เป็นคนบันทึก)
// ============================================================
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { beatsOf } from './beats.mjs';
import { HDR_TO_SDR_FILTERS } from './colorMatrix.mjs';
import { measureLufs } from './loudness.mjs';
import { inParallel } from './parallel.mjs';
import { measureTitles, titleStyle } from './titleStyle.mjs';

const execFileAsync = promisify(execFile);
const W = 1080;
const H = 1920;
const FPS = 30;
const EFFECTS = {
  posX: 0, posY: 0, scale: 100, rotation: 0, opacity: 100, speed: 1, brightness: 100, contrast: 100,
  saturation: 100, hue: 0, volume: 100, fadeIn: 0, fadeOut: 0, muted: false,
};
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;
const onFrame = (t) => r3(Math.round(t * FPS) / FPS);

// ---------- แผนที่แชตส่งมา ----------

const isText = (v) => typeof v === 'string';
const isTexts = (most) => (v) => Array.isArray(v) && v.length <= most && v.every(isText);
const isYesNo = (v) => typeof v === 'boolean';
const isFrom = (min, max) => (v) => typeof v === 'number' && v >= min && v <= max;
/** ช่องที่ใส่ได้ → [ค่าแบบไหนถูก, อธิบาย] */
const PLAN = {
  save: [isText, 'ที่อยู่ของไฟล์ที่จะสร้าง'],
  title: [isTexts(3), 'รายการข้อความไม่เกิน 3 บรรทัด ["คำนำ", "คำใหญ่", "📍 สถานที่"]'],
  heading: [isTexts(2), 'รายการข้อความไม่เกิน 2 บรรทัด ["บรรทัดแรก", "บรรทัดที่สอง"]'],
  song: [(v) => isText(v) || v === false, 'ชื่อเพลง ชื่อโฟลเดอร์แนวเพลง หรือ false'],
  songAt: [isFrom(0, 3600), 'วินาทีในเพลง'],
  subscribe: [isYesNo, 'true หรือ false'],
  shots: [(v) => Array.isArray(v) && v.length > 0, 'รายการช็อต'],
};
const SHOT = {
  file: [isText, 'ชื่อไฟล์ในคลังช็อต หรือที่อยู่เต็ม'],
  at: [isFrom(0, 1e6), 'วินาทีเริ่มในไฟล์'],
  seconds: [isFrom(0.5, 30), '0.5 ถึง 30'],
  speed: [isFrom(0.25, 4), '0.25 ถึง 4'],
  text: [isText, 'ข้อความ'],
  small: [isText, 'ข้อความ'],
  strong: [isYesNo, 'true หรือ false'],
  sound: [(v) => v === 'loud' || v === 'soft', '"loud" หรือ "soft"'],
  x: [isFrom(0, 100), '0 (ซ้ายสุด) ถึง 100 (ขวาสุด)'],
  y: [isFrom(0, 100), '0 (บนสุด) ถึง 100 (ล่างสุด)'],
  zoom: [isFrom(100, 250), '100 ถึง 250'],
};

/** ที่เขียนผิดทั้งหมดในครั้งเดียว จะได้แก้รอบเดียวจบ */
function mistakes(given, fields, required, where) {
  const out = [];
  for (const [key, value] of Object.entries(given ?? {})) {
    if (!fields[key]) out.push(`${where}ไม่มีช่องชื่อ "${key}" (ที่มี: ${Object.keys(fields).join(', ')})`);
    else if (value !== null && !fields[key][0](value)) out.push(`${where}${key} ต้องเป็น${fields[key][1]}`);
  }
  for (const key of required) if (given?.[key] === undefined || given[key] === null) out.push(`${where}ขาด ${key}`);
  return out;
}

// ---------- ภาพ ----------

/** ขนาดและตำแหน่งที่ภาพเต็มจอพอดี · x, y = ส่วนไหนของภาพมาอยู่กลางจอ · view = ส่วนของภาพที่เห็น (สัดส่วน) */
export function cover({ width, height }, { x, y, zoom }) {
  const fit = Math.min(W / width, H / height);
  const scale = Math.ceil((Math.max(W / width, H / height) / fit) * (zoom ?? 100) - 1e-6);
  const k = (fit * scale) / 100;
  const side = (size, frame, at) => {
    const shift = Math.trunc(((size * k - frame) / 2) * (1 - at / 50)) + 0;
    return { shift, seen: frame / (size * k), from: ((size * k - frame) / 2 - shift) / (size * k) };
  };
  const [across, down] = [side(width, W, x ?? 50), side(height, H, y ?? 50)];
  return { scale, posX: across.shift, posY: down.shift, enlarged: k, view: { w: across.seen, h: down.seen, x: across.from, y: down.from } };
}

const SEE = 96; // ย่อภาพเหลือ 96×96 พอสำหรับวัดสีและการขยับของกล้อง
const PER_SECOND = 10;

/** ภาพจริงของช่วงที่จะใช้ (RGB) เฉพาะส่วนที่เห็นบนจอ */
async function watch(asset, from, seconds, { w, h, x, y }) {
  const part = `crop=iw*${r3(w)}:ih*${r3(h)}:iw*${r3(x)}:ih*${r3(y)}`;
  const time = asset.mediaType === 'image' ? [] : ['-hwaccel', 'videotoolbox', '-ss', String(from), '-t', String(seconds)];
  const filters = [...(time.length ? [`fps=${PER_SECOND}`] : []), part, ...(asset.isHdr ? HDR_TO_SDR_FILTERS : []), `scale=${SEE}:${SEE}:flags=area`, 'format=rgb24'];
  const { stdout } = await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', ...time, '-i', asset.path, '-map', '0:v:0', '-vf', filters.join(','), '-f', 'rawvideo', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 28 });
  const size = SEE * SEE * 3;
  return Array.from({ length: Math.floor(stdout.length / size) }, (_, i) => stdout.subarray(i * size, (i + 1) * size));
}

const luma = (f, i) => 0.2126 * f[i] + 0.7152 * f[i + 1] + 0.0722 * f[i + 2];

/**
 * ปรับสีให้ได้โทนสดของช่อง: ดึงส่วนมืดของภาพที่ถ่ายมาแบบแบน ๆ ลงให้ดำพอดี แล้วเพิ่มสี
 * ภาพที่ถ่ายมาสดอยู่แล้วแทบไม่ถูกแตะ · ภาพกลางคืนไม่ดึงจนมืดหาย · เป็นค่าธรรมดาในแผง Effects ปรับต่อเองได้
 */
export function lookFor({ dark, middle, bright }) {
  const half = 127.5;
  const contrast = clamp(Math.min((half + 4) / (half - dark), (half - Math.min(90, middle * 0.75)) / Math.max(1, half - middle)), 1, 1.33);
  const flat = (contrast - 1) / 0.33;
  const after = (v, gain) => (v * gain - half) * contrast + half;
  // กลางภาพให้อยู่ในช่วงที่ดูสบายตา (ภาพกลางคืนปล่อยให้มืดตามจริง) ส่วนสว่างไม่ให้ขาวหาย
  const wanted = clamp(after(middle, 1.02), 92 * clamp((middle - 35) / 25, 0, 1), 135);
  const gain = (half + (wanted - half) / contrast) / Math.max(1, middle);
  const highest = (half + (246 - half) / contrast) / Math.max(1, bright);
  const brightness = clamp(Math.min(gain, Math.max(0.94, highest)), 0.92, 1.18);
  return { brightness: Math.round(brightness * 100), contrast: Math.round(contrast * 100), saturation: Math.round(104 + 14 * flat) };
}

function levels(frames) {
  const count = new Uint32Array(256);
  for (const f of frames) for (let i = 0; i < f.length; i += 3) count[Math.round(luma(f, i))]++;
  const total = count.reduce((a, b) => a + b, 0);
  const at = (share) => {
    let sum = 0;
    return count.findIndex((n) => (sum += n) >= share * total);
  };
  return { dark: at(0.01), middle: at(0.5), bright: at(0.95) };
}

/** ภาพเลื่อนไปกี่ช่องระหว่างสองภาพที่ติดกัน: ลองเลื่อนหยาบ ๆ ก่อน แล้วค่อยละเอียด */
function moved(a, b) {
  const cost = (dx, dy) => {
    let [sum, n] = [0, 0];
    for (let y = Math.max(0, -dy); y < SEE - Math.max(0, dy); y += 2) {
      for (let x = Math.max(0, -dx); x < SEE - Math.max(0, dx); x += 2, n++) sum += Math.abs(a[y * SEE + x] - b[(y + dy) * SEE + x + dx]);
    }
    return sum / n;
  };
  let best = [0, 0, cost(0, 0)];
  for (const [step, reach] of [[4, 3], [2, 1], [1, 1]]) {
    const [cx, cy] = best;
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const c = cost(cx + i * step, cy + j * step);
        if (c < best[2]) best = [cx + i * step, cy + j * step, c];
      }
    }
  }
  return Math.hypot(best[0], best[1]);
}

const FAST = 80; // กล้องกวาดเร็วกว่านี้ (% ของจอต่อวินาที) ดูไม่ทัน
/** ช่วงที่กล้องกวาดเร็ว [เริ่ม, จบ] เป็นวินาทีนับจากภาพแรก · แชตเห็นแต่ภาพนิ่ง จึงต้องวัดให้ */
export function fastMoves(frames) {
  const grey = frames.map((f) => Float32Array.from({ length: SEE * SEE }, (_, i) => luma(f, i * 3)));
  const speed = grey.slice(1).map((b, i) => (moved(grey[i], b) / SEE) * 100 * PER_SECOND);
  const out = [];
  for (let i = 0; i + 2 < speed.length; i++) {
    if ((speed[i] + speed[i + 1] + speed[i + 2]) / 3 < FAST) continue;
    const [from, to] = [i / PER_SECOND, (i + 3) / PER_SECOND];
    if (out.length && from <= out.at(-1)[1]) out.at(-1)[1] = to;
    else out.push([from, to]);
  }
  return out;
}

// ---------- จังหวะ ----------

const SHORTEST = 0.7;
/** เวลาตัดของทุกช็อต: ยาวตามที่ขอ แล้วขยับไปตรงจังหวะเพลงที่ใกล้ที่สุด → [0, …, จบคลิป] ตรงเฟรม */
export function cutTimes(lengths, beats) {
  const cuts = [0];
  let wanted = 0;
  for (const seconds of lengths) {
    wanted += seconds;
    const from = cuts.at(-1);
    const near = beats.filter((b) => b - from >= Math.max(SHORTEST, seconds * 0.55)).reduce((x, y) => (x === null || Math.abs(y - wanted) < Math.abs(x - wanted) ? y : x), null);
    const use = near !== null && Math.abs(near - wanted) <= 0.6 ? near : Math.max(wanted, from + SHORTEST);
    cuts.push(onFrame(use));
  }
  return cuts;
}

// ---------- ข้อความ ----------

const [WHITE, YELLOW, MINT] = ['#ffffff', '#ffd833', '#3df0d0'];
const INK = {
  bgEnabled: false, bgColor: '#000000', fontFamily: 'Chakra Petch', fontWeight: 'bold', strokeEnabled: true, strokeColor: '#000000',
  shadowEnabled: true, shadowColor: '#000000', shadowBlur: 2, shadowOffsetX: 0, shadowOffsetY: 7, shadowOpacity: 100,
};
const LINE = 1.25;
/** fit = กว้างได้ถึงเท่านี้ (px) ยาวกว่าย่อตัวอักษรลง แต่ไม่ต่ำกว่า least */
const LOOKS = {
  main: { size: 100, stroke: 9, posY: 545, fit: 750, least: 76, color: WHITE },
  small: { size: 62, stroke: 7, posY: 420, fit: 750, least: 46, color: MINT },
  heading1: { size: 76, stroke: 8, posY: -762, fit: 860, least: 56, color: WHITE },
  heading2: { size: 62, stroke: 8, posY: -672, fit: 860, least: 46, color: YELLOW },
  // บนช็อตเปิด: คำนำเอียง คำใหญ่ แล้วสถานที่
  titleTop: { size: 112, stroke: 10, posY: -714, fit: 640, least: 70, color: MINT, rotation: -7 },
  titleBig: { size: 148, stroke: 13, posY: -522, fit: 850, least: 100, color: WHITE },
  titlePlace: { size: 84, stroke: 9, posY: -354, fit: 830, least: 56, color: YELLOW },
};
const TITLE_CENTER = -30; // เยื้องซ้ายเล็กน้อย ด้านขวามีปุ่มของแพลตฟอร์ม
const lineCount = (s) => s.split('\n').length;
/** จำนวนตัวที่ต้องอ่าน (ไม่นับสระบนล่างและวรรณยุกต์) */
const letters = (s) => (s ?? '').replace(/[\p{M}\s\p{Extended_Pictographic}]/gu, '').length;
const READ = 15; // อ่านทันราว ๆ นี้ตัวต่อวินาที

/** แยกข้อความเปิดเป็น คำนำ · คำใหญ่ · สถานที่ (บรรทัดเดียว = คำใหญ่เสมอ) */
function titleParts(lines) {
  const rest = lines.map((l) => l.trim()).filter(Boolean);
  const place = rest.length > 2 || (rest.length > 1 && /^📍/u.test(rest.at(-1))) ? rest.pop() : undefined;
  const big = rest.pop();
  return { titleTop: rest.pop(), titleBig: big, titlePlace: place };
}

// ---------- เสียง ----------

const LEVEL = { song: -16, loud: -15, soft: -27 }; // LUFS
const UNDER = [0.12, 0.28]; // เพลงเบาลงเหลือเท่านี้ตอนเสียงจริงเด่น: เสียงจริงยิ่งเบา เพลงยิ่งต้องเบา
const CLEAR = 6; // เสียงจริงต้องดังกว่าเพลงเท่านี้ (dB) จึงฟังออก
const FAINT = -29; // เบากว่านี้แล้วแทบไม่ได้ยิน
const SUBSCRIBE = { seconds: 4, posY: 200, volume: 60 };
const BESIDE_BUTTON = { main: 578, small: 270 }; // ข้อความของช็อตที่ปุ่มติดตามขึ้น หลบไปใต้และเหนือปุ่ม
const volumeFor = (measured, wanted, max) => Math.round(clamp(100 * 10 ** ((wanted - measured) / 20), 5, max));
const levelAt = (measured, volume) => measured + 20 * Math.log10(volume / 100);

/** ความดังของเพลงตามเวลา: เบาลงตรงช่วงเสียงจริงเด่น · level = ความดังของเพลง · loud = [[เริ่ม, จบ, ความดังของเสียงจริง]] บนไทม์ไลน์ */
function duck(volume, level, loud, total) {
  const points = [];
  for (const [a, b, natural] of loud) {
    const low = Math.round(volume * clamp(10 ** ((natural - CLEAR - level) / 20), ...UNDER));
    if (a <= 0.05) points.push([0, low]);
    else points.push([a - 0.2, volume], [a + 0.05, low]);
    if (b >= total - 0.05) points.push([total, low]);
    else points.push([b - 0.15, low], [b + 0.2, volume]);
  }
  return points.map(([time, value]) => ({ time: r3(time), value }));
}

/**
 * importMedia, shots, shorts, music, transcripts = ของแอปตัวที่เปิดอยู่ · renderer = โปรแกรมวาดข้อความ
 */
export function createDraft({ importMedia, shots, shorts, music, transcripts, renderer }) {
  const measure = (clips) => measureTitles(renderer, clips.map((c) => titleStyle(c, { width: W, height: H })), W, H);

  async function locate(name) {
    if (name.startsWith('/')) {
      if (!fs.existsSync(name)) throw new Error(`ไม่พบไฟล์ ${name}`);
      return name;
    }
    const found = await shots.locate(name);
    if (found.length === 1) return found[0];
    throw new Error(found.length ? `มีไฟล์ชื่อ ${name} หลายที่ ใส่ที่อยู่เต็ม: ${found.join(' · ')}` : `ไม่พบ ${name} ในคลังช็อต ดูชื่อจาก cutpro trip หรือใส่ที่อยู่เต็ม`);
  }

  const given = new Map(); // งานที่กำลังร่าง → เพลงที่เลือกให้ · ร่างหลายแบบพร้อมกันยังไม่มีไฟล์ให้ดูว่าใช้เพลงไหนไปแล้ว

  /** เพลงที่ขอ: ชื่อเพลง หรือชื่อโฟลเดอร์แนวเพลง (หยิบเพลงที่รู้ที่มา ยาวพอ และงานล่าสุดยังไม่ได้ใช้) */
  async function chooseSong(wanted, file, seconds) {
    const plain = (s) => s.normalize('NFC').toLowerCase().replace(/\.[^.]+$/, '');
    const library = await shorts.library();
    const text = plain(wanted);
    const named = library.filter((s) => plain(s.name) === text);
    const close = named.length ? named : library.filter((s) => plain(s.name).includes(text));
    if (close.length === 1) return close[0].path;
    const folder = library.filter((s) => s.folder.toLowerCase().includes(text));
    if (!folder.length) {
      if (close.length) throw new Error(`มีหลายเพลงที่ชื่อคล้าย "${wanted}": ${close.map((s) => s.name).join(', ')}`);
      throw new Error(`ไม่พบเพลงหรือโฟลเดอร์ชื่อ "${wanted}" โฟลเดอร์ที่มี: ${[...new Set(library.map((s) => s.folder))].join(', ')}`);
    }
    const jobs = await music.recentJobs(file, true);
    const good = await inParallel(folder, 4, async (s) => !music.usedIn(jobs, s.path).length && (await music.originOf(s.path)).known);
    const usable = folder.filter((_, i) => good[i]);
    // แต่ละงานเริ่มหยิบคนละที่ในโฟลเดอร์ ร่างหลายแบบจะได้คนละเพลง · ร่างงานเดิมซ้ำได้เพลงเดิม
    const job = path.basename(file).replace(/(_v\d+)?(\.cutpro)?\.json$/i, '');
    const from = parseInt(crypto.createHash('md5').update(job).digest('hex').slice(0, 6), 16) % Math.max(1, usable.length);
    const order = [...usable.slice(from), ...usable.slice(0, from)].map((s) => s.path);
    const taken = (song) => [...given].some(([other, g]) => other !== job && g.song === song && Date.now() - g.at < 120_000);
    for (const song of order.filter((s) => !taken(s))) {
      given.set(job, { song, at: Date.now() });
      if ((await beatsOf(song)).duration >= seconds) return song;
    }
    throw new Error(`ในโฟลเดอร์ "${wanted}" ไม่มีเพลงที่ใช้ได้ (ต้องรู้ที่มา ยาวพอ และไม่ซ้ำกับ 3 งานล่าสุด) เลือกแนวอื่นหรือบอกชื่อเพลง`);
  }

  /** เริ่มเพลงตรงไหน: ท่อนที่ดนตรีเต็มแล้ว และเหลือยาวพอถึงจบคลิป */
  function songStart({ beats, clear, full, duration }, wanted, seconds) {
    const latest = Math.max(0, duration - seconds - 0.2);
    const at = wanted ?? Math.min(full, latest);
    if (!clear) return at;
    return beats.filter((b) => b <= Math.max(at, latest)).reduce((x, y) => (Math.abs(y - at) < Math.abs(x - at) ? y : x), beats[0] ?? at);
  }

  /** file = ที่อยู่ของไฟล์ที่จะบันทึก ใช้ดูว่าเพลงซ้ำกับงานข้างเคียงไหม → { project, shots, song, notes } */
  async function build(plan, file) {
    const wrong = [
      ...mistakes(plan, PLAN, ['shots'], ''),
      ...(Array.isArray(plan?.shots) ? plan.shots : []).flatMap((s, i) => mistakes(s, SHOT, ['file', 'seconds'], `ช็อต ${i + 1}: `)),
    ];
    if (wrong.length) throw new Error(wrong.join('\n'));
    const asked = plan.shots.map((s, i) => ({ n: i + 1, at: 0, speed: 1, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== null)) }));
    const notes = [];
    const note = (shot, text) => notes.push(`ช็อต ${shot.n}: ${text}`);

    // ---------- ไฟล์ ----------
    const paths = await Promise.all(asked.map((s) => locate(s.file).catch((err) => wrong.push(`ช็อต ${s.n}: ${err.message}`))));
    if (wrong.length) throw new Error(wrong.join('\n'));
    const files = [...new Set(paths)];
    const media = new Map((await inParallel(files, 4, (p) => importMedia(p, { transcribe: false }))).map((a, i) => [files[i], a]));

    // ---------- เพลงและจุดตัด ----------
    const requested = asked.reduce((n, s) => n + s.seconds, 0);
    const songFile = plan.song ? await chooseSong(plan.song, file, requested) : null;
    const [song, rhythm] = songFile ? await Promise.all([shorts.song({ path: songFile }), beatsOf(songFile)]) : [];
    const begins = song ? r3(songStart(rhythm, plan.songAt ?? undefined, requested)) : 0;
    const cuts = cutTimes(asked.map((s) => s.seconds), rhythm?.clear ? rhythm.beats.map((b) => b - begins) : []);
    const total = cuts.at(-1);
    if (song && rhythm.duration - begins < total - 0.1) notes.push(`เพลงเหลือ ${r1(rhythm.duration - begins)} วิ แต่คลิปยาว ${r1(total)} วิ ช่วงท้ายจะไม่มีเพลง`);

    const timeline = asked.map((s, i) => {
      const asset = media.get(paths[i]);
      const [start, end] = [cuts[i], cuts[i + 1]];
      const used = (end - start) * s.speed;
      let at = asset.mediaType === 'image' ? 0 : s.at;
      if (asset.mediaType === 'audio') wrong.push(`ช็อต ${s.n}: ${asset.name} เป็นไฟล์เสียง ไม่มีภาพ`);
      const over = asset.mediaType === 'video' ? at + used - (asset.duration - 0.05) : 0;
      if (over > at || over > 1) wrong.push(`ช็อต ${s.n}: ${asset.name} ยาว ${r1(asset.duration)} วิ เริ่มที่ ${s.at} แล้วเหลือไม่พอ ${r1(used)} วิ`);
      else if (over > 0) at -= over; // จุดตัดขยับตามจังหวะ เลยท้ายไฟล์ไปนิดเดียว: เริ่มเร็วขึ้นเท่านั้น
      return { ...s, asset, start, end, at: r3(at), used, frame: cover(asset, s) };
    });
    for (const s of timeline) if (s.frame.scale > 400) wrong.push(`ช็อต ${s.n}: ซูมได้ไม่เกิน ${Math.floor(((s.zoom ?? 100) * 400) / s.frame.scale)}`);
    if (wrong.length) throw new Error(wrong.join('\n'));

    // ---------- ดูภาพและฟังเสียงของแต่ละช็อต ----------
    await inParallel(timeline, 3, async (s) => {
      const frames = await watch(s.asset, s.at, s.used, s.frame.view);
      if (!frames.length) throw new Error(`ช็อต ${s.n}: อ่านภาพจาก ${s.asset.name} ไม่ได้`);
      s.color = lookFor(levels(frames));
      s.fast = fastMoves(frames);
      if (s.sound && !s.asset.hasAudio) s.silent = true;
      else if (s.sound) [s.lufs, s.said] = await Promise.all([measureLufs(s.asset.path, s.at, s.used), transcripts.listen(s.asset.path, s.at, s.at + s.used).catch(() => null)]);
    });
    for (const s of timeline) {
      const twin = timeline.find((o) => o.n < s.n && o.asset.id === s.asset.id && s.asset.mediaType === 'video' && Math.min(o.at + o.used, s.at + s.used) - Math.max(o.at, s.at) > 0.5);
      if (twin) note(s, `ใช้ช่วงเดียวกับช็อต ${twin.n}`);
      if (s.frame.enlarged > 1.4) note(s, `ภาพถูกขยาย ${r1(s.frame.enlarged)} เท่าของจริง จะดูไม่ค่อยคม`);
      if (s.fast.length) note(s, `กล้องกวาดเร็วช่วง ${s.fast.map(([a, b]) => `${r1(s.at + a * s.speed)}–${r1(s.at + b * s.speed)}`).join(', ')} วิของไฟล์ ดูไม่ทัน ลองเลื่อนจุดเริ่ม`);
      if (s.silent || (s.sound && s.lufs === null)) note(s, 'ขอเสียงจริงไว้ แต่ช่วงนี้ไม่มีเสียง');
      if (s.said?.length) note(s, `ในเสียงจริงมีคนพูดว่า "${s.said.map(([t]) => t).join(' ')}" ฟังก่อนว่าใช้ได้ไหม`);
    }

    // ---------- ข้อความ ----------
    const button = plan.subscribe === false || total <= SUBSCRIBE.seconds * 2 ? null : await shorts.subscribeButton();
    const buttonAt = button ? Math.max(0, onFrame(total - Math.min(SUBSCRIBE.seconds, button.video.duration))) : total;
    const texts = [];
    const write = (look, content, start, end, trackId, more = {}) => content?.trim() && texts.push({ look, content: content.trim(), start, end, trackId, ...LOOKS[look], ...more });
    const opening = titleParts(plan.title ?? []);
    const [first] = timeline;
    if (opening.titleBig && first.small) note(first, 'มีข้อความเปิด (title) อยู่แล้ว จึงไม่ใส่ small ให้');
    write('titleTop', opening.titleTop, 0, first.end, 'v7');
    write('titleBig', opening.titleBig, 0, first.end, 'v4');
    write('titlePlace', opening.titlePlace, 0, first.end, 'v5');
    const headed = opening.titleBig && timeline.length > 1 ? first.end : 0;
    write('heading1', plan.heading?.[0], headed, total, 'v4');
    write('heading2', plan.heading?.[1], headed, total, 'v7');
    for (const s of timeline) {
      const at = (look) => (s.end > buttonAt ? { posY: BESIDE_BUTTON[look] } : {});
      write('main', s.text, s.start, s.end, 'v3', { ...at('main'), ...(s.strong && { color: YELLOW }) });
      if (s !== first || !opening.titleBig) write('small', s.small, s.start, s.end, 'v5', at('small'));
      const speed = (letters(s.text) + letters(s.small)) / (s.end - s.start);
      if (speed > READ) note(s, `ข้อความยาวไปสำหรับ ${r1(s.end - s.start)} วิ อ่านไม่ทัน`);
    }
    for (const { text, shot } of await fitTexts(texts)) shot ? note(shot, text) : notes.push(text);

    // ---------- ประกอบเป็นไทม์ไลน์ ----------
    const clips = [];
    const assets = {};
    const add = (trackId, type, start, end, asset, fields, effects) => {
      if (asset) assets[asset.id] = asset;
      const source = asset ? { assetId: asset.id, name: asset.name, sourceDuration: asset.duration } : { assetId: '', sourceDuration: 60 };
      clips.push({ id: `c${clips.length + 1}`, trackId, type, startTime: r3(start), duration: r3(end - start), sourceStart: 0, enabled: true, ...source, ...fields, effects: { ...EFFECTS, ...effects } });
    };
    const loud = [];
    for (const s of timeline) {
      const heard = s.sound && s.lufs !== null && !s.silent;
      const linkId = heard ? `shot${s.n}` : undefined;
      const { scale, posX, posY } = s.frame;
      add('v1', s.asset.mediaType, s.start, s.end, s.asset, { sourceStart: s.at, linkId }, { scale, posX, posY, speed: s.speed, ...s.color, muted: true });
      if (!heard) continue;
      const volume = volumeFor(s.lufs, LEVEL[s.sound], 200);
      add('a1', 'audio', s.start, s.end, s.asset, { sourceStart: s.at, linkId }, { speed: s.speed, volume, fadeIn: 0.1, fadeOut: 0.15 });
      if (s.sound !== 'loud') continue;
      const natural = levelAt(s.lufs, volume);
      if (natural < FAINT) note(s, 'เสียงจริงเบามาก เร่งสุดแล้วก็แทบไม่ได้ยิน');
      const before = loud.at(-1);
      if (before?.[1] === s.start) loud.splice(-1, 1, [before[0], s.end, Math.min(before[2], natural)]);
      else loud.push([s.start, s.end, natural]);
    }
    const fade = { type: 'dissolve', duration: 0.1 };
    for (const t of texts) {
      const { size, stroke, color, posX = 0, posY, rotation = 0 } = t;
      add(t.trackId, 'text', t.start, t.end - 1 / FPS, null, { name: t.content.replace(/\s+/g, ' ').slice(0, 24), textStyle: { ...INK, content: t.content, fontSize: size, strokeWidth: stroke, color }, transitionIn: t.start ? fade : undefined, transitionOut: fade }, { posX: Math.round(posX), posY: Math.round(posY), rotation });
    }
    if (song) {
      const volume = volumeFor(song.lufs, LEVEL.song, 100);
      const end = Math.min(total, r3(rhythm.duration - begins));
      add('a2', 'audio', 0, end, song.asset, { sourceStart: begins, keyframes: loud.length ? { volume: duck(volume, levelAt(song.lufs, volume), loud, end) } : undefined }, { volume, fadeIn: 0.02, fadeOut: 0.7 });
    }
    if (button) {
      add('v6', 'video', buttonAt, total, button.video, {}, { posY: SUBSCRIBE.posY, muted: true });
      add('a3', 'audio', buttonAt, total, button.audio, {}, { volume: SUBSCRIBE.volume });
    }

    const track = (type, n) => ({ id: `${type[0]}${n}`, name: `${type[0].toUpperCase()}${n}`, type, order: n - 1, muted: false, solo: false, locked: false });
    const tracks = [...[7, 6, 5, 4, 3, 2, 1].map((n) => track('video', n)), ...[1, 2, 3].map((n) => track('audio', n))];
    const name = path.basename(file).replace(/(\.cutpro)?\.json$/, '');
    return {
      project: { version: 1, sequence: { name, width: W, height: H, fps: FPS }, tracks, clips, assets, markers: [], inPoint: null, outPoint: null },
      shots: timeline.map((s) => ({ n: s.n, start: s.start, end: s.end, file: s.asset.name, from: s.at, to: r3(s.at + s.used), text: [s.small, s.text].filter(Boolean).join(' / ') })),
      song: song ? { name: song.asset.name, start: begins, bpm: rhythm.bpm, clear: rhythm.clear } : null,
      notes,
    };
  }

  /** ย่อข้อความที่กว้างเกินช่องของมันจนพอดี แล้วจัดบรรทัดของข้อความเปิดให้ชิดซ้ายเท่ากัน → ข้อที่ต้องบอก */
  async function fitTexts(texts) {
    const clip = (t) => ({ textStyle: { ...INK, content: t.content, fontSize: t.size, strokeWidth: t.stroke }, effects: {} });
    let sizes = [];
    for (let round = 0; round < 10 && texts.length; round++) {
      sizes = await measure(texts.map(clip));
      let done = true;
      texts.forEach((t, i) => {
        t.width = sizes[i].right - sizes[i].left;
        t.wrapped = sizes[i].lines.length > lineCount(t.content);
        if ((t.width <= t.fit && !t.wrapped) || t.size <= t.least) return;
        t.size = Math.max(t.least, Math.floor(t.size * Math.min(0.97, t.wrapped ? 0.88 : t.fit / t.width)));
        done = false;
      });
      if (done) break;
    }
    // ข้อความหลายบรรทัดขยายขึ้นข้างบน บรรทัดล่างสุดอยู่ที่เดิม
    const extra = (t) => (lineCount(t.content) - 1) * t.size * LINE;
    for (const t of texts.filter((x) => x.look === 'main')) {
      const above = texts.find((x) => x.look === 'small' && x.start === t.start);
      t.posY -= extra(t) / 2;
      if (above) above.posY -= extra(t);
    }
    const title = texts.filter((t) => t.look.startsWith('title'));
    if (title.length) {
      const big = title.find((t) => t.look === 'titleBig');
      const place = title.find((t) => t.look === 'titlePlace');
      big.posY += extra(big) / 2;
      if (place) place.posY += extra(big);
      const widest = Math.max(...title.map((t) => t.width));
      for (const t of title) t.posX = TITLE_CENTER - widest / 2 + t.width / 2 + (t === big || t.width > widest - 40 ? 0 : 25);
    }
    return texts.filter((t) => t.wrapped || t.width > t.fit * 1.03).map((t) => ({ text: `ข้อความ "${t.content.replace(/\s+/g, ' ')}" ยาวเกินจอ ย่อสุดแล้วยังไม่พอดี ตัดให้สั้นลงหรือใส่ \\n แบ่งบรรทัด` }));
  }

  return { build };
}
