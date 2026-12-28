import React, { useEffect, useRef, useState } from 'react';
import { Archive } from 'lucide-react';

interface OldFile {
  file: string;
  name: string;
  /** วิดีโอ, ปก, แคปชัน … */
  label: string;
  place: string;
  newest: string;
  /** เหตุผลที่แอปไม่ย้ายให้เอง · null = ย้ายได้เลย */
  why: string | null;
  /** ย้ายไม่ได้ แม้ผู้ใช้เลือก */
  locked: boolean;
}

const post = async (action: 'find' | 'move', body: unknown) => {
  const res = await fetch(`/api/old-files/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `แอปตอบกลับผิดปกติ (${res.status})`);
  return data;
};

/** รุ่นเก่าของคลิปที่ยังไม่ได้เก็บ ติ๊กเลือกแล้วย้ายเข้า _Old_Versions (server/oldFiles.mjs) · ไม่มีรุ่นเก่า = ไม่แสดงอะไร */
export const OldFiles: React.FC<{ file: string; openFile: string | null }> = ({ file, openFile }) => {
  const [items, setItems] = useState<OldFile[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const some = items.length > 0;
  useEffect(() => {
    if (some) box.current?.scrollIntoView({ block: 'nearest' }); // รายการขึ้นทีหลัง อาจอยู่ใต้ขอบหน้าต่าง
  }, [some]);

  useEffect(() => {
    let gone = false;
    setItems([]);
    setMessage(null);
    post('find', { file, openFile })
      .then((found: { items: OldFile[] }) => {
        if (gone) return;
        setItems(found.items);
        setPicked(found.items.filter((i) => !i.why).map((i) => i.file));
      })
      .catch(() => {}); // ดูไม่ได้ เช่น NAS หลุด ไม่เกี่ยวกับวิดีโอที่เพิ่งทำเสร็จ
    return () => {
      gone = true;
    };
  }, [file, openFile]);

  const move = async () => {
    setBusy(true);
    try {
      const out: { moved: OldFile[]; left: OldFile[] } = await post('move', { file, openFile, only: picked });
      const failed = out.left.filter((l) => picked.includes(l.file));
      setItems(out.left);
      setPicked([]);
      setMessage([out.moved.length && `ย้ายเข้า _Old_Versions แล้ว ${out.moved.length} ไฟล์`, failed.length && `ยังย้ายไม่ได้ ${failed.length} ไฟล์`].filter(Boolean).join(' · '));
    } catch (err) {
      setMessage(`ผิดพลาด: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  if (!items.length && !message) return null;
  return (
    <div ref={box} data-testid="old-files" style={{ marginTop: 8, padding: '8px 10px', background: '#1b1b1b', borderRadius: 4, fontSize: 11.5, color: '#ccc', lineHeight: 1.6 }}>
      {items.length > 0 && <div style={{ color: '#aaa' }}>รุ่นเก่าของคลิปนี้ที่ยังไม่ได้เก็บ</div>}
      {items.map((i) => (
        <label key={i.file} style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
          <input
            type="checkbox"
            checked={picked.includes(i.file)}
            disabled={busy || i.locked}
            onChange={(e) => setPicked((now) => (e.target.checked ? [...now, i.file] : now.filter((f) => f !== i.file)))}
          />
          <span style={{ minWidth: 0, wordBreak: 'break-all' }}>
            {i.name} <span style={{ color: '#888' }}>({i.label}{i.place === 'Export' ? 'ฝั่ง Export' : `ฝั่ง${i.place}`})</span>
            {i.why && <span style={{ color: '#e0b070' }}> {i.why}</span>}
          </span>
        </label>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: items.length ? 6 : 0 }}>
        {items.some((i) => !i.locked) && (
          <button className="btn" onClick={move} disabled={busy || !picked.length}>
            <Archive size={12} /> {busy ? 'กำลังย้าย' : `เก็บเข้า _Old_Versions (${picked.length})`}
          </button>
        )}
        <span role="status" style={{ color: message?.startsWith('ผิดพลาด') ? '#f0a0a0' : '#888' }}>{message ?? 'ย้ายอย่างเดียว ไม่ลบ'}</span>
      </div>
    </div>
  );
};
