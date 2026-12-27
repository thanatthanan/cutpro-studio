// ============================================================
// เปลี่ยนความยาวช็อตบนแทร็กภาพหลัก แล้วเลื่อนทุกอย่างที่เหลือตาม: เสียงของช็อต ภาพแทรก ข้อความ เพลง Marker และค่าที่เปลี่ยนตามเวลา
// ไม่อ่านดิสก์ · ไม่แก้โปรเจกต์ที่ส่งมา คืนฉบับใหม่
// ============================================================
import { r3 } from './draftKit.mjs';
import { isSong } from './music.mjs';
import { tracksUp } from './projectFile.mjs';

export const endOf = (c) => c.startTime + c.duration;
export const speedOf = (c) => Number(c.effects?.speed) || 1;
const NEAR = 0.35; // ของที่จบก่อนจุดตัดไม่เกินเท่านี้ ตั้งใจให้จบพร้อมช็อต
const LAST = 0.05; // ท้ายไฟล์ที่ไม่ใช้

/** ช็อตบนแทร็กภาพหลัก (V1) เรียงตามเวลา */
export function mainShots({ tracks, clips }) {
  const [main] = tracksUp(tracks, 'video');
  return clips.filter((c) => c.trackId === main?.id && c.type !== 'text' && c.enabled !== false).sort((a, b) => a.startTime - b.startTime);
}

/** เสียงที่คู่กับภาพ: ผูกกันไว้ หรือเป็นไฟล์เดียวกันเล่นตรงกัน */
export const isTwin = (sound, picture) =>
  sound.type === 'audio' && picture.type === 'video' &&
  (sound.linkId ? sound.linkId === picture.linkId : sound.assetId === picture.assetId && Math.abs(sound.startTime - picture.startTime) < 0.05 && Math.abs(sound.duration - picture.duration) < 0.05);

/** เวลาเดิม → เวลาใหม่ · shots = [{ start, end, newStart, newEnd }] เรียงตามเวลา */
export function timeMap(shots) {
  const at = (t) => {
    const s = shots.findLast((x) => x.start <= t + 0.001);
    if (!s) return t;
    return t < s.end - 0.001 ? Math.min(s.newStart + Math.max(0, t - s.start), s.newEnd) : s.newEnd + (t - s.end);
  };
  /** เวลาที่ของชิ้นหนึ่งจบ: ชิ้นที่จบพร้อมช็อตยังจบพร้อมช็อต */
  const ending = (t) => {
    const s = shots.findLast((x) => x.start < t - 0.001);
    if (!s) return t;
    const left = s.end - t;
    return left > NEAR ? Math.min(s.newStart + (t - s.start), s.newEnd) : left >= 0 ? s.newEnd - left : s.newEnd - left;
  };
  return { at, ending };
}

/**
 * plan = [{ id: คลิปบน V1, start, end, newStart, newEnd, from: วินาทีเริ่มในไฟล์ }] ครบทุกช็อต
 * → { project, short: [{ name, at, seconds }] เพลงที่หมดก่อนถึงจุดที่ควรจบ }
 */
export function retime(project, plan) {
  const { at, ending } = timeMap(plan);
  const { assets } = project;
  const shots = new Map(plan.map((s) => [s.id, s]));
  const pictures = project.clips.filter((c) => c.type === 'video');
  const footage = (c) => (c.type === 'video' || c.type === 'audio' ? Math.max(0, ((assets[c.assetId]?.duration ?? Infinity) - LAST - c.sourceStart) / speedOf(c)) : Infinity);

  const moved = new Map();
  const place = (c) => {
    if (moved.has(c.id)) return moved.get(c.id);
    const shot = shots.get(c.id);
    const twin = !shot && c.type === 'audio' ? pictures.find((p) => isTwin(c, p)) : null;
    let to;
    if (shot) to = { startTime: shot.newStart, duration: shot.newEnd - shot.newStart, sourceStart: shot.from };
    else if (twin) {
      const own = place(twin);
      to = { startTime: own.startTime, duration: own.duration, sourceStart: c.sourceStart + (own.sourceStart - twin.sourceStart) };
    } else {
      const start = at(c.startTime);
      // เสียงสั้น ๆ และเสียงพากย์ยาวเท่าเดิม เลื่อนอย่างเดียว
      const fixed = c.type === 'audio' && !isSong(assets[c.assetId]);
      const wanted = fixed ? c.duration : ending(endOf(c)) - start;
      to = { startTime: start, duration: Math.min(wanted, Math.max(footage(c), c.duration)), sourceStart: c.sourceStart };
    }
    moved.set(c.id, to);
    return to;
  };
  project.clips.forEach(place);

  // เพลงเดียวกันที่ตัดเป็นท่อนต่อกัน (เปลี่ยนความดังตามบท) ต้องเล่นต่อเนื่องเหมือนเดิม
  const short = [];
  const songs = project.clips.filter((c) => c.type === 'audio' && isSong(assets[c.assetId])).sort((a, b) => a.startTime - b.startTime);
  for (const c of songs) {
    const before = songs.find((x) => x.assetId === c.assetId && x.trackId === c.trackId && Math.abs(endOf(x) - c.startTime) < 0.05 && Math.abs(x.sourceStart + x.duration * speedOf(x) - c.sourceStart) < 0.1);
    const to = moved.get(c.id);
    if (before) to.sourceStart = moved.get(before.id).sourceStart + moved.get(before.id).duration * speedOf(c);
    const wanted = ending(endOf(c)) - to.startTime;
    const room = ((assets[c.assetId].duration ?? Infinity) - to.sourceStart) / speedOf(c);
    if (room < wanted && !before) to.sourceStart = Math.max(0, to.sourceStart - (wanted - room) * speedOf(c)); // เริ่มเพลงเร็วขึ้นถ้ายังมีท่อนก่อนหน้า
    to.duration = Math.max(0.1, Math.min(wanted, ((assets[c.assetId].duration ?? Infinity) - to.sourceStart) / speedOf(c)));
    if (wanted - to.duration > 0.5) short.push({ name: assets[c.assetId].name, at: to.startTime + to.duration, seconds: wanted - to.duration });
  }

  const clips = project.clips.map((c) => {
    const to = moved.get(c.id);
    const next = { ...c, startTime: r3(to.startTime), duration: r3(Math.max(1 / 30, to.duration)), sourceStart: r3(to.sourceStart) };
    if (c.keyframes) {
      const move = (k) => {
        const t = c.startTime + Number(k.time);
        const x = (endOf(c) - t < NEAR ? ending(t) : at(t)) - to.startTime;
        return { ...k, time: r3(Math.max(0, Math.min(next.duration, x))) };
      };
      next.keyframes = Object.fromEntries(Object.entries(c.keyframes).map(([key, list]) => [key, Array.isArray(list) ? list.map(move) : list]));
    }
    return next;
  });
  return {
    project: {
      ...project,
      clips,
      markers: (project.markers ?? []).map((m) => ({ ...m, time: r3(at(m.time)) })),
      inPoint: typeof project.inPoint === 'number' ? r3(at(project.inPoint)) : (project.inPoint ?? null),
      outPoint: typeof project.outPoint === 'number' ? r3(ending(project.outPoint)) : (project.outPoint ?? null),
    },
    short,
  };
}

/** แยกเสียงที่ยังฝังอยู่ในคลิปภาพออกเป็นคลิปเสียง แบบเดียวกับที่หน้าแอปทำตอนเปิดไฟล์ (useEditorStore.ts) เพื่อเบาเสียงเป็นช่วงได้ */
export function detachSound(project) {
  const tracks = [...project.tracks];
  const clips = [...project.clips];
  let n = 0;
  for (const c of project.clips) {
    if (c.type !== 'video' || c.linkId || c.effects?.muted || project.assets[c.assetId]?.hasAudio === false) continue;
    if (clips.some((a) => a.type === 'audio' && a.assetId === c.assetId && Math.abs(a.startTime - c.startTime) < 0.05)) continue;
    const track = freeTrack({ tracks, clips }, 'audio', [[c.startTime, endOf(c)]]);
    const linkId = `lnk_vo_${c.id}_${n++}`;
    clips[clips.findIndex((x) => x.id === c.id)] = { ...c, linkId, effects: { ...c.effects, muted: true } };
    const { speed = 1, volume = 100, fadeIn = 0, fadeOut = 0 } = c.effects ?? {};
    const effects = { posX: 0, posY: 0, scale: 100, rotation: 0, opacity: 100, brightness: 100, contrast: 100, saturation: 100, hue: 0, muted: false, speed, volume, fadeIn, fadeOut };
    clips.push({ ...c, id: `${c.id}_snd`, type: 'audio', trackId: track.id, linkId, effects, transitionIn: undefined, transitionOut: undefined, keyframes: c.keyframes?.volume ? { volume: c.keyframes.volume } : undefined });
  }
  return { ...project, tracks, clips };
}

/** แทร็กที่ว่างตลอดช่วงเหล่านี้ [[เริ่ม, จบ], …] ไม่มีก็เพิ่มให้ใน tracks · top = ต้องอยู่เหนือภาพและข้อความทุกชิ้น */
export function freeTrack({ tracks, clips }, type, spans, { top = false, empty = false } = {}) {
  const own = tracks.filter((t) => t.type === type).sort((a, b) => a.order - b.order);
  const inside = (t) => clips.filter((c) => c.trackId === t.id);
  const highest = top ? Math.max(-1, ...own.filter((t) => inside(t).length).map((t) => t.order)) : -1;
  const free = own.find((t) => !t.locked && !t.muted && t.order > highest && (empty ? !inside(t).length : !inside(t).some((c) => spans.some(([a, b]) => c.startTime < b - 0.01 && endOf(c) > a + 0.01))));
  if (free) return free;
  const order = Math.max(-1, ...own.map((t) => t.order)) + 1;
  const letter = type === 'video' ? 'V' : 'A';
  let n = order + 1;
  while (tracks.some((t) => t.id.toLowerCase() === `${letter}${n}`.toLowerCase())) n++;
  const added = { id: `${letter.toLowerCase()}${n}`, name: `${letter}${n}`, type, order, muted: false, solo: false, locked: false };
  if (type === 'video') tracks.unshift(added);
  else tracks.push(added);
  return added;
}
