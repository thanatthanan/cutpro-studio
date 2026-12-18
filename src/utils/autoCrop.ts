import { MediaAsset, SequenceSettings, TimelineClip } from '../types/editor';

// CutPro วางคลิปแบบ "ย่อให้พอดีกรอบ" (contain) — ฟังก์ชันนี้หาค่า Scale ที่ทำให้ภาพเต็มเฟรม (cover)
// แล้ว crop ส่วนเกินออกตรงกลาง (posX/posY ยังเลื่อนเลือกส่วนที่เก็บได้ตามปกติ)
export function fillFactor(asset: MediaAsset | undefined, seq: SequenceSettings): number {
  if (!asset || !asset.width || !asset.height) return 1;
  const fit = Math.min(seq.width / asset.width, seq.height / asset.height);
  const fill = Math.max(seq.width / asset.width, seq.height / asset.height);
  return fill / fit;
}

// true = หลัง crop ต้องขยายภาพเกิน ~10% (เช่น 1080p 16:9 → 9:16) ภาพจะนุ่ม/เบลอ
export function isLowResCrop(asset: MediaAsset | undefined, seq: SequenceSettings): boolean {
  if (!asset || !asset.width || !asset.height) return false;
  const fill = Math.max(seq.width / asset.width, seq.height / asset.height);
  return fill > 1.1;
}

export function applyFillCrop(
  clip: TimelineClip,
  asset: MediaAsset | undefined,
  seq: SequenceSettings
): TimelineClip {
  if (clip.type !== 'video' || !asset) return clip;
  const factor = fillFactor(asset, seq);
  if (factor <= 1.01) return clip;
  const target = 100 * factor;
  const scaleKfs = clip.keyframes?.scale;
  const minScale = scaleKfs && scaleKfs.length ? Math.min(...scaleKfs.map((k) => k.value)) : clip.effects.scale;
  if (minScale >= target - 1) return clip; // crop ไปแล้ว ไม่คูณซ้ำ
  const mul = (v: number) => Math.min(400, Math.round(v * factor));
  return {
    ...clip,
    effects: { ...clip.effects, scale: mul(clip.effects.scale) },
    keyframes: scaleKfs
      ? { ...clip.keyframes, scale: scaleKfs.map((k) => ({ ...k, value: mul(k.value) })) }
      : clip.keyframes,
  };
}
