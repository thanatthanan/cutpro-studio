import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Captions, Loader2, Pencil, Repeat2, RotateCcw, Scissors, Smartphone, TriangleAlert, X } from 'lucide-react';
import type { Marker, MediaAsset, SequenceSettings, TimelineClip, Track } from '../types/editor';
import type { SrtCue } from '../utils/srt';
import {
  isLibraryFile,
  joinWords,
  markFillers,
  planCut,
  spokenItems,
  spokenLines,
  voiceClips,
  type CutPlan,
  type SpokenItem,
  type SpokenLine,
} from '../utils/transcript';
import { buildCues, commonLook, defaultLook, existingSubtitles, type SubtitleLook } from '../utils/subtitles';
import { loadWordRules, useTranscripts, type TranscriptFile } from '../utils/useTranscripts';
import { ShortsModal } from './ShortsModal';

interface TranscriptPanelProps {
  clips: TimelineClip[];
  tracks: Track[];
  assets: Record<string, MediaAsset>;
  sequence: SequenceSettings;
  playhead: number;
  onSeek: (time: number) => void;
  onCut: (plan: CutPlan) => void;
  onSubtitles: (cues: SrtCue[], look: SubtitleLook, replaceIds: string[]) => void;
  onMessage: (text: string, ms?: number) => void;
  /** หน้าต่างทำ Shorts */
  shorts: { open: boolean; setOpen: (open: boolean) => void; markers: Marker[]; projectPath: string | null; proxyEnabled: boolean };
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// หน้าตาซับที่ใช้ล่าสุดของแต่ละขนาดจอ ไว้ใช้กับโปรเจกต์ใหม่
const lookKey = ({ width, height }: SequenceSettings) => `cutpro.subtitleLook.${width}x${height}`;
const lastLook = (sequence: SequenceSettings): SubtitleLook | null => {
  try {
    return JSON.parse(localStorage.getItem(lookKey(sequence)) || 'null');
  } catch {
    return null;
  }
};

export const TranscriptPanel: React.FC<TranscriptPanelProps> = ({ clips, tracks, assets, sequence, playhead, onSeek, onCut, onSubtitles, onMessage, shorts }) => {
  const voice = useMemo(() => voiceClips(clips, tracks, assets), [clips, tracks, assets]);
  const files = useMemo(() => {
    const speaking = new Set(voice.map((c) => c.assetId));
    const onTimeline = new Set([...speaking, ...clips.map((c) => c.assetId)]);
    return [...onTimeline]
      .map((id) => assets[id])
      .filter((a) => a?.hasAudio && !isLibraryFile(a))
      .map((a): TranscriptFile => ({ id: a.id, path: a.path, urgent: speaking.has(a.id) }));
  }, [voice, clips, assets]);
  const { transcripts, status, retryFailed, fixWords, forgetWord } = useTranscripts(files);

  const items = useMemo(() => markFillers(spokenItems(voice, transcripts)), [voice, transcripts]);
  const lines = useMemo(() => spokenLines(items, transcripts), [items, transcripts]);
  const order = useMemo(() => lines.flatMap((l) => l.items), [lines]);
  const source = useMemo(() => ({ timeline: { sequence, clips, tracks, assets }, items, transcripts }), [sequence, clips, tracks, assets, items, transcripts]);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const chosen = useMemo(() => order.filter((i) => selected.has(i.id)), [order, selected]);

  const [editing, setEditing] = useState(false);
  const [askReplace, setAskReplace] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const select = useCallback((list: SpokenItem[]) => {
    setSelected(new Set(list.map((i) => i.id)));
    setEditing(false);
  }, []);

  // ---------- เลือกคำ ----------
  const orderRef = useRef(order);
  orderRef.current = order;
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const handlers = useMemo(() => {
    const indexAt = (e: React.MouseEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      return el ? Number(el.dataset.i) : -1;
    };
    const range = (a: number, b: number) => orderRef.current.slice(Math.min(a, b), Math.max(a, b) + 1);
    return {
      onMouseDown: (e: React.MouseEvent) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement;
        const goto = target.closest<HTMLElement>('[data-goto]');
        if (goto) return onSeek(Number(goto.dataset.goto));
        const line = linesRef.current[Number(target.closest<HTMLElement>('[data-line]')?.dataset.line ?? -1)];
        const i = line ? orderRef.current.indexOf(line.items[0]) : indexAt(e);
        if (i < 0) return select([]);
        const picked = line ? line.items : [orderRef.current[i]];
        if (e.shiftKey) return select([...range(anchor.current, i), ...picked]);
        anchor.current = i;
        if (e.metaKey || e.ctrlKey) {
          setEditing(false);
          return setSelected((prev) => {
            const next = new Set(prev);
            const remove = picked.every((p) => prev.has(p.id));
            picked.forEach((p) => (remove ? next.delete(p.id) : next.add(p.id)));
            return next;
          });
        }
        select(picked);
        onSeek(picked[0].start);
      },
      onMouseOver: (e: React.MouseEvent) => {
        const i = e.buttons & 1 && !e.metaKey && !e.ctrlKey ? indexAt(e) : -1;
        if (i >= 0 && i !== anchor.current) select(range(anchor.current, i));
      },
      onDoubleClick: (e: React.MouseEvent) => {
        if (orderRef.current[indexAt(e)]?.kind === 'word') setEditing(true);
      },
    };
  }, [onSeek, select]);

  // ---------- คำที่กำลังพูดอยู่ ----------
  const now = useRef<HTMLElement | null>(null);
  useEffect(() => {
    let lo = 0;
    let hi = order.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (order[mid].start <= playhead + 0.001) lo = mid + 1;
      else hi = mid;
    }
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${lo - 1}"]`) ?? null;
    if (el === now.current) return;
    now.current?.removeAttribute('data-now');
    el?.setAttribute('data-now', '');
    now.current = el;
    if (el && !listRef.current!.matches(':hover')) el.scrollIntoView({ block: 'nearest' });
  }, [playhead, order]);

  // ---------- ตัด ----------
  const plan = useMemo(() => planCut({ clips, tracks, assets }, order, selected, transcripts), [clips, tracks, assets, order, selected, transcripts]);
  const cut = () => {
    if (plan.blockedBy.length) {
      return onMessage(`แทร็ก ${plan.blockedBy.map((t) => t.name).join(', ')} ล็อกอยู่ ตัดแล้วภาพกับเสียงจะไม่ตรงกัน — ปลดล็อกก่อน`, 5000);
    }
    if (plan.ranges.length) onCut(plan);
    setSelected(new Set());
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      // ไม่ให้ไปถึงปุ่มลบคลิปของไทม์ไลน์ แม้ไม่ได้เลือกคำไว้
      e.stopPropagation();
      e.preventDefault();
      if (selected.size) cut();
    } else if (e.key === 'Escape' && selected.size) {
      e.stopPropagation();
      select([]);
    }
  };

  // ---------- ซับ ----------
  const subtitles = useMemo(() => existingSubtitles(clips, sequence), [clips, sequence]);
  const currentLook = useMemo(() => commonLook(subtitles), [subtitles]);
  useEffect(() => {
    if (currentLook) localStorage.setItem(lookKey(sequence), JSON.stringify(currentLook));
  }, [currentLook, sequence]);
  const makeSubtitles = (replace: boolean) => {
    const look = currentLook ?? lastLook(sequence) ?? defaultLook(sequence);
    onSubtitles(buildCues(order, sequence, look), look, replace ? subtitles.map((c) => c.id) : []);
    setAskReplace(false);
  };

  const speaking = files.filter((f) => f.urgent);
  const pending = speaking.filter((f) => !['ready', 'error', 'missing'].includes(status[f.id]?.state));
  const failed = speaking.filter((f) => ['error', 'missing'].includes(status[f.id]?.state));
  const fillers = order.filter((i) => i.flag === 'filler');
  const retakes = lines.filter((l) => l.retakeAt !== undefined);
  // เลือกประโยคซ้ำพร้อมช่วงเงียบที่ตามหลัง — ตัดเทคเก่าแล้วไม่เหลือความเงียบค้างไว้
  const retakeItems = lines.flatMap((l, i) =>
    l.retakeAt === undefined ? [] : [...l.items, ...(lines[i + 1]?.items[0].kind === 'pause' ? lines[i + 1].items : [])]
  );
  const hasWords = order.some((i) => i.kind === 'word');
  // คลิปแนวตั้งสั้น ๆ เป็น Short อยู่แล้ว
  const longVideo = sequence.width >= sequence.height || clips.some((c) => c.startTime + c.duration > 90);

  return (
    <>
    <div className="speech" onKeyDown={onKeyDown}>
      <div className="speech-bar">
        <button className="btn" disabled={!fillers.length} onClick={() => select(fillers)} title="เลือกคำว่า เอ่อ อ่า และคำที่พูดติด ทั้งไทม์ไลน์">
          <i className="speech-dot filler" /> เอ่อ/พูดติด {fillers.length}
        </button>
        <button className="btn" disabled={!retakes.length} onClick={() => select(retakeItems)} title="เลือกประโยคที่พูดใหม่อีกครั้งในภายหลัง (เลือกเฉพาะรอบแรก)">
          <i className="speech-dot repeat" /> พูดซ้ำ {retakes.length}
        </button>
        <span style={{ flex: 1 }} />
        {longVideo && (
          <button className="btn" disabled={!hasWords} onClick={() => shorts.setOpen(true)} title="เลือกช่วงจากบทพูด ได้โปรเจกต์ 9:16 พร้อมซับ พาดหัว เพลง และปุ่ม Subscribe">
            <Smartphone size={13} /> ทำ Shorts
          </button>
        )}
        <button
          className="btn btn-primary"
          disabled={!hasWords || pending.length > 0}
          onClick={() => (subtitles.length ? setAskReplace(true) : makeSubtitles(false))}
          title={pending.length ? 'รอถอดเสียงให้ครบก่อน' : 'ใส่ซับจากบทพูดทั้งไทม์ไลน์ หน้าตาเหมือนซับที่ใช้อยู่'}
        >
          <Captions size={14} /> ใส่ซับทั้งไทม์ไลน์
        </button>
      </div>

      {askReplace && (
        <div className="speech-notice">
          <span>
            มีซับอยู่แล้ว {subtitles.length} บรรทัด (“{subtitles[0]?.textStyle?.content.slice(0, 24)}”)
          </span>
          <button className="btn btn-primary" onClick={() => makeSubtitles(true)}>แทนที่ของเดิม</button>
          <button className="btn" onClick={() => makeSubtitles(false)}>วางเพิ่มอีกแทร็ก</button>
          <button className="btn btn-ghost" onClick={() => setAskReplace(false)}>ยกเลิก</button>
        </div>
      )}
      {pending.length > 0 && (
        <div className="speech-notice">
          <Loader2 size={13} className="spin-icon" />
          กำลังถอดเสียง {speaking.length - pending.length}/{speaking.length} ไฟล์ — ทำงานอื่นต่อได้เลย
        </div>
      )}
      {failed.length > 0 && (
        <div className="speech-notice warn">
          <TriangleAlert size={13} />
          <span>
            {failed.map((f) => (
              <div key={f.id}>
                {assets[f.id]?.name}: {status[f.id].error ?? 'หาไฟล์ไม่เจอ'}
              </div>
            ))}
          </span>
          <button className="btn" onClick={retryFailed}><RotateCcw size={12} /> ลองใหม่</button>
        </div>
      )}

      <div className="speech-list" ref={listRef} tabIndex={0} {...handlers}>
        {order.length > 0 ? (
          <Lines lines={lines} selected={selected} />
        ) : (
          <div className="speech-empty">
            {!voice.length
              ? 'วางคลิปที่มีเสียงพูดลงไทม์ไลน์ แล้วบทพูดจะขึ้นตรงนี้เอง'
              : !pending.length && !failed.length && 'ไม่พบคำพูดในคลิปบนไทม์ไลน์'}
          </div>
        )}
      </div>

      {chosen.length > 0 && (
        <SelectionBar
          key={editing ? chosen.map((i) => i.id).join() : 'actions'}
          chosen={chosen}
          seconds={plan.ranges.reduce((n, [a, b]) => n + b - a, 0)}
          editing={editing}
          onEdit={setEditing}
          onCut={cut}
          onClear={() => select([])}
          onShort={longVideo ? () => shorts.setOpen(true) : undefined}
          onFix={async (text, everywhere) => {
            const [first, last] = [chosen[0], chosen[chosen.length - 1]];
            const { key, words } = transcripts[first.clip!.assetId]!;
            try {
              await fixWords(key, { a: words[first.index].a, b: words[last.index].b, text, everywhere });
              select([]);
            } catch (err) {
              onMessage(`แก้คำไม่สำเร็จ: ${(err as Error).message}`, 5000);
            }
            listRef.current?.focus();
          }}
        />
      )}
      <WordRules open={showRules} onToggle={() => setShowRules((v) => !v)} transcripts={transcripts} onForget={forgetWord} />
    </div>
    {shorts.open && (
      <ShortsModal
        source={source}
        lines={lines}
        markers={shorts.markers}
        projectPath={shorts.projectPath}
        proxyEnabled={shorts.proxyEnabled}
        picked={chosen.filter((i) => i.kind === 'word')}
        waiting={
          pending.length
            ? `กำลังถอดเสียง ${speaking.length - pending.length}/${speaking.length} ไฟล์ เสร็จแล้วจะขึ้นหัวข้อให้เลือกเอง`
            : null
        }
        problem={failed.length ? `ถอดเสียงไม่สำเร็จ ${failed.length} ไฟล์ ดูรายละเอียดในแท็บบทพูด` : null}
        onClose={() => shorts.setOpen(false)}
      />
    )}
    </>
  );
};

const Lines = React.memo<{ lines: SpokenLine[]; selected: Set<string> }>(({ lines, selected }) => {
  let next = 0;
  return lines.map((line, i) => {
    const first = next;
    next += line.items.length;
    return <Line key={line.id} line={line} number={i} first={first} marks={line.items.map((w) => (selected.has(w.id) ? 1 : 0)).join('')} />;
  });
});

const Line = React.memo<{ line: SpokenLine; number: number; first: number; marks: string }>(({ line, number, first, marks }) => (
  <div className={`speech-line${line.retakeAt === undefined ? '' : ' retake'}`}>
    <button className="speech-time" data-line={number} tabIndex={-1} title="เลือกทั้งบรรทัด">
      {clock(line.items[0].start)}
    </button>
    <p>
      {line.items.map((item, i) => {
        const className = [item.kind, item.flag, marks[i] === '1' && 'selected'].filter(Boolean).join(' ');
        if (item.kind === 'pause') {
          return (
            <span key={item.id} data-i={first + i} className={className}>
              ไม่มีคำพูด {(item.end - item.start).toFixed(1)} วิ
            </span>
          );
        }
        const previous = line.items[i - 1];
        const space = previous && (item.start - previous.end > 0.25 || joinWords([previous.text, item.text]).includes(' '));
        return (
          <React.Fragment key={item.id}>
            {space && ' '}
            <span data-i={first + i} className={className}>{item.text}</span>
          </React.Fragment>
        );
      })}
      {line.retakeAt !== undefined && (
        <button className="speech-retake" data-goto={line.retakeAt} tabIndex={-1} title="ไปที่ประโยคที่พูดใหม่">
          <Repeat2 size={11} /> พูดใหม่ที่ {clock(line.retakeAt)}
        </button>
      )}
    </p>
  </div>
));

const SelectionBar: React.FC<{
  chosen: SpokenItem[];
  /** ไทม์ไลน์จะสั้นลงกี่วินาทีถ้าตัดออก (รวมจังหวะเว้นข้าง ๆ คำที่ตัด) */
  seconds: number;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onCut: () => void;
  onClear: () => void;
  onShort?: () => void;
  onFix: (text: string, everywhere: boolean) => void;
}> = ({ chosen, seconds, editing, onEdit, onCut, onClear, onShort, onFix }) => {
  const words = chosen.filter((i) => i.kind === 'word');
  // แก้คำได้เมื่อเลือกคำที่ติดกันในไฟล์เดียว
  const editable = words.length === chosen.length && chosen.every((w, i) => !i || (w.clip!.assetId === chosen[i - 1].clip!.assetId && w.index === chosen[i - 1].index + 1));
  const [text, setText] = useState(() => joinWords(words.map((w) => w.text)));
  const [everywhere, setEverywhere] = useState(false);

  if (editing && editable) {
    return (
      <form
        className="speech-bar bottom"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onEdit(false);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          onFix(text, everywhere);
        }}
      >
        <input autoFocus onFocus={(e) => e.target.select()} value={text} onChange={(e) => setText(e.target.value)} placeholder="เว้นว่าง = ไม่ใช่คำพูด" />
        <label title="คำที่ถอดเสียงมาผิดแบบเดียวกันจะแก้ให้ทุกคลิป ทั้งที่มีอยู่และที่จะนำเข้าต่อไป">
          <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} /> แก้ให้ทุกคลิป
        </label>
        <button className="btn btn-primary">บันทึก</button>
        <button type="button" className="btn btn-ghost" onClick={() => onEdit(false)}>ยกเลิก</button>
      </form>
    );
  }
  return (
    <div className="speech-bar bottom">
      <span className="speech-count">
        {words.length ? `เลือก ${words.length} คำ` : 'ช่วงไม่มีคำพูด'} · {seconds.toFixed(1)} วิ
      </span>
      <span style={{ flex: 1 }} />
      {editable && <button className="btn" onClick={() => onEdit(true)} title="ถอดเสียงมาผิด แก้คำได้ (หรือดับเบิลคลิกที่คำ)"><Pencil size={12} /> แก้คำ</button>}
      {onShort && words.length > 0 && <button className="btn" onClick={onShort} title="ทำ Short จากคำที่เลือก (คลิปยาวไม่เปลี่ยน)"><Smartphone size={12} /> ทำ Short</button>}
      <button className="btn btn-danger" onClick={onCut} title="ตัดช่วงนี้ออกจากไทม์ไลน์ (Delete)"><Scissors size={13} /> ตัดออก</button>
      <button className="btn btn-ghost" onClick={onClear} title="ยกเลิกการเลือก (Esc)"><X size={13} /></button>
    </div>
  );
};

/** คำที่ให้จำไว้แก้ทุกคลิป */
const WordRules: React.FC<{ open: boolean; onToggle: () => void; transcripts: unknown; onForget: (from: string) => Promise<void> }> = ({ open, onToggle, transcripts, onForget }) => {
  const [rules, setRules] = useState<{ from: string; to: string }[]>([]);
  useEffect(() => {
    loadWordRules().then(setRules).catch(() => {});
  }, [transcripts]);
  if (!rules.length) return null;
  return (
    <div className="speech-rules">
      <button className="btn btn-ghost" onClick={onToggle}>คำที่จำไว้แก้ให้ทุกคลิป {rules.length} {open ? '▾' : '▸'}</button>
      {open &&
        rules.map(({ from, to }) => (
          <span key={from}>
            <s>{from}</s> {to || '(ไม่นับเป็นคำพูด)'}
            <button className="btn-ghost" title="เลิกจำคำนี้" onClick={() => onForget(from)}><X size={11} /></button>
          </span>
        ))}
    </div>
  );
};
