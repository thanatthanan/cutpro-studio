import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, FolderOpen, Send, Sparkles, X } from 'lucide-react';
import { OldFiles } from './OldFiles';

interface PostKitModalProps {
  /** วิดีโอที่ Export แล้ว หรือไฟล์โปรเจกต์ที่เซฟแล้ว · null = งานนี้ยังไม่เคยเซฟ */
  file: string | null;
  /** ไฟล์โปรเจกต์ที่แท็บนี้เปิดอยู่ */
  projectPath: string | null;
  onClose: () => void;
}

type Part = 'title' | 'youtube' | 'facebook' | 'instagram' | 'tiktok' | 'shopee' | 'pinned' | 'tags';
type Captions = Partial<Record<Part, string>>;

interface Report {
  clip: { name: string; kind: 'affiliate' | 'short' | 'long'; video: string | null; width: number; height: number; duration: number };
  notes: string[];
  songs: { name: string; known: boolean; credit: string | null; ai: string | null }[];
  credits: string[];
  chapters: string[];
  todo: string[];
  cover: string | null;
  captionFile: string | null;
  captions: Captions;
  problems: { level: 'fix' | 'look'; part?: Part; text: string }[];
}
interface Look extends Report {
  needed: Part[];
  limits: Partial<Record<Part, { chars?: number; hashtags?: number }>>;
  headline: string[];
}
interface Saved extends Report {
  files: string[];
  postdesk: { ok: boolean; notes: string[] } | null;
}
interface Frame {
  t: number;
  jpeg: string;
}

const NAMES: Record<Part, string> = { title: 'ชื่อ YouTube', youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', shopee: 'Shopee', pinned: 'คอมเมนต์ปักหมุด', tags: 'แท็ก YouTube' };
const ORDER: Part[] = ['title', 'youtube', 'facebook', 'instagram', 'tiktok', 'shopee', 'pinned', 'tags'];
/** ช่องที่เป็นแคปชันยาว ข้อความเดียวกันใช้แทนกันได้ */
const POSTS: Part[] = ['youtube', 'facebook', 'instagram', 'tiktok'];
const PLACES = { tall: [['บน', 50, 25], ['กลาง', 50, 50], ['ล่าง', 50, 76]], wide: [['ซ้ายบน', 30, 27], ['ซ้ายล่าง', 30, 76], ['ขวาบน', 70, 27], ['ขวาล่าง', 70, 70]] } as const;

const nameOf = (path: string) => path.split('/').pop() || path;
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

const post = async (route: string, body: unknown, signal?: AbortSignal) => {
  const res = await fetch(`/api/post/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `แอปตอบกลับผิดปกติ (${res.status})`);
  return data;
};

const labelStyle: React.CSSProperties = { fontSize: 11, color: '#aaa', marginBottom: 4, display: 'block' };
const inputStyle: React.CSSProperties = { width: '100%', height: 28, padding: '0 8px', fontSize: 12 };
const noteStyle: React.CSSProperties = { fontSize: 11.5, color: '#e0b070', lineHeight: 1.5 };

/** ทำปกจากเฟรมในคลิปและแคปชันแยกช่องทาง แล้วเก็บไว้ข้างวิดีโอ (server/posting.mjs) · แอปไม่โพสต์เอง */
export const PostKitModal: React.FC<PostKitModalProps> = ({ file, projectPath, onClose }) => {
  const [look, setLook] = useState<Look | null>(null);
  const [frames, setFrames] = useState<Frame[] | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [title, setTitle] = useState(['', '', '']);
  const [place, setPlace] = useState(0);
  const [textSize, setTextSize] = useState(100);
  const [preview, setPreview] = useState<{ jpeg: string; notes: string[] } | null>(null);
  const [captions, setCaptions] = useState<Captions>({});
  const [tab, setTab] = useState<Part>('title');
  const [ai, setAi] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(file ? null : 'เซฟโปรเจกต์ก่อน แอปจึงรู้ว่าจะเก็บปกและแคปชันไว้ที่ไหน');
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const openRef = useRef(true);

  useEffect(() => {
    openRef.current = true;
    if (!file) return;
    const gone = new AbortController();
    const fail = (err: Error) => !gone.signal.aborted && setMessage(`ผิดพลาด: ${err.message}`);
    post('look', { file }, gone.signal)
      .then((seen: Look) => {
        setLook(seen);
        setCaptions(seen.captions);
        setTitle(seen.headline.length > 2 ? seen.headline : ['', seen.headline[0] ?? '', seen.headline[1] ?? '']);
        setTab(seen.needed.find((p) => !seen.captions[p]) ?? seen.needed[0]);
      })
      .catch(fail);
    post('frames', { file, height: 220 }, gone.signal).then((shown) => setFrames(shown.frames)).catch(fail);
    return () => {
      openRef.current = false;
      gone.abort();
    };
  }, [file]);

  const wide = look ? look.clip.width > look.clip.height : false;
  const places = PLACES[wide ? 'wide' : 'tall'];
  const cover = useMemo(() => {
    if (at === null) return null;
    return { at, title, ...(title.some((l) => l.trim()) && { textX: places[place][1], textY: places[place][2], textSize }) };
  }, [at, title, place, places, textSize]);

  // วาดตัวอย่างใหม่เมื่อหยุดพิมพ์หรือหยุดเลื่อน ภาพที่ขอไว้ก่อนหน้ายกเลิกไปเลย
  useEffect(() => {
    if (!cover || !file) return;
    const gone = new AbortController();
    const wait = window.setTimeout(() => {
      post('cover', { file, cover, height: wide ? 720 : 960 }, gone.signal)
        .then((made) => {
          setPreview(made);
          setMessage(null);
        })
        .catch((err: Error) => !gone.signal.aborted && setMessage(`ผิดพลาด: ${err.message}`));
    }, 350);
    return () => {
      window.clearTimeout(wait);
      gone.abort();
    };
  }, [cover, file, wide]);

  const text = captions[tab] ?? '';
  const limit = look?.limits[tab] ?? {};
  const hashtags = (text.match(/#[^\s#]+/g) ?? []).length;
  const over = (limit.chars && text.trim().length > limit.chars) || (limit.hashtags && hashtags > limit.hashtags);
  const tabs = look ? ORDER.filter((p) => look.needed.includes(p) || look.captions[p]?.trim() || (p === 'tags' && look.clip.kind === 'long')) : [];
  const empty = POSTS.filter((p) => p !== tab && look?.needed.includes(p) && !captions[p]?.trim());
  const write = (part: Part, value: string) => {
    setCaptions((now) => ({ ...now, [part]: value }));
    setSaved(null);
    setCopied(false);
  };

  const draft = async () => {
    setBusy('AI ในเครื่องกำลังร่างช่องที่ว่าง');
    try {
      const answer = await post('write', { file, captions });
      if (!openRef.current) return;
      setCaptions(answer.captions);
      setMessage(answer.note);
    } catch (err) {
      if (openRef.current) setMessage(`ผิดพลาด: ${(err as Error).message}`);
    } finally {
      if (openRef.current) setBusy(null);
    }
  };

  const save = async () => {
    setBusy('กำลังบันทึก');
    setMessage(null);
    const { title: name, youtube, tags, ...rest } = captions;
    try {
      const plan = { ...rest, youtube: { title: name ?? '', text: youtube ?? '', ...(tags && { tags }) }, ...(cover && { cover }), ...(ai && { ai }) };
      const made: Saved = await post('save', { file, plan });
      if (!openRef.current) return;
      setSaved(made);
      setCaptions(made.captions);
    } catch (err) {
      if (openRef.current) setMessage(`ผิดพลาด: ${(err as Error).message}`);
    } finally {
      if (openRef.current) setBusy(null);
    }
  };

  const shown = saved ?? look;
  const [boxW, boxH] = wide ? [400, 225] : [236, 420];

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div className="modal-card" style={{ width: 960, maxWidth: '96vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Send size={15} />
            เตรียมชุดโพสต์{look ? ` · ${look.clip.name}` : ''}
          </span>
          <button className="btn-icon" onClick={onClose} title="ปิด">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {file && !look && !message && <div role="status" style={{ fontSize: 12, color: '#ccc' }}>กำลังดูคลิป เพลง และไฟล์ที่มีอยู่</div>}
          {look && (
            <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
              <div style={{ width: boxW, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ width: boxW, height: boxH, background: '#111', borderRadius: 4, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', fontSize: 11.5, color: '#888', padding: preview ? 0 : 16 }}>
                  {preview ? <img src={`data:image/jpeg;base64,${preview.jpeg}`} alt="ตัวอย่างปก" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : at === null ? 'เลือกเฟรมด้านล่างเพื่อทำปก' : 'กำลังวาด'}
                </div>
                <div data-testid="frames" style={{ display: 'flex', gap: 4, overflowX: 'auto', paddingBottom: 4, minHeight: 70 }}>
                  {!frames && <span style={{ fontSize: 11.5, color: '#888' }}>กำลังหาเฟรมที่คมชัด</span>}
                  {frames?.map((f) => (
                    <button key={f.t} onClick={() => { setAt(f.t); setSaved(null); }} title={`${clock(f.t)}`} style={{ flexShrink: 0, padding: 0, border: `2px solid ${at === f.t ? '#4a90e2' : 'transparent'}`, borderRadius: 4, background: 'none', cursor: 'pointer' }}>
                      <img src={`data:image/jpeg;base64,${f.jpeg}`} alt={`เฟรมที่ ${clock(f.t)}`} style={{ height: 64, display: 'block', borderRadius: 2 }} />
                    </button>
                  ))}
                </div>
                <label style={{ fontSize: 11, color: '#aaa', display: 'flex', alignItems: 'center', gap: 6 }}>
                  เวลา
                  <input type="range" aria-label="เวลาของเฟรม" min={0} max={Math.max(0, look.clip.duration - 0.1)} step={0.1} value={at ?? 0} onChange={(e) => { setAt(Number(e.target.value)); setSaved(null); }} style={{ flex: 1, minWidth: 0 }} />
                  <span style={{ width: 42, fontVariantNumeric: 'tabular-nums' }}>{at === null ? '–' : clock(at)}</span>
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ ...labelStyle, marginBottom: 0 }}>พาดหัวบนปก · เว้นว่างได้</span>
                  {['คำนำ', 'คำใหญ่', 'บรรทัดรอง'].map((hint, i) => (
                    <input key={hint} style={inputStyle} placeholder={hint} aria-label={hint} value={title[i]} onChange={(e) => { const value = e.target.value; setTitle((now) => now.map((l, k) => (k === i ? value : l))); setSaved(null); }} />
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11, color: '#aaa' }}>
                  <select aria-label="ตำแหน่งพาดหัว" value={place} onChange={(e) => setPlace(Number(e.target.value))} style={{ height: 26, fontSize: 11.5 }}>
                    {places.map(([name], i) => <option key={name} value={i}>{name}</option>)}
                  </select>
                  <input type="range" aria-label="ขนาดพาดหัว" min={60} max={150} step={5} value={textSize} onChange={(e) => setTextSize(Number(e.target.value))} style={{ flex: 1, minWidth: 0 }} />
                  <span style={{ width: 34, fontVariantNumeric: 'tabular-nums' }}>{textSize}%</span>
                </div>
                {preview?.notes.map((n) => <div key={n} style={noteStyle}>{n}</div>)}
              </div>

              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {tabs.map((p) => (
                    <button key={p} role="tab" aria-selected={tab === p} className={`btn${tab === p ? ' btn-primary' : ''}`} style={{ height: 24, fontSize: 11 }} onClick={() => { setTab(p); setCopied(false); }}>
                      {NAMES[p]}
                      {look.needed.includes(p) && !captions[p]?.trim() && <span title="ยังไม่มีข้อความ" style={{ width: 6, height: 6, borderRadius: 3, background: '#e0a040', display: 'inline-block', marginLeft: 4 }} />}
                    </button>
                  ))}
                </div>
                <textarea aria-label={NAMES[tab]} value={text} onChange={(e) => write(tab, e.target.value)} spellCheck={false} style={{ width: '100%', height: tab === 'title' || tab === 'tags' ? 70 : 230, padding: 8, fontSize: 12.5, lineHeight: 1.6, resize: 'vertical', fontFamily: 'inherit' }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: over ? '#f07070' : '#999' }}>
                  <span style={{ flex: 1 }}>
                    {text.trim().length}{limit.chars ? ` / ${limit.chars.toLocaleString()}` : ''} ตัวอักษร
                    {hashtags > 0 && ` · แฮชแท็ก ${hashtags}${limit.hashtags ? ` / ${limit.hashtags}` : ''}`}
                  </span>
                  {POSTS.includes(tab) && text.trim() && empty.length > 0 && (
                    <button className="btn" onClick={() => { setCaptions((now) => ({ ...now, ...Object.fromEntries(empty.map((p) => [p, text])) })); setSaved(null); }}>ใช้กับช่องที่ว่าง</button>
                  )}
                  <button className="btn" disabled={!text.trim()} onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>
                    {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                  </button>
                  {look.needed.some((p) => !captions[p]?.trim()) && (
                    <button className="btn" disabled={!!busy} onClick={draft}><Sparkles size={12} /> ให้ AI ร่างช่องที่ว่าง</button>
                  )}
                </div>

                {look.credits.length > 0 && (
                  <div style={{ fontSize: 11.5, color: '#9cc8ff', lineHeight: 1.5 }}>
                    เครดิตเพลงที่แอปใส่ให้ทุกช่องทางตอนบันทึก
                    {look.credits.map((c) => <div key={c} style={{ color: '#ccc' }}>{c}</div>)}
                  </div>
                )}
                {[...look.notes, ...(shown?.problems ?? []).filter((p) => saved || p.part === ('sheet' as Part)).map((p) => p.text)].map((n) => <div key={n} style={noteStyle}>{n}</div>)}
                <div style={{ fontSize: 11.5, color: '#ccc', background: '#1b1b1b', borderRadius: 4, padding: '6px 10px', lineHeight: 1.6 }}>
                  <div style={{ color: '#aaa' }}>ก่อนกดโพสต์</div>
                  {shown?.todo.map((t) => <div key={t}>• {t}</div>)}
                </div>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#ddd' }}>
                  <input type="checkbox" checked={ai} onChange={(e) => { setAi(e.target.checked); setSaved(null); }} /> คลิปนี้มีภาพหรือเสียงจาก AI ที่ดูเหมือนจริง
                </label>
              </div>
            </div>
          )}

          {(busy || message) && <div role="status" style={{ fontSize: 11.5, color: message?.startsWith('ผิดพลาด') ? '#f0a0a0' : '#ccc' }}>{busy ?? message}</div>}
          {saved && (
            <div style={{ fontSize: 11.5, color: '#9cc8ff', lineHeight: 1.6 }}>
              {saved.files.length ? `บันทึกแล้ว: ${[...new Set(saved.files.map(nameOf))].join(' · ')}` : 'ไม่มีอะไรต้องเขียนใหม่'}
              {saved.postdesk && <div style={{ color: saved.postdesk.ok ? '#9cc8ff' : '#e0b070' }}>{saved.postdesk.ok ? 'อัปเดต PostDesk แล้ว' : 'ยังไม่ได้อัปเดต PostDesk'}</div>}
              {saved.postdesk?.notes.map((n) => <div key={n} style={noteStyle}>{n}</div>)}
            </div>
          )}
          {saved && file && <OldFiles key={saved.files.join()} file={file} openFile={projectPath} />}

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
            <span style={{ flex: 1, fontSize: 11, color: '#888' }}>แอปเก็บไฟล์ให้เท่านั้น ไม่โพสต์เอง และไม่ทับไฟล์ที่คุณแก้ไว้</span>
            {saved && saved.files.length > 0 && (
              <button className="btn" onClick={() => fetch('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filePath: saved.files[saved.files.length - 1] }) })}>
                <FolderOpen size={12} /> เปิดโฟลเดอร์
              </button>
            )}
            <button className="btn" onClick={onClose}>ปิด</button>
            <button className="btn btn-primary" onClick={save} disabled={!look || !!busy || (!cover && !Object.values(captions).some((c) => c?.trim()))}>
              <Send size={13} /> {busy === 'กำลังบันทึก' ? busy : 'บันทึกชุดโพสต์'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
