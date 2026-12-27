// แชต Claude: อ่าน CLAUDE.md ในโฟลเดอร์แอปก่อน มีคำสั่งค้นช็อต อ่านบทพูด และตรวจไฟล์โปรเจกต์
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { aiDescribe, aiGenerateJson, aiStatus, buildAutoDraft, ollamaUnload } from './autoDraft.mjs';
import { initSheetClient, sheetStatus, setSheetUrl, getProduct, markEdited, CATEGORY_MAP } from './sheetClient.mjs';
import { runFinishJob } from './finishJob.mjs';
import { runPolish } from './polish.mjs';
import { colorChannels, colorLutFilter, cssColorFilters } from './colorMatrix.mjs';
import { matchColors } from './colorMatch.mjs';
import { detectSilences } from './silence.mjs';
import { normalizeLoudness } from './loudness.mjs';
import { loadInsertProject, projectSummary, readProjectFile } from './insertProject.mjs';
import { parseProject, readProjectText, writeFileAtomic } from './projectFile.mjs';
import { createAutosaveStore } from './autosave.mjs';
import { createLastFolders, firstExisting, matchingExportDir } from './lastFolders.mjs';
import { PHONE_BACKUP_DIR, relinkAssets, uploadName } from './relink.mjs';
import { createTranscripts } from './transcripts.mjs';
import { createShorts } from './shorts.mjs';
import { createShots } from './shots.mjs';
import { checkProject } from './projectCheck.mjs';
import { checkVideo } from './exportCheck.mjs';
import { createTitles } from './titles.mjs';
import { isMoving, linesExpr, movePicture } from './pictureMotion.mjs';
import { ignoresTurn, readPictureSize } from './pictureSize.mjs';
import { effectsAt, transitionAt } from '../shared/clipAt.mjs';
import { createMusic } from './music.mjs';
import { clipOf, isOldVersion, NO_FOLDER, OLD_VERSIONS, planNextVersion, saveNextVersion } from './versions.mjs';
import { createCopies } from './copies.mjs';
import { createDraft } from './draft.mjs';
import { drawInTurn, endOrStall, exportInTurn, inBudget, inParallel } from './parallel.mjs';

const execFileAsync = promisify(execFile);
const APP_VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const app = express();
const PORT = 3001;

const ROOT_DIR = process.cwd();
const CACHE_DIR = path.join(ROOT_DIR, '.cache');
const THUMB_DIR = path.join(CACHE_DIR, 'thumbs');
const UPLOAD_DIR = path.join(CACHE_DIR, 'uploads');
const UPLOAD_SUBDIRS = ['video', 'audio', 'image', 'other'];
const TEMP_TEXT_DIR = path.join(CACHE_DIR, 'text');
const PARTS_DIR = path.join(CACHE_DIR, 'exports_tmp'); // ชิ้นส่วนของ Export ที่แบ่งทำ งานละโฟลเดอร์
const PHOTO_DIR = path.join(CACHE_DIR, 'photos'); // รูปที่แปลงสีเป็น sRGB แล้ว
const WAVEFORM_DIR = path.join(CACHE_DIR, 'waveforms');
const PROXY_DIR = path.join(CACHE_DIR, 'proxies');
const WHISPER_DIR = path.join(CACHE_DIR, 'whisper');
const DEFAULT_EXPORT_DIR = path.join(os.homedir(), 'Movies', 'CutPro_Exports');
const DEFAULT_PROJECTS_DIR = path.join(os.homedir(), 'Movies', 'CutPro_Projects');
const NAS_RAW_DIR = '/Volumes/Media_Library/01_Raw_Footage';
const NAS_ASSETS_DIR = '/Volumes/Media_Library/03_Assets';
const NAS_PROJECTS_DIR = '/Volumes/Media_Library/02_Projects';
const NAS_EXPORTS_DIR = '/Volumes/Media_Library/04_Exports';
// ที่ที่จะหาไฟล์สื่อซึ่งย้ายที่ เรียงตามลำดับที่อยากได้ก่อน
const MEDIA_ROOTS = [NAS_RAW_DIR, NAS_ASSETS_DIR, NAS_PROJECTS_DIR, NAS_EXPORTS_DIR, UPLOAD_DIR];

for (const d of [
  CACHE_DIR,
  THUMB_DIR,
  UPLOAD_DIR,
  ...UPLOAD_SUBDIRS.map((sub) => path.join(UPLOAD_DIR, sub)),
  TEMP_TEXT_DIR,
  PARTS_DIR,
  PHOTO_DIR,
  WAVEFORM_DIR,
  PROXY_DIR,
  WHISPER_DIR,
  DEFAULT_EXPORT_DIR,
  DEFAULT_PROJECTS_DIR,
]) {
  fs.mkdirSync(d, { recursive: true });
}

const autosave = createAutosaveStore(path.join(CACHE_DIR, 'autosave'));
const copies = createCopies(path.join(CACHE_DIR, 'copies'));
const lastFolders = createLastFolders(path.join(CACHE_DIR, 'last-folders.json'));
const titles = createTitles({ renderer: path.join(CACHE_DIR, 'render-title') });
const music = createMusic({ projectsDir: NAS_PROJECTS_DIR, file: path.join(CACHE_DIR, 'known-songs.json') });
/** โฟลเดอร์ที่หน้าต่างเลือกไฟล์แต่ละแบบเปิดขึ้นมา: ตัวแรกในรายการที่ยังมีอยู่จริง */
const startFolder = {
  import: (projectPath) =>
    firstExisting(lastFolders.ofProject('import', projectPath), lastFolders.ofApp('import'), NAS_RAW_DIR, os.homedir()),
  export: (projectPath) =>
    firstExisting(
      lastFolders.ofProject('export', projectPath),
      matchingExportDir(projectPath, NAS_PROJECTS_DIR, NAS_EXPORTS_DIR),
      lastFolders.ofApp('export'),
      NAS_EXPORTS_DIR,
      DEFAULT_EXPORT_DIR
    ),
  project: (projectPath) =>
    firstExisting(projectPath && path.dirname(projectPath), lastFolders.ofApp('project'), NAS_PROJECTS_DIR, DEFAULT_PROJECTS_DIR),
};
const transcripts = createTranscripts({
  cacheDir: CACHE_DIR,
  whisper: () => ({ bin: findWhisperBin(), model: findWhisperModel() }),
});

// Keep local API engine alive on transient NAS / aborted stream errors
process.on('uncaughtException', (err) => {
  console.error('[CutPro Engine] Uncaught exception:', err?.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[CutPro Engine] Unhandled rejection:', reason);
});

// แอปอ่านและส่งไฟล์ใดก็ได้ในเครื่อง จึงรับเฉพาะโปรแกรมและหน้าเว็บที่เปิดจาก Mac เครื่องนี้
// เว็บอื่นที่เปิดค้างไว้ในเบราว์เซอร์ก็ส่งคำขอมาที่ localhost ได้ ต้องดูว่าคำขอมาจากหน้าไหน
const isThisMac = (url) => URL.canParse(url) && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
app.use((req, res, next) => {
  const { host, origin, referer, 'sec-fetch-site': site } = req.headers;
  const page = origin || referer; // คำสั่งจากโปรแกรม เช่น cutpro ไม่มีทั้งสองอย่าง
  if (isThisMac(`http://${host}`) && (page ? isThisMac(page) : site !== 'cross-site')) return next();
  res.status(403).json({ error: 'แอปรับคำสั่งจาก Mac เครื่องนี้เท่านั้น' });
});
app.use(cors());
app.use(express.json({ limit: '50mb' }));

function getUploadCategory(filename = '') {
  const ext = path.extname(filename).toLowerCase();
  if (['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.flac'].includes(ext)) return 'audio';
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.bmp'].includes(ext)) return 'image';
  return 'other';
}

const upload = multer({
  defParamCharset: 'utf8', // ค่าเริ่มต้น latin1 ทำให้ชื่อไฟล์ไทยกลายเป็น ____
  // .json ไม่ใช่ footage — เดิมถูกอ่านเป็นวิดีโอเปล่า 0.1 วิ
  fileFilter: (_req, file, cb) => cb(null, path.extname(file.originalname).toLowerCase() !== '.json'),
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const sanitize = (s) => s.replace(/[^\w.\-\u0E00-\u0E7F ]/g, '_').trim() || 'Folder';
      let folderNames = [];
      try {
        if (req.body?.folderNames) {
          const parsed = JSON.parse(String(req.body.folderNames));
          if (Array.isArray(parsed)) {
            folderNames = parsed.map((p) => sanitize(String(p || ''))).filter(Boolean);
          }
        }
      } catch {}
      const subDir =
        folderNames.length > 0
          ? path.join(UPLOAD_DIR, 'custom', ...folderNames)
          : path.join(UPLOAD_DIR, getUploadCategory(file.originalname));
      fs.mkdirSync(subDir, { recursive: true });
      cb(null, subDir);
    },
    filename: (_req, file, cb) => {
      cb(null, `${Date.now()}_${uploadName(file.originalname)}`);
    },
  }),
});

const MIME_MAP = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function hashId(str) {
  return crypto.createHash('md5').update(str).digest('hex').slice(0, 12);
}

function getThaiFontPath() {
  const candidates = [
    '/System/Library/Fonts/Supplemental/Thonburi.ttc',
    '/System/Library/Fonts/ThonburiUI.ttc',
    '/Library/Fonts/Arial Unicode.ttf',
    '/System/Library/Fonts/Helvetica.ttc',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

async function probeMedia(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  const id = hashId(`${filePath}:${stat.mtimeMs}:${stat.size}`);
  const name = path.basename(filePath);

  let mediaType = 'video';
  if (AUDIO_EXTS.has(ext)) mediaType = 'audio';
  else if (IMAGE_EXTS.has(ext)) mediaType = 'image';
  const photoSize = mediaType === 'image' ? pictureSize(filePath) : null; // อ่านไปพร้อมกับที่เหลือ

  let duration = mediaType === 'image' ? 5 : 0;
  let width = 1920;
  let height = 1080;
  let fps = 30;
  let hasAudio = mediaType === 'audio';
  let codec = '';
  let isHdr = false;

  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath,
    ]);
    const info = JSON.parse(stdout);
    if (info.format?.duration && mediaType !== 'image') {
      duration = parseFloat(info.format.duration) || 0;
    }
    const vStream = info.streams?.find((s) => s.codec_type === 'video');
    const aStream = info.streams?.find((s) => s.codec_type === 'audio');
    if (vStream) {
      width = vStream.width || width;
      height = vStream.height || height;
      codec = vStream.codec_name || '';
      const pixFmt = String(vStream.pix_fmt || '');
      const cSpace = String(vStream.color_space || '');
      const cPrim = String(vStream.color_primaries || '');
      if (cSpace.includes('bt2020') || cPrim.includes('bt2020')) {
        isHdr = true;
      }
      if (vStream.r_frame_rate && vStream.r_frame_rate.includes('/')) {
        const [num, den] = vStream.r_frame_rate.split('/').map(Number);
        if (den > 0 && num > 0) fps = Math.round((num / den) * 100) / 100;
      }
      // Handle rotation metadata (e.g. vertical phone video)
      const rot = vStream.tags?.rotate || vStream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation;
      if (rot && (Math.abs(Number(rot)) === 90 || Math.abs(Number(rot)) === 270)) {
        [width, height] = [height, width];
      }
    }
    if (aStream) {
      hasAudio = true;
    }
  } catch (err) {
    console.warn('ffprobe warning:', err.message);
  }

  let thumbUrl = null;
  if (mediaType === 'video' || mediaType === 'image') {
    const thumbFile = `${id}.jpg`;
    const thumbPath = path.join(THUMB_DIR, thumbFile);
    // คลิปในคลังช็อตมีภาพตัวอย่างอยู่แล้ว ไม่ต้องอ่านไฟล์ใหญ่จาก NAS อีกรอบ
    const poster = mediaType === 'video' && !fs.existsSync(thumbPath) && shots.poster(filePath, stat.size);
    if (poster) fs.copyFileSync(poster, thumbPath);
    if (!fs.existsSync(thumbPath)) {
      try {
        const seekTime = mediaType === 'video' && duration > 1 ? Math.min(1, duration * 0.1) : 0;
        const args = mediaType === 'video'
          ? ['-ss', String(seekTime), '-i', filePath, '-vframes', '1', '-vf', 'scale=320:-1', '-q:v', '4', '-update', '1', '-y', thumbPath]
          : ['-i', filePath, '-vframes', '1', '-vf', 'scale=320:-1', '-q:v', '4', '-update', '1', '-y', thumbPath];
        await execFileAsync('ffmpeg', args);
      } catch (err) {
        console.warn('thumb generation failed:', err.message);
      }
    }
    if (fs.existsSync(thumbPath)) {
      thumbUrl = `/api/thumb/${thumbFile}`;
    }
  }
  const seen = await photoSize;
  if (seen) [width, height] = [seen.w, seen.h];

  return {
    id,
    name,
    path: filePath,
    mediaType,
    duration: Math.max(0.1, duration),
    width,
    height,
    fps: fps || 30,
    hasAudio,
    codec,
    isHdr,
    size: stat.size,
    thumbUrl,
    streamUrl: `/api/media?path=${encodeURIComponent(filePath)}`,
  };
}

/**
 * นำเข้าไฟล์: อ่านข้อมูล แล้วถอดเสียงพูดรอไว้เบื้องหลัง (เพลง/SFX ในคลัง NAS ไม่มีคำพูด ไม่ต้องถอด)
 * transcribe = false เมื่อเอาแต่ภาพ เช่นภาพแทรกที่ปิดเสียง
 */
async function importMedia(filePath, { transcribe = true } = {}) {
  const asset = await probeMedia(filePath);
  if (!MEDIA_ROOTS.some((root) => filePath.startsWith(`${root}/`))) shots.add(filePath);
  if (transcribe && asset.hasAudio && !filePath.startsWith(`${NAS_ASSETS_DIR}/`)) {
    transcripts.status([{ id: asset.id, path: filePath }]).catch((err) => console.warn('transcribe skipped:', err.message));
  }
  return asset;
}

// Health check
app.get('/api/health', (_req, res) => {
  const nasExportsOk = fs.existsSync(NAS_EXPORTS_DIR);
  const nasAssetsOk = fs.existsSync(NAS_ASSETS_DIR);
  res.json({
    ok: true,
    version: APP_VERSION,
    defaultExportDir: nasExportsOk ? NAS_EXPORTS_DIR : DEFAULT_EXPORT_DIR,
    nasAssetsAvailable: nasAssetsOk,
    nasAssetsDir: NAS_ASSETS_DIR,
    platform: process.platform,
    fontPath: getThaiFontPath(),
    guide: path.join(ROOT_DIR, 'CLAUDE.md'), // แชตที่เรียก API จากโฟลเดอร์อื่นจะรู้ว่ามีคู่มือ
  });
});

/** หน้าต่างเลือกไฟล์/โฟลเดอร์ของ macOS; args เข้าไปเป็น argv ของสคริปต์; null = กดยกเลิก */
async function macDialog(script, ...args) {
  try {
    const { stdout } = await execFileAsync('osascript', ['-e', `on run argv\n${script}\nend run`, ...args]);
    return stdout.trim();
  } catch (err) {
    if (String(err.stderr || err.message).includes('(-128)')) return null;
    throw err;
  }
}

/** เลือกไฟล์สื่อที่จะนำเข้า; null = กดยกเลิก */
async function pickMediaFiles(projectPath = null) {
  const chosen = await macDialog(
    `
      set chosenFiles to choose file with prompt "เลือกไฟล์วิดีโอ เสียง หรือรูปภาพเพื่อนำเข้า CutPro Studio" of type {"public.movie", "public.audio", "public.image", "mp4", "mov", "mp3", "wav", "m4a", "jpg", "jpeg", "png"} default location (POSIX file (item 1 of argv)) with multiple selections allowed
      set outPaths to ""
      repeat with f in chosenFiles
        set outPaths to outPaths & POSIX path of f & linefeed
      end repeat
      return outPaths
    `,
    startFolder.import(projectPath)
  );
  if (chosen === null) return null;
  const paths = chosen.split('\n').map((s) => s.trim()).filter((p) => p && fs.existsSync(p));
  if (paths.length > 0) lastFolders.remember('import', path.dirname(paths[0]), projectPath);
  return paths;
}

// Fast native macOS file picker returning paths only (so frontend can show 0-100% per-file import progress!)
app.post('/api/pick-file-paths', async (req, res) => {
  try {
    const paths = await pickMediaFiles(req.body?.projectPath);
    res.json(paths ? { paths } : { paths: [], cancelled: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// เวอร์ชันของไฟล์โปรเจกต์ = hash ของเนื้อไฟล์ ใช้ตรวจว่าถูกแก้จากที่อื่นหลังจากแท็บนั้นเปิด/เซฟไหม
// อ่านโปรเจกต์จาก path ที่รู้อยู่แล้ว พร้อมเวอร์ชัน
app.post('/api/project/read', (req, res) => {
  const { filePath } = req.body || {};
  if (typeof filePath !== 'string' || path.extname(filePath).toLowerCase() !== '.json') {
    return res.status(400).json({ error: 'ต้องเป็นไฟล์ .json' });
  }
  sendProject(res, filePath);
});

/** เปิดไฟล์โปรเจกต์ส่งให้หน้าเว็บ พร้อมเก็บสำเนาไว้ในเครื่อง */
function sendProject(res, filePath) {
  try {
    const raw = readProjectText(filePath);
    const data = parseProject(raw);
    autosave.markSaved(filePath, data);
    copies.keep(filePath, raw);
    res.json({ ok: true, filePath, data, version: hashId(raw) });
  } catch (err) {
    const missing = err.code === 'ENOENT';
    const error = missing ? 'ไม่พบไฟล์นี้แล้ว อาจถูกย้ายหรือเปลี่ยนชื่อ' : err instanceof SyntaxError ? 'เนื้อไฟล์ไม่ครบ' : `อ่านไฟล์ไม่ได้ (${err.code || err.message})`;
    res.status(missing ? 404 : 500).json({ error, filePath });
  }
}

// ตรวจงานก่อน Export (หน้า Export ส่งไทม์ไลน์ปัจจุบันพร้อม forExport) และไฟล์ที่แชตเขียน (คำสั่ง ./cutpro check) · อ่านอย่างเดียว ไม่นับว่าเป็นการเปิดหรือเซฟงาน
app.post('/api/project/check', async (req, res) => {
  try {
    const { path: file = null, project, forExport = null } = req.body || {};
    let fonts = null;
    try {
      fonts = new Set(installedFonts().map((f) => f.family));
    } catch {}
    res.json(await checkProject(project ?? parseProject(readProjectText(file)), { file, uploadDir: UPLOAD_DIR, roots: MEDIA_ROOTS, fonts, measure: titles.measure, music, forExport }));
  } catch (err) {
    res.status(err.code === 'ENOENT' ? 404 : 400).json({ error: err instanceof SyntaxError ? `ไฟล์ไม่ใช่ JSON ที่ครบถ้วน: ${err.message}` : err.message });
  }
});

// ภาพของไทม์ไลน์ ณ เวลาต่าง ๆ วาดด้วยตัวเดียวกับ Export (คำสั่ง ./cutpro show) · อ่านอย่างเดียว
const FRAME_LIMIT = 60; // วินาทีต่อภาพ ไฟล์ที่อ่านไม่ออกจะได้ไม่ขวางคิวของคนอื่น
app.post('/api/project/frames', async (req, res) => {
  // คำสั่งถูกตัดกลางทาง หรือมีภาพหนึ่งวาดไม่ได้: หยุดภาพที่เหลือทันที · ต้องฟังจาก res เพราะ req ปิดตั้งแต่อ่านคำขอจบ
  // ปิดเองด้วย SIGKILL: ถ้าส่ง signal ให้ execFile จะได้ SIGTERM ซึ่ง FFmpeg ที่ค้างอยู่ไม่รับ และคืนที่ว่างในคิวก่อนตัวเก่าจบจริง
  const gone = new AbortController();
  const { signal } = gone;
  const running = new Set();
  res.on('close', () => {
    gone.abort();
    for (const child of running) child.kill('SIGKILL');
  });
  try {
    const { path: file, times = [], height: tall = 960 } = req.body || {};
    const { sequence, tracks, clips, assets } = parseProject(readProjectText(file));
    const { width: seqWidth, height: seqHeight, fps } = sequence;
    const [width, height] = [seqWidth, seqHeight].map((v) => 2 * Math.round((v * tall) / seqHeight / 2));
    const draw = async (t) => {
      const rangeStart = Math.floor(Number(t) * fps + 1e-6) / fps;
      const { ffmpegArgs, tempFiles } = await buildRangeExportArgs({
        tracks, clips, assets,
        settings: { width, height, seqWidth, seqHeight, fps },
        rangeStart, rangeEnd: rangeStart + 1 / fps, outputPath: 'pipe:1', jobId: crypto.randomUUID(), still: true,
      });
      try {
        signal.throwIfAborted();
        const ffmpeg = execFileAsync('ffmpeg', ffmpegArgs, { encoding: 'buffer', maxBuffer: 1 << 26, timeout: FRAME_LIMIT * 1000, killSignal: 'SIGKILL' });
        running.add(ffmpeg.child);
        const { stdout } = await ffmpeg.finally(() => running.delete(ffmpeg.child));
        return { t: Number(t), jpeg: stdout.toString('base64') };
      } catch (err) {
        throw err.killed && !signal.aborted ? new Error(`ภาพที่ ${t} วิ ใช้เวลาเกิน ${FRAME_LIMIT} วินาที ไฟล์ต้นฉบับอาจอ่านไม่ได้ตอนนี้ ลองสั่งใหม่`) : err;
      } finally {
        dropTemp(tempFiles);
      }
    };
    const frames = await inParallel(times.slice(0, 80), 4, (t) => drawInTurn(() => draw(t), signal));
    res.json({ width, height, frames });
  } catch (err) {
    if (signal.aborted) return;
    res.status(err.code === 'ENOENT' ? 404 : 400).json({ error: `วาดภาพจากโปรเจกต์นี้ไม่ได้: ${err.message.split('\n')[0]}` });
  }
});

// ตรวจวิดีโอที่ Export ไว้แล้ว (คำสั่ง ./cutpro check) · project = ที่อยู่โปรเจกต์ที่ใช้ Export ถ้ารู้ จะเทียบกับไทม์ไลน์ให้ด้วย
app.post('/api/video/check', async (req, res) => {
  try {
    const { path: file, project: projectFile } = req.body || {};
    const project = projectFile ? parseProject(readProjectText(projectFile)) : null;
    const end = project?.clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    const settings = project ? { sequence: project.sequence, ranges: [[0, end], [project.inPoint ?? 0, project.outPoint ?? end]] } : {};
    res.json(await checkVideo(file, { project, settings }));
  } catch (err) {
    res.status(400).json({ error: `ตรวจไฟล์นี้ไม่ได้: ${err.message}` });
  }
});

// ผู้ใช้ยืนยันว่ารู้ที่มาของเพลงแล้ว ตัวตรวจจึงไม่ต้องถามเพลงนี้อีก (known: false = กลับไปถามเหมือนเดิม)
app.post('/api/songs/known', (req, res) => {
  const { name, known = true } = req.body || {};
  if (typeof name !== 'string' || !name) return res.status(400).json({ error: 'ไม่ได้บอกชื่อเพลง' });
  try {
    music.setKnown(name, known);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * เซฟลงไฟล์เดิมได้เลยไหม: null = ได้ · นอกนั้นให้ผู้ใช้เลือกก่อน
 * kind: changed = ไม่ใช่ฉบับที่แท็บนี้เปิดไว้ · missing = ไม่อยู่ที่เดิมแล้ว · unreadable = อ่านไม่ได้ · old = เป็นรุ่นเก่าใน _Old_Versions
 * confirmed = ผู้ใช้เห็นคำเตือนแล้วเลือกเซฟทับ โดย version คือ diskVersion ที่เตือนไป ถ้าไฟล์เปลี่ยนอีกหลังจากนั้นต้องเตือนใหม่
 */
function saveConflict(filePath, version, confirmed, next) {
  if (!fs.existsSync(path.dirname(filePath))) throw new Error(NO_FOLDER);
  const ask = (kind, more) => ({ filePath, kind, diskVersion: null, ...more, ...nextVersionOf(filePath) });
  if (!fs.existsSync(filePath)) {
    if (confirmed || !version) return null;
    return ask('missing', { movedToOld: fs.existsSync(path.join(path.dirname(filePath), OLD_VERSIONS, path.basename(filePath))) });
  }
  let current;
  try {
    current = readProjectText(filePath);
  } catch {
    return confirmed ? null : ask('unreadable');
  }
  if (current === next) return null;
  const diskVersion = hashId(current);
  if (diskVersion !== version) return ask('changed', { diskVersion, modifiedAt: fs.statSync(filePath).mtimeMs });
  return !confirmed && isOldVersion(filePath) ? ask('old', { diskVersion }) : null;
}

/** ชื่อที่จะได้ถ้าบันทึกเป็นเวอร์ชันใหม่ กับรุ่นที่ใหม่กว่างานที่เปิดอยู่ (null = ไม่มี) */
function nextVersionOf(filePath) {
  const { base, number, newer } = planNextVersion(filePath, videoFolderOf(filePath));
  return { nextName: `${base}_v${number}`, newer: newer && { name: newer.name, modifiedAt: newer.modifiedAt } };
}
/** โฟลเดอร์ของวิดีโอที่ Export จากงานนี้ */
const videoFolderOf = (filePath) => matchingExportDir(path.join(clipOf(filePath).dir, path.basename(filePath)), NAS_PROJECTS_DIR, NAS_EXPORTS_DIR);

// บันทึกเป็นเวอร์ชันถัดไป แล้วเก็บรุ่นเก่าเข้า _Old_Versions (ดู versions.mjs) · 409 = มีรุ่นที่ใหม่กว่างานที่เปิดอยู่ ให้ผู้ใช้ยืนยันก่อน
app.post('/api/project/save-version', (req, res) => {
  const { data, filePath, version = null, autosaveId = null, confirmed = false } = req.body || {};
  if (!data || typeof filePath !== 'string' || !filePath) return res.status(400).json({ error: 'Missing project data' });
  try {
    const { nextName, newer } = nextVersionOf(filePath);
    if (newer && !confirmed) return res.status(409).json({ conflict: { filePath, kind: 'newer', diskVersion: null, nextName, newer } });
    const out = saveNextVersion({
      data,
      filePath,
      isMine: (text) => hashId(text) === version,
      exportDir: videoFolderOf(filePath),
      mayMove: !filePath.startsWith(`${NAS_ASSETS_DIR}/`),
    });
    autosave.markSaved(out.filePath, out.data, autosaveId);
    copies.keep(out.filePath, out.text);
    res.json({ ok: true, filePath: out.filePath, name: out.name, sequenceName: out.data.sequence?.name, version: hashId(out.text), moved: out.moved, left: out.left });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// สำเนาในเครื่อง (ดู copies.mjs) · ไม่ใส่ path = รายชื่อคลิปทั้งหมดที่มีสำเนา
app.get('/api/project/copies', (req, res) => {
  try {
    if (!req.query.path) return res.json({ clips: copies.clips() });
    const { id, items } = copies.list(String(req.query.path));
    res.json({ id, items: items.map(({ text, ...item }) => ({ ...item, version: hashId(text) })) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.post('/api/project/copies/open', (req, res) => {
  try {
    const { filePath, data, text } = copies.read(req.body?.id);
    res.json({ filePath, data, version: hashId(text) });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// Save / Save As project directly to disk (in-place overwrite for Save, native macOS dialog for Save As!)
app.post('/api/project/save', async (req, res) => {
  try {
    const { data, filePath, saveAs = false, defaultName = 'Sequence_01.cutpro.json', checkVersion = false, version = null, confirmed = false, autosaveId = null } =
      req.body || {};
    if (!data) return res.status(400).json({ error: 'Missing project data' });

    let targetPath = !saveAs && filePath ? filePath : null;
    if (!targetPath) {
      const safeName = defaultName.endsWith('.cutpro.json') ? defaultName : `${defaultName}.cutpro.json`;
      targetPath = await macDialog(
        'POSIX path of (choose file name with prompt "บันทึกไฟล์โปรเจกต์ CutPro Studio" default name (item 1 of argv) default location (POSIX file (item 2 of argv)))',
        safeName.replace(/"/g, ''),
        startFolder.project(filePath)
      );
      if (targetPath === null) return res.json({ ok: false, cancelled: true });
      if (!targetPath.endsWith('.json')) targetPath += '.cutpro.json';
      lastFolders.remember('project', path.dirname(targetPath));
    }

    const next = JSON.stringify(data, null, 2);
    // Save As ไม่ต้องตรวจ: หน้าต่างของ macOS ถามก่อนแทนที่ไฟล์อยู่แล้ว
    if (checkVersion && !saveAs && targetPath === filePath) {
      const conflict = saveConflict(targetPath, version, confirmed, next);
      if (conflict) return res.status(409).json({ conflict });
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    if (fs.existsSync(targetPath)) copies.keep(targetPath); // ฉบับที่กำลังจะถูกแทนที่ อาจมาจากที่อื่นและยังไม่มีสำเนา
    writeFileAtomic(targetPath, next);
    autosave.markSaved(targetPath, data, autosaveId);
    copies.keep(targetPath, next);
    res.json({ ok: true, filePath: targetPath, version: hashId(next) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Open project via native macOS file picker (remembers exact filePath for in-place Save!)
app.post('/api/project/open', async (req, res) => {
  try {
    const filePath = await macDialog(
      'POSIX path of (choose file with prompt "เปิดไฟล์โปรเจกต์ CutPro Studio (.cutpro.json)" of type {"public.json", "json"} default location (POSIX file (item 1 of argv)))',
      startFolder.project(req.body?.projectPath)
    );
    if (filePath === null) return res.json({ ok: false, cancelled: true });
    lastFolders.remember('project', path.dirname(filePath));
    sendProject(res, filePath);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// งานที่ยังไม่ได้เซฟของแต่ละแท็บ (ดู autosave.mjs)
app.post('/api/autosave', (req, res) => {
  try {
    const { id, data, projectPath, projectVersion } = req.body || {};
    if (!Array.isArray(data?.clips)) return res.status(400).json({ error: 'Missing project data' });
    autosave.save({ id, data, projectPath, projectVersion });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.get('/api/autosave', (req, res) => {
  try {
    res.json({ items: autosave.list(req.query.own) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.post('/api/autosave/:id/take', (req, res) => {
  try {
    res.json(autosave.take(req.params.id, req.body?.newId));
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});
app.delete('/api/autosave/:id', (req, res) => {
  try {
    autosave.remove(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// อ่านรายการโฟลเดอร์ / เขียนไฟล์ข้อความ ภายใน NAS Media_Library เท่านั้น (ใช้โดย AI ช่วยจัดเก็บโปรเจกต์)
const NAS_ROOT = '/Volumes/Media_Library';
function insideNas(p) {
  const r = path.resolve(String(p || ''));
  return r === NAS_ROOT || r.startsWith(NAS_ROOT + '/') ? r : null;
}
app.get('/api/nas/list', (req, res) => {
  const dir = insideNas(req.query.dir || NAS_ROOT);
  if (!dir) return res.status(400).json({ error: 'อนุญาตเฉพาะใน Media_Library' });
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.'))
      .map((e) => {
        const full = path.join(dir, e.name);
        let size = 0, mtime = 0;
        try { const st = fs.statSync(full); size = st.size; mtime = st.mtimeMs; } catch {}
        return { name: e.name.normalize('NFC'), dir: e.isDirectory(), size, mtime };
      });
    res.json({ dir, entries });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.post('/api/nas/write-text', (req, res) => {
  const { filePath, text } = req.body || {};
  const fp = insideNas(filePath);
  if (!fp || !/\.(md|srt|txt)$/i.test(fp)) return res.status(400).json({ error: 'อนุญาตเฉพาะ .md/.srt/.txt ใน Media_Library' });
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    writeFileAtomic(fp, String(text ?? ''));
    res.json({ ok: true, filePath: fp });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ย้ายไฟล์ภายใน NAS Media_Library (ไม่ลบ ไม่เขียนทับ)
app.post('/api/nas/move', (req, res) => {
  const { from, toDir } = req.body || {};
  const src = insideNas(from);
  const dstDir = insideNas(toDir);
  if (!src || !dstDir) return res.status(400).json({ error: 'อนุญาตเฉพาะใน Media_Library' });
  try {
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return res.status(404).json({ error: 'ไม่พบไฟล์' });
    fs.mkdirSync(dstDir, { recursive: true });
    const dst = path.join(dstDir, path.basename(src));
    if (fs.existsSync(dst)) return res.status(409).json({ error: 'มีไฟล์ชื่อนี้อยู่แล้วที่ปลายทาง' });
    fs.renameSync(src, dst);
    res.json({ ok: true, to: dst });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// อ่านโปรเจกต์ insert เพื่อแทรกลงโปรเจกต์ที่เปิดอยู่: ส่ง filePath (ใน 03_Assets) หรือ project (เนื้อไฟล์ที่ลากเข้ามา)
app.post('/api/nas-assets/insert-project', async (req, res) => {
  const { project, filePath } = req.body || {};
  const fp = project ? null : insideNas(filePath);
  if (!project && (!fp || !fp.startsWith(NAS_ASSETS_DIR + '/') || path.extname(fp).toLowerCase() !== '.json')) {
    return res.status(400).json({ error: 'อนุญาตเฉพาะไฟล์ .json ใน 03_Assets' });
  }
  try {
    res.json(await loadInsertProject(project || readProjectFile(fp), fp, { uploadDir: UPLOAD_DIR, roots: MEDIA_ROOTS, probeMedia }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List reusable shared assets from NAS (/Volumes/Media_Library/03_Assets)
app.get('/api/nas-assets', (_req, res) => {
  if (!fs.existsSync(NAS_ASSETS_DIR)) {
    return res.json({ available: false, root: NAS_ASSETS_DIR, categories: [], items: [] });
  }
  const items = [];
  const catSet = new Set();

  function walk(dir) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name === '#recycle' || ent.name === '@eaDir') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        let mediaType = null;
        if (AUDIO_EXTS.has(ext)) mediaType = 'audio';
        else if (VIDEO_EXTS.has(ext)) mediaType = 'video';
        else if (IMAGE_EXTS.has(ext)) mediaType = 'image';
        const summary = ext === '.json' ? projectSummary(full) : null;
        if (summary) mediaType = 'project';
        if (!mediaType) continue;

        const relDir = path.relative(NAS_ASSETS_DIR, dir) || 'Root';
        const topCat = relDir.split(path.sep)[0];
        catSet.add(topCat);
        const stat = fs.statSync(full);
        items.push({
          id: hashId(full),
          name: ent.name,
          path: full,
          category: topCat,
          subCategory: relDir,
          mediaType,
          size: stat.size,
          streamUrl: `/api/media?path=${encodeURIComponent(full)}`,
          ...summary,
        });
      }
    }
  }

  walk(NAS_ASSETS_DIR);
  items.sort((a, b) => a.subCategory.localeCompare(b.subCategory) || a.name.localeCompare(b.name));
  res.json({
    available: true,
    root: NAS_ASSETS_DIR,
    categories: Array.from(catSet).sort(),
    items,
  });
});

// Save a project asset into NAS 03_Assets library for reuse in future projects
app.post('/api/nas-assets/save', (req, res) => {
  try {
    const { sourcePath, mediaType = 'audio', customSubdir } = req.body || {};
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      return res.status(404).json({ error: 'Source file not found' });
    }
    if (!fs.existsSync(NAS_ASSETS_DIR)) {
      return res.status(400).json({ error: 'NAS 03_Assets is not mounted' });
    }
    const sub =
      customSubdir ||
      (mediaType === 'audio' ? 'SFX' : 'Affiliate_Graphics');
    const destDir = path.join(NAS_ASSETS_DIR, sub);
    fs.mkdirSync(destDir, { recursive: true });
    // Strip leading timestamp prefix if uploaded via browser (e.g. 1795534228678_SFX_01...)
    const cleanName = path.basename(sourcePath).replace(/^\d{13}_/, '');
    const destPath = path.join(destDir, cleanName);
    if (!fs.existsSync(destPath)) {
      fs.copyFileSync(sourcePath, destPath);
    }
    res.json({ ok: true, destPath, category: sub });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Native macOS file picker (zero-copy local/NAS import!)
app.post('/api/pick-files', async (req, res) => {
  try {
    const paths = await pickMediaFiles(req.body?.projectPath);
    if (!paths) return res.json({ assets: [], cancelled: true });
    const assets = [];
    for (const p of paths) assets.push(await importMedia(p));
    res.json({ assets });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// โฟลเดอร์ที่หน้า Export เสนอให้งานนี้
app.get('/api/export-folder', (req, res) => {
  res.json({ path: startFolder.export(req.query.project) });
});

// Native macOS folder picker for export destination (เริ่มที่โฟลเดอร์ที่เห็นอยู่ในหน้า Export)
app.post('/api/pick-folder', async (req, res) => {
  const { from = null, projectPath = null } = req.body || {};
  try {
    const chosen = await macDialog(
      'POSIX path of (choose folder with prompt "เลือกโฟลเดอร์สำหรับบันทึกวิดีโอที่ Export" default location (POSIX file (item 1 of argv)))',
      firstExisting(from) ?? startFolder.export(projectPath)
    );
    if (chosen === null) return res.json({ path: null, cancelled: true });
    const dir = path.resolve(chosen);
    lastFolders.remember('export', dir, projectPath);
    res.json({ path: dir });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reveal file in Finder
app.post('/api/reveal', async (req, res) => {
  const { filePath } = req.body || {};
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }
  try {
    await execFileAsync('open', ['-R', filePath]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Import explicit paths
app.post('/api/import-paths', async (req, res) => {
  try {
    const { paths = [], transcribe } = req.body || {};
    // ทีละ 4 ไฟล์พร้อมกัน: ไฟล์บน NAS ใช้เวลาไฟล์ละเกือบวินาที
    const assets = await inParallel(paths, 4, async (p) =>
      typeof p === 'string' && fs.existsSync(p) && fs.statSync(p).isFile() ? importMedia(p, { transcribe }) : null
    );
    res.json({ assets: assets.filter(Boolean) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback drag-and-drop upload
app.post('/api/upload', upload.array('files', 30), async (req, res) => {
  try {
    const files = req.files || [];
    const assets = [];
    for (const f of files) {
      assets.push(await importMedia(f.path));
    }
    res.json({ assets });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create custom category subfolder under .cache/uploads/custom
app.post('/api/uploads/mkdir', (req, res) => {
  try {
    const rawName = String(req.body?.name || '').trim();
    if (!rawName) return res.status(400).json({ error: 'Missing folder name' });
    const sanitize = (s) => s.replace(/[^\w.\-\u0E00-\u0E7F ]/g, '_').trim() || 'Folder';
    const parentNames = Array.isArray(req.body?.parentNames)
      ? req.body.parentNames.map((p) => sanitize(String(p || ''))).filter(Boolean)
      : [];
    const safeName = sanitize(rawName);
    const targetDir = path.join(UPLOAD_DIR, 'custom', ...parentNames, safeName);
    fs.mkdirSync(targetDir, { recursive: true });
    res.json({ ok: true, dir: targetDir, name: safeName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Verify all project assets on Mac/NAS and regenerate any missing thumbnails
app.post('/api/reload-assets', async (req, res) => {
  try {
    const incoming = req.body?.assets || {};
    const updatedAssets = {};
    const missingPaths = [];
    let available = 0;
    let regeneratedThumbs = 0;

    for (const [id, asset] of Object.entries(incoming)) {
      if (!asset || typeof asset !== 'object') continue;
      const next = { ...asset };
      const filePath = next.path;

      if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
        missingPaths.push(filePath || next.name || id);
        updatedAssets[id] = next;
        continue;
      }

      available++;
      next.streamUrl = `/api/media?path=${encodeURIComponent(filePath)}`;

      if (next.mediaType === 'video' || next.mediaType === 'image') {
        const expectedThumbName =
          next.thumbUrl && typeof next.thumbUrl === 'string' && next.thumbUrl.startsWith('/api/thumb/')
            ? path.basename(next.thumbUrl.split('?')[0])
            : `${id}.jpg`;
        const thumbPath = path.join(THUMB_DIR, expectedThumbName);
        if (!fs.existsSync(thumbPath)) {
          try {
            const dur = Number(next.duration) || 0;
            const seekTime = next.mediaType === 'video' && dur > 1 ? Math.min(1, dur * 0.1) : 0;
            const args =
              next.mediaType === 'video'
                ? ['-ss', String(seekTime), '-i', filePath, '-vframes', '1', '-vf', 'scale=320:-1', '-q:v', '4', '-update', '1', '-y', thumbPath]
                : ['-i', filePath, '-vframes', '1', '-vf', 'scale=320:-1', '-q:v', '4', '-update', '1', '-y', thumbPath];
            await execFileAsync('ffmpeg', args);
            if (fs.existsSync(thumbPath)) {
              next.thumbUrl = `/api/thumb/${expectedThumbName}`;
              regeneratedThumbs++;
            }
          } catch (err) {
            console.warn('reload thumb generation failed:', filePath, err.message);
          }
        } else if (!next.thumbUrl) {
          next.thumbUrl = `/api/thumb/${expectedThumbName}`;
        }
      }

      updatedAssets[id] = next;
    }

    res.json({
      ok: true,
      total: Object.keys(updatedAssets).length,
      available,
      missing: missingPaths.length,
      missingPaths,
      regeneratedThumbs,
      assets: updatedAssets,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** รูปที่งานจำขนาดไว้ผิด → { assetId: ขนาดจริง } · ก่อน 1.27.1 รูปแนวตั้งจากมือถือจำกว้างกับสูงสลับกัน */
async function wrongPhotoSizes(assets) {
  const sizes = {};
  await inParallel(assets.filter((a) => a.mediaType === 'image' && fs.existsSync(a.path)), 4, async ({ id, path: file, width, height }) => {
    const seen = await pictureSize(file);
    if (seen && (seen.w !== width || seen.h !== height)) sizes[id] = { width: seen.w, height: seen.h };
  });
  return sizes;
}

// สื่อที่ย้ายที่หรือถูกล้างจากแคช: หาไฟล์เดิมแล้วส่ง path ใหม่กลับไป พร้อมขนาดรูปที่ต้องแก้
app.post('/api/relink-assets', async (req, res) => {
  try {
    const { assets = [], projectPath = null } = req.body || {};
    const found = await relinkAssets(assets, { projectFile: projectPath, uploadDir: UPLOAD_DIR, roots: MEDIA_ROOTS });
    res.json({ ...found, sizes: await wrongPhotoSizes(assets.map((a) => ({ ...a, path: found.relinked[a.id] ?? a.path }))) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve thumbnails (allow dot-directory .cache)
app.get('/api/thumb/:name', (req, res) => {
  const safeName = path.basename(req.params.name);
  const full = path.join(THUMB_DIR, safeName);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full, { dotfiles: 'allow' }, (err) => {
    if (err && !res.headersSent) {
      res.status(err.statusCode || 404).end();
    }
  });
});

// HTTP Range streaming for local/NAS media files (hardened against NAS hiccups & client aborts)
app.get('/api/media', (req, res) => {
  const filePath = req.query.path;
  if (!filePath || typeof filePath !== 'string') {
    return res.status(400).json({ error: 'Missing media path' });
  }
  shots.touch('play');

  let stat;
  try {
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Media file not found' });
    }
    stat = fs.statSync(filePath);
  } catch (err) {
    return res.status(503).json({ error: `Cannot access media file: ${err.message}` });
  }

  const fileSize = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';
  const range = req.headers.range;

  const pipeSafe = (stream) => {
    stream.on('error', (err) => {
      console.warn('[CutPro Media Stream]', err.code || err.message, filePath);
      if (!res.headersSent) {
        res.status(503).end();
      } else {
        res.destroy();
      }
    });
    const cleanup = () => {
      if (!stream.destroyed) stream.destroy();
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    stream.pipe(res);
  };

  if (fileSize === 0) {
    res.writeHead(200, { 'Content-Length': 0, 'Content-Type': contentType, 'Accept-Ranges': 'bytes' });
    res.end();
    return;
  }

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const parsedEnd = parts[1] ? parseInt(parts[1], 10) : NaN;
    const end = !Number.isNaN(parsedEnd)
      ? Math.min(parsedEnd, fileSize - 1)
      : Math.min(start + 10 * 1024 * 1024, fileSize - 1);
    if (Number.isNaN(start) || start < 0 || start >= fileSize || end < start) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    pipeSafe(fs.createReadStream(filePath, { start, end }));
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    });
    pipeSafe(fs.createReadStream(filePath));
  }
});

// ============================================================
// Audio Waveform Extraction (Cached on disk in .cache/waveforms)
// Non-blocking HTTP (202 pending) + single-worker background queue
// so multi-GB 4K NAS clips never saturate HTTP/1.1 sockets or SMB!
// ============================================================
const waveformQueue = [];
const waveformQueuedKeys = new Set();
let waveformActiveCount = 0;
const MAX_WAVEFORM_WORKERS = 1;

function computeWaveformPeaks(filePath, bins = 180, perSec = 0) {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', [
      '-nostdin',
      '-v', 'error',
      '-i', filePath,
      '-vn',
      '-ac', '1',
      '-ar', '4000',
      '-f', 's16le',
      'pipe:1',
    ]);
    const chunks = [];
    let settled = false;
    const finish = (peaks) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(peaks);
    };
    const timer = setTimeout(() => {
      try { proc.kill('SIGTERM'); } catch {}
      finish([]);
    }, 60000);

    proc.stdout.on('data', (chunk) => chunks.push(chunk));
    proc.on('error', () => finish([]));
    proc.on('close', (code) => {
      if (code !== 0 && chunks.length === 0) {
        return finish([]);
      }
      const buf = Buffer.concat(chunks);
      const totalSamples = Math.floor(buf.length / 2);
      if (totalSamples === 0) return finish([]);
      if (perSec > 0) {
        bins = Math.max(200, Math.min(150000, Math.round((totalSamples / 4000) * perSec)));
      }
      // แบ่งช่วงตามสัดส่วนจริง (ไม่ปัดเศษ step) — กันเส้นเสียงเลื่อนช้ากว่าเสียงจริงในคลิปยาว
      const rawPeaks = [];
      let maxVal = 1;
      for (let b = 0; b < bins; b++) {
        const start = Math.floor((b * totalSamples) / bins);
        const end = Math.max(start + 1, Math.floor(((b + 1) * totalSamples) / bins));
        let peak = 0;
        for (let s = start; s < end; s += perSec > 0 ? 1 : Math.max(1, Math.floor((end - start) / 64))) {
          const val = Math.abs(buf.readInt16LE(s * 2));
          if (val > peak) peak = val;
        }
        rawPeaks.push(peak);
        if (peak > maxVal) maxVal = peak;
      }
      const normalized = rawPeaks.map((v) => Number((v / maxVal).toFixed(3)));
      // perSec: ส่งระยะเวลาต่อ 1 จุดไปด้วย ให้หน้าจอจับเวลาตรงกับเสียงจริง ไม่ต้องอิงความยาวไฟล์
      finish(perSec > 0 ? { peaks: normalized, secPerPeak: totalSamples / 4000 / bins } : normalized);
    });
  });
}

function pumpWaveformQueue() {
  while (waveformActiveCount < MAX_WAVEFORM_WORKERS && waveformQueue.length > 0) {
    const task = waveformQueue.shift();
    if (!task) break;
    waveformActiveCount++;
    computeWaveformPeaks(task.sourcePath, task.bins, task.perSec)
      .then((peaks) => {
        try {
          fs.writeFileSync(task.cachePath, JSON.stringify(peaks));
        } catch {}
      })
      .catch(() => {
        try {
          fs.writeFileSync(task.cachePath, '[]');
        } catch {}
      })
      .finally(() => {
        waveformQueuedKeys.delete(task.key);
        waveformActiveCount--;
        pumpWaveformQueue();
      });
  }
}

app.get('/api/waveform', (req, res) => {
  try {
    const filePath = String(req.query.path || '');
    const assetId = String(req.query.assetId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const bins = Math.max(40, Math.min(400, Number(req.query.bins) || 180));
    const perSec = Math.max(0, Math.min(200, Number(req.query.perSec) || 0)); // ความละเอียดสูง: จำนวน peak ต่อวินาที
    if (!filePath || !fs.existsSync(filePath)) {
      return res.json({ status: 'ready', peaks: [] });
    }
    const stat = fs.statSync(filePath);
    const key = hashId(`${filePath}:${stat.mtimeMs}:${stat.size}:${perSec ? `ps${perSec}v2` : bins}`);
    const cachePath = path.join(WAVEFORM_DIR, `${key}.json`);
    if (fs.existsSync(cachePath)) {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (Array.isArray(cached)) return res.json({ status: 'ready', peaks: cached });
      return res.json({ status: 'ready', peaks: cached.peaks || [], secPerPeak: cached.secPerPeak });
    }

    // Prefer fast local 720p SSD proxy if already generated
    const proxyPath = assetId ? path.join(PROXY_DIR, `${assetId}.mp4`) : '';
    const sourcePath = proxyPath && fs.existsSync(proxyPath) ? proxyPath : filePath;

    if (!waveformQueuedKeys.has(key)) {
      waveformQueuedKeys.add(key);
      waveformQueue.push({ key, sourcePath, bins, perSec, cachePath });
      pumpWaveformQueue();
    }
    return res.status(202).json({ status: 'pending', peaks: [] });
  } catch {
    res.json({ status: 'ready', peaks: [] });
  }
});

// ============================================================
// 720p Proxy Media Generator (Fast local SSD preview for 4K NAS)
// ============================================================
const proxyJobs = new Map();

app.post('/api/proxy/check', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const available = {};
  for (const id of ids) {
    const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
    const proxyPath = path.join(PROXY_DIR, `${safeId}.mp4`);
    if (safeId && fs.existsSync(proxyPath)) {
      available[id] = `/api/proxy-media/${safeId}`;
    }
  }
  res.json({ available });
});

app.get('/api/proxy-media/:id', (req, res) => {
  const safeId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = path.join(PROXY_DIR, `${safeId}.mp4`);
  if (!safeId || !fs.existsSync(filePath)) {
    return res.status(404).end();
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;
  const pipeSafe = (stream) => {
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  };
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': 'video/mp4',
    });
    pipeSafe(fs.createReadStream(filePath, { start, end }));
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
    });
    pipeSafe(fs.createReadStream(filePath));
  }
});

app.post('/api/proxy/generate', (req, res) => {
  const list = Array.isArray(req.body?.assets) ? req.body.assets : [];
  const targets = list.filter((a) => a && a.mediaType === 'video' && a.path && fs.existsSync(a.path));
  const jobId = hashId(`proxy:${Date.now()}:${Math.random()}`);
  const job = {
    id: jobId,
    status: 'running',
    completed: 0,
    total: targets.length,
    currentName: '',
    proxyMap: {},
    error: null,
  };
  proxyJobs.set(jobId, job);

  (async () => {
    try {
      for (const a of targets) {
        const safeId = String(a.id).replace(/[^a-zA-Z0-9_-]/g, '');
        const outPath = path.join(PROXY_DIR, `${safeId}.mp4`);
        const tmpPath = path.join(PROXY_DIR, `${safeId}.tmp.mp4`);
        job.currentName = a.name || safeId;
        if (!fs.existsSync(outPath)) {
          await new Promise((resolve) => {
            const args = [
              '-y',
              '-i', a.path,
              '-vf', 'scale=-2:720:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2',
              '-c:v', 'h264_videotoolbox',
              '-b:v', '4M',
              '-g', '15',
              '-pix_fmt', 'yuv420p',
              '-c:a', 'aac',
              '-b:a', '128k',
              '-movflags', '+faststart',
              tmpPath,
            ];
            // ไม่รับข้อความของ FFmpeg: ถ้าต่อท่อไว้โดยไม่มีใครอ่าน พอท่อเต็ม (แปลงนานราว 6 นาที) FFmpeg จะค้างตลอดไป
            const proc = spawn('ffmpeg', args, { stdio: 'ignore' });
            proc.on('close', (code) => {
              if (code === 0 && fs.existsSync(tmpPath)) {
                try { fs.renameSync(tmpPath, outPath); } catch {}
              } else {
                try { fs.unlinkSync(tmpPath); } catch {}
              }
              resolve();
            });
            proc.on('error', () => resolve());
          });
        }
        if (fs.existsSync(outPath)) {
          job.proxyMap[a.id] = `/api/proxy-media/${safeId}`;
        }
        job.completed += 1;
      }
      job.status = 'done';
      job.currentName = '';
    } catch (err) {
      job.status = 'error';
      job.error = err.message;
    }
  })();

  res.json({ jobId, total: targets.length });
});

app.get('/api/proxy/status/:jobId', (req, res) => {
  const job = proxyJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Proxy job not found' });
  res.json(job);
});

// ============================================================
// Whisper: ตัวถอดเสียงสำรอง ใช้เมื่อเครื่องไม่มีตัวถอดเสียงของ macOS (ดู transcripts.mjs)
// ============================================================
function findWhisperModel() {
  const searchDirs = [
    WHISPER_DIR,
    path.join(os.homedir(), '.cache', 'whisper'),
    path.join(os.homedir(), 'Downloads'),
    '/opt/homebrew/share/whisper-cpp',
  ];
  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const files = fs.readdirSync(dir).filter((f) => /ggml.*\.bin$/i.test(f));
      if (files.length > 0) return path.join(dir, files[0]);
    } catch {}
  }
  return null;
}

function findWhisperBin() {
  const names = ['whisper-cli', 'whisper-cpp'];
  const dirs = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(os.homedir(), '.local', 'bin'),
    ...String(process.env.PATH || '').split(':'),
  ];
  for (const n of names) {
    for (const d of dirs) {
      if (!d) continue;
      const p = path.join(d, n);
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return p;
      } catch {}
    }
  }
  return null;
}

// ============================================================
// บทพูด: คำพร้อมเวลาของแต่ละไฟล์ (ดู transcripts.mjs)
// ============================================================
app.post('/api/transcripts/status', async (req, res) => {
  const { files = [], retry = false } = req.body || {};
  res.json({ items: await transcripts.status(files, { retry }) });
});

const transcriptKey = (req) => req.params.key.replace(/[^0-9a-f]/g, '');

app.get('/api/transcripts/:key', (req, res) => {
  const found = transcripts.load(transcriptKey(req));
  if (!found) return res.status(404).json({ error: 'ไม่พบบทพูดของไฟล์นี้' });
  res.json(found);
});

app.post('/api/transcripts/:key/fix', (req, res) => {
  try {
    const fixed = transcripts.fix(transcriptKey(req), req.body || {});
    if (!fixed) return res.status(404).json({ error: 'ไม่พบบทพูดของไฟล์นี้' });
    res.json(fixed);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/word-fixes', (_req, res) => res.json({ rules: transcripts.rules() }));

app.delete('/api/word-fixes', (req, res) => {
  try {
    transcripts.forget(String(req.body?.from || ''));
    res.json({ rules: transcripts.rules() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// Shorts จากคลิปยาว (ดู shorts.mjs)
// ============================================================
const shorts = createShorts({ assetsDir: NAS_ASSETS_DIR, projectsRoot: NAS_PROJECTS_DIR, projectsDir: DEFAULT_PROJECTS_DIR, probeMedia });

for (const action of ['context', 'song', 'headlines', 'create']) {
  app.post(`/api/shorts/${action}`, async (req, res) => {
    try {
      res.json(await shorts[action](req.body || {}));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

// ============================================================
// คลังช็อต: ค้นฟุตเทจด้วยคำ เสนอภาพแทรก และหาช็อตแทน (ดู shots.mjs)
// ============================================================
const shots = createShots({
  cacheDir: CACHE_DIR,
  rawDir: NAS_RAW_DIR,
  phoneDir: PHONE_BACKUP_DIR,
  // งานที่ผู้ใช้รออยู่มาก่อน
  busy: () =>
    transcripts.running() ||
    [exportJobs, proxyJobs, autoDraftJobs, finishJobs, polishJobs, colorJobs, silenceJobs].some((jobs) => [...jobs.values()].some((j) => j.status === 'running')),
  ai: { status: aiStatus, describe: aiDescribe, json: aiGenerateJson, unload: ollamaUnload },
  speech: transcripts,
});

// คำสั่ง ./cutpro ส่งมาเป็นระยะระหว่างทำงาน (chat.mjs) งานเบื้องหลังจะได้หลีกให้
app.post('/api/shots/chat', (_req, res) => {
  shots.touch('chat');
  res.json({ ok: true });
});
app.get('/api/shots/status', async (_req, res) => {
  try {
    res.json(await shots.status());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

for (const action of ['settings', 'search', 'browse', 'plan', 'instead']) {
  app.post(`/api/shots/${action}`, async (req, res) => {
    try {
      res.json(await shots[action](req.body || {}));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

// ============================================================
// ร่างคลิปจากเรื่องที่แชตเขียน (คำสั่ง ./cutpro draft ดู draft.mjs) · ส่งโปรเจกต์กลับไป ไม่เขียนไฟล์
// ============================================================
const draft = createDraft({ importMedia, shots, shorts, music, transcripts, titles });

app.post('/api/draft', async (req, res) => {
  try {
    res.json(await draft.build(req.body?.plan, String(req.body?.file ?? ''), Date.now() + 20_000));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/shots/thumb/:name', (req, res) => {
  const file = shots.thumb(req.params.name);
  if (!file) return res.status(404).end();
  res.sendFile(file, { dotfiles: 'allow', maxAge: '7d' }, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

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
const pictureSize = oncePerFile(readPictureSize, () => null);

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
      const part = path.join(PHOTO_DIR, `${id}.part.${ext}`);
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
const PART_MB = 30;
const PART_CLIPS = 50;
const PART_SECONDS = 10; // ช่วงสั้นพอให้งานหลายช่วงที่ทำพร้อมกันเสร็จไล่เลี่ยกัน
const TOTAL_MB = 140; // ทุกช่วงที่ทำพร้อมกัน ซึ่งไม่เกิน LANES ช่วง
const LANES = 4;
const X264 = { lanes: 2, threads: 8 }; // libx264 ใช้ CPU และหน่วยความจำมากกว่าตัวเข้ารหัสในชิป สองช่วงพร้อมกันก็เร็วเท่าเดิมแล้ว
const SOUND_CLIPS = 24; // เสียงก็แบ่งช่วง คลิปเสียงที่เปิดพร้อมกันใช้ตัวละราว 4 MB งานที่ตัดคำออกมีได้หลายร้อยคลิป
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

// Export jobs state
const exportJobs = new Map();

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
function denoiseFilters(level) {
  const nr = DENOISE_NR[Math.max(0, Math.min(3, Math.round(Number(level) || 0)))];
  return nr ? [`afftdn=nr=${nr}:nf=-40:tn=1`] : [];
}

/** ลบไฟล์ชั่วคราวของงาน Export (โฟลเดอร์ก็ได้) */
function dropTemp(files) {
  for (const f of files) {
    try { fs.rmSync(f, { recursive: true, force: true }); } catch {}
  }
}

/** ลบโฟลเดอร์ชั่วคราวที่ค้างเกินหนึ่งวัน จาก Export ที่ถูกตัดกลางทางเพราะแอปหรือเครื่องปิดไป */
function dropLeftovers() {
  for (const root of [TEMP_TEXT_DIR, PARTS_DIR]) {
    for (const { name } of fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const dir = path.join(root, name);
      if (Date.now() - fs.statSync(dir).mtimeMs > 24 * 3600 * 1000) dropTemp([dir]);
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
function splitAtEdges(items, end, limit, least, long = end, most = limit) {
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
async function pictureParts({ tracks, clips, assets, settings, rangeStart, rangeEnd }) {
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
function soundParts({ tracks, clips, assets, rangeStart, rangeEnd }, dir) {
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

function joinSoundArgs(parts, file) {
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
function exportFrames(fps, rangeStart, rangeEnd) {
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

async function buildRangeExportArgs({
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

/** รัน FFmpeg จนจบ → { code, log } · onSeconds ได้จำนวนวินาทีของวิดีโอที่เขียนไปแล้ว */
function runFfmpeg(args, { onProcess, onSeconds }) {
  return new Promise((resolve, reject) => {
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
}

/** ชื่อว่างถัดไปในโฟลเดอร์เดียวกัน: คลิป.mp4 → คลิป_(2).mp4 → คลิป_(3).mp4 */
function freePath(file) {
  const { dir, name, ext } = path.parse(file);
  const base = name.replace(/_\(\d+\)$/, '');
  for (let n = 2; ; n++) {
    const next = path.join(dir, `${base}_(${n})${ext}`);
    if (!fs.existsSync(next)) return next;
  }
}

/** เปลี่ยนไฟล์ที่เรนเดอร์เสร็จเป็นชื่อจริง ถ้าไม่มีสิทธิ์ทับหรือทับไฟล์เดิมไม่ได้ (เช่นถูกล็อก) ใช้ชื่อว่างถัดไป */
function placeExport(job, mayReplace) {
  if (!mayReplace && fs.existsSync(job.outputPath)) job.outputPath = freePath(job.outputPath);
  try {
    fs.renameSync(job.workPath, job.outputPath);
  } catch (err) {
    if (!fs.existsSync(job.outputPath)) throw err;
    job.outputPath = freePath(job.outputPath);
    fs.renameSync(job.workPath, job.outputPath);
  }
}

/** จำโปรเซสที่งาน Export กำลังใช้ ไว้หยุดเมื่อผู้ใช้ยกเลิก */
function watchProcess(job, proc) {
  job.running.add(proc);
  proc.once('close', () => job.running.delete(proc));
  if (job.status === 'cancelled') proc.kill('SIGKILL');
}

/** หยุดทุกโปรเซสของงานนี้ทันที ไฟล์ที่ทำค้างถูกลบอยู่แล้ว · SIGTERM ให้ FFmpeg เขียนไฟล์ให้จบก่อน และตัวที่ค้างอยู่ไม่รับ คิวจึงไม่ว่างเสียที */
function stopProcesses(job) {
  for (const proc of job.running) proc.kill('SIGKILL');
}

/** วินาที CPU ที่โปรเซสของงานนี้ใช้ไปแล้ว */
async function cpuUsed(job) {
  const pids = [...job.running].map((proc) => proc.pid).filter(Boolean);
  if (!pids.length) return 0;
  const { stdout } = await execFileAsync('ps', ['-o', 'time=', '-p', pids.join()]);
  return stdout.trim().split(/\s+/).reduce((sum, time) => sum + time.split(':').reduce((whole, part) => whole * 60 + Number(part), 0), 0);
}

/** งานที่ยังรอคิวอยู่: เหลืออีกกี่งานข้างหน้า และตอนนี้กำลังทำงานไหน · null = ไม่ได้รอ */
function placeInQueue(job) {
  if (job.phase !== 'queued') return null;
  const all = [...exportJobs.values()]; // เรียงตามที่สั่ง
  const before = all.slice(0, all.indexOf(job)).filter((j) => j.status === 'running');
  const now = before.findLast((j) => j.phase !== 'queued');
  return { ahead: before.length, name: now ? path.basename(now.outputPath) : null, progress: now?.progress ?? 0 };
}

// หลังเรนเดอร์เสร็จ: ถ้าเปิด "ปรับความดังมาตรฐาน" ให้วัดและปรับเสียงทั้งไฟล์ แล้วเปลี่ยนเป็นชื่อจริงก่อนบอกว่าเสร็จ
async function finishExport(job, settings) {
  let error = null;
  if (settings.loudnorm) {
    job.phase = 'loudness';
    job.progress = 99;
    try {
      job.loudness = await normalizeLoudness(job.workPath, settings.loudnormI, (proc) => watchProcess(job, proc));
    } catch (err) {
      error = err.message;
    }
    job.phase = null;
  }
  if (job.status === 'cancelled') return;
  try {
    placeExport(job, !error && job.overwrite !== false);
    if (error) error += `\nวิดีโอที่ยังไม่ได้ปรับเสียงอยู่ในไฟล์ ${path.basename(job.outputPath)}`;
  } catch (err) {
    error ??= err.message;
  }
  job.error = error;
  if (!error) {
    job.progress = 100;
    job.check = { running: true }; // ไฟล์ใช้ได้แล้ว ระหว่างนี้เปิดตรวจทั้งไฟล์อยู่เบื้องหลัง
    checkVideo(job.outputPath, {
      project: job.project,
      settings: {
        width: Number(settings.width),
        height: Number(settings.height),
        fps: Number(settings.fps),
        sequence: settings.seqWidth && settings.seqHeight ? { width: Number(settings.seqWidth), height: Number(settings.seqHeight) } : undefined,
        ranges: [job.range],
        lufs: job.loudness?.targetI,
      },
    }).then(
      (result) => (job.check = result),
      (err) => (job.check = { error: err.message })
    ).finally(() => (job.project = null));
  }
  job.status = error ? 'error' : 'done';
}

app.post('/api/export', (req, res) => {
  try {
    const {
      tracks = [],
      clips = [],
      assets = {},
      settings = {},
      projectPath,
      overwrite,
    } = req.body || {};

    const outDir = settings.outputDir || DEFAULT_EXPORT_DIR;
    const rawName = (settings.filename || `CutPro_Export_${Date.now()}`).replace(/\.mp4$/i, '');
    const outputPath = path.join(outDir, `${rawName}.mp4`);
    // หน้า Export ส่ง overwrite: false จนกว่าผู้ใช้จะตอบว่าให้ทับ มีไฟล์ชื่อนี้อยู่แล้วจึงยังไม่เริ่ม ส่วนสคริปต์ที่ไม่ส่งมาทับได้เลยแบบเดิม
    const existing = overwrite === false && fs.statSync(outputPath, { throwIfNoEntry: false });
    if (existing) {
      return res.status(409).json({
        existing: {
          name: path.basename(outputPath),
          size: existing.size,
          modifiedAt: existing.mtimeMs,
          freeName: path.relative(outDir, freePath(outputPath)).replace(/\.mp4$/, ''),
        },
      });
    }
    fs.mkdirSync(outDir, { recursive: true });
    // หน้า Export ส่ง projectPath มาเสมอ (null = งานยังไม่เซฟ) ส่วน "ปิดงาน" กับสคริปต์เลือกโฟลเดอร์เอง ไม่นับเป็นโฟลเดอร์ล่าสุดของผู้ใช้
    if (projectPath !== undefined) lastFolders.remember('export', outDir, projectPath);

    const rangeStart = Number(settings.rangeStart) || 0;
    let rangeEnd = Number(settings.rangeEnd) || 0;
    if (rangeEnd <= rangeStart) {
      rangeEnd = clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    }
    const totalDuration = Math.max(0.1, rangeEnd - rangeStart);
    const jobId = hashId(`${Date.now()}:${Math.random()}`);
    // เรนเดอร์ลงชื่อชั่วคราวก่อน ยกเลิกหรือพังกลางทาง ไฟล์เดิมชื่อเดียวกันจึงยังอยู่ครบ
    const workPath = path.join(path.dirname(outputPath), `${path.parse(outputPath).name.slice(0, 40)}.rendering-${jobId}.mp4`);

    const job = {
      id: jobId,
      status: 'running',
      phase: 'queued',
      progress: 0,
      outputPath,
      workPath,
      overwrite,
      project: { tracks, clips, assets },
      range: [rangeStart, rangeStart + totalDuration],
      totalDuration,
      startedAt: Date.now(),
      error: null,
      running: new Set(),
    };
    exportJobs.set(jobId, job);

    res.json({ jobId, outputPath });

    const project = { tracks, clips, assets, settings, rangeStart, rangeEnd };
    const cancelled = () => job.status === 'cancelled';
    const onProcess = (proc) => watchProcess(job, proc);
    const showProgress = (sec, most) => (job.progress = Math.min(most, Math.max(0, Math.round((sec / totalDuration) * most))));
    const partsDir = path.join(PARTS_DIR, jobId);
    const temp = [partsDir];
    let failure = null;
    let rendered = false;
    /** รัน FFmpeg หนึ่งครั้ง ไม่สำเร็จให้หยุดทั้งงาน */
    const run = async (args, what, onSeconds) => {
      const { code, log } = await runFfmpeg(args, { onProcess, onSeconds });
      if (code !== 0) throw new Error(log.slice(-600) || `${what} exited with code ${code}`);
    };
    /** เรนเดอร์ลงไฟล์เดียว · options = ตัวเลือกของ buildRangeExportArgs */
    const render = async (options, onSeconds) => {
      const { ffmpegArgs, tempFiles } = await buildRangeExportArgs({ ...project, jobId, onProcess, ...options });
      temp.push(...tempFiles);
      if (cancelled() || failure) return;
      await run(ffmpegArgs, 'FFmpeg', onSeconds);
      dropTemp(tempFiles);
    };

    /** เสียงทั้งงานเป็นเส้นเดียว ไม่แบ่งตามภาพ จึงไม่มีรอยต่อ */
    const renderSound = async (file) => {
      const parts = soundParts(project, partsDir);
      if (parts.length === 1) return render({ soundOnly: true, outputPath: file });
      for (const part of parts) {
        await render({ soundOnly: true, ...part });
        if (cancelled() || failure) return;
      }
      await run(joinSoundArgs(parts, file), 'Sound');
      dropTemp(parts.map((p) => p.outputPath));
    };

    /** งานที่หนัก: เรนเดอร์ภาพทีละช่วงกับเสียงอีกเส้น พร้อมกันเท่าที่หน่วยความจำพอ แล้วรวมกันโดยไม่เข้ารหัสใหม่ */
    const renderInParts = async (parts) => {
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
        if (cancelled() || failure) return;
        await task.start().catch((err) => {
          failure ??= err;
          stopProcesses(job);
        });
      });
      if (failure) throw failure;
      if (cancelled()) return;
      const list = path.join(partsDir, 'list.txt');
      fs.writeFileSync(list, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
      await run(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', sound, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-movflags', '+faststart', workPath], 'Concat');
    };

    const work = async () => {
      if (cancelled()) return; // ยกเลิกตั้งแต่ยังรอคิว
      Object.assign(job, { phase: null, startedAt: Date.now() });
      try {
        dropLeftovers();
        const clipCount = clips.filter((c) => c.enabled !== false && c.startTime + c.duration > rangeStart && c.startTime < rangeEnd).length;
        const parts = await pictureParts(project);
        if (parts.length > 1 || clipCount > PART_CLIPS) await renderInParts(parts);
        else await render({ outputPath: workPath }, (sec) => showProgress(sec, 99));
        rendered = true;
        if (!cancelled()) await finishExport(job, settings);
      } catch (err) {
        if (!cancelled()) Object.assign(job, { status: 'error', error: err.message });
      } finally {
        if (cancelled() || !rendered) temp.push(workPath);
        dropTemp(temp);
      }
    };
    void exportInTurn(() => endOrStall(work(), () => cpuUsed(job)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/export/:jobId', (req, res) => {
  const job = exportJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({
    id: job.id,
    status: job.status,
    progress: job.progress,
    outputPath: job.outputPath,
    error: job.error,
    phase: job.phase || null,
    queue: placeInQueue(job),
    loudness: job.loudness || null,
    check: job.check || null,
    elapsedSec: Math.round((Date.now() - job.startedAt) / 1000),
  });
});

app.post('/api/export/:jobId/cancel', (req, res) => {
  const job = exportJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  job.status = 'cancelled';
  stopProcesses(job);
  res.json({ ok: true });
});

// ============================================================
// Auto Draft (rule-based timeline + optional local AI via Ollama)
// ============================================================
const autoDraftJobs = new Map();

app.get('/api/auto-draft/status', async (_req, res) => {
  res.json(await aiStatus());
});

app.post('/api/auto-draft', (req, res) => {
  const jobId = hashId(`draft:${Date.now()}:${Math.random()}`);
  const job = { status: 'running', progress: 0, message: 'เริ่มงาน...', result: null, error: null };
  autoDraftJobs.set(jobId, job);
  buildAutoDraft(
    req.body || {},
    {
      probeMedia,
      cacheDir: CACHE_DIR,
      nasAssetsDir: NAS_ASSETS_DIR,
      speech: transcripts,
    },
    (progress, message) => Object.assign(job, { progress, message })
  )
    .then((result) => Object.assign(job, { status: 'done', progress: 100, message: 'เสร็จแล้ว', result }))
    .catch((err) => Object.assign(job, { status: 'error', error: err.message || String(err) }));
  res.json({ jobId });
});

app.get('/api/auto-draft/:jobId', (req, res) => {
  const job = autoDraftJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'ไม่พบงาน Auto Draft' });
  res.json(job);
  if (job.status !== 'running') setTimeout(() => autoDraftJobs.delete(req.params.jobId), 60000);
});

// ============================================================
// Google Sheet (Apps Script Web App) + ปิดงาน
// ============================================================
initSheetClient(ROOT_DIR);

app.get('/api/sheet/status', (_req, res) => res.json(sheetStatus()));

app.post('/api/sheet/config', (req, res) => {
  try {
    res.json(setSheetUrl((req.body || {}).url));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/sheet/script', (_req, res) => {
  const p = path.join(ROOT_DIR, 'apps-script', 'AffiliateTrackerAPI.gs');
  if (!fs.existsSync(p)) return res.status(404).send('// ไม่พบไฟล์ Apps Script');
  res.type('text/plain').send(fs.readFileSync(p, 'utf8'));
});

app.get('/api/sheet/product/:no', async (req, res) => {
  try {
    const product = await getProduct(req.params.no);
    res.json({ product, categoryKey: CATEGORY_MAP[product.category] || null });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

const finishJobs = new Map();

app.post('/api/finish-job', (req, res) => {
  const jobId = hashId(`finish:${Date.now()}:${Math.random()}`);
  const job = { status: 'running', progress: 0, message: 'เริ่มงาน...', result: null, error: null };
  finishJobs.set(jobId, job);
  const { autosaveId = null, ...body } = req.body || {};
  runFinishJob(
    body,
    {
      nasRoot: path.dirname(NAS_PROJECTS_DIR),
      nasProjectsDir: NAS_PROJECTS_DIR,
      nasExportsDir: NAS_EXPORTS_DIR,
      selfUrl: `http://127.0.0.1:${PORT}`,
      exportJobs,
      getProduct,
      markEdited,
      sheetConfigured: () => sheetStatus().configured,
      onProjectSaved: (filePath, text) => {
        autosave.markSaved(filePath, body.project, autosaveId);
        copies.keep(filePath, text);
      },
    },
    (progress, message) => Object.assign(job, { progress, message })
  )
    .then((result) => Object.assign(job, { status: 'done', progress: 100, message: 'เสร็จแล้ว', result }))
    .catch((err) => Object.assign(job, { status: 'error', error: err.message || String(err) }));
  res.json({ jobId });
});

app.get('/api/finish-job/:jobId', (req, res) => {
  const job = finishJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'ไม่พบงาน' });
  res.json(job);
  if (job.status !== 'running') setTimeout(() => finishJobs.delete(req.params.jobId), 60000);
});

app.get('/api/local-ai/status', async (_req, res) => {
  const ai = await aiStatus();
  res.json({
    macosSpeech: await transcripts.light(),
    whisper: { bin: !!findWhisperBin(), model: findWhisperModel() ? path.basename(findWhisperModel()) : null },
    ollama: { running: ai.ollama, model: ai.model, modelInstalled: ai.modelInstalled },
    sheet: { configured: sheetStatus().configured },
  });
});

app.post('/api/local-ai/reveal-setup', async (_req, res) => {
  try {
    await execFileAsync('open', ['-R', path.join(ROOT_DIR, 'Setup_Local_AI.command')]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const polishJobs = new Map();

app.post('/api/polish', (req, res) => {
  const jobId = hashId(`polish:${Date.now()}:${Math.random()}`);
  const job = { status: 'running', progress: 0, message: 'เริ่มงาน...', result: null, error: null };
  polishJobs.set(jobId, job);
  runPolish(
    req.body || {},
    {
      probeMedia,
      cacheDir: CACHE_DIR,
      nasAssetsDir: NAS_ASSETS_DIR,
      speech: transcripts,
    },
    (progress, message) => Object.assign(job, { progress, message })
  )
    .then((result) => Object.assign(job, { status: 'done', progress: 100, message: 'เสร็จแล้ว', result }))
    .catch((err) => Object.assign(job, { status: 'error', error: err.message || String(err) }));
  res.json({ jobId });
});

app.get('/api/polish/:jobId', (req, res) => {
  const job = polishJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'ไม่พบงาน' });
  res.json(job);
  if (job.status !== 'running') setTimeout(() => polishJobs.delete(req.params.jobId), 60000);
});

const colorJobs = new Map();

app.post('/api/color-match', (req, res) => {
  const jobId = hashId(`color:${Date.now()}:${Math.random()}`);
  const job = { status: 'running', progress: 0, message: 'เริ่มงาน...', result: null, error: null };
  colorJobs.set(jobId, job);
  matchColors(req.body || {}, (progress, message) => Object.assign(job, { progress, message }))
    .then((result) => Object.assign(job, { status: 'done', progress: 100, message: 'เสร็จแล้ว', result }))
    .catch((err) => Object.assign(job, { status: 'error', error: err.message || String(err) }));
  res.json({ jobId });
});

app.get('/api/color-match/:jobId', (req, res) => {
  const job = colorJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'ไม่พบงาน' });
  res.json(job);
  if (job.status !== 'running') setTimeout(() => colorJobs.delete(req.params.jobId), 60000);
});

// ไฟล์เสียงที่ลดเสียงรบกวนแล้ว สำหรับพรีวิว (แคชไว้ใน .cache/denoise · ทำครั้งแรกใช้เวลาสักครู่)
const DENOISE_DIR = path.join(CACHE_DIR, 'denoise');
fs.mkdirSync(DENOISE_DIR, { recursive: true });
const denoiseJobs = new Map();
app.get('/api/denoised-audio', async (req, res) => {
  try {
    const filePath = String(req.query.path || '');
    const level = Math.max(1, Math.min(3, Math.round(Number(req.query.level) || 2)));
    if (!filePath || !fs.existsSync(filePath)) return res.status(404).end();
    const stat = fs.statSync(filePath);
    const key = hashId(`${filePath}:${stat.mtimeMs}:${stat.size}:dn${level}`);
    const outPath = path.join(DENOISE_DIR, `${key}.m4a`);
    if (!fs.existsSync(outPath)) {
      if (!denoiseJobs.has(key)) {
        const tmp = `${outPath}.part.m4a`;
        const job = execFileAsync('ffmpeg', [
          '-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-vn',
          '-af', denoiseFilters(level).join(','), '-c:a', 'aac', '-b:a', '160k', tmp,
        ])
          .then(() => fs.renameSync(tmp, outPath))
          .finally(() => denoiseJobs.delete(key));
        denoiseJobs.set(key, job);
      }
      await denoiseJobs.get(key);
    }
    res.sendFile(outPath, { dotfiles: 'allow' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Freeze Frame — ดึงภาพนิ่ง 1 เฟรม (PNG เต็มความละเอียด) จากวิดีโอต้นฉบับ แล้วคืนเป็น asset ภาพ
app.post('/api/freeze-frame', async (req, res) => {
  try {
    const filePath = String(req.body?.path || '');
    const time = Math.max(0, Number(req.body?.time) || 0);
    if (!filePath || !fs.existsSync(filePath)) return res.status(400).json({ error: 'ไม่พบไฟล์วิดีโอต้นฉบับ' });
    const base = path.basename(filePath, path.extname(filePath)).replace(/[^\w.\-\u0E00-\u0E7F ]/g, '_');
    const outPath = path.join(UPLOAD_DIR, 'image', `Freeze_${base}_${time.toFixed(3).replace('.', '_')}s.png`);
    if (!fs.existsSync(outPath)) {
      const vf = req.body?.isHdr
        ? 'colorspace=all=bt709:ispace=bt2020nc:iprimaries=bt2020:itrc=bt2020-10:format=yuv420p,curves=preset=increase_contrast,eq=saturation=1.22:gamma=1.06'
        : 'null';
      await execFileAsync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', time.toFixed(4), '-i', filePath, '-frames:v', '1', '-vf', vf, '-update', '1', '-y', outPath]);
      if (!fs.existsSync(outPath)) return res.status(500).json({ error: 'ดึงภาพไม่สำเร็จ (ตำแหน่งอาจเลยท้ายไฟล์)' });
    }
    res.json({ asset: await probeMedia(outPath) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const silenceJobs = new Map();

app.post('/api/silence-detect', (req, res) => {
  const jobId = hashId(`silence:${Date.now()}:${Math.random()}`);
  const job = { status: 'running', progress: 0, message: 'เริ่มวิเคราะห์เสียง...', result: null, error: null };
  silenceJobs.set(jobId, job);
  const body = req.body || {};
  const items = (Array.isArray(body.items) ? body.items : []).map((it) => {
    const assetId = String(it.assetId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    return { ...it, proxyPath: assetId ? path.join(PROXY_DIR, `${assetId}.mp4`) : '' };
  });
  detectSilences({ items, noiseDb: body.noiseDb }, (progress, message) => Object.assign(job, { progress, message }))
    .then((result) => Object.assign(job, { status: 'done', progress: 100, message: 'เสร็จแล้ว', result }))
    .catch((err) => Object.assign(job, { status: 'error', error: err.message || String(err) }));
  res.json({ jobId });
});

app.get('/api/silence-detect/:jobId', (req, res) => {
  const job = silenceJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'ไม่พบงาน' });
  res.json(job);
  if (job.status !== 'running') setTimeout(() => silenceJobs.delete(req.params.jobId), 60000);
});

// รายชื่อฟอนต์ในเครื่อง (อ่านจาก macOS ผ่าน render-title --list-fonts) — แคชไว้ 60 วิ ฟอนต์ที่เพิ่งติดตั้งจะขึ้นเมื่อกดรีเฟรช
let fontListCache = { at: 0, fonts: null };
function installedFonts(refresh = false) {
  if (refresh || !fontListCache.fonts || Date.now() - fontListCache.at >= 60000) {
    const out = execFileSync(path.join(CACHE_DIR, 'render-title'), ['--list-fonts'], {
      timeout: 20000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const fonts = JSON.parse(out.toString('utf8')).sort((a, b) => a.family.localeCompare(b.family));
    fontListCache = { at: Date.now(), fonts };
  }
  return fontListCache.fonts;
}
app.get('/api/fonts', (req, res) => {
  try {
    const refresh = req.query.refresh === '1';
    if (refresh) titles.forget();
    res.json({ fonts: installedFonts(refresh) });
  } catch (err) {
    res.status(500).json({ error: `อ่านรายชื่อฟอนต์ไม่ได้: ${err.message}` });
  }
});

// คอมไพล์ render-title ใหม่อัตโนมัติเมื่อไฟล์ .swift ใหม่กว่าตัวโปรแกรม
(function ensureTitleRenderer() {
  try {
    const src = path.join(path.dirname(new URL(import.meta.url).pathname), 'render-title.swift');
    const bin = path.join(CACHE_DIR, 'render-title');
    if (!fs.existsSync(src)) return;
    if (fs.existsSync(bin) && fs.statSync(bin).mtimeMs >= fs.statSync(src).mtimeMs) return;
    const tmp = bin + '.new';
    execFileSync('swiftc', ['-O', src, '-o', tmp], { stdio: 'ignore', timeout: 180000 });
    fs.renameSync(tmp, bin);
    console.log('render-title rebuilt');
  } catch (err) {
    console.warn('render-title rebuild failed:', err.message);
  }
})();

// เปิดเฉพาะที่อยู่ภายในเครื่อง เครื่องอื่นในเครือข่ายจึงต่อเข้ามาไม่ได้ (localhost เป็นได้ทั้งสองแบบ)
for (const host of ['127.0.0.1', '::1']) {
  app.listen(PORT, host, (err) => {
    if (err) console.error(`[CutPro Engine] เปิดที่ ${host} พอร์ต ${PORT} ไม่ได้: ${err.message}`);
    else if (host === '127.0.0.1') console.log(`CutPro Studio v${APP_VERSION} Engine listening on http://localhost:${PORT}`);
  });
}
