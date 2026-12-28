import React, { useEffect, useState } from 'react';
import { X, FolderOpen, Download, CheckCircle2, AlertCircle, ExternalLink, Minimize2 } from 'lucide-react';
import { MediaAsset, SequenceSettings, TimelineClip, Track } from '../types/editor';
import { formatTimecode } from '../utils/timecode';
import { queueText, type ExportQueue } from '../utils/exportQueue';
import { loudnessSummary } from '../utils/loudness';
import { worstLevel, type VideoCheck } from '../utils/exportCheck';
import { OldFiles } from './OldFiles';
import { AfterExport, BeforeExport } from './ExportCheck';

export interface ExportJobState {
  jobId: string | null;
  status: 'idle' | 'running' | 'done' | 'error' | 'cancelled';
  progress: number;
  elapsedSec: number;
  filename: string;
  codec: string;
  outputPath: string;
  errorMsg: string;
  phase?: string | null;
  /** ยังรอคิวอยู่ (แอป Export ทีละงาน) */
  queue?: ExportQueue | null;
  loudness?: ExportLoudnessResult | null;
  /** ผลตรวจวิดีโอที่ได้ (ตรวจต่อเบื้องหลังหลังไฟล์เสร็จ) */
  check?: VideoCheck | null;
}

export interface ExportLoudnessResult {
  targetI: number;
  inputI?: number | null;
  outputI?: number | null;
  outputTP?: number | null;
  skipped?: string;
}

export const INITIAL_EXPORT_JOB: ExportJobState = {
  jobId: null,
  status: 'idle',
  progress: 0,
  elapsedSec: 0,
  filename: '',
  codec: 'h264_videotoolbox',
  outputPath: '',
  errorMsg: '',
};

export interface ExportRequestSettings {
  width: number;
  height: number;
  fps: number;
  codec: string;
  bitrate: string;
  filename: string;
  outputDir: string;
  rangeStart: number;
  rangeEnd: number;
  loudnorm?: boolean;
  loudnormI?: number;
}

interface ExportModalProps {
  sequence: SequenceSettings;
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  inPoint: number | null;
  outPoint: number | null;
  projectPath: string | null;
  exportJob: ExportJobState;
  onStartExport: (settings: ExportRequestSettings) => Promise<void>;
  onCancelExport: () => Promise<void>;
  onRevealExport: () => Promise<void>;
  /** ปิดหน้าต่างแล้วเลื่อนหัวอ่านไปที่จุดนั้น */
  onSeek: (time: number) => void;
  onReloadFootage: () => Promise<void>;
  onClose: () => void;
}

const LOUDNESS_KEY = 'cutpro.exportLoudness.v1';
const LOUDNESS_TARGETS = [
  { v: -14, label: '-14 LUFS: TikTok / Shopee / YouTube / IG (แนะนำ)' },
  { v: -16, label: '-16 LUFS: เบาลงเล็กน้อย' },
  { v: -12, label: '-12 LUFS: ดังขึ้น' },
];
function loadLoudness(): { on: boolean; target: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(LOUDNESS_KEY) || '{}');
    return { on: raw.on !== false, target: typeof raw.target === 'number' ? raw.target : -14 };
  } catch {
    return { on: true, target: -14 };
  }
}

const PRESETS = [
  { id: '1080p_vt', label: '1080p Full HD — H.264 (Apple VideoToolbox เร็วมาก)', width: 1920, height: 1080, codec: 'h264_videotoolbox', bitrate: '18M' },
  { id: '4k_vt', label: '4K UHD (3840×2160) — H.264 (Apple VideoToolbox)', width: 3840, height: 2160, codec: 'h264_videotoolbox', bitrate: '45M' },
  { id: '4k_hevc', label: '4K UHD (3840×2160) — H.265 HEVC (ไฟล์เล็ก คมชัด)', width: 3840, height: 2160, codec: 'hevc_videotoolbox', bitrate: '30M' },
  { id: 'vertical_vt', label: '9:16 Vertical (1080×1920) — TikTok / Reels / Shorts', width: 1080, height: 1920, codec: 'h264_videotoolbox', bitrate: '16M' },
  { id: '1080p_x264', label: '1080p — Software H.264 (libx264 คุณภาพสูงสุด)', width: 1920, height: 1080, codec: 'libx264', bitrate: '18M' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  sequence,
  tracks,
  clips,
  assets,
  inPoint,
  outPoint,
  projectPath,
  exportJob,
  onStartExport,
  onCancelExport,
  onRevealExport,
  onSeek,
  onReloadFootage,
  onClose,
}) => {
  const initialPreset = sequence.height > sequence.width ? 'vertical_vt' : '1080p_vt';
  const [presetId, setPresetId] = useState(initialPreset);
  const [filename, setFilename] = useState(
    exportJob.filename || `${sequence.name.replace(/\s+/g, '_')}_Export`
  );
  const [outputDir, setOutputDir] = useState('');
  useEffect(() => {
    // โฟลเดอร์ล่าสุดของงานนี้ (ดู startFolder.export ใน server)
    fetch(`/api/export-folder?project=${encodeURIComponent(projectPath ?? '')}`)
      .then((r) => r.json())
      .then((d) => setOutputDir((typed) => typed || d.path || ''))
      .catch(() => {});
  }, [projectPath]);
  const [fps, setFps] = useState(sequence.fps || 30);
  const [useInOut, setUseInOut] = useState(inPoint !== null || outPoint !== null);
  const [localError, setLocalError] = useState('');
  const [loudOn, setLoudOn] = useState(() => loadLoudness().on);
  const [loudTarget, setLoudTarget] = useState(() => loadLoudness().target);
  useEffect(() => {
    try {
      localStorage.setItem(LOUDNESS_KEY, JSON.stringify({ on: loudOn, target: loudTarget }));
    } catch {
      /* ignore */
    }
  }, [loudOn, loudTarget]);

  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  const { status, progress, elapsedSec, outputPath, errorMsg } = exportJob;
  const displayError = localError || errorMsg;
  const worst = worstLevel(exportJob.check?.problems);
  // จบที่คลิปสุดท้ายจริง (ไทม์ไลน์บนจอยาวอย่างน้อย 10 วินาทีเสมอ คลิปที่สั้นกว่านั้นจึงเคยมีจอดำต่อท้าย)
  const end = clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
  const range: [number, number] = useInOut ? [inPoint ?? 0, outPoint ?? end] : [0, end];
  const [exported, setExported] = useState(false); // สั่ง Export จากหน้าต่างนี้ไปแล้ว ผลตรวจก่อน Export จึงไม่ต้องอยู่ต่อ

  const pickFolder = async () => {
    const res = await fetch('/api/pick-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: outputDir, projectPath }),
    });
    const data = await res.json();
    if (data.path) setOutputDir(data.path);
  };

  const handleStart = async () => {
    if (clips.length === 0) {
      setLocalError('ยังไม่มีคลิปบน Timeline');
      return;
    }
    setLocalError('');
    setExported(true);
    await onStartExport({
      width: preset.width,
      height: preset.height,
      fps,
      codec: preset.codec,
      bitrate: preset.bitrate,
      filename,
      outputDir,
      rangeStart: range[0],
      rangeEnd: range[1],
      loudnorm: loudOn,
      loudnormI: loudTarget,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Export Media (FFmpeg + Apple VideoToolbox)</span>
          <button
            className="btn-icon"
            onClick={onClose}
            title={
              status === 'running'
                ? 'ซ่อนหน้าต่าง (Export จะทำงานต่อและแสดงแถบความคืบหน้าด้านบน)'
                : 'ปิดหน้าต่าง'
            }
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <label className="fx-label">ชื่อไฟล์ (.mp4)</label>
            <input
              value={status === 'running' ? exportJob.filename : filename}
              onChange={(e) => setFilename(e.target.value)}
              disabled={status === 'running'}
              style={{ height: 28, padding: '0 8px' }}
            />

            <label className="fx-label">โฟลเดอร์ปลายทาง</label>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  value={outputDir}
                  onChange={(e) => setOutputDir(e.target.value)}
                  disabled={status === 'running'}
                  title={outputDir}
                  style={{ flex: 1, minWidth: 0, height: 28, padding: '0 8px', fontSize: 11 }}
                />
                <button className="btn" onClick={pickFolder} disabled={status === 'running'}>
                  <FolderOpen size={13} />
                  เลือก
                </button>
              </div>
              {/* path ยาวเกินช่อง ท้ายที่บอกว่าเป็นโฟลเดอร์ของงานไหนจึงถูกตัด */}
              <div style={{ marginTop: 5, fontSize: 11.5, color: '#bbb', overflowWrap: 'anywhere' }}>
                {outputDir.split('/').filter(Boolean).slice(-2).join(' / ')}
              </div>
            </div>

            <label className="fx-label">Preset</label>
            <select
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
              disabled={status === 'running'}
              style={{ height: 28, padding: '0 8px' }}
            >
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <label className="fx-label">Frame Rate (FPS)</label>
            <select
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              disabled={status === 'running'}
              style={{ height: 28, padding: '0 8px', width: 120 }}
            >
              <option value={24}>24 fps</option>
              <option value={30}>30 fps</option>
              <option value={60}>60 fps</option>
            </select>

            <label className="fx-label">ความดังเสียง</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, whiteSpace: 'nowrap' }}>
                <input
                  type="checkbox"
                  checked={loudOn}
                  onChange={(e) => setLoudOn(e.target.checked)}
                  disabled={status === 'running'}
                />
                ปรับความดังมาตรฐาน
              </label>
              <select
                value={loudTarget}
                onChange={(e) => setLoudTarget(Number(e.target.value))}
                disabled={status === 'running' || !loudOn}
                style={{ height: 28, padding: '0 8px', flex: 1, minWidth: 0 }}
                title="ทุกคลิปจะดังเท่ากัน ไม่ต้องปรับเองทีละคลิป (วัดทั้งไฟล์แล้วปรับหลังเรนเดอร์)"
              >
                {LOUDNESS_TARGETS.map((t) => (
                  <option key={t.v} value={t.v}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="fx-label">ช่วงเวลา (Source Range)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                <input
                  type="radio"
                  checked={!useInOut}
                  onChange={() => setUseInOut(false)}
                  disabled={status === 'running'}
                />
                Entire Sequence ({formatTimecode(end, fps)})
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                <input
                  type="radio"
                  checked={useInOut}
                  onChange={() => setUseInOut(true)}
                  disabled={status === 'running' || (inPoint === null && outPoint === null)}
                />
                In to Out
              </label>
            </div>
          </div>

          {/* Progress Area */}
          {status === 'running' && (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 11.5 }}>
                <span>
                  {exportJob.queue
                    ? `รอคิว: ${queueText(exportJob.queue)}`
                    : exportJob.phase === 'loudness'
                    ? `กำลังวัดและปรับความดังเสียง · ${elapsedSec}s`
                    : progress === 0
                    ? `กำลังเตรียมข้อความ & แปลงสี HDR (${elapsedSec}s)...`
                    : `กำลังเรนเดอร์ด้วย FFmpeg (${exportJob.codec || preset.codec}) · ${elapsedSec}s`}
                </span>
                {!exportJob.queue && <b>{progress}%</b>}
              </div>
              <div style={{ height: 8, background: '#141414', borderRadius: 4, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${progress}%`,
                    height: '100%',
                    background: 'var(--accent)',
                    transition: 'width 0.25s',
                  }}
                />
              </div>
              <div style={{ marginTop: 6, fontSize: 10.5, color: 'var(--text-muted)' }}>
                สามารถปิดหรือซ่อนหน้าต่างนี้ได้ แถบความคืบหน้าจะแสดงค้างไว้ด้านบนของโปรแกรมตลอดเวลา
              </div>
            </div>
          )}

          {status === 'done' && (
            <div
              style={{
                padding: 12,
                background: 'rgba(61, 184, 118, 0.12)',
                border: `1px solid ${worst === 'fix' ? 'var(--danger)' : 'var(--success)'}`,
                borderRadius: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={18} color="var(--success)" style={{ flexShrink: 0 }} />
                  <div>
                    <div style={{ fontWeight: 600 }}>{worst === 'fix' ? 'Export เสร็จแล้ว แต่มีเรื่องควรแก้' : 'Export เสร็จสมบูรณ์!'}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                      {outputPath}
                    </div>
                    {/* ตรวจเสร็จแล้ว ความดังที่วัดจากไฟล์จริงอยู่ในผลตรวจ */}
                    {exportJob.loudness && (exportJob.loudness.skipped || !exportJob.check?.facts) && (
                      <div style={{ fontSize: 10.5, color: '#9fd8b4', marginTop: 2 }}>
                        {loudnessSummary(exportJob.loudness)}
                      </div>
                    )}
                  </div>
                </div>
                <button className="btn btn-primary" onClick={onRevealExport} style={{ flexShrink: 0 }}>
                  <ExternalLink size={13} />
                  เปิดใน Finder
                </button>
              </div>
              <AfterExport check={exportJob.check} onSeek={onSeek} />
              {/* เก็บรุ่นเก่าได้เมื่อตรวจวิดีโอใหม่แล้วว่าใช้ได้ */}
              {outputPath && exportJob.check?.facts && worst !== 'fix' && <OldFiles file={outputPath} openFile={projectPath} />}
            </div>
          )}

          {(status === 'error' || Boolean(localError)) && (
            <div
              style={{
                padding: 10,
                background: 'rgba(224, 82, 82, 0.12)',
                border: '1px solid var(--danger)',
                borderRadius: 6,
                display: 'flex',
                gap: 8,
                fontSize: 11,
                color: '#ffb4b4',
              }}
            >
              <AlertCircle size={16} color="var(--danger)" style={{ flexShrink: 0 }} />
              <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{displayError}</div>
            </div>
          )}

          {status !== 'running' && !(exported && status === 'done') && clips.length > 0 && (
            <BeforeExport
              project={{ sequence, tracks, clips, assets }}
              projectPath={projectPath}
              range={range}
              width={preset.width}
              height={preset.height}
              onSeek={onSeek}
              onReloadFootage={onReloadFootage}
            />
          )}
        </div>

        <div className="modal-footer">
          {status === 'running' ? (
            <>
              <button className="btn" onClick={onCancelExport}>
                ยกเลิก Export
              </button>
              <button className="btn btn-primary" onClick={onClose}>
                <Minimize2 size={13} />
                ซ่อนหน้าต่าง (ทำต่อเบื้องหลัง)
              </button>
            </>
          ) : (
            <>
              <button className="btn" onClick={onClose}>
                ปิด
              </button>
              <button className="btn btn-primary" onClick={handleStart} disabled={!outputDir.trim()}>
                <Download size={14} />
                Export Video
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
