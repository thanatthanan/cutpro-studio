import { ClipEffects } from '../types/editor';

// สูตรสีต่อช่อง: out = in × gain + lift (ค่า 0..1) — ใช้สูตรเดียวกันทั้งพรีวิว (SVG feColorMatrix) และ Export (ffmpeg lutrgb)
// ต้องตรงกับ server/colorMatrix.mjs
export interface ChannelXform {
  g: number;
  o: number;
}
export interface ColorXform {
  r: ChannelXform;
  g: ChannelXform;
  b: ChannelXform;
}

export function colorChannels(ef: Partial<ClipEffects>): ColorXform | null {
  const temp = ef.temperature ?? 0; // -100 (เย็น/ฟ้า) .. 100 (อุ่น/เหลือง)
  const tint = ef.tint ?? 0; // -100 (เขียว) .. 100 (ม่วงแดง)
  const r = { g: ((ef.gainR ?? 100) / 100) * (1 + temp * 0.003) * (1 + tint * 0.0012), o: (ef.liftR ?? 0) / 100 };
  const g = { g: ((ef.gainG ?? 100) / 100) * (1 - tint * 0.003), o: (ef.liftG ?? 0) / 100 };
  const b = { g: ((ef.gainB ?? 100) / 100) * (1 - temp * 0.003) * (1 + tint * 0.0012), o: (ef.liftB ?? 0) / 100 };
  const identity = [r, g, b].every((c) => Math.abs(c.g - 1) < 0.001 && Math.abs(c.o) < 0.001);
  return identity ? null : { r, g, b };
}

export function feColorMatrixValues(x: ColorXform): string {
  const f = (n: number) => n.toFixed(4);
  return [
    `${f(x.r.g)} 0 0 0 ${f(x.r.o)}`,
    `0 ${f(x.g.g)} 0 0 ${f(x.g.o)}`,
    `0 0 ${f(x.b.g)} 0 ${f(x.b.o)}`,
    '0 0 0 1 0',
  ].join(' ');
}

export const COLOR_FIELDS = ['temperature', 'tint', 'gainR', 'gainG', 'gainB', 'liftR', 'liftG', 'liftB'] as const;
