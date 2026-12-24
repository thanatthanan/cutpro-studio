import type { Track, TrackType } from '../types/editor';

/**
 * แทร็กชนิดเดียวกันจากล่างขึ้นบน ตัวแรกคือ V1 หรือ A1 (ไม่นับพื้นหลังเบลอที่อยู่ใต้ V1)
 * ไฟล์ที่ทำนอกแอปตั้ง id แทร็กเอง เช่น V1 แทน v1 จึงต้องหาจากชนิดและลำดับ อย่าเทียบกับ id ตรง ๆ
 */
export const tracksUp = (tracks: Track[], type: TrackType) =>
  tracks.filter((t) => t.type === type && t.order >= 0).sort((a, b) => a.order - b.order);
