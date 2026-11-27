import React, { useEffect, useRef, useState } from 'react';
import { Folder, Sliders, HardDrive } from 'lucide-react';
import { useEditorStore } from './store/useEditorStore';
import { TopMenuBar } from './components/TopMenuBar';
import { ProjectBin } from './components/ProjectBin';
import { EffectControls } from './components/EffectControls';
import { NasAssetsLibrary, NasAssetItem } from './components/NasAssetsLibrary';
import { ProgramMonitor } from './components/ProgramMonitor';
import { Timeline } from './components/Timeline';
import { ExportModal } from './components/ExportModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { MediaAsset } from './types/editor';

const PROJECT_PATH_KEY = 'cutpro_studio_project_path_v1';

export default function App() {
  const store = useEditorStore();
  const [leftTab, setLeftTab] = useState<'project' | 'effects' | 'nas'>('project');
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ percent: number; label: string } | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [defaultExportDir, setDefaultExportDir] = useState('');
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

  // Fetch default export dir from local engine
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        if (d.defaultExportDir) setDefaultExportDir(d.defaultExportDir);
      })
      .catch(() => {});
  }, []);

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
          imported.push(...data.assets);
          store.addAssets(data.assets);
        }
        setImportProgress({
          percent: Math.round(((i + 1) / paths.length) * 100),
          label: `นำเข้าแล้ว (${i + 1}/${paths.length}): ${fname}`,
        });
      }
      store.showToast(`นำเข้า ${imported.length} ไฟล์เสร็จสมบูรณ์ (100%)`);
    } catch {
      store.showToast('ไม่สามารถเปิดหน้าต่างเลือกไฟล์ได้');
    } finally {
      setImporting(false);
      window.setTimeout(() => setImportProgress(null), 900);
    }
  };

  // Drag-and-drop / Upload with real XHR upload % progress bar!
  const handleUploadFiles = (files: FileList) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setImporting(true);
    setImportProgress({ percent: 0, label: `กำลังอัปโหลด ${arr.length} ไฟล์...` });

    const fd = new FormData();
    for (const f of arr) fd.append('files', f);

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
          store.addAssets(data.assets);
          setImportProgress({ percent: 100, label: `นำเข้าครบ ${data.assets.length} ไฟล์แล้ว` });
          store.showToast(`อัปโหลด ${data.assets.length} ไฟล์เรียบร้อย (100%)`);
        }
      } catch {
        store.showToast('อัปโหลดไฟล์ไม่สำเร็จ');
      } finally {
        setImporting(false);
        window.setTimeout(() => setImportProgress(null), 900);
      }
    };

    xhr.onerror = () => {
      store.showToast('อัปโหลดไฟล์ไม่สำเร็จ');
      setImporting(false);
      setImportProgress(null);
    };

    xhr.send(fd);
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
        store.addAssets([asset]);
        if (addToTimeline) {
          store.addAssetToTimeline(asset, asset.mediaType === 'audio' ? 'a1' : 'v2', store.playhead);
        }
        setImportProgress({ percent: 100, label: `เพิ่ม ${item.name} แล้ว` });
        store.showToast(`เพิ่ม "${item.name}" จาก NAS Assets แล้ว`);
      }
    } catch {
      store.showToast('ไม่สามารถดึงไฟล์จาก NAS ได้');
    } finally {
      window.setTimeout(() => setImportProgress(null), 700);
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

      // Cmd/Ctrl shortcuts
      if (cmd && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (cmd && key === 'k') {
        e.preventDefault();
        store.cutAtTime(store.playhead);
        return;
      }
      if (cmd && key === 's') {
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
        store.deleteSelected(e.shiftKey || e.altKey);
      } else if (e.key === '=' || e.key === '+') {
        store.setZoom((z) => Math.min(400, z * 1.25));
      } else if (e.key === '-') {
        store.setZoom((z) => Math.max(2, z / 1.25));
      } else if (e.key === '\\') {
        store.setZoom(Math.max(2, Math.min(400, 900 / Math.max(5, store.timelineDuration))));
      } else if (e.key === '?') {
        setShowShortcuts((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store, currentProjectPath]);

  return (
    <div className="app-shell">
      <TopMenuBar
        sequence={store.sequence}
        currentProjectPath={currentProjectPath}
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
        <section className="panel" style={{ width: '40%', minWidth: 340 }}>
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
              onSaveToNasLibrary={handleSaveToNasLibrary}
              importing={importing}
              importProgress={importProgress}
            />
          ) : leftTab === 'nas' ? (
            <NasAssetsLibrary onImportNasAsset={handleImportNasAsset} />
          ) : (
            <EffectControls
              clip={selectedClip}
              onUpdateEffects={store.updateClipEffects}
              onUpdateText={store.updateClipText}
              onToggleEnabled={(id) =>
                store.updateClip(id, (c) => ({ ...c, enabled: !c.enabled }), true)
              }
            />
          )}
        </section>

        <section className="panel" style={{ flex: 1 }}>
          <div className="panel-header">
            <div className="panel-tabs">
              <div className="panel-tab active">Program: {store.sequence.name}</div>
            </div>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {store.sequence.width}×{store.sequence.height} · {store.sequence.fps} fps
            </span>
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
          />
        </section>
      </div>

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
        tool={store.tool}
        snapEnabled={store.snapEnabled}
        zoom={store.zoom}
        fps={store.sequence.fps}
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
        onToggleTrackProp={store.toggleTrackProp}
        onCutAtTime={store.cutAtTime}
        onAddAssetToTimeline={store.addAssetToTimeline}
        onAddText={(at) => {
          store.addTextClip(at);
          setLeftTab('effects');
        }}
        onDeleteSelected={store.deleteSelected}
        onUpdateClip={store.updateClip}
        onCaptureHistory={() => store.pushHistory(store.captureSnapshot())}
      />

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
          onClose={() => setShowExport(false)}
        />
      )}

      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {store.toast && <div className="toast-bar">{store.toast}</div>}
    </div>
  );
}
