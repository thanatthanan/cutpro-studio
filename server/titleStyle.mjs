// ข้อความของคลิป → ค่าที่ render-title ใช้ ทั้งตอนวาดลงวิดีโอและตอนตรวจก่อน Export
import { execFile } from 'node:child_process';

// ตัวอย่างบนจอย่อขยายทั้งกล่องด้วย CSS scale ค่าที่เป็นขนาด (px) จึงคูณ scale ของคลิป และขยายตามเมื่อ Export คนละขนาดกับโปรเจกต์
export function titleStyle({ textStyle, effects }, { width, height, seqWidth = width, seqHeight = height }) {
  const { content, ...txt } = textStyle || {};
  const ef = effects || {};
  const scale = Math.max(10, Math.min(400, ef.scale ?? 100)) / 100;
  const outScale = Math.min(width / seqWidth, height / seqHeight);
  const px = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d) * scale * outScale;
  return {
    ...txt,
    text: content || 'Title',
    fontSize: Math.round(px(txt.fontSize, 64)),
    color: txt.color || '#ffffff',
    fontWeight: txt.fontWeight || 'bold',
    bgEnabled: !!txt.bgEnabled,
    bgColor: txt.bgColor || '#000000',
    letterSpacing: px(txt.letterSpacing, 0),
    strokeWidth: px(txt.strokeWidth, 6),
    shadowBlur: px(txt.shadowBlur, 6),
    shadowOffsetX: px(txt.shadowOffsetX, 0),
    shadowOffsetY: px(txt.shadowOffsetY, 2),
    bgRadius: px(txt.bgRadius, 8),
    bgPadding: px(txt.bgPadding, 24),
    boxBorderWidth: px(txt.boxBorderWidth, 4),
    posX: Math.round(Number(ef.posX || 0) * (width / seqWidth)),
    posY: Math.round(Number(ef.posY || 0) * (height / seqHeight)),
    rotation: Number(ef.rotation) || 0,
    opacity: Math.max(0, Math.min(100, ef.opacity ?? 100)) / 100,
  };
}

/** ข้อความแต่ละชิ้นเมื่อวาดจริงในกรอบ width×height → [{ lines, hidden, left, right, top, bottom }] (ดู render-title.swift) */
export const measureTitles = (renderer, styles, width, height) =>
  new Promise((resolve, reject) => {
    const proc = execFile(renderer, ['--measure', String(width), String(height)], { maxBuffer: 64e6, timeout: 20000 }, (err, stdout) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(stdout));
      } catch (bad) {
        reject(bad);
      }
    });
    proc.stdin.on('error', () => {}); // ปิดไปก่อนอ่านจบ: err ด้านบนบอกแล้ว
    proc.stdin.end(JSON.stringify(styles));
  });
