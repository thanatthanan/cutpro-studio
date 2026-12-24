import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { projectName, versionLabel, whenText } from '../utils/projectName';

export interface SaveConflict {
  /**
   * changed = ไฟล์ไม่ใช่ฉบับที่แท็บนี้เปิดไว้ · missing = ไม่อยู่ที่เดิมแล้ว · unreadable = อ่านไม่ได้ · old = เป็นรุ่นเก่าใน _Old_Versions
   * newer = กดบันทึกเป็นเวอร์ชันใหม่ แต่ในโฟลเดอร์มีรุ่นที่ใหม่กว่างานที่เปิดอยู่
   */
  kind: 'changed' | 'missing' | 'unreadable' | 'old' | 'newer';
  filePath: string;
  /** ฉบับบนดิสก์ตอนตรวจพบ — ใช้ยืนยันว่าทับฉบับที่เตือนไปจริง */
  diskVersion: string | null;
  modifiedAt?: number;
  /** missing: ไฟล์อยู่ใน _Old_Versions แล้ว */
  movedToOld?: boolean;
  /** ชื่อที่จะได้ถ้าบันทึกเป็นเวอร์ชันใหม่ */
  nextName: string;
  /** รุ่นที่ใหม่กว่างานที่เปิดอยู่ */
  newer: { name: string; modifiedAt: number } | null;
}

interface SaveConflictModalProps {
  conflict: SaveConflict;
  onOverwrite: () => void;
  onNewVersion: () => void;
  onClose: () => void;
}

export const SaveConflictModal: React.FC<SaveConflictModalProps> = ({ conflict, onOverwrite, onNewVersion, onClose }) => {
  const { kind, newer, nextName } = conflict;
  const file = <b title={conflict.filePath}>{projectName(conflict.filePath)}</b>;
  const next = versionLabel(nextName);
  const { title, text, overwrite } = {
    changed: {
      title: 'ยังไม่ได้เซฟ: ไฟล์นี้ไม่ตรงกับที่แท็บนี้เปิดไว้',
      text: (
        <>
          {file} ในโฟลเดอร์ แก้ล่าสุด {whenText(conflict.modifiedAt ?? 0)} ไม่ใช่ฉบับที่แท็บนี้เปิดไว้ อาจถูกแก้จากอีกแท็บหรือ Claude หรือแท็บนี้เปิดจากสำเนา
          <br />
          ถ้าเซฟทับ ฉบับในโฟลเดอร์จะถูกแทนที่ ถ้าบันทึกเป็นเวอร์ชันใหม่ จะอยู่ครบทั้งสองฉบับ
        </>
      ),
      overwrite: 'เซฟทับ',
    },
    missing: {
      title: 'ยังไม่ได้เซฟ: ไฟล์นี้ไม่อยู่ที่เดิมแล้ว',
      text: (
        <>
          {file} {conflict.movedToOld ? 'ถูกเก็บเข้า _Old_Versions แล้ว' : 'ถูกย้าย เปลี่ยนชื่อ หรือลบไปแล้ว'}
        </>
      ),
      overwrite: 'เซฟกลับชื่อเดิม',
    },
    unreadable: {
      title: 'ยังไม่ได้เซฟ: อ่านไฟล์เดิมไม่ได้',
      text: <>เปิด {file} ในโฟลเดอร์ไม่ได้ จึงไม่รู้ว่าถูกแก้จากที่อื่นหรือไม่</>,
      overwrite: 'เซฟทับ',
    },
    old: {
      title: 'ยังไม่ได้เซฟ: งานนี้เป็นรุ่นเก่า',
      text: <>{file} อยู่ใน _Old_Versions ถ้าเซฟทับ จะเป็นการแก้รุ่นเก่าที่เก็บไว้</>,
      overwrite: 'เซฟทับรุ่นเก่า',
    },
    newer: {
      title: 'มีรุ่นที่ใหม่กว่าอยู่แล้ว',
      text: <>งานที่เปิดอยู่คือ {file}</>,
      overwrite: null,
    },
  }[kind];

  return (
    // คลิกนอกหน้าต่างไม่ปิด: กดปุ่มเซฟเร็วสองครั้ง คลิกที่สองจะโดนพื้นหลัง แล้วคำเตือนหายไปก่อนได้อ่าน
    <div className="modal-backdrop">
      <div className="modal-card" style={{ width: 480 }} role="alertdialog">
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <AlertTriangle size={15} color="#ffb74d" />
            {title}
          </span>
          <button className="btn-icon" onClick={onClose} title="ปิด (ยังไม่เซฟ)">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body" style={{ fontSize: 12.5, color: '#ddd', lineHeight: 1.6, overflowWrap: 'anywhere' }}>
          <div>{text}</div>
          {newer && (
            <div>
              ในโฟลเดอร์มี <b>{newer.name}</b> แก้ล่าสุด {whenText(newer.modifiedAt)}
              <br />
              ถ้าบันทึกเป็นเวอร์ชันใหม่ งานที่เปิดอยู่จะเป็นรุ่นล่าสุดแทน และไฟล์นั้นจะกลายเป็นรุ่นเก่า
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" onClick={onClose}>
              ยกเลิก
            </button>
            {overwrite && (
              <button className="btn" style={{ color: '#ff8a80' }} onClick={onOverwrite}>
                {overwrite}
              </button>
            )}
            <button className="btn btn-primary" onClick={onNewVersion} title={nextName} autoFocus>
              บันทึกเป็น{next}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
