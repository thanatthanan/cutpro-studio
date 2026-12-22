// โปรเจกต์ insert: ไฟล์ .json เล็ก ๆ ใน 03_Assets ที่นำไปแทรกในโปรเจกต์อื่นได้
import fs from 'node:fs';
import path from 'node:path';

const PHONE_BACKUP_DIR = '/Volumes/personal_folder/MobileBackup';
const MAX_PROJECT_BYTES = 20 * 1024 * 1024;

export function readProjectFile(filePath) {
  try {
    if (fs.statSync(filePath).size > MAX_PROJECT_BYTES) return null;
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return isProject(data) ? data : null;
  } catch {
    return null;
  }
}

function isProject(data) {
  return Boolean(data?.sequence) && Array.isArray(data.clips) && Array.isArray(data.tracks);
}

/** ความยาวรวม (วินาที) และจำนวนชิ้น — ใช้แสดงในรายการ NAS Assets; null = ไม่ใช่โปรเจกต์ที่มีคลิป */
export function projectSummary(filePath) {
  const data = readProjectFile(filePath);
  if (!data || data.clips.length === 0) return null;
  const start = Math.min(...data.clips.map((c) => c.startTime));
  const end = Math.max(...data.clips.map((c) => c.startTime + c.duration));
  return { duration: end - start, clipCount: data.clips.length };
}

function sameFile(candidate, size) {
  try {
    const st = fs.statSync(candidate);
    return st.isFile() && (!size || st.size === size);
  } catch {
    return false;
  }
}

/**
 * หาไฟล์จริงของ asset: สำเนาในแคชอัปโหลดอาจถูกล้าง จึงใช้ต้นฉบับบน NAS ก่อนถ้าเจอ
 * (ชื่อเดิมและขนาดไบต์ต้องตรงกัน) ไม่เจอจึงใช้ path เดิม; null = ไม่พบไฟล์เลย
 */
export function resolveAssetPath(asset, projectFile, uploadDir, backupDir = PHONE_BACKUP_DIR) {
  const current = String(asset.path || '');
  const exists = sameFile(current, 0);
  if (exists && !current.startsWith(uploadDir + path.sep)) return current;

  const name = path.basename(current).replace(/^\d{13}_/, '');
  if (name && asset.size) {
    const candidates = projectFile ? [path.join(path.dirname(projectFile), name)] : [];
    const m = name.match(/^(\d{4})(\d{2})\d{2}_/);
    if (m) {
      let phones = [];
      try {
        phones = fs.readdirSync(backupDir);
      } catch {}
      for (const phone of phones) candidates.push(path.join(backupDir, phone, m[1], m[2], name));
    }
    const original = candidates.find((c) => sameFile(c, asset.size));
    if (original) return original;
  }
  return exists ? current : null;
}

/**
 * เตรียมโปรเจกต์ insert พร้อม asset ที่ตรวจไฟล์แล้ว (key = assetId เดิมในโปรเจกต์)
 * filePath = null เมื่อเนื้อโปรเจกต์มาจากการลากไฟล์เข้าเบราว์เซอร์ (ไม่รู้ตำแหน่งไฟล์)
 */
export async function loadInsertProject(project, filePath, uploadDir, probeMedia) {
  if (!isProject(project)) throw new Error('ไฟล์นี้ไม่ใช่โปรเจกต์ CutPro');
  const used = [...new Set(project.clips.map((c) => c.assetId).filter(Boolean))];
  const assets = {};
  const missing = [];
  for (const id of used) {
    const asset = project.assets?.[id];
    const real = asset && resolveAssetPath(asset, filePath, uploadDir);
    if (real) assets[id] = await probeMedia(real);
    else missing.push(asset?.name || id);
  }
  return { project: { ...project, assets }, missing };
}
