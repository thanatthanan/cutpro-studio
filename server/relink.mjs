// หาไฟล์สื่อที่ย้ายที่หรือถูกล้างจากแคช — รับเฉพาะไฟล์ที่ชื่อเดิมและขนาดไบต์ตรงกัน
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
export const PHONE_BACKUP_DIR = '/Volumes/personal_folder/MobileBackup';

const originalName = (p) => path.basename(p).replace(/^\d{13}_/, '').normalize('NFC');
/** ชื่อที่แอปตั้งให้ตอนอัปโหลด: อักขระพิเศษและช่องว่างกลายเป็น _ */
export const uploadName = (name) => name.replace(/[^\w.\-\u0E00-\u0E7F]/g, '_');
/** ก่อน v1.10 ชื่อไทยถูกอ่านผิดรหัสตอนอัปโหลด กลายเป็น _ ทั้งชื่อ (ไทย 1 ตัว = 3 ขีด) */
const oldUploadName = (name) => uploadName(Buffer.from(name, 'utf8').toString('latin1'));

const exists = (p) => fsp.access(p).then(() => true, () => false);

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
  const found = sameFile(current, 0);
  if (found && !current.startsWith(uploadDir + path.sep)) return current;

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
  return found ? current : null;
}

/** ชื่อแบบที่แอปตั้งตอนอัปโหลด → ไฟล์ทั้งหมดใน roots ที่ได้ชื่อนั้น */
async function indexFiles(roots) {
  const skip = ['(', '-name', '@eaDir', '-o', '-name', '#recycle', ')', '-prune', '-o'];
  const lists = await Promise.all(
    roots.map((root) =>
      execFileAsync('find', [root, ...skip, '-type', 'f', '-not', '-name', '.*', '-print'], { maxBuffer: 64 * 1024 * 1024 })
        .catch((err) => err) // บางโฟลเดอร์อ่านไม่ได้: ใช้รายการเท่าที่ได้
        .then((out) => String(out.stdout || '').split('\n').filter(Boolean))
    )
  );
  const index = new Map();
  for (const file of lists.flat()) {
    const name = originalName(file);
    for (const key of new Set([uploadName(name), oldUploadName(name)])) {
      if (index.has(key)) index.get(key).push(file);
      else index.set(key, [file]);
    }
  }
  return index;
}

/**
 * assets: [{ id, name, path, size }] → { relinked: { id: path ใหม่ }, missing: [ชื่อไฟล์], offline: [ไดรฟ์ที่ยังไม่ได้ต่อ] }
 * roots เรียงตามลำดับที่อยากได้ก่อน
 */
export async function relinkAssets(assets, { projectFile = null, uploadDir, roots }) {
  const relinked = {};
  const missing = [];
  const offline = new Set();
  const volumeOf = (p) => p.match(/^\/Volumes\/([^/]+)/)?.[1];
  const volumes = [...roots, PHONE_BACKUP_DIR].map(volumeOf);
  let index = null;

  const present = await Promise.all(assets.map((a) => exists(a.path)));
  for (const a of assets.filter((_, i) => !present[i])) {
    let found = a.size ? resolveAssetPath(a, projectFile, uploadDir) : null;
    if (!found && a.size) {
      index ??= await indexFiles(roots);
      found = (index.get(uploadName(originalName(a.path))) || []).find((f) => sameFile(f, a.size));
    }
    if (found) {
      relinked[a.id] = found;
      continue;
    }
    missing.push(originalName(a.name || a.path));
    for (const v of [volumeOf(a.path), ...volumes]) if (v && !fs.existsSync(`/Volumes/${v}`)) offline.add(v);
  }
  return { relinked, missing, offline: [...offline] };
}
