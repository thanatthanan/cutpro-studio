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
import { parseProject, readProjectText, tracksUp, writeFileAtomic } from './projectFile.mjs';
import { createAutosaveStore } from './autosave.mjs';
import { createLastFolders, firstExisting, matchingExportDir } from './lastFolders.mjs';
import { PHONE_BACKUP_DIR, relinkAssets, uploadName } from './relink.mjs';
import { createTranscripts } from './transcripts.mjs';
import { createShorts } from './shorts.mjs';
import { createShots } from './shots.mjs';
import { checkProject } from './projectCheck.mjs';
import { checkVideo } from './exportCheck.mjs';
import { measureTitles, titleStyle } from './titleStyle.mjs';
import { createMusic } from './music.mjs';
import { clipOf, isOldVersion, NO_FOLDER, OLD_VERSIONS, planNextVersion, saveNextVersion } from './versions.mjs';
import { createCopies } from './copies.mjs';
import { createDraft } from './draft.mjs';
import { inParallel } from './parallel.mjs';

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
    const measure = (styles, width, height) => measureTitles(path.join(CACHE_DIR, 'render-title'), styles, width, height);
    res.json(await checkProject(project ?? parseProject(readProjectText(file)), { file, uploadDir: UPLOAD_DIR, roots: MEDIA_ROOTS, fonts, measure, music, forExport }));
  } catch (err) {
    res.status(err.code === 'ENOENT' ? 404 : 400).json({ error: err instanceof SyntaxError ? `ไฟล์ไม่ใช่ JSON ที่ครบถ้วน: ${err.message}` : err.message });
  }
});

// ภาพของไทม์ไลน์ ณ เวลาต่าง ๆ วาดด้วยตัวเดียวกับ Export (คำสั่ง ./cutpro show) · อ่านอย่างเดียว
app.post('/api/project/frames', async (req, res) => {
  try {
    const { path: file, times = [], height: tall = 960 } = req.body || {};
    const { sequence, tracks, clips, assets } = parseProject(readProjectText(file));
    const { width: seqWidth, height: seqHeight, fps } = sequence;
    const [width, height] = [seqWidth, seqHeight].map((v) => 2 * Math.round((v * tall) / seqHeight / 2));
    const frames = await inParallel(times.slice(0, 80), 4, async (t) => {
      const rangeStart = Math.floor(Number(t) * fps + 1e-6) / fps;
      const { ffmpegArgs, tempFiles } = buildRangeExportArgs({
        tracks, clips, assets,
        settings: { width, height, seqWidth, seqHeight, fps },
        rangeStart, rangeEnd: rangeStart + 1 / fps, outputPath: 'pipe:1', jobId: crypto.randomUUID(), still: true,
      });
      try {
        const { stdout } = await execFileAsync('ffmpeg', ffmpegArgs, { encoding: 'buffer', maxBuffer: 1 << 26 });
        return { t: Number(t), jpeg: stdout.toString('base64') };
      } finally {
        for (const f of tempFiles) fs.rmSync(f, { force: true });
      }
    });
    res.json({ width, height, frames });
  } catch (err) {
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

// สื่อที่ย้ายที่หรือถูกล้างจากแคช: หาไฟล์เดิมแล้วส่ง path ใหม่กลับไป
app.post('/api/relink-assets', async (req, res) => {
  try {
    const { assets = [], projectPath = null } = req.body || {};
    res.json(await relinkAssets(assets, { projectFile: projectPath, uploadDir: UPLOAD_DIR, roots: MEDIA_ROOTS }));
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
            const proc = spawn('ffmpeg', args);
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
// Auto-Subtitles (Local whisper-cli if GGML model is present)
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

app.post('/api/subtitles/auto', async (req, res) => {
  try {
    const { filePath, language = 'th' } = req.body || {};
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(400).json({ ok: false, error: 'ไม่พบไฟล์สื่อที่เลือก' });
    }
    const modelPath = findWhisperModel();
    if (!modelPath) {
      return res.json({
        ok: false,
        needsModel: true,
        whisperDir: WHISPER_DIR,
        error:
          'ยังไม่พบไฟล์โมเดล Whisper (ggml-*.bin) ในเครื่อง — สามารถนำเข้าหรือวางไฟล์ .srt ได้ทันที หรือดาวน์โหลดโมเดล ggml-small.bin ใส่โฟลเดอร์ ~/.cache/whisper/ เพื่อใช้งาน Auto-Subtitle ภาษาไทยแบบออฟไลน์',
      });
    }
    const jobKey = hashId(`sub:${Date.now()}:${filePath}`);
    const wavPath = path.join(WHISPER_DIR, `${jobKey}.wav`);
    const outBase = path.join(WHISPER_DIR, `${jobKey}_out`);
    const srtPath = `${outBase}.srt`;

    await execFileAsync('ffmpeg', [
      '-y', '-i', filePath, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath,
    ]);
    const whisperBin = findWhisperBin();
    if (!whisperBin) {
      try { fs.unlinkSync(wavPath); } catch {}
      return res.json({
        ok: false,
        error:
          'ไม่พบโปรแกรม whisper-cli ในเครื่อง — เปิด Terminal แล้วรัน: brew install whisper-cpp จากนั้นปิด/เปิด CutPro Studio ใหม่',
      });
    }
    await execFileAsync(whisperBin, [
      '-m', modelPath,
      '-l', language,
      '-osrt',
      '-of', outBase,
      wavPath,
    ]);
    const srt = fs.existsSync(srtPath) ? fs.readFileSync(srtPath, 'utf8') : '';
    try { fs.unlinkSync(wavPath); } catch {}
    try { fs.unlinkSync(srtPath); } catch {}
    res.json({ ok: true, srt });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message || 'สร้างซับไตเติลไม่สำเร็จ' });
  }
});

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
const draft = createDraft({ importMedia, shots, shorts, music, transcripts, renderer: path.join(CACHE_DIR, 'render-title') });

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

// Helper: build FFmpeg piecewise linear keyframe expression (for volume or opacity)
function buildKeyframeExpr(keyframes, trimOffset, maxRatio = 2, timeVar = 't') {
  const sorted = [...keyframes]
    .map((k) => ({
      t: Math.max(0, Number(k.time) - trimOffset),
      v: Math.max(0, Math.min(maxRatio, (Number(k.value) || 0) / 100)),
    }))
    .sort((a, b) => a.t - b.t);
  if (sorted.length === 0) return null;
  const last = sorted.length - 1;
  // ช่วงที่ i = ก่อนจุดที่ i · แบ่งครึ่งไปเรื่อย ๆ เพราะ FFmpeg ซ้อน if ได้ไม่ถึง 100 ชั้น (เพลงที่เบาลงตอนพูดหลายสิบครั้งมีเป็นร้อยจุด)
  const between = (i) => {
    if (i === 0 || i > last) return sorted[Math.min(i, last)].v.toFixed(3);
    const [a, b] = [sorted[i - 1], sorted[i]];
    return `${a.v.toFixed(3)}+(${(b.v - a.v).toFixed(4)})*(${timeVar}-${a.t.toFixed(3)})/${Math.max(0.001, b.t - a.t).toFixed(3)}`;
  };
  const pick = (from, to) => {
    if (from === to) return between(from);
    const half = (from + to) >> 1;
    return `if(lt(${timeVar},${sorted[half].t.toFixed(3)}),${pick(from, half)},${pick(half + 1, to)})`;
  };
  return pick(0, last + 1);
}

function buildVolumeKeyframeExpr(keyframes, trimOffset) {
  return buildKeyframeExpr(keyframes, trimOffset, 2, 't');
}

// Helper: append FFmpeg video transition filters (dissolve / fade-black / fade-white) before PTS shift
function appendVideoTransitionFilters(vChain, clip, clipVisibleDur, trimOffset = 0) {
  // คำนวณตามตำแหน่งจริงของคลิป (รองรับ export บางช่วง / แบ่ง chunk ที่ตัดกลางคลิป)
  const untilEnd = Math.max(0, Number(clip.duration) - trimOffset); // วินาทีจากจุดเริ่มที่มองเห็น ถึงปลายคลิปจริง
  const tIn = clip.transitionIn;
  if (tIn && tIn.type && tIn.type !== 'none' && tIn.duration > 0.01 && trimOffset < Number(tIn.duration) - 0.01) {
    const dNum = Math.min(Number(tIn.duration) - trimOffset, clipVisibleDur);
    const d = dNum.toFixed(3);
    if (tIn.type === 'dissolve') {
      vChain.push(`fade=t=in:st=0:d=${d}:alpha=1`);
    } else if (tIn.type === 'fade-black') {
      vChain.push(`fade=t=in:st=0:d=${d}:c=black`);
    } else if (tIn.type === 'fade-white') {
      vChain.push(`fade=t=in:st=0:d=${d}:c=white`);
    }
  }
  const tOut = clip.transitionOut;
  if (tOut && tOut.type && tOut.type !== 'none' && tOut.duration > 0.01) {
    const dFull = Math.min(Number(tOut.duration), Number(clip.duration));
    const stNum = untilEnd - dFull; // อาจติดลบถ้าเริ่มก่อนช่วงที่มองเห็น
    if (stNum < clipVisibleDur - 0.01) {
      const st = Math.max(0, stNum).toFixed(3);
      const d = (untilEnd - Math.max(0, stNum)).toFixed(3);
      if (tOut.type === 'dissolve') {
        vChain.push(`fade=t=out:st=${st}:d=${d}:alpha=1`);
      } else if (tOut.type === 'fade-black') {
        vChain.push(`fade=t=out:st=${st}:d=${d}:c=black`);
      } else if (tOut.type === 'fade-white') {
        vChain.push(`fade=t=out:st=${st}:d=${d}:c=white`);
      }
    }
  }
}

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

function buildRangeExportArgs({
  tracks,
  clips,
  assets,
  settings,
  rangeStart,
  rangeEnd,
  outputPath,
  jobId,
  still = false, // ภาพนิ่งภาพเดียวที่ rangeStart (JPEG) ไม่มีเสียง
}) {
  const width = Number(settings.width) || 1920;
  const height = Number(settings.height) || 1080;
  const seqWidth = Number(settings.seqWidth) || width;
  const seqHeight = Number(settings.seqHeight) || height;
  const fps = Number(settings.fps) || 30;
  const codec = settings.codec || 'h264_videotoolbox';
  const bitrate = settings.bitrate || '20M';
  const totalDuration = Math.max(0.1, rangeEnd - rangeStart);
  // จำนวนเฟรมที่พื้นดำ (color=…:d=) สร้างจริง — คลิปที่จบท้ายช่วงต้องคลุมให้ถึงเฟรมสุดท้าย
  const totalFrames = Math.ceil((Number(totalDuration.toFixed(4)) - 5e-7) * fps);

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const anyAudioSolo = tracks.some((t) => t.type === 'audio' && t.solo);

  const videoTracks = tracks
    .filter((t) => t.type === 'video' && !t.muted)
    .sort((a, b) => a.order - b.order);

  const activeVisualClips = [];
  for (const tr of videoTracks) {
    const trClips = clips
      .filter((c) => c.trackId === tr.id && c.enabled !== false)
      .filter((c) => c.startTime + c.duration > rangeStart && c.startTime < rangeEnd)
      .sort((a, b) => a.startTime - b.startTime);
    activeVisualClips.push(...trClips);
  }

  const activeAudioClips = [];
  for (const c of clips) {
    if (c.enabled === false) continue;
    if (c.startTime + c.duration <= rangeStart || c.startTime >= rangeEnd) continue;
    const tr = trackMap.get(c.trackId);
    if (!tr || tr.muted) continue;
    if (tr.type === 'audio' && anyAudioSolo && !tr.solo) continue;
    if (c.type === 'text') continue;
    if (c.effects?.muted) continue;
    const asset = assets[c.assetId];
    if (!asset || !asset.hasAudio) continue;
    if (tr.type === 'video' && anyAudioSolo) continue;
    activeAudioClips.push(c);
  }

  const inputArgs = [];
  const filterParts = [];
  const tempFiles = [];

  filterParts.push(`color=c=black:s=${width}x${height}:r=${fps}:d=${totalDuration.toFixed(4)}[base0]`);
  let currentVideoLabel = 'base0';
  let overlayIdx = 0;
  let inputIndex = 0;

    // 1. Visual clips (video, image, text)
    for (const c of activeVisualClips) {
      const clipRelStart = Math.max(0, c.startTime - rangeStart);
      const clipRelEnd = Math.min(totalDuration, c.startTime + c.duration - rangeStart);
      const clipVisibleDur = clipRelEnd - clipRelStart;
      if (clipVisibleDur <= 0.01) continue;

      const trimOffset = Math.max(0, rangeStart - c.startTime);
      const ef = c.effects || {};
      const speed = Math.max(0.25, Math.min(4.0, ef.speed || 1));
      const scalePct = Math.max(10, Math.min(400, ef.scale ?? 100)) / 100;
      const posX = Number(ef.posX || 0);
      const posY = Number(ef.posY || 0);
      const rotation = Number(ef.rotation || 0);
      const opacity = Math.max(0, Math.min(100, ef.opacity ?? 100)) / 100;

      if (c.type === 'text') {
        const styleFilePath = path.join(TEMP_TEXT_DIR, `${jobId}_${overlayIdx}.json`);
        const pngFilePath = path.join(TEMP_TEXT_DIR, `${jobId}_${overlayIdx}.png`);
        tempFiles.push(styleFilePath, pngFilePath);
        fs.writeFileSync(styleFilePath, JSON.stringify(titleStyle(c, { width, height, seqWidth, seqHeight })), 'utf8');

        const rendererBin = path.join(CACHE_DIR, 'render-title');
        execFileSync(rendererBin, [pngFilePath, String(width), String(height), styleFilePath]);

        const idx = inputIndex++;
        inputArgs.push('-loop', '1', '-t', clipVisibleDur.toFixed(4), '-i', pngFilePath);

        const txtLabel = `tc${overlayIdx}`;
        const nextLabel = `vcomp${++overlayIdx}`;
        const txtChain = ['format=rgba'];
        appendVideoTransitionFilters(txtChain, c, clipVisibleDur, Math.max(0, rangeStart - c.startTime));
        txtChain.push(`setpts=PTS-STARTPTS+${clipRelStart.toFixed(4)}/TB`);
        filterParts.push(`[${idx}:v]${txtChain.join(',')}[${txtLabel}]`);
        filterParts.push(
          `[${currentVideoLabel}][${txtLabel}]overlay=0:0:eof_action=pass:enable='between(t,${clipRelStart.toFixed(4)},${clipRelEnd.toFixed(4)})'[${nextLabel}]`
        );
        currentVideoLabel = nextLabel;
        continue;
      }

      const asset = assets[c.assetId];
      if (!asset || !fs.existsSync(asset.path)) continue;

      // วางขอบคลิปเป็นเลขเฟรมเต็ม — เวลาที่ปัดเหลือ 4 ตำแหน่งทำให้เฟรมแรก/เฟรมสุดท้ายหลุดเป็นสีดำตรงจุดตัด
      // เผื่อขอบด้านละ 5 ms: ช่องว่างไม่เกิน 10 ms ที่ Timeline ไม่ถือเป็นช่องว่าง (GAP_EPSILON) จะปิดสนิท
      const snap = Math.min(0.005 * fps, 0.3);
      const startFrame = Math.max(0, Math.round(clipRelStart * fps - snap));
      const endFrame = clipRelEnd > totalDuration - 0.9 / fps ? totalFrames : Math.round(clipRelEnd * fps + snap);
      const frameCount = endFrame - startFrame;
      if (frameCount <= 0) continue;

      const idx = inputIndex++;
      if (asset.mediaType === 'image') {
        inputArgs.push('-loop', '1', '-t', clipVisibleDur.toFixed(4), '-i', asset.path);
      } else {
        const srcSeek = (c.sourceStart || 0) + trimOffset * speed;
        const srcDur = clipVisibleDur * speed;
        if (asset.path.toLowerCase().endsWith('.webm')) {
          inputArgs.push('-c:v', 'libvpx-vp9');
        }
        inputArgs.push('-ss', srcSeek.toFixed(4), '-t', srcDur.toFixed(4), '-i', asset.path);
      }

      const vChain = [];
      if (asset.mediaType !== 'image' && Math.abs(speed - 1) > 0.001) {
        vChain.push(`setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`);
      } else {
        vChain.push(`setpts=PTS-STARTPTS`);
      }
      // ให้ได้เฟรมพอดีช่องของคลิป: ต้นทางหมดก่อนให้ค้างภาพสุดท้าย เกินมาให้ตัดทิ้ง
      vChain.push(`fps=${fps}`, `tpad=stop_mode=clone:stop=${frameCount}`, `trim=end_frame=${frameCount}`);

      // Fit within sequence frame preserving aspect ratio (even dimensions for yuv420p/colorspace)
      const targetW = Math.max(2, Math.round((width * scalePct) / 2) * 2);
      const targetH = Math.max(2, Math.round((height * scalePct) / 2) * 2);
      vChain.push(`scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease:force_divisible_by=2`);

      // Auto HDR (10-bit BT.2020) -> vibrant Rec.709 SDR conversion
      let clipIsHdr = asset.isHdr;
      if (clipIsHdr === undefined && asset.mediaType === 'video') {
        try {
          const out = execFileSync('ffprobe', [
            '-v', 'error', '-select_streams', 'v:0',
            '-show_entries', 'stream=pix_fmt,color_space,color_primaries',
            '-of', 'default=noprint_wrappers=1', asset.path,
          ]).toString();
          clipIsHdr = out.includes('bt2020');
        } catch {
          clipIsHdr = false;
        }
      }
      if (clipIsHdr) {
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
      const blurSigma = Number(ef.blur || 0) * (height / seqHeight) * scalePct;
      if (blurSigma > 0.05) vChain.push(`gblur=sigma=${blurSigma.toFixed(2)}`);

      vChain.push('format=rgba');

      // Crop: ทำขอบให้โปร่งใสแทนการตัดขนาดจริง ตำแหน่ง/การหมุนจึงตรงกับพรีวิว (CSS clip-path)
      vChain.push(...cropDrawboxFilters(ef));
      if (Math.abs(rotation) > 0.1) {
        const rad = (rotation * Math.PI) / 180;
        vChain.push(`rotate=${rad.toFixed(5)}:c=none:ow=rotw(${rad.toFixed(5)}):oh=roth(${rad.toFixed(5)})`);
      }
      const opKeyframes = c.keyframes?.opacity;
      if (Array.isArray(opKeyframes) && opKeyframes.length > 0) {
        const trimOffset = Math.max(0, rangeStart - c.startTime);
        const opExpr = buildKeyframeExpr(opKeyframes, trimOffset, 1, 'T');
        if (opExpr) {
          vChain.push(`geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${opExpr})'`);
        }
      } else if (opacity < 0.999) {
        vChain.push(`colorchannelmixer=aa=${opacity.toFixed(3)}`);
      }
      appendVideoTransitionFilters(vChain, c, clipVisibleDur, trimOffset);

      // Shift clip PTS to its timeline start time!
      // round(): setpts ตัดเศษทิ้ง 7.033333/TB จึงเคยได้เฟรม 210 แทน 211
      vChain.push(`setpts=round(PTS+${(startFrame / fps).toFixed(6)}/TB)`);

      const clipLabel = `vc${overlayIdx}`;
      const nextLabel = `vcomp${++overlayIdx}`;
      filterParts.push(`[${idx}:v]${vChain.join(',')}[${clipLabel}]`);

      let ox = `(W-w)/2+(${Math.round(posX * (width / seqWidth))})`;
      const tInSlide = c.transitionIn;
      if (tInSlide && (tInSlide.type === 'slide-left' || tInSlide.type === 'slide-right') && tInSlide.duration > 0.01) {
        const d = Math.min(Number(tInSlide.duration), clipVisibleDur).toFixed(3);
        const sign = tInSlide.type === 'slide-left' ? '+' : '-';
        ox = `${ox}${sign}if(lt(t-${clipRelStart.toFixed(3)},${d}),W*(1-(t-${clipRelStart.toFixed(3)})/${d}),0)`;
      }
      const oy = `(H-h)/2+(${Math.round(posY * (height / seqHeight))})`;
      // ถอยขอบทั้งสองด้านครึ่งเฟรม: รวมเฟรมแรก ไม่รวมเฟรมแรกของคลิปถัดไป
      const showFrom = ((startFrame - 0.5) / fps).toFixed(4);
      const showTo = ((endFrame - 0.5) / fps).toFixed(4);
      filterParts.push(
        `[${currentVideoLabel}][${clipLabel}]overlay=x='${ox}':y='${oy}':eof_action=pass:enable='between(t,${showFrom},${showTo})'[${nextLabel}]`
      );
      currentVideoLabel = nextLabel;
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

      const clipRelStart = Math.max(0, c.startTime - rangeStart);
      const clipRelEnd = Math.min(totalDuration, c.startTime + c.duration - rangeStart);
      const clipVisibleDur = clipRelEnd - clipRelStart;
      if (clipVisibleDur <= 0.01) continue;

      const trimOffset = Math.max(0, rangeStart - c.startTime);
      const ef = c.effects || {};
      const speed = Math.max(0.25, Math.min(4.0, ef.speed || 1));
      const volume = Math.max(0, Math.min(200, ef.volume ?? 100)) / 100;
      const fadeIn = Math.max(0, Number(ef.fadeIn || 0));
      const fadeOut = Math.max(0, Number(ef.fadeOut || 0));

      const srcSeek = (c.sourceStart || 0) + trimOffset * speed;
      const srcDur = clipVisibleDur * speed;
      const idx = inputIndex++;
      inputArgs.push('-ss', srcSeek.toFixed(4), '-t', srcDur.toFixed(4), '-i', asset.path);

      const aChain = [
        'asetpts=PTS-STARTPTS',
        'aresample=48000',
        'aformat=sample_fmts=fltp:channel_layouts=stereo',
        ...denoiseFilters(ef.denoise),
        ...buildAtempoChain(speed),
      ];
      const volKeyframes = c.keyframes?.volume;
      if (Array.isArray(volKeyframes) && volKeyframes.length > 0) {
        const volExpr = buildVolumeKeyframeExpr(volKeyframes, trimOffset);
        if (volExpr) {
          aChain.push(`volume='${volExpr}':eval=frame`);
        }
      } else if (Math.abs(volume - 1) > 0.005) {
        aChain.push(`volume=${volume.toFixed(3)}`);
      }
      {
        // เฟดเสียงตามตำแหน่งจริงของคลิป (ไม่เฟดซ้ำตรงรอยต่อ chunk)
        const untilEnd = Math.max(0, c.duration - trimOffset);
        if (fadeIn > 0.01 && trimOffset < fadeIn - 0.01) {
          aChain.push(`afade=t=in:st=0:d=${Math.min(fadeIn - trimOffset, clipVisibleDur).toFixed(3)}`);
        }
        if (fadeOut > 0.01) {
          const fo = Math.min(fadeOut, c.duration);
          const stNum = untilEnd - fo;
          if (stNum < clipVisibleDur - 0.01) {
            const st = Math.max(0, stNum);
            aChain.push(`afade=t=out:st=${st.toFixed(3)}:d=${(untilEnd - st).toFixed(3)}`);
          }
        }
        if (fadeIn <= 0.01 && trimOffset === 0 && c.sourceStart > 0.01 && !clips.some((x) => continues(x, c))) {
          aChain.push(`afade=t=in:st=0:d=${DECLICK}`);
        }
        const endsHere = untilEnd <= clipVisibleDur + 0.001 && sourceEnd(c) < (asset.duration || Infinity) - 0.01;
        if (fadeOut <= 0.01 && endsHere && !clips.some((x) => continues(c, x))) {
          aChain.push(`afade=t=out:st=${Math.max(0, untilEnd - DECLICK).toFixed(4)}:d=${DECLICK}`);
        }
      }
      const delayMs = Math.round(clipRelStart * 1000);
      if (delayMs > 0) {
        aChain.push(`adelay=${delayMs}|${delayMs}`);
      }
      aChain.push(`apad=whole_dur=${totalDuration.toFixed(4)}`);

      const aLabel = `ac${i}`;
      filterParts.push(`[${idx}:a]${aChain.join(',')}[${aLabel}]`);
      audioLabels.push(`[${aLabel}]`);
    }

    let mapAudioArgs = [];
    if (audioLabels.length > 0) {
      filterParts.push(
        `anullsrc=r=48000:cl=stereo,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${totalDuration.toFixed(4)},asetpts=PTS-STARTPTS[abase]`,
        `[abase]${audioLabels.join('')}amix=inputs=${audioLabels.length + 1}:duration=first:normalize=0:dropout_transition=0,atrim=0:${totalDuration.toFixed(4)},asetpts=PTS-STARTPTS[aout]`
      );
      mapAudioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'];
    } else {
      // Silent audio track for broad player compatibility
      filterParts.push(`anullsrc=r=48000:cl=stereo,atrim=0:${totalDuration.toFixed(4)}[aout]`);
      mapAudioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k'];
    }

    // ติดป้ายสี Rec.709 ที่เฟรมด้วย — ffmpeg รุ่นใหม่ใช้ค่าจากเฟรม (unknown) แทน -color_trc ทำให้ QuickTime แสดงโทนเพี้ยน
    filterParts.push(
      `[${currentVideoLabel}]setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709[vtagged]`
    );
    currentVideoLabel = 'vtagged';
    const colorTagArgs = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
    const vCodecArgs =
      codec === 'h264_videotoolbox'
        ? ['-c:v', 'h264_videotoolbox', '-b:v', bitrate, '-pix_fmt', 'yuv420p', ...colorTagArgs]
        : codec === 'hevc_videotoolbox'
        ? ['-c:v', 'hevc_videotoolbox', '-b:v', bitrate, '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', ...colorTagArgs]
        : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', ...colorTagArgs];

  return {
    ffmpegArgs: [
      '-y',
      ...inputArgs,
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      `[${currentVideoLabel}]`,
      ...vCodecArgs,
      ...mapAudioArgs,
      '-movflags',
      '+faststart',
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

function runFfmpegJob(ffmpegArgs, totalDuration, onProgress) {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', ffmpegArgs);
    let stderrLog = '';
    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      for (const line of text.split('\n')) {
        if (line.startsWith('out_time_us=')) {
          const us = parseInt(line.split('=')[1], 10);
          if (!Number.isNaN(us) && totalDuration > 0 && onProgress) {
            onProgress(us / 1_000_000);
          }
        }
      }
    });
    proc.stderr.on('data', (chunk) => {
      stderrLog += chunk.toString();
      if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-8000);
    });
    proc.on('close', (code) => {
      resolve({ code, stderrLog });
    });
    return proc;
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

// หลังเรนเดอร์เสร็จ: ถ้าเปิด "ปรับความดังมาตรฐาน" ให้วัดและปรับเสียงทั้งไฟล์ แล้วเปลี่ยนเป็นชื่อจริงก่อนบอกว่าเสร็จ
async function finishExport(job, settings) {
  let error = null;
  if (settings.loudnorm) {
    job.phase = 'loudness';
    job.progress = 99;
    try {
      job.loudness = await normalizeLoudness(job.workPath, settings.loudnormI, (p) => {
        job.proc = p;
      });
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

    // Count active clips in range to decide single-pass vs chunked export (avoids macOS FD/decoder limits)
    const activeInRange = clips.filter(
      (c) => c.enabled !== false && c.startTime + c.duration > rangeStart && c.startTime < rangeEnd
    );

    const job = {
      id: jobId,
      status: 'running',
      progress: 0,
      outputPath,
      workPath,
      overwrite,
      project: { tracks, clips, assets },
      range: [rangeStart, rangeStart + totalDuration],
      totalDuration,
      startedAt: Date.now(),
      error: null,
      proc: null,
    };
    exportJobs.set(jobId, job);

    // If <= 50 clips in range, run fast single-pass export
    if (activeInRange.length <= 50) {
      const { ffmpegArgs, tempFiles } = buildRangeExportArgs({
        tracks,
        clips,
        assets,
        settings,
        rangeStart,
        rangeEnd,
        outputPath: workPath,
        jobId,
      });

      const proc = spawn('ffmpeg', ffmpegArgs);
      job.proc = proc;
      let stderrLog = '';

      proc.stdout.on('data', (chunk) => {
        const text = chunk.toString();
        for (const line of text.split('\n')) {
          if (line.startsWith('out_time_us=')) {
            const us = parseInt(line.split('=')[1], 10);
            if (!Number.isNaN(us) && totalDuration > 0) {
              const sec = us / 1_000_000;
              job.progress = Math.min(99, Math.max(0, Math.round((sec / totalDuration) * 100)));
            }
          }
        }
      });

      proc.stderr.on('data', (chunk) => {
        stderrLog += chunk.toString();
        if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-8000);
      });

      proc.on('close', async (code) => {
        for (const tf of tempFiles) {
          try { fs.unlinkSync(tf); } catch {}
        }
        if (code === 0 && job.status !== 'cancelled') {
          await finishExport(job, settings);
        } else if (job.status !== 'cancelled') {
          job.status = 'error';
          job.error = stderrLog.slice(-600) || `FFmpeg exited with code ${code}`;
        }
        if (code !== 0 || job.status === 'cancelled') {
          try { fs.unlinkSync(workPath); } catch {}
        }
      });

      return res.json({ jobId, outputPath });
    }

    // Chunked export for large timelines (> 50 clips)
    // Split along V1 clip boundaries in groups of ~20 clips
    const v1 = tracksUp(tracks, 'video')[0]?.id;
    const v1Clips = activeInRange
      .filter((c) => c.trackId === v1)
      .sort((a, b) => a.startTime - b.startTime);

    const chunkBounds = [];
    let curStart = rangeStart;
    const CHUNK_CLIP_LIMIT = 20;
    if (v1Clips.length > CHUNK_CLIP_LIMIT) {
      for (let i = CHUNK_CLIP_LIMIT - 1; i < v1Clips.length - 1; i += CHUNK_CLIP_LIMIT) {
        const boundary = Math.min(rangeEnd, v1Clips[i].startTime + v1Clips[i].duration);
        if (boundary > curStart + 0.1 && boundary < rangeEnd - 0.1) {
          chunkBounds.push([curStart, boundary]);
          curStart = boundary;
        }
      }
    }
    chunkBounds.push([curStart, rangeEnd]);

    const chunkDir = path.join(CACHE_DIR, 'exports_tmp');
    fs.mkdirSync(chunkDir, { recursive: true });
    const chunkFiles = [];
    const allTempFiles = [];

    (async () => {
      try {
        let completedDur = 0;
        for (let i = 0; i < chunkBounds.length; i++) {
          if (job.status === 'cancelled') return;
          const [cStart, cEnd] = chunkBounds[i];
          const chunkPath = path.join(chunkDir, `${jobId}_chunk_${i}.mp4`);
          chunkFiles.push(chunkPath);

          const { ffmpegArgs, tempFiles, totalDuration: chunkDur } = buildRangeExportArgs({
            tracks,
            clips,
            assets,
            settings: { ...settings, _chunked: true },
            rangeStart: cStart,
            rangeEnd: cEnd,
            outputPath: chunkPath,
            jobId: `${jobId}_c${i}`,
          });
          allTempFiles.push(...tempFiles);

          const resChunk = await new Promise((resolve) => {
            const proc = spawn('ffmpeg', ffmpegArgs);
            job.proc = proc;
            let stderrLog = '';
            proc.stdout.on('data', (chunk) => {
              const text = chunk.toString();
              for (const line of text.split('\n')) {
                if (line.startsWith('out_time_us=')) {
                  const us = parseInt(line.split('=')[1], 10);
                  if (!Number.isNaN(us) && totalDuration > 0) {
                    const sec = us / 1_000_000;
                    job.progress = Math.min(95, Math.max(0, Math.round(((completedDur + sec) / totalDuration) * 95)));
                  }
                }
              }
            });
            proc.stderr.on('data', (chunk) => {
              stderrLog += chunk.toString();
              if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-8000);
            });
            proc.on('close', (code) => resolve({ code, stderrLog }));
          });

          if (job.status === 'cancelled') return;
          if (resChunk.code !== 0) {
            job.status = 'error';
            job.error = resChunk.stderrLog.slice(-600) || `Chunk ${i + 1} failed with code ${resChunk.code}`;
            return;
          }
          completedDur += chunkDur;
        }

        // Lossless concat of all chunks
        const concatListPath = path.join(chunkDir, `${jobId}_concat.txt`);
        allTempFiles.push(concatListPath);
        fs.writeFileSync(
          concatListPath,
          chunkFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'),
          'utf8'
        );

        const concatRes = await new Promise((resolve) => {
          const proc = spawn('ffmpeg', [
            '-y',
            '-f', 'concat',
            '-safe', '0',
            '-i', concatListPath,
            '-c', 'copy',
            '-movflags', '+faststart',
            workPath,
          ]);
          job.proc = proc;
          let stderrLog = '';
          proc.stderr.on('data', (chunk) => {
            stderrLog += chunk.toString();
            if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-8000);
          });
          proc.on('close', (code) => resolve({ code, stderrLog }));
        });

        if (concatRes.code !== 0) allTempFiles.push(workPath);
        if (job.status === 'cancelled') return;
        if (concatRes.code === 0) {
          await finishExport(job, settings);
        } else {
          job.status = 'error';
          job.error = concatRes.stderrLog.slice(-600) || `Concat exited with code ${concatRes.code}`;
        }
      } finally {
        if (job.status === 'cancelled') allTempFiles.push(workPath);
        for (const f of [...chunkFiles, ...allTempFiles]) {
          try { fs.unlinkSync(f); } catch {}
        }
      }
    })();

    res.json({ jobId, outputPath });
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
    loudness: job.loudness || null,
    check: job.check || null,
    elapsedSec: Math.round((Date.now() - job.startedAt) / 1000),
  });
});

app.post('/api/export/:jobId/cancel', (req, res) => {
  const job = exportJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  job.status = 'cancelled';
  if (job.proc) {
    try { job.proc.kill('SIGTERM'); } catch {}
  }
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
      whisperBin: findWhisperBin(),
      whisperModel: findWhisperModel(),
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
      whisperBin: findWhisperBin(),
      whisperModel: findWhisperModel(),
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
    res.json({ fonts: installedFonts(req.query.refresh === '1') });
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
