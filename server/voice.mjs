// ============================================================
// วางเสียงพากย์ที่อัดรวดเดียวลงไทม์ไลน์ (คำสั่ง ./cutpro voice และหน้าต่าง "วางเสียงพากย์")
// จับคู่กับบท (narration.mjs) → วางตามเวลาในบท → ปรับความยาวช็อตให้พอดีเสียง (retime.mjs) → เบาเพลงและเสียงจริงใต้เสียงพูด → ใส่ซับที่สะกดตามบท
// ไม่มีโปรเจกต์ (แอนิเมชัน) ได้เป็นไฟล์เสียงที่จัดเวลาแล้ว · จังหวะเว้นและความดังวัดจากคลิปยาวที่ผู้ใช้พากย์เองจนโพสต์แล้ว
// ============================================================
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { beatsOf } from './beats.mjs';
import { clamp, letters, levelAt, quieter, r1, r3, sayTime, volumeFor } from './draftKit.mjs';
import { measureLufs } from './loudness.mjs';
import { audibleTracks, isHeard, isSong } from './music.mjs';
import { earOf, matchTakes, readScript } from './narration.mjs';
import { inParallel } from './parallel.mjs';
import { parseProject, readProjectText } from './projectFile.mjs';
import { detachSound, endOf, freeTrack, isTwin, mainShots, retime, speedOf, timeMap } from './retime.mjs';
import { clipOf, OLD_VERSIONS } from './versions.mjs';

const execFileAsync = promisify(execFile);

const LEVEL = -16; // เสียงพากย์ (LUFS)
const UNDER = { song: { clear: 11, range: [0.1, 1] }, natural: { clear: 15, range: [0.05, 1] } }; // เบากว่าเสียงพากย์กี่ dB
const [BREATH, STEP] = [0.5, 0.35]; // เว้นในประโยคไม่เกินเท่านี้ · รอยต่อของคนละรอบเว้นเท่านี้
const [BETWEEN, TAIL] = [0.5, 0.6]; // เว้นระหว่างประโยค · เว้นก่อนจบช่วง
const LEAD = 0.4; // เริ่มพูดหลังภาพขึ้น
const RECORD = { rate: 48000, highpass: 70 };
const LOW = -26; // เสียงจริงที่เบากว่านี้เป็นเสียงบรรยากาศ พูดทับได้
const MEDIA = /\.(m4a|mp3|wav|aac|aif|aiff|caf|flac|mp4|mov|m4v)$/i;

const hash = (s) => crypto.createHash('md5').update(s).digest('hex').slice(0, 8);
const clock = (t) => `${Math.floor(r1(t) / 60)}:${(r1(t) % 60).toFixed(1).padStart(4, '0')}`;
const brief = (s, most = 60) => (s.length > most ? `${s.slice(0, most)}…` : s);

// ---------- หาบทพากย์ ----------

export const isScript = (name) => /\.(md|txt)$/i.test(name) && /voice[ _-]*script|script[ _-]*voice|บทพาก|บทพูด|เสียงพาก/i.test(name);
export const scriptVersion = (name) => Number(/_v(\d+)(?![\d])/i.exec(name.replace(/\.[^.]+$/, ''))?.[1] ?? 0);

/** บทพากย์ข้างไฟล์โปรเจกต์: ของคลิปนี้ก่อน แล้วเลขเวอร์ชันมากสุด · ไม่มี = null */
export function findScript(file) {
  const { dir, base } = clipOf(file);
  let names = [];
  try {
    names = fs.readdirSync(dir).map((name) => ({ name, plain: name.normalize('NFC') })).filter((n) => isScript(n.plain) && !n.plain.startsWith('.'));
  } catch {
    return null;
  }
  const own = names.filter((n) => n.plain.startsWith(base));
  const [best] = (own.length ? own : names).sort((a, b) => scriptVersion(b.plain) - scriptVersion(a.plain));
  return best ? path.join(dir, best.name) : null;
}

/**
 * บทนี้เขียนไว้ให้ไทม์ไลน์นี้ไหม: ยาวเท่ากัน หรือเวลาในบทตรงกับจุดตัดมากเกินกว่าจะบังเอิญ
 * ดูจากเลขเวอร์ชันอย่างเดียวไม่ได้ บท v2 ที่แชตเขียนอาจไม่ใช่ของโปรเจกต์ v2
 */
export function fitsScript(sections, project) {
  const shots = mainShots(project);
  const times = timesIn(sections);
  if (!shots.length) return false;
  const total = endOf(shots.at(-1));
  if (Math.abs(Math.max(...sections.map((s) => s.end ?? 0)) - total) < 1) return true;
  if (!times.length) return false;
  const [early, late] = [0.15, 0.8]; // เริ่มพูดห่างจากจุดตัดเท่านี้นับว่าตรง
  const hits = times.filter((t) => shots.some((c) => t > c.startTime - early && t < c.startTime + late)).length;
  const chance = Math.min(0.95, shots.reduce((n, c) => n + Math.min(early + late, c.duration), 0) / total);
  return hits - times.length * chance >= 3 * Math.sqrt(times.length * chance * (1 - chance));
}
const timesIn = (sections) => [...new Set(sections.flatMap((s) => [s.start, ...s.lines.map((l) => l.at)]).filter(Boolean))];

/** โปรเจกต์เวอร์ชันที่บทนี้เขียนไว้ให้ (X_Voice_Script_v2.md → X_v2.cutpro.json) · null = ไม่มี ไม่ตรงกับบท หรือคือไฟล์ที่เปิดอยู่ */
function projectOf(script, sections, file) {
  const { dir, base, version } = clipOf(file);
  const plain = path.parse(script).name.normalize('NFC');
  const wanted = scriptVersion(path.basename(script));
  if (!wanted) return null;
  const bases = new Set([plain.replace(/_v\d+(?!.*_v\d).*$/i, '').replace(/[ _-]*(voice|script|บทพาก|บทพูด|เสียงพาก).*$/i, ''), base]);
  for (const own of bases) {
    if (!own || (own === base && wanted === (version || 1))) continue;
    const name = `${own}_v${wanted}.cutpro.json`;
    const found = [path.join(dir, name), path.join(dir, OLD_VERSIONS, name)].find((p) => fs.existsSync(p));
    try {
      const project = found && parseProject(readProjectText(found));
      if (project && fitsScript(sections, project)) return project;
    } catch {
      /* ไฟล์เก่าที่อ่านไม่ได้ ใช้เวลาในบทตรง ๆ */
    }
  }
  return null;
}

/**
 * บทเขียนเวลาไว้ตามโปรเจกต์เวอร์ชันก่อน แล้วภาพถูกแก้ต่อ: หาว่าเวลานั้นตรงกับภาพไหน แล้วภาพนั้นอยู่ตรงไหนของเวอร์ชันนี้
 * ภาพที่ถูกเอาออกไปแล้วใช้ตำแหน่งระหว่างภาพข้างเคียง
 */
export function followPictures(before, after) {
  const [old, now] = [mainShots(before), mainShots(after)];
  const same = (a, b) => (before.assets[a.assetId]?.path ?? a.name) === (after.assets[b.assetId]?.path ?? b.name);
  const pairs = [];
  let from = 0;
  for (const s of old) {
    const inSource = (c) => [c.sourceStart, c.sourceStart + c.duration * speedOf(c)];
    const [a, b] = inSource(s);
    const k = now.findIndex((c, i) => i >= from && same(s, c) && Math.min(b, inSource(c)[1]) - Math.max(a, inSource(c)[0]) > 0.3);
    if (k < 0) continue;
    const c = now[k];
    const to = c.startTime + (a - c.sourceStart) / speedOf(c);
    pairs.push({ from: s.startTime, to, start: clamp(to, c.startTime, endOf(c)), s, c });
    from = k; // ช็อตเดิมที่ถูกแบ่งเป็นสองอยู่ที่เดิมได้
  }
  if (pairs.length < Math.max(2, old.length * 0.3)) return null;
  const [oldEnd, newEnd] = [old, now].map((list) => endOf(list.at(-1)));
  return (t) => {
    const k = pairs.findLastIndex((p) => p.from <= t + 0.001);
    const own = pairs[k];
    if (own && t < endOf(own.s)) return clamp(own.to + (t - own.from), own.c.startTime, endOf(own.c) - 0.1);
    const [x, y] = [own ? { from: endOf(own.s), start: endOf(own.c) } : { from: 0, start: 0 }, pairs[k + 1] ?? { from: oldEnd, start: newEnd }];
    return x.start + Math.max(0, y.start - x.start) * clamp((t - x.from) / Math.max(0.001, y.from - x.from), 0, 1);
  };
}

/** ชื่อช่วงในบทตรงกับ Marker หรือชื่อบทบนจอ: เลื่อนทั้งช่วงไปอยู่ตรงนั้น */
function followTitles(sections, project) {
  const plain = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, '');
  const marks = [
    ...(project.markers ?? []).map((m) => [plain(m.label), m.time]),
    ...project.clips.filter((c) => c.type === 'text').map((c) => [plain(c.textStyle?.content), Math.max(0, c.startTime - 0.3)]),
  ];
  const known = sections.map((s) => (s.title ? marks.find(([label]) => label === plain(s.title))?.[1] : undefined));
  return known.filter((t) => t !== undefined).length >= 2 ? known : null;
}

// ---------- ตัดเสียงเป็นท่อน ----------

/** ขยายขอบวลีไปจนเสียงเงียบจริง ตัวถอดเสียงให้เวลาเริ่มช้า จบเร็ว และตกคำหัวท้าย · before, after = คำข้างเคียง ห้ามเลย */
function soundEdges({ level, ear }, start, end, before, after) {
  let [a, b] = [Math.round(start * 100), Math.round(end * 100)];
  const [first, last] = [Math.round(before * 100), Math.round(after * 100)];
  const goOn = (i, step, soft) => {
    // เสียงเบาท้ายคำตามไปได้ไม่ไกล ไกลกว่านั้นต้องดังระดับเสียงพูด
    const near = Math.abs(i - (step < 0 ? start : end) * 100) <= soft;
    return near ? level[i] > ear.quiet : Math.abs(i - (step < 0 ? start : end) * 100) < 150 && ear.voiced((i - 12) / 100, (i + 12) / 100) > 0.5;
  };
  while (a > first && goOn(a - 1, -1, 25)) a--;
  while (b < last && goOn(b, 1, 45)) b++;
  return [Math.max(before, a / 100 - 0.06), Math.min(after, b / 100 + 0.12)];
}

/** วลีของประโยคหนึ่ง → ท่อนเสียงที่ต่อกันตามจังหวะพูด { pieces: [{ take, from, to, offset, phrases }], length } · ตัดเฉพาะช่วงที่เงียบจริง */
function piecesOf(phrases, takes, dropped) {
  const pieces = [];
  const put = (take, from, to, phrase) => {
    const last = pieces.at(-1);
    const gap = last?.take === take ? from - last.to : Infinity;
    const clean = !dropped.some((d) => d.take === take && last && d.start >= last.to - 0.1 && d.end <= from + 0.1);
    if (last && gap >= -0.2 && gap <= BREATH && clean) last.to = Math.max(last.to, to);
    else pieces.push({ take, from, to, offset: last ? last.offset + last.to - last.from + STEP : 0, phrases: [] });
    if (phrase) pieces.at(-1).phrases.push(phrase);
  };
  phrases.forEach((p, i) => {
    const { words, duration, ear } = takes[p.take];
    const before = words.findLast(([, , b]) => b <= p.start + 0.01)?.[2] ?? 0;
    const after = words.find(([, a]) => a >= p.end - 0.01)?.[1] ?? duration;
    const [from, to] = soundEdges(takes[p.take], p.start, p.end, before, after);
    // เสียงพูดที่ถอดเป็นคำไม่ได้ระหว่างสองวลีที่อัดติดกัน ห้ามตัดทิ้ง
    const last = pieces.at(-1);
    if (i && phrases[i - 1].take === p.take && phrases[i - 1].end === before && from - last.to < 2.5) for (const [a, b] of ear.islands(last.to, from)) put(p.take, a, b);
    put(p.take, from, to, p);
  });
  const end = pieces.at(-1);
  return { pieces, length: end.offset + end.to - end.from };
}

// ---------- ปรับช็อตให้พอดีเสียง ----------

const MARGIN = 0.05; // ท้ายไฟล์ที่ไม่ใช้
const HEAD = 1.5; // ท้ายไฟล์หมดแล้ว เริ่มช็อตเร็วขึ้นได้ไม่เกินเท่านี้
const SHORTEST = 2; // ช็อตที่หดตามเสียงไม่สั้นกว่านี้

/**
 * blocks = [{ anchor: เวลาที่ควรเริ่มพูด, until: จบช่วง, length, said: ความยาวที่บทกะไว้ }] เรียงตามเวลา (เวลาของไทม์ไลน์เดิม)
 * shots = ช็อตบน V1 [{ id, start, end, from, speed, tail, head: วินาทีที่ยืดต่อได้ท้ายและต้น, fixed: ห้ามยืด }] · beats(ช็อต, at) = จังหวะเพลงในเวลาใหม่
 * → ใส่ start และ end (เวลาใหม่) ให้ทุก block และคืนแผนของช็อต { plan, late: ประโยคที่ภาพไม่พอ [{ block, lack หรือ over }] }
 */
export function fitShots(shots, blocks, { fps = 30, beats = () => [], busy = [] } = {}) {
  const onFrame = (t) => Math.round(t * fps) / fps;
  const plan = shots.map((s) => ({ ...s, was: s.end - s.start, newStart: 0, newEnd: 0 }));
  const at = (t) => timeMap(plan.slice(0, settled)).at(t);
  let settled = 0;
  const startOf = (k) => (k ? plan[k - 1].newEnd + (plan[k].start - plan[k - 1].end) : plan[0].start);
  const room = (s) => (s.fixed ? 0 : s.tail + s.head);
  /** จบช็อตที่ราว end · เดิมตัดตรงจังหวะเพลงก็ให้ตรงจังหวะเหมือนเดิม · least = จบก่อนนี้ไม่ได้ */
  const close = (k, end, least = -Infinity) => {
    const s = plan[k];
    s.newStart = startOf(k);
    const most = s.newStart + s.was + room(s);
    settled = k; // เพลงที่คลุมช็อตนี้เริ่มก่อนหรือพร้อมช็อตนี้
    const near = s.fixed || (Math.abs(end - (s.newStart + s.was)) < 0.002 && Math.abs(s.newStart - s.start) < 0.002) ? undefined
      : beats(s, (t) => (t >= s.start - 0.001 ? s.newStart + (t - s.start) : at(t))).filter((b) => b >= least - 0.02 && b <= most && Math.abs(b - end) <= 0.35).sort((a, b) => Math.abs(a - end) - Math.abs(b - end))[0];
    s.newEnd = onFrame(Math.max(s.newStart + Math.min(1, s.was), Math.min(most, near ?? end)));
    settled = k + 1;
  };
  const settle = (until) => {
    for (let k = settled; k < until; k++) close(k, startOf(k) + plan[k].was);
  };
  const shotAt = (t) => Math.max(0, plan.findLastIndex((s) => s.start <= t + 0.001));

  const late = [];
  let free = 0; // พูดประโยคถัดไปได้ตั้งแต่ตอนนี้
  blocks.forEach((b, i) => {
    if (!plan.length) {
      b.start = Math.max(b.anchor, free);
      b.end = b.start + b.length;
      free = b.end + BETWEEN;
      return;
    }
    const next = blocks[i + 1];
    const k = shotAt(b.anchor);
    settle(k);
    settled = Math.min(settled, k);
    const base = startOf(k);
    const inside = Math.min(b.anchor - plan[k].start, plan[k].was + Math.max(0, b.anchor - plan[k].end));
    b.start = Math.max(base + inside, free);
    b.end = b.start + b.length;

    // ช็อตที่จะปรับ: ตั้งแต่ช็อตนี้ถึงช็อตสุดท้ายก่อนประโยคถัดไป จบช่วง หรือช่วงที่มีคนพูดในคลิป
    const talk = busy.find((x) => x.start > b.anchor);
    const limit = Math.min(next?.anchor ?? Infinity, b.until ?? Infinity, talk?.start ?? Infinity, plan.at(-1).end);
    const m = plan.findLastIndex((s) => s.end <= limit + 0.02);
    if (m < k) {
      close(k, base + plan[k].was); // ประโยคถัดไปอยู่ในช็อตเดียวกัน
      free = b.end + BETWEEN;
      return;
    }
    const want = plan.slice(k, m + 1).map((s) => s.was);
    // ช็อตที่ยาวตามประโยคตั้งแต่ตอนร่าง ให้ยาวตามเสียงจริง
    const sized = b.said && b.anchor - plan[k].start <= 1.2 && Math.abs(plan[k].was - (sayTime(b.said) + 0.6)) <= 0.75;
    if (sized) want[0] = clamp(b.end + TAIL - base, Math.min(SHORTEST, want[0]), plan[k].was + room(plan[k]));
    const after = limit - plan[m].end; // ประโยคถัดไปเริ่มหลังช็อตถัดไปขึ้นแล้วเท่านี้
    const need = b.end + (next && limit === next.anchor ? BETWEEN : TAIL) - after;
    let lack = need - (base + want.reduce((n, w, j) => n + w + (j ? plan[k + j].start - plan[k + j - 1].end : 0), 0));
    for (let round = 0; round < 6 && lack > 0.02; round++) {
      const open = want.map((w, j) => Math.max(0, plan[k + j].was + room(plan[k + j]) - w));
      const weight = want.map((w, j) => (open[j] > 0.02 ? w : 0));
      const sum = weight.reduce((n, w) => n + w, 0);
      if (!sum) break;
      const share = lack;
      weight.forEach((w, j) => {
        const more = Math.min(open[j], (share * w) / sum);
        want[j] += more;
        lack -= more;
      });
    }
    want.forEach((w, j) => {
      const end = startOf(k + j) + w;
      const last = j === want.length - 1;
      close(k + j, last && lack <= 0.02 ? Math.max(end, need) : end, last ? Math.min(need, end) : -Infinity);
    });
    const last = !(next && limit === next.anchor);
    if (lack > (last ? TAIL : BETWEEN)) late.push(last ? { block: b, over: lack - TAIL } : { block: b, lack }); // over = เสียงเลยภาพ · lack = ประโยคถัดไปช้าลง
    free = b.end + BETWEEN;
  });
  settle(plan.length);
  for (const s of plan) {
    const grown = s.newEnd - s.newStart - s.was;
    s.from = r3(Math.max(0, s.from - Math.max(0, grown - s.tail) * s.speed)); // ท้ายไฟล์ไม่พอ เริ่มเร็วขึ้น
  }
  return { plan, late };
}

// ---------- ความดัง ----------

/** ค่าที่ต่ำกว่าของสองเส้น [{ time, value }] */
export function lowest(a, b) {
  const valueAt = (line, t) => {
    const k = line.findIndex((p) => p.time >= t);
    if (k < 0) return line.at(-1).value;
    if (!k || line[k].time === t) return line[k].value;
    const [p, q] = [line[k - 1], line[k]];
    return p.value + ((q.value - p.value) * (t - p.time)) / (q.time - p.time);
  };
  const times = [...new Set([...a, ...b].map((p) => p.time))].sort((x, y) => x - y);
  const out = [];
  times.forEach((t, i) => {
    if (i) {
      const p = times[i - 1];
      const [d0, d1] = [valueAt(a, p) - valueAt(b, p), valueAt(a, t) - valueAt(b, t)];
      if (d0 * d1 < 0) out.push(p + ((t - p) * d0) / (d0 - d1)); // สองเส้นตัดกันตรงกลาง
    }
    out.push(t);
  });
  const points = out.map((t) => ({ time: r3(t), value: Math.round(Math.min(valueAt(a, t), valueAt(b, t)) * 10) / 10 }));
  return points.filter((p, i) => !(i && i < points.length - 1 && points[i - 1].value === p.value && points[i + 1].value === p.value));
}

const loudest = (c) => Math.max(c.keyframes?.volume?.length ? 0 : (c.effects?.volume ?? 100), ...(c.keyframes?.volume ?? []).map((k) => Number(k.value)));

/** เบาเพลงใต้เสียงพูดแบบค่อย ๆ ลงและค่อย ๆ ขึ้น · ช่องว่างสั้น ๆ ไม่ดังขึ้นมาคั่น */
function under(clip, spoken, low) {
  const spans = [];
  for (const [a, b] of spoken) {
    if (b <= clip.startTime || a >= endOf(clip)) continue;
    const [from, to] = [Math.max(a, clip.startTime) - clip.startTime, Math.min(b, endOf(clip)) - clip.startTime];
    if (spans.length && from - spans.at(-1)[1] < 2.5) spans.at(-1)[1] = to;
    else spans.push([from, to]);
  }
  if (!spans.length) return clip;
  const own = clip.effects?.volume ?? 100;
  const base = clip.keyframes?.volume?.length ? clip.keyframes.volume.map((k) => ({ time: Number(k.time), value: Number(k.value) })).sort((a, b) => a.time - b.time) : [{ time: 0, value: own }];
  const full = Math.max(...base.map((k) => k.value));
  if (low >= full) return clip;
  const line = spans.flatMap(([a, b]) => [
    ...(a > 0.05 ? [{ time: Math.max(0, a - 0.5), value: full }, { time: a, value: low }] : [{ time: 0, value: low }]),
    ...(b < clip.duration - 0.05 ? [{ time: Math.min(clip.duration, b + 0.1), value: low }, { time: Math.min(clip.duration, b + 1.1), value: full }] : [{ time: clip.duration, value: low }]),
  ]);
  return { ...clip, keyframes: { ...clip.keyframes, volume: lowest(base, line) } };
}

// ---------- ซับ ----------

const thai = new Intl.Segmenter('th', { granularity: 'word' });
/** หน้าตาเดียวกับซับที่แอปสร้าง (src/utils/subtitles.ts) · low = มีข้อความอื่นอยู่ตรงนั้นแล้ว วางต่ำลงและเล็กลง */
const LOOK = {
  tall: { size: 60, posY: 560, most: 28 },
  wide: { size: 64, posY: 380, most: 42 },
  low: { size: 46, posY: 470, most: 48 },
};

/** คำที่พูด [{ text, start, end, gap: เว้นก่อนคำนี้, newLine }] → ซับ [{ start, end, text }] แบ่งตรงวรรคที่เขียนไว้ในบทก่อน */
export function cuesOf(words, most) {
  const cues = [];
  let line = [];
  const size = (list) => letters(list.map((w) => w.text).join(''));
  const flush = () => {
    if (line.length) cues.push(line);
    line = [];
  };
  /** แบ่งก้อนที่ยาวเกินตรงวรรคหรือช่วงเงียบที่ใกล้กลางที่สุด */
  const split = (list) => {
    if (size(list) <= most || list.length < 2) return [list];
    const half = size(list) / 2;
    let best = [Infinity, 1];
    for (let i = 1, sum = 0; i < list.length; i++) {
      sum += size([list[i - 1]]);
      const good = /\s$/.test(list[i - 1].text) ? 0 : list[i].gap > 0.15 ? 2 : /^(ครับ|ค่ะ|คะ|นะ|ๆ|ก็|แล้ว|เลย|ได้|ไป|มา)/.test(list[i].text) ? 14 : 8;
      const score = Math.abs(sum - half) + good;
      if (score < best[0]) best = [score, i];
    }
    return [...split(list.slice(0, best[1])), ...split(list.slice(best[1]))];
  };
  for (const w of words) {
    if (line.length && (w.newLine || w.gap > 0.6)) flush();
    line.push(w);
  }
  flush();
  // ก้อนสั้นที่พูดติดกันรวมเป็นบรรทัดเดียว
  const joined = [];
  for (const c of cues) {
    const last = joined.at(-1);
    if (last && c[0].start - last.at(-1).end < 0.6 && size(last) + size(c) <= most * 0.7) last.push(...c);
    else joined.push([...c]);
  }
  const lines = joined.flatMap(split);
  return lines.map((list, i) => {
    const end = list.at(-1).end;
    const next = lines[i + 1]?.[0].start ?? Infinity;
    return { start: r3(list[0].start), end: r3(next - end < 0.7 ? next : end + 0.35), text: tidy(list) };
  });
}

/** ต่อคำเป็นข้อความ: คำในบทเว้นวรรคตามบท คำที่ถอดได้เว้นตรงที่หยุดพูด และระหว่างอังกฤษกับอังกฤษ */
function tidy(list) {
  return list.reduce((s, w, i) => {
    const text = w.heard && /^[A-Za-z0-9]/.test(w.text) && /[A-Za-z0-9]$/.test(s) ? ` ${w.text}` : w.text;
    return `${s}${i && !/\s$/.test(s) && (w.newLine || w.gap > 0.25) ? ' ' : ''}${text}`;
  }, '').replace(/\s+/g, ' ').replace(/ๆ(?=[^\s])/g, 'ๆ ').trim();
}

// ---------- ----------

/** importMedia, transcripts, titles = ของแอปตัวที่เปิดอยู่ */
export function createVoice({ importMedia, transcripts, titles }) {
  const loud = new Map(); // ความดังของไฟล์ช่วงหนึ่ง → LUFS
  const lufsOf = async (asset, from, seconds) => {
    const key = `${asset.path}:${asset.size}:${r1(from)}:${r1(seconds)}`;
    if (!loud.has(key)) loud.set(key, await measureLufs(asset.path, from, seconds));
    return loud.get(key);
  };

  const ambience = new Map(); // ช่วงของฟุตเทจ → hearClip · คลิปที่มีหลายสิบช็อตฟังไม่ทันในครั้งเดียว ครั้งต่อไปทำต่อจากเดิม
  /** เสียงจริงของช่วงหนึ่งเมื่อเปิดดัง volume → { lufs, level, talk: มีคนพูดและได้ยินชัด } · null = เงียบ */
  async function hearClip(asset, from, to, volume) {
    const known = await transcripts.about(asset.path, from, to).catch(() => null);
    const lufs = known ? known.lufs : await lufsOf(asset, from, Math.min(20, to - from)).catch(() => null);
    if (lufs === null) return null;
    const level = levelAt(lufs, volume);
    const words = known?.words ?? (level > LOW ? await transcripts.listen(asset.path, from, to).catch(() => null) : null) ?? [];
    return { lufs, level, talk: level > LOW && words.length >= 3 };
  }

  /** ถอดเสียงทุกไฟล์ → { left } หรือ { takes: [{ path, words, level, duration }] } */
  async function listen(files, until) {
    for (;;) {
      const items = await transcripts.status(files.map((p, i) => ({ id: String(i), path: p, urgent: true })), { retry: false });
      const states = files.map((_, i) => items[String(i)]);
      const bad = states.findIndex((s) => s.state === 'error' || s.state === 'missing');
      if (bad >= 0) throw new Error(`ถอดเสียงจาก ${path.basename(files[bad])} ไม่ได้: ${states[bad].error ?? 'ไม่พบไฟล์'}`);
      const left = states.filter((s) => s.state !== 'ready').length;
      if (!left) {
        return {
          takes: states.map((s, i) => {
            const { words, level: saved, duration } = transcripts.load(s.key);
            const level = Buffer.from(saved, 'base64');
            return { path: files[i], words, level, ear: earOf(level), duration };
          }),
        };
      }
      if (Date.now() > until) return { left, doing: 'ถอดเสียง' };
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  /** เสียงพากย์ → { takes, sections, match, groups: [{ line, pieces, length, phrases }] } */
  async function understand({ recordings, script }, until) {
    if (!recordings?.length) throw new Error('ยังไม่ได้บอกไฟล์เสียงที่อัด');
    for (const file of recordings) {
      if (!MEDIA.test(file)) throw new Error(`${path.basename(file)} ไม่ใช่ไฟล์เสียงหรือวิดีโอ`);
      if (!fs.existsSync(file)) throw new Error(`ไม่พบไฟล์ ${file}`);
    }
    if (!script || !fs.existsSync(script)) throw new Error(script ? `ไม่พบบทพากย์ ${script}` : 'ไม่พบบทพากย์ข้างไฟล์โปรเจกต์ บอกที่อยู่ของบทมาด้วย');
    const sections = readScript(fs.readFileSync(script, 'utf8'));
    if (!sections.some((s) => s.lines.length)) throw new Error(`อ่านประโยคในบทนี้ไม่ได้: ${path.basename(script)}`);
    const { takes, ...waiting } = await listen(recordings, until);
    if (!takes) return waiting;
    const match = matchTakes(takes, sections);
    if (!match.phrases.some((p) => !p.extra)) throw new Error('เสียงที่อัดไม่ตรงกับบทนี้เลยสักประโยค ตรวจว่าเลือกบทถูกไฟล์');
    const groups = [];
    for (const p of match.phrases) {
      if (groups.at(-1)?.line !== p.line) groups.push({ line: p.line, phrases: [] });
      groups.at(-1).phrases.push(p);
    }
    for (const g of groups) Object.assign(g, piecesOf(g.phrases, takes, match.dropped));
    return { takes, sections, match, groups };
  }

  /** เวลาที่ควรเริ่มพูดของแต่ละกลุ่ม · ประโยคที่บทไม่ได้บอกเวลาเฉลี่ยไปตามช่วงของมัน */
  function anchorsOf(groups, match, sections, total) {
    const spans = sections.map((s) => ({ start: s.start, end: s.end }));
    if (spans.every((s) => s.start === null)) {
      // บทไม่มีเวลาเลย: วางต่อกันไปตลอดคลิป
      for (const s of spans) [s.start, s.end] = [0, total];
      return spread(groups, 0, total, null);
    }
    spans.forEach((s, i) => {
      s.start ??= spans[i - 1]?.end ?? 0;
      s.end ??= spans.slice(i + 1).find((x) => x.start !== null)?.start ?? total;
    });
    sections.forEach((_, k) => {
      const own = groups.filter((g) => match.lines[g.line].section === k);
      if (!own.length) return;
      const { start, end } = spans[k];
      const timed = own.filter((g) => match.lines[g.line].at !== null);
      for (const g of timed) g.anchor = match.lines[g.line].at;
      if (!timed.length) spread(own, start, end);
      else own.forEach((g, i) => (g.anchor ??= (own[i - 1]?.anchor ?? start) + 0.01));
      for (const g of own) g.until = end;
    });
  }
  function spread(own, start, end, until = end) {
    const total = own.reduce((n, g) => n + g.length, 0);
    const room = Math.max(1, end - start - LEAD - TAIL);
    const gap = Math.min(2.5, (room - total) / own.length);
    let t = start + LEAD;
    for (const g of own) {
      g.anchor = t;
      g.until = until ?? undefined;
      t += gap >= BETWEEN ? g.length + gap : (room * g.length) / total;
    }
  }

  /** ไฟล์ที่ปรับความดังแล้วของเสียงนี้ (ชื่อเดิม_norm.wav) → { file, ready } · อัดใหม่ทับชื่อเดิม ไฟล์ที่ปรับไว้ก่อนใช้ไม่ได้แล้ว จึงได้ชื่อถัดไป */
  async function normOf(take) {
    const made = fs.statSync(take.path).mtimeMs;
    for (let n = 1; ; n++) {
      const file = take.path.replace(/\.[^.]+$/, `_norm${n > 1 ? `_${n}` : ''}.wav`);
      if (!fs.existsSync(file)) return { file, ready: false };
      const { duration } = await importMedia(file, { transcribe: false }).catch(() => ({}));
      if (fs.statSync(file).mtimeMs >= made && Math.abs(duration - take.duration) < 0.3) return { file, ready: true };
    }
  }

  /** ไฟล์เสียงที่จะวาง: ดังพอก็ใช้ไฟล์เดิม เบาเกินกว่าที่เร่งในแอปได้ ทำไฟล์ที่ปรับแล้วไว้ข้างกัน */
  async function soundFor(take, write) {
    const asset = await importMedia(take.path, { transcribe: false });
    const lufs = await lufsOf(asset, 0, Math.min(take.duration, 900));
    if (lufs === null) throw new Error(`${path.basename(take.path)} ไม่มีเสียง`);
    if (levelAt(lufs, 200) >= LEVEL - 0.5) return { asset, volume: volumeFor(lufs, LEVEL, 200) };
    const { file, ready } = await normOf(take);
    if (!ready && !write) return { asset, volume: 200, made: file };
    if (!ready) {
      const tmp = `${file}.${process.pid}.tmp`;
      const filter = `aresample=${RECORD.rate}:async=1:first_pts=0,highpass=f=${RECORD.highpass},volume=${r1(LEVEL - lufs)}dB,alimiter=limit=0.84:level=false:attack=3:release=60`;
      try {
        await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', take.path, '-map', '0:a:0', '-vn', '-ac', '1', '-af', filter, '-c:a', 'pcm_s16le', '-f', 'wav', tmp], { timeout: 600000 });
        fs.renameSync(tmp, file);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
    const made = await importMedia(file, { transcribe: false });
    return { asset: made, volume: volumeFor(await lufsOf(made, 0, Math.min(take.duration, 900)), LEVEL, 200), made: file };
  }

  /** รายงานประโยคต่อประโยค · groups ต้องมี start แล้ว */
  function report({ match, groups, takes }) {
    const heardText = (p) => p.words.map(([t]) => t).join('');
    const at = new Map();
    for (const g of groups) if (!at.has(g.line)) at.set(g.line, g);
    const lines = match.lines.filter((l) => !l.optional || l.heard >= 0.4).map((l) => {
      const own = match.phrases.filter((p) => p.line === l.index && !p.extra);
      const g = at.get(l.index);
      // พูดรวมไปกับประโยคข้างเคียง (ไม่ได้เว้นจังหวะ) ก็นับว่าพูดแล้ว
      const state = l.heard < 0.4 ? 'missing' : l.heard < 0.75 || l.doubt.length ? 'changed' : 'ok';
      return { n: l.no ?? l.index + 1, text: l.text, state, ...(l.doubt.length && { doubt: l.doubt }), start: g && own.length ? r3(g.start) : null, end: g && own.length ? r3(g.end) : null, ...(state === 'changed' && { said: own.map(heardText).join(' ') }) };
    });
    const extras = groups.flatMap((g) => g.phrases.filter((p) => p.extra).map((p) => ({ start: r3(timeIn(g, p)), text: heardText(p) })));
    const dropped = match.dropped.map((p) => ({ file: path.basename(takes[p.take].path), at: p.start, text: heardText(p), why: p.why }));
    return { lines, extras, dropped };
  }
  /** วลีนี้เริ่มตรงไหนบนไทม์ไลน์ */
  const timeIn = (g, p) => {
    const piece = g.pieces.find((x) => x.phrases.includes(p));
    return g.start + piece.offset + (p.start - piece.from);
  };

  /** คำทุกคำพร้อมเวลาบนไทม์ไลน์ สำหรับทำซับ */
  function wordsOn(groups) {
    const out = [];
    for (const g of groups) {
      for (const piece of g.pieces) {
        for (const p of piece.phrases) {
          const move = g.start + piece.offset - piece.from;
          p.pieces.forEach((w, i) => {
            const start = w.a + move;
            out.push({ text: w.text, heard: w.heard, start, end: Math.min(w.b, w.a + 1.5) + move, gap: out.length ? start - out.at(-1).end : 0, newLine: w.newLine || (i === 0 && p === g.phrases[0]) });
          });
        }
      }
    }
    return out;
  }

  return {
    findScript,

    /**
     * วางเสียงพากย์ลงโปรเจกต์ · recordings = ไฟล์เสียงเรียงตามที่อัด · file = ที่อยู่ของโปรเจกต์ (ใช้หาบทและเวอร์ชันก่อน) · subtitles = ใส่ซับ · write = false ลองดูผลโดยไม่สร้างไฟล์ใด ๆ
     * → { project, script, lines, extras, dropped, resized, notes, before, after, voice } หรือ { left, doing } เมื่อยังถอดเสียงไม่เสร็จ (เรียกซ้ำแล้วทำต่อ)
     * เสียงจากไฟล์เดียวกันที่วางไว้แล้วถูกวางใหม่ เสียงจากไฟล์อื่นอยู่ที่เดิม
     */
    async place({ project: given, file = null, recordings, script = null, subtitles = true, write = true }, until) {
      const used = script ?? (file && findScript(file));
      const heard = await understand({ recordings, script: used }, until);
      if (heard.left) return heard;
      const { takes, sections, match, groups } = heard;
      const notes = [];

      // ---------- เสียงที่วางไว้ก่อนหน้า ----------
      const norm = (p) => p.replace(/(_norm(_\d+)?)?\.[^.]+$/, '');
      const mine = new Set(takes.map((t) => norm(t.path)));
      const tag = hash([...mine].sort().join('|'));
      const before = given.clips.filter((c) => c.type === 'audio' && mine.has(norm(given.assets[c.assetId]?.path ?? '')));
      const itsWords = (c) => c.type === 'text' && c.id.startsWith('sub_vo') && before.some((v) => Math.min(endOf(v), endOf(c)) - Math.max(v.startTime, c.startTime) > c.duration * 0.3);
      const placedBefore = (c) => before.includes(c) || itsWords(c);
      let project = detachSound({ ...given, clips: given.clips.filter((c) => !placedBefore(c)) });
      const shots = mainShots(project);
      const total = Math.max(0, ...shots.map(endOf));
      if (project.clips.some((c) => c.type === 'audio' && /^vo_/.test(c.id))) notes.push('ในงานนี้มีเสียงพากย์จากไฟล์อื่นอยู่แล้ว เสียงนั้นอยู่ที่เดิม ถ้าจะแทนกันให้ส่งไฟล์ทั้งหมดมาพร้อมกัน');

      // ---------- เวลาในบท → เวลาบนไทม์ไลน์นี้ ----------
      const timed = sections.some((s) => s.start !== null || s.lines.some((l) => l.at !== null));
      if (timed) {
        const older = file && projectOf(used, sections, file);
        const byPicture = older && followPictures(older, project);
        const byTitle = byPicture ? null : followTitles(sections, project);
        const lost = !byPicture && !byTitle && timesIn(sections).length >= 3 && !fitsScript(sections, project);
        const shift = byPicture ?? ((t, k) => (byTitle?.[k] === undefined || sections[k].start === null ? t : byTitle[k] + (t - sections[k].start)));
        // ข้อที่มาก่อนในบทต้องไม่ไปอยู่หลังข้อถัดไป แม้ภาพของมันถูกสลับที่
        let latest = { from: -1, to: 0 };
        const move = (t, k) => {
          const to = t >= latest.from ? Math.max(latest.to, shift(t, k)) : shift(t, k);
          if (t >= latest.from) latest = { from: t, to };
          return to;
        };
        let k = -1;
        for (const s of sections) {
          k++;
          const start = s.start === null ? null : move(s.start, k);
          for (const l of match.lines) if (l.section === k && l.at !== null) l.at = move(l.at, k);
          const end = s.end === null ? null : byPicture ? move(s.end, k) : (byTitle?.[k + 1] ?? shift(s.end, k));
          [s.start, s.end] = [start, end];
        }
        const last = Math.max(...sections.map((s) => s.end ?? 0), ...match.lines.map((l) => l.at ?? 0));
        if (!byPicture && !byTitle && total && last > total + 3) notes.push(`บทเขียนเวลาไว้ถึง ${clock(last)} แต่คลิปยาว ${clock(total)} เสียงท้าย ๆ จึงเลยภาพ ตรวจว่าเป็นบทของคลิปนี้`);
        else if (lost) notes.push('เวลาในบทไม่ตรงกับจุดตัดของเวอร์ชันนี้ บทอาจเขียนไว้ให้ไทม์ไลน์ก่อนแก้ภาพ ดูว่าแต่ละข้ออยู่บนภาพของมันไหม');
      } else notes.push('บทไม่ได้บอกเวลาไว้ จึงวางเรียงตามลำดับไปตลอดคลิป ดูว่าตรงกับภาพไหม');
      anchorsOf(groups, match, sections, total || Infinity);
      groups.sort((a, b) => a.anchor - b.anchor || a.line - b.line);
      for (const g of groups) if (match.lines[g.line].at !== null && g.phrases.every((p) => !p.extra)) g.said = match.lines[g.line].text;

      // ---------- เสียงจริงที่ได้ยิน ----------
      const audible = audibleTracks(project.tracks);
      const natural = [];
      // ฟังเฉพาะช่วงที่เสียงพากย์จะไปอยู่ และเปิดดังพอจะแย่งเสียงพากย์ได้ (ฟุตเทจที่ดังที่สุดราว -14 LUFS)
      const near = (c) => groups.some((g) => c.startTime < g.anchor + g.length + 6 && endOf(c) > g.anchor - 1);
      const candidates = project.clips.filter((c) => c.type === 'audio' && project.assets[c.assetId]?.mediaType === 'video' && isHeard(c, project.assets[c.assetId], audible) && levelAt(-14, loudest(c)) > LOW && near(c));
      const unheard = [];
      await inParallel(candidates, 3, async (c) => {
        const asset = project.assets[c.assetId];
        const volume = loudest(c);
        const key = JSON.stringify([asset.path, asset.size, r1(c.sourceStart), r1(c.duration * speedOf(c)), volume]);
        if (!ambience.has(key)) {
          if (Date.now() > until) return void unheard.push(c);
          ambience.set(key, await hearClip(asset, c.sourceStart, c.sourceStart + c.duration * speedOf(c), volume));
        }
        const found = ambience.get(key);
        if (found) natural.push({ clip: c.id, start: c.startTime, end: endOf(c), ...found });
      });
      if (unheard.length) return { left: unheard.length, doing: 'ฟังเสียงในคลิป' };
      const busy = natural.filter((n) => n.talk).sort((a, b) => a.start - b.start);

      // ---------- ปรับช็อต ----------
      const songs = project.clips.filter((c) => c.type === 'audio' && isSong(project.assets[c.assetId]) && isHeard(c, project.assets[c.assetId], audible)).sort((a, b) => a.startTime - b.startTime);
      const beatOf = new Map();
      for (const id of new Set(songs.map((c) => c.assetId))) beatOf.set(id, await beatsOf(project.assets[id].path).then((b) => (b.clear ? b.beats : [])).catch(() => []));
      const beats = (shot, at) => {
        const song = songs.find((c) => c.startTime < shot.end - 0.05 && endOf(c) > shot.end - 0.05);
        if (!song) return [];
        const start = at(song.startTime);
        const list = beatOf.get(song.assetId).map((b) => ({ old: song.startTime + b - song.sourceStart, now: start + b - song.sourceStart }));
        return list.some((b) => Math.abs(b.old - shot.end) < 0.06) ? list.map((b) => b.now) : []; // เดิมไม่ได้ตัดตรงจังหวะก็ไม่ต้อง
      };
      const fps = Number(project.sequence.fps) || 30;
      const { plan, late } = fitShots(
        shots.map((c) => {
          const asset = project.assets[c.assetId];
          const still = c.type !== 'video';
          const speed = speedOf(c);
          return {
            id: c.id, name: asset?.name ?? c.name, start: c.startTime, end: endOf(c), from: c.sourceStart, speed,
            tail: still ? Infinity : Math.max(0, ((asset?.duration ?? c.sourceDuration ?? 0) - MARGIN - c.sourceStart) / speed - c.duration),
            head: still ? 0 : Math.min(HEAD, c.sourceStart / speed),
            fixed: busy.some((b) => isTwin(project.clips.find((x) => x.id === b.clip), c)),
          };
        }),
        groups,
        { fps, beats, busy }
      );
      for (const g of groups) g.start = Math.round(g.start * fps) / fps;
      for (const g of groups) g.end = g.start + g.length;
      const { project: moved, short } = retime(project, plan);
      project = moved;
      for (const { name, at, seconds } of short) notes.push(`เพลง ${name} หมดที่ ${clock(at)} ขาดอีก ${r1(seconds)} วิ ต่อเพลงอื่นหรือเริ่มเพลงถัดไปเร็วขึ้น`);
      for (const { block, lack, over } of late) notes.push(`${clock(block.start)} ${lack ? `เสียงยาวกว่าภาพ ประโยคถัดไปจึงเริ่มช้าลง ${r1(lack)} วิ` : `เสียงเลยภาพของช่วงนี้ไป ${r1(over)} วิ`} เพิ่มภาพหรือตัดประโยค: "${brief(match.lines[block.line].text)}"`);
      const { at } = timeMap(plan);
      for (const b of busy) {
        const hit = groups.find((g) => g.start < at(b.end) - 0.2 && g.end > at(b.start) + 0.2);
        if (hit) notes.push(`${clock(Math.max(hit.start, at(b.start)))} เสียงพากย์ทับช่วงที่มีคนพูดในคลิป: "${brief(match.lines[hit.line].text)}"`);
      }

      // ---------- วางเสียง ----------
      const { tracks, clips, assets } = { tracks: [...project.tracks], clips: [...project.clips], assets: { ...project.assets } };
      const spans = groups.map((g) => [g.start, g.end]);
      const track = freeTrack({ tracks, clips }, 'audio', spans, { empty: true });
      const sounds = await inParallel(takes, 2, (t) => soundFor(t, write));
      const EFFECTS = { posX: 0, posY: 0, scale: 100, rotation: 0, opacity: 100, speed: 1, brightness: 100, contrast: 100, saturation: 100, hue: 0, muted: false };
      const spoken = [];
      let n = 0;
      for (const g of groups) {
        for (const piece of g.pieces) {
          const { asset, volume } = sounds[piece.take];
          assets[asset.id] = { ...asset, voice: true }; // ไม่ให้ถูกนับเป็นเพลง (music.mjs)
          const startTime = g.start + piece.offset;
          clips.push({
            id: `vo_${tag}_${++n}`, trackId: track.id, type: 'audio', assetId: asset.id, name: brief(match.lines[g.line].text, 30), startTime: r3(startTime), duration: r3(piece.to - piece.from),
            sourceStart: r3(piece.from), sourceDuration: asset.duration, enabled: true, effects: { ...EFFECTS, volume, fadeIn: 0.05, fadeOut: 0.1 },
          });
          spoken.push([startTime, startTime + piece.to - piece.from]);
        }
      }
      if (!audibleTracks(tracks).has(track.id)) notes.push(`มีแทร็กเสียงที่กด Solo ไว้ เสียงพากย์ที่ ${track.name} จึงยังไม่ได้ยิน ปิด Solo ก่อน`);
      for (const s of sounds) if (s.made) notes.push(`เสียงที่อัดเบา จึงทำไฟล์ที่ปรับความดังแล้วไว้ข้างกัน: ${path.basename(s.made)}`);

      // ---------- เบาเพลงและเสียงจริง ----------
      const lowered = await inParallel(clips, 3, async (c) => {
        const asset = assets[c.assetId];
        if (c.type !== 'audio' || c.trackId === track.id || !isHeard(c, asset, audible) || !spoken.some(([a, b]) => a < endOf(c) && b > c.startTime)) return c;
        const volume = c.effects?.volume ?? 100;
        const own = natural.find((x) => x.clip === c.id);
        const song = isSong(asset);
        if (own?.talk || (!own && !song)) return c;
        const lufs = song ? await lufsOf(asset, Math.min(4, asset.duration / 4), 60) : own.lufs;
        return lufs === null ? c : under(c, spoken, quieter(volume, levelAt(lufs, volume), LEVEL, UNDER[song ? 'song' : 'natural']));
      });

      // ---------- ซับ ----------
      const { width, height } = project.sequence;
      if (subtitles) {
        const words = wordsOn(groups);
        const texts = lowered.filter((c) => c.type === 'text' && c.enabled !== false && Math.abs(c.effects?.posX ?? 0) < width / 4);
        const wide = width > height;
        const near = (c) => Math.abs((c.effects?.posY ?? 0) - LOOK.wide.posY) < 130;
        const look = !wide ? LOOK.tall : texts.some((c) => near(c) && spoken.some(([a, b]) => a < endOf(c) && b > c.startTime)) ? LOOK.low : LOOK.wide;
        const style = { fontSize: look.size, color: '#ffffff', bgEnabled: true, bgColor: '#000000', fontWeight: 'bold' };
        let cues = cuesOf(words, look.most);
        const sizes = await titles.measure(cues.map((c) => ({ textStyle: { ...style, content: c.text } })), { width, height });
        if (sizes.some((s) => s.wrapped)) cues = cuesOf(words, Math.floor(look.most * 0.7));
        const over = freeTrack({ tracks, clips: lowered }, 'video', cues.map((c) => [c.start, c.end]), { top: true });
        cues.forEach((c, i) =>
          lowered.push({
            id: `sub_vo${tag}_${i + 1}`, trackId: over.id, type: 'text', assetId: '', name: c.text.slice(0, 24), startTime: c.start, duration: r3(c.end - c.start), sourceStart: 0, sourceDuration: 60, enabled: true,
            effects: { ...EFFECTS, volume: 100, fadeIn: 0, fadeOut: 0, posY: look.posY }, textStyle: { ...style, content: c.text },
          })
        );
        const guessed = words.filter((w) => w.heard).length;
        if (guessed) notes.push(`ซับ ${guessed} คำไม่ได้มาจากบท สะกดตามที่แอปได้ยิน ตรวจตัวสะกดตรงประโยคที่พูดเพิ่มหรือพูดไม่ตรงบท`);
      }

      const resized = plan.filter((s) => Math.abs(s.newEnd - s.newStart - s.was) > 0.2).map((s) => ({ name: s.name, at: r3(s.newStart), before: r3(s.was), after: r3(s.newEnd - s.newStart) }));
      const result = { ...project, tracks, clips: lowered, assets };
      return {
        project: result,
        script: used,
        ...report({ match, groups, takes }),
        resized,
        notes,
        before: r3(total),
        after: r3(Math.max(0, ...mainShots(result).map(endOf))),
        voice: r3(spoken.reduce((sum, [a, b]) => sum + b - a, 0)),
        tracks: { voice: track.name, subtitles: lowered.some((c) => c.id.startsWith(`sub_vo${tag}`)) ? tracks.find((t) => t.id === lowered.findLast((c) => c.id.startsWith('sub_vo')).trackId).name : null },
      };
    },

    /**
     * งานที่ไม่มีไฟล์โปรเจกต์: ต่อรอบที่ใช้เป็นไฟล์เสียงเดียว ประโยคเริ่มตรงเวลาในบท (บทไม่มีเวลาก็เว้นจังหวะเท่ากันทุกประโยค)
     * → { audio, duration, script, lines, extras, dropped, notes } · ไม่ทับไฟล์ที่มีอยู่
     */
    async timed({ recordings, script, save = null, write = true }, until) {
      const heard = await understand({ recordings, script }, until);
      if (heard.left) return heard;
      const { takes, sections, match, groups } = heard;
      const notes = [];
      let free = 0;
      let section = -1;
      for (const g of groups) {
        const l = match.lines[g.line];
        const start = l.section !== section ? sections[l.section].start : null;
        section = l.section;
        const wanted = l.at ?? start;
        g.start = Math.max(free, wanted ?? 0);
        g.end = g.start + g.length;
        if (wanted !== null && g.start - wanted > 0.7) notes.push(`${clock(g.start)} เริ่มช้ากว่าในบท ${r1(g.start - wanted)} วิ เพราะประโยคก่อนหน้ายาว: "${brief(l.text)}"`);
        free = g.end + BETWEEN;
      }
      const duration = groups.at(-1).end + 0.3;
      if (!write) return { audio: null, duration: r3(duration), script, ...report({ match, groups, takes }), notes };
      const out = new Float32Array(Math.ceil(duration * RECORD.rate));
      for (const [i, take] of takes.entries()) {
        const { stdout } = await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', '-i', take.path, '-map', '0:a:0', '-vn', '-ac', '1', '-af', `aresample=${RECORD.rate}:async=1:first_pts=0,highpass=f=${RECORD.highpass}`, '-f', 'f32le', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 30 });
        const sound = new Float32Array(new Uint8Array(stdout).buffer, 0, stdout.length >> 2);
        for (const g of groups) {
          for (const piece of g.pieces.filter((p) => p.take === i)) {
            const [from, to, put] = [piece.from, piece.to, g.start + piece.offset].map((t) => Math.round(t * RECORD.rate));
            const [up, down] = [0.03 * RECORD.rate, 0.08 * RECORD.rate];
            for (let k = 0; k < to - from && from + k < sound.length; k++) out[put + k] += sound[from + k] * Math.min(1, k / up, (to - from - k) / down);
          }
        }
      }
      const file = fresh(save ?? recordings[0].replace(/(_raw)?\.[^.]+$/i, '_timed.wav'));
      const tmp = `${file}.${process.pid}.tmp`;
      try {
        const raw = Buffer.from(out.buffer);
        const lufs = await loudnessOf(raw);
        await encode(raw, `volume=${r1(LEVEL + 1 - lufs)}dB,alimiter=limit=0.84:level=false:attack=3:release=60`, tmp);
        fs.renameSync(tmp, file);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
      return { audio: file, duration: r3(duration), script, ...report({ match, groups, takes }), notes };
    },
  };
}

/** ชื่อที่ยังไม่มีไฟล์: a.wav, a_2.wav, … */
function fresh(file) {
  const { dir, name, ext } = path.parse(file);
  for (let n = 1; ; n++) {
    const at = path.join(dir, `${name}${n > 1 ? `_${n}` : ''}${ext}`);
    if (!fs.existsSync(at)) return at;
  }
}

const PCM = ['-f', 'f32le', '-ar', String(RECORD.rate), '-ac', '1', '-i', 'pipe:0'];
const feed = (args, sound) =>
  new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-hide_banner', '-nostats', ...args]);
    let text = '';
    proc.stderr.on('data', (d) => (text += d));
    proc.on('error', reject);
    proc.on('close', (code) => (code ? reject(new Error(`ทำไฟล์เสียงไม่สำเร็จ: ${text.trim().split('\n').at(-1)}`)) : resolve(text)));
    proc.stdin.on('error', () => {});
    proc.stdin.end(sound);
  });
async function loudnessOf(sound) {
  const text = await feed([...PCM, '-af', 'ebur128', '-f', 'null', '-'], sound);
  return Number(/I:\s+(-?[\d.]+) LUFS/.exec(text.slice(text.lastIndexOf('Summary:')))?.[1] ?? LEVEL);
}
const encode = (sound, filter, file) => feed(['-y', ...PCM, '-af', filter, '-c:a', 'pcm_s16le', '-f', 'wav', file], sound);
