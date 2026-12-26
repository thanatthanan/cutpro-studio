// วาดข้อความลง <canvas> ตามรายการจาก shared/titleScene.mjs · server/render-title.swift วาดรายการเดียวกันลงวิดีโอ แก้ที่นี่ต้องแก้ที่นั่นด้วย
import type { GroupNode, MeasureText, Paint, SceneNode, TextNode, TitleFont, TitleFrame, TitleLayout } from '../../shared/titleScene.mjs';
import { cssFontFamily } from './textStyle';

type Pen = CanvasRenderingContext2D;

export const cssFont = ({ family, weight, italic, size }: TitleFont) => `${italic ? 'italic ' : ''}${weight} ${size}px ${cssFontFamily(family)}`;

// ตัวอักษรบน canvas รับความเรียบของขอบ (-webkit-font-smoothing) จากหน้าเว็บ แผ่นที่ไม่ได้อยู่ในหน้าจึงได้ตัวหนากว่าตอน Export
let shelf: HTMLElement | null = null;
const newPen = () => {
  if (!shelf) {
    shelf = document.createElement('div');
    shelf.hidden = true;
    document.body.append(shelf);
  }
  const canvas = document.createElement('canvas');
  shelf.append(canvas);
  return canvas.getContext('2d')!;
};

let ruler: Pen | null = null;
const measured = new Map<string, ReturnType<MeasureText>>();

/** ขนาดของข้อความด้วยฟอนต์จริง จำไว้ใช้ซ้ำ เพราะจัดวางใหม่ทุกครั้งที่ผู้ใช้พิมพ์หรือลากแถบ */
export const measureTitle: MeasureText = (text, font) => {
  const css = cssFont(font);
  const key = `${css}\n${text}`;
  const before = measured.get(key);
  if (before) return before;
  ruler ??= newPen();
  const pen = ruler;
  // เบราว์เซอร์ปัดความสูงของฟอนต์เป็นจำนวนเต็ม วัดที่ตัวใหญ่แล้วย่อลงจึงได้ค่าละเอียด
  pen.font = cssFont({ ...font, size: 1000 });
  const tall = pen.measureText('ก');
  pen.font = css;
  const all = pen.measureText(text);
  // ที่ของตัวอักษรตัวที่ i วัดจากท้ายข้อความ ระยะที่ฟอนต์ดึงตัวติดกันให้ชิดจึงนับเหมือนตอน Export
  const places = new Map<number, number>();
  const placeOf = (i: number) => {
    let x = places.get(i);
    if (x === undefined) {
      pen.font = css;
      x = i > 0 ? all.width - pen.measureText(text.slice(i)).width : 0;
      places.set(i, x);
    }
    return x;
  };
  const found: ReturnType<MeasureText> = {
    ascent: (tall.fontBoundingBoxAscent * font.size) / 1000,
    descent: (tall.fontBoundingBoxDescent * font.size) / 1000,
    ink: [-all.actualBoundingBoxLeft, -all.actualBoundingBoxAscent, all.actualBoundingBoxRight, all.actualBoundingBoxDescent],
    span: (from, to) => placeOf(to) - placeOf(from),
  };
  if (measured.size > 3000) measured.clear();
  measured.set(key, found);
  return found;
};
/** ติดตั้งฟอนต์เพิ่มแล้ว ขนาดที่จำไว้ใช้ไม่ได้ */
export const forgetMeasures = () => measured.clear();

const colorOf = (pen: Pen, paint: Paint) => {
  if (typeof paint === 'string') return paint;
  const g = pen.createLinearGradient(...paint.from, ...paint.to);
  for (const [at, color] of paint.stops) g.addColorStop(at, color);
  return g;
};

// แผ่นว่างสำหรับวาดเป็นกลุ่มก่อนวางลงจอ ใช้ร่วมกันทุกข้อความ เพราะวาดทีละชิ้นจนจบ
const sheets: Pen[] = [];
const sheet = (depth: number, { width, height }: HTMLCanvasElement) => {
  const pen = (sheets[depth] ??= newPen());
  pen.reset();
  if (pen.canvas.width < width || pen.canvas.height < height) {
    pen.canvas.width = Math.max(pen.canvas.width, width);
    pen.canvas.height = Math.max(pen.canvas.height, height);
  }
  return pen;
};

function drawText(pen: Pen, node: TextNode, { runs }: TitleLayout, { units, inks }: TitleFrame) {
  const plain = node.text === 'fill' && !node.paint;
  for (const u of units) {
    const run = runs[u.r];
    const ink = inks[u.k];
    if (run.emoji && !plain) continue; // อีโมจิไม่มีเส้นขอบ
    const width = node.text === 'line' ? ink.w : node.text === 'line2' ? ink.w2 : 0;
    const outline = node.text === 'line' || node.text === 'line2';
    if (outline && width <= 0) continue;
    pen.save();
    pen.translate(node.dx ?? 0, node.dy ?? 0);
    if (u.c) {
      pen.beginPath();
      pen.rect(...u.c);
      pen.clip();
    }
    if (u.m) pen.transform(...u.m);
    pen.globalAlpha = u.a ?? 1;
    pen.font = cssFont(run.font);
    if (outline) {
      pen.lineJoin = 'round';
      pen.lineWidth = width;
      pen.strokeStyle = node.paint ?? (node.text === 'line' ? ink.line : ink.line2);
      pen.strokeText(run.text, run.x, run.y);
    } else {
      if (node.text === 'cut') pen.globalCompositeOperation = 'destination-out';
      pen.fillStyle = node.text === 'cut' ? '#000000' : (node.paint ?? colorOf(pen, ink.fill));
      pen.fillText(run.text, run.x, run.y);
    }
    pen.restore();
  }
}

function drawGroup(pen: Pen, node: GroupNode, layout: TitleLayout, frame: TitleFrame, depth: number) {
  const { kids, m, a = 1, clip, blur = 0, shadow = [], over = [], alone } = node;
  pen.save();
  if (clip) pen.clip(new Path2D(clip));
  if (m) pen.transform(...m);
  if (!shadow.length && !over.length && a >= 1 && !blur && !alone) {
    for (const kid of kids) draw(pen, kid, layout, frame, depth);
    return pen.restore();
  }
  // วาดกลุ่มนี้ลงแผ่นของตัวเองก่อน แล้วค่อยวางทั้งแผ่น เงากับความทึบจึงคิดจากทั้งกลุ่ม
  const { width, height } = pen.canvas;
  const now = pen.getTransform();
  let layer = sheet(depth, pen.canvas);
  layer.setTransform(now);
  for (const kid of kids) draw(layer, kid, layout, frame, depth + 1);
  layer.globalCompositeOperation = 'source-atop';
  for (const o of over) {
    layer.fillStyle = colorOf(layer, o.fill);
    layer.fill(new Path2D(o.d));
  }
  const zoom = Math.sqrt(Math.abs(now.a * now.d - now.b * now.c));
  if (blur) {
    const soft = sheet(depth + 1, pen.canvas);
    soft.filter = `blur(${blur * zoom}px)`;
    soft.drawImage(layer.canvas, 0, 0);
    layer = soft;
  }
  pen.resetTransform();
  pen.globalAlpha = a;
  // เงาอย่างเดียว: วาดตัวจริงไว้นอกแผ่น แล้วเลื่อนเงากลับเข้ามา
  const away = width * 2;
  for (const s of shadow) {
    pen.shadowColor = s.color;
    pen.shadowBlur = s.blur * zoom;
    pen.shadowOffsetX = now.a * s.x + now.c * s.y + away;
    pen.shadowOffsetY = now.b * s.x + now.d * s.y;
    pen.drawImage(layer.canvas, 0, 0, width, height, -away, 0, width, height);
  }
  pen.shadowColor = 'transparent';
  pen.drawImage(layer.canvas, 0, 0, width, height, 0, 0, width, height);
  pen.restore();
}

function draw(pen: Pen, node: SceneNode, layout: TitleLayout, frame: TitleFrame, depth: number) {
  if ('text' in node) return drawText(pen, node, layout, frame);
  if ('kids' in node) return drawGroup(pen, node, layout, frame, depth);
  const path = new Path2D(node.d);
  if (node.fill) {
    pen.fillStyle = colorOf(pen, node.fill);
    pen.fill(path);
  }
  if (node.line && node.w) {
    pen.save();
    pen.strokeStyle = node.line;
    pen.lineWidth = node.w;
    pen.lineJoin = 'round';
    pen.lineCap = node.dash ? 'butt' : 'round';
    if (node.dash) pen.setLineDash(node.dash);
    pen.stroke(path);
    pen.restore();
  }
}

/** วาดภาพหนึ่งเฟรมลง pen ที่ตั้งตารางแปลงพิกัดไว้แล้ว (จุด 0,0 = กลางกล่องข้อความ) */
export const paintTitle = (pen: Pen, layout: TitleLayout, frame: TitleFrame) => drawGroup(pen, frame.tree, layout, frame, 0);
