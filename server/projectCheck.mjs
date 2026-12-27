// ============================================================
// ตรวจโปรเจกต์ก่อน Export และก่อนที่แชตจะส่งไฟล์ให้ผู้ใช้เปิดดู · อ่านอย่างเดียว ไม่แก้อะไร
//   fix  = จอในแอปหรือไฟล์ที่ Export จะไม่ตรงกับที่ตั้งใจแน่ ๆ
//   look = อาจตั้งใจไว้แล้วก็ได้ ให้ดูอีกที
// ============================================================
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { LOOPS, MOVES, PIECES, resolveTitle, SHAPES } from '../shared/titleScene.mjs';
import { fontsOf, templateOf } from '../shared/titleTemplates.mjs';
import { audibleTracks, isHeard, songName, songsIn } from './music.mjs';
import { extremesOf } from './pictureMotion.mjs';
import { readPictureSize } from './pictureSize.mjs';
import { relinkAssets } from './relink.mjs';

const execFileAsync = promisify(execFile);

const TRANSITIONS = new Set(['none', 'dissolve', 'fade-black', 'fade-white', 'slide-left', 'slide-right']);
/** ช่วงที่ Export ยอมรับ ค่าที่เกินถูกปรับให้อยู่ในช่วงโดยไม่บอก */
const LIMITS = { scale: [10, 400], speed: [0.25, 4], opacity: [0, 100], volume: [0, 200] };
/** ช่องของข้อความที่ต้องเป็นชื่อที่แอปรู้จัก ชื่ออื่นถูกข้ามไปเฉย ๆ */
const NAMED = { boxShape: SHAPES, animIn: MOVES, animInBy: PIECES, animOut: MOVES, animOutBy: PIECES, animLoop: LOOPS };
const THROWAWAY = /^(\/private)?\/(tmp|var\/folders)\//;
const LONG = 180; // คลิปที่ยาวตั้งแต่เท่านี้ (วินาที) ใช้ Marker เป็นบทใน YouTube
const EDGE = 2; // px ที่ภาพขาดได้โดยไม่เห็นเป็นขอบดำ

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
export const seconds = (t) => `${Math.round(t * 100) / 100}`;
const span = ([a, b]) => `${seconds(a)}–${seconds(b)}`;
const endOf = (c) => c.startTime + c.duration;

const probed = new Map(); // ไฟล์เดิมที่ยังไม่เปลี่ยนไม่ต้องเปิดอ่านซ้ำทุกครั้งที่ตรวจ

/** ข้อมูลจริงของไฟล์สื่อ · null = เปิดไม่ได้ */
async function probe({ path: file, mediaType }, { size, mtimeMs }) {
  const stamp = `${size}:${mtimeMs}`;
  const saved = probed.get(file);
  if (saved?.stamp === stamp) return saved.info;
  try {
    const fields = 'format=duration:format_tags:stream=codec_type,duration,width,height,pix_fmt:stream_disposition=attached_pic:stream_tags=rotate:stream_side_data=rotation';
    const [{ stdout }, photo] = await Promise.all([
      execFileAsync('ffprobe', ['-v', 'error', '-show_entries', fields, '-of', 'json', file], { timeout: 30000 }),
      mediaType === 'image' ? readPictureSize(file).catch(() => null) : null,
    ]);
    const { format = {}, streams = [] } = JSON.parse(stdout);
    const picture = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    const turn = Math.abs(Number(picture?.tags?.rotate ?? picture?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0));
    const sideways = turn === 90 || turn === 270;
    const info = {
      duration: Number(format.duration) || 0,
      width: photo?.w ?? (sideways ? picture?.height : picture?.width),
      height: photo?.h ?? (sideways ? picture?.width : picture?.height),
      hasAudio: streams.some((s) => s.codec_type === 'audio'),
      tags: format.tags,
      seeThrough: /a|pal8/.test(String(picture?.pix_fmt ?? '').replace(/^gray/, '')) || /\.(webm|gif)$/i.test(file),
    };
    probed.set(file, { stamp, info });
    return info;
  } catch {
    return null;
  }
}

/** ทำทีละ n งานพร้อมกัน */
async function inParallel(items, n, fn) {
  const out = new Map();
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => {
    while (queue.length) {
      const item = queue.shift();
      out.set(item, await fn(item));
    }
  }));
  return out;
}

/**
 * ภาพของคลิปขาดจากขอบจอมากสุดกี่ px และต้อง scale อย่างน้อยเท่าไรจึงเต็ม · null = เต็มจอ (หรือหมุนอยู่ ไม่เดา)
 * คิดแบบเดียวกับ Export: ย่อให้พอดีจอก่อน แล้วคูณ scale เลื่อนด้วย posX/posY ตัดขอบด้วย crop · ภาพที่ขยับด้วย keyframe ดูตอนที่ขาดมากสุด
 */
export function shortOfFrame(clip, { width: w, height: h }, { width: W, height: H }) {
  const { rotation, cropLeft, cropRight, cropTop, cropBottom } = clip.effects;
  if (!w || !h || Math.abs(rotation || 0) > 0.1) return null;
  const fit = Math.min(W / w, H / h);
  const short = (size, frame, shift, cutBefore, cutAfter) => {
    const from = frame / 2 + shift - size / 2;
    return Math.max(from + (size * (cutBefore || 0)) / 100, frame - from - size * (1 - (cutAfter || 0) / 100));
  };
  const places = extremesOf(clip).map((ef) => {
    const k = (fit * (ef.scale ?? 100)) / 100;
    const [x, y] = [ef.posX || 0, ef.posY || 0];
    return {
      px: Math.max(short(w * k, W, x, cropLeft, cropRight), short(h * k, H, y, cropTop, cropBottom)),
      scale: Math.ceil((Math.max((W + 2 * Math.abs(x)) / w, (H + 2 * Math.abs(y)) / h) / fit) * 100),
    };
  });
  const px = Math.max(...places.map((p) => p.px));
  if (px <= EDGE) return null;
  return { px: Math.round(px), scale: cropLeft || cropRight || cropTop || cropBottom ? null : Math.max(...places.map((p) => p.scale)) };
}

/** 65.2 → "01:05" */
const chapterTime = (t) => {
  const [h, m, s] = [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t + 0.001) % 60].map((n) => String(n).padStart(2, '0'));
  return h === '00' ? `${m}:${s}` : `${Number(h)}:${m}:${s}`;
};

/** Marker ที่เป็นบทของคลิปยาว: มีชื่อ (M1, M2 … คือที่แอปตั้งให้) และอันแรกอยู่ต้นคลิป → [{ time, label, length }] */
function youtubeChapters(markers, end) {
  const named = (Array.isArray(markers) ? markers : [])
    .filter((m) => isNumber(m?.time) && m.time < end && String(m.label ?? '').trim() && !/^M\d+$/.test(m.label))
    .sort((a, b) => a.time - b.time);
  if (end < LONG || !(named[0]?.time < 1)) return [];
  return named.map((m, i) => ({ time: i ? m.time : 0, label: m.label.replace(/\s+/g, ' ').trim(), length: (named[i + 1]?.time ?? end) - m.time }));
}
const chapterLine = (m) => `${chapterTime(m.time)} ${m.label}`;
/** บรรทัดบทของ YouTube จากโปรเจกต์ · น้อยกว่า 3 บทหรือมีบทสั้นกว่า 10 วินาที YouTube ไม่ขึ้นให้ จึงได้ [] */
export function chapterLines({ sequence, clips, markers }) {
  const marks = sequence.width > sequence.height ? youtubeChapters(markers, Math.max(0, ...clips.map(endOf))) : [];
  return marks.length >= 3 && marks.every((m) => m.length >= 10) ? marks.map(chapterLine) : [];
}

/**
 * file = ที่อยู่ของไฟล์โปรเจกต์ · fonts = ชื่อฟอนต์ที่มีในเครื่อง · measure = วัดข้อความ · music = ดู music.mjs (null = ไม่ตรวจเรื่องนั้น)
 * forExport = { range: [เริ่ม, จบ], width, height } เมื่อถามจากหน้า Export: ดูเฉพาะที่จะอยู่ในวิดีโอ และไม่พูดเรื่องรูปแบบของไฟล์
 * → { ok, problems: [{ level, text, reload, where: [{ text, at, song }] }], credits, chapters: บรรทัดบทของ YouTube, summary }
 */
export async function checkProject(project, { file = null, uploadDir, roots, fonts = null, measure = null, music = null, forExport = null }) {
  const found = new Map();
  const credits = [];
  let chapters = [];
  /**
   * where = ข้อความ หรือ { text, at: วินาทีบนไทม์ไลน์, song: ชื่อเพลงที่ให้ผู้ใช้ยืนยันได้ }
   * inExport = สิ่งที่พูดต่างไปในหน้า Export เช่น { text, level } · null = ไม่ต้องพูด
   */
  const say = (level, text, where, inExport) => {
    if (forExport && inExport === null) return;
    const entry = { level, text, where: [], ...(forExport && inExport) };
    const same = found.get(entry.text) ?? entry;
    if (where) same.where.push(typeof where === 'string' ? { text: where } : where);
    found.set(same.text, same);
  };
  const answer = (summary = null) => {
    const problems = [...found.values()].sort((a, b) => (a.level === b.level ? 0 : a.level === 'fix' ? -1 : 1));
    return { ok: !problems.some((p) => p.level === 'fix'), problems, credits, chapters, summary };
  };

  // ---------- โครงไฟล์ ----------
  const { sequence, tracks, assets = {} } = project ?? {};
  let { clips } = project ?? {};
  if (!sequence || !Array.isArray(tracks) || !Array.isArray(clips)) {
    say('fix', 'ไม่ใช่ไฟล์โปรเจกต์ CutPro ต้องมี sequence, tracks (รายการ) และ clips (รายการ)');
    return answer();
  }
  if (Array.isArray(assets)) {
    say('fix', 'assets ต้องเป็น { "id ของไฟล์": { …ข้อมูลไฟล์ } } ไม่ใช่รายการ [ ] แอปจึงหาไฟล์ของคลิปไม่เจอเลย');
    return answer();
  }
  const { width: W, height: H, fps } = sequence;
  if (![W, H, fps].every((v) => isNumber(v) && v > 0)) say('fix', 'sequence ต้องมี width, height และ fps เป็นตัวเลข');
  else if (W % 2 || H % 2) say('fix', `ขนาดภาพ ${W}×${H} ต้องเป็นเลขคู่ทั้งสองด้าน`);

  const trackOf = new Map();
  const orders = new Set();
  for (const t of tracks) {
    if (!t?.id || trackOf.has(t.id)) say('fix', 'id ของแทร็กว่างหรือซ้ำกัน', t?.name ?? t?.id);
    if (t?.type !== 'video' && t?.type !== 'audio') say('fix', 'type ของแทร็กต้องเป็น "video" หรือ "audio" (ข้อความอยู่แทร็ก video)', t?.name ?? t?.id);
    if (!isNumber(t?.order)) say('fix', 'แทร็กไม่มี order (0 = ล่างสุด)', t?.name ?? t?.id);
    else if (orders.has(`${t.type}${t.order}`)) say('look', 'แทร็กชนิดเดียวกันใช้ order ซ้ำกัน ลำดับชั้นภาพจึงไม่แน่นอน', t.name ?? t.id);
    orders.add(`${t?.type}${t?.order}`);
    trackOf.set(t?.id, t);
  }

  const audible = audibleTracks(tracks);
  if (forExport) {
    const { width, height, range } = forExport;
    if (width && height && Math.abs(width / height - W / H) > 0.01) say('fix', `ขนาดที่เลือก (${width}×${height}) คนละสัดส่วนกับงาน (${W}×${H}) ภาพจะมีขอบดำ เลือก Preset ที่ตรงกัน`);
    // เฉพาะคลิปที่จะอยู่ในวิดีโอ
    clips = clips.filter((c) => c.enabled !== false && endOf(c) > range[0] && c.startTime < range[1] && (trackOf.get(c.trackId)?.type === 'audio' ? audible.has(c.trackId) : !trackOf.get(c.trackId)?.muted));
  }

  // ---------- คลิปทีละชิ้น ----------
  const label = (c, more = '') => {
    const name = c.type === 'text' ? c.textStyle?.content : songName(assets[c.assetId]?.name ?? c.name ?? '');
    const text = `${trackOf.get(c.trackId)?.name ?? c.trackId} ที่ ${isNumber(c.startTime) ? seconds(c.startTime) : '?'} วิ ${String(name ?? '').replace(/\s+/g, ' ').slice(0, 44)}`.trim();
    return { text: more ? `${text} ${more}` : text, at: isNumber(c.startTime) ? c.startTime : undefined };
  };
  const ids = new Set();
  const sound = []; // คลิปที่ข้อมูลครบพอจะตรวจต่อได้
  for (const c of clips) {
    const at = label(c);
    if (!c.id || ids.has(c.id)) say('fix', 'id ของคลิปว่างหรือซ้ำกัน เลือกหรือลบชิ้นหนึ่งจะโดนอีกชิ้นไปด้วย', at);
    ids.add(c.id);
    const track = trackOf.get(c.trackId);
    const asset = assets[c.assetId];
    if (!track) say('fix', 'trackId ไม่ตรงกับแทร็กไหน คลิปจึงไม่ขึ้น', at);
    else if (['video', 'image', 'text', 'audio'].includes(c.type) && (track.type === 'audio') !== (c.type === 'audio')) {
      say('fix', 'คลิปเสียงต้องอยู่แทร็ก audio ส่วนวิดีโอ รูปภาพ และข้อความต้องอยู่แทร็ก video', at);
    }
    if (typeof c.enabled !== 'boolean') say('fix', 'ไม่มี enabled: true จอในแอปจะซ่อนคลิปนี้ แต่ Export ยังใส่ให้', at, { text: 'จอในแอปซ่อนคลิปนี้อยู่ แต่ในวิดีโอจะมี' });
    if (!c.effects) say('fix', 'ไม่มี effects หน้าเว็บจะเปิดไม่ขึ้น (อย่างน้อยต้องมี posX, posY, scale, opacity, speed, volume, muted)', at);
    const times = [c.startTime, c.duration, ...(c.type === 'text' ? [] : [c.sourceStart])];
    if (!times.every(isNumber)) say('fix', 'startTime, duration และ sourceStart ต้องเป็นตัวเลข (วินาที)', at);
    else if (c.duration <= 0 || c.startTime < -0.001 || c.sourceStart < -0.001) say('fix', 'เวลาติดลบหรือความยาวเป็นศูนย์', at);
    if (c.type === 'text') {
      if (!c.textStyle) say('fix', 'คลิปข้อความไม่มี textStyle', at);
      else if (!String(c.textStyle.content ?? '').trim()) say('fix', 'คลิปข้อความว่าง ถ้าเป็น "" Export จะเขียนคำว่า Title แทน', at, { text: 'คลิปข้อความว่าง ในวิดีโอจะขึ้นคำว่า Title แทน' });
      const { template } = c.textStyle ?? {};
      if (template && !templateOf(template)) say('fix', `ไม่มีเทมเพลตข้อความชื่อ "${template}" ข้อความจึงได้หน้าตาธรรมดา ดูชื่อที่มีด้วยคำสั่ง cutpro titles`, at);
      for (const [key, names] of Object.entries(NAMED)) {
        const name = c.textStyle?.[key];
        if (name && !names[name]) say('fix', `ไม่มี ${key} ชื่อ "${name}" จึงไม่ทำงาน ใช้ได้: ${Object.keys(names).join(', ')}`, at);
      }
      const missing = fonts && c.textStyle ? fontsOf(resolveTitle(c.textStyle)).filter((f) => !fonts.has(f)) : [];
      for (const font of missing) say('fix', `ไม่มีฟอนต์ "${font}" ในเครื่อง ข้อความจะกลายเป็นฟอนต์ของระบบ`, at);
    } else if (!asset) {
      say('fix', 'assetId ไม่มีอยู่ใน assets คลิปจึงว่าง', at, { text: 'คลิปนี้หาไฟล์ของตัวเองไม่เจอ ในวิดีโอจะว่าง' });
    } else if (c.type === 'audio' ? asset.mediaType === 'image' : asset.mediaType === 'audio') {
      say('fix', `type ของคลิปเป็น "${c.type}" แต่ไฟล์เป็น "${asset.mediaType}"`, at);
    }
    for (const x of [c.transitionIn, c.transitionOut]) {
      if (x && !TRANSITIONS.has(x.type)) say('fix', `ไม่มีทรานซิชันชื่อ "${x.type}" จึงไม่ทำงาน ใช้ได้: ${[...TRANSITIONS].slice(1).join(', ')}`, at);
    }
    const broken = Object.entries(c.keyframes ?? {}).filter(([, list]) => !Array.isArray(list) || !list.every((k) => isNumber(k?.time) && isNumber(k?.value)));
    for (const [key] of broken) say('fix', `keyframes.${key} ต้องเป็นรายการของ { time, value }`, at);
    for (const [key, [min, max]] of Object.entries(LIMITS)) {
      const values = [c.effects?.[key], ...(broken.length ? [] : (c.keyframes?.[key] ?? [])).map((k) => k.value)];
      const v = values.find((x) => x !== undefined && !(isNumber(x) && x >= min && x <= max));
      if (v !== undefined) say('fix', `${key} ต้องอยู่ระหว่าง ${min} ถึง ${max}`, label(c, `(${v})`));
    }
    if (isNumber(W) && c.effects && c.type === 'text' && (Math.abs(c.effects.posX || 0) > W / 2 || Math.abs(c.effects.posY || 0) > H / 2)) {
      say('fix', 'กึ่งกลางของข้อความอยู่นอกจอ (posX และ posY นับจากกลางจอ)', at);
    }
    if (track && c.effects && times.every(isNumber) && c.duration > 0) sound.push(broken.length ? { ...c, keyframes: undefined } : c);
  }

  // ---------- ไฟล์จริง ----------
  const usedIds = [...new Set(sound.filter((c) => assets[c.assetId]?.path).map((c) => c.assetId))];
  const nameOf = (id) => assets[id].name ?? path.basename(assets[id].path);
  const atFile = (id, text) => ({ text, at: Math.min(...sound.filter((c) => c.assetId === id).map((c) => c.startTime)) });
  const stats = await inParallel(usedIds, 8, (id) => fs.promises.stat(assets[id].path).catch(() => null));
  const gone = usedIds.filter((id) => !stats.get(id)?.isFile());
  if (gone.length) {
    const { relinked, offline } = await relinkAssets(gone.map((id) => ({ ...assets[id], id })), { projectFile: file, uploadDir, roots });
    for (const drive of offline) say('fix', `ต่อไดรฟ์ "${drive}" ไม่ได้ ไฟล์ในนั้นจึงยังตรวจไม่ได้`);
    for (const id of gone) {
      if (relinked[id]) {
        say('look', 'ไฟล์ย้ายที่ เปิดในแอปจะหาเจอเอง แต่ Export ด้วยสคริปต์จะข้ามคลิปนี้ ควรแก้ path', atFile(id, `${nameOf(id)} → ${relinked[id]}`), {
          level: 'fix',
          text: 'ไฟล์ย้ายที่แล้ว ถ้า Export ตอนนี้คลิปที่ใช้ไฟล์นี้จะหายไปจากวิดีโอ',
          reload: true,
        });
      } else if (!offline.length) say('fix', 'ไม่พบไฟล์', atFile(id, assets[id].path), { text: 'ไม่พบไฟล์ คลิปที่ใช้ไฟล์นี้จะหายไปจากวิดีโอ' });
    }
  }
  const real = await inParallel(usedIds.filter((id) => !gone.includes(id)), 6, (id) => probe(assets[id], stats.get(id)));
  for (const [id, info] of real) {
    const a = assets[id];
    if (!info) {
      say('fix', 'เปิดไฟล์นี้ไม่ได้ ไฟล์อาจเสียหรือยังคัดลอกไม่เสร็จ', atFile(id, a.path));
      continue;
    }
    if (a.id !== undefined && a.id !== id) say('fix', 'id ในข้อมูลไฟล์ไม่ตรงกับชื่อช่องใน assets', nameOf(id), null);
    if (THROWAWAY.test(a.path)) say('fix', 'ไฟล์อยู่ในโฟลเดอร์ชั่วคราวของเครื่อง จะหายไปเอง ย้ายไปเก็บที่อื่นก่อน', atFile(id, a.path), { level: 'look' });
    if (a.size !== stats.get(id).size) say('look', 'size ไม่ตรงกับไฟล์จริง ถ้าไฟล์ถูกย้าย แอปจะหาไม่เจอ (เอาข้อมูลไฟล์จาก /api/import-paths)', nameOf(id), null);
    let streams = null;
    try {
      streams = new URL(a.streamUrl, 'http://x').searchParams.get('path');
    } catch {}
    if (streams !== a.path) say('fix', 'streamUrl ไม่ชี้ไปที่ไฟล์นี้ จอในแอปจะว่าง (เอาข้อมูลไฟล์จาก /api/import-paths)', nameOf(id), null);
    if (a.mediaType === 'video' && !info.width) say('fix', 'mediaType เป็น "video" แต่ในไฟล์ไม่มีภาพ', nameOf(id));
  }

  for (const c of sound) {
    const info = real.get(c.assetId);
    const a = assets[c.assetId];
    if (!info || a.mediaType === 'image') continue;
    if (c.type === 'audio' && !info.hasAudio) say('fix', 'ไฟล์นี้ไม่มีเสียง', label(c));
    else if (c.type === 'audio' && !a.hasAudio) say('fix', 'hasAudio ของไฟล์นี้เป็น false เสียงจึงไม่ออก', label(c));
    const over = c.sourceStart + c.duration * (c.effects.speed || 1) - info.duration;
    if (info.duration && over > 0.1) {
      say(over > 0.5 ? 'fix' : 'look', `ใช้เลยท้ายไฟล์ ${c.type === 'audio' ? 'เสียงจะเงียบ' : 'ภาพจะค้าง'}ช่วงท้าย`, label(c, `เกิน ${seconds(over)} วิ (ไฟล์ยาว ${seconds(info.duration)})`));
    }
  }

  // ---------- ไทม์ไลน์ ----------
  const shown = sound.filter((c) => c.enabled !== false && !trackOf.get(c.trackId).muted);
  const [start, end] = forExport?.range ?? [0, shown.reduce((m, c) => Math.max(m, endOf(c)), 0)];
  for (const t of tracks) {
    const row = shown.filter((c) => c.trackId === t.id).sort((a, b) => a.startTime - b.startTime);
    row.forEach((c, i) => {
      const next = row[i + 1];
      const over = next ? endOf(c) - next.startTime : 0;
      const kind = t.type === 'audio' ? 'เสียงซ้อนกันบนแทร็กเดียว ได้ยินพร้อมกัน' : next?.type === 'text' ? 'ข้อความซ้อนกันบนแทร็กเดียว เห็นพร้อมกัน' : 'คลิปซ้อนกันบนแทร็กเดียว ชิ้นหลังบังชิ้นแรก';
      if (over > 0.05) say('look', kind, label(next, `ทับ ${seconds(over)} วิ`));
    });
  }

  // เสียงเดิมของวิดีโอเปิดอยู่ และมีคลิปเสียงของไฟล์เดียวกันเล่นช่วงเดียวกันอีกชั้น
  const offset = (c) => c.sourceStart - c.startTime * (c.effects.speed || 1);
  for (const v of shown) {
    if (v.type !== 'video' || v.effects.muted || !assets[v.assetId]?.hasAudio) continue;
    const twin = shown.find((c) => c.type === 'audio' && !c.effects.muted && c.assetId === v.assetId && Math.abs(offset(c) - offset(v)) < 0.1 && Math.min(endOf(c), endOf(v)) - Math.max(c.startTime, v.startTime) > 0.1);
    if (twin) say('fix', 'เสียงซ้อนสองชั้น: คลิปวิดีโอยังไม่ปิดเสียง (effects.muted) ทั้งที่มีคลิปเสียงของไฟล์เดียวกันแล้ว', label(v), { text: 'เสียงซ้อนสองชั้น: คลิปวิดีโอยังไม่ปิดเสียง ทั้งที่มีคลิปเสียงของไฟล์เดียวกันแล้ว' });
  }

  // ป้ายที่แอปใช้กับของที่ตัวเองใส่ ติดมาที่ฟุตเทจ = สคริปต์ติดให้ทุกชิ้น
  const tagged = clips.filter((c) => c.aiTag === 'ai');
  if (tagged.some((c) => c.type !== 'text' && !assets[c.assetId]?.path?.includes('/03_Assets/'))) {
    say('look', 'คลิปติดป้าย aiTag ไว้ ถ้าผู้ใช้กด "ตกแต่งไทม์ไลน์" ข้อความ เพลง และเอฟเฟกต์ที่ติดป้ายจะถูกแทนที่ (ป้ายนี้ของแอป ไม่ต้องใส่)', `${tagged.length} คลิป`, null);
  }

  // ช่วงที่ไม่มีภาพ และช่วงที่ภาพไม่เต็มจอ
  if (isNumber(W) && isNumber(H) && fps > 0) {
    const pictures = shown.filter((c) => (c.type === 'video' || c.type === 'image') && (c.effects.opacity ?? 100) > 0);
    const state = new Map(pictures.map((c) => {
      const info = real.get(c.assetId) ?? assets[c.assetId] ?? {};
      return [c, { c, seeThrough: info.seeThrough, short: shortOfFrame(c, info, sequence) }];
    }));
    const edges = [...new Set([start, end, ...pictures.flatMap((c) => [c.startTime, endOf(c)])])].filter((t) => t >= start && t <= end).sort((a, b) => a - b);
    const black = [];
    const partial = new Map(); // คลิป → ที่ขาด
    for (let i = 0; i + 1 < edges.length; i++) {
      const [from, to] = [edges[i], edges[i + 1]];
      if (to - from < Math.max(0.011, 0.5 / fps)) continue; // Export ปิดช่องที่แคบขนาดนี้ให้เอง
      const mid = (from + to) / 2;
      // ภาพโปร่งใส (โลโก้ สติกเกอร์) ไม่นับเป็นพื้นภาพ
      const layers = pictures.filter((c) => c.startTime <= mid && endOf(c) > mid).map((c) => state.get(c)).filter((x) => !x.seeThrough);
      if (!layers.length) {
        if (black.at(-1)?.[1] === from) black.at(-1)[1] = to;
        else black.push([from, to]);
      } else if (layers.every((x) => x.short)) {
        const best = layers.reduce((x, y) => (y.short.px < x.short.px ? y : x));
        partial.set(best.c, best.short);
      }
    }
    for (const gap of black) say('look', 'ช่วงที่ไม่มีภาพ เห็นเป็นพื้นดำ', { text: `${span(gap)} วิ`, at: gap[0] });
    for (const [c, { px, scale }] of partial) say('look', 'ภาพไม่เต็มจอ เห็นขอบดำ', label(c, `ขาด ${px} px${scale ? ` ต้อง scale ${scale} ขึ้นไป` : ''}`));
  }

  // ---------- ข้อความ ----------
  const texts = shown.filter((c) => c.type === 'text' && String(c.textStyle?.content ?? '').trim());
  const measured = (texts.length && measure && isNumber(W) && isNumber(H) && (await measure(texts, { width: W, height: H }).catch(() => null))) || [];
  measured.forEach(({ lines, wrapped, left, right, top, bottom }, i) => {
    const c = texts[i];
    const cut = [['ซ้าย', -left], ['ขวา', right - W], ['บน', -top], ['ล่าง', bottom - H]].reduce((a, b) => (b[1] > a[1] ? b : a));
    // ขอบของอีโมจิที่วัดได้กว้างกว่าที่เห็นเล็กน้อย
    if (cut[1] > EDGE + (c.textStyle.fontSize ?? 64) / 10) say('fix', 'ตัวอักษรหลุดขอบจอ', label(c, `เลยขอบ${cut[0]} ${Math.round(cut[1])} px`));
    if (wrapped) say('look', 'ข้อความยาวเกินบรรทัด แอปตัดให้เองตรงเครื่องหมาย /', { ...label(c), text: `${trackOf.get(c.trackId).name} ที่ ${seconds(c.startTime)} วิ ${lines.join(' / ')}` });
  });

  // ---------- เพลง ----------
  const songs = songsIn({ tracks, clips: shown, assets });
  const jobs = songs.size && music ? await music.recentJobs(file, H > W) : [];
  for (const [song, c] of music ? songs : []) {
    const used = music.usedIn(jobs, song);
    if (used.length) say('look', 'เพลงซ้ำกับ 3 งานล่าสุด', { text: `${songName(song)} ใช้แล้วใน ${[...new Set(used)].join(', ')}`, at: c.startTime });
    const { known, credit, artist } = music.origin(song, real.get(c.assetId)?.tags);
    if (!known) say('look', 'เพลงที่ยังไม่รู้ที่มา ดูให้แน่ใจว่าใช้ได้ก่อนโพสต์', { text: `${songName(song)}${artist ? ` (${artist})` : ''}`, at: c.startTime, song: songName(song) });
    if (credit && !credits.includes(credit)) credits.push(credit);
  }

  // ---------- บทใน YouTube ----------
  const marks = youtubeChapters(project.markers, end);
  if (W > H && marks.length && !forExport) {
    chapters = marks.map(chapterLine);
    if (marks.length < 3) say('look', 'YouTube ขึ้นบทให้เมื่อมีอย่างน้อย 3 บท', `ตอนนี้มี ${marks.length} บท`);
    for (const m of marks) if (m.length < 10) say('look', 'บทสั้นกว่า 10 วินาที YouTube จะไม่ขึ้นบทให้ทั้งคลิป', { text: `${chapterTime(m.time)} ${m.label} ยาว ${seconds(m.length)} วิ`, at: m.time });
  }

  const { inPoint, outPoint } = project;
  if (isNumber(inPoint) || isNumber(outPoint)) {
    const range = [inPoint ?? 0, outPoint ?? end];
    if (range[0] > 0.05 || range[1] < end - 0.05) say('look', 'ตั้งช่วง In–Out ไว้ Export จากแอปจะได้แค่ช่วงนี้', `${span(range)} จากทั้งหมด ${seconds(end)} วิ`, null);
  }

  const count = (...types) => shown.filter((c) => types.includes(c.type)).length;
  return answer({
    name: sequence.name ?? null,
    width: W,
    height: H,
    fps,
    duration: Math.round((end - start) * 100) / 100,
    pictures: count('video', 'image'),
    texts: count('text'),
    sounds: count('audio'),
  });
}
