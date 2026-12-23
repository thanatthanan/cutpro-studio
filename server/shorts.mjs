// ทำ Shorts จากคลิปยาว: อ่าน Shorts ที่ทำไว้แล้วในโฟลเดอร์เดียวกัน เตรียมเพลงและปุ่มติดตาม ให้ AI คิดพาดหัว แล้วสร้างไฟล์โปรเจกต์ใหม่
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { aiGenerateJson } from './autoDraft.mjs';
import { readProjectFile } from './insertProject.mjs';

const execFileAsync = promisify(execFile);
const EXT = '.cutpro.json';

/** ไฟล์และโฟลเดอร์ที่มองเห็น ([] ถ้าโฟลเดอร์ยังไม่มีหรือ NAS หลุด) */
function entries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.') && !e.name.startsWith('#') && !e.name.startsWith('@'));
  } catch {
    return [];
  }
}

export function createShorts({ assetsDir, projectsDir, probeMedia }) {
  const musicDir = path.join(assetsDir, 'Music & SFX');
  const songs = new Map(); // path → { asset, lufs }

  /** โฟลเดอร์ Shorts ข้างไฟล์คลิปยาว (โฟลเดอร์ย่อยอย่าง _Old_Versions นับเป็นของงานเดียวกัน) */
  function folderOf(projectPath) {
    let dir = projectPath ? path.dirname(path.resolve(projectPath)) : projectsDir;
    while (path.basename(dir).startsWith('_')) dir = path.dirname(dir);
    return path.basename(dir) === 'Shorts' ? dir : path.join(dir, 'Shorts');
  }

  /** ปุ่มติดตามของช่อง: ภาพโปร่งใสที่เบราว์เซอร์เล่นได้ (.webm) กับเสียงจากไฟล์ต้นฉบับ (.mov) */
  async function subscribeButton() {
    const dir = path.join(assetsDir, 'May2Go_Brand');
    const files = entries(dir).map((e) => e.name).filter((n) => /subscribe.*9x16/i.test(n));
    const [picture, sound] = [/\.webm$/i, /\.mov$/i].map((ext) => files.find((n) => ext.test(n)));
    if (!picture || !sound) return null;
    const [video, audio] = await Promise.all([picture, sound].map((n) => probeMedia(path.join(dir, n))));
    return { video, audio };
  }

  return {
    /** Shorts ที่ทำไว้แล้วของคลิปยาวนี้ (ใหม่สุดก่อน) เพลงในคลัง และปุ่มติดตาม */
    async context({ projectPath }) {
      const dir = folderOf(projectPath);
      const shorts = entries(dir)
        .filter((e) => e.isFile() && e.name.endsWith(EXT))
        .flatMap(({ name }) => {
          const project = readProjectFile(path.join(dir, name));
          if (!project || project.sequence.height <= project.sequence.width) return [];
          return [{ name: name.slice(0, -EXT.length).normalize('NFC'), modifiedAt: fs.statSync(path.join(dir, name)).mtimeMs, project }];
        })
        .sort((x, y) => y.modifiedAt - x.modifiedAt);
      const library = entries(musicDir)
        .filter((e) => e.isDirectory())
        .flatMap((folder) =>
          entries(path.join(musicDir, folder.name))
            .filter((e) => e.isFile() && /\.(mp3|m4a|wav|aac)$/i.test(e.name))
            .map((e) => ({ folder: folder.name.normalize('NFC'), name: e.name.normalize('NFC'), path: path.join(musicDir, folder.name, e.name) }))
        );
      return { dir, shorts, songs: library, subscribe: await subscribeButton() };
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

    /** สร้างไฟล์ใหม่ในโฟลเดอร์ Shorts · ชื่อซ้ำได้เลขเวอร์ชันถัดไป ไม่เขียนทับไฟล์ที่มีอยู่ */
    create({ projectPath, name, data }) {
      if (!Array.isArray(data?.clips) || !data.clips.length) throw new Error('ไม่มีคลิปใน Short นี้');
      const clean = String(name ?? '').normalize('NFC').replace(/[/\\:*?"<>|\p{Cc}]/gu, '').replace(/^\.+/, '').trim().slice(0, 80);
      if (!clean) throw new Error('ตั้งชื่อก่อน');
      const dir = folderOf(projectPath);
      fs.mkdirSync(dir, { recursive: true });
      const [, base, first] = /^(.*?)(?:_v(\d+))?$/s.exec(clean);
      for (let version = Number(first ?? 1); ; version++) {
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
