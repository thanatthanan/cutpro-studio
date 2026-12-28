// ไฟล์ไหนบน NAS เป็นของคลิปไหน: วิดีโอ ปก และแคปชัน (ใช้โดย posting.mjs และ oldFiles.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { splitVersion } from './versions.mjs';

export const VIDEO = /\.(mp4|mov|m4v)$/i;
export const PROJECT = /\.cutpro\.json$/i;
const PICTURE = /\.(jpe?g|png)$/i;
export const isCover = (name) => PICTURE.test(name) && /cover|ปก/i.test(name);
export const isCaption = (name) => /\.md$/i.test(name) && /caption|metadata|แคปชัน/i.test(name);

export const names = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return [];
    throw err; // NAS สะดุด อย่าเข้าใจว่าไม่มีไฟล์
  }
};
export const isDir = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
export const plainName = (file) => path.basename(file).normalize('NFC').replace(/\.(cutpro\.json|json|mp4|mov|m4v)$/i, '');
/** เลขเวอร์ชันของไฟล์ปกหรือแคปชัน ไม่มีเลข = 1 */
export const versionIn = (name) => Number(/_v(\d+)(?=[._]|$)/.exec(name)?.[1] ?? 1);

/** 04_Exports/01_Travel_Vlog/ทริป → 02_Projects/01_Travel_Vlog/2026/ทริป (ฝั่งโปรเจกต์มีชั้นปีเพิ่ม) */
export function projectDirOf(video, projectsDir, exportsDir) {
  const rel = path.relative(exportsDir, path.dirname(video));
  if (!rel || rel.startsWith('..')) return null;
  let at = projectsDir;
  for (const part of rel.split(path.sep)) {
    const next = [path.join(at, part), ...names(at).filter((n) => /^\d{4}$/.test(n)).map((y) => path.join(at, y, part))].find(isDir);
    if (next) at = next;
  }
  return at === projectsDir ? null : at;
}

/** ชื่อคลิปทั้งหมดในโฟลเดอร์ ดูจากวิดีโอ · strict = ดูจากไฟล์โปรเจกต์ด้วย และนับ X_v1_PREVIEW.mp4 เป็นของ X */
export function clipsIn(dir, strict = false) {
  const files = names(dir).filter((n) => VIDEO.test(n) || (strict && PROJECT.test(n)));
  return [...new Set(files.map((n) => splitVersion(strict ? plainName(n).replace(/_PREVIEW$/i, '') : plainName(n))[0]))];
}

/**
 * ไฟล์ปกหรือแคปชันในโฟลเดอร์ที่เป็นของคลิปนี้ ใหม่สุดก่อน · โฟลเดอร์ทริปมีหลายคลิป ไฟล์เป็นของคลิปที่ต้นชื่อเหมือนกันมากที่สุด
 * โฟลเดอร์สินค้าเป็นของคลิปเดียว · clips = คลิปทั้งหมดในโฟลเดอร์ที่เอามาเทียบ
 */
export function filesOf(clip, dir, fits, clips = clipsIn(dir)) {
  return ownFiles(clip, names(dir), fits, clips).map((f) => ({ file: path.join(dir, f.name), ...f }));
}
/** แบบเดียวกับ filesOf จากรายชื่อไฟล์ที่อ่านไว้แล้ว → [{ name, version }] */
export function ownFiles(clip, list, fits, clips) {
  const words = (name) => plainName(name).replace(/\.\w+$/, '').toLowerCase().split('_');
  const shared = (a, b) => a.findIndex((w, i) => w !== b[i]) >>> 0;
  const own = words(clip.base);
  const others = clips.filter((b) => b !== clip.base).map((b) => words(b));
  const mine = (name) => {
    if (clip.kind === 'affiliate' || !others.length) return true;
    const w = words(name);
    const score = Math.min(w.length, shared(w, own));
    return score > 0 && others.every((o) => Math.min(w.length, shared(w, o)) < score);
  };
  return list.filter((n) => fits(n) && mine(n)).map((name) => ({ name, version: versionIn(name) })).sort((a, b) => b.version - a.version);
}
