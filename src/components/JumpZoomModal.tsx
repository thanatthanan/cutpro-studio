import React, { useMemo, useState } from 'react';
import { X, ZoomIn } from 'lucide-react';
import { TimelineClip, Track } from '../types/editor';
import { JumpZoomFocus, JumpZoomOptions, applyJumpZoom, hasJumpZoom, loadJumpZoomOptions, saveJumpZoomOptions } from '../utils/jumpZoom';

interface JumpZoomModalProps {
  tracks: Track[];
  clips: TimelineClip[];
  seqHeight: number;
  selectedClipIds: string[];
  onApply: (clipIds: string[] | null, opts: JumpZoomOptions | null) => void;
  onClose: () => void;
}

export const JumpZoomModal: React.FC<JumpZoomModalProps> = ({ tracks, clips, seqHeight, selectedClipIds, onApply, onClose }) => {
  const saved = loadJumpZoomOptions();
  const [zoomPercent, setZoomPercent] = useState(saved.zoomPercent);
  const [focus, setFocus] = useState<JumpZoomFocus>(saved.focus);
  const selectedVideo = useMemo(
    () => selectedClipIds.filter((id) => clips.some((c) => c.id === id && c.type === 'video')),
    [selectedClipIds, clips]
  );
  const [scope, setScope] = useState<'all' | 'selected'>(selectedVideo.length > 1 ? 'selected' : 'all');
  const scopeIds = scope === 'selected' ? selectedVideo : null;

  const preview = useMemo(
    () => applyJumpZoom(clips, tracks, seqHeight, scopeIds ? new Set(scopeIds) : null, { zoomPercent, focus }),
    [clips, tracks, seqHeight, scopeIds, zoomPercent, focus]
  );
  const existing = useMemo(
    () => clips.filter((c) => hasJumpZoom(c) && (!scopeIds || scopeIds.includes(c.id))).length,
    [clips, scopeIds]
  );

  const opts: JumpZoomOptions = { zoomPercent, focus };
  const apply = () => {
    saveJumpZoomOptions(opts);
    onApply(scopeIds, opts);
    onClose();
  };
  const clear = () => {
    onApply(scopeIds, null);
    onClose();
  };

  const radio = (active: boolean): React.CSSProperties => ({
    flex: 1,
    fontSize: 12,
    padding: '6px 8px',
    borderColor: active ? 'var(--accent)' : undefined,
    color: active ? '#fff' : undefined,
    background: active ? 'rgba(79, 140, 255, 0.18)' : undefined,
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <ZoomIn size={15} />
            ซูมสลับที่รอยตัด
          </span>
          <button className="btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 11.5, color: '#aaa', lineHeight: 1.5 }}>
            คลิปวิดีโอที่ต่อกันพอดีจากไฟล์เดียวกัน (เช่นหลังตัดช่วงเงียบ หรือใช้มีดตัด) ชิ้นถัดไปจะซูมเข้า สลับกับขนาดเดิม
            ตรงรอยต่อจะดูเหมือนเปลี่ยนมุมกล้อง แทนที่จะกระตุก
          </div>

          <div>
            <div style={{ fontSize: 12, color: '#ddd', marginBottom: 5 }}>ซูมเข้า</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {[5, 8, 10, 15, 20].map((v) => (
                <button key={v} className="btn" style={radio(zoomPercent === v)} onClick={() => setZoomPercent(v)}>
                  +{v}%
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, color: '#ddd', marginBottom: 5 }}>ซูมเข้าหา</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn" style={radio(focus === 'upper')} onClick={() => setFocus('upper')}>
                ช่วงหน้า (1/3 บน)
              </button>
              <button className="btn" style={radio(focus === 'center')} onClick={() => setFocus('center')}>
                กลางภาพ
              </button>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, color: '#ddd', marginBottom: 5 }}>ใช้กับ</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn" style={radio(scope === 'all')} onClick={() => setScope('all')}>
                ทั้งไทม์ไลน์
              </button>
              <button
                className="btn"
                style={radio(scope === 'selected')}
                disabled={selectedVideo.length === 0}
                onClick={() => setScope('selected')}
              >
                คลิปที่เลือก ({selectedVideo.length})
              </button>
            </div>
          </div>

          <div style={{ fontSize: 12, color: preview.zoomed ? '#ddd' : '#ffb74d' }}>
            {preview.zoomed
              ? <>จะซูม <b>{preview.zoomed}</b> ชิ้น{existing ? ` (แทนที่ซูมเดิม ${existing} ชิ้น)` : ''}</>
              : 'ไม่พบรอยตัดที่ต่อกันจากไฟล์เดียวกัน: ตัดช่วงเงียบหรือใช้มีดตัดคลิปก่อน'}
          </div>
          <div style={{ fontSize: 10.5, color: '#777' }}>
            คลิปที่มี keyframe ขนาดหรือตำแหน่ง และแทร็กที่ล็อกจะถูกข้าม
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" onClick={clear} disabled={existing === 0}>
              ล้างซูมสลับ{existing ? ` (${existing})` : ''}
            </button>
            <button className="btn btn-primary" onClick={apply} disabled={preview.zoomed === 0}>
              <ZoomIn size={13} />
              ใส่ซูม
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
