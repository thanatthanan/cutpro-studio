// ============================================================
// ลูกเล่นของข้อความ: ตอนเข้า ตอนออก และระหว่างอยู่บนจอ
// หน้าแอปและ Export คิดจากไฟล์นี้ไฟล์เดียว ท่าใหม่เพิ่มที่นี่ที่เดียว · ใช้ของ Node หรือของเบราว์เซอร์ไม่ได้
// ============================================================

export const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const mix = (a, b, p) => a + (b - a) * p;
const TAU = Math.PI * 2;

export const slow = (p) => 1 - (1 - p) ** 3; // เร็วแล้วค่อย ๆ หยุด
export const over = (p, s = 1.7) => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2; // เลยไปนิดแล้วกลับ
const bounce = (p) => {
  const [n, d] = [7.5625, 2.75];
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p - 1.5 / d) ** 2 + 0.75;
  if (p < 2.5 / d) return n * (p - 2.25 / d) ** 2 + 0.9375;
  return n * (p - 2.625 / d) ** 2 + 0.984375;
};

/** ค่าสุ่ม −1 ถึง 1 ที่ได้เท่าเดิมทุกครั้ง ภาพในแอปกับในวิดีโอจึงสุ่มได้เหมือนกัน */
export const chance = (...seed) => {
  let h = 2166136261;
  for (const s of seed) h = Math.imul(h ^ (Math.floor(s) + 0x9e37), 16777619);
  h = Math.imul(h ^ (h >>> 13), 1540483477);
  return ((h ^ (h >>> 15)) >>> 0) / 2147483647.5 - 1;
};

/** แบ่งข้อความให้ขยับทีละเท่าไร */
export const PIECES = { all: 'ทั้งก้อน', line: 'ทีละบรรทัด', word: 'ทีละคำ', char: 'ทีละตัวอักษร' };

/**
 * ท่าเข้า (เล่นย้อนกลับเป็นท่าออก ชื่อตอนออกคือ out) · p = 0 ยังไม่มา ถึง 1 อยู่ที่แล้ว · u = { i, x } ลำดับของชิ้น และระยะจากกลางข้อความ (px)
 * ค่าที่คืน: a ความทึบ · dx, dy ระยะ (เท่าของขนาดตัวอักษร) · px ระยะแนวนอนเป็น px · s, sx, sy ขนาด · r องศา
 *   blur ความเบลอ (เท่าของขนาดตัวอักษร) · wipe เปิดจากซ้ายมาแล้วกี่ส่วน · mask ยังซ่อนอยู่หลังขอบล่างกี่ส่วน · split สีเหลื่อม
 * by, seconds = แบ่งชิ้นและยาวกี่วินาทีเมื่อเลือกท่านี้ · whole = เล่นได้เฉพาะทั้งก้อน · step = ชิ้นโผล่ทันที · together = ทุกชิ้นพร้อมกัน
 */
export const MOVES = {
  none: { label: 'ไม่มี', at: () => ({}) },
  fade: { label: 'ค่อย ๆ ชัด', out: 'ค่อย ๆ จาง', at: (p) => ({ a: p }) },
  pop: { label: 'เด้ง', out: 'หดหายไป', at: (p) => ({ a: clamp(p * 5), s: mix(0.25, 1, over(p, 2.4)) }) },
  zoom: { label: 'ขยายเข้ามา', out: 'ย่อหายไป', at: (p) => ({ a: p, s: mix(0.7, 1, slow(p)) }) },
  stamp: { label: 'ปั๊มตรา', out: 'ลอยเข้าหาจอ', at: (p) => ({ a: clamp(p * 3.5), s: p < 0.55 ? mix(2.4, 0.93, (p / 0.55) ** 2) : mix(0.93, 1, slow((p - 0.55) / 0.45)) }) },
  rise: { label: 'ลอยขึ้น', out: 'จมลง', at: (p) => ({ a: clamp(p * 1.6), dy: 0.7 * (1 - slow(p)) }) },
  hop: { label: 'กระโดดขึ้น', out: 'กระโดดลง', by: 'word', at: (p) => ({ a: clamp(p * 4), dy: 1 - over(p, 2.6) }) },
  drop: { label: 'หล่นลงมา', out: 'เด้งกลับขึ้นไป', by: 'char', seconds: 0.9, at: (p) => ({ a: clamp(p * 5), dy: 1.3 * (bounce(p) - 1) }) },
  left: { label: 'เลื่อนจากซ้าย', out: 'เลื่อนออกซ้าย', at: (p) => ({ a: clamp(p * 2.5), dx: 3 * (slow(p) - 1) }) },
  right: { label: 'เลื่อนจากขวา', out: 'เลื่อนออกขวา', at: (p) => ({ a: clamp(p * 2.5), dx: 3 * (1 - slow(p)) }) },
  mask: { label: 'โผล่จากขอบ', out: 'หลบลงใต้ขอบ', by: 'line', at: (p) => ({ mask: 1 - slow(p) }) },
  wipe: { label: 'ปาดเปิด', out: 'ปาดปิด', at: (p) => ({ wipe: slow(p) }) },
  type: { label: 'พิมพ์ดีด', out: 'ลบทีละตัว', by: 'char', seconds: 1.2, step: true, at: (p) => ({ a: p > 0 ? 1 : 0 }) },
  stretch: { label: 'กางออก', out: 'หุบเข้า', at: (p) => ({ a: clamp(p * 6), sx: Math.max(0.01, over(p, 1.2)) }) },
  flip: { label: 'พลิกขึ้น', out: 'พลิกลง', at: (p) => ({ a: clamp(p * 6), sy: Math.max(0.01, over(p, 1.6)) }) },
  spin: { label: 'หมุนเข้า', out: 'หมุนออก', at: (p) => ({ a: clamp(p * 3), s: mix(0.2, 1, slow(p)), r: 110 * (over(p, 1.4) - 1) }) },
  gather: { label: 'ตัวอักษรรวมกัน', out: 'ตัวอักษรแยกออก', by: 'char', seconds: 0.8, together: true, at: (p, u) => ({ a: clamp(p * 1.4), px: u.x * 0.5 * (1 - slow(p)) }) },
  scatter: {
    label: 'กระจายแล้วรวม', out: 'กระจายหายไป', by: 'char', seconds: 0.9,
    at: (p, u) => {
      const far = 1 - slow(p);
      return { a: clamp(p * 2.5), s: 1 - 0.6 * far, dx: 2.4 * chance(u.i, 1) * far, dy: 1.8 * chance(u.i, 2) * far, r: 90 * chance(u.i, 3) * far };
    },
  },
  blur: { label: 'เบลอแล้วชัด', out: 'เบลอหายไป', whole: true, at: (p) => ({ a: p, blur: 0.3 * (1 - slow(p)) }) },
  glitch: { label: 'จอซ่า', whole: true, at: (p) => (p >= 1 ? {} : { a: p < 0.1 ? 0 : 1, split: 0.13 * (1 - p), dx: 0.25 * chance(p * 9, 5) * (1 - p), slice: Math.floor(p * 9) }) },
};

/** ความคืบหน้าของชิ้นที่ i จาก n ชิ้น เมื่อทั้งท่าเดินไปแล้ว p */
export function share(move, p, i, n) {
  if (move.step) return p * n > i ? 1 : 0;
  if (n < 2 || move.together) return p;
  const each = n > 12 ? 0.35 : 0.5; // แต่ละชิ้นใช้เวลากี่ส่วนของทั้งหมด
  return clamp((p - (i / (n - 1)) * (1 - each)) / each);
}

/**
 * ลูกเล่นระหว่างอยู่บนจอ · t = วินาที (คูณความเร็วที่ตั้งไว้แล้ว) · ค่าที่คืนเหมือนท่าเข้า และมีเพิ่มคือ
 *   glow ความสว่างของแสงเรือง · shine แถบแสงอยู่ตรงไหน (0 ซ้าย ถึง 1 ขวา) · hue เลื่อนสีรุ้งไปกี่รอบ · slice สลับแถบภาพชุดที่เท่าไร
 * by = ขยับแยกทีละชิ้น · words = เปลี่ยนไปทีละคำจนครบตอนท้ายคลิป (ดู wordNow ใน titleScene.mjs) · still = วินาทีที่ใช้ทำภาพตัวอย่าง
 */
export const LOOPS = {
  none: { label: 'อยู่นิ่ง', at: () => ({}) },
  pulse: { label: 'เต้นตุบ ๆ', at: (t) => ({ s: 1 + 0.07 * Math.max(0, Math.sin(t * TAU * 1.1)) ** 2 }) },
  float: { label: 'ลอยไปมา', at: (t) => ({ dy: 0.1 * Math.sin(t * TAU * 0.35) }) },
  swing: { label: 'แกว่ง', still: 0.83, at: (t) => ({ r: 3.5 * Math.sin(t * TAU * 0.6) }) },
  shake: { label: 'สั่น', at: (t) => ({ dx: 0.045 * chance(t * 15, 1), dy: 0.045 * chance(t * 15, 2), r: 1.2 * chance(t * 15, 3) }) },
  wave: { label: 'คลื่นตัวอักษร', by: 'char', at: (t, u) => ({ dy: 0.13 * Math.sin(TAU * (t * 0.8 - u.i * 0.09)) }) },
  jump: { label: 'กระโดดทีละคำ', by: 'word', at: (t, u) => ({ dy: -0.3 * Math.max(0, Math.sin(TAU * (t * 0.8 - u.i * 0.16))) ** 3 }) },
  blink: { label: 'กะพริบ', still: 1, at: (t) => ({ a: (t * 1.4) % 1 < 0.62 ? 1 : 0.12 }) },
  flicker: {
    label: 'ไฟนีออนติด ๆ ดับ ๆ',
    still: 1,
    at: (t) => ((t * 0.45) % 1 < 0.3 && chance(t * 18, 7) > 0.2 ? { a: 0.5, glow: 0.12 } : { glow: 0.92 + 0.08 * Math.sin(t * 40) }),
  },
  shine: { label: 'แสงวิ่งผ่าน', still: 2, at: (t) => ({ shine: ((t * 0.45) % 1) * 1.9 - 0.45 }) },
  rainbow: { label: 'สีรุ้งวิ่ง', at: (t) => ({ hue: (t * 0.4) % 1 }) },
  glitch: {
    label: 'จอซ่าเป็นพัก ๆ',
    still: 1.5,
    at: (t) => ((t * 0.7) % 1 < 0.22 ? { split: 0.05 + 0.05 * Math.abs(chance(t * 14, 4)), dx: 0.07 * chance(t * 14, 5), slice: Math.floor(t * 14) } : { split: 0.018 }),
  },
  karaoke: { label: 'ไล่สีทีละคำ', words: true, at: () => ({}) },
  spotlight: { label: 'เน้นทีละคำ', words: true, at: () => ({}) },
  wordbox: { label: 'กล่องวิ่งตามคำ', words: true, at: () => ({}) },
  solo: { label: 'ขึ้นทีละคำกลางจอ', words: true, at: () => ({}) },
};
