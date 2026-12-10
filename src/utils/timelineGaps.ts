import { TimelineClip, TimelineGap } from '../types/editor';

export const GAP_EPSILON = 0.01; // 10ms (< 1 frame at 60fps)

/**
 * Computes all selectable empty gaps on a single track:
 * - Leading gap [0, firstClipStart] when firstClipStart > GAP_EPSILON
 * - Interior gaps [prevMergedEnd, nextClipStart] when > GAP_EPSILON
 * Trailing space after the last clip is excluded because there are no clips behind it to pull forward.
 */
export function computeTrackGaps(clips: TimelineClip[], trackId: string): TimelineGap[] {
  const trackClips = clips
    .filter((c) => c.trackId === trackId && c.duration > 0)
    .sort((a, b) => a.startTime - b.startTime || a.duration - b.duration);

  if (trackClips.length === 0) return [];

  // Merge overlapping or touching clip intervals on this track
  const occupied: Array<{ start: number; end: number }> = [];
  for (const clip of trackClips) {
    const start = Math.max(0, clip.startTime);
    const end = Math.max(start, clip.startTime + clip.duration);
    const last = occupied[occupied.length - 1];
    if (!last || start > last.end + GAP_EPSILON) {
      occupied.push({ start, end });
    } else if (end > last.end) {
      last.end = end;
    }
  }

  const gaps: TimelineGap[] = [];
  if (occupied[0].start > GAP_EPSILON) {
    gaps.push({
      trackId,
      startTime: 0,
      endTime: occupied[0].start,
    });
  }

  for (let i = 0; i < occupied.length - 1; i++) {
    const prevEnd = occupied[i].end;
    const nextStart = occupied[i + 1].start;
    if (nextStart - prevEnd > GAP_EPSILON) {
      gaps.push({
        trackId,
        startTime: prevEnd,
        endTime: nextStart,
      });
    }
  }

  return gaps;
}

export function isSameGap(a: TimelineGap | null, b: TimelineGap | null): boolean {
  if (!a || !b) return false;
  return (
    a.trackId === b.trackId &&
    Math.abs(a.startTime - b.startTime) < GAP_EPSILON &&
    Math.abs(a.endTime - b.endTime) < GAP_EPSILON
  );
}

export function findMatchingGap(
  clips: TimelineClip[],
  target: TimelineGap | null
): TimelineGap | null {
  if (!target) return null;
  const currentGaps = computeTrackGaps(clips, target.trackId);
  return currentGaps.find((g) => isSameGap(g, target)) || null;
}

/**
 * Ripple-deletes a gap strictly on `targetGap.trackId`:
 * shifts all clips on that track starting at or after `targetGap.endTime`
 * leftward by the gap duration so they snap directly to the previous clip (or 0:00).
 * Clips on all other tracks remain completely untouched.
 */
export function closeTrackGap(
  clips: TimelineClip[],
  targetGap: TimelineGap
): {
  clips: TimelineClip[];
  movedCount: number;
  gapDuration: number;
} {
  const liveGap = findMatchingGap(clips, targetGap);
  if (!liveGap) {
    return { clips, movedCount: 0, gapDuration: 0 };
  }

  const gapDuration = liveGap.endTime - liveGap.startTime;
  if (gapDuration <= GAP_EPSILON) {
    return { clips, movedCount: 0, gapDuration: 0 };
  }

  let movedCount = 0;
  const nextClips = clips.map((c) => {
    if (c.trackId !== liveGap.trackId) return c;
    if (c.startTime >= liveGap.endTime - GAP_EPSILON) {
      movedCount += 1;
      const isAtGapRightEdge = Math.abs(c.startTime - liveGap.endTime) < 1e-6;
      const rawNextStart = isAtGapRightEdge ? liveGap.startTime : c.startTime - gapDuration;
      const clamped = rawNextStart < 1e-9 ? 0 : rawNextStart;
      return { ...c, startTime: clamped };
    }
    return c;
  });

  return { clips: nextClips, movedCount, gapDuration };
}
