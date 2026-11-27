import React, { useEffect, useState } from 'react';
import { X, FolderOpen, Download, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import { MediaAsset, SequenceSettings, TimelineClip, Track } from '../types/editor';
import { formatTimecode } from '../utils/timecode';

interface ExportModalProps {
  sequence: SequenceSettings;
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  inPoint: number | null;
  outPoint: number | null;
  timelineDuration: number;
  defaultExportDir: string;
  onClose: () => void;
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
  timelineDuration,
  defaultExportDir,
  onClose,
}) => {
  const initialPreset = sequence.height > sequence.width ? 'vertical_vt' : '1080p_vt';
  const [presetId, setPresetId] = useState(initialPreset);
  const [filename, setFilename] = useState(`${sequence.name.replace(/\s+/g, '_')}_Export`);
  const [outputDir, setOutputDir] = useState(defaultExportDir);
  const [fps, setFps] = useState(sequence.fps || 30);
  const [useInOut, setUseInOut] = useState(inPoint !== null || outPoint !== null);

  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'error' | 'cancelled'>('idle');
  const [progress, setProgress] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [outputPath, setOutputPath] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];

  useEffect(() => {
    if (!jobId || status !== 'running') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/export/${jobId}`);
        const data = await res.json();
        setProgress(data.progress || 0);
        setElapsedSec(data.elapsedSec || 0);
        if (data.status === 'done') {
          setStatus('done');
          setOutputPath(data.outputPath);
          window.clearInterval(timer);
        } else if (data.status === 'error') {
          setStatus('error');
          setErrorMsg(data.error || 'เกิดข้อผิดพลาดระหว่าง Export');
          window.clearInterval(timer);
        }
      } catch {}
    }, 500);
    return () => window.clearInterval(timer);
  }, [jobId, status]);

  const pickFolder = async () => {
    const res = await fetch('/api/pick-folder', { method: 'POST' });
    const data = await res.json();
    if (data.path) setOutputDir(data.path);
  };

  const startExport = async () => {
    if (clips.length === 0) {
      setErrorMsg('ยังไม่มีคลิปบน Timeline');
      setStatus('error');
      return;
    }
    setStatus('running');
    setProgress(0);
    setErrorMsg('');

    const rangeStart = useInOut ? inPoint ?? 0 : 0;
    const rangeEnd = useInOut ? outPoint ?? timelineDuration : timelineDuration;

    try {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tracks,
          clips,
          assets,
          settings: {
            width: preset.width,
            height: preset.height,
            fps,
            codec: preset.codec,
            bitrate: preset.bitrate,
            filename,
            outputDir,
            rangeStart,
            rangeEnd,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Export failed');
      setJobId(data.jobId);
      setOutputPath(data.outputPath);
    } catch (err: unknown) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const cancelExport = async () => {
    if (jobId) {
      await fetch(`/api/export/${jobId}/cancel`, { method: 'POST' });
    }
    setStatus('cancelled');
  };

  const revealInFinder = async () => {
    if (!outputPath) return;
    await fetch('/api/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: outputPath }),
    });
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div className="modal-header">
          <span>Export Media (FFmpeg + Apple VideoToolbox)</span>
          <button className="btn-icon" onClick={onClose} disabled={status === 'running'}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <label className="fx-label">ชื่อไฟล์ (.mp4)</label>
            <input
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              disabled={status === 'running'}
              style={{ height: 28, padding: '0 8px' }}
            />

            <label className="fx-label">โฟลเดอร์ปลายทาง</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                value={outputDir}
                onChange={(e) => setOutputDir(e.target.value)}
                disabled={status === 'running'}
                style={{ flex: 1, height: 28, padding: '0 8px', fontSize: 11 }}
              />
              <button className="btn" onClick={pickFolder} disabled={status === 'running'}>
                <FolderOpen size={13} />
                เลือก
              </button>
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

            <label className="fx-label">ช่วงเวลา (Source Range)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                <input
                  type="radio"
                  checked={!useInOut}
                  onChange={() => setUseInOut(false)}
                  disabled={status === 'running'}
                />
                Entire Sequence ({formatTimecode(timelineDuration, fps)})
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
                  {progress === 0
                    ? `กำลังเตรียมข้อความ & แปลงสี HDR (${elapsedSec}s)...`
                    : `กำลังเรนเดอร์ด้วย FFmpeg (${preset.codec}) · ${elapsedSec}s`}
                </span>
                <b>{progress}%</b>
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
            </div>
          )}

          {status === 'done' && (
            <div
              style={{
                padding: 12,
                background: 'rgba(61, 184, 118, 0.12)',
                border: '1px solid var(--success)',
                borderRadius: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={18} color="var(--success)" />
                <div>
                  <div style={{ fontWeight: 600 }}>Export เสร็จสมบูรณ์!</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                    {outputPath}
                  </div>
                </div>
              </div>
              <button className="btn btn-primary" onClick={revealInFinder}>
                <ExternalLink size={13} />
                เปิดใน Finder
              </button>
            </div>
          )}

          {status === 'error' && (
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
              <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{errorMsg}</div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {status === 'running' ? (
            <button className="btn" onClick={cancelExport}>
              ยกเลิก Export
            </button>
          ) : (
            <>
              <button className="btn" onClick={onClose}>
                ปิด
              </button>
              <button className="btn btn-primary" onClick={startExport}>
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
