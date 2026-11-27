import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const app = express();
const PORT = 3001;

const ROOT_DIR = process.cwd();
const CACHE_DIR = path.join(ROOT_DIR, '.cache');
const THUMB_DIR = path.join(CACHE_DIR, 'thumbs');
const UPLOAD_DIR = path.join(CACHE_DIR, 'uploads');
const TEMP_TEXT_DIR = path.join(CACHE_DIR, 'text');
const DEFAULT_EXPORT_DIR = path.join(os.homedir(), 'Movies', 'CutPro_Exports');
const DEFAULT_PROJECTS_DIR = path.join(os.homedir(), 'Movies', 'CutPro_Projects');
const NAS_ASSETS_DIR = '/Volumes/Media_Library/03_Assets';
const NAS_PROJECTS_DIR = '/Volumes/Media_Library/02_Projects';
const NAS_EXPORTS_DIR = '/Volumes/Media_Library/04_Exports';

for (const d of [CACHE_DIR, THUMB_DIR, UPLOAD_DIR, TEMP_TEXT_DIR, DEFAULT_EXPORT_DIR, DEFAULT_PROJECTS_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

app.use(cors());
app.use(express.json({ limit: '50mb' }));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^\w.\-\u0E00-\u0E7F]/g, '_');
      cb(null, `${Date.now()}_${safe}`);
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

// Health check
app.get('/api/health', (_req, res) => {
  const nasExportsOk = fs.existsSync(NAS_EXPORTS_DIR);
  const nasAssetsOk = fs.existsSync(NAS_ASSETS_DIR);
  res.json({
    ok: true,
    defaultExportDir: nasExportsOk ? NAS_EXPORTS_DIR : DEFAULT_EXPORT_DIR,
    nasAssetsAvailable: nasAssetsOk,
    nasAssetsDir: NAS_ASSETS_DIR,
    platform: process.platform,
    fontPath: getThaiFontPath(),
  });
});

// Fast native macOS file picker returning paths only (so frontend can show 0-100% per-file import progress!)
app.post('/api/pick-file-paths', async (_req, res) => {
  try {
    const script = `
      set chosenFiles to choose file with prompt "เลือกไฟล์วิดีโอ เสียง หรือรูปภาพเพื่อนำเข้า CutPro Studio" of type {"public.movie", "public.audio", "public.image", "mp4", "mov", "mp3", "wav", "m4a", "jpg", "jpeg", "png"} with multiple selections allowed
      set outPaths to ""
      repeat with f in chosenFiles
        set outPaths to outPaths & POSIX path of f & linefeed
      end repeat
      return outPaths
    `;
    const { stdout } = await execFileAsync('osascript', ['-e', script]);
    const paths = stdout.split('\n').map((s) => s.trim()).filter((p) => p && fs.existsSync(p));
    res.json({ paths });
  } catch (err) {
    if (String(err.stderr || err.message).includes('-128')) {
      return res.json({ paths: [], cancelled: true });
    }
    res.status(500).json({ error: err.message });
  }
});

// Save / Save As project directly to disk (in-place overwrite for Save, native macOS dialog for Save As!)
app.post('/api/project/save', async (req, res) => {
  try {
    const { data, filePath, saveAs = false, defaultName = 'Sequence_01.cutpro.json' } = req.body || {};
    if (!data) return res.status(400).json({ error: 'Missing project data' });

    let targetPath = !saveAs && filePath ? filePath : null;
    if (!targetPath) {
      const defDir = fs.existsSync(NAS_PROJECTS_DIR) ? NAS_PROJECTS_DIR : DEFAULT_PROJECTS_DIR;
      const safeName = defaultName.endsWith('.cutpro.json') ? defaultName : `${defaultName}.cutpro.json`;
      const script = `POSIX path of (choose file name with prompt "บันทึกไฟล์โปรเจกต์ CutPro Studio" default name "${safeName.replace(/"/g, '')}" default location POSIX file "${defDir}")`;
      const { stdout } = await execFileAsync('osascript', ['-e', script]);
      targetPath = stdout.trim();
      if (!targetPath.endsWith('.json')) targetPath += '.cutpro.json';
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, JSON.stringify(data, null, 2), 'utf8');
    res.json({ ok: true, filePath: targetPath });
  } catch (err) {
    if (String(err.stderr || err.message).includes('-128')) {
      return res.json({ ok: false, cancelled: true });
    }
    res.status(500).json({ error: err.message });
  }
});

// Open project via native macOS file picker (remembers exact filePath for in-place Save!)
app.post('/api/project/open', async (_req, res) => {
  try {
    const defDir = fs.existsSync(NAS_PROJECTS_DIR) ? NAS_PROJECTS_DIR : DEFAULT_PROJECTS_DIR;
    const script = `POSIX path of (choose file with prompt "เปิดไฟล์โปรเจกต์ CutPro Studio (.cutpro.json)" of type {"public.json", "json"} default location POSIX file "${defDir}")`;
    const { stdout } = await execFileAsync('osascript', ['-e', script]);
    const filePath = stdout.trim();
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' });
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const data = JSON.parse(raw);
    res.json({ ok: true, filePath, data });
  } catch (err) {
    if (String(err.stderr || err.message).includes('-128')) {
      return res.json({ ok: false, cancelled: true });
    }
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
app.post('/api/pick-files', async (_req, res) => {
  try {
    const script = `
      set chosenFiles to choose file with prompt "เลือกไฟล์วิดีโอ เสียง หรือรูปภาพเพื่อนำเข้า CutPro Studio" of type {"public.movie", "public.audio", "public.image", "mp4", "mov", "mp3", "wav", "m4a", "jpg", "jpeg", "png"} with multiple selections allowed
      set outPaths to ""
      repeat with f in chosenFiles
        set outPaths to outPaths & POSIX path of f & linefeed
      end repeat
      return outPaths
    `;
    const { stdout } = await execFileAsync('osascript', ['-e', script]);
    const paths = stdout.split('\n').map((s) => s.trim()).filter(Boolean);
    const assets = [];
    for (const p of paths) {
      if (fs.existsSync(p)) {
        assets.push(await probeMedia(p));
      }
    }
    res.json({ assets });
  } catch (err) {
    // User cancelled dialog (-128)
    if (String(err.stderr || err.message).includes('-128')) {
      return res.json({ assets: [], cancelled: true });
    }
    res.status(500).json({ error: err.message });
  }
});

// Native macOS folder picker for export destination
app.post('/api/pick-folder', async (_req, res) => {
  try {
    const script = `POSIX path of (choose folder with prompt "เลือกโฟลเดอร์สำหรับบันทึกวิดีโอที่ Export")`;
    const { stdout } = await execFileAsync('osascript', ['-e', script]);
    res.json({ path: stdout.trim() });
  } catch (err) {
    if (String(err.stderr || err.message).includes('-128')) {
      return res.json({ path: null, cancelled: true });
    }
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
    const { paths = [] } = req.body || {};
    const assets = [];
    for (const p of paths) {
      if (typeof p === 'string' && fs.existsSync(p) && fs.statSync(p).isFile()) {
        assets.push(await probeMedia(p));
      }
    }
    res.json({ assets });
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
      assets.push(await probeMedia(f.path));
    }
    res.json({ assets });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve thumbnails (allow dot-directory .cache)
app.get('/api/thumb/:name', (req, res) => {
  const safeName = path.basename(req.params.name);
  const full = path.join(THUMB_DIR, safeName);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full, { dotfiles: 'allow' });
});

// HTTP Range streaming for local/NAS media files
app.get('/api/media', (req, res) => {
  const filePath = req.query.path;
  if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Media file not found' });
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? Math.min(parseInt(parts[1], 10), fileSize - 1) : Math.min(start + 10 * 1024 * 1024, fileSize - 1);
    if (Number.isNaN(start) || start >= fileSize) {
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
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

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

app.post('/api/export', (req, res) => {
  try {
    const {
      tracks = [],
      clips = [],
      assets = {},
      settings = {},
    } = req.body || {};

    const width = Number(settings.width) || 1920;
    const height = Number(settings.height) || 1080;
    const fps = Number(settings.fps) || 30;
    const codec = settings.codec || 'h264_videotoolbox';
    const bitrate = settings.bitrate || '20M';
    const outDir = settings.outputDir || DEFAULT_EXPORT_DIR;
    const rawName = (settings.filename || `CutPro_Export_${Date.now()}`).replace(/\.mp4$/i, '');
    const outputPath = path.join(outDir, `${rawName}.mp4`);

    fs.mkdirSync(outDir, { recursive: true });

    const rangeStart = Number(settings.rangeStart) || 0;
    let rangeEnd = Number(settings.rangeEnd) || 0;
    if (rangeEnd <= rangeStart) {
      rangeEnd = clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    }
    const totalDuration = Math.max(0.1, rangeEnd - rangeStart);

    // Map track properties
    const trackMap = new Map(tracks.map((t) => [t.id, t]));
    const anyAudioSolo = tracks.some((t) => t.type === 'audio' && t.solo);

    // Filter active video/image/text clips (ordered bottom track -> top track)
    const videoTracks = tracks
      .filter((t) => t.type === 'video' && !t.muted)
      .sort((a, b) => a.order - b.order); // V1=0, V2=1, V3=2

    const activeVisualClips = [];
    for (const tr of videoTracks) {
      const trClips = clips
        .filter((c) => c.trackId === tr.id && c.enabled !== false)
        .filter((c) => c.startTime + c.duration > rangeStart && c.startTime < rangeEnd)
        .sort((a, b) => a.startTime - b.startTime);
      activeVisualClips.push(...trClips);
    }

    // Active audio sources (from audio tracks + video clips with audio)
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

    const jobId = hashId(`${Date.now()}:${Math.random()}`);
    const inputArgs = [];
    const filterParts = [];
    const tempFiles = [];

    // Base black canvas
    filterParts.push(`color=c=black:s=${width}x${height}:r=${fps}:d=${totalDuration.toFixed(4)}[base0]`);
    let currentVideoLabel = 'base0';
    let overlayIdx = 0;

    // Input index tracker
    let inputIndex = 0;
    const fontPath = getThaiFontPath();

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
      const brightness = ((ef.brightness ?? 100) - 100) / 200; // -0.5..0.5
      const contrast = (ef.contrast ?? 100) / 100; // 0..2
      const saturation = (ef.saturation ?? 100) / 100; // 0..2
      const hue = Number(ef.hue || 0);

      if (c.type === 'text') {
        const txt = c.textStyle || {};
        const textFilePath = path.join(TEMP_TEXT_DIR, `${jobId}_${overlayIdx}.txt`);
        const pngFilePath = path.join(TEMP_TEXT_DIR, `${jobId}_${overlayIdx}.png`);
        fs.writeFileSync(textFilePath, txt.content || 'Title', 'utf8');
        tempFiles.push(textFilePath, pngFilePath);

        const rendererBin = path.join(CACHE_DIR, 'render-title');
        const fontSize = Math.round((txt.fontSize || 64) * scalePct);
        execFileSync(rendererBin, [
          pngFilePath,
          String(width),
          String(height),
          String(fontSize),
          txt.color || '#ffffff',
          txt.bgEnabled ? '1' : '0',
          txt.bgColor || '#000000',
          String(Math.round(posX)),
          String(Math.round(posY)),
          opacity.toFixed(3),
          textFilePath,
        ]);

        const idx = inputIndex++;
        inputArgs.push('-loop', '1', '-t', clipVisibleDur.toFixed(4), '-i', pngFilePath);

        const txtLabel = `tc${overlayIdx}`;
        const nextLabel = `vcomp${++overlayIdx}`;
        filterParts.push(
          `[${idx}:v]format=rgba,setpts=PTS-STARTPTS+${clipRelStart.toFixed(4)}/TB[${txtLabel}]`
        );
        filterParts.push(
          `[${currentVideoLabel}][${txtLabel}]overlay=0:0:eof_action=pass:enable='between(t,${clipRelStart.toFixed(4)},${clipRelEnd.toFixed(4)})'[${nextLabel}]`
        );
        currentVideoLabel = nextLabel;
        continue;
      }

      const asset = assets[c.assetId];
      if (!asset || !fs.existsSync(asset.path)) continue;

      const idx = inputIndex++;
      if (asset.mediaType === 'image') {
        inputArgs.push('-loop', '1', '-t', clipVisibleDur.toFixed(4), '-i', asset.path);
      } else {
        const srcSeek = (c.sourceStart || 0) + trimOffset * speed;
        const srcDur = clipVisibleDur * speed;
        inputArgs.push('-ss', srcSeek.toFixed(4), '-t', srcDur.toFixed(4), '-i', asset.path);
      }

      const vChain = [];
      if (asset.mediaType !== 'image' && Math.abs(speed - 1) > 0.001) {
        vChain.push(`setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`);
      } else {
        vChain.push(`setpts=PTS-STARTPTS`);
      }
      vChain.push(`fps=${fps}`);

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

      // Color adjustments
      if (Math.abs(brightness) > 0.005 || Math.abs(contrast - 1) > 0.005 || Math.abs(saturation - 1) > 0.005) {
        vChain.push(`eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`);
      }
      if (Math.abs(hue) > 0.5) {
        vChain.push(`hue=h=${hue.toFixed(1)}`);
      }

      vChain.push('format=rgba');
      if (Math.abs(rotation) > 0.1) {
        const rad = (rotation * Math.PI) / 180;
        vChain.push(`rotate=${rad.toFixed(5)}:c=none:ow=rotw(${rad.toFixed(5)}):oh=roth(${rad.toFixed(5)})`);
      }
      if (opacity < 0.999) {
        vChain.push(`colorchannelmixer=aa=${opacity.toFixed(3)}`);
      }

      // Shift clip PTS to its timeline start time!
      vChain.push(`setpts=PTS+${clipRelStart.toFixed(4)}/TB`);

      const clipLabel = `vc${overlayIdx}`;
      const nextLabel = `vcomp${++overlayIdx}`;
      filterParts.push(`[${idx}:v]${vChain.join(',')}[${clipLabel}]`);

      const ox = `(W-w)/2+(${Math.round(posX * (width / 1920))})`;
      const oy = `(H-h)/2+(${Math.round(posY * (height / 1080))})`;
      filterParts.push(
        `[${currentVideoLabel}][${clipLabel}]overlay=x=${ox}:y=${oy}:eof_action=pass:enable='between(t,${clipRelStart.toFixed(4)},${clipRelEnd.toFixed(4)})'[${nextLabel}]`
      );
      currentVideoLabel = nextLabel;
    }

    // 2. Audio clips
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

      const aChain = ['asetpts=PTS-STARTPTS', ...buildAtempoChain(speed)];
      if (Math.abs(volume - 1) > 0.005) {
        aChain.push(`volume=${volume.toFixed(3)}`);
      }
      if (fadeIn > 0.01) {
        aChain.push(`afade=t=in:st=0:d=${Math.min(fadeIn, clipVisibleDur).toFixed(3)}`);
      }
      if (fadeOut > 0.01) {
        const st = Math.max(0, clipVisibleDur - fadeOut);
        aChain.push(`afade=t=out:st=${st.toFixed(3)}:d=${Math.min(fadeOut, clipVisibleDur).toFixed(3)}`);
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
        `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=longest:normalize=0:dropout_transition=0,atrim=0:${totalDuration.toFixed(4)}[aout]`
      );
      mapAudioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'];
    } else {
      // Silent audio track for broad player compatibility
      filterParts.push(`anullsrc=r=48000:cl=stereo,atrim=0:${totalDuration.toFixed(4)}[aout]`);
      mapAudioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k'];
    }

    const colorTagArgs = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
    const vCodecArgs =
      codec === 'h264_videotoolbox'
        ? ['-c:v', 'h264_videotoolbox', '-b:v', bitrate, '-pix_fmt', 'yuv420p', ...colorTagArgs]
        : codec === 'hevc_videotoolbox'
        ? ['-c:v', 'hevc_videotoolbox', '-b:v', bitrate, '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', ...colorTagArgs]
        : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', ...colorTagArgs];

    const ffmpegArgs = [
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
    ];

    const job = {
      id: jobId,
      status: 'running',
      progress: 0,
      outputPath,
      totalDuration,
      startedAt: Date.now(),
      error: null,
      proc: null,
    };
    exportJobs.set(jobId, job);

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

    proc.on('close', (code) => {
      for (const tf of tempFiles) {
        try { fs.unlinkSync(tf); } catch {}
      }
      if (job.status === 'cancelled') return;
      if (code === 0) {
        job.status = 'done';
        job.progress = 100;
      } else {
        job.status = 'error';
        job.error = stderrLog.slice(-600) || `FFmpeg exited with code ${code}`;
      }
    });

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

app.listen(PORT, () => {
  console.log(`CutPro Studio Engine listening on http://localhost:${PORT}`);
});
