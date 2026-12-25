// ============================================================
// บทพูดของคลิป: ถอดเสียงเป็นคำพร้อมเวลา ทำในเครื่องทีละไฟล์ในเบื้องหลัง แล้วเก็บไว้ใช้ซ้ำ
// เก็บตามเนื้อไฟล์ ไม่ใช่ตามที่อยู่ — ย้ายที่ เปลี่ยนชื่อ หรือใช้ในหลายโปรเจกต์ ก็ไม่ต้องถอดใหม่ และคำที่แก้ไว้ยังอยู่
// ============================================================
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { writeFileAtomic } from './projectFile.mjs';

const execFileAsync = promisify(execFile);
const md5 = (...parts) => parts.reduce((h, p) => h.update(p), crypto.createHash('md5')).digest('hex');
const r2 = (n) => Math.round(n * 100) / 100;
const squash = (s) => String(s).replace(/\s+/g, '').toLowerCase();

const SAMPLE_RATE = 16000;
// เสียงแบบที่ตัวถอดเสียงอ่าน · first_pts=0: กล้องบางตัวเสียงเริ่มช้ากว่าภาพเล็กน้อย เติมช่วงนั้นไว้ให้เวลาของคำตรงกับเวลาในไฟล์
const speechSound = ['-map', '0:a:0', '-vn', '-ac', '1', '-af', `aresample=${SAMPLE_RATE}:async=1:first_pts=0`, '-c:a', 'pcm_s16le'];
const NO_SOUND = 'ไฟล์นี้ไม่มีเสียง';
const LEVEL_STEP = SAMPLE_RATE / 100; // เก็บความดังทุก 10 ms ใช้หาจุดตัดที่ไม่โดนเสียงพูด

const BEFORE_YEAR = /(ปี|พ\.?ศ\.?|ค\.?ศ\.?|คม|ยน|พันธ์|รุ่น|โฉม|โมเดล|model)$/i;

/** "สามพันห้า" ถอดมาเป็น 3005 แต่คนพูดหมายถึง 3,500 · หลักพันขึ้นไปใส่จุลภาค ยกเว้นปี (เช่น "ปี 2005") */
function spokenNumber(text, before) {
  const digits = text.replaceAll(',', '');
  const year = /^(19|20|24|25)\d\d$/.test(digits) && BEFORE_YEAR.test(before);
  if (!/^[1-9]\d{3,8}$/.test(digits) || year) return text;
  return Number(digits.replace(/^(\d*[1-9])(0{2,})([1-9])$/, '$1$3$2')).toLocaleString('en-US');
}

/** ตัวถอดเสียงส่งตัวเลขมาเป็นท่อน ("5","6",",000 ") — ต่อกลับเป็นคำเดียว */
export function joinNumbers(pieces) {
  const words = [];
  let open = false; // คำก่อนหน้าไม่มีช่องว่างปิดท้าย
  for (const [text, a, b] of pieces) {
    const t = String(text).trim();
    if (t) {
      const prev = words[words.length - 1];
      const glued = open && !/^\s/.test(text) && /\d[.,:]?$/.test(prev?.[0]) && /^[\d.,:%]/.test(t);
      if (prev && (glued || (t === '%' && /\d$/.test(prev[0])))) {
        prev[0] += t;
        prev[2] = r2(b);
      } else words.push([t, r2(a), r2(b)]);
    }
    open = Boolean(t) && !/\s$/.test(text);
  }
  return words.map(([t, a, b], i) => [spokenNumber(t, words[i - 1]?.[0] ?? ''), a, b]);
}

/** Whisper ให้เวลาเป็นประโยค — แบ่งเป็นคำแล้วเฉลี่ยเวลาตามความยาวคำ */
export function wordsFromSegments(segments) {
  const thai = new Intl.Segmenter('th', { granularity: 'word' });
  const words = [];
  for (const { text, a, b } of segments) {
    const parts = [...thai.segment(text.trim())].map((s) => s.segment).filter((s) => /[\p{L}\p{N}]/u.test(s));
    const size = (s) => s.replace(/\p{M}/gu, '').length;
    const total = parts.reduce((n, s) => n + size(s), 0);
    let at = a;
    for (const p of parts) {
      const end = at + ((b - a) * size(p)) / total;
      words.push([p, r2(at), r2(end)]);
      at = end;
    }
  }
  return words;
}

/**
 * ที่ที่เสียงรอบข้างดัง (น้ำตก ลม ในรถ) ตัวถอดเสียงให้คำหนึ่งเริ่มตั้งแต่คำก่อนหน้าจบ บางคำจึงยาวเป็นนาที · เสียงจริงอยู่ตรงท้าย
 * คำที่ยาวเกินคนพูดได้เหลือเฉพาะท้ายคำ ช่วงที่ไม่มีใครพูดจะได้เห็นเป็นช่วงว่าง
 */
export const settleWord = ([text, a, b]) => {
  const size = text.replace(/\p{M}/gu, '').length;
  return b - a > Math.max(2.2, size * 0.35) ? [text, r2(b - Math.max(0.5, Math.min(1.5, size * 0.15))), b] : [text, a, b];
};

/** แบ่งบรรทัดตามจังหวะพูด [[คำ, เริ่ม, จบ], …] */
export function speechLines(words) {
  const out = [];
  for (const w of words) {
    const line = out.at(-1);
    const pause = line ? w[1] - line.at(-1)[2] : 0;
    const length = line ? line.reduce((n, x) => n + x[0].length, 0) : 0;
    if (!line || pause > 0.7 || (length > 50 && (pause > 0.2 || /(ครับ|ค่ะ|คะ)$/.test(line.at(-1)[0]))) || length > 90) out.push([w]);
    else line.push(w);
  }
  return out;
}

export const joinWords = (words) =>
  words.reduce((s, [t, a], i) => s + (i && (a - words[i - 1][2] > 0.25 || (/[a-z0-9]$/i.test(s) && /^[a-z0-9]/i.test(t))) ? ' ' : '') + t, '');

const inside = ([, a, b], range) => (a + b) / 2 >= range.a && (a + b) / 2 < range.b;

/**
 * คำที่ถอดได้ + คำที่ผู้ใช้แก้ในไฟล์นี้ (อิงเวลา) + คำที่ให้จำไว้แก้ทุกคลิป (เทียบทั้งคำ ไม่แก้กลางคำอื่น)
 * ของเดิมที่ถอดได้ไม่ถูกเขียนทับ เลิกจำคำไหนก็กลับเป็นคำเดิม
 */
export function correctedWords(raw, edits = [], rules = []) {
  const own = raw.filter((w) => !edits.some((e) => inside(w, e)));
  const words = own.map((w) => ({ w, fixed: false }));
  for (const e of edits) words.push({ w: [e.t, e.a, e.b], fixed: true });
  words.sort((x, y) => x.w[1] - y.w[1]);

  const patterns = rules.map((r) => [squash(r.from), r.to]).filter(([from]) => from);
  patterns.sort((x, y) => y[0].length - x[0].length);
  const out = [];
  for (let i = 0; i < words.length; ) {
    let next = i + 1;
    let word = words[i].w;
    for (const [from, to] of patterns) {
      let text = '';
      let j = i;
      while (j < words.length && !words[j].fixed && text.length < from.length) text += squash(words[j++].w[0]);
      if (text !== from) continue;
      word = [to, words[i].w[1], words[j - 1].w[2]];
      next = j;
      break;
    }
    if (word[0]) out.push(word);
    i = next;
  }
  return out;
}

/** ความดังทุก 10 ms เป็นไบต์ละค่า (dB + 100) */
function loudness(wav) {
  let at = 12;
  while (at + 8 <= wav.length && wav.toString('latin1', at, at + 4) !== 'data') at += 8 + wav.readUInt32LE(at + 4);
  const samples = new Int16Array(new Uint8Array(wav.subarray(at + 8, at + 8 + ((wav.length - at - 8) & ~1))).buffer);
  const levels = Buffer.alloc(Math.floor(samples.length / LEVEL_STEP));
  for (let i = 0; i < levels.length; i++) {
    let sum = 0;
    for (let s = i * LEVEL_STEP; s < (i + 1) * LEVEL_STEP; s++) sum += samples[s] * samples[s];
    levels[i] = Math.max(0, Math.min(100, Math.round(100 + 10 * Math.log10(sum / LEVEL_STEP / 32768 ** 2 + 1e-10))));
  }
  return { levels, duration: samples.length / SAMPLE_RATE };
}

/** ความดังเฉลี่ยแบบ LUFS โดยประมาณ จากความดังทุก 10 ms: เฉลี่ยทีละ 0.4 วิ ไม่นับช่วงที่เบากว่าส่วนใหญ่มาก */
function roughLufs(levels) {
  const energy = Array.from(levels, (v) => 10 ** (v / 10 - 10));
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const blocks = [];
  for (let i = 0; i < energy.length; i += 10) blocks.push(mean(energy.slice(i, i + 40)));
  const heard = blocks.filter((b) => b > 1e-7);
  if (!heard.length) return null;
  const usual = mean(heard) / 10;
  return 10 * Math.log10(mean(heard.filter((b) => b > usual))) + 3.5; // ต่างจากค่าที่วัดจริงเท่านี้โดยเฉลี่ย (วัดจากฟุตเทจของช่อง 29 ช่วง)
}

/**
 * whisper() คืน { bin, model } ใช้แทนเมื่อเครื่องไม่มีตัวถอดเสียงของ macOS (ช้ากว่ามาก จึงทำเฉพาะตอนผู้ใช้เปิดดูบทพูด)
 */
export function createTranscripts({ cacheDir, whisper }) {
  const dir = path.join(cacheDir, 'transcripts');
  const rulesFile = path.join(dir, 'word-fixes.json');
  const helperSource = path.join(import.meta.dirname, 'transcribe.swift');
  const helperBin = path.join(cacheDir, 'transcribe');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.wav')) fs.rmSync(path.join(dir, f), { force: true }); // ค้างจากครั้งที่ปิดกลางคัน

  const fileOf = (key) => path.join(dir, `${key}.json`);
  const readJson = (p, fallback) => {
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return fallback;
    }
  };

  const fingerprints = new Map();
  async function fingerprint(filePath) {
    const stat = await fs.promises.stat(filePath);
    const memo = `${filePath}:${stat.mtimeMs}:${stat.size}`;
    if (!fingerprints.has(memo)) {
      const file = await fs.promises.open(filePath, 'r');
      try {
        const size = Math.min(65536, stat.size);
        const [head, tail] = [Buffer.alloc(size), Buffer.alloc(size)];
        await file.read(head, 0, size, 0);
        await file.read(tail, 0, size, stat.size - size);
        fingerprints.set(memo, md5(String(stat.size), head, tail).slice(0, 16));
      } finally {
        await file.close();
      }
    }
    return fingerprints.get(memo);
  }

  // เครื่องนี้มีตัวถอดเสียงของ macOS ไหม — ตรวจครั้งเดียวตอนใช้ครั้งแรก (คอมไพล์ตัวช่วยใหม่ถ้าไฟล์ .swift ใหม่กว่า)
  let macosCheck = null;
  const hasMacos = () =>
    (macosCheck ??= (async () => {
      try {
        const fresh = fs.existsSync(helperBin) && fs.statSync(helperBin).mtimeMs >= fs.statSync(helperSource).mtimeMs;
        if (!fresh) {
          await execFileAsync('swiftc', ['-O', helperSource, '-o', `${helperBin}.new`], { timeout: 180000 });
          fs.renameSync(`${helperBin}.new`, helperBin);
        }
        await execFileAsync(helperBin, ['--check'], { timeout: 30000 });
        return true;
      } catch (err) {
        console.warn('macOS speech unavailable:', String(err.stderr || err.message).trim());
        return false;
      }
    })());

  const lowPriority = (bin, args, seconds, signal) =>
    execFileAsync('nice', ['-n', '10', bin, ...args], { timeout: Math.ceil(seconds) * 1000, maxBuffer: 256 * 1024 * 1024, signal });

  async function recognise(wavPath, duration, signal) {
    if (await hasMacos()) {
      const { stdout } = await lowPriority(helperBin, [wavPath], 120 + duration, signal);
      return { engine: 'macos', words: joinNumbers(JSON.parse(stdout)) };
    }
    const { bin, model } = whisper();
    if (!bin || !model) throw new Error('เครื่องนี้ยังไม่มีตัวถอดเสียงภาษาไทย (ต้องใช้ macOS 26 ขึ้นไป หรือติดตั้ง Whisper)');
    const out = wavPath.replace(/\.wav$/, '-whisper');
    try {
      await lowPriority(bin, ['-m', model, '-l', 'th', '-oj', '-of', out, wavPath], 120 + duration * 3);
      const { transcription = [] } = readJson(`${out}.json`, {});
      const segments = transcription.map((s) => ({ text: s.text, a: s.offsets.from / 1000, b: s.offsets.to / 1000 }));
      return { engine: 'whisper', words: wordsFromSegments(segments) };
    } finally {
      fs.rmSync(`${out}.json`, { force: true });
    }
  }

  const queue = []; // { key, path }
  const failed = new Map(); // key → ข้อความ
  let running = null;
  let ahead = null; // ไฟล์ที่กำลังถอดรอไว้ตอนไม่มีใครใช้เครื่อง: { key, stop(), done }

  async function transcribe({ key, path: source }, signal) {
    const wavPath = path.join(dir, `${key}.wav`);
    try {
      await lowPriority('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', source, ...speechSound, wavPath], 900, signal);
      const { levels, duration } = loudness(await fs.promises.readFile(wavPath));
      const { engine, words } = await recognise(wavPath, duration, signal);
      writeFileAtomic(
        fileOf(key),
        JSON.stringify({ name: path.basename(source), engine, duration: r2(duration), words, edits: [], level: levels.toString('base64') })
      );
    } finally {
      fs.rmSync(wavPath, { force: true });
    }
  }

  function giveUp({ key, path: source }, err) {
    const detail = String(err.stderr || err.message).trim();
    failed.set(
      key,
      /matches no streams/i.test(detail) ? NO_SOUND
      : err.cmd?.includes('ffmpeg') ? 'อ่านเสียงจากไฟล์นี้ไม่ได้ ไฟล์อาจเสียหรือ NAS หลุด'
      : detail.split('\n').pop().slice(0, 200)
    );
    console.warn('transcribe failed:', source, detail.split('\n').slice(0, 2).join(' '));
  }

  async function pump() {
    if (running) return;
    while ((running = queue.shift() || null)) {
      if (ahead?.key !== running.key) ahead?.stop(); // มีคนรออยู่ งานที่ถอดรอไว้หลีกให้ ยกเว้นเป็นไฟล์เดียวกันพอดี
      await ahead?.done;
      if (!fs.existsSync(fileOf(running.key)) && !failed.has(running.key)) await transcribe(running).catch((err) => giveUp(running, err));
    }
  }

  const rules = () => readJson(rulesFile, []);
  const otherRules = (from) => rules().filter((r) => squash(r.from) !== squash(from));
  const saveRules = (list) => writeFileAtomic(rulesFile, JSON.stringify(list));

  const rev = (key) => `${fs.statSync(fileOf(key)).mtimeMs}-${fs.existsSync(rulesFile) ? fs.statSync(rulesFile).mtimeMs : 0}`;

  /** สถานะของไฟล์ และเข้าคิวให้ตามที่ขอ (ยังไม่เริ่มทำ เรียก pump() ต่อเมื่อเข้าคิวครบ) */
  function enqueue(key, filePath, { start, urgent, retry }) {
    if (!key) return { state: 'missing' };
    if (fs.existsSync(fileOf(key))) return { state: 'ready', key, rev: rev(key) };
    if (running?.key === key) return { state: 'running', key };
    if (failed.has(key) && !retry) return { state: 'error', key, error: failed.get(key) };
    const at = queue.findIndex((q) => q.key === key);
    if (at < 0 && !start) return { state: 'none', key };
    const job = at < 0 ? { key, path: filePath } : queue.splice(at, 1)[0];
    failed.delete(key);
    if (urgent) queue.unshift(job);
    else if (at < 0) queue.push(job);
    else queue.splice(at, 0, job);
    return { state: 'waiting', key };
  }

  /**
   * สถานะของไฟล์ทั้งชุด [{ id, path, urgent }] — ไฟล์ที่ยังไม่เคยถอดเข้าคิวให้เลย
   * urgent = ผู้ใช้กำลังรอดู ขึ้นหัวคิวตามลำดับที่ส่งมา · ที่เหลือทำรอไว้เบื้องหลัง (ข้ามถ้าเครื่องต้องใช้ Whisper ซึ่งกินแรงเครื่องนาน)
   */
  async function status(files, { retry = false } = {}) {
    const light = await hasMacos();
    const keys = await Promise.all(files.map((f) => fingerprint(f.path).catch(() => null)));
    const items = {};
    for (let i = files.length - 1; i >= 0; i--) {
      const { id, path: filePath, urgent = false } = files[i];
      items[id] = enqueue(keys[i], filePath, { start: urgent || light, urgent, retry: retry && urgent });
    }
    void pump();
    return items;
  }

  /** ที่ถอดไว้ เวลาของคำที่ถูกยืดแก้แล้ว (คำที่ผู้ใช้เคยแก้ทับคำแบบนั้นขยับตาม) */
  function read(key) {
    const saved = readJson(fileOf(key), null);
    if (!saved) return null;
    const words = saved.words.map(settleWord);
    const starts = new Map(words.map((w, i) => [saved.words[i][1], w[1]]));
    return { ...saved, words, edits: saved.edits.map((e) => ({ ...e, a: starts.get(e.a) ?? e.a })) };
  }

  function load(key) {
    const saved = read(key);
    if (!saved) return null;
    const { words, edits, ...rest } = saved;
    return { ...rest, key, rev: rev(key), words: correctedWords(words, edits, rules()) };
  }

  return {
    /** กำลังถอดเสียงที่มีคนรออยู่ */
    running: () => running !== null,
    /** เครื่องนี้ถอดเสียงได้โดยไม่กินแรงเครื่องนาน จึงถอดรอไว้ก่อนได้ */
    light: hasMacos,
    status,
    load,

    /** บทพูดของไฟล์เดียว รอจนถอดเสร็จ (เหมือน load) · อ่านเสียงไม่ได้จะ throw */
    async wait(source) {
      for (let retry = true; ; retry = false) {
        const { file } = await status([{ id: 'file', path: source, urgent: true }], { retry });
        if (file.state === 'ready') return load(file.key);
        if (file.state === 'error' || file.state === 'missing') throw new Error(file.error ?? 'ไม่พบไฟล์');
        await new Promise((r) => setTimeout(r, 200));
      }
    },

    /**
     * ถอดไฟล์นี้รอไว้ตอนเครื่องว่าง → 'done' = มีบทพูดแล้ว หรือไฟล์ไม่มีเสียง · 'failed' = อ่านไม่ได้
     * 'later' = ยังไม่ได้ทำ หรือเลิกกลางคันเพราะ signal หรือมีงานที่คนรอเข้ามา
     */
    async prepare(source, signal) {
      if (running || ahead) return 'later';
      const key = await fingerprint(source);
      const result = () => (fs.existsSync(fileOf(key)) || failed.get(key) === NO_SOUND ? 'done' : failed.has(key) ? 'failed' : 'later');
      if (result() !== 'later') return result();
      const stopper = new AbortController();
      const stopped = AbortSignal.any([stopper.signal, signal]);
      const done = transcribe({ key, path: source }, stopped).catch((err) => stopped.aborted || giveUp({ key, path: source }, err));
      ahead = { key, stop: () => stopper.abort(), done };
      await done;
      ahead = null;
      return result();
    },

    /**
     * บทพูดและความดังของช่วงหนึ่ง จากที่ถอดเก็บไว้แล้ว ไม่ต้องอ่านไฟล์ → { words, lufs } · null = ยังไม่เคยถอด
     * lufs เป็นค่าประมาณ (คลาดเคลื่อนราว 2 dB) null = เงียบ
     */
    async about(source, from, to) {
      const saved = load(await fingerprint(source));
      if (!saved) return null;
      return { words: saved.words.filter(([, a, b]) => b > from && a < to), lufs: roughLufs(Buffer.from(saved.level, 'base64').subarray(Math.round(from * 100), Math.round(to * 100))) };
    },

    /**
     * คำพูดในช่วงสั้น ๆ ของไฟล์ ฟังเดี๋ยวนั้น ไม่เข้าคิวและไม่เก็บไว้ (ไฟล์ที่ถอดไว้แล้วใช้ของเดิม) → [[คำ, เริ่ม, จบ], …]
     * null = เครื่องนี้ไม่มีตัวถอดเสียงของ macOS
     */
    async listen(source, from, to) {
      const saved = load(await fingerprint(source));
      if (saved) return saved.words.filter(([, a, b]) => b > from && a < to);
      if (!(await hasMacos())) return null;
      const wavPath = path.join(dir, `${crypto.randomUUID()}.wav`);
      try {
        await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', String(from), '-t', String(to - from), '-i', source, ...speechSound, wavPath], { timeout: 60000 });
        const { stdout } = await execFileAsync(helperBin, [wavPath], { timeout: 60000 });
        return joinNumbers(JSON.parse(stdout)).map(([t, a, b]) => [t, r2(from + a), r2(from + b)]);
      } finally {
        fs.rmSync(wavPath, { force: true });
      }
    },

    /**
     * แก้คำในช่วงเวลา [a, b) ของไฟล์ · text ว่าง = ไม่นับเป็นคำพูด
     * everywhere = จำไว้แก้คำที่ถอดได้แบบเดียวกันนี้ให้ทุกคลิป
     */
    fix(key, { a, b, text, everywhere = false }) {
      const shown = read(key);
      if (!shown) return null;
      const range = { a: Number(a), b: Number(b), t: String(text).trim() };
      if (!(range.b > range.a)) throw new Error('ช่วงเวลาไม่ถูกต้อง');
      const saved = readJson(fileOf(key)); // คำที่ถอดได้เก็บไว้ตามเดิมเสมอ
      saved.edits = shown.edits.filter((e) => !inside([e.t, e.a, e.b], range));
      const heard = shown.words.filter((w) => inside(w, range)).map((w) => w[0]).join('');
      if (everywhere && heard) saveRules([...otherRules(heard), { from: heard, to: range.t }]);
      else saved.edits.push(range);
      writeFileAtomic(fileOf(key), JSON.stringify(saved));
      return load(key);
    },

    /** คำที่จำไว้แก้ให้ทุกคลิป */
    rules,
    forget: (from) => saveRules(otherRules(from)),
  };
}
