import React, { useEffect, useRef, useState } from 'react';
import { X, Wand2, Copy } from 'lucide-react';
import { MediaAsset, ProjectData } from '../types/editor';
import { BANNED_WORDS_KEY, CURRENT_PRODUCT_KEY, readCurrentProduct, safeFolderName } from './FinishJobModal';

interface AutoDraftModalProps {
  assets: Record<string, MediaAsset>;
  hasClips: boolean;
  onLoadProject: (data: ProjectData) => void;
  onClose: () => void;
}

interface AiStatus {
  ollama: boolean;
  model: string;
  modelInstalled: boolean;
}

interface DraftSummary {
  duration: number;
  shots: number;
  aiUsed: boolean;
  model: string | null;
  notes: string[];
}

const CATEGORIES = [
  { value: 'it', label: 'ไอที / แก็ดเจ็ต / โต๊ะคอม' },
  { value: 'car', label: 'แต่งรถ / มอเตอร์ไซค์ / แอคชั่น' },
  { value: 'home', label: 'บ้าน / DIY / แคมป์ปิ้ง' },
];

const inputStyle: React.CSSProperties = { width: '100%', height: 28, padding: '0 8px', fontSize: 11.5 };
const labelStyle: React.CSSProperties = { fontSize: 11, color: '#aaa', marginBottom: 3, display: 'block' };

export const AutoDraftModal: React.FC<AutoDraftModalProps> = ({ assets, hasClips, onLoadProject, onClose }) => {
  const videos = Object.values(assets).filter((a) => a.mediaType === 'video');
  const [selected, setSelected] = useState<Set<string>>(() => new Set(videos.map((v) => v.id)));
  const savedProduct = readCurrentProduct();
  const [productNo, setProductNo] = useState(savedProduct.no || '');
  const [productName, setProductName] = useState(savedProduct.name || '');
  const [useSpeech, setUseSpeech] = useState(true);
  const [autoCrop, setAutoCrop] = useState(true);
  const [pace, setPace] = useState(() => localStorage.getItem('cutpro_autodraft_pace_v1') || 'normal');
  const [notes, setNotes] = useState('');
  const [headline, setHeadline] = useState('');
  const [cta, setCta] = useState('');
  const [bannedWords, setBannedWords] = useState(() => localStorage.getItem(BANNED_WORDS_KEY) || '');
  const [category, setCategory] = useState('it');
  const [useAI, setUseAI] = useState(true);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<DraftSummary | null>(null);
  const [captionDraft, setCaptionDraft] = useState('');
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    fetch('/api/auto-draft/status')
      .then((r) => r.json())
      .then((s: AiStatus) => {
        setAi(s);
        if (!s.ollama || !s.modelInstalled) setUseAI(false);
      })
      .catch(() => setAi({ ollama: false, model: '', modelInstalled: false }));
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleLookup = async () => {
    if (!productNo) return;
    setMessage('กำลังดึงข้อมูลจาก Google Sheet...');
    try {
      const res = await fetch(`/api/sheet/product/${encodeURIComponent(productNo)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setProductName(data.product.name);
      if (data.categoryKey) setCategory(data.categoryKey);
      localStorage.setItem(
        CURRENT_PRODUCT_KEY,
        JSON.stringify({ no: productNo, name: data.product.name, folderName: safeFolderName(data.product.name) })
      );
      setMessage(`พบสินค้า: ${data.product.name}`);
    } catch (err) {
      setMessage(`ดึงข้อมูลไม่สำเร็จ: ${(err as Error).message} (กรอกชื่อเองได้)`);
    }
  };

  const handleRun = async () => {
    const paths = videos.filter((v) => selected.has(v.id)).map((v) => v.path);
    if (paths.length === 0) {
      setMessage('เลือกฟุตเทจอย่างน้อย 1 ไฟล์');
      return;
    }
    if (hasClips && !window.confirm('Auto Draft จะแทนที่ไทม์ไลน์ปัจจุบัน (กด ⌘Z ย้อนกลับได้) — ทำต่อไหม?')) return;
    localStorage.setItem(BANNED_WORDS_KEY, bannedWords);
    localStorage.setItem('cutpro_autodraft_pace_v1', pace);
    if (productNo) {
      const prev = readCurrentProduct();
      localStorage.setItem(
        CURRENT_PRODUCT_KEY,
        JSON.stringify({ ...prev, no: productNo, name: productName, folderName: prev.no === productNo && prev.folderName ? prev.folderName : safeFolderName(productName) })
      );
    }
    setRunning(true);
    setSummary(null);
    setCaptionDraft('');
    setProgress(0);
    setMessage('เริ่มสร้าง Draft...');
    try {
      const res = await fetch('/api/auto-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assetPaths: paths,
          productName,
          notes,
          headline,
          cta,
          category,
          useAI,
          useSpeech: useAI && useSpeech,
          autoCrop,
          pace,
          bannedWords: bannedWords.split(',').map((w) => w.trim()).filter(Boolean),
        }),
      });
      const { jobId, error } = await res.json();
      if (!jobId) throw new Error(error || 'เริ่มงานไม่สำเร็จ');
      pollRef.current = window.setInterval(async () => {
        try {
          const job = await (await fetch(`/api/auto-draft/${jobId}`)).json();
          setProgress(job.progress || 0);
          setMessage(job.message || null);
          if (job.status === 'done' || job.status === 'error') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = null;
            setRunning(false);
            if (job.status === 'done') {
              onLoadProject(job.result.project);
              setSummary(job.result.summary);
              setCaptionDraft(job.result.captionDraft || '');
              setMessage('โหลด Draft ขึ้นไทม์ไลน์แล้ว — กดเล่นตรวจสอบก่อน Export');
            } else {
              setMessage(`ผิดพลาด: ${job.error}`);
            }
          }
        } catch {}
      }, 1000);
    } catch (err) {
      setRunning(false);
      setMessage(`ผิดพลาด: ${(err as Error).message}`);
    }
  };

  const aiLabel = !ai
    ? 'กำลังตรวจสอบ Local AI...'
    : !ai.ollama
      ? 'ไม่พบ Ollama — รัน Setup_Local_AI.command ก่อน (ยังสร้าง Draft แบบไม่ใช้ AI ได้)'
      : !ai.modelInstalled
        ? `Ollama ทำงานอยู่ แต่ยังไม่มีโมเดล ${ai.model} (รัน: ollama pull ${ai.model})`
        : `Local AI พร้อม (${ai.model})`;

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" style={{ width: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Wand2 size={15} />
            Auto Draft — คลิปรีวิว Affiliate 9:16 (≤ 25 วิ)
          </span>
          <button className="btn-icon" onClick={onClose} disabled={running}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              padding: 8,
              background: '#191f28',
              border: '1px solid #2a3a52',
              borderRadius: 6,
              fontSize: 11.5,
              color: ai?.ollama && ai.modelInstalled ? '#9cc8ff' : '#e0b070',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>{aiLabel}</span>
            <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center', color: '#ddd', whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                checked={useAI}
                disabled={!ai?.ollama || !ai.modelInstalled}
                onChange={(e) => setUseAI(e.target.checked)}
              />
              ใช้ AI เลือกช็อต + ร่างข้อความ
            </label>
          </div>

          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: useAI ? '#ddd' : '#777' }}>
            <input type="checkbox" checked={useSpeech} disabled={!useAI} onChange={(e) => setUseSpeech(e.target.checked)} />
            หา Hook จากเสียงพูดในคลิป (Whisper ถอดเสียง → AI เลือกประโยคเด็ดเป็นช็อตเปิด + พาดหัว)
          </label>

          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#ddd' }}>
            <input type="checkbox" checked={autoCrop} onChange={(e) => setAutoCrop(e.target.checked)} />
            Crop เต็มเฟรมอัตโนมัติ (ฟุตเทจ 16:9 / 4:3 → เต็มจอ 9:16 ตัดส่วนเกินตรงกลาง)
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
            <span style={{ color: '#ddd' }}>จังหวะตัด</span>
            {[
              { v: 'fast', l: 'เร็ว · 11 ช็อต' },
              { v: 'normal', l: 'ปกติ · 9 ช็อต' },
              { v: 'slow', l: 'ช้า · 7 ช็อต' },
            ].map((o) => (
              <label key={o.v} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: pace === o.v ? '#9cc8ff' : '#bbb' }}>
                <input type="radio" name="pace" checked={pace === o.v} onChange={() => setPace(o.v)} />
                {o.l}
              </label>
            ))}
            <span style={{ color: '#777', fontSize: 10.5 }}>(ยาวรวม ~25 วิ เท่ากัน)</span>
          </div>

          <div>
            <span style={labelStyle}>ฟุตเทจที่ใช้ ({selected.size}/{videos.length})</span>
            <div style={{ maxHeight: 130, overflowY: 'auto', border: '1px solid #333', borderRadius: 4, padding: 6 }}>
              {videos.length === 0 && <div style={{ fontSize: 11.5, color: '#888' }}>ยังไม่มีวิดีโอใน Project Bin — นำเข้าฟุตเทจก่อน</div>}
              {videos.map((v) => (
                <label key={v.id} style={{ display: 'flex', gap: 6, fontSize: 11.5, alignItems: 'center', padding: '2px 0' }}>
                  <input type="checkbox" checked={selected.has(v.id)} onChange={() => toggle(v.id)} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</span>
                  <span style={{ color: v.width > v.height ? '#e0b070' : '#888' }}>
                    {v.width}×{v.height}
                  </span>
                  <span style={{ color: '#888' }}>{v.duration.toFixed(1)}s</span>
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <span style={labelStyle}>ลำดับสินค้าใน Sheet (ดึงชื่อ + หมวดอัตโนมัติ)</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <input style={inputStyle} value={productNo} onChange={(e) => setProductNo(e.target.value.replace(/\D/g, ''))} placeholder="เช่น 39" />
                <button className="btn" onClick={handleLookup} disabled={!productNo}>ดึง</button>
              </div>
            </div>
            <div>
              <span style={labelStyle}>ชื่อสินค้า (แบบทั่วไป ไม่ใส่แบรนด์)</span>
              <input style={inputStyle} value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="เช่น ถาดเก็บของหลังหน้าจอ" />
            </div>
            <div>
              <span style={labelStyle}>หมวด (ใช้เลือก BGM)</span>
              <select style={inputStyle} value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <span style={labelStyle}>พาดหัว 3 วิแรก (เว้นว่าง = ให้ AI ร่าง)</span>
              <input style={inputStyle} value={headline} onChange={(e) => setHeadline(e.target.value)} />
            </div>
            <div>
              <span style={labelStyle}>ข้อความปิดท้าย (เว้นว่าง = ให้ AI ร่างแบบไม่ขาย)</span>
              <input style={inputStyle} value={cta} onChange={(e) => setCta(e.target.value)} />
            </div>
            <div>
              <span style={labelStyle}>จุดเด่นสินค้า (ให้ AI ใช้เขียน)</span>
              <input style={inputStyle} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="เช่น ติดตั้งง่าย ไม่ต้องเจาะ" />
            </div>
            <div>
              <span style={labelStyle}>ชื่อแบรนด์ / คำต้องห้าม (คั่นด้วย ,)</span>
              <input style={inputStyle} value={bannedWords} onChange={(e) => setBannedWords(e.target.value)} placeholder="ระบบจะลบคำเหล่านี้ออกให้" />
            </div>
          </div>

          {(running || message) && (
            <div>
              <div style={{ height: 6, background: '#222', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${progress}%`, height: '100%', background: '#4f8cff', transition: 'width 0.3s' }} />
              </div>
              <div style={{ fontSize: 11.5, color: '#ccc', marginTop: 5 }}>{message}</div>
            </div>
          )}

          {summary && (
            <div style={{ fontSize: 11.5, color: '#ccc', background: '#1b1b1b', borderRadius: 4, padding: 8 }}>
              <div>
                ความยาว {summary.duration.toFixed(1)} วิ · {summary.shots} ช็อต ·{' '}
                {summary.aiUsed ? `เลือกช็อตด้วย AI (${summary.model})` : 'เลือกช็อตจากลำดับไฟล์'}
              </div>
              {summary.notes.map((n, i) => (
                <div key={i} style={{ color: '#e0b070' }}>• {n}</div>
              ))}
            </div>
          )}

          {captionDraft && (
            <div>
              <span style={labelStyle}>ร่างแคปชันจาก AI (ตรวจก่อนโพสต์)</span>
              <textarea
                value={captionDraft}
                onChange={(e) => setCaptionDraft(e.target.value)}
                style={{ width: '100%', minHeight: 80, fontSize: 11.5, padding: 6 }}
              />
              <button className="btn" onClick={() => navigator.clipboard.writeText(captionDraft)}>
                <Copy size={12} /> คัดลอกแคปชัน
              </button>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" onClick={onClose} disabled={running}>ปิด</button>
            <button className="btn btn-primary" onClick={handleRun} disabled={running || selected.size === 0}>
              <Wand2 size={13} />
              {running ? `กำลังสร้าง... ${progress}%` : 'สร้าง Draft'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
