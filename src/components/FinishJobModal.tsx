import React, { useEffect, useRef, useState } from 'react';
import { X, CheckCircle2, Copy, Link2, FolderOpen, Send } from 'lucide-react';
import { ProjectData } from '../types/editor';
import type { ExportLoudnessResult } from './ExportModal';
import { loudnessSummary } from '../utils/loudness';
import type { VideoCheck } from '../utils/exportCheck';
import { AfterExport, BeforeExport } from './ExportCheck';
import { getAutosaveId } from '../utils/tabStorage';

interface FinishJobModalProps {
  getProject: () => ProjectData;
  projectPath: string | null;
  /** ปิดหน้าต่างแล้วเลื่อนหัวอ่านไปที่จุดนั้น */
  onSeek: (time: number) => void;
  onReloadFootage: () => Promise<void>;
  /** ไปทำปกและตรวจแคปชันของวิดีโอที่เพิ่ง Export */
  onPostKit: (video: string) => void;
  onClose: () => void;
}

interface SheetProduct {
  no: string;
  name: string;
  category: string;
  link: string;
  status: string;
}

interface FinishResult {
  projDir: string;
  exportDir: string;
  version: number;
  files: string[];
  exportPath: string | null;
  loudness: ExportLoudnessResult | null;
  check: VideoCheck | null;
  /** รุ่นเก่าที่ย้ายเข้า _Old_Versions แล้ว · งานที่สั่งไว้ก่อนเวอร์ชัน 1.32 ไม่มีช่องนี้ */
  moved?: string[];
  sheetUpdated: boolean;
  postdesk: boolean;
  notes: string[];
}

export const CURRENT_PRODUCT_KEY = 'cutpro_current_product_v1';
export const BANNED_WORDS_KEY = 'cutpro_banned_words_v1';

export function readCurrentProduct(): { no?: string; name?: string; folderName?: string } {
  try {
    return JSON.parse(localStorage.getItem(CURRENT_PRODUCT_KEY) || '{}');
  } catch {
    return {};
  }
}

export function safeFolderName(name: string): string {
  return String(name || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[/\\:*?"<>|#%&{}$!'@+`=]/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48)
    .replace(/_+$/g, '');
}

const inputStyle: React.CSSProperties = { width: '100%', height: 28, padding: '0 8px', fontSize: 11.5 };
const labelStyle: React.CSSProperties = { fontSize: 11, color: '#aaa', marginBottom: 3, display: 'block' };
const boxStyle: React.CSSProperties = {
  padding: 10,
  background: '#191f28',
  border: '1px solid #2a3a52',
  borderRadius: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

export const FinishJobModal: React.FC<FinishJobModalProps> = ({ getProject, projectPath, onSeek, onReloadFootage, onPostKit, onClose }) => {
  const saved = readCurrentProduct();
  const [sheetConfigured, setSheetConfigured] = useState<boolean | null>(null);
  const [sheetUrl, setSheetUrl] = useState('');
  const [showSetup, setShowSetup] = useState(false);
  const [productNo, setProductNo] = useState(saved.no || '');
  const [product, setProduct] = useState<SheetProduct | null>(null);
  const [folderName, setFolderName] = useState(saved.folderName || '');
  const [bannedWords, setBannedWords] = useState(() => localStorage.getItem(BANNED_WORDS_KEY) || '');
  const [steps, setSteps] = useState({ project: true, captions: true, export: true, tidy: true, sheet: true, postdesk: true });
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<FinishResult | null>(null);
  const pollRef = useRef<number | null>(null);

  const project = getProject();
  const aspectTag = project.sequence.height > project.sequence.width ? '9x16' : '16x9';
  const end = project.clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);

  const loadSheetStatus = () =>
    fetch('/api/sheet/status')
      .then((r) => r.json())
      .then((s) => {
        setSheetConfigured(!!s.configured);
        setSheetUrl(s.sheetUrl || '');
        if (!s.configured) setShowSetup(true);
      })
      .catch(() => setSheetConfigured(false));

  useEffect(() => {
    loadSheetStatus();
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  const handleSaveUrl = async () => {
    const res = await fetch('/api/sheet/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: sheetUrl }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || 'บันทึก URL ไม่สำเร็จ');
      return;
    }
    setMessage('บันทึก URL แล้ว — ลองกด "ดึงข้อมูล" เพื่อทดสอบการเชื่อมต่อ');
    setShowSetup(false);
    loadSheetStatus();
  };

  const handleCopyScript = async () => {
    const text = await (await fetch('/api/sheet/script')).text();
    await navigator.clipboard.writeText(text);
    setMessage('คัดลอกโค้ด Apps Script แล้ว — ไปวางใน Extensions → Apps Script ของชีต');
  };

  const handleLookup = async () => {
    if (!productNo) return;
    setMessage('กำลังดึงข้อมูลจาก Google Sheet...');
    try {
      const res = await fetch(`/api/sheet/product/${encodeURIComponent(productNo)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setProduct(data.product);
      const fn = folderName || safeFolderName(data.product.name);
      setFolderName(fn);
      localStorage.setItem(CURRENT_PRODUCT_KEY, JSON.stringify({ no: productNo, name: data.product.name, folderName: fn }));
      setMessage(`พบสินค้า: ${data.product.name} ${data.product.outdated ? `· ${data.product.outdated}` : `(สถานะ: ${data.product.status || '-'})`}`);
      if (data.product.outdated) setShowSetup(true);
    } catch (err) {
      setMessage(`ผิดพลาด: ${(err as Error).message}`);
    }
  };

  const handleRun = async () => {
    setRunning(true);
    setResult(null);
    setProgress(0);
    setMessage('เริ่มปิดงาน...');
    localStorage.setItem(BANNED_WORDS_KEY, bannedWords);
    localStorage.setItem(CURRENT_PRODUCT_KEY, JSON.stringify({ no: productNo, name: product?.name, folderName }));
    try {
      const res = await fetch('/api/finish-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productNo,
          folderName,
          aspectTag,
          project: getProject(),
          autosaveId: getAutosaveId(),
          openFile: projectPath,
          steps,
          bannedWords: bannedWords.split(',').map((w) => w.trim()).filter(Boolean),
        }),
      });
      const { jobId, error } = await res.json();
      if (!jobId) throw new Error(error || 'เริ่มงานไม่สำเร็จ');
      pollRef.current = window.setInterval(async () => {
        try {
          const res = await fetch(`/api/finish-job/${jobId}`);
          if (!res.ok && res.status !== 404) return; // API กำลังเริ่มใหม่ งานทำต่อเอง
          const job = res.ok ? await res.json() : { status: 'error', error: 'ไม่พบงานนี้ในแอปแล้ว ดูไฟล์ในโฟลเดอร์สินค้าก่อนสั่งใหม่' };
          setProgress(job.progress || 0);
          setMessage(job.message || null);
          if (job.status === 'done' || job.status === 'error') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = null;
            setRunning(false);
            if (job.status === 'done') {
              setResult(job.result);
              setMessage('ปิดงานเรียบร้อย ✅');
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

  const reveal = (p: string) =>
    fetch('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filePath: p }) });

  const stepLabels: Record<keyof typeof steps, string> = {
    project: 'บันทึก .cutpro.json ใน 02_Projects',
    captions: 'สร้าง Post_Caption.md (Project + Export)',
    export: `Export ${aspectTag === '9x16' ? '1080×1920' : '1920×1080'} ลง 04_Exports (เสียง -14 LUFS)`,
    tidy: 'เก็บรุ่นเก่าเข้า _Old_Versions เมื่อวิดีโอใหม่ใช้ได้',
    sheet: 'ตั้งสถานะใน Sheet เป็น "ตัดต่อแล้ว"',
    postdesk: 'อัปเดต PostDesk',
  };

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <CheckCircle2 size={15} />
            ปิดงาน — บันทึก + แคปชัน + Export + อัปเดต Sheet
          </span>
          <button className="btn-icon" onClick={onClose} disabled={running}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={boxStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5 }}>
              <span style={{ color: sheetConfigured ? '#9cc8ff' : '#e0b070' }}>
                <Link2 size={12} style={{ verticalAlign: -2 }} />{' '}
                {sheetConfigured === null
                  ? 'กำลังตรวจสอบ...'
                  : sheetConfigured
                    ? 'เชื่อม Google Sheet แล้ว'
                    : 'ยังไม่ได้เชื่อม Google Sheet (ยังปิดงานได้ แต่จะไม่อ่านแคปชัน/อัปเดตสถานะ)'}
              </span>
              <button className="btn" style={{ height: 22, fontSize: 10.5 }} onClick={() => setShowSetup((v) => !v)}>
                ตั้งค่า
              </button>
            </div>
            {showSetup && (
              <div style={{ fontSize: 11.5, color: '#ccc', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div>
                  1) กด <b>คัดลอกโค้ด</b> → 2) เปิดชีต Affiliate Tracker → Extensions → Apps Script → ลบโค้ดเดิม วางโค้ด → Save →
                  3) Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone) → Deploy → อนุญาตสิทธิ์ →
                  4) คัดลอก Web app URL มาวางด้านล่าง
                </div>
                <div>
                  <b>เคยวางไว้แล้ว จะเปลี่ยนเป็นโค้ดใหม่:</b> คัดลอกโค้ด → วางทับของเดิม → Save → Deploy → Manage deployments → กดดินสอ →
                  Version: New version → Deploy ใช้ URL เดิมต่อได้
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn" onClick={handleCopyScript}>
                    <Copy size={12} /> คัดลอกโค้ด
                  </button>
                  <input
                    style={{ ...inputStyle, flex: 1 }}
                    value={sheetUrl}
                    onChange={(e) => setSheetUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                  />
                  <button className="btn btn-primary" onClick={handleSaveUrl}>บันทึก</button>
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8 }}>
            <div>
              <span style={labelStyle}>ลำดับสินค้า (คอลัมน์ A)</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <input style={inputStyle} value={productNo} onChange={(e) => setProductNo(e.target.value.replace(/\D/g, ''))} />
                <button className="btn" onClick={handleLookup} disabled={!productNo || !sheetConfigured}>ดึง</button>
              </div>
            </div>
            <div>
              <span style={labelStyle}>ชื่อโฟลเดอร์ (ต่อท้ายเลข {productNo ? productNo.padStart(3, '0') : 'NNN'}_ · ถ้ามีโฟลเดอร์เลขนี้อยู่แล้วจะใช้โฟลเดอร์เดิม)</span>
              <input style={inputStyle} value={folderName} onChange={(e) => setFolderName(safeFolderName(e.target.value) || e.target.value)} />
            </div>
          </div>

          <div>
            <span style={labelStyle}>ชื่อแบรนด์ / คำต้องห้ามในแคปชัน (คั่นด้วย ,)</span>
            <input style={inputStyle} value={bannedWords} onChange={(e) => setBannedWords(e.target.value)} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
            {(Object.keys(steps) as (keyof typeof steps)[]).map((k) => (
              <label key={k} style={{ fontSize: 11.5, display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={steps[k]}
                  disabled={(k === 'sheet' && !sheetConfigured) || (k === 'tidy' && !steps.export)}
                  onChange={(e) => setSteps((s) => ({ ...s, [k]: e.target.checked }))}
                />
                {stepLabels[k]}
              </label>
            ))}
          </div>

          {steps.export && !running && !result && project.clips.length > 0 && (
            <BeforeExport
              project={project}
              projectPath={projectPath}
              range={[0, end]}
              width={project.sequence.width}
              height={project.sequence.height}
              onSeek={onSeek}
              onReloadFootage={onReloadFootage}
            />
          )}

          {(running || message) && (
            <div>
              <div style={{ height: 6, background: '#222', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${progress}%`, height: '100%', background: '#4caf50', transition: 'width 0.3s' }} />
              </div>
              <div style={{ fontSize: 11.5, color: '#ccc', marginTop: 5 }}>{message}</div>
            </div>
          )}

          {result && (
            <div style={{ fontSize: 11.5, color: '#ccc', background: '#1b1b1b', borderRadius: 4, padding: 8 }}>
              <div>เวอร์ชัน v{result.version} · Sheet: {result.sheetUpdated ? 'อัปเดตเป็น "ตัดต่อแล้ว" ✅' : 'ไม่ได้อัปเดต'} · PostDesk: {result.postdesk ? 'อัปเดตแล้ว ✅' : 'ไม่ได้อัปเดต'}</div>
              {result.loudness && (result.loudness.skipped || !result.check?.facts) && <div>{loudnessSummary(result.loudness)}</div>}
              <AfterExport check={result.check} onSeek={onSeek} />
              {result.files.map((f) => (
                <div key={f} style={{ color: '#9cc8ff', wordBreak: 'break-all' }}>• {f}</div>
              ))}
              {result.moved?.map((n) => (
                <div key={n}>• เก็บ {n} เข้า _Old_Versions แล้ว</div>
              ))}
              {result.notes.map((n, i) => (
                <div key={i} style={{ color: '#e0b070' }}>• {n}</div>
              ))}
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <button className="btn" onClick={() => reveal(result.exportPath || result.exportDir)}>
                  <FolderOpen size={12} /> เปิดโฟลเดอร์ Export
                </button>
                {result.exportPath && (
                  <button className="btn btn-primary" onClick={() => onPostKit(result.exportPath as string)}>
                    <Send size={12} /> ทำปกและตรวจแคปชัน
                  </button>
                )}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" onClick={onClose} disabled={running}>ปิด</button>
            <button
              className="btn btn-primary"
              onClick={handleRun}
              disabled={running || !productNo || !folderName || !Object.values(steps).some(Boolean)}
            >
              <CheckCircle2 size={13} />
              {running ? `กำลังทำงาน... ${progress}%` : 'ปิดงาน'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
