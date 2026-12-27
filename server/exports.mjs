// ============================================================
// คิวของ Export: ทำทีละงาน แต่ละงานเป็นโปรเซสของตัวเอง (exportWorker.mjs) ที่อยู่ต่อได้แม้ API ปิดไป
// เมื่อไฟล์ใน server/ หรือ shared/ เปลี่ยน node --watch ปิด API แล้วเปิดใหม่ เดิม FFmpeg กับคิวหายไปด้วย
// ทุกงานมีโฟลเดอร์ .cache/export_jobs/<เลขงาน>/ ที่ API ตัวใหม่อ่านแล้วทำต่อตามลำดับเดิม:
//   request.json  ไทม์ไลน์และการตั้งค่าที่สั่ง
//   worker        pid ของโปรเซสที่ทำงานนี้ มีไฟล์นี้ = เริ่มทำแล้ว
//   state.json    ทำถึงไหน โปรเซสของงานเป็นผู้เขียน งานที่ไม่มีโปรเซสแล้ว API เขียนแทน
//   log.txt       ข้อความที่โปรเซสพิมพ์ไว้ ใช้บอกสาเหตุเมื่อล้ม
// API ตัวใหม่อาจเป็นเวอร์ชันใหม่กว่าโปรเซสที่ทำอยู่ เปลี่ยนรูปแบบไฟล์เหล่านี้เมื่อไรต้องยังอ่านแบบเดิมได้
// ============================================================
import { execFile, execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { CACHE_DIR, dropTemp, PARTS_DIR, TEMP_TEXT_DIR } from './exportRender.mjs';
import { endOrStall, exportInTurn } from './parallel.mjs';

const execFileAsync = promisify(execFile);
const WORKER = fileURLToPath(new URL('./exportWorker.mjs', import.meta.url));
const LOOK_EVERY = 200; // ms
const KEEP = 24 * 3600 * 1000; // งานที่จบแล้วยังถามผลได้หนึ่งวัน
const AWAY = 30 * 60 * 1000; // แอปปิดไปนานกว่านี้ งานที่ยังไม่เริ่มจะไม่เริ่มเอง ผู้ใช้อาจลืมไปแล้วว่าสั่งไว้

/** ชื่อว่างถัดไปในโฟลเดอร์เดียวกัน: คลิป.mp4 → คลิป_(2).mp4 → คลิป_(3).mp4 */
export function freePath(file) {
  const { dir, name, ext } = path.parse(file);
  const base = name.replace(/_\(\d+\)$/, '');
  for (let n = 2; ; n++) {
    const next = path.join(dir, `${base}_(${n})${ext}`);
    if (!fs.existsSync(next)) return next;
  }
}

/** เขียน state.json ทั้งไฟล์ในจังหวะเดียว ผู้อ่านจึงไม่เจอไฟล์ครึ่งเดียว */
export function saveState(folder, state) {
  const part = path.join(folder, `state.${process.pid}.part`);
  fs.writeFileSync(part, JSON.stringify(state));
  fs.renameSync(part, path.join(folder, 'state.json'));
}

const readState = (folder) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(folder, 'state.json'), 'utf8'));
  } catch {
    return null;
  }
};
const exists = (pid) => {
  try {
    return process.kill(pid, 0); // pid ติดลบ = ทั้งกลุ่มโปรเซส
  } catch {
    return false;
  }
};

export function createExports(dir = path.join(CACHE_DIR, 'export_jobs')) {
  fs.mkdirSync(dir, { recursive: true });
  const lastSeen = path.join(dir, 'alive'); // แอปยังเปิดอยู่ถึงเมื่อไร
  const jobs = new Map(); // { id, group, state } เรียงตามที่สั่ง · group = pid ของโปรเซสที่ทำ ซึ่งเป็นหัวหน้ากลุ่มของ FFmpeg ทุกตัวในงาน (0 = เลขนี้เป็นของโปรแกรมอื่นไปแล้ว)
  const folderOf = (job) => path.join(dir, job.id);
  const isRunning = (job) => job.state.status === 'running';

  const save = (job, changes) => saveState(folderOf(job), Object.assign(job.state, changes));

  /** pid ของโปรเซสที่รับงานนี้ไปทำแล้ว */
  const workerOf = (job) => {
    try {
      return Number(fs.readFileSync(path.join(folderOf(job), 'worker'), 'utf8'));
    } catch {
      return 0;
    }
  };

  /** จบงานที่ไม่มีโปรเซสเขียนผลให้: หยุดทุกตัวที่เหลือในกลุ่ม แล้วลบของที่ทำค้างเมื่อหยุดครบ */
  function finish(job, result) {
    const { workPath, outputPath, placing } = job.state;
    stop(job);
    // ปิดไปพอดีหลังเปลี่ยนเป็นชื่อจริง = วิดีโอเสร็จแล้ว
    const placed = placing && !fs.existsSync(workPath) && fs.existsSync(outputPath);
    save(job, { phase: null, ...(placed ? { status: 'done', progress: 100 } : result) });
    void allGone(job).then(() => {
      const mine = fs.readdirSync(TEMP_TEXT_DIR).filter((name) => name.startsWith(job.id));
      dropTemp([workPath, `${workPath}.loudnorm.mp4`, path.join(PARTS_DIR, job.id), ...mine.map((name) => path.join(TEMP_TEXT_DIR, name))]);
    });
  }

  /** SIGKILL เพราะ SIGTERM ให้ FFmpeg เขียนไฟล์ให้จบก่อน และตัวที่ค้างอยู่ไม่รับ คิวจึงไม่ว่างเสียที */
  function stop({ group }) {
    if (group && exists(-group)) process.kill(-group, 'SIGKILL');
  }
  async function allGone({ group }) {
    while (group && exists(-group)) await sleep(50);
  }

  /** อ่านว่างานนี้ทำถึงไหนแล้ว */
  function look(job) {
    if (!isRunning(job) && !job.state.check?.running) return job;
    const worker = workerOf(job);
    if (!worker) return job; // ยังรอคิว
    const working = job.group !== 0 && exists(worker); // ดูก่อนอ่าน โปรเซสที่จบแล้วเขียนผลสุดท้ายไว้แล้วเสมอ
    if (job.group !== 0) job.group = worker;
    job.state = readState(folderOf(job)) ?? job.state;
    if (working) return job;
    if (isRunning(job)) finish(job, job.cancelled ? { status: 'cancelled' } : { status: 'error', error: `Export หยุดกลางทาง โปรเซสที่ทำอยู่ถูกปิดหรือล้ม สั่งใหม่ได้เลย${lastWords(job)}` });
    if (job.state.check?.running) save(job, { check: { error: 'หยุดก่อนตรวจเสร็จ' } });
    return job;
  }
  const lastWords = (job) => {
    const file = path.join(folderOf(job), 'log.txt');
    const log = fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim();
    return log ? `\n${log.slice(-600)}` : '';
  };

  /** เปิดโปรเซสให้งานนี้ แล้วรอจนมันรับงานหรือปิดไป */
  async function launch(job) {
    const folder = folderOf(job);
    const { WATCH_REPORT_DEPENDENCIES, ...env } = process.env; // ของ node --watch
    try {
      // ลิงก์ไปไฟล์ตัวปัจจุบัน แอปคอมไพล์ตัววาดข้อความใหม่ทับชื่อเดิมเมื่อไร งานนี้ก็ยังใช้ตัวที่เข้าคู่กับโค้ดของมัน
      env.CUTPRO_TITLES = path.join(folder, 'render-title');
      fs.rmSync(env.CUTPRO_TITLES, { force: true });
      fs.linkSync(path.join(CACHE_DIR, 'render-title'), env.CUTPRO_TITLES);
    } catch {
      delete env.CUTPRO_TITLES;
    }
    const log = fs.openSync(path.join(folder, 'log.txt'), 'a');
    const child = spawn(process.execPath, [WORKER, folder], { detached: true, stdio: ['ignore', log, log], env });
    fs.closeSync(log);
    child.unref();
    let closed = false;
    child.once('error', () => (closed = true)).once('exit', () => (closed = true));
    job.group = child.pid;
    while (!closed && !workerOf(job)) await sleep(20);
    job.group = workerOf(job) || job.group;
  }

  /** ทำงานนี้จนจบ · งานที่มีโปรเซสทำอยู่แล้วแค่รอ */
  async function work(job) {
    for (let tries = 0; isRunning(job) && !workerOf(job); tries++) {
      if (tries === 2) return finish(job, { status: 'error', error: `เริ่ม Export ไม่ได้${lastWords(job)}` });
      if (tries) await sleep(1000); // โค้ดของแอปอาจกำลังถูกบันทึกทีละไฟล์
      else save(job, { phase: null, startedAt: Date.now() });
      if (isRunning(job)) await launch(job);
    }
    while (isRunning(look(job))) await sleep(LOOK_EVERY);
    if (job.state.status !== 'done') await allGone(job); // ที่เสร็จแล้วยังตรวจวิดีโอต่อ ไม่ต้องรอ
  }

  /** วินาที CPU ที่โปรเซสของงานนี้ใช้ไปแล้ว */
  async function cpuUsed({ group }) {
    if (!group) return 0;
    const { stdout } = await execFileAsync('ps', ['-o', 'time=', '-g', String(group)]);
    return stdout.trim().split(/\s+/).reduce((sum, time) => sum + time.split(':').reduce((whole, part) => whole * 60 + Number(part), 0), 0);
  }

  const queue = (job) => {
    const run = () => work(job).catch((err) => finish(job, { status: 'error', error: err.message }));
    void exportInTurn(() => endOrStall(run(), () => cpuUsed(job)));
  };

  /** งานที่ยังรอคิวอยู่: เหลืออีกกี่งานข้างหน้า และตอนนี้กำลังทำงานไหน · null = ไม่ได้รอ */
  function placeInQueue(job) {
    if (job.state.phase !== 'queued') return null;
    const all = [...jobs.values()];
    const before = all.slice(0, all.indexOf(job)).filter(isRunning);
    const now = before.findLast((j) => j.state.phase !== 'queued');
    return { ahead: before.length, name: now ? path.basename(now.state.outputPath) : null, progress: now?.state.progress ?? 0 };
  }

  function dropOld() {
    for (const { name } of fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const job = jobs.get(name);
      if ((job && isRunning(job)) || Date.now() - fs.statSync(path.join(dir, name)).mtimeMs < KEEP) continue;
      jobs.delete(name);
      dropTemp([path.join(dir, name)]);
    }
  }

  const stillOpen = () => {
    if ([...jobs.values()].some(isRunning)) fs.writeFileSync(lastSeen, '');
  };
  setInterval(stillOpen, 10_000).unref();

  return {
    /** สั่ง Export → { jobId, outputPath } · request = { project: { tracks, clips, assets }, settings, rangeStart, rangeEnd, overwrite } */
    add(outputPath, request) {
      dropOld();
      const id = crypto.randomBytes(6).toString('hex');
      // เรนเดอร์ลงชื่อชั่วคราวก่อน ยกเลิกหรือพังกลางทาง ไฟล์เดิมชื่อเดียวกันจึงยังอยู่ครบ
      const workPath = path.join(path.dirname(outputPath), `${path.parse(outputPath).name.slice(0, 40)}.rendering-${id}.mp4`);
      const orderedAt = Math.max(Date.now(), ([...jobs.values()].at(-1)?.state.orderedAt ?? 0) + 1);
      const job = { id, state: { status: 'running', phase: 'queued', progress: 0, outputPath, workPath, error: null, orderedAt, startedAt: orderedAt } };
      fs.mkdirSync(folderOf(job));
      fs.writeFileSync(path.join(folderOf(job), 'request.json'), JSON.stringify(request));
      save(job);
      jobs.set(id, job);
      stillOpen();
      queue(job);
      return { jobId: id, outputPath };
    },

    /** สถานะที่หน้าแอปเห็น · null = ไม่มีงานนี้ */
    view(id) {
      const job = jobs.get(id);
      if (!job) return null;
      const { status, progress, outputPath, error, phase, loudness = null, check = null, startedAt } = look(job).state;
      return { id, status, progress, outputPath, error, phase, queue: placeInQueue(job), loudness, check, elapsedSec: Math.round((Date.now() - startedAt) / 1000) };
    },

    /** ยกเลิก → true เมื่อมีงานนี้ · งานที่จบไปแล้วไม่เปลี่ยน */
    async cancel(id) {
      const job = jobs.get(id);
      if (!job) return false;
      if (!isRunning(look(job))) return true;
      job.cancelled = true;
      stop(job);
      for (let i = 0; i < 50 && job.group && exists(-job.group); i++) await sleep(20);
      if (isRunning(look(job))) finish(job, { status: 'cancelled' }); // ยังไม่เริ่ม หรือค้างจนปิดไม่ลง
      return true;
    },

    busy: () => [...jobs.values()].some(isRunning),

    /** อ่านงานที่ API ตัวก่อนทิ้งไว้แล้วทำต่อ · เรียกหลังจองพอร์ตได้แล้วเท่านั้น แอปที่เปิดซ้อนจะได้ไม่ทำงานเดียวกัน */
    restore() {
      const away = Date.now() - (fs.statSync(lastSeen, { throwIfNoEntry: false })?.mtimeMs ?? 0);
      const found = fs.readdirSync(dir).map((id) => ({ id, state: readState(path.join(dir, id)) })).filter((job) => job.state);
      for (const job of found.sort((a, b) => a.state.orderedAt - b.state.orderedAt)) {
        jobs.set(job.id, job);
        const worker = workerOf(job);
        if (worker && exists(worker) && !isWorker(worker, job.id)) job.group = 0; // ระบบเอาเลขไปให้โปรแกรมอื่นแล้ว
        if (!isRunning(look(job))) continue;
        if (!worker) job.state.phase = 'queued';
        if (!worker && away > AWAY) finish(job, { status: 'error', error: 'แอปถูกปิดไปก่อนถึงคิวของงานนี้ สั่ง Export ใหม่ได้เลย' });
        else queue(job);
      }
      dropOld();
      stillOpen();
    },
  };
}

/** pid นี้คือโปรเซสของงานนี้จริงไหม · ดูไม่ได้ถือว่าใช่ */
function isWorker(pid, id) {
  try {
    return execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)]).toString().includes(id);
  } catch {
    return true;
  }
}
