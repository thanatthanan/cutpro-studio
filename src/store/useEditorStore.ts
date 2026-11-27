import { useState, useCallback, useRef, useEffect } from 'react';
import {
  ClipEffects,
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
  Track,
} from '../types/editor';
import { uid } from '../utils/timecode';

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
  const [tracks, setTracks] = useState<Track[]>(saved?.tracks || INITIAL_TRACKS);
  const [clips, setClips] = useState<TimelineClip[]>(saved?.clips || []);
  const [markers, setMarkers] = useState<Marker[]>(saved?.markers || []);
  const [inPoint, setInPoint] = useState<number | null>(saved?.inPoint ?? null);
  const [outPoint, setOutPoint] = useState<number | null>(saved?.outPoint ?? null);

  useEffect(() => {
    try {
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
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(data));
    } catch {}
  }, [sequence, tracks, clips, assets, markers, inPoint, outPoint]);

  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [tool, setTool] = useState<EditorTool>('select');
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(40); // pixels per second
  const [playhead, setPlayhead] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [toast, setToast] = useState<string | null>(null);

  const historyRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const toastTimerRef = useRef<number | null>(null);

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
    showToast('Redo');
  }, [captureSnapshot, showToast]);

  const addAssets = useCallback((newAssets: MediaAsset[]) => {
    setAssets((prev) => {
      const next = { ...prev };
      for (const a of newAssets) {
        next[a.id] = a;
      }
      return next;
    });
  }, []);

  const addAssetToTimeline = useCallback(
    (asset: MediaAsset, targetTrackId?: string, startAt?: number) => {
      pushHistory(captureSnapshot());
      const defaultTrack =
        targetTrackId ||
        (asset.mediaType === 'audio' ? 'a1' : 'v1');

      setClips((prev) => {
        let startTime = startAt;
        if (startTime === undefined) {
          const trackClips = prev.filter((c) => c.trackId === defaultTrack);
          startTime = trackClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
        }
        const newClip: TimelineClip = {
          id: uid('clip'),
          assetId: asset.id,
          type: asset.mediaType,
          name: asset.name,
          trackId: defaultTrack,
          startTime: Math.max(0, startTime),
          duration: asset.duration,
          sourceStart: 0,
          sourceDuration: asset.duration,
          enabled: true,
          effects: { ...DEFAULT_EFFECTS },
        };
        setSelectedClipIds([newClip.id]);
        return [...prev, newClip];
      });
    },
    [captureSnapshot, pushHistory]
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

      const nextClips: TimelineClip[] = [];
      for (const c of clips) {
        const shouldConsider = specificClipId
          ? c.id === specificClipId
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
      showToast(ripple ? 'Ripple Delete (⇧+Delete)' : 'ลบคลิปแล้ว');
    },
    [selectedClipIds, clips, tracks, captureSnapshot, pushHistory, showToast]
  );

  const updateClip = useCallback(
    (clipId: string, updater: (c: TimelineClip) => TimelineClip, saveHistory = false) => {
      if (saveHistory) pushHistory(captureSnapshot());
      setClips((prev) => prev.map((c) => (c.id === clipId ? updater(c) : c)));
    },
    [captureSnapshot, pushHistory]
  );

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
      if (data.clips) setClips(data.clips);
      if (data.assets) setAssets(data.assets);
      if (data.markers) setMarkers(data.markers);
      setInPoint(data.inPoint ?? null);
      setOutPoint(data.outPoint ?? null);
      setSelectedClipIds([]);
      setPlayhead(0);
      showToast(`โหลดโปรเจกต์ "${data.sequence?.name || 'Project'}" แล้ว`);
    },
    [captureSnapshot, pushHistory, showToast]
  );

  const resetProject = useCallback(() => {
    setSequence({ name: 'Sequence 01', width: 1920, height: 1080, fps: 30 });
    setAssets({});
    setTracks(INITIAL_TRACKS);
    setClips([]);
    setMarkers([]);
    setInPoint(null);
    setOutPoint(null);
    setSelectedClipIds([]);
    setPlayhead(0);
    setIsPlaying(false);
    setPlaybackRate(1);
    historyRef.current = [];
    futureRef.current = [];
    try {
      localStorage.removeItem(AUTOSAVE_KEY);
    } catch {}
    showToast('เริ่มโปรเจกต์ใหม่แล้ว');
  }, [showToast]);

  return {
    sequence,
    setSequence,
    assets,
    addAssets,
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
    addTextClip,
    cutAtTime,
    rippleTrimStartToPlayhead,
    rippleTrimEndToPlayhead,
    deleteSelected,
    updateClip,
    updateClipEffects,
    updateClipText,
    exportProjectJson,
    loadProjectJson,
    resetProject,
  };
}
