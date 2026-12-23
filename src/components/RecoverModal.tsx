import React, { useState } from 'react';
import { History, X } from 'lucide-react';

/** งานที่บันทึกอัตโนมัติไว้แต่ยังไม่ได้เซฟลงไฟล์ */
export interface UnsavedWork {
  id: string;
  name: string;
  projectPath: string | null;
  savedAt: number;
  clipCount: number;
  duration: number;
  vertical: boolean;
}

interface RecoverModalProps {
  items: UnsavedWork[];
  onRecover: (item: UnsavedWork) => Promise<void>;
  onDelete: (item: UnsavedWork) => Promise<void>;
  onClose: () => void;
}

export const RecoverModal: React.FC<RecoverModalProps> = ({ items, onRecover, onDelete, onClose }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const run = async (item: UnsavedWork, action: (item: UnsavedWork) => Promise<void>) => {
    setBusyId(item.id);
    try {
      await action(item);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 560 }} role="dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <History size={15} />
            กู้คืนงานที่ยังไม่ได้เซฟ
          </span>
          <button className="btn-icon" onClick={onClose} title="ปิด">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 440, overflowY: 'auto' }}>
          {items.length === 0 && (
            <div style={{ fontSize: 12.5, color: '#aaa', padding: '14px 0', textAlign: 'center' }}>
              ไม่มีงานค้าง — ทุกงานเซฟลงไฟล์แล้ว หรือยังเปิดอยู่ในแท็บอื่น
            </div>
          )}
          {items.map((item) => (
            <div
              key={item.id}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', background: '#1b1b1b', border: '1px solid #2c2c2c', borderRadius: 6 }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  title={item.projectPath || item.name}
                  style={{ fontSize: 12.5, fontWeight: 600, color: '#ddd', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {item.projectPath ? item.projectPath.split('/').pop() : `${item.name} (ยังไม่เคยเซฟ)`}
                </div>
                <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
                  แก้ล่าสุด {new Date(item.savedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}
                  {` · ${item.vertical ? '9:16' : '16:9'} · ${item.clipCount} คลิป · ${Math.round(item.duration)} วินาที`}
                </div>
              </div>
              <button className="btn" style={{ color: '#ff8a80' }} disabled={busyId !== null} onClick={() => run(item, onDelete)}>
                ลบ
              </button>
              <button className="btn btn-primary" disabled={busyId !== null} onClick={() => run(item, onRecover)}>
                เปิดงานนี้
              </button>
            </div>
          ))}
          <div style={{ fontSize: 11, color: '#888', lineHeight: 1.6 }}>
            เปิดงานนี้แล้วไฟล์โปรเจกต์บนดิสก์ยังไม่เปลี่ยน จนกว่าจะกด ⌘S · งานที่เปิดอยู่ตอนนี้จะถูกเก็บไว้ในรายการนี้แทนถ้ายังไม่ได้เซฟ
          </div>
        </div>
      </div>
    </div>
  );
};
