// ============================================================
// ตรวจวิดีโอที่ Export เสร็จแล้ว: ขนาด ความยาว เสียง และจอดำที่ไม่ได้ตั้งใจ
// เปิดอ่านทั้งไฟล์รอบเดียว ไม่แก้และไม่เข้ารหัสใหม่ · ระดับของปัญหา (fix / look) แบบเดียวกับ projectCheck.mjs
// ============================================================
import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { effectsAt } from '../shared/clipAt.mjs';
import { audibleTracks, isHeard } from './music.mjs';
import { seconds, shortOfFrame } from './projectCheck.mjs';

const execFileAsync = promisify(execFile);

const TARGET_LUFS = -14;
const LUFS_RANGE = 2; // ห่างจากเป้าได้เท่านี้
const MAX_PEAK = -1; // dBTP
const SIDE = 48; // ย่อทุกเฟรมเหลือ 48×48 จุด พอให้รู้ว่าจอดำแค่ไหน
const BLACK = 6; // จุดที่มืดกว่านี้ (0–255) คือดำสนิท ฉากกลางคืนและภาพที่แค่มืดลงไม่ถึง
const FLASH = 0.21; // จอดำสั้นกว่านี้ (วินาที) คือแวบ ไม่ใช่ฉาก

/** ข้อมูลของไฟล์วิดีโอ */
async function readVideo(file) {
  const fields = 'format=duration:stream=codec_type,width,height,avg_frame_rate,color_space,color_transfer,color_primaries:stream_disposition=attached_pic';
  const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', fields, '-of', 'json', file], { timeout: 60000 }).catch(() => {
    throw new Error('เปิดไม่ได้ ไฟล์อาจเสียหรือไม่ใช่วิดีโอ');
  });
  const { format = {}, streams = [] } = JSON.parse(stdout);
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!v) throw new Error('ในไฟล์นี้ไม่มีภาพ');
  const [frames, per] = String(v.avg_frame_rate).split('/').map(Number);
  return {
    width: v.width,
    height: v.height,
    fps: frames / (per || 1) || 30,
    duration: Number(format.duration) || 0,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
    rec709: [v.color_space, v.color_transfer, v.color_primaries].every((x) => x === 'bt709'),
  };
}

/** นับสัดส่วนของจอที่ดำ (0–1) ทีละเฟรม จากภาพขนาด SIDE×SIDE ที่ส่งต่อกันมา */
function darkCounter() {
  const shares = [];
  let [dark, at] = [0, 0];
  const add = (chunk) => {
    for (const luma of chunk) {
      if (luma < BLACK) dark++;
      if (++at === SIDE * SIDE) {
        shares.push(dark / at);
        [dark, at] = [0, 0];
      }
    }
  };
  return { shares, add };
}
const SMALL = `scale=${SIDE}:${SIDE}:flags=area,format=gray`;

/** เปิดดูทั้งไฟล์: จอดำแค่ไหนในแต่ละเฟรม ความดัง และจุดที่อ่านไม่ได้ */
function scan(file, hasAudio) {
  return new Promise((resolve, reject) => {
    const sound = hasAudio ? ['-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'] : [];
    const proc = spawn('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-v', 'level+info', '-i', file, '-map', '0:v:0', '-vf', SMALL, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1', ...sound]);
    try {
      os.setPriority(proc.pid, 10); // ให้งานที่ผู้ใช้กำลังทำอยู่ได้ใช้เครื่องก่อน
    } catch {}
    const { shares: dark, add } = darkCounter();
    proc.stdout.on('data', add);
    let [log, broken] = ['', 0];
    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      broken += text.match(/\[(error|fatal)\]/g)?.length ?? 0;
      log = (log + text).slice(-4000);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0 && !dark.length) return reject(new Error(log.trim().split('\n').pop().slice(0, 200)));
      const summary = log.slice(log.lastIndexOf('Summary:'));
      const read = (name) => Number(summary.match(new RegExp(`${name}:\\s+(-?[\\d.]+)`))?.[1] ?? NaN);
      resolve({ dark, broken, lufs: read('I'), peak: read('Peak') });
    });
  });
}

/** ช่วง from–to (วินาทีของไทม์ไลน์) ภาพต้นฉบับของคลิปดำที่สุดแค่ไหน เฉพาะส่วนที่เห็นบนจอ · null = เปิดไม่ได้ */
async function sourceDark({ clip: c, asset }, from, to, { width: W, height: H }) {
  const { width: w, height: h } = asset;
  const { scale = 100, posX = 0, posY = 0, speed = 1 } = effectsAt({ ...c, effects: c.effects ?? {} }, (from + to) / 2 - c.startTime);
  const k = (Math.min(W / w, H / h) * scale) / 100;
  const cut = (size, frame, shift) => {
    const edge = Math.max(0, size / 2 - (frame / 2 + shift) / k);
    return [Math.max(2, Math.round(Math.min(size, size / 2 + (frame / 2 - shift) / k) - edge)), Math.round(edge)];
  };
  const [[cw, x], [ch, y]] = [cut(w, W, posX), cut(h, H, posY)];
  const at = (t) => Math.max(0, c.sourceStart + (t - c.startTime) * (speed || 1));
  const part = asset.mediaType === 'image' ? [] : ['-ss', String(at(from)), '-t', String(at(to) - at(from))];
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', ...part, '-i', asset.path, '-frames:v', '60', '-vf', `crop=${cw}:${ch}:${x}:${y},${SMALL}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'], { encoding: 'buffer', timeout: 60000 });
    const { shares, add } = darkCounter();
    add(stdout);
    return shares.length ? Math.max(...shares) : null;
  } catch {
    return null;
  }
}

/** คลิปภาพที่ต้องเห็นเต็มจอในแต่ละเวลา ตามไทม์ไลน์ที่ Export ไป */
function readTimeline({ tracks, clips, assets }, frame) {
  const layers = new Map(tracks.filter((t) => t.type === 'video' && !t.muted).map((t) => [t.id, t.order]));
  const pictures = clips
    .filter((c) => c.type !== 'text' && c.type !== 'audio' && c.enabled !== false && layers.has(c.trackId))
    .sort((a, b) => layers.get(b.trackId) - layers.get(a.trackId) || b.startTime - a.startTime); // ชั้นบนสุดก่อน
  const endOf = (c) => c.startTime + c.duration;
  const moving = (c, t) => [[c.transitionIn, t - c.startTime], [c.transitionOut, endOf(c) - t]].some(([x, gone]) => x && x.type !== 'none' && gone < x.duration);
  const solid = new Set(pictures.filter((c) => {
    const [ef, asset] = [c.effects ?? {}, assets[c.assetId]];
    return asset?.width && (ef.opacity ?? 100) >= 60 && !c.keyframes?.opacity?.length && (ef.brightness ?? 100) >= 60 && !shortOfFrame({ ...c, effects: ef }, asset, frame);
  }));
  const cuts = pictures.flatMap((c) => [c.startTime, endOf(c)]);
  const audible = audibleTracks(tracks);
  return {
    hasSound: clips.some((c) => c.type !== 'text' && isHeard(c, assets[c.assetId], audible)),
    /** null = ไทม์ไลน์ตั้งใจให้มืดได้: ไม่มีภาพ กำลังเฟด ภาพโปร่ง หรือภาพไม่เต็มจอ */
    clipAt(t) {
      const c = pictures.find((p) => p.startTime <= t && endOf(p) > t && solid.has(p) && !moving(p, t));
      return c ? { clip: c, asset: assets[c.assetId] } : null;
    },
    nearCut: (from, to, margin) => cuts.some((t) => t > from - margin && t < to + margin),
  };
}

/** ช่วงจอดำที่ไทม์ไลน์ไม่ได้ตั้งใจ → [{ from, to, flash, atCut, own }] เป็นเฟรม · own = ดำมาจากภาพต้นฉบับเอง */
async function findBlack(dark, { fps, start, frame, timeline }) {
  const least = timeline ? 0.55 : 0.98; // มีตัวหนังสือทับอยู่ จอดำก็ไม่ดำทั้งจอ แต่ต้องมีไทม์ไลน์ให้เทียบจึงจะเชื่อได้
  const time = (i) => start + (i + 0.5) / fps;
  // ช่องที่แคบกว่าหนึ่งเฟรมหลังคลิปจบ Export ต้องปิดให้ จึงนับเป็นของคลิปนั้น
  const clipAt = (i) => timeline.clipAt(time(i)) ?? timeline.clipAt(time(i - 0.6));
  const runs = [];
  dark.forEach((share, i) => {
    const clip = share < least ? undefined : timeline ? clipAt(i) : null;
    if (clip === undefined || (timeline && !clip)) return;
    const last = runs.at(-1);
    if (last?.to === i && last.clip?.clip === clip?.clip) last.to++;
    else runs.push({ from: i, to: i + 1, clip });
  });
  const found = [];
  for (const { from, to, clip } of runs) {
    const share = Math.max(...dark.slice(from, to));
    const [before, after] = [dark[from - 1], dark[to]];
    const pops = Math.min(share - (before ?? 0), share - (after ?? 0)) >= 0.25; // ดำขึ้นมาทันทีและหายไปทันที
    const flash = (to - from) / fps < FLASH;
    if (flash ? !pops : share < 0.9) continue;
    if (!timeline && (before === undefined || after === undefined)) continue; // เฟดต้นและท้ายวิดีโอ
    const atCut = timeline?.nearCut(time(from), time(to - 1), 2 / fps) ?? false;
    const [middle, reach] = [(from + to) / 2, flash ? (to - from) / 2 + 1 : 1.5]; // เผื่อข้างละเฟรม ต้นฉบับกับวิดีโอปัดเฟรมไม่ตรงกันได้
    const own = clip ? await sourceDark(clip, start + (middle - reach) / fps, start + (middle + reach) / fps, frame) : null;
    const isOwn = own !== null && own > share - 0.2;
    if (isOwn && !flash) continue; // ฉากมืด
    found.push({ from, to, flash, atCut, own: isOwn });
    if (found.length === 20) break;
  }
  return found;
}

/**
 * file = วิดีโอ · project = { tracks, clips, assets } ที่ใช้ Export (null = ไม่รู้ ตรวจเท่าที่ดูจากไฟล์ได้)
 * settings = เท่าที่รู้: width, height, fps, lufs ที่สั่ง · sequence = ขนาดของงาน · ranges = ช่วงของไทม์ไลน์ที่อาจ Export มา [[เริ่ม, จบ]]
 * → { ok, problems: [{ level, text, where: [{ text, at }] }], facts } · at = วินาทีบนไทม์ไลน์
 */
export async function checkVideo(file, { project = null, settings = {} } = {}) {
  const info = await readVideo(file);
  const { dark, broken, lufs, peak } = await scan(file, info.hasAudio);
  const { width, height, fps } = info;
  const { sequence = { width, height }, ranges = [], lufs: target = TARGET_LUFS } = settings;
  const off = ([from, to]) => Math.abs(to - from - info.duration);
  const range = ranges.length ? ranges.reduce((a, b) => (off(b) < off(a) ? b : a)) : null;
  const start = range?.[0] ?? 0;
  const timeline = project && readTimeline(project, sequence);
  const problems = [];
  const say = (level, text, ...where) => problems.push({ level, text, where });

  const size = (w, h, f) => `${w}×${h} ที่ ${Math.round(f * 100) / 100} fps`;
  const want = { width: settings.width || width, height: settings.height || height, fps: settings.fps || fps };
  if (want.width !== width || want.height !== height || Math.abs(want.fps - fps) > 0.01) {
    say('fix', 'ขนาดหรือเฟรมเรตไม่ตรงกับที่เลือกไว้', { text: `ได้ ${size(width, height, fps)} แทนที่จะเป็น ${size(want.width, want.height, want.fps)}` });
  }
  if (Math.abs(width / height - sequence.width / sequence.height) > 0.01) say('fix', 'สัดส่วนภาพไม่ตรงกับงาน', { text: `วิดีโอ ${width}×${height} งาน ${sequence.width}×${sequence.height}` });
  if (range && off(range) > 0.25) say('fix', 'ความยาวไม่ตรงกับไทม์ไลน์', { text: `วิดีโอยาว ${seconds(info.duration)} วิ ไทม์ไลน์ยาว ${seconds(range[1] - range[0])} วิ` });
  const played = dark.length / fps;
  if (broken || played < info.duration - 0.5) say('fix', 'ไฟล์มีช่วงที่เปิดอ่านไม่ได้', { text: `เล่นภาพได้ ${seconds(played)} จาก ${seconds(info.duration)} วิ` });

  const black = await findBlack(dark, { fps, start, frame: sequence, timeline });
  for (const { from, to, flash, atCut, own } of black) {
    const at = Math.round((start + from / fps) * 1000) / 1000;
    const text = flash ? `${seconds(from / fps)} วิ (${to - from} เฟรม${to === dark.length ? 'สุดท้าย' : ''})` : `${seconds(from / fps)}–${seconds(to / fps)} วิ`;
    const kind = !flash ? (timeline ? 'จอดำทั้งที่ไทม์ไลน์มีภาพ' : 'จอดำ ดูว่าตั้งใจไว้หรือไม่') : own ? 'จอดำแวบ ติดมากับภาพต้นฉบับ ขยับจุดตัดเลยเฟรมนั้นไป' : `จอดำแวบ${atCut ? 'ตรงรอยตัด' : ''}`;
    const same = problems.find((p) => p.text === kind);
    if (same) same.where.push({ text, at });
    else say(own || !timeline ? 'look' : 'fix', kind, { text, at });
  }

  const silent = !info.hasAudio || !(lufs > -60);
  if (silent) say(timeline?.hasSound ? 'fix' : 'look', timeline?.hasSound ? 'วิดีโอไม่มีเสียง ทั้งที่ไทม์ไลน์มี' : 'วิดีโอนี้ไม่มีเสียง');
  else {
    if (Math.abs(lufs - target) > LUFS_RANGE) say('look', lufs < target ? 'เสียงเบากว่ามาตรฐาน' : 'เสียงดังกว่ามาตรฐาน', { text: `${lufs} LUFS เป้าคือ ${target}` });
    if (peak > MAX_PEAK) say('look', 'เสียงดังสุดเกินมาตรฐาน อาจแตกหลังอัปโหลด', { text: `${peak} dBTP ควรไม่เกิน ${MAX_PEAK}` });
  }
  if (!info.rec709) say('look', 'ไฟล์ไม่ได้บอกมาตรฐานสีครบ สีอาจเพี้ยนในบางแอป');

  problems.sort((a, b) => (a.level === b.level ? 0 : a.level === 'fix' ? -1 : 1));
  return {
    ok: !problems.some((p) => p.level === 'fix'),
    problems,
    facts: { width, height, fps: Math.round(fps * 100) / 100, duration: Math.round(info.duration * 10) / 10, lufs: silent ? null : lufs, peak: silent ? null : peak },
  };
}
