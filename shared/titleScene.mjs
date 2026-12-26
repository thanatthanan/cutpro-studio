// ============================================================
// ข้อความหน้าตาเป็นอย่างไร ณ วินาทีหนึ่ง: จัดบรรทัด วางกรอบ คิดลูกเล่น แล้วบอกเป็นรายการสิ่งที่ต้องวาด
// หน้าแอปวาดรายการนี้ลง <canvas> (src/utils/titlePaint.ts) ส่วน Export วาดด้วย server/render-title.swift จึงออกมาเหมือนกัน
// หน่วยเป็น px ของโปรเจกต์ จุด 0,0 อยู่กลางกล่องข้อความ แกน y ชี้ลง · ใช้ของ Node หรือของเบราว์เซอร์ไม่ได้
// ============================================================
import { clamp, LOOPS, mix, MOVES, over, PIECES, share, slow } from './titleMotion.mjs';
import { box, pathBounds, shade, SHAPES } from './titleShapes.mjs';
import { templateStyle } from './titleTemplates.mjs';

export { LOOPS, MOVES, PIECES, SHAPES };

/** ค่าที่ใช้เมื่อคลิปไม่ได้บอกไว้ ค่าชุดบนคือหน้าตาเดิมของคลิปเก่า */
export const TITLE_DEFAULTS = {
  content: 'Title', fontSize: 64, color: '#ffffff', fontWeight: 'bold', fontFamily: '', italic: false, align: 'center', letterSpacing: 0, lineHeight: 1.25,
  gradientEnabled: false, gradientColor: '#ff9800',
  strokeEnabled: false, strokeColor: '#000000', strokeWidth: 6,
  shadowEnabled: true, shadowColor: '#000000', shadowBlur: 6, shadowOffsetX: 0, shadowOffsetY: 2, shadowOpacity: 85,
  bgEnabled: false, bgColor: '#000000', bgOpacity: 65, bgRadius: 8, bgPadding: 24,
  boxBorderEnabled: false, boxBorderColor: '#ffffff', boxBorderWidth: 4,
  strike: false, strikeColor: '#ff1744',

  gradientMiddle: '', gradientAngle: 180, gradientByLine: false,
  stroke2Enabled: false, stroke2Color: '#ffffff', stroke2Width: 6,
  hollow: false,
  depthEnabled: false, depthColor: '#000000', depthSize: 10, depthAngle: 90,
  glowEnabled: false, glowColor: '#ff2bd6', glowSize: 24,
  boxShape: 'rect', boxFit: 'line', boxAccent: '#ffd54f', bgGradientEnabled: false, bgGradientColor: '#333333', bgGradientAngle: 180,
  boxShadowEnabled: false, boxShadowColor: '#000000', boxShadowBlur: 20, boxShadowOffsetX: 0, boxShadowOffsetY: 8, boxShadowOpacity: 45,
  accentColor: '#ffe14d',
  lines: [],
  balance: false,
  animIn: 'none', animInBy: 'all', animInDur: 0.5,
  animOut: 'none', animOutBy: 'all', animOutDur: 0.4,
  animLoop: 'none', animLoopSpeed: 100,
  template: '', fromTemplate: '',
};

/** เติมค่าที่คลิปไม่ได้บอก: จากเทมเพลตที่คลิปอ้างถึง (ขยายตามขนาดจอ frame) ที่เหลือใช้ค่าตั้งต้น */
export const resolveTitle = (style, frame) => ({ ...TITLE_DEFAULTS, ...templateStyle(style?.template, frame), ...Object.fromEntries(Object.entries(style ?? {}).filter(([, v]) => v !== undefined && v !== null)) });

const number = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
export const weightOf = (w) => (w === 'bold' ? 700 : w === 'normal' ? 400 : clamp(Math.round(number(w, 700) / 100) * 100, 100, 900));

// ---------- คำและบรรทัด ----------

const WORDS = new Intl.Segmenter('th', { granularity: 'word' });
const LETTERS = new Intl.Segmenter('th', { granularity: 'grapheme' });
const pieces = (segmenter, text) => [...segmenter.segment(text)].map((s) => ({ from: s.index, to: s.index + s.segment.length, text: s.segment }));

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\u20E3/u;
const NO_SPACES = /[\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{Extended_Pictographic}]/u; // เขียนติดกันโดยไม่เว้นวรรค
const NOT_FIRST = /^[\p{Pe}\p{Pf}\p{Nd}.,!?;:%"'ๆฯ…]/u; // ขึ้นต้นบรรทัดไม่ได้
const NOT_LAST = /[\p{Ps}\p{Pi}\p{Nd}\p{Sc}#@]$/u; // จบบรรทัดไม่ได้
const TAIL = /^[ๆฯ]/u; // อยู่กับคำข้างหน้าเสมอ ถึงจะเว้นวรรคไว้

/** คำในข้อความ · เครื่องหมาย ตัวเลขกับหน่วย และไม้ยมกอยู่กับคำที่ติดกัน */
export function wordsOf(text) {
  const out = [];
  let open = true; // มีช่องว่างคั่นอยู่
  for (const s of pieces(WORDS, text)) {
    if (!s.text.trim()) {
      open = true;
      continue;
    }
    const last = out.at(-1);
    if (last && TAIL.test(s.text)) open = false;
    const apart = open || (NO_SPACES.test([...last.text].at(-1)) && NO_SPACES.test([...s.text][0]) && !NOT_FIRST.test(s.text) && !NOT_LAST.test(last.text));
    if (apart) out.push({ ...s });
    else Object.assign(last, { to: s.to, text: text.slice(last.from, s.to) });
    open = false;
  }
  return out;
}

/** ตัดบรรทัดที่กว้างเกิน limit → [{ from, to, words }] · width(from, to) = ความกว้างของข้อความช่วงนั้น */
function wrap(text, limit, width) {
  const out = [];
  let line = null;
  const add = (word) => {
    if (line && width(line.from, word.to) > limit + 0.01) {
      out.push(line);
      line = null;
    }
    if (line) line = { from: line.from, to: word.to, words: [...line.words, word] };
    else line = { from: out.length ? word.from : 0, to: word.to, words: [word] };
  };
  for (const word of wordsOf(text)) {
    if (width(word.from, word.to) <= limit) add(word);
    else {
      // คำเดียวกว้างเกินจอ เช่น ลิงก์ ตัดกลางคำ
      let from = word.from;
      const letters = pieces(LETTERS, word.text);
      letters.forEach(({ to }, i) => {
        const next = letters[i + 1] ? word.from + letters[i + 1].to : Infinity;
        if (next < Infinity && width(from, next) <= limit) return;
        add({ from, to: word.from + to, text: text.slice(from, word.from + to) });
        from = word.from + to;
      });
    }
  }
  out.push(line ?? { from: 0, to: 0, words: [] });
  return out;
}

/** ตัดบรรทัดแบบให้ทุกบรรทัดยาวใกล้กัน ไม่เหลือคำเดียวโดด ๆ ในบรรทัดสุดท้าย */
function even(text, limit, width) {
  let best = wrap(text, limit, width);
  let [low, high] = [limit / best.length / 2, limit];
  for (let i = 0; i < 9 && best.length > 1; i++) {
    const middle = (low + high) / 2;
    const rows = wrap(text, middle, width);
    if (rows.length > best.length || rows.some((r) => width(r.from, r.to) > middle)) low = middle;
    else [best, high] = [rows, middle];
  }
  return best;
}

/** หน้าตาของแต่ละบรรทัดที่พิมพ์ (style.lines ปรับเฉพาะบรรทัดได้) */
function lineLooks(t, count) {
  let own = Array.isArray(t.lines) ? t.lines.map((x) => x ?? {}) : [];
  // พิมพ์น้อยบรรทัดกว่าที่แบบเตรียมไว้: ตัดบรรทัดตัวเล็กออกก่อน คำใหญ่จึงยังเป็นคำใหญ่
  while (own.length > count) {
    const sizes = own.map((x) => number(x.size, 100));
    const least = sizes.lastIndexOf(Math.min(...sizes));
    own = own.filter((_, i) => i !== least);
  }
  return Array.from({ length: count }, (_, i) => {
    const mine = own[i] ?? {};
    const look = { ...t, ...mine };
    if (mine.color && mine.gradientEnabled === undefined) look.gradientEnabled = false;
    const k = number(mine.size, 100) / 100;
    const size = Math.max(4, number(t.fontSize, 64) * k);
    const thin = mine.strokeWidth === undefined ? Math.min(1, Math.sqrt(k)) : 1; // บรรทัดเล็กใช้เส้นขอบบางลงตาม
    return {
      ...look,
      size,
      font: { family: look.fontFamily || '', weight: weightOf(look.fontWeight), italic: !!look.italic, size },
      spacing: number(look.letterSpacing, 0) * (mine.letterSpacing === undefined ? k : 1),
      height: Math.max(0.5, number(look.lineHeight, 1.25)) * size,
      stroke: look.strokeEnabled ? Math.max(0, number(look.strokeWidth, 0)) * thin : 0,
      stroke2: look.stroke2Enabled ? Math.max(0, number(look.stroke2Width, 0)) * thin : 0,
    };
  });
}

/** ขอบของตัวอักษรที่เห็นในบรรทัด · เบราว์เซอร์กับ macOS บอกขอบของอีโมจิไม่เท่ากัน จึงคิดอีโมจิจากขนาดตัวอักษรเอง */
function inkIn(text, letters, m, { font, size }, measure) {
  const plain = letters.filter((c) => !EMOJI.test(c.text)).map((c) => c.text).join('');
  if (plain === text) return m.ink;
  const rest = measure(plain || ' ', font);
  const [left, top, right, bottom] = rest.ink;
  return [left, Math.min(top, -0.88 * size), m.span(0, text.length) + Math.max(0, right - rest.span(0, plain.length)), Math.max(bottom, 0.13 * size)];
}

const byOf = (move, by) => (move.whole ? 'all' : PIECES[by] ? by : 'all');
const moverOf = (t) => ({
  in: { move: MOVES[t.animIn] ?? MOVES.none, by: byOf(MOVES[t.animIn] ?? MOVES.none, t.animInBy) },
  out: { move: MOVES[t.animOut] ?? MOVES.none, by: byOf(MOVES[t.animOut] ?? MOVES.none, t.animOutBy) },
  loop: LOOPS[t.animLoop] ?? LOOPS.none,
});

/**
 * วางข้อความ · measure(text, font) → { ascent, descent, ink: [ซ้าย, บน, ขวา, ล่าง] ของตัวอักษรที่เห็นจริงนับจากจุดเริ่มเส้นฐาน, span(from, to) ความกว้าง }
 * width, height = ขนาดของโปรเจกต์ · ผลลัพธ์ใช้ได้กับทุกวินาทีของคลิป (ดู titleAt)
 */
export function layoutTitle(style, measure, { width, height }) {
  const t = resolveTitle(style, { width, height });
  const typed = String(t.content || 'Title').replace(/\r/g, '').split('\n');
  if (typed.length > 1 && !typed.at(-1).trim()) typed.pop();
  const looks = lineLooks(t, typed.length);
  const mover = moverOf(t);

  const lines = [];
  typed.forEach((text, i) => {
    const look = looks[i];
    const m = measure(text, look.font);
    const letters = pieces(LETTERS, text);
    const ink = inkIn(text, letters, m, look, measure);
    const count = (from, to) => letters.filter((c) => c.from >= from && c.to <= to).length;
    const span = (from, to) => m.span(from, to) + look.spacing * Math.max(0, count(from, to) - 1);
    const offset = (from, to) => (to > from ? m.span(from, to) + look.spacing * count(from, to) : 0);
    for (const row of (t.balance ? even : wrap)(text, width * 0.88, span)) lines.push({ ...row, text: text.slice(row.from, row.to), full: text, look, ink, m, letters, span, offset, w: row.to > row.from ? span(row.from, row.to) : 0 });
  });

  // ความสูงของกล่อง: 'line' คิดจากความสูงบรรทัดแบบ CSS · 'text' คิดจากตัวอักษรที่เห็นจริง สระและวรรณยุกต์จึงห่างขอบเท่ากันทุกฟอนต์
  let textW = Math.max(...lines.map((l) => l.w));
  let [textH, lift] = [0, 0];
  for (const l of lines) {
    Object.assign(l, { top: textH, base: textH + (l.look.height - (l.m.ascent + l.m.descent)) / 2 + l.m.ascent, h: l.look.height });
    textH += l.h;
  }
  if (t.boxFit === 'text') {
    lift = Math.min(...lines.map((l) => l.base + l.ink[1]));
    textH = Math.max(...lines.map((l) => l.base + Math.max(l.ink[3], l.look.size * 0.16))) - lift;
  }
  // ขึ้นทีละคำที่จุดเดียวกัน: กล่องพอดีกับคำที่กว้างที่สุด ไม่ใช่ทั้งประโยค
  const solo = t.animLoop === 'solo' && lines.some((l) => l.words.length);
  if (solo) [textW, textH, lift] = [Math.max(...lines.flatMap((l) => l.words.map((w) => l.span(w.from, w.to)))), Math.max(...lines.map((l) => l.h)), 0];

  const framed = !!(t.bgEnabled || t.boxBorderEnabled);
  const shape = SHAPES[t.boxShape] ?? SHAPES.rect;
  const edge = t.boxBorderEnabled ? Math.max(0, number(t.boxBorderWidth, 4)) : 0;
  const em = number(t.fontSize, 64);
  const [padX, padY] = framed ? [number(t.bgPadding, 24) + edge, number(t.bgPadding, 24) * 0.45 + edge] : [0, 0];
  const [pl, pt, pr, pb] = framed ? shape.pad?.(em, textW + padX * 2, textH + padY * 2) ?? [0, 0, 0, 0] : [0, 0, 0, 0];
  const size = { w: textW + padX * 2 + pl + pr, h: textH + padY * 2 + pt + pb };
  const block = { l: -size.w / 2 + padX + pl, t: -size.h / 2 + padY + pt, w: textW, h: textH };

  // ---------- ตัวอักษรแต่ละช่วง ----------
  const steps = [mover.in, mover.out].filter((x) => x.move !== MOVES.none).map((x) => x.by);
  if (mover.loop.by) steps.push(mover.loop.by);
  if (mover.loop.words) steps.push('word');
  const runs = [];
  const parts = { line: [], word: [], char: [] };
  lines.forEach((l, li) => {
    const { look, offset } = l;
    const left = block.l + (t.align === 'left' ? 0 : t.align === 'right' ? textW - l.w : (textW - l.w) / 2);
    const [top, base] = [block.t - lift + l.top, block.t - lift + l.base];
    Object.assign(l, { x: left, top, base });
    const place = (from, to) => ({ x: left + offset(l.from, from), y: top, w: l.span(from, to), h: l.h, em: look.size });
    parts.line.push(place(l.from, l.to));
    const letters = l.letters.filter((c) => c.from >= l.from && c.to <= l.to && c.text.trim());
    const single = steps.includes('char') || look.spacing;
    for (const word of l.words) {
      const wi = parts.word.push({ ...place(word.from, word.to), text: word.text, line: li }) - 1;
      for (const c of letters) if (c.from >= word.from && c.to <= word.to) Object.assign(c, { word: wi, char: parts.char.push(place(c.from, c.to)) - 1 });
    }
    // ช่วงที่วาดรวดเดียว: ทั้งบรรทัด ทีละคำ หรือทีละตัว · อีโมจิแยกเสมอเพราะไม่มีเส้นขอบ
    const chunks = [];
    for (const c of letters) {
      const emoji = EMOJI.test(c.text);
      const last = chunks.at(-1);
      if (last && !single && last.emoji === emoji && (!steps.includes('word') || last.word === c.word)) last.to = c.to;
      else chunks.push({ from: c.from, to: c.to, emoji, word: c.word, char: c.char });
    }
    for (const c of chunks) runs.push({ text: l.full.slice(c.from, c.to), x: left + offset(l.from, c.from), y: base, w: l.span(c.from, c.to), font: c.emoji ? { ...look.font, italic: false } : look.font, emoji: c.emoji, line: li, word: c.word, char: c.char });
  });

  const layout = { t, looks, lines, runs, parts, size, block, em, edge, framed, shape, mover, wrapped: !solo && lines.length > typed.length };
  layout.ink = solo ? { l: block.l, t: block.t, r: block.l + block.w, b: block.t + block.h } : inkOf(layout);
  layout.margin = marginOf(layout);
  return layout;
}

/** ขอบของตัวอักษรที่เห็นจริง ไม่รวมกล่อง เส้นขอบ และเงา */
const inkOf = ({ lines, size }) => {
  const shown = lines.filter((l) => l.w > 0);
  if (!shown.length) return { l: -size.w / 2, t: -size.h / 2, r: size.w / 2, b: size.h / 2 };
  const whole = (l) => l.m.span(0, l.full.length);
  return {
    l: Math.min(...shown.map((l) => l.x + Math.min(0, l.ink[0]))),
    t: Math.min(...shown.map((l) => l.base + l.ink[1])),
    r: Math.max(...shown.map((l) => l.x + l.w + Math.max(0, l.ink[2] - whole(l)))),
    b: Math.max(...shown.map((l) => l.base + l.ink[3])),
  };
};
/** ส่วนที่ล้นตัวอักษรออกไปเมื่อขยับแยกชิ้น: หางและวรรณยุกต์ที่พ้นบรรทัด บวกเส้นขอบ */
const marginOf = ({ lines, looks }) => {
  const outline = Math.max(...looks.map((k) => k.stroke + k.stroke2));
  const over = lines.map((l) => Math.max(0, -l.ink[0], l.ink[2] - l.m.span(0, l.full.length), l.top - (l.base + l.ink[1]), l.base + l.ink[3] - (l.top + l.h)));
  return outline + Math.max(0, ...over) + 2;
};

// ---------- เวลา ----------

/** ช่วงเข้าและออกเป็นวินาที · คลิปสั้นย่อลูกเล่นลง ให้เหลือเวลาอ่านอย่างน้อยหนึ่งในสี่ */
export function timing({ t, mover }, duration) {
  const [a, b] = [mover.in.move === MOVES.none ? 0 : Math.max(0, number(t.animInDur, 0.5)), mover.out.move === MOVES.none ? 0 : Math.max(0, number(t.animOutDur, 0.4))];
  const k = Math.min(1, (duration * 0.75) / Math.max(a + b, 0.001));
  return { in: a * k, out: b * k };
}

/** คำไหนถึงคิว: แต่ละคำได้เวลาตามจำนวนตัวอักษร และคำสุดท้ายจบตอนท้ายคลิป → { now, since } */
function wordNow({ t, parts }, time, duration) {
  const weights = parts.word.map((w) => Math.max(2, w.text.replace(/\p{M}/gu, '').length));
  const total = weights.reduce((n, v) => n + v, 0) || 1;
  const all = (duration * 0.94) / (clamp(number(t.animLoopSpeed, 100), 10, 400) / 100);
  let from = 0;
  for (let i = 0; i < weights.length; i++) {
    const long = (weights[i] / total) * all;
    if (time < from + long || i === weights.length - 1) return { now: i, since: Math.max(0, time - from) };
    from += long;
  }
  return { now: 0, since: 0 };
}

// ---------- ตารางแปลงพิกัด [a b c d e f] แบบเดียวกับ canvas ----------

export const IDENTITY = [1, 0, 0, 1, 0, 0];
export const times = ([a, b, c, d, e, f], [A, B, C, D, E, F]) => [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f];
/** ขยับ dx, dy หมุน r องศา และขยาย รอบจุด x, y */
const move = (x, y, { dx = 0, dy = 0, r = 0, sx = 1, sy = 1 }) => {
  const [c, s] = [Math.cos((r * Math.PI) / 180), Math.sin((r * Math.PI) / 180)];
  const m = [c * sx, s * sx, -s * sy, c * sy];
  return [...m, x + dx - (m[0] * x + m[2] * y), y + dy - (m[1] * x + m[3] * y)];
};
const still = (m) => m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-6);
export const bounds = ({ l, t, r, b }, m) => {
  const xs = [l, r, l, r].map((x, i) => m[0] * x + m[2] * [t, t, b, b][i] + m[4]);
  const ys = [l, r, l, r].map((x, i) => m[1] * x + m[3] * [t, t, b, b][i] + m[5]);
  return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
};
const union = (a, b) => (!a ? b : !b ? a : { l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) });
const grow = (a, by) => a && { l: a.l - by, t: a.t - by, r: a.r + by, b: a.b + by };
const rectPath = ({ l, t, r, b }) => box(l, t, r, b);

// ---------- สี ----------

const alpha = (hex, percent) => `${hex}${Math.round(clamp(number(percent, 100) / 100) * 255).toString(16).padStart(2, '0')}`;
/** ไล่สีในกรอบ { l, t, w, h } มุมแบบเดียวกับ CSS (180 = บนลงล่าง) */
const gradient = ({ l, t, w, h }, angle, stops) => {
  const a = (number(angle, 180) * Math.PI) / 180;
  const [sx, sy] = [Math.sin(a), -Math.cos(a)];
  const half = (Math.abs(w * sx) + Math.abs(h * sy)) / 2;
  const [x, y] = [l + w / 2, t + h / 2];
  return { from: [x - sx * half, y - sy * half], to: [x + sx * half, y + sy * half], stops };
};
const spread = (colors) => colors.map((c, i) => [i / (colors.length - 1), c]);
const RAINBOW = ['#ff4d4d', '#ffb03a', '#fff04d', '#5dff6e', '#43d9ff', '#8f7bff', '#ff62e0'];

function fillOf({ t, block, lines }, look, line, hue) {
  if (hue !== undefined) {
    const n = RAINBOW.length;
    const stops = Array.from({ length: n * 2 + 1 }, (_, i) => [i / (n * 2), RAINBOW[i % n]]);
    const w = Math.max(block.w, 1);
    return { from: [block.l - w + w * hue, 0], to: [block.l + w + w * hue, 0], stops };
  }
  if (!look.gradientEnabled) return look.color;
  const area = t.gradientByLine ? { l: lines[line].x, t: lines[line].top, w: lines[line].w, h: lines[line].h } : block;
  return gradient(area, look.gradientAngle, spread([look.color, look.gradientMiddle, look.gradientColor].filter(Boolean)));
}

// ---------- สิ่งที่ต้องวาด ----------

function boxNode(layout, extra) {
  const { t, size, lines, block, em, edge, framed, shape } = layout;
  if (!framed) return null;
  const [l, top, r, b] = [-size.w / 2, -size.h / 2, size.w / 2, size.h / 2];
  const [padX, padY] = [number(t.bgPadding, 24) + edge, number(t.bgPadding, 24) * 0.45 + edge];
  const rows = lines.filter((x) => x.w > 0).map((x) => ({
    l: x.x - padX,
    r: x.x + x.w + padX,
    t: x === lines[0] ? block.t - padY : (t.boxFit === 'text' ? Math.min(x.top, x.base + x.ink[1]) : x.top) - padY * 0.35,
    b: x === lines.at(-1) ? block.t + block.h + padY : x.top + x.h + padY * 0.35,
  }));
  const parts = shape.draw({ l, t: top, r, b, x: 0, y: 0, w: size.w, h: size.h, rows: rows.length ? rows : [{ l, r, t: top, b }], em, radius: Math.max(0, number(t.bgRadius, 8)), line: edge });
  const paints = {
    bg: t.bgEnabled && (t.bgGradientEnabled ? gradient({ l, t: top, w: size.w, h: size.h }, t.bgGradientAngle, spread([alpha(t.bgColor, t.bgOpacity), alpha(t.bgGradientColor, t.bgOpacity)])) : alpha(t.bgColor, t.bgOpacity)),
    edge: t.boxBorderEnabled && t.boxBorderColor,
    accent: t.boxAccent,
    shade: t.bgEnabled && alpha(shade(t.bgColor, -0.28), t.bgOpacity),
    dark: t.bgEnabled && alpha(shade(t.bgColor, -0.55), t.bgOpacity),
  };
  const kids = parts.flatMap(({ d, fill, line, w, dash }) => {
    if (!d) return [];
    if (fill) return (paints[fill] ?? fill) ? [{ d, fill: paints[fill] ?? fill }] : [];
    const color = paints[line];
    const wide = w ?? edge;
    return color && wide > 0 ? [{ d, line: color, w: wide, dash }] : [];
  });
  const shadow = t.boxShadowEnabled ? [{ x: number(t.boxShadowOffsetX, 0), y: number(t.boxShadowOffsetY, 0), blur: number(t.boxShadowBlur, 0) * (extra.glow ?? 1), color: alpha(t.boxShadowColor, t.boxShadowOpacity * (extra.glow ?? 1)) }] : undefined;
  return { kids, shadow };
}

/**
 * ภาพของข้อความ ณ วินาที time ของคลิปที่ยาว duration → { inks, units, tree }
 *   units = ตัวอักษรแต่ละช่วงใน layout.runs: r ช่วงที่ · k สีชุดที่ (inks) · m ตารางแปลงพิกัด · a ความทึบ · c เห็นเฉพาะในกรอบนี้ (ไม่ขยับตาม m)
 *   tree = กลุ่มที่ซ้อนกัน { kids, m, a, clip, blur, shadow: [{ x, y, blur, color }], over: [{ d, fill }] ทาทับเฉพาะส่วนที่มีสี, alone: วาดแยกแผ่น }
 *     ข้างในเป็นเส้นทาง { d, fill, line, w, dash } หรือข้อความทุก unit { text: 'line2' | 'line' | 'fill' | 'cut', paint แทนสีเดิม, dx, dy }
 * tint = { color, amount } ย้อมทั้งก้อน (ทรานซิชันจางเป็นดำหรือขาว)
 */
export function titleAt(layout, time, duration, { tint } = {}) {
  const { t, looks, lines, runs, parts, block, em, mover, margin } = layout;
  const spans = timing(layout, duration);
  const [pIn, pOut] = [spans.in ? clamp(time / spans.in) : 1, spans.out ? clamp((duration - time) / spans.out) : 1];
  const speed = clamp(number(t.animLoopSpeed, 100), 10, 400) / 100;
  const middle = { x: block.l + block.w / 2, y: block.t + block.h / 2 };
  const full = grow(union({ l: -layout.size.w / 2, t: -layout.size.h / 2, r: layout.size.w / 2, b: layout.size.h / 2 }, layout.ink), margin + looks[0].size * 0.2);

  // ---------- ท่าที่กำลังเล่น ----------
  const playing = [];
  if (pIn < 1) playing.push({ by: mover.in.by, of: (i, n, u) => mover.in.move.at(share(mover.in.move, pIn, i, n), u) });
  if (pOut < 1) playing.push({ by: mover.out.by, of: (i, n, u) => mover.out.move.at(share(mover.out.move, pOut, mover.out.move.step ? i : n - 1 - i, n), u) });
  if (mover.loop !== LOOPS.none && !mover.loop.words) {
    const since = Math.max(0, time - spans.in) * speed;
    const ease = clamp(since / 0.3); // เริ่มขยับทีละน้อยหลังท่าเข้าจบ
    const soft = (s) => ({ ...s, dx: (s.dx ?? 0) * ease, dy: (s.dy ?? 0) * ease, r: (s.r ?? 0) * ease, s: 1 + ((s.s ?? 1) - 1) * ease });
    playing.push({ by: mover.loop.by ?? 'all', of: (i, n, u) => soft(mover.loop.at(mover.loop.by || since > 0 ? since : 0, u)) });
  }

  // ---------- ทั้งก้อน ----------
  const whole = { m: IDENTITY, a: 1 };
  for (const p of playing.filter((x) => x.by === 'all')) {
    const s = p.of(0, 1, { i: 0, x: 0 });
    whole.m = times(whole.m, move(0, 0, { dx: (s.dx ?? 0) * em + (s.px ?? 0), dy: (s.dy ?? 0) * em + (s.mask ?? 0) * (full.b - full.t), r: s.r, sx: (s.s ?? 1) * (s.sx ?? 1), sy: (s.s ?? 1) * (s.sy ?? 1) }));
    whole.a *= s.a ?? 1;
    if (s.blur) whole.blur = (whole.blur ?? 0) + s.blur * em;
    if (s.wipe !== undefined) whole.clip = rectPath({ ...full, r: mix(full.l, full.r, s.wipe) });
    if (s.mask) whole.clip = rectPath(full);
    for (const k of ['split', 'slice', 'glow', 'shine', 'hue']) if (s[k] !== undefined) whole[k] = s[k];
  }

  // ---------- สีของแต่ละบรรทัด ----------
  const inks = [];
  const inkOfLine = (line, hot) => {
    const look = lines[line].look;
    const at = inks.findIndex((k) => k.key === `${line}${hot}`);
    if (at >= 0) return at;
    return inks.push({ key: `${line}${hot}`, fill: hot ? t.accentColor : fillOf(layout, look, line, whole.hue), line: look.strokeColor, w: look.stroke * 2, line2: look.stroke2Color, w2: (look.stroke + look.stroke2) * 2 }) - 1;
  };

  // ---------- แต่ละชิ้น ----------
  const separate = playing.filter((x) => x.by !== 'all');
  const words = mover.loop.words ? { kind: t.animLoop, ...wordNow(layout, time, duration) } : null;
  let wordBox = null;
  const units = runs.flatMap((run, r) => {
    let [m, a, c, hot] = [IDENTITY, 1, undefined, false];
    for (const p of separate) {
      const list = parts[p.by];
      const i = run[p.by];
      const q = list[i];
      const [x, y] = [q.x + q.w / 2, q.y + q.h / 2];
      const s = p.of(i, list.length, { i, x: x - middle.x });
      const room = { l: q.x - margin, t: q.y - margin, r: q.x + q.w + margin, b: q.y + q.h + margin };
      m = times(m, move(x, y, { dx: (s.dx ?? 0) * q.em + (s.px ?? 0), dy: (s.dy ?? 0) * q.em + (s.mask ?? 0) * (room.b - room.t), r: s.r, sx: (s.s ?? 1) * (s.sx ?? 1), sy: (s.s ?? 1) * (s.sy ?? 1) }));
      a *= s.a ?? 1;
      if (s.wipe !== undefined && s.wipe < 1) c = { ...room, r: mix(room.l, room.r, s.wipe) };
      if (s.mask) c = room;
    }
    if (words) {
      const q = parts.word[run.word];
      const here = run.word === words.now;
      const p = clamp(words.since / 0.18);
      const [x, y] = [q.x + q.w / 2, q.y + q.h / 2];
      if (words.kind === 'karaoke') hot = run.word <= words.now;
      if (words.kind === 'spotlight') {
        hot = here;
        const near = here ? over(p, 2) : run.word === words.now - 1 ? 1 - slow(p) : 0;
        if (near) m = times(m, move(x, y, { sx: 1 + 0.14 * near, sy: 1 + 0.14 * near }));
      }
      if (words.kind === 'solo') {
        if (!here) return [];
        const s = mix(0.55, 1, over(p, 2.2));
        m = times(m, move(x, y, { dx: middle.x - x, dy: middle.y - y, sx: s, sy: s }));
        a *= clamp(p * 3);
      }
      if (words.kind === 'wordbox' && here && !wordBox) {
        const s = mix(0.9, 1, over(p, 2.4));
        // คำที่เขียนติดกันไม่มีช่องว่าง กล่องจึงแคบลงไม่ให้กินตัวอักษรของคำข้าง ๆ
        const room = (other) => (other?.line === q.line ? clamp(Math.max(other.x - q.x - q.w, q.x - other.x - other.w) * 0.8, q.em * 0.05, q.em * 0.22) : q.em * 0.22);
        wordBox = { m: move(x, y, { sx: s, sy: s }), kids: [{ d: box(q.x - room(parts.word[run.word - 1]), q.y + q.h * 0.04, q.x + q.w + room(parts.word[run.word + 1]), q.y + q.h * 0.98, q.em * 0.18), fill: t.accentColor }] };
      }
    }
    if (a <= 0.002) return [];
    const unit = { r, k: inkOfLine(run.line, hot) };
    if (!still(m)) unit.m = m;
    if (a < 0.998) unit.a = a;
    if (c) unit.c = [c.l, c.t, c.r - c.l, c.b - c.t];
    return [unit];
  });
  // ชิ้นที่ขยายใหญ่กว่าเพื่อนวาดทีหลัง จะได้ไม่โดนคำข้าง ๆ ทับ
  if (words?.kind === 'spotlight') units.sort((p, q) => (runs[p.r].word === words.now) - (runs[q.r].word === words.now));

  // ---------- ตัวอักษร: ตัวหนา 3 มิติ → เส้นขอบนอก → เส้นขอบ → สี ----------
  const outlined = [looks.some((k) => k.stroke > 0), looks.some((k) => k.stroke2 > 0)];
  const passes = [];
  if (t.depthEnabled && t.depthSize > 0) {
    const [deep, angle] = [number(t.depthSize, 10), (number(t.depthAngle, 90) * Math.PI) / 180];
    const n = Math.min(32, Math.ceil(deep / Math.max(1, em / 60)));
    for (let i = n; i >= 1; i--) {
      const at = { dx: (Math.cos(angle) * deep * i) / n, dy: (Math.sin(angle) * deep * i) / n, paint: t.depthColor };
      if (outlined[0] || outlined[1]) passes.push({ text: outlined[1] ? 'line2' : 'line', ...at });
      passes.push({ text: 'fill', ...at });
    }
  }
  if (outlined[1]) passes.push({ text: 'line2' });
  if (outlined[0]) passes.push({ text: 'line' });
  if (t.hollow) passes.push({ text: 'cut' });
  else passes.push({ text: 'fill' });
  // ขีดฆ่า ขึ้นหลังตัวอักษรที่มาทีละชิ้น
  const struck = lines.filter((l) => l.w > 0 && l.look.strike).map((l) => {
    const [y, high] = [l.base - l.m.ascent / 3, Math.max(1, l.look.size * 0.07)];
    return { d: box(l.x, y - high / 2, l.x + l.w, y + high / 2), fill: l.look.strikeColor };
  });
  if (struck.length) passes.push({ a: separate.length ? clamp(Math.min(pIn, pOut) * 3 - 2) : 1, kids: struck });
  const glow = whole.glow ?? 1;
  const shadow = [];
  if (t.shadowEnabled && t.shadowOpacity > 0) shadow.push({ x: number(t.shadowOffsetX, 0), y: number(t.shadowOffsetY, 0), blur: Math.max(0, number(t.shadowBlur, 0)), color: alpha(t.shadowColor, t.shadowOpacity) });
  if (t.glowEnabled && t.glowSize > 0 && glow > 0) {
    shadow.push({ x: 0, y: 0, blur: t.glowSize * 2.4, color: alpha(t.glowColor, 75 * glow) });
    shadow.push({ x: 0, y: 0, blur: t.glowSize * 0.8, color: alpha(t.glowColor, 100 * glow) });
  }
  let text = { kids: passes, shadow: shadow.length ? shadow : undefined, alone: t.hollow || undefined };
  if (whole.split) {
    // จอซ่า: เงาแดงกับฟ้าเหลื่อมออกไปสองข้าง และบางแถบของภาพเลื่อนหลุดที่
    const dx = whole.split * em;
    const ghost = (paint, x) => [...(outlined[0] ? [{ text: 'line', paint, dx: x }] : []), { text: 'fill', paint, dx: x }];
    text = { kids: [{ a: 0.85, kids: ghost('#ff2b5e', -dx) }, { a: 0.85, kids: ghost('#19e3ff', dx) }, text] };
    if (whole.slice !== undefined) {
      const area = grow(full, em * 0.5);
      const high = (area.b - area.t) / 7;
      text = { kids: Array.from({ length: 7 }, (_, i) => ({ clip: rectPath({ l: area.l - em, r: area.r + em, t: area.t + high * i, b: area.t + high * (i + 1) }), m: [1, 0, 0, 1, slip(whole.slice, i) * em, 0], kids: [text] })) };
    }
  }

  // ---------- กล่อง: ถ้าตัวอักษรมาทีละชิ้น กล่องขึ้นนำไปก่อน ----------
  const frame = boxNode(layout, whole);
  if (frame) {
    const lead = Math.min(...[[pIn, mover.in], [pOut, mover.out]].map(([p, x]) => (p < 1 && x.by !== 'all' ? clamp(p / 0.3) : 1)));
    if (lead < 1) Object.assign(frame, { a: lead, m: move(0, 0, { sx: mix(0.86, 1, slow(lead)), sy: mix(0.86, 1, slow(lead)) }) });
  }

  const tree = { kids: [frame, wordBox, text].filter(Boolean) };
  if (!still(whole.m)) tree.m = whole.m;
  if (whole.a < 0.998) tree.a = whole.a;
  if (whole.clip) tree.clip = whole.clip;
  if (whole.blur > 0.05) tree.blur = whole.blur;
  const paint = [];
  if (whole.shine !== undefined) {
    const [w, h] = [full.r - full.l, full.b - full.t];
    const x = full.l + w * whole.shine;
    const wide = Math.max(em * 0.9, w * 0.09);
    const sheen = { d: rectPath(full), fill: { from: [x, full.t + h * 0.62], to: [x + wide, full.t + h * 0.62 - wide * 0.36], stops: [[0, '#ffffff00'], [0.5, '#ffffffd9'], [1, '#ffffff00']] } };
    // มีกล่องทึบ แสงวิ่งผ่านทั้งป้าย ไม่มีก็วิ่งบนตัวอักษร
    if (frame && t.bgEnabled) paint.push(sheen);
    else text.over = [sheen];
  }
  if (tint?.amount > 0.002) paint.push({ d: rectPath(grow(full, em * 4)), fill: alpha(tint.color, tint.amount * 100) });
  if (paint.length) tree.over = paint;
  return { inks: inks.map(({ key: _key, ...ink }) => ink), units, tree };
}

const slip = (step, i) => {
  const v = Math.sin((step + 1) * 12.9898 + i * 78.233) * 43758.5453;
  const k = (v - Math.floor(v)) * 2 - 1;
  return Math.abs(k) > 0.55 ? k * 0.28 : 0;
};

// ---------- ขอบเขต ----------

/** ขอบของทุกอย่างที่ภาพนี้วาด รวมเงาและแสงเรือง · null = ไม่มีอะไรให้วาด */
export function extent(layout, { units, tree }) {
  const text = (node) =>
    units.reduce((sum, u) => {
      const run = layout.runs[u.r];
      const { top, h } = layout.lines[run.line];
      const area = grow({ l: run.x, r: run.x + run.w, t: top, b: top + h }, layout.margin);
      return union(sum, bounds(area, times([1, 0, 0, 1, node.dx ?? 0, node.dy ?? 0], u.m ?? IDENTITY)));
    }, null);
  const visit = (node) => {
    if (node.d) return grow(pathBounds(node.d), (node.w ?? 0) / 2 + 1);
    if (node.text) return text(node);
    let area = node.kids.reduce((sum, kid) => union(sum, visit(kid)), null);
    if (!area) return null;
    const bare = area;
    for (const s of node.shadow ?? []) area = union(area, grow({ l: bare.l + s.x, r: bare.r + s.x, t: bare.t + s.y, b: bare.b + s.y }, s.blur * 1.6 + 1));
    if (node.blur) area = grow(area, node.blur * 3);
    return node.m ? bounds(area, node.m) : area;
  };
  return visit(tree);
}

/** ขอบที่ข้อความนี้ไปถึงตลอดทั้งคลิป ใช้กำหนดขนาดแผ่นที่วาด */
export function reach(layout, duration) {
  const spans = timing(layout, duration);
  const at = [duration / 2];
  for (let i = 0; i <= 20; i++) at.push((spans.in * i) / 20, duration - (spans.out * i) / 20);
  if (layout.mover.loop !== LOOPS.none) for (let i = 0; i <= 60; i++) at.push(spans.in + ((duration - spans.in - spans.out) * i) / 60);
  const area = [...new Set(at)].reduce((sum, time) => union(sum, extent(layout, titleAt(layout, time, duration))), null);
  return grow(area ?? { l: 0, t: 0, r: 1, b: 1 }, layout.em * 0.12 + 2);
}

/** ภาพ ณ วินาทีนี้เหมือนตอนอยู่นิ่งไหม (ไม่ได้กำลังเข้า ออก หรือขยับ) */
export const isResting = (layout, time, duration) => {
  const spans = timing(layout, duration);
  return layout.mover.loop === LOOPS.none && time >= spans.in && time <= duration - spans.out;
};
/** วินาทีที่เห็นข้อความครบ ใช้ทำภาพตัวอย่าง */
export const restingTime = (layout, duration) => {
  const spans = timing(layout, duration);
  const { loop } = layout.mover;
  const speed = clamp(number(layout.t.animLoopSpeed, 100), 10, 400) / 100;
  return clamp(loop.words ? duration / 2 : spans.in + (loop.still ?? 0.6) / speed, spans.in, Math.max(spans.in, duration - spans.out));
};
