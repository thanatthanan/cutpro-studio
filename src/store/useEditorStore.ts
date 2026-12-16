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
import { SrtCue } from '../utils/srt';

interface Snapshot {
  tracks: Track[];
  clips: TimelineClip[];
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
}

const MAX_HISTORY = 50;
const AUTOSAVE_KEY = 'cutpro_studio_autosave_v1';

function loadAutosave(): Partial<ProjectData> | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    return raw ? JSON.parse(raw) : null;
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
  const saved = useRef(loadAutosave()).current;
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
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(data));
    } catch {}

    if (clips.length === 0 && Object.keys(assets).length === 0) return;
    const timer = window.setTimeout(() => {
      fetch('/api/project/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data,
          filePath: '/Users/maybay/.gemini/antigravity/scratch/cutpro-studio/.cache/autosave.cutpro.json',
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

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const pushHistory = useCallback(
    (snap: Snapshot) => {
      historyRef.current = [...historyRef.current.slice(-(MAX_HISTORY - 1)), snap];
      futureRef.current = [];
    },
    []
  );

  const captureSnapshot = useCallback((): Snapshot => {
    return {
      tracks: JSON.parse(JSON.stringify(tracks)),
      clips: JSON.parse(JSON.stringify(clips)),
      markers: JSON.parse(JSON.stringify(markers)),
      inPoint,
      outPoint,
    };
  }, [tracks, clips, markers, inPoint, outPoint]);

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) {
      showToast('ไม่มีรายการให้ Undo');
      return;
    }
    futureRef.current.push(captureSnapshot());
    setTracks(prev.tracks);
    setClips(prev.clips);
    setMarkers(prev.markers);
    setInPoint(prev.inPoint);
    setOutPoint(prev.outPoint);
    setSelectedGapState(null);
    showToast('Undo');
  }, [captureSnapshot, showToast]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) {
      showToast('ไม่มีรายการให้ Redo');
      return;
    }
    historyRef.current.push(captureSnapshot());
    setTracks(next.tracks);
    setClips(next.clips);
    setMarkers(next.markers);
    setInPoint(next.inPoint);
    setOutPoint(next.outPoint);
    setSelectedGapState(null);
    showToast('Redo');
  }, [captureSnapshot, showToast]);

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
      const defaultTrack =
        targetTrackId ||
        (asset.mediaType === 'audio' ? 'a1' : 'v1');
      const defaultAudioTrack =
        tracks.find((t) => t.type === 'audio' && !t.locked)?.id ||
        tracks.find((t) => t.type === 'audio')?.id ||
        'a1';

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
      const defaultAudioTrack =
        tracks.find((t) => t.type === 'audio' && !t.locked)?.id ||
        tracks.find((t) => t.type === 'audio')?.id ||
        'a1';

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
              trackId = 'v1';
            } else {
              trackId = targetTrackId;
            }
          } else {
            trackId = isAudio ? defaultAudioTrack : 'v1';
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

  const addTextClip = useCallback(
    (atTime?: number) => {
      pushHistory(captureSnapshot());
      const startTime = atTime !== undefined ? atTime : playhead;
      const newClip: TimelineClip = {
        id: uid('txt'),
        assetId: '',
        type: 'text',
        name: 'Title Text',
        trackId: 'v3',
        startTime: Math.max(0, startTime),
        duration: 5,
        sourceStart: 0,
        sourceDuration: 60,
        enabled: true,
        effects: { ...DEFAULT_EFFECTS },
        textStyle: { ...DEFAULT_TEXT_STYLE },
      };
      setClips((prev) => [...prev, newClip]);
      setSelectedClipIds([newClip.id]);
      showToast('เพิ่มข้อความบนแทร็ก V3 แล้ว');
    },
    [captureSnapshot, pushHistory, playhead, showToast]
  );

  // Razor / Cut clip at a specific time (C tool or Cmd+K)
  const cutAtTime = useCallback(
    (time: number, specificClipId?: string) => {
      const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));
      let didCut = false;

      const specificClip = specificClipId ? clips.find((c) => c.id === specificClipId) : undefined;
      const rightLinkMap = new Map<string, string>();
      const nextClips: TimelineClip[] = [];

      for (const c of clips) {
        const shouldConsider = specificClipId
          ? c.id === specificClipId || Boolean(specificClip?.linkId && c.linkId === specificClip.linkId)
          : selectedClipIds.length > 0
          ? selectedClipIds.includes(c.id)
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
          };
          const rightClip: TimelineClip = {
            ...c,
            id: uid('clip'),
            startTime: time,
            duration: rightDur,
            sourceStart: c.sourceStart + leftDur * speed,
            linkId: rightLinkId,
            effects: { ...c.effects },
            textStyle: c.textStyle ? { ...c.textStyle } : undefined,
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
        // Shift subsequent clips on each affected track left by deleted clip duration
        for (const del of toDelete) {
          remaining = remaining.map((c) => {
            if (c.trackId === del.trackId && c.startTime >= del.startTime + del.duration - 0.01) {
              return { ...c, startTime: Math.max(0, c.startTime - del.duration) };
            }
            return c;
          });
        }
      }

      setClips(remaining);
      setSelectedClipIds([]);
      setSelectedGapState(null);
      showToast(ripple ? 'Ripple Delete (⇧+Delete)' : 'ลบคลิปแล้ว');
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

  const loadProjectJson = useCallback(
    (data: ProjectData) => {
      pushHistory(captureSnapshot());
      if (data.sequence) setSequence(data.sequence);
      if (data.tracks) setTracks(data.tracks);
      if (data.clips) {
        setClips(
          ensureLinkedAudioClips(
            data.clips,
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
    try {
      localStorage.removeItem(AUTOSAVE_KEY);
    } catch {}
    showToast('เริ่มโปรเจกต์ใหม่แล้ว');
  }, [showToast, setSelectedClipIds]);

  return {
    sequence,
    setSequence,
    assets,
    addAssets,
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
    addTextClip,
    cutAtTime,
    rippleTrimStartToPlayhead,
    rippleTrimEndToPlayhead,
    deleteSelected,
    unlinkClips,
    deleteLinkedAudio,
    deleteGap,
    updateClip,
    updateClipsBatch,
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
    selectTrackForward,
    addTrack,
    removeTrack,
    swapTracks,
    addSubtitleClips,
    proxyEnabled,
    setProxyEnabled,
    setAssetProxyUrl,
    exportProjectJson,
    loadProjectJson,
    resetProject,
  };
}
