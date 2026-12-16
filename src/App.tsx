import React, { useEffect, useRef, useState } from 'react';
import { Folder, Sliders, HardDrive, RefreshCw } from 'lucide-react';
import { useEditorStore } from './store/useEditorStore';
import { TopMenuBar } from './components/TopMenuBar';
import { ProjectBin } from './components/ProjectBin';
import { EffectControls } from './components/EffectControls';
import { NasAssetsLibrary, NasAssetItem } from './components/NasAssetsLibrary';
import { ProgramMonitor } from './components/ProgramMonitor';
import { Timeline } from './components/Timeline';
import { ExportModal, ExportJobState, ExportRequestSettings, INITIAL_EXPORT_JOB } from './components/ExportModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SubtitlesModal } from './components/SubtitlesModal';
import { MediaAsset } from './types/editor';

const PROJECT_PATH_KEY = 'cutpro_studio_project_path_v1';
const ACTIVE_EXPORT_KEY = 'cutpro_active_export_v1';

export default function App() {
  const store = useEditorStore();
  const [leftTab, setLeftTab] = useState<'project' | 'effects' | 'nas'>('project');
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
  const [defaultExportDir, setDefaultExportDir] = useState('');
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
  const [proxyStatus, setProxyStatus] = useState<{
    running: boolean;
    completed: number;
    total: number;
    currentName: string;
  } | null>(null);
  const [currentProjectPath, setCurrentProjectPath] = useState<string | null>(() => {
    try {
      return localStorage.getItem(PROJECT_PATH_KEY);
    } catch {
      return null;
    }
  });

  const rememberProjectPath = (p: string | null) => {
    setCurrentProjectPath(p);
    try {
      if (p) localStorage.setItem(PROJECT_PATH_KEY, p);
      else localStorage.removeItem(PROJECT_PATH_KEY);
    } catch {}
  };

  useEffect(() => {
    const fileName = currentProjectPath ? currentProjectPath.split('/').pop() : null;
    document.title = fileName
      ? `${fileName} — CutPro Studio`
      : 'CutPro Studio — Non-Linear Video Editor';
  }, [currentProjectPath]);

  // Persistent Export job polling (stays live even when ExportModal is closed or page reloads)
  useEffect(() => {
    if (!exportJob.jobId || exportJob.status !== 'running') return;
    const activeJobId = exportJob.jobId;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/export/${activeJobId}`);
        if (res.status === 404) {
          try {
            localStorage.removeItem(ACTIVE_EXPORT_KEY);
          } catch {}
          setExportJob(INITIAL_EXPORT_JOB);
          window.clearInterval(timer);
          return;
        }
        if (!res.ok) return;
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
          }));
          store.showToast('Export เสร็จสมบูรณ์!');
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
          }));
        }
      } catch {}
    }, 500);
    return () => window.clearInterval(timer);
  }, [exportJob.jobId, exportJob.status]);

  const handleStartExport = async (settings: ExportRequestSettings) => {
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
        }),
      });
      const data = await res.json();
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
    if (exportJob.jobId) {
      try {
        await fetch(`/api/export/${exportJob.jobId}/cancel`, { method: 'POST' });
      } catch {}
    }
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

  // Fetch default export dir from local engine
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        if (d.defaultExportDir) setDefaultExportDir(d.defaultExportDir);
      })
      .catch(() => {});
  }, []);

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
    fetch(`/api/media?path=${encodeURIComponent(projectParam)}`)
      .then((r) => {
        if (!r.ok) throw new Error('Load failed');
        return r.json();
      })
      .then((data) => {
        rememberProjectPath(projectParam);
        store.loadProjectJson(data);
        window.history.replaceState({}, '', window.location.pathname);
      })
      .catch(() => {
        store.showToast('เปิดไฟล์โปรเจกต์จาก URL ไม่สำเร็จ');
      });
  }, []);

  const selectedClip =
    store.selectedClipIds.length === 1
      ? store.clips.find((c) => c.id === store.selectedClipIds[0]) || null
      : null;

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
      const pickRes = await fetch('/api/pick-file-paths', { method: 'POST' });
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
  const handleUploadFiles = (files: FileList, folderNames?: string[]): Promise<MediaAsset[]> => {
    const arr = Array.from(files);
    if (arr.length === 0) return Promise.resolve([]);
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
          store.addAssetToTimeline(
            finalAsset,
            finalAsset.mediaType === 'audio' ? 'a1' : 'v2',
            store.playhead
          );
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

  // Reload all project footage streams & regenerate missing thumbnails without touching timeline edits
  const handleReloadFootage = async () => {
    setReloadingFootage(true);
    try {
      const res = await fetch('/api/reload-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assets: store.assets }),
      });
      if (!res.ok) throw new Error('Reload failed');
      const data = await res.json();
      if (data.assets) {
        store.addAssets(Object.values(data.assets));
      }
      setMediaReloadKey((k) => k + 1);
      if (data.missing > 0) {
        store.showToast(
          `โหลด Footage ใหม่แล้ว (${data.available}/${data.total} พร้อม, ไม่พบ ${data.missing} ไฟล์ — ตรวจสอบ NAS)`
        );
      } else {
        const thumbNote =
          data.regeneratedThumbs > 0 ? ` · สร้าง Thumbnail ใหม่ ${data.regeneratedThumbs} ไฟล์` : '';
        store.showToast(`โหลด Footage ใหม่แล้ว (${data.available}/${data.total} ไฟล์พร้อมใช้งาน${thumbNote})`);
      }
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
  const handleSaveProject = async (saveAs = false) => {
    try {
      const data = store.exportProjectJson();
      const res = await fetch('/api/project/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data,
          filePath: currentProjectPath,
          saveAs,
          defaultName: `${store.sequence.name.replace(/\s+/g, '_')}.cutpro.json`,
        }),
      });
      const out = await res.json();
      if (out.cancelled) return;
      if (!res.ok) throw new Error(out.error || 'Save failed');
      rememberProjectPath(out.filePath);
      const fname = String(out.filePath).split('/').pop();
      store.showToast(saveAs ? `Save As: ${fname}` : `บันทึกทับไฟล์เดิมแล้ว: ${fname}`);
    } catch {
      store.showToast('บันทึกโปรเจกต์ไม่สำเร็จ');
    }
  };

  // Start a fresh empty project (clears timeline + autosave after confirmation)
  const handleNewProject = () => {
    if (
      store.clips.length > 0 &&
      !window.confirm('ต้องการเริ่มโปรเจกต์ใหม่ใช่ไหม? (ไทม์ไลน์ปัจจุบันจะถูกล้าง — แนะนำให้กด Save ก่อนหากยังไม่ได้บันทึก)')
    ) {
      return;
    }
    store.resetProject();
    rememberProjectPath(null);
    setLeftTab('project');
  };

  // Open project via native macOS picker (remembers exact filePath for in-place Save!)
  const handleOpenProjectDisk = async () => {
    try {
      const res = await fetch('/api/project/open', { method: 'POST' });
      const out = await res.json();
      if (out.cancelled) return;
      if (!res.ok) throw new Error(out.error || 'Open failed');
      rememberProjectPath(out.filePath);
      store.loadProjectJson(out.data);
    } catch {
      store.showToast('เปิดไฟล์โปรเจกต์ไม่สำเร็จ');
    }
  };

  // Global Premiere Pro Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput) return;

      const cmd = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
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
        store.unlinkClips();
        return;
      }
      if (cmd && (key === 's' || code === 'KeyS')) {
        e.preventDefault();
        handleSaveProject(e.shiftKey);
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

      if (key === 'v') {
        store.setTool('select');
        store.showToast('Selection Tool (V)');
      } else if (key === 'a') {
        store.setTool('track-forward');
        store.showToast('Track Select Forward (A) — กด ⇧ ค้างเพื่อเลือกเฉพาะแทร็กเดียว');
      } else if (key === 'c') {
        store.setTool('razor');
        store.showToast('Razor Tool (C)');
      } else if (key === 't') {
        store.addTextClip(store.playhead);
        setLeftTab('effects');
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
          store.deleteSelected(e.shiftKey);
        }
      } else if (e.key === 'Escape') {
        if (!showExport && !showShortcuts && (store.selectedGap || store.selectedClipIds.length > 0)) {
          store.selectGap(null);
          store.setSelectedClipIds([]);
        }
      } else if (e.key === '=' || e.key === '+') {
        store.setZoom((z) => Math.min(400, z * 1.25));
      } else if (e.key === '-') {
        store.setZoom((z) => Math.max(0.05, z / 1.25));
      } else if (e.key === '\\') {
        store.setZoom(Math.max(0.05, Math.min(400, 900 / Math.max(5, store.timelineDuration))));
      } else if (e.key === '?') {
        setShowShortcuts((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store, currentProjectPath, showExport, showShortcuts]);

  const videoAssetsList = Object.values(store.assets).filter((a) => a.mediaType === 'video');
  const proxyReadyCount = videoAssetsList.filter((a) => Boolean(a.proxyUrl)).length;

  return (
    <div className="app-shell">
      <TopMenuBar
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
          setLeftTab('effects');
        }}
        onUndo={store.undo}
        onRedo={store.redo}
        onOpenExport={() => setShowExport(true)}
        onOpenShortcuts={() => setShowShortcuts(true)}
        onSaveProject={() => handleSaveProject(false)}
        onSaveProjectAs={() => handleSaveProject(true)}
        onOpenProjectDisk={handleOpenProjectDisk}
        onNewProject={handleNewProject}
        onLoadProject={store.loadProjectJson}
        importing={importing}
        importPercent={importProgress ? importProgress.percent : null}
      />

      {/* Upper 2-column Premiere Workspace: Project / NAS Assets / Effect Controls (Left) + Program Monitor (Right) */}
      <div className="workspace-upper">
        <section className="panel" style={{ width: `${leftPanelWidthPct}%`, minWidth: 300 }}>
          <div className="panel-header">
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
                className={`panel-tab ${leftTab === 'effects' ? 'active' : ''}`}
                onClick={() => setLeftTab('effects')}
              >
                <Sliders size={13} />
                Effect Controls
              </button>
            </div>
          </div>

          {leftTab === 'project' ? (
            <ProjectBin
              assets={Object.values(store.assets)}
              onImportLocal={handleImportLocal}
              onUploadFiles={handleUploadFiles}
              onAddToTimeline={(asset) => store.addAssetToTimeline(asset)}
              onAddMultipleToTimeline={(assetList) => store.addAssetsToTimeline(assetList)}
              onSaveToNasLibrary={handleSaveToNasLibrary}
              onDeleteAssets={store.removeAssets}
              onReloadFootage={handleReloadFootage}
              reloadingFootage={reloadingFootage}
              mediaReloadKey={mediaReloadKey}
              importing={importing}
              importProgress={importProgress}
            />
          ) : leftTab === 'nas' ? (
            <NasAssetsLibrary onImportNasAsset={handleImportNasAsset} />
          ) : (
            <EffectControls
              clip={selectedClip}
              selectedCount={store.selectedClipIds.length}
              playhead={store.playhead}
              hasCopiedAttributes={store.hasCopiedAttributes}
              onUpdateEffects={store.updateClipEffects}
              onUpdateText={store.updateClipText}
              onUpdateTransitions={store.updateClipTransitions}
              onUpdateKeyframes={store.updateClipKeyframes}
              onToggleEnabled={(id) =>
                store.updateClip(id, (c) => ({ ...c, enabled: !c.enabled }), true)
              }
              onCopyAttributes={store.copyClipAttributes}
              onPasteAttributes={store.pasteClipAttributes}
            />
          )}
        </section>

        <div
          className="splitter-vertical"
          onMouseDown={startResizeLeftPanel}
          title="ลากซ้าย/ขวาเพื่อปรับความกว้างแผง Project และ Monitor"
        />

        <section className="panel" style={{ flex: 1 }}>
          <div className="panel-header">
            <div className="panel-tabs">
              <div className="panel-tab active">Program: {store.sequence.name}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                className="btn"
                style={{ padding: '2px 8px', fontSize: 10.5 }}
                onClick={handleReloadFootage}
                disabled={reloadingFootage}
                title="โหลดวิดีโอ เสียง และ Thumbnail จาก Mac/NAS ใหม่ทั้งหมด (ไม่กระทบการตัดต่อ)"
              >
                <RefreshCw size={11} />
                {reloadingFootage ? 'กำลังโหลด...' : 'โหลด Footage ใหม่'}
              </button>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {store.sequence.width}×{store.sequence.height} · {store.sequence.fps} fps
              </span>
            </div>
          </div>
          <ProgramMonitor
            sequence={store.sequence}
            tracks={store.tracks}
            clips={store.clips}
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
            onUpdateClipEffects={store.updateClipEffects}
            onUpdateClipText={store.updateClipText}
            onCaptureHistory={() => store.pushHistory(store.captureSnapshot())}
          />
        </section>
      </div>

      <div
        className="splitter-horizontal"
        onMouseDown={startResizeTimeline}
        title="ลากขึ้น/ลงเพื่อปรับความสูงของ Timeline"
      />

      {/* Lower Full-Width Premiere Timeline */}
      <Timeline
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
        onSetTool={store.setTool}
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
        onAddText={(at) => {
          store.addTextClip(at);
          setLeftTab('effects');
        }}
        onDeleteSelected={store.deleteSelected}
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
        hasCopiedAttributes={store.hasCopiedAttributes}
        onAddTrack={store.addTrack}
        onRemoveTrack={store.removeTrack}
        onSwapTracks={store.swapTracks}
        onUnlinkClips={store.unlinkClips}
        onDeleteLinkedAudio={store.deleteLinkedAudio}
        onOpenSubtitles={() => setShowSubtitles(true)}
        onCaptureHistory={() => store.pushHistory(store.captureSnapshot())}
      />

      {showSubtitles && (
        <SubtitlesModal
          sequence={store.sequence}
          tracks={store.tracks}
          clips={store.clips}
          assets={store.assets}
          onAddSubtitles={store.addSubtitleClips}
          onClose={() => setShowSubtitles(false)}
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
          timelineDuration={store.timelineDuration}
          defaultExportDir={defaultExportDir}
          exportJob={exportJob}
          onStartExport={handleStartExport}
          onCancelExport={handleCancelExport}
          onRevealExport={handleRevealExport}
          onClose={() => setShowExport(false)}
        />
      )}

      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {store.toast && <div className="toast-bar">{store.toast}</div>}
    </div>
  );
}
