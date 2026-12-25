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
  ArrowRightToLine,
  Copy,
  ClipboardPaste,
  Subtitles,
  X,
  Gauge,
  ChevronUp,
  ChevronDown,
  Link2,
  Diamond,
  Moon,
  Sun,
  ArrowLeftToLine,
  Space,
} from 'lucide-react';
import { EditorTool, Marker, MediaAsset, TimelineClip, TimelineGap, Track, TrackType } from '../types/editor';
import { formatShortTime, snapTime } from '../utils/timecode';
import { computeTrackGaps, isSameGap } from '../utils/timelineGaps';
import { fileTime, slipBy, slipRoom } from '../utils/slip';
import {
  evaluateKeyframeTrack,
  hasKeyframeNear,
  removeKeyframeNear,
  upsertKeyframe,
} from '../utils/clipEvaluation';
import { WaveformOverlay } from './WaveformOverlay';

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 400;
const ZOOM_SLIDER_MAX = 1000;

function zoomToSlider(z: number): number {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  return Math.round(
    (Math.log(clamped / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM)) * ZOOM_SLIDER_MAX
  );
}

function sliderToZoom(v: number): number {
  const ratio = Math.max(0, Math.min(1, v / ZOOM_SLIDER_MAX));
  return MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, ratio);
}

function formatRulerTime(seconds: number): string {
  const whole = Math.floor(seconds);
  const frac = seconds - whole;
  let base: string;
  if (whole >= 3600) {
    const h = Math.floor(whole / 3600);
    const m = Math.floor((whole % 3600) / 60);
    const s = whole % 60;
    base = `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  } else {
    base = formatShortTime(whole);
  }
  if (frac < 0.001) return base;
  const dec = frac.toFixed(2).replace(/^0/, '').replace(/0$/, '');
  return `${base}${dec}`;
}

interface TimelineProps {
  onFindShot?: (clipId: string) => void;
  onCopyTransform?: (clipId: string) => void;
  onPasteTransform?: (clipIds: string[]) => void;
  copiedTransformLabel?: string | null;
  onAiColorMatch?: (mode: 'reference' | 'target', clipIds: string[]) => void;
  onAiCrop?: (clipIds: string[]) => void;
  onAiSubtitles?: (clipId: string) => void;
  onSetTrackHeight?: (trackId: string, height: number) => void;
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
  playhead: number;
  timelineDuration: number;
  selectedClipIds: string[];
  selectedGap: TimelineGap | null;
  tool: EditorTool;
  snapEnabled: boolean;
  zoom: number;
  fps: number;
  timelineHeight: number;
  onSetTool: (tool: EditorTool) => void;
  onToggleSnap: () => void;
  onSetZoom: (z: number) => void;
  onSeek: (t: number) => void;
  onSelectClips: (ids: string[]) => void;
  onSelectGap: (gap: TimelineGap | null) => void;
  onToggleTrackProp: (trackId: string, prop: 'muted' | 'solo' | 'locked') => void;
  onCutAtTime: (time: number, clipId?: string) => void;
  onAddAssetToTimeline: (asset: MediaAsset, trackId?: string, startTime?: number) => void;
  onAddAssetsToTimeline?: (assets: MediaAsset[], trackId?: string, startTime?: number) => void;
  onDropSourceRange?: (
    payload: { assetId: string; srcIn: number; srcOut: number; videoTrackId?: string; audioTrackId?: string },
    trackId: string,
    startTime: number,
    mode: 'insert' | 'overwrite'
  ) => void;
  onAddText: (atTime?: number) => void;
  onDeleteSelected: (ripple: boolean) => void;
  rippleDeleteMode: boolean;
  onSetRippleDeleteMode: (v: boolean) => void;
  onDeleteGap: (gap?: TimelineGap) => void;
  onUpdateClip: (clipId: string, updater: (c: TimelineClip) => TimelineClip, saveHistory?: boolean) => void;
  onUpdateClipsBatch: (updater: (c: TimelineClip) => TimelineClip, saveHistory?: boolean) => void;
  onSetClipSpeed: (clipId: string, speed: number, ripple?: boolean) => void;
  onCloneClipsForDrag: (ids: string[]) => TimelineClip[];
  onSelectTrackForward: (trackId: string, fromTime: number, singleTrackOnly: boolean) => string[];
  onCopyClips: () => void;
  onPasteClips: () => void;
  onDuplicateClips: () => void;
  onCopyAttributes: (clipId?: string) => void;
  onPasteAttributes: () => void;
  onPasteColor?: () => void;
  hasCopiedAttributes: boolean;
  onAddTrack: (type: TrackType) => void;
  onRemoveTrack: (trackId: string) => void;
  onSwapTracks: (fromTrackId: string, toTrackId: string) => void;
  onUnlinkClips: (clipIds?: string[]) => void;
  onLinkClips: (clipIds?: string[]) => void;
  onDeleteLinkedAudio: (clipIds?: string[]) => void;
  onOpenSubtitles: () => void;
  onCaptureHistory: () => void;
  /** เริ่มเลื่อนช่วงภาพ คืนคลิปที่ต้องเลื่อนไปด้วยกัน · alone = เฉพาะคลิปที่จับ · null = เลื่อนไม่ได้ */
  onSlipStart: (clip: TimelineClip, alone: boolean) => TimelineClip[] | null;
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
  selectedGap,
  tool,
  snapEnabled,
  zoom,
  fps,
  timelineHeight,
  onSetTool,
  onToggleSnap,
  onSetZoom,
  onSeek,
  onSelectClips,
  onSelectGap,
  onToggleTrackProp,
  onCutAtTime,
  onAddAssetToTimeline,
  onAddAssetsToTimeline,
  onDropSourceRange,
  onAddText,
  onDeleteSelected,
  rippleDeleteMode,
  onSetRippleDeleteMode,
  onDeleteGap,
  onUpdateClip,
  onUpdateClipsBatch,
  onSetClipSpeed,
  onCloneClipsForDrag,
  onSelectTrackForward,
  onCopyClips,
  onPasteClips,
  onDuplicateClips,
  onCopyAttributes,
  onPasteAttributes,
  onPasteColor,
  hasCopiedAttributes,
  onAddTrack,
  onRemoveTrack,
  onSwapTracks,
  onUnlinkClips,
  onLinkClips,
  onDeleteLinkedAudio,
  onOpenSubtitles,
  onSetTrackHeight,
  onAiColorMatch,
  onAiCrop,
  onFindShot,
  onCopyTransform,
  onPasteTransform,
  copiedTransformLabel,
  onAiSubtitles,
  onCaptureHistory,
  onSlipStart,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackHeadersColRef = useRef<HTMLDivElement>(null);
  const trackHeadersBodyRef = useRef<HTMLDivElement>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [dragTrackId, setDragTrackId] = useState<string | null>(null);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);
  const [rubberReadout, setRubberReadout] = useState<{ x: number; y: number; label: string } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(
    null
  );
  const didMarqueeRef = useRef(false);
  const [gapMenu, setGapMenu] = useState<{
    x: number;
    y: number;
    gap: TimelineGap;
    trackName: string;
  } | null>(null);
  const [clipMenu, setClipMenu] = useState<{
    x: number;
    y: number;
    clipId: string;
  } | null>(null);
  const [speedRipple, setSpeedRipple] = useState(true);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const onSetZoomRef = useRef(onSetZoom);
  onSetZoomRef.current = onSetZoom;
  const pendingScrollRef = useRef<{ anchorTime: number; offsetX: number } | null>(null);

  useEffect(() => {
    if (!gapMenu && !clipMenu) return;
    const closeMenu = () => {
      setGapMenu(null);
      setClipMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    window.addEventListener('mousedown', closeMenu);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', closeMenu);
    return () => {
      window.removeEventListener('mousedown', closeMenu);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', closeMenu);
    };
  }, [gapMenu, clipMenu]);

  // ซูมโดยยึด "เส้นหัวอ่าน" (playhead) เป็นจุดกึ่งกลาง — ทุกวิธีซูม (Scroll, ปุ่ม +/-, แถบซูม, คีย์ลัด)
  //   ถ้าหัวอ่านอยู่ในจอ: คงตำแหน่งบนจอไว้ที่เดิม · ถ้าอยู่นอกจอ: ดึงมาไว้กลางจอ
  const playheadRef = useRef(playhead);
  playheadRef.current = playhead;
  const prevZoomRef = useRef(zoom);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prevZoom = prevZoomRef.current;
    prevZoomRef.current = zoom;
    if (!el) return;
    const pending = pendingScrollRef.current;
    if (pending) {
      pendingScrollRef.current = null;
      el.scrollLeft = Math.max(0, pending.anchorTime * zoom - pending.offsetX);
      return;
    }
    if (Math.abs(prevZoom - zoom) < 1e-9) return;
    const ph = playheadRef.current;
    const phX = ph * prevZoom - el.scrollLeft;
    const offsetX = phX >= 0 && phX <= el.clientWidth ? phX : el.clientWidth / 2;
    el.scrollLeft = Math.max(0, ph * zoom - offsetX);
  }, [zoom]);

  // Mouse Wheel / Trackpad inside Timeline:
  // - Option/Alt, Cmd, Ctrl, or trackpad pinch -> Zoom timeline around the playhead
  // - Plain mouse wheel (up/down or left/right) / trackpad swipe -> Scroll timeline left/right
  // Ctrl (ปุ่มจริง ไม่ใช่ pinch บน trackpad) + Scroll บนแทร็ก → ปรับความสูงแทร็กนั้น
  const ctrlHeldRef = useRef(false);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const onSetTrackHeightRef = useRef(onSetTrackHeight);
  onSetTrackHeightRef.current = onSetTrackHeight;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Control') ctrlHeldRef.current = true;
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Control') ctrlHeldRef.current = false;
    };
    const blur = () => {
      ctrlHeldRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);
  // ปุ่มเดียวกับซูมไทม์ไลน์ (⌘/ปุ่ม Windows, ⌥ หรือ Ctrl) + Scroll:
  //   เมาส์อยู่บน "หัวแทร็ก" (ชื่อ V1/A1 ด้านซ้าย) → ปรับความสูงแทร็กนั้น
  //   เมาส์อยู่บนพื้นที่คลิป → ซูมไทม์ไลน์แนวนอนเหมือนเดิม
  const resizeTrackFromWheel = (e: WheelEvent): boolean => {
    const modifier = e.metaKey || e.altKey || ctrlHeldRef.current;
    if (!modifier || !onSetTrackHeightRef.current) return false;
    const rows = Array.from(document.querySelectorAll<HTMLElement>('.track-header-row[data-track-id]'));
    const row = rows.find((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY >= r.top && e.clientY < r.bottom && e.clientX >= r.left && e.clientX < r.right;
    });
    const tr = row ? tracksRef.current.find((t) => t.id === row.dataset.trackId) : undefined;
    if (!tr) return false;
    e.preventDefault();
    e.stopPropagation();
    const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (raw === 0) return true;
    const step = Math.max(4, Math.min(24, Math.abs(raw) * 0.25));
    const cur = tr.height ?? 52;
    const next = Math.round(Math.max(36, Math.min(260, cur + (raw < 0 ? step : -step))));
    if (next !== cur) onSetTrackHeightRef.current(tr.id, next);
    return true;
  };
  const resizeTrackFromWheelRef = useRef(resizeTrackFromWheel);
  resizeTrackFromWheelRef.current = resizeTrackFromWheel;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const normalizeDelta = (delta: number, mode: number) =>
      mode === 1 ? delta * 32 : mode === 2 ? delta * el.clientWidth * 0.8 : delta;

    const handleWheel = (e: WheelEvent) => {
      if (resizeTrackFromWheelRef.current(e)) return;
      if (e.altKey || e.metaKey || e.ctrlKey) {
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

        if (Math.abs(nextZoom - currentZoom) < 1e-6) return;

        // จุดยึดการซูม = เส้นหัวอ่าน (จัดการใน useLayoutEffect ด้านบน)
        onSetZoomRef.current(nextZoom);
        return;
      }

      const dx = normalizeDelta(e.deltaX, e.deltaMode);
      const dy = normalizeDelta(e.deltaY, e.deltaMode);

      // Shift + Wheel scrolls horizontally; otherwise vertical wheel scrolls layers (scrollTop)
      // and horizontal wheel/trackpad swipe (deltaX) scrolls horizontally (scrollLeft).
      if (e.shiftKey) {
        const horiz = dx !== 0 ? dx : dy;
        if (horiz === 0) return;
        e.preventDefault();
        el.scrollLeft += horiz;
        return;
      }

      const canScrollVert = el.scrollHeight > el.clientHeight;
      if (dy !== 0 && canScrollVert) {
        e.preventDefault();
        el.scrollTop += dy;
      }
      if (dx !== 0) {
        e.preventDefault();
        el.scrollLeft += dx;
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  // Scrolling over the left track-header column scrolls tracks vertically when tracks overflow
  useEffect(() => {
    const headersEl = trackHeadersColRef.current;
    if (!headersEl) return;

    const handleHeaderWheel = (e: WheelEvent) => {
      if (resizeTrackFromWheelRef.current(e)) return;
      const scroller = scrollRef.current;
      if (!scroller || scroller.scrollHeight <= scroller.clientHeight) return;
      const dy =
        e.deltaMode === 1
          ? e.deltaY * 32
          : e.deltaMode === 2
          ? e.deltaY * scroller.clientHeight * 0.8
          : e.deltaY;
      if (dy === 0) return;
      e.preventDefault();
      scroller.scrollTop += dy;
    };

    headersEl.addEventListener('wheel', handleHeaderWheel, { passive: false });
    return () => headersEl.removeEventListener('wheel', handleHeaderWheel);
  }, []);

  const totalSec = Math.max(timelineDuration + 20, 60);
  const trackHeight = (tr: Track) => tr.height ?? 52;
  const canvasWidth = Math.ceil(totalSec * zoom);

  // Compute ruler tick spacing based on zoom (from multi-hour overview 0.05px/s to detail 400px/s)
  const NICE_STEPS = [
    0.25, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600,
  ];
  const tickStep =
    NICE_STEPS.find((step) => step * zoom >= 64) ?? NICE_STEPS[NICE_STEPS.length - 1];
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

  const startPanOrMarquee = (e: React.MouseEvent) => {
    const el = scrollRef.current;
    if (!el) return;
    if (e.button === 1) {
      // Middle mouse button drag-to-pan
      e.preventDefault();
      setIsPanning(true);
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = el.scrollLeft;
      const startTop = el.scrollTop;

      const onMove = (ev: MouseEvent) => {
        el.scrollLeft = Math.max(0, startLeft - (ev.clientX - startX));
        el.scrollTop = Math.max(0, startTop - (ev.clientY - startY));
      };
      const onUp = () => {
        setIsPanning(false);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Left-drag Marquee Selection box in empty timeline area
    if (e.button === 0 && tool === 'select') {
      const rect = el.getBoundingClientRect();
      const originX = e.clientX - rect.left + el.scrollLeft;
      const originY = e.clientY - rect.top + el.scrollTop;
      if (originY < 28) return; // clicked ruler
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      let draggingBox = false;

      const onMove = (ev: MouseEvent) => {
        if (!draggingBox && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < 6) {
          return;
        }
        draggingBox = true;
        didMarqueeRef.current = true;
        const curX = ev.clientX - rect.left + el.scrollLeft;
        const curY = ev.clientY - rect.top + el.scrollTop;
        setMarquee({ x1: originX, y1: originY, x2: curX, y2: curY });
      };

      const onUp = (ev: MouseEvent) => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (!draggingBox) return;

        const curX = ev.clientX - rect.left + el.scrollLeft;
        const curY = ev.clientY - rect.top + el.scrollTop;
        const minX = Math.min(originX, curX);
        const maxX = Math.max(originX, curX);
        const minY = Math.min(originY, curY);
        const maxY = Math.max(originY, curY);
        setMarquee(null);

        const tStart = minX / zoom;
        const tEnd = maxX / zoom;
        const hitIds: string[] = [];
        let rowAcc = 28;
        tracks.forEach((tr) => {
          const rowTop = rowAcc;
          const rowBottom = rowTop + trackHeight(tr);
          rowAcc = rowBottom;
          if (tr.locked) return;
          if (rowBottom < minY || rowTop > maxY) return;
          for (const c of clips) {
            if (c.trackId !== tr.id) continue;
            if (c.startTime + c.duration >= tStart && c.startTime <= tEnd) {
              hitIds.push(c.id);
            }
          }
        });
        onSelectGap(null);
        onSelectClips(hitIds);
        window.setTimeout(() => {
          didMarqueeRef.current = false;
        }, 0);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    }
  };

  const startScrubRuler = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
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
    if (e.button !== 0) return;
    e.stopPropagation();
    setGapMenu(null);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const tr = tracks.find((t) => t.id === clip.trackId);
    if (tr?.locked) return;

    if (tool === 'razor') {
      const clickTime = clientXToTime(e.clientX);
      onCutAtTime(clickTime, clip.id);
      return;
    }

    if (tool === 'slip') {
      startSlip(e, clip);
      return;
    }

    if (tool === 'track-forward') {
      const forwardIds = onSelectTrackForward(clip.trackId, clip.startTime, e.shiftKey);
      if (forwardIds.length === 0) return;
      // Allow immediate drag of all forward-selected clips
      const startMouseX = e.clientX;
      const startScrollLeft = scrollRef.current?.scrollLeft ?? 0;
      const origins = new Map<string, number>();
      let minOrigStart = Infinity;
      for (const c of clips) {
        if (forwardIds.includes(c.id)) {
          origins.set(c.id, c.startTime);
          if (c.startTime < minOrigStart) minOrigStart = c.startTime;
        }
      }
      let moved = false;
      const onMove = (ev: MouseEvent) => {
        const scrollDelta = (scrollRef.current?.scrollLeft ?? 0) - startScrollLeft;
        const dx = ev.clientX - startMouseX + scrollDelta;
        if (!moved && Math.abs(dx) > 3) {
          moved = true;
          onCaptureHistory();
        }
        if (!moved) return;
        const rawDt = dx / zoom;
        const clampedDt = Math.max(-minOrigStart, rawDt);
        onUpdateClipsBatch((c) => {
          const orig = origins.get(c.id);
          return orig !== undefined ? { ...c, startTime: Math.max(0, orig + clampedDt) } : c;
        });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    let activeIds: string[];
    const linkedGroupIds =
      clip.linkId && !e.altKey
        ? clips.filter((c) => c.linkId === clip.linkId).map((c) => c.id)
        : [clip.id];

    if (e.shiftKey) {
      const allInGroupSelected = linkedGroupIds.every((id) => selectedClipIds.includes(id));
      activeIds = allInGroupSelected
        ? selectedClipIds.filter((id) => !linkedGroupIds.includes(id))
        : Array.from(new Set([...selectedClipIds, ...linkedGroupIds]));
      onSelectClips(activeIds);
    } else if (selectedClipIds.length > 1 && selectedClipIds.includes(clip.id)) {
      activeIds = selectedClipIds;
    } else {
      activeIds = linkedGroupIds;
      onSelectClips(activeIds);
    }

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startScrollLeft = scrollRef.current?.scrollLeft ?? 0;
    const isAltDuplicate = e.altKey;

    // Multi-clip drag or Option+Drag duplicate
    const lockedIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
    let dragIds = activeIds.filter((id) => {
      const c = clips.find((cl) => cl.id === id);
      return c && !lockedIds.has(c.trackId);
    });
    if (dragIds.length === 0) return;

    const origins = new Map<string, { startTime: number; trackId: string }>();
    let minOrigStart = Infinity;
    for (const id of dragIds) {
      const c = clips.find((cl) => cl.id === id);
      if (c) {
        origins.set(id, { startTime: c.startTime, trackId: c.trackId });
        if (c.startTime < minOrigStart) minOrigStart = c.startTime;
      }
    }

    const origStart = clip.startTime;
    const origTrackId = clip.trackId;
    const videoTracks = tracks.filter((t) => t.type === 'video');
    const audioTracks = tracks.filter((t) => t.type === 'audio');
    const sameTypeTracks = clip.type === 'audio' ? audioTracks : videoTracks;
    const origTrackIdx = sameTypeTracks.findIndex((t) => t.id === origTrackId);
    const snapPts = getSnapPoints(dragIds.length === 1 ? clip.id : undefined);
    const thresholdSec = 10 / zoom;
    let moved = false;
    let primaryDragId = clip.id;

    // หาแทร็กใต้เมาส์ (รองรับแทร็กสูงไม่เท่ากัน)
    const pointerRowShift = (clientY: number, dyFallback: number) => {
      const lanes = Array.from(document.querySelectorAll<HTMLElement>('.timeline-track-lane[data-track-id]'));
      const lane = lanes.find((el) => {
        const r = el.getBoundingClientRect();
        return clientY >= r.top && clientY < r.bottom;
      });
      const idx = lane ? sameTypeTracks.findIndex((t) => t.id === lane.dataset.trackId) : -1;
      if (idx >= 0) return idx - origTrackIdx;
      return Math.round(dyFallback / 52);
    };

    const onMove = (ev: MouseEvent) => {
      const scrollDelta = (scrollRef.current?.scrollLeft ?? 0) - startScrollLeft;
      const dx = ev.clientX - startMouseX + scrollDelta;
      const dy = ev.clientY - startMouseY;
      if (!moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
        moved = true;
        if (isAltDuplicate) {
          const clones = onCloneClipsForDrag(dragIds);
          if (clones.length > 0) {
            origins.clear();
            minOrigStart = Infinity;
            dragIds = clones.map((cl) => cl.id);
            for (const cl of clones) {
              origins.set(cl.id, { startTime: cl.startTime, trackId: cl.trackId });
              if (cl.startTime < minOrigStart) minOrigStart = cl.startTime;
            }
            primaryDragId = clones[0].id;
          }
        } else {
          onCaptureHistory();
        }
      }
      if (!moved) return;

      if (dragIds.length === 1) {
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
        const rowShift = pointerRowShift(ev.clientY, dy);
        const nextIdx = Math.max(0, Math.min(sameTypeTracks.length - 1, origTrackIdx + rowShift));
        const candidateTrack = sameTypeTracks[nextIdx];
        const nextTrackId = candidateTrack && !candidateTrack.locked ? candidateTrack.id : origTrackId;

        onUpdateClip(primaryDragId, (c) => ({ ...c, startTime: finalStart, trackId: nextTrackId }));
      } else {
        // Multi-clip synchronized horizontal + mirrored vertical move (V up <-> A down)
        const rawDt = Math.max(-minOrigStart, dx / zoom);
        const snapLead = snapTime(origStart + rawDt, snapPts, thresholdSec, snapEnabled);
        const dt = snapLead.snappedTo !== null ? snapLead.time - origStart : rawDt;
        setSnapGuideTime(snapLead.snappedTo);
        const clampedDt = Math.max(-minOrigStart, dt);
        const rowShift = pointerRowShift(ev.clientY, dy);
        const primaryIsAudio = clip.type === 'audio';

        onUpdateClipsBatch((c) => {
          const orig = origins.get(c.id);
          if (!orig) return c;
          const cIsAudio = c.type === 'audio';
          const list = cIsAudio ? audioTracks : videoTracks;
          const origIdx = list.findIndex((t) => t.id === orig.trackId);
          let nextTrackId = orig.trackId;
          if (origIdx >= 0 && list.length > 0) {
            const shift = cIsAudio === primaryIsAudio ? rowShift : -rowShift;
            const nextIdx = Math.max(0, Math.min(list.length - 1, origIdx + shift));
            const candidate = list[nextIdx];
            if (candidate && !candidate.locked) {
              nextTrackId = candidate.id;
            }
          }
          return {
            ...c,
            startTime: Math.max(0, orig.startTime + clampedDt),
            trackId: nextTrackId,
          };
        });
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

  // เลื่อนช่วงภาพในช็อต: ภาพวิ่งตามเมาส์อยู่หลังกรอบที่อยู่กับที่ ลากซ้ายจึงได้ช่วงถัดไปของไฟล์
  const startSlip = (e: React.MouseEvent, clip: TimelineClip) => {
    const alone = e.altKey;
    onSelectClips(clips.filter((c) => c.id === clip.id || (!alone && clip.linkId && c.linkId === clip.linkId)).map((c) => c.id));
    const startMouseX = e.clientX;
    const startScrollLeft = scrollRef.current?.scrollLeft ?? 0;
    let group: TimelineClip[] | null = null;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startMouseX + (scrollRef.current?.scrollLeft ?? 0) - startScrollLeft;
      if (!group) {
        if (Math.abs(dx) <= 3) return;
        group = onSlipStart(clip, alone);
        if (!group) return onUp();
        onCaptureHistory();
      }
      const { min, max } = slipRoom(group);
      const by = (-Math.round((dx / zoom) * fps) / fps) * (clip.effects.speed || 1);
      onUpdateClipsBatch(slipBy(group, by));
      const at = clip.sourceStart + Math.max(min, Math.min(max, by));
      setRubberReadout({
        x: ev.clientX,
        y: ev.clientY - 26,
        label: `เริ่มที่ ${fileTime(at)} ${by <= min ? '· ต้นไฟล์แล้ว' : by >= max ? '· ท้ายไฟล์แล้ว' : `(${by < 0 ? '−' : '+'}${Math.abs(by).toFixed(2)} วิ)`}`,
      });
    };
    const onUp = () => {
      setRubberReadout(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      // ช็อตไม่ได้ขยับตามเมาส์ จึงมักปล่อยเมาส์นอกช็อต: อย่าให้คลิกนั้นยกเลิกการเลือก
      didMarqueeRef.current = true;
      window.setTimeout(() => {
        didMarqueeRef.current = false;
      }, 0);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startTrim = (e: React.MouseEvent, clip: TimelineClip, edge: 'left' | 'right') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const tr = tracks.find((t) => t.id === clip.trackId);
    if (tr?.locked) return;

    // Audio clips (or Alt+drag on video) crop/trim independently while preserving linkId!
    const trimIndependent = clip.type === 'audio' || e.altKey || !clip.linkId;
    const lockedIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
    const trimGroup = trimIndependent
      ? [clip]
      : clips.filter((c) => c.linkId === clip.linkId && !lockedIds.has(c.trackId));
    const trimGroupIds = new Set(trimGroup.map((c) => c.id));
    const trimOrigins = new Map(
      trimGroup.map((c) => [
        c.id,
        {
          startTime: c.startTime,
          duration: c.duration,
          sourceStart: c.sourceStart,
          sourceDuration: c.sourceDuration,
          speed: c.effects.speed || 1,
        },
      ])
    );

    onCaptureHistory();
    const startMouseX = e.clientX;
    const startScrollLeft = scrollRef.current?.scrollLeft ?? 0;
    const origStart = clip.startTime;
    const origDur = clip.duration;
    const origSourceStart = clip.sourceStart;
    const speed = clip.effects.speed || 1;
    const snapPts = getSnapPoints(clip.id);
    const thresholdSec = 10 / zoom;

    const onMove = (ev: MouseEvent) => {
      const scrollDelta = (scrollRef.current?.scrollLeft ?? 0) - startScrollLeft;
      const dt = (ev.clientX - startMouseX + scrollDelta) / zoom;

      if (edge === 'left') {
        const rawNewStart = Math.max(0, origStart + dt);
        const snapped = snapTime(rawNewStart, snapPts, thresholdSec, snapEnabled);
        setSnapGuideTime(snapped.snappedTo);
        let delta = snapped.time - origStart;
        // Clamp across all clips in trimGroup so sourceStart >= 0 and duration >= 0.1
        for (const tc of trimGroup) {
          const sp = tc.effects.speed || 1;
          if (tc.type === 'video' || tc.type === 'audio') {
            const minD = -tc.sourceStart / sp;
            if (delta < minD) delta = minD;
          }
          const maxD = tc.duration - 0.1;
          if (delta > maxD) delta = maxD;
        }

        if (trimGroupIds.size === 1) {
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
          onUpdateClipsBatch((c) => {
            const o = trimOrigins.get(c.id);
            if (!o) return c;
            return {
              ...c,
              startTime: o.startTime + delta,
              duration: o.duration - delta,
              sourceStart:
                c.type === 'video' || c.type === 'audio'
                  ? o.sourceStart + delta * o.speed
                  : o.sourceStart,
            };
          });
        }
      } else {
        const rawNewEnd = Math.max(origStart + 0.1, origStart + origDur + dt);
        const snapped = snapTime(rawNewEnd, snapPts, thresholdSec, snapEnabled);
        setSnapGuideTime(snapped.snappedTo);
        let delta = snapped.time - (origStart + origDur);
        for (const tc of trimGroup) {
          const sp = tc.effects.speed || 1;
          if (tc.type === 'video' || tc.type === 'audio') {
            const maxD = (tc.sourceDuration - tc.sourceStart) / sp - tc.duration;
            if (delta > maxD) delta = maxD;
          }
          const minD = 0.1 - tc.duration;
          if (delta < minD) delta = minD;
        }

        if (trimGroupIds.size === 1) {
          onUpdateClip(clip.id, (c) => ({ ...c, duration: Math.max(0.1, origDur + delta) }));
        } else {
          onUpdateClipsBatch((c) => {
            const o = trimOrigins.get(c.id);
            if (!o) return c;
            return { ...c, duration: Math.max(0.1, o.duration + delta) };
          });
        }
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
    const dropTime = clientXToTime(e.clientX);
    const snapped = snapTime(dropTime, getSnapPoints(), 10 / zoom, snapEnabled);

    const rangeJson = e.dataTransfer.getData('application/x-cutpro-source-range');
    if (rangeJson && onDropSourceRange) {
      try {
        const payload = JSON.parse(rangeJson);
        if (payload && assets[payload.assetId]) {
          onDropSourceRange(payload, track.id, snapped.time, e.metaKey || e.ctrlKey ? 'insert' : 'overwrite');
        }
      } catch {}
      return;
    }

    const multiJson = e.dataTransfer.getData('application/x-cutpro-assets');
    if (multiJson && onAddAssetsToTimeline) {
      try {
        const ids: string[] = JSON.parse(multiJson);
        const assetList = ids.map((id) => assets[id]).filter(Boolean);
        if (assetList.length > 0) {
          onAddAssetsToTimeline(assetList, track.id, snapped.time);
          return;
        }
      } catch {
        // fall through to single asset
      }
    }

    const assetId = e.dataTransfer.getData('application/x-cutpro-asset');
    if (!assetId || !assets[assetId]) return;
    const asset = assets[assetId];
    // ส่งแทร็กที่ปล่อยเมาส์ไปตรงๆ — store จับคู่ Vn ↔ An ให้เอง (วิดีโอบน V2 → เสียงลง A2)
    onAddAssetToTimeline(asset, track.id, snapped.time);
  };

  const zoomToFit = () => {
    if (!scrollRef.current) return;
    const avail = scrollRef.current.clientWidth - 40;
    const fitZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, avail / Math.max(5, timelineDuration)));
    pendingScrollRef.current = { anchorTime: 0, offsetX: 0 };
    onSetZoom(fitZoom);
  };

  // Rubber-band line helpers (Volume 0..200% for audio, Opacity 0..100% for video/image/text)
  // Both default to y = 22px (exact middle of 44px clip height)
  const rubberPropForClip = (clip: TimelineClip): 'volume' | 'opacity' =>
    clip.type === 'audio' ? 'volume' : 'opacity';

  const rubberValueToY = (prop: 'volume' | 'opacity', val: number): number => {
    if (prop === 'volume') {
      const clamped = Math.max(0, Math.min(200, val));
      return 40 - (clamped / 200) * 36; // 200%->4, 100%->22 (middle), 0%->40
    }
    const clamped = Math.max(0, Math.min(100, val));
    return 40 - (clamped / 100) * 18; // 100%->22 (middle), 0%->40
  };

  const rubberYToValue = (prop: 'volume' | 'opacity', y: number): number => {
    if (prop === 'volume') {
      return Math.round(Math.max(0, Math.min(200, ((40 - y) / 36) * 200)));
    }
    return Math.round(Math.max(0, Math.min(100, ((40 - y) / 18) * 100)));
  };

  const startDragRubberPoint = (
    e: React.MouseEvent,
    clip: TimelineClip,
    prop: 'volume' | 'opacity',
    kfIndex: number
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const tr = tracks.find((t) => t.id === clip.trackId);
    if (tr?.locked) return;

    const existing = [...(clip.keyframes?.[prop] || [])].sort((a, b) => a.time - b.time);
    const targetKf = existing[kfIndex];
    if (!targetKf) return;

    if (e.altKey) {
      onCaptureHistory();
      const nextTrack = existing.filter((_, idx) => idx !== kfIndex);
      onUpdateClip(clip.id, (c) => {
        const nextKf = { ...(c.keyframes || {}) };
        if (nextTrack.length === 0) delete nextKf[prop];
        else nextKf[prop] = nextTrack;
        return { ...c, keyframes: nextKf };
      });
      return;
    }

    onCaptureHistory();
    const startX = e.clientX;
    const startY = e.clientY;
    const origTime = targetKf.time;
    const origVal = targetKf.value;
    const origY = rubberValueToY(prop, origVal);

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const nextTime = Math.max(0, Math.min(clip.duration, Number((origTime + dx / zoom).toFixed(3))));
      const nextVal = rubberYToValue(prop, origY + dy);
      const updated = existing.map((k, idx) =>
        idx === kfIndex ? { time: nextTime, value: nextVal } : k
      );
      updated.sort((a, b) => a.time - b.time);
      onUpdateClip(clip.id, (c) => ({
        ...c,
        keyframes: { ...(c.keyframes || {}), [prop]: updated },
      }));
      setRubberReadout({
        x: ev.clientX,
        y: ev.clientY - 26,
        label: `${prop === 'volume' ? 'Volume' : 'Opacity'}: ${nextVal}% (${nextTime.toFixed(2)}s)`,
      });
    };

    const onUp = () => {
      setRubberReadout(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleRubberLineMouseDown = (
    e: React.MouseEvent<SVGElement>,
    clip: TimelineClip,
    prop: 'volume' | 'opacity'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const tr = tracks.find((t) => t.id === clip.trackId);
    if (tr?.locked) return;

    const svgRect = e.currentTarget.ownerSVGElement?.getBoundingClientRect() || e.currentTarget.getBoundingClientRect();
    const localX = Math.max(0, e.clientX - svgRect.left);
    const localY = Math.max(4, Math.min(40, e.clientY - svgRect.top));
    const localTime = Math.max(0, Math.min(clip.duration, Number((localX / zoom).toFixed(3))));

    // Cmd/Ctrl+Click adds a keyframe point and drags it immediately
    if (e.metaKey || e.ctrlKey) {
      onCaptureHistory();
      const initVal = rubberYToValue(prop, localY);
      const nextKf = upsertKeyframe(clip.keyframes, prop, localTime, initVal);
      onUpdateClip(clip.id, (c) => ({ ...c, keyframes: nextKf }));
      const startY = e.clientY;
      const origY = localY;
      const onMove = (ev: MouseEvent) => {
        const nextVal = rubberYToValue(prop, origY + (ev.clientY - startY));
        onUpdateClip(clip.id, (c) => ({
          ...c,
          keyframes: upsertKeyframe(c.keyframes, prop, localTime, nextVal),
        }));
        setRubberReadout({
          x: ev.clientX,
          y: ev.clientY - 26,
          label: `${prop === 'volume' ? 'Volume' : 'Opacity'}: ${nextVal}% (${localTime.toFixed(2)}s)`,
        });
      };
      const onUp = () => {
        setRubberReadout(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Normal drag: adjust overall level (or shift all keyframes vertically)
    onCaptureHistory();
    const startY = e.clientY;
    const kfTrack = clip.keyframes?.[prop];
    if (kfTrack && kfTrack.length > 0) {
      const origTrack = [...kfTrack];
      const onMove = (ev: MouseEvent) => {
        const dy = ev.clientY - startY;
        const shifted = origTrack.map((k) => {
          const y = rubberValueToY(prop, k.value) + dy;
          return { ...k, value: rubberYToValue(prop, y) };
        });
        onUpdateClip(clip.id, (c) => ({
          ...c,
          keyframes: { ...(c.keyframes || {}), [prop]: shifted },
        }));
        const avg = Math.round(shifted.reduce((s, k) => s + k.value, 0) / shifted.length);
        setRubberReadout({
          x: ev.clientX,
          y: ev.clientY - 26,
          label: `${prop === 'volume' ? 'Volume' : 'Opacity'} (เฉลี่ย): ${avg}%`,
        });
      };
      const onUp = () => {
        setRubberReadout(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    const origVal = prop === 'volume' ? clip.effects.volume : clip.effects.opacity;
    const origY = rubberValueToY(prop, origVal);
    const onMove = (ev: MouseEvent) => {
      const nextVal = rubberYToValue(prop, origY + (ev.clientY - startY));
      onUpdateClip(clip.id, (c) => ({
        ...c,
        effects: { ...c.effects, [prop]: nextVal },
      }));
      setRubberReadout({
        x: ev.clientX,
        y: ev.clientY - 26,
        label: `${prop === 'volume' ? 'Volume' : 'Opacity'}: ${nextVal}%`,
      });
    };
    const onUp = () => {
      setRubberReadout(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleRubberLineDoubleClick = (
    e: React.MouseEvent<SVGElement>,
    clip: TimelineClip,
    prop: 'volume' | 'opacity'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const tr = tracks.find((t) => t.id === clip.trackId);
    if (tr?.locked) return;

    const svgRect = e.currentTarget.ownerSVGElement?.getBoundingClientRect() || e.currentTarget.getBoundingClientRect();
    const localX = Math.max(0, e.clientX - svgRect.left);
    const localY = Math.max(4, Math.min(40, e.clientY - svgRect.top));
    const localTime = Math.max(0, Math.min(clip.duration, Number((localX / zoom).toFixed(3))));
    const val = rubberYToValue(prop, localY);

    onCaptureHistory();
    const nextKf = upsertKeyframe(clip.keyframes, prop, localTime, val);
    onUpdateClip(clip.id, (c) => ({ ...c, keyframes: nextKf }));
  };

  // Find target clip(s) under playhead for quick Key / Fade Dark / Fade Bright marking
  const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
  const clipsUnderPlayhead = clips.filter(
    (c) =>
      !lockedTrackIds.has(c.trackId) &&
      playhead >= c.startTime - 0.01 &&
      playhead <= c.startTime + c.duration + 0.01
  );
  const targetFadeClips = (() => {
    const selectedUnder = clipsUnderPlayhead.filter((c) => selectedClipIds.includes(c.id));
    if (selectedUnder.length > 0) return selectedUnder;
    if (clipsUnderPlayhead.length > 0) {
      const trackOrder = new Map(tracks.map((t, i) => [t.id, i]));
      const sorted = [...clipsUnderPlayhead].sort(
        (a, b) => (trackOrder.get(a.trackId) ?? 99) - (trackOrder.get(b.trackId) ?? 99)
      );
      return [sorted[0]];
    }
    return [];
  })();

  const hasKeyAtPlayhead = targetFadeClips.some((c) => {
    const prop: 'volume' | 'opacity' = c.type === 'audio' ? 'volume' : 'opacity';
    const localTime = Math.max(0, Math.min(c.duration, Number((playhead - c.startTime).toFixed(3))));
    return hasKeyframeNear(c.keyframes, prop, localTime);
  });

  const handleMarkFadeKey = (mode: 'toggle' | 'dark' | 'bright') => {
    if (targetFadeClips.length === 0) return;
    onCaptureHistory();
    for (const c of targetFadeClips) {
      const prop: 'volume' | 'opacity' = c.type === 'audio' ? 'volume' : 'opacity';
      const localTime = Math.max(0, Math.min(c.duration, Number((playhead - c.startTime).toFixed(3))));
      if (mode === 'toggle' && hasKeyframeNear(c.keyframes, prop, localTime)) {
        const nextKf = removeKeyframeNear(c.keyframes, prop, localTime);
        onUpdateClip(c.id, (prev) => ({ ...prev, keyframes: nextKf }));
      } else {
        const baseVal = prop === 'volume' ? c.effects.volume : c.effects.opacity;
        const val =
          mode === 'dark'
            ? 0
            : mode === 'bright'
              ? 100
              : Math.round(evaluateKeyframeTrack(c.keyframes?.[prop], localTime, baseVal));
        const nextKf = upsertKeyframe(c.keyframes, prop, localTime, val);
        onUpdateClip(c.id, (prev) => ({ ...prev, keyframes: nextKf }));
      }
    }
  };

  const firstAudioIndex = tracks.findIndex((t) => t.type === 'audio');
  const videoTrackCount = tracks.filter((t) => t.type === 'video').length;
  const audioTrackCount = tracks.filter((t) => t.type === 'audio').length;

  return (
    <section className="workspace-lower" style={{ height: timelineHeight }}>
      {/* Timeline Top Toolbar */}
      <div className="timeline-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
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
            onClick={onCopyClips}
            disabled={selectedClipIds.length === 0}
            title="คัดลอกคลิปที่เลือก (⌘C)"
          >
            <Copy size={13} />
          </button>
          <button
            className="btn-icon"
            onClick={onPasteClips}
            title="วางคลิปที่หัวอ่าน (⌘V)"
          >
            <ClipboardPaste size={13} />
          </button>
          <button
            className={`btn-icon ${selectedGap ? 'active' : ''}`}
            onClick={() => {
              if (selectedGap) onDeleteGap();
              else onDeleteSelected(rippleDeleteMode);
            }}
            disabled={selectedClipIds.length === 0 && !selectedGap}
            title={
              selectedGap
                ? 'ลบช่องว่างที่เลือกและดึงคลิปด้านหลังมาต่อ (Delete / Backspace)'
                : rippleDeleteMode
                ? 'ลบคลิปที่เลือกแล้วดึงคลิปด้านหลังมาต่อ (Delete / ⇧+Delete = เว้นช่องว่าง)'
                : 'ลบคลิปที่เลือกแบบเว้นช่องว่าง (Delete / ⇧+Delete = Ripple)'
            }
          >
            <Trash2 size={14} />
          </button>
          <button
            className={`btn ${rippleDeleteMode ? 'btn-primary' : ''}`}
            style={{ padding: '2px 7px', fontSize: 10.5, height: 22, gap: 4 }}
            onClick={() => onSetRippleDeleteMode(!rippleDeleteMode)}
            title={
              rippleDeleteMode
                ? 'โหมดลบ: Ripple — ลบแล้วคลิปด้านหลังเลื่อนมาต่อ (คลิกเพื่อเปลี่ยนเป็นเว้นช่องว่าง)'
                : 'โหมดลบ: เว้นช่องว่าง — ลบแล้วคลิปอื่นอยู่ที่เดิม (คลิกเพื่อเปลี่ยนเป็น Ripple)'
            }
          >
            {rippleDeleteMode ? <ArrowLeftToLine size={12} /> : <Space size={12} />}
            <span>{rippleDeleteMode ? 'Ripple' : 'Gap'}</span>
          </button>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              paddingLeft: 4,
              borderLeft: '1px solid #333',
            }}
          >
            <button
              className={`btn ${hasKeyAtPlayhead ? 'btn-primary' : ''}`}
              style={{ padding: '2px 7px', fontSize: 10.5, height: 22, gap: 4 }}
              onClick={() => handleMarkFadeKey('toggle')}
              disabled={targetFadeClips.length === 0}
              title="มาร์ค / ลบ Keyframe เส้น Fade (ความสว่างภาพ / ระดับเสียง) ที่ตำแหน่งหัวอ่าน"
              data-testid="timeline-key-btn"
            >
              <Diamond size={11} />
              <span>Key</span>
            </button>
            <button
              className="btn"
              style={{ padding: '2px 6px', fontSize: 10.5, height: 22, gap: 3 }}
              onClick={() => handleMarkFadeKey('dark')}
              disabled={targetFadeClips.length === 0}
              title="มาร์ค Keyframe Fade มืด / เงียบ (0%) ที่ตำแหน่งหัวอ่าน"
              data-testid="timeline-fade-dark-btn"
            >
              <Moon size={11} />
              <span>มืด</span>
            </button>
            <button
              className="btn"
              style={{ padding: '2px 6px', fontSize: 10.5, height: 22, gap: 3 }}
              onClick={() => handleMarkFadeKey('bright')}
              disabled={targetFadeClips.length === 0}
              title="มาร์ค Keyframe Fade สว่าง / เสียงเต็ม (100%) ที่ตำแหน่งหัวอ่าน"
              data-testid="timeline-fade-bright-btn"
            >
              <Sun size={11} />
              <span>สว่าง</span>
            </button>
          </div>
          {(() => {
            // แสดงชื่อไฟล์ของคลิปที่เลือก (ไม่นับเสียงที่ลิงก์ติดมาซ้ำ)
            const sel = clips.filter((c) => selectedClipIds.includes(c.id));
            const primary = sel.filter((c) => !(c.type === 'audio' && c.linkId && sel.some((v) => v.linkId === c.linkId && v.type !== 'audio')));
            if (primary.length === 0) {
              return (
                <span
                  style={{
                    fontSize: 10.5,
                    color: 'var(--text-muted)',
                    marginLeft: 2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <span className="kbd">V</span> Select · <span className="kbd">A</span> เลือกไปหน้า ·{' '}
                  <span className="kbd">C</span> Razor · <span className="kbd">Y</span> เลื่อนช่วงภาพ · <span className="kbd">⌘C/V</span> ก๊อปปี้ ·{' '}
                  <span className="kbd">⌥+ลาก</span> ทำสำเนา · <span className="kbd">คลิกช่องว่าง+Del</span> ปิดช่องว่าง
                </span>
              );
            }
            const c = primary[0];
            const a = c.assetId ? assets[c.assetId] : undefined;
            const name = c.type === 'text' ? `ข้อความ: ${c.textStyle?.content || c.name}` : a?.name || c.name;
            const trackName = tracks.find((t) => t.id === c.trackId)?.name || c.trackId.toUpperCase();
            const speed = c.effects?.speed || 1;
            const srcIn = c.sourceStart;
            const srcOut = c.sourceStart + c.duration * speed;
            return (
              <span className="tl-selection-chip" title={`${name}${a ? `\n${a.path}` : ''}`}>
                <span className="tl-selection-track">{trackName}</span>
                <span className="tl-selection-name">{name}</span>
                <span className="tl-selection-meta">
                  ไทม์ไลน์ {formatShortTime(c.startTime)}–{formatShortTime(c.startTime + c.duration)}
                  {c.type !== 'text' && a ? ` · ในไฟล์ ${formatShortTime(srcIn)}–${formatShortTime(srcOut)}` : ''}
                  {speed !== 1 ? ` · ${speed}x` : ''}
                </span>
                {primary.length > 1 && <span className="tl-selection-more">+{primary.length - 1} คลิป</span>}
              </span>
            );
          })()}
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
            min={0}
            max={ZOOM_SLIDER_MAX}
            value={zoomToSlider(zoom)}
            onChange={(e) => onSetZoom(sliderToZoom(Number(e.target.value)))}
            style={{ width: 90, accentColor: 'var(--accent)' }}
            title={`ซูม Timeline (${zoom >= 10 ? Math.round(zoom) : zoom.toFixed(2)} px/s) — กด ⌥ หรือ ⌘ ค้างแล้วเลื่อนสกอลล์เมาส์เพื่อซูม`}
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
            title="Selection Tool (V) — คลิก / ลากคลุม / ⌥+ลากทำสำเนา"
          >
            <MousePointer2 size={15} />
          </button>
          <button
            className={`btn-icon ${tool === 'track-forward' ? 'active' : ''}`}
            onClick={() => onSetTool('track-forward')}
            title="Track Select Forward Tool (A) — คลิกเพื่อเลือกและเลื่อนคลิปทั้งหมดไปข้างหน้า (กด ⇧ ค้าง = เฉพาะแทร็กเดียว)"
          >
            <ArrowRightToLine size={15} />
          </button>
          <button
            className={`btn-icon ${tool === 'razor' ? 'active' : ''}`}
            onClick={() => onSetTool('razor')}
            title="Razor Tool (C)"
          >
            <Scissors size={15} />
          </button>
          <button
            className={`btn-icon ${tool === 'slip' ? 'active' : ''}`}
            onClick={() => onSetTool('slip')}
            title="Slip Tool (Y) — ลากในช็อตเพื่อเลือกช่วงภาพใหม่ ตำแหน่งและความยาวไม่ขยับ (กด ⌥ ค้าง = เฉพาะภาพหรือเสียงที่จับ)"
          >
            <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 4v16M21 4v16M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3" />
            </svg>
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
        <div className="track-headers-col" ref={trackHeadersColRef}>
          <div className="ruler-corner" style={{ justifyContent: 'space-between', padding: '0 6px' }}>
            <span>TRACKS</span>
            <div style={{ display: 'flex', gap: 3 }}>
              <button
                className="track-add-btn"
                onClick={() => onAddTrack('video')}
                title="เพิ่มแทร็กวิดีโอ/ภาพใหม่ (V4, V5...)"
              >
                +V
              </button>
              <button
                className="track-add-btn audio"
                onClick={() => onAddTrack('audio')}
                title="เพิ่มแทร็กเสียงใหม่ (A3, A4...)"
              >
                +A
              </button>
            </div>
          </div>
          <div ref={trackHeadersBodyRef} style={{ flex: 1, overflow: 'hidden' }}>
            {tracks.map((tr, idx) => {
              const canRemove =
                (tr.type === 'video' && videoTrackCount > 1) ||
                (tr.type === 'audio' && audioTrackCount > 1);
              const prevSameType = idx > 0 && tracks[idx - 1].type === tr.type ? tracks[idx - 1] : null;
              const nextSameType =
                idx < tracks.length - 1 && tracks[idx + 1].type === tr.type ? tracks[idx + 1] : null;
              const isDropTarget = dragOverTrackId === tr.id && dragTrackId && dragTrackId !== tr.id;
              return (
                <div
                  key={tr.id}
                  data-track-id={tr.id}
                  style={{ height: trackHeight(tr) }}
                  draggable
                  onDragStart={(e) => {
                    setDragTrackId(tr.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', tr.id);
                  }}
                  onDragOver={(e) => {
                    if (!dragTrackId || dragTrackId === tr.id) return;
                    const src = tracks.find((t) => t.id === dragTrackId);
                    if (!src || src.type !== tr.type) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverTrackId !== tr.id) setDragOverTrackId(tr.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverTrackId === tr.id) setDragOverTrackId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragTrackId && dragTrackId !== tr.id) {
                      onSwapTracks(dragTrackId, tr.id);
                    }
                    setDragTrackId(null);
                    setDragOverTrackId(null);
                  }}
                  onDragEnd={() => {
                    setDragTrackId(null);
                    setDragOverTrackId(null);
                  }}
                  className={`track-header-row ${idx === firstAudioIndex ? 'audio-first' : ''} ${
                    isDropTarget ? 'drag-over-target' : ''
                  }`}
                >
                  <div
                    className="track-resize-handle"
                    title="ลากขึ้น/ลงเพื่อปรับความสูงแทร็ก · ดับเบิลคลิก = ขยาย/คืนค่า · หรือกด ⌘/⌥ ค้าง + Scroll บนหัวแทร็ก"
                    onMouseDown={(e) => {
                      if (e.button !== 0 || !onSetTrackHeight) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const startY = e.clientY;
                      const startH = trackHeight(tr);
                      const move = (ev: MouseEvent) => {
                        const h = Math.round(Math.max(36, Math.min(260, startH + ev.clientY - startY)));
                        onSetTrackHeight(tr.id, h);
                      };
                      const up = () => {
                        window.removeEventListener('mousemove', move);
                        window.removeEventListener('mouseup', up);
                        document.body.style.cursor = '';
                      };
                      document.body.style.cursor = 'row-resize';
                      window.addEventListener('mousemove', move);
                      window.addEventListener('mouseup', up);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSetTrackHeight?.(tr.id, trackHeight(tr) > 60 ? 52 : 140);
                    }}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                    <div className="track-move-stack">
                      <button
                        className="track-move-btn"
                        disabled={!prevSameType}
                        onClick={() => prevSameType && onSwapTracks(tr.id, prevSameType.id)}
                        title={prevSameType ? `ย้าย ${tr.name} ขึ้นไป ${prevSameType.name} ทั้งแถว` : ''}
                      >
                        <ChevronUp size={9} />
                      </button>
                      <button
                        className="track-move-btn"
                        disabled={!nextSameType}
                        onClick={() => nextSameType && onSwapTracks(tr.id, nextSameType.id)}
                        title={nextSameType ? `ย้าย ${tr.name} ลงไป ${nextSameType.name} ทั้งแถว` : ''}
                      >
                        <ChevronDown size={9} />
                      </button>
                    </div>
                    <span
                      className={`track-name-badge ${tr.type}`}
                      title={`ลากเพื่อย้าย ${tr.name} ไปแทร็กอื่นทั้งแถว`}
                      style={{ cursor: 'grab' }}
                    >
                      {tr.name}
                    </span>
                  </div>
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
                    {canRemove && (
                      <button
                        className="track-ctrl-btn track-remove-btn"
                        onClick={() => onRemoveTrack(tr.id)}
                        title={`ลบแทร็ก ${tr.name}`}
                      >
                        <X size={10} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable Ruler + Lanes */}
        <div
          className={`timeline-scroll ${isPanning ? 'panning' : ''}`}
          ref={scrollRef}
          onMouseDown={startPanOrMarquee}
          onScroll={() => {
            setGapMenu(null);
            setClipMenu(null);
            if (trackHeadersBodyRef.current && scrollRef.current) {
              trackHeadersBodyRef.current.scrollTop = scrollRef.current.scrollTop;
            }
          }}
          onClick={() => {
            if (didMarqueeRef.current) return;
            onSelectClips([]);
            onSelectGap(null);
          }}
        >
          <div style={{ width: canvasWidth, minWidth: '100%', minHeight: '100%', position: 'relative' }}>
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
              {markers.map((m) => {
                const next = markers.reduce((t, o) => (o.time > m.time ? Math.min(t, o.time) : t), Infinity);
                const room = (next - m.time) * zoom - 14; // ชื่อยาวไม่ทับ Marker ถัดไป
                return (
                  <React.Fragment key={m.id}>
                    <div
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
                    {room > 20 && (
                      <span className="marker-name" style={{ left: m.time * zoom + 8, maxWidth: Math.min(room, 260) }}>
                        {m.label}
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Track Lanes */}
            {tracks.map((tr, idx) => {
              const trackClips = clips.filter((c) => c.trackId === tr.id);
              const trackGaps = computeTrackGaps(clips, tr.id);
              return (
                <div
                  key={tr.id}
                  data-track-id={tr.id}
                  style={{ height: trackHeight(tr) }}
                  className={`timeline-track-lane ${idx === firstAudioIndex ? 'audio-first' : ''} ${
                    tr.locked ? 'locked' : ''
                  }`}
                  onMouseDown={(e) => {
                    if (e.button === 0 && tool === 'track-forward' && !tr.locked) {
                      e.stopPropagation();
                      onSelectTrackForward(tr.id, clientXToTime(e.clientX), e.shiftKey);
                    }
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleLaneDrop(e, tr)}
                >
                  {trackGaps.map((gap) => {
                    const isGapSelected = isSameGap(selectedGap, gap);
                    const gapDuration = gap.endTime - gap.startTime;
                    const widthPx = gapDuration * zoom;
                    const canSelect = tool === 'select' && !tr.locked;
                    return (
                      <div
                        key={`gap-${gap.trackId}-${gap.startTime.toFixed(4)}`}
                        className={`timeline-gap ${canSelect ? 'selectable' : ''} ${
                          isGapSelected ? 'selected' : ''
                        }`}
                        data-track-id={gap.trackId}
                        data-gap-start={gap.startTime.toFixed(3)}
                        data-gap-end={gap.endTime.toFixed(3)}
                        style={{
                          left: gap.startTime * zoom,
                          width: widthPx,
                        }}
                        title={
                          tr.locked
                            ? `แทร็ก ${tr.name} ถูกล็อกอยู่`
                            : `ช่องว่างบนแทร็ก ${tr.name} (${gapDuration.toFixed(2)} วิ) — คลิกแล้วกด Delete เพื่อดึงคลิปด้านหลังมาต่อ`
                        }
                        onMouseDown={(e) => {
                          if (e.button !== 0 || !canSelect) return;
                          e.stopPropagation();
                          setGapMenu(null);
                          if (document.activeElement instanceof HTMLElement) {
                            document.activeElement.blur();
                          }
                          onSelectGap(gap);
                        }}
                        onClick={(e) => {
                          if (!canSelect) return;
                          e.stopPropagation();
                        }}
                        onContextMenu={(e) => {
                          if (tr.locked) return;
                          e.preventDefault();
                          e.stopPropagation();
                          if (document.activeElement instanceof HTMLElement) {
                            document.activeElement.blur();
                          }
                          onSelectGap(gap);
                          setGapMenu({
                            x: e.clientX,
                            y: e.clientY,
                            gap,
                            trackName: tr.name,
                          });
                        }}
                      >
                        {isGapSelected && widthPx >= 56 && (
                          <span className="timeline-gap-label">
                            {widthPx >= 180
                              ? `ช่องว่าง ${gapDuration.toFixed(2)} วิ · กด Delete`
                              : `${gapDuration.toFixed(1)}s`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                  {trackClips.map((clip) => {
                    const isSelected = selectedClipIds.includes(clip.id);
                    const widthPx = Math.max(3, clip.duration * zoom);
                    const asset = clip.assetId ? assets[clip.assetId] : undefined;
                    const hasWaveform =
                      Boolean(asset?.path) &&
                      (clip.type === 'audio' || (clip.type === 'video' && asset?.hasAudio !== false));
                    const hasTransIn =
                      clip.transitionIn &&
                      clip.transitionIn.type !== 'none' &&
                      clip.transitionIn.duration > 0.01;
                    const hasTransOut =
                      clip.transitionOut &&
                      clip.transitionOut.type !== 'none' &&
                      clip.transitionOut.duration > 0.01;
                    const keyframeTimes = clip.keyframes
                      ? Object.values(clip.keyframes)
                          .flat()
                          .map((k) => k.time)
                      : [];
                    return (
                      <div
                        key={clip.id}
                        className={`clip-block type-${clip.type} ${isSelected ? 'selected' : ''} ${
                          !clip.enabled ? 'disabled' : ''
                        } ${tool === 'razor' ? 'razor-mode' : ''} ${
                          tool === 'track-forward' ? 'forward-mode' : ''
                        } ${tool === 'slip' && (clip.type === 'video' || clip.type === 'audio') ? 'slip-mode' : ''}`}
                        style={{
                          left: clip.startTime * zoom,
                          width: widthPx,
                        }}
                        onMouseDown={(e) => startDragClip(e, clip)}
                        onClick={(e) => e.stopPropagation()}
                        onContextMenu={(e) => {
                          if (tr.locked) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setGapMenu(null);
                          if (!selectedClipIds.includes(clip.id)) {
                            onSelectClips([clip.id]);
                          }
                          setClipMenu({
                            x: e.clientX,
                            y: e.clientY,
                            clipId: clip.id,
                          });
                        }}
                      >
                        {hasWaveform && asset && (
                          <WaveformOverlay
                            filePath={asset.path}
                            assetId={asset.id}
                            sourceStart={clip.sourceStart}
                            sourceDuration={clip.sourceDuration}
                            visibleDuration={clip.duration}
                            speed={clip.effects.speed || 1}
                            widthPx={widthPx}
                            color={
                              clip.type === 'audio'
                                ? 'rgba(134, 239, 172, 0.42)'
                                : 'rgba(147, 197, 253, 0.25)'
                            }
                            heightRatio={clip.type === 'audio' ? 0.84 : 0.42}
                          />
                        )}
                        {hasTransIn && clip.transitionIn && (
                          <div
                            className="clip-transition-badge left"
                            style={{
                              width: Math.min(widthPx * 0.45, Math.max(6, clip.transitionIn.duration * zoom)),
                            }}
                            title={`Transition In: ${clip.transitionIn.type} (${clip.transitionIn.duration}s)`}
                          />
                        )}
                        {hasTransOut && clip.transitionOut && (
                          <div
                            className="clip-transition-badge right"
                            style={{
                              width: Math.min(widthPx * 0.45, Math.max(6, clip.transitionOut.duration * zoom)),
                            }}
                            title={`Transition Out: ${clip.transitionOut.type} (${clip.transitionOut.duration}s)`}
                          />
                        )}
                        {keyframeTimes.length > 0 &&
                          keyframeTimes.map((kt, ki) => (
                            <span
                              key={ki}
                              className="clip-kf-dot"
                              style={{ left: Math.max(2, Math.min(widthPx - 6, kt * zoom)) }}
                            />
                          ))}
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
                        {widthPx >= 24 && (() => {
                          const rProp = rubberPropForClip(clip);
                          const kfList = [...(clip.keyframes?.[rProp] || [])].sort((a, b) => a.time - b.time);
                          const baseVal = rProp === 'volume' ? clip.effects.volume : clip.effects.opacity;
                          const pointsArr: string[] = [];
                          if (kfList.length === 0) {
                            const y = rubberValueToY(rProp, baseVal);
                            pointsArr.push(`0,${y}`, `${widthPx},${y}`);
                          } else {
                            const firstY = rubberValueToY(rProp, kfList[0].value);
                            pointsArr.push(`0,${firstY}`);
                            for (const kf of kfList) {
                              const kx = Math.max(0, Math.min(widthPx, kf.time * zoom));
                              const ky = rubberValueToY(rProp, kf.value);
                              pointsArr.push(`${kx},${ky}`);
                            }
                            const lastY = rubberValueToY(rProp, kfList[kfList.length - 1].value);
                            pointsArr.push(`${widthPx},${lastY}`);
                          }
                          const ptsStr = pointsArr.join(' ');
                          const lineColor =
                            rProp === 'volume'
                              ? 'rgba(134, 239, 172, 0.92)'
                              : 'rgba(250, 204, 21, 0.92)';
                          return (
                            <svg
                              className="clip-rubber-svg"
                              width={widthPx}
                              height={44}
                              viewBox={`0 0 ${widthPx} 44`}
                            >
                              <polyline
                                fill="none"
                                stroke={lineColor}
                                strokeWidth={1.6}
                                points={ptsStr}
                              />
                              <polyline
                                fill="none"
                                stroke="transparent"
                                strokeWidth={10}
                                points={ptsStr}
                                style={{ pointerEvents: tr.locked || tool === 'slip' ? 'none' : 'stroke', cursor: 'ns-resize' }}
                                onMouseDown={(e) => handleRubberLineMouseDown(e, clip, rProp)}
                                onDoubleClick={(e) => handleRubberLineDoubleClick(e, clip, rProp)}
                              >
                                <title>
                                  {`${rProp === 'volume' ? 'Volume' : 'Opacity'}: ${Math.round(baseVal)}% · ลากขึ้น/ลงเพื่อปรับระดับ · ดับเบิ้ลคลิก (หรือ ⌘+คลิก) เพื่อปักจุดเฟด`}
                                </title>
                              </polyline>
                              {kfList.map((kf, kIdx) => {
                                const kx = Math.max(4, Math.min(widthPx - 4, kf.time * zoom));
                                const ky = rubberValueToY(rProp, kf.value);
                                return (
                                  <circle
                                    key={kIdx}
                                    cx={kx}
                                    cy={ky}
                                    r={4.2}
                                    fill="#ffffff"
                                    stroke={rProp === 'volume' ? '#16a34a' : '#ca8a04'}
                                    strokeWidth={1.8}
                                    style={{ pointerEvents: tr.locked || tool === 'slip' ? 'none' : 'auto', cursor: 'move' }}
                                    onMouseDown={(e) => startDragRubberPoint(e, clip, rProp, kIdx)}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (tr.locked) return;
                                      onCaptureHistory();
                                      const nextTrack = kfList.filter((_, i) => i !== kIdx);
                                      onUpdateClip(clip.id, (c) => {
                                        const nextKf = { ...(c.keyframes || {}) };
                                        if (nextTrack.length === 0) delete nextKf[rProp];
                                        else nextKf[rProp] = nextTrack;
                                        return { ...c, keyframes: nextKf };
                                      });
                                    }}
                                  >
                                    <title>{`${Math.round(kf.value)}% @ ${kf.time.toFixed(2)}s · ลากเพื่อปรับเฟด · คลิกขวา (หรือ ⌥+คลิก) เพื่อลบจุด`}</title>
                                  </circle>
                                );
                              })}
                            </svg>
                          );
                        })()}
                        <span className="clip-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {clip.linkId && <Link2 size={10} style={{ opacity: 0.85, flexShrink: 0 }} />}
                          <span>
                            {clip.name}
                            {clip.effects.speed !== 1 ? ` (${clip.effects.speed}x)` : ''}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Marquee Drag-Select Box */}
            {marquee && (
              <div
                className="marquee-box"
                style={{
                  left: Math.min(marquee.x1, marquee.x2),
                  top: Math.min(marquee.y1, marquee.y2),
                  width: Math.abs(marquee.x2 - marquee.x1),
                  height: Math.abs(marquee.y2 - marquee.y1),
                }}
              />
            )}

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

      {/* Clip Context Menu (Right-click on clip -> Speed/Duration & Quick Actions) */}
      {clipMenu && (() => {
        const menuClip = clips.find((c) => c.id === clipMenu.clipId);
        if (!menuClip) return null;
        const canAdjustSpeed = menuClip.type === 'video' || menuClip.type === 'audio';
        const curSpeed = menuClip.effects.speed || 1;
        const speedPresets = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4];
        const aiIds = (selectedClipIds.includes(menuClip.id) ? clips.filter((c) => selectedClipIds.includes(c.id)) : [menuClip])
          .filter((c) => c.type === 'video')
          .map((c) => c.id);
        return (
          <div
            className="context-menu"
            // วัดความสูงจริงก่อนวาง รายการล่างสุดจะไม่หลุดขอบจอ
            ref={(el) => {
              if (el) el.style.top = `${Math.max(8, Math.min(clipMenu.y, window.innerHeight - el.offsetHeight - 8))}px`;
            }}
            style={{
              width: 270,
              left: Math.max(8, Math.min(clipMenu.x, window.innerWidth - 280)),
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            {canAdjustSpeed && (
              <>
                <div className="context-menu-speed-box">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: '#f1f5f9' }}>
                      <Gauge size={13} color="var(--accent-hover)" />
                      ความเร็วคลิป (Speed)
                    </span>
                    <span style={{ fontSize: 11, color: '#9cc8ff', fontFamily: 'SF Mono, monospace' }}>
                      {curSpeed.toFixed(2)}x · {menuClip.duration.toFixed(2)}s
                    </span>
                  </div>

                  <div className="speed-preset-grid">
                    {speedPresets.map((sp) => (
                      <button
                        key={sp}
                        className={`speed-pill ${Math.abs(curSpeed - sp) < 0.01 ? 'active' : ''}`}
                        onClick={() => onSetClipSpeed(menuClip.id, sp, speedRipple)}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      className="btn"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={() => onSetClipSpeed(menuClip.id, Math.max(0.25, curSpeed - 0.25), speedRipple)}
                      title="ลดความเร็วลง 0.25x"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={0.25}
                      max={4}
                      step={0.05}
                      value={curSpeed}
                      onChange={(e) => onSetClipSpeed(menuClip.id, Number(e.target.value), speedRipple)}
                      style={{ flex: 1, accentColor: 'var(--accent)' }}
                    />
                    <button
                      className="btn"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={() => onSetClipSpeed(menuClip.id, Math.min(4, curSpeed + 0.25), speedRipple)}
                      title="เพิ่มความเร็วขึ้น 0.25x"
                    >
                      +
                    </button>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#cbd5e1', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={speedRipple}
                      onChange={(e) => setSpeedRipple(e.target.checked)}
                    />
                    เลื่อนคลิปด้านหลังตามความยาว (Ripple)
                  </label>
                </div>
                <div className="context-menu-divider" />
              </>
            )}

            {canAdjustSpeed && (
              <button
                className="context-menu-item"
                onClick={() => {
                  setClipMenu(null);
                  onSetTool('slip');
                }}
              >
                <span>เลื่อนช่วง{menuClip.type === 'video' ? 'ภาพ' : 'เสียง'}ในไฟล์ (Slip)</span>
                <span className="kbd">Y</span>
              </button>
            )}
            {menuClip.type === 'video' && onFindShot && (
              <button
                className="context-menu-item"
                onClick={() => {
                  setClipMenu(null);
                  onFindShot(menuClip.id);
                }}
              >
                <span>เปลี่ยนช็อตนี้…</span>
              </button>
            )}
            <button
              className="context-menu-item"
              onClick={() => {
                setClipMenu(null);
                onCopyClips();
              }}
            >
              <span>คัดลอกคลิป (Copy)</span>
              <span className="kbd">⌘C</span>
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                setClipMenu(null);
                onDuplicateClips();
              }}
            >
              <span>ทำสำเนาคลิป (Duplicate)</span>
              <span className="kbd">⌘D</span>
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                setClipMenu(null);
                onCopyAttributes(menuClip.id);
              }}
            >
              <span>คัดลอก Attributes</span>
              <span className="kbd">⌥⌘C</span>
            </button>
            {hasCopiedAttributes && (
              <button
                className="context-menu-item"
                onClick={() => {
                  setClipMenu(null);
                  onPasteAttributes();
                }}
              >
                <span>วาง Attributes</span>
                <span className="kbd">⌥⌘V</span>
              </button>
            )}
            {hasCopiedAttributes && onPasteColor && (menuClip.type === 'video' || menuClip.type === 'image') && (
              <button
                className="context-menu-item"
                onClick={() => {
                  setClipMenu(null);
                  onPasteColor();
                }}
              >
                <span>วางเฉพาะสี</span>
                <span className="kbd">⌥⇧⌘V</span>
              </button>
            )}
            {(menuClip.type === 'video' || menuClip.type === 'image') && onCopyTransform && (
              <>
                <div className="context-menu-divider" />
                <div style={{ fontSize: 10, color: '#8fb4ff', padding: '4px 10px 2px', letterSpacing: 0.4 }}>
                  ตำแหน่ง · ซูม · องศา
                </div>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    setClipMenu(null);
                    onCopyTransform(menuClip.id);
                  }}
                >
                  <span>ใช้คลิปนี้เป็นต้นแบบตำแหน่ง/ซูม/องศา</span>
                </button>
                {onPasteTransform && copiedTransformLabel && aiIds.length > 0 && (
                  <button
                    className="context-menu-item"
                    onClick={() => {
                      setClipMenu(null);
                      onPasteTransform(aiIds);
                    }}
                    title={`ต้นแบบ: ${copiedTransformLabel}`}
                  >
                    <span>จับคู่ตำแหน่ง/ซูม/องศาให้คลิปที่เลือก ({aiIds.length})</span>
                  </button>
                )}
              </>
            )}
            {(onAiColorMatch || onAiCrop || onAiSubtitles) && (menuClip.type === 'video' || menuClip.type === 'audio') && (
              <>
                <div className="context-menu-divider" />
                <div style={{ fontSize: 10, color: '#8fb4ff', padding: '4px 10px 2px', letterSpacing: 0.4 }}>AI LOCAL</div>
                {menuClip.type === 'video' && onAiColorMatch && (
                  <button
                    className="context-menu-item"
                    onClick={() => {
                      setClipMenu(null);
                      onAiColorMatch('reference', [menuClip.id]);
                    }}
                  >
                    <span>ใช้คลิปนี้เป็นต้นแบบสี…</span>
                  </button>
                )}
                {menuClip.type === 'video' && onAiColorMatch && aiIds.length > 0 && (
                  <button
                    className="context-menu-item"
                    onClick={() => {
                      setClipMenu(null);
                      onAiColorMatch('target', aiIds);
                    }}
                  >
                    <span>จับคู่สีให้คลิปที่เลือก ({aiIds.length})…</span>
                  </button>
                )}
                {menuClip.type === 'video' && onAiCrop && aiIds.length > 0 && (
                  <button
                    className="context-menu-item"
                    onClick={() => {
                      setClipMenu(null);
                      onAiCrop(aiIds);
                    }}
                  >
                    <span>Crop เต็มเฟรม ({aiIds.length})</span>
                  </button>
                )}
                {onAiSubtitles && (
                  <button
                    className="context-menu-item"
                    onClick={() => {
                      setClipMenu(null);
                      onAiSubtitles(menuClip.id);
                    }}
                  >
                    <span>ถอดเสียงคลิปนี้เป็นซับ…</span>
                  </button>
                )}
              </>
            )}
            <div className="context-menu-divider" />
            {(() => {
              const linkIds = selectedClipIds.includes(menuClip.id) ? selectedClipIds : [menuClip.id];
              const linkSel = clips.filter((c) => linkIds.includes(c.id));
              const groups = new Set(linkSel.map((c) => c.linkId ?? `solo:${c.id}`));
              if (linkSel.length < 2 || groups.size < 2) return null;
              return (
                <button
                  className="context-menu-item"
                  onClick={() => {
                    setClipMenu(null);
                    onLinkClips(linkIds);
                  }}
                >
                  <span>Link (ลิงค์ภาพกับเสียง · {linkSel.length} คลิป)</span>
                  <span className="kbd">⌘L</span>
                </button>
              );
            })()}
            {menuClip.linkId && (
              <button
                className="context-menu-item"
                onClick={() => {
                  setClipMenu(null);
                  onUnlinkClips([menuClip.id]);
                }}
              >
                <span>Unlink (แยกภาพกับเสียง)</span>
                <span className="kbd">⌘L</span>
              </button>
            )}
            {(menuClip.linkId || menuClip.type === 'audio') && (
              <button
                className="context-menu-item"
                onClick={() => {
                  setClipMenu(null);
                  onDeleteLinkedAudio([menuClip.id]);
                }}
              >
                <span>ลบเฉพาะเสียง (Delete Audio)</span>
                <span className="kbd">⌥⌫</span>
              </button>
            )}
            <button
              className="context-menu-item"
              onClick={() => {
                setClipMenu(null);
                onDeleteSelected(true);
              }}
            >
              <span>ลบแล้วดึงคลิปต่อ (Ripple)</span>
              <span className="kbd">{rippleDeleteMode ? 'Del' : '⇧Del'}</span>
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                setClipMenu(null);
                onDeleteSelected(false);
              }}
            >
              <span>ลบแบบเว้นช่องว่าง</span>
              <span className="kbd">{rippleDeleteMode ? '⇧Del' : 'Del'}</span>
            </button>
          </div>
        );
      })()}

      {/* Floating Rubber-Band Level Readout */}
      {rubberReadout && (
        <div
          className="rubber-readout-pill"
          style={{ left: rubberReadout.x, top: rubberReadout.y }}
        >
          {rubberReadout.label}
        </div>
      )}

      {/* Gap Context Menu (Right-click on gap) */}
      {gapMenu && (
        <div
          className="context-menu"
          style={{
            left: Math.max(8, Math.min(gapMenu.x, window.innerWidth - 260)),
            top: Math.max(8, Math.min(gapMenu.y, window.innerHeight - 54)),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            className="context-menu-item"
            onClick={() => {
              const target = gapMenu.gap;
              setGapMenu(null);
              onDeleteGap(target);
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Trash2 size={13} />
              ลบช่องว่างแทร็ก {gapMenu.trackName} (ดึงคลิปมาต่อ)
            </span>
            <span className="kbd">Del</span>
          </button>
        </div>
      )}
    </section>
  );
};
