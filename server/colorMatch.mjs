// ============================================================
// Color Match — วัดสีเฉลี่ย/ความกระจายของแต่ละช่อง RGB จากหลายเฟรม
// แล้วคำนวณ gain + lift ให้คลิปเป้าหมายมีโทนใกล้คลิปต้นแบบ (Reinhard color transfer ต่อช่อง)
// ============================================================
import { spawn } from 'node:child_process';
import { colorChannels, HDR_TO_SDR_FILTERS } from './colorMatrix.mjs';

const FRAMES = 6;
const W = 160;

function grabFrame(path, t, isHdr) {
  return new Promise((resolve) => {
    const vf = [...(isHdr ? HDR_TO_SDR_FILTERS : []), `scale=${W}:-2`, 'format=rgb24'].join(',');
    const proc = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-ss', t.toFixed(3), '-i', path, '-frames:v', '1', '-vf', vf, '-f', 'rawvideo', 'pipe:1']);
    const chunks = [];
    const timer = setTimeout(() => {
      try { proc.kill('SIGTERM'); } catch {}
    }, 20000);
    proc.stdout.on('data', (c) => chunks.push(c));
    proc.on('error', () => { clearTimeout(timer); resolve(null); });
    proc.on('close', () => {
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      resolve(buf.length >= 3 ? buf : null);
    });
  });
}

export async function clipColorStats({ path, sourceStart = 0, duration = 1, speed = 1, isHdr = false }) {
  const span = Math.max(0.2, duration * speed);
  const sum = [0, 0, 0];
  const sq = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < FRAMES; i++) {
    const t = sourceStart + (span * (i + 0.5)) / FRAMES;
    const buf = await grabFrame(path, t, isHdr);
    if (!buf) continue;
    for (let p = 0; p + 2 < buf.length; p += 3) {
      for (let c = 0; c < 3; c++) {
        const v = buf[p + c] / 255;
        sum[c] += v;
        sq[c] += v * v;
      }
      n++;
    }
  }
  if (n === 0) throw new Error(`อ่านภาพจากคลิปไม่ได้: ${path.split('/').pop()}`);
  const mean = sum.map((s) => s / n);
  const std = sq.map((s, c) => Math.sqrt(Math.max(1e-6, s / n - mean[c] * mean[c])));
  return { mean, std };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export async function matchColors({ reference, targets, strength = 0.8 }, report = () => {}) {
  if (!reference?.path) throw new Error('ไม่ได้เลือกคลิปต้นแบบ');
  report(5, 'วัดโทนสีคลิปต้นแบบ...');
  const refRaw = await clipColorStats(reference);
  // ถ้าคลิปต้นแบบถูกปรับสีไว้แล้ว ใช้ค่าหลังปรับเป็นเป้าหมาย
  const refX = colorChannels(reference.effects || {});
  const ch = ['r', 'g', 'b'];
  const refMean = refRaw.mean.map((m, i) => (refX ? m * refX[ch[i]].g + refX[ch[i]].o : m));
  const refStd = refRaw.std.map((s, i) => (refX ? s * refX[ch[i]].g : s));

  const results = {};
  for (let k = 0; k < targets.length; k++) {
    const t = targets[k];
    report(10 + Math.round((k / targets.length) * 85), `วัดโทนสี ${k + 1}/${targets.length}: ${t.path.split('/').pop()}`);
    try {
      const st = await clipColorStats(t);
      const out = {};
      const desc = [];
      ch.forEach((c, i) => {
        const gFull = clamp(refStd[i] / Math.max(0.01, st.std[i]), 0.6, 1.6);
        const oFull = clamp(refMean[i] - gFull * st.mean[i], -0.35, 0.35);
        const g = 1 + (gFull - 1) * strength;
        const o = oFull * strength;
        out[`gain${c.toUpperCase()}`] = Math.round(g * 1000) / 10;
        out[`lift${c.toUpperCase()}`] = Math.round(o * 1000) / 10;
      });
      out.temperature = 0;
      out.tint = 0;
      const dWarm = refMean[0] - refMean[2] - (st.mean[0] - st.mean[2]);
      const dBright = (refMean[0] + refMean[1] + refMean[2] - st.mean[0] - st.mean[1] - st.mean[2]) / 3;
      if (Math.abs(dWarm) > 0.02) desc.push(dWarm > 0 ? 'อุ่นขึ้น' : 'เย็นลง');
      if (Math.abs(dBright) > 0.02) desc.push(dBright > 0 ? 'สว่างขึ้น' : 'มืดลง');
      const dGreen = refMean[1] - (refMean[0] + refMean[2]) / 2 - (st.mean[1] - (st.mean[0] + st.mean[2]) / 2);
      if (Math.abs(dGreen) > 0.02) desc.push(dGreen > 0 ? 'อมเขียวขึ้น' : 'ลดเขียว');
      results[t.clipId] = { effects: out, summary: desc.length ? desc.join(' · ') : 'ใกล้เคียงอยู่แล้ว' };
    } catch (err) {
      results[t.clipId] = { error: err.message };
    }
  }
  return { results };
}
