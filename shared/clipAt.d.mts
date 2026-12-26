import type { ClipEffects, Keyframe, TimelineClip } from '../src/types/editor';

export interface ClipTransitionNow {
  opacityMul: number;
  slideX: number; // px ของโปรเจกต์
  dipColor: string | null;
  dipAmount: number; // 0..1
}
export function valueAt(track: Keyframe[] | undefined, localTime: number, fallback: number): number;
export function effectsAt(clip: Pick<TimelineClip, 'effects' | 'keyframes'>, localTime: number): ClipEffects;
export function transitionAt(clip: Pick<TimelineClip, 'duration' | 'transitionIn' | 'transitionOut'>, localTime: number, sequenceWidth: number): ClipTransitionNow;
