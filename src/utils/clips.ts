// ข้อมูลของหน้างานคลิป (server/clips.mjs)
export type ClipKind = 'long' | 'short' | 'review' | 'animation';
export type ClipGroup = 'you' | 'chat' | 'scheduled' | 'unknown' | 'posted' | 'hidden';

export interface Cell {
  state: 'ok' | 'wait' | 'off';
  text: string;
  /** เวลา (มิลลิวินาที) ที่ต่อท้ายข้อความ · timed = false คือรู้แค่วัน */
  at?: number;
  timed?: boolean;
  sub?: string | null;
  /** แอปจับคู่โพสต์กับคลิปให้ ผู้ใช้ยังไม่ยืนยัน */
  unsure?: boolean;
}
export interface ClipPost {
  platform: string;
  date: string;
  time: string | null;
  status: 'posted' | 'scheduled' | 'planned';
  url: string | null;
  title: string;
  sure: boolean;
  note: string | null;
}
export interface ClipRow {
  id: string;
  kind: ClipKind;
  name: string;
  place: string;
  number: number | null;
  hidden: boolean;
  /** เปลี่ยนเมื่อภาพเปลี่ยน · null = ยังไม่มีภาพ */
  picture: string | null;
  wide: boolean;
  files: Record<'project' | 'video' | 'preview' | 'script' | 'recording' | 'cover' | 'caption', string | null>;
  folders: string[];
  notes: string[];
  posts: ClipPost[];
  captions: { wanted: string[]; missing: string[] };
  problems: { level: 'fix' | 'look'; text: string; where: string[] }[];
  cells: Record<'edit' | 'voice' | 'video' | 'kit' | 'post', Cell>;
  reviewed: boolean;
  /** ตรวจไม่ผ่าน: true = ผู้ใช้ให้ใช้ตามเดิม · false = ยังไม่ได้เลือก · null = ไม่มีจุดต้องแก้ */
  kept: boolean | null;
  status?: string;
  next: { text: string; action: 'script' | 'open' | 'export' | 'check' | 'copy' | 'review' | null; prompt?: string; version?: number };
  /** ลงไปเกิน 30 วันแล้ว */
  old?: boolean;
}
export interface PostTopic {
  key: string;
  title: string;
  kind: 'long' | 'short';
  clip: string | null;
  sure: boolean;
  why: string | null;
  near: string[];
  posts: { platform: string; date: string; time: string | null; status: ClipPost['status'] }[];
}
export interface ClipBoard {
  readAt: number;
  /** เหตุผลที่แสดงข้อมูลครั้งล่าสุด · null = เพิ่งอ่านจาก NAS */
  offline: string | null;
  /** ตอบจากข้อมูลครั้งล่าสุดทันที ยังไม่ได้อ่าน NAS */
  quick?: boolean;
  plan: string | null;
  sheet: { readAt: number | null; error: string | null } | null;
  groups: Record<ClipGroup, ClipRow[]>;
  topics: PostTopic[];
}
export interface ClipDetail {
  old: number;
  duration?: number;
  songs?: { name: string; ai: string | null; sung: boolean; known: boolean }[];
  credits?: { text: string; missing: string[] }[];
  ai?: 'must' | 'look' | 'none';
  todo?: string[];
  notes?: string[];
}

export const KIND_NAMES: Record<ClipKind, string> = { long: 'คลิปยาว', short: 'คลิปสั้น', review: 'รีวิวสินค้า', animation: 'แอนิเมชัน' };

export async function askClips<T = ClipBoard>(action: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`/api/clips/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `แอปตอบกลับผิดปกติ (${res.status})`);
  return data;
}

const clock = (t: number) => new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
/** "วันนี้ 12:00" "พรุ่งนี้ 18:30" "เมื่อวาน 19:00" "3 ม.ค. 19:00" */
export function whenText(t: number, timed = true, now = Date.now()): string {
  const midnight = (x: number) => new Date(x).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(t) - midnight(now)) / 86_400_000);
  const far = Math.abs(days) > 180;
  const day = { '-1': 'เมื่อวาน', '0': 'วันนี้', '1': 'พรุ่งนี้' }[String(days)] ?? new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', ...(far && { year: '2-digit' }) });
  return timed ? `${day} ${clock(t)}` : day;
}
export const postTime = (p: { date: string; time: string | null }) => whenText(new Date(`${p.date}T${p.time || '00:00'}:00`).getTime(), Boolean(p.time));
