import { MediaAsset } from '../types/editor';

export interface RelinkResult {
  /** assetId → ตำแหน่งไฟล์ใหม่ */
  relinked: Record<string, string>;
  /** ชื่อไฟล์ที่หาไม่เจอ */
  missing: string[];
  /** ไดรฟ์ที่ยังไม่ได้ต่อ เช่น Media_Library */
  offline: string[];
}

/** เปลี่ยนแค่ตำแหน่งไฟล์ id เดิม คลิปบน Timeline จึงไม่กระทบ */
export function withNewPaths(assets: Record<string, MediaAsset>, relinked: Record<string, string>): Record<string, MediaAsset> {
  const next = { ...assets };
  for (const [id, path] of Object.entries(relinked)) {
    if (next[id]) next[id] = { ...next[id], path, streamUrl: `/api/media?path=${encodeURIComponent(path)}` };
  }
  return next;
}

/** ข้อความแจ้งผล; null = สื่อครบ ไม่ต้องแจ้ง */
export function relinkMessage({ relinked, missing, offline }: RelinkResult): string | null {
  const found = Object.keys(relinked).length;
  const parts: string[] = [];
  if (found > 0) parts.push(`ลิงก์สื่อที่ย้ายที่ให้แล้ว ${found} ไฟล์ — กด ⌘S เพื่อจำตำแหน่งใหม่`);
  if (missing.length > 0) {
    const names = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ` และอีก ${missing.length - 3} ไฟล์` : '');
    parts.push(
      offline.length > 0
        ? `ไม่พบสื่อ ${missing.length} ไฟล์ เพราะยังไม่ได้ต่อ ${offline.join(', ')} — ต่อแล้วกดโหลด Footage ใหม่`
        : `ไม่พบสื่อ ${missing.length} ไฟล์: ${names}`
    );
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
