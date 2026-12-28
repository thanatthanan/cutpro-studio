// ============================================================
// Export หนึ่งงานในโปรเซสของตัวเอง: exportWorker.mjs <โฟลเดอร์ของงาน> · exports.mjs เป็นผู้เปิด และบอกว่าแต่ละไฟล์ในโฟลเดอร์คืออะไร
// ไม่ต้องดูว่าผู้ใช้ยกเลิกไหม การยกเลิกคือปิดโปรเซสนี้พร้อม FFmpeg ทุกตัวของมัน แล้ว exports.mjs ลบของที่ทำค้าง
// ============================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createCheckLog } from './checkLog.mjs';
import { checkVideo } from './exportCheck.mjs';
import { buildRangeExportArgs, CHECKS_DIR, dropLeftovers, dropTemp, joinSoundArgs, LANES, PART_CLIPS, PARTS_DIR, pictureParts, soundParts, TOTAL_MB, X264 } from './exportRender.mjs';
import { freePath, saveState } from './exports.mjs';
import { normalizeLoudness } from './loudness.mjs';
import { inBudget } from './parallel.mjs';

const folder = process.argv[2];
const jobId = path.basename(folder);
try {
  fs.writeFileSync(path.join(folder, 'worker'), String(process.pid), { flag: 'wx' });
} catch {
  process.exit(); // มีโปรเซสอื่นรับงานนี้ไปแล้ว
}
const { project, settings, rangeStart, rangeEnd, overwrite, timelines = [] } = JSON.parse(fs.readFileSync(path.join(folder, 'request.json'), 'utf8'));
const job = JSON.parse(fs.readFileSync(path.join(folder, 'state.json'), 'utf8'));
const save = (changes) => saveState(folder, Object.assign(job, changes));
save({ phase: null, startedAt: Date.now() });

const { workPath } = job;
const totalDuration = Math.max(0.1, rangeEnd - rangeStart);
const timeline = { ...project, settings, rangeStart, rangeEnd };
const partsDir = path.join(PARTS_DIR, jobId);
const temp = [partsDir];
const running = new Set();
let failure = null;
let rendered = false;

const onProcess = (proc) => {
  running.add(proc);
  proc.once('close', () => running.delete(proc));
};
const showProgress = (sec, most) => {
  const progress = Math.min(most, Math.max(0, Math.round((sec / totalDuration) * most)));
  if (progress !== job.progress) save({ progress });
};

/** รัน FFmpeg หนึ่งครั้ง ไม่สำเร็จให้หยุดทั้งงาน · onSeconds ได้จำนวนวินาทีของวิดีโอที่เขียนไปแล้ว */
async function run(args, what, onSeconds) {
  const { code, log } = await new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args);
    onProcess(proc);
    let log = '';
    proc.stdout.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n')) {
        const us = line.startsWith('out_time_us=') ? parseInt(line.split('=')[1], 10) : NaN;
        if (!Number.isNaN(us)) onSeconds?.(us / 1_000_000);
      }
    });
    proc.stderr.on('data', (chunk) => (log = (log + chunk).slice(-8000)));
    proc.on('error', reject);
    proc.on('close', (code) => resolve({ code, log }));
  });
  if (code !== 0) throw new Error(log.slice(-600) || `${what} exited with code ${code}`);
}

/** เรนเดอร์ลงไฟล์เดียว · options = ตัวเลือกของ buildRangeExportArgs */
async function render(options, onSeconds) {
  const { ffmpegArgs, tempFiles } = await buildRangeExportArgs({ ...timeline, jobId, onProcess, ...options });
  temp.push(...tempFiles);
  if (failure) return;
  await run(ffmpegArgs, 'FFmpeg', onSeconds);
  dropTemp(tempFiles);
}

/** เสียงทั้งงานเป็นเส้นเดียว ไม่แบ่งตามภาพ จึงไม่มีรอยต่อ */
async function renderSound(file) {
  const parts = soundParts(timeline, partsDir);
  if (parts.length === 1) return render({ soundOnly: true, outputPath: file });
  for (const part of parts) {
    await render({ soundOnly: true, ...part });
    if (failure) return;
  }
  await run(joinSoundArgs(parts, file), 'Sound');
  dropTemp(parts.map((p) => p.outputPath));
}

/** งานที่หนัก: เรนเดอร์ภาพทีละช่วงกับเสียงอีกเส้น พร้อมกันเท่าที่หน่วยความจำพอ แล้วรวมกันโดยไม่เข้ารหัสใหม่ */
async function renderInParts(parts) {
  fs.mkdirSync(partsDir, { recursive: true });
  const sound = path.join(partsDir, 'sound.m4a');
  const files = parts.map((_, i) => path.join(partsDir, `part_${i}.mp4`));
  const done = parts.map(() => 0);
  const pictures = parts.map(({ from, to, weight }, i) => ({
    weight,
    start: () =>
      render({ part: [from, to], outputPath: files[i], jobId: `${jobId}_${i}` }, (sec) => {
        done[i] = sec;
        showProgress(done.reduce((a, b) => a + b), 95);
      }),
  }));
  // ช่วงหนักก่อน ช่วงเบาจะได้แทรกทำไปพร้อมกัน
  const tasks = [{ weight: 0, start: () => renderSound(sound) }, ...pictures.sort((a, b) => b.weight - a.weight)];
  await inBudget(tasks, TOTAL_MB, settings.codec === 'libx264' ? X264.lanes : LANES, async (task) => {
    if (failure) return;
    await task.start().catch((err) => {
      failure ??= err;
      for (const proc of running) proc.kill('SIGKILL');
    });
  });
  if (failure) throw failure;
  const list = path.join(partsDir, 'list.txt');
  fs.writeFileSync(list, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
  await run(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', sound, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-movflags', '+faststart', workPath], 'Concat');
}

/** เปลี่ยนไฟล์ที่เรนเดอร์เสร็จเป็นชื่อจริง ถ้าไม่มีสิทธิ์ทับหรือทับไฟล์เดิมไม่ได้ (เช่นถูกล็อก) ใช้ชื่อว่างถัดไป */
function place(mayReplace) {
  const as = (outputPath) => {
    save({ outputPath, placing: true }); // ถูกปิดหลังบรรทัดถัดไปพอดี exports.mjs จะได้รู้ว่าเสร็จแล้ว
    fs.renameSync(workPath, outputPath);
  };
  const { outputPath } = job;
  if (!mayReplace && fs.existsSync(outputPath)) return as(freePath(outputPath));
  try {
    as(outputPath);
  } catch (err) {
    if (!fs.existsSync(outputPath)) throw err;
    as(freePath(outputPath));
  }
}

/** หลังเรนเดอร์เสร็จ: วัดและปรับเสียงทั้งไฟล์ให้ได้ความดังมาตรฐาน แล้วเปลี่ยนเป็นชื่อจริงก่อนบอกว่าเสร็จ · ปิดได้ด้วย loudnorm: false เท่านั้น คำสั่งที่ไม่พูดถึงเรื่องนี้ (แชต สคริปต์) เคยได้ไฟล์ที่เบากว่ามาตรฐาน */
async function finish() {
  let error = null;
  let loudness = null;
  if (settings.loudnorm !== false) {
    save({ phase: 'loudness', progress: 99 });
    try {
      loudness = await normalizeLoudness(workPath, settings.loudnormI, onProcess);
    } catch (err) {
      error = err.message;
    }
  }
  try {
    place(!error && overwrite !== false);
    if (error) error += `\nวิดีโอที่ยังไม่ได้ปรับเสียงอยู่ในไฟล์ ${path.basename(job.outputPath)}`;
  } catch (err) {
    error ??= err.message;
  }
  if (error) return save({ status: 'error', phase: null, loudness, error });
  save({ status: 'done', phase: null, progress: 100, loudness, check: { running: true } }); // ไฟล์ใช้ได้แล้ว ระหว่างนี้เปิดตรวจทั้งไฟล์ต่อ
}

try {
  dropLeftovers();
  const clipCount = project.clips.filter((c) => c.enabled !== false && c.startTime + c.duration > rangeStart && c.startTime < rangeEnd).length;
  const parts = await pictureParts(timeline);
  if (parts.length > 1 || clipCount > PART_CLIPS) await renderInParts(parts);
  else await render({ outputPath: workPath }, (sec) => showProgress(sec, 99));
  rendered = true;
  dropTemp(temp);
  await finish();
} catch (err) {
  dropTemp(rendered ? temp : [...temp, workPath]);
  save({ status: 'error', phase: null, error: err.message });
}

if (job.status === 'done') {
  const { width, height, fps, seqWidth, seqHeight } = settings;
  const check = await checkVideo(job.outputPath, {
    project,
    settings: {
      width: Number(width),
      height: Number(height),
      fps: Number(fps),
      sequence: seqWidth && seqHeight ? { width: Number(seqWidth), height: Number(seqHeight) } : undefined,
      ranges: [[rangeStart, rangeStart + totalDuration]],
      lufs: job.loudness?.targetI,
    },
  }).catch((err) => ({ error: err.message }));
  save({ check });
  try {
    createCheckLog(CHECKS_DIR).save(job.outputPath, check, timelines); // หน้างานคลิปใช้บอกว่าตรวจแล้ว และรู้ว่าไทม์ไลน์ถูกแก้หลัง Export
  } catch (err) {
    console.error(`จดผลตรวจไม่ได้: ${err.message}`);
  }
}
