// ซูมสลับที่รอยตัด (jump-cut zoom): คลิปวิดีโอที่ต่อกันพอดีจากไฟล์เดียวกัน (เช่นหลังตัดช่วงเงียบ)
// จะสลับระหว่างขนาดเดิม กับซูมเข้า X% ทุกชิ้นถัดไป ให้คลิปพูดหน้ากล้องดูมีจังหวะ
import { TimelineClip, Track } from '../types/editor';

export type JumpZoomFocus = 'center' | 'upper';

export interface JumpZoomOptions {
  zoomPercent: number; // ซูมเพิ่มกี่ % (เช่น 10 = 110% ของขนาดเดิม)
  focus: JumpZoomFocus; // จุดที่ซูมเข้าหา: กลางภาพ หรือ 1/3 บน (ช่วงหน้าคน)
}

const ADJ_EPS = 0.02;

export const JUMP_ZOOM_KEY = 'cutpro.jumpZoom.v1';
export function loadJumpZoomOptions(): JumpZoomOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(JUMP_ZOOM_KEY) || '{}');
    return {
      zoomPercent: typeof raw.zoomPercent === 'number' ? raw.zoomPercent : 10,
      focus: raw.focus === 'center' ? 'center' : 'upper',
    };
  } catch {
    return { zoomPercent: 10, focus: 'upper' };
  }
}
export function saveJumpZoomOptions(o: JumpZoomOptions) {
  try {
    localStorage.setItem(JUMP_ZOOM_KEY, JSON.stringify(o));
  } catch {
    /* ignore */
  }
}

export function hasJumpZoom(c: TimelineClip) {
  return !!c.effects.zoomPunch && c.effects.zoomPunch !== 1;
}

/** ถอดซูมที่โปรแกรมใส่ไว้ คืนค่าขนาด/ตำแหน่งเดิม */
export function stripJumpZoom(c: TimelineClip): TimelineClip {
  if (!hasJumpZoom(c)) return c;
  const ef = { ...c.effects };
  const m = ef.zoomPunch || 1;
  ef.scale = Math.round((ef.scale / m) * 1000) / 1000;
  ef.posX = ef.posX - (ef.zoomPunchDx || 0);
  ef.posY = ef.posY - (ef.zoomPunchDy || 0);
  delete ef.zoomPunch;
  delete ef.zoomPunchDx;
  delete ef.zoomPunchDy;
  return { ...c, effects: ef };
}

export function applyPunch(c: TimelineClip, opts: JumpZoomOptions, seqHeight: number): TimelineClip {
  const m = 1 + opts.zoomPercent / 100;
  const ef = { ...c.effects };
  // จุดโฟกัส F (px จากกลางจอ, +ลง) ต้องอยู่ที่เดิมหลังซูม: pos' = m·pos + F·(1−m)
  const fy = opts.focus === 'upper' ? -seqHeight / 6 : 0;
  const nx = m * ef.posX;
  const ny = m * ef.posY + fy * (1 - m);
  const dx = Math.round((nx - ef.posX) * 100) / 100;
  const dy = Math.round((ny - ef.posY) * 100) / 100;
  ef.scale = Math.round(ef.scale * m * 1000) / 1000;
  ef.posX += dx;
  ef.posY += dy;
  ef.zoomPunch = m;
  ef.zoomPunchDx = dx;
  ef.zoomPunchDy = dy;
  return { ...c, effects: ef };
}

/**
 * ใส่ (opts) หรือล้าง (opts = null) ซูมสลับที่รอยตัด
 * - scopeIds: จำกัดเฉพาะคลิปเหล่านี้ (null = ทั้งไทม์ไลน์) — ลำดับสลับยังคิดจากทั้งแทร็ก
 * - คลิปที่มี keyframe ขนาด/ตำแหน่ง, แทร็กล็อก และแทร็กพื้นหลัง (order < 0) จะถูกข้าม
 */
export function applyJumpZoom(
  clips: TimelineClip[],
  tracks: Track[],
  seqHeight: number,
  scopeIds: Set<string> | null,
  opts: JumpZoomOptions | null
): { clips: TimelineClip[]; zoomed: number; cleared: number } {
  const eligibleTrack = new Map(
    tracks.filter((t) => t.type === 'video' && !t.locked && t.order >= 0).map((t) => [t.id, t])
  );
  const inScope = (c: TimelineClip) => !scopeIds || scopeIds.has(c.id);
  const next = new Map<string, TimelineClip>();
  let cleared = 0;
  for (const c of clips) {
    if (!eligibleTrack.has(c.trackId) || !inScope(c) || !hasJumpZoom(c)) continue;
    next.set(c.id, stripJumpZoom(c));
    cleared += 1;
  }
  let zoomed = 0;
  if (opts && opts.zoomPercent > 0) {
    for (const trackId of eligibleTrack.keys()) {
      const onTrack = clips
        .filter((c) => c.trackId === trackId && (c.type === 'video' || c.type === 'image'))
        .map((c) => next.get(c.id) ?? c)
        .sort((a, b) => a.startTime - b.startTime);
      let prev: TimelineClip | null = null;
      let prevZoomed = false;
      for (const c of onTrack) {
        const continues =
          !!prev &&
          c.type === 'video' &&
          prev.assetId === c.assetId &&
          Math.abs(prev.startTime + prev.duration - c.startTime) < ADJ_EPS;
        const wantZoom: boolean = continues ? !prevZoomed : false;
        const kf = c.keyframes;
        const animated = !!(kf?.scale?.length || kf?.posX?.length || kf?.posY?.length);
        if (wantZoom && inScope(c) && !animated && c.aiTag !== 'ai') {
          next.set(c.id, applyPunch(c, opts, seqHeight));
          zoomed += 1;
        }
        prevZoomed = wantZoom;
        prev = c;
      }
    }
  }
  return {
    clips: next.size ? clips.map((c) => next.get(c.id) ?? c) : clips,
    zoomed,
    cleared,
  };
}
