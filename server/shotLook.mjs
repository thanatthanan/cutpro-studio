// ============================================================
// ภาพของช็อตที่ใช้ร่างคลิป: จัดให้เต็มจอ ปรับสี และหาช่วงที่กล้องกวาดเร็วจนดูไม่ทัน
// ============================================================
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { HDR_TO_SDR_FILTERS } from './colorMatrix.mjs';
import { drawInTurn } from './parallel.mjs';

const execFileAsync = promisify(execFile);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const r3 = (n) => Math.round(n * 1000) / 1000;

/** ขนาดและตำแหน่งที่ภาพเต็มจอพอดี · ค่าตัวที่สาม = ขนาดของงาน · x, y = ส่วนไหนของภาพมาอยู่กลางจอ · view = ส่วนของภาพที่เห็น (สัดส่วน) */
export function cover({ width, height }, { x, y, zoom }, { width: W, height: H }) {
  const fit = Math.min(W / width, H / height);
  const scale = Math.ceil((Math.max(W / width, H / height) / fit) * (zoom ?? 100) - 1e-6);
  const k = (fit * scale) / 100;
  const side = (size, frame, at) => {
    const shift = Math.trunc(((size * k - frame) / 2) * (1 - at / 50)) + 0;
    return { shift, seen: frame / (size * k), from: ((size * k - frame) / 2 - shift) / (size * k) };
  };
  const [across, down] = [side(width, W, x ?? 50), side(height, H, y ?? 50)];
  return { scale, posX: across.shift, posY: down.shift, enlarged: k, view: { w: across.seen, h: down.seen, x: across.from, y: down.from } };
}

const SEE = 96; // ย่อภาพเหลือ 96×96 พอสำหรับวัดสีและการขยับของกล้อง
const PER_SECOND = 10;

/** ภาพจริงของช่วงที่จะใช้ (RGB) เฉพาะส่วนที่เห็นบนจอ */
export async function watch(asset, from, seconds, { w, h, x, y }) {
  const part = `crop=iw*${r3(w)}:ih*${r3(h)}:iw*${r3(x)}:ih*${r3(y)}`;
  const time = asset.mediaType === 'image' ? [] : ['-hwaccel', 'videotoolbox', '-ss', String(from), '-t', String(seconds)];
  const filters = [...(time.length ? [`fps=${PER_SECOND}`] : []), part, ...(asset.isHdr ? HDR_TO_SDR_FILTERS : []), `scale=${SEE}:${SEE}:flags=area`, 'format=rgb24'];
  const args = ['-nostdin', '-v', 'error', ...time, '-i', asset.path, '-map', '0:v:0', '-vf', filters.join(','), '-f', 'rawvideo', 'pipe:1'];
  // ไฟล์ที่อ่านไม่ออกต้องไม่ค้างอยู่ในคิว ช็อตยาวให้เวลาเพิ่มตามความยาว
  const limits = { timeout: Math.ceil(60 + 2 * seconds) * 1000, killSignal: 'SIGKILL' };
  const { stdout } = await drawInTurn(() => execFileAsync('ffmpeg', args, { encoding: 'buffer', maxBuffer: 1 << 28, ...limits })).catch((err) => {
    throw err.killed ? new Error(`อ่านภาพจาก ${asset.name} นานเกินไป ไฟล์ต้นฉบับอาจอ่านไม่ได้ตอนนี้ ลองสั่งใหม่`) : err;
  });
  const size = SEE * SEE * 3;
  return Array.from({ length: Math.floor(stdout.length / size) }, (_, i) => stdout.subarray(i * size, (i + 1) * size));
}

const luma = (f, i) => 0.2126 * f[i] + 0.7152 * f[i + 1] + 0.0722 * f[i + 2];

/**
 * ปรับสีให้ได้โทนสดของช่อง: ดึงส่วนมืดของภาพที่ถ่ายมาแบบแบน ๆ ลงให้ดำพอดี แล้วเพิ่มสี
 * ภาพที่ถ่ายมาสดอยู่แล้วแทบไม่ถูกแตะ · ภาพกลางคืนไม่ดึงจนมืดหาย · เป็นค่าธรรมดาในแผง Effects ปรับต่อเองได้
 */
export function lookFor({ dark, middle, bright }) {
  const half = 127.5;
  const contrast = clamp(Math.min((half + 4) / (half - dark), (half - Math.min(90, middle * 0.75)) / Math.max(1, half - middle)), 1, 1.33);
  const flat = (contrast - 1) / 0.33;
  const after = (v, gain) => (v * gain - half) * contrast + half;
  // กลางภาพให้อยู่ในช่วงที่ดูสบายตา (ภาพกลางคืนปล่อยให้มืดตามจริง) ส่วนสว่างไม่ให้ขาวหาย
  const wanted = clamp(after(middle, 1.02), 92 * clamp((middle - 35) / 25, 0, 1), 135);
  const gain = (half + (wanted - half) / contrast) / Math.max(1, middle);
  const highest = (half + (246 - half) / contrast) / Math.max(1, bright);
  const brightness = clamp(Math.min(gain, Math.max(0.94, highest)), 0.92, 1.18);
  return { brightness: Math.round(brightness * 100), contrast: Math.round(contrast * 100), saturation: Math.round(104 + 14 * flat) };
}

export function levels(frames) {
  const count = new Uint32Array(256);
  for (const f of frames) for (let i = 0; i < f.length; i += 3) count[Math.round(luma(f, i))]++;
  const total = count.reduce((a, b) => a + b, 0);
  const at = (share) => {
    let sum = 0;
    return count.findIndex((n) => (sum += n) >= share * total);
  };
  return { dark: at(0.01), middle: at(0.5), bright: at(0.95) };
}

/** ภาพเลื่อนไปกี่ช่องระหว่างสองภาพที่ติดกัน: ลองเลื่อนหยาบ ๆ ก่อน แล้วค่อยละเอียด */
function moved(a, b) {
  const cost = (dx, dy) => {
    let [sum, n] = [0, 0];
    for (let y = Math.max(0, -dy); y < SEE - Math.max(0, dy); y += 2) {
      for (let x = Math.max(0, -dx); x < SEE - Math.max(0, dx); x += 2, n++) sum += Math.abs(a[y * SEE + x] - b[(y + dy) * SEE + x + dx]);
    }
    return sum / n;
  };
  let best = [0, 0, cost(0, 0)];
  for (const [step, reach] of [[4, 3], [2, 1], [1, 1]]) {
    const [cx, cy] = best;
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const c = cost(cx + i * step, cy + j * step);
        if (c < best[2]) best = [cx + i * step, cy + j * step, c];
      }
    }
  }
  return Math.hypot(best[0], best[1]);
}

const FAST = 80; // กล้องกวาดเร็วกว่านี้ (% ของจอต่อวินาที) ดูไม่ทัน
/** ช่วงที่กล้องกวาดเร็ว [เริ่ม, จบ] เป็นวินาทีนับจากภาพแรก · แชตเห็นแต่ภาพนิ่ง จึงต้องวัดให้ · speed = เล่นเร็วกี่เท่า */
export function fastMoves(frames, speed = 1) {
  const grey = frames.map((f) => Float32Array.from({ length: SEE * SEE }, (_, i) => luma(f, i * 3)));
  const pace = grey.slice(1).map((b, i) => (moved(grey[i], b) / SEE) * 100 * PER_SECOND * speed);
  const out = [];
  for (let i = 0; i + 2 < pace.length; i++) {
    if ((pace[i] + pace[i + 1] + pace[i + 2]) / 3 < FAST) continue;
    const [from, to] = [i / PER_SECOND, (i + 3) / PER_SECOND];
    if (out.length && from <= out.at(-1)[1]) out.at(-1)[1] = to;
    else out.push([from, to]);
  }
  return out;
}
