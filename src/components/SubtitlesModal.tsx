import React, { useRef, useState } from 'react';
import { X, Upload, Download, Sparkles, Subtitles } from 'lucide-react';
import { DEFAULT_EFFECTS, DEFAULT_TEXT_STYLE, MediaAsset, SequenceSettings, TextStyle, TimelineClip, Track } from '../types/editor';
import { cuesToSrt, exportClipsToSrt, parseSrt, SrtCue } from '../utils/srt';
import { buildCues } from '../utils/subtitles';
import { markFillers, spokenItems } from '../utils/transcript';
import { fetchTranscript } from '../utils/useTranscripts';

interface SubtitlesModalProps {
  sequence: SequenceSettings;
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  onAddSubtitles: (cues: SrtCue[], trackId: string, style: TextStyle, posY: number) => void;
  onClose: () => void;
  forClip?: TimelineClip; // ถอดเสียงเฉพาะคลิปนี้ แล้ววางซับตรงตำแหน่งคลิปบนไทม์ไลน์
}

/** ทั้งไฟล์ วางไว้ที่ต้นไทม์ไลน์ */
const wholeFile = ({ id, name, duration }: MediaAsset): TimelineClip => ({
  id: 'file',
  assetId: id,
  type: 'audio',
  name,
  trackId: 'file',
  startTime: 0,
  duration,
  sourceStart: 0,
  sourceDuration: duration,
  enabled: true,
  effects: DEFAULT_EFFECTS,
});

export const SubtitlesModal: React.FC<SubtitlesModalProps> = ({
  sequence,
  tracks,
  clips,
  assets,
  onAddSubtitles,
  onClose,
  forClip,
}) => {
  const videoTracks = tracks.filter((t) => t.type === 'video');
  const defaultTrackId = videoTracks[0]?.id || 'v3';
  const isVertical = sequence.height > sequence.width;

  const [srtText, setSrtText] = useState('');
  const [targetTrackId, setTargetTrackId] = useState(defaultTrackId);
  const [fontSize, setFontSize] = useState(isVertical ? 56 : 48);
  const [posY, setPosY] = useState(isVertical ? -120 : 380);
  const [selectedAssetId, setSelectedAssetId] = useState(() => {
    if (forClip?.assetId && assets[forClip.assetId]) return forClip.assetId;
    const first = Object.values(assets).find((a) => a.hasAudio || a.mediaType === 'video' || a.mediaType === 'audio');
    return first?.id || '';
  });
  const [autoRunning, setAutoRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const audioCapableAssets = Object.values(assets).filter(
    (a) => a.mediaType === 'video' || a.mediaType === 'audio'
  );

  const parsedPreview = parseSrt(srtText);
  const style: TextStyle = { ...DEFAULT_TEXT_STYLE, fontSize };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSrtText(String(reader.result || ''));
      setStatusMsg(`โหลดไฟล์ "${f.name}" เรียบร้อย`);
    };
    reader.readAsText(f, 'utf-8');
    e.target.value = '';
  };

  const handleApplyToTimeline = () => {
    if (parsedPreview.length === 0) {
      setStatusMsg('ไม่พบบรรทัดซับไตเติลที่ถูกต้อง (รูปแบบ .srt)');
      return;
    }
    onAddSubtitles(parsedPreview, targetTrackId, style, posY);
    onClose();
  };

  const handleExportSrt = () => {
    const content = exportClipsToSrt(clips);
    if (!content.trim()) {
      setStatusMsg('ยังไม่มีคลิปข้อความบน Timeline ให้ส่งออกเป็น .srt');
      return;
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sequence.name.replace(/\s+/g, '_')}.srt`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('ดาวน์โหลดไฟล์ .srt เรียบร้อยแล้ว');
  };

  const handleAutoTranscribe = async () => {
    const asset = assets[selectedAssetId];
    if (!asset) {
      setStatusMsg('กรุณาเลือกไฟล์วิดีโอหรือเสียงก่อน');
      return;
    }
    setAutoRunning(true);
    setStatusMsg('กำลังถอดเสียงภาษาไทย...');
    try {
      const transcript = await fetchTranscript(asset.path);
      const clip = forClip?.assetId === asset.id ? forClip : wholeFile(asset);
      const said = markFillers(spokenItems([clip], { [asset.id]: transcript }));
      const cues = buildCues(said, sequence, { textStyle: style, effects: { posY } });
      if (cues.length) setSrtText(cuesToSrt(cues));
      setStatusMsg(cues.length ? 'ถอดเสียงสร้างซับไตเติลสำเร็จ! ตรวจสอบข้อความแล้วกดเพิ่มลง Timeline ได้เลย' : `ไม่พบคำพูดใน${clip === forClip ? 'ช่วงที่ตัดไว้ของ' : ''} ${asset.name}`);
    } catch (err) {
      const { name, message } = err as Error; // ชนิดอื่น (TypeError, SyntaxError) คือเซิร์ฟเวอร์ไม่ตอบ
      setStatusMsg(name === 'Error' ? message : 'เชื่อมต่อเซิร์ฟเวอร์ CutPro ไม่ได้');
    } finally {
      setAutoRunning(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Subtitles size={15} />
            ซับไตเติลภาษาไทย (Import / Export .srt & Auto-Subtitle)
          </span>
          <button className="btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Auto-Subtitle bar */}
          <div
            style={{
              padding: 10,
              background: '#191f28',
              border: '1px solid #2a3a52',
              borderRadius: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 11.5, fontWeight: 600, color: '#9cc8ff' }}>
              ถอดเสียงภาษาไทยอัตโนมัติ (ทำในเครื่อง)
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                value={selectedAssetId}
                onChange={(e) => setSelectedAssetId(e.target.value)}
                style={{ flex: 1, height: 28, padding: '0 8px', fontSize: 11.5 }}
              >
                {audioCapableAssets.length === 0 && <option value="">-- ยังไม่มีไฟล์วิดีโอ/เสียงในโปรเจกต์ --</option>}
                {audioCapableAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button
                className="btn btn-primary"
                onClick={handleAutoTranscribe}
                disabled={autoRunning || !selectedAssetId}
              >
                <Sparkles size={13} />
                {autoRunning ? 'กำลังถอดเสียง...' : 'สร้างซับอัตโนมัติ'}
              </button>
            </div>
          </div>

          {/* Import / Export SRT controls */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn" onClick={() => fileRef.current?.click()}>
                <Upload size={13} />
                เลือกไฟล์ .srt
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".srt,.txt"
                style={{ display: 'none' }}
                onChange={handleFileImport}
              />
              <button className="btn" onClick={handleExportSrt}>
                <Download size={13} />
                ส่งออก .srt จาก Timeline
              </button>
            </div>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              พบซับไตเติลที่พร้อมเพิ่ม: <b style={{ color: '#fff' }}>{parsedPreview.length}</b> บรรทัด
            </span>
          </div>

          <textarea
            rows={8}
            value={srtText}
            onChange={(e) => setSrtText(e.target.value)}
            placeholder={`วางเนื้อหาไฟล์ .srt ที่นี่ เช่น:\n1\n00:00:01,000 --> 00:00:04,000\nสวัสดีครับ วันนี้มารีวิวทริปแคมป์ปิ้ง\n\n2\n00:00:04,500 --> 00:00:08,000\nเตรียมรถและอุปกรณ์กันเลยครับ`}
            style={{ width: '100%', padding: 8, fontSize: 11.5, fontFamily: 'SF Mono, ui-monospace, monospace' }}
          />

          {/* Placement settings */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-muted)' }}>
              แทร็กปลายทาง
              <select
                value={targetTrackId}
                onChange={(e) => setTargetTrackId(e.target.value)}
                style={{ height: 26, padding: '0 6px' }}
              >
                {videoTracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-muted)' }}>
              ขนาดฟอนต์ (px)
              <input
                type="number"
                value={fontSize}
                min={20}
                max={140}
                onChange={(e) => setFontSize(Number(e.target.value) || 48)}
                style={{ height: 26, padding: '0 8px' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-muted)' }}>
              ตำแหน่งแนวตั้ง (Pos Y)
              <input
                type="number"
                value={posY}
                min={-800}
                max={800}
                onChange={(e) => setPosY(Number(e.target.value) || 0)}
                style={{ height: 26, padding: '0 8px' }}
              />
            </label>
          </div>

          {statusMsg && (
            <div
              style={{
                padding: '7px 10px',
                borderRadius: 5,
                background: '#1a2330',
                border: '1px solid #334e6f',
                fontSize: 11.5,
                color: '#dbeafe',
                lineHeight: 1.45,
              }}
            >
              {statusMsg}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            ปิด
          </button>
          <button
            className="btn btn-primary"
            onClick={handleApplyToTimeline}
            disabled={parsedPreview.length === 0}
          >
            เพิ่มซับไตเติลลง Timeline ({parsedPreview.length})
          </button>
        </div>
      </div>
    </div>
  );
};
