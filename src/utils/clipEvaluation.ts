import { ClipKeyframes, KeyframeProperty } from '../types/editor';

// ค่า ณ วินาทีหนึ่งคิดจากไฟล์เดียวกับที่ Export ใช้
export { effectsAt as evaluateClipEffects, transitionAt as evaluateClipTransition, valueAt as evaluateKeyframeTrack } from '../../shared/clipAt.mjs';

export const KEYFRAME_SNAP_EPSILON = 0.06;

export function upsertKeyframe(
  keyframes: ClipKeyframes | undefined,
  prop: KeyframeProperty,
  time: number,
  value: number
): ClipKeyframes {
  const clampedTime = Math.max(0, Number(time.toFixed(3)));
  const prev = keyframes?.[prop] ? [...keyframes[prop]!] : [];
  const existingIdx = prev.findIndex((k) => Math.abs(k.time - clampedTime) <= KEYFRAME_SNAP_EPSILON);
  if (existingIdx >= 0) {
    prev[existingIdx] = { time: prev[existingIdx].time, value };
  } else {
    prev.push({ time: clampedTime, value });
  }
  prev.sort((a, b) => a.time - b.time);
  return { ...(keyframes || {}), [prop]: prev };
}

export function removeKeyframeNear(
  keyframes: ClipKeyframes | undefined,
  prop: KeyframeProperty,
  time: number
): ClipKeyframes {
  if (!keyframes?.[prop]) return keyframes || {};
  const next = keyframes[prop]!.filter((k) => Math.abs(k.time - time) > KEYFRAME_SNAP_EPSILON);
  const copy: ClipKeyframes = { ...keyframes };
  if (next.length === 0) delete copy[prop];
  else copy[prop] = next;
  return copy;
}

export function hasKeyframeNear(
  keyframes: ClipKeyframes | undefined,
  prop: KeyframeProperty,
  time: number
): boolean {
  if (!keyframes?.[prop]) return false;
  return keyframes[prop]!.some((k) => Math.abs(k.time - time) <= KEYFRAME_SNAP_EPSILON);
}
