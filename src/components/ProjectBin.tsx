import React, { useState } from 'react';
import { FolderPlus, Music, Film, Plus, Search, UploadCloud, BookmarkPlus } from 'lucide-react';
import { MediaAsset } from '../types/editor';
import { formatFileSize, formatShortTime } from '../utils/timecode';

interface ProjectBinProps {
  assets: MediaAsset[];
  onImportLocal: () => void;
  onUploadFiles: (files: FileList) => void;
  onAddToTimeline: (asset: MediaAsset) => void;
  onSaveToNasLibrary: (asset: MediaAsset) => void;
  importing: boolean;
  importProgress: { percent: number; label: string } | null;
}

export const ProjectBin: React.FC<ProjectBinProps> = ({
  assets,
  onImportLocal,
  onUploadFiles,
  onAddToTimeline,
  onSaveToNasLibrary,
  importing,
  importProgress,
}) => {
  const [query, setQuery] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const filtered = assets.filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <div className="bin-toolbar">
        <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
          <Search size={12} color="#777" style={{ position: 'absolute', left: 8 }} />
          <input
            className="bin-search"
            style={{ paddingLeft: 24 }}
            placeholder="ค้นหาไฟล์ใน Project..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          className="btn"
          style={{ padding: '4px 8px', fontSize: 11 }}
          onClick={onImportLocal}
          disabled={importing}
        >
          <FolderPlus size={13} />
          Import
        </button>
        <label
          className="btn"
          style={{ padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
          title="อัปโหลดไฟล์สื่อจากเครื่อง"
        >
          <UploadCloud size={13} />
          Upload
          <input
            type="file"
            multiple
            accept="video/*,audio/*,image/*"
            data-testid="media-upload-input"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onUploadFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </label>
      </div>

      {importProgress && (
        <div
          style={{
            padding: '6px 10px',
            background: '#172230',
            borderBottom: '1px solid var(--accent)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#cfe6ff' }}>
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '78%' }}>
              {importProgress.label}
            </span>
            <b>{importProgress.percent}%</b>
          </div>
          <div style={{ height: 5, background: '#0e1620', borderRadius: 3, overflow: 'hidden' }}>
            <div
              style={{
                width: `${importProgress.percent}%`,
                height: '100%',
                background: 'var(--accent)',
                transition: 'width 0.18s',
              }}
            />
          </div>
        </div>
      )}

      <div
        className="panel-body"
        style={{
          outline: dragOver ? '2px dashed var(--accent)' : 'none',
          outlineOffset: -6,
        }}
      >
        {filtered.length === 0 ? (
          <div
            style={{
              height: '100%',
              minHeight: 180,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              color: 'var(--text-muted)',
              padding: 20,
              textAlign: 'center',
            }}
          >
            <UploadCloud size={32} color="#555" />
            <div style={{ fontSize: 12.5, color: '#bbb' }}>
              ยังไม่มีไฟล์สื่อในโปรเจกต์
            </div>
            <div style={{ fontSize: 11, color: '#777', maxWidth: 260, lineHeight: 1.5 }}>
              กดปุ่ม <b>Import</b> เพื่อเลือกไฟล์จาก Mac หรือ NAS (ไม่ต้องก๊อปปี้ไฟล์) หรือลากไฟล์มาวางที่นี่ได้เลย
            </div>
            <button className="btn btn-primary" onClick={onImportLocal} disabled={importing}>
              <FolderPlus size={14} />
              เลือกไฟล์จาก Mac / NAS
            </button>
          </div>
        ) : (
          <div className="bin-grid">
            {filtered.map((asset) => (
              <div
                key={asset.id}
                className="asset-card"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-cutpro-asset', asset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onDoubleClick={() => onAddToTimeline(asset)}
                title={`${asset.name}\n${asset.path}\nดับเบิลคลิกหรือลากลง Timeline`}
              >
                <div className="asset-thumb">
                  {asset.thumbUrl || asset.mediaType === 'image' ? (
                    <img
                      src={asset.thumbUrl || asset.streamUrl}
                      alt={asset.name}
                      draggable={false}
                      loading="lazy"
                    />
                  ) : asset.mediaType === 'audio' ? (
                    <Music size={28} color="#4cd4b0" />
                  ) : (
                    <Film size={28} color="#5aa3e6" />
                  )}
                  <span className={`asset-type-pill ${asset.mediaType}`}>
                    {asset.mediaType}
                  </span>
                  <span className="asset-badge">{formatShortTime(asset.duration)}</span>
                </div>
                <div className="asset-meta">
                  <div className="asset-name">{asset.name}</div>
                  <div className="asset-sub">
                    <span>
                      {asset.mediaType === 'audio'
                        ? formatFileSize(asset.size)
                        : `${asset.width}×${asset.height}`}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                      <button
                        className="btn-icon"
                        style={{ width: 20, height: 20 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSaveToNasLibrary(asset);
                        }}
                        title="เก็บไฟล์นี้ลง NAS 03_Assets ไว้ใช้ในโปรเจกต์ถัดไป"
                      >
                        <BookmarkPlus size={12} />
                      </button>
                      <button
                        className="btn-icon"
                        style={{ width: 20, height: 20 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToTimeline(asset);
                        }}
                        title="เพิ่มลง Timeline"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
