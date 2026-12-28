// ============================================================
// หน้างานคลิป: ทุกคลิปบน NAS อยู่ขั้นไหน ใครต้องทำอะไรต่อ (หน้า "งานคลิป" และคำสั่ง ./cutpro clips)
// ดูจากไฟล์จริงทั้งฝั่งโปรเจกต์และฝั่ง Export แผนโพสต์ของช่อง และชีตสินค้า · อ่าน NAS อย่างเดียว
// สิ่งเดียวที่ดูจากไฟล์ไม่ได้คือผู้ใช้ตรวจแล้วหรือยัง ซ่อนคลิปไหน และโพสต์ไหนเป็นของคลิปไหน จำไว้ในเครื่อง (decisions.json)
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CHANNELS, hasCredit, NEEDED, readCaptions } from './captions.mjs';
import { stampOf, timelineOf } from './checkLog.mjs';
import { isCaption, isCover, ownFiles, plainName, PROJECT, VIDEO } from './clipFiles.mjs';
import { inParallel } from './parallel.mjs';
import { parseProject, writeFileAtomic } from './projectFile.mjs';
import { matchPosts, readLog, readPosts } from './posts.mjs';
import { isShorts, LONG, shortNumber, SHORTS } from './shorts.mjs';
import { picture } from './stills.mjs';
import { splitVersion } from './versions.mjs';
import { isScript, scriptVersion } from './voice.mjs';

const TRIPS = '01_Travel_Vlog';
const REVIEWS = '02_Affiliate_Reviews';
const ANIMATION = '05_Animation';
const SOUND = /\.(m4a|mp3|wav|aac|aif|aiff|caf|flac)$/i;
const SPOKEN = /voice|narrat|พากย์|เสียงพูด|บรรยาย/i;
/** ไฟล์ทดลองและอินโทร ซ่อนให้ก่อน ผู้ใช้กดแสดงได้ */
const NOT_CLIPS = /(?:^|[_ -])(?:test|intro|outro|subscribe|transition|logo|ทดลอง|อินโทร)(?:[_ (-]|$)/i;
const RECENT = 30; // วันที่นับว่าเพิ่งลง
const PATIENCE = 20_000; // NAS ไม่ตอบนานกว่านี้ ตอบด้วยข้อมูลครั้งล่าสุดไปก่อน

const nfc = (s) => String(s ?? '').normalize('NFC');
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
const list = async (dir) => {
  try {
    return (await fs.readdir(dir, { withFileTypes: true })).filter((e) => !/^[.@#]/.test(e.name));
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return [];
    throw err; // NAS สะดุด อย่าเข้าใจว่าไม่มีไฟล์
  }
};
const filesIn = (all) => all.filter((e) => e.isFile()).map((e) => e.name);
/** โฟลเดอร์งาน ไม่รวม _Old_Versions และโฟลเดอร์สำรองที่ขึ้นต้นด้วย _ */
const dirsIn = (all) => all.filter((e) => e.isDirectory() && !e.name.startsWith('_')).map((e) => e.name);
const byVersion = (a, b) => b.version - a.version;
/** ชื่อที่อ่านง่าย: Short_12_Night_Market → Short 12 Night Market */
const readable = (base) => nfc(base).replace(/[_\s]+/g, ' ').trim();
const isFinished = (name) => VIDEO.test(name) && !/_PREVIEW\.\w+$/i.test(name) && !/\.rendering-/.test(name);

// ---------- รวมไฟล์เป็นคลิป ----------

/** ไฟล์ในโฟลเดอร์งานหนึ่งคู่ (โปรเจกต์กับ Export) แยกเป็นคลิปตามชื่อ · files = [{ name, dir, side: 'project' | 'export', section }] */
function clipsOf(files) {
  const clips = new Map();
  const clip = (base) => {
    if (!clips.has(base)) clips.set(base, { base, projects: [], videos: [], previews: [], scripts: [], recordings: [], sections: new Set() });
    return clips.get(base);
  };
  const put = (base, kind, f, version, more) => {
    const c = clip(base);
    c[kind].push({ ...f, version: version || 1, ...more });
    c.sections.add(f.section);
  };
  const named = (f) => splitVersion(plainName(f.name).replace(/_PREVIEW$/i, ''));
  for (const f of files) if (f.side === 'project' && PROJECT.test(f.name)) put(named(f)[0], 'projects', f, named(f)[1]);
  /** ชื่อที่ต่อท้ายชื่อคลิป เช่น _1080p หรือ _Export เป็นของคลิปนั้น */
  const ownerOf = (base) => [...clips.keys()].filter((b) => base.startsWith(`${b}_`)).sort((a, b) => b.length - a.length)[0];
  for (const f of files) {
    const [base, version] = named(f);
    if (f.side === 'export' && isFinished(f.name)) {
      const owner = clips.has(base) ? base : ownerOf(base);
      put(owner ?? base, 'videos', f, version, { exact: !owner || owner === base });
    } else if (VIDEO.test(f.name) && /_PREVIEW\.\w+$/i.test(f.name) && clips.has(base)) put(base, 'previews', f, version);
  }
  for (const f of files) {
    if (f.side !== 'project' || !isScript(nfc(f.name))) continue;
    const own = nfc(f.name).replace(/\.[^.]+$/, '').replace(/[ _-]*(?:voice|script|บทพาก|บทพูด|เสียงพาก).*$/i, '');
    const here = [...clips.values()].filter((c) => c.sections.has(f.section)).map((c) => c.base);
    const owner = here.filter((b) => b.startsWith(own) || own.startsWith(b)).sort((a, b) => b.length - a.length)[0];
    put(own ? owner ?? own : owner ?? plainName(f.name), 'scripts', f, scriptVersion(nfc(f.name)));
  }
  for (const c of clips.values()) {
    if (c.scripts.length) c.recordings = files.filter((f) => f.side === 'project' && SOUND.test(f.name) && SPOKEN.test(f.name) && c.scripts.some((s) => s.dir === f.dir));
    for (const kind of ['projects', 'videos', 'previews', 'scripts']) c[kind].sort(byVersion);
  }
  return [...clips.values()];
}

/** ปกและแคปชันของคลิป ดูข้างวิดีโอก่อน ไม่มีค่อยดูข้างไฟล์โปรเจกต์ */
function kitOf(clip, files, clips) {
  const bases = clips.filter((c) => [...c.sections].some((s) => clip.sections?.has(s))).map((c) => c.base);
  const find = (fits) => {
    for (const side of ['export', 'project']) {
      const sections = clip.kind === 'review' || clip.kind === 'animation' ? null : clip.sections;
      const here = files.filter((f) => f.side === side && (!sections || sections.has(f.section)));
      const [best] = ownFiles({ base: clip.base, kind: sections ? '' : 'affiliate' }, here.map((f) => f.name), fits, bases);
      if (best) return { ...here.find((f) => f.name === best.name), version: best.version };
    }
    return null;
  };
  return { cover: find(isCover), caption: find((n) => isCaption(n) && !/instructions/i.test(n)) };
}

export function createClips({ root, projectsDir, exportsDir, cacheDir, checks, sheet, drawProject, creditsOf = async () => [] }) {
  mkdirSync(cacheDir, { recursive: true });
  const saved = (name, empty) => {
    try {
      return JSON.parse(readFileSync(path.join(cacheDir, name), 'utf8'));
    } catch {
      return empty;
    }
  };
  const keep = (name, value) => writeFileAtomic(path.join(cacheDir, name), JSON.stringify(value));
  /** reviewed = { id: ลายนิ้วมือของสิ่งที่ตรวจ } · hidden = { id: true หรือ false (ให้แสดงทั้งที่ชื่อเหมือนไฟล์ทดลอง) } · posts = { เรื่อง: id หรือ null } · kept = { id: วิดีโอที่ตรวจไม่ผ่านแต่ผู้ใช้ให้ใช้ตามเดิม } */
  const decisions = { reviewed: {}, hidden: {}, posts: {}, kept: {}, ...saved('decisions.json', {}) };

  // ---------- อ่านไฟล์ข้างใน จำไว้ตามขนาดและเวลาแก้ ----------

  const facts = new Map(Object.entries(saved('facts.json', {})));
  async function factsOf(file, read) {
    const stat = await fs.stat(file);
    const stamp = stampOf(stat);
    let known = facts.get(file);
    if (known?.stamp !== stamp) {
      known = { stamp, ...(await read(file).catch((err) => ({ error: err instanceof SyntaxError ? 'เนื้อไฟล์ไม่ครบ' : err.code ?? err.message }))) };
      if (!known.error) facts.set(file, known);
    }
    return { ...known, size: stat.size, at: Math.round(stat.mtimeMs) };
  }
  const readProject = async (file) => {
    const { sequence, tracks, clips, assets, inPoint, outPoint } = parseProject((await fs.readFile(file)).toString('utf8'));
    const used = new Set(clips.filter((c) => c.enabled !== false).map((c) => c.assetId));
    const end = clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    return {
      width: sequence.width, height: sequence.height, duration: Math.round(((outPoint ?? end) - (inPoint ?? 0)) * 10) / 10,
      voice: Object.values(assets).some((a) => used.has(a.id) && (a.voice || (a.mediaType === 'audio' && SPOKEN.test(path.basename(a.path))))),
      timeline: timelineOf({ tracks, clips, assets }), empty: !clips.length, credits: await creditsOf({ tracks, clips, assets }),
    };
  };
  const readCaption = async (file) => {
    const captions = readCaptions((await fs.readFile(file)).toString('utf8'));
    const text = [captions.title, captions.youtube, captions.facebook, captions.tiktok].filter(Boolean).join('\n').slice(0, 600);
    const channels = Object.fromEntries(Object.entries(captions).filter(([part]) => CHANNELS[part]));
    return { text, title: captions.title ?? '', channels, parts: Object.keys(captions), hash: md5(JSON.stringify(captions)) };
  };

  const readWords = async (file) => ({ text: (await fs.readFile(file)).toString('utf8').slice(0, 600) });

  // ---------- เดินดูโฟลเดอร์ ----------

  /** ไฟล์ในโฟลเดอร์ และในโฟลเดอร์ย่อยที่ into(ชื่อ) บอกว่าให้ลงไปดู */
  async function look(dir, side, into, section = '') {
    const all = await list(dir);
    const own = filesIn(all).map((name) => ({ name, dir, side, section }));
    const deeper = await Promise.all(dirsIn(all).filter((name) => into(name, section)).map((name) => look(path.join(dir, name), side, into, section ? `${section}/${name}` : name)));
    return [...own, ...deeper.flat()];
  }
  const pairs = (projects, exports) => {
    const both = new Map();
    for (const [side, dirs] of [['project', projects], ['export', exports]]) for (const d of dirs) both.set(nfc(d.name), { ...both.get(nfc(d.name)), [side]: d.dir });
    return [...both].map(([name, dirs]) => ({ name, ...dirs }));
  };
  const under = async (dir) => dirsIn(await list(dir)).map((name) => ({ name, dir: path.join(dir, name) }));
  const inside = async ({ project, export: out }, into) => (await Promise.all([project && look(project, 'project', into), out && look(out, 'export', into)])).flat().filter(Boolean);

  async function tripClips() {
    const years = (await under(path.join(projectsDir, TRIPS))).filter((d) => /^\d{4}$/.test(d.name));
    const trips = pairs((await Promise.all(years.map((y) => under(y.dir)))).flat(), await under(path.join(exportsDir, TRIPS)));
    // คลิปยาวอยู่ใน 01_Long_16x9 ตรง ๆ โฟลเดอร์ข้างในเป็นชิ้นส่วน ส่วน Shorts แยกตามหมวดอีกหนึ่งชั้น
    const into = (name, section) => (section ? isShorts(section) : name === LONG || isShorts(name));
    const logs = [];
    const all = await Promise.all(trips.map(async (trip) => {
      const files = await inside(trip, into);
      logs.push(...files.filter((f) => /posting.*\.md$/i.test(f.name)).map((f) => path.join(f.dir, f.name)));
      const clips = clipsOf(files);
      return clips.map((c) => {
        const sections = [...c.sections];
        const kind = sections.some((s) => isShorts(s.split('/')[0])) || shortNumber(c.base) || /9[x:]16|vertical/i.test(c.base) ? 'short' : 'long';
        const clip = { ...c, id: `trip/${trip.name}/${nfc(c.base)}`, kind, name: readable(c.base), place: trip.name, number: null };
        return { ...clip, ...kitOf(clip, files, clips) };
      });
    }));
    return { clips: all.flat(), logs };
  }

  /** โฟลเดอร์ NNN_ชื่อ หนึ่งโฟลเดอร์ = หนึ่งคลิป */
  async function numbered(kind, project, exported, into, place) {
    const [own, out] = (await Promise.all([under(project), under(exported)])).map((dirs) => dirs.filter((d) => /^\d{3}_/.test(d.name)));
    const no = (d) => d.name.slice(0, 3);
    // ชื่อโฟลเดอร์สองฝั่งไม่ตรงกันแต่เลขเดียวกัน คือคลิปเดียวกัน · เลขเดียวกันหลายโฟลเดอร์ในฝั่งเดียว แยกตามชื่อ
    const shared = new Set([own, out].flatMap((dirs) => dirs.map(no).filter((n, i, all) => all.indexOf(n) !== i)));
    const folders = pairs(own, out.map((d) => ({ ...d, name: shared.has(no(d)) ? d.name : own.find((o) => no(o) === no(d))?.name ?? d.name })));
    return Promise.all(folders.map(async (folder) => {
      const files = await inside(folder, into);
      const all = clipsOf(files.filter((f) => !f.section.startsWith('04_Voice')));
      // ไฟล์ที่ใช้ชื่อของโฟลเดอร์ฝั่ง Export นับรวมกับไฟล์ชื่อเดียวกันของฝั่งโปรเจกต์
      const theirs = nfc(path.basename(folder.export ?? ''));
      if (folder.project && theirs && theirs !== folder.name) {
        for (const c of all.filter((x) => x.base.startsWith(theirs))) {
          const twin = all.find((x) => x !== c && x.base === folder.name + c.base.slice(theirs.length));
          if (!twin) continue;
          for (const key of ['projects', 'videos', 'previews', 'recordings']) twin[key] = [...(twin[key] ?? []), ...(c[key] ?? [])].sort(byVersion);
          all.splice(all.indexOf(c), 1);
        }
      }
      // มีทั้งแนวตั้งและแนวนอน: ใช้แนวตั้งเป็นตัวหลัก · ไฟล์เสริม เช่น _extra ไม่ใช่ตัวหลัก
      const rank = (c) => (c.projects.length ? 4 : 0) + (c.videos.length ? 2 : 0) + (/16x9/i.test(c.base) ? 0 : 1) - (/_extra$/i.test(c.base) ? 4 : 0);
      const [main, ...others] = all.filter((c) => c.projects.length || c.videos.length).sort((a, b) => rank(b) - rank(a));
      const number = Number(folder.name.slice(0, 3));
      const clip = {
        base: folder.name, projects: [], videos: [], previews: [], recordings: [], ...main, id: `${kind}/${shared.has(no(folder)) ? folder.name : no(folder)}`, kind, number,
        name: `${folder.name.slice(0, 3)} ${readable(folder.name.slice(4))}`, place, others: others.map((c) => c.base).filter((b) => !/_extra$/i.test(b)),
        scripts: files.filter((f) => f.side === 'project' && !f.section && (isScript(nfc(f.name)) || /^Script_v\d+\.md$/i.test(f.name))).map((f) => ({ ...f, version: scriptVersion(f.name) || 1 })).sort(byVersion),
        recordings: files.filter((f) => f.side === 'project' && SOUND.test(f.name) && SPOKEN.test(f.name)),
        made: Math.max(0, ...files.filter((f) => /^03_Scripts\//.test(f.section)).map((f) => Number(/\/v(\d+)$/.exec(f.section)?.[1] ?? 0))),
      };
      return { ...clip, ...kitOf(clip, files, []), folders: [folder.project, folder.export].filter(Boolean) };
    }));
  }
  const reviewClips = () => numbered('review', path.join(projectsDir, REVIEWS), path.join(exportsDir, REVIEWS), () => false, 'รีวิวสินค้า');
  async function animationClips() {
    const groups = pairs(await under(path.join(projectsDir, ANIMATION)), await under(path.join(exportsDir, ANIMATION))).filter((g) => /^\d{2}_/.test(g.name));
    const into = (name, section) => (section ? section === '03_Scripts' && /^v\d+$/.test(name) : name === LONG || isShorts(name) || name === '03_Scripts' || name === '04_Voice');
    return (await Promise.all(groups.map((g) => numbered('animation', g.project ?? '', g.export ?? '', into, readable(g.name.slice(3)))))).flat();
  }

  const at = (f) => f && path.join(f.dir, f.name);
  /** อ่าน NAS หนึ่งรอบ → ข้อมูลดิบของทุกคลิป เก็บไว้ใช้ตอน NAS หลุดได้ */
  async function scan() {
    await fs.access(projectsDir);
    const before = facts.size;
    const [trips, reviews, animations, plan] = await Promise.all([tripClips(), reviewClips(), animationClips(), readPosts(root)]);
    const found = [...trips.clips, ...reviews, ...animations].filter((c) => c.projects.length || c.videos.length || c.scripts.length || c.recordings.length || c.made);
    const clips = await inParallel(found, 12, async (c) => {
      const [project, video, preview, script] = [c.projects[0], c.videos[0], c.previews[0], c.scripts[0]];
      const facts = (file, read) => (file ? factsOf(at(file), read) : null);
      const nothing = async () => ({});
      const [own, seen, words] = await Promise.all([facts(project, readProject), facts(video, nothing), facts(c.caption, readCaption)]);
      const [cover, written, recorded] = await Promise.all([facts(c.cover, nothing), facts(script, readWords), Promise.all(c.recordings.map((r) => facts(r, nothing)))]);
      const checked = video && checks.read(at(video), { size: seen.size, mtimeMs: seen.at });
      return {
        id: c.id, kind: c.kind, name: c.name, place: c.place, number: c.number, others: c.others ?? [], made: c.made ?? 0,
        bases: [...new Set([c.base, ...c.videos.map((v) => splitVersion(plainName(v.name))[0])])],
        project: project ? { file: at(project), version: project.version, ...own } : null,
        video: video ? { file: at(video), version: video.exact === false ? null : video.version, size: seen.size, at: seen.at, check: checked && { ok: checked.ok, problems: checked.problems, facts: checked.facts, timelines: checked.timelines, at: checked.at } } : null,
        preview: preview ? at(preview) : null,
        script: script ? { file: at(script), version: script.version, at: written.at, text: written.text } : null,
        recording: recorded.length ? c.recordings.map((r, i) => ({ file: at(r), at: recorded[i].at })).sort((a, b) => b.at - a.at)[0] : null,
        cover: c.cover ? { file: at(c.cover), version: c.cover.version, stamp: cover.stamp, at: cover.at } : null,
        caption: c.caption ? { file: at(c.caption), version: c.caption.version, ...words } : null,
        folders: [...new Set([...(c.folders ?? []), video?.dir, project?.dir ?? script?.dir].filter(Boolean))],
      };
    });
    const log = new Map();
    await Promise.all(trips.logs.map(async (file) => readLog(await fs.readFile(file, 'utf8'), log)));
    if (facts.size !== before) keep('facts.json', Object.fromEntries(facts));
    return { readAt: Date.now(), clips, posts: plan?.posts ?? [], plan: Boolean(plan), log: [...log] };
  }

  // ---------- ข้อมูลครั้งล่าสุด ----------

  let last = saved('last.json', null);
  let running = null;
  /** อ่าน NAS ใหม่ · คำขอที่มาพร้อมกันใช้รอบเดียวกัน · ไม่สำเร็จหรือช้าเกิน = ใช้ข้อมูลครั้งล่าสุด พร้อมเหตุผล */
  async function refresh() {
    running ??= scan()
      .then((found) => {
        last = found;
        keep('last.json', found);
        return null;
      })
      .catch((err) => (existsSync(projectsDir) ? `อ่าน NAS ไม่ครบ (${err.code ?? err.message})` : 'NAS ไม่ได้เชื่อมต่อ'))
      .finally(() => (running = null));
    let timer;
    const late = new Promise((done) => (timer = setTimeout(done, PATIENCE, 'NAS ยังไม่ตอบ')));
    const why = await Promise.race([running, late]);
    clearTimeout(timer);
    if (!last) throw new Error(`${why} และยังไม่เคยมีข้อมูลในเครื่อง เชื่อมต่อ Media_Library แล้วลองใหม่`);
    return why;
  }

  // ---------- บอกขั้นของแต่ละคลิป ----------

  const topicsOf = ({ clips, posts, log }) =>
    matchPosts(
      posts,
      clips.map((c) => ({ id: c.id, kind: c.kind === 'long' ? 'long' : 'short', bases: c.bases, names: [c.name, c.place, ...c.bases], words: `${c.caption?.text ?? ''}\n${c.script?.text ?? ''}` })),
      { decided: decisions.posts, log: new Map(log) }
    );

  const isHidden = (c) => decisions.hidden[c.id] ?? NOT_CLIPS.test(c.name);
  /** สิ่งที่ผู้ใช้ตรวจ: วิดีโอ ไทม์ไลน์ ปก และแคปชัน */
  const videoStamp = (c) => `${c.video.size}-${c.video.at}`;
  const reviewedOf = (c) => ({ video: videoStamp(c), timeline: c.project?.timeline ?? null, cover: c.cover?.stamp ?? null, caption: c.caption?.hash ?? null });

  /** ภาพเล็กทำจากไฟล์ไหน และรุ่นไหน · null = ยังไม่มีอะไรให้ดู */
  function pictureOf({ cover, video, preview, project }) {
    if (cover) return { file: cover.file, key: md5(`${cover.file}:${cover.stamp}`) };
    if (video) return { file: video.file, at: 1.5, key: md5(`${video.file}:${video.at}`) };
    if (preview) return { file: preview, at: 1.5, key: md5(preview) };
    return project && !project.empty && !project.error ? { project, key: md5(`${project.file}:${project.at}`) } : null;
  }

  function rowOf(c, topics, shop, now) {
    const { project, video, script, recording, cover, caption } = c;
    const row = { id: c.id, kind: c.kind, name: c.name, place: c.place, number: c.number, hidden: isHidden(c), picture: pictureOf(c)?.key ?? null, wide: c.kind === 'long' || (project?.width ?? 0) > (project?.height ?? 1), files: { project: project?.file ?? null, video: video?.file ?? null, preview: c.preview, script: script?.file ?? null, recording: recording?.file ?? null, cover: cover?.file ?? null, caption: caption?.file ?? null }, folders: c.folders, notes: [] };
    const note = (text) => row.notes.push(text);
    if (c.others.length) note(`ในโฟลเดอร์นี้มี ${c.others.map(readable).join(', ')} ด้วย`);
    if (project?.error) note(`อ่านไฟล์โปรเจกต์ไม่ได้ (${project.error})`);

    // วิดีโอเก่ากว่างาน: ดูจากเลขก่อน เลขเดียวกันดูจากไทม์ไลน์ที่จดไว้ตอน Export หรือตอนผู้ใช้ตรวจ (เวลาแก้ไฟล์เชื่อไม่ได้ เชื่อมฟุตเทจใหม่ก็เปลี่ยน)
    const reviewed = decisions.reviewed[c.id] ?? null;
    const now_ = video && reviewedOf(c);
    const made = [...(video?.check?.timelines ?? []), ...(reviewed && now_?.video === reviewed.video ? [reviewed.timeline] : [])].filter(Boolean);
    const behind = Boolean(project && video && video.version !== null && (project.version > video.version || (project.version === video.version && made.length && project.timeline && !made.includes(project.timeline))));
    const current = Boolean(video) && !behind;

    // โพสต์
    const posts = topics.flatMap((t) => t.posts.map((p) => ({ ...p, sure: t.sure, at: new Date(`${p.date}T${p.time || '23:59'}:00`).getTime() }))).sort((a, b) => a.at - b.at);
    const some = (status) => posts.filter((p) => p.status === status);
    const [posted, scheduled, planned] = ['posted', 'scheduled', 'planned'].map(some);
    const coming = scheduled.filter((p) => p.at > now);
    const due = scheduled.filter((p) => p.at <= now);
    row.posts = posts.map(({ platform, date, time, status, url, title, sure, note: about, ai }) => ({ platform, date, time, status, url, title, sure, note: about, ai }));
    const unsure = posts.some((p) => !p.sure);
    const ticks = shop?.posted ?? null;
    const channels = ticks ? Object.keys(ticks) : [];
    const ticked = channels.filter((k) => ticks[k]);

    // เสียงพากย์
    const waits = Boolean(script && !project?.voice && !current);
    const voice = project?.voice || (c.kind === 'animation' && recording) ? { state: 'ok', text: 'ครบ' }
      : waits ? { state: 'wait', text: recording ? 'อัดแล้ว ยังไม่วาง' : 'รออัดเสียง' }
        : { state: 'off', text: 'ไม่มี' };

    // ชุดโพสต์ · แคปชันของสินค้าอยู่ในชีตได้ ไม่ต้องมีไฟล์
    const wanted = NEEDED[c.kind === 'review' ? 'affiliate' : c.kind === 'long' ? 'long' : 'short'].filter((p) => p !== 'title' && p !== 'pinned');
    const written = [...(caption?.parts ?? []), ...(shop?.filled ?? [])];
    const lacking = wanted.filter((p) => !written.includes(p));
    const uncredited = Object.keys(caption?.channels ?? {}).filter((p) => (project?.credits ?? []).some((credit) => !hasCredit(caption.channels[p], credit)));
    const missing = [!cover && 'ปก', lacking.length && 'แคปชัน', uncredited.length && !lacking.length && 'เครดิตเพลง'].filter(Boolean);
    row.captions = { wanted: wanted.map((p) => CHANNELS[p]), missing: lacking.map((p) => CHANNELS[p]) };

    const check = video?.check ?? null;
    row.problems = check?.problems ?? [];
    row.kept = check && !check.ok && current ? decisions.kept[c.id] === videoStamp(c) : null; // null = ไม่มีอะไรให้เลือก
    const version = (v) => (v === null ? 'มีแล้ว' : `v${v}`);
    row.cells = {
      edit: project ? { state: current ? 'ok' : 'wait', text: `${video ? '' : 'ร่าง '}v${project.version}` } : video ? { state: 'off', text: 'ทำนอกแอป' } : { state: 'wait', text: c.made ? `กำลังทำ v${c.made}` : 'ยังไม่เริ่ม' },
      voice,
      video: !video ? { state: 'off', text: '–' } : behind ? { state: 'wait', text: `${version(video.version)} รุ่นเก่า` } : check ? { state: check.ok || row.kept ? 'ok' : 'wait', text: `${version(video.version)} ${check.ok ? 'ตรวจผ่าน' : row.kept ? 'ใช้ตามเดิม' : 'มีจุดต้องแก้'}` } : { state: posted.length || scheduled.length || ticked.length ? 'ok' : 'wait', text: version(video.version), sub: 'ยังไม่ได้ตรวจ' },
      kit: missing.length ? { state: video || cover || caption ? 'wait' : 'off', text: !caption && !cover ? (video ? 'ยังไม่มี' : '–') : `ขาด${missing.join('และ')}`, ...(caption && lacking.length && { sub: `${wanted.length - lacking.length} จาก ${wanted.length} ช่องทาง` }) } : { state: 'ok', text: 'ครบ' },
      post: coming.length ? { state: 'ok', at: coming[0].at, timed: Boolean(coming[0].time), text: '', sub: posted.length ? `ลงแล้ว ${posted.length} ที่` : null }
        : due.length ? { state: 'wait', text: 'ถึงเวลาแล้ว', sub: 'แผนยังไม่จดว่าขึ้นแล้ว' }
          : posted.length ? { state: 'ok', text: `ลงแล้ว ${posted.length} ที่`, at: posted.at(-1).at }
            : ticked.length ? { state: ticked.length === channels.length ? 'ok' : 'wait', text: `ลงแล้ว ${ticked.length} จาก ${channels.length} ที่` }
              : planned.length ? { state: 'off', at: planned[0].at, timed: Boolean(planned[0].time), text: 'ในแผน' }
                : c.kind === 'review' && !ticks ? { state: 'off', text: 'ดูในชีต' } : { state: 'off', text: '–' },
    };
    if (posts.length && unsure) row.cells.post.unsure = true;
    if (behind && (scheduled.length || posted.length)) note(`ไฟล์งานเป็น v${project.version} แต่วิดีโอที่${scheduled.length ? 'ตั้งเวลา' : 'ลง'}ไว้คือ ${version(video.version)}`);
    if (due.length && coming.length) note(`${due.length} โพสต์ถึงเวลาแล้ว แต่แผนยังไม่จดว่าขึ้นแล้ว`);
    if (shop?.status) row.status = shop.status;

    row.times = { due: planned.length ? planned[0].at : null, coming: coming[0]?.at ?? due[0]?.at ?? null, posted: posted.at(-1)?.at ?? null, touched: Math.max(...[project, video, script, recording, cover, caption].map((f) => f?.at ?? 0)) };
    row.reviewed = Boolean(reviewed && now_ && Object.keys(now_).every((k) => now_[k] === reviewed[k]));

    // ใครต้องทำอะไรต่อ
    const you = (text, action, more) => ({ who: 'you', text, action, ...more });
    const chat = (text, prompt, action = 'copy') => ({ who: 'chat', text, action, prompt });
    const called = `คลิป "${c.name}"${c.kind === 'review' || c.place === 'รีวิวสินค้า' ? '' : ` (${c.place})`}`;
    const next = () => {
      if (coming.length || due.length) return { who: 'scheduled', text: coming.length ? 'รอถึงเวลา' : 'ดูว่าขึ้นแล้ว', action: null };
      if (posted.length && !planned.length) return { who: 'posted', text: 'ลงแล้ว', action: null };
      if (ticks && ticked.length === channels.length) return { who: 'posted', text: 'ลงแล้ว', action: null };
      if (ticked.length) return you(`โพสต์ที่เหลือ: ${channels.filter((k) => !ticks[k]).map((k) => CHANNELS[k]).join(', ')}`, null);
      if (posted.length) return chat(`ตั้งเวลาที่เหลือ: ${[...new Set(planned.map((p) => p.platform))].join(', ')}`, schedule());
      if (waits && !recording) return you('อัดเสียงตามบท', 'script');
      if (waits && project) return chat('วางเสียงพากย์', `วางเสียงพากย์ที่อัดแล้วลง${called}\n~/cutpro-studio/cutpro voice "${recording.file}" "${project.file}"\nถ้าอัดไว้หลายไฟล์ ใส่ทุกไฟล์ตามลำดับที่อัด เสร็จแล้วส่งลิงก์ให้ดู`);
      if (!project && !video) return chat(recording || c.made ? 'ทำคลิปต่อให้จบ' : 'เริ่มตัด', `ทำ${called} ต่อให้จบ\nโฟลเดอร์งาน: ${c.folders[0]}${script ? `\nบท: ${script.file}` : ''}${recording ? `\nเสียงพากย์: ${recording.file}` : ''}\nเสร็จแล้วส่งให้ดูก่อน ยังไม่ต้องโพสต์`);
      if (project?.empty && !video) return you('ยังเป็นไทม์ไลน์เปล่า', 'open');
      if (!video) return you('ดูร่าง แล้ว Export', 'export', { version: project.version });
      if (behind) return you('แก้หลัง Export', 'export', { version: project.version });
      if (check && !check.ok && !row.kept) return chat('แก้ตามผลตรวจวิดีโอ', `แก้${called} ตามผลตรวจวิดีโอ\nวิดีโอ: ${video.file}${project ? `\nไฟล์โปรเจกต์: ${project.file}` : ''}\n${check.problems.filter((p) => p.level === 'fix').map((p) => `- ${p.text}${p.where.length ? `: ${p.where.join(', ')}` : ''}`).join('\n')}\nบันทึกเป็นเวอร์ชันถัดไป แล้วส่งลิงก์ให้ดู ยังไม่ต้อง Export`);
      if (c.kind === 'review' && !ticks) return { who: 'unknown', text: 'ยังไม่รู้ว่าโพสต์หรือยัง', action: null };
      if (!check) return chat('ตรวจวิดีโอ', `ตรวจวิดีโอของ${called}\n~/cutpro-studio/cutpro check "${video.file}"${project ? ` "${project.file}"` : ''}`, 'check');
      if (missing.length) {
        const doing = [!cover && 'ทำปก', lacking.length && 'เขียนแคปชัน', missing.includes('เครดิตเพลง') && 'ใส่เครดิตเพลงในแคปชัน'].filter(Boolean).join('และ');
        return chat(doing, `${doing}ของ${called}\n~/cutpro-studio/cutpro post "${video.file}"\nทำตามข้อ 5 ใน ~/cutpro-studio/CLAUDE.md แล้วส่งให้ตรวจ ยังไม่ต้องโพสต์`);
      }
      if (!row.reviewed) {
        const changed = reviewed && { video: 'วิดีโอใหม่หลังตรวจ', cover: 'เปลี่ยนปกหลังตรวจ', caption: 'แก้แคปชันหลังตรวจ' }[Object.keys(now_).find((k) => now_[k] !== reviewed[k])];
        return you(changed ? `${changed} ดูอีกครั้ง` : 'ดูครั้งสุดท้าย', 'review');
      }
      if (c.kind === 'review') return you('ตรวจแล้ว โพสต์จาก PostDesk', null);
      return chat('ตั้งเวลาโพสต์', schedule());
    };
    const schedule = () => `ตั้งเวลาโพสต์${called} ตามแผนโพสต์ คลิปนี้ตรวจแล้ว พร้อมโพสต์\nวิดีโอ: ${video?.file}${cover ? `\nปก: ${cover.file}` : ''}${caption ? `\nแคปชัน: ${caption.file}` : ''}${planned.length ? `\nในแผนจดไว้: ${planned.map((p) => `${p.platform} ${p.date} ${p.time}`.trim()).join(' · ')}` : ''}`;
    row.next = next();
    row.group = row.hidden ? 'hidden' : row.next.who;
    if (row.group === 'posted') row.old = now - (row.times.posted ?? row.times.touched) > RECENT * 86_400_000;
    return row;
  }

  const soonest = (a, b, k) => (a.times[k] ?? Infinity) - (b.times[k] ?? Infinity);
  const order = {
    you: (a, b) => soonest(a, b, 'due') || b.times.touched - a.times.touched,
    scheduled: (a, b) => soonest(a, b, 'coming'),
    posted: (a, b) => (b.times.posted ?? b.times.touched) - (a.times.posted ?? a.times.touched),
    unknown: (a, b) => b.times.touched - a.times.touched,
    hidden: (a, b) => b.times.touched - a.times.touched,
  };
  order.chat = order.you;

  /** ทุกคลิปพร้อมขั้น เรียงตามคนที่ต้องทำต่อ · offline = เหตุผลที่ใช้ข้อมูลครั้งล่าสุด (null = เพิ่งอ่าน) */
  function present(offline, now = Date.now()) {
    const topics = topicsOf(last);
    const known = sheet?.known() ?? null;
    const rows = last.clips.map((c) => rowOf(c, topics.filter((t) => t.clip === c.id), c.kind === 'review' ? known?.products[c.number] ?? null : null, now));
    const groups = Object.fromEntries(['you', 'chat', 'scheduled', 'unknown', 'posted', 'hidden'].map((g) => [g, rows.filter((r) => r.group === g).sort(order[g])]));
    const recent = (t) => t.posts.some((p) => now - new Date(p.date).getTime() < 60 * 86_400_000);
    return {
      readAt: last.readAt, offline, plan: last.plan, groups,
      sheet: sheet ? { readAt: known?.readAt ?? null, error: sheet.error() } : null,
      topics: topics.filter(recent).map(({ key, title, kind, posts, clip, sure, why, near = [] }) => ({ key, title, kind, clip, sure, why, near, posts: [...posts].sort((a, b) => `${a.date}${a.time ?? ''}`.localeCompare(`${b.date}${b.time ?? ''}`)).map(({ platform, date, time, status, note }) => ({ platform, date, time, status, note })) })),
    };
  }

  const find = (id) => {
    const clip = last?.clips.find((c) => c.id === id);
    if (!clip) throw new Error('ไม่พบคลิปนี้แล้ว อาจถูกย้ายหรือเปลี่ยนชื่อ กดอ่านใหม่');
    return clip;
  };
  const decide = (kind, id, value) => {
    if (value === undefined) delete decisions[kind][id];
    else decisions[kind][id] = value;
    keep('decisions.json', decisions);
  };

  return {
    /** saved = ตอบจากข้อมูลครั้งล่าสุดทันที ไม่อ่าน NAS (ยังไม่เคยอ่าน = อ่าน) */
    async list({ saved: quick = false } = {}) {
      if (quick && last) return { ...present(null), quick: true };
      const [offline] = await Promise.all([refresh(), sheet?.refresh()]);
      return present(offline);
    },

    /** ผู้ใช้ดูครั้งสุดท้ายแล้ว · จำว่าตรวจฉบับไหน แก้หลังจากนี้แอปขอให้ตรวจใหม่ */
    async review({ id, yes = true }) {
      if (yes) await refresh(); // ที่เห็นบนหน้าจออาจเก่ากว่าไฟล์
      const clip = find(id);
      if (yes && !clip.video) throw new Error('คลิปนี้ยังไม่มีวิดีโอ');
      decide('reviewed', id, yes ? { ...reviewedOf(clip), at: Date.now() } : undefined);
      return present(null);
    },
    /** วิดีโอที่ตรวจไม่ผ่าน ผู้ใช้เลือกไม่แก้ · ผูกกับไฟล์นี้ Export ใหม่เมื่อไรนับตามผลตรวจใหม่ */
    async keep({ id, yes = true }) {
      if (yes) await refresh();
      const clip = find(id);
      if (yes && (!clip.video?.check || clip.video.check.ok)) throw new Error('วิดีโอนี้ไม่มีจุดที่ต้องแก้แล้ว');
      decide('kept', id, yes ? videoStamp(clip) : undefined);
      return present(null);
    },
    hide({ id, hidden }) {
      find(id);
      decide('hidden', id, Boolean(hidden));
      return present(null);
    },
    /** pairs = { เรื่อง: id ของคลิป หรือ null (ไม่มีคลิปในรายการ) } */
    match({ pairs }) {
      for (const [key, id] of Object.entries(pairs ?? {})) {
        if (id !== null) find(id);
        decisions.posts[key] = id;
      }
      keep('decisions.json', decisions);
      return present(null);
    },
    find,
    /** ข้อความในบทพากย์หรือไฟล์แคปชันของคลิป */
    async text({ id, what }) {
      const file = (what === 'script' ? find(id).script : find(id).caption)?.file;
      if (!file) throw new Error('คลิปนี้ยังไม่มีไฟล์นี้');
      return { file, text: (await fs.readFile(file)).toString('utf8') };
    },

    /** ภาพเล็กของคลิป: ปก แล้วเฟรมในวิดีโอ แล้วไทม์ไลน์ → ที่อยู่ไฟล์ JPEG ในเครื่อง · null = คลิปนี้ยังไม่มีภาพ */
    async picture(id, signal) {
      const source = pictureOf(find(id));
      if (!source) return null;
      const place = path.join(cacheDir, 'pictures', `${source.key}.jpg`);
      if (existsSync(place)) return place;
      const tall = 360;
      const { file, at, project } = source;
      const jpeg = project
        ? await drawProject(project.file, Math.min(2, project.duration / 3), tall, signal)
        : await picture(['-nostdin', '-v', 'error', ...(at ? ['-ss', String(at)] : []), '-i', file, '-map', '0:v:0', '-frames:v', '1', '-vf', `scale=-2:${tall}:flags=area,format=yuvj420p`, '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', 'pipe:1'], `ภาพของ ${path.basename(file)}`, signal);
      if (!jpeg.length) return null;
      mkdirSync(path.dirname(place), { recursive: true });
      writeFileAtomic(place, jpeg);
      return place;
    },
  };
}
