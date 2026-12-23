// จำโฟลเดอร์ล่าสุดของหน้าต่างเลือกไฟล์แต่ละแบบ (import, export, project)
// จำแยกตามโฟลเดอร์ของโปรเจกต์ด้วย เพราะสลับงานไปมาบ่อย โฟลเดอร์ล่าสุดของงานหนึ่งมักไม่ใช่ของอีกงาน
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from './projectFile.mjs';

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** โฟลเดอร์แรกในรายการที่ยังมีอยู่จริง (NAS อาจหลุด หรือโฟลเดอร์ถูกย้ายไปแล้ว) */
export const firstExisting = (...dirs) => dirs.find((d) => d && isDir(d)) ?? null;

/**
 * โฟลเดอร์ใน exportsRoot ที่ชื่อตรงกับโฟลเดอร์ของโปรเจกต์ เช่น
 * 02_Projects/01_Travel_Vlog/2026/ทริป/Shorts → 04_Exports/01_Travel_Vlog/ทริป/Shorts
 * ชั้นที่ไม่มีใน exportsRoot (เช่นชั้นปี) ข้ามไป; null = ไม่มีชั้นไหนตรงเลย
 */
export function matchingExportDir(projectPath, projectsRoot, exportsRoot) {
  if (!projectPath) return null;
  const rel = path.relative(projectsRoot, path.dirname(projectPath));
  if (!rel || rel.startsWith('..')) return null;
  const dir = rel.split(path.sep).reduce((at, name) => (isDir(path.join(at, name)) ? path.join(at, name) : at), exportsRoot);
  return dir === exportsRoot ? null : dir;
}

export function createLastFolders(file) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* ยังไม่เคยจำ */
  }
  const projectKey = (kind, projectPath) => `${kind}:${path.dirname(projectPath)}`;

  return {
    ofApp: (kind) => saved[kind],
    /** งานที่ยังไม่เคยเซฟ (ไม่มี path) จำแยกไม่ได้ */
    ofProject: (kind, projectPath) => (projectPath ? saved[projectKey(kind, projectPath)] : undefined),
    remember(kind, dir, projectPath = null) {
      saved[kind] = dir;
      if (projectPath) saved[projectKey(kind, projectPath)] = dir;
      writeFileAtomic(file, JSON.stringify(saved, null, 2));
    },
  };
}
