// ============================================================
// เริ่มคลิปใหม่ให้ถูกที่: บอกชนิดกับชื่อเรื่อง แล้วแอปหาเลขถัดไป ตั้งชื่อไฟล์ และสร้างโฟลเดอร์งานกับโฟลเดอร์ Export
// กติกาชื่อและโฟลเดอร์มาจากเอกสารบน NAS (.agents/skills) ถ้าเปลี่ยนที่นั่นต้องแก้ที่นี่ด้วย
//   short      <ทริป>/02_Shorts_9x16/<หมวด>/Short_NN_<ชื่อ>_v1   เลข Short นับต่อกันทุกทริป
//   long       <ทริป>/01_Long_16x9/<ชื่อ>_v1
//   review     02_Affiliate_Reviews/<NNN>_<ชื่อ>/<NNN>_<ชื่อ>_9x16_v1   NNN = ลำดับในชีต
//   animation  05_Animation/<หมวด>/<NNN>_<ชื่อ>/<NNN>_<ชื่อ>_9x16_v1   NNN นับต่อกันทุกหมวด
// ไม่ทับ ไม่ย้าย ไม่ลบไฟล์ที่มีอยู่
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { nextVersion, productDir, safeFolderName } from './finishJob.mjs';
import { createProjectFile, writeFileAtomic } from './projectFile.mjs';
import { entries, filesIn, isOld, isShorts, LONG, shortNumber, SHORTS } from './shorts.mjs';
import { highestVersion, namesIn, OLD_VERSIONS, splitVersion } from './versions.mjs';

const EXT = '.cutpro.json';
const TRIPS = '01_Travel_Vlog';
const REVIEWS = '02_Affiliate_Reviews';
const ANIMATION = '05_Animation';
const HELD = 24 * 3600 * 1000; // เลขที่ให้ไปแล้วแต่ยังไม่มีไฟล์ กันไว้ให้หนึ่งวัน แชตสองห้องจะได้ไม่ได้เลขเดียวกัน
const SIZES = { '9x16': [1080, 1920], '16x9': [1920, 1080] };
export const KINDS = { short: 'คลิปสั้นของทริป', long: 'คลิปยาวของทริป', review: 'รีวิวสินค้า', animation: 'แอนิเมชัน' };

const nfc = (s) => String(s ?? '').normalize('NFC');
/** เทียบชื่อโดยไม่สนตัวพิมพ์ เว้นวรรค ขีด และขีดล่าง */
const flat = (s) => nfc(s).toLowerCase().replace(/[\s_.-]+/g, '');
const dateOf = (name) => /^\d{4}-\d{2}-\d{2}(?:-\d{2}){0,2}(?!\d)/.exec(name)?.[0] ?? null;
const pad = (n, size) => String(n).padStart(size, '0');
const list = (names) => names.map((n) => `- ${n}`).join('\n');
/** ชื่อเรื่อง → ส่วนหนึ่งของชื่อไฟล์ เหลือแค่ตัวอักษร ตัวเลข ขีด และจุดในเลขทศนิยม */
const slugOf = (name) =>
  splitVersion(nfc(name).trim().replace(/(\.cutpro)?\.json$/i, ''))[0].replace(/[^\p{L}\p{M}\p{N}.-]+|(?<!\d)\.|\.(?!\d)/gu, '_').replace(/_{2,}/g, '_').replace(/^[_-]+|[_-]+$/g, '');

async function foldersIn(dir) {
  return (await entries(dir)).filter((e) => e.isDirectory() && !isOld(e.name)).map((e) => ({ name: nfc(e.name), dir: path.join(dir, e.name) }));
}
const isVideo = (e) => e.isFile() && /\.(mp4|mov|m4v)$/i.test(e.name);

/** projectsDir, exportsDir, rawDir = 02_Projects, 04_Exports และ 01_Raw_Footage บน NAS · file = ที่จดเลขที่ให้ไปแล้ว */
export function createNewClips({ projectsDir, exportsDir, rawDir, getProduct, sheetConfigured, file }) {
  // ---------- เลขที่ให้ไปแล้ว ----------

  const readGiven = () => {
    let all = [];
    try {
      all = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      /* ยังไม่เคยให้ */
    }
    return all.filter((g) => Date.now() - g.at < HELD);
  };
  const keepGiven = (one) => writeFileAtomic(file, JSON.stringify([...readGiven().filter((g) => g.file !== one.file), one]));

  // ---------- ทริป ----------

  /** <กลุ่ม>/<ปี>/<ทริป> ใหม่สุดก่อน */
  async function tripsIn(root) {
    const years = (await foldersIn(path.join(root, TRIPS))).filter((f) => /^\d{4}$/.test(f.name));
    const all = (await Promise.all(years.map((y) => foldersIn(y.dir)))).flat();
    return all.sort((a, b) => (a.name < b.name ? 1 : -1));
  }
  async function trips() {
    const [projects, footage] = await Promise.all([tripsIn(projectsDir), tripsIn(rawDir).catch(() => [])]);
    const sorted = await Promise.all(projects.map(async (t) => ({ ...t, sorted: (await foldersIn(t.dir)).some((f) => f.name === LONG || isShorts(f.name)) })));
    return { projects: sorted, footage };
  }

  /** ชื่อหรือวันที่ที่พิมพ์มา → { name, dir, isNew, note } */
  async function findTrip(asked, english) {
    const { projects, footage } = await trips();
    const key = flat(path.basename(nfc(asked)));
    if (!key) throw new Error('บอกทริปด้วย เป็นชื่อหรือวันที่ก็ได้');
    const exact = projects.find((t) => flat(t.name) === key);
    if (exact) return exact;
    const named = slugOf(english).replace(/^[\d-]+_/, '');
    const fresh = (date) => {
      const name = `${date}_${named}`;
      const sameDay = projects.find((t) => t.sorted && dateOf(t.name) === date);
      return projects.find((t) => flat(t.name) === flat(name)) ?? {
        name, dir: path.join(projectsDir, TRIPS, date.slice(0, 4), name), isNew: true,
        note: sameDay && `มีโฟลเดอร์งานของวันเดียวกันอยู่แล้วคือ ${sameDay.name} ถ้าเป็นทริปเดียวกันให้ใช้โฟลเดอร์นั้น`,
      };
    };
    const choose = (some) => {
      const tidy = some.filter((t) => t.sorted); // โฟลเดอร์แบบเก่าหรือของใช้ร่วมไม่มีโฟลเดอร์คลิปยาวและ Shorts
      const left = tidy.length ? tidy : some;
      if (left.length === 1) return left[0];
      throw new Error(`"${asked}" ตรงกับหลายทริป บอกชื่อให้ชัดขึ้น\n${list(left.map((t) => t.name))}`);
    };
    const raw = footage.filter((t) => flat(t.name).includes(key));
    const own = projects.filter((t) => flat(t.name).includes(key));
    const date = raw.length === 1 ? dateOf(raw[0].name) : dateOf(path.basename(nfc(asked)));
    if (named && date) return fresh(date);
    if (own.length) return choose(own);
    if (raw.length > 1) throw new Error(`"${asked}" ตรงกับฟุตเทจหลายทริป บอกชื่อให้ชัดขึ้น\n${list(raw.map((t) => t.name))}`);
    if (raw.length) {
      const same = projects.filter((t) => dateOf(t.name) === date);
      if (same.length) {
        const trip = choose(same);
        return { ...trip, note: `ฟุตเทจ ${raw[0].name} ใช้โฟลเดอร์งาน ${trip.name} เพราะวันที่ตรงกัน` };
      }
    }
    if (raw.length || date) throw new Error(`ทริป ${raw[0]?.name ?? asked} ยังไม่มีโฟลเดอร์งาน ตั้งชื่อทริปเป็นภาษาอังกฤษด้วย เช่น Doi_Suthep`);
    throw new Error(`ไม่พบทริป "${asked}" ทริปล่าสุดคือ\n${list([...projects.slice(0, 8), ...footage.slice(0, 4)].map((t) => t.name))}`);
  }

  /** โฟลเดอร์ Export ของทริป · ทริปที่วางวิดีโอไว้ในโฟลเดอร์ทริปเลย ใช้แบบเดิมต่อ แอปจะได้หาวิดีโอรุ่นก่อนเจอ */
  async function exportOf(trip, ...inside) {
    const dir = path.join(exportsDir, TRIPS, trip.name);
    const there = await entries(dir);
    const sorted = there.some((e) => e.isDirectory() && (e.name === LONG || isShorts(e.name)));
    if (!sorted && there.some(isVideo)) return { dir, note: 'วิดีโอของทริปนี้อยู่ในโฟลเดอร์ทริปโดยไม่แยกโฟลเดอร์ย่อย คลิปใหม่จึงใช้ที่เดียวกัน' };
    return { dir: path.join(dir, ...inside) };
  }

  // ---------- เลข Short ----------

  /** เลขมากสุดของช่อง นับจากไฟล์งาน วิดีโอที่ Export รุ่นเก่า และเลขที่ให้ไปแล้ว */
  async function lastShort() {
    const count = async (trip) => {
      const inside = await entries(trip.dir);
      const loose = inside.filter((e) => e.isFile()).map((e) => ({ name: e.name }));
      const files = await Promise.all(inside.filter((e) => e.isDirectory() && isShorts(e.name)).map((e) => filesIn(path.join(trip.dir, e.name))));
      return Math.max(0, ...[...loose, ...files.flat()].map((f) => shortNumber(f.name)));
    };
    const all = [...(await tripsIn(projectsDir)), ...(await foldersIn(path.join(exportsDir, TRIPS)))];
    return Math.max(0, ...(await Promise.all(all.map(count))), ...readGiven().map((g) => shortNumber(path.basename(g.file))));
  }
  /** หมวดของคลิปสั้นที่ช่องใช้อยู่ · 00_ เป็นของใช้ร่วม ไม่ใช่หมวด */
  async function categories() {
    const all = await Promise.all((await tripsIn(projectsDir)).map(async (t) => (await foldersIn(path.join(t.dir, SHORTS))).map((f) => f.name)));
    return [...new Set(all.flat())].filter((name) => /^\d{2}_/.test(name) && !name.startsWith('00_')).sort();
  }
  const pick = (asked, names, what) => {
    const key = flat(asked);
    const found = key ? names.filter((n) => flat(n).includes(key)) : [];
    if (found.length === 1) return found[0];
    throw new Error(`${key ? `ไม่รู้ว่า${what} "${asked}" คืออันไหน` : `บอก${what}ด้วย`} ที่มีคือ\n${list(names)}`);
  };

  // ---------- วางแผนของแต่ละชนิด → { base, dir, exportDir, version, tag, notes } ----------

  async function planShort({ trip: asked, tripName, category, name }) {
    const trip = await findTrip(asked, tripName);
    const root = path.join(trip.dir, SHORTS);
    const given = slugOf(name);
    const number = shortNumber(given);
    const slug = given.replace(/^Short(?:[_-]+\d*_?|\d+_?)/i, '');
    if (!slug) throw new Error('ตั้งชื่อเรื่องของคลิปด้วย');
    const here = trip.isNew ? [] : await filesIn(root);
    const held = readGiven().filter((g) => g.file.startsWith(root + path.sep)).map((g) => ({ name: path.basename(g.file), category: path.relative(root, path.dirname(g.file)) }));
    const made = [...here, ...held].filter((f) => f.name.endsWith(EXT) && shortNumber(f.name)).map((f) => ({ ...f, base: splitVersion(f.name.slice(0, -EXT.length))[0] }));
    // ชื่อเดิมของทริปนี้ใช้เลขเดิม · Short_12_ชื่ออื่น = อีกแบบของเลขเดียวกัน
    const same = made.find((f) => flat(f.base.replace(/^Short[_ -]*\d+_?/i, '')) === flat(slug) && (!number || shortNumber(f.base) === number));
    if (number && !made.some((f) => shortNumber(f.base) === number)) throw new Error(`Short_${pad(number, 2)} ไม่ใช่ของทริปนี้ ใส่แค่ชื่อเรื่อง แอปหาเลขถัดไปให้`);
    const base = same?.base ?? `Short_${pad(number || (await lastShort()) + 1, 2)}_${slug}`;
    const folder = same ? same.category : pick(category, await categories(), 'หมวด');
    const out = await exportOf(trip, SHORTS, folder);
    return { base, dir: path.join(root, folder), exportDir: out.dir, tag: '9x16', notes: [trip.note, out.note] };
  }

  async function planLong({ trip: asked, tripName, name }) {
    const trip = await findTrip(asked, tripName);
    const slug = slugOf(name);
    if (!slug) throw new Error('ตั้งชื่อเรื่องของคลิปด้วย');
    const dir = path.join(trip.dir, LONG);
    // คลิปเดิมที่พิมพ์ชื่อต่างกันแค่ตัวพิมพ์หรือขีด ใช้ชื่อเดิม
    const bases = [dir, path.join(dir, OLD_VERSIONS)].flatMap(namesIn).map(nfc).filter((n) => n.endsWith(EXT)).map((n) => splitVersion(n.slice(0, -EXT.length))[0]);
    const base = bases.find((b) => flat(b) === flat(slug)) ?? slug;
    const out = await exportOf(trip, LONG);
    return { base, dir, exportDir: out.dir, tag: '16x9', notes: [trip.note, out.note] };
  }

  async function planReview({ product, name, wide }) {
    const no = String(product ?? '').trim();
    if (!/^\d+$/.test(no)) throw new Error('ใส่เลขลำดับสินค้า (คอลัมน์ A ในชีต)');
    const nnn = pad(no, 3);
    const roots = [projectsDir, exportsDir].map((dir) => path.join(dir, REVIEWS));
    let [dir, exportDir] = roots.map((root) => productDir(root, nnn));
    const notes = [];
    if (!dir && !exportDir) {
      let title = slugOf(name).replace(new RegExp(`^${nnn}_`), '');
      if (!title && sheetConfigured()) title = safeFolderName((await getProduct(no)).name);
      if (!title) throw new Error('ยังไม่มีโฟลเดอร์ของสินค้านี้ ใส่ชื่อสินค้าภาษาไทยสั้น ๆ ด้วย');
      dir = path.join(roots[0], `${nnn}_${title}`);
    } else if (slugOf(name)) notes.push('สินค้านี้มีโฟลเดอร์อยู่แล้ว จึงใช้ชื่อเดิม');
    dir ??= path.join(roots[0], path.basename(exportDir));
    exportDir ??= path.join(roots[1], path.basename(dir));
    const tag = wide ? '16x9' : '9x16';
    return { base: `${nfc(path.basename(dir))}_${tag}`, dir, exportDir, tag, version: nextVersion([dir, exportDir]), notes };
  }

  const animationGroups = async () => (await foldersIn(path.join(projectsDir, ANIMATION))).filter((f) => /^\d{2}_/.test(f.name)).map((f) => f.name);
  async function planAnimation({ group, name, wide }) {
    const slug = slugOf(name).replace(/^\d{3}_/, '');
    if (!slug) throw new Error('ตั้งชื่อเรื่องของคลิปด้วย');
    const roots = [projectsDir, exportsDir].map((dir) => path.join(dir, ANIMATION));
    const jobs = (await Promise.all(roots.map(async (root) => Promise.all((await foldersIn(root)).map(async (g) => (await foldersIn(g.dir)).map((f) => ({ name: f.name, group: g.name }))))))).flat(2);
    const held = readGiven().filter((g) => g.file.startsWith(roots[0] + path.sep)).map((g) => path.relative(roots[0], g.file).split(path.sep)).map(([own, folder]) => ({ name: folder, group: own }));
    const numbered = [...jobs, ...held].filter((j) => /^\d{3}_/.test(j.name));
    const same = numbered.find((j) => flat(j.name.slice(4)) === flat(slug));
    const folder = same?.name ?? `${pad(Math.max(0, ...numbered.map((j) => Number(j.name.slice(0, 3)))) + 1, 3)}_${slug}`;
    const own = same?.group ?? pick(group, await animationGroups(), 'หมวด');
    const tag = wide ? '16x9' : '9x16';
    const [dir, exportDir] = [path.join(roots[0], own, folder), path.join(roots[1], own, folder, wide ? LONG : SHORTS)];
    // ไฟล์ในโฟลเดอร์แอนิเมชันตั้งชื่อต่างจากโฟลเดอร์ได้ จึงนับเลขจากทุกไฟล์ในนั้นเหมือนโฟลเดอร์สินค้า
    return { base: `${folder}_${tag}`, dir, exportDir, tag, version: nextVersion([dir, exportDir]), notes: [] };
  }

  const planners = { short: planShort, long: planLong, review: planReview, animation: planAnimation };

  /** ชื่อและที่เก็บของคลิปที่จะเริ่ม ยังไม่สร้างอะไร */
  async function plan(asked = {}) {
    if (!Object.hasOwn(planners, asked.kind)) throw new Error(`ชนิดคลิปมี ${Object.entries(KINDS).map(([k, v]) => `${k} (${v})`).join(', ')}`);
    if (!fs.existsSync(projectsDir)) throw new Error('ไม่พบโฟลเดอร์โปรเจกต์บน NAS เชื่อมต่อ Media_Library ก่อน');
    const { base, dir, exportDir, tag, notes, version: own } = await planners[asked.kind](asked);
    const last = own ? own - 1 : highestVersion(base, [dir, exportDir]);
    const latest = last ? await latestFile(dir, base) : null;
    if (last) notes.push(`คลิปนี้มีถึงเวอร์ชัน ${last} แล้ว ไฟล์ใหม่จึงเป็นเวอร์ชัน ${last + 1}${latest ? ` ถ้าจะแก้งานเดิมให้เปิด ${path.basename(latest)}` : ''}`);
    const name = `${base}_v${last + 1}`;
    const [width, height] = SIZES[tag];
    return {
      kind: asked.kind, name, file: path.join(dir, name + EXT), folder: dir, exportFolder: exportDir,
      version: last + 1, latest, width, height, newFolders: [dir, exportDir].filter((d) => !fs.existsSync(d)), notes: notes.filter(Boolean),
    };
  }
  async function latestFile(dir, base) {
    const own = (await entries(dir)).filter((e) => e.isFile() && e.name.endsWith(EXT)).map((e) => [e.name, splitVersion(nfc(e.name).slice(0, -EXT.length))]);
    const [newest] = own.filter(([, [b]]) => b === base).sort((a, b) => b[1][1] - a[1][1]);
    return newest ? path.join(dir, newest[0]) : null;
  }

  const blank = ({ name, width, height }) => ({
    version: 1,
    sequence: { name, width, height, fps: 30 },
    tracks: [['V3', 2], ['V2', 1], ['V1', 0], ['A1', 0], ['A2', 1]].map(([track, order]) => ({ id: track.toLowerCase(), name: track, type: track[0] === 'V' ? 'video' : 'audio', order, muted: false, solo: false, locked: false })),
    clips: [], assets: {}, markers: [], inPoint: null, outPoint: null,
  });

  /** สร้างโฟลเดอร์และจองเลข · withFile = สร้างไฟล์โปรเจกต์ด้วย โดยใช้ไทม์ไลน์ data ถ้ามี ไม่มี = ไทม์ไลน์เปล่า */
  async function make({ withFile = false, data = null, ...asked }) {
    const clip = await plan(asked);
    for (const dir of [clip.folder, clip.exportFolder]) fs.mkdirSync(dir, { recursive: true });
    if (!withFile) {
      keepGiven({ file: clip.file, at: Date.now() });
      return clip;
    }
    const project = data ? { ...data, sequence: { ...data.sequence, name: clip.name } } : blank(clip);
    const text = JSON.stringify(project, null, 2);
    if (!createProjectFile(clip.file, text)) throw new Error(`มีไฟล์ ${path.basename(clip.file)} อยู่แล้ว ลองอีกครั้ง`);
    return { ...clip, data: project, text };
  }
  let before = Promise.resolve(); // ทีละคำขอ สองแชตที่สั่งพร้อมกันจะได้คนละเลข
  const inTurn = (run) => (before = before.then(run, run));

  return {
    plan,
    make: (asked) => inTurn(() => make(asked)),
    lastShort,

    /** สำหรับหน้าต่าง "คลิปใหม่" · footage = ทริปที่มีฟุตเทจแต่ยังไม่มีโฟลเดอร์งาน */
    async options() {
      if (!fs.existsSync(projectsDir)) return { offline: true, trips: [], footage: [], categories: [], groups: [] };
      const [{ projects, footage }, cats, groups] = await Promise.all([trips(), categories(), animationGroups()]);
      const dates = new Set(projects.map((t) => dateOf(t.name)));
      const own = projects.some((t) => t.sorted) ? projects.filter((t) => t.sorted) : projects;
      return { trips: own.map((t) => t.name), footage: footage.filter((t) => dateOf(t.name) && !dates.has(dateOf(t.name))).map((t) => t.name), categories: cats, groups };
    },
  };
}
