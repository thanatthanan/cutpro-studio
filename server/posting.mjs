// ============================================================
// เตรียมชุดโพสต์ของหนึ่งคลิป: ปกจากเฟรมที่เลือกพร้อมพาดหัว แคปชันแยกช่องทางที่มีเครดิตเพลงแล้ว สิ่งที่ต้องทำก่อนกดโพสต์
// และอัปเดต PostDesk ให้คลิปรีวิวสินค้า · แอปไม่โพสต์ ไม่แก้ชีต ไม่ย้ายหรือลบไฟล์ และไม่ทับไฟล์ที่มีคนแก้
// ============================================================
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { CHANNELS, hasCredit, LIMITS, NAMES, NEEDED, PARTS, readCaptions, reviewCaptions, splitYoutube, withChapters, withCredits, writeCaptions } from './captions.mjs';
import { writeMissing } from './captionWriter.mjs';
import { coverProject } from './cover.mjs';
import { filled, isFrom, isList, isText, isTexts, isYesNo, mistakes } from './draftKit.mjs';
import { matchingExportDir } from './lastFolders.mjs';
import { aiMaker, isSung, songName, songsIn } from './music.mjs';
import { drawInTurn, inParallel } from './parallel.mjs';
import { chapterLines } from './projectCheck.mjs';
import { parseProject, readProjectText, writeFileAtomic } from './projectFile.mjs';
import { drawStills, picture } from './stills.mjs';
import { isOldVersion, OLD_VERSIONS, splitVersion } from './versions.mjs';

const execFileAsync = promisify(execFile);
const REVIEWS = '02_Affiliate_Reviews';
const VIDEO = /\.(mp4|mov|m4v)$/i;
const PROJECT = /\.cutpro\.json$/i;
const PICTURE = /\.(jpe?g|png)$/i;
const isCover = (name) => PICTURE.test(name) && /cover|ปก/i.test(name);
const isCaption = (name) => /\.md$/i.test(name) && /caption|metadata|แคปชัน/i.test(name);

const md5 = (data) => crypto.createHash('md5').update(data).digest('hex');
const names = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return [];
    throw err; // NAS สะดุด อย่าเข้าใจว่าไม่มีไฟล์
  }
};
const isDir = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
const plainName = (file) => path.basename(file).normalize('NFC').replace(/\.(cutpro\.json|json|mp4|mov|m4v)$/i, '');
/** เลขเวอร์ชันของไฟล์ปกหรือแคปชัน ไม่มีเลข = 1 */
const versionIn = (name) => Number(/_v(\d+)(?=[._]|$)/.exec(name)?.[1] ?? 1);

// ---------- แผนที่แชตหรือหน้าต่างส่งมา ----------

const isCaptionText = (v) => isText(v) || v === false;
const COVER = {
  at: [isFrom(0, 1e6), 'วินาทีในคลิป'],
  file: [isText, 'ที่อยู่ของรูปหรือวิดีโออื่นที่ใช้ทำปก'],
  title: [isTexts(3), 'รายการข้อความไม่เกิน 3 บรรทัด'],
  template: [isText, 'ชื่อเทมเพลตจาก cutpro titles'],
  textX: [isFrom(0, 100), '0 (ซ้าย) ถึง 100 (ขวา)'],
  textY: [isFrom(0, 100), '0 (บน) ถึง 100 (ล่าง)'],
  textSize: [isFrom(40, 200), '40 ถึง 200'],
  keepText: [isYesNo, 'true หรือ false'],
  x: [isFrom(0, 100), '0 (ซ้ายสุด) ถึง 100 (ขวาสุด)'],
  y: [isFrom(0, 100), '0 (บนสุด) ถึง 100 (ล่างสุด)'],
  zoom: [isFrom(100, 250), '100 ถึง 250'],
};
const YOUTUBE = { title: [isText, 'ข้อความ'], text: [isText, 'ข้อความ'], tags: [isText, 'ข้อความ คั่นด้วยจุลภาค'] };
const PLAN = {
  cover: [(v) => typeof v === 'object' && !Array.isArray(v), 'ข้อมูลของปก'],
  youtube: [(v) => v === false || (typeof v === 'object' && !Array.isArray(v)), '{ title, text, tags } หรือ false'],
  facebook: [isCaptionText, 'ข้อความ หรือ false = ไม่ลงที่นี่'],
  instagram: [isCaptionText, 'ข้อความ หรือ false = ไม่ลงที่นี่'],
  tiktok: [isCaptionText, 'ข้อความ หรือ false = ไม่ลงที่นี่'],
  shopee: [isCaptionText, 'ข้อความ หรือ false = ไม่ลงที่นี่'],
  pinned: [isCaptionText, 'ข้อความ หรือ false = ไม่ใส่'],
  ai: [isYesNo, 'true = มีภาพหรือเสียงจาก AI · false = ไม่มี'],
  songs: [(v) => isList(v) && v.every(isText), 'รายชื่อเพลงในคลัง (คลิปที่ไม่มีไฟล์โปรเจกต์)'],
};

/** ตรวจแผนทั้งหมดในครั้งเดียว */
export function readPlan(given) {
  const wrong = mistakes(given, PLAN, [], '');
  const { cover, youtube } = given ?? {};
  if (cover && typeof cover === 'object') {
    wrong.push(...mistakes(cover, COVER, [], 'cover: '));
    if (!cover.file && cover.at == null) wrong.push('cover: ใส่ at (วินาทีในคลิป) หรือ file (รูปอื่น)');
    if (!cover.file && ['x', 'y', 'zoom'].some((k) => cover[k] != null)) wrong.push('cover: x, y, zoom ใช้กับ file เท่านั้น เฟรมของคลิปใช้ภาพตามไทม์ไลน์');
  }
  if (youtube && typeof youtube === 'object') wrong.push(...mistakes(youtube, YOUTUBE, [], 'youtube: '));
  if (wrong.length) throw new Error(wrong.join('\n'));
  const plan = filled(given ?? {});
  return { ...plan, ...(plan.cover && { cover: filled(plan.cover) }), ...(plan.youtube && { youtube: filled(plan.youtube) }) };
}
/** แผน → ช่องของแคปชัน · false = ผู้ใช้ไม่ลงช่องนั้น */
const partsOfPlan = ({ youtube, ...plan }) =>
  Object.fromEntries(
    Object.entries({
      ...(youtube === false ? { title: false, youtube: false, tags: false } : { title: youtube?.title, youtube: youtube?.text, tags: youtube?.tags }),
      facebook: plan.facebook, instagram: plan.instagram, tiktok: plan.tiktok, shopee: plan.shopee, pinned: plan.pinned,
    }).filter(([, v]) => v !== undefined)
  );

// ---------- เฟรมที่น่าเป็นปก ----------

const SEE = { w: 128, h: 72 };
/** ความคม (ความแปรปรวนของ Laplacian) และความสว่างของภาพขาวดำเล็ก ๆ */
function sharpness(px, w, h) {
  let [sum, square, light, n] = [0, 0, 0, 0];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const edge = 4 * px[i] - px[i - 1] - px[i + 1] - px[i - w] - px[i + w];
      [sum, square, light, n] = [sum + edge, square + edge * edge, light + px[i], n + 1];
    }
  }
  return { sharp: square / n - (sum / n) ** 2, light: light / n };
}

/** เปิดดูทั้งวิดีโอรอบเดียว → [{ t, sharp, light }] · คลิปยาวดูเฉพาะคีย์เฟรม */
function scan(file, seconds, signal) {
  return drawInTurn(
    () =>
      new Promise((resolve, reject) => {
        const long = seconds > 180;
        const args = ['-nostdin', '-hide_banner', '-v', 'info', '-nostats', ...(long ? ['-skip_frame', 'nokey'] : []), '-i', file, '-map', '0:v:0', '-vf', `${long ? '' : 'fps=5,'}showinfo=checksum=0,scale=${SEE.w}:${SEE.h}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'];
        const ffmpeg = spawn('ffmpeg', args);
        const stop = () => ffmpeg.kill('SIGKILL');
        signal?.addEventListener('abort', stop, { once: true });
        const chunks = [];
        const times = [];
        let left = '';
        ffmpeg.stdout.on('data', (c) => chunks.push(c));
        ffmpeg.stderr.on('data', (c) => {
          const lines = (left + c).split('\n');
          left = lines.pop();
          for (const l of lines) {
            const t = / n: *\d+ .*pts_time:([\d.]+)/.exec(l)?.[1];
            if (t) times.push(Number(t));
          }
        });
        ffmpeg.on('error', reject);
        ffmpeg.on('close', (code) => {
          signal?.removeEventListener('abort', stop);
          if (signal?.aborted) return reject(signal.reason);
          const all = Buffer.concat(chunks);
          const size = SEE.w * SEE.h;
          if (code || all.length < size) return reject(new Error('อ่านภาพจากวิดีโอนี้ไม่ได้'));
          resolve(times.slice(0, Math.floor(all.length / size)).map((t, i) => ({ t, ...sharpness(all.subarray(i * size, (i + 1) * size), SEE.w, SEE.h) })));
        });
      }),
    signal
  );
}

/** เฟรมที่คมที่สุดของแต่ละช็อต (cuts = เวลาที่เปลี่ยนช็อต) ไม่เกิน most ภาพ เรียงตามเวลา */
export function pickFrames(seen, cuts, end, most) {
  const edges = [...new Set([0, ...cuts.filter((t) => t > 0.3 && t < end - 0.3), end])].sort((a, b) => a - b);
  const best = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [a, b] = [edges[i], edges[i + 1]];
    const pad = Math.min(0.35, (b - a) / 4); // รอยตัดอาจมีทรานซิชัน
    const inside = seen.filter((f) => f.t >= a + pad && f.t <= b - pad);
    const bright = inside.filter((f) => f.light > 14);
    if (bright.length) best.push(bright.reduce((x, y) => (y.sharp > x.sharp ? y : x)));
    else if (!inside.length && b - a > 1) best.push({ t: (a + b) / 2, sharp: (b - a) / 1e6 }); // คลิปยาวดูเฉพาะคีย์เฟรม ช็อตที่ไม่มีใช้กลางช็อต
  }
  return best.sort((x, y) => y.sharp - x.sharp).slice(0, most).sort((x, y) => x.t - y.t);
}

// ============================================================

/**
 * importMedia, titles, music = ของแอปตัวที่เปิดอยู่ · library() = เพลงในคลัง · getProduct, sheetConfigured = ชีตสินค้า
 * projectsDir, exportsDir = 02_Projects และ 04_Exports บน NAS · postdesk = ที่อยู่ของ build.py · cacheDir = ที่จดว่าไฟล์ไหนแอปเขียน
 */
export function createPosting({ importMedia, titles, music, library, getProduct, sheetConfigured, projectsDir, exportsDir, postdesk, cacheDir }) {
  // ---------- คลิปนี้มีไฟล์อะไรอยู่ที่ไหน ----------

  function search(dir, fits, depth) {
    const out = [];
    for (const name of names(dir)) {
      const at = path.join(dir, name);
      if (fits(name)) out.push(at);
      else if (depth > 0 && !/^[.#@]/.test(name) && !/\.\w{2,5}$/.test(name) && (!name.startsWith('_') || name === OLD_VERSIONS) && isDir(at)) out.push(...search(at, fits, depth - 1));
    }
    return out;
  }
  /** 04_Exports/01_Travel_Vlog/ทริป → 02_Projects/01_Travel_Vlog/2026/ทริป (ฝั่งโปรเจกต์มีชั้นปีเพิ่ม) */
  function projectDirOf(video) {
    const rel = path.relative(exportsDir, path.dirname(video));
    if (!rel || rel.startsWith('..')) return null;
    let at = projectsDir;
    for (const part of rel.split(path.sep)) {
      const next = [path.join(at, part), ...names(at).filter((n) => /^\d{4}$/.test(n)).map((y) => path.join(at, y, part))].find(isDir);
      if (next) at = next;
    }
    return at === projectsDir ? null : at;
  }
  /** ไฟล์ของคลิป base ที่ตรงเวอร์ชันที่สุด: เวอร์ชันเดียวกันก่อน แล้วค่อยตัวใหม่สุดที่ไม่ได้เก็บเป็นรุ่นเก่า */
  function nearest(dir, base, version, ending) {
    if (!dir) return null;
    const found = search(dir, (n) => ending.test(n) && splitVersion(plainName(n))[0] === base, 3).map((file) => ({ file, version: splitVersion(plainName(file))[1], old: isOldVersion(file) }));
    return found.find((f) => f.version === version) ?? found.filter((f) => !f.old).sort((a, b) => b.version - a.version)[0] ?? null;
  }

  async function open(file) {
    if (!file || !fs.existsSync(file)) throw new Error(`ไม่พบไฟล์ ${file || ''}`);
    if (!VIDEO.test(file) && !PROJECT.test(file)) throw new Error('ใช้ได้กับวิดีโอที่ Export แล้ว (.mp4) หรือไฟล์โปรเจกต์ (.cutpro.json)');
    if (isOldVersion(file)) throw new Error(`ไฟล์นี้เป็นรุ่นเก่าใน ${OLD_VERSIONS} ใช้เวอร์ชันล่าสุดของคลิป`);
    const [base, version] = splitVersion(plainName(file));
    const notes = [];
    const fromVideo = VIDEO.test(file);
    const other = fromVideo ? nearest(projectDirOf(file), base, version, PROJECT) : nearest(matchingExportDir(file, projectsDir, exportsDir), base, version, VIDEO);
    const same = other?.version === version;
    const video = fromVideo ? file : same ? other.file : null;
    const projectFile = fromVideo ? other?.file ?? null : file;
    if (!fromVideo && !same) notes.push(other ? `ยังไม่ได้ Export เวอร์ชันนี้ ที่มีคือ ${path.basename(other.file)}` : 'ยังไม่พบวิดีโอที่ Export แล้วของคลิปนี้');
    if (fromVideo && !same) notes.push(other ? `ไม่พบไฟล์โปรเจกต์ของเวอร์ชันนี้ ข้อมูลเพลงมาจาก ${path.basename(other.file)}` : 'ไม่พบไฟล์โปรเจกต์ แอปจึงไม่รู้ว่าคลิปนี้ใช้เพลงอะไร');

    const project = projectFile ? parseProject(readProjectText(projectFile)) : null;
    const asset = video ? await importMedia(video, { transcribe: false }) : null;
    const { width, height } = asset ?? project.sequence;
    const end = project ? Math.max(0, ...project.clips.map((c) => c.startTime + c.duration)) : 0;
    // วิดีโอที่ Export เฉพาะช่วง In–Out เริ่มนับจากจุด In
    const [from, to] = project ? [project.inPoint ?? 0, project.outPoint ?? end] : [0, 0];
    const part = asset && project && same && Math.abs(asset.duration - (to - from)) < Math.min(0.5, Math.abs(asset.duration - end));
    const saveDir = video || other ? path.dirname(video ?? other.file) : matchingExportDir(file, projectsDir, exportsDir) ?? path.dirname(file);
    const folder = [video, projectFile].filter(Boolean).map((f) => new RegExp(`/${REVIEWS}/(\\d+)_[^/]+/`).exec(f)?.[1]).find(Boolean);
    const kind = folder ? 'affiliate' : height > width ? 'short' : 'long';
    const projectDir = projectFile ? (isOldVersion(projectFile) ? path.dirname(path.dirname(projectFile)) : path.dirname(projectFile)) : null;
    return {
      base, version: version || 1, kind, number: folder ? Number(folder) : null, notes,
      video, asset, project, projectFile, drawable: Boolean(project) && (same || !fromVideo),
      width, height, duration: asset?.duration ?? to - from, offset: part ? from : 0,
      saveDir, dirs: kind === 'affiliate' && projectDir && projectDir !== saveDir ? [projectDir, saveDir] : [saveDir],
    };
  }

  /** ไฟล์ปกหรือแคปชันในโฟลเดอร์ที่เป็นของคลิปนี้ ใหม่สุดก่อน · โฟลเดอร์ทริปมีหลายคลิป ไฟล์เป็นของคลิปที่ต้นชื่อเหมือนกันมากที่สุด */
  function filesOf(clip, dir, fits) {
    const words = (name) => plainName(name).replace(/\.\w+$/, '').toLowerCase().split('_');
    const shared = (a, b) => a.findIndex((w, i) => w !== b[i]) >>> 0;
    const own = words(clip.base);
    const here = names(dir);
    const others = here.filter((n) => VIDEO.test(n)).map((n) => splitVersion(plainName(n))[0]).filter((b) => b !== clip.base).map((b) => words(b));
    const mine = (name) => {
      if (clip.kind === 'affiliate' || !others.length) return true;
      const w = words(name);
      const score = Math.min(w.length, shared(w, own));
      return score > 0 && others.every((o) => Math.min(w.length, shared(w, o)) < score);
    };
    return here.filter((n) => fits(n) && mine(n)).map((name) => ({ file: path.join(dir, name), name, version: versionIn(name) })).sort((a, b) => b.version - a.version);
  }

  // ---------- เพลง AI และสิ่งที่ต้องทำก่อนกดโพสต์ ----------

  async function songsOf(project, asked) {
    let files = project ? [...songsIn(project).keys()] : [];
    if (asked) {
      const plain = (s) => path.basename(s).normalize('NFC').toLowerCase().replace(/\.(mp3|wav|m4a|aac|flac|ogg)$/, '').replace(/[_\s]+/g, ' ').trim();
      const all = await library();
      files = asked.map((name) => {
        const close = all.filter((s) => plain(s.path).includes(plain(name)));
        const found = close.find((s) => plain(s.path) === plain(name)) ?? (close.length === 1 ? close[0] : null);
        if (found) return found.path;
        throw new Error(close.length ? `มีหลายเพลงที่ชื่อคล้าย "${name}": ${close.map((s) => songName(s.path)).join(', ')}` : `ไม่พบเพลงชื่อ "${name}" ในคลัง`);
      });
    }
    return inParallel(files, 4, async (file) => {
      const { known, credit, artist } = await music.originOf(file).catch(() => music.origin(file));
      return { name: songName(file), known, credit, artist, ai: aiMaker(file), sung: isSung(file) };
    });
  }

  function todoOf(clip, songs, ai) {
    const todo = [];
    const add = (...lines) => todo.push(...lines);
    const sungAi = songs.filter((s) => s.ai && s.sung);
    const quietAi = songs.filter((s) => s.ai && !s.sung);
    const sung = songs.filter((s) => s.sung && !s.ai);
    const list = (some) => some.map((s) => s.name).join(', ');
    const where = 'TikTok: Show more → AI-generated content · Instagram: Add AI label · Facebook: แก้โพสต์หลังขึ้นแล้ว → Add AI label · YouTube: ตอบคำถามเนื้อหาดัดแปลงตอนอัปโหลด';
    if (ai || (sungAi.length && ai !== false)) add(`เปิดป้าย AI ทุกแพลตฟอร์ม${sungAi.length ? ` (${list(sungAi)} เป็นเพลงร้องจาก AI)` : ''} ${where}`);
    else if (ai === undefined) {
      if (quietAi.length) add(`${list(quietAi)} เป็นเพลงบรรเลงจาก AI ดูว่าจะเปิดป้าย AI ไหม ${where}`);
      if (sung.length) add(`${list(sung)} มีเสียงร้อง ถ้าสร้างด้วย AI ต้องเปิดป้าย AI ทุกแพลตฟอร์ม`);
      add(clip.project ? 'ถ้ามีภาพหรือเสียงพากย์จาก AI ที่ดูเหมือนจริง ต้องเปิดป้าย AI ด้วย' : 'คลิปนี้ไม่มีไฟล์โปรเจกต์ ดูเองว่ามีภาพ เสียงพากย์ หรือเพลงจาก AI ไหม ถ้ามีต้องเปิดป้าย AI');
    }
    const unknown = songs.filter((s) => !s.known);
    if (unknown.length) add(`ยังไม่รู้ที่มาของเพลง ${list(unknown)} ดูให้แน่ใจว่าใช้ได้ก่อนโพสต์`);
    if (clip.kind === 'affiliate') {
      add('TikTok: เปิด Disclose post content (คลิปนี้ได้ค่าคอมมิชชัน)', 'Instagram และ Facebook: ใส่ป้าย Paid partnership', 'YouTube: ติ๊กว่ามีการโปรโมตแบบชำระเงิน (paid promotion)');
      const doubtful = songs.filter((s) => s.known && !s.credit);
      if (doubtful.length) add(`คลิปขายของต้องใช้เพลงที่มีสิทธิ์เชิงพาณิชย์ เช็ก ${list(doubtful)} ก่อนโพสต์`);
    } else add(`YouTube: ใส่เพลย์ลิสต์ที่ตรงเรื่อง${clip.kind === 'short' ? ' และเลือกคลิปยาวเป็นวิดีโอที่เกี่ยวข้อง' : ''}`);
    add('ปิด Boost ทุกโพสต์', clip.kind === 'long' ? 'YouTube: อัปโหลดปกในช่องภาพขนาดย่อ' : 'เลือกไฟล์ปกตอนอัปโหลด');
    return todo;
  }

  // ---------- แคปชัน ----------

  async function sheetOf(clip) {
    if (clip.kind !== 'affiliate' || !sheetConfigured()) return { product: null };
    try {
      const product = await getProduct(clip.number);
      const about = { name: product.name, link: String(product.link ?? '').trim(), lazada: product.lazada ?? '' };
      if (product.outdated) return { product: about, error: product.outdated };
      const { youtube = '', ...rest } = product.captions ?? {};
      const [title, text] = splitYoutube(youtube);
      const captions = Object.fromEntries(Object.entries({ ...rest, title: title ?? '', youtube: text }).filter(([, v]) => String(v ?? '').trim()));
      return { product: about, captions };
    } catch (err) {
      return { product: null, error: `อ่านชีตไม่สำเร็จ: ${err.message}` };
    }
  }

  /** ข้อความบนจอและบทบนไทม์ไลน์ เรียงตามเวลา ใช้ให้ AI ร่างแคปชันและเสนอพาดหัวปก */
  const textsOf = (project) =>
    (project?.clips ?? [])
      .filter((c) => c.type === 'text' && c.enabled !== false && c.textStyle?.content?.trim())
      .sort((a, b) => a.startTime - b.startTime)
      .map((c) => ({ start: c.startTime, end: c.startTime + c.duration, y: c.effects?.posY ?? 0, content: c.textStyle.content.trim() }));

  /** ทุกอย่างที่รู้เกี่ยวกับคลิปนี้ · asked = ช่องที่ผู้ใช้หรือแชตระบุ (plan ของ readPlan) */
  async function study(file, asked = {}) {
    const clip = await open(file);
    const [songs, sheet] = await Promise.all([songsOf(clip.project, asked.songs), sheetOf(clip)]);
    const covers = filesOf(clip, clip.saveDir, isCover);
    const captionFile = filesOf(clip, clip.saveDir, isCaption)[0] ?? null;
    const written = captionFile ? readCaptions(fs.readFileSync(captionFile.file).toString('utf8')) : {};
    const credits = [...new Set(songs.map((s) => s.credit).filter(Boolean))];
    const chapters = clip.kind === 'long' && clip.project ? chapterLines(clip.project) : [];
    return { clip, songs, sheet, covers, captionFile, written, credits, chapters, todo: todoOf(clip, songs, asked.ai) };
  }

  /** แคปชันที่พร้อมใช้: ใส่เครดิตเพลงและบทให้แล้ว · ช่องที่ผู้ใช้ไม่ลงเป็น false */
  function finish(captions, { credits, chapters }) {
    const out = {};
    for (const part of PARTS) {
      let text = captions[part];
      if (text === false) continue;
      if (part === 'youtube') text = withChapters(text, chapters);
      out[part] = CHANNELS[part] ? withCredits(text, credits, part === 'shopee') : String(text ?? '').trim();
    }
    return out;
  }
  const review = (captions, { clip, credits, sheet }, skipped) => reviewCaptions(captions, { kind: clip.kind, credits, link: sheet.product?.link, skipped });

  const brief = ({ clip, songs, sheet, covers, captionFile, credits, chapters, todo }) => ({
    clip: {
      name: clip.version > 1 || /_v1$/i.test(plainName(clip.video ?? clip.projectFile)) ? `${clip.base}_v${clip.version}` : clip.base,
      kind: clip.kind, number: clip.number, video: clip.video, project: clip.projectFile, folder: clip.saveDir,
      width: clip.width, height: clip.height, duration: clip.duration, drawable: clip.drawable,
    },
    notes: [...clip.notes, ...(sheet.error ? [sheet.error] : [])],
    songs, credits, chapters, todo,
    cover: covers[0]?.file ?? null,
    captionFile: captionFile?.file ?? null,
    product: sheet.product,
  });

  // ---------- ปก ----------

  async function drawCover(clip, look, height, signal) {
    let asset = null;
    if (look.file) {
      if (!fs.existsSync(look.file)) throw new Error(`cover: ไม่พบไฟล์ ${look.file}`);
      asset = await importMedia(look.file, { transcribe: false });
    } else {
      if (look.at > clip.duration) throw new Error(`cover: คลิปยาว ${Math.round(clip.duration * 10) / 10} วินาที แต่ขอเฟรมที่ ${look.at}`);
      if (!clip.drawable) asset = clip.asset;
    }
    const { project, time, notes } = await coverProject({
      project: asset ? null : clip.project,
      asset,
      look: { ...look, at: (look.at ?? 0) + (asset ? 0 : clip.offset), width: clip.width, height: clip.height },
      measure: titles.measure,
    });
    const { width: w, height: h } = project.sequence;
    const size = [w, h].map((v) => 2 * Math.round((v * (height ?? h)) / h / 2));
    const [jpeg] = await drawStills(project, [time], { width: size[0], height: size[1] }, signal);
    if (asset === clip.asset && look.title?.some((l) => l.trim())) notes.push('ปกมาจากวิดีโอที่ Export แล้ว ข้อความที่อยู่ในคลิปช่วงนั้นจึงยังติดมาด้วย');
    return { jpeg, notes, width: size[0], height: size[1] };
  }

  // ---------- เขียนไฟล์ ----------

  const slip = (file) => path.join(cacheDir, md5(path.resolve(file).normalize('NFC')));
  const mark = (file, data) => {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(slip(file), md5(data));
  };
  /** แอปเขียนไว้เองและยังไม่มีใครแก้ */
  const untouched = (file) => fs.existsSync(slip(file)) && fs.readFileSync(slip(file), 'utf8') === md5(fs.readFileSync(file));

  /** ชื่อไฟล์ที่จะเขียน: เลขเดียวกับคลิป · ทับเฉพาะของที่แอปเขียนไว้และยังไม่มีใครแก้ ไม่อย่างนั้นได้เลขถัดไป (นับที่เก็บเข้า _Old_Versions ด้วย) */
  function nextFile(clip, dirs, stem, ext, fits) {
    const used = dirs.flatMap((d) => [...filesOf(clip, d, fits), ...filesOf(clip, path.join(d, OLD_VERSIONS), fits)]).map((f) => f.version);
    const highest = Math.max(0, ...used);
    const at = (n) => dirs.map((d) => path.join(d, `${stem}_v${n}.${ext}`));
    if (highest >= clip.version) {
      const there = at(highest).filter((f) => fs.existsSync(f));
      if (there.length && there.every(untouched)) return at(highest);
    }
    let n = Math.max(clip.version, highest + 1);
    while (at(n).some((f) => fs.existsSync(f))) n++;
    return at(n);
  }
  function put(files, data) {
    for (const file of files) {
      writeFileAtomic(file, data);
      mark(file, data);
    }
    return files.at(-1);
  }

  // ---------- PostDesk ----------

  /** สร้างหน้า PostDesk ใหม่ด้วยเครื่องมือบน NAS → { ok, notes } */
  async function updatePostDesk(number) {
    if (!fs.existsSync(postdesk)) return { ok: false, notes: ['ไม่พบเครื่องมือ PostDesk บน NAS จึงยังไม่ได้อัปเดต'] };
    try {
      const { stdout, stderr } = await execFileAsync('/usr/bin/python3', [postdesk], { timeout: 180_000, maxBuffer: 1 << 24, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
      const lines = `${stdout}\n${stderr}`.split('\n').map((l) => l.trim()).filter(Boolean);
      const own = String(number).padStart(3, '0');
      return { ok: true, notes: lines.filter((l) => (l.startsWith('⚠️') && l.includes(own)) || l.startsWith('ข้าม')) };
    } catch (err) {
      return { ok: false, notes: [`อัปเดต PostDesk ไม่สำเร็จ: ${String(err.stderr || err.message).trim().split('\n').at(-1)}`] };
    }
  }

  return {
    /** รายงานของคลิปนี้ พร้อมแคปชันที่มีอยู่ (จากชีตก่อน แล้วไฟล์) และผลตรวจ · อ่านอย่างเดียว */
    async look(file) {
      const seen = await study(file);
      const { clip, sheet, written, credits } = seen;
      const current = { ...written, ...sheet.captions };
      const problems = review(finish(current, seen), seen);
      if (sheet.captions) {
        const lacking = Object.keys(CHANNELS).filter((p) => sheet.captions[p] && credits.some((c) => !hasCredit(sheet.captions[p], c)));
        if (lacking.length) problems.push({ level: 'look', part: 'sheet', text: `แคปชันในชีตยังไม่มีเครดิตเพลง (${lacking.map((p) => CHANNELS[p]).join(', ')}) PostDesk บนมือถือใช้ข้อความจากชีต ต้องแก้ในชีตเอง` });
        const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
        const differ = Object.keys(sheet.captions).filter((p) => written[p] && flat(written[p]) !== flat(sheet.captions[p]) && flat(written[p]) !== flat(withCredits(sheet.captions[p], credits, p === 'shopee')));
        if (differ.length) problems.push({ level: 'look', part: 'sheet', text: `แคปชันในชีตกับในไฟล์ไม่ตรงกัน: ${differ.map((p) => NAMES[p]).join(', ')}` });
      }
      const texts = textsOf(clip.project);
      const opening = texts.filter((t) => t.start < 1.5).sort((a, b) => a.y - b.y).map((t) => t.content.replace(/\s*\n\s*/g, ' '));
      return { ...brief(seen), captions: finish(current, seen), needed: NEEDED[clip.kind], limits: LIMITS, problems, headline: opening.slice(0, 3) };
    },

    /** ภาพให้เลือกทำปก: เฟรมที่คมที่สุดของแต่ละช็อต → { frames: [{ t, jpeg }], width, height, duration } */
    async frames(file, { most, height = 480 } = {}, signal) {
      const clip = await open(file);
      most ??= clip.kind === 'long' ? 40 : 24;
      const size = [clip.width, clip.height].map((v) => 2 * Math.round((v * height) / clip.height / 2));
      const from = clip.offset;
      const cuts = clip.project ? [...new Set(clip.project.clips.filter((c) => c.type !== 'text' && c.type !== 'audio').map((c) => c.startTime - from))] : [];
      const wide = clip.duration;
      const parts = cuts.length > 3 ? cuts : Array.from({ length: most }, (_, i) => (i * wide) / most);
      if (!clip.video) {
        const edges = [...new Set([0, ...parts.filter((t) => t > 0.3 && t < wide - 0.3), wide])].sort((a, b) => a - b);
        const middles = edges.slice(1).map((b, i) => Math.round(((edges[i] + b) / 2) * 10) / 10);
        const some = middles.filter((_, i) => i % Math.ceil(middles.length / most) === 0);
        const pictures = await drawStills(clip.project, some.map((t) => t + from), { width: size[0], height: size[1] }, signal);
        return { width: size[0], height: size[1], duration: wide, frames: some.map((t, i) => ({ t, jpeg: pictures[i].toString('base64') })) };
      }
      const best = pickFrames(await scan(clip.video, wide, signal), parts, wide, most);
      const frames = await inParallel(best, 4, async ({ t }) => {
        const args = ['-nostdin', '-v', 'error', '-ss', String(t), '-i', clip.video, '-map', '0:v:0', '-frames:v', '1', '-vf', `scale=${size[0]}:${size[1]},format=yuvj420p`, '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', 'pipe:1'];
        return { t: Math.round(t * 100) / 100, jpeg: (await picture(args, `ภาพที่ ${t} วิ`, signal)).toString('base64') };
      });
      return { width: size[0], height: size[1], duration: wide, frames };
    },

    /** ภาพตัวอย่างของปก ยังไม่เขียนไฟล์ */
    async cover(file, look, height, signal) {
      const { cover } = readPlan({ cover: look });
      const made = await drawCover(await open(file), cover, height, signal);
      return { ...made, jpeg: made.jpeg.toString('base64') };
    },

    /** ให้ AI ในเครื่องร่างช่องที่ยังว่าง · captions = ที่กรอกไว้แล้ว → { captions, note } */
    async write(file, captions) {
      const { clip, sheet } = await study(file);
      const texts = textsOf(clip.project).map((t) => t.content.replace(/\s*\n\s*/g, ' '));
      if (clip.kind !== 'affiliate' && !texts.length) return { captions, note: 'ในคลิปไม่มีข้อความให้ AI อ่าน เขียนเองได้เลย' };
      const filledIn = { ...captions };
      const about = { name: sheet.product?.name ?? clip.base.replace(/_/g, ' '), link: sheet.product?.link, texts };
      return { note: await writeMissing(filledIn, { kind: clip.kind, about, wanted: NEEDED[clip.kind] }), captions: filledIn };
    },

    /** ทำปกและแคปชันตามแผน แล้วเขียนลงโฟลเดอร์ของคลิป → รายงานเดียวกับ look พร้อม files และ postdesk */
    async save(file, given, signal) {
      const plan = readPlan(given);
      const seen = await study(file, plan);
      const { clip, credits, songs, sheet, written } = seen;
      const own = partsOfPlan(plan);
      const captions = finish({ ...written, ...sheet.captions, ...own }, seen);
      const skipped = Object.keys(own).filter((p) => own[p] === false);
      const files = [];
      const notes = [];

      let cover = null;
      if (plan.cover) {
        const made = await drawCover(clip, plan.cover, null, signal);
        notes.push(...made.notes);
        const stem = clip.kind === 'affiliate' ? 'Cover' : `${clip.base}_Cover`;
        cover = put(nextFile(clip, [clip.saveDir], stem, 'jpg', isCover), made.jpeg);
        files.push(cover);
      }
      const problems = review(captions, seen, skipped);
      const wrote = Object.values(own).some((v) => v !== '') || (!seen.captionFile && Object.values(captions).some(Boolean)) || credits.some((c) => Object.keys(CHANNELS).some((p) => written[p] && !hasCredit(written[p], c)));
      if (wrote) {
        const facts = [
          `วิดีโอ: ${clip.video ? path.basename(clip.video) : 'ยังไม่ได้ Export'}`,
          `ปก: ${cover ?? seen.covers[0]?.file ? path.basename(cover ?? seen.covers[0].file) : 'ยังไม่มี'}`,
          ...songs.map((s) => `เพลง: ${s.name}${s.ai ? ` (AI: ${s.ai})` : ''}${s.credit ? ' · ใส่เครดิตในแคปชันแล้ว' : ''}`),
          ...(sheet.product ? [`ลิงก์ Shopee: ${sheet.product.link || '-'}`, ...(sheet.product.lazada ? [`ลิงก์ Lazada: ${sheet.product.lazada}`] : [])] : []),
        ];
        const name = clip.kind === 'affiliate' ? `${String(clip.number).padStart(3, '0')} ${sheet.product?.name ?? clip.base.replace(/^\d+_|_\d+x\d+$/g, '').replace(/_/g, ' ')}` : clip.base.replace(/_/g, ' ');
        const link = sheet.product?.link || /https?:\/\/s\.shopee\S+/.exec(captions.pinned ?? '')?.[0];
        const text = writeCaptions({ name, kind: clip.kind, facts, todo: seen.todo, captions, link });
        const stem = clip.kind === 'affiliate' ? 'Post_Caption' : `${clip.base}_Caption`;
        const targets = nextFile(clip, clip.dirs, stem, 'md', isCaption);
        put(targets, text);
        files.push(...targets);
      }
      const desk = clip.kind === 'affiliate' && files.length ? await updatePostDesk(clip.number) : null;
      const report = brief(seen);
      return { ...report, notes: [...report.notes, ...notes], cover: cover ?? report.cover, captionFile: wrote ? files.at(-1) : report.captionFile, captions, problems, files, postdesk: desk };
    },

    updatePostDesk,

    /** สำหรับ "ปิดงาน": เพลงในโปรเจกต์ที่ยังไม่ได้เซฟ → { songs, credits, todo } */
    async songNotes(project, kind = 'affiliate') {
      const songs = await songsOf(project);
      return { songs, credits: [...new Set(songs.map((s) => s.credit).filter(Boolean))], todo: todoOf({ kind, project }, songs) };
    },
  };
}
