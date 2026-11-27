import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Grid,
} from 'lucide-react';
import { MediaAsset, SequenceSettings, TimelineClip, Track } from '../types/editor';
import { formatTimecode } from '../utils/timecode';

interface ProgramMonitorProps {
  sequence: SequenceSettings;
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  playhead: number;
  timelineDuration: number;
  isPlaying: boolean;
  playbackRate: number;
  inPoint: number | null;
  outPoint: number | null;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onStepFrame: (deltaFrames: number) => void;
  onSetIn: () => void;
  onSetOut: () => void;
  onAddMarker: () => void;
}

export const ProgramMonitor: React.FC<ProgramMonitorProps> = ({
  sequence,
  tracks,
  clips,
  assets,
  playhead,
  timelineDuration,
  isPlaying,
  playbackRate,
  inPoint,
  outPoint,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onSetIn,
  onSetOut,
  onAddMarker,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 640, h: 360 });
  const [showSafeMargins, setShowSafeMargins] = useState(false);

  // Video & Audio element refs keyed by clip.id
  const mediaElsRef = useRef<Map<string, HTMLMediaElement>>(new Map());

  useEffect(() => {
    const updateSize = () => {
      if (!stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const padW = Math.max(120, rect.width - 24);
      const padH = Math.max(90, rect.height - 24);
      const ratio = sequence.width / sequence.height;
      let w = padW;
      let h = w / ratio;
      if (h > padH) {
        h = padH;
        w = h * ratio;
      }
      setStageSize({ w: Math.floor(w), h: Math.floor(h) });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [sequence.width, sequence.height]);

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const anyAudioSolo = tracks.some((t) => t.type === 'audio' && t.solo);

  // Active visual clips sorted bottom-to-top (V1 -> V2 -> V3)
  const activeVisualClips = clips
    .filter((c) => {
      if (!c.enabled) return false;
      const tr = trackMap.get(c.trackId);
      if (!tr || tr.type !== 'video' || tr.muted) return false;
      return playhead >= c.startTime && playhead < c.startTime + c.duration;
    })
    .sort((a, b) => (trackMap.get(a.trackId)?.order ?? 0) - (trackMap.get(b.trackId)?.order ?? 0));

  // Active audio-only clips on A1/A2
  const activeAudioClips = clips.filter((c) => {
    if (!c.enabled || c.type !== 'audio') return false;
    const tr = trackMap.get(c.trackId);
    if (!tr || tr.muted) return false;
    if (anyAudioSolo && !tr.solo) return false;
    return playhead >= c.startTime && playhead < c.startTime + c.duration;
  });

  // Sync HTMLVideoElement / HTMLAudioElement currentTime, volume, playbackRate & play/pause
  useEffect(() => {
    const activeIds = new Set([
      ...activeVisualClips.map((c) => c.id),
      ...activeAudioClips.map((c) => c.id),
    ]);

    for (const [id, el] of mediaElsRef.current.entries()) {
      if (!activeIds.has(id)) {
        if (!el.paused) el.pause();
        continue;
      }
      const clip = clips.find((c) => c.id === id);
      if (!clip) continue;
      const tr = trackMap.get(clip.trackId);
      const speed = clip.effects.speed || 1;
      const localElapsed = playhead - clip.startTime;
      const desiredTime = Math.max(0, clip.sourceStart + localElapsed * speed);

      // Compute fade multiplier
      let fadeMul = 1;
      if (clip.effects.fadeIn > 0 && localElapsed < clip.effects.fadeIn) {
        fadeMul *= Math.max(0, localElapsed / clip.effects.fadeIn);
      }
      const remaining = clip.duration - localElapsed;
      if (clip.effects.fadeOut > 0 && remaining < clip.effects.fadeOut) {
        fadeMul *= Math.max(0, remaining / clip.effects.fadeOut);
      }

      const mutedBySolo = tr?.type === 'video' && anyAudioSolo;
      const effMuted = Boolean(clip.effects.muted || tr?.muted || mutedBySolo || playbackRate < 0);
      el.muted = effMuted;
      el.volume = Math.min(1, Math.max(0, ((clip.effects.volume ?? 100) / 100) * fadeMul));

      const rate = Math.max(0.25, Math.min(4, Math.abs(playbackRate) * speed));
      if (Math.abs(el.playbackRate - rate) > 0.01) {
        try {
          el.playbackRate = rate;
        } catch {}
      }

      // Drift correction
      const drift = Math.abs(el.currentTime - desiredTime);
      if (!isPlaying || playbackRate < 0 || drift > 0.28) {
        try {
          if (Number.isFinite(desiredTime)) el.currentTime = desiredTime;
        } catch {}
      }

      if (isPlaying && playbackRate > 0) {
        if (el.paused) {
          el.play().catch(() => {});
        }
      } else {
        if (!el.paused) el.pause();
      }
    }
  }, [playhead, isPlaying, playbackRate, clips, tracks, anyAudioSolo, activeVisualClips, activeAudioClips]);

  const scaleFactorX = stageSize.w / sequence.width;
  const scaleFactorY = stageSize.h / sequence.height;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="monitor-stage" ref={stageRef}>
        <div
          className="monitor-canvas-frame"
          style={{ width: stageSize.w, height: stageSize.h }}
        >
          {activeVisualClips.map((clip, zIdx) => {
            const ef = clip.effects;
            const tx = ef.posX * scaleFactorX;
            const ty = ef.posY * scaleFactorY;
            const transform = `translate(${tx}px, ${ty}px) scale(${ef.scale / 100}) rotate(${ef.rotation}deg)`;
            const filter = `brightness(${ef.brightness}%) contrast(${ef.contrast}%) saturate(${ef.saturation}%) hue-rotate(${ef.hue}deg)`;
            const opacity = ef.opacity / 100;

            if (clip.type === 'text') {
              const txt = clip.textStyle;
              return (
                <div
                  key={clip.id}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                    zIndex: zIdx + 1,
                    opacity,
                    transform,
                  }}
                >
                  <div
                    style={{
                      fontSize: Math.max(10, (txt?.fontSize || 64) * scaleFactorY),
                      color: txt?.color || '#ffffff',
                      fontWeight: txt?.fontWeight || 'bold',
                      background: txt?.bgEnabled
                        ? `${txt.bgColor || '#000000'}a6`
                        : 'transparent',
                      padding: txt?.bgEnabled ? `${6 * scaleFactorY}px ${16 * scaleFactorX}px` : 0,
                      borderRadius: 4,
                      textShadow: '0 2px 6px rgba(0,0,0,0.85)',
                      whiteSpace: 'pre-wrap',
                      textAlign: 'center',
                      lineHeight: 1.25,
                    }}
                  >
                    {txt?.content || 'Title'}
                  </div>
                </div>
              );
            }

            const asset = assets[clip.assetId];
            if (!asset) return null;

            if (clip.type === 'image') {
              return (
                <img
                  key={clip.id}
                  src={asset.streamUrl}
                  alt={clip.name}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    zIndex: zIdx + 1,
                    opacity,
                    transform,
                    filter,
                  }}
                />
              );
            }

            return (
              <video
                key={clip.id}
                ref={(el) => {
                  if (el) mediaElsRef.current.set(clip.id, el);
                  else mediaElsRef.current.delete(clip.id);
                }}
                src={asset.streamUrl}
                playsInline
                preload="auto"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  zIndex: zIdx + 1,
                  opacity,
                  transform,
                  filter,
                }}
              />
            );
          })}

          {/* Hidden audio elements for active A1/A2 clips */}
          {activeAudioClips.map((clip) => {
            const asset = assets[clip.assetId];
            if (!asset) return null;
            return (
              <audio
                key={clip.id}
                ref={(el) => {
                  if (el) mediaElsRef.current.set(clip.id, el);
                  else mediaElsRef.current.delete(clip.id);
                }}
                src={asset.streamUrl}
                preload="auto"
              />
            );
          })}

          {/* Safe Margins Overlay */}
          {showSafeMargins && (
            <>
              <div
                style={{
                  position: 'absolute',
                  inset: '5%',
                  border: '1px dashed rgba(255,255,255,0.4)',
                  pointerEvents: 'none',
                  zIndex: 50,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: '10%',
                  border: '1px dashed rgba(45,140,235,0.55)',
                  pointerEvents: 'none',
                  zIndex: 50,
                }}
              />
            </>
          )}

          {activeVisualClips.length === 0 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#3a3a3a',
                fontSize: 12,
                pointerEvents: 'none',
              }}
            >
              Program Monitor ({sequence.width}×{sequence.height})
            </div>
          )}
        </div>

        {/* Shuttle speed badge */}
        {isPlaying && playbackRate !== 1 && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              right: 14,
              background: 'rgba(45,140,235,0.9)',
              color: '#fff',
              padding: '2px 8px',
              borderRadius: 4,
              fontSize: 11,
              fontWeight: 700,
              fontFamily: 'monospace',
            }}
          >
            {playbackRate > 0 ? `${playbackRate}x ▶` : `◀ ${Math.abs(playbackRate)}x`}
          </div>
        )}
      </div>

      {/* Transport Bar */}
      <div className="monitor-transport">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="timecode-display">{formatTimecode(playhead, sequence.fps)}</span>
          {(inPoint !== null || outPoint !== null) && (
            <span style={{ fontSize: 10.5, color: '#9cc8ff' }}>
              I/O: {formatTimecode(inPoint ?? 0, sequence.fps)} –{' '}
              {formatTimecode(outPoint ?? timelineDuration, sequence.fps)}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button className="btn-icon" onClick={onSetIn} title="Mark In (I)">
            <span style={{ fontWeight: 700, fontSize: 12 }}>[</span>
          </button>
          <button className="btn-icon" onClick={onSetOut} title="Mark Out (O)">
            <span style={{ fontWeight: 700, fontSize: 12 }}>]</span>
          </button>
          <button className="btn-icon" onClick={onAddMarker} title="Add Marker (M)">
            <Bookmark size={14} />
          </button>
          <div style={{ width: 8 }} />
          <button className="btn-icon" onClick={() => onSeek(inPoint ?? 0)} title="Go to Start / In">
            <SkipBack size={15} />
          </button>
          <button className="btn-icon" onClick={() => onStepFrame(-1)} title="Step Back 1 Frame (←)">
            <ChevronLeft size={16} />
          </button>
          <button
            className={`btn-icon ${isPlaying ? 'active' : ''}`}
            onClick={onTogglePlay}
            title="Play / Pause (Space / J-K-L)"
            style={{ width: 34, height: 30 }}
          >
            {isPlaying ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button className="btn-icon" onClick={() => onStepFrame(1)} title="Step Forward 1 Frame (→)">
            <ChevronRight size={16} />
          </button>
          <button
            className="btn-icon"
            onClick={() => onSeek(outPoint ?? timelineDuration)}
            title="Go to End / Out"
          >
            <SkipForward size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className={`btn-icon ${showSafeMargins ? 'active' : ''}`}
            onClick={() => setShowSafeMargins((v) => !v)}
            title="Toggle Safe Margins"
          >
            <Grid size={14} />
          </button>
          <span className="timecode-duration">{formatTimecode(timelineDuration, sequence.fps)}</span>
        </div>
      </div>
    </div>
  );
};
