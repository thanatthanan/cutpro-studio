import React, { useEffect, useState } from 'react';
import { whenText } from '../utils/projectName';
import { request } from '../utils/useTranscripts';
import { WorkRow } from './WorkRow';

interface ClipCopies {
  id: string;
  name: string;
  folder: string;
  /** ใช้ขอรายการสำเนาของคลิปนี้ */
  filePath: string;
  count: number;
}

export interface ProjectCopy {
  id: string;
  name: string;
  savedAt: number;
  clipCount: number;
  duration: number;
  vertical: boolean;
  /** เนื้อไฟล์ฉบับไหน เทียบกับที่แท็บนี้เปิดอยู่ได้ */
  version: string;
}

interface CopiesListProps {
  /** แสดงคลิปของไฟล์นี้ก่อน */
  filePath: string | null;
  openVersion: string | null;
  onOpen: (copy: ProjectCopy) => Promise<void>;
}

/** สำเนาในเครื่องของแต่ละคลิป แอปเก็บทุกครั้งที่เปิดหรือเซฟ */
export const CopiesList: React.FC<CopiesListProps> = ({ filePath, openVersion, onOpen }) => {
  const [clips, setClips] = useState<ClipCopies[] | null>(null);
  const [shown, setShown] = useState<{ id: string; items: ProjectCopy[] } | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const show = async (path: string) => {
    setError('');
    try {
      setShown(await request(`/api/project/copies?path=${encodeURIComponent(path)}`));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  useEffect(() => {
    void (async () => {
      try {
        const all: { clips: ClipCopies[] } = await request('/api/project/copies');
        const own: { id: string; items: ProjectCopy[] } | null = filePath && (await request(`/api/project/copies?path=${encodeURIComponent(filePath)}`));
        setClips(all.clips);
        if (own?.items.length) setShown(own);
        else if (all.clips.length) await show(all.clips[0].filePath);
      } catch (err) {
        setError((err as Error).message);
      }
    })();
  }, [filePath]);

  if (error) return <div className="recover-empty">อ่านรายการสำเนาไม่ได้: {error}</div>;
  if (!clips) return <div className="recover-empty">กำลังอ่านรายการ…</div>;
  if (!clips.length) return <div className="recover-empty">ยังไม่มีสำเนา แอปจะเก็บให้ทุกครั้งที่เปิดหรือเซฟงาน</div>;
  return (
    <>
      <select value={shown?.id ?? ''} onChange={(e) => void show(clips.find((c) => c.id === e.target.value)!.filePath)} style={{ height: 28, fontSize: 12.5, flexShrink: 0 }}>
        {clips.map((c) => (
          <option key={c.id} value={c.id} title={c.folder}>
            {c.name} · {c.count} สำเนา
          </option>
        ))}
      </select>
      {shown?.items.map((copy) => (
        <WorkRow
          key={copy.id}
          name={copy.name}
          note={copy.version === openVersion ? 'แท็บนี้เปิดฉบับนี้อยู่' : ''}
          detail={`เซฟเมื่อ ${whenText(copy.savedAt)}`}
          work={copy}
        >
          <button
            className="btn btn-primary"
            disabled={busyId !== null}
            onClick={async () => {
              setBusyId(copy.id);
              await onOpen(copy);
              setBusyId(null);
            }}
          >
            เปิดสำเนานี้
          </button>
        </WorkRow>
      ))}
    </>
  );
};
