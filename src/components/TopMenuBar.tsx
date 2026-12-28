import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { APP_VERSION, CHANGELOG } from '../version';
import {
  FolderOpen,
  Type,
  Tag,
  Undo2,
  Redo2,
  Download,
  Save,
  SaveAll,
  FilePlus2,
  FilePlus,
  Upload,
  Keyboard,
  Film,
  FileText,
  History,
  Smartphone,
  Monitor,
  Zap,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  X,
} from 'lucide-react';
import { ProjectData, SequenceSettings } from '../types/editor';
import { queueText } from '../utils/exportQueue';
import { ExportJobState } from './ExportModal';
import { countProblems, worstLevel } from '../utils/exportCheck';

export type AppView = 'clips' | 'edit';

interface TopMenuBarProps {
  /** หน้างานคลิป หรือหน้าตัดต่อ */
  view: AppView;
  onView: (view: AppView) => void;
  sequence: SequenceSettings;
  currentProjectPath: string | null;
  proxyEnabled: boolean;
  proxyStatus: { running: boolean; completed: number; total: number; currentName: string } | null;
  proxyReadyCount: number;
  videoAssetCount: number;
  exportJob: ExportJobState;
  onCancelExport: () => void;
  onRevealExport: () => void;
  onDismissExportBar: () => void;
  onToggleProxy: () => void;
  onGenerateProxies: () => void;
  onChangeSequence: (seq: SequenceSettings) => void;
  onImportLocal: () => void;
  onAddText: () => void;
  onPriceTag: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenExport: () => void;
  onOpenShortcuts: () => void;
  onSaveProject: () => void;
  onSaveVersion: () => void;
  onSaveProjectAs: () => void;
  onOpenProjectDisk: () => void;
  /** จำนวนงานที่ยังไม่ได้เซฟและไม่ได้เปิดอยู่ */
  unsavedCount: number;
  onOpenRecover: () => void;
  onNewProject: () => void;
  onLoadProject: (data: ProjectData) => void;
  importing: boolean;
  importPercent: number | null;
  aiMenu?: React.ReactNode;
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({
  view,
  onView,
  sequence,
  currentProjectPath,
  proxyEnabled,
  proxyStatus,
  proxyReadyCount,
  videoAssetCount,
  exportJob,
  onCancelExport,
  onRevealExport,
  onDismissExportBar,
  onToggleProxy,
  onGenerateProxies,
  onChangeSequence,
  onImportLocal,
  onAddText,
  onPriceTag,
  onUndo,
  onRedo,
  onOpenExport,
  onOpenShortcuts,
  onSaveProject,
  onSaveVersion,
  onSaveProjectAs,
  onOpenProjectDisk,
  unsavedCount,
  onOpenRecover,
  onNewProject,
  onLoadProject,
  importing,
  importPercent,
  aiMenu,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const isVertical = sequence.height > sequence.width;

  const toggleAspect = () => {
    if (isVertical) {
      onChangeSequence({ ...sequence, width: 1920, height: 1080 });
    } else {
      onChangeSequence({ ...sequence, width: 1080, height: 1920 });
    }
  };

  const handleLoadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        onLoadProject(parsed);
      } catch {
        alert('ไฟล์โปรเจกต์ไม่ถูกต้อง');
      }
    };
    reader.readAsText(f);
    e.target.value = '';
  };

  const savedFileName = currentProjectPath ? currentProjectPath.split('/').pop() : null;
  const showExportBar =
    exportJob.status === 'running' || exportJob.status === 'done' || exportJob.status === 'error';
  const exportFileName =
    exportJob.outputPath
      ? exportJob.outputPath.split('/').pop()
      : exportJob.filename
      ? `${exportJob.filename.replace(/\.mp4$/i, '')}.mp4`
      : 'Export.mp4';

  const [showChangelog, setShowChangelog] = useState(false);

  return (
    <>
      {showChangelog &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setShowChangelog(false)}>
            <div className="modal-card" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <span>CutPro Studio v{APP_VERSION} — มีอะไรใหม่</span>
                <button className="btn-icon" onClick={() => setShowChangelog(false)}>✕</button>
              </div>
              <div className="modal-body" style={{ maxHeight: 460, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {CHANGELOG.map((entry) => (
                  <div key={entry.version}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: entry.version === APP_VERSION ? '#9cc8ff' : '#ddd' }}>
                      v{entry.version}
                      <span style={{ fontWeight: 400, color: '#888', marginLeft: 8 }}>{entry.date}</span>
                      {entry.version === APP_VERSION && <span style={{ fontWeight: 400, color: '#81c784', marginLeft: 8 }}>เวอร์ชันปัจจุบัน</span>}
                    </div>
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 11.5, color: '#bbb', lineHeight: 1.6 }}>
                      {entry.items.map((it, i) => (
                        <li key={i}>{it}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
      <header className="top-bar">
      <div className="top-bar-left">
        <div className="brand-badge">
          <div className="brand-icon">Pr</div>
          <span className={view === 'edit' ? 'wide-only' : undefined}>CutPro Studio</span>
          <button
            onClick={() => setShowChangelog(true)}
            title="ดูว่าเวอร์ชันนี้มีอะไรใหม่"
            style={{
              marginLeft: 6,
              padding: '1px 6px',
              fontSize: 10.5,
              fontWeight: 600,
              color: '#9cc8ff',
              background: 'rgba(79, 140, 255, 0.12)',
              border: '1px solid rgba(79, 140, 255, 0.35)',
              borderRadius: 4,
              cursor: 'pointer',
            }}
          >
            v{APP_VERSION}
          </button>
        </div>

        <nav className="view-tabs" aria-label="หน้าของแอป">
          <button aria-current={view === 'clips' ? 'page' : undefined} onClick={() => onView('clips')} title="ทุกคลิปอยู่ขั้นไหน และใครต้องทำอะไรต่อ">งานคลิป</button>
          <button aria-current={view === 'edit' ? 'page' : undefined} onClick={() => onView('edit')}>ตัดต่อ</button>
        </nav>

        {view === 'edit' && (
        <>
        <button
          className="btn"
          onClick={onImportLocal}
          disabled={importing}
          title="นำเข้าไฟล์จาก Mac หรือ NAS โดยตรง (ไม่ต้องก๊อปปี้)"
        >
          <FolderOpen size={14} />
          Import
          {importing ? ` ${importPercent ?? 0}%` : <span className="wide-only">(Mac/NAS)</span>}
        </button>

        <button className="btn" onClick={onAddText} title="เพิ่มข้อความ / Title (T)">
          <Type size={14} />
          Add Title
        </button>

        <button className="btn" onClick={onPriceTag} title="ป้ายราคา (ราคาเดิมขีดฆ่า · % ลด · ราคาใหม่) และปุ่มชวนกด">
          <Tag size={14} />
          ป้ายราคา
        </button>

        {aiMenu}

        <div style={{ width: 1, height: 18, background: 'var(--border)', margin: '0 4px' }} />

        <button className="btn-icon" onClick={onUndo} title="Undo (⌘Z)">
          <Undo2 size={15} />
        </button>
        <button className="btn-icon" onClick={onRedo} title="Redo (⌘⇧Z)">
          <Redo2 size={15} />
        </button>
        </>
        )}
      </div>

      {view === 'edit' && (
      <div className="top-bar-center">
        <div
          title={currentProjectPath ? `ไฟล์ที่กำลังเปิดอยู่: ${currentProjectPath}` : 'โปรเจกต์ใหม่ (ยังไม่ได้บันทึกไฟล์)'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '3px 9px',
            borderRadius: 5,
            background: savedFileName ? 'rgba(59, 130, 246, 0.14)' : 'rgba(255, 255, 255, 0.05)',
            border: `1px solid ${savedFileName ? 'rgba(59, 130, 246, 0.35)' : '#2c2c2c'}`,
            color: savedFileName ? '#93c5fd' : '#888',
            fontSize: 11.5,
            fontWeight: 500,
            maxWidth: 260,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          <FileText size={12} style={{ flexShrink: 0 }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {savedFileName ?? 'ยังไม่บันทึก'}
          </span>
        </div>
        <Film size={13} color="#888" />
        <input
          value={sequence.name}
          onChange={(e) => onChangeSequence({ ...sequence, name: e.target.value })}
          style={{
            width: 145,
            height: 24,
            padding: '0 8px',
            fontSize: 12,
            background: '#161616',
            borderColor: '#2c2c2c',
            textAlign: 'center',
          }}
        />
        <button
          className="btn"
          onClick={toggleAspect}
          title="สลับสัดส่วน 16:9 แนวนอน / 9:16 แนวตั้ง (TikTok/Reels)"
          style={{ padding: '4px 8px', fontSize: 11 }}
        >
          {isVertical ? <Smartphone size={13} /> : <Monitor size={13} />}
          {isVertical ? '9:16' : '16:9'}
        </button>

        <button
          className={`btn ${proxyEnabled ? 'btn-proxy-on' : ''}`}
          onClick={onToggleProxy}
          title={
            proxyEnabled
              ? `Proxy 720p เปิดอยู่ (${proxyReadyCount}/${videoAssetCount} ไฟล์พร้อม) — พรีวิวจาก SSD ลื่นๆ แต่ Export ใช้ไฟล์ 4K ต้นฉบับ`
              : 'เปิด/ปิด โหมด Proxy 720p เพื่อพรีวิวไฟล์ 4K บน NAS ให้ลื่นขึ้น'
          }
          style={{ padding: '4px 8px', fontSize: 11 }}
        >
          <Zap size={12} />
          Proxy {proxyEnabled ? 'ON' : 'OFF'}
        </button>

        {videoAssetCount > 0 && (
          <button
            className="btn-ghost btn"
            onClick={onGenerateProxies}
            disabled={Boolean(proxyStatus?.running)}
            title="สร้างไฟล์ Proxy 720p ลงแคช SSD ในเครื่อง Mac สำหรับคลิปวิดีโอทั้งหมด"
            style={{ padding: '3px 7px', fontSize: 10.5 }}
          >
            {proxyStatus?.running
              ? `Proxy ${proxyStatus.completed}/${proxyStatus.total}...`
              : `สร้าง Proxy (${proxyReadyCount}/${videoAssetCount})`}
          </button>
        )}
      </div>
      )}

      <div className="top-bar-right">
        <button
          className={view === 'clips' ? 'btn btn-primary' : 'btn-ghost btn'}
          onClick={onNewProject}
          title="เริ่มคลิปใหม่ แอปหาเลขถัดไป ตั้งชื่อไฟล์ และสร้างโฟลเดอร์ให้"
        >
          <FilePlus size={14} />
          คลิปใหม่
        </button>

        {view === 'edit' && (
        <>
        <button
          className="btn-ghost btn"
          onClick={onSaveProject}
          title={
            savedFileName
              ? `Save ทับไฟล์เดิม: ${currentProjectPath} (⌘S)`
              : 'บันทึกโปรเจกต์ (⌘S)'
          }
        >
          <Save size={14} />
          Save
        </button>

        <button
          className="btn-ghost btn"
          onClick={onSaveVersion}
          title={
            savedFileName
              ? 'บันทึกเป็นเวอร์ชันถัดไป แล้วเก็บรุ่นเดิมเข้า _Old_Versions (⌥⌘S)'
              : 'งานนี้ยังไม่มีไฟล์ กดแล้วเลือกที่เก็บก่อน (⌥⌘S)'
          }
        >
          <SaveAll size={14} />
          เวอร์ชันใหม่
        </button>

        <button
          className="btn-ghost btn"
          onClick={onSaveProjectAs}
          title="Save As — บันทึกเป็นไฟล์โปรเจกต์ใหม่ (⌘⇧S)"
        >
          <FilePlus2 size={14} />
          Save As
        </button>

        <button
          className="btn-ghost btn"
          onClick={onOpenProjectDisk}
          title="เปิดไฟล์โปรเจกต์จาก Mac / NAS (⌘O)"
        >
          <Upload size={14} />
          Open
        </button>

        <button
          className="btn-ghost btn"
          onClick={onOpenRecover}
          title={`${unsavedCount > 0 ? 'งานที่ปิดไปทั้งที่ยังไม่ได้เซฟ และ' : ''}สำเนาของงานที่เซฟแล้ว ใช้ย้อนกลับไปก่อนเซฟทับ หรือเมื่อเปิดไฟล์บน NAS ไม่ได้`}
          style={unsavedCount > 0 ? { color: '#ffb74d' } : undefined}
        >
          <History size={14} />
          กู้คืนงาน{unsavedCount > 0 && ` (${unsavedCount})`}
        </button>
        {/* Hidden input fallback for automated/browser file loading */}
        <input
          ref={fileRef}
          type="file"
          accept=".json,.cutpro.json"
          style={{ display: 'none' }}
          onChange={handleLoadFile}
        />

        <button className="btn-icon" onClick={onOpenShortcuts} title="คีย์ลัด Premiere Pro (?)">
          <Keyboard size={15} />
        </button>

        <button className="btn btn-primary" onClick={onOpenExport} title="Export Media (⌘M)">
          {exportJob.status === 'running' ? (
            <>
              <Loader2 size={14} className="spin-icon" />
              {exportJob.queue ? 'รอคิว Export' : `Export ${exportJob.progress}%`}
            </>
          ) : exportJob.status === 'done' ? (
            <>
              <CheckCircle2 size={14} />
              Export เสร็จ
            </>
          ) : (
            <>
              <Download size={14} />
              Export <span className="wide-only">(⌘M)</span>
            </>
          )}
        </button>
        </>
        )}
      </div>
    </header>

    {showExportBar && (
      <div className={`export-top-bar status-${exportJob.status}`}>
        {exportJob.status === 'running' && (
          <>
            <div className="export-top-bar-info">
              <Loader2 size={13} className="spin-icon" color="var(--accent-hover)" />
              <span className="export-top-bar-title">
                {exportJob.queue ? 'รอคิว Export' : 'กำลัง Export'}: <b>{exportFileName}</b>
              </span>
              <span className="export-top-bar-meta">
                {exportJob.queue
                  ? queueText(exportJob.queue)
                  : exportJob.progress === 0
                  ? `กำลังเตรียมเรนเดอร์ (${exportJob.elapsedSec}s)...`
                  : `${exportJob.codec} · ${exportJob.elapsedSec}s`}
              </span>
            </div>
            <div className="export-top-progress-track">
              <div
                className="export-top-progress-fill"
                style={{ width: `${Math.max(2, exportJob.progress)}%` }}
              />
            </div>
            <div className="export-top-bar-actions">
              {!exportJob.queue && <span className="export-top-bar-pct">{exportJob.progress}%</span>}
              <button className="btn" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={onOpenExport}>
                รายละเอียด
              </button>
              <button className="btn" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={onCancelExport}>
                ยกเลิก
              </button>
            </div>
          </>
        )}

        {exportJob.status === 'done' && (
          <>
            <div className="export-top-bar-info">
              <CheckCircle2 size={14} color="var(--success)" />
              <span className="export-top-bar-title">
                Export เสร็จสมบูรณ์: <b>{exportFileName}</b>
              </span>
              <span className="export-top-bar-meta">({exportJob.elapsedSec}s)</span>
              {exportJob.check && !exportJob.check.error && (
                <span className={`export-top-bar-check ${worstLevel(exportJob.check.problems)}`}>
                  {exportJob.check.running ? 'กำลังตรวจทั้งไฟล์…' : countProblems(exportJob.check.problems ?? []) || 'ตรวจทั้งไฟล์แล้ว ไม่พบปัญหา'}
                </span>
              )}
            </div>
            <div className="export-top-bar-actions">
              <button className="btn" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={onOpenExport}>
                รายละเอียด
              </button>
              <button
                className="btn btn-primary"
                style={{ padding: '2px 8px', fontSize: 10.5 }}
                onClick={onRevealExport}
              >
                <ExternalLink size={11} />
                เปิดใน Finder
              </button>
              <button className="btn-icon" style={{ width: 22, height: 22 }} onClick={onDismissExportBar} title="ซ่อนแถบนี้">
                <X size={13} />
              </button>
            </div>
          </>
        )}

        {exportJob.status === 'error' && (
          <>
            <div className="export-top-bar-info">
              <AlertCircle size={14} color="var(--danger)" />
              <span className="export-top-bar-title">
                Export ล้มเหลว: <b>{exportFileName}</b>
              </span>
              <span className="export-top-bar-meta" style={{ color: '#ffb4b4' }}>
                {exportJob.errorMsg.split('\n')[0].slice(0, 80)}
              </span>
            </div>
            <div className="export-top-bar-actions">
              <button className="btn" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={onOpenExport}>
                ดูรายละเอียด
              </button>
              <button className="btn-icon" style={{ width: 22, height: 22 }} onClick={onDismissExportBar} title="ซ่อนแถบนี้">
                <X size={13} />
              </button>
            </div>
          </>
        )}
      </div>
    )}
    </>
  );
};
