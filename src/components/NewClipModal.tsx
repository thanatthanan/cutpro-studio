import React, { useEffect, useMemo, useState } from 'react';
import { FilePlus, X } from 'lucide-react';
import type { ProjectData } from '../types/editor';

type Kind = 'short' | 'long' | 'review' | 'animation';

interface Options {
  /** ไม่ได้เชื่อมต่อ NAS */
  offline?: boolean;
  trips: string[];
  /** ทริปที่มีฟุตเทจแล้วแต่ยังไม่มีโฟลเดอร์งาน */
  footage: string[];
  categories: string[];
  groups: string[];
}
interface Plan {
  name: string;
  file: string;
  exportFolder: string;
  newFolders: string[];
  notes: string[];
  width: number;
  height: number;
}
export interface NewClip extends Plan {
  data: ProjectData;
  savedVersion: string;
}

interface NewClipModalProps {
  /** ไทม์ไลน์ที่เปิดอยู่มีคลิปแล้ว */
  hasClips: boolean;
  /** ไทม์ไลน์ที่เปิดอยู่ยังไม่มีไฟล์ จึงตั้งให้เป็นคลิปใหม่ได้ */
  getOpen: (() => { data: ProjectData; autosaveId: string }) | null;
  onMade: (clip: NewClip, kept: boolean) => void;
  onBlank: () => void;
  onClose: () => void;
}

const KINDS: [Kind, string][] = [['short', 'คลิปสั้นของทริป'], ['long', 'คลิปยาวของทริป'], ['review', 'รีวิวสินค้า'], ['animation', 'แอนิเมชัน']];
const inputStyle: React.CSSProperties = { width: '100%', height: 28, padding: '0 8px', fontSize: 12 };
const labelStyle: React.CSSProperties = { fontSize: 11, color: '#aaa', display: 'flex', flexDirection: 'column', gap: 4 };
/** หมวดบน NAS "04_Trips" → "Trips" */
const plain = (name: string) => name.replace(/^\d+_/, '').replace(/_/g, ' ');
const fromLibrary = (file: string) => file.replace(/^\/Volumes\/[^/]+\//, '');

const post = async (action: string, body: unknown, signal?: AbortSignal) => {
  const res = await fetch(`/api/new-clip/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `แอปตอบกลับผิดปกติ (${res.status})`);
  return data;
};

/** บอกชนิดกับชื่อเรื่อง แอปหาเลขถัดไป ตั้งชื่อไฟล์ และสร้างโฟลเดอร์ให้ (server/newClip.mjs) */
export const NewClipModal: React.FC<NewClipModalProps> = ({ hasClips, getOpen, onMade, onBlank, onClose }) => {
  const [options, setOptions] = useState<Options | null>(null);
  const [kind, setKind] = useState<Kind>('short');
  const [trip, setTrip] = useState('');
  const [tripName, setTripName] = useState('');
  const [category, setCategory] = useState('');
  const [group, setGroup] = useState('');
  const [product, setProduct] = useState('');
  const [name, setName] = useState('');
  const [wide, setWide] = useState(false);
  const [keep, setKeep] = useState(Boolean(getOpen));
  const [plan, setPlan] = useState<Plan | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const gone = new AbortController();
    post('options', {}, gone.signal)
      .then((o: Options) => {
        setOptions(o);
        setTrip(o.trips[0] ?? '');
      })
      .catch((err: Error) => !gone.signal.aborted && setMessage(`ผิดพลาด: ${err.message}`));
    return () => gone.abort();
  }, []);

  const isTrip = kind === 'short' || kind === 'long';
  const newTrip = isTrip && Boolean(options?.footage.includes(trip));
  const asked = useMemo(() => {
    if (!options || options.offline) return null;
    if (kind === 'review') return product ? { kind, product, name, wide } : null;
    if (!name.trim()) return null;
    if (kind === 'animation') return { kind, name, group, wide };
    return trip && (!newTrip || tripName.trim()) ? { kind, name, trip, ...(newTrip && { tripName }), ...(kind === 'short' && { category }) } : null;
  }, [options, kind, name, product, wide, group, trip, tripName, newTrip, category]);

  // ดูชื่อและที่เก็บก่อนสร้าง เมื่อหยุดพิมพ์
  useEffect(() => {
    setPlan(null);
    setMessage(null);
    if (!asked) return;
    const gone = new AbortController();
    const wait = window.setTimeout(() => {
      post('plan', asked, gone.signal).then(setPlan).catch((err: Error) => !gone.signal.aborted && setMessage(err.message));
    }, 300);
    return () => {
      window.clearTimeout(wait);
      gone.abort();
    };
  }, [asked]);

  const make = async () => {
    setBusy(true);
    try {
      const open = keep ? getOpen?.() : null;
      onMade(await post('make', { ...asked, withFile: true, ...open }), Boolean(open));
    } catch (err) {
      setMessage(`ผิดพลาด: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  const open = keep ? getOpen?.().data.sequence : null;
  const turned = plan && open && open.width > open.height !== plan.width > plan.height;

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div className="modal-card" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <FilePlus size={15} />
            คลิปใหม่
          </span>
          <button className="btn-icon" onClick={onClose} disabled={busy} title="ปิด">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {options?.offline ? (
            <div style={{ fontSize: 12, color: '#e0b070' }}>ไม่พบ NAS เชื่อมต่อ Media_Library ก่อน แอปจึงหาเลขถัดไปและสร้างโฟลเดอร์ให้ได้</div>
          ) : (
            <>
              <div role="tablist" style={{ display: 'flex', gap: 4 }}>
                {KINDS.map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={kind === k} className={`btn${kind === k ? ' btn-primary' : ''}`} onClick={() => setKind(k)}>
                    {label}
                  </button>
                ))}
              </div>

              {isTrip && (
                <label style={labelStyle}>
                  ทริป
                  <select aria-label="ทริป" style={inputStyle} value={trip} onChange={(e) => setTrip(e.target.value)}>
                    <optgroup label="มีโฟลเดอร์งานแล้ว">{options?.trips.map((t) => <option key={t}>{t}</option>)}</optgroup>
                    <optgroup label="มีฟุตเทจ ยังไม่มีโฟลเดอร์งาน">{options?.footage.map((t) => <option key={t}>{t}</option>)}</optgroup>
                  </select>
                </label>
              )}
              {newTrip && (
                <label style={labelStyle}>
                  ชื่อโฟลเดอร์ทริปเป็นภาษาอังกฤษ
                  <input aria-label="ชื่อโฟลเดอร์ทริป" style={inputStyle} value={tripName} placeholder="Doi_Suthep" onChange={(e) => setTripName(e.target.value)} />
                </label>
              )}
              {(kind === 'short' || kind === 'animation') && (
                <label style={labelStyle}>
                  หมวด
                  <select aria-label="หมวด" style={inputStyle} value={kind === 'short' ? category : group} onChange={(e) => (kind === 'short' ? setCategory : setGroup)(e.target.value)}>
                    <option value="">เลือกหมวด</option>
                    {(kind === 'short' ? options?.categories : options?.groups)?.map((c) => <option key={c} value={c}>{plain(c)}</option>)}
                  </select>
                </label>
              )}
              {kind === 'review' && (
                <label style={labelStyle}>
                  ลำดับสินค้า (คอลัมน์ A ในชีต)
                  <input aria-label="ลำดับสินค้า" style={inputStyle} inputMode="numeric" value={product} onChange={(e) => setProduct(e.target.value.replace(/\D/g, ''))} />
                </label>
              )}
              <label style={labelStyle}>
                {kind === 'review' ? 'ชื่อสินค้าภาษาไทยสั้น ๆ (เว้นว่างได้ แอปใช้โฟลเดอร์เดิมหรือชื่อในชีต)' : kind === 'animation' ? 'ชื่อเรื่องภาษาไทย' : 'ชื่อเรื่องภาษาอังกฤษ'}
                <input aria-label="ชื่อเรื่อง" autoFocus style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              {!isTrip && (
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#ddd' }}>
                  <input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} /> แนวนอน 16:9
                </label>
              )}
              {getOpen && (
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#ddd' }}>
                  <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> ใช้ไทม์ไลน์ที่เปิดอยู่เป็นคลิปนี้
                </label>
              )}

              {plan && (
                <div data-testid="plan" style={{ fontSize: 11.5, color: '#ccc', background: '#1b1b1b', borderRadius: 4, padding: '8px 10px', lineHeight: 1.6, wordBreak: 'break-all' }}>
                  <div style={{ color: '#9cc8ff', fontSize: 13 }}>{plan.name}</div>
                  <div>งาน: {fromLibrary(plan.file).split('/').slice(0, -1).join('/')}</div>
                  <div>Export: {fromLibrary(plan.exportFolder)}</div>
                  {plan.newFolders.length > 0 && <div style={{ color: '#888' }}>แอปสร้างโฟลเดอร์ที่ยังไม่มีให้</div>}
                  {[...plan.notes, ...(turned ? [`ไทม์ไลน์ที่เปิดอยู่เป็น${open.width > open.height ? 'แนวนอน' : 'แนวตั้ง'} แอปไม่เปลี่ยนขนาดให้`] : [])].map((n) => <div key={n} style={{ color: '#e0b070' }}>{n}</div>)}
                </div>
              )}
            </>
          )}

          {message && <div role="status" style={{ fontSize: 11.5, color: '#e0b070', whiteSpace: 'pre-wrap' }}>{message}</div>}
          {hasClips && !keep && <div style={{ fontSize: 11.5, color: '#e0b070' }}>ไทม์ไลน์ที่เปิดอยู่จะถูกแทนที่ ถ้ายังไม่ได้เซฟ ให้ปิดหน้าต่างนี้แล้วกด Save ก่อน</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" style={{ marginRight: 'auto' }} onClick={onBlank} disabled={busy}>เริ่มไทม์ไลน์เปล่า ยังไม่เลือกที่เก็บ</button>
            <button className="btn" onClick={onClose} disabled={busy}>ยกเลิก</button>
            <button className="btn btn-primary" onClick={make} disabled={!plan || busy}>
              <FilePlus size={13} /> {busy ? 'กำลังสร้าง' : 'สร้างคลิปนี้'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
