export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.floor(safe * fps + 0.0001);
  const f = totalFrames % Math.round(fps);
  const totalSec = Math.floor(totalFrames / Math.round(fps));
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(f)}`;
}

export function formatShortTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const s = Math.floor(safe % 60);
  const m = Math.floor(safe / 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function snapTime(
  targetTime: number,
  snapPoints: number[],
  thresholdSec: number,
  enabled: boolean
): { time: number; snappedTo: number | null } {
  if (!enabled) return { time: Math.max(0, targetTime), snappedTo: null };
  let best = targetTime;
  let bestDiff = thresholdSec;
  let snappedTo: number | null = null;
  for (const pt of snapPoints) {
    const diff = Math.abs(targetTime - pt);
    if (diff <= bestDiff) {
      bestDiff = diff;
      best = pt;
      snappedTo = pt;
    }
  }
  return { time: Math.max(0, best), snappedTo };
}
