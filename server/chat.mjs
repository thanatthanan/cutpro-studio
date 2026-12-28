// ============================================================
// คำสั่ง ./cutpro สำหรับแชตที่ช่วยตัดคลิป: ถามแอปที่เปิดอยู่ แล้วพิมพ์คำตอบสั้น ๆ พร้อมแผ่นภาพให้ดู
// วิธีใช้อยู่ใน CLAUDE.md · อ่านอย่างเดียว ยกเว้น new ที่สร้างโฟลเดอร์, draft, voice และ post ที่สร้างไฟล์ใหม่ (ไม่ทับไฟล์ที่มีคนแก้)
// และ old --move ที่ย้ายรุ่นเก่าเข้า _Old_Versions
// ============================================================
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { LOOPS, MOVES } from '../shared/titleScene.mjs';
import { TITLE_GROUPS, TITLE_TEMPLATES } from '../shared/titleTemplates.mjs';
import { createProjectFile, parseProject, readProjectText, writeFileAtomic } from './projectFile.mjs';
import { joinWords, speechLines } from './transcripts.mjs';

const execFileAsync = promisify(execFile);
const APP = process.env.CUTPRO_API ?? 'http://localhost:3001';
const CACHE = path.join(import.meta.dirname, '..', '.cache');
const THUMBS = path.join(CACHE, 'shots', 'thumbs');
const FONT = '/System/Library/Fonts/Helvetica.ttc';

const HELP = `วิธีใช้ (แอปต้องเปิดอยู่)
  cutpro clips   ทุกคลิปอยู่ขั้นไหน และใครต้องทำอะไรต่อ (รายการเดียวกับหน้า "งานคลิป")    --kind long|short|review|animation
      --all  รวมคลิปที่ลงแล้วและคลิปที่ซ่อนไว้
  cutpro clips "<ชื่อคลิป เลข หรือทริป>"   รายละเอียดของคลิปนั้น: ไฟล์ทุกอย่าง โพสต์ เพลง เครดิต ป้าย AI และขั้นต่อไป
  cutpro find "<สิ่งที่อยากเห็น>"      ค้นช็อตจากฟุตเทจทั้งหมดบน NAS ใส่ชื่อทริปรวมไปด้วยได้
      --vertical | --wide  ขอแนวตั้งหรือแนวนอนก่อน    --limit 20    --length 5 (วินาทีที่จะใช้)
      --skip <โปรเจกต์หรือโฟลเดอร์>  ไม่เอาช่วงที่ใช้ไปแล้ว (ใส่ซ้ำได้)
  cutpro trip ["<ชื่อทริป วันที่ โฟลเดอร์ หรือไฟล์>"]   ไล่ดูทุกคลิปในทริป (ไม่ใส่ = รายชื่อทริป)
  cutpro look "<วิดีโอ>" [เริ่ม] [จบ]   ดูภาพจริงในช่วงนั้น พร้อมเวลากำกับทุกภาพ    --count 12
  cutpro words "<วิดีโอ เสียง หรือโปรเจกต์>" [เริ่ม] [จบ]   อ่านบทพูดพร้อมเวลา    --each เวลาของทุกคำ
  cutpro words "<ชื่อทริปหรือวันที่>"   อ่านทุกคำพูดในทริปเรียงตามเวลาจริง
  cutpro new short "<ชื่ออังกฤษ>" --trip "<ทริปหรือวันที่>" --category "<หมวด>"   เริ่มคลิปใหม่: หาเลขถัดไป สร้างโฟลเดอร์งานกับ Export แล้วตอบที่อยู่ไฟล์
  cutpro new long "<ชื่ออังกฤษ>" --trip "<ทริปหรือวันที่>"    --trip-name "<ชื่ออังกฤษ>" เมื่อทริปนั้นยังไม่มีโฟลเดอร์งาน
  cutpro new review <เลขสินค้า> ["<ชื่อไทยสั้น>"]    cutpro new animation "<ชื่อไทย>" --category "<หมวด>"    --wide = 16:9
      --report บอกชื่อและที่อยู่อย่างเดียว ไม่สร้างโฟลเดอร์และไม่จองเลข
  cutpro old "<วิดีโอหรือโปรเจกต์>"   ดูว่าคลิปนี้มีไฟล์รุ่นเก่าอะไรที่ยังไม่ได้เก็บ    --move ย้ายเข้า _Old_Versions
      --also "<ชื่อไฟล์>"  ย้ายไฟล์ที่แอปรอให้ผู้ใช้ยืนยันด้วย (ใส่ซ้ำได้)
  cutpro draft "<แผน.json>"   ร่างคลิปจากแผนที่เขียนไว้ แล้วตรวจและทำแผ่นภาพให้เลย (รูปแบบของแผนอยู่ใน CLAUDE.md)
      แผนที่มี shots = คลิปสั้น 9:16    แผนที่มี chapters = คลิปยาว 16:9
  cutpro voice "<เสียงที่อัด>" "<โปรเจกต์.cutpro.json>" ["<บทพากย์>"]   วางเสียงพากย์ให้ตรงบทและภาพ บันทึกเป็นเวอร์ชันถัดไป
      ใส่ไฟล์เสียงได้หลายไฟล์ เรียงตามที่อัด ไฟล์หลังใช้แทนประโยคเดิม    ไม่ใส่บท = ใช้บทล่าสุดข้างไฟล์โปรเจกต์
      ไม่ใส่โปรเจกต์ (แอนิเมชัน) = ได้ไฟล์เสียงที่จัดเวลาตรงบทแล้ว    --no-subs ไม่ใส่ซับ    --report บอกผลอย่างเดียว ไม่สร้างไฟล์
  cutpro titles ["<หมวดหรือชื่อแบบ>"]   ดูเทมเพลตข้อความทุกแบบพร้อมภาพ (วิธีใส่ในโปรเจกต์อยู่ใน CLAUDE.md)
  cutpro show "<โปรเจกต์.cutpro.json>" [เริ่ม] [จบ]   ดูภาพของทุกช็อตบนไทม์ไลน์ เหมือนที่จะได้ตอน Export    --count 3 (ภาพต่อช็อต ไล่จากต้นถึงท้าย)
  cutpro check "<โปรเจกต์.cutpro.json>"   ตรวจไฟล์ก่อนส่งให้ผู้ใช้
  cutpro check "<วิดีโอ.mp4>" ["<โปรเจกต์.cutpro.json>"]   ตรวจวิดีโอที่ Export แล้ว ใส่โปรเจกต์ด้วยจะเทียบกับไทม์ไลน์ให้
  cutpro post "<วิดีโอ.mp4 หรือโปรเจกต์>"   ดูว่าชุดโพสต์ของคลิปนี้ขาดอะไร พร้อมเฟรมที่น่าทำปก เครดิตเพลง และสิ่งที่ต้องทำก่อนกดโพสต์
  cutpro post "<วิดีโอ.mp4 หรือโปรเจกต์>" "<ชุดโพสต์.json>"   ทำปกและไฟล์แคปชันตามแผน แล้วอัปเดต PostDesk (รูปแบบอยู่ใน CLAUDE.md) แอปไม่โพสต์เอง
ทุกคำสั่งใส่ --json ได้ (ข้อมูลดิบ) · --out <โฟลเดอร์> เลือกที่เก็บแผ่นภาพ`;

process.stdout.on('error', (err) => process.exit(err.code === 'EPIPE' ? 0 : 1)); // ผู้อ่านปิดก่อนพิมพ์จบ เช่น | head

const stop = (text, code = 2) => {
  console.error(text);
  process.exit(code);
};
const readArgs = () => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        vertical: { type: 'boolean' },
        wide: { type: 'boolean' },
        limit: { type: 'string', default: '20' },
        length: { type: 'string', default: '5' },
        skip: { type: 'string', multiple: true, default: [] },
        count: { type: 'string' },
        each: { type: 'boolean' },
        'no-subs': { type: 'boolean' },
        report: { type: 'boolean' },
        trip: { type: 'string' },
        'trip-name': { type: 'string' },
        category: { type: 'string' },
        kind: { type: 'string' },
        all: { type: 'boolean' },
        move: { type: 'boolean' },
        also: { type: 'string', multiple: true, default: [] },
        json: { type: 'boolean' },
        out: { type: 'string', default: path.join(os.tmpdir(), 'cutpro-sheets') },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (err) {
    return stop(`${err.message}\n\n${HELP}`);
  }
};
const { positionals, values: opt } = readArgs();
const [command, target = '', ...range] = positionals;
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

async function api(route, body) {
  let res;
  try {
    res = await fetch(APP + route, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    stop('แอป CutPro ยังไม่ได้เปิด: เปิดด้วย open ~/cutpro-studio/Start_CutPro.command แล้วสั่งใหม่');
  }
  const answer = await res.json().catch(() => ({ error: `แอปตอบกลับผิดปกติ (${res.status})` }));
  if (answer.conflict) stop(`มีเวอร์ชันที่ใหม่กว่าไฟล์นี้แล้ว: ${answer.conflict.newer?.name ?? ''} ใช้ไฟล์นั้นแทน`);
  if (!res.ok) stop(answer.error ?? `แอปตอบกลับผิดปกติ (${res.status})`);
  return answer;
}

const readProject = (file) => {
  try {
    return parseProject(readProjectText(file));
  } catch (err) {
    return stop(`อ่านไฟล์โปรเจกต์ไม่ได้: ${err.message}`);
  }
};
const mustExist = (file) => fs.existsSync(file) || stop(`ไม่พบไฟล์ ${file || '(ยังไม่ได้บอกชื่อไฟล์)'}`);

// ---------- แผ่นภาพ ----------

/** ขนาดของภาพในช่อง: ด้านยาว = side */
const fit = ({ width, height }, side) => {
  const k = side / Math.max(width, height);
  return [width * k, height * k];
};

/**
 * รวมหลายภาพเป็นแผ่นเดียว มีป้ายกำกับมุมซ้ายบน (below = ซ้ายล่าง) · แนวนอนกับแนวตั้งแยกคนละแผ่น ภาพจะได้ไม่เล็ก
 * pictures = [{ file, label, width, height }] → [{ file, labels }] · pairs = จำนวนภาพที่ต้องอยู่แถวเดียวกัน
 */
async function sheets(pictures, { side = 288, wide = 1500, tall = 1300, pairs = 1, below = false } = {}) {
  fs.mkdirSync(opt.out, { recursive: true });
  const groups = [pictures.filter((p) => p.width > p.height), pictures.filter((p) => p.width <= p.height)];
  const out = [];
  for (const group of groups.filter((g) => g.length)) {
    // ภาพจัตุรัสย่อลงหน่อยเมื่ออยู่กับภาพแนวตั้ง
    const tallest = Math.max(...group.map((p) => fit(p, side)[1]));
    const widest = Math.min(tallest * 0.75, Math.max(...group.map((p) => fit(p, side)[0]))) || side;
    const [w, h] = [group[0].width > group[0].height ? side : widest, tallest].map((v) => Math.round(v / 2) * 2);
    const fits = Math.floor(wide / (w + 4));
    const columns = fits > pairs ? fits - (fits % pairs) : fits;
    const page = columns * Math.max(1, Math.floor(tall / (h + 4)));
    for (let i = 0; i < group.length; i += page) {
      const part = group.slice(i, i + page);
      const name = crypto.createHash('md5').update(JSON.stringify([part, w, h, below])).digest('hex').slice(0, 10);
      const file = path.join(opt.out, `${name}.jpg`);
      const cell = (label) =>
        `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:-1:-1:color=0x202020,setsar=1,format=yuv420p` +
        (label ? `,drawtext=fontfile=${FONT}:text='${label}':x=8:y=${below ? 'h-th-8' : 7}:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=6` : '');
      const draw = (labelled) =>
        execFileAsync('ffmpeg', [
          '-nostdin', '-v', 'error', '-y',
          ...part.flatMap((p) => ['-i', p.file]),
          '-filter_complex',
          `${part.map((p, n) => `[${n}:v]${cell(labelled && p.label)}[c${n}]`).join(';')};${part.map((_, n) => `[c${n}]`).join('')}concat=n=${part.length}:v=1:a=0,` +
            `tile=${Math.min(columns, part.length)}x${Math.ceil(part.length / columns)}:padding=4:color=0x202020`,
          '-frames:v', '1', '-q:v', '4', file,
        ]);
      await draw(true).catch(() => draw(false)); // ffmpeg บางรุ่นเขียนตัวหนังสือไม่ได้: เรียงซ้ายไปขวา บนลงล่าง
      out.push({ file, labels: part.map((p) => p.label) });
    }
  }
  return out;
}

/** ['1','2','3','5'] → "1–3, 5" */
const ranges = (labels) => {
  const runs = [];
  for (const n of labels.map(Number)) {
    if (runs.at(-1)?.[1] === n - 1) runs.at(-1)[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(', ');
};
const printSheets = (list) => {
  for (const { file, labels } of list) console.log(`ภาพ ${ranges(labels)}: ${file}`);
};

// ---------- ค้นช็อต ----------

/** ช่วงของฟุตเทจที่โปรเจกต์ (หรือทุกโปรเจกต์ในโฟลเดอร์) ใช้ไปแล้ว */
function usedRanges(places) {
  const files = places.flatMap((p) => {
    mustExist(p);
    if (!fs.statSync(p).isDirectory()) return [p];
    return fs.readdirSync(p, { recursive: true }).filter((f) => f.endsWith('.cutpro.json') && !f.includes('_Old_Versions')).map((f) => path.join(p, f));
  });
  return files.flatMap((f) => {
    const { clips = [], assets = {} } = readProject(f);
    return clips
      .filter((c) => c.type === 'video' && assets[c.assetId]?.path)
      .map((c) => ({ name: path.basename(assets[c.assetId].path), from: c.sourceStart, to: c.sourceStart + c.duration * (c.effects?.speed || 1) }));
  });
}

const size = (c) => `${c.width}×${c.height}`;
const thumb = (key, frame) => path.join(THUMBS, `${key}-${frame}.jpg`);

async function warnOffline() {
  const { offline, total, read } = await api('/api/shots/status');
  if (offline) console.log('หมายเหตุ: ตอนนี้ NAS ไม่ได้ต่ออยู่ ค้นได้ แต่ยังเปิดไฟล์จริงไม่ได้');
  if (read < total) console.log(`หมายเหตุ: คลังอ่านแล้ว ${read} จาก ${total} คลิป คลิปใหม่อาจยังค้นไม่เจอ`);
}

async function find() {
  if (!target) stop(HELP);
  const { shots, unknown, place } = await api('/api/shots/search', {
    text: target,
    limit: Number(opt.limit),
    length: Number(opt.length),
    vertical: opt.vertical ? true : opt.wide ? false : undefined,
    avoid: opt.skip.length ? usedRanges(opt.skip) : undefined,
    ask: true,
  });
  if (opt.json) return console.log(JSON.stringify({ shots, unknown, place }));
  if (place) console.log(`เฉพาะทริปที่ชื่อมีคำว่า "${place}"`);
  if (unknown.length) console.log(`ไม่รู้จักคำว่า: ${unknown.join(', ')} (ลองคำอื่น หรือคำอังกฤษที่บอกสิ่งที่เห็นในภาพ)`);
  if (!shots.length) console.log('ไม่พบช็อตที่ตรง');
  shots.forEach((s, i) => {
    console.log(`${i + 1}. ใช้ ${s.start}–${r2(s.start + s.length)} วิ (ภาพที่ ${r1(s.t)}) · ${s.date} ${s.title} · ${size(s)} ยาว ${r1(s.duration)} วิ\n   ${s.says || '(ยังไม่มีคำบรรยาย)'}\n   ${s.path}`);
  });
  if (shots.length) printSheets(await sheets(shots.map((s, i) => ({ ...s, file: thumb(s.key, s.frame), label: String(i + 1) }))));
  await warnOffline();
}

async function trip() {
  const { clips, trips } = await api('/api/shots/browse', { where: target });
  if (opt.json) return console.log(JSON.stringify({ clips, trips }));
  if (trips) {
    if (target) console.log(`ไม่พบทริปที่ชื่อมีคำว่า "${target}" ทริปที่มี:`);
    for (const t of trips) console.log(`${t.trip} · ${t.clips} คลิป · ${Math.max(1, Math.round(t.seconds / 60))} นาที`);
    return;
  }
  const pictures = [];
  let folder = '';
  for (const c of clips) {
    if (path.dirname(c.path) !== folder) console.log(`\n${(folder = path.dirname(c.path))}/`);
    console.log(`${c.name} · ยาว ${r1(c.duration)} วิ · ${size(c)}`);
    for (const s of c.scenes) {
      pictures.push({ ...c, scenes: undefined, file: thumb(c.key, s.frame), label: String(pictures.length + 1) });
      const written = /[ก-๙]{5}/.test(s.text) ? ` · มีตัวหนังสือ "${s.text.slice(0, 60)}"` : ''; // ป้ายภาษาไทย ตัวอังกฤษที่อ่านได้มักเพี้ยน
      console.log(`  ${pictures.length}. ${s.from}–${s.to} วิ · ${s.says || '(ยังไม่มีคำบรรยาย)'}${written}`);
    }
  }
  console.log('');
  printSheets(await sheets(pictures));
  await warnOffline();
}

// ---------- ดูภาพจริง ----------

async function look() {
  mustExist(target);
  const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', target]);
  const duration = Number(stdout) || 0;
  const from = Math.max(0, Number(range[0] ?? 0));
  const to = Math.min(duration, Number(range[1] ?? duration));
  if (!(to > from)) stop(`ช่วงเวลาไม่ถูกต้อง ไฟล์นี้ยาว ${r1(duration)} วิ`);
  const n = Math.max(1, Math.min(40, Number(opt.count ?? 12)));
  const times = Array.from({ length: n }, (_, i) => r2(from + ((i + 0.5) * (to - from)) / n));
  const id = crypto.createHash('md5').update(target).digest('hex').slice(0, 8);
  fs.mkdirSync(opt.out, { recursive: true });
  const frames = [];
  const queue = times.map((t) => ({ t, file: path.join(opt.out, `${id}-${t}.jpg`) }));
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-hwaccel', 'videotoolbox', '-ss', String(job.t), '-i', target, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),480,-2)':'if(gt(iw,ih),-2,480)'", '-q:v', '3', job.file]).catch(() => null);
      if (!fs.existsSync(job.file)) continue;
      const { stdout: dims } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', job.file]);
      const [width, height] = dims.trim().split(',').map(Number);
      frames.push({ ...job, width, height, label: String(job.t) });
    }
  }));
  if (!frames.length) stop('ดึงภาพจากไฟล์นี้ไม่ได้');
  frames.sort((a, b) => a.t - b.t);
  if (opt.json) return console.log(JSON.stringify(frames));
  for (const s of await sheets(frames, { side: 380 })) console.log(`ภาพที่ ${s.labels.join(', ')} วิ: ${s.file}`);
}

// ---------- บทพูด ----------

const PATIENCE = 100000; // แชตรอคำสั่งหนึ่งได้ราว 2 นาที เกินนี้ให้สั่งซ้ำแทน

/**
 * บทพูดของไฟล์ รอจนถอดเสร็จ (ไฟล์ที่ยังไม่เคยถอด แอปถอดให้เดี๋ยวนั้น) → Map ของ path → { words } หรือ { error }
 * lengthOf(files) = ความยาวรวม ใช้บอกว่าเหลืออีกกี่นาที
 */
async function transcriptsOf(files, lengthOf = () => 0) {
  const out = new Map();
  const started = Date.now();
  let waitedFor = [];
  for (;;) {
    const waiting = files.filter((f) => !out.has(f));
    if (!waiting.length) return out;
    const { items } = await api('/api/transcripts/status', { files: waiting.map((f) => ({ id: f, path: f, urgent: true })) });
    for (const f of waiting) {
      const { state, key, error } = items[f];
      if (state === 'ready') out.set(f, await api(`/api/transcripts/${key}`));
      else if (state === 'error' || state === 'missing') out.set(f, { words: [], error: error ?? 'ไม่พบไฟล์' });
    }
    const left = files.filter((f) => !out.has(f));
    if (left.length && Date.now() - started > PATIENCE) {
      const done = lengthOf(waitedFor.filter((f) => out.has(f)));
      const more = done ? ` อีกราว ${Math.ceil((lengthOf(left) / done) * (PATIENCE / 60000))} นาที` : '';
      stop(`ยังถอดเสียงไม่เสร็จอีก ${left.length} ไฟล์${more} แอปทำต่อให้อยู่ สั่งคำสั่งเดิมอีกครั้งในอีกสักครู่`, 3);
    }
    if (left.length && !waitedFor.length) console.error(`กำลังถอดเสียง ${left.length} ไฟล์ …`);
    if (!waitedFor.length) waitedFor = left;
    if (left.length) await new Promise((r) => setTimeout(r, Math.min(5000, 1000 + left.length * 50)));
  }
}

/** เวลาเริ่มอัดจากชื่อไฟล์ของกล้อง → { day: "2026-01-31", at: ms } · null = ชื่อไม่ได้บอก */
function recordedAt(name) {
  const [, y, mo, d, h, mi, s] = /(20\d\d)(\d\d)(\d\d)_?(\d\d)(\d\d)(\d\d)/.exec(name) ?? [];
  return y ? { day: `${y}-${mo}-${d}`, at: new Date(y, mo - 1, d, h, mi, s).getTime() } : null;
}
const timeOfDay = (ms) => new Date(ms).toTimeString().slice(0, 5);

/** ทุกคำพูดในทริป เรียงตามเวลาจริง */
async function wordsOfTrip() {
  const { clips, trips } = await api('/api/shots/browse', { where: target });
  if (trips) stop(target ? `ไม่พบไฟล์หรือทริปชื่อ "${target}" ดูชื่อทริปด้วย cutpro trip` : HELP);
  const seconds = new Map(clips.map((c) => [c.path, c.duration]));
  const texts = await transcriptsOf(clips.map((c) => c.path), (files) => files.reduce((n, f) => n + seconds.get(f), 0));
  // กล้องที่ไม่ได้ตั้งนาฬิกาให้เวลาผิดไปหลายปี เรียงรวมกับกล้องอื่นไม่ได้ แยกไว้ท้ายสุด
  const date = Date.parse(/20\d\d-\d\d(-\d\d)?/.exec(clips[0].trip)?.[0]);
  const when = (name) => {
    const rec = recordedAt(name);
    return rec && !(Math.abs(rec.at - date) > 60 * 86400000) ? rec : null;
  };
  const all = clips
    .map((c) => ({ ...c, scenes: undefined, says: c.scenes[0]?.says ?? '', recorded: when(c.name), ...texts.get(c.path) }))
    .sort((a, b) => (a.recorded?.at ?? Infinity) - (b.recorded?.at ?? Infinity) || 0);
  if (opt.json) return console.log(JSON.stringify(all.map(({ path: file, duration, says, words: said, error }) => ({ path: file, duration, says, words: said, error }))));

  const talks = all.filter((c) => c.words.length >= 4);
  console.log(`${clips[0].trip} · ${clips.length} คลิป · มีคนพูด ${talks.length} คลิป (วินาทีด้านหน้าคือเวลาในไฟล์)`);
  let [day, before] = ['', 0];
  for (const c of talks) {
    const { recorded: rec } = c;
    const now = rec?.day ?? 'ไม่รู้เวลาจริง (นาฬิกากล้องไม่ตรงกับวันเดินทาง หรือชื่อไฟล์ไม่บอกเวลา)';
    if (now !== day) console.log(`\n${(day = now)}`);
    else if (rec && rec.at - before > 20 * 60000) console.log(`\n— เว้นไป ${Math.round((rec.at - before) / 60000)} นาที —`);
    if (rec) before = rec.at + c.duration * 1000;
    console.log(`\n${rec ? `${timeOfDay(rec.at)} น. · ` : ''}${c.name} · ยาว ${r1(c.duration)} วิ · ${c.says || '(ยังไม่มีคำบรรยาย)'}`);
    for (const line of speechLines(c.words)) console.log(`  ${r1(line[0][1])}–${r1(line.at(-1)[2])}  ${joinWords(line)}`);
  }
  const few = all.filter((c) => c.words.length && c.words.length < 4);
  if (few.length) console.log(`\nพูดแค่คำสองคำ (อาจเป็นเสียงรอบข้าง): ${few.map((c) => `${c.name} ${r1(c.words[0][1])} วิ "${joinWords(c.words)}"`).join(' · ')}`);
  const failed = all.filter((c) => c.error && !c.error.includes('ไม่มีเสียง'));
  if (failed.length) console.log(`\nถอดเสียงไม่ได้: ${failed.map((c) => `${c.name} (${c.error})`).join(' · ')}`);
  await warnOffline();
}

async function words() {
  if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile()) return wordsOfTrip();
  const [from, to] = [Number(range[0] ?? 0), Number(range[1] ?? Infinity)];
  const inside = ([, a, b]) => b > from && a < to;
  const show = (list, note = '') => {
    if (opt.each) return console.log(list.map(([t, a, b]) => `${t}[${r2(a)}–${r2(b)}]`).join(' '));
    for (const line of speechLines(list)) console.log(`${r2(line[0][1])}–${r2(line.at(-1)[2])}  ${joinWords(line)}${note}`);
  };
  if (!target.endsWith('.json')) {
    const { words: said, error, engine } = (await transcriptsOf([path.resolve(target)])).values().next().value;
    if (error) stop(error);
    if (opt.json) return console.log(JSON.stringify({ engine, words: said.filter(inside) }));
    if (!said.some(inside)) return console.log('ไม่มีคำพูดในช่วงนี้');
    return show(said.filter(inside));
  }

  // โปรเจกต์: เฉพาะเสียงที่ได้ยินจริงบนไทม์ไลน์ เวลาเป็นเวลาบนไทม์ไลน์ · เพลงและ SFX จากคลังไม่นับ
  const { tracks = [], clips = [], assets = {} } = readProject(target);
  const solo = tracks.some((t) => t.type === 'audio' && t.solo);
  const heard = clips
    .filter((c) => {
      const [asset, track] = [assets[c.assetId], tracks.find((t) => t.id === c.trackId)];
      return asset?.hasAudio && !asset.path.includes('/03_Assets/') && track && !track.muted && (!solo || track.solo) && c.enabled !== false && !c.effects?.muted && c.effects?.volume !== 0;
    })
    .sort((a, b) => a.startTime - b.startTime);
  const texts = await transcriptsOf([...new Set(heard.map((c) => assets[c.assetId].path))]);
  const all = [];
  for (const c of heard) {
    const { path: file } = assets[c.assetId];
    const speed = c.effects?.speed || 1;
    const end = c.sourceStart + c.duration * speed;
    const { words: said, error } = texts.get(file);
    if (error) console.error(`${path.basename(file)}: ${error}`);
    const part = said
      .filter(([, a, b]) => Math.min(b, end) - Math.max(a, c.sourceStart) >= (b - a) / 2)
      .map(([t, a, b]) => [t, c.startTime + (a - c.sourceStart) / speed, c.startTime + (b - c.sourceStart) / speed])
      .filter(inside);
    if (!part.length) continue;
    all.push({ clip: c.id, file, words: part });
    if (!opt.json) show(part, `  (${path.basename(file)})`);
  }
  if (opt.json) console.log(JSON.stringify(all));
  else if (!all.length) console.log('ไม่มีคำพูดบนไทม์ไลน์ช่วงนี้');
}

// ---------- ตรวจไฟล์โปรเจกต์ และวิดีโอที่ Export แล้ว ----------

async function check(file = target) {
  mustExist(file);
  const isProject = file.endsWith('.json');
  if (!isProject && range[0]) mustExist(range[0]);
  const answer = isProject
    ? await api('/api/project/check', { path: path.resolve(file) })
    : await api('/api/video/check', { path: path.resolve(file), project: range[0] && path.resolve(range[0]) });
  const { ok, problems, summary: s, credits = [], chapters = [], facts: f } = answer;
  if (opt.json) console.log(JSON.stringify(answer));
  else {
    if (s) console.log(`${s.name} · ${s.duration} วิ · ${s.width}×${s.height} ${s.fps} fps · ภาพ ${s.pictures} ข้อความ ${s.texts} เสียง ${s.sounds} ชิ้น`);
    if (f) console.log(`${path.basename(file)} · ${f.duration} วิ · ${size(f)} ${f.fps} fps · ${f.lufs === null ? 'ไม่มีเสียง' : `${f.lufs} LUFS สูงสุด ${f.peak} dBTP`}`);
    for (const [level, title] of [['fix', isProject ? 'ต้องแก้ก่อนส่ง' : 'ต้องแก้แล้ว Export ใหม่'], ['look', 'ดูอีกที อาจตั้งใจไว้แล้ว']]) {
      const list = problems.filter((p) => p.level === level);
      if (list.length) console.log(`\n${title}`);
      for (const { text, where } of list) {
        console.log(`- ${text}`);
        for (const w of where.slice(0, 6)) console.log(`    ${w.text}`);
        if (where.length > 6) console.log(`    และอีก ${where.length - 6} จุด`);
      }
    }
    if (!problems.length) console.log('ไม่พบปัญหา');
    if (credits.length) console.log(`\nเพลงในคลิปนี้ต้องใส่เครดิตในแคปชัน\n${credits.join('\n')}`);
    if (chapters.length) console.log(`\nบทสำหรับคำบรรยายใน YouTube\n${chapters.join('\n')}`);
    if (ok && !isProject) {
      // ดูรุ่นเก่าไม่ได้ ไม่ทำให้ผลตรวจหาย (api() จะหยุดคำสั่ง)
      const old = await fetch(`${APP}/api/old-files/find`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: path.resolve(file) }) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (old?.items.length) console.log(`\nคลิปนี้มีรุ่นเก่าที่ยังไม่ได้เก็บ ${old.items.length} ไฟล์ ดูด้วย cutpro old "${path.resolve(file)}"`);
    }
    if (ok && isProject) console.log(`\nเปิดดู: http://localhost:5173/?project=${encodeURIComponent(path.resolve(file))}`);
  }
  process.exitCode = ok ? 0 : 1;
}

// ---------- ดูไทม์ไลน์เป็นภาพ ----------

const LIBRARY = '/03_Assets/'; // โลโก้และปุ่มที่ลอยอยู่บนภาพ ไม่นับเป็นช็อต
const MOST = 144;
const AT_ONCE = 48; // ภาพที่ขอแอปในครั้งเดียว
/** เวลาที่ดูในหนึ่งช็อต: ภาพเดียว = กลางช็อต · หลายภาพ = ไล่จากต้นถึงท้าย จะเห็นว่าเริ่มหรือจบไม่สวยไหม */
const moments = (a, b, count) => {
  if (count === 1) return [r2((a + b) / 2)];
  const edge = Math.min(0.15, (b - a) / 4);
  return Array.from({ length: count }, (_, k) => r2(a + edge + (k * (b - a - 2 * edge)) / (count - 1)));
};

/** ช่วงที่ภาพไม่เปลี่ยน: ตัดทุกครั้งที่คลิปภาพชิ้นใดเริ่มหรือจบ → [[เริ่ม, จบ], …] */
function shotsOf({ tracks, clips, assets }) {
  const shown = new Set(tracks.filter((t) => t.type === 'video' && !t.muted).map((t) => t.id));
  const pictures = clips.filter((c) => shown.has(c.trackId) && c.type !== 'text' && c.enabled !== false && !assets[c.assetId]?.path?.includes(LIBRARY));
  const edges = [...new Set(pictures.flatMap((c) => [c.startTime, c.startTime + c.duration]).map(r2))].sort((a, b) => a - b);
  return edges.slice(1).map((end, i) => [edges[i], end]).filter(([a, b]) => b - a >= 0.2 && pictures.some((c) => c.startTime < (a + b) / 2 && c.startTime + c.duration > (a + b) / 2));
}

/** nameAt(วินาที) = ชื่อช็อตที่เขียนบนภาพแทนลำดับ */
async function show(file = target, count = Number(opt.count ?? 1), nameAt = null) {
  mustExist(file);
  const [from, to] = file === target ? [Number(range[0] ?? 0), Number(range[1] ?? Infinity)] : [0, Infinity];
  const all = shotsOf(readProject(file)).map(([a, b], i) => ({ n: i + 1, a, b })).filter(({ a, b }) => b > from && a < to);
  if (!all.length) stop('ไม่มีภาพบนไทม์ไลน์ช่วงนี้');
  const each = Math.max(1, Math.min(9, count));
  const some = all.length * each > MOST ? all.filter((_, i) => Math.floor((i * MOST) / (all.length * each)) !== Math.floor(((i - 1) * MOST) / (all.length * each))) : all;
  const wanted = some.flatMap(({ n, a, b }) => moments(a, b, each).map((t) => ({ n, t })));
  fs.mkdirSync(opt.out, { recursive: true });
  const pictures = [];
  for (let i = 0; i < wanted.length; i += AT_ONCE) {
    const part = wanted.slice(i, i + AT_ONCE);
    const { width, height, frames } = await api('/api/project/frames', { path: path.resolve(file), times: part.map((w) => w.t), height: 960 });
    frames.forEach(({ t, jpeg }, k) => {
      const picture = path.join(opt.out, `${crypto.createHash('md5').update(jpeg).digest('hex').slice(0, 12)}.jpg`);
      fs.writeFileSync(picture, Buffer.from(jpeg, 'base64'));
      const name = nameAt?.(t) ?? String(part[k].n);
      pictures.push({ file: picture, width, height, label: each > 1 ? `${name}  ${t}s` : name, n: part[k].n });
    });
  }
  if (opt.json && file === target) return console.log(JSON.stringify(pictures));
  if (some.length < all.length) console.log(`ไทม์ไลน์มี ${all.length} ช็อต เอามาให้ดู ${some.length} ช็อต ใส่ช่วงเวลาเพื่อดูให้ครบ`);
  if (file === target) for (const { n, a, b } of some) console.log(`${n}. ${a}–${b} วิ`);
  const [{ width, height }] = pictures;
  const flat = width > height;
  const side = each > 1 ? 436 : flat && pictures.length > 12 ? 370 : 560; // คลิปยาวมีหลายสิบช็อต ภาพเล็กลงหน่อย
  // ป้ายเวลาของคลิปยาวอยู่มุมซ้ายบน ชื่อช็อตจึงอยู่ข้างล่าง
  for (const s of await sheets(pictures, { side, tall: 1340, pairs: each, below: flat })) {
    const names = [...new Set(s.labels.map((l) => l.split(' ')[0]))];
    console.log(`ช็อต ${nameAt ? `${names[0]} ถึง ${names.at(-1)}` : ranges(names)}: ${s.file}`);
  }
}

// ---------- เทมเพลตข้อความ ----------

async function titles() {
  const groupOf = (t) => TITLE_GROUPS[t.group];
  const list = TITLE_TEMPLATES.filter((t) => !target || [t.id, t.group].includes(target) || groupOf(t).includes(target) || t.name.includes(target));
  if (!list.length) stop(`ไม่มีหมวดหรือแบบชื่อ "${target}" หมวดที่มี: ${Object.values(TITLE_GROUPS).join(', ')}`);
  if (opt.json) return console.log(JSON.stringify(list));

  // โปรเจกต์ชั่วคราว แบบละคลิปบนพื้นสีกลาง ๆ ให้แอปวาดด้วยตัวเดียวกับ Export
  const [width, height, each] = [1080, 720, 4];
  fs.mkdirSync(opt.out, { recursive: true });
  const [ground, file] = ['titles-ground.png', 'titles.cutpro.json'].map((name) => path.join(opt.out, name));
  await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x5d7180:s=${width}x${height}`, '-frames:v', '1', ground]);
  const effects = { posX: 0, posY: 0, scale: 100, opacity: 100, speed: 1, volume: 100, muted: false };
  const clip = { startTime: 0, duration: each * list.length, sourceStart: 0, enabled: true, effects };
  const project = {
    version: 1,
    sequence: { name: 'titles', width, height, fps: 30 },
    tracks: [0, 1].map((order) => ({ id: `v${order + 1}`, name: `V${order + 1}`, type: 'video', order, muted: false, solo: false, locked: false })),
    clips: [
      { ...clip, id: 'ground', trackId: 'v1', type: 'image', assetId: 'ground' },
      ...list.map(({ id, content, rotation = 0 }, i) => ({ ...clip, id, trackId: 'v2', type: 'text', assetId: '', startTime: i * each, duration: each, effects: { ...effects, scale: 150, rotation }, textStyle: { template: id, content } })),
    ],
    assets: { ground: { id: 'ground', path: ground, name: 'ground', mediaType: 'image', duration: 5, width, height } },
  };
  fs.writeFileSync(file, JSON.stringify(project));
  const pictures = [];
  for (let i = 0; i < list.length; i += AT_ONCE) {
    const times = list.slice(i, i + AT_ONCE).map((_, k) => (i + k + 0.5) * each);
    const { frames } = await api('/api/project/frames', { path: file, times, height });
    for (const { jpeg } of frames) {
      const picture = path.join(opt.out, `${crypto.createHash('md5').update(jpeg).digest('hex').slice(0, 12)}.jpg`);
      fs.writeFileSync(picture, Buffer.from(jpeg, 'base64'));
      pictures.push({ file: picture, width, height, label: String(pictures.length + 1) });
    }
  }
  let group;
  list.forEach((t, i) => {
    if (t.group !== group) console.log(`${(group = t.group) && i ? '\n' : ''}${groupOf(t)} (${t.group})`);
    const { animIn, animLoop } = t.style;
    const moves = [animIn && `เข้าแบบ${MOVES[animIn].label}`, animLoop && LOOPS[animLoop].label, t.rotation && `ใส่ rotation ${t.rotation} ใน effects`].filter(Boolean);
    console.log(`${i + 1}. ${t.id} · ${t.name} · "${t.content.replace(/\n/g, ' / ')}"${moves.length ? ` · ${moves.join(' · ')}` : ''}`);
  });
  console.log('');
  printSheets(await sheets(pictures, { side: 370 }));
}

// ---------- ร่างคลิป ----------

const stamp = (text) => crypto.createHash('md5').update(text).digest('hex');
/** ไฟล์ที่คำสั่งนี้เขียน จดลายนิ้วมือของเนื้อไฟล์ไว้ไฟล์ละใบ จะได้รู้ว่ามีใครแก้หรือยัง */
const slip = (file) => path.join(CACHE, 'drafts', stamp(file));
/** ทับได้: ยังไม่มีไฟล์นี้ หรือคำสั่งนี้เขียนไว้เองและยังไม่มีใครแก้ */
const mayWrite = (file) => !fs.existsSync(file) || (fs.existsSync(slip(file)) && fs.readFileSync(slip(file), 'utf8') === stamp(readProjectText(file)));

function write(file, text) {
  if (fs.existsSync(file)) writeFileAtomic(file, text);
  else if (!createProjectFile(file, text)) stop(`มีไฟล์นี้อยู่แล้ว: ${file}`);
  fs.mkdirSync(path.dirname(slip(file)), { recursive: true });
  fs.writeFileSync(slip(file), stamp(text));
}

/** คลิปยาวต้องดูและฟังหลายสิบช็อต แอปจึงตอบเป็นระยะว่าเหลืออีกเท่าไร และจำที่ทำแล้วไว้ */
async function askDraft(plan, file) {
  const started = Date.now();
  for (;;) {
    const answer = await api('/api/draft', { plan, file });
    if (!answer.left) return answer;
    if (Date.now() - started > PATIENCE - 25000) stop(`ยัง${answer.doing}ไม่ครบ เหลืออีก ${answer.left} รายการ แอปจำที่ทำแล้วไว้ สั่งคำสั่งเดิมอีกครั้งเพื่อทำต่อ`, 3);
    console.error(`กำลัง${answer.doing} เหลืออีก ${answer.left} รายการ …`);
  }
}

/** 83.4 → "1:23.4" */
const clock = (t) => `${Math.floor(r1(t) / 60)}:${(r1(t) % 60).toFixed(1).padStart(4, '0')}`;
const brief = (text, most) => (text.length > most ? `${text.slice(0, most)}…` : text).replace(/\s+/g, ' ');

const printShort = ({ song, shots }) => {
  console.log(song ? `เพลง ${song.name} เริ่มที่ ${r1(song.start)} วิของเพลง · ${song.clear ? `${song.bpm} จังหวะต่อนาที ภาพตัดตรงจังหวะ` : 'จังหวะไม่ชัด จึงตัดตามเวลาที่ขอ'}` : 'ไม่มีเพลง');
  for (const s of shots) console.log(`${s.n}. ${r2(s.start)}–${r2(s.end)} วิ · ${s.file} ${r1(s.from)}–${r1(s.to)}${s.text ? ` · ${brief(s.text, 200)}` : ''}`);
};
const HEARD = { talk: 'พูดว่า', loud: 'เสียงจริงเด่น', soft: 'เสียงบรรยากาศ' };
const printLong = ({ chapters, songs, shots }) => {
  console.log(`ยาว ${clock(chapters.at(-1).end)} นาที · ${chapters.length} บท · ${shots.length} ช็อต`);
  for (const s of songs) console.log(`เพลง ${clock(s.start)}–${clock(s.end)} · ${s.name}`);
  if (!songs.length) console.log('ไม่มีเพลง');
  chapters.forEach((c, i) => {
    console.log(`\n${clock(c.start)}–${clock(c.end)} · ${c.label}`);
    for (const s of shots.filter((x) => x.id.split('.')[0] === String(i + 1))) {
      const more = [HEARD[s.sound] && `${HEARD[s.sound]}${s.words ? ` "${brief(s.words, 70)}"` : ''}`, brief(s.text, 80)].filter(Boolean);
      console.log(`  ${s.id} · ${clock(s.start)}–${clock(s.end)} · ${s.file} ${r1(s.from)}–${r1(s.to)}${more.map((m) => ` · ${m}`).join('')}`);
    }
  });
};

async function draft() {
  let plan;
  try {
    plan = JSON.parse(fs.readFileSync(target === '-' ? 0 : target, 'utf8'));
  } catch (err) {
    stop(`อ่านแผนไม่ได้: ${err.message}`);
  }
  const file = path.resolve(String(plan?.save ?? ''));
  if (!plan?.save?.startsWith?.('/') || !file.endsWith('.cutpro.json')) stop('แผนต้องมี save เป็นที่อยู่เต็มของไฟล์ที่จะสร้าง ลงท้ายด้วย .cutpro.json');
  const exists = fs.existsSync(file);
  if (!mayWrite(file)) stop(`มีไฟล์นี้อยู่แล้ว และไม่ใช่ร่างที่ยังไม่มีใครแก้ ตั้งชื่อเป็นเวอร์ชันถัดไป: ${file}`);

  const started = Date.now();
  const { project, script, ...made } = await askDraft(plan, file);
  const newFolder = fs.mkdirSync(path.dirname(file), { recursive: true }); // บอกให้รู้ เผื่อพิมพ์ชื่อทริปผิด
  write(file, JSON.stringify(project, null, 1));
  // บทพากย์อยู่ข้างโปรเจกต์: ชื่อคลิป_v2 → ชื่อคลิป_Voice_Script_v2.md
  const scriptFile = script ? file.replace(/(_v\d+)?\.cutpro\.json$/i, (_, version = '') => `_Voice_Script${version}.md`) : null;
  const keptScript = scriptFile && !mayWrite(scriptFile);
  if (scriptFile && !keptScript) write(scriptFile, script);
  if (opt.json) return console.log(JSON.stringify({ file, newFolder, script: scriptFile, ...made }));

  console.log(`${exists ? 'ร่างใหม่ทับร่างเดิม' : 'ร่างแล้ว'}: ${file}`);
  if (newFolder) console.log(`สร้างโฟลเดอร์ใหม่: ${newFolder}`);
  if (scriptFile) console.log(keptScript ? `บทพากย์ไม่ได้เขียนใหม่ เพราะมีคนแก้ไว้แล้ว: ${scriptFile}` : `บทพากย์: ${scriptFile}`);
  const { chapters, shots, notes } = made;
  (chapters ? printLong : printShort)(made);
  if (notes.length) console.log(`\nดูอีกที\n${notes.map((n) => `- ${n}`).join('\n')}`);
  console.log('');
  if (!chapters) await show(file, 3); // กลางช็อตด้วย ของที่โผล่มาแวบเดียวไม่อยู่ในภาพต้นกับท้าย
  else if (Date.now() - started > PATIENCE / 2) console.log(`ดูภาพทุกช็อต: cutpro show "${file}"`); // แชตรอไม่ได้นาน แยกเป็นอีกคำสั่ง
  else await show(file, 1, (t) => shots.findLast((s) => s.start <= t && s.end > t)?.id);
  console.log('');
  await check(file);
}

// ---------- วางเสียงพากย์ ----------

/** แอปตอบเป็นระยะว่าเหลืออีกเท่าไร และจำที่ทำแล้วไว้ */
async function askVoice(body) {
  const started = Date.now();
  for (;;) {
    const answer = await api('/api/voice', body);
    if (!answer.left) return answer;
    if (Date.now() - started > PATIENCE - 25000) stop(`ยัง${answer.doing}ไม่ครบ เหลืออีก ${answer.left} รายการ แอปจำที่ทำแล้วไว้ สั่งคำสั่งเดิมอีกครั้งเพื่อทำต่อ`, 3);
    console.error(`กำลัง${answer.doing} เหลืออีก ${answer.left} รายการ …`);
  }
}

const printVoice = ({ lines, extras, dropped, resized = [], notes }) => {
  for (const l of lines) if (l.start !== null) console.log(`${l.n}. ${clock(l.start)}–${clock(l.end)} · ${brief(l.text, 90)}`);
  const list = (title, items, show) => items.length && console.log(`\n${title}\n${items.map((x) => `- ${show(x)}`).join('\n')}`);
  list('ยังไม่ได้พูด อัดเพิ่มเฉพาะข้อนี้แล้วส่งมาพร้อมไฟล์เดิม', lines.filter((l) => l.state === 'missing'), (l) => `ข้อ ${l.n}: ${l.text}`);
  list('ได้ยินไม่ตรงบท ฟังอีกที (แอปอาจฟังผิดเองก็ได้)', lines.filter((l) => l.state === 'changed'), (l) => `ข้อ ${l.n} ${l.start === null ? '' : clock(l.start)} · บท: ${l.text}\n    แอปได้ยิน: ${l.said}`);
  list('พูดเพิ่มจากบท วางต่อจากข้อก่อนหน้า', extras, (x) => `${clock(x.start)} · ${x.text}`);
  list('ไม่ได้ใช้', dropped, (x) => `${x.file} ${clock(x.at)} · ${x.why} · ${brief(x.text, 70)}`);
  list('ช็อตที่ยาวขึ้นหรือสั้นลง', resized, (x) => `${clock(x.at)} · ${x.name} · ${r1(x.before)} → ${r1(x.after)} วิ`);
  list('ดูอีกที', notes, (x) => x);
};

async function voice() {
  const files = positionals.slice(1).map((f) => path.resolve(f));
  const [projects, scripts] = [/\.cutpro\.json$/i, /\.(md|txt)$/i].map((kind) => files.filter((f) => kind.test(f)));
  const recordings = files.filter((f) => !projects.includes(f) && !scripts.includes(f));
  if (!recordings.length || projects.length > 1 || scripts.length > 1) stop('ใส่ไฟล์เสียงที่อัด ตามด้วยไฟล์โปรเจกต์หนึ่งไฟล์ (หรือบทพากย์ ถ้างานนี้ไม่มีโปรเจกต์)');
  files.forEach(mustExist);
  const [[file], [script = null]] = [projects, scripts];
  const write = !opt.report;
  if (!file) {
    if (!script) stop('งานที่ไม่มีโปรเจกต์ต้องบอกบทพากย์ (.md หรือ .txt) มาด้วย');
    const made = await askVoice({ recordings, script, write });
    if (opt.json) return console.log(JSON.stringify(made));
    console.log(made.audio ? `เสียงที่จัดเวลาแล้ว: ${made.audio} · ${clock(made.duration)} นาที\n` : `ถ้าทำไฟล์เสียงจะยาว ${clock(made.duration)} นาที\n`);
    return printVoice(made);
  }
  const { data, version } = await api('/api/project/read', { filePath: file });
  const { project, ...made } = await askVoice({ project: data, file, recordings, script, subtitles: !opt['no-subs'], write });
  const saved = write ? await api('/api/project/save-version', { data: project, filePath: file, version }) : null;
  if (opt.json) return console.log(JSON.stringify({ file: saved?.filePath ?? null, ...made }));
  const { before, after, tracks, voice: spoken } = made;
  console.log(saved ? `วางเสียงพากย์แล้ว: ${saved.filePath}` : 'ยังไม่ได้เขียนไฟล์ (--report)');
  console.log(`บท: ${made.script}`);
  console.log(`เสียงพากย์ ${clock(spoken)} นาที อยู่ที่ ${tracks.voice}${tracks.subtitles ? ` · ซับอยู่ที่ ${tracks.subtitles}` : ''} · คลิปยาว ${clock(before)} → ${clock(after)} นาที`);
  for (const { name, why } of saved?.left ?? []) console.log(`${name} ยังอยู่ที่เดิม: ${why}`);
  console.log('');
  printVoice(made);
  if (!saved) return;
  console.log('');
  await check(saved.filePath);
}

// ---------- เริ่มคลิปใหม่ และเก็บรุ่นเก่า ----------

async function newClip() {
  if (!target) stop(HELP);
  const asked = target === 'review' ? { product: range[0], name: range[1] } : { name: range[0], trip: opt.trip, tripName: opt['trip-name'], category: opt.category, group: opt.category };
  const clip = await api(`/api/new-clip/${opt.report ? 'plan' : 'make'}`, { kind: target, wide: opt.wide, ...asked });
  if (opt.json) return console.log(JSON.stringify(clip));
  console.log(`${clip.name} · ${clip.width}×${clip.height}`);
  console.log(`ไฟล์โปรเจกต์ (ใส่ใน save): ${clip.file}\nโฟลเดอร์ Export: ${clip.exportFolder}`);
  if (clip.newFolders.length) console.log(`${opt.report ? 'โฟลเดอร์ที่จะสร้าง' : 'สร้างโฟลเดอร์แล้ว'}\n${clip.newFolders.map((d) => `- ${d}`).join('\n')}`);
  for (const n of clip.notes) console.log(`หมายเหตุ: ${n}`);
  if (!opt.report) console.log('เลขนี้กันไว้ให้หนึ่งวัน ยังไม่ได้สร้างไฟล์โปรเจกต์');
}

async function old() {
  mustExist(target);
  const file = path.resolve(target);
  const { clip, items } = await api('/api/old-files/find', { file });
  const sure = opt.also.map((name) => items.find((i) => i.name === path.basename(name).normalize('NFC')) ?? stop(`ไม่มี ${name} ในรายการรุ่นเก่าของคลิปนี้`)).map((i) => i.file);
  const out = opt.move ? await api('/api/old-files/move', { file, only: [...items.filter((i) => !i.why).map((i) => i.file), ...sure] }) : null;
  if (opt.json) return console.log(JSON.stringify(out ?? { clip, items }));
  if (!items.length) return console.log(`${clip} ไม่มีรุ่นเก่าที่ต้องเก็บ`);
  const print = (title, some, show) => some.length && console.log(`${title}\n${some.map((i) => `- ${show(i)}`).join('\n')}`);
  const line = (i) => `${i.name} (${i.label}ฝั่ง${i.place === 'Export' ? ' Export' : i.place} · ตัวใหม่คือ ${i.newest})`;
  print(out ? 'ย้ายเข้า _Old_Versions แล้ว' : 'ย้ายได้เลย (ใส่ --move)', out ? out.moved : items.filter((i) => !i.why), line);
  print(out ? 'ยังอยู่ที่เดิม' : 'ถามผู้ใช้ก่อน', out ? out.left : items.filter((i) => i.why), (i) => `${line(i)}: ${i.why}`);
  if (out?.postdesk) console.log(out.postdesk.ok ? 'อัปเดต PostDesk แล้ว' : `ยังไม่ได้อัปเดต PostDesk ${out.postdesk.notes.join(' ')}`);
}

// ---------- งานคลิป ----------

const CLIP_KINDS = { long: 'คลิปยาว', short: 'คลิปสั้น', review: 'รีวิวสินค้า', animation: 'แอนิเมชัน' };
const CLIP_GROUPS = { you: 'รอผู้ใช้', chat: 'แชตทำต่อได้', scheduled: 'ตั้งเวลาแล้ว', unknown: 'รีวิวที่ยังไม่รู้ว่าโพสต์หรือยัง', posted: 'ลงแล้ว', hidden: 'ซ่อนไว้' };
const FILES = { project: 'โปรเจกต์', video: 'วิดีโอ', script: 'บทพากย์', recording: 'เสียงที่อัด', cover: 'ปก', caption: 'แคปชัน' };
const day = (t, timed = true) => new Intl.DateTimeFormat('th-TH', { weekday: 'short', day: 'numeric', month: 'short', ...(timed && { hour: '2-digit', minute: '2-digit' }) }).format(t);
const cellText = ({ text, at, timed, sub, unsure }) => [text, at && day(at, timed ?? true), sub && `(${sub})`, unsure && '(แอปเดาคู่ให้ ผู้ใช้ยังไม่ยืนยัน)'].filter(Boolean).join(' ');

async function clips() {
  if (opt.kind && !CLIP_KINDS[opt.kind]) stop(`--kind ใช้ได้แค่ ${Object.keys(CLIP_KINDS).join(', ')}`);
  const found = await api('/api/clips/list', {});
  const flat = (text) => String(text).normalize('NFC').toLowerCase().replace(/[\s_-]+/g, ' ');
  const wanted = (c) => (!opt.kind || c.kind === opt.kind) && (!target || flat([c.id, c.number, c.name, c.place, ...Object.values(c.files).filter(Boolean).map((f) => path.basename(f))].join(' ')).includes(flat(target)));
  const groups = Object.entries(found.groups).map(([key, rows]) => [key, rows.filter(wanted)]);
  const rows = groups.flatMap(([, some]) => some);
  const exact = target ? rows.filter((c) => flat(c.name) === flat(target) || c.id === target || (c.number !== null && String(c.number) === target.replace(/^0+/, ''))) : [];
  const one = exact.length === 1 ? exact[0] : rows.length === 1 && target ? rows[0] : null;
  const detail = one && (await api('/api/clips/detail', { id: one.id }));
  if (opt.json) return console.log(JSON.stringify(one ? { ...one, detail } : { ...found, groups: Object.fromEntries(groups) }));
  console.log(found.offline ? `${found.offline} ข้อมูลนี้อ่านไว้เมื่อ ${day(found.readAt)}` : `อ่านจาก NAS เมื่อ ${day(found.readAt)}`);
  if (found.sheet?.error) console.log(`สถานะโพสต์ของรีวิวสินค้า: ${found.sheet.error}`);
  if (target && !rows.length) stop(`ไม่พบคลิปที่ชื่อมี "${target}"`, 1);
  if (one) return printClip(one, detail);
  for (const [key, some] of groups) {
    if (!some.length) continue;
    if (!opt.all && !target && ['posted', 'unknown', 'hidden'].includes(key)) {
      console.log(`\n${CLIP_GROUPS[key]} ${some.length} คลิป (ใส่ --all เพื่อดู)`);
      continue;
    }
    console.log(`\n${CLIP_GROUPS[key]} ${some.length} คลิป`);
    for (const c of some) {
      console.log(`- ${c.name} · ${CLIP_KINDS[c.kind]}${c.place && !['รีวิวสินค้า'].includes(c.place) ? ` · ${c.place}` : ''}`);
      console.log(`  ${c.next.text}${c.next.version ? ` v${c.next.version}` : ''} · ตัดต่อ ${cellText(c.cells.edit)} · เสียง ${cellText(c.cells.voice)} · วิดีโอ ${cellText(c.cells.video)} · ชุดโพสต์ ${cellText(c.cells.kit)} · โพสต์ ${cellText(c.cells.post)}`);
      const main = c.files.video ?? c.files.project ?? c.files.script;
      if (main && ['you', 'chat'].includes(key)) console.log(`  ${main}`);
    }
  }
}

function printClip(c, { duration, songs = [], credits = [], ai, old, todo = [], notes = [] }) {
  console.log(`\n${c.name} · ${CLIP_KINDS[c.kind]} · ${c.place}`);
  console.log(`ต่อไป: ${c.next.text}${c.next.version ? ` v${c.next.version}` : ''} (${CLIP_GROUPS[c.group]})`);
  console.log(`ตัดต่อ ${cellText(c.cells.edit)} · เสียงพากย์ ${cellText(c.cells.voice)} · วิดีโอ ${cellText(c.cells.video)}${duration ? ` ${clock(duration)} นาที` : ''} · ชุดโพสต์ ${cellText(c.cells.kit)}`);
  console.log(c.reviewed ? 'ผู้ใช้ตรวจแล้ว พร้อมโพสต์' : 'ผู้ใช้ยังไม่ได้กดว่าตรวจแล้ว');
  if (c.kept) console.log('ผู้ใช้ให้ใช้วิดีโอนี้ตามเดิม ไม่ต้องแก้ตามผลตรวจ');
  for (const [key, name] of Object.entries(FILES)) if (c.files[key]) console.log(`${name}: ${c.files[key]}`);
  if (!Object.values(c.files).some(Boolean)) console.log(`โฟลเดอร์: ${c.folders[0]}`);
  for (const p of c.posts) console.log(`โพสต์: ${p.platform} ${p.date} ${p.time ?? ''} ${{ posted: 'ลงแล้ว', scheduled: 'ตั้งเวลาแล้ว', planned: 'ในแผน' }[p.status]}${p.sure ? '' : ' (แอปเดาคู่ให้)'} ${p.url ?? ''}`.trimEnd());
  for (const s of songs) console.log(`เพลง: ${[s.name, s.ai && `AI (${s.ai})`, s.sung && 'มีเสียงร้อง', !s.known && 'ยังไม่รู้ที่มา'].filter(Boolean).join(' · ')}`);
  for (const k of credits) if (k.missing.length) console.log(`แคปชันที่ยังไม่มีเครดิต "${k.text}": ${k.missing.join(', ')}`);
  if (ai) console.log(`ป้าย AI: ${{ must: 'ต้องติด', look: 'ดูเองว่ามีภาพหรือเสียงจาก AI ที่ดูเหมือนจริงหรือไม่', none: 'ไม่มีเพลงจาก AI' }[ai]}`);
  if (old) console.log(`รุ่นเก่า ${old} รุ่น อยู่ใน _Old_Versions`);
  for (const n of [...c.notes, ...notes]) console.log(`หมายเหตุ: ${n}`);
  if (todo.length && c.files.video) console.log(`ก่อนกดโพสต์\n${todo.map((t) => `- ${t}`).join('\n')}`);
  if (c.next.prompt) console.log(`\nคำสั่งของขั้นต่อไป\n${c.next.prompt}`);
}

// ---------- ชุดโพสต์ ----------

const KINDS = { affiliate: 'คลิปรีวิวสินค้า', short: 'คลิปสั้น', long: 'คลิปยาว' };
const LEVELS = [['fix', 'ต้องแก้ก่อนโพสต์'], ['look', 'ดูอีกที อาจตั้งใจไว้แล้ว']];

function printPost({ clip, songs, credits, chapters, todo, notes, cover, captionFile, product, problems }) {
  console.log(`${clip.name} · ${KINDS[clip.kind]} ${clip.width}×${clip.height} · ${clock(clip.duration)} นาที${product ? ` · ${product.name}` : ''}`);
  console.log(`วิดีโอ: ${clip.video ?? 'ยังไม่ได้ Export'}\nปก: ${cover ?? 'ยังไม่มี'}\nแคปชัน: ${captionFile ?? 'ยังไม่มี'}`);
  for (const n of notes) console.log(`หมายเหตุ: ${n}`);
  for (const s of songs) console.log(`เพลง: ${[s.name, s.ai && `AI (${s.ai})`, s.sung && 'มีเสียงร้อง', !s.known && 'ยังไม่รู้ที่มา'].filter(Boolean).join(' · ')}`);
  if (credits.length) console.log(`เครดิตที่แอปใส่ในแคปชันทุกช่องทางให้\n${credits.map((c) => `  ${c}`).join('\n')}`);
  if (chapters.length) console.log(`บทที่แอปใส่ในคำอธิบาย YouTube ให้: ${chapters.length} บท`);
  for (const [level, title] of LEVELS) {
    const list = problems.filter((p) => p.level === level);
    if (list.length) console.log(`\n${title}\n${list.map((p) => `- ${p.text}`).join('\n')}`);
  }
  console.log(`\nก่อนกดโพสต์\n${todo.map((t) => `- ${t}`).join('\n')}`);
}

async function post() {
  mustExist(target);
  const file = path.resolve(target);
  if (range[0]) {
    mustExist(range[0]);
    let plan;
    try {
      plan = JSON.parse(fs.readFileSync(range[0], 'utf8'));
    } catch (err) {
      stop(`อ่านแผนไม่ได้: ${err.message}`);
    }
    const made = await api('/api/post/save', { file, plan });
    if (opt.json) return console.log(JSON.stringify(made));
    printPost(made);
    console.log(made.files.length ? `\nเขียนแล้ว\n${made.files.map((f) => `- ${f}`).join('\n')}` : '\nไม่มีอะไรต้องเขียนใหม่');
    if (made.postdesk) console.log(made.postdesk.ok ? 'อัปเดต PostDesk แล้ว' : 'ยังไม่ได้อัปเดต PostDesk');
    for (const n of made.postdesk?.notes ?? []) console.log(`- ${n}`);
    process.exitCode = made.problems.some((p) => p.level === 'fix') ? 1 : 0;
    return;
  }
  const [seen, shown] = await Promise.all([api('/api/post/look', { file }), api('/api/post/frames', { file, height: 720 })]);
  fs.mkdirSync(opt.out, { recursive: true });
  const pictures = shown.frames.map(({ t, jpeg }) => {
    const picture = path.join(opt.out, `${crypto.createHash('md5').update(jpeg).digest('hex').slice(0, 12)}.jpg`);
    fs.writeFileSync(picture, Buffer.from(jpeg, 'base64'));
    return { file: picture, width: shown.width, height: shown.height, label: `${t}s` };
  });
  if (opt.json) return console.log(JSON.stringify({ ...seen, frames: pictures }));
  printPost(seen);
  const ready = Object.entries(seen.captions).filter(([, v]) => v);
  if (ready.length) console.log(`\nแคปชันที่มีอยู่ (ใส่เครดิตแล้ว ยังไม่ได้เขียนไฟล์)\n${ready.map(([k, v]) => `[${k}]\n${v}`).join('\n\n')}`);
  if (seen.headline.length) console.log(`\nพาดหัวที่เปิดคลิป: ${seen.headline.join(' / ')}`);
  console.log('\nเฟรมที่คมที่สุดของแต่ละช็อต ตัวเลขคือวินาทีที่ใส่ใน cover.at');
  for (const { file: sheet, labels } of await sheets(pictures, { side: 440, tall: 1340 })) console.log(`${labels.join(' · ')}\n  ${sheet}`);
}

const commands = { clips, find, trip, look, words, new: newClip, draft, voice, titles, show, check, post, old };
if (opt.help || !commands[command]) stop(HELP, opt.help ? 0 : 2);
// บอกแอปเป็นระยะว่าแชตกำลังใช้งานอยู่ งานเบื้องหลังจะได้ไม่แย่งอ่าน NAS · แอปไม่ได้เปิดก็ไม่เป็นไร
const here = () => void fetch(`${APP}/api/shots/chat`, { method: 'POST', signal: AbortSignal.timeout(2000) }).catch(() => {});
here();
setInterval(here, 30000).unref();
await commands[command]();
