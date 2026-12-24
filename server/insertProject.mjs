// โปรเจกต์ insert: ไฟล์ .json เล็ก ๆ ใน 03_Assets ที่นำไปแทรกในโปรเจกต์อื่นได้
import fs from 'node:fs';
import path from 'node:path';
import { parseProject, readProjectText } from './projectFile.mjs';
import { relinkAssets, resolveAssetPath } from './relink.mjs';

const MAX_PROJECT_BYTES = 20 * 1024 * 1024;

export function readProjectFile(filePath) {
  try {
    if (fs.statSync(filePath).size > MAX_PROJECT_BYTES) return null;
    const data = parseProject(readProjectText(filePath));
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

/**
 * เตรียมโปรเจกต์ insert พร้อม asset ที่ตรวจไฟล์แล้ว (key = assetId เดิมในโปรเจกต์)
 * filePath = null เมื่อเนื้อโปรเจกต์มาจากการลากไฟล์เข้าเบราว์เซอร์ (ไม่รู้ตำแหน่งไฟล์)
 */
export async function loadInsertProject(project, filePath, { uploadDir, roots, probeMedia }) {
  if (!isProject(project)) throw new Error('ไฟล์นี้ไม่ใช่โปรเจกต์ CutPro');
  const used = [...new Set(project.clips.map((c) => c.assetId).filter(Boolean))];
  const listed = used.filter((id) => project.assets?.[id]?.path).map((id) => ({ ...project.assets[id], id }));
  const { relinked } = await relinkAssets(listed, { projectFile: filePath, uploadDir, roots });
  const assets = {};
  const missing = [];
  for (const id of used) {
    const asset = project.assets?.[id];
    const real = relinked[id] || (asset && resolveAssetPath(asset, filePath, uploadDir));
    if (real) assets[id] = await probeMedia(real);
    else missing.push(asset?.name || id);
  }
  return { project: { ...project, assets }, missing };
}
