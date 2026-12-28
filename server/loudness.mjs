// ปรับความดังมาตรฐาน (EBU R128) แบบวัดสองรอบ หลังเรนเดอร์ไฟล์เสร็จ
// รอบ 1 วัดความดังทั้งไฟล์ → รอบ 2 ปรับเสียงแบบ linear ให้ได้ค่าเป้าหมาย (ภาพ copy ไม่เข้ารหัสใหม่)
import fs from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const TP = -1.5;
const LRA = 11;

function runFfmpeg(args, onProc) {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', args);
    onProc?.(proc);
    let stderr = '';
    proc.stderr.on('data', (c) => {
      stderr += c.toString();
      if (stderr.length > 20000) stderr = stderr.slice(-20000);
    });
    proc.on('close', (code) => resolve({ code, stderr }));
  });
}

function parseLoudnormJson(stderr) {
  const end = stderr.lastIndexOf('}');
  const start = stderr.lastIndexOf('{', end);
  if (start < 0 || end < 0) return null;
  try {
    return JSON.parse(stderr.slice(start, end + 1));
  } catch {
    return null;
  }
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** ความดังเฉลี่ยของช่วงหนึ่งในไฟล์ (LUFS แบบโมโน) · null = เงียบหรือไม่มีเสียง */
export async function measureLufs(file, from, seconds) {
  const args = ['-nostdin', '-hide_banner', '-nostats', '-ss', String(from), '-t', String(seconds), '-i', file, '-vn', '-ac', '1', '-af', 'ebur128', '-f', 'null', '-'];
  const { stderr } = await execFileAsync('ffmpeg', args, { maxBuffer: 1 << 26 });
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(stderr.slice(stderr.lastIndexOf('Summary:')))?.[1]);
  return lufs > -70 ? lufs : null;
}

export function clampTargetLufs(v) {
  const n = Number(v ?? NaN); // null = ไม่ได้บอก
  if (!Number.isFinite(n)) return -14;
  return Math.max(-24, Math.min(-9, n));
}

/**
 * ปรับความดังไฟล์ outputPath ให้ได้ targetI LUFS (แทนที่ไฟล์เดิม)
 * คืนค่า { inputI, outputI, outputTP, targetI } หรือ { skipped: เหตุผล }
 */
export async function normalizeLoudness(outputPath, targetI, onProc) {
  const target = clampTargetLufs(targetI);
  const base = `loudnorm=I=${target}:TP=${TP}:LRA=${LRA}`;
  const m = await runFfmpeg(
    ['-hide_banner', '-nostats', '-i', outputPath, '-map', '0:a:0', '-vn', '-af', `${base}:print_format=json`, '-f', 'null', '-'],
    onProc
  );
  if (m.code !== 0) throw new Error(`วัดความดังไม่สำเร็จ: ${m.stderr.slice(-300)}`);
  const meas = parseLoudnormJson(m.stderr);
  const inputI = num(meas?.input_i);
  if (!meas || inputI === null || inputI < -70) return { skipped: 'ไม่มีเสียง หรือเสียงเบามากจนวัดไม่ได้', targetI: target };

  const tmp = `${outputPath}.loudnorm.mp4`;
  // loudnorm ทำทีละ 0.1 วิ ป้ายเวลาของท่อนสุดท้ายจึงกระโดดไปข้างหน้า เสียงเลยยาวกว่าภาพ นับเวลาใหม่จากจำนวนตัวอย่างเสียง
  const filter =
    `${base}:measured_I=${meas.input_i}:measured_TP=${meas.input_tp}:measured_LRA=${meas.input_lra}` +
    `:measured_thresh=${meas.input_thresh}:offset=${meas.target_offset}:linear=true:print_format=json,aresample=48000,asetpts=N/SR/TB`;
  const r = await runFfmpeg(
    ['-hide_banner', '-nostats', '-y', '-i', outputPath, '-map', '0:v?', '-map', '0:a:0', '-c:v', 'copy', '-af', filter,
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', tmp],
    onProc
  );
  if (r.code !== 0) {
    try { fs.unlinkSync(tmp); } catch {}
    throw new Error(`ปรับความดังไม่สำเร็จ: ${r.stderr.slice(-300)}`);
  }
  fs.renameSync(tmp, outputPath);
  const out = parseLoudnormJson(r.stderr);
  return {
    targetI: target,
    inputI,
    outputI: num(out?.output_i),
    outputTP: num(out?.output_tp),
    mode: out?.normalization_type || null,
  };
}
