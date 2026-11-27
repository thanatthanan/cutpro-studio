import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  MousePointer2,
  Scissors,
  Type,
  Magnet,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  Trash2,
} from 'lucide-react';
import { EditorTool, Marker, MediaAsset, TimelineClip, Track } from '../types/editor';
import { formatShortTime, snapTime } from '../utils/timecode';

const MIN_ZOOM = 2;
const MAX_ZOOM = 400;

function formatRulerTime(seconds: number): string {
  const whole = Math.floor(seconds);
  const frac = seconds - whole;
  if (frac < 0.001) return formatShortTime(whole);
  const base = formatShortTime(whole);
  const dec = frac.toFixed(2).replace(/^0/, '').replace(/0$/, '');
  return `${base}${dec}`;
}

interface TimelineProps {
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
  playhead: number;
  timelineDuration: number;
  selectedClipIds: string[];
  tool: EditorTool;
  snapEnabled: boolean;
  zoom: number;
  fps: number;
  onSetTool: (tool: EditorTool) => void;
  onToggleSnap: () => void;
  onSetZoom: (z: number) => void;
  onSeek: (t: number) => void;
  onSelectClips: (ids: string[]) => void;
  onToggleTrackProp: (trackId: string, prop: 'muted' | 'solo' | 'locked') => void;
  onCutAtTime: (time: number, clipId?: string) => void;
  onAddAssetToTimeline: (asset: MediaAsset, trackId?: string, startTime?: number) => void;
  onAddText: (atTime?: number) => void;
  onDeleteSelected: (ripple: boolean) => void;
  onUpdateClip: (clipId: string, updater: (c: TimelineClip) => TimelineClip, saveHistory?: boolean) => void;
  onCaptureHistory: () => void;
}

export const Timeline: React.FC<TimelineProps> = ({
  tracks,
  clips,
  assets,
  markers,
  inPoint,
  outPoint,
  playhead,
  timelineDuration,
  selectedClipIds,
  tool,
  snapEnabled,
  zoom,
  onSetTool,
  onToggleSnap,
  onSetZoom,
  onSeek,
  onSelectClips,
  onToggleTrackProp,
  onCutAtTime,
  onAddAssetToTimeline,
  onAddText,
  onDeleteSelected,
  onUpdateClip,
  onCaptureHistory,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const onSetZoomRef = useRef(onSetZoom);
  onSetZoomRef.current = onSetZoom;
  const pendingScrollRef = useRef<{ anchorTime: number; offsetX: number } | null>(null);

  // Keep the time point under the mouse cursor anchored immediately after zoom updates
  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || !scrollRef.current) return;
    pendingScrollRef.current = null;
    scrollRef.current.scrollLeft = Math.max(0, pending.anchorTime * zoom - pending.offsetX);
  }, [zoom]);

  // Modifier + Mouse Wheel (Option/Alt, Cmd, Ctrl, or trackpad pinch) to zoom timeline around cursor
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.altKey && !e.metaKey && !e.ctrlKey) return;

      e.preventDefault();
      e.stopPropagation();

      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;

      const normalized =
        e.deltaMode === 1 ? rawDelta * 24 : e.deltaMode === 2 ? rawDelta * 240 : rawDelta;
      const clamped = Math.max(-160, Math.min(160, normalized));

      const currentZoom = zoomRef.current;
      // Trackpad pinch sets ctrlKey with smaller delta values; use slightly higher sensitivity
      const sensitivity = e.ctrlKey && !e.altKey && !e.metaKey ? 0.008 : 0.003;
      const factor = Math.exp(-clamped * sensitivity);
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, currentZoom * factor));

      if (Math.abs(nextZoom - currentZoom) < 0.001) return;

      const rect = el.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const anchorTime = (el.scrollLeft + offsetX) / currentZoom;

      pendingScrollRef.current = { anchorTime, offsetX };
      onSetZoomRef.current(nextZoom);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const totalSec = Math.max(timelineDuration + 20, 60);
  const canvasWidth = Math.ceil(totalSec * zoom);

  // Compute ruler tick spacing based on zoom (from overview 2px/s to detail 400px/s)
  const tickStep =
    zoom >= 220
      ? 0.25
      : zoom >= 120
      ? 0.5
      : zoom >= 60
      ? 1
      : zoom >= 30
      ? 2
      : zoom >= 12
      ? 5
      : zoom >= 6
      ? 10
      : zoom >= 3
      ? 20
      : 30;
  const ticks: number[] = [];
  for (let i = 0; i * tickStep <= totalSec; i++) {
    ticks.push(Number((i * tickStep).toFixed(3)));
  }

  const getSnapPoints = (excludeClipId?: string): number[] => {
    const pts = [0, playhead];
    if (inPoint !== null) pts.push(inPoint);
    if (outPoint !== null) pts.push(outPoint);
    for (const m of markers) pts.push(m.time);
    for (const c of clips) {
      if (c.id === excludeClipId) continue;
      pts.push(c.startTime, c.startTime + c.duration);
    }
    return pts;
  };

  const clientXToTime = (clientX: number): number => {
    if (!scrollRef.current) return 0;
    const rect = scrollRef.current.getBoundingClientRect();
    const x = clientX - rect.left + scrollRef.current.scrollLeft;
    return Math.max(0, x / zoom);
  };

  const startScrubRuler = (e: React.MouseEvent) => {
    e.preventDefault();
    const move = (ev: MouseEvent) => onSeek(clientXToTime(ev.clientX));
    move(e.nativeEvent);
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const startDragClip = (e: React.MouseEvent, clip: TimelineClip) => {
    e.stopPropagation();
    const tr = tracks.find((t) => t.id === clip.trackId);
    if (tr?.locked) return;

    if (tool === 'razor') {
      const clickTime = clientXToTime(e.clientX);
      onCutAtTime(clickTime, clip.id);
      return;
    }

    if (e.shiftKey) {
      onSelectClips(
        selectedClipIds.includes(clip.id)
          ? selectedClipIds.filter((id) => id !== clip.id)
          : [...selectedClipIds, clip.id]
      );
    } else {
      onSelectClips([clip.id]);
    }

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const origStart = clip.startTime;
    const origTrackId = clip.trackId;
    const sameTypeTracks = tracks.filter((t) =>
      clip.type === 'audio' ? t.type === 'audio' : t.type === 'video'
    );
    const origTrackIdx = sameTypeTracks.findIndex((t) => t.id === origTrackId);
    const snapPts = getSnapPoints(clip.id);
    const thresholdSec = 10 / zoom;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startMouseX;
      const dy = ev.clientY - startMouseY;
      if (!moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
        moved = true;
        onCaptureHistory();
      }
      if (!moved) return;

      const rawStart = Math.max(0, origStart + dx / zoom);
      const snapStart = snapTime(rawStart, snapPts, thresholdSec, snapEnabled);
      const snapEnd = snapTime(rawStart + clip.duration, snapPts, thresholdSec, snapEnabled);

      let finalStart = rawStart;
      let guide: number | null = null;
      if (snapStart.snappedTo !== null) {
        finalStart = snapStart.time;
        guide = snapStart.snappedTo;
      } else if (snapEnd.snappedTo !== null) {
        finalStart = Math.max(0, snapEnd.time - clip.duration);
        guide = snapEnd.snappedTo;
      }
      setSnapGuideTime(guide);

      // Vertical track switching
      const rowShift = Math.round(dy / 52);
      const nextIdx = Math.max(0, Math.min(sameTypeTracks.length - 1, origTrackIdx + rowShift));
      const candidateTrack = sameTypeTracks[nextIdx];
      const nextTrackId = candidateTrack && !candidateTrack.locked ? candidateTrack.id : origTrackId;

      onUpdateClip(clip.id, (c) => ({ ...c, startTime: finalStart, trackId: nextTrackId }));
    };

    const onUp = () => {
      setSnapGuideTime(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startTrim = (e: React.MouseEvent, clip: TimelineClip, edge: 'left' | 'right') => {
    e.stopPropagation();
    const tr = tracks.find((t) => t.id === clip.trackId);
    if (tr?.locked) return;

    onCaptureHistory();
    const startMouseX = e.clientX;
    const origStart = clip.startTime;
    const origDur = clip.duration;
    const origSourceStart = clip.sourceStart;
    const speed = clip.effects.speed || 1;
    const snapPts = getSnapPoints(clip.id);
    const thresholdSec = 10 / zoom;

    const onMove = (ev: MouseEvent) => {
      const dt = (ev.clientX - startMouseX) / zoom;

      if (edge === 'left') {
        const rawNewStart = Math.max(0, origStart + dt);
        const snapped = snapTime(rawNewStart, snapPts, thresholdSec, snapEnabled);
        setSnapGuideTime(snapped.snappedTo);
        let delta = snapped.time - origStart;
        // Clamp so sourceStart >= 0 (except image/text) and duration >= 0.1
        if (clip.type === 'video' || clip.type === 'audio') {
          const minDelta = -origSourceStart / speed;
          if (delta < minDelta) delta = minDelta;
        }
        const maxDelta = origDur - 0.1;
        if (delta > maxDelta) delta = maxDelta;

        onUpdateClip(clip.id, (c) => ({
          ...c,
          startTime: origStart + delta,
          duration: origDur - delta,
          sourceStart:
            clip.type === 'video' || clip.type === 'audio'
              ? origSourceStart + delta * speed
              : origSourceStart,
        }));
      } else {
        const rawNewEnd = Math.max(origStart + 0.1, origStart + origDur + dt);
        const snapped = snapTime(rawNewEnd, snapPts, thresholdSec, snapEnabled);
        setSnapGuideTime(snapped.snappedTo);
        let newDur = snapped.time - origStart;
        if (clip.type === 'video' || clip.type === 'audio') {
          const maxDur = (clip.sourceDuration - origSourceStart) / speed;
          if (newDur > maxDur) newDur = maxDur;
        }
        newDur = Math.max(0.1, newDur);
        onUpdateClip(clip.id, (c) => ({ ...c, duration: newDur }));
      }
    };

    const onUp = () => {
      setSnapGuideTime(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleLaneDrop = (e: React.DragEvent, track: Track) => {
    e.preventDefault();
    if (track.locked) return;
    const assetId = e.dataTransfer.getData('application/x-cutpro-asset');
    if (!assetId || !assets[assetId]) return;
    const asset = assets[assetId];
    const targetTrackId =
      asset.mediaType === 'audio' && track.type !== 'audio'
        ? 'a1'
        : asset.mediaType !== 'audio' && track.type === 'audio'
        ? 'v1'
        : track.id;
    const dropTime = clientXToTime(e.clientX);
    const snapped = snapTime(dropTime, getSnapPoints(), 10 / zoom, snapEnabled);
    onAddAssetToTimeline(asset, targetTrackId, snapped.time);
  };

  const zoomToFit = () => {
    if (!scrollRef.current) return;
    const avail = scrollRef.current.clientWidth - 40;
    const fitZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, avail / Math.max(5, timelineDuration)));
    pendingScrollRef.current = { anchorTime: 0, offsetX: 0 };
    onSetZoom(fitZoom);
  };

  const firstAudioIndex = tracks.findIndex((t) => t.type === 'audio');

  return (
    <section className="workspace-lower">
      {/* Timeline Top Toolbar */}
      <div className="timeline-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 11.5 }}>Timeline</span>
          <button
            className={`btn-icon ${snapEnabled ? 'active' : ''}`}
            onClick={onToggleSnap}
            title="Snap in Timeline (S)"
          >
            <Magnet size={14} />
          </button>
          <button
            className="btn-icon"
            onClick={() => onCutAtTime(playhead)}
            title="Add Edit / ตัดที่หัวอ่าน (⌘K)"
          >
            <Scissors size={14} />
          </button>
          <button
            className="btn-icon"
            onClick={() => onDeleteSelected(false)}
            disabled={selectedClipIds.length === 0}
            title="ลบคลิปที่เลือก (Delete / ⇧+Delete = Ripple Delete)"
          >
            <Trash2 size={14} />
          </button>
          <span style={{ fontSize: 10.5, color: 'var(--text-muted)', marginLeft: 4 }}>
            คีย์ลัด: <span className="kbd">V</span> Select · <span className="kbd">C</span> Razor ·{' '}
            <span className="kbd">Q</span>/<span className="kbd">W</span> Ripple Trim ·{' '}
            <span className="kbd">⌘K</span> Cut · <span className="kbd">⌥/⌘+Scroll</span> Zoom
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="btn-icon"
            onClick={() => onSetZoom(Math.max(MIN_ZOOM, zoom / 1.3))}
            title="Zoom Out (- หรือ ⌥/⌘ + Scroll ลง)"
          >
            <ZoomOut size={14} />
          </button>
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            value={zoom}
            onChange={(e) => onSetZoom(Number(e.target.value))}
            style={{ width: 90, accentColor: 'var(--accent)' }}
            title={`ซูม Timeline (${Math.round(zoom)} px/s) — กด ⌥ หรือ ⌘ ค้างแล้วเลื่อนสกอลล์เมาส์เพื่อซูม`}
          />
          <button
            className="btn-icon"
            onClick={() => onSetZoom(Math.min(MAX_ZOOM, zoom * 1.3))}
            title="Zoom In (+ หรือ ⌥/⌘ + Scroll ขึ้น)"
          >
            <ZoomIn size={14} />
          </button>
          <button className="btn-icon" onClick={zoomToFit} title="Zoom to Fit (\)">
            <Maximize2 size={13} />
          </button>
        </div>
      </div>

      {/* Main Timeline Body */}
      <div className="timeline-main">
        {/* Left Tool Strip (Premiere Style) */}
        <div className="tool-strip">
          <button
            className={`btn-icon ${tool === 'select' ? 'active' : ''}`}
            onClick={() => onSetTool('select')}
            title="Selection Tool (V)"
          >
            <MousePointer2 size={15} />
          </button>
          <button
            className={`btn-icon ${tool === 'razor' ? 'active' : ''}`}
            onClick={() => onSetTool('razor')}
            title="Razor Tool (C)"
          >
            <Scissors size={15} />
          </button>
          <button
            className={`btn-icon ${tool === 'text' ? 'active' : ''}`}
            onClick={() => {
              onSetTool('select');
              onAddText(playhead);
            }}
            title="Type / Add Text Title (T)"
          >
            <Type size={15} />
          </button>
        </div>

        {/* Track Headers */}
        <div className="track-headers-col">
          <div className="ruler-corner">TRACKS</div>
          <div style={{ flex: 1, overflow: 'hidden' }}>
            {tracks.map((tr, idx) => (
              <div
                key={tr.id}
                className={`track-header-row ${idx === firstAudioIndex ? 'audio-first' : ''}`}
              >
                <span className={`track-name-badge ${tr.type}`}>{tr.name}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    className={`track-ctrl-btn ${tr.locked ? 'on-lock' : ''}`}
                    onClick={() => onToggleTrackProp(tr.id, 'locked')}
                    title="ล็อกแทร็ก"
                  >
                    {tr.locked ? <Lock size={11} /> : <Unlock size={11} />}
                  </button>
                  <button
                    className={`track-ctrl-btn ${tr.muted ? 'on-mute' : ''}`}
                    onClick={() => onToggleTrackProp(tr.id, 'muted')}
                    title={tr.type === 'video' ? 'ซ่อนแทร็กวิดีโอ' : 'ปิดเสียง (Mute)'}
                  >
                    {tr.type === 'video' ? (
                      tr.muted ? <EyeOff size={12} /> : <Eye size={12} />
                    ) : tr.muted ? (
                      <VolumeX size={12} />
                    ) : (
                      <Volume2 size={12} />
                    )}
                  </button>
                  {tr.type === 'audio' && (
                    <button
                      className={`track-ctrl-btn ${tr.solo ? 'on-solo' : ''}`}
                      onClick={() => onToggleTrackProp(tr.id, 'solo')}
                      title="Solo แทร็กเสียง"
                    >
                      S
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Ruler + Lanes */}
        <div
          className="timeline-scroll"
          ref={scrollRef}
          onClick={() => onSelectClips([])}
        >
          <div style={{ width: canvasWidth, minHeight: '100%', position: 'relative' }}>
            {/* Timecode Ruler */}
            <div className="timeline-ruler" onMouseDown={startScrubRuler}>
              {/* In/Out highlight bar */}
              {(inPoint !== null || outPoint !== null) && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: (inPoint ?? 0) * zoom,
                    width: Math.max(2, ((outPoint ?? timelineDuration) - (inPoint ?? 0)) * zoom),
                    background: 'rgba(45, 140, 235, 0.28)',
                    borderLeft: '2px solid var(--accent)',
                    borderRight: '2px solid var(--accent)',
                    pointerEvents: 'none',
                  }}
                />
              )}

              {ticks.map((t) => (
                <div
                  key={t}
                  style={{
                    position: 'absolute',
                    left: t * zoom,
                    top: 0,
                    bottom: 0,
                    borderLeft: '1px solid #353535',
                    paddingLeft: 4,
                    paddingTop: 3,
                    fontSize: 10,
                    color: '#888',
                    fontFamily: 'SF Mono, ui-monospace, monospace',
                    pointerEvents: 'none',
                  }}
                >
                  {formatRulerTime(t)}
                </div>
              ))}

              {/* Markers */}
              {markers.map((m) => (
                <div
                  key={m.id}
                  title={`Marker ${m.label} (${formatShortTime(m.time)})`}
                  style={{
                    position: 'absolute',
                    left: m.time * zoom - 4,
                    bottom: 0,
                    width: 9,
                    height: 10,
                    background: m.color,
                    clipPath: 'polygon(0 0, 100% 0, 100% 60%, 50% 100%, 0 60%)',
                    zIndex: 22,
                  }}
                />
              ))}
            </div>

            {/* Track Lanes */}
            {tracks.map((tr, idx) => {
              const trackClips = clips.filter((c) => c.trackId === tr.id);
              return (
                <div
                  key={tr.id}
                  className={`timeline-track-lane ${idx === firstAudioIndex ? 'audio-first' : ''} ${
                    tr.locked ? 'locked' : ''
                  }`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleLaneDrop(e, tr)}
                >
                  {trackClips.map((clip) => {
                    const isSelected = selectedClipIds.includes(clip.id);
                    const widthPx = Math.max(3, clip.duration * zoom);
                    return (
                      <div
                        key={clip.id}
                        className={`clip-block type-${clip.type} ${isSelected ? 'selected' : ''} ${
                          !clip.enabled ? 'disabled' : ''
                        } ${tool === 'razor' ? 'razor-mode' : ''}`}
                        style={{
                          left: clip.startTime * zoom,
                          width: widthPx,
                        }}
                        onMouseDown={(e) => startDragClip(e, clip)}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {tool === 'select' && (
                          <>
                            <div
                              className="clip-trim-handle left"
                              onMouseDown={(e) => startTrim(e, clip, 'left')}
                            />
                            <div
                              className="clip-trim-handle right"
                              onMouseDown={(e) => startTrim(e, clip, 'right')}
                            />
                          </>
                        )}
                        <span className="clip-label">
                          {clip.name}
                          {clip.effects.speed !== 1 ? ` (${clip.effects.speed}x)` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Magnetic Snap Guide */}
            {snapGuideTime !== null && (
              <div className="snap-guide-line" style={{ left: snapGuideTime * zoom }} />
            )}

            {/* Playhead */}
            <div className="playhead-line" style={{ left: playhead * zoom }}>
              <div className="playhead-head" onMouseDown={startScrubRuler} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
