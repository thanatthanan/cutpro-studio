import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { askClips, Cell, ClipBoard, ClipDetail, ClipGroup, ClipKind, ClipRow, KIND_NAMES, postTime, whenText } from '../utils/clips';
import { formatShortTime } from '../utils/timecode';
import { MatchPostsModal } from './MatchPostsModal';
import { OldFiles } from './OldFiles';

interface ClipsPageProps {
  /** ไฟล์ที่เปิดอยู่ในหน้าตัดต่อ */
  openFile: string | null;
  /** เปลี่ยนเมื่อ Export หรือชุดโพสต์เพิ่งเสร็จ รายการจะอ่านใหม่ */
  changed: string;
  onEdit: (file: string, exportNow: boolean) => Promise<void>;
  onPostKit: (file: string) => void;
}

const GROUPS: [ClipGroup, string][] = [
  ['you', 'รอคุณ'],
  ['chat', 'แชตทำต่อได้'],
  ['scheduled', 'ตั้งเวลาแล้ว'],
  ['unknown', 'รีวิวที่ยังไม่รู้ว่าโพสต์หรือยัง'],
  ['posted', 'ลงแล้วใน 30 วัน'],
  ['hidden', 'ซ่อนไว้'],
];
const COLUMNS: ['edit' | 'voice' | 'video' | 'kit' | 'post', string][] = [['edit', 'ตัดต่อ'], ['voice', 'เสียงพากย์'], ['video', 'วิดีโอ'], ['kit', 'ชุดโพสต์'], ['post', 'โพสต์']];
const POST_STATUS = { posted: 'ลงแล้ว', scheduled: 'ตั้งเวลาแล้ว', planned: 'ในแผน' };
const AGAIN = 120_000; // เปิดหน้าทิ้งไว้ อ่าน NAS ใหม่ทุกเท่านี้

/** ครั้งล่าสุดที่อ่านได้ สลับหน้าไปมาจะได้ไม่ว่าง */
let remembered: ClipBoard | null = null;

const reveal = (filePath: string) => void fetch('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filePath }) });

const Picture: React.FC<{ clip: ClipRow; big?: boolean }> = ({ clip, big }) => {
  const [failed, setFailed] = useState<string | null>(null);
  const shown = clip.picture && failed !== clip.picture;
  return (
    <span className={`clip-pic ${clip.wide ? 'wide' : ''} ${big ? 'big' : ''}`}>
      {shown && <img key={clip.picture} src={`/api/clips/picture?id=${encodeURIComponent(clip.id)}&v=${clip.picture}`} loading="lazy" alt="" onError={() => setFailed(clip.picture)} />}
    </span>
  );
};

const CellText: React.FC<{ cell: Cell; name: string }> = ({ cell, name }) => (
  <td className={`clip-cell ${cell.state}`} data-column={name}>
    {[cell.text, cell.at !== undefined && whenText(cell.at, cell.timed ?? true)].filter(Boolean).join(' ')}
    {cell.unsure && <span title="แอปจับคู่โพสต์กับคลิปนี้ให้ กด “จับคู่โพสต์” เพื่อยืนยัน"> ?</span>}
    {cell.sub && <small>{cell.sub}</small>}
  </td>
);

/** ทุกคลิปอยู่ขั้นไหน เรียงตามคนที่ต้องทำต่อ (server/clips.mjs) · หน้านี้ไม่ Export และไม่โพสต์เอง */
export const ClipsPage: React.FC<ClipsPageProps> = ({ openFile, changed, onEdit, onPostKit }) => {
  const [board, setBoard] = useState<ClipBoard | null>(remembered);
  const [reading, setReading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<ClipKind | null>(null);
  const [shut, setShut] = useState<Record<string, boolean>>({ unknown: true, posted: true, hidden: true });
  const [older, setOlder] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reader, setReader] = useState<{ id: string; what: 'script' | 'caption' } | null>(null);
  /** งานที่กำลังทำของแต่ละคลิป เช่น "กำลังตรวจ" */
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [matching, setMatching] = useState(false);
  const gone = useRef(false);
  const stopChecks = useRef(false);
  const lastRead = useRef(0);

  const show = useCallback((found: ClipBoard) => {
    remembered = found;
    if (!gone.current) setBoard(found);
  }, []);

  const read = useCallback(async () => {
    lastRead.current = Date.now();
    setReading(true);
    try {
      if (!remembered) show(await askClips('list', { saved: true }));
      const found = await askClips('list');
      show(found);
      if (!gone.current) setError(null);
    } catch (err) {
      if (!gone.current) setError((err as Error).message);
    } finally {
      if (!gone.current) setReading(false);
    }
  }, [show]);

  useEffect(() => {
    void read();
  }, [read, changed]);
  useEffect(() => {
    gone.current = false;
    const again = (after: number) => () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRead.current > after) void read();
    };
    const back = again(5000);
    window.addEventListener('focus', back);
    const timer = window.setInterval(again(AGAIN - 1000), AGAIN);
    return () => {
      gone.current = true;
      stopChecks.current = true;
      window.removeEventListener('focus', back);
      window.clearInterval(timer);
    };
  }, [read]);

  /** สั่งงานของคลิปหนึ่ง ระหว่างทำปุ่มบอกว่ากำลังทำอะไร */
  const work = async (id: string, doing: string, run: () => Promise<void>) => {
    setBusy((now) => ({ ...now, [id]: doing }));
    try {
      await run();
      if (!gone.current) setError(null);
    } catch (err) {
      if (!gone.current) setError((err as Error).message);
    } finally {
      if (!gone.current) setBusy(({ [id]: _, ...rest }) => rest);
    }
  };
  const save = (clip: ClipRow, action: string, body: object, doing = 'กำลังบันทึก') => work(clip.id, doing, async () => show(await askClips(action, { id: clip.id, ...body })));
  const check = (clip: ClipRow) => save(clip, 'check', {}, 'กำลังตรวจ');
  const checkAll = async (clips: ClipRow[]) => {
    stopChecks.current = false;
    setBusy((now) => ({ ...now, all: 'ตรวจอยู่' }));
    for (const clip of clips) {
      if (stopChecks.current) break;
      await check(clip);
    }
    if (!gone.current) setBusy(({ all: _, ...rest }) => rest);
  };
  const copy = async (clip: ClipRow) => {
    try {
      await navigator.clipboard.writeText(clip.next.prompt ?? '');
      setCopied(clip.id);
      window.setTimeout(() => setCopied((now) => (now === clip.id ? null : now)), 2500);
    } catch {
      setError('คัดลอกไม่ได้ คลิกที่หน้านี้หนึ่งครั้งแล้วลองใหม่');
    }
  };
  const readFile = (clip: ClipRow, what: 'script' | 'caption') => {
    setOpenId(clip.id);
    setReader((now) => (now?.id === clip.id && now.what === what ? null : { id: clip.id, what }));
  };

  const act = (clip: ClipRow) => {
    const { action, version } = clip.next;
    const doing = busy[clip.id];
    if (!action) return null;
    const [text, run] = {
      script: ['เปิดบทพากย์', () => readFile(clip, 'script')],
      open: ['เปิดในหน้าตัดต่อ', () => work(clip.id, 'กำลังเปิด', () => onEdit(clip.files.project!, false))],
      export: [`Export v${version}`, () => work(clip.id, 'กำลังเปิด', () => onEdit(clip.files.project!, true))],
      check: ['ตรวจเลย', () => check(clip)],
      copy: [copied === clip.id ? 'คัดลอกแล้ว' : 'คัดลอกคำสั่ง', () => copy(clip)],
      review: ['ตรวจแล้ว พร้อมโพสต์', () => save(clip, 'review', { yes: true })],
    }[action] as [string, () => void];
    return (
      <button
        className={`btn ${action === 'review' ? 'btn-primary' : ''}`}
        disabled={Boolean(doing)}
        onClick={run}
        title={{ export: 'เปิดงานพร้อมหน้าต่าง Export ยังไม่เริ่ม Export จนกว่าจะกดยืนยัน', copy: 'วางในแชตเพื่อให้ทำขั้นนี้ต่อ', check: 'ดูจอดำ เสียงหาย และความยาวของวิดีโอที่ Export แล้ว' }[action as string]}
      >
        {doing && <Loader2 size={12} className="spin-icon" />}
        {action === 'copy' && copied === clip.id && <Check size={12} />}
        {doing ?? text}
      </button>
    );
  };

  if (!board) {
    return (
      <main className="clips-page" aria-busy={reading}>
        <p className="clips-empty" role="status">{error ?? 'กำลังอ่านคลิปทั้งหมดจาก NAS'}</p>
        {error && <button className="btn" onClick={() => void read()}>ลองใหม่</button>}
      </main>
    );
  }

  const all = Object.values(board.groups).flat();
  const proposals = board.topics.filter((t) => !t.sure && t.clip).length;
  const unchecked = board.groups.chat.filter((c) => c.next.action === 'check' && (!kind || c.kind === kind));

  return (
    <main className="clips-page" aria-busy={reading}>
      <div className="clips-sift">
        <button className={kind === null ? 'on' : ''} aria-pressed={kind === null} onClick={() => setKind(null)}>ทั้งหมด</button>
        {(Object.keys(KIND_NAMES) as ClipKind[]).map((k) => (
          <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND_NAMES[k]}</button>
        ))}
        <span className="clips-read">
          <button className="clips-link" onClick={() => setMatching(true)}>จับคู่โพสต์</button>
          <span role="status">{reading ? 'กำลังอ่านจาก NAS' : `อ่านจาก NAS เมื่อ ${whenText(board.readAt).replace('วันนี้ ', '')}`}</span>
          <button className="btn-icon" onClick={() => void read()} disabled={reading} title="อ่านใหม่" aria-label="อ่านใหม่">
            <RefreshCw size={13} className={reading ? 'spin-icon' : ''} />
          </button>
        </span>
      </div>

      {board.offline && <p className="clips-notice warn" role="status">{board.offline} แสดงข้อมูลเมื่อ {whenText(board.readAt)}</p>}
      {error && <p className="clips-notice warn" role="alert">{error}</p>}
      {proposals > 0 && (
        <p className="clips-notice">
          แอปจับคู่โพสต์ในตารางกับคลิปให้ {proposals} เรื่อง ยืนยันครั้งเดียว ครั้งต่อไปไม่ต้องทำอีก
          <button className="btn" onClick={() => setMatching(true)}>ดูและยืนยัน</button>
        </p>
      )}

      <div className="clips-scroll">
        <table className="clips-table">
          <thead>
            <tr>
              <th scope="col">คลิป</th>
              {COLUMNS.map(([key, name]) => <th scope="col" key={key}>{name}</th>)}
              <th scope="col">ต่อไป</th>
            </tr>
          </thead>
          {GROUPS.map(([key, name]) => {
            const mine = board.groups[key].filter((c) => !kind || c.kind === kind);
            if (!mine.length && !['you', 'chat'].includes(key)) return null;
            const late = mine.filter((c) => c.old).length;
            const rows = older ? mine : mine.filter((c) => !c.old);
            const closed = Boolean(shut[key]);
            return (
              <tbody key={key} data-group={key}>
                <tr className="clips-group">
                  <th colSpan={7} scope="colgroup">
                    <div>
                      <button aria-expanded={!closed} onClick={() => setShut((now) => ({ ...now, [key]: !closed }))}>
                        <ChevronRight size={13} />
                        {name} <span>{key === 'posted' && !older ? mine.length - late : mine.length}</span>
                      </button>
                      {key === 'chat' && unchecked.length > 1 && !closed && (
                        <button className="clips-link" onClick={() => (busy.all ? (stopChecks.current = true) : void checkAll(unchecked))}>
                          {busy.all ? `หยุดตรวจ (เหลือ ${unchecked.length})` : `ตรวจวิดีโอที่ยังไม่ได้ตรวจทั้ง ${unchecked.length} คลิป`}
                        </button>
                      )}
                      {key === 'unknown' && board.sheet?.error && <small>{board.sheet.error}</small>}
                      {key === 'posted' && late > 0 && !closed && (
                        <button className="clips-link" onClick={() => setOlder(!older)}>{older ? 'ซ่อนที่เก่ากว่า 30 วัน' : `รวมที่เก่ากว่า 30 วันอีก ${late} คลิป`}</button>
                      )}
                    </div>
                  </th>
                </tr>
                {!closed && !rows.length && <tr><td colSpan={7} className="clips-none">{key === 'you' ? 'ไม่มีคลิปที่รอคุณ' : 'ไม่มีคลิปในกลุ่มนี้'}</td></tr>}
                {!closed && rows.map((clip) => {
                  const opened = openId === clip.id;
                  return (
                    <React.Fragment key={clip.id}>
                      <tr className={`clip-row ${opened ? 'open' : ''}`} data-clip={clip.id}>
                        <th scope="row">
                          <button aria-expanded={opened} onClick={() => { setOpenId(opened ? null : clip.id); setReader(null); }}>
                            <Picture clip={clip} />
                            <span>
                              <b>{clip.name}</b>
                              <small>{KIND_NAMES[clip.kind]}{clip.kind !== 'review' && clip.place ? ` · ${clip.place.replace(/_/g, ' ')}` : ''}</small>
                            </span>
                          </button>
                        </th>
                        {COLUMNS.map(([column, columnName]) => <CellText key={column} cell={clip.cells[column]} name={columnName} />)}
                        <td className="clip-next">
                          <small>{clip.next.text}</small>
                          {act(clip)}
                          {clip.kept === false && <button className="clips-link" disabled={Boolean(busy[clip.id])} title="ไม่แก้คลิปนี้ ไปขั้นต่อไปเลย ถ้า Export ใหม่ แอปดูจากผลตรวจของไฟล์ใหม่" onClick={() => void save(clip, 'keep', { yes: true })}>ใช้ตามเดิม</button>}
                        </td>
                      </tr>
                      {opened && (
                        <tr className="clip-more">
                          <td colSpan={7}>
                            <ClipMore
                              clip={clip}
                              openFile={openFile}
                              busy={Boolean(busy[clip.id])}
                              reader={reader?.id === clip.id ? reader.what : null}
                              onRead={(what) => readFile(clip, what)}
                              onEdit={() => void work(clip.id, 'กำลังเปิด', () => onEdit(clip.files.project!, false))}
                              onPostKit={onPostKit}
                              onHide={(hidden) => void save(clip, 'hide', { hidden })}
                              onUndoReview={() => void save(clip, 'review', { yes: false })}
                              onUndoKeep={() => void save(clip, 'keep', { yes: false })}
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>

      {matching && <MatchPostsModal topics={board.topics} clips={all} onSaved={(found) => { show(found); setMatching(false); }} onClose={() => setMatching(false)} />}
    </main>
  );
};

interface ClipMoreProps {
  clip: ClipRow;
  openFile: string | null;
  busy: boolean;
  reader: 'script' | 'caption' | null;
  onRead: (what: 'script' | 'caption') => void;
  onEdit: () => void;
  onPostKit: (file: string) => void;
  onHide: (hidden: boolean) => void;
  onUndoReview: () => void;
  onUndoKeep: () => void;
}

const fileName = (file: string) => file.split('/').pop();
const AI_TEXT = { must: 'ต้องติด มีเพลงร้องจาก AI', look: 'ดูเองว่ามีภาพหรือเสียงจาก AI ที่ดูเหมือนจริงไหม', none: 'ไม่ต้องติด ถ้าภาพไม่ได้มาจาก AI' };

/** รายละเอียดของคลิปที่กดเปิด */
const ClipMore: React.FC<ClipMoreProps> = ({ clip, openFile, busy, reader, onRead, onEdit, onPostKit, onHide, onUndoReview, onUndoKeep }) => {
  const [detail, setDetail] = useState<ClipDetail | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [text, setText] = useState<{ what: string; text: string } | null>(null);
  const { files, captions } = clip;
  const video = files.video ?? files.preview;
  const version = `${files.video}|${files.project}|${files.caption}|${clip.picture}`;

  useEffect(() => {
    let late = false;
    setDetail(null);
    setFailed(null);
    askClips<ClipDetail>('detail', { id: clip.id })
      .then((found) => !late && setDetail(found))
      .catch((err) => !late && setFailed((err as Error).message));
    return () => {
      late = true;
    };
  }, [clip.id, version]);
  useEffect(() => {
    if (!reader) return;
    let late = false;
    setText(null);
    askClips<{ text: string }>('text', { id: clip.id, what: reader })
      .then((found) => !late && setText({ what: reader, text: found.text }))
      .catch((err) => !late && setText({ what: reader, text: (err as Error).message }));
    return () => {
      late = true;
    };
  }, [clip.id, reader, files.script, files.caption]);

  const creditless = detail?.credits?.filter((c) => c.missing.length) ?? [];
  const written = captions.wanted.length - captions.missing.length;
  const waiting = failed ?? 'กำลังอ่าน';
  return (
    <div className="clip-detail">
      {playing && video ? (
        <video className={`clip-play ${clip.wide ? 'wide' : ''}`} src={`/api/media?path=${encodeURIComponent(video)}`} controls autoPlay onKeyDown={(e) => e.stopPropagation()} />
      ) : (
        <Picture clip={clip} big />
      )}
      <dl>
        <dt>ปก</dt>
        <dd>{files.cover ? fileName(files.cover) : 'ยังไม่มี'}</dd>
        <dt>แคปชัน</dt>
        <dd>
          {captions.missing.length ? `${written} จาก ${captions.wanted.length} ช่องทาง ขาด ${captions.missing.join(', ')}` : `ครบ ${captions.wanted.length} ช่องทาง`}
          {files.caption && <button className="clips-link" onClick={() => onRead('caption')}>{reader === 'caption' ? 'ปิด' : 'อ่าน'}</button>}
        </dd>
        <dt>เครดิตเพลง</dt>
        <dd className={creditless.length ? 'wait' : ''}>
          {!detail ? waiting : creditless.length ? `ยังไม่มีใน ${[...new Set(creditless.flatMap((c) => c.missing))].join(', ')}` : detail.credits?.length ? (written ? 'อยู่ในทุกแคปชัน' : 'แอปใส่ให้ตอนทำแคปชัน') : files.project ? 'ไม่ต้องใส่' : 'ไม่รู้ว่าใช้เพลงไหน'}
        </dd>
        <dt>ป้าย AI</dt>
        <dd>{!detail ? waiting : detail.ai ? AI_TEXT[detail.ai] : '–'}</dd>
        {clip.posts.length > 0 && <dt>โพสต์</dt>}
        {clip.posts.length > 0 && (
          <dd>
            {clip.posts.map((p, i) => (
              <span className="clip-post" key={i}>
                {p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.platform}</a> : p.platform} {postTime(p)} {POST_STATUS[p.status]}{!p.sure && ' ?'}
              </span>
            ))}
          </dd>
        )}
      </dl>
      <dl>
        <dt>วิดีโอ</dt>
        <dd>{files.video ? [clip.cells.video.text, detail?.duration && `${formatShortTime(detail.duration)} นาที`, clip.cells.video.sub].filter(Boolean).join(' · ') : 'ยังไม่ได้ Export'}</dd>
        {clip.problems.map((p, i) => (
          <dd key={i} className={p.level === 'fix' ? 'wait' : ''}>{p.text}{p.where.length > 0 && `: ${p.where.join(', ')}`}</dd>
        ))}
        <dt>รุ่นเก่า</dt>
        <dd>{!detail ? waiting : detail.old ? `${detail.old} รุ่น อยู่ใน _Old_Versions` : 'ไม่มี'}</dd>
        {[...clip.notes, ...(detail?.notes ?? [])].map((n) => <dd key={n} className="wait">{n}</dd>)}
        <dt>เปิด</dt>
        <dd className="clip-links">
          {video && <button className="clips-link" onClick={() => setPlaying(!playing)}>{playing ? 'ปิดวิดีโอ' : files.video ? 'เล่นวิดีโอ' : 'เล่นตัวอย่าง'}</button>}
          {files.project && <button className="clips-link" disabled={busy} onClick={onEdit}>แก้ในหน้าตัดต่อ</button>}
          {files.script && <button className="clips-link" onClick={() => onRead('script')}>{reader === 'script' ? 'ปิดบทพากย์' : 'บทพากย์'}</button>}
          {files.video && <button className="clips-link" onClick={() => onPostKit(files.video!)}>เตรียมชุดโพสต์</button>}
          <button className="clips-link" onClick={() => reveal(files.video ?? files.project ?? files.script ?? clip.folders[0])}>โฟลเดอร์</button>
        </dd>
        <dt>รายการ</dt>
        <dd className="clip-links">
          <button className="clips-link" disabled={busy} onClick={() => onHide(!clip.hidden)}>{clip.hidden ? 'เลิกซ่อน' : 'ซ่อนจากหน้านี้'}</button>
          {clip.reviewed && <button className="clips-link" disabled={busy} onClick={onUndoReview}>ยกเลิก “ตรวจแล้ว”</button>}
          {clip.kept && <button className="clips-link" disabled={busy} onClick={onUndoKeep}>ยกเลิก “ใช้ตามเดิม”</button>}
        </dd>
      </dl>
      {files.video && <div className="clip-wide"><OldFiles file={files.video} openFile={openFile} /></div>}
      {reader && (
        <div className="clip-wide clip-text">
          <div>
            <b>{reader === 'script' ? 'บทพากย์' : 'แคปชัน'}</b> {fileName((reader === 'script' ? files.script : files.caption) ?? '')}
            <button className="clips-link" onClick={() => reveal((reader === 'script' ? files.script : files.caption)!)}>แสดงใน Finder</button>
            <button className="clips-link" onClick={() => onRead(reader)}>ปิด</button>
          </div>
          <pre>{text?.what === reader ? text.text : 'กำลังอ่าน'}</pre>
        </div>
      )}
    </div>
  );
};
