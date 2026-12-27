import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, CircleAlert, FileText, Mic, Plus, X } from 'lucide-react';
import { ProjectData } from '../types/editor';

interface VoiceModalProps {
  getProject: () => ProjectData;
  projectPath: string | null;
  onLoadProject: (data: ProjectData) => void;
  onSeek: (time: number) => void;
  onClose: () => void;
}

interface VoiceLine {
  n: number;
  text: string;
  state: 'ok' | 'changed' | 'missing';
  start: number | null;
  end: number | null;
  said?: string;
}

interface VoiceReport {
  project: ProjectData;
  lines: VoiceLine[];
  extras: { start: number; text: string }[];
  dropped: { file: string; at: number; text: string; why: string }[];
  resized: { name: string; at: number; before: number; after: number }[];
  notes: string[];
  before: number;
  after: number;
}

const nameOf = (path: string) => path.split('/').pop() || path;
const clock = (time: number) => {
  const t = Math.round(time * 10) / 10;
  return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
};
const sec = (t: number) => t.toFixed(1);

const post = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `แอปตอบกลับผิดปกติ (${res.status})`);
  return data;
};

const labelStyle: React.CSSProperties = { fontSize: 11, color: '#aaa', marginBottom: 4, display: 'block' };
const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#ddd', background: '#1b1b1b', borderRadius: 4, padding: '4px 8px' };
const fileName: React.CSSProperties = { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

const List: React.FC<{ title: string; items: string[] }> = ({ title, items }) =>
  items.length === 0 ? null : (
    <details style={{ fontSize: 11.5, color: '#bbb' }}>
      <summary style={{ cursor: 'pointer' }}>
        {title} ({items.length})
      </summary>
      {items.map((text, i) => (
        <div key={i} style={{ padding: '3px 0 0 16px', lineHeight: 1.5 }}>
          {text}
        </div>
      ))}
    </details>
  );

/** วางเสียงพากย์ที่อัดรวดเดียวให้ตรงบทและภาพ (server/voice.mjs) · ดูผลก่อน แล้วค่อยวางลงไทม์ไลน์เป็นขั้นเดียวที่กด Undo ได้ */
export const VoiceModal: React.FC<VoiceModalProps> = ({ getProject, projectPath, onLoadProject, onSeek, onClose }) => {
  const [recordings, setRecordings] = useState<string[]>([]);
  const [script, setScript] = useState<string | null>(null);
  const [subtitles, setSubtitles] = useState(true);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [report, setReport] = useState<VoiceReport | null>(null);
  const [placed, setPlaced] = useState(false);
  const openRef = useRef(true);

  useEffect(() => {
    openRef.current = true;
    if (projectPath) {
      post('/api/voice/script', { file: projectPath })
        .then(({ path }) => openRef.current && setScript((now) => now ?? path))
        .catch(() => {});
    }
    return () => {
      openRef.current = false;
    };
  }, [projectPath]);

  /** เปลี่ยนไฟล์หรือตัวเลือกแล้วผลเดิมใช้ไม่ได้ */
  const change = (apply: () => void) => {
    apply();
    setReport(null);
    setPlaced(false);
    setMessage(null);
  };

  const pick = async (kind: 'recordings' | 'script') => {
    try {
      const { paths = [] } = await post(kind === 'script' ? '/api/voice/pick-script' : '/api/pick-file-paths', { projectPath });
      if (!paths.length) return;
      change(() => (kind === 'script' ? setScript(paths[0]) : setRecordings((now) => [...now, ...paths.filter((p: string) => !now.includes(p))])));
    } catch (err) {
      setMessage(`เปิดหน้าต่างเลือกไฟล์ไม่ได้: ${(err as Error).message}`);
    }
  };

  /** ตอบเป็นช่วง ๆ ว่ายังเหลืออีกเท่าไร จนกว่าจะเสร็จ */
  const ask = async (write: boolean): Promise<VoiceReport | null> => {
    for (;;) {
      const answer = await post('/api/voice', { project: getProject(), file: projectPath, recordings, script, subtitles, write });
      if (!openRef.current) return null;
      if (!answer.left) return answer;
      setMessage(`กำลัง${answer.doing} เหลืออีก ${answer.left} รายการ`);
    }
  };

  const run = async (write: boolean) => {
    setRunning(true);
    setMessage(write ? 'กำลังวางลงไทม์ไลน์' : 'กำลังฟังเสียงที่อัด');
    try {
      const answer = await ask(write);
      if (!answer) return;
      setReport(answer);
      if (write) {
        onLoadProject(answer.project);
        setPlaced(true);
      }
      setMessage(null);
    } catch (err) {
      if (openRef.current) setMessage(`ผิดพลาด: ${(err as Error).message}`);
    } finally {
      if (openRef.current) setRunning(false);
    }
  };

  const count = (state: VoiceLine['state']) => report?.lines.filter((l) => l.state === state).length ?? 0;
  const summary = report
    ? [
        `พูดแล้ว ${report.lines.length - count('missing')} จาก ${report.lines.length} ข้อ`,
        count('changed') ? `ได้ยินไม่ตรงบท ${count('changed')} ข้อ` : '',
        Math.abs(report.after - report.before) > 0.05 ? `คลิปยาว ${clock(report.before)} → ${clock(report.after)}` : `คลิปยาว ${clock(report.after)} เท่าเดิม`,
      ].filter(Boolean).join(' · ')
    : '';

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" style={{ width: 720 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Mic size={15} />
            วางเสียงพากย์ให้ตรงบทและภาพ
          </span>
          <button className="btn-icon" onClick={onClose} title="ปิด">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <span style={labelStyle}>เสียงที่อัด{recordings.length > 1 ? ' · เรียงตามที่อัด ไฟล์ล่างใช้แทนข้อเดียวกันในไฟล์บน' : ''}</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {recordings.map((path, i) => (
                <div key={path} style={rowStyle}>
                  <span style={fileName} title={path}>{nameOf(path)}</span>
                  {i > 0 && (
                    <button className="btn-icon" title="เลื่อนขึ้น" disabled={running} onClick={() => change(() => setRecordings((now) => now.map((p, k) => (k === i - 1 ? now[i] : k === i ? now[i - 1] : p))))}>
                      <ArrowUp size={13} />
                    </button>
                  )}
                  <button className="btn-icon" title="เอาออก" disabled={running} onClick={() => change(() => setRecordings((now) => now.filter((p) => p !== path)))}>
                    <X size={13} />
                  </button>
                </div>
              ))}
              <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => pick('recordings')} disabled={running}>
                <Plus size={13} /> เลือกไฟล์เสียง
              </button>
            </div>
          </div>

          <div>
            <span style={labelStyle}>บทพากย์</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <div style={{ ...rowStyle, flex: 1, minWidth: 0 }}>
                <FileText size={13} color="#888" />
                <span style={{ ...fileName, color: script ? '#ddd' : '#888' }} title={script ?? undefined}>
                  {script ? nameOf(script) : 'ไม่พบบทข้างไฟล์โปรเจกต์'}
                </span>
              </div>
              <button className="btn" onClick={() => pick('script')} disabled={running}>{script ? 'เปลี่ยนบท' : 'เลือกบท'}</button>
            </div>
          </div>

          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#ddd' }}>
            <input type="checkbox" checked={subtitles} disabled={running} onChange={(e) => change(() => setSubtitles(e.target.checked))} /> ใส่ซับ สะกดตามบท
          </label>

          {message && <div role="status" style={{ fontSize: 11.5, color: message.startsWith('ผิดพลาด') || message.startsWith('เปิด') ? '#f0a0a0' : '#ccc' }}>{message}</div>}

          {report && (
            <>
              <div style={{ fontSize: 12, color: '#9cc8ff' }}>
                {placed ? 'วางแล้ว กด ⌘Z เพื่อย้อนกลับ · ' : ''}
                {summary}
              </div>
              <div style={{ maxHeight: 260, overflowY: 'auto', background: '#1b1b1b', borderRadius: 4, padding: '2px 8px' }}>
                {report.lines.map((l, i) => (
                  <div key={i} data-state={l.state} style={{ display: 'flex', gap: 8, fontSize: 11.5, padding: '5px 0', borderTop: i ? '1px solid #2a2a2a' : undefined, lineHeight: 1.5 }}>
                    <span style={{ width: 14, flexShrink: 0, paddingTop: 2 }}>
                      {l.state === 'ok' ? <Check size={13} color="#4caf50" /> : l.state === 'changed' ? <CircleAlert size={13} color="#e0a040" /> : <X size={13} color="#f07070" />}
                    </span>
                    <span style={{ width: 48, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                      {l.start === null ? (
                        <span style={{ color: '#777' }}>–</span>
                      ) : placed ? (
                        <button
                          onClick={() => {
                            onSeek(l.start as number);
                            onClose();
                          }}
                          title="ไปที่ข้อนี้บนไทม์ไลน์"
                          style={{ background: 'none', border: 'none', padding: 0, color: '#9cc8ff', cursor: 'pointer', font: 'inherit' }}
                        >
                          {clock(l.start)}
                        </button>
                      ) : (
                        <span style={{ color: '#999' }}>{clock(l.start)}</span>
                      )}
                    </span>
                    <span style={{ color: l.state === 'missing' ? '#f0a0a0' : '#ddd' }}>
                      {l.n}. {l.text}
                      {l.state === 'missing' && <div style={{ color: '#f07070' }}>ยังไม่ได้พูด</div>}
                      {l.said && <div style={{ color: '#e0b070' }}>ได้ยินว่า: {l.said}</div>}
                    </span>
                  </div>
                ))}
              </div>
              {report.notes.length > 0 && (
                <div style={{ fontSize: 11.5, color: '#e0b070', lineHeight: 1.5 }}>
                  {report.notes.map((n, i) => (
                    <div key={i}>{n}</div>
                  ))}
                </div>
              )}
              <List title="พูดเพิ่มจากบท" items={report.extras.map((x) => `${clock(x.start)} · ${x.text}`)} />
              <List title="รอบที่ไม่ได้ใช้" items={report.dropped.map((x) => `${x.file} ${clock(x.at)} · ${x.why} · ${x.text}`)} />
              <List title="ช็อตที่ยาวขึ้นหรือสั้นลง" items={report.resized.map((x) => `${clock(x.at)} · ${x.name} · ${sec(x.before)} → ${sec(x.after)} วิ`)} />
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" onClick={onClose}>ปิด</button>
            {!placed && (
              <button className="btn btn-primary" onClick={() => run(!!report)} disabled={running || !recordings.length || !script}>
                <Mic size={13} />
                {report ? 'วางลงไทม์ไลน์' : running ? 'กำลังฟัง' : 'ฟังและจับคู่'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
