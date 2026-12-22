import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface SaveConflict {
  filePath: string;
  /** เวอร์ชันบนดิสก์ตอนตรวจพบ — ใช้ยืนยันว่าทับเวอร์ชันที่เตือนไปจริง */
  diskVersion: string;
  modifiedAt: number;
}

interface SaveConflictModalProps {
  conflict: SaveConflict;
  onOverwrite: () => void;
  onSaveAs: () => void;
  onClose: () => void;
}

export const SaveConflictModal: React.FC<SaveConflictModalProps> = ({ conflict, onOverwrite, onSaveAs, onClose }) => (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal-card" style={{ width: 460 }} role="alertdialog" onClick={(e) => e.stopPropagation()}>
      <div className="modal-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <AlertTriangle size={15} color="#ffb74d" />
          ยังไม่ได้เซฟ: ไฟล์นี้ไม่ตรงกับที่แท็บนี้เปิดไว้
        </span>
        <button className="btn-icon" onClick={onClose} title="ปิด (ยังไม่เซฟ)">
          <X size={16} />
        </button>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 12.5, color: '#ddd', lineHeight: 1.6 }}>
          <b title={conflict.filePath}>{conflict.filePath.split('/').pop()}</b> ถูกแก้จากที่อื่น เช่นอีกแท็บหรือ Claude
          (แก้ล่าสุด {new Date(conflict.modifiedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'medium' })})
          <br />
          ถ้าเซฟทับ การแก้ไขจากที่อื่นในไฟล์นี้จะหายไป
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <button className="btn" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn" style={{ color: '#ff8a80' }} onClick={onOverwrite}>
            เซฟทับ
          </button>
          <button className="btn btn-primary" onClick={onSaveAs} autoFocus>
            Save As เป็นไฟล์ใหม่
          </button>
        </div>
      </div>
    </div>
  </div>
);
