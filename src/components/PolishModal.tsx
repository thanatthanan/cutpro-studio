import React, { useEffect, useRef, useState } from 'react';
import { X, Sparkles } from 'lucide-react';
import { ProjectData } from '../types/editor';
import { BANNED_WORDS_KEY, CURRENT_PRODUCT_KEY, readCurrentProduct, safeFolderName } from './FinishJobModal';
import { tracksUp } from '../utils/tracks';

interface PolishModalProps {
  getProject: () => ProjectData;
  onLoadProject: (data: ProjectData) => void;
  onClose: () => void;
}

const CATEGORIES = [
  { value: 'it', label: 'ไอที / แก็ดเจ็ต / โต๊ะคอม' },
  { value: 'car', label: 'แต่งรถ / มอเตอร์ไซค์ / แอคชั่น' },
  { value: 'home', label: 'บ้าน / DIY / แคมป์ปิ้ง' },
];

const inputStyle: React.CSSProperties = { width: '100%', height: 28, padding: '0 8px', fontSize: 11.5 };
const labelStyle: React.CSSProperties = { fontSize: 11, color: '#aaa', marginBottom: 3, display: 'block' };
const checkRow: React.CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#ddd' };

export const PolishModal: React.FC<PolishModalProps> = ({ getProject, onLoadProject, onClose }) => {
  const saved = readCurrentProduct();
  const project = getProject();
  const v1 = tracksUp(project.tracks, 'video')[0]?.id;
  const v1Count = project.clips.filter((c) => c.trackId === v1).length;

  const [productNo, setProductNo] = useState(saved.no || '');
  const [productName, setProductName] = useState(saved.name || '');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState('it');
  const [headline, setHeadline] = useState('');
  const [cta, setCta] = useState('');
  const [bannedWords, setBannedWords] = useState(() => localStorage.getItem(BANNED_WORDS_KEY) || '');
  const [keepVoice, setKeepVoice] = useState(false);
  const [opts, setOpts] = useState({ bgm: true, texts: true, sfx: true, flash: false, closeGaps: true, useSpeech: true });
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [notesOut, setNotesOut] = useState<string[]>([]);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    fetch('/api/auto-draft/status')
      .then((r) => r.json())
      .then((s) => setAiReady(!!(s.ollama && s.modelInstalled)))
      .catch(() => setAiReady(false));
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  const toggle = (k: keyof typeof opts) => setOpts((o) => ({ ...o, [k]: !o[k] }));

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
    setRunning(true);
    setNotesOut([]);
    setProgress(0);
    setMessage('เริ่มตกแต่งไทม์ไลน์...');
    localStorage.setItem(BANNED_WORDS_KEY, bannedWords);
    try {
      const res = await fetch('/api/polish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: getProject(),
          category,
          keepVoice,
          ...opts,
          useAI: !!aiReady,
          useSpeech: !!aiReady && opts.useSpeech,
          productName,
          notes,
          headline,
          cta,
          bannedWords: bannedWords.split(',').map((w) => w.trim()).filter(Boolean),
        }),
      });
      const { jobId, error } = await res.json();
      if (!jobId) throw new Error(error || 'เริ่มงานไม่สำเร็จ');
      pollRef.current = window.setInterval(async () => {
        try {
          const job = await (await fetch(`/api/polish/${jobId}`)).json();
          setProgress(job.progress || 0);
          setMessage(job.message || null);
          if (job.status === 'done' || job.status === 'error') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = null;
            setRunning(false);
            if (job.status === 'done') {
              onLoadProject(job.result.project);
              setNotesOut(job.result.summary.notes || []);
              setMessage(`ตกแต่งเสร็จแล้ว (${job.result.summary.duration.toFixed(1)} วิ) — กด ⌘Z ถ้าต้องการย้อนกลับ`);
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

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={15} />
            ตกแต่งไทม์ไลน์ — เก็บงานตัดบน V1 ไว้ แล้วเติมเพลง / พาดหัว / SFX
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
              color: '#9cc8ff',
            }}
          >
            คลิปบน V1: {v1Count} คลิป — ไม่เปลี่ยนลำดับ ช่วงตัด ความเร็ว scale และตำแหน่งภาพ · ของที่ AI เคยใส่จะถูกแทนที่ ไม่ซ้อน
            {aiReady === false && <div style={{ color: '#e0b070' }}>ไม่พบ Local AI — จะใช้ข้อความมาตรฐาน/ที่พิมพ์เอง</div>}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <label style={checkRow}>
              <input type="checkbox" checked={opts.bgm} onChange={() => toggle('bgm')} /> ใส่เพลงประกอบตามหมวด
            </label>
            <label style={checkRow}>
              <input type="checkbox" checked={opts.texts} onChange={() => toggle('texts')} /> พาดหัว 3 วิแรก + ข้อความปิดท้าย
            </label>
            <label style={checkRow}>
              <input type="checkbox" checked={opts.sfx} onChange={() => toggle('sfx')} /> SFX ตอนตัดคลิป
            </label>
            <label style={checkRow}>
              <input type="checkbox" checked={opts.flash} onChange={() => toggle('flash')} /> แฟลชตอนตัดคลิป (V2)
            </label>
            <label style={checkRow}>
              <input type="checkbox" checked={opts.closeGaps} onChange={() => toggle('closeGaps')} /> ปิดช่องว่างระหว่างคลิปบน V1
            </label>
            <label style={{ ...checkRow, color: aiReady ? '#ddd' : '#777' }}>
              <input
                type="checkbox"
                checked={opts.useSpeech}
                disabled={!aiReady}
                onChange={() => toggle('useSpeech')}
              />{' '}
              พาดหัวจากเสียงพูดในช่วงที่ตัดไว้
            </label>
          </div>

          <div style={{ display: 'flex', gap: 14, fontSize: 11.5, alignItems: 'center' }}>
            <span style={{ color: '#aaa' }}>เสียงพูดเดิม:</span>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: !keepVoice ? '#9cc8ff' : '#bbb' }}>
              <input type="radio" checked={!keepVoice} onChange={() => setKeepVoice(false)} /> ปิด ใช้เพลงอย่างเดียว
            </label>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: keepVoice ? '#9cc8ff' : '#bbb' }}>
              <input type="radio" checked={keepVoice} onChange={() => setKeepVoice(true)} /> เก็บเสียงพูด + เพลงเบา (18%)
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <span style={labelStyle}>ลำดับสินค้าใน Sheet</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <input style={inputStyle} value={productNo} onChange={(e) => setProductNo(e.target.value.replace(/\D/g, ''))} />
                <button className="btn" onClick={handleLookup} disabled={!productNo}>ดึง</button>
              </div>
            </div>
            <div>
              <span style={labelStyle}>ชื่อสินค้า (ไม่ใส่แบรนด์)</span>
              <input style={inputStyle} value={productName} onChange={(e) => setProductName(e.target.value)} />
            </div>
            <div>
              <span style={labelStyle}>หมวด (ใช้เลือกเพลง)</span>
              <select style={inputStyle} value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <span style={labelStyle}>จุดเด่นสินค้า (ให้ AI ใช้เขียน)</span>
              <input style={inputStyle} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div>
              <span style={labelStyle}>พาดหัว (เว้นว่าง = ให้ AI ร่าง)</span>
              <input style={inputStyle} value={headline} onChange={(e) => setHeadline(e.target.value)} />
            </div>
            <div>
              <span style={labelStyle}>ข้อความปิดท้าย (เว้นว่าง = ให้ AI ร่างแบบไม่ขาย)</span>
              <input style={inputStyle} value={cta} onChange={(e) => setCta(e.target.value)} />
            </div>
          </div>
          <div>
            <span style={labelStyle}>ชื่อแบรนด์ / คำต้องห้าม (คั่นด้วย ,)</span>
            <input style={inputStyle} value={bannedWords} onChange={(e) => setBannedWords(e.target.value)} />
          </div>

          {(running || message) && (
            <div>
              <div style={{ height: 6, background: '#222', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${progress}%`, height: '100%', background: '#4f8cff', transition: 'width 0.3s' }} />
              </div>
              <div style={{ fontSize: 11.5, color: '#ccc', marginTop: 5 }}>{message}</div>
            </div>
          )}
          {notesOut.length > 0 && (
            <div style={{ fontSize: 11.5, background: '#1b1b1b', borderRadius: 4, padding: 8 }}>
              {notesOut.map((n, i) => (
                <div key={i} style={{ color: '#ccc' }}>• {n}</div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" onClick={onClose} disabled={running}>ปิด</button>
            <button className="btn btn-primary" onClick={handleRun} disabled={running || v1Count === 0}>
              <Sparkles size={13} />
              {running ? `กำลังตกแต่ง... ${progress}%` : 'ตกแต่ง'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
