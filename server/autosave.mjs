// งานที่ยังไม่ได้เซฟ: แต่ละแท็บมีไฟล์ของตัวเองใน .cache/autosave และไฟล์จะถูกลบเมื่องานนั้นเซฟลงไฟล์จริงแล้ว
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseProject, writeFileAtomic } from './projectFile.mjs';

const EXT = '.cutpro.json';
const KEEP = 40;

// ไม่นับตำแหน่งไฟล์สื่อกับรูปตัวอย่าง: แอปลิงก์ไฟล์ที่ย้ายที่ให้เอง ไม่ใช่งานที่ผู้ใช้แก้
function signature(p) {
  const content = [p.sequence, p.tracks, p.clips, p.markers ?? [], p.inPoint ?? null, p.outPoint ?? null, Object.keys(p.assets ?? {}).sort()];
  return crypto.createHash('md5').update(JSON.stringify(content)).digest('hex');
}

export function createAutosaveStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  /** path โปรเจกต์ → เนื้องานในไฟล์ตอนเปิด/เซฟล่าสุด */
  const saved = new Map();

  const fileOf = (id) => {
    if (!/^[\w-]{6,64}$/.test(id ?? '')) throw new Error('รหัสงานไม่ถูกต้อง');
    return path.join(dir, id + EXT);
  };
  const ids = () => fs.readdirSync(dir).filter((f) => f.endsWith(EXT) && !f.startsWith('.')).map((f) => f.slice(0, -EXT.length));
  const remove = (id) => fs.rmSync(fileOf(id), { force: true });
  /** null = ไม่มีไฟล์ หรืออ่านไม่ได้ */
  const load = (id) => {
    try {
      const { autosave, ...data } = parseProject(fs.readFileSync(fileOf(id), 'utf8'));
      return Array.isArray(data.clips) ? { data, ...autosave } : null;
    } catch {
      return null;
    }
  };

  function prune() {
    const all = ids();
    if (all.length <= KEEP) return;
    const byAge = all.map((id) => ({ id, at: fs.statSync(fileOf(id)).mtimeMs })).sort((a, b) => b.at - a.at);
    for (const { id } of byAge.slice(KEEP)) remove(id);
  }

  return {
    remove,

    /** เรียกหลังเปิดหรือเซฟไฟล์สำเร็จ; id = แท็บที่เพิ่งเซฟ ถ้างานที่ค้างของแท็บนั้นอยู่ในไฟล์แล้วก็ไม่ค้างอีก */
    markSaved(filePath, project, id = null) {
      const sig = signature(project);
      saved.set(filePath, sig);
      const pending = id && load(id);
      if (pending && signature(pending.data) === sig) remove(id);
    },

    save({ id, data, projectPath = null, projectVersion = null }) {
      if (projectPath && saved.get(projectPath) === signature(data)) return remove(id);
      writeFileAtomic(fileOf(id), JSON.stringify({ ...data, autosave: { projectPath, projectVersion, savedAt: Date.now() } }));
      prune();
    },

    /** กู้คืนงาน id มาเป็นของแท็บที่ใช้รหัส newId */
    take(id, newId) {
      const work = load(id);
      if (!work) throw new Error('ไม่พบงานนี้แล้ว');
      fs.renameSync(fileOf(id), fileOf(newId));
      return work;
    },

    /** งานค้างของแท็บอื่น ใหม่สุดก่อน */
    list(ownId) {
      return ids()
        .filter((id) => id !== ownId)
        .flatMap((id) => {
          const work = load(id);
          if (!work) return [];
          const { sequence, clips } = work.data;
          return {
            id,
            name: sequence?.name || 'ไม่มีชื่อ',
            projectPath: work.projectPath ?? null,
            savedAt: work.savedAt ?? 0,
            clipCount: clips.length,
            duration: Math.max(0, ...clips.map((c) => c.startTime + c.duration)),
            vertical: (sequence?.height || 0) > (sequence?.width || 0),
          };
        })
        .sort((a, b) => b.savedAt - a.savedAt);
    },
  };
}
