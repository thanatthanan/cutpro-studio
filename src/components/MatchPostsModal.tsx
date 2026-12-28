import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { askClips, ClipBoard, ClipRow, KIND_NAMES, PostTopic, postTime } from '../utils/clips';

interface MatchPostsModalProps {
  topics: PostTopic[];
  clips: ClipRow[];
  onSaved: (board: ClipBoard) => void;
  onClose: () => void;
}
/** ค่าในช่องเลือก: '' = ยังไม่บอก · NONE = ไม่มีคลิปนี้ในรายการ · อื่น ๆ = id ของคลิป */
const NONE = '-';
const chosen = (t: PostTopic) => t.clip ?? (t.sure ? NONE : '');

/** โพสต์ในตารางไม่ได้บอกว่าใช้ไฟล์ไหน แอปเสนอคู่จากข้อความ ผู้ใช้ยืนยันครั้งเดียวต่อเรื่อง (server/posts.mjs) */
export const MatchPostsModal: React.FC<MatchPostsModalProps> = ({ topics, clips, onSaved, onClose }) => {
  const [picks, setPicks] = useState<Record<string, string>>(() => Object.fromEntries(topics.map((t) => [t.key, chosen(t)])));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const parts = useMemo(() => {
    const waiting = topics.filter((t) => !t.sure);
    return [
      ['แอปเสนอคู่ให้แล้ว', waiting.filter((t) => t.clip)],
      ['ยังหาคลิปไม่เจอ เลือกเองได้ หรือปล่อยไว้ถ้ายังไม่ได้ทำ', waiting.filter((t) => !t.clip)],
      ['จับคู่แล้ว', topics.filter((t) => t.sure)],
    ] as [string, PostTopic[]][];
  }, [topics]);
  // เรื่องที่แอปรู้แน่หรือยืนยันแล้วส่งเฉพาะที่เปลี่ยน · เรื่องที่ยังไม่บอกไม่ส่ง คลิปที่ทำทีหลังแอปจะเสนอให้อีก
  const pairs = topics.filter((t) => picks[t.key] !== '' && (!t.sure || picks[t.key] !== chosen(t)));

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await askClips('match', { pairs: Object.fromEntries(pairs.map((t) => [t.key, picks[t.key] === NONE ? null : picks[t.key]])) }));
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  const nameOf = (c: ClipRow) => `${c.name} (${KIND_NAMES[c.kind]})`;
  const options = (t: PostTopic) => {
    const fits = clips.filter((c) => (c.kind === 'long') === (t.kind === 'long'));
    const near = t.near.map((id) => fits.find((c) => c.id === id)).filter((c): c is ClipRow => Boolean(c));
    const rest = fits.filter((c) => !near.includes(c)).sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true }));
    return { near, rest };
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card match-posts" role="dialog" aria-label="จับคู่โพสต์กับคลิป" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>จับคู่โพสต์กับคลิป</span>
          <button className="btn-icon" onClick={onClose} aria-label="ปิด"><X size={14} /></button>
        </div>
        <div className="modal-body">
          {!topics.length && <p>ตารางโพสต์ไม่มีเรื่องที่ลงใน 60 วันล่าสุดหรือกำลังจะลง</p>}
          {parts.map(([title, some]) => some.length > 0 && (
            <section key={title}>
              <h3>{title}</h3>
              {some.map((t) => {
                const { near, rest } = options(t);
                return (
                  <label key={t.key} className="match-row">
                    <span>
                      <b>{t.title}</b>
                      <small>{t.kind === 'long' ? 'คลิปยาว' : 'คลิปสั้น'} · {[...new Set(t.posts.map((p) => p.platform))].join(', ')} · {postTime(t.posts[0])}</small>
                    </span>
                    <select value={picks[t.key]} onChange={(e) => setPicks((now) => ({ ...now, [t.key]: e.target.value }))}>
                      <option value="">ยังไม่บอก</option>
                      <option value={NONE}>ไม่มีคลิปนี้ในรายการ</option>
                      {near.length > 0 && <optgroup label="ใกล้เคียง">{near.map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}</optgroup>}
                      <optgroup label="คลิปอื่น">{rest.map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}</optgroup>
                    </select>
                  </label>
                );
              })}
            </section>
          ))}
        </div>
        <div className="modal-footer match-foot">
          <span role="status">{error ?? 'หน้านี้ไม่แก้ตารางโพสต์'}</span>
          <button className="btn" onClick={onClose}>ปิด</button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={saving || !pairs.length}>ยืนยัน {pairs.length} เรื่อง</button>
        </div>
      </div>
    </div>
  );
};
