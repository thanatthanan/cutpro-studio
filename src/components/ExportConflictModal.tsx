import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { ExportRequestSettings } from './ExportModal';
import { formatFileSize } from '../utils/timecode';

export interface ExportConflict {
  /** ค่าที่ผู้ใช้กด Export มา ใช้เริ่มต่อหลังตอบแล้ว */
  settings: ExportRequestSettings;
  name: string;
  size: number;
  modifiedAt: number;
  /** ชื่อว่างถัดไปในโฟลเดอร์เดียวกัน ไม่มี .mp4 ต่อท้าย */
  freeName: string;
}

interface ExportConflictModalProps {
  conflict: ExportConflict;
  onReplace: () => void;
  onKeepBoth: () => void;
  onClose: () => void;
}

// คลิกนอกหน้าต่างไม่ปิด: ดับเบิลคลิกปุ่ม Export คลิกที่สองจะโดนพื้นหลัง แล้วคำเตือนหายไปก่อนได้อ่าน
export const ExportConflictModal: React.FC<ExportConflictModalProps> = ({ conflict, onReplace, onKeepBoth, onClose }) => (
  <div className="modal-backdrop">
    <div className="modal-card" style={{ width: 460 }} role="alertdialog">
      <div className="modal-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <AlertTriangle size={15} color="#ffb74d" />
          ยังไม่ได้ Export: มีไฟล์ชื่อนี้อยู่แล้ว
        </span>
        <button className="btn-icon" onClick={onClose} title="ปิด (ยังไม่ Export)">
          <X size={16} />
        </button>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 12.5, color: '#ddd', lineHeight: 1.6, overflowWrap: 'anywhere' }}>
          <b>{conflict.name}</b>
          <br />
          ขนาด {formatFileSize(conflict.size)} · แก้ล่าสุด{' '}
          {new Date(conflict.modifiedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}
        </div>
        <div style={{ fontSize: 12.5, color: '#ddd', lineHeight: 1.6, overflowWrap: 'anywhere' }}>
          ถ้าเก็บทั้งสองไฟล์ วิดีโอใหม่จะใช้ชื่อ
          <br />
          <b>{conflict.freeName}.mp4</b>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <button className="btn" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn" style={{ color: '#ff8a80' }} onClick={onReplace}>
            ทับไฟล์เดิม
          </button>
          <button className="btn btn-primary" onClick={onKeepBoth} autoFocus>
            เก็บทั้งสองไฟล์
          </button>
        </div>
      </div>
    </div>
  </div>
);
