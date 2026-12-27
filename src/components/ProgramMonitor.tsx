import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SAFE_ZONE_PRESETS, getSafeZonePreset, safeZoneFractions } from '../utils/safeZone';
import { cssFontFamily } from '../utils/textStyle';
import { resolveTitle, weightOf } from '../../shared/titleScene.mjs';
import { TitleView } from './TitleView';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Grid,
  ZoomIn,
  ZoomOut,
  Scan,
} from 'lucide-react';
import { ClipEffects, MediaAsset, SequenceSettings, TextStyle, TimelineClip, Track } from '../types/editor';
import { formatTimecode } from '../utils/timecode';
import { evaluateClipEffects, evaluateClipTransition } from '../utils/clipEvaluation';
import { colorChannels, feColorMatrixValues } from '../utils/colorMatrix';

const SAFE_CFG_KEY = 'cutpro.safeZone.v1';
function readSafeCfg(): { on: boolean; preset: string } {
  try {
    const raw = JSON.parse(localStorage.getItem(SAFE_CFG_KEY) || '{}');
    return { on: !!raw.on, preset: typeof raw.preset === 'string' ? raw.preset : 'shopee' };
  } catch {
    return { on: false, preset: 'shopee' };
  }
}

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
  selectedClipIds: string[];
  proxyEnabled?: boolean;
  mediaReloadKey?: number;
  watchOnly?: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onStepFrame: (deltaFrames: number) => void;
  onSetIn: () => void;
  onSetOut: () => void;
  onAddMarker: () => void;
  onSelectClip: (clipId: string) => void;
  onUpdateClipEffects: (clipId: string, patch: Partial<ClipEffects>) => void;
  onUpdateClipText: (clipId: string, patch: Partial<TextStyle>) => void;
  onCaptureHistory: () => void;
  onSetClipTransformAbsolute?: (clipId: string, patch: Partial<ClipEffects>) => void;
  /** วิดีโอทุกตัวบนจอขึ้นภาพของเวลานี้แล้ว */
  onSettled?: () => void;
}

/** สีเข้มจนอ่านไม่ออกบนพื้นมืด */
const isDark = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return r * 0.3 + g * 0.59 + b * 0.11 < 110;
};

/** โหลดช็อตถัดไปไว้ก่อนถึงคิวกี่วินาที: ฟุตเทจ 3K จาก NAS ใช้ 0.5–2 วิ กว่าภาพแรกจะขึ้น */
const AHEAD_SECONDS = 6;
/** ตัวเล่นบนจอพร้อมกันไม่เกินนี้ (รวมที่โหลดรอ): แต่ละตัวถือสายดาวน์โหลดไว้ 1 สาย เบราว์เซอร์เปิดได้ 6 สาย เหลือไว้ให้งานอื่น 1 สาย */
const MAX_PLAYERS = 5;

/** ตัวเล่นที่เลิกใช้ต้องปล่อยสายเอง ไม่อย่างนั้นเบราว์เซอร์ถือไว้อีกนาน แล้วช็อตหลัง ๆ โหลดไม่ได้เลย */
const releaseMedia = (el: HTMLMediaElement) => {
  if (el.isConnected) return;
  el.pause();
  el.removeAttribute('src');
  el.load();
};

const reloads = new WeakMap<HTMLMediaElement, number>();
/** สตรีมหลุดเพราะแอปเพิ่งอัปเดตหรือ NAS สะดุด: โหลดใหม่เอง เว้นห่างขึ้นทุกครั้ง · ไฟล์ที่เปิดไม่ได้จริงลอง 6 ครั้งแล้วเลิก */
const reloadMedia = (e: React.SyntheticEvent<HTMLMediaElement>) => {
  const el = e.currentTarget;
  const tries = reloads.get(el) ?? 0;
  if (tries >= 6) return;
  reloads.set(el, tries + 1);
  window.setTimeout(() => el.isConnected && el.load(), 500 * 2 ** tries);
};

const idle = () => {};
/** จอดูอย่างเดียว: ภาพและเสียงเหมือนจอหลักทุกอย่าง แต่ไม่มีแถบปุ่มและแก้คลิปบนจอไม่ได้ */
export const PreviewScreen: React.FC<
  Pick<ProgramMonitorProps, 'sequence' | 'tracks' | 'clips' | 'assets' | 'playhead' | 'timelineDuration' | 'isPlaying' | 'proxyEnabled'>
> = (props) => (
  <ProgramMonitor
    {...props}
    watchOnly
    playbackRate={1}
    inPoint={null}
    outPoint={null}
    selectedClipIds={[]}
    onTogglePlay={idle}
    onSeek={idle}
    onStepFrame={idle}
    onSetIn={idle}
    onSetOut={idle}
    onAddMarker={idle}
    onSelectClip={idle}
    onUpdateClipEffects={idle}
    onUpdateClipText={idle}
    onCaptureHistory={idle}
  />
);

// Crop: ตัดขอบเป็น % ของภาพจริง (ไม่ใช่กล่อง element ที่มีแถบดำจาก objectFit: contain)
function cropClipPath(
  ef: { cropLeft?: number; cropRight?: number; cropTop?: number; cropBottom?: number },
  asset: { width: number; height: number } | undefined,
  boxW: number,
  boxH: number
): string | undefined {
  const l = ef.cropLeft || 0;
  const r = ef.cropRight || 0;
  const t = ef.cropTop || 0;
  const b = ef.cropBottom || 0;
  if (l + r + t + b < 0.01) return undefined;
  const aw = asset?.width || boxW;
  const ah = asset?.height || boxH;
  const fit = Math.min(boxW / aw, boxH / ah);
  const cw = aw * fit;
  const ch = ah * fit;
  const ox = (boxW - cw) / 2;
  const oy = (boxH - ch) / 2;
  const px = (n: number) => `${n.toFixed(2)}px`;
  return `inset(${px(oy + (ch * t) / 100)} ${px(ox + (cw * r) / 100)} ${px(oy + (ch * b) / 100)} ${px(ox + (cw * l) / 100)})`;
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
  selectedClipIds,
  proxyEnabled = false,
  mediaReloadKey = 0,
  watchOnly = false,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onSetIn,
  onSetOut,
  onAddMarker,
  onSelectClip,
  onUpdateClipEffects,
  onUpdateClipText,
  onCaptureHistory,
  onSetClipTransformAbsolute,
  onSettled,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const selectionBoxRef = useRef<HTMLDivElement>(null);
  const textEditRef = useRef<HTMLTextAreaElement>(null);
  const [fitSize, setFitSize] = useState({ w: 640, h: 360 });
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [showOverflow, setShowOverflow] = useState<boolean>(true);
  const [showSafeMargins, setShowSafeMargins] = useState<boolean>(() => !watchOnly && readSafeCfg().on);
  const [safePresetId, setSafePresetId] = useState<string>(() => readSafeCfg().preset);
  const [unsafeTextIds, setUnsafeTextIds] = useState<string[]>([]);
  const canvasFrameRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (watchOnly) return;
    try {
      localStorage.setItem(SAFE_CFG_KEY, JSON.stringify({ on: showSafeMargins, preset: safePresetId }));
    } catch {
      /* ignore */
    }
  }, [watchOnly, showSafeMargins, safePresetId]);
  // ตรวจว่าข้อความชิ้นไหนล้นออกนอก Safe zone (วัดจากกล่องที่วาดจริงบนจอ)
  useLayoutEffect(() => {
    const frame = canvasFrameRef.current;
    const next: string[] = [];
    if (frame && showSafeMargins && sequence.height > sequence.width) {
      const fr = frame.getBoundingClientRect();
      const f = safeZoneFractions(getSafeZonePreset(safePresetId));
      const safeL = fr.left + fr.width * f.left;
      const safeR = fr.right - fr.width * f.right;
      const safeT = fr.top + fr.height * f.top;
      const safeB = fr.bottom - fr.height * f.bottom;
      frame.querySelectorAll<HTMLElement>('[data-safe-text]').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        const tol = 1;
        if (r.left < safeL - tol || r.right > safeR + tol || r.top < safeT - tol || r.bottom > safeB + tol) {
          if (el.dataset.safeText) next.push(el.dataset.safeText);
        }
      });
    }
    setUnsafeTextIds((prev) =>
      prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next
    );
  });
  const [dragGuides, setDragGuides] = useState<{ snapX: boolean; snapY: boolean } | null>(null);
  const [editingTextClipId, setEditingTextClipId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<string>('');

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
      setFitSize({ w: Math.floor(w), h: Math.floor(h) });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [sequence.width, sequence.height]);

  const stageSize = {
    w: Math.max(60, Math.round(fitSize.w * previewZoom)),
    h: Math.max(60, Math.round(fitSize.h * previewZoom)),
  };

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

  // คลิปที่กำลังจะถึง: วางไว้บนจอแบบซ่อน โหลดและเลื่อนไปที่จุดเริ่มรอ พอถึงจุดตัดภาพกับเสียงจึงมาทันที
  const isPlayer = (c: TimelineClip) => (c.type === 'video' || c.type === 'audio') && Boolean(assets[c.assetId]) && assets[c.assetId].mediaType !== 'image';
  // เสียงจากไฟล์เดียวกันบนแทร็กเดียวกันใช้ตัวเล่นเดิมต่อ จึงไม่ต้องมีอีกตัว
  const playerOf = (c: TimelineClip) => (c.type === 'audio' ? `${c.trackId}_${c.assetId}_${Math.round(c.effects.denoise || 0)}` : c.id);
  const aheadClips = (() => {
    if (!isPlaying || playbackRate <= 0) return [];
    const players = new Set([...activeVisualClips, ...activeAudioClips].filter(isPlayer).map(playerOf));
    const next = clips
      .filter((c) => {
        if (!c.enabled || !isPlayer(c) || c.startTime <= playhead || c.startTime > playhead + AHEAD_SECONDS * playbackRate) return false;
        const tr = trackMap.get(c.trackId);
        return Boolean(tr && !tr.muted && tr.type === c.type && !(c.type === 'audio' && anyAudioSolo && !tr.solo));
      })
      .sort((a, b) => a.startTime - b.startTime || (a.type === 'video' ? 0 : 1) - (b.type === 'video' ? 0 : 1));
    const out: TimelineClip[] = [];
    for (const c of next) {
      if (players.size >= MAX_PLAYERS) break;
      if (players.has(playerOf(c))) continue;
      players.add(playerOf(c));
      out.push(c);
    }
    return out;
  })();
  const aheadVisualClips = aheadClips.filter((c) => c.type === 'video');
  const aheadAudioClips = aheadClips.filter((c) => c.type === 'audio');
  // เรียงตามแทร็กแล้วตามเวลาเสมอ ตัวเล่นที่เล่นอยู่จึงไม่ถูกย้ายที่ตอนช็อตถัดไปขึ้น
  const mountedVisualClips = [...activeVisualClips, ...aheadVisualClips].sort(
    (a, b) => (trackMap.get(a.trackId)?.order ?? 0) - (trackMap.get(b.trackId)?.order ?? 0) || a.startTime - b.startTime
  );

  // เลื่อนไปจุดใหม่ครั้งล่าสุดใช้กี่วินาที: ครั้งต่อไปเล็งล่วงหน้าเท่านั้น ภาพจึงตามเสียงทันแม้ไฟล์โหลดช้า
  const jumpsRef = useRef(new WeakMap<HTMLMediaElement, { from: number; took: number }>());
  // หยุดอยู่แล้วลากหาภาพ: รอภาพก่อนหน้าขึ้นก่อนค่อยไปจุดล่าสุด (to) สั่งใหม่ทุกครั้งที่เมาส์ขยับ ภาพจะขึ้นแค่ 3-5 ครั้งต่อวินาที
  const restsRef = useRef(new WeakMap<HTMLMediaElement, { to: number; asked?: number }>());
  const rest = (el: HTMLMediaElement, to: number) => {
    const go = !el.seeking && Math.abs(el.currentTime - to) > 0.0005;
    restsRef.current.set(el, { to, asked: go ? to : restsRef.current.get(el)?.asked });
    if (go) el.currentTime = to;
  };
  const jump = (el: HTMLMediaElement, to: number, rate: number) => {
    const took = jumpsRef.current.get(el)?.took ?? 0;
    jumpsRef.current.set(el, { from: performance.now(), took });
    el.currentTime = to + took * rate;
  };
  const onJumped = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const el = e.currentTarget;
    const last = jumpsRef.current.get(el);
    if (last?.from) last.took = Math.min(2, (performance.now() - last.from) / 1000);
    if (last) last.from = 0;
    const resting = restsRef.current.get(el);
    if (resting && resting.to !== resting.asked) rest(el, resting.to);
  };
  /** รู้ความยาวไฟล์แล้ว: ไปที่จุดที่ต้องเล่น คลิปที่ยังไม่ถึงคิวหยุดรอที่ภาพแรกของช็อต */
  const placeMedia = (el: HTMLMediaElement, clip: TimelineClip) => {
    const speed = clip.effects.speed || 1;
    const desiredTime = Math.max(0, clip.sourceStart + Math.max(0, playhead - clip.startTime) * speed);
    try {
      if (Number.isFinite(desiredTime)) jump(el, desiredTime, 0);
    } catch {}
    if (isPlaying && playbackRate > 0 && playhead >= clip.startTime) {
      el.play().catch(() => {});
    }
  };

  const playersRef = useRef(new Set<HTMLMediaElement>());
  useEffect(() => {
    const now = new Set(mediaElsRef.current.values());
    playersRef.current.forEach((el) => !now.has(el) && releaseMedia(el));
    playersRef.current = now;
  });
  useEffect(() => () => playersRef.current.forEach(releaseMedia), []);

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
      const evalEf = evaluateClipEffects(clip, localElapsed);
      const effMuted = Boolean(clip.effects.muted || tr?.muted || mutedBySolo || playbackRate < 0);
      el.muted = effMuted;
      el.volume = Math.min(1, Math.max(0, ((evalEf.volume ?? 100) / 100) * fadeMul));

      const rate = Math.max(0.25, Math.min(4, Math.abs(playbackRate) * speed));
      if (Math.abs(el.playbackRate - rate) > 0.01) {
        try {
          el.playbackRate = rate;
        } catch {}
      }

      // Drift correction
      const drift = Math.abs(el.currentTime - desiredTime);
      if (isPlaying && playbackRate > 0) restsRef.current.delete(el);
      if (!isPlaying || playbackRate < 0) {
        try {
          if (Number.isFinite(desiredTime)) rest(el, desiredTime);
        } catch {}
      } else if (drift > 0.28 && !el.seeking && el.readyState > 0) {
        // รอให้เลื่อนครั้งก่อนเสร็จก่อนเสมอ สั่งซ้ำทุกเฟรมแล้วภาพจะไม่ขึ้นเลย
        try {
          if (Number.isFinite(desiredTime)) jump(el, desiredTime, rate);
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

  const checkSettled = () => {
    const onTheWay = (el?: HTMLMediaElement) => el && (el.seeking || el.readyState < 2);
    if (onSettled && !activeVisualClips.some((c) => onTheWay(mediaElsRef.current.get(c.id)))) onSettled();
  };
  useEffect(checkSettled);

  const scaleFactorX = stageSize.w / sequence.width;
  const scaleFactorY = stageSize.h / sequence.height;
  const isVertical = sequence.height > sequence.width;

  const startDragVisualClip = (e: React.MouseEvent, clip: TimelineClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelectClip(clip.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const origPosX = clip.effects.posX;
    const origPosY = clip.effects.posY;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 3) {
        moved = true;
        onCaptureHistory();
      }
      if (!moved) return;
      let nextX = Math.round(origPosX + dx / scaleFactorX);
      let nextY = Math.round(origPosY + dy / scaleFactorY);
      const snapX = !ev.shiftKey && Math.abs(nextX) <= 8;
      const snapY = !ev.shiftKey && Math.abs(nextY) <= 8;
      if (snapX) nextX = 0;
      if (snapY) nextY = 0;
      setDragGuides({ snapX, snapY });
      onUpdateClipEffects(clip.id, {
        posX: Math.max(-3840, Math.min(3840, nextX)),
        posY: Math.max(-3840, Math.min(3840, nextY)),
      });
    };
    const onUp = () => {
      setDragGuides(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startScaleVisualClip = (e: React.MouseEvent, clip: TimelineClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onCaptureHistory();
    const startX = e.clientX;
    const startY = e.clientY;
    const origScale = clip.effects.scale;

    const onMove = (ev: MouseEvent) => {
      const delta = (ev.clientX - startX + (ev.clientY - startY)) * 0.45;
      const nextScale = Math.round(Math.max(10, Math.min(400, origScale + delta)));
      onUpdateClipEffects(clip.id, { scale: nextScale });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startCornerScaleVisualClip = (e: React.MouseEvent, clip: TimelineClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const boxEl = selectionBoxRef.current;
    if (!boxEl) {
      startScaleVisualClip(e, clip);
      return;
    }
    onCaptureHistory();
    const rect = boxEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const startDist = Math.max(10, Math.hypot(e.clientX - cx, e.clientY - cy));
    const origScale = clip.effects.scale;

    const onMove = (ev: MouseEvent) => {
      const curDist = Math.hypot(ev.clientX - cx, ev.clientY - cy);
      const nextScale = Math.round(Math.max(10, Math.min(400, origScale * (curDist / startDist))));
      onUpdateClipEffects(clip.id, { scale: nextScale });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // หมุนคลิป: ลากจุดกลมด้านบนกรอบ (Shift = ทีละ 15°) — ค่าปกติละเอียด 0.1°
  const normDeg = (d: number) => {
    let v = ((d + 180) % 360 + 360) % 360 - 180;
    if (Object.is(v, -0)) v = 0;
    return Math.round(v * 10) / 10;
  };
  const startRotateVisualClip = (e: React.MouseEvent, clip: TimelineClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const boxEl = selectionBoxRef.current;
    if (!boxEl) return;
    onCaptureHistory();
    const rect = boxEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const a0 = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    const orig = clip.effects.rotation || 0;
    const move = (ev: MouseEvent) => {
      const a = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI;
      let next = orig + (a - a0);
      if (ev.shiftKey) next = Math.round(next / 15) * 15;
      onUpdateClipEffects(clip.id, { rotation: normDeg(next) });
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'grabbing';
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const getVisualClipBaseBox = (clip: TimelineClip) => {
    const asset = assets[clip.assetId];
    const stageRatio = stageSize.w / stageSize.h;
    const assetRatio =
      asset && asset.width > 0 && asset.height > 0 ? asset.width / asset.height : stageRatio;
    if (assetRatio > stageRatio) {
      return { baseW: stageSize.w, baseH: stageSize.w / assetRatio };
    }
    return { baseW: stageSize.h * assetRatio, baseH: stageSize.h };
  };

  // นับเฉพาะคลิปภาพ (ไม่นับเสียงที่ลิงก์ติดมา) — เลือกวิดีโอ+เสียงคู่กันก็จับกรอบหมุน/ย่อขยายได้
  const selectedVisualIds = selectedClipIds.filter((id) => activeVisualClips.some((c) => c.id === id));
  const selectedVisibleClip =
    selectedVisualIds.length === 1 && selectedClipIds.length <= 2
      ? activeVisualClips.find((c) => c.id === selectedVisualIds[0]) || null
      : null;

  const usingProxyNow =
    proxyEnabled &&
    activeVisualClips.some((c) => c.type === 'video' && Boolean(assets[c.assetId]?.proxyUrl));

  const selectedVisualInfo = (() => {
    if (!selectedVisibleClip || isPlaying || selectedVisibleClip.type === 'text') return null;
    const localElapsed = Math.max(0, playhead - selectedVisibleClip.startTime);
    const ef = evaluateClipEffects(selectedVisibleClip, localElapsed);
    const trFx = evaluateClipTransition(selectedVisibleClip, localElapsed, sequence.width);
    const { baseW, baseH } = getVisualClipBaseBox(selectedVisibleClip);
    const boxW = baseW * (ef.scale / 100);
    const boxH = baseH * (ef.scale / 100);
    const centerX = stageSize.w / 2 + (ef.posX + trFx.slideX) * scaleFactorX;
    const centerY = stageSize.h / 2 + ef.posY * scaleFactorY;
    const fillScale = Math.min(
      400,
      Math.max(100, Math.round(Math.max(stageSize.w / baseW, stageSize.h / baseH) * 100))
    );
    return {
      clip: selectedVisibleClip,
      ef,
      boxW,
      boxH,
      left: centerX - boxW / 2,
      top: centerY - boxH / 2,
      fillScale,
    };
  })();

  // Fill / Fit / Reset = ค่าแน่นอน: ล้าง keyframe ของค่านั้นด้วย (ไม่งั้น keyframe จะทับค่าที่ตั้ง)
  const setAbsolute = (clipId: string, patch: Partial<ClipEffects>) =>
    onSetClipTransformAbsolute ? onSetClipTransformAbsolute(clipId, patch) : onUpdateClipEffects(clipId, patch);

  const hudEf = selectedVisibleClip
    ? evaluateClipEffects(selectedVisibleClip, Math.max(0, playhead - selectedVisibleClip.startTime))
    : null;
  const hasTransformKf = !!(
    selectedVisibleClip?.keyframes?.scale?.length ||
    selectedVisibleClip?.keyframes?.posX?.length ||
    selectedVisibleClip?.keyframes?.posY?.length
  );

  const overflowVisible = showOverflow && !isPlaying && !watchOnly;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
        <div
          className="monitor-stage"
          style={watchOnly ? { pointerEvents: 'none' } : undefined}
          ref={stageRef}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.1 : -0.1;
              setPreviewZoom((z) => Math.max(0.25, Math.min(2, Number((z + delta).toFixed(2)))));
            }
          }}
        >
          <div
            style={{
              position: 'relative',
              width: stageSize.w,
              height: stageSize.h,
              flexShrink: 0,
              margin: 'auto',
            }}
          >
            <div
              className="monitor-canvas-frame"
              ref={canvasFrameRef}
              style={{
                width: stageSize.w,
                height: stageSize.h,
                overflow: overflowVisible ? 'visible' : 'hidden',
              }}
            >
          {mountedVisualClips.map((clip) => {
            const zIdx = activeVisualClips.indexOf(clip);
            const localElapsed = Math.max(0, playhead - clip.startTime);
            const ef = evaluateClipEffects(clip, localElapsed);
            const trFx = evaluateClipTransition(clip, localElapsed, sequence.width);
            const tx = (ef.posX + trFx.slideX) * scaleFactorX;
            const ty = ef.posY * scaleFactorY;
            const transform = `translate(${tx}px, ${ty}px) scale(${ef.scale / 100}) rotate(${ef.rotation}deg)`;
            const cmx = clip.type === 'video' || clip.type === 'image' ? colorChannels(ef) : null;
            const cmId = `cm_${clip.id.replace(/[^\w-]/g, '')}`;
            const blurPx = clip.type === 'video' || clip.type === 'image' ? (ef.blur || 0) * scaleFactorY : 0;
            const filter = `${cmx ? `url(#${cmId}) ` : ''}brightness(${ef.brightness}%) contrast(${ef.contrast}%) saturate(${ef.saturation}%) hue-rotate(${ef.hue}deg)${blurPx > 0.05 ? ` blur(${blurPx.toFixed(2)}px)` : ''}`;
            const clipPath = cropClipPath(ef, assets[clip.assetId], stageSize.w, stageSize.h);
            const opacity = Math.max(0, Math.min(1, (ef.opacity / 100) * trFx.opacityMul));
            const isSelected = selectedClipIds.includes(clip.id);

            const cmSvg = cmx ? (
              <svg key={`${cmId}_svg`} width={0} height={0} style={{ position: 'absolute' }} aria-hidden>
                <filter id={cmId} colorInterpolationFilters="sRGB">
                  <feColorMatrix type="matrix" values={feColorMatrixValues(cmx)} />
                </filter>
              </svg>
            ) : null;

            const dipLayer =
              zIdx >= 0 && trFx.dipColor && trFx.dipAmount > 0.005 ? (
                <div
                  key={`${clip.id}_dip`}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: trFx.dipColor,
                    opacity: trFx.dipAmount,
                    zIndex: zIdx + 1, // เท่ากับคลิป แต่ตามหลังใน DOM จึงทับคลิปนี้และทุกชั้นใต้ลงไป (zIndex เป็นทศนิยมไม่ได้)
                    pointerEvents: 'none',
                  }}
                />
              ) : null;

            if (clip.type === 'text') {
              const txt = clip.textStyle;
              const isEditingThis = editingTextClipId === clip.id && !isPlaying;
              const { fontSize, fontFamily, fontWeight, color, bgEnabled, bgColor, italic, align } = resolveTitle(txt, sequence);
              // พิมพ์ในช่องธรรมดา หน้าตาจริงขึ้นตอนพิมพ์เสร็จ ตัวใหญ่มากย่อลงให้เห็นทั้งประโยค
              const fontSizePx = Math.max(10, Math.min(fontSize * scaleFactorY, Math.min(stageSize.w, stageSize.h) * 0.1));
              const darkInk = !bgEnabled && isDark(color);
              const lines = editingDraft.split('\n');
              const longestLineLen = lines.reduce((m, l) => Math.max(m, l.length), 6);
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
                    zIndex: isEditingThis ? 70 : zIdx + 1,
                    opacity,
                    transform,
                  }}
                >
                  {isEditingThis ? (
                    <textarea
                      ref={textEditRef}
                      autoFocus
                      value={editingDraft}
                      rows={lines.length}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditingDraft(val);
                        onUpdateClipText(clip.id, { content: val });
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
                          e.preventDefault();
                          setEditingTextClipId(null);
                        }
                      }}
                      onBlur={() => setEditingTextClipId(null)}
                      style={{
                        fontSize: fontSizePx,
                        color,
                        fontWeight: weightOf(fontWeight),
                        fontFamily: cssFontFamily(fontFamily),
                        fontStyle: italic ? 'italic' : 'normal',
                        background: bgEnabled ? `${bgColor}c8` : darkInk ? 'rgba(255, 255, 255, 0.8)' : 'rgba(0, 0, 0, 0.35)',
                        padding: '0.15em 0.5em',
                        borderRadius: 4,
                        textShadow: darkInk ? 'none' : '0 2px 6px rgba(0,0,0,0.85)',
                        textAlign: align,
                        lineHeight: 1.35,
                        pointerEvents: 'auto',
                        outline: '2px solid #38bdf8',
                        outlineOffset: 3,
                        border: 'none',
                        resize: 'none',
                        overflow: 'hidden',
                        width: Math.min(stageSize.w * 0.92, Math.max(140, longestLineLen * fontSizePx * 0.65 + 48)),
                        minWidth: 120,
                      }}
                    />
                  ) : (
                    <TitleView
                      text={txt}
                      frame={sequence}
                      scale={scaleFactorY}
                      zoom={ef.scale / 100}
                      time={localElapsed}
                      duration={clip.duration}
                      tint={trFx.dipColor ? { color: trFx.dipColor, amount: trFx.dipAmount } : undefined}
                      clipId={clip.id}
                      staging={isSelected && !isPlaying && !watchOnly}
                      onMouseDown={(e) => startDragVisualClip(e, clip)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                        onCaptureHistory();
                        setEditingDraft(txt?.content || '');
                        setEditingTextClipId(clip.id);
                        window.setTimeout(() => {
                          textEditRef.current?.focus();
                          textEditRef.current?.select();
                        }, 0);
                      }}
                      title="คลิกและลากเพื่อย้ายตำแหน่ง · ดับเบิ้ลคลิกเพื่อแก้ไขข้อความ"
                      data-safe-text={clip.id}
                      style={{
                        pointerEvents: 'auto',
                        cursor: 'move',
                        outline: unsafeTextIds.includes(clip.id)
                          ? `1.5px ${isSelected ? 'dashed' : 'solid'} rgba(239, 68, 68, 0.95)`
                          : isSelected
                            ? '1.5px dashed var(--accent)'
                            : 'none',
                        outlineOffset: 4,
                      }}
                    />
                  )}
                </div>
              );
            }

            const asset = assets[clip.assetId];
            if (!asset) return null;
            const baseUrl =
              clip.type === 'video' && proxyEnabled && asset.proxyUrl
                ? asset.proxyUrl
                : asset.streamUrl;
            const mediaSrc =
              mediaReloadKey > 0
                ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}_r=${mediaReloadKey}`
                : baseUrl;

            // ดูจากไฟล์ ไม่ใช่ชนิดของคลิป: โปรเจกต์ที่สคริปต์เขียนมักใส่รูปภาพเป็นคลิป video
            if (asset.mediaType === 'image') {
              return (
                <React.Fragment key={`${clip.id}_${mediaReloadKey}`}>
                  <img
                    src={mediaSrc}
                    alt={clip.name}
                    draggable={false}
                    onMouseDown={(e) => startDragVisualClip(e, clip)}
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
                      clipPath,
                      cursor: 'move',
                    }}
                  />
                  {dipLayer}
                {cmSvg}
                </React.Fragment>
              );
            }

            return (
              <React.Fragment key={`${clip.id}_${mediaReloadKey}_${proxyEnabled && asset.proxyUrl ? 'px' : 'orig'}`}>
                <video
                  ref={(el) => {
                    if (el) mediaElsRef.current.set(clip.id, el);
                    else mediaElsRef.current.delete(clip.id);
                  }}
                  src={mediaSrc}
                  playsInline
                  preload="auto"
                  onMouseDown={(e) => startDragVisualClip(e, clip)}
                  onLoadedMetadata={(e) => placeMedia(e.currentTarget, clip)}
                  onSeeked={(e) => {
                    onJumped(e);
                    checkSettled();
                  }}
                  onCanPlay={checkSettled}
                  onError={reloadMedia}
                  style={{
                    visibility: zIdx < 0 ? 'hidden' : undefined,
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    zIndex: zIdx + 1,
                    opacity,
                    transform,
                    filter,
                    clipPath,
                    cursor: isSelected ? 'move' : 'default',
                  }}
                />
                {dipLayer}
                {cmSvg}
              </React.Fragment>
            );
          })}

          {/* Hidden audio elements for active A1/A2 clips */}
          {[...activeAudioClips, ...aheadAudioClips].sort((a, b) => a.startTime - b.startTime).map((clip) => {
            const asset = assets[clip.assetId];
            if (!asset) return null;
            const dn = Math.round(clip.effects.denoise || 0);
            const baseUrl =
              dn > 0
                ? `/api/denoised-audio?path=${encodeURIComponent(asset.path)}&level=${dn}`
                : proxyEnabled && asset.proxyUrl
                ? asset.proxyUrl
                : asset.streamUrl;
            const mediaSrc =
              mediaReloadKey > 0
                ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}_r=${mediaReloadKey}`
                : baseUrl;
            return (
              <audio
                key={`${clip.trackId}_${clip.assetId}_${mediaReloadKey}_${dn > 0 ? `dn${dn}` : proxyEnabled && asset.proxyUrl ? 'px' : 'orig'}`}
                ref={(el) => {
                  if (el) mediaElsRef.current.set(clip.id, el);
                  else mediaElsRef.current.delete(clip.id);
                }}
                src={mediaSrc}
                preload="auto"
                onLoadedMetadata={(e) => placeMedia(e.currentTarget, clip)}
                onSeeked={onJumped}
                onError={reloadMedia}
              />
            );
          })}

          {/* Safe Margins Overlay (9:16 Shopee/TikTok vs 16:9 YouTube) */}
          {showSafeMargins && (
            isVertical ? (() => {
              const sp = getSafeZonePreset(safePresetId);
              const f = safeZoneFractions(sp);
              const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
              const band: React.CSSProperties = {
                position: 'absolute',
                background: 'rgba(239, 68, 68, 0.16)',
                pointerEvents: 'none',
                zIndex: 50,
              };
              const edge = '1px dashed rgba(248, 113, 113, 0.7)';
              return (
                <>
                  <div style={{ ...band, top: 0, left: 0, right: 0, height: pct(f.top), borderBottom: edge }} />
                  <div
                    style={{
                      ...band,
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: pct(f.bottom),
                      background: 'rgba(239, 68, 68, 0.2)',
                      borderTop: '1px dashed rgba(248, 113, 113, 0.85)',
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'center',
                      paddingTop: 4,
                      fontSize: 9.5,
                      color: '#fecaca',
                      textAlign: 'center',
                    }}
                  >
                    {sp.label}: {sp.bottomNote}
                  </div>
                  <div style={{ ...band, top: pct(f.top), bottom: pct(f.bottom), right: 0, width: pct(f.right), borderLeft: edge }} />
                  <div style={{ ...band, top: pct(f.top), bottom: pct(f.bottom), left: 0, width: pct(f.left), borderRight: edge }} />
                  <div
                    style={{
                      position: 'absolute',
                      top: pct(f.top),
                      bottom: pct(f.bottom),
                      left: pct(f.left),
                      right: pct(f.right),
                      border: '1px dashed rgba(74, 222, 128, 0.75)',
                      pointerEvents: 'none',
                      zIndex: 50,
                    }}
                  />
                  {unsafeTextIds.length > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        top: pct(f.top),
                        left: 0,
                        right: 0,
                        display: 'flex',
                        justifyContent: 'center',
                        pointerEvents: 'none',
                        zIndex: 51,
                      }}
                    >
                      <span
                        style={{
                          marginTop: 4,
                          background: 'rgba(220, 38, 38, 0.92)',
                          color: '#fff',
                          fontSize: 10.5,
                          padding: '2px 8px',
                          borderRadius: 4,
                        }}
                      >
                        ⚠ ข้อความ {unsafeTextIds.length} ชิ้นล้นพื้นที่ปลอดภัย
                      </span>
                    </div>
                  )}
                </>
              );
            })() : (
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
                    border: '1px dashed rgba(45,140,235,0.6)',
                    pointerEvents: 'none',
                    zIndex: 50,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: '10%',
                    right: '10%',
                    bottom: '8%',
                    height: '14%',
                    border: '1px dashed rgba(74, 222, 128, 0.65)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 9.5,
                    color: 'rgba(187, 247, 208, 0.85)',
                    pointerEvents: 'none',
                    zIndex: 50,
                  }}
                >
                  YouTube Subtitle Safe Zone
                </div>
              </>
            )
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
            {/* Dimmed overflow matte outside export frame */}
            {overflowVisible && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  boxShadow: '0 0 0 9999px rgba(10, 10, 10, 0.74)',
                  border: '1px solid rgba(255, 255, 255, 0.35)',
                  pointerEvents: 'none',
                  zIndex: 45,
                }}
              />
            )}
          </div>

          {/* Center snap guides while dragging */}
          {dragGuides?.snapX && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: '50%',
                width: 1,
                background: 'rgba(56, 189, 248, 0.85)',
                pointerEvents: 'none',
                zIndex: 54,
              }}
            />
          )}
          {dragGuides?.snapY && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: '50%',
                height: 1,
                background: 'rgba(56, 189, 248, 0.85)',
                pointerEvents: 'none',
                zIndex: 54,
              }}
            />
          )}

          {/* Interactive Transform Bounding Box + Corner Resize Handles */}
          {selectedVisualInfo && (
            <div
              ref={selectionBoxRef}
              className="monitor-transform-box"
              style={{
                left: selectedVisualInfo.left,
                top: selectedVisualInfo.top,
                width: selectedVisualInfo.boxW,
                height: selectedVisualInfo.boxH,
                transform: `rotate(${selectedVisualInfo.ef.rotation}deg)`,
              }}
            >
              {(
                [
                  { key: 'nw', className: 'corner-nw', cursor: 'nwse-resize' },
                  { key: 'ne', className: 'corner-ne', cursor: 'nesw-resize' },
                  { key: 'sw', className: 'corner-sw', cursor: 'nesw-resize' },
                  { key: 'se', className: 'corner-se', cursor: 'nwse-resize' },
                ] as const
              ).map((corner) => (
                <div
                  key={corner.key}
                  className={`monitor-corner-handle ${corner.className}`}
                  style={{ cursor: corner.cursor }}
                  onMouseDown={(e) => startCornerScaleVisualClip(e, selectedVisualInfo.clip)}
                  title="ลากมุมเพื่อย่อ/ขยายคลิป"
                />
              ))}
              <div className="monitor-rotate-stem" />
              <div
                className="monitor-rotate-handle"
                onMouseDown={(e) => startRotateVisualClip(e, selectedVisualInfo.clip)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onCaptureHistory();
                  onUpdateClipEffects(selectedVisualInfo.clip.id, { rotation: 0 });
                }}
                title="ลากเพื่อหมุนคลิป (Shift = ทีละ 15°) · ดับเบิลคลิก = กลับเป็น 0°"
              />
            </div>
          )}
          </div>
        </div>

        {/* Direct-manipulation HUD bar for selected visible clip */}
        {selectedVisibleClip && !isPlaying && (
          <div className="monitor-direct-hud">
            <span>
              {selectedVisibleClip.name.slice(0, 18)} · X:{Math.round(hudEf?.posX ?? selectedVisibleClip.effects.posX)} Y:
              {Math.round(hudEf?.posY ?? selectedVisibleClip.effects.posY)} · {Math.round(hudEf?.scale ?? selectedVisibleClip.effects.scale)}%
              {hasTransformKf ? ' ◆' : ''}
            </span>
            {selectedVisualInfo && selectedVisualInfo.fillScale > 102 && (
              <>
                <button
                  className="monitor-hud-btn"
                  onClick={() => {
                    onCaptureHistory();
                    setAbsolute(selectedVisualInfo.clip.id, {
                      scale: selectedVisualInfo.fillScale,
                    });
                  }}
                  title={`ขยายให้เต็มเฟรม (${selectedVisualInfo.fillScale}%)`}
                >
                  Fill {selectedVisualInfo.fillScale}%
                </button>
                <button
                  className="monitor-hud-btn"
                  onClick={() => {
                    onCaptureHistory();
                    setAbsolute(selectedVisualInfo.clip.id, { scale: 100 });
                  }}
                  title="ย่อให้พอดีเฟรม (100%)"
                >
                  Fit
                </button>
              </>
            )}
            {(selectedVisibleClip.effects.posX !== 0 ||
              selectedVisibleClip.effects.posY !== 0 ||
              selectedVisibleClip.effects.scale !== 100 ||
              hasTransformKf) && (
              <button
                className="monitor-hud-btn"
                onClick={() => {
                  onCaptureHistory();
                  setAbsolute(selectedVisibleClip.id, { posX: 0, posY: 0, scale: 100 });
                }}
                title="รีเซ็ตตำแหน่งและขนาด"
              >
                Reset
              </button>
            )}
            {selectedVisibleClip.type !== 'text' && (
              <span className="monitor-hud-rotate">
                <button
                  className="monitor-hud-btn"
                  onClick={() => {
                    onCaptureHistory();
                    onUpdateClipEffects(selectedVisibleClip.id, { rotation: normDeg((selectedVisibleClip.effects.rotation || 0) - 0.5) });
                  }}
                  title="หมุนทวนเข็ม 0.5°"
                >
                  ↺
                </button>
                <span
                  className="monitor-hud-angle"
                  title="องศาการหมุน · ดับเบิลคลิก = 0°"
                  onDoubleClick={() => {
                    onCaptureHistory();
                    onUpdateClipEffects(selectedVisibleClip.id, { rotation: 0 });
                  }}
                >
                  {(selectedVisibleClip.effects.rotation || 0).toFixed(1)}°
                </span>
                <button
                  className="monitor-hud-btn"
                  onClick={() => {
                    onCaptureHistory();
                    onUpdateClipEffects(selectedVisibleClip.id, { rotation: normDeg((selectedVisibleClip.effects.rotation || 0) + 0.5) });
                  }}
                  title="หมุนตามเข็ม 0.5°"
                >
                  ↻
                </button>
                {Math.abs(selectedVisibleClip.effects.rotation || 0) > 0.05 && (
                  <button
                    className="monitor-hud-btn"
                    title="ขยายคลิปพอดีให้มุมภาพไม่มีขอบดำหลังหมุน"
                    onClick={() => {
                      const c = selectedVisibleClip;
                      const { baseW, baseH } = getVisualClipBaseBox(c);
                      const th = ((c.effects.rotation || 0) * Math.PI) / 180;
                      const cs = Math.abs(Math.cos(th));
                      const sn = Math.abs(Math.sin(th));
                      const W = stageSize.w;
                      const H = stageSize.h;
                      const need = Math.max((W * cs + H * sn) / baseW, (W * sn + H * cs) / baseH) * 100;
                      setAbsolute(c.id, { scale: Math.min(400, Math.ceil(need)) });
                    }}
                  >
                    กันขอบดำ
                  </button>
                )}
              </span>
            )}
            <button
              className="monitor-scale-handle"
              onMouseDown={(e) => startScaleVisualClip(e, selectedVisibleClip)}
              title="กดค้างแล้วลากเพื่อย่อ/ขยาย Scale"
            >
              ⤡ Scale
            </button>
          </div>
        )}

        {/* Proxy active badge */}
        {usingProxyNow && !watchOnly && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: 14,
              background: 'rgba(34, 197, 94, 0.85)',
              color: '#052e16',
              padding: '2px 7px',
              borderRadius: 4,
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: 0.3,
            }}
          >
            PROXY 720p
          </div>
        )}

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
      {!watchOnly && <div className="monitor-transport">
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

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div className="monitor-zoom-controls" title="ย่อ/ขยายกรอบพรีวิว (หรือ Ctrl/⌘ + Scroll)">
            <button
              className="btn-icon"
              onClick={() => setPreviewZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}
              title="ย่อกรอบพรีวิว"
              style={{ width: 24, height: 24 }}
            >
              <ZoomOut size={13} />
            </button>
            <select
              className="monitor-zoom-select"
              value={
                [0.35, 0.5, 0.75, 1, 1.25, 1.5, 2].includes(previewZoom)
                  ? String(previewZoom)
                  : 'custom'
              }
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isNaN(v)) setPreviewZoom(v);
              }}
              title="ขนาดกรอบพรีวิว"
            >
              {![0.35, 0.5, 0.75, 1, 1.25, 1.5, 2].includes(previewZoom) && (
                <option value="custom">{Math.round(previewZoom * 100)}%</option>
              )}
              <option value="0.35">35%</option>
              <option value="0.5">50%</option>
              <option value="0.75">75%</option>
              <option value="1">Fit</option>
              <option value="1.25">125%</option>
              <option value="1.5">150%</option>
              <option value="2">200%</option>
            </select>
            <button
              className="btn-icon"
              onClick={() => setPreviewZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
              title="ขยายกรอบพรีวิว"
              style={{ width: 24, height: 24 }}
            >
              <ZoomIn size={13} />
            </button>
          </div>
          <button
            className={`btn-icon ${showOverflow ? 'active' : ''}`}
            onClick={() => setShowOverflow((v) => !v)}
            title="แสดง/ซ่อนส่วนของคลิปที่ล้นนอกกรอบ Export"
          >
            <Scan size={14} />
          </button>
          <button
            className={`btn-icon ${showSafeMargins ? 'active' : ''}`}
            onClick={() => setShowSafeMargins((v) => !v)}
            title="แสดง/ซ่อน Safe zone (พื้นที่ที่ปุ่มและแคปชันของแพลตฟอร์มบัง)"
          >
            <Grid size={14} />
          </button>
          {showSafeMargins && isVertical && (
            <select
              className="monitor-zoom-select"
              value={getSafeZonePreset(safePresetId).id}
              onChange={(e) => setSafePresetId(e.target.value)}
              title="แพลตฟอร์มของ Safe zone (ค่าประมาณ)"
              style={{ width: 76 }}
            >
              {SAFE_ZONE_PRESETS.map((p) => (
                <option key={p.id} value={p.id} title={p.label}>
                  {p.short}
                </option>
              ))}
            </select>
          )}
          <span className="timecode-duration">{formatTimecode(timelineDuration, sequence.fps)}</span>
        </div>
      </div>}
    </div>
  );
};
