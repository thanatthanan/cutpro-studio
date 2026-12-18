import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  SkipBack,
  ArrowDownToLine,
  Replace,
  Music,
  Film,
  X,
  GripVertical,
} from 'lucide-react';
import { MediaAsset, Track } from '../types/editor';
import { formatTimecode } from '../utils/timecode';

// จำจุด In/Out ของแต่ละ footage ไว้ เปิดกลับมาใหม่ยังอยู่
const marksByAsset = new Map<string, { inPoint: number | null; outPoint: number | null; time: number }>();

const IMAGE_DEFAULT_DURATION = 5;

interface SourceMonitorProps {
  asset: MediaAsset | null;
  proxyEnabled: boolean;
  mediaReloadKey?: number;
  timelinePlayhead: number;
  sequenceFps: number;
  tracks: Track[];
  onInsert: (asset: MediaAsset, srcIn: number, srcOut: number, videoTrackId?: string, audioTrackId?: string) => void;
  onOverwrite: (asset: MediaAsset, srcIn: number, srcOut: number, videoTrackId?: string, audioTrackId?: string) => void;
  onClose: () => void;
}

export const SourceMonitor: React.FC<SourceMonitorProps> = ({
  asset,
  proxyEnabled,
  mediaReloadKey = 0,
  timelinePlayhead,
  sequenceFps,
  tracks,
  onInsert,
  onOverwrite,
  onClose,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [inPoint, setInPoint] = useState<number | null>(null);
  const [outPoint, setOutPoint] = useState<number | null>(null);
  const [focused, setFocused] = useState(true);
  // แทร็กปลายทาง (จำไว้ข้ามการเปิดแอป) — '' = อัตโนมัติ (V1 / เสียงเลขเดียวกับแทร็กวิดีโอ)
  const [videoTarget, setVideoTarget] = useState<string>(() => localStorage.getItem('cutpro_source_vtrack_v1') || '');
  const [audioTarget, setAudioTarget] = useState<string>(() => localStorage.getItem('cutpro_source_atrack_v1') || '');
  useEffect(() => {
    try {
      localStorage.setItem('cutpro_source_vtrack_v1', videoTarget);
      localStorage.setItem('cutpro_source_atrack_v1', audioTarget);
    } catch {}
  }, [videoTarget, audioTarget]);
  const videoTracks = tracks.filter((t) => t.type === 'video').sort((a, b) => b.order - a.order);
  const audioTracks = tracks.filter((t) => t.type === 'audio').sort((a, b) => a.order - b.order);
  const vTrack = videoTracks.find((t) => t.id === videoTarget && !t.locked)?.id;
  const aTrack = audioTracks.find((t) => t.id === audioTarget && !t.locked)?.id;

  const isImage = asset?.mediaType === 'image';
  const duration = asset
    ? isImage
      ? IMAGE_DEFAULT_DURATION
      : Math.max(0.1, asset.duration || 0.1)
    : 0;
  const fps = asset?.fps && asset.fps > 0 ? asset.fps : sequenceFps || 30;

  // โหลด marks ของ footage ที่เปิด
  useEffect(() => {
    if (!asset) return;
    const m = marksByAsset.get(asset.id);
    setInPoint(m?.inPoint ?? null);
    setOutPoint(m?.outPoint ?? null);
    setTime(m?.time ?? 0);
    setPlaying(false);
    setFocused(true);
    const v = videoRef.current;
    if (v) v.currentTime = m?.time ?? 0;
  }, [asset?.id]);

  useEffect(() => {
    if (!asset) return;
    marksByAsset.set(asset.id, { inPoint, outPoint, time });
  }, [asset?.id, inPoint, outPoint, time]);

  // คลิกนอกแผง = โฟกัสกลับไปที่ Timeline/Program (คีย์ลัด I/O/Space กลับไปทำงานกับ Timeline)
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      setFocused(Boolean(rootRef.current && rootRef.current.contains(e.target as Node)));
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, []);

  const seek = (t: number) => {
    const clamped = Math.max(0, Math.min(duration, t));
    setTime(clamped);
    const v = videoRef.current;
    if (v && !isImage) v.currentTime = clamped;
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v || isImage) return;
    if (v.paused) {
      if (outPoint !== null && v.currentTime >= outPoint - 0.02) v.currentTime = inPoint ?? 0;
      void v.play();
    } else {
      v.pause();
    }
  };

  const step = (frames: number) => {
    videoRef.current?.pause();
    seek(time + frames / fps);
  };

  const rangeIn = inPoint ?? 0;
  const rangeOut = outPoint ?? duration;
  const rangeValid = rangeOut - rangeIn > 0.04;

  const doEdit = (mode: 'insert' | 'overwrite') => {
    if (!asset || !rangeValid) return;
    videoRef.current?.pause();
    (mode === 'insert' ? onInsert : onOverwrite)(asset, rangeIn, rangeOut, vTrack, aTrack);
  };

  // คีย์ลัดตอนแผง Source โฟกัสอยู่ — ดักก่อน handler ของ App (capture) แล้วหยุดไม่ให้ไปถึง Timeline
  useEffect(() => {
    if (!asset || !focused) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const code = e.code;
      let handled = true;
      if (code === 'Space') togglePlay();
      else if (k === 'i' || code === 'KeyI') {
        if (e.shiftKey) seek(inPoint ?? 0);
        else setInPoint(outPoint !== null && time >= outPoint ? null : time);
      } else if (k === 'o' || code === 'KeyO') {
        if (e.shiftKey) seek(outPoint ?? duration);
        else setOutPoint(inPoint !== null && time <= inPoint ? null : time);
      } else if (e.key === 'ArrowLeft') step(e.shiftKey ? -10 : -1);
      else if (e.key === 'ArrowRight') step(e.shiftKey ? 10 : 1);
      else if (e.key === ',' || code === 'Comma') doEdit('insert');
      else if (e.key === '.' || code === 'Period') doEdit('overwrite');
      else if (k === 'x' || code === 'KeyX') {
        setInPoint(null);
        setOutPoint(null);
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // ลากช่วง In–Out ไปวางบน Timeline (Timeline อ่าน MIME นี้)
  const startRangeDrag = (e: React.DragEvent) => {
    if (!asset || !rangeValid) {
      e.preventDefault();
      return;
    }
    videoRef.current?.pause();
    e.dataTransfer.setData(
      'application/x-cutpro-source-range',
      JSON.stringify({ assetId: asset.id, srcIn: rangeIn, srcOut: rangeOut, videoTrackId: vTrack, audioTrackId: aTrack })
    );
    e.dataTransfer.effectAllowed = 'copy';
  };

  const startScrub = (e: React.MouseEvent) => {
    e.preventDefault();
    const bar = barRef.current;
    if (!bar) return;
    videoRef.current?.pause();
    const update = (clientX: number) => {
      const r = bar.getBoundingClientRect();
      seek(((clientX - r.left) / Math.max(1, r.width)) * duration);
    };
    update(e.clientX);
    const onMove = (ev: MouseEvent) => update(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!asset) {
    return (
      <div className="source-empty">
        <Film size={28} />
        <div>ดับเบิลคลิก footage ในแผง Project เพื่อเปิดใน Source Monitor</div>
        <div style={{ fontSize: 11, opacity: 0.7 }}>
          เลือกช่วงด้วย I / O แล้วกด , (Insert) หรือ . (Overwrite) ลง Timeline ที่ตำแหน่ง playhead
        </div>
      </div>
    );
  }

  const baseUrl = asset.mediaType === 'video' && proxyEnabled && asset.proxyUrl ? asset.proxyUrl : asset.streamUrl;
  const src = mediaReloadKey > 0 ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}_r=${mediaReloadKey}` : baseUrl;
  const pct = (t: number) => `${(Math.max(0, Math.min(duration, t)) / Math.max(0.001, duration)) * 100}%`;

  return (
    <div ref={rootRef} className={`source-monitor ${focused ? 'focused' : ''}`}>
      <div className="source-title">
        <span title={asset.path}>{asset.name}</span>
        <button className="btn-icon" style={{ width: 20, height: 20 }} onClick={onClose} title="ปิด Source">
          <X size={12} />
        </button>
      </div>

      <div
        className="source-stage"
        onClick={togglePlay}
        draggable={rangeValid}
        onDragStart={startRangeDrag}
        title="ลากภาพลง Timeline = Overwrite · กด ⌘ ค้างตอนปล่อย = Insert"
      >
        {isImage ? (
          <img src={src} alt={asset.name} />
        ) : (
          <video
            key={src}
            ref={videoRef}
            src={src}
            preload="auto"
            playsInline
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = time;
            }}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        )}
        {asset.mediaType === 'audio' && (
          <div className="source-audio-icon">
            <Music size={40} />
          </div>
        )}
      </div>

      <div className="source-bar" ref={barRef} onMouseDown={startScrub}>
        {(inPoint !== null || outPoint !== null) && (
          <div className="source-bar-range" style={{ left: pct(rangeIn), width: `calc(${pct(rangeOut)} - ${pct(rangeIn)})` }} />
        )}
        {inPoint !== null && <div className="source-bar-mark in" style={{ left: pct(inPoint) }} />}
        {outPoint !== null && <div className="source-bar-mark out" style={{ left: pct(outPoint) }} />}
        <div className="source-bar-head" style={{ left: pct(time) }} />
      </div>

      <div className="monitor-transport source-transport">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span className="timecode-display">{formatTimecode(time, fps)}</span>
          <span style={{ fontSize: 10.5, color: '#9cc8ff', whiteSpace: 'nowrap' }}>
            ช่วง {formatTimecode(rangeOut - rangeIn, fps)}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button className="btn-icon" onClick={() => setInPoint(time)} title="Mark In (I) · ⇧I ไปที่ In">
            {'{'}
          </button>
          <button className="btn-icon" onClick={() => setOutPoint(time)} title="Mark Out (O) · ⇧O ไปที่ Out">
            {'}'}
          </button>
          <button className="btn-icon" onClick={() => seek(inPoint ?? 0)} title="ไปที่ In">
            <SkipBack size={13} />
          </button>
          <button className="btn-icon" onClick={() => step(-1)} title="ถอยหลัง 1 เฟรม (←)">
            <ChevronLeft size={14} />
          </button>
          <button
            className={`btn-icon ${playing ? 'active' : ''}`}
            onClick={togglePlay}
            disabled={isImage}
            title="เล่น/หยุด (Space)"
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button className="btn-icon" onClick={() => step(1)} title="เดินหน้า 1 เฟรม (→)">
            <ChevronRight size={14} />
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {asset.mediaType !== 'audio' && (
            <select
              className="source-track-select"
              value={vTrack ?? ''}
              onChange={(e) => setVideoTarget(e.target.value)}
              title="แทร็กวิดีโอปลายทาง"
            >
              <option value="">V อัตโนมัติ</option>
              {videoTracks.map((t) => (
                <option key={t.id} value={t.id} disabled={t.locked}>
                  {t.name}
                  {t.locked ? ' (ล็อก)' : ''}
                </option>
              ))}
            </select>
          )}
          {(asset.mediaType === 'audio' || (asset.mediaType === 'video' && asset.hasAudio)) && (
            <select
              className="source-track-select"
              value={aTrack ?? ''}
              onChange={(e) => setAudioTarget(e.target.value)}
              title="แทร็กเสียงปลายทาง"
            >
              <option value="">A อัตโนมัติ</option>
              {audioTracks.map((t) => (
                <option key={t.id} value={t.id} disabled={t.locked}>
                  {t.name}
                  {t.locked ? ' (ล็อก)' : ''}
                </option>
              ))}
            </select>
          )}
          <div
            className="source-drag-handle"
            draggable={rangeValid}
            onDragStart={startRangeDrag}
            title="ลากช่วงนี้ลง Timeline (ปล่อยปกติ = Overwrite · กด ⌘ ค้าง = Insert)"
          >
            <GripVertical size={12} />
            ลาก
          </div>
          <button
            className="btn"
            style={{ padding: '2px 8px', fontSize: 10.5 }}
            onClick={() => doEdit('insert')}
            disabled={!rangeValid}
            title={`Insert (,) — แทรกที่ ${formatTimecode(timelinePlayhead, sequenceFps)} แล้วดันคลิปหลังจากนั้นไปข้างหลัง`}
          >
            <ArrowDownToLine size={11} />
            Insert
          </button>
          <button
            className="btn"
            style={{ padding: '2px 8px', fontSize: 10.5 }}
            onClick={() => doEdit('overwrite')}
            disabled={!rangeValid}
            title={`Overwrite (.) — วางทับที่ ${formatTimecode(timelinePlayhead, sequenceFps)} โดยไม่ขยับคลิปอื่น`}
          >
            <Replace size={11} />
            Overwrite
          </button>
        </div>
      </div>
    </div>
  );
};
