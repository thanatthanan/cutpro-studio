import React, { useRef } from 'react';
import {
  FolderOpen,
  Type,
  Undo2,
  Redo2,
  Download,
  Save,
  FilePlus2,
  FilePlus,
  Upload,
  Keyboard,
  Film,
  Smartphone,
  Monitor,
} from 'lucide-react';
import { ProjectData, SequenceSettings } from '../types/editor';

interface TopMenuBarProps {
  sequence: SequenceSettings;
  currentProjectPath: string | null;
  onChangeSequence: (seq: SequenceSettings) => void;
  onImportLocal: () => void;
  onAddText: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenExport: () => void;
  onOpenShortcuts: () => void;
  onSaveProject: () => void;
  onSaveProjectAs: () => void;
  onOpenProjectDisk: () => void;
  onNewProject: () => void;
  onLoadProject: (data: ProjectData) => void;
  importing: boolean;
  importPercent: number | null;
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({
  sequence,
  currentProjectPath,
  onChangeSequence,
  onImportLocal,
  onAddText,
  onUndo,
  onRedo,
  onOpenExport,
  onOpenShortcuts,
  onSaveProject,
  onSaveProjectAs,
  onOpenProjectDisk,
  onNewProject,
  onLoadProject,
  importing,
  importPercent,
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

  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <div className="brand-badge">
          <div className="brand-icon">Pr</div>
          <span>CutPro Studio</span>
        </div>

        <button
          className="btn"
          onClick={onImportLocal}
          disabled={importing}
          title="นำเข้าไฟล์จาก Mac หรือ NAS โดยตรง (ไม่ต้องก๊อปปี้)"
        >
          <FolderOpen size={14} />
          {importing
            ? `Import ${importPercent ?? 0}%`
            : 'Import (Mac/NAS)'}
        </button>

        <button className="btn" onClick={onAddText} title="เพิ่มข้อความ / Title (T)">
          <Type size={14} />
          Add Title
        </button>

        <div style={{ width: 1, height: 18, background: 'var(--border)', margin: '0 4px' }} />

        <button className="btn-icon" onClick={onUndo} title="Undo (⌘Z)">
          <Undo2 size={15} />
        </button>
        <button className="btn-icon" onClick={onRedo} title="Redo (⌘⇧Z)">
          <Redo2 size={15} />
        </button>
      </div>

      <div className="top-bar-center">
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
      </div>

      <div className="top-bar-right">
        <button
          className="btn-ghost btn"
          onClick={onNewProject}
          title="เริ่มโปรเจกต์ใหม่ (ล้างไทม์ไลน์ปัจจุบัน)"
        >
          <FilePlus size={14} />
          New
        </button>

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
          <Download size={14} />
          Export (⌘M)
        </button>
      </div>
    </header>
  );
};
