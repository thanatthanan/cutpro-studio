// ============================================================
// จังหวะเพลง: หาเวลาของทุกจังหวะเคาะและความดังแต่ละช่วง เพื่อให้ภาพตัดตรงจังหวะ และเริ่มเพลงตรงท่อนที่ดนตรีเต็มแล้ว
// วิธีของ Ellis (2007): หาจุดที่เสียงดังขึ้นทันที → หาระยะที่ซ้ำบ่อยที่สุด → ไล่เลือกจังหวะที่ห่างกันเท่า ๆ กันและตรงกับเสียงที่สุด
// ============================================================
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const RATE = 11025;
const SIZE = 512; // หน้าต่างละ 46 ms
const HOP = 128; // ขยับทีละ 11.6 ms
const STEP = HOP / RATE;
const BANDS = 24;
const HEARD_AT = 0.031; // เสียงที่เริ่มตรงวินาทีที่ t โผล่ในหน้าต่างที่เริ่มก่อนหน้านั้นเท่านี้
const MAX_SECONDS = 300;

/** ขนาดของแต่ละความถี่ในหน้าต่างหนึ่ง (FFT) */
function createSpectrum() {
  const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
  const bits = Math.log2(SIZE);
  const order = Array.from({ length: SIZE }, (_, i) => parseInt(i.toString(2).padStart(bits, '0').split('').reverse().join(''), 2));
  const wave = Array.from({ length: SIZE / 2 }, (_, i) => [Math.cos((2 * Math.PI * i) / SIZE), -Math.sin((2 * Math.PI * i) / SIZE)]);
  const hann = Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  return (sound, at, out) => {
    for (let i = 0; i < SIZE; i++) {
      re[order[i]] = sound[at + i] * hann[i];
      im[i] = 0;
    }
    for (let half = 1; half < SIZE; half *= 2) {
      for (let i = 0; i < SIZE; i += 2 * half) {
        for (let k = 0; k < half; k++) {
          const [c, s] = wave[(k * SIZE) / (2 * half)];
          const [a, b] = [i + k, i + k + half];
          const [x, y] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c];
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
      }
    }
    for (let i = 0; i < SIZE / 2; i++) out[i] = Math.hypot(re[i], im[i]);
  };
}

/** เส้นที่พุ่งขึ้นตรงจุดที่มีเสียงใหม่เข้ามา (กลอง ดีดสาย เปลี่ยนโน้ต) */
async function attacks(sound) {
  const frames = Math.max(0, Math.floor((sound.length - SIZE) / HOP));
  const spectrum = createSpectrum();
  const bins = new Float64Array(SIZE / 2);
  // แถบความถี่แคบตรงเสียงต่ำ กว้างขึ้นตรงเสียงสูง แบบที่หูได้ยิน
  const edge = Array.from({ length: BANDS + 1 }, (_, b) => Math.round((SIZE / 2 - 1) ** (b / BANDS) + b * 0.6));
  let before = new Float64Array(BANDS);
  let now = new Float64Array(BANDS);
  const out = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    if (f % 1000 === 0) await new Promise(setImmediate); // เพลงหนึ่งใช้ราว 1 วิ ให้แอปทำงานอื่นคั่นได้
    spectrum(sound, f * HOP, bins);
    let rise = 0;
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      const [from, to] = [edge[b], Math.min(SIZE / 2, Math.max(edge[b] + 1, edge[b + 1]))];
      for (let i = from; i < to; i++) sum += bins[i];
      now[b] = Math.log(1 + (100 * sum) / (to - from));
      if (f) rise += Math.max(0, now[b] - before[b]);
    }
    out[f] = rise;
    [before, now] = [now, before];
  }
  // ตัดระดับเฉลี่ยรอบ ๆ (ครึ่งวินาที) ออก เหลือเฉพาะที่โดดขึ้นมา
  const reach = Math.round(0.25 / STEP);
  let sum = 0;
  const flat = new Float64Array(frames);
  for (let i = -reach; i < frames; i++) {
    if (i + reach < frames) sum += out[i + reach];
    if (i - reach - 1 >= 0) sum -= out[i - reach - 1];
    if (i >= 0) flat[i] = Math.max(0, out[i] - sum / (2 * reach + 1));
  }
  return flat;
}

/** ระยะระหว่างจังหวะ (เฟรม): ที่ซ้ำตัวเองชัดที่สุด เอียงไปทางความเร็วที่คนเคาะเท้าตาม (ราว 110 ครั้งต่อนาที) */
function spacing(rise) {
  const score = (lag) => {
    let sum = 0;
    for (let i = lag; i < rise.length; i++) sum += rise[i] * rise[i - lag];
    return sum / (rise.length - lag);
  };
  const [shortest, longest] = [60 / 190, 60 / 60].map((s) => Math.round(s / STEP));
  const byLag = new Map();
  for (let lag = shortest - 1; lag <= 2 * longest + 2; lag++) byLag.set(lag, score(lag));
  let best = { lag: shortest, value: -1 };
  for (let lag = shortest; lag <= longest; lag++) {
    const doubled = Math.max(byLag.get(2 * lag - 1), byLag.get(2 * lag), byLag.get(2 * lag + 1));
    const value = (byLag.get(lag) + doubled / 2) * Math.exp(-0.5 * (Math.log2((lag * STEP) / (60 / 110)) / 0.7) ** 2);
    if (value > best.value) best = { lag, value };
  }
  // ละเอียดกว่าหนึ่งเฟรม
  const [a, b, c] = [-1, 0, 1].map((d) => byLag.get(best.lag + d));
  // ซ้ำตัวเองแค่ไหน: 0 = ไม่ซ้ำเลย (เสียงน้ำ เสียงลม) · 1 = เหมือนเดิมทุกจังหวะ
  const mean = rise.reduce((s, v) => s + v, 0) / rise.length;
  const steady = (b - mean * mean) / (score(0) - mean * mean || 1);
  return { gap: best.lag + (a - c) / (2 * (a - 2 * b + c) || 1), steady };
}

/** เลือกจังหวะที่ห่างกันราว ๆ gap และตรงกับเสียงที่ดังขึ้นมากที่สุดตลอดเพลง → เฟรม */
function follow(rise, gap) {
  const n = rise.length;
  const spread = Math.sqrt(rise.reduce((s, v) => s + v * v, 0) / Math.max(1, n)) || 1;
  const [total, from] = [new Float64Array(n), new Int32Array(n).fill(-1)];
  const [near, far] = [Math.round(gap / 2), Math.round(gap * 2)];
  const cost = Array.from({ length: far + 1 }, (_, d) => (d ? -60 * Math.log(d / gap) ** 2 : -Infinity));
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let d = near; d <= far && d <= i; d++) {
      const value = total[i - d] + cost[d];
      if (value > best) [best, from[i]] = [value, i - d];
    }
    total[i] = rise[i] / spread + best;
  }
  let at = n - 1;
  for (let i = Math.max(0, n - Math.ceil(gap)); i < n; i++) if (total[i] > total[at]) at = i;
  const out = [];
  for (; at >= 0; at = from[at]) out.push(at);
  return out.reverse();
}

const remembered = new Map();

/**
 * → { duration, bpm, clear: จังหวะชัดพอให้ตัดตามไหม, beats: [วินาที], full: วินาทีที่ดนตรีเต็มแล้ว }
 * เพลงที่ไม่มีจังหวะ (เปียโนลอย ๆ เสียงบรรยากาศ) ได้ clear = false
 */
export async function beatsOf(file) {
  if (remembered.has(file)) return remembered.get(file);
  const { stdout } = await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', '-t', String(MAX_SECONDS), '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: MAX_SECONDS * RATE * 4 + 1e6,
  });
  const found = await findBeats(new Float32Array(new Uint8Array(stdout).buffer, 0, stdout.length >> 2));
  remembered.set(file, found);
  return found;
}

export async function findBeats(sound) {
  const duration = sound.length / RATE;
  const rise = await attacks(sound);
  if (rise.length < 4 / STEP) return { duration, bpm: 0, clear: false, beats: [], full: 0 };
  const { gap, steady } = spacing(rise);
  const frames = follow(rise, gap);
  const beats = frames.map((f) => Math.round((f * STEP + HEARD_AT) * 1000) / 1000).filter((t) => t < duration);

  // ความดังของแต่ละสี่จังหวะ · ดนตรีเต็ม = ดังเท่า ๆ กับช่วงกลาง ๆ ของเพลง
  const level = beats.map((t, i) => {
    const [a, b] = [t, beats[i + 4] ?? duration].map((s) => Math.round(s * RATE));
    let sum = 0;
    for (let s = a; s < b; s++) sum += sound[s] * sound[s];
    return 10 * Math.log10(sum / Math.max(1, b - a) + 1e-9);
  });
  const middle = level.slice().sort((a, b) => a - b)[level.length >> 1];
  const full = beats[level.findIndex((l) => l >= middle - 1.5)] ?? 0;
  return { duration, bpm: Math.round(600 / (gap * STEP)) / 10, clear: steady > 0.1, steady, beats, full };
}
