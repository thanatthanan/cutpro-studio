// ============================================================
// กรอบของข้อความ: แต่ละแบบบอกเส้นทางเป็นข้อความแบบ SVG (มีแค่ M L C Z และเลขคู่ x y เสมอ)
// หน้าแอปและ Export ใช้ร่วมกัน กรอบใหม่เพิ่มที่นี่ที่เดียว · ใช้ของ Node หรือของเบราว์เซอร์ไม่ได้
// ============================================================
import { chance, clamp, mix } from './titleMotion.mjs';

const f = (v) => Math.round(v * 100) / 100;
const at = ([x, y]) => `${f(x)} ${f(y)}`;
const line = (points) => `M${points.map(at).join('L')}`;
export const polygon = (points) => `${line(points)}Z`;
const curve = (a, b, c) => `C${at(a)} ${at(b)} ${at(c)}`;
const toward = (a, b, d) => {
  const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [a[0] + ((b[0] - a[0]) * d) / far, a[1] + ((b[1] - a[1]) * d) / far];
};

/** รูปหลายเหลี่ยมมุมมน radius = ตัวเลขเดียว หรือของแต่ละมุม */
export function rounded(points, radius) {
  const n = points.length;
  const corners = points.map((p, i) => {
    const [before, after] = [points[(i + n - 1) % n], points[(i + 1) % n]];
    const half = Math.min(Math.hypot(before[0] - p[0], before[1] - p[1]), Math.hypot(after[0] - p[0], after[1] - p[1])) / 2;
    const r = Math.min(half, Array.isArray(radius) ? radius[i] : radius);
    return { p, r, from: toward(p, before, r), to: toward(p, after, r) };
  });
  const bend = ({ p, r, from, to }) => (r < 0.01 ? '' : curve(toward(from, p, r * 0.5523), toward(to, p, r * 0.5523), to));
  return `M${at(corners[0].from)}${bend(corners[0])}${corners.slice(1).map((c) => `L${at(c.from)}${bend(c)}`).join('')}Z`;
}
const corners = (l, t, r, b) => [[l, t], [r, t], [r, b], [l, b]];
export const box = (l, t, r, b, radius = 0) => rounded(corners(l, t, r, b), radius);

const round = (x, y, rx, ry = rx, back = false) => {
  const [kx, ky] = [rx * 0.5523, ry * 0.5523 * (back ? -1 : 1)];
  const s = back ? -1 : 1;
  return `M${at([x - rx, y])}${curve([x - rx, y - ky], [x - kx, y - ry * s], [x, y - ry * s])}${curve([x + kx, y - ry * s], [x + rx, y - ky], [x + rx, y])}${curve([x + rx, y + ky], [x + kx, y + ry * s], [x, y + ry * s])}${curve([x - kx, y + ry * s], [x - rx, y + ky], [x - rx, y])}Z`;
};

/** เส้นโค้งที่ลากผ่านทุกจุด */
const through = (points) =>
  `M${at(points[0])}${points.slice(1).map((p, i) => {
    const [a, b, d] = [points[Math.max(0, i - 1)], points[i], points[Math.min(points.length - 1, i + 2)]];
    return curve([b[0] + (p[0] - a[0]) / 6, b[1] + (p[1] - a[1]) / 6], [p[0] - (d[0] - b[0]) / 6, p[1] - (d[1] - b[1]) / 6], p);
  }).join('')}`;

/** จุดรอบกล่องที่มุมมนมาก ยิ่ง power สูงยิ่งเหมือนสี่เหลี่ยม */
const ring = (b, count, power, reach) =>
  Array.from({ length: count }, (_, i) => {
    const a = ((i + 0.5) / count) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const k = (Math.abs(c) ** power + Math.abs(s) ** power) ** (-1 / power);
    const out = reach(i);
    return [b.x + c * k * (b.w / 2 + out), b.y + s * k * (b.h / 2 + out)];
  });

/** เดินจากซ้ายไปขวาด้วยจุดที่ขยับขึ้นลงเล็กน้อย เหมือนฉีกหรือวาดด้วยมือ */
const uneven = (from, to, y, gap, high, seed) => {
  const n = Math.max(2, Math.round(Math.abs(to - from) / gap));
  return Array.from({ length: n + 1 }, (_, i) => [mix(from, to, i / n), y + high * chance(i, seed)]);
};

/** กล่องที่กอดความกว้างของแต่ละบรรทัด บรรทัดที่กว้างต่างกันนิดเดียวให้เท่ากันไปเลย */
function hug(rows, radius, em) {
  const edge = rows.map((r) => ({ ...r }));
  const near = Math.max(radius * 2, em * 0.35);
  for (let again = 0; again < rows.length; again++) {
    for (let i = 1; i < edge.length; i++) {
      const [a, b] = [edge[i - 1], edge[i]];
      if (Math.abs(a.l - b.l) < near) a.l = b.l = Math.min(a.l, b.l);
      if (Math.abs(a.r - b.r) < near) a.r = b.r = Math.max(a.r, b.r);
    }
  }
  // แถวที่กว้างกว่ากินพื้นที่ระหว่างบรรทัด ข้อความของแถวที่แคบกว่าจึงไม่โดนตัด
  const joints = edge.slice(1).map((r, i) => (edge[i].r - edge[i].l > r.r - r.l ? edge[i].b : r.t));
  const right = edge.flatMap((r, i) => [[r.r, i ? joints[i - 1] : r.t], [r.r, joints[i] ?? r.b]]);
  const left = edge.flatMap((r, i) => [[r.l, i ? joints[i - 1] : r.t], [r.l, joints[i] ?? r.b]]).reverse();
  const outline = [...right, ...left].filter(([x, y], i, all) => {
    const [a, c] = [all[(i + all.length - 1) % all.length], all[(i + 1) % all.length]];
    return !(a[0] === x && c[0] === x) && !(a[1] === y && c[1] === y);
  });
  return rounded(outline, radius);
}

/** เส้นที่ลากด้วยมือ: โค้งนิด ๆ และเลยมุมหน่อย */
const stroke = ([x1, y1], [x2, y2], wild, seed) => {
  const w = (i) => wild * chance(i, seed);
  return `M${at([x1 + w(1), y1 + w(2)])}${curve([mix(x1, x2, 0.33) + w(3), mix(y1, y2, 0.33) + w(4)], [mix(x1, x2, 0.67) + w(5), mix(y1, y2, 0.67) + w(6)], [x2 + w(7), y2 + w(8)])}`;
};

/**
 * b = กล่องรอบข้อความ: l, t, r, b ขอบ · x, y กลาง · w, h · rows กล่องของแต่ละบรรทัด · em ขนาดตัวอักษร · radius มุมโค้ง · line ความหนาเส้น
 * draw คืนชิ้นที่วาดจากล่างขึ้นบน [{ d, fill, line, w, dash }] สีเป็นชื่อ: bg พื้น · edge เส้น · accent สีรอง · shade พื้นที่เข้มขึ้น หรือ #rrggbb
 * pad = เว้นที่เพิ่มรอบข้อความ [ซ้าย บน ขวา ล่าง] เป็น px · lines = เป็นลายเส้นล้วน ไม่มีพื้น · accent = ใช้สีรองด้วย
 */
export const SHAPES = {
  rect: {
    label: 'กล่อง',
    draw: ({ l, t, r, b, w, h, radius, line: e }) => {
      const round = Math.min(radius, w / 2, h / 2);
      return [
        { d: box(l, t, r, b, round), fill: 'bg' },
        { d: box(l + e / 2, t + e / 2, r - e / 2, b - e / 2, Math.max(0, round - e / 2)), line: 'edge' },
      ];
    },
  },
  lines: {
    label: 'กล่องตามบรรทัด',
    draw: ({ rows, radius, em }) => {
      const d = hug(rows, Math.min(radius, em * 0.45), em);
      return [{ d, fill: 'bg' }, { d, line: 'edge' }];
    },
  },
  pill: {
    label: 'แคปซูล',
    pad: (em) => [em * 0.2, 0, em * 0.2, 0],
    draw: ({ l, t, r, b, h, em, line: e }) => {
      const round = Math.min(h / 2, em);
      return [{ d: box(l, t, r, b, round), fill: 'bg' }, { d: box(l + e / 2, t + e / 2, r - e / 2, b - e / 2, round - e / 2), line: 'edge' }];
    },
  },
  bubble: {
    label: 'กรอบคำพูด',
    draw: ({ l, t, r, b, w, em, radius }) => {
      const x = l + Math.min(w * 0.28, em * 1.4);
      const tail = em * 0.5;
      const d = rounded([[l, t], [r, t], [r, b], [x + tail * 0.9, b], [x - tail * 0.35, b + tail], [x, b], [l, b]], [radius, radius, radius, 0, em * 0.05, 0, radius]);
      return [{ d, fill: 'bg' }, { d, line: 'edge' }];
    },
  },
  chat: {
    label: 'ข้อความแชต',
    draw: ({ l, t, r, b, h, em }) => {
      const k = Math.min(h / 2, em * 0.62);
      const tail = em * 0.24;
      const d = `M${at([l + k, t])}L${at([r - k, t])}${curve([r - k * 0.45, t], [r, t + k * 0.45], [r, t + k])}L${at([r, b - k * 0.7])}${curve([r, b - k * 0.25], [r + tail * 0.5, b - tail * 0.2], [r + tail * 1.5, b])}${curve([r + tail * 0.4, b + tail * 0.12], [r - tail * 0.7, b - tail * 0.1], [r - tail * 1.5, b - tail * 0.75])}${curve([r - k * 0.6, b - tail * 0.1], [r - k * 0.9, b], [r - k, b])}L${at([l + k, b])}${curve([l + k * 0.45, b], [l, b - k * 0.45], [l, b - k])}L${at([l, t + k])}${curve([l, t + k * 0.45], [l + k * 0.45, t], [l + k, t])}Z`;
      return [{ d, fill: 'bg' }, { d, line: 'edge' }];
    },
  },
  cloud: {
    label: 'กรอบความคิด',
    pad: (em) => [em * 0.35, em * 0.2, em * 0.35, em * 0.2],
    draw: (k) => {
      const { l, b, w, h, em } = k;
      const points = ring(k, Math.max(9, Math.round((w + h) / em / 0.62)), 3.4, () => 0);
      const d = `M${at(points[0])}${points.map((p, i) => {
        const q = points[(i + 1) % points.length];
        const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
        const [ox, oy] = [dy * 0.62, -dx * 0.62];
        return curve([p[0] + ox - dx * 0.12, p[1] + oy - dy * 0.12], [q[0] + ox + dx * 0.12, q[1] + oy + dy * 0.12], q);
      }).join('')}Z`;
      const dots = [round(l + em * 0.55, b + em * 0.5, em * 0.2, em * 0.17), round(l + em * 0.15, b + em * 0.85, em * 0.11, em * 0.1)].join('');
      return [{ d: d + dots, fill: 'bg' }, { d: d + dots, line: 'edge' }];
    },
  },
  burst: {
    label: 'ระเบิดดาว',
    pad: (em) => [em * 0.45, em * 0.3, em * 0.45, em * 0.3],
    draw: (k) => {
      const count = Math.max(14, Math.round((k.w + k.h) / k.em / 0.32)) * 2;
      const d = rounded(ring(k, count, 3.6, (i) => k.em * (i % 2 ? 0.42 + 0.14 * chance(i, 3) : 0.06)), k.radius * 0.2);
      return [{ d, fill: 'bg' }, { d, line: 'edge' }];
    },
  },
  ribbon: {
    label: 'ริบบิ้น',
    pad: (em) => [em * 0.15, 0, em * 0.15, 0],
    draw: ({ l, t, r, b, h, em }) => {
      const [out, drop, fold] = [em * 0.85, Math.min(h * 0.22, em * 0.3), em * 0.32];
      const tail = (x, s) => polygon([[x + s * fold, t + drop], [x - s * out, t + drop], [x - s * out * 0.55, t + drop + h / 2], [x - s * out, b + drop], [x + s * fold, b + drop]]);
      const crease = (x, s) => polygon([[x, b], [x + s * fold, b], [x + s * fold, b + drop]]);
      return [
        { d: tail(l, 1) + tail(r, -1), fill: 'shade' },
        { d: crease(l, 1) + crease(r, -1), fill: 'dark' },
        { d: box(l, t, r, b), fill: 'bg' },
        { d: `${line([[l, t + em * 0.12], [r, t + em * 0.12]])}${line([[l, b - em * 0.12], [r, b - em * 0.12]])}`, line: 'edge' },
      ];
    },
  },
  flag: {
    label: 'ธงปลายแฉก',
    pad: (em) => [0, 0, em * 0.45, 0],
    draw: ({ l, t, r, b, y, em }) => {
      const d = polygon([[l, t], [r, t], [r - em * 0.4, y], [r, b], [l, b]]);
      return [{ d, fill: 'bg' }, { d, line: 'edge' }];
    },
  },
  arrow: {
    label: 'ป้ายบอกทาง',
    pad: (em) => [0, 0, em * 0.2, 0],
    draw: ({ l, t, r, b, y, h, radius }) => {
      const d = rounded([[l, t], [r, t], [r + h * 0.42, y], [r, b], [l, b]], [radius, radius * 0.5, radius * 0.5, radius * 0.5, radius]);
      return [{ d, fill: 'bg' }, { d, line: 'edge' }];
    },
  },
  slant: {
    label: 'กล่องเฉียง',
    accent: true,
    pad: (em) => [em * 0.2, 0, em * 0.2, 0],
    draw: ({ l, t, r, b, em, radius }) => {
      const s = em * 0.3;
      const shape = (dx, dy) => rounded([[l + s + dx, t + dy], [r + s + dx, t + dy], [r - s + dx, b + dy], [l - s + dx, b + dy]], radius);
      return [{ d: shape(-em * 0.16, em * 0.16), fill: 'accent' }, { d: shape(0, 0), fill: 'bg' }, { d: shape(0, 0), line: 'edge' }];
    },
  },
  hex: {
    label: 'หกเหลี่ยม',
    accent: true,
    pad: (em) => [em * 0.1, 0, em * 0.1, 0],
    draw: ({ l, t, r, b, y, em, line: e }) => {
      const shape = (k) => polygon([[l - em * 0.45 + k * 1.2, y], [l + k * 0.6, t + k], [r - k * 0.6, t + k], [r + em * 0.45 - k * 1.2, y], [r - k * 0.6, b - k], [l + k * 0.6, b - k]]);
      return [{ d: shape(0), fill: 'bg' }, { d: shape(e / 2), line: 'edge' }, { d: shape(e / 2 + em * 0.12), line: 'accent', w: Math.max(1, e * 0.4) }];
    },
  },
  tag: {
    label: 'ป้ายราคา',
    accent: true,
    pad: (em) => [em * 0.75, 0, 0, 0],
    draw: ({ l, t, r, b, y, h, em, radius }) => {
      const cut = Math.min(h * 0.38, em * 0.7);
      const d = rounded([[l, y - h * 0.16], [l + cut, t], [r, t], [r, b], [l + cut, b], [l, y + h * 0.16]], radius);
      const hole = [l + em * 0.48, y, em * 0.15];
      return [{ d: d + round(...hole, hole[2], true), fill: 'bg' }, { d, line: 'edge' }, { d: round(...hole), line: 'accent', w: em * 0.045 }];
    },
  },
  ticket: {
    label: 'คูปอง',
    accent: true,
    pad: (em) => [em * 0.75, 0, em * 0.2, 0],
    draw: ({ l, t, r, b, y, em }) => {
      const n = em * 0.24;
      const k = n * 0.5523;
      const x = l + em * 0.72;
      const d = `M${at([l, t])}L${at([r, t])}L${at([r, y - n])}${curve([r - k * 1.6, y - n], [r - n, y - k], [r - n, y])}${curve([r - n, y + k], [r - k * 1.6, y + n], [r, y + n])}L${at([r, b])}L${at([l, b])}L${at([l, y + n])}${curve([l + k * 1.6, y + n], [l + n, y + k], [l + n, y])}${curve([l + n, y - k], [l + k * 1.6, y - n], [l, y - n])}Z`;
      return [{ d, fill: 'bg' }, { d, line: 'edge' }, { d: line([[x, t + em * 0.12], [x, b - em * 0.12]]), line: 'accent', w: em * 0.045, dash: [em * 0.12, em * 0.1] }];
    },
  },
  window: {
    label: 'หน้าต่างคอม',
    accent: true,
    pad: (em) => [0, em * 0.5, 0, 0],
    draw: ({ l, t, r, b, em, radius }) => {
      const bar = em * 0.5;
      const k = Math.min(radius, bar);
      return [
        { d: box(l, t, r, b, k), fill: 'bg' },
        { d: rounded(corners(l, t, r, t + bar), [k, k, 0, 0]), fill: 'accent' },
        ...['#ff5f57', '#febc2e', '#28c840'].map((fill, i) => ({ d: round(l + em * (0.36 + i * 0.32), t + bar / 2, em * 0.1), fill })),
        { d: box(l, t, r, b, k), line: 'edge' },
        { d: line([[l, t + bar], [r, t + bar]]), line: 'edge' },
      ];
    },
  },
  film: {
    label: 'แผ่นฟิล์ม',
    accent: true,
    pad: (em) => [em * 0.1, em * 0.32, em * 0.1, em * 0.32],
    draw: ({ l, t, r, b, w, em }) => {
      const n = Math.max(3, Math.round(w / em / 0.42));
      const gap = w / n;
      const [hw, hh] = [gap * 0.27, em * 0.085];
      const holes = Array.from({ length: n }, (_, i) => [t + em * 0.2, b - em * 0.2].map((y) => box(l + gap * (i + 0.5) - hw, y - hh, l + gap * (i + 0.5) + hw, y + hh, em * 0.04)).join('')).join('');
      return [{ d: box(l, t, r, b), fill: 'bg' }, { d: holes, fill: 'accent' }];
    },
  },
  tape: {
    label: 'เทปกาว',
    pad: (em) => [em * 0.15, 0, em * 0.15, 0],
    draw: ({ l, t, r, b, h, em }) => {
      const n = Math.max(4, Math.round(h / em / 0.16)) * 2;
      const teeth = (x, s) => Array.from({ length: n + 1 }, (_, i) => [x + (i % 2 ? s * em * 0.09 : 0), mix(t, b, i / n)]);
      return [
        { d: polygon([...teeth(r, 1), ...teeth(l, -1).reverse()]), fill: 'bg' },
        { d: box(l, t + h * 0.12, r, t + h * 0.2), fill: '#ffffff40' },
        { d: box(l, b - h * 0.14, r, b - h * 0.09), fill: '#0000000f' },
      ];
    },
  },
  torn: {
    label: 'กระดาษฉีก',
    accent: true,
    pad: (em) => [em * 0.1, em * 0.06, em * 0.1, em * 0.06],
    draw: ({ l, t, r, b, em }) => {
      const sheet = (drop, seed, more) => polygon([...uneven(l - more, r + more, t + drop, em * 0.17, em * 0.06, seed), ...uneven(r + more, l - more, b + drop, em * 0.17, em * 0.08, seed + 1)]);
      return [{ d: sheet(em * 0.09, 5, em * 0.02), fill: 'accent' }, { d: sheet(0, 9, 0), fill: 'bg' }];
    },
  },
  brush: {
    label: 'รอยแปรง',
    pad: (em) => [em * 0.3, em * 0.04, em * 0.3, em * 0.04],
    draw: ({ l, t, r, b, h, em }) => {
      const hairs = Math.max(7, Math.round(h / em / 0.11));
      // ขนแปรงยาวสั้นไม่เท่ากัน: ต้นรอยสั้นและทึบ ปลายรอยลากยาวเป็นเส้น
      const end = (x, s, long, seed) => Array.from({ length: hairs * 2 + 1 }, (_, i) => [
        x + s * em * (i % 2 ? long * (0.12 + 0.88 * Math.abs(chance(i, seed)) ** 1.7) : 0.04 * chance(i, seed)),
        mix(t, b, clamp((i + (i % 2 ? 0.2 : 0.75) * chance(i, seed + 7)) / (hairs * 2))),
      ]);
      // เส้นที่สีแห้ง จบก่อนถึงขอบแถบ
      const dry = Array.from({ length: 5 }, (_, i) => {
        const [y, long, thick] = [mix(t, b, 0.12 + i * 0.19 + 0.05 * chance(i, 31)), em * (0.4 + 1.3 * Math.abs(chance(i, 37))), em * (0.01 + 0.012 * Math.abs(chance(i, 43)))];
        const [x, thickest] = [r - em * 0.05, r - em * 0.05 - long * 0.3];
        return polygon([[x - long, y], [thickest, y - thick], [x, y], [thickest, y + thick]]);
      }).join('');
      return [
        { d: polygon([...uneven(l, r, t, em * 0.9, em * 0.035, 11), ...end(r, 1, 0.62, 17), ...uneven(r, l, b, em * 0.8, em * 0.04, 13), ...end(l, -1, 0.22, 19).reverse()]), fill: 'bg' },
        { d: dry, fill: '#ffffff33' },
      ];
    },
  },
  marker: {
    label: 'ปากกาไฮไลต์',
    draw: ({ rows, em }) => [
      {
        d: rows.map(({ l, r, t, b }, i) => {
          const [y1, y2] = [mix(t, b, 0.14), mix(t, b, 0.94)];
          const k = (n) => em * 0.05 * chance(n, i, 41);
          return rounded([[l + em * 0.02 + k(1), y1 + em * 0.05 + k(2)], [r + em * 0.08 + k(3), y1 + k(4)], [r - em * 0.02 + k(5), y2 + k(6)], [l - em * 0.08 + k(7), y2 - em * 0.03 + k(8)]], em * 0.06);
        }).join(''),
        fill: 'bg',
      },
    ],
  },
  bar: {
    label: 'แถบข้าง',
    accent: true,
    pad: (em) => [em * 0.22, 0, 0, 0],
    draw: ({ l, t, r, b, em, radius }) => [
      { d: box(l, t, r, b, radius), fill: 'bg' },
      { d: box(l, t, l + em * 0.16, b, Math.min(radius, em * 0.08)), fill: 'accent' },
    ],
  },
  corners: {
    label: 'มุมกล้อง',
    lines: true,
    draw: ({ l, t, r, b, w, h, em }) => {
      const k = Math.min(em * 0.6, w / 3, h / 3);
      return [{ d: [[l, t, 1, 1], [r, t, -1, 1], [r, b, -1, -1], [l, b, 1, -1]].map(([x, y, sx, sy]) => line([[x + sx * k, y], [x, y], [x, y + sy * k]])).join(''), line: 'edge' }];
    },
  },
  double: {
    label: 'เส้นคู่',
    draw: ({ l, t, r, b, em, radius, line: e }) => {
      const k = e + em * 0.09;
      return [
        { d: box(l, t, r, b, radius), fill: 'bg' },
        { d: box(l + e / 2, t + e / 2, r - e / 2, b - e / 2, radius), line: 'edge' },
        { d: box(l + k, t + k, r - k, b - k, Math.max(0, radius - k)), line: 'edge', w: Math.max(1, e * 0.4) },
      ];
    },
  },
  rails: {
    label: 'เส้นบนล่าง',
    lines: true,
    draw: ({ l, t, r, b }) => [{ d: `${line([[l, t], [r, t]])}${line([[l, b], [r, b]])}`, line: 'edge' }],
  },
  underline: {
    label: 'ขีดเส้นใต้',
    lines: true,
    draw: ({ l, r, b }) => [{ d: line([[l, b], [r, b]]), line: 'edge' }],
  },
  swoosh: {
    label: 'ตวัดเส้นใต้',
    lines: true,
    draw: ({ l, r, b, w, em }) => [
      { d: `M${at([l, b + em * 0.02])}${curve([l + w * 0.3, b - em * 0.13], [l + w * 0.68, b - em * 0.14], [r, b - em * 0.04])}${curve([l + w * 0.72, b - em * 0.02], [l + w * 0.4, b + em * 0.03], [l + w * 0.22, b + em * 0.17])}`, line: 'edge' },
    ],
  },
  sketch: {
    label: 'กรอบวาดมือ',
    draw: ({ l, t, r, b, em }) => {
      const k = em * 0.05;
      const side = [[[l - k, t], [r + k, t]], [[r, t - k], [r, b + k]], [[r + k, b], [l - k, b]], [[l, b + k], [l, t - k]]];
      return [{ d: box(l, t, r, b), fill: 'bg' }, { d: [51, 57].flatMap((seed, j) => side.map(([p, q], i) => stroke(p, q, em * (0.05 + j * 0.04), seed + i))).join(''), line: 'edge' }];
    },
  },
  circled: {
    label: 'วงด้วยปากกา',
    lines: true,
    pad: (em, w, h) => [w * 0.06 + em * 0.2, h * 0.12, w * 0.06 + em * 0.2, h * 0.12],
    draw: ({ x, y, w, h, em }) => {
      const n = 26;
      const points = Array.from({ length: n + 1 }, (_, i) => {
        const a = -2.2 + (i / n) * Math.PI * 2.22;
        const k = 1 + (i / n - 0.5) * 0.1 + 0.012 * chance(i, 61);
        return [x + Math.cos(a) * (w / 2) * k, y + Math.sin(a) * (h / 2 + em * 0.08) * k];
      });
      return [{ d: through(points), line: 'edge' }];
    },
  },
  thai: {
    label: 'ย่อมุมแบบไทย',
    pad: (em) => [em * 0.3, em * 0.12, em * 0.3, em * 0.12],
    draw: ({ l, t, r, b, x, em, line: e }) => {
      const steps = (k) => {
        const s = em * 0.2;
        const [L, T, R, B] = [l + k, t + k, r - k, b - k];
        return polygon([
          [L, T + 2 * s], [L + s, T + 2 * s], [L + s, T + s], [L + 2 * s, T + s], [L + 2 * s, T],
          [R - 2 * s, T], [R - 2 * s, T + s], [R - s, T + s], [R - s, T + 2 * s], [R, T + 2 * s],
          [R, B - 2 * s], [R - s, B - 2 * s], [R - s, B - s], [R - 2 * s, B - s], [R - 2 * s, B],
          [L + 2 * s, B], [L + 2 * s, B - s], [L + s, B - s], [L + s, B - 2 * s], [L, B - 2 * s],
        ]);
      };
      const petal = (y) => {
        const k = em * 0.2;
        const leaf = (dx, dy) => `M${at([x, y])}${curve([x + (dx - dy) * k * 0.5, y + (dy + dx) * k * 0.5], [x + dx * k * 0.8 - dy * k * 0.25, y + dy * k * 0.8 + dx * k * 0.25], [x + dx * k, y + dy * k])}${curve([x + dx * k * 0.8 + dy * k * 0.25, y + dy * k * 0.8 - dx * k * 0.25], [x + (dx + dy) * k * 0.5, y + (dy - dx) * k * 0.5], [x, y])}Z`;
        return leaf(1, 0) + leaf(-1, 0) + leaf(0, 1) + leaf(0, -1);
      };
      return [
        { d: steps(0), fill: 'bg' },
        { d: steps(e / 2), line: 'edge' },
        { d: steps(e + em * 0.08), line: 'edge', w: Math.max(1, e * 0.35) },
        { d: petal(t + e / 2) + petal(b - e / 2), fill: 'edge' },
      ];
    },
  },
};

const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;
const known = new Map();
/** ขอบของเส้นทาง (นับจุดคุมเส้นโค้งด้วย จึงกว้างกว่าจริงได้เล็กน้อย) */
export function pathBounds(d) {
  let out = known.get(d);
  if (!out) {
    const v = d.match(NUMBER)?.map(Number) ?? [0, 0];
    out = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
    for (let i = 0; i < v.length; i += 2) {
      out.l = Math.min(out.l, v[i]);
      out.r = Math.max(out.r, v[i]);
      out.t = Math.min(out.t, v[i + 1]);
      out.b = Math.max(out.b, v[i + 1]);
    }
    if (known.size > 500) known.clear();
    known.set(d, out);
  }
  return out;
}

/** สีที่เข้มหรือสว่างขึ้น (amount ติดลบ = เข้มขึ้น) */
export function shade(hex, amount) {
  const parts = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  const to = amount < 0 ? 0 : 255;
  return `#${parts.map((v) => Math.round(mix(v, to, clamp(Math.abs(amount)))).toString(16).padStart(2, '0')).join('')}`;
}
