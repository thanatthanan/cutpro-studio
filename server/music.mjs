// ============================================================
// เพลงในงาน: ซ้ำกับงานล่าสุดไหม รู้ที่มาหรือยัง และต้องใส่เครดิตอะไรในแคปชัน · อ่าน NAS อย่างเดียว
// ============================================================
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseProject, readProjectText, writeFileAtomic } from './projectFile.mjs';

const execFileAsync = promisify(execFile);
const RECENT = 3; // งานล่าสุดที่ไม่ควรใช้เพลงซ้ำ
const LIBRARY = '/Music & SFX/';

/** ชื่อเพลง ไม่รวมเลขที่แอปเติมตอนอัปโหลด (1795534228672_ชื่อ.mp3) */
export const songName = (file) => path.basename(file).replace(/^\d{13}_/, '');
const keyOf = (file) => songName(file).replace(/\.[^.]+$/, '').normalize('NFC').toLowerCase();

/** เพลง = ไฟล์เสียงล้วนในคลังเพลง หรือไฟล์เสียงยาวจากที่อื่น (ที่ไม่ใช่ SFX หรือเสียงพากย์ · voice = วางด้วย "วางเสียงพากย์") */
export const isSong = (asset) =>
  asset?.mediaType === 'audio' &&
  !asset.voice &&
  (asset.path.includes(LIBRARY) || (asset.duration >= 20 && !asset.path.includes('/SFX/') && !/voice|narrat|พากย์|เสียงพูด|บรรยาย|(^|[_ -])vo([_ -]|\d|$)/i.test(songName(asset.path).replace(/\.[^.]+$/, ''))));

/** แทร็กเสียงที่ได้ยินจริงใน Export */
export const audibleTracks = (tracks) => {
  const solo = tracks.some((t) => t.type === 'audio' && t.solo);
  return new Set(tracks.filter((t) => !t.muted && (!solo || (t.type === 'audio' && t.solo))).map((t) => t.id));
};
export const isHeard = (clip, asset, audible) =>
  clip.enabled !== false && !clip.effects?.muted && clip.effects?.volume !== 0 && Boolean(asset?.hasAudio) && audible.has(clip.trackId);

/** เพลงที่ได้ยินในงาน เรียงตามเวลา → Map ของที่อยู่ไฟล์ → คลิปแรกที่ใช้ */
export function songsIn({ tracks, clips, assets }) {
  const audible = audibleTracks(tracks);
  const songs = new Map();
  for (const c of [...clips].sort((a, b) => a.startTime - b.startTime)) {
    const a = assets[c.assetId];
    if (c.type === 'audio' && isSong(a) && isHeard(c, a, audible) && !songs.has(a.path)) songs.set(a.path, c);
  }
  return songs;
}

/** รายการเพลงของคลังที่จดว่าเพลงไหนเป็นของ AI: "7. ชื่อ.wav (1:30 นาที) - [เพลง AI: Google Flow Music] …" → Map ของชื่อเพลง → ผู้สร้าง */
const catalogs = new Map(); // ไฟล์รายการ → { stamp, songs }
function aiSongsOf(song) {
  const at = song.indexOf(LIBRARY);
  if (at < 0) return new Map();
  const file = path.join(song.slice(0, at + LIBRARY.length), 'BGM_CATALOG_README.txt');
  try {
    const stamp = fs.statSync(file).mtimeMs;
    if (catalogs.get(file)?.stamp !== stamp) {
      const lines = fs.readFileSync(file).toString('utf8').matchAll(/^\s*\d+\.\s+(.+?\.\w{3,4})\s*(?:\(.*?)?\[เพลง AI:\s*([^\]]+)\]/gm);
      catalogs.set(file, { stamp, songs: new Map([...lines].map(([, name, maker]) => [keyOf(name), maker.trim()])) });
    }
    return catalogs.get(file).songs;
  } catch {
    return new Map();
  }
}
/** ใครสร้างเพลงนี้ ถ้าเป็นเพลง AI · null = ไม่ได้จดไว้ว่าเป็น (ไม่ได้แปลว่าไม่ใช่) */
export const aiMaker = (song) => aiSongsOf(song).get(keyOf(song)) ?? (/gemini|suno|udio|flow[ _]?music/i.test(songName(song)) ? 'AI' : null);
/** เพลงในหมวดเพลงร้อง คนฟังจะได้ยินเสียงคนร้อง */
export const isSung = (song) => /\/[^/]*vocal[^/]*\//i.test(song);

/** งานเดียวกันคนละเวอร์ชันนับเป็นงานเดียว */
const jobOf = (file) => path.join(path.dirname(file).replace(/\/_Old_Versions(\/.*)?$/, ''), path.basename(file).replace(/\.cutpro\.json$|\.json$/, '').replace(/_v\d+$/i, ''));

/** คลิปสั้นเลขเดียวกันที่ร่างไว้หลายแบบ (Short_12_A, Short_12_B) นับเป็นงานเดียว ไม่ให้เบียดงานก่อนหน้าออกจาก 3 งานล่าสุด */
const groupOf = (job) => path.join(path.dirname(job), path.basename(job).match(/^short_\d+/i)?.[0] ?? path.basename(job));

/** บรรทัดเครดิตที่เตรียมไว้ในไฟล์ CREDITS….txt ข้างเพลง: ชื่อไฟล์ แล้วบรรทัดถัดไปเป็นเครดิต */
function preparedCredit(file) {
  try {
    const dir = path.dirname(file);
    const list = fs.readdirSync(dir).find((f) => /^credits.*\.txt$/i.test(f));
    const lines = list ? fs.readFileSync(path.join(dir, list)).toString('utf8').split(/\r?\n/) : [];
    const at = lines.findIndex((l) => l.startsWith(`${songName(file)} `) || l.trim() === songName(file));
    return (at >= 0 && lines[at + 1]?.trim()) || null;
  } catch {
    return null;
  }
}

/** projectsDir = 02_Projects บน NAS · file = ที่จำชื่อเพลงซึ่งผู้ใช้ยืนยันที่มาแล้ว */
export function createMusic({ projectsDir, file }) {
  let known = {};
  try {
    known = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* ยังไม่เคยยืนยันเพลงไหน */
  }

  // ---------- ที่มา ----------

  /** tags = ข้อมูลในไฟล์เพลง → { known, credit, artist } */
  function origin(song, tags = {}) {
    const tag = (...names) => names.map((n) => Object.entries(tags).find(([k, v]) => k.toLowerCase() === n && String(v).trim())?.[1]).find(Boolean);
    const artist = tag('artist', 'album_artist') ?? null;
    const credit = preparedCredit(song);
    if (credit) return { known: true, credit, artist };
    if (/kevin\s*macleod/i.test(`${artist} ${song}`)) {
      const title = tag('title') ?? songName(song).replace(/\.[^.]+$/, '').replace(/_/g, ' ');
      return { known: true, credit: `🎵 Music: "${title}" by Kevin MacLeod (incompetech.com) · CC BY 4.0`, artist };
    }
    // Mixkit ใช้ได้ฟรีไม่ต้องใส่เครดิต · Gemini คือเพลงที่ผู้ใช้สร้างเอง · เพลงในคลังที่บอกชื่อศิลปินไว้ ผู้ใช้คัดมาแล้ว
    const fine = /mixkit|gemini/i.test(songName(song)) || (artist && song.includes(LIBRARY)) || keyOf(song) in known;
    return { known: Boolean(fine), credit: null, artist };
  }

  /** ที่มาของเพลงที่ยังไม่ได้เปิดอ่านข้อมูลในไฟล์ */
  async function originOf(song) {
    const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', song]);
    return origin(song, JSON.parse(stdout).format?.tags);
  }

  function setKnown(name, yes) {
    if (yes) known[keyOf(name)] = new Date().toISOString().slice(0, 10);
    else delete known[keyOf(name)];
    writeFileAtomic(file, JSON.stringify(known, null, 2));
  }

  // ---------- งานล่าสุด ----------

  const seen = new Map(); // ไฟล์โปรเจกต์ → { stamp, vertical, songs }
  function readJob(project, stamp) {
    const saved = seen.get(project);
    if (saved?.stamp === stamp) return saved;
    let entry = { stamp, vertical: null, songs: new Set() };
    try {
      const { sequence, tracks = [], clips = [], assets = {} } = parseProject(readProjectText(project));
      entry = { stamp, vertical: sequence.height > sequence.width, songs: new Set([...songsIn({ tracks, clips, assets }).keys()].map(keyOf)) };
    } catch {
      /* ไฟล์ที่อ่านไม่ได้ไม่นับ */
    }
    seen.set(project, entry);
    return entry;
  }

  async function projectFiles(dir, depth = 0) {
    const list = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
    const inside = await Promise.all(list.map((e) => {
      const at = path.join(dir, e.name);
      if (/^[_.#@]/.test(e.name)) return [];
      if (e.isDirectory()) return depth < 6 ? projectFiles(at, depth + 1) : [];
      return e.name.endsWith('.cutpro.json') ? [at] : [];
    }));
    return inside.flat();
  }

  /**
   * งานอื่นที่ทำล่าสุดในหมวดเดียวกันและแนวจอเดียวกัน → [{ name, songs }]
   * เรียงตามเวลาที่สร้างไฟล์ เพราะเวลาแก้ไขเปลี่ยนพร้อมกันทุกงานเมื่อมีการแก้ที่อยู่ไฟล์ทีเดียวหลายงาน
   */
  async function recentJobs(project, vertical) {
    const inside = project ? path.relative(projectsDir, project) : '..';
    const root = inside.startsWith('..') ? projectsDir : path.join(projectsDir, inside.split(path.sep)[0]);
    const files = await Promise.all((await projectFiles(root)).map(async (f) => ({ f, stat: await fs.promises.stat(f).catch(() => null) })));
    files.sort((a, b) => (b.stat?.birthtimeMs ?? 0) - (a.stat?.birthtimeMs ?? 0));
    const jobs = new Map();
    const own = project && jobOf(project);
    const groups = new Set();
    for (const { f, stat } of files) {
      const job = jobOf(f);
      const group = groupOf(job);
      const full = groups.size === RECENT && !groups.has(group) && !(own && group === groupOf(own));
      if (full || !stat || job === own || jobs.has(job)) continue;
      const { vertical: v, songs } = readJob(f, `${stat.birthtimeMs}:${stat.mtimeMs}:${stat.size}`);
      if (v !== vertical) continue;
      jobs.set(job, { name: path.basename(job), songs });
      if (!own || group !== groupOf(own)) groups.add(group);
    }
    return [...jobs.values()];
  }

  /** ชื่องานล่าสุดที่ใช้เพลงนี้ไปแล้ว */
  const usedIn = (jobs, song) => jobs.filter((j) => j.songs.has(keyOf(song))).map((j) => j.name);

  return { origin, originOf, setKnown, recentJobs, usedIn };
}
