// ============================================================
// คลังช็อต: อ่านคลิปดิบทุกไฟล์ครั้งเดียวในเบื้องหลัง เก็บภาพตัวอย่างกับสิ่งที่เห็นในภาพไว้ แล้วค้นด้วยคำ
//   1. สำรวจโฟลเดอร์ว่ามีคลิปอะไรบ้าง
//   2. อ่านคลิปละไม่กี่ภาพด้วยตัวช่วยของ macOS (shots.swift) — หยุดรอระหว่างเล่นวิดีโอหรือ Export
//   3. ให้ AI ในเครื่องบรรยายฉากละภาพ — ทำเฉพาะตอนไม่มีใครแตะเครื่อง
//   4. ถอดเสียงคลิปของทริปรอไว้ ทริปใหม่ก่อน — ทำเฉพาะตอนไม่มีใครแตะเครื่อง เพราะต้องอ่านทั้งไฟล์จาก NAS
// วิธีให้คะแนนอยู่ใน shotSearch.mjs · เก็บตามชื่อไฟล์ + ขนาด ย้ายโฟลเดอร์บน NAS แล้วไม่ต้องอ่านใหม่
// ไม่เขียนอะไรลง NAS และไม่ส่งภาพออกนอกเครื่อง
// ============================================================
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { promisify } from 'node:util';
import { writeFileAtomic } from './projectFile.mjs';
import { isThai, loose, rangeFor, scenes, shareCaptions, ShotIndex, tripTitle } from './shotSearch.mjs';
import { wordsRegex } from './shotWords.mjs';

const execFileAsync = promisify(execFile);
const VIDEO = /\.(mp4|mov|m4v)$/i;
// ถังขยะของ NAS · วิดีโอ 360 ที่ยังไม่ได้เลือกมุม ภาพบิดเบี้ยวใช้แทรกไม่ได้
const SKIP = /^[.#@]|^02_Stitched_360$/;
const REST = { play: 8000, chat: 120000 }; // เพิ่งเล่นวิดีโอ หรือแชตกำลังสั่งงาน: งานเบื้องหลังพักเท่านี้ (ms) จะได้ไม่แย่งอ่าน NAS
const AWAY = 180; // ไม่มีใครแตะเครื่องนานเท่านี้ (วินาที) จึงให้ AI ทำงาน
const COPYING = 3 * 60000; // ไฟล์ที่เพิ่งถูกเขียน อาจยังคัดลอกไม่เสร็จ
const RESCAN = 20 * 60000;
const RETRY = 60000; // NAS หลุดอยู่ ลองใหม่บ่อยกว่า
const LONGEST = 3600; // คลิปที่ยาวกว่านี้คือกล้องที่ตั้งทิ้งไว้ ไม่ถอดเสียงรอไว้

const DESCRIBE =
  'Describe this video frame for a footage search engine. One sentence of at most 25 words: place, main objects, what people are doing, time of day, weather. ' +
  'Say "inside a car" only when the camera is inside one, and "close-up" only for a close-up. Name only what is clearly visible. ' +
  'If a car is plugged in or beside an EV charger or a fuel pump, say so.';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (x) => Math.round(x * 10) / 10;
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};

/** ชื่อไฟล์จริง ไม่นับเลขเวลาที่ระบบอัปโหลดเติมไว้ข้างหน้า */
const plainName = (name) => path.basename(String(name)).normalize('NFC').replace(/^\d{13}_/, '');
export const keyOf = (name, size) => crypto.createHash('md5').update(`${plainName(name)}:${size}`).digest('hex').slice(0, 16);

/** วินาทีตั้งแต่แตะเมาส์หรือคีย์บอร์ดครั้งล่าสุด */
async function secondsAway() {
  try {
    const { stdout } = await execFileAsync('ioreg', ['-c', 'IOHIDSystem', '-r', '-k', 'HIDIdleTime', '-d', '1'], { timeout: 5000 });
    return Number(/"HIDIdleTime" = (\d+)/.exec(stdout)?.[1] ?? 0) / 1e9;
  } catch {
    return 0;
  }
}

/** สร้างตัวช่วยอ่านภาพครั้งแรก (หรือเมื่อโค้ดเปลี่ยน) → ฟังก์ชันที่คืนที่อยู่ของโปรแกรม */
function helperProgram(cacheDir) {
  const source = path.join(import.meta.dirname, 'shots.swift');
  const bin = path.join(cacheDir, 'shots-helper');
  let ready = null;
  return () =>
    (ready ??= (async () => {
      const fresh = fs.existsSync(bin) && fs.statSync(bin).mtimeMs >= fs.statSync(source).mtimeMs;
      if (!fresh) {
        await execFileAsync('swiftc', ['-O', '-parse-as-library', source, '-o', `${bin}.new`], { timeout: 180000 });
        fs.renameSync(`${bin}.new`, bin);
      }
      return bin;
    })().catch((err) => {
      ready = null;
      throw new Error(`เตรียมตัวอ่านภาพไม่ได้: ${String(err.stderr || err.message).trim().split('\n')[0]}`);
    }));
}

/** ตัวช่วยอ่านภาพ: เปิดค้างไว้รับงานทีละบรรทัด ปิดเองเมื่อว่าง */
function createHelper(program) {
  let proc = null;
  let waiting = null;
  let resting = null;

  function stop() {
    clearTimeout(resting);
    proc?.kill();
    proc = null;
  }

  function start(bin) {
    const p = spawn('nice', ['-n', '10', bin], { stdio: ['pipe', 'pipe', 'ignore'] });
    const settle = (fn) => {
      const job = waiting;
      waiting = null;
      if (job) fn(job);
    };
    p.stdin.on('error', () => {});
    p.on('error', (err) => settle((job) => job.reject(err)));
    p.on('close', () => {
      if (proc === p) proc = null;
      settle((job) => job.reject(new Error('ตัวอ่านภาพหยุดกลางคัน')));
    });
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      if (proc === p) settle((job) => job.resolve(line));
    });
    return p;
  }

  let queue = Promise.resolve();
  /** ส่งงานหนึ่งงาน · งานถัดไปรอจนงานก่อนหน้าเสร็จ */
  const run = (job, seconds) => (queue = queue.catch(() => {}).then(() => send(job, seconds)));

  async function send(job, seconds) {
    const bin = await program();
    clearTimeout(resting);
    proc ??= start(bin);
    let timer;
    try {
      const line = await new Promise((resolve, reject) => {
        waiting = { resolve, reject };
        timer = setTimeout(() => {
          waiting = null;
          stop();
          reject(new Error('อ่านคลิปนานเกินไป'));
        }, seconds * 1000);
        proc.stdin.write(`${JSON.stringify(job)}\n`);
      });
      const answer = JSON.parse(line);
      if (answer.error) throw Object.assign(new Error(answer.error), { unreadable: true });
      return answer;
    } finally {
      clearTimeout(timer);
      resting = setTimeout(stop, 60000);
      resting.unref?.();
    }
  }
  return { run, stop };
}

/**
 * busy() = มีงานหนักของผู้ใช้อยู่ (Export ถอดเสียง ฯลฯ) · away() = วินาทีที่ไม่มีใครแตะเครื่อง
 * ai = { status(), describe(prompt, image, signal), json(prompt, options), unload() } · speech = { light(), prepare(file, signal) } ดู transcripts.mjs
 * startAfter = เริ่มทำงานเบื้องหลังหลังเปิดแอปกี่มิลลิวินาที
 */
export function createShots({ cacheDir, rawDir, phoneDir, busy, ai, speech = null, away = secondsAway, startAfter = 15000 }) {
  const dir = path.join(cacheDir, 'shots');
  const clipDir = path.join(dir, 'clips');
  const thumbDir = path.join(dir, 'thumbs');
  const catalogFile = path.join(dir, 'catalog.json');
  const settingsFile = path.join(dir, 'settings.json');
  const wordsFile = path.join(dir, 'words.json');
  const heardFile = path.join(dir, 'heard.json');
  for (const d of [clipDir, thumbDir]) fs.mkdirSync(d, { recursive: true });

  const program = helperProgram(cacheDir);
  const helper = createHelper(program);
  const quick = createHelper(program); // งานที่ผู้ใช้รออยู่ ไม่ต้องต่อคิวหลังงานเบื้องหลัง
  const settings = { paused: false, phone: false, ...readJson(settingsFile, {}) };
  const saved = readJson(catalogFile, {});
  let folders = new Map(Object.entries(saved.folders ?? {}));
  const extra = new Map((saved.extra ?? []).map(([file, size, mtimeMs]) => [file, [size, mtimeMs]])); // คลิปนอกโฟลเดอร์ดิบที่เคยนำเข้าโปรเจกต์
  const learned = readJson(wordsFile, { words: {}, lines: {} });
  const heard = new Set(readJson(heardFile, [])); // คลิปที่ถอดเสียงแล้ว

  const saveSettings = () => writeFileAtomic(settingsFile, JSON.stringify(settings));
  const saveCatalog = () => writeFileAtomic(catalogFile, JSON.stringify({ folders: Object.fromEntries(folders), extra: [...extra].map(([file, stat]) => [file, ...stat]) }));
  const saveWords = () => writeFileAtomic(wordsFile, JSON.stringify(learned));

  const clips = new Map(); // key → { key, path, name, size, mtimeMs, trip, title, date, place }
  const seen = new Map(); // key → สิ่งที่อ่านได้จากคลิป
  let loading = null;
  let index = null;
  let offline = false;
  let restUntil = 0;
  const inUse = () => busy() || Date.now() < restUntil;
  let lastScan = 0;
  let current = null; // { kind, name }
  let problem = null;

  // ---------- 1. สำรวจโฟลเดอร์ ----------

  /** อ่านทีละโฟลเดอร์ · โฟลเดอร์ที่ไม่มีอะไรเปลี่ยนใช้รายการเดิม */
  async function walk(folder, found) {
    const { mtimeMs } = await fs.promises.stat(folder);
    let entry = folders.get(folder);
    if (!entry || entry.mtimeMs !== mtimeMs || entry.copying) {
      entry = { mtimeMs, folders: [], files: [] };
      for (const e of await fs.promises.readdir(folder, { withFileTypes: true })) {
        if (SKIP.test(e.name)) continue;
        if (e.isDirectory()) entry.folders.push(e.name);
        else if (VIDEO.test(e.name)) {
          const s = await fs.promises.stat(path.join(folder, e.name));
          entry.files.push([e.name, s.size, Math.round(s.mtimeMs)]);
          if (Date.now() - s.mtimeMs < COPYING * 3) entry.copying = true;
        }
      }
    }
    found.set(folder, entry);
    for (const name of entry.folders) await walk(path.join(folder, name), found);
  }

  function phoneYears() {
    const year = new Date().getFullYear();
    return [year, year - 1].map(String);
  }

  async function scan() {
    lastScan = Date.now();
    const found = new Map();
    try {
      await walk(rawDir, found);
      offline = false;
    } catch (err) {
      offline = true; // NAS ไม่ได้เชื่อมต่อ: ใช้รายการเดิมไปก่อน
      return;
    }
    if (settings.phone) {
      try {
        for (const phone of await fs.promises.readdir(phoneDir, { withFileTypes: true })) {
          if (!phone.isDirectory() || SKIP.test(phone.name)) continue;
          for (const year of phoneYears()) await walk(path.join(phoneDir, phone.name, year), found).catch(() => {});
        }
      } catch {
        for (const [folder, entry] of folders) if (folder.startsWith(`${phoneDir}/`)) found.set(folder, entry);
      }
    }
    const before = JSON.stringify([...folders]);
    folders = found;
    if (JSON.stringify([...folders]) !== before) saveCatalog();
    list();
  }

  /** ชื่อทริปจากโฟลเดอร์ ("2026-10-24-อช.ทุ่งแสลงหลวง") · วิดีโอมือถือใช้วันที่ในชื่อไฟล์ */
  function describePlace(file, name) {
    const inside = file.startsWith(`${rawDir}/`);
    const parts = inside ? file.slice(rawDir.length + 1).split('/').slice(0, -1) : [];
    const day = /^(?:DJI_|VID_|LRV_)?(20\d\d)(\d\d)(\d\d)/.exec(name);
    const shotOn = day ? `${day[1]}-${day[2]}-${day[3]}` : '';
    const trip = (inside ? parts.find((p) => /^20\d\d-/.test(p)) ?? parts.at(-1) ?? '' : shotOn ? `มือถือ ${shotOn}` : 'อื่น ๆ').normalize('NFC');
    const { date, title } = tripTitle(trip);
    return { trip, title: inside ? title : 'วิดีโอมือถือ', date: shotOn || date, place: inside ? loose(title) : '' };
  }

  function remember(file, size, mtimeMs) {
    const name = path.basename(file);
    const key = keyOf(name, size);
    if (!clips.has(key)) clips.set(key, { key, path: file, name, size, mtimeMs, ...describePlace(file, name) });
  }

  /** ใช้รายการที่จดไว้ ไม่แตะ NAS เลย: NAS หลุดหรือค้างอยู่ก็ยังค้นได้ */
  function list() {
    clips.clear();
    for (const [folder, { files }] of folders) for (const [name, size, mtimeMs] of files) remember(path.join(folder, name), size, mtimeMs);
    for (const [file, [size, mtimeMs]] of extra) remember(file, size, mtimeMs);
    index = null;
  }

  /** ที่อ่านไว้แล้วในเครื่อง */
  const load = () =>
    (loading ??= (async () => {
      for (const file of await fs.promises.readdir(clipDir)) {
        if (!file.endsWith('.json')) continue;
        try {
          seen.set(file.slice(0, -5), prepare(JSON.parse(await fs.promises.readFile(path.join(clipDir, file), 'utf8'))));
        } catch {
          // ไฟล์เสีย: อ่านคลิปนั้นใหม่
        }
      }
      list();
    })());

  /** แปลงข้อมูลที่เก็บไว้ให้พร้อมใช้ค้น */
  function prepare({ duration, width, height, frames = [], error }) {
    const ready = frames.map((f) => ({
      t: f.t,
      score: f.score,
      detail: f.detail,
      face: f.face ?? 0,
      labels: Object.fromEntries(f.labels),
      read: f.text ? loose(f.text.join(' ')) : '',
      text: f.text?.join(' · ') ?? '',
      print: f.print ? new Int8Array(Buffer.from(f.print, 'base64')) : null,
      own: f.says,
    }));
    shareCaptions(ready);
    return { duration, width, height, frames: ready, error, todo: scenes(ready, 6).map((s) => s.best).filter((i) => ready[i].own === undefined) };
  }

  function getIndex() {
    index ??= new ShotIndex([...clips.values()].filter((c) => seen.get(c.key)?.frames.length).map((c) => ({ ...c, ...seen.get(c.key) })));
    return index;
  }

  // ---------- 2–4. อ่านคลิป บรรยายภาพ และถอดเสียง ----------

  const clipFile = (key) => path.join(clipDir, `${key}.json`);
  const store = (key, data) => {
    writeFileAtomic(clipFile(key), JSON.stringify(data));
    seen.set(key, prepare(data));
    index = null;
  };
  const newestFirst = (a, b) => (a.date === b.date ? a.name.localeCompare(b.name) : a.date < b.date ? 1 : -1);
  const oldestFirst = (a, b) => (a.date === b.date ? a.name.localeCompare(b.name) : a.date < b.date ? -1 : 1);

  // งานที่ล้มเหลวซ้ำ: ข้ามไปก่อน ลองใหม่เมื่อเปิดแอปครั้งหน้า
  const failures = new Map();
  const failed = (id) => {
    failures.set(id, (failures.get(id) ?? 0) + 1);
    return failures.get(id);
  };
  const givenUp = (id) => failures.get(id) > 1;

  const unread = () => [...clips.values()].filter((c) => !seen.has(c.key) && !givenUp(c.key)).sort(newestFirst);

  /** ฉากที่ยังไม่มีคำบรรยาย: ทุกคลิปได้คลิปละภาพก่อน แล้วค่อยเก็บฉากที่เหลือ */
  function undescribed() {
    const first = [];
    const rest = [];
    for (const c of clips.values()) {
      const { frames, todo } = seen.get(c.key) ?? {};
      if (todo?.length && !givenUp(`${c.key}+`)) (frames.some((f) => f.own !== undefined) ? rest : first).push({ clip: c, todo });
    }
    const order = (a, b) => newestFirst(a.clip, b.clip);
    return [...first.sort(order).map((x) => ({ ...x, todo: x.todo.slice(0, 1) })), ...rest.sort(order)];
  }

  async function read(clip) {
    // ขนาดเปลี่ยน = ยังคัดลอกไม่เสร็จตอนสำรวจ
    const stat = () => fs.promises.stat(clip.path).catch(() => null);
    const s = await stat();
    if (!s || s.size !== clip.size || Date.now() - s.mtimeMs < COPYING) return false;
    try {
      const got = await helper.run({ path: clip.path, thumbs: path.join(thumbDir, clip.key) }, 240);
      store(clip.key, { v: 1, name: clip.name, size: clip.size, ...got });
    } catch (err) {
      const times = failed(clip.key);
      if (!err.unreadable) throw err;
      // เปิดไม่ได้ซ้ำสองครั้งทั้งที่ไฟล์ยังอยู่ = ไฟล์เสีย จดไว้ ไม่ต้องลองอีก
      if (times > 1 && (await stat())) store(clip.key, { v: 1, name: clip.name, size: clip.size, error: err.message });
    }
    return true;
  }

  let aiCheck = { at: 0, ready: false };
  async function aiReady() {
    if (Date.now() - aiCheck.at > 60000) aiCheck = { at: Date.now(), ready: (await ai.status()).modelInstalled };
    return aiCheck.ready;
  }

  /** signal หยุดงานทันทีที่ผู้ใช้กลับมา หรือมีงานอื่นต้องใช้เครื่อง · เรียก end() เมื่อเลิกเฝ้า */
  function whileAway() {
    const stopper = new AbortController();
    const watch = setInterval(async () => {
      if (inUse() || (await away()) < 5) stopper.abort();
    }, 1500);
    return { signal: stopper.signal, end: () => clearInterval(watch) };
  }

  /** บรรยายฉากของคลิปหนึ่ง · ผู้ใช้กลับมาหรือเริ่มงานหนักกลางคัน = เลิกทันที เก็บเท่าที่เสร็จ → false */
  async function describe({ clip, todo }) {
    const data = readJson(clipFile(clip.key), null);
    if (!data?.frames) return false;
    const { pictures } = await helper.run({ path: clip.path, at: todo.map((i) => data.frames[i].t), size: 768 }, 90).catch((err) => {
      failed(`${clip.key}+`);
      throw err;
    });
    const quiet = whileAway();
    let changed = false;
    try {
      for (const [k, image] of pictures.entries()) {
        const frame = data.frames[todo[k]];
        const picture = `${clip.key}-${todo[k]}`;
        try {
          frame.says = image ? (await ai.describe(DESCRIBE, image, quiet.signal)).replace(/\s+/g, ' ').trim() : '';
        } catch (err) {
          if (quiet.signal.aborted) return false;
          if (failed(picture) < 2) throw err;
          frame.says = ''; // ลองสองครั้งแล้วไม่สำเร็จ ข้ามภาพนี้
        }
        changed = true;
      }
      return true;
    } finally {
      quiet.end();
      if (changed) store(clip.key, data);
    }
  }

  /** คลิปในโฟลเดอร์ทริป (ชื่อขึ้นต้นด้วยปี) */
  const isTrip = (c) => c.path.startsWith(`${rawDir}/`) && /^20\d\d-/.test(c.trip) && seen.get(c.key)?.frames.length > 0 && seen.get(c.key).duration <= LONGEST;
  const unheard = () => [...clips.values()].filter((c) => !heard.has(c.key) && isTrip(c) && !givenUp(`${c.key}~`)).sort(newestFirst);

  /** ถอดเสียงทั้งคลิปรอไว้ · เลิกกลางคัน → false แล้วเริ่มคลิปนี้ใหม่รอบหน้า */
  async function listen(clip) {
    const quiet = whileAway();
    const result = await speech.prepare(clip.path, quiet.signal).finally(quiet.end);
    if (result === 'later') return false;
    if (result === 'failed') failures.set(`${clip.key}~`, 2); // ข้ามไปก่อน ลองใหม่เมื่อเปิดแอปครั้งหน้า
    else {
      heard.add(clip.key);
      writeFileAtomic(heardFile, JSON.stringify([...heard]));
    }
    return true;
  }

  let aiLoaded = false;
  /** คืนหน่วยความจำให้คนที่กลับมาใช้เครื่อง */
  async function unloadAi() {
    if (!aiLoaded) return;
    aiLoaded = false;
    await ai.unload();
  }

  async function step() {
    if (inUse()) return false;
    if (Date.now() - lastScan > (offline ? RETRY : RESCAN)) await scan();
    if (settings.paused || offline) return false;
    for (const clip of unread()) {
      current = { kind: 'read', name: clip.name };
      if (await read(clip)) return true;
    }
    if ((await away()) < AWAY) return false;
    const [next] = undescribed();
    if (next && (await aiReady())) {
      current = { kind: 'describe', name: next.clip.name };
      aiLoaded = true;
      return describe(next);
    }
    const [clip] = (await speech?.light()) ? unheard() : [];
    if (!clip) return false;
    await unloadAi();
    current = { kind: 'listen', name: clip.name };
    return listen(clip);
  }

  async function work() {
    await load();
    for (;;) {
      let more = false;
      try {
        more = await step();
        if (more) problem = null;
      } catch (err) {
        problem = err.message;
        lastScan = 0; // ไฟล์อาจถูกย้าย หรือ NAS หลุด: สำรวจใหม่ก่อนทำต่อ
        await sleep(RETRY / 2);
      }
      current = null;
      if (!more) await unloadAi();
      await sleep(more ? 50 : 5000);
    }
  }
  setTimeout(work, startAfter).unref();

  // ---------- คำที่ไม่รู้จัก และภาพที่เข้ากับประโยค (ถาม AI ในเครื่องครั้งเดียว แล้วจำไว้) ----------

  async function translate(word, ask) {
    if (learned.words[word] === undefined && ask && (await aiReady())) {
      const { english = [] } = await ai.json(
        `Translate this Thai search word for a video footage library into 1 to 4 English words or short phrases that would appear in a description of the picture. ` +
          `Word: "${word}"\nAnswer JSON only: {"english": ["..."]}. If it is not something that can be seen in a picture, answer {"english": []}.`,
        { temperature: 0, numPredict: 60, timeoutMs: 20000 }
      );
      learned.words[word] = Array.isArray(english) ? english.map((w) => String(w).toLowerCase().trim()).filter((w) => /^[a-z][a-z' -]{1,30}$/.test(w)).slice(0, 4) : [];
      saveWords();
    }
    const words = learned.words[word];
    return words?.length ? { thai: [word], english: wordsRegex(words.map((w) => `${w}*`)), labels: words.map((w) => [w.replace(/[ -]+/g, '_'), 1]) } : null;
  }

  // ---------- คำตอบให้หน้าเว็บ ----------

  /** ช็อตหนึ่งช็อต: คลิปไหน ช่วงไหน และภาพตัวอย่างทั้งคลิป (ใช้เลื่อนดูตอนชี้เมาส์) */
  const answer = ({ frame, word, phrase, at }, length) => {
    const c = frame.clip;
    return {
      id: `${c.key}-${frame.i}`,
      key: c.key,
      path: c.path,
      name: c.name,
      title: c.title,
      date: c.date,
      width: c.width,
      height: c.height,
      duration: c.duration,
      frame: frame.i,
      t: frame.t,
      says: frame.says ?? '',
      times: c.frames.map((f) => f.t),
      ...rangeFor(frame, length),
      word: word ?? null,
      phrase: phrase ?? null,
      at: at ?? -1,
    };
  };
  /** ช่วงที่อยู่บนไทม์ไลน์แล้ว [{ name, from, to }] ไม่ต้องเสนออีก */
  const avoiding = (ranges = []) => {
    const used = new Map();
    for (const { name, from = 0, to = Infinity } of ranges) {
      const key = plainName(name);
      used.set(key, [...(used.get(key) ?? []), [from - 2, to + 2]]);
    }
    return (c, f) => !used.get(plainName(c.name))?.some(([a, b]) => f.t > a && f.t < b);
  };

  return {
    /** by = "play" มีการเล่นวิดีโอ · "chat" แชตกำลังสั่งงาน */
    touch: (by) => {
      restUntil = Math.max(restUntil, Date.now() + REST[by]);
    },

    /** คลิปนอกโฟลเดอร์ดิบที่ผู้ใช้นำเข้าโปรเจกต์ (เช่นวิดีโอมือถือ) ให้ค้นเจอด้วย */
    async add(file) {
      if (!VIDEO.test(file) || extra.has(file)) return;
      const s = await fs.promises.stat(file).catch(() => null);
      if (!s) return;
      extra.set(file, [s.size, s.mtimeMs]);
      saveCatalog();
      if (loading) remember(file, s.size, s.mtimeMs);
    },

    /** ที่อยู่ของคลิปที่ชื่อนี้ (ใส่นามสกุลหรือไม่ก็ได้) · ชื่อเดียวกันอยู่หลายโฟลเดอร์ได้มาทุกที่ */
    async locate(name) {
      await load();
      const bare = (s) => plainName(s).replace(VIDEO, '').toLowerCase();
      return [...clips.values()].filter((c) => bare(c.name) === bare(name)).map((c) => c.path);
    },

    async status() {
      await load();
      const all = [...clips.values()];
      const read = all.filter((c) => seen.has(c.key));
      const usable = read.filter((c) => seen.get(c.key).frames.length);
      const described = usable.filter((c) => seen.get(c.key).frames.some((f) => f.own !== undefined));
      const trips = (await speech?.light()) ? usable.filter(isTrip) : [];
      return {
        total: all.length, read: read.length, usable: usable.length, described: described.length,
        trips: trips.length, heard: trips.filter((c) => heard.has(c.key)).length, // คลิปในทริป และที่ถอดเสียงแล้ว
        current, offline, problem, ...settings,
      };
    },

    async settings({ paused, phone }) {
      await load();
      if (paused !== undefined) settings.paused = Boolean(paused);
      const phoneChanged = phone !== undefined && Boolean(phone) !== settings.phone;
      if (phoneChanged) settings.phone = Boolean(phone);
      saveSettings();
      if (phoneChanged) lastScan = 0; // สำรวจใหม่ในรอบถัดไป
      return this.status();
    },

    /** ask = พิมพ์จบแล้ว คำที่ไม่รู้จักถาม AI ในเครื่องได้ (ใช้เวลาสองสามวินาที) */
    async search({ text, limit = 60, length = 6, vertical, avoid, ask = false }) {
      await load();
      const words = String(text ?? '').trim();
      const options = { limit, vertical, keep: avoid && avoiding(avoid), extra: {} };
      let found = getIndex().search(words, options);
      const strange = found.unknown.filter(isThai).slice(0, 3);
      for (const word of strange) {
        const concept = await translate(word, ask).catch(() => null);
        if (concept) options.extra[word] = concept;
      }
      if (Object.keys(options.extra).length) found = getIndex().search(words, options);
      return { shots: found.shots.map((s) => answer(s, length)), unknown: found.unknown, place: found.place };
    },

    /**
     * ไล่ดูทั้งทริป โฟลเดอร์ หรือคลิปเดียว: ทุกคลิปเรียงตามเวลาถ่าย แบ่งเป็นฉาก คลิปละไม่เกิน perClip ฉาก
     * where = คำในชื่อทริปหรือวันที่ หรือที่อยู่ของโฟลเดอร์/ไฟล์ · ว่างหรือไม่พบ = ได้รายชื่อทริปทั้งหมดแทน
     */
    async browse({ where = '', perClip = 6 } = {}) {
      await load();
      const all = getIndex().clips;
      const text = String(where).normalize('NFC').trim().replace(/(.)\/$/, '$1');
      const inside = (file) => file === text || file.startsWith(`${text}/`);
      const hits = !text ? [] : all.filter((c) => (text.startsWith('/') ? inside(c.path.normalize('NFC')) : loose(c.trip).includes(loose(text)))).sort(oldestFirst);
      if (!hits.length) {
        const trips = new Map();
        for (const c of all) {
          const t = trips.get(c.trip) ?? { trip: c.trip, clips: 0, seconds: 0 };
          trips.set(c.trip, { ...t, clips: t.clips + 1, seconds: Math.round(t.seconds + c.duration) });
        }
        const day = ({ trip }) => /20\d\d-\d\d(-\d\d)?/.exec(trip)?.[0] ?? '';
        return { clips: [], trips: [...trips.values()].sort((a, b) => (day(a) < day(b) ? 1 : -1)) };
      }
      return {
        clips: hits.map((c) => ({
          key: c.key,
          path: c.path,
          name: c.name,
          trip: c.trip,
          width: c.width,
          height: c.height,
          duration: c.duration,
          scenes: scenes(c.frames, perClip).map(({ from, to, best }) => ({
            frame: best,
            t: c.frames[best].t,
            from: from ? r1((c.frames[from - 1].t + c.frames[from].t) / 2) : 0,
            to: to + 1 < c.frames.length ? r1((c.frames[to].t + c.frames[to + 1].t) / 2) : r1(c.duration),
            says: c.frames[best].says ?? '',
            text: c.frames[best].text,
          })),
        })),
      };
    },

    /**
     * เสนอภาพแทรกจากคำพูด: เลือกประโยคที่ควรมีภาพ ห่างกันอย่างน้อย gap วินาที แล้วหาช็อตให้ประโยคละ perLine ช็อต
     * lines = [{ id, text, start, covered }] เรียงตามเวลา · theme = ชื่อคลิปและหัวข้อบนจอ
     */
    async plan({ lines = [], theme = '', gap = 15, perLine = 4, length = 6, vertical, avoid }) {
      await load();
      const x = getIndex();
      const keep = avoiding(avoid);
      const chosen = x.chooseLines(lines, { gap, keep, theme, fill: gap < 10 });
      const found = x.forLines(chosen, { perLine, keep, theme, vertical, among: lines });
      return { lines: found.map(({ shots, topic }, i) => ({ id: chosen[i].id, topic: topic ?? null, shots: shots.map((s) => answer(s, length)) })).filter((l) => l.shots.length) };
    },

    /** หาช็อตแทนช็อตที่วางไว้ · clip = { path, size } ของช็อตเดิม · t = วินาทีในไฟล์ · text = คำที่พูดอยู่ตรงนั้น */
    async instead({ clip, t = 0, text = '', length = 5, limit = 6, vertical, avoid }) {
      await load();
      const key = keyOf(clip.path, clip.size);
      if (!seen.has(key)) {
        // ไฟล์นอกคลัง: อ่านเดี๋ยวนี้เลย ไม่กี่วินาที
        const got = await quick.run({ path: clip.path, thumbs: path.join(thumbDir, key) }, 30).catch(() => null);
        if (got) store(key, { v: 1, name: plainName(clip.path), size: clip.size, ...got });
      }
      const old = seen.get(key)?.frames.length ? { ...describePlace(clip.path, plainName(clip.path)), key, ...seen.get(key) } : null;
      const keep = avoiding(avoid);
      const shots = getIndex().instead({ old, t, text, limit, vertical, keep: (c, f) => c.duration >= length && keep(c, f) });
      return { shots: shots.map((s) => answer(s, length)) };
    },

    thumb: (name) => (/^[0-9a-f]{16}-\d+\.jpg$/.test(name) ? path.join(thumbDir, name) : null),

    /** ภาพตัวอย่างของไฟล์ที่อยู่ในคลังแล้ว */
    poster(file, size) {
      const picture = path.join(thumbDir, `${keyOf(file, size)}-0.jpg`);
      return fs.existsSync(picture) ? picture : null;
    },
  };
}
