import { useState, useCallback, useRef, useEffect } from 'react';
import {
  ClipEffects,
  ClipKeyframes,
  ClipTransition,
  DEFAULT_EFFECTS,
  DEFAULT_TEXT_STYLE,
  EditorTool,
  INITIAL_TRACKS,
  Marker,
  MediaAsset,
  ProjectData,
  SequenceSettings,
  TextStyle,
  TimelineClip,
  TimelineGap,
  Track,
  TrackType,
} from '../types/editor';
import { uid } from '../utils/timecode';
import { closeTrackGap } from '../utils/timelineGaps';
import { Range, removeTimeRanges } from '../utils/silence';
import { evaluateClipEffects } from '../utils/clipEvaluation';
import { fillFactor } from '../utils/autoCrop';
import { JumpZoomOptions, applyJumpZoom } from '../utils/jumpZoom';
import type { OverlayItem } from '../utils/priceTag';
import { SrtCue } from '../utils/srt';
import { SubtitleLook, lookOf, subtitleTrack, textClip, titleTrack } from '../utils/subtitles';
import { cutMotion } from '../utils/textStyle';
import { TitleLook, dressTitles, fillTitles, newest, placeOf, titleName } from '../utils/titles';
import { tracksUp } from '../utils/tracks';
import { planProjectInsert } from '../utils/insertProject';
import { withNewPaths } from '../utils/relink';
import { addedByAi } from '../utils/transcript';
import { changedSinceOpened, getAutosaveId, getTabProjectPath, getTabProjectVersion, restoreTabProject, saveTabProject } from '../utils/tabStorage';

const COLOR_EFFECT_KEYS: (keyof ClipEffects)[] = [
  'brightness', 'contrast', 'saturation', 'hue',
  'temperature', 'tint', 'gainR', 'gainG', 'gainB', 'liftR', 'liftG', 'liftB',
];

/** แทร็กวิดีโอใหม่บนสุดของไทม์ไลน์ (ยังไม่ได้ใส่ลงไป) เรียงจากล่างขึ้นบน */
function newVideoTracks(tracks: Track[], count: number): Track[] {
  const existing = tracks.filter((t) => t.type === 'video' && t.order >= 0);
  const maxOrder = Math.max(-1, ...existing.map((t) => t.order));
  const created: Track[] = [];
  for (let i = 1; i <= count; i++) {
    let num = existing.length + i;
    while ([...tracks, ...created].some((t) => t.name === `V${num}`)) num += 1;
    created.push({ id: `v${num}_${uid('tr').slice(-4)}`, name: `V${num}`, type: 'video', order: maxOrder + i, muted: false, solo: false, locked: false });
  }
  return created;
}

interface Snapshot {
  tracks: Track[];
  clips: TimelineClip[];
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
  /** มีเฉพาะขั้นที่ทั้งไทม์ไลน์ถูกแทนที่ (เช่น Auto Draft) ย้อนแล้วขนาดภาพและไฟล์ต้องกลับมาด้วย */
  project?: Pick<ProjectData, 'sequence' | 'assets'>;
}

const MAX_HISTORY = 50;

function loadAutosave(): Partial<ProjectData> | null {
  try {
    const json = restoreTabProject();
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

function normalizeAssetPath(p: string): string {
  return p.trim().replace(/\/+$/, '');
}

function normalizeAssetName(name: string): string {
  return name.replace(/^\d{13}_/, '').trim().toLowerCase();
}

function findMatchingAssetId(
  existingAssets: Record<string, MediaAsset>,
  incoming: MediaAsset
): string | null {
  if (existingAssets[incoming.id]) return incoming.id;

  const incomingPath = normalizeAssetPath(incoming.path);
  const incomingName = normalizeAssetName(incoming.name);
  const list = Object.values(existingAssets);

  for (const existing of list) {
    if (normalizeAssetPath(existing.path) === incomingPath) {
      return existing.id;
    }
  }

  for (const existing of list) {
    if (
      existing.mediaType === incoming.mediaType &&
      normalizeAssetName(existing.name) === incomingName
    ) {
      return existing.id;
    }
  }

  return null;
}

// วางคลิปจาก Bin: แทร็กวิดีโอ Vn คู่กับแทร็กเสียง An (ลำดับเดียวกัน) — ถ้ายังไม่มี An จะสร้างให้
function resolveDropTracks(
  tracks: Track[],
  targetTrackId: string | undefined,
  isAudioAsset: boolean
): { mainTrackId: string; pairedAudioId: string; newTrack: Track | null } {
  const target = targetTrackId ? tracks.find((t) => t.id === targetTrackId) : undefined;
  const videoTracks = tracks.filter((t) => t.type === 'video');
  const audioTracks = tracks.filter((t) => t.type === 'audio');
  const order = target ? target.order : 0;
  const firstFreeAudio = audioTracks.filter((t) => !t.locked).sort((a, b) => a.order - b.order)[0];

  let newTrack: Track | null = null;
  let audioId: string;
  const sameOrderAudio = audioTracks.find((t) => t.order === order);
  if (target?.type === 'audio' && !target.locked) {
    audioId = target.id;
  } else if (sameOrderAudio && !sameOrderAudio.locked) {
    audioId = sameOrderAudio.id;
  } else if (!sameOrderAudio && target) {
    const maxOrder = audioTracks.reduce((m, t) => Math.max(m, t.order), -1);
    let num = audioTracks.length + 1;
    while (tracks.some((t) => t.name === `A${num}`)) num += 1;
    newTrack = {
      id: `a${num}_${uid('tr').slice(-4)}`,
      name: `A${num}`,
      type: 'audio',
      order: maxOrder + 1,
      muted: false,
      solo: false,
      locked: false,
    };
    audioId = newTrack.id;
  } else {
    audioId = firstFreeAudio?.id || audioTracks[0]?.id || 'a1';
  }

  let mainTrackId: string;
  if (isAudioAsset) {
    mainTrackId = audioId;
  } else if (target?.type === 'video') {
    mainTrackId = target.id;
  } else {
    const v = videoTracks.find((t) => t.order === order && !t.locked);
    mainTrackId = v?.id || tracksUp(tracks, 'video')[0]?.id || 'v1';
  }
  return { mainTrackId, pairedAudioId: audioId, newTrack };
}

function ensureLinkedAudioClips(
  clips: TimelineClip[],
  assets: Record<string, MediaAsset>,
  tracks: Track[]
): TimelineClip[] {
  const audioTracks = tracks.filter((t) => t.type === 'audio');
  if (audioTracks.length === 0) return clips;

  let changed = false;
  const nextClips = clips.map((c) => ({ ...c }));
  const addedAudio: TimelineClip[] = [];

  for (let i = 0; i < nextClips.length; i++) {
    const c = nextClips[i];
    if (c.type !== 'video' || c.linkId || c.effects?.muted) continue;
    const asset = c.assetId ? assets[c.assetId] : undefined;
    if (!asset || asset.hasAudio === false) continue;

    const hasExistingAudio = [...nextClips, ...addedAudio].some(
      (a) =>
        a.type === 'audio' &&
        a.assetId === c.assetId &&
        Math.abs(a.startTime - c.startTime) < 0.05
    );
    if (hasExistingAudio) continue;

    const cEnd = c.startTime + c.duration;
    const freeTrack =
      audioTracks.find(
        (tr) =>
          !tr.locked &&
          ![...nextClips, ...addedAudio].some(
            (a) =>
              a.trackId === tr.id &&
              a.startTime < cEnd - 0.01 &&
              a.startTime + a.duration > c.startTime + 0.01
          )
      ) ||
      audioTracks.find((tr) => !tr.locked) ||
      audioTracks[0];

    const linkId = uid('lnk');
    nextClips[i] = {
      ...c,
      linkId,
      effects: { ...c.effects, muted: true },
    };
    addedAudio.push({
      id: uid('clip'),
      assetId: c.assetId,
      type: 'audio',
      name: c.name,
      trackId: freeTrack.id,
      startTime: c.startTime,
      duration: c.duration,
      sourceStart: c.sourceStart,
      sourceDuration: c.sourceDuration,
      enabled: c.enabled,
      linkId,
      effects: {
        ...DEFAULT_EFFECTS,
        speed: c.effects?.speed ?? 1,
        volume: c.effects?.volume ?? 100,
        fadeIn: c.effects?.fadeIn ?? 0,
        fadeOut: c.effects?.fadeOut ?? 0,
      },
    });
    changed = true;
  }

  return changed ? [...nextClips, ...addedAudio] : clips;
}

export function useEditorStore() {
  const [saved] = useState(loadAutosave);
  const [sequence, setSequence] = useState<SequenceSettings>(
    saved?.sequence || {
      name: 'Sequence 01',
      width: 1920,
      height: 1080,
      fps: 30,
    }
  );
  const [assets, setAssets] = useState<Record<string, MediaAsset>>(saved?.assets || {});
  const assetsRef = useRef<Record<string, MediaAsset>>(assets);
  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);
  const [tracks, setTracks] = useState<Track[]>(saved?.tracks || INITIAL_TRACKS);
  const [clips, setClips] = useState<TimelineClip[]>(() =>
    ensureLinkedAudioClips(
      saved?.clips || [],
      saved?.assets || {},
      saved?.tracks || INITIAL_TRACKS
    )
  );
  const migratedAudioRef = useRef(false);
  useEffect(() => {
    if (migratedAudioRef.current) return;
    migratedAudioRef.current = true;
    setClips((prev) => ensureLinkedAudioClips(prev, assets, tracks));
  }, [assets, tracks]);
  const [markers, setMarkers] = useState<Marker[]>(saved?.markers || []);
  const [inPoint, setInPoint] = useState<number | null>(saved?.inPoint ?? null);
  const [outPoint, setOutPoint] = useState<number | null>(saved?.outPoint ?? null);

  useEffect(() => {
    const data: ProjectData = {
      version: 1,
      sequence,
      tracks,
      clips,
      assets,
      markers,
      inPoint,
      outPoint,
    };
    saveTabProject(JSON.stringify(data));

    if (!changedSinceOpened(data) || (clips.length === 0 && Object.keys(assets).length === 0)) return;
    const timer = window.setTimeout(() => {
      fetch('/api/autosave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: getAutosaveId(),
          data,
          projectPath: getTabProjectPath(),
          projectVersion: getTabProjectVersion(),
        }),
      }).catch(() => {});
    }, 300);
    return () => window.clearTimeout(timer);
  }, [sequence, tracks, clips, assets, markers, inPoint, outPoint]);

  const [selectedClipIds, setSelectedClipIdsState] = useState<string[]>([]);
  const [selectedGap, setSelectedGapState] = useState<TimelineGap | null>(null);
  const [tool, setTool] = useState<EditorTool>('select');
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(40); // pixels per second
  const [playhead, setPlayhead] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [toast, setToast] = useState<string | null>(null);
  const [proxyEnabled, setProxyEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cutpro_proxy_enabled_v1') === '1';
    } catch {
      return false;
    }
  });
  // โหมดลบคลิป: true = Ripple (ดึงคลิปด้านหลังมาต่อ), false = เว้นช่องว่างไว้
  const [rippleDeleteMode, setRippleDeleteMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cutpro_ripple_delete_v1') !== '0';
    } catch {
      return true;
    }
  });
  const [hasCopiedAttributes, setHasCopiedAttributes] = useState<boolean>(false);

  const historyRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const clipboardClipsRef = useRef<TimelineClip[]>([]);
  const copiedAttributesRef = useRef<{
    effects: ClipEffects;
    textStyle?: TextStyle;
    transitionIn?: ClipTransition;
    transitionOut?: ClipTransition;
    keyframes?: ClipKeyframes;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('cutpro_proxy_enabled_v1', proxyEnabled ? '1' : '0');
    } catch {}
  }, [proxyEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('cutpro_ripple_delete_v1', rippleDeleteMode ? '1' : '0');
    } catch {}
  }, [rippleDeleteMode]);

  const setSelectedClipIds = useCallback((ids: string[]) => {
    setSelectedClipIdsState(ids);
    if (ids.length > 0) {
      setSelectedGapState(null);
    }
  }, []);

  const selectGap = useCallback(
    (gap: TimelineGap | null) => {
      if (!gap) {
        setSelectedGapState(null);
        return;
      }
      const tr = tracks.find((t) => t.id === gap.trackId);
      if (!tr || tr.locked) return;
      setSelectedClipIdsState([]);
      setSelectedGapState(gap);
    },
    [tracks]
  );

  const showToast = useCallback((msg: string, ms = 2400) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const pushHistory = useCallback(
    (snap: Snapshot) => {
      historyRef.current = [...historyRef.current.slice(-(MAX_HISTORY - 1)), snap];
      futureRef.current = [];
    },
    []
  );

  const captureSnapshot = useCallback(
    (wholeProject = false): Snapshot => {
      return {
        tracks: JSON.parse(JSON.stringify(tracks)),
        clips: JSON.parse(JSON.stringify(clips)),
        markers: JSON.parse(JSON.stringify(markers)),
        inPoint,
        outPoint,
        ...(wholeProject ? { project: { sequence, assets: assetsRef.current } } : {}),
      };
    },
    [sequence, tracks, clips, markers, inPoint, outPoint]
  );

  /** ถอยหรือเดินหน้าหนึ่งขั้น: ใช้ขั้นล่าสุดของ from แล้วเก็บสภาพก่อนกดไว้ใน to */
  const stepHistory = (from: { current: Snapshot[] }, to: { current: Snapshot[] }, name: 'Undo' | 'Redo') => {
    const snap = from.current.pop();
    if (!snap) {
      showToast(`ไม่มีรายการให้ ${name}`);
      return;
    }
    to.current.push(captureSnapshot(Boolean(snap.project)));
    setTracks(snap.tracks);
    setClips(snap.clips);
    setMarkers(snap.markers);
    setInPoint(snap.inPoint);
    setOutPoint(snap.outPoint);
    if (snap.project) {
      setSequence(snap.project.sequence);
      // เติมไฟล์ที่หายไปกลับมา โดยไม่ทิ้งไฟล์ที่นำเข้าหลังจากนั้น
      const next = { ...snap.project.assets, ...assetsRef.current };
      assetsRef.current = next;
      setAssets(next);
    }
    setSelectedGapState(null);
    showToast(name);
  };
  const undo = useCallback(() => stepHistory(historyRef, futureRef, 'Undo'), [captureSnapshot, showToast]);
  const redo = useCallback(() => stepHistory(futureRef, historyRef, 'Redo'), [captureSnapshot, showToast]);

  const addAssets = useCallback(
    (newAssets: MediaAsset[]): { resolved: MediaAsset[]; overwrittenCount: number } => {
      const next = { ...assetsRef.current };
      const resolved: MediaAsset[] = [];
      let overwrittenCount = 0;

      for (const a of newAssets) {
        const matchId = findMatchingAssetId(next, a);
        if (matchId) {
          overwrittenCount += 1;
          const updatedAsset: MediaAsset = { ...a, id: matchId };
          next[matchId] = updatedAsset;
          resolved.push(updatedAsset);
        } else {
          next[a.id] = a;
          resolved.push(a);
        }
      }

      assetsRef.current = next;
      setAssets(next);
      return { resolved, overwrittenCount };
    },
    []
  );

  const relinkAssets = useCallback((relinked: Record<string, string>) => {
    const next = withNewPaths(assetsRef.current, relinked);
    assetsRef.current = next;
    setAssets(next);
  }, []);

  const removeAssets = useCallback(
    (assetIds: string[]) => {
      if (assetIds.length === 0) return;
      const idSet = new Set(assetIds);
      const existingCount = assetIds.filter((id) => Boolean(assetsRef.current[id])).length;
      if (existingCount === 0) return;

      const affectedClips = clips.filter((c) => c.assetId && idSet.has(c.assetId));
      if (affectedClips.length > 0) {
        pushHistory(captureSnapshot());
        const affectedLinkIds = new Set(
          affectedClips.map((c) => c.linkId).filter(Boolean) as string[]
        );
        const removedClipIds = new Set(
          clips
            .filter(
              (c) =>
                (c.assetId && idSet.has(c.assetId)) ||
                (c.linkId && affectedLinkIds.has(c.linkId))
            )
            .map((c) => c.id)
        );
        setClips((prev) => prev.filter((c) => !removedClipIds.has(c.id)));
        setSelectedClipIds(selectedClipIds.filter((id) => !removedClipIds.has(id)));
      }

      const next = { ...assetsRef.current };
      for (const id of assetIds) {
        delete next[id];
      }
      assetsRef.current = next;
      setAssets(next);

      showToast(
        affectedClips.length > 0
          ? `ลบ Footage ${existingCount} ไฟล์ และคลิปที่เกี่ยวข้องบน Timeline แล้ว`
          : `ลบ Footage ${existingCount} ไฟล์แล้ว`
      );
    },
    [clips, selectedClipIds, captureSnapshot, pushHistory, setSelectedClipIds, showToast]
  );

  const addAssetToTimeline = useCallback(
    (asset: MediaAsset, targetTrackId?: string, startAt?: number) => {
      pushHistory(captureSnapshot());
      const resolved = resolveDropTracks(tracks, targetTrackId, asset.mediaType === 'audio');
      if (resolved.newTrack) {
        const nt = resolved.newTrack;
        setTracks((prev) => [...prev, nt]);
      }
      const defaultTrack = resolved.mainTrackId;
      const defaultAudioTrack = resolved.pairedAudioId;

      setClips((prev) => {
        let startTime = startAt;
        if (startTime === undefined) {
          const trackClips = prev.filter((c) => c.trackId === defaultTrack);
          startTime = trackClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
        }
        const safeStart = Math.max(0, startTime);
        const clipDur = Math.max(0.1, asset.duration || 5);
        const shouldLinkAudio = asset.mediaType === 'video' && asset.hasAudio;
        const linkId = shouldLinkAudio ? uid('lnk') : undefined;

        const newClip: TimelineClip = {
          id: uid('clip'),
          assetId: asset.id,
          type: asset.mediaType,
          name: asset.name,
          trackId: defaultTrack,
          startTime: safeStart,
          duration: clipDur,
          sourceStart: 0,
          sourceDuration: clipDur,
          enabled: true,
          linkId,
          effects: { ...DEFAULT_EFFECTS, muted: shouldLinkAudio ? true : false },
        };

        if (shouldLinkAudio && linkId) {
          const audioClip: TimelineClip = {
            id: uid('clip'),
            assetId: asset.id,
            type: 'audio',
            name: asset.name,
            trackId: defaultAudioTrack,
            startTime: safeStart,
            duration: clipDur,
            sourceStart: 0,
            sourceDuration: clipDur,
            enabled: true,
            linkId,
            effects: { ...DEFAULT_EFFECTS },
          };
          setSelectedClipIds([newClip.id, audioClip.id]);
          return [...prev, newClip, audioClip];
        }

        setSelectedClipIds([newClip.id]);
        return [...prev, newClip];
      });
    },
    [captureSnapshot, pushHistory, tracks]
  );

  const addAssetsToTimeline = useCallback(
    (assetsList: MediaAsset[], targetTrackId?: string, startAt?: number) => {
      if (!assetsList || assetsList.length === 0) return;
      pushHistory(captureSnapshot());
      const resolvedV = resolveDropTracks(tracks, targetTrackId, false);
      if (resolvedV.newTrack) {
        const nt = resolvedV.newTrack;
        setTracks((prev) => [...prev, nt]);
      }
      const defaultAudioTrack = resolvedV.pairedAudioId;
      const videoDropTrack = resolvedV.mainTrackId;

      setClips((prev) => {
        const trackEndMap = new Map<string, number>();
        const getNextStart = (trackId: string) => {
          if (trackEndMap.has(trackId)) {
            return trackEndMap.get(trackId)!;
          }
          if (startAt !== undefined) {
            return Math.max(0, startAt);
          }
          const trackClips = prev.filter((c) => c.trackId === trackId);
          return trackClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
        };

        const newClips: TimelineClip[] = [];
        for (const asset of assetsList) {
          const isAudio = asset.mediaType === 'audio';
          let trackId: string;
          if (targetTrackId) {
            const targetTrack = tracks.find((t) => t.id === targetTrackId);
            if (isAudio && targetTrack?.type !== 'audio') {
              trackId = defaultAudioTrack;
            } else if (!isAudio && targetTrack?.type === 'audio') {
              trackId = videoDropTrack;
            } else {
              trackId = targetTrackId;
            }
          } else {
            trackId = isAudio ? defaultAudioTrack : videoDropTrack;
          }

          const startTime = Math.max(0, getNextStart(trackId));
          const clipDuration = Math.max(0.1, asset.duration || 5);
          const shouldLinkAudio = asset.mediaType === 'video' && asset.hasAudio;
          const linkId = shouldLinkAudio ? uid('lnk') : undefined;

          newClips.push({
            id: uid('clip'),
            assetId: asset.id,
            type: asset.mediaType,
            name: asset.name,
            trackId,
            startTime,
            duration: clipDuration,
            sourceStart: 0,
            sourceDuration: clipDuration,
            enabled: true,
            linkId,
            effects: { ...DEFAULT_EFFECTS, muted: shouldLinkAudio ? true : false },
          });
          trackEndMap.set(trackId, startTime + clipDuration);

          if (shouldLinkAudio && linkId) {
            newClips.push({
              id: uid('clip'),
              assetId: asset.id,
              type: 'audio',
              name: asset.name,
              trackId: defaultAudioTrack,
              startTime,
              duration: clipDuration,
              sourceStart: 0,
              sourceDuration: clipDuration,
              enabled: true,
              linkId,
              effects: { ...DEFAULT_EFFECTS },
            });
            trackEndMap.set(defaultAudioTrack, Math.max(trackEndMap.get(defaultAudioTrack) ?? 0, startTime + clipDuration));
          }
        }

        setSelectedClipIds(newClips.map((c) => c.id));
        return [...prev, ...newClips];
      });

      showToast(`นำเข้า ${assetsList.length} คลิปลง Timeline ตามลำดับแล้ว`);
    },
    [captureSnapshot, pushHistory, tracks, showToast]
  );

  // Source Monitor → Insert (ดันคลิปเดิมไปข้างหลัง) / Overwrite (ทับคลิปเดิม) ช่วง In–Out ของ footage ลง Timeline
  const editSourceRange = useCallback(
    (
      asset: MediaAsset,
      srcIn: number,
      srcOut: number,
      mode: 'insert' | 'overwrite',
      at: number,
      targetTrackId?: string,
      audioTrackId?: string
    ) => {
      const dur = Math.max(0.05, srcOut - srcIn);
      const start = Math.max(0, at);
      const end = start + dur;
      const EPS = 1e-4;
      pushHistory(captureSnapshot());

      const explicitAudio = audioTrackId
        ? tracks.find((t) => t.id === audioTrackId && t.type === 'audio')
        : undefined;
      const isAudioAsset = asset.mediaType === 'audio';
      const resolved = resolveDropTracks(
        tracks,
        isAudioAsset && explicitAudio ? explicitAudio.id : targetTrackId,
        isAudioAsset
      );
      if (resolved.newTrack && !explicitAudio) {
        const nt = resolved.newTrack;
        setTracks((prev) => [...prev, nt]);
      }
      const mainTrack = isAudioAsset && explicitAudio ? explicitAudio.id : resolved.mainTrackId;
      const audioTrack = explicitAudio ? explicitAudio.id : resolved.pairedAudioId;
      const withAudio = asset.mediaType === 'video' && asset.hasAudio;
      const lockedIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));

      // ตัดคลิปให้เหลือช่วง [from, to] ของ timeline (ปรับ sourceStart + keyframe ให้ตรง)
      const trimTo = (c: TimelineClip, from: number, to: number, keepIn: boolean, keepOut: boolean): TimelineClip => {
        const offset = from - c.startTime;
        const speed = c.effects.speed || 1;
        let keyframes = c.keyframes;
        if (keyframes && offset > EPS) {
          const shifted: ClipKeyframes = {};
          for (const [k, arr] of Object.entries(keyframes)) {
            if (!arr) continue;
            shifted[k as keyof ClipKeyframes] = arr.map((kf) => ({ ...kf, time: kf.time - offset }));
          }
          keyframes = shifted;
        }
        return {
          ...c,
          startTime: from,
          duration: to - from,
          sourceStart: c.sourceStart + offset * speed,
          keyframes,
          transitionIn: keepIn ? c.transitionIn : undefined,
          transitionOut: keepOut ? c.transitionOut : undefined,
          textStyle: cutMotion(c.textStyle, keepIn, keepOut),
          effects: { ...c.effects },
        };
      };
      const linkMap = new Map<string, string>();
      const newLink = (id?: string) => {
        if (!id) return undefined;
        if (!linkMap.has(id)) linkMap.set(id, uid('lnk'));
        return linkMap.get(id);
      };

      const next: TimelineClip[] = [];
      if (mode === 'insert') {
        for (const c of clips) {
          if (lockedIds.has(c.trackId)) {
            next.push(c);
            continue;
          }
          const cEnd = c.startTime + c.duration;
          if (c.startTime < start - EPS && cEnd > start + EPS) {
            next.push(trimTo(c, c.startTime, start, true, false));
            const right = trimTo(c, start, cEnd, false, true);
            next.push({ ...right, id: uid('clip'), startTime: start + dur, linkId: newLink(c.linkId) });
          } else if (c.startTime >= start - EPS) {
            next.push({ ...c, startTime: c.startTime + dur });
          } else {
            next.push(c);
          }
        }
      } else {
        const affected = new Set([mainTrack, ...(withAudio ? [audioTrack] : [])]);
        for (const c of clips) {
          const cEnd = c.startTime + c.duration;
          if (!affected.has(c.trackId) || cEnd <= start + EPS || c.startTime >= end - EPS) {
            next.push(c);
            continue;
          }
          if (c.startTime < start - EPS) next.push(trimTo(c, c.startTime, start, true, false));
          if (cEnd > end + EPS) {
            const right = trimTo(c, end, cEnd, false, true);
            next.push(c.startTime < start - EPS ? { ...right, id: uid('clip'), linkId: newLink(c.linkId) } : right);
          }
        }
      }

      const linkId = withAudio ? uid('lnk') : undefined;
      const base = {
        assetId: asset.id,
        name: asset.name,
        startTime: start,
        duration: dur,
        sourceStart: srcIn,
        sourceDuration: Math.max(srcOut, asset.duration || dur),
        enabled: true,
        linkId,
      };
      const added: TimelineClip[] = [
        {
          ...base,
          id: uid('clip'),
          type: asset.mediaType,
          trackId: mainTrack,
          effects: { ...DEFAULT_EFFECTS, muted: withAudio },
        },
      ];
      if (withAudio) {
        added.push({ ...base, id: uid('clip'), type: 'audio', trackId: audioTrack, effects: { ...DEFAULT_EFFECTS } });
      }
      setClips([...next, ...added]);
      setSelectedClipIds(added.map((c) => c.id));
      setPlayhead(end);
      showToast(
        `${mode === 'insert' ? 'Insert' : 'Overwrite'} ${dur.toFixed(2)} วิ จาก ${asset.name} ลง Timeline แล้ว`
      );
    },
    [clips, tracks, captureSnapshot, pushHistory, setSelectedClipIds, showToast]
  );

  // ลง V3 ถ้าว่างและไม่มีอะไรบัง ไม่อย่างนั้นใช้แทร็กว่างที่สูงกว่า หรือสร้างแทร็กใหม่บนสุด
  // look = แบบจากแท็บข้อความ · content = ข้อความที่พิมพ์ไว้ ('' = ข้อความตัวอย่างของแบบนั้น)
  const addTextClip = useCallback(
    (atTime?: number, look?: TitleLook, content = '') => {
      const startTime = Math.max(0, atTime ?? playhead);
      const duration = 5;
      const free = titleTrack({ clips, tracks, assets }, startTime, startTime + duration);
      const track = free ?? newVideoTracks(tracks, 1)[0];
      pushHistory(captureSnapshot());
      if (!free) setTracks((prev) => [track, ...prev]);
      const textStyle = look ? dressTitles(look, [content || look.content], sequence)[0] : { ...DEFAULT_TEXT_STYLE };
      const newClip: TimelineClip = {
        id: uid('txt'),
        assetId: '',
        type: 'text',
        name: titleName(textStyle.content),
        trackId: track.id,
        startTime,
        duration,
        sourceStart: 0,
        sourceDuration: 60,
        enabled: true,
        effects: { ...DEFAULT_EFFECTS, ...(look && placeOf(look, sequence)) },
        textStyle,
      };
      Object.assign(newest, { id: newClip.id, at: performance.now() });
      setClips((prev) => [...prev, newClip]);
      setSelectedClipIds([newClip.id]);
      showToast(`เพิ่มข้อความบนแทร็ก ${track.name} แล้ว${free ? '' : ' (สร้างแทร็กใหม่)'}`);
    },
    [clips, tracks, assets, sequence, captureSnapshot, pushHistory, playhead, setSelectedClipIds, showToast]
  );

  // วางชุดข้อความ (เช่นป้ายราคา) เป็นกลุ่มเดียวกัน: แต่ละชิ้นอยู่คนละแทร็ก เหนือทุกภาพในช่วงเวลานั้น
  // ถ้าแทร็กว่างไม่พอจะสร้างแทร็กวิดีโอใหม่ด้านบน · ลิงก์กันไว้ ลาก/ลบพร้อมกันได้
  const addOverlayGroup = useCallback(
    (items: OverlayItem[], atTime: number, duration: number, label: string) => {
      if (items.length === 0) return;
      const start = Math.max(0, atTime);
      const end = start + Math.max(0.5, duration);
      const videoTracks = tracks.filter((t) => t.type === 'video' && t.order >= 0);
      const trackById = new Map(tracks.map((t) => [t.id, t]));
      const busy = (trackId: string) =>
        clips.some((c) => c.trackId === trackId && c.startTime < end - 0.001 && c.startTime + c.duration > start + 0.001);
      const maxBusyOrder = clips.reduce((m, c) => {
        const t = trackById.get(c.trackId);
        if (!t || t.type !== 'video' || c.startTime >= end || c.startTime + c.duration <= start) return m;
        return Math.max(m, t.order);
      }, -1);
      const free = videoTracks
        .filter((t) => !t.locked && t.order > maxBusyOrder && !busy(t.id))
        .sort((a, b) => a.order - b.order);
      const newTracks = newVideoTracks(tracks, items.length - free.length);
      const targets = [...free, ...newTracks];
      pushHistory(captureSnapshot());
      if (newTracks.length) {
        // แทร็กวิดีโอเรียงบนลงล่างในอาร์เรย์ — แทร็กใหม่ (order สูงสุด) อยู่หน้าสุด
        setTracks((prev) => [...[...newTracks].reverse(), ...prev]);
      }
      const linkId = uid('lnk');
      const fade = Math.min(0.3, (end - start) / 4);
      const newClips: TimelineClip[] = items.map((it, i) => ({
        id: uid('txt'),
        assetId: '',
        type: 'text',
        name: it.name,
        trackId: targets[i].id,
        startTime: start,
        duration: end - start,
        sourceStart: 0,
        sourceDuration: 600,
        enabled: true,
        linkId: items.length > 1 ? linkId : undefined,
        effects: { ...DEFAULT_EFFECTS, posX: it.posX, posY: it.posY },
        textStyle: { ...DEFAULT_TEXT_STYLE, ...it.textStyle },
        transitionIn: { type: 'dissolve', duration: fade },
        transitionOut: { type: 'dissolve', duration: fade },
      }));
      setClips((prev) => [...prev, ...newClips]);
      setSelectedClipIds(newClips.map((c) => c.id));
      setSelectedGapState(null);
      showToast(
        `ใส่${label}แล้ว ${newClips.length} ชิ้น` +
          (newTracks.length ? ` (สร้างแทร็กใหม่ ${newTracks.map((t) => t.name).join(', ')})` : '') +
          ' · ลากบนไทม์ไลน์จะย้ายไปทั้งชุด'
      );
    },
    [tracks, clips, captureSnapshot, pushHistory, showToast, setSelectedClipIds]
  );

  // Razor / Cut clip at a specific time (C tool or Cmd+K)
  const cutAtTime = useCallback(
    (time: number, specificClipId?: string) => {
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      let didCut = false;

      const specificClip = specificClipId ? clips.find((c) => c.id === specificClipId) : undefined;
      // Selected clips pull in their linked partners so video + audio are always cut together
      const selectedLinkIds = new Set(
        clips.filter((c) => selectedClipIds.includes(c.id) && c.linkId).map((c) => c.linkId!)
      );
      const rightLinkMap = new Map<string, string>();
      const nextClips: TimelineClip[] = [];

      for (const c of clips) {
        const shouldConsider = specificClipId
          ? c.id === specificClipId || Boolean(specificClip?.linkId && c.linkId === specificClip.linkId)
          : selectedClipIds.length > 0
          ? selectedClipIds.includes(c.id) || Boolean(c.linkId && selectedLinkIds.has(c.linkId))
          : true;

        if (
          shouldConsider &&
          !lockedTrackIds.has(c.trackId) &&
          time > c.startTime + 0.04 &&
          time < c.startTime + c.duration - 0.04
        ) {
          didCut = true;
          const leftDur = time - c.startTime;
          const rightDur = c.duration - leftDur;
          const speed = c.effects.speed || 1;
          let rightLinkId = c.linkId;
          if (c.linkId) {
            if (!rightLinkMap.has(c.linkId)) {
              rightLinkMap.set(c.linkId, uid('lnk'));
            }
            rightLinkId = rightLinkMap.get(c.linkId);
          }
          const leftClip: TimelineClip = {
            ...c,
            duration: leftDur,
            textStyle: cutMotion(c.textStyle, true, false),
          };
          const rightClip: TimelineClip = {
            ...c,
            id: uid('clip'),
            startTime: time,
            duration: rightDur,
            sourceStart: c.sourceStart + leftDur * speed,
            linkId: rightLinkId,
            effects: { ...c.effects },
            textStyle: cutMotion(c.textStyle, false, true),
          };
          nextClips.push(leftClip, rightClip);
        } else {
          nextClips.push(c);
        }
      }

      if (didCut) {
        pushHistory(captureSnapshot());
        setClips(nextClips);
        setSelectedGapState(null);
        showToast('ตัดคลิปแล้ว (Razor / Add Edit)');
      }
    },
    [clips, tracks, selectedClipIds, captureSnapshot, pushHistory, showToast]
  );

  // Q: Ripple Trim Previous Edit to Playhead
  const rippleTrimStartToPlayhead = useCallback(() => {
    const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
    const target = clips.find(
      (c) =>
        !lockedTrackIds.has(c.trackId) &&
        (selectedClipIds.length === 0 || selectedClipIds.includes(c.id)) &&
        playhead > c.startTime + 0.04 &&
        playhead < c.startTime + c.duration - 0.04
    );
    if (!target) return;

    pushHistory(captureSnapshot());
    const delta = playhead - target.startTime;
    const speed = target.effects.speed || 1;

    setClips((prev) =>
      prev.map((c) => {
        if (c.id === target.id) {
          return {
            ...c,
            duration: c.duration - delta,
            sourceStart: c.sourceStart + delta * speed,
          };
        }
        if (c.trackId === target.trackId && c.startTime > target.startTime) {
          return { ...c, startTime: Math.max(0, c.startTime - delta) };
        }
        return c;
      })
    );
    setPlayhead(target.startTime);
    setSelectedGapState(null);
    showToast('Ripple Trim Start (Q)');
  }, [clips, tracks, selectedClipIds, playhead, captureSnapshot, pushHistory, showToast]);

  // W: Ripple Trim Next Edit to Playhead
  const rippleTrimEndToPlayhead = useCallback(() => {
    const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
    const target = clips.find(
      (c) =>
        !lockedTrackIds.has(c.trackId) &&
        (selectedClipIds.length === 0 || selectedClipIds.includes(c.id)) &&
        playhead > c.startTime + 0.04 &&
        playhead < c.startTime + c.duration - 0.04
    );
    if (!target) return;

    pushHistory(captureSnapshot());
    const oldEnd = target.startTime + target.duration;
    const newDur = playhead - target.startTime;
    const delta = oldEnd - playhead;

    setClips((prev) =>
      prev.map((c) => {
        if (c.id === target.id) {
          return { ...c, duration: newDur };
        }
        if (c.trackId === target.trackId && c.startTime >= oldEnd - 0.01) {
          return { ...c, startTime: Math.max(0, c.startTime - delta) };
        }
        return c;
      })
    );
    setSelectedGapState(null);
    showToast('Ripple Trim End (W)');
  }, [clips, tracks, selectedClipIds, playhead, captureSnapshot, pushHistory, showToast]);

  // Delete or Ripple Delete selected clips
  const deleteSelected = useCallback(
    (ripple = false) => {
      if (selectedClipIds.length === 0) return;
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      const toDelete = clips.filter(
        (c) => selectedClipIds.includes(c.id) && !lockedTrackIds.has(c.trackId)
      );
      if (toDelete.length === 0) return;

      pushHistory(captureSnapshot());
      const deleteIds = new Set(toDelete.map((c) => c.id));
      let remaining = clips.filter((c) => !deleteIds.has(c.id));

      if (ripple) {
        // Ripple: บนแทร็กของคลิปที่ลบ ดึงคลิปด้านหลังมาปิดช่องว่าง
        // แล้วคลิปเสียง/วิดีโอที่ลิงก์กับคลิปที่ถูกเลื่อน (linkId เดียวกัน) เลื่อนตามไปด้วยระยะเท่ากัน
        const shiftById = new Map<string, number>();
        const deletesByTrack = new Map<string, TimelineClip[]>();
        for (const d of toDelete) {
          const arr = deletesByTrack.get(d.trackId) || [];
          arr.push(d);
          deletesByTrack.set(d.trackId, arr);
        }
        for (const c of remaining) {
          const dels = deletesByTrack.get(c.trackId);
          if (!dels || lockedTrackIds.has(c.trackId)) continue;
          const shift = dels
            .filter((d) => d.startTime + d.duration <= c.startTime + 0.01)
            .reduce((sum, d) => sum + d.duration, 0);
          if (shift > 0.0005) shiftById.set(c.id, shift);
        }
        // ลิงก์: คลิปคู่ที่ไม่ได้ถูกเลื่อนจากแทร็กของตัวเอง ให้เลื่อนตามคู่ของมัน
        for (const c of remaining) {
          if (!c.linkId || shiftById.has(c.id) || lockedTrackIds.has(c.trackId)) continue;
          const partner = remaining.find((p) => p.linkId === c.linkId && p.id !== c.id && shiftById.has(p.id));
          if (partner) shiftById.set(c.id, shiftById.get(partner.id)!);
        }
        remaining = remaining.map((c) => {
          const sh = shiftById.get(c.id);
          return sh ? { ...c, startTime: Math.max(0, Math.round((c.startTime - sh) * 1000) / 1000) } : c;
        });
      }

      setClips(remaining);
      setSelectedClipIds([]);
      setSelectedGapState(null);
      showToast(ripple ? 'ลบคลิปแล้ว — ดึงคลิปด้านหลังมาต่อ (Ripple)' : 'ลบคลิปแล้ว — เว้นช่องว่างไว้');
    },
    [selectedClipIds, clips, tracks, captureSnapshot, pushHistory, showToast, setSelectedClipIds]
  );

  const unlinkClips = useCallback(
    (explicitIds?: string[]) => {
      const targetIds = explicitIds && explicitIds.length > 0 ? explicitIds : selectedClipIds;
      if (targetIds.length === 0) return;
      const targetLinkIds = new Set(
        clips
          .filter((c) => targetIds.includes(c.id) && c.linkId)
          .map((c) => c.linkId!)
      );
      if (targetLinkIds.size === 0) {
        showToast('คลิปที่เลือกไม่ได้ลิงค์ไว้');
        return;
      }
      pushHistory(captureSnapshot());
      setClips((prev) =>
        prev.map((c) => (c.linkId && targetLinkIds.has(c.linkId) ? { ...c, linkId: undefined } : c))
      );
      showToast('แยกภาพกับเสียงแล้ว (Unlink)');
    },
    [selectedClipIds, clips, captureSnapshot, pushHistory, showToast]
  );

  // Link selected clips (video + audio) so they move / trim / cut together
  const linkClips = useCallback(
    (explicitIds?: string[]) => {
      const targetIds = explicitIds && explicitIds.length > 0 ? explicitIds : selectedClipIds;
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      // Expand to any existing link groups so merged groups stay together
      const seedLinkIds = new Set(
        clips.filter((c) => targetIds.includes(c.id) && c.linkId).map((c) => c.linkId!)
      );
      const group = clips.filter(
        (c) =>
          !lockedTrackIds.has(c.trackId) &&
          (targetIds.includes(c.id) || (c.linkId && seedLinkIds.has(c.linkId)))
      );
      if (group.length < 2) {
        showToast('เลือกอย่างน้อย 2 คลิป (ภาพ + เสียง) เพื่อลิงค์');
        return;
      }
      if (seedLinkIds.size === 1 && group.every((c) => c.linkId && seedLinkIds.has(c.linkId))) {
        showToast('คลิปเหล่านี้ลิงค์กันอยู่แล้ว');
        return;
      }
      const newLinkId = uid('lnk');
      const groupIds = new Set(group.map((c) => c.id));
      pushHistory(captureSnapshot());
      setClips((prev) => prev.map((c) => (groupIds.has(c.id) ? { ...c, linkId: newLinkId } : c)));
      setSelectedClipIds(Array.from(groupIds));
      showToast(`ลิงค์ ${group.length} คลิปแล้ว — ตัด/ย้ายจะไปพร้อมกัน`);
    },
    [selectedClipIds, clips, tracks, captureSnapshot, pushHistory, showToast, setSelectedClipIds]
  );

  const deleteLinkedAudio = useCallback(
    (explicitIds?: string[]) => {
      const targetIds = explicitIds && explicitIds.length > 0 ? explicitIds : selectedClipIds;
      if (targetIds.length === 0) return;
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      const targetLinkIds = new Set(
        clips
          .filter((c) => targetIds.includes(c.id) && c.linkId)
          .map((c) => c.linkId!)
      );
      const audioIdsToDelete = new Set(
        clips
          .filter(
            (c) =>
              c.type === 'audio' &&
              !lockedTrackIds.has(c.trackId) &&
              (targetIds.includes(c.id) || (c.linkId && targetLinkIds.has(c.linkId)))
          )
          .map((c) => c.id)
      );
      if (audioIdsToDelete.size === 0) {
        showToast('ไม่พบแทร็กเสียงที่เชื่อมกับคลิปที่เลือก');
        return;
      }
      pushHistory(captureSnapshot());
      setClips((prev) =>
        prev
          .filter((c) => !audioIdsToDelete.has(c.id))
          .map((c) =>
            c.linkId && targetLinkIds.has(c.linkId) ? { ...c, linkId: undefined } : c
          )
      );
      setSelectedClipIds(selectedClipIds.filter((id) => !audioIdsToDelete.has(id)));
      showToast('ลบเฉพาะเสียงที่ไม่ต้องการแล้ว');
    },
    [selectedClipIds, clips, tracks, captureSnapshot, pushHistory, showToast, setSelectedClipIds]
  );

  // Ripple Delete a selected empty gap on ONE specific track only
  const deleteGap = useCallback(
    (explicitGap?: TimelineGap) => {
      const target = explicitGap ?? selectedGap;
      if (!target) return false;

      const track = tracks.find((t) => t.id === target.trackId);
      if (!track) {
        setSelectedGapState(null);
        return false;
      }
      if (track.locked) {
        showToast(`แทร็ก ${track.name} ถูกล็อกอยู่`);
        setSelectedGapState(null);
        return false;
      }

      const result = closeTrackGap(clips, target);
      if (result.movedCount === 0) {
        setSelectedGapState(null);
        return false;
      }

      pushHistory(captureSnapshot());
      setClips(result.clips);
      setSelectedGapState(null);
      showToast(
        `ลบช่องว่างบนแทร็ก ${track.name} แล้ว (ดึงคลิปมาต่อ ${result.gapDuration.toFixed(2)} วิ)`
      );
      return true;
    },
    [selectedGap, tracks, clips, captureSnapshot, pushHistory, showToast]
  );

  // พื้นหลังเบลอ: ทำสำเนาคลิปลงแทร็ก BG (ล่างสุด) ขยายเต็มเฟรม + เบลอ + มืดลงเล็กน้อย ปิดเสียง
  // แล้วลิงก์กับคลิปหลัก (ย้าย/ตัด/ลบพร้อมกัน) · ข้ามคลิปที่สัดส่วนตรงกับโปรเจกต์ หรือ crop เต็มเฟรมไปแล้ว
  const addBlurBackground = useCallback(
    (clipIds: string[] | null) => {
      const BG_NAME = 'BG';
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      let bgTrack = tracks.find((t) => t.type === 'video' && t.name === BG_NAME);
      if (bgTrack?.locked) {
        showToast('แทร็ก BG ล็อกอยู่ — ปลดล็อกก่อน');
        return;
      }
      const existingBg = clips.filter((c) => bgTrack && c.trackId === bgTrack.id);
      const hasBg = (c: TimelineClip) =>
        existingBg.some((b) => (c.linkId && b.linkId === c.linkId) || b.name === `BG — ${c.name}` && Math.abs(b.startTime - c.startTime) < 0.01);
      const ids = clipIds ? new Set(clipIds) : null;
      let skippedFit = 0;
      const candidates = clips.filter((c) => {
        if (c.type !== 'video' && c.type !== 'image') return false;
        if (ids ? !ids.has(c.id) : false) return false;
        if (bgTrack && c.trackId === bgTrack.id) return false;
        if (lockedTrackIds.has(c.trackId) || addedByAi(c, assets[c.assetId]) || hasBg(c)) return false;
        const f = fillFactor(assets[c.assetId], sequence);
        const coverScale = 100 * f;
        if (f <= 1.01 || c.effects.scale >= coverScale - 1) {
          skippedFit += 1;
          return false;
        }
        return true;
      });
      // ช่วงเวลาเดียวกันมีพื้นหลังได้ชั้นเดียว — ให้คลิปบนแทร็กล่างสุด (ฟุตเทจหลัก) ก่อน
      const trackOrder = (id: string) => tracks.find((t) => t.id === id)?.order ?? 0;
      const accepted: TimelineClip[] = [];
      for (const c of [...candidates].sort((x, y) => trackOrder(x.trackId) - trackOrder(y.trackId) || x.startTime - y.startTime)) {
        const clash = accepted.some((o) => o.startTime < c.startTime + c.duration - 0.001 && o.startTime + o.duration > c.startTime + 0.001);
        if (!clash) accepted.push(c);
      }
      const targets = accepted;
      if (targets.length === 0) {
        showToast(
          skippedFit
            ? 'ไม่มีคลิปที่ต้องใส่พื้นหลังเบลอ (สัดส่วนตรงกับโปรเจกต์ หรือเต็มเฟรมอยู่แล้ว)'
            : clipIds
            ? 'เลือกคลิปวิดีโอ/ภาพก่อน (หรือมีพื้นหลังเบลออยู่แล้ว)'
            : 'ไม่มีคลิปที่ต้องใส่พื้นหลังเบลอ'
        );
        return;
      }
      // แทร็ก BG ต้องว่างในช่วงของทุกคลิปที่จะใส่ ไม่งั้นสร้างแทร็กใหม่
      const overlapsBg = (tid: string) =>
        clips.some((b) => b.trackId === tid && targets.some((c) => b.startTime < c.startTime + c.duration - 0.001 && b.startTime + b.duration > c.startTime + 0.001));
      pushHistory(captureSnapshot());
      let nextTracks = tracks;
      if (!bgTrack || overlapsBg(bgTrack.id)) {
        const minOrder = Math.min(0, ...tracks.filter((t) => t.type === 'video').map((t) => t.order));
        let name = BG_NAME;
        let n = 2;
        while (tracks.some((t) => t.name === name)) name = `${BG_NAME}${n++}`;
        bgTrack = { id: `bg_${uid('tr').slice(-6)}`, name, type: 'video', order: minOrder - 1, muted: false, solo: false, locked: false };
        // วางต่อท้ายแทร็กวิดีโอ (ล่างสุดในหน้าจอ Timeline) ก่อนแทร็กเสียง
        const lastVideoIdx = tracks.reduce((m, t, i) => (t.type === 'video' ? i : m), -1);
        nextTracks = [...tracks.slice(0, lastVideoIdx + 1), bgTrack, ...tracks.slice(lastVideoIdx + 1)];
      }
      const bgId = bgTrack.id;
      const newLinks = new Map<string, string>();
      const bgClips: TimelineClip[] = targets.map((c) => {
        let linkId = c.linkId;
        if (!linkId) {
          linkId = uid('lnk');
          newLinks.set(c.id, linkId);
        }
        const f = fillFactor(assets[c.assetId], sequence);
        return {
          ...c,
          id: uid('clip'),
          name: `BG — ${c.name}`,
          trackId: bgId,
          linkId,
          keyframes: undefined,
          textStyle: undefined,
          effects: {
            ...c.effects,
            posX: 0,
            posY: 0,
            rotation: 0,
            opacity: 100,
            scale: Math.min(400, Math.round(100 * f * 1.06)),
            brightness: Math.round((c.effects.brightness || 100) * 0.75),
            blur: 45,
            cropLeft: 0,
            cropRight: 0,
            cropTop: 0,
            cropBottom: 0,
            muted: true,
            volume: 0,
          },
        };
      });
      setTracks(nextTracks);
      setClips((prev) => [...prev.map((c) => (newLinks.has(c.id) ? { ...c, linkId: newLinks.get(c.id) } : c)), ...bgClips]);
      setSelectedGapState(null);
      showToast(
        `ใส่พื้นหลังเบลอ ${bgClips.length} คลิปแล้ว (แทร็ก ${bgTrack.name})` +
          (skippedFit ? ` · ข้าม ${skippedFit} คลิปที่เต็มเฟรมอยู่แล้ว` : '') +
          ' — ปรับความเบลอ/ความสว่างได้ที่คลิปบนแทร็ก BG'
      );
    },
    [clips, tracks, assets, sequence, captureSnapshot, pushHistory, showToast]
  );

  // Freeze Frame: แทรกภาพนิ่ง (asset ภาพที่ดึงจากเฟรม) ที่ time บนแทร็กของคลิป แล้วดันคลิปด้านหลังทุกแทร็กออกไป
  // คลิปที่คร่อมจุดนี้บนแทร็กอื่น (เช่น เพลงประกอบ/ข้อความยาว) ไม่ถูกตัด — เล่นต่อไปตามปกติระหว่างภาพค้าง
  const insertFreezeFrame = useCallback(
    (clipId: string, time: number, frameAsset: MediaAsset, holdSeconds = 2) => {
      const src = clips.find((c) => c.id === clipId);
      if (!src || src.type !== 'video') return;
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      if (lockedTrackIds.has(src.trackId)) {
        showToast('แทร็กนี้ล็อกอยู่ — ปลดล็อกก่อนทำ Freeze Frame');
        return;
      }
      const r3 = (n: number) => Math.round(n * 1000) / 1000;
      const end = src.startTime + src.duration;
      const t = time <= src.startTime + 0.04 ? src.startTime : time >= end - 0.04 ? end : r3(time);
      const D = Math.max(0.1, holdSeconds);
      const { resolved } = addAssets([frameAsset]);
      const asset = resolved[0];

      pushHistory(captureSnapshot());
      const splitIds = new Set(clips.filter((c) => c.id === src.id || (src.linkId && c.linkId === src.linkId)).map((c) => c.id));
      const rightLink = src.linkId ? uid('lnk') : undefined;
      const next: TimelineClip[] = [];
      for (const c of clips) {
        if (lockedTrackIds.has(c.trackId)) {
          next.push(c);
          continue;
        }
        const cEnd = c.startTime + c.duration;
        if (c.startTime >= t - 0.001) {
          next.push({ ...c, startTime: r3(c.startTime + D) });
        } else if (splitIds.has(c.id) && cEnd > t + 0.001) {
          const leftDur = t - c.startTime;
          const speed = c.effects.speed || 1;
          next.push({ ...c, duration: r3(leftDur), transitionOut: undefined, effects: { ...c.effects, fadeOut: 0 } });
          next.push({
            ...c,
            id: uid('clip'),
            startTime: r3(t + D),
            duration: r3(cEnd - t),
            sourceStart: r3(c.sourceStart + leftDur * speed),
            linkId: rightLink,
            transitionIn: undefined,
            effects: { ...c.effects, fadeIn: 0 },
          });
        } else {
          next.push(c);
        }
      }
      const ef = evaluateClipEffects(src, Math.max(0, Math.min(src.duration, t - src.startTime)));
      const freezeClip: TimelineClip = {
        id: uid('clip'),
        assetId: asset.id,
        type: 'image',
        name: `Freeze — ${src.name}`,
        trackId: src.trackId,
        startTime: t,
        duration: D,
        sourceStart: 0,
        sourceDuration: D,
        enabled: true,
        effects: { ...ef, speed: 1, fadeIn: 0, fadeOut: 0, muted: false, volume: 100 },
      };
      next.push(freezeClip);

      setClips(next);
      setMarkers((prev) => prev.map((m) => (m.time >= t - 0.001 ? { ...m, time: r3(m.time + D) } : m)));
      setOutPoint((o) => (o !== null && o > t ? r3(o + D) : o));
      setSelectedClipIds([freezeClip.id]);
      setSelectedGapState(null);
      showToast(`Freeze Frame ${D} วิ — ลากขอบคลิปภาพนิ่งเพื่อปรับความยาว`);
    },
    [clips, tracks, addAssets, captureSnapshot, pushHistory, showToast, setSelectedClipIds]
  );

  // ตัดช่วงเวลาออกแบบ Ripple บนแทร็กที่เลือก (ใช้กับ "ตัดช่วงเงียบอัตโนมัติ")
  const jumpZoom = useCallback(
    (clipIds: string[] | null, opts: JumpZoomOptions | null) => {
      const r = applyJumpZoom(clips, tracks, sequence.height, clipIds ? new Set(clipIds) : null, opts);
      if (r.zoomed === 0 && r.cleared === 0) {
        showToast(
          opts
            ? 'ไม่พบรอยตัดที่ต่อกันจากไฟล์เดียวกัน — ลองตัดช่วงเงียบหรือใช้มีดตัดคลิปก่อน'
            : 'ยังไม่มีซูมสลับให้ล้าง'
        );
        return r;
      }
      pushHistory(captureSnapshot());
      setClips(r.clips);
      showToast(
        opts
          ? `ใส่ซูมสลับที่รอยตัดแล้ว ${r.zoomed} ชิ้น — ⌘Z เพื่อย้อนกลับ`
          : `ล้างซูมสลับแล้ว ${r.cleared} ชิ้น`
      );
      return r;
    },
    [clips, tracks, sequence.height, captureSnapshot, pushHistory, showToast]
  );

  // ตัดหลายช่วงเวลาออกพร้อมกัน แล้วเลื่อนที่เหลือมาชิด · keepWhole = คลิปที่ให้สั้นลงทั้งชิ้นแทนการหั่น
  const removeRanges = useCallback(
    (
      ranges: Range[],
      trackIds: string[],
      { zoom = null, keepWhole, label = 'ตัดช่วงเงียบแล้ว', note = '' }: { zoom?: JumpZoomOptions | null; keepWhole?: Set<string>; label?: string; note?: string } = {}
    ) => {
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      const cutIds = new Set(trackIds.filter((id) => !lockedTrackIds.has(id)));
      if (ranges.length === 0 || cutIds.size === 0) return 0;
      pushHistory(captureSnapshot());
      const r = removeTimeRanges(clips, markers, inPoint, outPoint, ranges, cutIds, keepWhole);
      const z = zoom
        ? applyJumpZoom(r.clips, tracks, sequence.height, new Set(r.clips.filter((c) => cutIds.has(c.trackId)).map((c) => c.id)), zoom)
        : null;
      setClips(z ? z.clips : r.clips);
      setMarkers(r.markers);
      setInPoint(r.inPoint);
      setOutPoint(r.outPoint);
      setSelectedClipIds([]);
      setSelectedGapState(null);
      setPlayhead((p) => Math.min(r.mapTime(p), Math.max(0, ...r.clips.map((c) => c.startTime + c.duration))));
      showToast(
        `${label} ${ranges.length} ช่วง (สั้นลง ${r.removedSeconds.toFixed(1)} วิ)` +
          (z && z.zoomed ? ` · ซูมสลับ ${z.zoomed} ชิ้น` : '') +
          note +
          ' — ⌘Z เพื่อย้อนกลับ'
      );
      return r.removedSeconds;
    },
    [clips, tracks, markers, inPoint, outPoint, sequence.height, captureSnapshot, pushHistory, showToast, setSelectedClipIds]
  );

  const updateClip = useCallback(
    (clipId: string, updater: (c: TimelineClip) => TimelineClip, saveHistory = false) => {
      if (saveHistory) pushHistory(captureSnapshot());
      setSelectedGapState(null);
      setClips((prev) => prev.map((c) => (c.id === clipId ? updater(c) : c)));
    },
    [captureSnapshot, pushHistory]
  );

  const updateClipsBatch = useCallback(
    (updater: (c: TimelineClip) => TimelineClip, saveHistory = false) => {
      if (saveHistory) pushHistory(captureSnapshot());
      setSelectedGapState(null);
      setClips((prev) => prev.map(updater));
    },
    [captureSnapshot, pushHistory]
  );

  const updateClipTransitions = useCallback(
    (
      clipId: string,
      patch: { transitionIn?: ClipTransition; transitionOut?: ClipTransition }
    ) => {
      pushHistory(captureSnapshot());
      setClips((prev) =>
        prev.map((c) => (c.id === clipId ? { ...c, ...patch } : c))
      );
    },
    [captureSnapshot, pushHistory]
  );

  const updateClipKeyframes = useCallback(
    (clipId: string, keyframes: ClipKeyframes) => {
      pushHistory(captureSnapshot());
      setClips((prev) =>
        prev.map((c) => (c.id === clipId ? { ...c, keyframes } : c))
      );
    },
    [captureSnapshot, pushHistory]
  );

  // Copy / Paste / Duplicate clips
  const copySelectedClips = useCallback(() => {
    if (selectedClipIds.length === 0) return;
    const picked = clips.filter((c) => selectedClipIds.includes(c.id));
    if (picked.length === 0) return;
    clipboardClipsRef.current = JSON.parse(JSON.stringify(picked));
    showToast(`คัดลอก ${picked.length} คลิปแล้ว (⌘C)`);
  }, [selectedClipIds, clips, showToast]);

  const pasteClips = useCallback(
    (atTime?: number) => {
      const src = clipboardClipsRef.current;
      if (src.length === 0) {
        showToast('ยังไม่มีคลิปที่คัดลอกไว้');
        return;
      }
      pushHistory(captureSnapshot());
      const anchor = atTime !== undefined ? atTime : playhead;
      const minStart = src.reduce((m, c) => Math.min(m, c.startTime), Infinity);
      const pasted: TimelineClip[] = src.map((c) => ({
        ...JSON.parse(JSON.stringify(c)),
        id: uid(c.type === 'text' ? 'txt' : 'clip'),
        startTime: Math.max(0, anchor + (c.startTime - minStart)),
      }));
      setClips((prev) => [...prev, ...pasted]);
      setSelectedClipIds(pasted.map((c) => c.id));
      showToast(`วาง ${pasted.length} คลิปที่ตำแหน่งหัวอ่านแล้ว (⌘V)`);
    },
    [playhead, captureSnapshot, pushHistory, setSelectedClipIds, showToast]
  );

  const duplicateSelectedClips = useCallback(() => {
    if (selectedClipIds.length === 0) return;
    const picked = clips.filter((c) => selectedClipIds.includes(c.id));
    if (picked.length === 0) return;
    pushHistory(captureSnapshot());
    const minStart = picked.reduce((m, c) => Math.min(m, c.startTime), Infinity);
    const maxEnd = picked.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
    const span = maxEnd - minStart;
    const duped: TimelineClip[] = picked.map((c) => ({
      ...JSON.parse(JSON.stringify(c)),
      id: uid(c.type === 'text' ? 'txt' : 'clip'),
      startTime: c.startTime + span,
    }));
    setClips((prev) => [...prev, ...duped]);
    setSelectedClipIds(duped.map((c) => c.id));
    showToast(`ทำสำเนา ${duped.length} คลิปแล้ว (⌘D)`);
  }, [selectedClipIds, clips, captureSnapshot, pushHistory, setSelectedClipIds, showToast]);

  const cloneClipsInPlace = useCallback(
    (ids: string[]): TimelineClip[] => {
      const picked = clips.filter((c) => ids.includes(c.id));
      if (picked.length === 0) return [];
      pushHistory(captureSnapshot());
      const clones: TimelineClip[] = picked.map((c) => ({
        ...JSON.parse(JSON.stringify(c)),
        id: uid(c.type === 'text' ? 'txt' : 'clip'),
      }));
      setClips((prev) => [...prev, ...clones]);
      setSelectedClipIds(clones.map((c) => c.id));
      return clones;
    },
    [clips, captureSnapshot, pushHistory, setSelectedClipIds]
  );

  // Copy / Paste Attributes (effects, color, audio, transitions, text style, keyframes)
  const copyClipAttributes = useCallback(
    (clipId?: string) => {
      const targetId = clipId || selectedClipIds[0];
      if (!targetId) return;
      const target = clips.find((c) => c.id === targetId);
      if (!target) return;
      copiedAttributesRef.current = {
        effects: JSON.parse(JSON.stringify(target.effects)),
        textStyle: target.textStyle ? JSON.parse(JSON.stringify(target.textStyle)) : undefined,
        transitionIn: target.transitionIn ? { ...target.transitionIn } : undefined,
        transitionOut: target.transitionOut ? { ...target.transitionOut } : undefined,
        keyframes: target.keyframes ? JSON.parse(JSON.stringify(target.keyframes)) : undefined,
      };
      setHasCopiedAttributes(true);
      showToast(`คัดลอกค่า Attributes จาก "${target.name}" แล้ว (⌥⌘C)`);
    },
    [selectedClipIds, clips, showToast]
  );

  const pasteClipAttributes = useCallback(() => {
    const attrs = copiedAttributesRef.current;
    if (!attrs) {
      showToast('ยังไม่ได้คัดลอก Attributes');
      return;
    }
    if (selectedClipIds.length === 0) {
      showToast('กรุณาเลือกคลิปปลายทางก่อน Paste Attributes');
      return;
    }
    const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
    pushHistory(captureSnapshot());
    let count = 0;
    setClips((prev) =>
      prev.map((c) => {
        if (!selectedClipIds.includes(c.id) || lockedTrackIds.has(c.trackId)) return c;
        count += 1;
        const nextEffects: ClipEffects = {
          ...attrs.effects,
          // Keep each clip's own speed to avoid unintended timeline overlap
          speed: c.effects.speed,
        };
        return {
          ...c,
          effects: nextEffects,
          textStyle:
            c.type === 'text' && attrs.textStyle
              ? { ...attrs.textStyle, content: c.textStyle?.content ?? attrs.textStyle.content }
              : c.textStyle,
          transitionIn: attrs.transitionIn ? { ...attrs.transitionIn } : c.transitionIn,
          transitionOut: attrs.transitionOut ? { ...attrs.transitionOut } : c.transitionOut,
          keyframes: attrs.keyframes ? JSON.parse(JSON.stringify(attrs.keyframes)) : c.keyframes,
        };
      })
    );
    showToast(`วาง Attributes ลง ${count} คลิปแล้ว (⌥⌘V)`);
  }, [selectedClipIds, tracks, captureSnapshot, pushHistory, showToast]);

  // Paste Color Only: วางเฉพาะค่าสี (ไม่แตะขนาด/ตำแหน่ง/เสียง/keyframes/transition)
  const pasteClipColor = useCallback(() => {
    const attrs = copiedAttributesRef.current;
    if (!attrs) {
      showToast('ยังไม่ได้คัดลอก Attributes');
      return;
    }
    if (selectedClipIds.length === 0) {
      showToast('กรุณาเลือกคลิปปลายทางก่อนวางค่าสี');
      return;
    }
    const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
    const src = attrs.effects;
    const color: Partial<ClipEffects> = {};
    for (const k of COLOR_EFFECT_KEYS) (color as Record<string, unknown>)[k] = src[k];
    pushHistory(captureSnapshot());
    let count = 0;
    setClips((prev) =>
      prev.map((c) => {
        if (!selectedClipIds.includes(c.id) || lockedTrackIds.has(c.trackId)) return c;
        if (c.type !== 'video' && c.type !== 'image') return c;
        count += 1;
        return { ...c, effects: { ...c.effects, ...color } };
      })
    );
    showToast(count > 0 ? `วางเฉพาะค่าสีลง ${count} คลิปแล้ว (⌥⇧⌘V)` : 'ไม่มีคลิปวิดีโอ/ภาพที่เลือกไว้');
  }, [selectedClipIds, tracks, captureSnapshot, pushHistory, showToast]);

  // Track Select Forward Tool (A): select all clips from clicked time onward
  const selectTrackForward = useCallback(
    (trackId: string, fromTime: number, singleTrackOnly: boolean) => {
      const lockedIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      const matched = clips
        .filter((c) => {
          if (lockedIds.has(c.trackId)) return false;
          if (singleTrackOnly && c.trackId !== trackId) return false;
          return c.startTime + c.duration > fromTime + 0.01;
        })
        .map((c) => c.id);
      setSelectedClipIds(matched);
      showToast(
        singleTrackOnly
          ? `เลือก ${matched.length} คลิปไปข้างหน้า (เฉพาะแทร็กนี้)`
          : `เลือก ${matched.length} คลิปไปข้างหน้า (ทุกแทร็ก)`
      );
      return matched;
    },
    [tracks, clips, setSelectedClipIds, showToast]
  );

  // Add / Remove Tracks dynamically (V4, V5... / A3, A4...)
  const addTrack = useCallback(
    (type: TrackType) => {
      pushHistory(captureSnapshot());
      const sameType = tracks.filter((t) => t.type === type);
      const maxOrder = sameType.reduce((m, t) => Math.max(m, t.order), -1);
      const nextNum = sameType.length + 1;
      const prefix = type === 'video' ? 'V' : 'A';
      let nameNum = nextNum;
      while (tracks.some((t) => t.name === `${prefix}${nameNum}`)) {
        nameNum += 1;
      }
      const newTrack: Track = {
        id: `${prefix.toLowerCase()}${nameNum}_${uid('tr').slice(-4)}`,
        name: `${prefix}${nameNum}`,
        type,
        order: maxOrder + 1,
        muted: false,
        solo: false,
        locked: false,
      };
      setTracks((prev) => {
        if (type === 'video') {
          return [newTrack, ...prev];
        }
        return [...prev, newTrack];
      });
      showToast(`เพิ่มแทร็ก ${newTrack.name} แล้ว`);
    },
    [tracks, captureSnapshot, pushHistory, showToast]
  );

  const removeTrack = useCallback(
    (trackId: string) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;
      const sameTypeCount = tracks.filter((t) => t.type === target.type).length;
      if (sameTypeCount <= 1) {
        showToast(`ต้องมีแทร็ก${target.type === 'video' ? 'วิดีโอ' : 'เสียง'}อย่างน้อย 1 แทร็ก`);
        return;
      }
      pushHistory(captureSnapshot());
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      setClips((prev) => prev.filter((c) => c.trackId !== trackId));
      setSelectedGapState((prev) => (prev && prev.trackId === trackId ? null : prev));
      showToast(`ลบแทร็ก ${target.name} แล้ว`);
    },
    [tracks, captureSnapshot, pushHistory, showToast]
  );

  const swapTracks = useCallback(
    (fromTrackId: string, toTrackId: string) => {
      if (fromTrackId === toTrackId) return;
      const fromTrack = tracks.find((t) => t.id === fromTrackId);
      const toTrack = tracks.find((t) => t.id === toTrackId);
      if (!fromTrack || !toTrack || fromTrack.type !== toTrack.type) return;
      if (fromTrack.locked || toTrack.locked) {
        showToast('ปลดล็อกแทร็กก่อนย้าย');
        return;
      }
      pushHistory(captureSnapshot());
      const toHasClips = clips.some((c) => c.trackId === toTrackId);
      setClips((prev) =>
        prev.map((c) => {
          if (c.trackId === fromTrackId) return { ...c, trackId: toTrackId };
          if (c.trackId === toTrackId) return { ...c, trackId: fromTrackId };
          return c;
        })
      );
      setTracks((prev) =>
        prev.map((t) => {
          if (t.id === fromTrackId) return { ...t, muted: toTrack.muted, solo: toTrack.solo };
          if (t.id === toTrackId) return { ...t, muted: fromTrack.muted, solo: fromTrack.solo };
          return t;
        })
      );
      setSelectedGapState((prev) => {
        if (!prev) return null;
        if (prev.trackId === fromTrackId) return { ...prev, trackId: toTrackId };
        if (prev.trackId === toTrackId) return { ...prev, trackId: fromTrackId };
        return prev;
      });
      showToast(
        toHasClips
          ? `สลับแทร็ก ${fromTrack.name} ↔ ${toTrack.name} ทั้งแถวแล้ว`
          : `ย้าย ${fromTrack.name} ไป ${toTrack.name} ทั้งแถวแล้ว`
      );
    },
    [tracks, clips, captureSnapshot, pushHistory, showToast]
  );

  // Batch-insert subtitles (.srt or auto-generated) as editable text clips
  const addSubtitleClips = useCallback(
    (cues: SrtCue[], trackId: string, style: TextStyle, posY: number) => {
      if (cues.length === 0) return;
      pushHistory(captureSnapshot());
      const created: TimelineClip[] = cues.map((cue) => ({
        id: uid('sub'),
        assetId: '',
        type: 'text',
        name: cue.text.replace(/\n/g, ' ').slice(0, 24) || 'Subtitle',
        trackId,
        startTime: Math.max(0, cue.start),
        duration: Math.max(0.2, cue.end - cue.start),
        sourceStart: 0,
        sourceDuration: 60,
        enabled: true,
        effects: { ...DEFAULT_EFFECTS, posY },
        textStyle: { ...style, content: cue.text },
      }));
      setClips((prev) => [...prev, ...created]);
      setSelectedClipIds(created.map((c) => c.id));
      showToast(`เพิ่มซับไตเติล ${created.length} บรรทัดแล้ว`);
    },
    [captureSnapshot, pushHistory, setSelectedClipIds, showToast]
  );

  // ซับทั้งไทม์ไลน์จากบทพูด · replaceIds = ซับชุดเดิมที่ให้เอาออก
  const placeSubtitles = useCallback(
    (cues: SrtCue[], look: SubtitleLook, replaceIds: string[]) => {
      if (cues.length === 0) return;
      const replaced = new Set(replaceIds);
      const kept = clips.filter((c) => !replaced.has(c.id));
      const previous = clips.find((c) => replaced.has(c.id))?.trackId;
      const free = subtitleTrack({ clips: kept, tracks, assets }, cues, previous);
      const track = free ?? newVideoTracks(tracks, 1)[0];
      pushHistory(captureSnapshot());
      if (!free) setTracks((prev) => [track, ...prev]);
      const created = cues.map((cue) => textClip(look, track.id, cue));
      setClips([...kept, ...created]);
      setSelectedClipIds([]);
      setSelectedGapState(null);
      showToast(`${replaced.size ? 'ทำซับใหม่' : 'ใส่ซับ'} ${created.length} บรรทัดบนแทร็ก ${track.name} แล้ว — ⌘Z เพื่อย้อนกลับ`);
    },
    [clips, tracks, assets, captureSnapshot, pushHistory, setSelectedClipIds, showToast]
  );

  // ให้ซับทุกบรรทัดหน้าตาและตำแหน่งเหมือนคลิปข้อความนี้ (ข้อความและเวลาคงเดิม)
  const matchSubtitleLook = useCallback(
    (modelId: string, subtitleIds: string[]) => {
      const model = clips.find((c) => c.id === modelId);
      if (!model?.textStyle) return;
      const { textStyle, effects, transitionIn, transitionOut } = lookOf(model);
      const ids = new Set(subtitleIds);
      pushHistory(captureSnapshot());
      setClips((prev) =>
        prev.map((c) =>
          ids.has(c.id) ? { ...c, effects: { ...c.effects, ...effects }, textStyle: { ...textStyle, content: c.textStyle?.content ?? '' }, transitionIn, transitionOut } : c
        )
      );
      showToast(`ปรับซับอีก ${ids.size} บรรทัดให้เหมือนบรรทัดนี้แล้ว — ⌘Z เพื่อย้อนกลับ`);
    },
    [clips, captureSnapshot, pushHistory, showToast]
  );

  const setAssetProxyUrl = useCallback((assetId: string, proxyUrl: string | null) => {
    setAssets((prev) => {
      const existing = prev[assetId];
      if (!existing) return prev;
      return {
        ...prev,
        [assetId]: { ...existing, proxyUrl },
      };
    });
  }, []);

  const updateClipEffects = useCallback(
    (clipId: string, patch: Partial<ClipEffects>) => {
      setClips((prev) =>
        prev.map((c) => {
          if (c.id !== clipId) return c;
          const nextEffects = { ...c.effects, ...patch };
          let nextDuration = c.duration;
          // If speed changed, adjust clip timeline duration proportionally
          if (patch.speed !== undefined && patch.speed !== c.effects.speed) {
            const oldSpeed = c.effects.speed || 1;
            const sourceUsed = c.duration * oldSpeed;
            nextDuration = Math.max(0.1, sourceUsed / patch.speed);
          }
          return { ...c, duration: nextDuration, effects: nextEffects };
        })
      );
    },
    []
  );

  const setClipSpeed = useCallback(
    (clipId: string, rawSpeed: number, ripple = true) => {
      const target = clips.find((c) => c.id === clipId);
      if (!target) return;
      const tr = tracks.find((t) => t.id === target.trackId);
      if (tr?.locked) {
        showToast(`แทร็ก ${tr.name} ถูกล็อกอยู่`);
        return;
      }
      const nextSpeed = Math.max(0.25, Math.min(4, Number(rawSpeed.toFixed(2))));
      const oldSpeed = target.effects.speed || 1;
      if (Math.abs(nextSpeed - oldSpeed) < 0.001) return;

      const sourceUsed = target.duration * oldSpeed;
      const nextDuration = Math.max(0.1, sourceUsed / nextSpeed);
      const delta = nextDuration - target.duration;
      const oldEnd = target.startTime + target.duration;

      pushHistory(captureSnapshot());
      setSelectedGapState(null);
      setClips((prev) =>
        prev.map((c) => {
          if (c.id === clipId) {
            return {
              ...c,
              duration: nextDuration,
              effects: { ...c.effects, speed: nextSpeed },
            };
          }
          if (ripple && c.trackId === target.trackId && c.startTime >= oldEnd - 0.01) {
            return { ...c, startTime: Math.max(0, c.startTime + delta) };
          }
          return c;
        })
      );
      showToast(
        `ปรับความเร็ว "${target.name}" เป็น ${nextSpeed}x (${nextDuration.toFixed(2)} วิ${
          ripple ? ' · Ripple' : ''
        })`
      );
    },
    [clips, tracks, captureSnapshot, pushHistory, showToast]
  );

  const updateClipText = useCallback((clipId: string, patch: Partial<TextStyle>) => {
    setClips((prev) =>
      prev.map((c) =>
        c.id === clipId
          ? {
              ...c,
              name: patch.content ? patch.content.slice(0, 24) : c.name,
              textStyle: { ...(c.textStyle || DEFAULT_TEXT_STYLE), ...patch },
            }
          : c
      )
    );
  }, []);

  const toggleTrackProp = useCallback((trackId: string, prop: 'muted' | 'solo' | 'locked') => {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, [prop]: !t[prop] } : t)));
    if (prop === 'locked') {
      setSelectedGapState((prev) => (prev && prev.trackId === trackId ? null : prev));
    }
  }, []);

  const addMarkerAtPlayhead = useCallback(() => {
    pushHistory(captureSnapshot());
    setMarkers((prev) => [
      ...prev,
      { id: uid('mk'), time: playhead, label: `M${prev.length + 1}`, color: '#22c55e' },
    ]);
    showToast('เพิ่ม Marker (M)');
  }, [playhead, captureSnapshot, pushHistory, showToast]);

  const timelineDuration = Math.max(
    10,
    clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0)
  );

  const exportProjectJson = useCallback((): ProjectData => {
    return {
      version: 1,
      sequence,
      tracks,
      clips,
      assets,
      markers,
      inPoint,
      outPoint,
    };
  }, [sequence, tracks, clips, assets, markers, inPoint, outPoint]);

  /** เพิ่มทุกครั้งที่โหลดโปรเจกต์ — App ใช้ตรวจว่าไฟล์สื่อของโปรเจกต์ใหม่อยู่ครบไหม */
  const [loadCount, setLoadCount] = useState(0);
  /**
   * โหลดโปรเจกต์ขึ้นไทม์ไลน์
   * เปิดงานอื่น: เริ่มประวัติใหม่ Undo ต้องไม่พาไทม์ไลน์ของงานก่อนหน้ากลับมาในชื่อไฟล์ของงานนี้
   * undoable: แทนที่ไทม์ไลน์ของงานเดิม (Auto Draft, ตกแต่งไทม์ไลน์) กด Undo กลับได้
   */
  const loadProjectJson = useCallback(
    (data: ProjectData, undoable = false) => {
      setLoadCount((n) => n + 1);
      if (undoable) pushHistory(captureSnapshot(true));
      else {
        historyRef.current = [];
        futureRef.current = [];
      }
      if (data.sequence) setSequence(data.sequence);
      if (data.tracks) setTracks(data.tracks);
      if (data.clips) {
        setClips(
          ensureLinkedAudioClips(
            fillTitles(data.clips, data.sequence || sequence),
            data.assets || assets,
            data.tracks || tracks
          )
        );
      }
      if (data.assets) {
        assetsRef.current = data.assets;
        setAssets(data.assets);
      }
      if (data.markers) setMarkers(data.markers);
      setInPoint(data.inPoint ?? null);
      setOutPoint(data.outPoint ?? null);
      setSelectedClipIds([]);
      setSelectedGapState(null);
      setPlayhead(0);
      showToast(`โหลดโปรเจกต์ "${data.sequence?.name || 'Project'}" แล้ว`);
    },
    [captureSnapshot, pushHistory, showToast, setSelectedClipIds]
  );

  // แทรกโปรเจกต์ insert ลง timeline ปัจจุบันที่เวลา `at` (ไม่แทนที่ของเดิม, Undo ได้ในครั้งเดียว)
  const insertProjectJson = useCallback(
    (data: ProjectData, at: number, label: string) => {
      const plan = planProjectInsert(
        { tracks, clips, assets: assetsRef.current },
        { ...data, clips: ensureLinkedAudioClips(fillTitles(data.clips, data.sequence), data.assets, data.tracks) },
        at,
        uid
      );
      if (plan.clips.length === 0) {
        showToast(`แทรก "${label}" ไม่ได้ — ไม่พบไฟล์วิดีโอของ insert นี้`);
        return;
      }
      pushHistory(captureSnapshot());
      if (plan.newAssets.length > 0) {
        const next = { ...assetsRef.current };
        for (const a of plan.newAssets) next[a.id] = a;
        assetsRef.current = next;
        setAssets(next);
      }
      if (plan.tracks !== tracks) setTracks(plan.tracks);
      setClips((prev) => [...prev, ...plan.clips]);
      setSelectedClipIds(plan.clips.map((c) => c.id));

      const where = plan.videoTrackNames.length > 0 ? ` ลง ${plan.videoTrackNames.join(', ')}` : '';
      const notes = [
        plan.skipped > 0 ? `ข้าม ${plan.skipped} ชิ้นที่ไม่พบไฟล์` : '',
        plan.coversText ? 'บังข้อความเดิมบางส่วน' : '',
        data.sequence.width !== sequence.width || data.sequence.height !== sequence.height
          ? 'ขนาดภาพไม่ตรงกับโปรเจกต์นี้'
          : '',
      ].filter(Boolean);
      showToast(
        `แทรก "${label}" ${plan.clips.length} ชิ้น${where} แล้ว${notes.length ? ` · โปรดเช็ก: ${notes.join(', ')}` : ''}`
      );
    },
    [tracks, clips, sequence, captureSnapshot, pushHistory, setSelectedClipIds, showToast]
  );

  const resetProject = useCallback(() => {
    setSequence({ name: 'Sequence 01', width: 1920, height: 1080, fps: 30 });
    assetsRef.current = {};
    setAssets({});
    setTracks(INITIAL_TRACKS);
    setClips([]);
    setMarkers([]);
    setInPoint(null);
    setOutPoint(null);
    setSelectedClipIds([]);
    setSelectedGapState(null);
    setPlayhead(0);
    setIsPlaying(false);
    setPlaybackRate(1);
    historyRef.current = [];
    futureRef.current = [];
    showToast('เริ่มโปรเจกต์ใหม่แล้ว');
  }, [showToast, setSelectedClipIds]);

  return {
    sequence,
    setSequence,
    assets,
    addAssets,
    relinkAssets,
    removeAssets,
    tracks,
    setTracks,
    toggleTrackProp,
    clips,
    setClips,
    markers,
    addMarkerAtPlayhead,
    inPoint,
    setInPoint,
    outPoint,
    setOutPoint,
    selectedClipIds,
    setSelectedClipIds,
    selectedGap,
    selectGap,
    tool,
    setTool,
    snapEnabled,
    setSnapEnabled,
    zoom,
    setZoom,
    playhead,
    setPlayhead,
    isPlaying,
    setIsPlaying,
    playbackRate,
    setPlaybackRate,
    timelineDuration,
    toast,
    showToast,
    captureSnapshot,
    pushHistory,
    undo,
    redo,
    addAssetToTimeline,
    addAssetsToTimeline,
    editSourceRange,
    addTextClip,
    addOverlayGroup,
    cutAtTime,
    rippleTrimStartToPlayhead,
    rippleTrimEndToPlayhead,
    deleteSelected,
    unlinkClips,
    linkClips,
    deleteLinkedAudio,
    deleteGap,
    updateClip,
    updateClipsBatch,
    removeRanges,
    jumpZoom,
    insertFreezeFrame,
    addBlurBackground,
    updateClipEffects,
    setClipSpeed,
    updateClipText,
    updateClipTransitions,
    updateClipKeyframes,
    copySelectedClips,
    pasteClips,
    duplicateSelectedClips,
    cloneClipsInPlace,
    hasCopiedAttributes,
    copyClipAttributes,
    pasteClipAttributes,
    pasteClipColor,
    selectTrackForward,
    addTrack,
    removeTrack,
    swapTracks,
    addSubtitleClips,
    placeSubtitles,
    matchSubtitleLook,
    proxyEnabled,
    setProxyEnabled,
    rippleDeleteMode,
    setRippleDeleteMode,
    setAssetProxyUrl,
    exportProjectJson,
    loadProjectJson,
    loadCount,
    insertProjectJson,
    resetProject,
  };
}
