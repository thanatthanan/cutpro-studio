// ============================================================
// สำเนาของไฟล์โปรเจกต์ใน Mac เก็บทุกครั้งที่เปิดหรือเซฟ
// ใช้เมื่อไฟล์บน NAS เปิดไม่ได้ หรืออยากกลับไปก่อนที่จะเซฟทับ
//   .cache/copies/<ชื่อคลิป>_<รหัส>/v3_2026-12-24_13-40-05.cutpro.json   ไฟล์โปรเจกต์ปกติ เปิดเองได้ (v0 = ชื่อไฟล์ไม่มีเลข)
//   .cache/copies/<ชื่อคลิป>_<รหัส>/about.json                           คลิปนี้อยู่โฟลเดอร์ไหน
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseProject, readProjectText, writeFileAtomic } from './projectFile.mjs';
import { clipOf, OLD_VERSIONS } from './versions.mjs';

const EXT = '.cutpro.json';
const KEEP = 20; // ต่อคลิป นอกนั้นเหลือเฉพาะครั้งสุดท้ายของแต่ละเวอร์ชัน
const NAME = /^v(\d+)_(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)-(\d\d)\.cutpro\.json$/;

const two = (n) => String(n).padStart(2, '0');
/** เวลาในชื่อไฟล์เป็นเวลาของเครื่อง อ่านจาก Finder ได้เลย */
const stamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
};

const namesIn = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return []; // ยังไม่เคยเก็บ
  }
};

export function createCopies(root) {
  const folderOf = ({ dir, base }) => {
    const code = crypto.createHash('md5').update(`${dir.normalize('NFC')}/${base}`).digest('hex').slice(0, 8);
    return path.join(root, `${[...base].slice(0, 60).join('')}_${code}`);
  };
  const about = (folder) => {
    try {
      const { dir, base } = JSON.parse(fs.readFileSync(path.join(folder, 'about.json'), 'utf8'));
      return typeof dir === 'string' && typeof base === 'string' ? { dir, base } : null;
    } catch {
      return null;
    }
  };
  /** สำเนาในโฟลเดอร์ของคลิป ใหม่สุดก่อน */
  const copiesIn = (folder) =>
    namesIn(folder)
      .flatMap((file) => {
        const m = NAME.exec(file);
        return m ? [{ file, version: Number(m[1]), savedAt: new Date(`${m[2]}T${m[3]}:${m[4]}:${m[5]}`).getTime() }] : [];
      })
      .sort((a, b) => b.savedAt - a.savedAt || b.version - a.version);
  const nameOf = (base, version) => (version ? `${base}_v${version}` : base);

  function prune(folder) {
    const seen = new Set();
    copiesIn(folder).forEach(({ file, version }, i) => {
      if (i >= KEEP && seen.has(version)) fs.rmSync(path.join(folder, file), { force: true });
      seen.add(version);
    });
  }

  return {
    /** text = เนื้อไฟล์ที่เพิ่งเปิดหรือเซฟ (ไม่ใส่ = ที่อยู่บนดิสก์ตอนนี้) · เก็บไม่ได้ (เช่นดิสก์เต็ม) ต้องไม่ทำให้การเปิดหรือเซฟล้ม */
    keep(filePath, text = null) {
      try {
        if (text === null) parseProject((text = readProjectText(filePath))); // ไฟล์ที่เนื้อไม่ครบ ไม่ต้องเก็บ
        const clip = clipOf(filePath);
        const folder = folderOf(clip);
        const last = copiesIn(folder).find((c) => c.version === clip.version);
        if (last && readProjectText(path.join(folder, last.file)) === text) return;
        fs.mkdirSync(folder, { recursive: true });
        if (!about(folder)) writeFileAtomic(path.join(folder, 'about.json'), JSON.stringify({ dir: clip.dir, base: clip.base }));
        writeFileAtomic(path.join(folder, `v${clip.version}_${stamp(fs.statSync(filePath).mtimeMs)}${EXT}`), text);
        prune(folder);
      } catch (err) {
        console.warn('เก็บสำเนาโปรเจกต์ไม่ได้:', err.message);
      }
    },

    /** สำเนาทุกเวอร์ชันของคลิปเดียวกับ filePath ใหม่สุดก่อน */
    list(filePath) {
      const clip = clipOf(filePath);
      const folder = folderOf(clip);
      const items = copiesIn(folder).flatMap(({ file, version, savedAt }) => {
        try {
          const text = readProjectText(path.join(folder, file));
          const { clips, sequence } = parseProject(text);
          return [{
            id: `${path.basename(folder)}/${file}`,
            name: nameOf(clip.base, version),
            savedAt,
            clipCount: clips.length,
            duration: Math.max(0, ...clips.map((c) => c.startTime + c.duration)),
            vertical: (sequence?.height || 0) > (sequence?.width || 0),
            text,
          }];
        } catch {
          return [];
        }
      });
      return { id: path.basename(folder), items };
    },

    /** คลิปทั้งหมดที่มีสำเนา ใหม่สุดก่อน · filePath ใช้เรียก list ของคลิปนั้น */
    clips() {
      return namesIn(root)
        .flatMap((id) => {
          const folder = path.join(root, id);
          const clip = about(folder);
          const [latest, ...older] = clip ? copiesIn(folder) : [];
          if (!latest) return [];
          const filePath = path.join(clip.dir, nameOf(clip.base, latest.version) + EXT);
          return [{ id, name: clip.base, folder: clip.dir, filePath, count: older.length + 1, savedAt: latest.savedAt }];
        })
        .sort((a, b) => b.savedAt - a.savedAt);
    },

    /** เนื้อสำเนา พร้อมที่อยู่ของไฟล์จริงที่จะเซฟลงไป (รุ่นเก่าอาจย้ายเข้า _Old_Versions แล้ว) */
    read(id) {
      const [folderName, file, ...rest] = String(id).split('/');
      const m = NAME.exec(file ?? '');
      const folder = path.join(root, folderName);
      const clip = m && !rest.length && path.dirname(folder) === root ? about(folder) : null;
      if (!clip) throw new Error('ไม่พบสำเนานี้แล้ว');
      const text = readProjectText(path.join(folder, file));
      const name = nameOf(clip.base, Number(m[1])) + EXT;
      const places = [path.join(clip.dir, name), path.join(clip.dir, OLD_VERSIONS, name)];
      return { filePath: places.find((p) => fs.existsSync(p)) ?? places[0], data: parseProject(text), text };
    },
  };
}
