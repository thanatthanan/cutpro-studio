import React, { useEffect, useRef, useState } from 'react';

const waveformCache = new Map<string, number[]>();
const waveformInFlight = new Map<string, Promise<{ ready: boolean; peaks: number[] }>>();

// Strictly limit concurrent waveform requests so video playback, thumbnails,
// and Vite HMR never compete for Chromium's 6 HTTP/1.1 sockets per origin.
const MAX_CONCURRENT_FETCH = 2;
let activeFetches = 0;
const fetchQueue: Array<() => void> = [];

function runQueuedFetch<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeFetches++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeFetches--;
          const next = fetchQueue.shift();
          if (next) next();
        });
    };
    if (activeFetches < MAX_CONCURRENT_FETCH) start();
    else fetchQueue.push(start);
  });
}

function queryWaveform(filePath: string, assetId?: string): Promise<{ ready: boolean; peaks: number[] }> {
  if (waveformCache.has(filePath)) {
    return Promise.resolve({ ready: true, peaks: waveformCache.get(filePath)! });
  }
  const existing = waveformInFlight.get(filePath);
  if (existing) return existing;

  const qs = `path=${encodeURIComponent(filePath)}&bins=220${assetId ? `&assetId=${encodeURIComponent(assetId)}` : ''}`;
  const p = runQueuedFetch(() =>
    fetch(`/api/waveform?${qs}`)
      .then((r) => (r.ok ? r.json() : { status: 'ready', peaks: [] }))
      .then((d) => {
        const peaks = Array.isArray(d.peaks) ? d.peaks : [];
        if (d.status === 'pending') {
          return { ready: false, peaks: [] };
        }
        waveformCache.set(filePath, peaks);
        return { ready: true, peaks };
      })
      .catch(() => ({ ready: true, peaks: [] }))
  ).finally(() => {
    waveformInFlight.delete(filePath);
  });

  waveformInFlight.set(filePath, p);
  return p;
}

interface WaveformOverlayProps {
  filePath: string;
  assetId?: string;
  sourceStart: number;
  sourceDuration: number;
  visibleDuration: number;
  speed: number;
  widthPx: number;
  color: string;
  heightRatio?: number;
}

export const WaveformOverlay: React.FC<WaveformOverlayProps> = ({
  filePath,
  assetId,
  sourceStart,
  sourceDuration,
  visibleDuration,
  speed,
  widthPx,
  color,
  heightRatio = 0.85,
}) => {
  const [peaks, setPeaks] = useState<number[]>(() => waveformCache.get(filePath) || []);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!filePath || widthPx < 4) return;
    if (waveformCache.has(filePath)) {
      setPeaks(waveformCache.get(filePath)!);
      return;
    }
    let alive = true;
    let timerId: number | null = null;
    let attempts = 0;

    const poll = () => {
      if (!alive) return;
      queryWaveform(filePath, assetId).then((res) => {
        if (!alive) return;
        if (res.ready) {
          setPeaks(res.peaks);
        } else if (attempts < 25) {
          attempts++;
          timerId = window.setTimeout(poll, 3000);
        }
      });
    };

    // Defer slightly so page scripts, thumbnails, and video monitor load first
    timerId = window.setTimeout(poll, 350);
    return () => {
      alive = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [filePath, assetId, widthPx]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0 || widthPx < 4) return;
    const drawW = Math.min(2000, Math.max(16, Math.floor(widthPx)));
    const drawH = 38;
    if (canvas.width !== drawW) canvas.width = drawW;
    if (canvas.height !== drawH) canvas.height = drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, drawW, drawH);
    ctx.fillStyle = color;

    const totalSrc = Math.max(0.01, sourceDuration);
    const startFrac = Math.max(0, Math.min(1, sourceStart / totalSrc));
    const endFrac = Math.max(startFrac, Math.min(1, (sourceStart + visibleDuration * speed) / totalSrc));
    const startIdx = Math.floor(startFrac * peaks.length);
    const endIdx = Math.max(startIdx + 1, Math.ceil(endFrac * peaks.length));
    const sliceLen = Math.max(1, endIdx - startIdx);

    const barWidth = 2;
    const barGap = 1;
    const stepPx = barWidth + barGap;
    const barCount = Math.max(1, Math.floor(drawW / stepPx));

    for (let i = 0; i < barCount; i++) {
      const idx = Math.min(peaks.length - 1, startIdx + Math.floor((i / barCount) * sliceLen));
      const amp = peaks[idx] || 0;
      const barH = Math.max(2, amp * drawH * heightRatio);
      const x = i * stepPx;
      const y = drawH - barH;
      ctx.fillRect(x, y, barWidth, barH);
    }
  }, [peaks, sourceStart, sourceDuration, visibleDuration, speed, widthPx, color, heightRatio]);

  if (peaks.length === 0 || widthPx < 4) return null;

  return (
    <canvas
      ref={canvasRef}
      className="clip-waveform-canvas"
      style={{ width: '100%', height: '100%' }}
    />
  );
};
