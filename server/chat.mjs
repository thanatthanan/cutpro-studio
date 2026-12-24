// ============================================================
// คำสั่ง ./cutpro สำหรับแชตที่ช่วยตัดคลิป: ถามแอปที่เปิดอยู่ แล้วพิมพ์คำตอบสั้น ๆ พร้อมแผ่นภาพให้ดู
// วิธีใช้อยู่ใน CLAUDE.md · อ่านอย่างเดียว ยกเว้น draft ที่สร้างไฟล์โปรเจกต์ใหม่ (ไม่ทับไฟล์ที่มีอยู่)
// ============================================================
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { createProjectFile, parseProject, readProjectText, writeFileAtomic } from './projectFile.mjs';

const execFileAsync = promisify(execFile);
const APP = process.env.CUTPRO_API ?? 'http://localhost:3001';
const CACHE = path.join(import.meta.dirname, '..', '.cache');
const THUMBS = path.join(CACHE, 'shots', 'thumbs');
const FONT = '/System/Library/Fonts/Helvetica.ttc';

const HELP = `วิธีใช้ (แอปต้องเปิดอยู่)
  cutpro find "<สิ่งที่อยากเห็น>"      ค้นช็อตจากฟุตเทจทั้งหมดบน NAS ใส่ชื่อทริปรวมไปด้วยได้
      --vertical | --wide  ขอแนวตั้งหรือแนวนอนก่อน    --limit 20    --length 5 (วินาทีที่จะใช้)
      --skip <โปรเจกต์หรือโฟลเดอร์>  ไม่เอาช่วงที่ใช้ไปแล้ว (ใส่ซ้ำได้)
  cutpro trip ["<ชื่อทริป วันที่ โฟลเดอร์ หรือไฟล์>"]   ไล่ดูทุกคลิปในทริป (ไม่ใส่ = รายชื่อทริป)
  cutpro look "<วิดีโอ>" [เริ่ม] [จบ]   ดูภาพจริงในช่วงนั้น พร้อมเวลากำกับทุกภาพ    --count 12
  cutpro words "<วิดีโอ เสียง หรือโปรเจกต์>" [เริ่ม] [จบ]   อ่านบทพูดพร้อมเวลา    --each เวลาของทุกคำ
  cutpro draft "<แผน.json>"   ร่างคลิปสั้น 9:16 จากแผนที่เขียนไว้ แล้วตรวจและทำแผ่นภาพให้เลย (รูปแบบของแผนอยู่ใน CLAUDE.md)
  cutpro show "<โปรเจกต์.cutpro.json>" [เริ่ม] [จบ]   ดูภาพของทุกช็อตบนไทม์ไลน์ เหมือนที่จะได้ตอน Export    --count 3 (ภาพต่อช็อต ไล่จากต้นถึงท้าย)
  cutpro check "<โปรเจกต์.cutpro.json>"   ตรวจไฟล์ก่อนส่งให้ผู้ใช้
  cutpro check "<วิดีโอ.mp4>" ["<โปรเจกต์.cutpro.json>"]   ตรวจวิดีโอที่ Export แล้ว ใส่โปรเจกต์ด้วยจะเทียบกับไทม์ไลน์ให้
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
 * รวมหลายภาพเป็นแผ่นเดียว มีป้ายกำกับมุมซ้ายบน · แนวนอนกับแนวตั้งแยกคนละแผ่น ภาพจะได้ไม่เล็ก
 * pictures = [{ file, label, width, height }] → [{ file, labels }] · pairs = จำนวนภาพที่ต้องอยู่แถวเดียวกัน
 */
async function sheets(pictures, { side = 288, wide = 1500, tall = 1300, pairs = 1 } = {}) {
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
      const name = crypto.createHash('md5').update(JSON.stringify([part, w, h])).digest('hex').slice(0, 10);
      const file = path.join(opt.out, `${name}.jpg`);
      const cell = (label) =>
        `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:-1:-1:color=0x202020,setsar=1,format=yuv420p` +
        (label ? `,drawtext=fontfile=${FONT}:text='${label}':x=8:y=7:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=6` : '');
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

/** บทพูดของไฟล์ รอจนถอดเสร็จ (ไฟล์ที่ยังไม่เคยถอด แอปถอดให้เดี๋ยวนั้น) → Map ของ path → { words } หรือ { error } */
async function transcriptsOf(files) {
  const out = new Map();
  const started = Date.now();
  let told = false;
  for (;;) {
    const waiting = files.filter((f) => !out.has(f));
    if (!waiting.length) return out;
    const { items } = await api('/api/transcripts/status', { files: waiting.map((f) => ({ id: f, path: f, urgent: true })) });
    for (const f of waiting) {
      const { state, key, error } = items[f];
      if (state === 'ready') out.set(f, await api(`/api/transcripts/${key}`));
      else if (state === 'error' || state === 'missing') out.set(f, { words: [], error: error ?? 'ไม่พบไฟล์' });
    }
    const left = files.length - out.size;
    if (left && Date.now() - started > 100000) stop(`ยังถอดเสียงไม่เสร็จอีก ${left} ไฟล์ แอปทำต่อให้อยู่ สั่งคำสั่งเดิมอีกครั้งในอีกสักครู่`, 3);
    if (left && !told) console.error(`กำลังถอดเสียง ${left} ไฟล์ …`);
    told = true;
    if (left) await new Promise((r) => setTimeout(r, 1000));
  }
}

const joined = (words) =>
  words.reduce((s, [t, a], i) => s + (i && (a - words[i - 1][2] > 0.25 || (/[a-z0-9]$/i.test(s) && /^[a-z0-9]/i.test(t))) ? ' ' : '') + t, '');

/** แบ่งบรรทัดตามจังหวะพูด [[คำ, เริ่ม, จบ], …] */
function lines(words) {
  const out = [];
  for (const w of words) {
    const line = out.at(-1);
    const pause = line ? w[1] - line.at(-1)[2] : 0;
    const length = line ? line.reduce((n, x) => n + x[0].length, 0) : 0;
    if (!line || pause > 0.7 || (length > 50 && (pause > 0.2 || /(ครับ|ค่ะ|คะ)$/.test(line.at(-1)[0]))) || length > 90) out.push([w]);
    else line.push(w);
  }
  return out;
}

async function words() {
  mustExist(target);
  const [from, to] = [Number(range[0] ?? 0), Number(range[1] ?? Infinity)];
  const inside = ([, a, b]) => b > from && a < to;
  const show = (list, note = '') => {
    if (opt.each) return console.log(list.map(([t, a, b]) => `${t}[${r2(a)}–${r2(b)}]`).join(' '));
    for (const line of lines(list)) console.log(`${r2(line[0][1])}–${r2(line.at(-1)[2])}  ${joined(line)}${note}`);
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
  const { ok, problems, summary: s, credits = [], facts: f } = answer;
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
    if (ok && isProject) console.log(`\nเปิดดู: http://localhost:5173/?project=${encodeURIComponent(path.resolve(file))}`);
  }
  process.exitCode = ok ? 0 : 1;
}

// ---------- ดูไทม์ไลน์เป็นภาพ ----------

const LIBRARY = '/03_Assets/'; // โลโก้และปุ่มที่ลอยอยู่บนภาพ ไม่นับเป็นช็อต
const MOST = 60;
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

async function show(file = target, count = Number(opt.count ?? 1)) {
  mustExist(file);
  const [from, to] = file === target ? [Number(range[0] ?? 0), Number(range[1] ?? Infinity)] : [0, Infinity];
  const all = shotsOf(readProject(file)).map(([a, b], i) => ({ n: i + 1, a, b })).filter(({ a, b }) => b > from && a < to);
  if (!all.length) stop('ไม่มีภาพบนไทม์ไลน์ช่วงนี้');
  const each = Math.max(1, Math.min(9, count));
  const some = all.length * each > MOST ? all.filter((_, i) => Math.floor((i * MOST) / (all.length * each)) !== Math.floor(((i - 1) * MOST) / (all.length * each))) : all;
  const wanted = some.flatMap(({ n, a, b }) => moments(a, b, each).map((t) => ({ n, t })));
  const { width, height, frames } = await api('/api/project/frames', { path: path.resolve(file), times: wanted.map((w) => w.t), height: 960 });
  fs.mkdirSync(opt.out, { recursive: true });
  const pictures = frames.map(({ t, jpeg }, i) => {
    const picture = path.join(opt.out, `${crypto.createHash('md5').update(jpeg).digest('hex').slice(0, 12)}.jpg`);
    fs.writeFileSync(picture, Buffer.from(jpeg, 'base64'));
    return { file: picture, width, height, label: each > 1 ? `${wanted[i].n}  ${t}s` : String(wanted[i].n), n: wanted[i].n };
  });
  if (opt.json && file === target) return console.log(JSON.stringify(pictures));
  if (some.length < all.length) console.log(`ไทม์ไลน์มี ${all.length} ช็อต เอามาให้ดู ${some.length} ช็อต ใส่ช่วงเวลาเพื่อดูให้ครบ`);
  if (file === target) for (const { n, a, b } of some) console.log(`${n}. ${a}–${b} วิ`);
  for (const s of await sheets(pictures, { side: each > 1 ? 436 : 560, tall: 1340, pairs: each })) console.log(`ช็อต ${ranges([...new Set(s.labels.map((l) => l.split(' ')[0]))])}: ${s.file}`);
}

// ---------- ร่างคลิปสั้น ----------

const stamp = (text) => crypto.createHash('md5').update(text).digest('hex');
/** ร่างที่คำสั่งนี้เขียน จดลายนิ้วมือของเนื้อไฟล์ไว้ไฟล์ละใบ จะได้รู้ว่ามีใครแก้หรือยัง */
const slip = (file) => path.join(CACHE, 'drafts', stamp(file));
const untouched = (file) => fs.existsSync(slip(file)) && fs.readFileSync(slip(file), 'utf8') === stamp(readProjectText(file));

async function draft() {
  let plan;
  try {
    plan = JSON.parse(fs.readFileSync(target === '-' ? 0 : target, 'utf8'));
  } catch (err) {
    stop(`อ่านแผนไม่ได้: ${err.message}`);
  }
  const file = path.resolve(String(plan?.save ?? ''));
  if (!plan?.save?.startsWith?.('/') || !file.endsWith('.cutpro.json')) stop('แผนต้องมี save เป็นที่อยู่เต็มของไฟล์ที่จะสร้าง ลงท้ายด้วย .cutpro.json');
  // ร่างซ้ำทับได้เฉพาะไฟล์ที่คำสั่งนี้เขียนเองและยังไม่มีใครแก้
  const exists = fs.existsSync(file);
  if (exists && !untouched(file)) stop(`มีไฟล์นี้อยู่แล้ว และไม่ใช่ร่างที่ยังไม่มีใครแก้ ตั้งชื่อเป็นเวอร์ชันถัดไป: ${file}`);

  const { project, shots, song, notes } = await api('/api/draft', { plan, file });
  const text = JSON.stringify(project, null, 1);
  const newFolder = fs.mkdirSync(path.dirname(file), { recursive: true }); // บอกให้รู้ เผื่อพิมพ์ชื่อทริปผิด
  if (exists) writeFileAtomic(file, text);
  else if (!createProjectFile(file, text)) stop(`มีไฟล์นี้อยู่แล้ว: ${file}`);
  fs.mkdirSync(path.dirname(slip(file)), { recursive: true });
  fs.writeFileSync(slip(file), stamp(text));
  if (opt.json) return console.log(JSON.stringify({ file, newFolder, shots, song, notes }));

  console.log(`${exists ? 'ร่างใหม่ทับร่างเดิม' : 'ร่างแล้ว'}: ${file}`);
  if (newFolder) console.log(`สร้างโฟลเดอร์ใหม่: ${newFolder}`);
  console.log(song ? `เพลง ${song.name} เริ่มที่ ${r1(song.start)} วิของเพลง · ${song.clear ? `${song.bpm} จังหวะต่อนาที ภาพตัดตรงจังหวะ` : 'จังหวะไม่ชัด จึงตัดตามเวลาที่ขอ'}` : 'ไม่มีเพลง');
  for (const s of shots) console.log(`${s.n}. ${r2(s.start)}–${r2(s.end)} วิ · ${s.file} ${r1(s.from)}–${r1(s.to)}${s.text ? ` · ${s.text.replace(/\s+/g, ' ')}` : ''}`);
  if (notes.length) console.log(`\nดูอีกที\n${notes.map((n) => `- ${n}`).join('\n')}`);
  console.log('');
  await show(file, 3); // กลางช็อตด้วย ของที่โผล่มาแวบเดียวไม่อยู่ในภาพต้นกับท้าย
  console.log('');
  await check(file);
}

const commands = { find, trip, look, words, draft, show, check };
if (opt.help || !commands[command]) stop(HELP, opt.help ? 0 : 2);
await commands[command]();
