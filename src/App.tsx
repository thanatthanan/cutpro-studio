import React, { useEffect, useRef, useState } from 'react';
import { Folder, Sliders, HardDrive, RefreshCw, PanelRight, LayoutTemplate, Film, ScanSearch, ScrollText, Type } from 'lucide-react';

type LayoutPreset = 'classic' | 'vertical-right';
import { useEditorStore } from './store/useEditorStore';
import { AppView, TopMenuBar } from './components/TopMenuBar';
import { ClipsPage } from './components/ClipsPage';
import { ProjectBin } from './components/ProjectBin';
import { EffectControls } from './components/EffectControls';
import { TitleGallery } from './components/TitleGallery';
import { NasAssetsLibrary, NasAssetItem } from './components/NasAssetsLibrary';
import { ProgramMonitor } from './components/ProgramMonitor';
import { SlipPreview } from './components/SlipPreview';
import { SourceMonitor } from './components/SourceMonitor';
import { Timeline } from './components/Timeline';
import { ExportModal, ExportJobState, ExportRequestSettings, INITIAL_EXPORT_JOB } from './components/ExportModal';
import { ExportConflict, ExportConflictModal } from './components/ExportConflictModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SubtitlesModal } from './components/SubtitlesModal';
import { AutoDraftModal } from './components/AutoDraftModal';
import { FinishJobModal } from './components/FinishJobModal';
import { PostKitModal } from './components/PostKitModal';
import { NewClipModal, type NewClip } from './components/NewClipModal';
import { AiLocalMenu } from './components/AiLocalMenu';
import { PolishModal } from './components/PolishModal';
import { ColorMatchModal } from './components/ColorMatchModal';
import { SilenceCutModal } from './components/SilenceCutModal';
import { TranscriptPanel } from './components/TranscriptPanel';
import { ShotFinder, type ShotMode } from './components/ShotFinder';
import { existingSubtitles } from './utils/subtitles';
import { AutoDuckModal } from './components/AutoDuckModal';
import { VoiceModal } from './components/VoiceModal';
import { JumpZoomModal } from './components/JumpZoomModal';
import { PriceTagModal } from './components/PriceTagModal';
import { APP_VERSION } from './version';
import { countProblems } from './utils/exportCheck';
import { SaveConflict, SaveConflictModal } from './components/SaveConflictModal';
import { RecoverModal, RecoverView, UnsavedWork } from './components/RecoverModal';
import type { ProjectCopy } from './components/CopiesList';
import { getAutosaveId, getTabProjectPath, getTabProjectVersion, openAutosaveIds, setTabProjectPath, startNewAutosave } from './utils/tabStorage';
import { applyRelink, RelinkResult, relinkMessage } from './utils/relink';
import { projectName, versionLabel } from './utils/projectName';
import { shortcutKey } from './utils/shortcutKey';
import { slipBy, slipGroup, slipRoom } from './utils/slip';
import { tracksUp } from './utils/tracks';
import { placeShots, replaceShot, restoreClips, type Placement } from './utils/shots';
import { uid } from './utils/timecode';
import { dressClips } from './utils/titles';
import { request } from './utils/useTranscripts';
import { applyFillCrop, isLowResCrop } from './utils/autoCrop';
import { ClipEffects, MediaAsset, ProjectData, TimelineClip } from './types/editor';

const ACTIVE_EXPORT_KEY = 'cutpro_active_export_v1';

/** ส่งคำสั่งยกเลิกจนถึง · ช่วงที่ API กำลังเริ่มใหม่ Export ยังทำอยู่ ถ้าส่งครั้งเดียวแล้วพลาด งานที่ยกเลิกจะทำต่อจนเสร็จ */
async function sendCancel(jobId: string) {
  for (let i = 0; i < 60; i++) {
    const res = await fetch(`/api/export/${jobId}/cancel`, { method: 'POST' }).catch(() => null);
    if (res?.ok || res?.status === 404) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

export default function App() {
  const store = useEditorStore();
  const [leftTab, setLeftTab] = useState<'project' | 'titles' | 'effects' | 'nas' | 'source' | 'speech' | 'shots'>('project');
  const [shotMode, setShotMode] = useState<ShotMode>('search');
  const [sourceAssetId, setSourceAssetId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ percent: number; label: string } | null>(null);
  const [reloadingFootage, setReloadingFootage] = useState(false);
  const [mediaReloadKey, setMediaReloadKey] = useState(0);
  const [showExport, setShowExport] = useState(false);
  const [exportJob, setExportJob] = useState<ExportJobState>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_EXPORT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.jobId && parsed?.status === 'running') {
          return { ...INITIAL_EXPORT_JOB, ...parsed };
        }
      }
    } catch {}
    return INITIAL_EXPORT_JOB;
  });
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSubtitles, setShowSubtitles] = useState(false);
  const [showAutoDraft, setShowAutoDraft] = useState(false);
  const [showFinishJob, setShowFinishJob] = useState(false);
  /** คลิปที่กำลังเตรียมชุดโพสต์ · null ใน file = งานที่ยังไม่เคยเซฟ */
  const [postKit, setPostKit] = useState<{ file: string | null } | null>(null);
  const [showNewClip, setShowNewClip] = useState(false);
  // เปิดแอปครั้งแรกหรือเปิดจากลิงก์งานได้หน้าตัดต่อ ครั้งต่อไปได้หน้าที่ใช้ล่าสุด
  const [view, setView] = useState<AppView>(() => {
    try {
      return !new URLSearchParams(window.location.search).has('project') && localStorage.getItem('cutpro_view_v1') === 'clips' ? 'clips' : 'edit';
    } catch {
      return 'edit';
    }
  });
  const [showPolish, setShowPolish] = useState(false);
  const [showSilenceCut, setShowSilenceCut] = useState(false);
  const [showAutoDuck, setShowAutoDuck] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [showJumpZoom, setShowJumpZoom] = useState(false);
  const [showShorts, setShowShorts] = useState(false);
  const [showPriceTag, setShowPriceTag] = useState(false);
  const [showColorMatch, setShowColorMatch] = useState(false);
  const [colorMatchInit, setColorMatchInit] = useState<{ refId?: string; targetIds?: string[] }>({});
  const lastColorRefRef = useRef<string | null>(null);
  // ต้นแบบตำแหน่ง/ซูม/องศา (สำหรับคลิปที่ถ่ายมุมเดียวกัน)
  const [copiedTransform, setCopiedTransform] = useState<{
    label: string;
    effects: Pick<ClipEffects, 'scale' | 'posX' | 'posY' | 'rotation'>;
    keyframes: TimelineClip['keyframes'];
    aspect: number;
  } | null>(null);
  const [subtitleClipId, setSubtitleClipId] = useState<string | null>(null);
  const [timelineHeight, setTimelineHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('cutpro_timeline_height_v1'));
      return saved >= 180 && saved <= 650 ? saved : 330;
    } catch {
      return 330;
    }
  });
  const [leftPanelWidthPct, setLeftPanelWidthPct] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('cutpro_left_width_v1'));
      return saved >= 24 && saved <= 65 ? saved : 40;
    } catch {
      return 40;
    }
  });
  const [layoutPreset, setLayoutPreset] = useState<LayoutPreset>(() => {
    try {
      return localStorage.getItem('cutpro_layout_preset_v1') === 'vertical-right' ? 'vertical-right' : 'classic';
    } catch {
      return 'classic';
    }
  });
  const [monitorWidthPx, setMonitorWidthPx] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('cutpro_monitor_width_v1'));
      return saved >= 260 && saved <= 2000 ? saved : 460;
    } catch {
      return 460;
    }
  });
  const [proxyStatus, setProxyStatus] = useState<{
    running: boolean;
    completed: number;
    total: number;
    currentName: string;
  } | null>(null);
  const [currentProjectPath, setCurrentProjectPath] = useState<string | null>(getTabProjectPath);

  const [saveConflict, setSaveConflict] = useState<SaveConflict | null>(null);
  const [exportConflict, setExportConflict] = useState<ExportConflict | null>(null);

  // version = เวอร์ชันไฟล์ที่เพิ่งเปิด/เซฟ (null เมื่อยังไม่มีไฟล์)
  const rememberProjectPath = (p: string | null, version: string | null) => {
    setCurrentProjectPath(p);
    setTabProjectPath(p, version);
  };

  // งานที่บันทึกอัตโนมัติไว้แต่ยังไม่ได้เซฟ (ไม่รวมงานที่เปิดอยู่ในแท็บไหนก็ตาม)
  const [unsavedWork, setUnsavedWork] = useState<UnsavedWork[]>([]);
  const [recoverView, setRecoverView] = useState<RecoverView | null>(null);
  // ช็อตที่กำลังลากเลื่อนช่วงภาพ · still = คลิปที่จอ Program ค้างไว้ตอนภาพคู่บังอยู่ เครื่องจะได้ถอดภาพให้ภาพคู่อย่างเดียว
  // over = เวลาบนเส้นเวลาตอนปล่อยเมาส์ ภาพคู่ยังบังต่อจนจอ Program ขึ้นภาพใหม่
  const [slipping, setSlipping] = useState<{ id: string; still?: TimelineClip[]; over?: number } | null>(null);
  const refreshUnsavedWork = async () => {
    try {
      const res = await fetch(`/api/autosave?own=${getAutosaveId()}`);
      if (!res.ok) return;
      const { items } = (await res.json()) as { items: UnsavedWork[] };
      const open = await openAutosaveIds();
      setUnsavedWork(items.filter((i) => !open.has(i.id)));
    } catch {}
  };
  useEffect(() => {
    void refreshUnsavedWork();
    window.addEventListener('focus', refreshUnsavedWork); // แท็บอื่นอาจเพิ่งปิดไปทั้งที่ยังไม่ได้เซฟ
    return () => window.removeEventListener('focus', refreshUnsavedWork);
  }, [recoverView === null]);

  // เปลี่ยนไปทำอีกงาน: งานเดิมที่ยังไม่ได้เซฟอยู่ในไฟล์บันทึกอัตโนมัติของมันเอง กู้คืนได้
  const changeView = (next: AppView) => {
    if (next === 'clips') {
      store.setIsPlaying(false);
      document.querySelectorAll<HTMLMediaElement>('.workspace-body video, .workspace-body audio').forEach((m) => m.pause());
    }
    setView(next);
    try {
      localStorage.setItem('cutpro_view_v1', next);
    } catch {}
  };

  const switchProject = (p: string | null, version: string | null, autosaveId?: string) => {
    changeView('edit'); // เปิดงานจากหน้างานคลิป ต้องได้เห็นงานนั้น
    if (window.location.search) window.history.replaceState({}, '', window.location.pathname); // โหลดหน้าใหม่ต้องได้งานนี้ ไม่ใช่งานใน ?project=
    startNewAutosave(autosaveId);
    rememberProjectPath(p, version);
    void refreshUnsavedWork();
  };

  useEffect(() => {
    const fileName = currentProjectPath ? currentProjectPath.split('/').pop() : null;
    document.title = fileName
      ? `${fileName} — CutPro Studio v${APP_VERSION}`
      : `CutPro Studio v${APP_VERSION} — Non-Linear Video Editor`;
  }, [currentProjectPath]);

  // Persistent Export job polling (stays live even when ExportModal is closed or page reloads)
  // ไฟล์เสร็จแล้วยังถามต่อจนกว่าจะตรวจวิดีโอเสร็จ
  const checkingExport = exportJob.status === 'done' && Boolean(exportJob.check?.running);
  useEffect(() => {
    if (!exportJob.jobId || (exportJob.status !== 'running' && !checkingExport)) return;
    const activeJobId = exportJob.jobId;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/export/${activeJobId}`);
        if (!res.ok && res.status !== 404) return; // API กำลังเริ่มใหม่ งานยังทำอยู่ ถามใหม่รอบหน้า
        if (checkingExport) {
          const { check = null } = res.ok ? await res.json() : {};
          if (check?.running) return;
          window.clearInterval(timer);
          setExportJob((prev) => (prev.jobId === activeJobId ? { ...prev, check } : prev));
          if (check?.problems?.length) store.showToast(`ตรวจวิดีโอที่ Export แล้ว: ${countProblems(check.problems)} กด "รายละเอียด" ด้านบนเพื่อดู`, 8000);
          return;
        }
        if (res.status === 404) {
          try {
            localStorage.removeItem(ACTIVE_EXPORT_KEY);
          } catch {}
          setExportJob(INITIAL_EXPORT_JOB);
          window.clearInterval(timer);
          return;
        }
        const data = await res.json();
        if (data.status === 'done') {
          try {
            localStorage.removeItem(ACTIVE_EXPORT_KEY);
          } catch {}
          setExportJob((prev) => ({
            ...prev,
            status: 'done',
            progress: 100,
            elapsedSec: data.elapsedSec ?? prev.elapsedSec,
            outputPath: data.outputPath || prev.outputPath,
            phase: null,
            loudness: data.loudness || null,
            check: data.check || null,
          }));
          store.showToast(
            !data.outputPath || data.outputPath === exportJob.outputPath
              ? 'Export เสร็จสมบูรณ์!'
              : `Export เสร็จแล้ว ไฟล์เดิมยังอยู่ จึงใช้ชื่อ ${data.outputPath.split('/').pop()}`
          );
          window.clearInterval(timer);
        } else if (data.status === 'error') {
          try {
            localStorage.removeItem(ACTIVE_EXPORT_KEY);
          } catch {}
          setExportJob((prev) => ({
            ...prev,
            status: 'error',
            elapsedSec: data.elapsedSec ?? prev.elapsedSec,
            errorMsg: data.error || 'เกิดข้อผิดพลาดระหว่าง Export',
          }));
          store.showToast('Export เกิดข้อผิดพลาด');
          window.clearInterval(timer);
        } else if (data.status === 'cancelled') {
          try {
            localStorage.removeItem(ACTIVE_EXPORT_KEY);
          } catch {}
          setExportJob((prev) => ({ ...prev, status: 'cancelled' }));
          window.clearInterval(timer);
        } else {
          setExportJob((prev) => ({
            ...prev,
            progress: data.progress || 0,
            elapsedSec: data.elapsedSec || 0,
            phase: data.phase || null,
            queue: data.queue || null,
          }));
        }
      } catch {}
    }, 500);
    return () => window.clearInterval(timer);
  }, [exportJob.jobId, exportJob.status, checkingExport]);

  // นับว่าแต่ละไฟล์ใน Bin ถูกวางบนไทม์ไลน์กี่คลิป (ไม่นับเสียงที่ลิงก์ติดมากับวิดีโอซ้ำ)
  const binUsedCounts = React.useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of store.clips) {
      if (!c.assetId || (c.type === 'audio' && c.linkId)) continue;
      m[c.assetId] = (m[c.assetId] || 0) + 1;
    }
    return m;
  }, [store.clips]);

  // Preview monitor: ลาก resize บนคลิปที่มี keyframe scale → ปรับ keyframe ทั้งชุดตามสัดส่วน (คงการซูมไว้)
  const updateEffectsFromMonitor = (clipId: string, patch: Partial<ClipEffects>) => {
    const clip = store.clips.find((c) => c.id === clipId);
    if (patch.scale === undefined || !clip?.keyframes?.scale?.length) {
      store.updateClipEffects(clipId, patch);
      return;
    }
    store.updateClip(clipId, (c) => {
      const base = c.effects.scale || 100;
      const ratio = (patch.scale as number) / base;
      const scaleKf = (c.keyframes?.scale || []).map((k) => ({
        ...k,
        value: Math.max(10, Math.min(400, Math.round(k.value * ratio * 10) / 10)),
      }));
      return { ...c, effects: { ...c.effects, ...patch }, keyframes: { ...c.keyframes, scale: scaleKf } };
    });
  };

  // Fill / Fit / Reset: ตั้งค่าแน่นอน และล้าง keyframe ของค่านั้น
  const setTransformAbsolute = (clipId: string, patch: Partial<ClipEffects>) => {
    store.updateClip(clipId, (c) => {
      const kf = { ...(c.keyframes || {}) };
      for (const k of ['scale', 'posX', 'posY'] as const) {
        if (patch[k] !== undefined) delete kf[k];
      }
      return { ...c, effects: { ...c.effects, ...patch }, keyframes: kf };
    });
  };

  // เปิดจับคู่สี: 'reference' = ตั้งคลิปนี้เป็นต้นแบบ · 'target' = ปรับคลิปที่เลือก (ใช้ต้นแบบล่าสุดถ้ามี)
  const openColorMatch = (mode: 'reference' | 'target' | 'menu', ids: string[] = []) => {
    const exists = (id: string | null) => !!id && store.clips.some((c) => c.id === id);
    if (mode === 'reference') {
      lastColorRefRef.current = ids[0] || null;
      setColorMatchInit({ refId: ids[0] });
    } else {
      const targetIds =
        mode === 'menu'
          ? store.clips.filter((c) => c.type === 'video' && store.selectedClipIds.includes(c.id)).map((c) => c.id)
          : ids;
      const ref = exists(lastColorRefRef.current) && !targetIds.includes(lastColorRefRef.current!) ? lastColorRefRef.current! : undefined;
      setColorMatchInit(
        mode === 'menu' && (!ref || targetIds.length === 0) ? {} : { refId: ref, targetIds }
      );
    }
    setShowColorMatch(true);
  };

  // Freeze Frame ที่หัวอ่าน: คลิปวิดีโอที่เลือก (ถ้าอยู่ใต้หัวอ่าน) หรือคลิปวิดีโอบนสุดที่หัวอ่านอยู่
  const freezeBusyRef = useRef(false);
  const handleFreezeFrame = async () => {
    if (freezeBusyRef.current) return;
    const t = store.playhead;
    const under = store.clips.filter(
      (c) => c.type === 'video' && c.enabled && t >= c.startTime && t <= c.startTime + c.duration && store.assets[c.assetId]
    );
    const order = (id: string) => store.tracks.find((tr) => tr.id === id)?.order ?? 0;
    const target =
      under.find((c) => store.selectedClipIds.includes(c.id)) ||
      [...under].sort((a, b) => order(b.trackId) - order(a.trackId))[0];
    if (!target) {
      store.showToast('วางหัวอ่านบนคลิปวิดีโอก่อน แล้วกด ⇧F');
      return;
    }
    const asset = store.assets[target.assetId] as MediaAsset & { isHdr?: boolean };
    const speed = target.effects.speed || 1;
    const fps = asset.fps || 30;
    const maxSrc = target.sourceStart + target.duration * speed - 1 / fps;
    const srcTime = Math.max(target.sourceStart, Math.min(maxSrc, target.sourceStart + (t - target.startTime) * speed));
    freezeBusyRef.current = true;
    store.showToast('กำลังดึงภาพนิ่ง...');
    try {
      const res = await fetch('/api/freeze-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: asset.path, time: srcTime, isHdr: !!asset.isHdr }),
      });
      const data = await res.json();
      if (!res.ok || !data.asset) throw new Error(data.error || 'ดึงภาพไม่สำเร็จ');
      store.insertFreezeFrame(target.id, t, data.asset, 2);
    } catch (err) {
      store.showToast(`Freeze Frame ไม่สำเร็จ: ${(err as Error).message}`);
    } finally {
      freezeBusyRef.current = false;
    }
  };

  const handleAutoCrop = (onlySelected: boolean, explicitIds?: string[]) => {
    const ids = new Set(explicitIds || store.selectedClipIds);
    const targets = store.clips.filter(
      (c) => c.type === 'video' && (!(onlySelected || explicitIds) || ids.has(c.id))
    );
    const changed = targets.filter((c) => applyFillCrop(c, store.assets[c.assetId], store.sequence) !== c);
    if (changed.length === 0) {
      store.showToast('ไม่มีคลิปที่ต้อง crop (สัดส่วนตรงกับโปรเจกต์ หรือ crop ไปแล้ว)');
      return;
    }
    const changedIds = new Set(changed.map((c) => c.id));
    store.updateClipsBatch(
      (c) => (changedIds.has(c.id) ? applyFillCrop(c, store.assets[c.assetId], store.sequence) : c),
      true
    );
    const low = changed.filter((c) => isLowResCrop(store.assets[c.assetId], store.sequence)).length;
    store.showToast(
      `Crop เต็มเฟรม ${changed.length} คลิปแล้ว` + (low ? ` — ${low} คลิปความละเอียดต่ำ ภาพอาจเบลอ` : '')
    );
  };

  const handleStartExport = async (settings: ExportRequestSettings, overwrite = false) => {
    setExportConflict(null);
    const before = exportJob;
    setExportJob({
      jobId: null,
      status: 'running',
      progress: 0,
      elapsedSec: 0,
      filename: settings.filename,
      codec: settings.codec,
      outputPath: '',
      errorMsg: '',
    });

    try {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tracks: store.tracks,
          clips: store.clips,
          assets: store.assets,
          settings: {
            ...settings,
            seqWidth: store.sequence.width,
            seqHeight: store.sequence.height,
          },
          projectPath: currentProjectPath,
          overwrite,
        }),
      });
      const data = await res.json();
      if (data.existing) {
        setExportJob(before);
        setExportConflict({ ...data.existing, settings });
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Export failed');
      const nextJob: ExportJobState = {
        jobId: data.jobId,
        status: 'running',
        progress: 0,
        elapsedSec: 0,
        filename: settings.filename,
        codec: settings.codec,
        outputPath: data.outputPath || '',
        errorMsg: '',
      };
      setExportJob(nextJob);
      try {
        localStorage.setItem(ACTIVE_EXPORT_KEY, JSON.stringify(nextJob));
      } catch {}
    } catch (err: unknown) {
      try {
        localStorage.removeItem(ACTIVE_EXPORT_KEY);
      } catch {}
      setExportJob((prev) => ({
        ...prev,
        status: 'error',
        errorMsg: err instanceof Error ? err.message : 'Export failed',
      }));
    }
  };

  const handleCancelExport = async () => {
    if (exportJob.jobId) void sendCancel(exportJob.jobId);
    try {
      localStorage.removeItem(ACTIVE_EXPORT_KEY);
    } catch {}
    setExportJob((prev) => ({ ...prev, status: 'cancelled' }));
    store.showToast('ยกเลิกการ Export แล้ว');
  };

  const handleRevealExport = async () => {
    if (!exportJob.outputPath) return;
    try {
      await fetch('/api/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: exportJob.outputPath }),
      });
    } catch {}
  };

  const handleDismissExportBar = () => {
    try {
      localStorage.removeItem(ACTIVE_EXPORT_KEY);
    } catch {}
    setExportJob(INITIAL_EXPORT_JOB);
  };

  // Auto-detect already generated 720p proxies on disk for current project assets
  useEffect(() => {
    const videoAssets = Object.values(store.assets).filter((a) => a.mediaType === 'video');
    if (videoAssets.length === 0) return;
    fetch('/api/proxy/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: videoAssets.map((a) => a.id) }),
    })
      .then((r) => (r.ok ? r.json() : { available: {} }))
      .then((d) => {
        if (!d.available) return;
        for (const [id, url] of Object.entries(d.available)) {
          if (typeof url === 'string' && store.assets[id]?.proxyUrl !== url) {
            store.setAssetProxyUrl(id, url);
          }
        }
      })
      .catch(() => {});
  }, [Object.keys(store.assets).length]);

  const handleGenerateProxies = async () => {
    const videoAssets = Object.values(store.assets).filter((a) => a.mediaType === 'video');
    if (videoAssets.length === 0) {
      store.showToast('ไม่มีไฟล์วิดีโอให้สร้าง Proxy');
      return;
    }
    setProxyStatus({ running: true, completed: 0, total: videoAssets.length, currentName: '' });
    try {
      const res = await fetch('/api/proxy/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assets: videoAssets }),
      });
      const data = await res.json();
      if (!res.ok || !data.jobId) throw new Error(data.error || 'Proxy generation failed');
      const jobId = data.jobId;
      const poll = window.setInterval(async () => {
        try {
          const stRes = await fetch(`/api/proxy/status/${jobId}`);
          const st = await stRes.json();
          setProxyStatus({
            running: st.status === 'running',
            completed: st.completed || 0,
            total: st.total || videoAssets.length,
            currentName: st.currentName || '',
          });
          if (st.proxyMap) {
            for (const [id, url] of Object.entries(st.proxyMap)) {
              if (typeof url === 'string') store.setAssetProxyUrl(id, url);
            }
          }
          if (st.status === 'done' || st.status === 'error') {
            window.clearInterval(poll);
            setProxyStatus(null);
            if (st.status === 'done') {
              store.setProxyEnabled(true);
              store.showToast(`สร้าง Proxy 720p ครบ ${st.completed}/${st.total} ไฟล์แล้ว (เปิดโหมด Proxy อัตโนมัติ)`);
            } else {
              store.showToast('สร้าง Proxy ไม่สำเร็จ');
            }
          }
        } catch {
          window.clearInterval(poll);
          setProxyStatus(null);
        }
      }, 700);
    } catch {
      setProxyStatus(null);
      store.showToast('ไม่สามารถสร้าง Proxy 720p ได้');
    }
  };

  const startResizeTimeline = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const origH = timelineHeight;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(180, Math.min(window.innerHeight - 240, origH + (startY - ev.clientY)));
      setTimelineHeight(next);
      try {
        localStorage.setItem('cutpro_timeline_height_v1', String(Math.round(next)));
      } catch {}
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const toggleLayoutPreset = () => {
    setLayoutPreset((prev) => {
      const next: LayoutPreset = prev === 'classic' ? 'vertical-right' : 'classic';
      try {
        localStorage.setItem('cutpro_layout_preset_v1', next);
      } catch {}
      return next;
    });
  };

  const startResizeMonitor = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const origW = monitorWidthPx;
    const onMove = (ev: MouseEvent) => {
      const maxW = Math.max(320, window.innerWidth - 520);
      const next = Math.max(260, Math.min(maxW, origW - (ev.clientX - startX)));
      setMonitorWidthPx(next);
      try {
        localStorage.setItem('cutpro_monitor_width_v1', String(Math.round(next)));
      } catch {}
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizeLeftPanel = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const origPct = leftPanelWidthPct;
    const onMove = (ev: MouseEvent) => {
      const deltaPct = ((ev.clientX - startX) / Math.max(400, window.innerWidth)) * 100;
      const next = Math.max(24, Math.min(65, origPct + deltaPct));
      setLeftPanelWidthPct(next);
      try {
        localStorage.setItem('cutpro_left_width_v1', String(Math.round(next)));
      } catch {}
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Support loading a .cutpro.json project directly via ?project=<absolute-path>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const projectParam = params.get('project');
    if (!projectParam) return;
    request('/api/project/read', { filePath: projectParam })
      .then((out) => {
        switchProject(projectParam, out.version);
        store.loadProjectJson(out.data);
      })
      .catch((err) => openFailed(projectParam, (err as Error).message));
  }, []);

  // เลือกวิดีโอพร้อมเสียงที่ลิงก์กัน (คลิกครั้งเดียว) ให้นับเป็น 1 คลิป → แสดง Effect Controls ของวิดีโอ
  const selectedClipsAll = store.clips.filter((c) => store.selectedClipIds.includes(c.id));
  const linkedPairPrimary =
    selectedClipsAll.length === 2 &&
    selectedClipsAll[0].linkId &&
    selectedClipsAll[0].linkId === selectedClipsAll[1].linkId
      ? selectedClipsAll.find((c) => c.type !== 'audio') || null
      : null;
  const selectedClip =
    store.selectedClipIds.length === 1
      ? store.clips.find((c) => c.id === store.selectedClipIds[0]) || null
      : linkedPairPrimary;
  const effectiveSelectedCount = linkedPairPrimary ? 1 : store.selectedClipIds.length;
  const selectedShot = selectedClip?.type === 'video' ? selectedClip : null;
  const selectedTitles = store.clips.filter((c) => c.type === 'text' && store.selectedClipIds.includes(c.id));
  // ซับบรรทัดอื่นบนแทร็กเดียวกับข้อความที่เลือก
  const otherSubtitles =
    selectedClip?.type === 'text' && (leftTab === 'titles' || leftTab === 'effects')
      ? existingSubtitles(store.clips, store.sequence).filter((c) => c.trackId === selectedClip.trackId && c.id !== selectedClip.id)
      : [];

  const chooseSlipTool = () => {
    store.setTool('slip');
    store.showToast('Slip Tool (Y) — ลากในช็อตเพื่อเลือกช่วงภาพใหม่ กด V เมื่อเสร็จ', 4000);
  };
  /** ให้เส้นเวลาอยู่ในช็อตที่กำลังเลื่อน จอพรีวิวจะได้แสดงภาพของช็อตนั้น */
  const lookAt = (clip: TimelineClip) => {
    store.setIsPlaying(false);
    if (store.playhead < clip.startTime || store.playhead >= clip.startTime + clip.duration) store.setPlayhead(clip.startTime);
  };
  /** เริ่มลากเลื่อนช่วงภาพ: จอพรีวิวแสดงภาพแรกคู่กับภาพสุดท้ายจนกว่าจะปล่อยเมาส์ */
  const startSlip = (clip: TimelineClip, alone = false) => {
    const group = slipGroup(clip, store.clips, store.tracks, alone);
    const { min, max } = slipRoom(group);
    if (max - min < 1 / store.sequence.fps) {
      store.showToast(group.length ? 'คลิปนี้ใช้ทั้งไฟล์แล้ว ไม่มีช่วงอื่นให้เลื่อน' : 'เลื่อนช่วงได้เฉพาะวิดีโอกับเสียง');
      return null;
    }
    store.showToast(''); // คำแนะนำมุมจอบังเวลาใต้ภาพคู่
    lookAt(clip);
    const shot = clip.type === 'video' ? clip : group.find((c) => c.type === 'video');
    if (shot) {
      setSlipping({ id: shot.id });
      const end = () => {
        // ภาพคู่บังอยู่: รอจอ Program ขึ้นภาพใหม่ก่อน (onSettled) แล้วค่อยเอาออก ฟุตเทจโหลดไม่ขึ้นก็รอไม่เกิน 3 วิ
        const over = { id: shot.id, over: latestStoreRef.current.playhead };
        setSlipping((now) => (now?.still ? over : null));
        window.setTimeout(() => setSlipping((now) => (now === over ? null : now)), 3000);
      };
      window.addEventListener('pointerup', end, { once: true });
    }
    return group;
  };
  // ปล่อยเมาส์แล้วเล่นหรือไปที่อื่นทันที: ไม่ต้องรอ เห็นจอ Program เลย
  const slipLeft = slipping?.over !== undefined && (store.isPlaying || store.playhead !== slipping.over);
  const slippingClip = slipLeft ? undefined : store.clips.find((c) => c.id === slipping?.id);
  const selectedSlipGroup = selectedClip ? slipGroup(selectedClip, store.clips, store.tracks) : [];
  const selectedSlipRoom = slipRoom(selectedSlipGroup);

  // Master playback animation loop (supports J/K/L forward & reverse speeds)
  const lastFrameRef = useRef<number | null>(null);
  useEffect(() => {
    if (!store.isPlaying) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current !== null) {
        const dt = (now - lastFrameRef.current) / 1000;
        store.setPlayhead((prev) => {
          const next = prev + dt * store.playbackRate;
          if (next <= 0 && store.playbackRate < 0) {
            store.setIsPlaying(false);
            return 0;
          }
          if (next >= store.timelineDuration && store.playbackRate > 0) {
            store.setIsPlaying(false);
            return store.timelineDuration;
          }
          return Math.max(0, next);
        });
      }
      lastFrameRef.current = now;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [store.isPlaying, store.playbackRate, store.timelineDuration]);

  // Native macOS file picker import with live 0-100% per-file progress!
  const handleImportLocal = async () => {
    setImporting(true);
    setImportProgress({ percent: 5, label: 'กำลังเปิดหน้าต่างเลือกไฟล์...' });
    try {
      const pickRes = await fetch('/api/pick-file-paths', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath: currentProjectPath }),
      });
      const pickData = await pickRes.json();
      const paths: string[] = pickData.paths || [];
      if (paths.length === 0) {
        setImportProgress(null);
        return;
      }

      const imported: MediaAsset[] = [];
      let totalOverwritten = 0;
      for (let i = 0; i < paths.length; i++) {
        const p = paths[i];
        const fname = p.split('/').pop() || p;
        const pct = Math.round(((i + 0.2) / paths.length) * 100);
        setImportProgress({
          percent: pct,
          label: `กำลังนำเข้า (${i + 1}/${paths.length}): ${fname}`,
        });
        const res = await fetch('/api/import-paths', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paths: [p] }),
        });
        const data = await res.json();
        if (data.assets && data.assets.length > 0) {
          const { resolved, overwrittenCount } = store.addAssets(data.assets);
          imported.push(...resolved);
          totalOverwritten += overwrittenCount;
        }
        setImportProgress({
          percent: Math.round(((i + 1) / paths.length) * 100),
          label: `นำเข้าแล้ว (${i + 1}/${paths.length}): ${fname}`,
        });
      }
      if (totalOverwritten > 0) {
        setMediaReloadKey((k) => k + 1);
      }
      const overwriteNote = totalOverwritten > 0 ? ` · ทับไฟล์เดิม ${totalOverwritten} ไฟล์` : '';
      store.showToast(`นำเข้า ${imported.length} ไฟล์เสร็จสมบูรณ์ (100%${overwriteNote})`);
    } catch {
      store.showToast('ไม่สามารถเปิดหน้าต่างเลือกไฟล์ได้');
    } finally {
      setImporting(false);
      window.setTimeout(() => setImportProgress(null), 900);
    }
  };

  // Drag-and-drop / Upload with real XHR upload % progress bar!
  const handleUploadFiles = async (files: FileList, folderNames?: string[]): Promise<MediaAsset[]> => {
    const all = Array.from(files);
    const isProjectFile = (f: File) => /\.json$/i.test(f.name);
    const arr = all.filter((f) => !isProjectFile(f));
    const projects = all.filter(isProjectFile);
    if (projects.length > 0) await insertDroppedProjects(projects);
    if (arr.length === 0) return [];
    setImporting(true);
    setImportProgress({ percent: 0, label: `กำลังอัปโหลด ${arr.length} ไฟล์...` });

    const fd = new FormData();
    if (folderNames && folderNames.length > 0) {
      fd.append('folderNames', JSON.stringify(folderNames));
    }
    for (const f of arr) fd.append('files', f);

    return new Promise<MediaAsset[]>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.min(85, Math.round((ev.loaded / ev.total) * 85));
          setImportProgress({
            percent: pct,
            label: `กำลังอัปโหลด ${arr.length} ไฟล์...`,
          });
        }
      };

      xhr.upload.onload = () => {
        setImportProgress({ percent: 90, label: 'กำลังวิเคราะห์ไฟล์และสร้าง Thumbnail...' });
      };

      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText);
          if (data.assets && data.assets.length > 0) {
            const { resolved, overwrittenCount } = store.addAssets(data.assets);
            if (overwrittenCount > 0) {
              setMediaReloadKey((k) => k + 1);
            }
            const overwriteNote = overwrittenCount > 0 ? ` · ทับไฟล์เดิม ${overwrittenCount} ไฟล์` : '';
            setImportProgress({ percent: 100, label: `นำเข้าครบ ${resolved.length} ไฟล์แล้ว` });
            store.showToast(`อัปโหลด ${resolved.length} ไฟล์เรียบร้อย (100%${overwriteNote})`);
            resolve(resolved);
            return;
          }
        } catch {
          store.showToast('อัปโหลดไฟล์ไม่สำเร็จ');
        } finally {
          setImporting(false);
          window.setTimeout(() => setImportProgress(null), 900);
        }
        resolve([]);
      };

      xhr.onerror = () => {
        store.showToast('อัปโหลดไฟล์ไม่สำเร็จ');
        setImporting(false);
        setImportProgress(null);
        resolve([]);
      };

      xhr.send(fd);
    });
  };

  // Import a reusable asset directly from NAS 03_Assets library
  const handleImportNasAsset = async (item: NasAssetItem, addToTimeline: boolean) => {
    if (item.mediaType === 'project') return insertProjectAt({ filePath: item.path }, item.name, store.playhead);
    setImportProgress({ percent: 35, label: `กำลังดึงจาก NAS: ${item.name}` });
    try {
      const res = await fetch('/api/import-paths', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: [item.path] }),
      });
      const data = await res.json();
      const asset: MediaAsset | undefined = data.assets?.[0];
      if (asset) {
        const { resolved, overwrittenCount } = store.addAssets([asset]);
        const finalAsset = resolved[0] || asset;
        if (overwrittenCount > 0) {
          setMediaReloadKey((k) => k + 1);
        }
        if (addToTimeline) {
          // ภาพลง V2 เสียงลง A2 (V1 และ A1 เก็บฟุตเทจหลัก) — ถ้ามีคลิปทับช่วงนั้นอยู่ ใช้แทร็กถัดไปที่ว่าง
          const start = store.playhead;
          const end = start + Math.max(0.1, finalAsset.duration || 5);
          const extra = tracksUp(store.tracks, finalAsset.mediaType === 'audio' ? 'audio' : 'video')
            .slice(1)
            .filter((t) => !t.locked);
          const free = extra.find(
            (t) =>
              !store.clips.some(
                (c) => c.trackId === t.id && c.startTime < end - 0.01 && c.startTime + c.duration > start + 0.01
              )
          );
          store.addAssetToTimeline(finalAsset, (free ?? extra[0])?.id, store.playhead);
        }
        setImportProgress({ percent: 100, label: `เพิ่ม ${item.name} แล้ว` });
        store.showToast(
          overwrittenCount > 0
            ? `อัปเดต "${item.name}" ทับไฟล์เดิมจาก NAS Assets แล้ว`
            : `เพิ่ม "${item.name}" จาก NAS Assets แล้ว`
        );
      }
    } catch {
      store.showToast('ไม่สามารถดึงไฟล์จาก NAS ได้');
    } finally {
      window.setTimeout(() => setImportProgress(null), 700);
    }
  };

  const latestStoreRef = useRef(store);
  latestStoreRef.current = store;

  // ---------- หาช็อต ----------
  /** ดึงช็อตจากคลังเข้าโปรเจกต์ → ที่อยู่ไฟล์: asset */
  const fetchShots = async (paths: string[]) => {
    const { assets }: { assets: MediaAsset[] } = await request('/api/import-paths', { paths, transcribe: false });
    const { resolved } = latestStoreRef.current.addAssets(assets);
    return new Map(assets.map((a, i) => [a.path, resolved[i]]));
  };
  const placeShotsOnTimeline = (shots: Placement[]) => {
    const s = latestStoreRef.current;
    const { tracks, clips, added } = placeShots(s, shots, uid);
    s.setIsPlaying(false);
    s.pushHistory(s.captureSnapshot());
    s.setTracks(tracks);
    s.setClips(clips);
    s.setSelectedClipIds(added.length === 1 ? [added[0].id] : []);
    const names = [...new Set(added.map((c) => tracks.find((t) => t.id === c.trackId)?.name))].join(', ');
    s.showToast(`วางภาพแทรก${added.length > 1 ? ` ${added.length} จุด` : ''}บนแทร็ก ${names} แล้ว — ⌘Z เพื่อย้อนกลับ`);
    return added.map((c) => c.id);
  };
  const replaceShotOnTimeline = (before: TimelineClip[], shot: { asset: MediaAsset; sourceStart: number } | null) => {
    const s = latestStoreRef.current;
    if (s.tracks.find((t) => t.id === before[0].trackId)?.locked) {
      s.showToast('แทร็กนี้ล็อกอยู่ ปลดล็อกก่อนเปลี่ยนช็อต');
      return null;
    }
    const restored = { sequence: s.sequence, tracks: s.tracks, assets: s.assets, clips: restoreClips(s.clips, before) };
    const clips = shot ? replaceShot(restored, before[0].id, shot.asset, shot.sourceStart) : restored.clips;
    if (!clips) return null;
    s.pushHistory(s.captureSnapshot());
    s.setClips(clips);
    return clips.find((c) => c.id === before[0].id) ?? null;
  };

  // แทรกโปรเจกต์ insert (.json) ลง timeline ที่หัวอ่าน โดยไม่แทนที่โปรเจกต์ที่เปิดอยู่
  /** แทนที่ไทม์ไลน์ของงานที่เปิดอยู่ (ยังผูกกับไฟล์เดิม) กด Undo กลับได้ */
  const replaceTimeline = (data: ProjectData) => latestStoreRef.current.loadProjectJson(data, true);
  const insertProjectAt = async (
    source: { filePath: string } | { project: unknown },
    fileName: string,
    at: number
  ) => {
    const label = fileName.replace(/(\.cutpro)?\.json$/i, '');
    setImportProgress({ percent: 35, label: `กำลังเตรียม insert: ${label}` });
    try {
      const res = await fetch('/api/nas-assets/insert-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(source),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      // ใช้ store ล่าสุด เผื่อมีการแก้ timeline ระหว่างรออ่านไฟล์จาก NAS
      latestStoreRef.current.insertProjectJson(out.project as ProjectData, at, label);
    } catch (err) {
      store.showToast(`แทรก "${label}" ไม่สำเร็จ: ${(err as Error).message || 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้'}`);
    } finally {
      setImportProgress(null);
    }
  };

  // ไฟล์โปรเจกต์ที่ลากเข้า Project: แทรกทีละไฟล์ (ไม่อัปโหลดเป็น footage)
  const insertDroppedProjects = async (files: File[]) => {
    const at = store.playhead;
    for (const f of files) {
      let project: unknown;
      try {
        project = JSON.parse(await f.text());
      } catch {
        store.showToast(`"${f.name}" ไม่ใช่โปรเจกต์ CutPro`);
        continue;
      }
      await insertProjectAt({ project }, f.name, at);
      // รอ React วาดรอบใหม่ ให้ไฟล์ถัดไปเห็นแทร็กที่เพิ่งใช้ไป
      await new Promise((r) => window.setTimeout(r, 50));
    }
  };

  // ไฟล์สื่อที่ย้ายที่หรือถูกล้างจากแคช: หาไฟล์เดิมบน NAS / ที่สำรองมือถือ แล้วลิงก์ใหม่
  const relinkMissingMedia = async (): Promise<RelinkResult> => {
    const assets = Object.values(latestStoreRef.current.assets);
    if (assets.length === 0) return { relinked: {}, sizes: {}, missing: [], offline: [] };
    const res = await fetch('/api/relink-assets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assets: assets.map(({ id, name, path, size, mediaType, width, height }) => ({ id, name, path, size, mediaType, width, height })),
        projectPath: getTabProjectPath(),
      }),
    });
    if (!res.ok) throw new Error('Relink failed');
    const out: RelinkResult = await res.json();
    if (Object.keys({ ...out.relinked, ...out.sizes }).length > 0) latestStoreRef.current.relinkAssets(out);
    return out;
  };

  const checkedLoadRef = useRef(-1);
  useEffect(() => {
    if (checkedLoadRef.current === store.loadCount) return; // StrictMode เรียก effect ซ้ำ
    checkedLoadRef.current = store.loadCount;
    (async () => {
      const out = await relinkMissingMedia();
      if (checkedLoadRef.current !== store.loadCount) return; // เปิดโปรเจกต์อื่นไปแล้ว
      const message = relinkMessage(out);
      if (!message) return;
      latestStoreRef.current.showToast(message, 8000);
      const moved = Object.entries(applyRelink(latestStoreRef.current.assets, out)).filter(([id]) => out.relinked[id]);
      if (moved.length === 0) return;
      const res = await fetch('/api/reload-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assets: Object.fromEntries(moved) }),
      });
      const data = await res.json();
      if (!res.ok || !data.regeneratedThumbs) return;
      latestStoreRef.current.addAssets(Object.values(data.assets));
      setMediaReloadKey((k) => k + 1);
    })().catch(() => {});
  }, [store.loadCount]);

  // Reload all project footage streams & regenerate missing thumbnails without touching timeline edits
  const handleReloadFootage = async () => {
    setReloadingFootage(true);
    try {
      const relink = await relinkMissingMedia();
      const res = await fetch('/api/reload-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assets: applyRelink(store.assets, relink) }),
      });
      if (!res.ok) throw new Error('Reload failed');
      const data = await res.json();
      if (data.assets) {
        store.addAssets(Object.values(data.assets));
      }
      setMediaReloadKey((k) => k + 1);
      const thumbNote = data.regeneratedThumbs > 0 ? ` · สร้าง Thumbnail ใหม่ ${data.regeneratedThumbs} ไฟล์` : '';
      const note = relinkMessage(relink);
      store.showToast(
        `โหลด Footage ใหม่แล้ว (${data.available}/${data.total} ไฟล์พร้อมใช้งาน${thumbNote})${note ? ` · ${note}` : ''}`,
        note ? 8000 : undefined
      );
    } catch {
      setMediaReloadKey((k) => k + 1);
      store.showToast('เชื่อมต่อเซิร์ฟเวอร์ CutPro (port 3001) ไม่ได้ — ลองสตาร์ตใหม่');
    } finally {
      setReloadingFootage(false);
    }
  };

  // Save a project asset into NAS 03_Assets for reuse in future projects
  const handleSaveToNasLibrary = async (asset: MediaAsset) => {
    try {
      const res = await fetch('/api/nas-assets/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourcePath: asset.path, mediaType: asset.mediaType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      store.showToast(`เก็บไว้ใน NAS 03_Assets/${data.category} แล้ว`);
    } catch {
      store.showToast('ไม่สามารถเก็บลง NAS ได้ (ตรวจสอบการเชื่อมต่อ NAS)');
    }
  };

  // Save (in-place overwrite if currentProjectPath exists, otherwise Save As dialog)
  // ต่อคิวทีละครั้ง: กด ⌘S รัว ๆ ครั้งหลังต้องเห็นเวอร์ชันที่ครั้งแรกเพิ่งเซฟ ไม่ใช่เตือนว่าชนกับตัวเอง
  // path อ่านคู่กับข้อมูลจากรอบ render เดียวกัน ไม่ให้เซฟงานเก่าลงไฟล์ที่เพิ่งเปิดใหม่
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const renderedPathRef = useRef(currentProjectPath);
  renderedPathRef.current = currentProjectPath;
  const queueSave = (save: () => Promise<void>) => {
    const settle = () => new Promise<void>((r) => window.setTimeout(r, 30)); // ให้ render ใหม่ก่อนเซฟครั้งถัดไปในคิว
    saveQueueRef.current = saveQueueRef.current.then(save).then(settle, settle);
    return saveQueueRef.current;
  };

  /** ส่งงานในแท็บไปเซฟ แล้วผูกแท็บกับไฟล์ที่ได้ · null = ยังไม่ได้เซฟ (ผู้ใช้ยกเลิก ต้องเลือกในหน้าต่างเตือนก่อน หรือมีข้อผิดพลาด) */
  const postSave = async (url: string, options: object) => {
    const store = latestStoreRef.current;
    const filePath = renderedPathRef.current;
    try {
      const data = store.exportProjectJson();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data, filePath, version: getTabProjectVersion(), autosaveId: getAutosaveId(), ...options }),
      });
      const out = await res.json().catch(() => ({ error: 'แอปไม่ตอบ' }));
      if (out.cancelled) return null;
      if (out.conflict) {
        setSaveConflict(out.conflict);
        return null;
      }
      if (!res.ok) throw new Error(out.error);
      setSaveConflict(null);
      // เปิดโปรเจกต์อื่นไประหว่างรอเซฟ: อย่าผูกงานใหม่กับไฟล์ที่เพิ่งเซฟ
      const stillOpen = renderedPathRef.current === filePath;
      if (stillOpen) rememberProjectPath(out.filePath, out.version);
      return { ...out, data, stillOpen };
    } catch (err) {
      store.showToast(`บันทึกไม่สำเร็จ: ${(err as Error).message}`, 6000);
      return null;
    }
  };

  // overwrite = คำเตือนที่ผู้ใช้เห็นแล้วเลือกเซฟทับ
  const handleSaveProject = (saveAs = false, overwrite?: SaveConflict) =>
    queueSave(async () => {
      const out = await postSave('/api/project/save', {
        saveAs,
        defaultName: `${latestStoreRef.current.sequence.name.replace(/\s+/g, '_')}.cutpro.json`,
        checkVersion: true,
        ...(overwrite && { version: overwrite.diskVersion, confirmed: true }),
      });
      if (!out) return;
      const fname = String(out.filePath).split('/').pop();
      store.showToast(saveAs ? `Save As: ${fname}` : `บันทึกทับไฟล์เดิมแล้ว: ${fname}`);
    });

  // บันทึกเป็นเลขถัดไป แล้วเก็บรุ่นเก่าเข้า _Old_Versions (เซิร์ฟเวอร์ตั้งเลขและย้ายให้)
  const lastVersionRef = useRef({ content: '', message: '' }); // กดซ้ำโดยยังไม่ได้แก้อะไร ต้องไม่ได้อีกเวอร์ชัน
  const handleSaveVersion = (confirmed = false) => {
    if (!renderedPathRef.current) return handleSaveProject(); // ยังไม่มีไฟล์ ให้เลือกที่เก็บก่อน
    return queueSave(async () => {
      const store = latestStoreRef.current;
      const { content, message } = lastVersionRef.current;
      if (content === renderedPathRef.current + JSON.stringify(store.exportProjectJson())) {
        return store.showToast(`${message} · ยังไม่มีอะไรเปลี่ยนหลังจากนั้น`, 5000);
      }
      const out = await postSave('/api/project/save-version', { confirmed });
      if (!out) return;
      if (out.stillOpen) store.setSequence((now) => ({ ...now, name: out.sequenceName }));
      const moved = out.moved.length ? ` · เก็บ${out.moved.map(versionLabel).join(', ')} เข้า _Old_Versions` : '';
      const left = out.left.map((l: { name: string; why: string }) => ` · ${versionLabel(l.name)} ยังอยู่ที่เดิม เพราะ${l.why}`).join('');
      const done = `บันทึกเป็น ${out.name} แล้ว${moved}${left}`;
      store.showToast(done, left ? 9000 : 5000);
      const sequence = { ...out.data.sequence, name: out.sequenceName };
      lastVersionRef.current = { content: out.filePath + JSON.stringify({ ...out.data, sequence }), message: done };
    });
  };

  // ไทม์ไลน์เปล่าที่ยังไม่มีไฟล์ (หน้าต่างคลิปใหม่เตือนเรื่องไทม์ไลน์ที่เปิดอยู่แล้ว)
  const handleBlankProject = () => {
    setShowNewClip(false);
    store.resetProject();
    switchProject(null, null);
    setLeftTab('project');
  };

  /** kept = ไทม์ไลน์ที่เปิดอยู่กลายเป็นคลิปใหม่ ย้อนกลับ (⌘Z) ได้ต่อ */
  const handleNewClip = (clip: NewClip, kept: boolean) => {
    setShowNewClip(false);
    switchProject(clip.file, clip.savedVersion);
    store.loadProjectJson(clip.data, kept);
    setLeftTab('project');
    store.showToast(`สร้าง ${clip.name} แล้ว กด Save ได้เลย`, 5000);
  };

  /** เปิดไฟล์ไม่ได้: ถ้ามีสำเนาในเครื่อง ให้เลือกเปิดสำเนาแทน */
  const openFailed = async (filePath: string, why: string) => {
    const { items } = await request(`/api/project/copies?path=${encodeURIComponent(filePath)}`).catch(() => ({ items: [] }));
    if (items.length) setRecoverView({ tab: 'copies', failed: { filePath, why } });
    else store.showToast(`เปิด ${projectName(filePath)} ไม่ได้: ${why}`, 6000);
  };

  /** เปิดงานจากหน้างานคลิป · งานที่เปิดอยู่แล้วไม่โหลดใหม่ ที่แก้ค้างไว้จะได้ไม่หาย */
  const editClip = async (file: string, exportNow: boolean) => {
    if (file !== currentProjectPath) {
      let out;
      try {
        out = await request('/api/project/read', { filePath: file });
      } catch (err) {
        return openFailed(file, (err as Error).message);
      }
      switchProject(file, out.version);
      store.loadProjectJson(out.data);
    }
    changeView('edit');
    if (exportNow) setShowExport(true);
  };

  // Open project via native macOS picker (remembers exact filePath for in-place Save!)
  const handleOpenProjectDisk = async () => {
    try {
      const res = await fetch('/api/project/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath: currentProjectPath }),
      });
      const out = await res.json();
      if (out.cancelled) return;
      if (!res.ok && out.filePath) return void openFailed(out.filePath, out.error);
      if (!res.ok) throw new Error(out.error || 'Open failed');
      switchProject(out.filePath, out.version);
      store.loadProjectJson(out.data);
    } catch {
      store.showToast('เปิดไฟล์โปรเจกต์ไม่สำเร็จ');
    }
  };

  const handleRecover = async (item: UnsavedWork) => {
    try {
      const newId = uid('tab');
      const res = await fetch(`/api/autosave/${item.id}/take`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newId }),
      });
      if (!res.ok) throw new Error('Recover failed');
      const out = await res.json();
      switchProject(out.projectPath, out.projectVersion, newId);
      latestStoreRef.current.loadProjectJson(out.data);
      setRecoverView(null);
    } catch {
      store.showToast('กู้คืนงานนี้ไม่สำเร็จ');
    }
  };

  const handleOpenCopy = async (copy: ProjectCopy) => {
    try {
      const out = await request('/api/project/copies/open', { id: copy.id });
      switchProject(out.filePath, out.version);
      latestStoreRef.current.loadProjectJson(out.data);
      setRecoverView(null);
      store.showToast(`เปิดสำเนาของ ${copy.name} แล้ว ไฟล์ในโฟลเดอร์ยังไม่เปลี่ยน จนกว่าจะเซฟ`, 6000);
    } catch (err) {
      store.showToast(`เปิดสำเนานี้ไม่ได้: ${(err as Error).message}`, 6000);
    }
  };

  const handleDeleteUnsaved = async (item: UnsavedWork) => {
    if (!window.confirm('ลบงานที่ยังไม่ได้เซฟนี้ถาวรใช่ไหม? กู้คืนอีกไม่ได้')) return;
    await fetch(`/api/autosave/${item.id}`, { method: 'DELETE' }).catch(() => {});
    await refreshUnsavedWork();
  };

  // Global Premiere Pro Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showShorts || view === 'clips') return; // หน้าต่างทำ Shorts มีปุ่มลัดของตัวเอง หน้างานคลิปไม่มีไทม์ไลน์ให้แก้
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      // แถบเลื่อน/ช่องติ๊กไม่มี Undo ของตัวเอง — ให้ ⌘Z / Ctrl+Z ย้อนค่าในโปรแกรมได้แม้โฟกัสอยู่ที่แถบเลื่อน
      const nonTextInput =
        target?.tagName === 'INPUT' &&
        ['range', 'checkbox', 'radio', 'color', 'button'].includes((target as HTMLInputElement).type);
      const isUndoKey = (e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'z' || e.code === 'KeyZ');
      if (isInput && !(nonTextInput && isUndoKey)) return;

      const cmd = e.metaKey || e.ctrlKey;
      const key = shortcutKey(e);
      const code = e.code;

      // Cmd/Ctrl shortcuts (support both English e.key and Thai-layout e.code)
      if (cmd && (key === 'z' || code === 'KeyZ')) {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (cmd && e.altKey && (key === 'c' || code === 'KeyC')) {
        e.preventDefault();
        store.copyClipAttributes();
        return;
      }
      if (cmd && e.altKey && e.shiftKey && code === 'KeyV') {
        e.preventDefault();
        store.pasteClipColor();
        return;
      }
      if (cmd && e.altKey && (key === 'v' || code === 'KeyV')) {
        e.preventDefault();
        store.pasteClipAttributes();
        return;
      }
      if (cmd && (key === 'c' || code === 'KeyC')) {
        e.preventDefault();
        store.copySelectedClips();
        return;
      }
      if (cmd && (key === 'v' || code === 'KeyV')) {
        e.preventDefault();
        store.pasteClips(store.playhead);
        return;
      }
      if (cmd && (key === 'd' || code === 'KeyD')) {
        e.preventDefault();
        store.duplicateSelectedClips();
        return;
      }
      if (cmd && (key === 'k' || code === 'KeyK')) {
        e.preventDefault();
        store.cutAtTime(store.playhead);
        return;
      }
      if (cmd && (key === 'l' || code === 'KeyL')) {
        e.preventDefault();
        // ⌘L toggles: unlink if any selected clip is linked, otherwise link the selection
        const selLinked = store.clips.some((c) => store.selectedClipIds.includes(c.id) && c.linkId);
        if (selLinked && store.selectedClipIds.length > 0 && store.clips.filter((c) => store.selectedClipIds.includes(c.id)).every((c) => c.linkId)) {
          store.unlinkClips();
        } else {
          store.linkClips();
        }
        return;
      }
      if (cmd && (key === 's' || code === 'KeyS')) {
        e.preventDefault();
        if (e.repeat) return;
        if (e.altKey) handleSaveVersion();
        else handleSaveProject(e.shiftKey);
        return;
      }
      if (cmd && key === 'o') {
        e.preventDefault();
        handleOpenProjectDisk();
        return;
      }
      if (cmd && key === 'm') {
        e.preventDefault();
        setShowExport(true);
        return;
      }

      // Single-key Premiere shortcuts
      if (e.code === 'Space') {
        e.preventDefault();
        if (store.isPlaying) {
          store.setIsPlaying(false);
        } else {
          store.setPlaybackRate(1);
          store.setIsPlaying(true);
        }
        return;
      }

      if (key === 'f' && e.shiftKey && !e.altKey) {
        e.preventDefault();
        handleFreezeFrame();
        return;
      }

      if (e.altKey && /^[a-z]$/.test(key) && key !== 'x') return; // ⌥ + ตัวอักษร มีแค่ ⌥X

      if (key === 'v') {
        store.setTool('select');
        store.showToast('Selection Tool (V)');
      } else if (key === 'a') {
        store.setTool('track-forward');
        store.showToast('Track Select Forward (A) — กด ⇧ ค้างเพื่อเลือกเฉพาะแทร็กเดียว');
      } else if (key === 'c') {
        store.setTool('razor');
        store.showToast('Razor Tool (C)');
      } else if (key === 'y') {
        chooseSlipTool();
      } else if (key === 't') {
        store.addTextClip(store.playhead);
        setLeftTab('titles');
      } else if (key === 's') {
        store.setSnapEnabled((v) => {
          store.showToast(!v ? 'Snap: ON (S)' : 'Snap: OFF (S)');
          return !v;
        });
      } else if (key === 'q') {
        e.preventDefault();
        store.rippleTrimStartToPlayhead();
      } else if (key === 'w') {
        e.preventDefault();
        store.rippleTrimEndToPlayhead();
      } else if (key === 'j') {
        e.preventDefault();
        store.setIsPlaying(true);
        store.setPlaybackRate((r) => (r >= 0 ? -1 : Math.max(-4, r * 2)));
      } else if (key === 'k') {
        e.preventDefault();
        store.setIsPlaying(false);
        store.setPlaybackRate(1);
      } else if (key === 'l') {
        e.preventDefault();
        store.setIsPlaying(true);
        store.setPlaybackRate((r) => (r <= 0 ? 1 : Math.min(4, r * 2)));
      } else if (key === 'i') {
        store.setInPoint(store.playhead);
        store.showToast('Mark In (I)');
      } else if (key === 'o') {
        store.setOutPoint(store.playhead);
        store.showToast('Mark Out (O)');
      } else if (e.altKey && key === 'x') {
        store.setInPoint(null);
        store.setOutPoint(null);
        store.showToast('Clear In / Out');
      } else if (key === 'm') {
        store.addMarkerAtPlayhead();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const frames = e.shiftKey ? 5 : 1;
        store.setIsPlaying(false);
        store.setPlayhead((t) => Math.max(0, t - frames / store.sequence.fps));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const frames = e.shiftKey ? 5 : 1;
        store.setIsPlaying(false);
        store.setPlayhead((t) => t + frames / store.sequence.fps);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (e.altKey) {
          store.deleteLinkedAudio();
        } else if (store.selectedGap) {
          store.deleteGap();
        } else {
          // Delete = ใช้โหมดที่ตั้งไว้ (Ripple / เว้นช่องว่าง), ⇧Delete = กลับโหมดชั่วคราว
          store.deleteSelected(e.shiftKey ? !store.rippleDeleteMode : store.rippleDeleteMode);
        }
      } else if (e.key === 'Escape') {
        if (!showExport && !showShortcuts && (store.selectedGap || store.selectedClipIds.length > 0)) {
          store.selectGap(null);
          store.setSelectedClipIds([]);
        }
      } else if (key === '=' || key === '+') {
        store.setZoom((z) => Math.min(400, z * 1.25));
      } else if (key === '-') {
        store.setZoom((z) => Math.max(0.05, z / 1.25));
      } else if (key === '\\') {
        store.setZoom(Math.max(0.05, Math.min(400, 900 / Math.max(5, store.timelineDuration))));
      } else if (key === '?') {
        setShowShortcuts((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store, currentProjectPath, showExport, showShortcuts, showShorts, view]);

  const videoAssetsList = Object.values(store.assets).filter((a) => a.mediaType === 'video');
  const proxyReadyCount = videoAssetsList.filter((a) => Boolean(a.proxyUrl)).length;

  const monitorPanel = (
        <section
    className="panel monitor-panel"
    style={layoutPreset === 'vertical-right' ? { width: monitorWidthPx, flexShrink: 0 } : { flex: 1 }}
  >
          <div className="panel-header">
            <div className="panel-tabs">
              <div className="panel-tab active">Program: {store.sequence.name}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <button
                className={`btn ${layoutPreset === 'vertical-right' ? 'btn-proxy-on' : ''}`}
                style={{ padding: '2px 8px', fontSize: 10.5 }}
                onClick={toggleLayoutPreset}
                title={
                  layoutPreset === 'classic'
                    ? 'Layout: ย้าย Monitor ไปขวาสุด เต็มความสูง (เหมาะกับคลิป 9:16)'
                    : 'Layout: กลับเป็นแบบปกติ (Monitor อยู่บน Timeline)'
                }
              >
                {layoutPreset === 'classic' ? <PanelRight size={11} /> : <LayoutTemplate size={11} />}
                {layoutPreset === 'classic' ? '9:16 ขวา' : 'Layout ปกติ'}
              </button>
              <button
                className="btn"
                style={{ padding: '2px 8px', fontSize: 10.5 }}
                onClick={handleReloadFootage}
                disabled={reloadingFootage}
                title="โหลดวิดีโอ เสียง และ Thumbnail จาก Mac/NAS ใหม่ทั้งหมด (ไม่กระทบการตัดต่อ)"
              >
                <RefreshCw size={11} />
                {layoutPreset === 'classic' && (reloadingFootage ? 'กำลังโหลด...' : 'โหลด Footage ใหม่')}
              </button>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {store.sequence.width}×{store.sequence.height} · {store.sequence.fps} fps
              </span>
            </div>
          </div>
          <ProgramMonitor
            sequence={store.sequence}
            tracks={store.tracks}
            clips={slipping?.still ?? store.clips}
            assets={store.assets}
            playhead={store.playhead}
            timelineDuration={store.timelineDuration}
            isPlaying={store.isPlaying}
            playbackRate={store.playbackRate}
            inPoint={store.inPoint}
            outPoint={store.outPoint}
            selectedClipIds={store.selectedClipIds}
            proxyEnabled={store.proxyEnabled}
            mediaReloadKey={mediaReloadKey}
            onSettled={slipping?.over === undefined ? undefined : () => setSlipping(null)}
            onTogglePlay={() => {
              if (store.isPlaying) {
                store.setIsPlaying(false);
              } else {
                store.setPlaybackRate(1);
                store.setIsPlaying(true);
              }
            }}
            onSeek={(t) => {
              store.setIsPlaying(false);
              store.setPlayhead(t);
            }}
            onStepFrame={(delta) => {
              store.setIsPlaying(false);
              store.setPlayhead((t) => Math.max(0, t + delta / store.sequence.fps));
            }}
            onSetIn={() => {
              store.setInPoint(store.playhead);
              store.showToast('Mark In (I)');
            }}
            onSetOut={() => {
              store.setOutPoint(store.playhead);
              store.showToast('Mark Out (O)');
            }}
            onAddMarker={store.addMarkerAtPlayhead}
            onSelectClip={(id) => store.setSelectedClipIds([id])}
            onUpdateClipEffects={updateEffectsFromMonitor}
            onSetClipTransformAbsolute={setTransformAbsolute}
            onUpdateClipText={store.updateClipText}
            onCaptureHistory={() => store.pushHistory(store.captureSnapshot())}
          />
          {slippingClip && (
            <SlipPreview
              clip={slippingClip}
              sequence={store.sequence}
              assets={store.assets}
              proxyEnabled={store.proxyEnabled}
              stacked={layoutPreset === 'vertical-right' && store.sequence.width > store.sequence.height}
              onReady={() => setSlipping((now) => (now && now.over === undefined ? { ...now, still: store.clips } : now))}
            />
          )}
        </section>
  );

  return (
    <div className="app-shell">
      <TopMenuBar
        view={view}
        onView={changeView}
        sequence={store.sequence}
        currentProjectPath={currentProjectPath}
        proxyEnabled={store.proxyEnabled}
        proxyStatus={proxyStatus}
        proxyReadyCount={proxyReadyCount}
        videoAssetCount={videoAssetsList.length}
        onToggleProxy={() => {
          store.setProxyEnabled((v) => {
            store.showToast(!v ? 'เปิดโหมด Proxy 720p (พรีวิวเร็วขึ้น)' : 'ปิดโหมด Proxy (ใช้ไฟล์ต้นฉบับ)');
            return !v;
          });
        }}
        onGenerateProxies={handleGenerateProxies}
        exportJob={exportJob}
        onCancelExport={handleCancelExport}
        onRevealExport={handleRevealExport}
        onDismissExportBar={handleDismissExportBar}
        onChangeSequence={store.setSequence}
        onImportLocal={handleImportLocal}
        onAddText={() => {
          store.addTextClip(store.playhead);
          setLeftTab('titles');
        }}
        onPriceTag={() => setShowPriceTag(true)}
        onUndo={store.undo}
        onRedo={store.redo}
        onOpenExport={() => setShowExport(true)}
        onOpenShortcuts={() => setShowShortcuts(true)}
        onSaveProject={() => handleSaveProject(false)}
        onSaveVersion={() => handleSaveVersion()}
        onSaveProjectAs={() => handleSaveProject(true)}
        onOpenProjectDisk={handleOpenProjectDisk}
        unsavedCount={unsavedWork.length}
        onOpenRecover={() => setRecoverView({ tab: unsavedWork.length ? 'unsaved' : 'copies' })}
        onNewProject={() => {
          store.setIsPlaying(false);
          setShowNewClip(true);
        }}
        onLoadProject={replaceTimeline}
        importing={importing}
        importPercent={importProgress ? importProgress.percent : null}
        aiMenu={
          <AiLocalMenu
            selectedVideoCount={
              store.clips.filter((c) => c.type === 'video' && store.selectedClipIds.includes(c.id)).length
            }
            onAutoDraft={() => setShowAutoDraft(true)}
            onPolish={() => setShowPolish(true)}
            onSubtitles={() => setShowSubtitles(true)}
            onFinishJob={() => setShowFinishJob(true)}
            onPostKit={() => {
              store.setIsPlaying(false);
              setPostKit({ file: currentProjectPath });
            }}
            onCropSelected={() => handleAutoCrop(true)}
            onCropAll={() => handleAutoCrop(false)}
            onColorMatch={() => openColorMatch('menu')}
            onSilenceCut={() => setShowSilenceCut(true)}
            onSpeech={() => setLeftTab('speech')}
            onShorts={() => {
              store.setIsPlaying(false);
              setLeftTab('speech');
              setShowShorts(true);
            }}
            onBlurBgSelected={() => store.addBlurBackground(store.selectedClipIds)}
            onBlurBgAll={() => store.addBlurBackground(null)}
            onAutoDuck={() => setShowAutoDuck(true)}
            onVoice={() => setShowVoice(true)}
            onJumpZoom={() => setShowJumpZoom(true)}
          />
        }
      />

      <div className="app-stage">
      {view === 'clips' && (
        <ClipsPage
          openFile={currentProjectPath}
          changed={`${exportJob.jobId}:${exportJob.status}:${checkingExport}:${Boolean(postKit)}`}
          onEdit={editClip}
          onPostKit={(file) => setPostKit({ file })}
        />
      )}
      <div className="workspace-body" inert={view === 'clips'}>
      <div className="workspace-main-col">
      {/* Upper 2-column Premiere Workspace: Project / NAS Assets / Effect Controls (Left) + Program Monitor (Right) */}
      <div className="workspace-upper">
        <section
          className="panel"
          style={layoutPreset === 'classic' ? { width: `${leftPanelWidthPct}%`, minWidth: 300 } : { flex: 1, minWidth: 300 }}
        >
          <div className="panel-header left-tabs">
            <div className="panel-tabs">
              <button
                className={`panel-tab ${leftTab === 'project' ? 'active' : ''}`}
                onClick={() => setLeftTab('project')}
              >
                <Folder size={13} />
                Project ({Object.keys(store.assets).length})
              </button>
              <button
                className={`panel-tab ${leftTab === 'nas' ? 'active' : ''}`}
                onClick={() => setLeftTab('nas')}
              >
                <HardDrive size={13} />
                NAS Assets
              </button>
              <button
                className={`panel-tab ${leftTab === 'source' ? 'active' : ''}`}
                onClick={() => setLeftTab('source')}
                title="Source Monitor — ดับเบิลคลิก footage ใน Project เพื่อเปิด"
              >
                <Film size={13} />
                Source
              </button>
              <button
                className={`panel-tab ${leftTab === 'titles' ? 'active' : ''}`}
                onClick={() => setLeftTab('titles')}
                title="ข้อความ — เลือกแบบสำเร็จรูป ฟอนต์ไทย กรอบ และลูกเล่น (T = เพิ่มข้อความที่หัวอ่าน)"
              >
                <Type size={13} />
                ข้อความ
              </button>
              <button
                className={`panel-tab ${leftTab === 'effects' ? 'active' : ''}`}
                onClick={() => setLeftTab('effects')}
              >
                <Sliders size={13} />
                Effect Controls
              </button>
              <button
                className={`panel-tab ${leftTab === 'speech' ? 'active' : ''}`}
                onClick={() => setLeftTab('speech')}
                title="บทพูด — ลบคำหรือประโยค แล้วคลิปบนไทม์ไลน์ตัดตาม"
              >
                <ScrollText size={13} />
                บทพูด
              </button>
              <button
                className={`panel-tab ${leftTab === 'shots' ? 'active' : ''}`}
                onClick={() => setLeftTab('shots')}
                title="หาช็อต — ค้นฟุตเทจใน NAS ด้วยคำ เสนอภาพแทรกจากคำพูด และเปลี่ยนช็อตที่วางไว้"
              >
                <ScanSearch size={13} />
                หาช็อต
              </button>
            </div>
          </div>

          {leftTab === 'project' ? (
            <ProjectBin
              assets={Object.values(store.assets)}
              usedCounts={binUsedCounts}
              timelineSelectedAssetIds={[
                ...new Set(
                  store.clips
                    .filter((c) => store.selectedClipIds.includes(c.id) && c.assetId)
                    .map((c) => c.assetId)
                ),
              ]}
              onImportLocal={handleImportLocal}
              onUploadFiles={handleUploadFiles}
              onAddToTimeline={(asset) => store.addAssetToTimeline(asset)}
              onOpenInSource={(asset) => {
                setSourceAssetId(asset.id);
                setLeftTab('source');
              }}
              onAddMultipleToTimeline={(assetList) => store.addAssetsToTimeline(assetList)}
              onSaveToNasLibrary={handleSaveToNasLibrary}
              onDeleteAssets={store.removeAssets}
              onReloadFootage={handleReloadFootage}
              reloadingFootage={reloadingFootage}
              mediaReloadKey={mediaReloadKey}
              importing={importing}
              importProgress={importProgress}
            />
          ) : leftTab === 'source' ? (
            <SourceMonitor
              asset={sourceAssetId ? store.assets[sourceAssetId] ?? null : null}
              proxyEnabled={store.proxyEnabled}
              mediaReloadKey={mediaReloadKey}
              timelinePlayhead={store.playhead}
              sequenceFps={store.sequence.fps}
              tracks={store.tracks}
              onInsert={(asset, a, b, vt, at) => {
                store.setIsPlaying(false);
                store.editSourceRange(asset, a, b, 'insert', store.playhead, vt, at);
              }}
              onOverwrite={(asset, a, b, vt, at) => {
                store.setIsPlaying(false);
                store.editSourceRange(asset, a, b, 'overwrite', store.playhead, vt, at);
              }}
              onClose={() => {
                setSourceAssetId(null);
                setLeftTab('project');
              }}
            />
          ) : leftTab === 'nas' ? (
            <NasAssetsLibrary onImportNasAsset={handleImportNasAsset} />
          ) : leftTab === 'speech' ? (
            <TranscriptPanel
              clips={store.clips}
              tracks={store.tracks}
              assets={store.assets}
              sequence={store.sequence}
              playhead={store.playhead}
              onSeek={(t) => {
                store.setIsPlaying(false);
                store.setPlayhead(t);
              }}
              onCut={({ ranges, keepWhole, leftBehind }) =>
                store.removeRanges(ranges, store.tracks.map((t) => t.id), {
                  keepWhole,
                  label: 'ตัดคำพูดแล้ว',
                  note: leftBehind.length ? ` · แทร็ก ${leftBehind.map((t) => t.name).join(', ')} ล็อกอยู่ ไม่ได้ขยับตาม` : '',
                })
              }
              onSubtitles={store.placeSubtitles}
              onMessage={store.showToast}
              shorts={{
                open: showShorts,
                setOpen: (open) => {
                  store.setIsPlaying(false);
                  setShowShorts(open);
                },
                markers: store.markers,
                projectPath: currentProjectPath,
                proxyEnabled: store.proxyEnabled,
              }}
            />
          ) : leftTab === 'shots' ? (
            <ShotFinder
              mode={shotMode}
              onMode={setShotMode}
              clips={store.clips}
              tracks={store.tracks}
              assets={store.assets}
              sequence={store.sequence}
              playhead={store.playhead}
              selected={selectedShot}
              onSeek={(t) => {
                store.setIsPlaying(false);
                store.setPlayhead(t);
              }}
              onFetch={fetchShots}
              onPlace={placeShotsOnTimeline}
              onReplace={replaceShotOnTimeline}
              onMessage={store.showToast}
            />
          ) : leftTab === 'titles' ? (
            <TitleGallery
              frame={store.sequence}
              selected={selectedTitles}
              otherSubtitles={otherSubtitles}
              onAdd={(look, content) => {
                store.setIsPlaying(false);
                store.addTextClip(store.playhead, look, content);
              }}
              onDress={(look) => {
                const dressed = dressClips(selectedTitles, look, store.sequence);
                store.updateClipsBatch((c) => dressed.get(c.id) ?? c, true);
              }}
              onUpdateText={store.updateClipText}
              onCaptureHistory={() => store.pushHistory(store.captureSnapshot())}
              onMatchSubtitles={store.matchSubtitleLook}
              onOpenDetails={() => setLeftTab('effects')}
            />
          ) : (
            <EffectControls
              frame={store.sequence}
              clip={selectedClip}
              linkedAudioClip={
                selectedClip && selectedClip.type === 'video' && selectedClip.linkId
                  ? store.clips.find((c) => c.type === 'audio' && c.linkId === selectedClip.linkId)
                  : undefined
              }
              selectedCount={effectiveSelectedCount}
              playhead={store.playhead}
              hasCopiedAttributes={store.hasCopiedAttributes}
              onUpdateEffects={store.updateClipEffects}
              onCaptureHistory={() => store.pushHistory(store.captureSnapshot())}
              onUpdateText={store.updateClipText}
              onUpdateTransitions={store.updateClipTransitions}
              onUpdateKeyframes={store.updateClipKeyframes}
              onToggleEnabled={(id) =>
                store.updateClip(id, (c) => ({ ...c, enabled: !c.enabled }), true)
              }
              onCopyAttributes={store.copyClipAttributes}
              onPasteAttributes={store.pasteClipAttributes}
              onPasteColor={store.pasteClipColor}
              onFreezeFrame={handleFreezeFrame}
              startRange={
                selectedClip && selectedSlipGroup.length > 0
                  ? {
                      min: selectedClip.sourceStart + selectedSlipRoom.min,
                      max: selectedClip.sourceStart + selectedSlipRoom.max,
                      step: Number((1 / store.sequence.fps).toFixed(3)),
                    }
                  : null
              }
              onSlipStart={startSlip}
              onSlipTo={(clip, sourceStart) => {
                lookAt(clip);
                store.updateClipsBatch(slipBy(selectedSlipGroup, sourceStart - clip.sourceStart));
              }}
              otherSubtitles={otherSubtitles}
              onMatchSubtitles={store.matchSubtitleLook}
              onOpenTitles={() => setLeftTab('titles')}
            />
          )}
        </section>

        {layoutPreset === 'classic' && (
          <>
            <div
              className="splitter-vertical"
              onMouseDown={startResizeLeftPanel}
              title="ลากซ้าย/ขวาเพื่อปรับความกว้างแผง Project และ Monitor"
            />
            {monitorPanel}
          </>
        )}
      </div>

      <div
        className="splitter-horizontal"
        onMouseDown={startResizeTimeline}
        title="ลากขึ้น/ลงเพื่อปรับความสูงของ Timeline"
      />

      {/* Lower Full-Width Premiere Timeline */}
      <Timeline
        copiedTransformLabel={copiedTransform?.label ?? null}
        onFindShot={(clipId) => {
          store.setSelectedClipIds([clipId]);
          setShotMode('replace');
          setLeftTab('shots');
        }}
        onCopyTransform={(clipId) => {
          const c = store.clips.find((x) => x.id === clipId);
          if (!c) return;
          const a = store.assets[c.assetId];
          const kf = c.keyframes
            ? { scale: c.keyframes.scale, posX: c.keyframes.posX, posY: c.keyframes.posY }
            : undefined;
          setCopiedTransform({
            label: `${a?.name || c.name} · ${Math.round(c.effects.scale)}% · X${Math.round(c.effects.posX)} Y${Math.round(c.effects.posY)} · ${(c.effects.rotation || 0).toFixed(1)}°`,
            effects: { scale: c.effects.scale, posX: c.effects.posX, posY: c.effects.posY, rotation: c.effects.rotation || 0 },
            keyframes: kf,
            aspect: a && a.height ? a.width / a.height : 0,
          });
          store.showToast('จำตำแหน่ง/ซูม/องศาของคลิปนี้แล้ว — คลิกขวาคลิปอื่น → จับคู่ตำแหน่ง');
        }}
        onPasteTransform={(clipIds) => {
          if (!copiedTransform) return;
          const ids = new Set(clipIds);
          const diffAspect = store.clips.filter((c) => {
            if (!ids.has(c.id)) return false;
            const a = store.assets[c.assetId];
            const asp = a && a.height ? a.width / a.height : 0;
            return !!copiedTransform.aspect && !!asp && Math.abs(asp - copiedTransform.aspect) > 0.01;
          }).length;
          store.updateClipsBatch((c) => {
            if (!ids.has(c.id)) return c;
            const kf = { ...(c.keyframes || {}) };
            for (const k of ['scale', 'posX', 'posY'] as const) {
              const src = copiedTransform.keyframes?.[k];
              if (src && src.length) kf[k] = src.map((x) => ({ ...x })).filter((x) => x.time <= c.duration + 0.001);
              else delete kf[k];
            }
            return { ...c, effects: { ...c.effects, ...copiedTransform.effects }, keyframes: kf };
          }, true);
          store.showToast(
            `จับคู่ตำแหน่ง/ซูม/องศาให้ ${clipIds.length} คลิปแล้ว` +
              (diffAspect ? ` — ${diffAspect} คลิปสัดส่วนภาพต่างจากต้นแบบ ตำแหน่งอาจคลาดเล็กน้อย` : '')
          );
        }}
        onAiColorMatch={(mode, ids) => openColorMatch(mode, ids)}
        onAiCrop={(ids) => handleAutoCrop(true, ids)}
        onAiSubtitles={(clipId) => {
          setSubtitleClipId(clipId);
          setShowSubtitles(true);
        }}
        onSetTrackHeight={(trackId, height) =>
          store.setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, height } : t)))
        }
        tracks={store.tracks}
        clips={store.clips}
        assets={store.assets}
        markers={store.markers}
        inPoint={store.inPoint}
        outPoint={store.outPoint}
        playhead={store.playhead}
        timelineDuration={store.timelineDuration}
        selectedClipIds={store.selectedClipIds}
        selectedGap={store.selectedGap}
        tool={store.tool}
        snapEnabled={store.snapEnabled}
        zoom={store.zoom}
        fps={store.sequence.fps}
        timelineHeight={timelineHeight}
        onSetTool={(tool) => (tool === 'slip' ? chooseSlipTool() : store.setTool(tool))}
        onToggleSnap={() => store.setSnapEnabled((v) => !v)}
        onSetZoom={store.setZoom}
        onSeek={(t) => {
          store.setIsPlaying(false);
          store.setPlayhead(t);
        }}
        onSelectClips={(ids) => {
          store.setSelectedClipIds(ids);
        }}
        onSelectGap={store.selectGap}
        onToggleTrackProp={store.toggleTrackProp}
        onCutAtTime={store.cutAtTime}
        onAddAssetToTimeline={store.addAssetToTimeline}
        onAddAssetsToTimeline={store.addAssetsToTimeline}
        onDropSourceRange={(payload, trackId, startTime, mode) => {
          const asset = store.assets[payload.assetId];
          if (!asset) return;
          const track = store.tracks.find((t) => t.id === trackId);
          // ปล่อยบนแทร็กไหน = ลงแทร็กนั้น (วิดีโอ→Vn, เสียง→An) อีกฝั่งใช้ค่าที่เลือกไว้ใน Source
          const vt = track?.type === 'video' ? trackId : payload.videoTrackId;
          const at = track?.type === 'audio' ? trackId : payload.audioTrackId;
          store.setIsPlaying(false);
          store.editSourceRange(asset, payload.srcIn, payload.srcOut, mode, startTime, vt, at);
        }}
        onAddText={(at) => {
          store.addTextClip(at);
          setLeftTab('titles');
        }}
        onDeleteSelected={store.deleteSelected}
        rippleDeleteMode={store.rippleDeleteMode}
        onSetRippleDeleteMode={store.setRippleDeleteMode}
        onDeleteGap={store.deleteGap}
        onUpdateClip={store.updateClip}
        onUpdateClipsBatch={store.updateClipsBatch}
        onSetClipSpeed={store.setClipSpeed}
        onCloneClipsForDrag={store.cloneClipsInPlace}
        onSelectTrackForward={store.selectTrackForward}
        onCopyClips={store.copySelectedClips}
        onPasteClips={() => store.pasteClips(store.playhead)}
        onDuplicateClips={store.duplicateSelectedClips}
        onCopyAttributes={store.copyClipAttributes}
        onPasteAttributes={store.pasteClipAttributes}
        onPasteColor={store.pasteClipColor}
        hasCopiedAttributes={store.hasCopiedAttributes}
        onAddTrack={store.addTrack}
        onRemoveTrack={store.removeTrack}
        onSwapTracks={store.swapTracks}
        onUnlinkClips={store.unlinkClips}
        onLinkClips={store.linkClips}
        onDeleteLinkedAudio={store.deleteLinkedAudio}
        onOpenSubtitles={() => setShowSubtitles(true)}
        onCaptureHistory={() => store.pushHistory(store.captureSnapshot())}
        onSlipStart={startSlip}
      />
      </div>

      {layoutPreset === 'vertical-right' && (
        <>
          <div
            className="splitter-vertical"
            onMouseDown={startResizeMonitor}
            title="ลากซ้าย/ขวาเพื่อปรับความกว้าง Monitor"
          />
          {monitorPanel}
        </>
      )}
      </div>
      </div>

      {showColorMatch && (
        <ColorMatchModal
          initialRefId={colorMatchInit.refId}
          initialTargetIds={colorMatchInit.targetIds}
          onReferenceUsed={(id) => {
            lastColorRefRef.current = id;
          }}
          clips={store.clips}
          assets={store.assets}
          selectedClipIds={store.selectedClipIds}
          onApply={(patches) =>
            store.updateClipsBatch(
              (c) => (patches[c.id] ? { ...c, effects: { ...c.effects, ...patches[c.id] } } : c),
              true
            )
          }
          onClose={() => setShowColorMatch(false)}
        />
      )}

      {showPriceTag && (
        <PriceTagModal
          sequence={store.sequence}
          playhead={store.playhead}
          onInsert={(items, at, dur) => store.addOverlayGroup(items, at, dur, 'ป้ายราคา')}
          onClose={() => setShowPriceTag(false)}
        />
      )}

      {showJumpZoom && (
        <JumpZoomModal
          tracks={store.tracks}
          clips={store.clips}
          seqHeight={store.sequence.height}
          selectedClipIds={store.selectedClipIds}
          onApply={(ids, opts) => {
            store.jumpZoom(ids, opts);
          }}
          onClose={() => setShowJumpZoom(false)}
        />
      )}

      {showAutoDuck && (
        <AutoDuckModal
          tracks={store.tracks}
          clips={store.clips}
          assets={store.assets}
          onApply={(patches, summary) => {
            store.updateClipsBatch((c) => {
              if (!(c.id in patches)) return c;
              const kfs = patches[c.id];
              const { volume: _old, ...rest } = c.keyframes || {};
              const next = kfs ? { ...rest, volume: kfs } : rest;
              return { ...c, keyframes: Object.keys(next).length ? next : undefined };
            }, true);
            store.showToast(summary);
          }}
          onClose={() => setShowAutoDuck(false)}
        />
      )}

      {showVoice && (
        <VoiceModal
          getProject={store.exportProjectJson}
          projectPath={currentProjectPath}
          onLoadProject={replaceTimeline}
          onSeek={store.setPlayhead}
          onClose={() => setShowVoice(false)}
        />
      )}

      {showSilenceCut && (
        <SilenceCutModal
          tracks={store.tracks}
          clips={store.clips}
          assets={store.assets}
          onSeek={store.setPlayhead}
          onApply={store.removeRanges}
          onClose={() => setShowSilenceCut(false)}
        />
      )}

      {saveConflict && (
        <SaveConflictModal
          conflict={saveConflict}
          onOverwrite={() => handleSaveProject(false, saveConflict)}
          onNewVersion={() => handleSaveVersion(true)}
          onClose={() => setSaveConflict(null)}
        />
      )}

      {recoverView && (
        <RecoverModal
          view={recoverView}
          items={unsavedWork}
          projectPath={currentProjectPath}
          openVersion={getTabProjectVersion()}
          onChangeView={setRecoverView}
          onRecover={handleRecover}
          onDelete={handleDeleteUnsaved}
          onOpenCopy={handleOpenCopy}
          onClose={() => setRecoverView(null)}
        />
      )}

      {showPolish && (
        <PolishModal
          getProject={store.exportProjectJson}
          onLoadProject={replaceTimeline}
          onClose={() => setShowPolish(false)}
        />
      )}

      {showFinishJob && (
        <FinishJobModal
          getProject={store.exportProjectJson}
          projectPath={currentProjectPath}
          onSeek={(t) => {
            setShowFinishJob(false);
            store.setPlayhead(t);
          }}
          onReloadFootage={handleReloadFootage}
          onPostKit={(video) => {
            setShowFinishJob(false);
            setPostKit({ file: video });
          }}
          onClose={() => setShowFinishJob(false)}
        />
      )}

      {postKit && <PostKitModal file={postKit.file} projectPath={currentProjectPath} onClose={() => setPostKit(null)} />}

      {showNewClip && (
        <NewClipModal
          hasClips={store.clips.length > 0}
          getOpen={store.clips.length > 0 && !currentProjectPath ? () => ({ data: store.exportProjectJson(), autosaveId: getAutosaveId() }) : null}
          onMade={handleNewClip}
          onBlank={handleBlankProject}
          onClose={() => setShowNewClip(false)}
        />
      )}

      {showAutoDraft && (
        <AutoDraftModal
          assets={store.assets}
          hasClips={store.clips.length > 0}
          onLoadProject={replaceTimeline}
          onClose={() => setShowAutoDraft(false)}
        />
      )}

      {showSubtitles && (
        <SubtitlesModal
          sequence={store.sequence}
          tracks={store.tracks}
          clips={store.clips}
          assets={store.assets}
          onAddSubtitles={store.addSubtitleClips}
          forClip={subtitleClipId ? store.clips.find((c) => c.id === subtitleClipId) : undefined}
          onClose={() => {
            setShowSubtitles(false);
            setSubtitleClipId(null);
          }}
        />
      )}

      {showExport && (
        <ExportModal
          sequence={store.sequence}
          tracks={store.tracks}
          clips={store.clips}
          assets={store.assets}
          inPoint={store.inPoint}
          outPoint={store.outPoint}
          projectPath={currentProjectPath}
          exportJob={exportJob}
          onStartExport={handleStartExport}
          onCancelExport={handleCancelExport}
          onRevealExport={handleRevealExport}
          onSeek={(t) => {
            setShowExport(false);
            store.setPlayhead(t);
          }}
          onReloadFootage={handleReloadFootage}
          onClose={() => setShowExport(false)}
        />
      )}

      {exportConflict && (
        <ExportConflictModal
          conflict={exportConflict}
          onReplace={() => handleStartExport(exportConflict.settings, true)}
          onKeepBoth={() => handleStartExport({ ...exportConflict.settings, filename: exportConflict.freeName })}
          onClose={() => setExportConflict(null)}
        />
      )}

      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {store.toast && <div className="toast-bar">{store.toast}</div>}
    </div>
  );
}
