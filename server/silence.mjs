// ============================================================
// ตรวจหาช่วงเงียบ (ffmpeg silencedetect) — คืนช่วงเงียบของแต่ละคลิปเป็นวินาทีของไฟล์ต้นฉบับ
// นับจาก sourceStart ของคลิป · ตรวจด้วยความยาวขั้นต่ำสั้น ๆ (0.15 วิ)
// แล้วให้ฝั่งหน้าเว็บกรองความยาวขั้นต่ำ / เผื่อขอบเอง จะได้ปรับค่าได้ทันทีโดยไม่ต้องวิเคราะห์ใหม่
// ============================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const DETECT_MIN = 0.15;
const r3 = (n) => Math.round(n * 1000) / 1000;

function detectOne(filePath, start, duration, noiseDb) {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-nostats',
      '-ss', String(Math.max(0, start)),
      '-t', String(Math.max(0.05, duration)),
      '-i', filePath,
      '-map', '0:a:0',
      '-vn',
      '-af', `silencedetect=noise=${noiseDb}dB:d=${DETECT_MIN}`,
      '-f', 'null',
      '-',
    ];
    const proc = spawn('ffmpeg', args);
    let stderr = '';
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 4_000_000) stderr = stderr.slice(-2_000_000);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) {
        const noAudio = /matches no streams|does not contain any stream/i.test(stderr);
        return reject(new Error(noAudio ? 'ไฟล์ไม่มีเสียง' : `ffmpeg ผิดพลาด (code ${code})`));
      }
      const silences = [];
      let open = null;
      for (const line of stderr.split('\n')) {
        const s = line.match(/silence_start:\s*(-?[\d.]+)/);
        if (s) {
          open = Math.max(0, Number(s[1]));
          continue;
        }
        const e = line.match(/silence_end:\s*([\d.]+)/);
        if (e && open !== null) {
          silences.push([r3(open), r3(Math.min(duration, Number(e[1])))]);
          open = null;
        }
      }
      // เงียบยาวไปจนจบช่วงที่ตรวจ ffmpeg จะไม่พิมพ์ silence_end
      if (open !== null && open < duration) silences.push([r3(open), r3(duration)]);
      resolve(silences);
    });
  });
}

/**
 * items: [{ key, path, proxyPath?, sourceStart, duration }] (duration = ความยาวต้นฉบับที่ใช้ เป็นวินาที)
 * คืน { results: { [key]: { silences: [[s,e]...] } | { error } } }
 */
export async function detectSilences({ items = [], noiseDb = -38 }, onProgress = () => {}) {
  const db = Math.max(-80, Math.min(-10, Number(noiseDb) || -38));
  const list = Array.isArray(items) ? items : [];
  const results = {};
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    onProgress(Math.round((i / Math.max(1, list.length)) * 100), `วิเคราะห์เสียง ${i + 1}/${list.length}: ${it.name || ''}`);
    const src = it.proxyPath && fs.existsSync(it.proxyPath) ? it.proxyPath : it.path;
    if (!src || !fs.existsSync(src)) {
      results[it.key] = { error: 'ไม่พบไฟล์' };
      continue;
    }
    try {
      results[it.key] = { silences: await detectOne(src, Number(it.sourceStart) || 0, Number(it.duration) || 0, db) };
    } catch (err) {
      results[it.key] = { error: err.message || String(err) };
    }
  }
  return { results };
}
