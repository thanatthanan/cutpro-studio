// ============================================================
// เก็บรุ่นเก่าของคลิปเข้า _Old_Versions: ไฟล์งาน วิดีโอ พรีวิว ซับ ปก และแคปชัน ทั้งฝั่งโปรเจกต์และฝั่ง Export
// ตามกติกาบน NAS: เทียบเลขแยกตามชนิดไฟล์ (คลิป v6 ปกล่าสุด v2 = ปก v2 อยู่ที่เดิม) ย้ายเมื่อเปิดตัวใหม่ได้แล้วเท่านั้น
// ย้ายอย่างเดียว ไม่ลบ ไม่ทับ · ไฟล์ที่แผนโพสต์พูดถึงอาจตั้งเวลาไว้ จึงไม่ย้ายจนกว่าผู้ใช้จะเลือกเอง
// ============================================================
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { clipsIn, filesOf, isCaption, isCover, names, plainName, PROJECT, projectDirOf, VIDEO } from './clipFiles.mjs';
import { matchingExportDir } from './lastFolders.mjs';
import { parseProject, readProjectText } from './projectFile.mjs';
import { isOldVersion, OLD_VERSIONS, splitVersion, versionOf } from './versions.mjs';

const execFileAsync = promisify(execFile);
const JUST_NOW = 30 * 60_000;
const TYPES = { project: 'ไฟล์งาน', video: 'วิดีโอ', preview: 'พรีวิว', subtitles: 'ซับ', cover: 'ปก', caption: 'แคปชัน' };
const nfc = (s) => s.normalize('NFC');
const inside = (file, dir) => file.startsWith(dir + path.sep);
/** ปกแบบ A/B ใช้เลขเดียวกัน (_v3A, _v3B) */
const versionIn = (name) => Number(/_v(\d+)[A-Z]?(?=[._]|$)/.exec(name)?.[1] ?? 1);

const typeOf = (name) => (PROJECT.test(name) ? 'project' : /_PREVIEW\.\w+$/i.test(name) ? 'preview' : VIDEO.test(name) ? 'video' : /\.srt$/i.test(name) ? 'subtitles' : null);

/** projectsDir, exportsDir = 02_Projects และ 04_Exports บน NAS · keepOut = โฟลเดอร์ที่งานอื่นใช้ร่วม ไม่ย้ายอะไรในนั้น */
export function createOldFiles({ projectsDir, exportsDir, keepOut = [] }) {
  /** โฟลเดอร์งานและโฟลเดอร์ Export ของคลิป จากไฟล์ไหนของคลิปก็ได้ */
  function placesOf(file) {
    const at = isOldVersion(file) ? path.dirname(path.dirname(file)) : path.dirname(file);
    const here = path.join(at, path.basename(file));
    const [base] = splitVersion(plainName(file).replace(/_PREVIEW$/i, ''));
    if (!inside(file, exportsDir)) return { base, dirs: [at, matchingExportDir(here, projectsDir, exportsDir)].filter(Boolean) };
    const root = projectDirOf(here, projectsDir, exportsDir);
    // ทริปที่วางวิดีโอไว้ในโฟลเดอร์ทริปเลย ไฟล์งานอยู่ลึกลงไปอีก
    const holds = (dir, depth) => {
      const list = names(dir);
      if (list.some((n) => PROJECT.test(n) && versionOf(n, base))) return dir;
      for (const n of depth ? list : []) {
        const deeper = !/^[._@#]|\.\w{2,5}$/.test(n) && holds(path.join(dir, n), depth - 1);
        if (deeper) return deeper;
      }
      return null;
    };
    return { base, dirs: [root && holds(root, 2), at].filter(Boolean) };
  }

  /** ไฟล์ของคลิปในโฟลเดอร์หนึ่ง แยกเป็นชุดที่แทนกันได้ → [{ type, files: [{ name, version }] }] */
  function setsIn(dir, base, single) {
    const sets = new Map();
    const put = (key, type, name, version) => {
      if (!sets.has(key)) sets.set(key, { type, files: [] });
      sets.get(key).files.push({ name, version });
    };
    for (const name of names(dir)) {
      const version = versionOf(name, base);
      const type = version && typeOf(name);
      if (type) put(nfc(name).slice(base.length).replace(/^_v\d+/, ''), type, name, version);
    }
    const clips = clipsIn(dir, true);
    const words = (name) => plainName(name).toLowerCase().split('_');
    // ต้องขึ้นต้นเหมือนกันอย่างน้อยสองคำ เช่น Short_08 คำแรกคำเดียวอาจเป็นของคลิปอื่นที่ยังไม่มีไฟล์ในโฟลเดอร์นี้
    const close = (name) => single || words(name).slice(0, 2).join() === words(base).slice(0, 2).join();
    const own = (fits) => filesOf({ base, kind: single ? 'affiliate' : '' }, dir, fits, clips).filter((f) => close(f.name));
    const covers = own(isCover);
    const shape = (name) => /(?<!\d)\d{1,2}x\d{1,2}(?!\d)/.exec(name)?.[0] ?? '';
    const shapes = new Set(covers.map((f) => shape(f.name)).filter(Boolean));
    for (const { name } of covers) put(`cover ${shapes.size > 1 ? shape(name) : ''}`, 'cover', name, versionIn(name));
    for (const { name } of own(isCaption)) put(`caption ${/caption|metadata|แคปชัน/i.exec(name)[0].toLowerCase()}`, 'caption', name, versionIn(name));
    return { sets: [...sets.values()], many: single && clips.length > 1 };
  }

  /** ข้อความในแผนโพสต์ แยกเป็นบรรทัด: แผนหลักของช่อง และบันทึกการโพสต์ของทริป */
  function plansFor(dirs) {
    const root = path.dirname(projectsDir);
    const files = names(root).filter((n) => /MASTER_PLAN.*\.md$/i.test(n)).map((n) => path.join(root, n));
    for (const dir of dirs) for (const up of [dir, path.dirname(dir)]) {
      const shared = path.join(up, '00_Shared');
      files.push(...names(shared).filter((n) => /posting.*\.md$/i.test(n)).map((n) => path.join(shared, n)));
    }
    return [...new Set(files)].flatMap((f) => nfc(fs.readFileSync(f).toString('utf8')).split('\n'));
  }
  /** แผนพูดถึงไฟล์นี้ตรง ๆ หรือพูดถึงเลขคลิปกับเลขเวอร์ชันในบรรทัดเดียวกัน (`018` v5) */
  function isPlanned(lines, name, version, tag) {
    const stem = nfc(name).replace(/(\.cutpro)?\.\w+$/, '');
    const number = new RegExp(`(?<![\\w])v${version}(?!\\d)`, 'i');
    return lines.some((l) => l.includes(stem) || (tag && tag.test(l) && number.test(l)));
  }

  async function opens(file, type) {
    try {
      if (!fs.statSync(file).size) return false;
      if (type === 'project') return Array.isArray(parseProject(readProjectText(file)).clips);
      if (type !== 'video' && type !== 'preview') return true;
      const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 30_000 });
      return Number(stdout) > 0;
    } catch {
      return false;
    }
  }

  /**
   * รุ่นเก่าของคลิปที่ยังไม่ได้เก็บ · file = วิดีโอหรือไฟล์โปรเจกต์ของคลิป · openFile = ไฟล์ที่แท็บนี้เปิดอยู่
   * → { clip, product: เลขสินค้าหรือ null, items: [{ file, name, type, version, newest, why, locked }] }
   * why = เหตุผลที่ไม่ย้ายให้เอง (null = ย้ายได้เลย) · locked = ย้ายไม่ได้ แม้ผู้ใช้เลือก
   */
  async function find(file, { openFile = null } = {}) {
    if (!file || (!VIDEO.test(file) && !PROJECT.test(file))) throw new Error('ใช้ได้กับวิดีโอที่ Export แล้ว (.mp4) หรือไฟล์โปรเจกต์ (.cutpro.json)');
    file = path.resolve(file);
    if (!fs.existsSync(path.dirname(file))) throw new Error(`ไม่พบโฟลเดอร์ของ ${path.basename(file)}`);
    const { base, dirs } = placesOf(file);
    if (keepOut.some((dir) => inside(file, dir))) return { clip: base, items: [] };
    // โฟลเดอร์สินค้าและโฟลเดอร์แอนิเมชันเป็นของคลิปเดียว ชื่อปกกับแคปชันไม่ต้องขึ้นต้นเหมือนคลิป
    const own = /\/(?:02_Affiliate_Reviews|05_Animation\/[^/]+)\/(\d{3})_[^/]+\//.exec(nfc(file))?.[1] ?? null;
    const short = /^Short[_ -]*(\d+)/i.exec(base)?.[1];
    const tag = own ? new RegExp(`(?<!\\d)${own}(?!\\d)`) : short ? new RegExp(`Short[_ -]*0*${Number(short)}(?!\\d)`, 'i') : null;
    const lines = plansFor(dirs);
    const items = [];
    for (const dir of new Set(dirs)) {
      const { sets, many } = setsIn(dir, base, Boolean(own));
      for (const { type, files } of sets) {
        const highest = Math.max(...files.map((f) => f.version));
        const old = files.filter((f) => f.version < highest);
        if (!old.length) continue;
        const newest = files.find((f) => f.version === highest).name;
        const ready = await opens(path.join(dir, newest), type);
        for (const { name, version } of old) {
          const at = path.join(dir, name);
          const locked = !ready ? `เปิด ${newest} ไม่ได้ จึงยังไม่ย้ายรุ่นนี้`
            : fs.existsSync(path.join(dir, OLD_VERSIONS, name)) ? `ใน ${OLD_VERSIONS} มีชื่อนี้แล้ว`
              : openFile && nfc(path.resolve(openFile)) === nfc(at) ? 'เปิดอยู่ในแท็บนี้'
                : null;
          const why =
            locked ??
            (isPlanned(lines, name, version, type === 'video' || type === 'cover' || type === 'caption' ? tag : null) ? 'แผนโพสต์พูดถึงรุ่นนี้ อาจตั้งเวลาไว้'
              : many && (type === 'cover' || type === 'caption') ? 'โฟลเดอร์นี้มีหลายคลิป อาจเป็นของคลิปอื่น'
                : (type === 'project' || type === 'caption') && Date.now() - fs.statSync(at).mtimeMs < JUST_NOW ? 'เพิ่งถูกแก้'
                  : null);
          items.push({ file: at, name: nfc(name), type, label: TYPES[type], place: inside(at, exportsDir) ? 'Export' : 'โปรเจกต์', version, newest: nfc(newest), why, locked: Boolean(locked) });
        }
      }
    }
    return { clip: base, product: nfc(file).includes('/02_Affiliate_Reviews/') ? Number(own) || null : null, items };
  }

  return {
    find,

    /** ย้าย · only = ที่อยู่ไฟล์ที่ผู้ใช้เลือก (ไม่ใส่ = ทุกไฟล์ที่ไม่มีเหตุผลให้รอ) → { clip, moved: [item], left: [item ที่มี why] } */
    async move(file, { only = null, openFile = null } = {}) {
      const { clip, product, items } = await find(file, { openFile });
      const [moved, left] = [[], []];
      for (const item of items) {
        if (item.locked || (only ? !only.includes(item.file) : item.why)) {
          left.push(item);
          continue;
        }
        const to = path.join(path.dirname(item.file), OLD_VERSIONS, path.basename(item.file));
        try {
          fs.mkdirSync(path.dirname(to), { recursive: true });
          if (fs.existsSync(to)) throw new Error(`ใน ${OLD_VERSIONS} มีชื่อนี้แล้ว`);
          fs.renameSync(item.file, to);
          moved.push({ ...item, file: to, why: null });
        } catch (err) {
          left.push({ ...item, why: `ย้ายไม่ได้ (${err.code || err.message})` });
        }
      }
      return { clip, product, moved, left };
    },
  };
}
