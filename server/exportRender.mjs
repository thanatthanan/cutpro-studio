// ============================================================
// เปลี่ยนไทม์ไลน์เป็นคำสั่ง FFmpeg: ภาพทุกชั้น ข้อความ เสียง และการแบ่งงานใหญ่เป็นช่วง
// ใช้ทั้งโปรเซสของ Export (exportWorker.mjs) และ API ที่วาดภาพนิ่งจากไทม์ไลน์ (คำสั่ง ./cutpro show)
// ============================================================
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { effectsAt, transitionAt } from '../shared/clipAt.mjs';
import { colorChannels, colorLutFilter, cssColorFilters } from './colorMatrix.mjs';
import { inParallel } from './parallel.mjs';
import { isMoving, linesExpr, movePicture } from './pictureMotion.mjs';
import { ignoresTurn, readPictureSize } from './pictureSize.mjs';
import { createTitles } from './titles.mjs';

const execFileAsync = promisify(execFile);
export const CACHE_DIR = path.join(process.cwd(), '.cache');
export const TEMP_TEXT_DIR = path.join(CACHE_DIR, 'text');
export const PARTS_DIR = path.join(CACHE_DIR, 'exports_tmp'); // ชิ้นส่วนของ Export ที่แบ่งทำ งานละโฟลเดอร์
export const CHECKS_DIR = path.join(CACHE_DIR, 'video_checks'); // ผลตรวจวิดีโอที่ Export แล้ว (checkLog.mjs)
const PHOTO_DIR = path.join(CACHE_DIR, 'photos'); // รูปที่แปลงสีเป็น sRGB แล้ว
for (const d of [TEMP_TEXT_DIR, PARTS_DIR, PHOTO_DIR]) fs.mkdirSync(d, { recursive: true });

/** Export ใช้ตัววาดข้อความที่จับคู่กับโค้ดตอนมันเริ่ม (CUTPRO_TITLES) แม้แอปจะคอมไพล์ตัวใหม่ระหว่างทาง */
export const titles = createTitles({ renderer: process.env.CUTPRO_TITLES ?? path.join(CACHE_DIR, 'render-title') });

export function hashId(str) {
  return crypto.createHash('md5').update(str).digest('hex').slice(0, 12);
}

/**
 * ตัวกรองเสียงที่เปลี่ยนค่าไปตามเวลา (keyframe และเฟด) นับเวลาจากต้นคลิป · offset = ช่วงที่ Export เริ่มหลังต้นคลิปกี่วินาที
 * ค่าจึงต่อจากที่ควรเป็นเมื่อเริ่มกลางคลิป ไม่เริ่มใหม่ที่ต้นช่วง
 */
const inClipTime = (filters, offset) =>
  offset > 0 && filters.length
    ? [`asetpts=PTS+round(${offset.toFixed(6)}/TB)`, ...filters, `asetpts=PTS-round(${offset.toFixed(6)}/TB)`]
    : filters;

// Helper: build FFmpeg piecewise linear keyframe expression (for volume or opacity) · เวลานับจากต้นคลิป
function buildKeyframeExpr(keyframes, maxRatio = 2, timeVar = 't') {
  const sorted = [...keyframes]
    .map((k) => ({
      t: Number(k.time),
      v: Math.max(0, Math.min(maxRatio, (Number(k.value) || 0) / 100)),
    }))
    .sort((a, b) => a.t - b.t);
  return sorted.length ? linesExpr(sorted, timeVar) : null;
}

/** สูตร FFmpeg ที่ให้ค่าตามลำดับเฟรม n · เฟรมติดกันที่ค่าเท่ากันรวมเป็นช่วงเดียว แล้วแบ่งครึ่งเหมือน buildKeyframeExpr */
function perFrame(values, n = 'N') {
  const runs = [];
  values.forEach((value, i) => value !== runs.at(-1)?.value && runs.push({ i, value }));
  const pick = (from, to) => {
    if (from === to) return `(${Number(runs[from].value.toFixed(5))})`;
    const half = (from + to + 1) >> 1;
    return `if(lt(${n},${runs[half].i - 0.5}),${pick(from, half - 1)},${pick(half, to)})`;
  };
  return pick(0, runs.length - 1);
}

/**
 * คูณความทึบของภาพทีละเฟรมด้วยสูตร opacity (0–1) · ตัวกรอง fade ของ FFmpeg เร็วแต่ไล่ด้วยความเร็วคงที่ตามเวลาของเฟรม
 * จึงเลื่อนเวลาของแต่ละเฟรมไปตรงที่ได้ค่าที่ต้องการ (1000 วินาที = เต็ม) แล้วคืนเวลาเดิมจากลำดับเฟรม
 * ค่าที่ปัดเศษแล้วเกิน 1 หรือติดลบแม้เฟรมเดียว fade จะค้างที่เต็มไปจนจบ จึงต้องกันไว้
 */
const opacityBy = (opacity, fps) => [
  `setpts='round(1000*clip(${opacity},0,1)/TB)'`,
  'fade=t=in:d=1000:alpha=1',
  `setpts='round(N/(${fps}*TB))'`,
];
const fadeBy = (values, fps) => (values.every((v) => v === 1) ? [] : opacityBy(perFrame(values), fps));

// ภาพทุกชั้นใน Export เป็นสี Rec.709 · FFmpeg ใช้ระบบสีของชั้นล่างกับทุกชั้น พื้นดำที่ไม่ติดป้ายจึงทำให้งานที่ขึ้นต้นด้วยรูปถ่ายสีเพี้ยนทั้งงาน
const REC709 = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709:chroma_location=left';

/** จำผลของ read(file, id) ไว้จนไฟล์เปลี่ยน · อ่านไม่ได้ให้ otherwise(file) แล้วลองใหม่ครั้งหน้า */
function oncePerFile(read, otherwise) {
  const known = new Map();
  return (file) => {
    const { mtimeMs, size } = fs.statSync(file);
    const id = hashId(`${file}:${mtimeMs}:${size}`);
    if (!known.has(id)) {
      const result = read(file, id).catch((err) => {
        console.warn('color info skipped:', path.basename(file), err.message);
        known.delete(id);
        return otherwise(file);
      });
      known.set(id, result);
    }
    return known.get(id);
  };
}

/**
 * ระบบสี อัตราเฟรม และขนาดหนึ่งเฟรมที่ถอดแล้วของไฟล์วิดีโอ · hdr = BT.2020 · steady = ทุกเฟรมห่างเท่ากัน
 * plainHd = ไฟล์ไม่บอกระบบสี แต่ Chrome บน macOS แสดงเป็น BT.709 (วัดจากของจริง) ส่วน FFmpeg ถือเป็น BT.601
 * ที่ Chrome ถือเป็น BT.601 เหมือน FFmpeg อยู่แล้วคือไฟล์ที่กว้างไม่เกิน 704 และสูงไม่เกิน 576 กับวิดีโอพื้นใส
 */
const videoColor = oncePerFile(
  async (file) => {
    const entries = 'stream=width,height,pix_fmt,color_space,color_primaries,avg_frame_rate,r_frame_rate:stream_tags=alpha_mode';
    const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', 'default=noprint_wrappers=1', file]);
    const is = Object.fromEntries(stdout.trim().split('\n').map((line) => line.split('=')));
    const opaque = /^yuvj?4/.test(is.pix_fmt) && is['TAG:alpha_mode'] !== '1';
    const [frames, per] = is.avg_frame_rate.split('/').map(Number);
    const bytes = (/444|rgb/.test(is.pix_fmt) ? 3 : /422/.test(is.pix_fmt) ? 2 : 1.5) * (/1\d[lb]e$/.test(is.pix_fmt) ? 2 : 1);
    return {
      hdr: stdout.includes('bt2020'),
      plainHd: is.color_space === 'unknown' && opaque && (is.width > 704 || is.height > 576),
      rate: frames / per || undefined,
      steady: is.avg_frame_rate === is.r_frame_rate,
      frameMB: (is.width * is.height * bytes) / 1e6,
    };
  },
  () => ({})
);

/** ขนาดของภาพที่เห็นจริง · null = อ่านไม่ได้ */
export const pictureSize = oncePerFile(readPictureSize, () => null);

/**
 * ไฟล์รูปที่สีเป็น sRGB · รูปที่มีโปรไฟล์สีอื่น เช่น Display P3 จากมือถือ Chrome แปลงให้เอง แต่ FFmpeg ไม่แปลง สีสดจึงซีดกว่าในแอป
 * แปลงด้วย sips ของ macOS เก็บไว้ใน .cache
 */
const srgbPhoto = oncePerFile(
  async (file, id) => {
    const { stdout } = await execFileAsync('sips', ['-g', 'profile', file]);
    if (!/profile: (?!<nil>|sRGB)/.test(stdout)) return file;
    const [ext, ...format] = /\.jpe?g$/i.test(file) ? ['jpg', 'jpeg', '-s', 'formatOptions', '95'] : ['png', 'png']; // 100 ถอดรหัสช้ากว่าไฟล์เดิมเท่าตัว
    const made = path.join(PHOTO_DIR, `${id}.${ext}`);
    if (!fs.existsSync(made)) {
      const part = path.join(PHOTO_DIR, `${id}.${process.pid}.part.${ext}`); // API กับ Export เป็นคนละโปรเซส อาจแปลงรูปเดียวกันพร้อมกัน
      await execFileAsync('sips', ['--matchTo', '/System/Library/ColorSync/Profiles/sRGB Profile.icc', '-s', 'format', ...format, file, '--out', part]);
      fs.renameSync(part, made);
    }
    return made;
  },
  (file) => file
);

// FFmpeg เปิดฟุตเทจทุกไฟล์ในคำสั่งพร้อมกัน และเก็บภาพเต็มขนาดของแต่ละไฟล์ไว้ราว 4 + 2.5 × THREADS เฟรม
// Export จึงแบ่งภาพเป็นช่วง ให้ช่วงหนึ่งเปิดไฟล์ที่หนึ่งเฟรมหนักรวมกันไม่เกิน PART_MB (4K 10-bit หนัก 25, 4K 8-bit 12, HD 3) และไม่เกิน 50 คลิป
const THREADS = 4;
export const PART_MB = 30;
export const PART_CLIPS = 50;
export const PART_SECONDS = 10; // ช่วงสั้นพอให้งานหลายช่วงที่ทำพร้อมกันเสร็จไล่เลี่ยกัน
export const TOTAL_MB = 140; // ทุกช่วงที่ทำพร้อมกัน ซึ่งไม่เกิน LANES ช่วง
export const LANES = 4;
export const X264 = { lanes: 2, threads: 8 }; // libx264 ใช้ CPU และหน่วยความจำมากกว่าตัวเข้ารหัสในชิป สองช่วงพร้อมกันก็เร็วเท่าเดิมแล้ว
export const SOUND_CLIPS = 24; // เสียงก็แบ่งช่วง คลิปเสียงที่เปิดพร้อมกันใช้ตัวละราว 4 MB งานที่ตัดคำออกมีได้หลายร้อยคลิป
const SOUND_SECONDS = 120;
const SOUND_RATE = 48000;
/** วินาทีบนไทม์ไลน์ → ลำดับตัวอย่างเสียง · ทุกคลิปวางตรงตัวอย่าง เสียงที่หั่นไว้จึงต่อกันสนิท และเสียงที่แบ่งทำตรงกันทุกช่วง */
const sampleAt = (sec) => Math.round(sec * SOUND_RATE);

// Helper: build chained atempo filters (FFmpeg atempo supports 0.5..2.0 per filter)
function buildAtempoChain(speed) {
  const filters = [];
  let s = Math.max(0.25, Math.min(4.0, speed || 1));
  while (s > 2.0) {
    filters.push('atempo=2.0');
    s /= 2.0;
  }
  while (s < 0.5) {
    filters.push('atempo=0.5');
    s /= 0.5;
  }
  if (Math.abs(s - 1.0) > 0.001) {
    filters.push(`atempo=${s.toFixed(4)}`);
  }
  return filters;
}

// Crop เป็น % ต่อด้าน → drawbox โปร่งใสทับขอบ (ใช้หลัง format=rgba)
function cropDrawboxFilters(ef = {}) {
  const clamp = (v) => Math.max(0, Math.min(95, Number(v) || 0)) / 100;
  const l = clamp(ef.cropLeft);
  const r = clamp(ef.cropRight);
  const t = clamp(ef.cropTop);
  const b = clamp(ef.cropBottom);
  const box = (x, y, w, h) => `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=black@0:t=fill:replace=1`;
  const out = [];
  if (l > 0) out.push(box(0, 0, `ceil(iw*${l.toFixed(4)})`, 'ih'));
  if (r > 0) out.push(box(`floor(iw*${(1 - r).toFixed(4)})`, 0, 'iw', 'ih'));
  if (t > 0) out.push(box(0, 0, 'iw', `ceil(ih*${t.toFixed(4)})`));
  if (b > 0) out.push(box(0, `floor(ih*${(1 - b).toFixed(4)})`, 'iw', 'ih'));
  return out;
}

// ลดเสียงรบกวน (afftdn + ติดตามระดับ noise อัตโนมัติ) — ระดับ 0..3 ใช้ทั้งตอน Export และไฟล์เสียงพรีวิว
const DENOISE_NR = [0, 10, 18, 28];
export function denoiseFilters(level) {
  const nr = DENOISE_NR[Math.max(0, Math.min(3, Math.round(Number(level) || 0)))];
  return nr ? [`afftdn=nr=${nr}:nf=-40:tn=1`] : [];
}

/** ลบไฟล์ชั่วคราวของงาน Export (โฟลเดอร์ก็ได้) */
export function dropTemp(files) {
  for (const f of files) {
    try { fs.rmSync(f, { recursive: true, force: true }); } catch {}
  }
}

/** ลบโฟลเดอร์ชั่วคราวที่ค้างเกินหนึ่งวัน จาก Export ที่ถูกตัดกลางทางเพราะแอปหรือเครื่องปิดไป */
export function dropLeftovers() {
  for (const root of [TEMP_TEXT_DIR, PARTS_DIR]) {
    for (const { name } of fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const dir = path.join(root, name);
      const made = fs.statSync(dir, { throwIfNoEntry: false })?.mtimeMs ?? Infinity; // โปรเซสอื่นลบของตัวเองไปแล้วพอดี
      if (Date.now() - made > 24 * 3600 * 1000) dropTemp([dir]);
    }
  }
}

/** คลิปที่มีภาพในช่วงเวลานี้ เรียงจากชั้นล่างขึ้นบน */
function visualClips(tracks, clips, rangeStart, rangeEnd) {
  return tracks
    .filter((t) => t.type === 'video' && !t.muted)
    .sort((a, b) => a.order - b.order)
    .flatMap((tr) =>
      clips
        .filter((c) => c.trackId === tr.id && c.enabled !== false)
        .filter((c) => c.startTime + c.duration > rangeStart && c.startTime < rangeEnd)
        .sort((a, b) => a.startTime - b.startTime)
    );
}

/** คลิปที่มีเสียงในช่วงเวลานี้ */
function audibleClips(tracks, clips, assets, rangeStart, rangeEnd) {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const anyAudioSolo = tracks.some((t) => t.type === 'audio' && t.solo);
  return clips.filter((c) => {
    const tr = trackMap.get(c.trackId);
    if (c.enabled === false || c.startTime + c.duration <= rangeStart || c.startTime >= rangeEnd) return false;
    if (!tr || tr.muted || (anyAudioSolo && !(tr.type === 'audio' && tr.solo))) return false;
    return c.type !== 'text' && !c.effects?.muted && Boolean(assets[c.assetId]?.hasAudio);
  });
}

/**
 * แบ่ง 0 ถึง end เป็นช่วง [เริ่ม, จบ] ที่ขอบของรายการ ให้รายการในช่วงหนึ่งหนักรวมกันไม่เกิน limit · items = [{ from, to, weight }]
 * ช่วงที่สั้นกว่า least ยอมให้เกินได้ ที่ยาวกว่า long ตัดที่ขอบแรกที่เจอ และเลือกขอบที่ตัดผ่ากลางรายการน้อยที่สุดในครึ่งหลังของช่วง
 * ตรงที่รายการซ้อนกันหนักเกิน limit อยู่แล้ว แบ่งถี่แค่ไหนก็หนักเท่าเดิม เสียแต่เวลาเปิดไฟล์ใหม่ จึงยอมให้เพิ่มได้อีกครึ่งเท่า แต่ไม่เกิน most
 */
export function splitAtEdges(items, end, limit, least, long = end, most = limit) {
  const edges = [...new Set([...items.flatMap((c) => [c.from, c.to]), end])].filter((e) => e > 0 && e <= end).sort((a, b) => a - b);
  const parts = [];
  for (let from = 0; from < end; from = parts.at(-1).to) {
    const inside = (to) => items.reduce((sum, c) => (c.from < to && c.to > from ? sum + c.weight : sum), 0);
    const stacked = inside(edges.find((e) => e > from));
    const enough = stacked > limit ? Math.max(stacked, Math.min(1.5 * stacked, most)) : limit;
    const reach = [];
    for (const e of edges) {
      if (e <= from) continue;
      if (reach.length && reach.at(-1) - from >= least && (inside(e) > enough || e - from > long)) break;
      reach.push(e);
    }
    const through = (e) => items.reduce((sum, c) => (c.from < e && c.to > e ? sum + c.weight : sum), 0);
    const later = reach.filter((e) => e - from >= Math.max(least, (reach.at(-1) - from) / 2));
    const to = reach.at(-1) === end ? end : later.reduce((best, e) => (through(e) <= through(best) ? e : best));
    parts.push({ from, to, weight: inside(to) });
  }
  return parts;
}

/** ช่วงภาพของ Export [{ from: เฟรมแรก, to: เฟรมถัดจากเฟรมสุดท้าย, weight: MB ต่อเฟรมของทุกไฟล์ที่เปิด }] */
export async function pictureParts({ tracks, clips, assets, settings, rangeStart, rangeEnd }) {
  const fps = Number(settings.fps) || 30;
  const { totalFrames, framesIn } = exportFrames(fps, rangeStart, rangeEnd);
  const weigh = async ({ type, assetId }) => {
    const asset = assets[assetId];
    if (type === 'text' || !asset || !fs.existsSync(asset.path)) return 0;
    if (asset.mediaType === 'image') return ((asset.width || 4000) * (asset.height || 3000) * (/\.png$/i.test(asset.path) ? 4 : 1)) / 1e6;
    return (await videoColor(asset.path)).frameMB ?? 25;
  };
  // ภาพที่ซูมหรือเลื่อนด้วย keyframe เก็บตำแหน่งของทุกจุดบนจอเพิ่มอีกชุด
  const moveMB = (0.7 * (Number(settings.width) || 1920) * (Number(settings.height) || 1080)) / 1e6;
  const items = await inParallel(visualClips(tracks, clips, rangeStart, rangeEnd), 4, async (c) => {
    const { startFrame: from, endFrame: to } = framesIn(c, 0, totalFrames);
    const weight = (await weigh(c)) + (c.type !== 'text' && isMoving(c) ? moveMB : 0);
    return { from, to, weight: Math.max(PART_MB / PART_CLIPS, weight) };
  });
  return splitAtEdges(items.filter((c) => c.to > c.from), totalFrames, PART_MB, fps, PART_SECONDS * fps, TOTAL_MB);
}

/**
 * งานที่มีคลิปเสียงเยอะทำเสียงเป็นช่วง ลง .wav ใน dir · ช่วงหลังเริ่มก่อนรอยต่อ 2 วินาที ให้ตัวถอดเสียงและตัวลดเสียงรบกวนเข้าที่แล้วตัดทิ้ง
 * เหลือ 20 ms ก่อนรอยต่อที่สองช่วงมีเสียงเดียวกัน ให้ joinSoundArgs เกลี่ยเข้าหากัน จึงไม่มีรอยให้ได้ยิน · skip = จำนวนตัวอย่างเสียงที่ตัดทิ้ง
 */
const SOUND_BLEND = 0.02 * SOUND_RATE;
export function soundParts({ tracks, clips, assets, rangeStart, rangeEnd }, dir) {
  const origin = sampleAt(rangeStart);
  const heard = audibleClips(tracks, clips, assets, rangeStart, rangeEnd).map((c) => ({ from: sampleAt(c.startTime) - origin, to: sampleAt(c.startTime + c.duration) - origin, weight: 1 }));
  return splitAtEdges(heard, sampleAt(rangeEnd) - origin, SOUND_CLIPS, SOUND_RATE, SOUND_SECONDS * SOUND_RATE).map(({ from, to }, i) => {
    const lead = Math.min(2 * SOUND_RATE, from);
    return {
      rangeStart: (origin + from - lead) / SOUND_RATE,
      rangeEnd: (origin + to) / SOUND_RATE,
      skip: i ? lead - SOUND_BLEND : 0,
      outputPath: path.join(dir, `sound_${i}.wav`),
    };
  });
}

export function joinSoundArgs(parts, file) {
  const chain = parts.map(({ skip }, i) => `[${i}:a]atrim=start_sample=${skip},asetpts=PTS-STARTPTS[s${i}]`);
  for (let i = 1; i < parts.length; i++) chain.push(`[${i > 1 ? `j${i - 1}` : 's0'}][s${i}]acrossfade=ns=${SOUND_BLEND}:c1=tri:c2=tri[j${i}]`);
  const codec = file.endsWith('.wav') ? ['-c:a', 'pcm_f32le'] : ['-c:a', 'aac', '-b:a', '192k'];
  return ['-y', ...parts.flatMap((p) => ['-i', p.outputPath]), '-filter_complex', chain.join(';'), '-map', `[j${parts.length - 1}]`, ...codec, file];
}

/**
 * เลขเฟรมของ Export หนึ่งครั้ง · totalFrames = จำนวนเฟรมที่พื้นดำ (color=…:d=) สร้างจริง คลิปที่จบท้ายสุดต้องคลุมให้ถึงเฟรมสุดท้าย
 * framesIn(คลิป, a, b) = ส่วนของคลิปที่อยู่ในเฟรม a ถึงก่อน b นับจาก a · skipped = เฟรมของคลิปที่ผ่านไปก่อนถึง a
 *
 * ขอบคลิปเป็นเลขเฟรมเต็ม — เวลาที่ปัดเหลือ 4 ตำแหน่งทำให้เฟรมแรก/เฟรมสุดท้ายหลุดเป็นสีดำตรงจุดตัด
 * เผื่อขอบด้านละ 5 ms: ช่องว่างไม่เกิน 10 ms ที่ Timeline ไม่ถือเป็นช่องว่าง (GAP_EPSILON) จะปิดสนิท
 */
export function exportFrames(fps, rangeStart, rangeEnd) {
  const totalDuration = Math.max(0.1, rangeEnd - rangeStart);
  const totalFrames = Math.ceil((Number(totalDuration.toFixed(4)) - 5e-7) * fps);
  const snap = Math.min(0.005 * fps, 0.3);
  const framesIn = (c, a, b) => {
    const from = Math.max(0, c.startTime - rangeStart);
    const to = Math.min(totalDuration, c.startTime + c.duration - rangeStart);
    const start = Math.max(0, Math.round(from * fps - snap));
    const end = to > totalDuration - 0.9 / fps ? totalFrames : Math.round(to * fps + snap);
    const startFrame = Math.max(start, a) - a;
    const endFrame = Math.min(end, b) - a;
    return { startFrame, endFrame, frameCount: endFrame - startFrame, skipped: startFrame + a - start };
  };
  return { totalFrames, framesIn };
}

export async function buildRangeExportArgs({
  tracks,
  clips,
  assets,
  settings,
  rangeStart,
  rangeEnd,
  outputPath,
  jobId,
  still = false, // ภาพนิ่งภาพเดียวที่ rangeStart (JPEG) ไม่มีเสียง
  part = null, // [เฟรมแรก, เฟรมถัดจากเฟรมสุดท้าย] = ภาพของงานเฉพาะช่วงนี้ ไม่มีเสียง · ทุกเฟรมเหมือนเรนเดอร์ทั้งงานรวดเดียว
  soundOnly = false, // เสียงอย่างเดียว ลง .m4a หรือ .wav
  onProcess, // รับโปรเซสที่กำลังวาดข้อความ ไว้หยุดเมื่อผู้ใช้ยกเลิก
}) {
  const width = Number(settings.width) || 1920;
  const height = Number(settings.height) || 1080;
  const seqWidth = Number(settings.seqWidth) || width;
  const seqHeight = Number(settings.seqHeight) || height;
  const fps = Number(settings.fps) || 30;
  const codec = settings.codec || 'h264_videotoolbox';
  const bitrate = settings.bitrate || '20M';
  const totalDuration = Math.max(0.1, rangeEnd - rangeStart);
  const { totalFrames, framesIn } = exportFrames(fps, rangeStart, rangeEnd);
  const [partStart, partEnd] = part ?? [0, totalFrames];
  const framesOf = (c) => framesIn(c, partStart, partEnd);

  const activeVisualClips = soundOnly ? [] : visualClips(tracks, clips, rangeStart, rangeEnd).filter((c) => framesOf(c).frameCount > 0);

  const activeAudioClips = part ? [] : audibleClips(tracks, clips, assets, rangeStart, rangeEnd);

  const inputArgs = [];
  const filterParts = [];
  const tempFiles = [];

  const seconds = part ? ((partEnd - partStart) / fps).toFixed(6) : totalDuration.toFixed(4);
  if (!soundOnly) filterParts.push(`color=c=black:s=${width}x${height}:r=${fps}:d=${seconds},format=yuv420p,${REC709}[base0]`);
  let currentVideoLabel = 'base0';
  let overlayIdx = 0;
  let inputIndex = 0;

  /** วางภาพของคลิปทับภาพที่ซ้อนไว้แล้ว · ถอยขอบทั้งสองด้านครึ่งเฟรม: รวมเฟรมแรก ไม่รวมเฟรมแรกของคลิปถัดไป */
  const lay = (source, chain, x, y, { startFrame, endFrame }) => {
    const [label, next] = [`vc${overlayIdx}`, `vcomp${++overlayIdx}`];
    // round(): setpts ตัดเศษทิ้ง 7.033333/TB จึงเคยได้เฟรม 210 แทน 211
    filterParts.push(`${source}${[...chain, `setpts=round(PTS+${(startFrame / fps).toFixed(6)}/TB)`].join(',')}[${label}]`);
    const shown = `enable='between(t,${((startFrame - 0.5) / fps).toFixed(4)},${((endFrame - 0.5) / fps).toFixed(4)})'`;
    filterParts.push(`[${currentVideoLabel}][${label}]overlay=x='${x}':y='${y}':eof_action=pass:${shown}[${next}]`);
    currentVideoLabel = next;
  };

  // ข้อความทุกคลิปในช่วงนี้วาดไว้ก่อนเป็นภาพพื้นใส ข้อความที่ขยับได้เฟรมละภาพ
  const words = activeVisualClips.filter((c) => c.type === 'text' && framesOf(c).frameCount > 0);
  const wordsDir = path.join(TEMP_TEXT_DIR, jobId);
  if (words.length) tempFiles.push(wordsDir);
  const drawn = await titles
    .draw(
      words.map((clip) => {
        const { startFrame, frameCount } = framesOf(clip);
        const at = (i) => Math.max(0, Math.min(clip.duration, rangeStart + (partStart + startFrame + i) / fps - clip.startTime));
        return { clip, times: Array.from({ length: frameCount }, (_, i) => at(i)) };
      }),
      { width, height, seqWidth, seqHeight, fps },
      wordsDir,
      onProcess
    )
    .catch((err) => {
      dropTemp(tempFiles);
      throw err;
    });

  // ดูสีของทุกไฟล์พร้อมกันก่อน ไฟล์บน NAS ดูทีละไฟล์แล้วช้า · ภาพที่ซูมหรือเลื่อนด้วย keyframe ต้องรู้ขนาดจริงด้วย
  const files = [...new Set(activeVisualClips.map((c) => assets[c.assetId]))].filter((a) => a && fs.existsSync(a.path));
  const moving = new Set(activeVisualClips.filter((c) => c.type !== 'text' && isMoving(c)).map((c) => assets[c.assetId]));
  const about = new Map(
    await inParallel(files, 4, async (a) => {
      const info = a.mediaType === 'image' ? { photo: await srgbPhoto(a.path) } : await videoColor(a.path);
      return [a, moving.has(a) ? { ...info, picture: await pictureSize(info.photo ?? a.path) } : info];
    })
  );

    // 1. Visual clips (video, image, text)
    for (const c of activeVisualClips) {
      const clipRelStart = Math.max(0, c.startTime - rangeStart);
      const clipRelEnd = Math.min(totalDuration, c.startTime + c.duration - rangeStart);
      const clipVisibleDur = clipRelEnd - clipRelStart;
      if (clipVisibleDur <= 0.01) continue;

      const trimOffset = Math.max(0, rangeStart - c.startTime);
      const ef = effectsAt({ ...c, effects: c.effects || {} }, 0); // keyframe ที่ค่าไม่เปลี่ยนใช้แทนค่าของคลิป
      const speed = Math.max(0.25, Math.min(4.0, ef.speed || 1));
      const scalePct = Math.max(10, Math.min(400, ef.scale ?? 100)) / 100;
      const posX = Number(ef.posX || 0);
      const posY = Number(ef.posY || 0);
      const rotation = Number(ef.rotation || 0);
      const opacity = Math.max(0, Math.min(100, ef.opacity ?? 100)) / 100;

      if (c.type === 'text') {
        const picture = drawn[words.indexOf(c)];
        if (!picture) continue;
        inputArgs.push(...picture.input);
        lay(`[${inputIndex++}:v]`, picture.filters, picture.x, picture.y, framesOf(c));
        continue;
      }

      const asset = assets[c.assetId];
      if (!asset || !fs.existsSync(asset.path)) continue;

      const { startFrame, endFrame, frameCount, skipped } = framesOf(c);
      if (frameCount <= 0) continue;

      const idx = inputIndex++;
      const { hdr, plainHd, rate = 1000, steady, photo = asset.path, picture } = about.get(asset) ?? {};
      // วินาทีของคลิปที่ผ่านไปก่อนช่วงนี้ · คลิปกินเฟรมเกินความยาวจริงได้เล็กน้อย เฟรมสุดท้ายจึงอาจเริ่มหลังคลิปจบ
      const gone = Math.min(skipped / fps, clipVisibleDur);
      const lasts = Math.min(clipVisibleDur - gone, frameCount / fps + 0.3); // ช่วงที่จบก่อนคลิปไม่ต้องอ่านต่อ
      let passed = 0;
      // ไม่บอก FFmpeg จะใช้ทุกคอร์และหน่วยความจำกว่าสองเท่า ภาพนิ่งไม่เร็วขึ้นเลย ส่วน Export ที่ทำรวดเดียวเปิดอยู่ตัวเดียวและเร็วขึ้นราว 18% จึงปล่อยไว้
      if (part || still) inputArgs.push('-threads', String(THREADS));
      if (asset.mediaType === 'image') {
        inputArgs.push(...(ignoresTurn(photo) ? ['-noautorotate'] : []), '-loop', '1', '-t', Math.max(1 / fps, lasts).toFixed(4), '-i', photo);
      } else {
        // ช่วงที่เริ่มกลางคลิป: ข้ามต้นฉบับไปเป็นจำนวนเฟรมเต็ม เฟรมที่ได้จึงตรงกับเมื่อเรนเดอร์รวดเดียว · เหลือท้ายไฟล์ไว้เสมอเผื่อต้องค้างภาพสุดท้าย
        // ไฟล์ที่เฟรมห่างไม่เท่ากัน (มือถือบางรุ่น) และ webm (เก็บเวลาละเอียดแค่ 1 ms) นับเป็นเฟรมไม่ได้ ข้ามไม่ถึง 10 วินาทีจึงเล่นมาจากต้นคลิป
        const srcSeek = Number(((c.sourceStart || 0) + trimOffset * speed).toFixed(4));
        const webm = asset.path.toLowerCase().endsWith('.webm');
        const counted = steady && !webm;
        // เริ่มอ่านก่อนถึงเล็กน้อย ต้นฉบับที่หมดก่อนคลิปจบจึงมีภาพสุดท้ายให้ค้าง
        const skip = Math.min(gone * speed, (asset.duration || Infinity) - srcSeek - 0.5) - (counted ? (2 * speed) / fps : 1);
        if (counted || skip > 10) passed = Math.max(0, Math.floor(skip * rate) - 1) / rate;
        const srcDur = Number(((lasts + gone) * speed).toFixed(4)) - passed;
        if (webm) inputArgs.push('-c:v', 'libvpx-vp9');
        inputArgs.push('-ss', (srcSeek + passed).toFixed(6), '-t', srcDur.toFixed(6), '-i', asset.path);
      }

      const first = rangeStart + (partStart + startFrame) / fps - c.startTime; // วินาทีของคลิปที่เฟรมแรก ติดลบได้ไม่ถึงหนึ่งเฟรม
      // ทรานซิชันหัวและท้าย: ค่าทีละเฟรมจากสูตรเดียวกับจอพรีวิว
      const ends = [{ transitionIn: c.transitionIn }, { transitionOut: c.transitionOut }].map((end) =>
        Array.from({ length: frameCount }, (_, i) => transitionAt({ ...end, duration: c.duration }, Math.max(0, first + i / fps), width))
      );
      const slides = ends[0].map((at, i) => at.slideX + ends[1][i].slideX);
      const slideX = (n) => (slides.some((x) => x !== 0) ? `+${perFrame(slides, n)}` : '');
      // ภาพที่ซูมหรือเลื่อนด้วย keyframe
      const edges = cropDrawboxFilters(ef);
      const move =
        picture && isMoving(c)
          ? movePicture({ ...c, effects: ef }, { ...picture, solid: picture.solid && !edges.length }, { width, height, seqWidth, seqHeight, fps }, { from: partStart + startFrame, zero: rangeStart - c.startTime, slide: slideX('on-1') })
          : null;

      const vChain = plainHd ? ['setparams=colorspace=bt709'] : [];
      const clock = passed ? `PTS-STARTPTS+round(${passed.toFixed(6)}/TB)` : 'PTS-STARTPTS';
      if (asset.mediaType !== 'image' && Math.abs(speed - 1) > 0.001) {
        vChain.push(`setpts=(${clock})/${speed.toFixed(4)}`);
      } else {
        vChain.push(`setpts=${clock}`);
      }
      // ให้ได้เฟรมพอดีช่องของคลิป: ต้นทางหมดก่อนให้ค้างภาพสุดท้าย เกินมาให้ตัดทิ้ง
      const until = asset.mediaType === 'image' ? frameCount : skipped + frameCount;
      vChain.push(`fps=${fps}`, `tpad=stop_mode=clone:stop=${until}`);
      if (until > frameCount) vChain.push(`trim=start_pts=${skipped}:end_pts=${until}`, 'setpts=PTS-STARTPTS');
      else vChain.push(`trim=end_frame=${frameCount}`);

      // Fit within sequence frame preserving aspect ratio (even dimensions for yuv420p/colorspace)
      const targetW = Math.max(2, Math.round((width * scalePct) / 2) * 2);
      const targetH = Math.max(2, Math.round((height * scalePct) / 2) * 2);
      vChain.push(move ? move.scale : `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease:force_divisible_by=2`);

      // Auto HDR (10-bit BT.2020) -> vibrant Rec.709 SDR conversion
      if (asset.isHdr ?? hdr) {
        vChain.push(
          'colorspace=all=bt709:ispace=bt2020nc:iprimaries=bt2020:itrc=bt2020-10:format=yuv420p',
          'curves=preset=increase_contrast',
          'eq=saturation=1.22:gamma=1.06'
        );
      }

      // White balance / Gain / Lift ต่อช่องสี (Color Match)
      const cmx = colorChannels(ef);
      if (cmx) vChain.push(colorLutFilter(cmx));

      // Color adjustments
      // สูตรเดียวกับ CSS filter ของหน้าจอพรีวิว (brightness แบบคูณ ไม่ใช่บวก)
      vChain.push(...cssColorFilters(ef));

      // Blur (px ที่ขนาด sequence → px ของภาพที่ย่อ/ขยายแล้ว ให้ตรงกับ CSS blur ของพรีวิว)
      const blurSigma = Number(ef.blur || 0) * (height / seqHeight) * (move ? move.size : scalePct);
      if (blurSigma > 0.05) vChain.push(`gblur=sigma=${blurSigma.toFixed(2)}`);

      vChain.push('format=rgba');

      // Crop: ทำขอบให้โปร่งใสแทนการตัดขนาดจริง ตำแหน่ง/การหมุนจึงตรงกับพรีวิว (CSS clip-path)
      vChain.push(...edges);
      if (move) {
        vChain.push(...move.filters);
      } else if (Math.abs(rotation) > 0.1) {
        const rad = (rotation * Math.PI) / 180;
        vChain.push(`rotate=${rad.toFixed(5)}:c=none:ow=rotw(${rad.toFixed(5)}):oh=roth(${rad.toFixed(5)})`);
      }
      const opKeyframes = c.keyframes?.opacity;
      if (Array.isArray(opKeyframes) && opKeyframes.length > 0) {
        vChain.push(...opacityBy(buildKeyframeExpr(opKeyframes, 1, `max(0,T+(${first.toFixed(6)}))`), fps));
      } else if (opacity < 0.999) {
        vChain.push(`colorchannelmixer=aa=${opacity.toFixed(3)}`);
      }
      for (const end of ends) vChain.push(...fadeBy(end.map((at) => at.opacityMul), fps));

      const ox = move ? move.x : `(W-w)/2+(${Math.round(posX * (width / seqWidth))})${slideX(`t*${fps}-${startFrame}`)}`;
      const oy = move ? move.y : `(H-h)/2+(${Math.round(posY * (height / seqHeight))})`;
      lay(`[${idx}:v]`, vChain, ox, oy, { startFrame, endFrame });

      // เฟดดำและขาวเป็นชั้นสีทั้งจอเหนือคลิปนี้ เหมือนในจอพรีวิว
      for (const end of ends) {
        const dip = end.filter((at) => at.dipAmount > 0);
        if (!dip.length) continue;
        const from = startFrame + end.indexOf(dip[0]);
        const color = `color=c=0x${dip[0].dipColor.slice(1)}:s=${width}x${height}:r=${fps},trim=end_frame=${dip.length},format=yuva420p,${REC709}`;
        lay('', [color, ...fadeBy(dip.map((at) => at.dipAmount), fps)], 0, 0, { startFrame: from, endFrame: from + dip.length });
      }
    }

  if (still) {
    // วิดีโอที่ Export ติดป้าย BT.709 ส่วน JPEG ใช้ BT.601 เสมอ: แปลงให้ สีจึงเหมือนกัน
    filterParts.push(`[${currentVideoLabel}]scale=in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc,format=yuvj420p[still]`);
    const picture = ['-map', '[still]', '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', outputPath];
    return { ffmpegArgs: ['-nostdin', '-v', 'error', ...inputArgs, '-filter_complex', filterParts.join(';'), ...picture], tempFiles };
  }

    // 2. Audio clips
    // ขอบที่ตัดกลางเสียง (เช่นตัดคำออกจากบทพูด) เฟดสั้นมากจนไม่ได้ยิน กันเสียง "แป๊ก" ตรงรอยตัด
    // ต้น/ท้ายไฟล์ และรอยที่แค่หั่นไว้แต่เสียงยังต่อเนื่องกัน ไม่ต้องเฟด
    const DECLICK = 0.006;
    const sourceEnd = (c) => (c.sourceStart || 0) + c.duration * (c.effects?.speed || 1);
    const continues = (x, y) =>
      x.trackId === y.trackId &&
      x.assetId === y.assetId &&
      Math.abs(x.startTime + x.duration - y.startTime) < 0.002 &&
      Math.abs(sourceEnd(x) - (y.sourceStart || 0)) < 0.002;
    const audioLabels = [];
    for (let i = 0; i < activeAudioClips.length; i++) {
      const c = activeAudioClips[i];
      const asset = assets[c.assetId];
      if (!asset || !fs.existsSync(asset.path)) continue;

      const at = (sec) => (sampleAt(sec) - sampleAt(rangeStart)) / SOUND_RATE;
      const clipRelStart = Math.max(0, at(c.startTime));
      const clipRelEnd = Math.min(totalDuration, at(c.startTime + c.duration));
      const clipVisibleDur = clipRelEnd - clipRelStart;
      if (clipVisibleDur <= 0.01) continue;

      const trimOffset = Math.max(0, -at(c.startTime));
      const ef = c.effects || {};
      const speed = Math.max(0.25, Math.min(4.0, ef.speed || 1));
      const volume = Math.max(0, Math.min(200, ef.volume ?? 100)) / 100;
      const fadeIn = Math.max(0, Number(ef.fadeIn || 0));
      const fadeOut = Math.max(0, Number(ef.fadeOut || 0));

      const srcSeek = sampleAt((c.sourceStart || 0) + trimOffset * speed) / SOUND_RATE;
      const srcDur = clipVisibleDur * speed;
      const idx = inputIndex++;
      inputArgs.push('-ss', srcSeek.toFixed(6), '-t', srcDur.toFixed(6), '-i', asset.path);

      const aChain = [
        'asetpts=PTS-STARTPTS',
        'aresample=48000',
        'aformat=sample_fmts=fltp:channel_layouts=stereo',
        ...denoiseFilters(ef.denoise),
        ...buildAtempoChain(speed),
      ];
      const changing = [];
      const volKeyframes = c.keyframes?.volume;
      if (Array.isArray(volKeyframes) && volKeyframes.length > 0) {
        changing.push(`volume='${buildKeyframeExpr(volKeyframes)}':eval=frame`);
      } else if (Math.abs(volume - 1) > 0.005) {
        aChain.push(`volume=${volume.toFixed(3)}`);
      }
      // เฟดเสียง เวลานับจากต้นคลิป
      const seenUntil = trimOffset + clipVisibleDur;
      if (fadeIn > 0.01) {
        if (trimOffset < fadeIn - 0.01) changing.push(`afade=t=in:st=0:d=${Math.min(fadeIn, c.duration).toFixed(3)}`);
      } else if (trimOffset === 0 && c.sourceStart > 0.01 && !clips.some((x) => continues(x, c))) {
        changing.push(`afade=t=in:st=0:d=${DECLICK}`);
      }
      if (fadeOut > 0.01) {
        const d = Math.min(fadeOut, c.duration);
        if (c.duration - d < seenUntil - 0.01) changing.push(`afade=t=out:st=${(c.duration - d).toFixed(3)}:d=${d.toFixed(3)}`);
      } else if (c.duration <= seenUntil + 0.001 && sourceEnd(c) < (asset.duration || Infinity) - 0.01 && !clips.some((x) => continues(c, x))) {
        changing.push(`afade=t=out:st=${(c.duration - DECLICK).toFixed(4)}:d=${DECLICK}`);
      }
      aChain.push(...inClipTime(changing, trimOffset));
      const delay = sampleAt(clipRelStart);
      if (delay > 0) aChain.push(`adelay=${delay}S:all=1`);

      const aLabel = `ac${i}`;
      filterParts.push(`[${idx}:a]${aChain.join(',')}[${aLabel}]`);
      audioLabels.push(`[${aLabel}]`);
    }

    let mapAudioArgs = [];
    if (part) {
      // เสียงเรนเดอร์แยกเป็นเส้นเดียวทั้งงาน
    } else if (audioLabels.length > 0) {
      filterParts.push(
        `anullsrc=r=48000:cl=stereo,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=end_sample=${sampleAt(totalDuration)}[abase]`,
        `[abase]${audioLabels.join('')}amix=inputs=${audioLabels.length + 1}:duration=first:normalize=0:dropout_transition=0[aout]`
      );
      mapAudioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'];
    } else {
      // Silent audio track for broad player compatibility
      filterParts.push(`anullsrc=r=48000:cl=stereo,atrim=end_sample=${sampleAt(totalDuration)}[aout]`);
      mapAudioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k'];
    }

    const wav = outputPath.endsWith('.wav');
    if (wav) mapAudioArgs = ['-map', '[aout]', '-c:a', 'pcm_f32le', '-ar', '48000'];

    // ติดป้ายสี Rec.709 ที่เฟรมด้วย — ffmpeg รุ่นใหม่ใช้ค่าจากเฟรม (unknown) แทน -color_trc ทำให้ QuickTime แสดงโทนเพี้ยน
    if (!soundOnly) filterParts.push(`[${currentVideoLabel}]${REC709}[vtagged]`);
    const colorTagArgs = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
    const vCodecArgs =
      codec === 'h264_videotoolbox'
        ? ['-c:v', 'h264_videotoolbox', '-b:v', bitrate, '-pix_fmt', 'yuv420p', ...colorTagArgs]
        : codec === 'hevc_videotoolbox'
        ? ['-c:v', 'hevc_videotoolbox', '-b:v', bitrate, '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', ...colorTagArgs]
        : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', ...(part ? ['-threads', String(X264.threads)] : []), '-pix_fmt', 'yuv420p', ...colorTagArgs];

  return {
    ffmpegArgs: [
      '-y',
      ...inputArgs,
      '-filter_complex',
      filterParts.join(';'),
      ...(soundOnly ? [] : ['-map', '[vtagged]', ...vCodecArgs]),
      ...mapAudioArgs,
      ...(wav ? [] : ['-movflags', '+faststart']),
      '-progress',
      'pipe:1',
      '-nostats',
      outputPath,
    ],
    tempFiles,
    totalDuration,
    inputCount: inputIndex,
  };
}
