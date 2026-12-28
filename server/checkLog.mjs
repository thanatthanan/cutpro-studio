// ผลตรวจวิดีโอที่ Export แล้ว จำไว้ในเครื่องวิดีโอละไฟล์ หน้างานคลิปจะได้บอกได้ว่า "ตรวจผ่าน" โดยไม่ต้องเปิดอ่านวิดีโอใหม่
// ผู้เขียนมีทั้ง API และโปรเซสของ Export (exportWorker.mjs) จึงไม่รวมเป็นไฟล์เดียว · วิดีโอเปลี่ยน (ขนาดหรือเวลาแก้) = ถือว่ายังไม่เคยตรวจ
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from './projectFile.mjs';

const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
/** ไฟล์ยังเป็นฉบับเดิมไหม */
export const stampOf = ({ size, mtimeMs }) => `${size}-${Math.round(mtimeMs)}`;

/** ลายนิ้วมือของสิ่งที่เห็นและได้ยินในไทม์ไลน์ · ชื่อคลิปและโฟลเดอร์ของฟุตเทจไม่นับ ย้ายไฟล์แล้วเชื่อมใหม่จึงไม่ถือว่าแก้คลิป */
export function timelineOf({ tracks, clips, assets }) {
  const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] != null).map((k) => [k, sorted(v[k])])) : Array.isArray(v) ? v.map(sorted) : v);
  const layers = tracks.map(({ id, type, order, muted = false, solo = false }) => [id, type, order, muted, solo]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const shown = clips
    .map(({ trackId, type, assetId, startTime, duration, sourceStart = 0, enabled = true, effects, keyframes, transitionIn, transitionOut, textStyle }) =>
      JSON.stringify(sorted({ trackId, type, file: assetId ? path.basename(assets[assetId]?.path ?? assetId) : '', startTime, duration, sourceStart, enabled, effects, keyframes, transitionIn, transitionOut, textStyle })))
    .sort();
  return md5(JSON.stringify([layers, shown]));
}

export function createCheckLog(dir) {
  const placeOf = (file) => path.join(dir, `${md5(path.resolve(file).normalize('NFC'))}.json`);
  const read = (file) => {
    try {
      return JSON.parse(fs.readFileSync(placeOf(file), 'utf8'));
    } catch {
      return null;
    }
  };
  return {
    /** check = ผลของ checkVideo · timelines = ไทม์ไลน์ที่วิดีโอนี้ทำมาจาก (ลายนิ้วมือ) ไม่รู้ = ใช้ที่จดไว้เดิม */
    save(file, check, timelines = []) {
      if (!check?.facts) return; // ตรวจไม่สำเร็จ
      const stamp = stampOf(fs.statSync(file));
      const before = read(file);
      const known = timelines.length ? timelines : before?.stamp === stamp ? before.timelines : [];
      fs.mkdirSync(dir, { recursive: true });
      const problems = check.problems.map(({ level, text, where = [] }) => ({ level, text, where: where.map((w) => w.text) }));
      writeFileAtomic(placeOf(file), JSON.stringify({ file, stamp, at: Date.now(), ok: check.ok, problems, facts: check.facts, timelines: [...new Set(known)] }));
    },
    /** stat = ของไฟล์ตอนนี้ · null = ยังไม่เคยตรวจฉบับนี้ */
    read(file, stat) {
      const found = read(file);
      return found && found.stamp === stampOf(stat) ? found : null;
    },
  };
}
