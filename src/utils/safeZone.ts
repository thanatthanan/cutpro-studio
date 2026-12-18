// พื้นที่ที่ UI ของแต่ละแพลตฟอร์มบัง (วิดีโอแนวตั้ง 9:16) — ค่าประมาณ อ้างอิงขนาด 1080×1920
// แต่ละด้านเป็น px ที่ 1080×1920 แล้วแปลงเป็นสัดส่วนตอนใช้

export type SafeZonePresetId = 'shopee' | 'tiktok' | 'reels' | 'shorts';

export interface SafeZonePreset {
  id: SafeZonePresetId;
  label: string;
  short: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
  bottomNote: string;
}

export const SAFE_ZONE_PRESETS: SafeZonePreset[] = [
  { id: 'shopee', label: 'Shopee Video', short: 'Shopee', top: 230, bottom: 672, left: 60, right: 170, bottomNote: 'ปุ่มตะกร้า / การ์ดสินค้า / แคปชัน' },
  { id: 'tiktok', label: 'TikTok', short: 'TikTok', top: 150, bottom: 440, left: 60, right: 150, bottomNote: 'ชื่อบัญชี / แคปชัน / ตะกร้า' },
  { id: 'reels', label: 'Instagram Reels', short: 'Reels', top: 220, bottom: 420, left: 60, right: 130, bottomNote: 'ชื่อบัญชี / แคปชัน' },
  { id: 'shorts', label: 'YouTube Shorts', short: 'Shorts', top: 190, bottom: 400, left: 50, right: 190, bottomNote: 'ชื่อช่อง / แคปชัน' },
];

export const SAFE_REF_W = 1080;
export const SAFE_REF_H = 1920;

export function getSafeZonePreset(id: string | null | undefined): SafeZonePreset {
  return SAFE_ZONE_PRESETS.find((p) => p.id === id) ?? SAFE_ZONE_PRESETS[0];
}

/** สัดส่วน 0..1 ของแต่ละด้าน */
export function safeZoneFractions(p: SafeZonePreset) {
  return {
    top: p.top / SAFE_REF_H,
    bottom: p.bottom / SAFE_REF_H,
    left: p.left / SAFE_REF_W,
    right: p.right / SAFE_REF_W,
  };
}
