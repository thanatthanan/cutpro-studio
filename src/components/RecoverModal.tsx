import React, { useState } from 'react';
import { AlertTriangle, History, X } from 'lucide-react';
import { projectName, whenText } from '../utils/projectName';
import { CopiesList, ProjectCopy } from './CopiesList';
import { WorkRow } from './WorkRow';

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

export interface RecoverView {
  tab: 'unsaved' | 'copies';
  /** ไฟล์ที่เปิดไม่ได้ กับเหตุผล — ให้เลือกสำเนาแทน */
  failed?: { filePath: string; why: string };
}

interface RecoverModalProps {
  view: RecoverView;
  items: UnsavedWork[];
  projectPath: string | null;
  openVersion: string | null;
  onChangeView: (view: RecoverView) => void;
  onRecover: (item: UnsavedWork) => Promise<void>;
  onDelete: (item: UnsavedWork) => Promise<void>;
  onOpenCopy: (copy: ProjectCopy) => Promise<void>;
  onClose: () => void;
}

export const RecoverModal: React.FC<RecoverModalProps> = ({ view, items, projectPath, openVersion, onChangeView, onRecover, onDelete, onOpenCopy, onClose }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const run = async (item: UnsavedWork, action: (item: UnsavedWork) => Promise<void>) => {
    setBusyId(item.id);
    try {
      await action(item);
    } finally {
      setBusyId(null);
    }
  };
  const { tab, failed } = view;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 600 }} role="dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <History size={15} />
            กู้คืนงาน
          </span>
          <button className="btn-icon" onClick={onClose} title="ปิด">
            <X size={16} />
          </button>
        </div>
        <div className="recover-tabs">
          <button className={tab === 'unsaved' ? 'on' : ''} onClick={() => onChangeView({ ...view, tab: 'unsaved' })}>
            ยังไม่ได้เซฟ ({items.length})
          </button>
          <button className={tab === 'copies' ? 'on' : ''} onClick={() => onChangeView({ ...view, tab: 'copies' })}>
            สำเนาของงานที่เซฟแล้ว
          </button>
        </div>
        <div className="modal-body" style={{ gap: 8, height: 440 }}>
          {tab === 'copies' ? (
            <>
              {failed && (
                <div className="recover-failed">
                  <AlertTriangle size={14} color="#ffb74d" />
                  <span>
                    เปิด <b title={failed.filePath}>{projectName(failed.filePath)}</b> ไม่ได้: {failed.why} · เลือกเปิดสำเนาในเครื่องแทนได้จากรายการนี้
                  </span>
                </div>
              )}
              <CopiesList filePath={failed?.filePath ?? projectPath} openVersion={openVersion} onOpen={onOpenCopy} />
            </>
          ) : items.length === 0 ? (
            <div className="recover-empty">ไม่มีงานค้าง ทุกงานเซฟลงไฟล์แล้ว หรือยังเปิดอยู่ในแท็บอื่น</div>
          ) : (
            items.map((item) => (
              <WorkRow
                key={item.id}
                name={item.projectPath ? projectName(item.projectPath) : `${item.name} (ยังไม่เคยเซฟ)`}
                title={item.projectPath || item.name}
                detail={`แก้ล่าสุด ${whenText(item.savedAt)}`}
                work={item}
              >
                <button className="btn" style={{ color: '#ff8a80' }} disabled={busyId !== null} onClick={() => run(item, onDelete)}>
                  ลบ
                </button>
                <button className="btn btn-primary" disabled={busyId !== null} onClick={() => run(item, onRecover)}>
                  เปิดงานนี้
                </button>
              </WorkRow>
            ))
          )}
        </div>
        <div className="recover-hint">
          {tab === 'copies' && 'แอปเก็บสำเนาไว้ใน Mac ทุกครั้งที่เปิดหรือเซฟ: 20 ครั้งล่าสุดของแต่ละคลิป และครั้งสุดท้ายของทุกเวอร์ชัน · '}
          เปิดแล้วไฟล์ในโฟลเดอร์ยังไม่เปลี่ยน จนกว่าจะเซฟ · งานที่เปิดอยู่ตอนนี้ ถ้ายังไม่ได้เซฟ จะไปอยู่ใน "ยังไม่ได้เซฟ"
        </div>
      </div>
    </div>
  );
};
