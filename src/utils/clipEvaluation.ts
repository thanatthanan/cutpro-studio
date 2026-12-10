import {
  ClipEffects,
  ClipKeyframes,
  Keyframe,
  KeyframeProperty,
  TimelineClip,
} from '../types/editor';

export const KEYFRAME_SNAP_EPSILON = 0.06;

export function evaluateKeyframeTrack(
  track: Keyframe[] | undefined,
  localTime: number,
  fallbackValue: number
): number {
  if (!track || track.length === 0) return fallbackValue;
  const sorted = [...track].sort((a, b) => a.time - b.time);
  if (localTime <= sorted[0].time) return sorted[0].value;
  if (localTime >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = b.time - a.time;
      if (span <= 1e-6) return b.value;
      const t = (localTime - a.time) / span;
      return a.value + (b.value - a.value) * t;
    }
  }
  return fallbackValue;
}

export function evaluateClipEffects(clip: TimelineClip, localTime: number): ClipEffects {
  const kf = clip.keyframes;
  if (!kf) return clip.effects;

  return {
    ...clip.effects,
    posX: evaluateKeyframeTrack(kf.posX, localTime, clip.effects.posX),
    posY: evaluateKeyframeTrack(kf.posY, localTime, clip.effects.posY),
    scale: evaluateKeyframeTrack(kf.scale, localTime, clip.effects.scale),
    opacity: evaluateKeyframeTrack(kf.opacity, localTime, clip.effects.opacity),
    volume: evaluateKeyframeTrack(kf.volume, localTime, clip.effects.volume),
  };
}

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

export interface EvaluatedTransition {
  opacityMul: number;
  slideX: number; // in sequence pixels
  dipColor: string | null;
  dipAmount: number; // 0..1
}

export function evaluateClipTransition(
  clip: TimelineClip,
  localElapsed: number,
  seqWidth: number
): EvaluatedTransition {
  let opacityMul = 1;
  let slideX = 0;
  let dipColor: string | null = null;
  let dipAmount = 0;

  const tIn = clip.transitionIn;
  if (tIn && tIn.type !== 'none' && tIn.duration > 0.01 && localElapsed < tIn.duration) {
    const p = Math.max(0, Math.min(1, localElapsed / tIn.duration));
    const eased = p * (2 - p); // ease-out
    if (tIn.type === 'dissolve') {
      opacityMul *= eased;
    } else if (tIn.type === 'fade-black') {
      dipColor = '#000000';
      dipAmount = Math.max(dipAmount, 1 - eased);
    } else if (tIn.type === 'fade-white') {
      dipColor = '#ffffff';
      dipAmount = Math.max(dipAmount, 1 - eased);
    } else if (tIn.type === 'slide-left') {
      slideX += (1 - eased) * seqWidth;
    } else if (tIn.type === 'slide-right') {
      slideX -= (1 - eased) * seqWidth;
    }
  }

  const remaining = clip.duration - localElapsed;
  const tOut = clip.transitionOut;
  if (tOut && tOut.type !== 'none' && tOut.duration > 0.01 && remaining < tOut.duration) {
    const p = Math.max(0, Math.min(1, remaining / tOut.duration));
    const eased = p * (2 - p);
    if (tOut.type === 'dissolve') {
      opacityMul *= eased;
    } else if (tOut.type === 'fade-black') {
      dipColor = '#000000';
      dipAmount = Math.max(dipAmount, 1 - eased);
    } else if (tOut.type === 'fade-white') {
      dipColor = '#ffffff';
      dipAmount = Math.max(dipAmount, 1 - eased);
    } else if (tOut.type === 'slide-left') {
      slideX -= (1 - eased) * seqWidth;
    } else if (tOut.type === 'slide-right') {
      slideX += (1 - eased) * seqWidth;
    }
  }

  return { opacityMul, slideX, dipColor, dipAmount };
}
