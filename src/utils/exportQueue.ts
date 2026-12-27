/** Export ที่ยังรอคิว: อีกกี่งานข้างหน้า และตอนนี้แอปกำลังทำงานไหน (placeInQueue ใน server/index.mjs) */
export interface ExportQueue {
  ahead: number;
  name: string | null;
  progress: number;
}

export function queueText({ ahead, name, progress }: ExportQueue): string {
  if (!name) return ahead ? `อีก ${ahead} งานข้างหน้า` : 'กำลังจะเริ่ม';
  return `${ahead > 1 ? `อีก ${ahead} งานข้างหน้า · ` : ''}ตอนนี้กำลังทำ ${name} ${progress}%`;
}
