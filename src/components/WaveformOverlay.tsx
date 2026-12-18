import React, { useEffect, useRef, useState } from 'react';

const waveformCache = new Map<string, number[]>();
const waveformSecPerPeak = new Map<string, number>();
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

  const qs = `path=${encodeURIComponent(filePath)}&perSec=100${assetId ? `&assetId=${encodeURIComponent(assetId)}` : ''}`;
  const p = runQueuedFetch(() =>
    fetch(`/api/waveform?${qs}`)
      .then((r) => (r.ok ? r.json() : { status: 'ready', peaks: [] }))
      .then((d) => {
        const peaks = Array.isArray(d.peaks) ? d.peaks : [];
        if (typeof d.secPerPeak === 'number' && d.secPerPeak > 0) waveformSecPerPeak.set(filePath, d.secPerPeak);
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

  // วาดแบบแบ่ง tile (กว้างสูงสุด 4096px ต่อแผ่น) เพื่อให้ซูมเข้าได้ลึกโดยภาพไม่แตก/ไม่ยืด
  const TILE = 4096;
  const totalW = Math.max(16, Math.floor(widthPx));
  const tileCount = Math.max(1, Math.ceil(totalW / TILE));
  const tileRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const mirrored = heightRatio >= 0.6; // คลิปเสียง: แบบสมมาตรกลางแทร็กเหมือน Premiere
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxH, setBoxH] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBoxH(Math.round(el.clientHeight)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [peaks.length > 0]);

  useEffect(() => {
    if (peaks.length === 0 || widthPx < 4) return;
    const spp = waveformSecPerPeak.get(filePath);
    let startPos: number;
    let spanPeaks: number;
    if (spp) {
      // จับเวลาตรงจากระยะเวลาต่อจุด (แม่นกว่าการเทียบสัดส่วนความยาวไฟล์)
      startPos = Math.max(0, sourceStart / spp);
      spanPeaks = Math.max(0.0001, (visibleDuration * speed) / spp);
    } else {
      const totalSrc = Math.max(0.01, sourceDuration);
      const startFrac = Math.max(0, Math.min(1, sourceStart / totalSrc));
      const endFrac = Math.max(startFrac, Math.min(1, (sourceStart + visibleDuration * speed) / totalSrc));
      startPos = startFrac * peaks.length;
      spanPeaks = Math.max(0.0001, (endFrac - startFrac) * peaks.length);
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    for (let t = 0; t < tileCount; t++) {
      const canvas = tileRefs.current[t];
      if (!canvas) continue;
      const x0 = t * TILE;
      const wCss = Math.min(TILE, totalW - x0);
      const hCss = canvas.clientHeight || 38;
      const sx = Math.min(dpr, 8192 / Math.max(1, wCss));
      const W = Math.max(1, Math.round(wCss * sx));
      const H = Math.max(8, Math.round(hCss * dpr));
      if (canvas.width !== W) canvas.width = W;
      if (canvas.height !== H) canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = color;
      const mid = H / 2;
      for (let px = 0; px < W; px++) {
        const a = startPos + ((x0 + px / sx) / totalW) * spanPeaks;
        const b = startPos + ((x0 + (px + 1) / sx) / totalW) * spanPeaks;
        if (a >= peaks.length) continue; // เลยท้ายเสียงจริง — ไม่ต้องวาด
        const i0 = Math.max(0, Math.min(peaks.length - 1, Math.floor(a)));
        const i1 = Math.max(i0, Math.min(peaks.length - 1, Math.ceil(b) - 1));
        let amp = 0;
        for (let i = i0; i <= i1; i++) if (peaks[i] > amp) amp = peaks[i];
        // ยกเสียงเบาให้มองเห็นได้ (power curve)
        const v = Math.pow(amp, 0.65);
        if (mirrored) {
          const h = Math.max(1, v * mid * heightRatio);
          ctx.fillRect(px, mid - h, 1, h * 2);
        } else {
          const h = Math.max(1, v * H * heightRatio);
          ctx.fillRect(px, H - h, 1, h);
        }
      }
    }
  }, [peaks, sourceStart, sourceDuration, visibleDuration, speed, widthPx, color, heightRatio, tileCount, totalW, mirrored, boxH]);

  if (peaks.length === 0 || widthPx < 4) return null;

  return (
    <div ref={boxRef} className="clip-waveform-canvas" style={{ overflow: 'hidden' }}>
      {Array.from({ length: tileCount }, (_, t) => (
        <canvas
          key={t}
          ref={(el) => {
            tileRefs.current[t] = el;
          }}
          style={{
            position: 'absolute',
            top: 0,
            left: t * TILE,
            width: Math.min(TILE, totalW - t * TILE),
            height: '100%',
          }}
        />
      ))}
    </div>
  );
};
