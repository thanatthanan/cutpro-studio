// ทำ Shorts จากคลิปยาว: อ่าน Shorts ที่ทำไว้แล้วของทริป เตรียมเพลงและปุ่มติดตาม ให้ AI คิดพาดหัว แล้วสร้างไฟล์โปรเจกต์ใหม่
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { aiGenerateJson } from './autoDraft.mjs';
import { readProjectFile } from './insertProject.mjs';

const execFileAsync = promisify(execFile);
const EXT = '.cutpro.json';
// ในโฟลเดอร์ทริป: <ทริป>/01_Long_16x9 กับ <ทริป>/02_Shorts_9x16/<หมวด> · แบบเดิมมีแค่ <ทริป>/Shorts ไม่แยกหมวด
const LONG = '01_Long_16x9';
const SHORTS = '02_Shorts_9x16';
const OLD_SHORTS = 'Shorts';
const isShorts = (dir) => [SHORTS, OLD_SHORTS].includes(path.basename(dir));
const NEIGHBOURS = 10; // Shorts ล่าสุดกี่เลขของทริปอื่น ที่เอามาดูว่าใช้เพลงไหนไปแล้ว

/** ไฟล์และโฟลเดอร์ที่มองเห็น · ยังไม่มีโฟลเดอร์ = [] · NAS สะดุด = แจ้งข้อผิดพลาด (อย่าเข้าใจว่ายังไม่เคยทำ) */
async function entries(dir) {
  try {
    return (await fs.promises.readdir(dir, { withFileTypes: true })).filter((e) => !/^[.#@]/.test(e.name));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}
const orNone = (list) => list.catch(() => []);
const isOld = (name) => name.startsWith('_'); // _Old_Versions, _Backup…
const foldersIn = async (dir) => (await orNone(entries(dir))).filter((e) => e.isDirectory() && !isOld(e.name)).map((e) => e.name);

/** ไฟล์ทั้งหมดในโฟลเดอร์ Shorts → [{ name, file: ที่อยู่เต็ม, category: '' = ไม่แยกหมวด, old: อยู่ใน _Old_Versions }] */
async function filesIn(root) {
  const walk = async (dir, category, old) => {
    const found = await Promise.all(
      (await entries(dir)).map((e) => {
        const name = e.name.normalize('NFC');
        const file = path.join(dir, e.name);
        if (e.isFile()) return { name, file, category, old };
        if (!e.isDirectory() || (dir !== root && !isOld(name))) return [];
        return walk(file, isOld(name) ? category : name, old || isOld(name));
      })
    );
    return found.flat();
  };
  return walk(root, '', false);
}

const shortNumber = (name) => Number(/^Short[_ -]*(\d+)/i.exec(name)?.[1] ?? 0);

/** "Short_05_ชาร์จบ้าน_v2" → ['Short_05_ชาร์จบ้าน', 2] (ไม่มี _v = 0) */
function splitVersion(name) {
  const [, base, version = 0] = /^(.*?)(?:_v(\d+))?$/s.exec(name);
  return [base, Number(version)];
}

/** projectsRoot = โฟลเดอร์โปรเจกต์บน NAS (<กลุ่ม>/<ปี>/<ทริป>) · projectsDir = ที่เก็บงานที่ยังไม่เคยเซฟ */
export function createShorts({ assetsDir, projectsRoot, projectsDir, probeMedia }) {
  const musicDir = path.join(assetsDir, 'Music & SFX');
  const songs = new Map(); // path → { asset, lufs }

  /** โฟลเดอร์ Shorts ของทริป เปิดจากคลิปยาวหรือจาก Short ก็ได้ (โฟลเดอร์ย่อยอย่าง _Old_Versions นับเป็นของงานเดียวกัน) */
  async function folderOf(projectPath) {
    let dir = projectPath ? path.dirname(path.resolve(projectPath)) : projectsDir;
    if (projectPath && !fs.existsSync(dir)) throw new Error('ไม่พบโฟลเดอร์ของโปรเจกต์นี้ ตรวจว่า NAS ต่ออยู่');
    while (isOld(path.basename(dir))) dir = path.dirname(dir);
    if (isShorts(dir)) return dir;
    const parent = path.dirname(dir);
    if (path.basename(parent) === SHORTS) return parent; // อยู่ในหมวด
    const trip = path.basename(dir) === LONG ? parent : dir;
    const names = (await entries(trip)).filter((e) => e.isDirectory()).map((e) => e.name);
    return path.join(trip, names.includes(OLD_SHORTS) && !names.includes(SHORTS) ? OLD_SHORTS : SHORTS);
  }

  /** โฟลเดอร์ Shorts ของทริปอื่นในกลุ่มเดียวกัน (เลข Short ของช่องนับต่อกันข้ามทริป) */
  async function otherTrips(dir) {
    const [group] = path.relative(projectsRoot, dir).split(path.sep);
    if (group === '..') return []; // งานในเครื่อง ไม่ได้อยู่ใต้โฟลเดอร์โปรเจกต์
    const walk = async (at, deeper) => {
      const inside = (await foldersIn(at)).filter((name) => name !== LONG).map((name) => path.join(at, name));
      const found = await Promise.all(inside.map((d) => (isShorts(d) ? [d] : deeper ? walk(d, deeper - 1) : [])));
      return found.flat();
    };
    return (await walk(path.join(projectsRoot, group), 2)).filter((d) => d !== dir);
  }

  /** อ่านโปรเจกต์ของ Shorts (ใหม่สุดก่อน) · here = ของทริปนี้ */
  const readShorts = (files, here) =>
    files
      .flatMap(({ name, file, category }) => {
        const project = readProjectFile(file);
        if (!project || project.sequence.height <= project.sequence.width) return [];
        return [{ name: name.slice(0, -EXT.length), category, here, modifiedAt: fs.statSync(file).mtimeMs, project }];
      })
      .sort((x, y) => y.modifiedAt - x.modifiedAt);

  /** ปุ่มติดตามของช่อง: ภาพโปร่งใสที่เบราว์เซอร์เล่นได้ (.webm) กับเสียงจากไฟล์ต้นฉบับ (.mov) */
  async function subscribeButton() {
    const dir = path.join(assetsDir, 'May2Go_Brand');
    const files = (await orNone(entries(dir))).map((e) => e.name).filter((n) => /subscribe.*9x16/i.test(n));
    const [picture, sound] = [/\.webm$/i, /\.mov$/i].map((ext) => files.find((n) => ext.test(n)));
    if (!picture || !sound) return null;
    const [video, audio] = await Promise.all([picture, sound].map((n) => probeMedia(path.join(dir, n))));
    return { video, audio };
  }

  return {
    /**
     * Shorts ที่ทำไว้แล้ว (ของทริปนี้ก่อน ตามด้วยเลขใกล้กันของทริปอื่น) เพลงในคลัง และปุ่มติดตาม
     * lastNumber = เลข Short มากสุดของช่อง · categories = หมวดที่เลือกเก็บได้ (00_Shared เป็นของใช้ร่วม ไม่ใช่หมวด)
     */
    async context({ projectPath }) {
      const dir = await folderOf(projectPath);
      const mine = await filesIn(dir);
      const trips = await otherTrips(dir);
      const others = (await Promise.all(trips.map((d) => orNone(filesIn(d))))).flat();
      const lastNumber = Math.max(0, ...[...mine, ...others].map((f) => shortNumber(f.name)));
      const current = (f) => !f.old && f.name.endsWith(EXT);
      const shorts = [
        ...readShorts(mine.filter(current), true),
        ...readShorts(others.filter((f) => current(f) && shortNumber(f.name) > Math.max(0, lastNumber - NEIGHBOURS)), false),
      ];
      const sorted = path.basename(dir) === SHORTS ? [dir, ...trips].filter((d) => path.basename(d) === SHORTS) : []; // แบบเดิมไม่แยกหมวด
      const folders = (await Promise.all(sorted.map(foldersIn))).flat().map((name) => name.normalize('NFC'));
      const categories = [...new Set(folders)].filter((name) => !name.startsWith('00_')).sort();
      const songFolders = (await orNone(entries(musicDir))).filter((e) => e.isDirectory());
      const library = await Promise.all(
        songFolders.map(async (folder) =>
          (await orNone(entries(path.join(musicDir, folder.name))))
            .filter((e) => e.isFile() && /\.(mp3|m4a|wav|aac)$/i.test(e.name))
            .map((e) => ({ folder: folder.name.normalize('NFC'), name: e.name.normalize('NFC'), path: path.join(musicDir, folder.name, e.name) }))
        )
      );
      return { dir, shorts, lastNumber, categories, songs: library.flat(), subscribe: await subscribeButton() };
    },

    /** ข้อมูลเพลงพร้อมความดังเฉลี่ย (LUFS แบบโมโน วัดท่อนที่จะใช้จริง) */
    async song({ path: requested }) {
      const file = path.resolve(String(requested));
      if (!file.startsWith(musicDir + path.sep)) throw new Error('เลือกได้เฉพาะเพลงในคลัง');
      if (!songs.has(file)) {
        const { stderr } = await execFileAsync('ffmpeg', ['-hide_banner', '-nostats', '-ss', '4', '-t', '60', '-i', file, '-vn', '-ac', '1', '-af', 'ebur128', '-f', 'null', '-'], { maxBuffer: 1 << 26 });
        const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(stderr.slice(stderr.lastIndexOf('Summary:')))?.[1]);
        if (!(lufs > -70)) throw new Error('วัดความดังเพลงนี้ไม่ได้');
        songs.set(file, { asset: await probeMedia(file), lufs });
      }
      return songs.get(file);
    },

    /** พาดหัวสองบรรทัดที่ AI ในเครื่องเสนอ · examples = พาดหัวที่ช่องใช้จริง */
    async headlines({ title = '', lines = [], examples = [] }) {
      const script = lines.join('\n').slice(0, 2600);
      const prompt = `คุณช่วยตั้งพาดหัวบนจอของคลิปสั้นแนวตั้ง
พาดหัวมี 2 บรรทัด บรรทัดละไม่เกิน 26 ตัวอักษร บรรทัดแรกบอกเรื่อง บรรทัดที่สองเป็นคำถามที่คลิปนี้ตอบ ใช้คำง่าย ๆ ห้ามแต่งข้อมูลที่ไม่มีในบทพูด
${examples.length ? `\nตัวอย่างพาดหัวที่ช่องนี้ใช้จริง:\n${examples.slice(0, 10).map((e) => `- ${e.replace(/\s*\n\s*/g, ' / ')}`).join('\n')}\n` : ''}
บทพูดของคลิปใหม่${title ? ` (หัวข้อ: ${title})` : ''}:
${script}

ตอบเป็น JSON เท่านั้น: {"headlines": ["บรรทัดแรก / บรรทัดที่สอง", ...]} เสนอ 4 แบบที่ต่างกัน`;
      const { headlines } = await aiGenerateJson(prompt, { temperature: 0.5, numPredict: 400, timeoutMs: 60000 }).catch(() => {
        throw new Error('AI ในเครื่องไม่ตอบ เปิด Ollama แล้วลองใหม่ หรือพิมพ์พาดหัวเอง');
      });
      return { headlines: tidyHeadlines(Array.isArray(headlines) ? headlines : [], [title, script].join('\n')) };
    },

    /**
     * สร้างไฟล์ใหม่ในหมวดที่เลือก ไม่เขียนทับไฟล์ที่มีอยู่
     * ชื่อที่เคยใช้ได้เลขเวอร์ชันถัดจากเลขมากสุดที่เคยมี นับรวมไฟล์ที่ย้ายเข้า _Old_Versions แล้ว
     */
    async create({ projectPath, name, category, data }) {
      if (!Array.isArray(data?.clips) || !data.clips.length) throw new Error('ไม่มีคลิปใน Short นี้');
      const clean = plainName(name);
      if (!clean) throw new Error('ตั้งชื่อก่อน');
      const root = await folderOf(projectPath);
      const dir = path.join(root, plainName(category).replace(/^[._]+/, ''));
      const [base, asked] = splitVersion(clean);
      const versions = (await filesIn(root))
        .filter((f) => f.name.endsWith(EXT))
        .map((f) => splitVersion(f.name.slice(0, -EXT.length)))
        .filter(([same]) => same === base)
        .map(([, version]) => version || 1); // ไฟล์แรกบางไฟล์ไม่มี _v1
      fs.mkdirSync(dir, { recursive: true });
      for (let version = Math.max(asked, ...versions.map((v) => v + 1), 1); ; version++) {
        const finalName = `${base}_v${version}`;
        const filePath = path.join(dir, finalName + EXT);
        const text = JSON.stringify({ ...data, sequence: { ...data.sequence, name: finalName } }, null, 2);
        try {
          fs.writeFileSync(filePath, text, { flag: 'wx' });
        } catch (err) {
          if (err.code === 'EEXIST') continue;
          throw err;
        }
        return { filePath, name: finalName };
      }
    },
  };
}

/** ตัดอักขระที่ใช้ในชื่อไฟล์ไม่ได้ */
const plainName = (name) => String(name ?? '').normalize('NFC').replace(/[/\\:*?"<>|\p{Cc}]/gu, '').replace(/^\.+/, '').trim().slice(0, 80);

/** เหลือเฉพาะพาดหัวที่ใช้ได้: ไม่ยาวเกินจอ ไม่ซ้ำ และไม่มีตัวเลขที่ไม่ได้พูดในคลิป (AI ชอบแต่งเอง) */
export function tidyHeadlines(raw, known) {
  const numbers = new Set((known.replace(/(\d),(?=\d)/g, '$1').match(/\d+(\.\d+)?/g) ?? []).concat(wordNumbers(known)));
  const width = (s) => s.replace(/\p{M}/gu, '').length;
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const lines = item.split(/\s*(?:\/|\n)\s*/).map((l) => l.replace(/^[-–•"“\s]+|["”\s]+$/g, '')).filter(Boolean);
    if (!lines.length || lines.length > 2 || lines.some((l) => width(l) > 30)) continue;
    const text = lines.join('\n');
    if ((text.replace(/(\d),(?=\d)/g, '$1').match(/\d+(\.\d+)?/g) ?? []).some((n) => !numbers.has(n))) continue;
    if (!out.includes(text)) out.push(text);
  }
  return out;
}

const DIGITS = { หนึ่ง: '1', สอง: '2', สาม: '3', สี่: '4', ห้า: '5', หก: '6', เจ็ด: '7', แปด: '8', เก้า: '9', สิบ: '10' };
const wordNumbers = (text) => Object.entries(DIGITS).filter(([word]) => text.includes(word)).map(([, digit]) => digit);
