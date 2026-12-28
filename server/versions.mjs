// ============================================================
// บันทึกงานเป็นเวอร์ชันถัดไป แล้วเก็บรุ่นเก่าเข้า _Old_Versions ตามกติกาบน NAS
// เลขถัดไป = เลขมากสุดที่เคยมี + 1 · ไม่เขียนทับ ไม่ลบ · ย้ายรุ่นเก่าเมื่ออ่านไฟล์ใหม่กลับมาได้ครบแล้วเท่านั้น
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { createProjectFile, readProjectText } from './projectFile.mjs';

const EXT = '.cutpro.json';
export const OLD_VERSIONS = '_Old_Versions';
/** เป็นรุ่นเก่าที่เก็บเข้า _Old_Versions แล้วหรือไม่ */
export const isOldVersion = (filePath) => path.basename(path.dirname(path.resolve(filePath))) === OLD_VERSIONS;
export const NO_FOLDER = 'ไม่พบโฟลเดอร์ของงานนี้ ตรวจว่า NAS ต่ออยู่ และโฟลเดอร์ไม่ได้เปลี่ยนชื่อ';
const JUST_NOW = 30 * 60_000; // ไฟล์อื่นที่เพิ่งแก้ อาจมีแท็บหรือแชตอื่นทำอยู่ ยังไม่ย้าย

/** "Short_05_ชาร์จบ้าน_v2" → ['Short_05_ชาร์จบ้าน', 2] (ไม่มี _v = 0) · _V23 ตัวใหญ่คือชื่อรุ่นสินค้า ไม่ใช่เวอร์ชัน */
export function splitVersion(name) {
  const [, base, version = 0] = /^(.*?)(?:_v(\d+))?$/s.exec(name);
  return [base, Number(version)];
}

/** คลิปของไฟล์โปรเจกต์ · ไฟล์ใน _Old_Versions เป็นของโฟลเดอร์ข้างบน · version 0 = ชื่อไฟล์ไม่มีเลข */
export function clipOf(filePath) {
  const at = path.dirname(path.resolve(filePath));
  const [base, version] = splitVersion(path.basename(filePath).normalize('NFC').replace(/(\.cutpro)?\.json$/i, ''));
  return { dir: isOldVersion(filePath) ? path.dirname(at) : at, base, version };
}

/** ชื่อไฟล์ในโฟลเดอร์ · ยังไม่มีโฟลเดอร์ = [] · NAS สะดุด = แจ้งข้อผิดพลาด (อย่าเข้าใจว่ายังไม่เคยมีเลขนั้น) */
export function namesIn(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/** เลขเวอร์ชันของไฟล์ที่เป็นของคลิป base ไม่ว่าชนิดไหน: X_v3.mp4 และ X_v3_PREVIEW.mp4 = 3, X.cutpro.json = 1, ของคลิปอื่น = 0 */
export function versionOf(fileName, base) {
  const name = fileName.normalize('NFC');
  const rest = name.startsWith(base) && /^(?:_v(\d+)(?=[._]|$)|(?:\.cutpro)?\.\w+$)/.exec(name.slice(base.length));
  return rest ? Number(rest[1] ?? 1) : 0;
}

/** เลขมากสุดที่คลิป base เคยมีในโฟลเดอร์เหล่านี้ นับที่เก็บเข้า _Old_Versions ด้วย · 0 = ยังไม่เคยมี */
export const highestVersion = (base, dirs) =>
  Math.max(0, ...dirs.flatMap((dir) => [dir, path.join(dir, OLD_VERSIONS)]).flatMap((d) => namesIn(d).map((n) => versionOf(n, base))));

/**
 * exportDir = โฟลเดอร์วิดีโอของงานนี้ นับเลขด้วย ชื่อวิดีโอของเวอร์ชันใหม่จะได้ไม่ชนของเก่า
 * → { dir, base, number: เลขที่จะได้, current: ไฟล์โปรเจกต์ของคลิปนี้ที่อยู่นอก _Old_Versions, newer: ตัวที่ใหม่กว่าไฟล์ที่เปิดอยู่ หรือ null }
 */
export function planNextVersion(filePath, exportDir = null) {
  const { dir, base, version } = clipOf(filePath);
  if (!fs.existsSync(dir)) throw new Error(NO_FOLDER);
  const opened = version || 1; // ไฟล์แรกบางไฟล์ไม่มี _v1
  const number = Math.max(opened, highestVersion(base, exportDir ? [dir, exportDir] : [dir])) + 1;
  const here = path.resolve(filePath).normalize('NFC');
  const current = namesIn(dir)
    .map((n) => ({ file: path.join(dir, n), opened: path.join(dir, n).normalize('NFC') === here }))
    .filter(({ file, opened }) => (opened || file.toLowerCase().endsWith(EXT)) && clipOf(file).base === base)
    .map((p) => {
      const own = clipOf(p.file).version;
      return { ...p, name: own ? `${base}_v${own}` : base, version: own || 1, modifiedAt: fs.statSync(p.file).mtimeMs };
    })
    .sort((a, b) => b.version - a.version);
  return { dir, base, number, current, newer: current.find((p) => !p.opened && p.version >= opened) ?? null };
}

/**
 * data = งานในแท็บ · filePath = ไฟล์ที่งานนี้เปิดมา · isMine(เนื้อไฟล์) = ไฟล์นั้นยังเป็นฉบับที่แท็บนี้เปิดหรือเซฟไว้
 * mayMove = false เมื่อไฟล์อยู่ในคลังที่งานอื่นใช้ร่วม
 * → { filePath, name, data, text, moved: [ชื่อ], left: [{ name, why }] }
 */
export function saveNextVersion({ data, filePath, isMine, exportDir = null, mayMove = true }) {
  const { dir, base, number: first, current } = planNextVersion(filePath, exportDir);
  let saved = null;
  for (let number = first; !saved; number++) {
    const name = `${base}_v${number}`;
    const next = withVersion(data, base, number);
    const text = JSON.stringify(next, null, 2);
    const file = path.join(dir, name + EXT);
    if (createProjectFile(file, text)) saved = { filePath: file, name, data: next, text };
  }

  const [moved, left] = [[], []];
  for (const old of current) {
    const why = mayMove ? moveToOld(dir, old, isMine) : 'อยู่ในคลังที่งานอื่นใช้ร่วม';
    if (why) left.push({ name: old.name, why });
    else moved.push(old.name);
  }
  return { ...saved, moved, left };
}

/** ชื่อซีเควนซ์ที่มีเลขเวอร์ชัน หรือชื่อเดียวกับไฟล์ ต้องได้เลขใหม่ด้วย เพราะเป็นชื่อเริ่มต้นตอน Export */
function withVersion(data, base, number) {
  const old = data.sequence?.name;
  if (!old) return data;
  const name = old.normalize('NFC') === base ? `${base}_v${number}` : old.replace(/([_ ]v)\d+$/, (_, mark) => mark + number);
  return { ...data, sequence: { ...data.sequence, name } };
}

/** null = ย้ายแล้ว · ข้อความ = เหตุผลที่ปล่อยไว้ที่เดิม */
function moveToOld(dir, { file, modifiedAt, opened }, isMine) {
  if (opened) {
    try {
      if (!isMine(readProjectText(file))) return 'ถูกแก้จากที่อื่นหลังจากแท็บนี้เปิด';
    } catch {
      return 'อ่านไฟล์นี้ไม่ได้';
    }
  } else if (Date.now() - modifiedAt < JUST_NOW) return 'เพิ่งถูกแก้จากที่อื่น';
  const to = path.join(dir, OLD_VERSIONS, path.basename(file));
  if (fs.existsSync(to)) return `ใน ${OLD_VERSIONS} มีชื่อนี้แล้ว`;
  try {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(file, to);
    return null;
  } catch (err) {
    return `ย้ายไม่ได้ (${err.code || err.message})`;
  }
}
