// ============================================================
// ภาพและวิดีโอที่ซูมหรือเลื่อนด้วย keyframe: ขยับใน Export เหมือนจอ Program (CSS transform)
// FFmpeg ย่อและวางภาพได้ทีละพิกเซลเต็ม ซูมช้า ๆ จึงสั่น · เตรียมภาพไว้ขนาดเดียว แล้วให้ตัวกรอง perspective
// ดึงภาพของแต่ละเฟรมจากตำแหน่งที่ละเอียดกว่าหนึ่งพิกเซล
// ============================================================
import { effectsAt, transitionAt } from '../shared/clipAt.mjs';

const MOVES = ['scale', 'posX', 'posY'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const range = (values) => [Math.min(...values), Math.max(...values)];
const even = (v) => 2 * Math.round(v / 2);
/** ตัวเลขในสูตร ละเอียดพอสำหรับเศษของพิกเซล · อยู่ในวงเล็บเพราะติดลบได้ */
const num = (v) => `(${Number(v.toFixed(7))})`;

/**
 * สูตร FFmpeg ที่ไล่เป็นเส้นตรงจากจุดหนึ่งไปอีกจุด ก่อนจุดแรกและหลังจุดสุดท้ายค้างไว้ · points = [{ t: วินาที, v }] เรียงแล้ว · digits = ทศนิยม
 * แบ่งครึ่งไปเรื่อย ๆ เพราะ FFmpeg ซ้อน if ได้ไม่ถึง 100 ชั้น (เพลงที่เบาลงตอนพูดหลายสิบครั้งมีเป็นร้อยจุด)
 */
export function linesExpr(points, timeVar, digits = 3) {
  const last = points.length - 1;
  const between = (i) => {
    if (i === 0 || i > last) return points[Math.min(i, last)].v.toFixed(digits);
    const [a, b] = [points[i - 1], points[i]];
    const passed = `${timeVar}${a.t < 0 ? '+' : '-'}${Math.abs(a.t).toFixed(digits)}`;
    return `${a.v.toFixed(digits)}+(${(b.v - a.v).toFixed(digits + 1)})*(${passed})/${Math.max(10 ** -digits, b.t - a.t).toFixed(digits)}`;
  };
  const pick = (from, to) => {
    if (from === to) return between(from);
    const half = (from + to) >> 1;
    return `if(lt(${timeVar},${points[half].t.toFixed(digits)}),${pick(from, half)},${pick(half + 1, to)})`;
  };
  return pick(0, last + 1);
}

/** เวลาที่ค่าอาจสุดทาง: หัวท้ายคลิป จุด keyframe และขอบของทรานซิชัน · ดูทั้งก่อนและหลังจุด keyframe เพราะสองจุดอาจอยู่เวลาเดียวกัน ค่าจึงกระโดด */
function turnsOf(clip) {
  const keys = MOVES.flatMap((prop) => clip.keyframes?.[prop] ?? []).flatMap(({ time }) => [time - 1e-6, time + 1e-6]);
  const ends = [clip.transitionIn?.duration, clip.duration - clip.transitionOut?.duration];
  return [0, clip.duration, ...[...keys, ...ends].filter((t) => t > 0 && t < clip.duration)];
}

/** ค่าของคลิปทุกจุดที่ภาพอาจสุดทาง (ใหญ่สุด เล็กสุด เลื่อนไปไกลสุด) · ระหว่างสองจุดไล่เป็นเส้นตรง */
export const extremesOf = (clip) => turnsOf(clip).map((t) => effectsAt({ ...clip, effects: clip.effects ?? {} }, t));

/** scale หรือตำแหน่งเปลี่ยนไประหว่างคลิปหรือไม่ */
export function isMoving(clip) {
  if (!MOVES.some((prop) => clip.keyframes?.[prop]?.length)) return false;
  const [first, ...rest] = extremesOf(clip);
  return MOVES.some((prop) => rest.some((ef) => Math.abs(ef[prop] - first[prop]) > 1e-6));
}

/**
 * ตัวกรองที่วางภาพบนจอขนาด width × height ตาม scale posX posY และ rotation ของแต่ละเฟรม
 * picture = { w, h: ขนาดจริงของภาพ, solid: ทึบทั้งภาพ } · frame = { width, height, seqWidth, seqHeight, fps }
 * from = เลขเฟรมแรกของคลิปนับจากต้น Export · zero = วินาทีของคลิปที่เฟรม 0 · slide = ระยะเลื่อนของทรานซิชันที่บวกเพิ่ม เช่น '+(12)' หรือ ''
 * → { size: ขนาดที่ต้องเตรียมภาพ (1 = พอดีจอ), scale: ตัวกรองที่เตรียม, filters: ต่อจากภาพ rgba ที่เตรียมแล้ว, x, y: มุมบนซ้ายของผลลัพธ์บนจอ }
 */
export function movePicture(clip, picture, { width, height, seqWidth, seqHeight, fps }, { from, zero, slide }) {
  const screen = [width, height];
  const fit = Math.min(width / picture.w, height / picture.h);
  const whole = [picture.w * fit, picture.h * fit]; // ขนาดบนจอที่ scale 100
  const angle = ((Number(clip.effects.rotation) || 0) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const perPx = { posX: width / seqWidth, posY: height / seqHeight };

  const spots = extremesOf(clip).map((ef) => ({ size: clamp(ef.scale ?? 100, 10, 400) / 100, x: (ef.posX || 0) * perPx.posX, y: (ef.posY || 0) * perPx.posY }));
  const slides = range([0, ...turnsOf(clip).map((t) => transitionAt(clip, t, width).slideX)]);
  /** จุดบนจอ (px จากกลางจอ) ตรงกับจุดไหนของภาพที่ scale 100 (px จากกลางภาพ) */
  const onPicture = (X, Y, { size, x, y }) => [(cos * (X - x) + sin * (Y - y)) / size, (cos * (Y - y) - sin * (X - x)) / size];
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => [(i * width) / 2, (j * height) / 2]);
  // เต็มจอตลอดคลิป (ขาดได้ไม่ถึง 1 px) ไม่ต้องทำขอบใส
  const covers = picture.solid && slides[0] === slides[1] && spots.every((p) => corners.every(([X, Y]) => onPicture(X, Y, p).every((v, k) => Math.abs(v) <= whole[k] / 2 + 1 / p.size)));

  // เตรียมภาพให้ใหญ่เท่าที่จะซูมถึง ไม่เกินความละเอียดของไฟล์ และไม่เกินสองเท่าของที่เห็นตอนเล็กสุด
  const [small, large] = range(spots.map((p) => p.size));
  const size = Math.max(small, Math.min(large, 1 / fit, 2 * Math.max(1, small)));
  const sides = whole.map((v, k) => Math.max(2, even(v * size), covers ? screen[k] : 0));

  // ภาพที่ตอนเล็กสุดเล็กกว่าครึ่งของที่เตรียมไว้ ย่อให้ใกล้ขนาดจริงทีละเฟรมก่อน perspective ไม่อย่างนั้นรายละเอียดจะแตก
  const shrinks = size > 2.1 * small;
  const edge = covers ? 0 : 2; // ขอบใสรอบภาพที่เห็นขอบ

  // ตัดเหลือส่วนที่เห็นได้ในคลิปนี้ เผื่อข้างละ 3 px ให้ตัวกรองอ่านจุดข้างเคียง
  const [xs, ys] = [range(spots.map((p) => p.x)).map((x, i) => x + slides[i]), range(spots.map((p) => p.y))];
  const reach = corners.flatMap(([X, Y]) => xs.flatMap((x) => ys.flatMap((y) => [small, large].map((s) => onPicture(X, Y, { size: s, x, y })))));
  const cut = sides.map((full, k) => {
    if (shrinks) return { start: 0, length: full };
    const [a, b] = range(reach.map((q) => full * (q[k] / whole[k] + 0.5)));
    const start = clamp(2 * Math.floor((a - 3) / 2), 0, full - 2);
    const length = Math.max(clamp(2 * Math.ceil((b + 3) / 2), start + 2, full) - start, covers ? screen[k] : 0);
    return { start: Math.min(start, full - length), length };
  });
  // ส่วนของจอที่ภาพไปถึงได้ · ภาพเล็กจึงไม่ต้องคิดทั้งจอ
  const view = [xs, ys].map(([lo, hi], k) => {
    const half = ((Math.abs(k ? sin : cos) * whole[0] + Math.abs(k ? cos : sin) * whole[1]) * large) / 2 + 2;
    const start = clamp(2 * Math.floor((screen[k] / 2 + lo - half) / 2), 0, screen[k] - 2);
    return { start, length: clamp(2 * Math.ceil((screen[k] / 2 + hi + half) / 2), start + 2, screen[k]) - start };
  });
  const sheet = cut.map(({ length }, k) => Math.max(length + 2 * edge, view[k].length));

  // สูตรของแต่ละเฟรม · ลำดับเฟรมนับจากต้น Export เหมือนกันทุกช่วงที่แบ่งทำ เฟรมเดียวกันจึงได้ภาพเดียวกัน
  // ld(0) = วินาทีของคลิป · ld(1) = ขนาด (1 = พอดีจอ)
  const track = (prop, otherwise, unit) => {
    const keys = clip.keyframes[prop];
    if (!keys?.length) return num((clip.effects[prop] ?? otherwise) * unit);
    return `(${linesExpr(keys.map((k) => ({ t: k.time, v: k.value * unit })).sort((a, b) => a.t - b.t), 'ld(0)', 7)})`;
  };
  const start = (n) => `st(0,max(0,(${n}+${from - 1})/${fps}+${num(zero)}));st(1,clip(${track('scale', 100, 0.01)},.1,4))`;
  const [x, y] = [`(${track('posX', 0, perPx.posX)}${slide})`, track('posY', 0, perPx.posY)];
  const turned = Math.abs(sin) > 1e-9;
  const moved = turned ? [`${num(cos)}*${x}+${num(sin)}*${y}`, `${num(cos)}*${y}-${num(sin)}*${x}`] : [x, y];
  const side = sides.map((full, k) => (shrinks ? `min(${full},2*ceil(${num(whole[k] / 2)}*ld(1)-.0001))` : `${full}`));
  // มุมทั้งสี่ของแผ่นปลายทางหยิบมาจากจุดไหนของแผ่นต้นทาง
  const quad = [[0, 0], [1, 0], [0, 1], [1, 1]].flatMap(([i, j], n) => {
    const at = onPicture(view[0].start + i * sheet[0] + 0.5 - width / 2, view[1].start + j * sheet[1] + 0.5 - height / 2, { size: 1, x: 0, y: 0 });
    return ['x', 'y'].map((name, k) => {
      const middle = shrinks ? sheet[k] / 2 : sides[k] / 2 - cut[k].start + edge;
      return `${name}${n}='${start('on')};${num(middle - 0.5)}+${side[k]}*(${num(at[k])}-(${moved[k]}))/(${num(whole[k])}*ld(1))'`;
    });
  });
  const order = `round(t*${fps})+1`; // ลำดับเฟรมแบบเดียวกับ on ซึ่งตัวกรอง scale ไม่มี
  const move = `perspective=${quad.join(':')}:interpolation=cubic:eval=frame`;
  return {
    size,
    scale: `scale=${sides[0]}:${sides[1]}`,
    filters: [
      ...(shrinks
        ? [`scale=w='${start(order)};${side[0]}':h='${start(order)};${side[1]}':eval=frame`, `pad=${sheet[0]}:${sheet[1]}:(ow-iw)/2:(oh-ih)/2:color=black@0:eval=frame`]
        : [`crop=${cut[0].length}:${cut[1].length}:${cut[0].start}:${cut[1].start}`, ...(covers ? [] : [`pad=${sheet[0]}:${sheet[1]}:${edge}:${edge}:color=black@0`])]),
      ...(covers ? ['format=yuv420p', move] : ['format=gbrap', 'premultiply=inplace=1', move, 'unpremultiply=inplace=1']),
      `crop=${view[0].length}:${view[1].length}:0:0`,
    ],
    x: view[0].start,
    y: view[1].start,
  };
}
