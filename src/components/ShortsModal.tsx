import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, FastForward, Loader2, Pause, Play, Smartphone, Sparkles, TriangleAlert, X } from 'lucide-react';
import type { Marker, MediaAsset, ProjectData } from '../types/editor';
import { folderLabel } from '../utils/assetGroups';
import { isLowResCrop } from '../utils/autoCrop';
import { endOf, joinWords, type SpokenItem, type SpokenLine } from '../utils/transcript';
import {
  buildShort,
  cleanFillers,
  doneIn,
  headlineOf,
  lineText,
  nextName,
  pickCategory,
  pickSong,
  planShort,
  styleOf,
  suggestTopics,
  usedSongs,
  usedWords,
  type MadeShort,
  type ShortSource,
  type Topic,
} from '../utils/shorts';
import { request } from '../utils/useTranscripts';
import { PreviewScreen } from './ProgramMonitor';

interface ShortsModalProps {
  source: ShortSource;
  lines: SpokenLine[];
  markers: Marker[];
  projectPath: string | null;
  proxyEnabled: boolean;
  /** คำที่เลือกไว้ในบทพูด (เปิดจากแถบเลือกคำ) */
  picked: SpokenItem[];
  waiting: string | null; // ยังถอดเสียงไม่ครบ
  problem: string | null; // ถอดเสียงไม่สำเร็จ
  onClose: () => void;
}

interface Library {
  dir: string; // '' = อ่านโฟลเดอร์ไม่ได้ ยังไม่รู้เลขล่าสุด จึงยังสร้างไม่ได้
  shorts: MadeShort[]; // ของทริปนี้ก่อน ตามด้วยทริปอื่นที่เลขใกล้กัน
  lastNumber: number; // เลข Short มากสุดของช่อง
  categories: string[]; // หมวดที่เก็บได้ ([] = โฟลเดอร์แบบเดิม ไม่แยกหมวด)
  songs: { folder: string; name: string; path: string }[];
  subscribe: { video: MediaAsset; audio: MediaAsset } | null;
}

type Song = { asset: MediaAsset; lufs: number };

/** Short ที่กำลังเลือกอยู่ของแต่ละหัวข้อ สลับหัวข้อไปมาแล้วที่แก้ไว้ไม่หาย */
interface Draft {
  title: string;
  words: Set<string>;
  opening: string | null; // บรรทัดที่ยกมาเปิดคลิป
  headline: string;
  name?: string; // ไม่มี = ตั้งให้เอง
  category?: string; // ไม่มี = เลือกให้เอง · '' = ไม่แยกหมวด
  song?: string | null; // ไม่มี = เลือกให้เอง · null = ไม่ใส่เพลง
  from?: string; // คำที่เลือกมาจากบทพูด
}

const PICKED = 'picked';
const OPTIONS = { tight: true, zoom: true, boxes: true, subscribe: true, broll: false };
const OPTIONS_KEY = 'cutpro.shorts';
const readOptions = (): typeof OPTIONS => {
  try {
    return { ...OPTIONS, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) || '{}') };
  } catch {
    return OPTIONS;
  }
};

// ปิดหน้าต่างแล้วเปิดใหม่ ที่เลือกไว้ยังอยู่ (แยกตามโปรเจกต์)
const kept = new Map<string, { drafts: Record<string, Draft>; current: string }>();

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const songTitle = (name: string) => name.replace(/\.\w+$/, '').replace(/_/g, ' ');
const hasVocals = (folder: string) => /songs|vocal/i.test(folder);
/** ชื่อหัวข้อแบบ "เรื่อง: รายละเอียด" หรือ "เรื่อง · รายละเอียด" แบ่งเป็นสองบรรทัดบนจอ */
const asHeadline = (title: string) => title.replace(/\s*\(\d+\/\d+\)$/, '').replace(/:\s+| · /, '\n');

export const ShortsModal: React.FC<ShortsModalProps> = ({ source, lines: allLines, markers, projectPath, proxyEnabled, picked, waiting, problem, onClose }) => {
  const { items, transcripts, timeline } = source;
  const lines = useMemo(() => allLines.filter((l) => l.items[0].kind === 'word'), [allLines]);
  const topics = useMemo(() => suggestTopics(lines, markers), [lines, markers]);
  const fillers = useMemo(() => cleanFillers(items, transcripts), [items, transcripts]);

  // ---------- Shorts ที่ทำไปแล้ว เพลง และปุ่มติดตาม ----------
  const [library, setLibrary] = useState<Library | null>(null);
  const [error, setError] = useState('');
  const loadLibrary = useCallback(
    () =>
      request('/api/shorts/context', { projectPath })
        .then(setLibrary)
        .catch((err: Error) => {
          setError(`อ่านโฟลเดอร์ Shorts ไม่ได้ ปิดหน้าต่างนี้แล้วเปิดใหม่เพื่อลองอีกครั้ง (${err.message})`);
          setLibrary({ dir: '', shorts: [], lastNumber: 0, categories: [], songs: [], subscribe: null });
        }),
    [projectPath]
  );
  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);
  const made = library?.shorts ?? [];
  const used = useMemo(() => usedWords(source, library?.shorts ?? []), [source, library]);
  const style = useMemo(() => styleOf((library?.shorts ?? []).map((s) => s.project)), [library]);

  // ---------- หัวข้อที่เลือก ----------
  const projectKey = projectPath ?? timeline.sequence.name;
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => {
    const before = kept.get(projectKey)?.drafts ?? {};
    const from = picked.map((w) => w.id).join();
    if (!from || before[PICKED]?.from === from) return before; // เปิดซ้ำด้วยคำชุดเดิม ใช้ที่แก้ไว้ต่อ
    const title = markers.filter((m) => m.time <= picked[0].start + 0.3).sort((x, y) => y.time - x.time)[0]?.label.trim() ?? '';
    return { ...before, [PICKED]: { title, words: new Set(picked.map((w) => w.id)), opening: null, headline: asHeadline(title), from } };
  });
  const [selected, setSelected] = useState<string | null>(() => (picked.length ? PICKED : kept.get(projectKey)?.current ?? null));
  const current = selected && (drafts[selected] || topics.some((t) => t.id === selected)) ? selected : (topics.find((t) => !doneIn(t, used)) ?? topics[0])?.id ?? '';
  const topic = topics.find((t) => t.id === current);
  const draft = useMemo((): Draft => {
    const words = new Set(topic?.lines.flatMap((l) => l.items).map((w) => w.id).filter((id) => !fillers.has(id)));
    return drafts[current] ?? { title: topic?.title ?? '', words, opening: null, headline: markers.length ? asHeadline(topic?.title ?? '') : '' };
  }, [drafts, current, topic, fillers, markers]);
  const change = (patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [current]: { ...draft, ...all[current], ...patch } }));
  useEffect(() => {
    kept.set(projectKey, { drafts, current });
  }, [projectKey, drafts, current]);

  const [options, setOptions] = useState(readOptions);
  const setOption = (patch: Partial<typeof OPTIONS>) => {
    const next = { ...options, ...patch };
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
    setOptions(next);
  };

  // ---------- เพลง ----------
  const songUsedIn = useMemo(() => usedSongs(library?.shorts ?? []), [library]);
  const usedSong = (path: string) => songUsedIn.get(path.normalize('NFC'));
  const songPath = draft.song === undefined ? pickSong(library?.songs ?? [], songUsedIn) : draft.song;
  const [songs, setSongs] = useState<Record<string, Song>>({});
  const loadSong = useCallback(async (path: string): Promise<Song> => {
    const song: Song = await request('/api/shorts/song', { path });
    setSongs((all) => ({ ...all, [path]: song }));
    return song;
  }, []);
  useEffect(() => {
    if (songPath && !songs[songPath]) loadSong(songPath).catch((err: Error) => setError(`เปิดเพลงไม่ได้: ${err.message}`));
  }, [songPath, songs, loadSong]);

  // ---------- Short ที่จะได้ ----------
  const plan = useMemo(() => {
    const chosen = lines.filter((l) => l.items.some((w) => draft.words.has(w.id)));
    const opening = chosen.findIndex((l) => l.id === draft.opening);
    const first = new Set(opening > 0 ? chosen[opening].items.map((w) => w.id).filter((id) => draft.words.has(id)) : []);
    const rest = new Set([...draft.words].filter((id) => !first.has(id)));
    return planShort(source, [first, rest], options.tight);
  }, [source, lines, draft.words, draft.opening, options.tight]);
  const title = draft.title || draft.headline.split('\n')[0];
  const name = draft.name ?? nextName(made, library?.lastNumber ?? 0, title, topic && doneIn(topic, used));
  const category = draft.category ?? (library ? pickCategory(library, name, title) : '');
  const folder = [library?.dir, category].filter(Boolean).join('/');
  const build = (song: Song | null) =>
    buildShort(source, markers, plan, {
      name,
      headline: draft.headline,
      style,
      zoom: options.zoom,
      boxes: options.boxes,
      broll: options.broll,
      song,
      subscribe: options.subscribe ? library?.subscribe : null,
    });
  const song = songPath ? songs[songPath] ?? null : null;
  const project = useMemo(
    () => (plan.sections.length ? steady(build(song)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, markers, plan, draft.headline, style, options, song, library]
  );
  const seconds = project ? Math.max(...project.clips.map(endOf)) : 0;
  const soft = project !== null && project.clips.some((c) => c.trackId === 'v1' && isLowResCrop(project.assets[c.assetId], project.sequence));

  // ---------- บทพูด ----------
  const listRef = useRef<HTMLDivElement>(null);
  const topicsRef = useRef<HTMLElement>(null);
  const [seek, setSeek] = useState<{ time: number } | null>(null);
  const lastLine = useRef(0);
  const wordsOf = (l: SpokenLine) => l.items.map((w) => w.id);
  const onListClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('[data-line]');
    if (!row) return;
    const number = Number(row.dataset.line);
    const line = lines[number];
    const isOn = line.items.some((w) => draft.words.has(w.id));
    if (target.closest('[data-open]')) return change({ opening: draft.opening === line.id ? null : line.id });
    if (target.closest('[data-play]') && isOn) return playFrom(line);
    const word = target.closest<HTMLElement>('[data-w]')?.dataset.w;
    const words = new Set(draft.words);
    if (isOn && word !== undefined && !e.shiftKey) {
      const { id } = line.items[Number(word)];
      if (!words.delete(id)) words.add(id);
    } else {
      const [from, to] = e.shiftKey ? [Math.min(lastLine.current, number), Math.max(lastLine.current, number)] : [number, number];
      for (const id of lines.slice(from, to + 1).flatMap(wordsOf)) {
        if (isOn) words.delete(id);
        else if (!fillers.has(id)) words.add(id);
      }
      lastLine.current = number;
    }
    change({ words, ...(lines.some((l) => l.id === draft.opening && l.items.some((w) => words.has(w.id))) ? {} : { opening: null }) });
  };
  useEffect(() => {
    const at = lines.findIndex((l) => l.items.some((w) => draft.words.has(w.id)));
    lastLine.current = Math.max(0, at);
    const show = () => listRef.current?.querySelector(`[data-line="${at}"]`)?.scrollIntoView({ block: 'start' });
    show();
    topicsRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
    const again = requestAnimationFrame(show); // รอบแรกบรรทัดที่อยู่นอกจอยังใช้ความสูงโดยประมาณ
    return () => cancelAnimationFrame(again);
    // เลื่อนเฉพาะตอนเปลี่ยนหัวข้อ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, library === null, waiting === null]);

  /** คำที่ใช้ เรียงตามเวลาในไฟล์ต้นฉบับ ไว้จับคู่กับเวลาใน Short */
  const spoken = useMemo(
    () =>
      lines.flatMap((l, number) =>
        l.items.filter((w) => draft.words.has(w.id)).map((w) => ({ number, assetId: w.clip!.assetId, ...transcripts[w.clip!.assetId]!.words[w.index] }))
      ),
    [lines, draft.words, transcripts]
  );
  const voice = useMemo(() => project?.clips.filter((c) => c.type === 'audio' && transcripts[c.assetId]) ?? [], [project, transcripts]);
  const playFrom = (line: SpokenLine) => {
    const first = spoken.find((w) => w.number === lines.indexOf(line));
    const clip = first && voice.find((c) => c.assetId === first.assetId && c.sourceStart <= first.b && c.sourceStart + c.duration * c.effects.speed > first.a);
    if (clip) setSeek({ time: Math.max(clip.startTime, clip.startTime + (first.a - clip.sourceStart) / clip.effects.speed) });
  };
  const now = useRef<Element | null>(null);
  const onTime = (t: number) => {
    const clip = voice.find((c) => t >= c.startTime && t < endOf(c));
    const at = clip ? clip.sourceStart + (t - clip.startTime) * clip.effects.speed : 0;
    let number = -1;
    for (const w of spoken) if (clip && w.assetId === clip.assetId && w.a <= at + 0.1 && w.b >= at - 0.6) number = w.number;
    const row = number < 0 ? null : listRef.current?.querySelector(`[data-line="${number}"]`) ?? null;
    if (row === now.current) return;
    now.current?.removeAttribute('data-now');
    row?.setAttribute('data-now', '');
    now.current = row;
  };

  // ---------- พาดหัวจาก AI ----------
  const [ideas, setIdeas] = useState<Record<string, string[]>>({});
  const [thinking, setThinking] = useState(false);
  const think = async () => {
    setThinking(true);
    setError('');
    try {
      const said = lines
        .map((l) => lineText({ ...l, items: l.items.filter((w) => draft.words.has(w.id)) }))
        .filter(Boolean);
      const examples = [...new Set(made.map((s) => headlineOf(s.project)?.textStyle?.content).filter(Boolean))];
      const { headlines } = await request('/api/shorts/headlines', { title: draft.title, lines: said, examples });
      setIdeas((all) => ({ ...all, [current]: headlines }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setThinking(false);
    }
  };

  // ---------- สร้างไฟล์ ----------
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState<{ name: string; url: string } | null>(null);
  const create = async () => {
    setCreating(true);
    setError('');
    setResult(null);
    try {
      const data = build(songPath ? songs[songPath] ?? (await loadSong(songPath)) : null);
      const out: { filePath: string; name: string } = await request('/api/shorts/create', { projectPath, name, category, data });
      const url = `/?project=${encodeURIComponent(out.filePath)}`;
      setResult({ name: out.name, url });
      change({ name: out.name.replace(/_v\d+$/, ''), category, song: songPath }); // กดสร้างหัวข้อนี้อีกครั้ง = เวอร์ชันถัดไป หมวดและเพลงเดิม
      window.open(url, '_blank', 'noopener');
      await loadLibrary();
    } catch (err) {
      setError(`สร้างไม่สำเร็จ: ${(err as Error).message}`);
    } finally {
      setCreating(false);
    }
  };

  // ---------- คีย์บอร์ด: ไม่ให้ไปถึงปุ่มลัดของไทม์ไลน์ข้างหลัง ----------
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => rootRef.current?.focus(), []);
  const toggleRef = useRef<() => void>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const typing = (e.target as HTMLElement).closest('textarea, select, button, input:not([type="range"])');
    if (e.key === 'Escape') onClose();
    else if (e.code === 'Space' && !typing) {
      e.preventDefault();
      toggleRef.current?.();
    }
  };

  const chapterAt = useMemo(() => {
    const out = new Map<number, string>();
    for (const m of markers) {
      const at = lines.findIndex((l) => l.items[0].start >= m.time - 0.3);
      if (at >= 0) out.set(at, m.label);
    }
    return out;
  }, [lines, markers]);
  const chosenLines = lines.filter((l) => l.items.some((w) => draft.words.has(w.id))).length;
  const folders = [...new Set(library?.songs.map((s) => s.folder) ?? [])];

  return createPortal(
    <div className="modal-backdrop" ref={rootRef} tabIndex={-1} style={{ outline: 'none' }} onKeyDown={onKeyDown}>
      <div className="modal-card shorts" role="dialog" aria-label="ทำ Shorts จากคลิปยาว">
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Smartphone size={15} /> ทำ Shorts จากคลิปยาว
          </span>
          <button className="btn-icon" onClick={onClose} title="ปิด (Esc) — ที่เลือกไว้ยังอยู่"><X size={16} /></button>
        </div>

        {waiting || !library || !topics.length ? (
          <div className="shorts-wait">
            {waiting || !library ? <Loader2 size={18} className="spin-icon" /> : null}
            {waiting ?? (library ? problem ?? 'คลิปนี้มีคำพูดไม่พอทำ Short' : 'กำลังอ่าน Shorts ที่ทำไว้…')}
          </div>
        ) : (
          <div className="shorts-body">
            <nav className="shorts-topics" ref={topicsRef}>
              {drafts[PICKED] && (
                <TopicButton title={drafts[PICKED].title || 'ช่วงที่เลือก'} meta="เลือกจากบทพูด" active={current === PICKED} onClick={() => setSelected(PICKED)} />
              )}
              {topics.map((t) => (
                <TopicButton
                  key={t.id}
                  title={t.title}
                  meta={`นาทีที่ ${clock(t.lines[0].items[0].start)} · ${Math.round(t.seconds)} วิ`}
                  done={doneIn(t, used)}
                  active={t.id === current}
                  onClick={() => setSelected(t.id)}
                />
              ))}
            </nav>

            <section className="shorts-script">
              <div className="shorts-count">
                <b className={seconds >= 61 ? 'long' : ''}>{Math.floor(seconds)} วิ</b> จาก {chosenLines} บรรทัด
                <span>{seconds >= 61 ? 'ยาวกว่า 60 วิ เอาบางบรรทัดออก' : seconds < 20 ? 'สั้นไป เลือกเพิ่มอีกหน่อย' : ''}</span>
                {current !== PICKED && drafts[current] && (
                  <button className="btn btn-ghost" onClick={() => setDrafts(({ [current]: _changed, ...rest }) => rest)}>เริ่มหัวข้อนี้ใหม่</button>
                )}
              </div>
              <div className="shorts-lines" ref={listRef} onClick={onListClick}>
                {lines.map((line, i) => (
                  <React.Fragment key={line.id}>
                    {chapterAt.has(i) && <h4>{chapterAt.get(i)}</h4>}
                    <ScriptLine
                      line={line}
                      number={i}
                      marks={line.items.map((w) => (draft.words.has(w.id) ? 1 : 0)).join('')}
                      opening={draft.opening === line.id}
                      used={used.get(line.items[line.items.length >> 1].id)}
                    />
                  </React.Fragment>
                ))}
              </div>
            </section>

            <Preview key={current} project={project} proxyEnabled={proxyEnabled} seek={seek} onTime={onTime} toggleRef={toggleRef} />

            <aside className="shorts-settings">
              <div className="shorts-fields">
                <label>
                  พาดหัว
                  <textarea rows={2} value={draft.headline} placeholder="เว้นว่าง = ไม่มีพาดหัว" onChange={(e) => change({ headline: e.target.value })} />
                </label>
                <button className="btn" disabled={thinking || !chosenLines} onClick={think} title="ใช้ AI ในเครื่อง คิดจากบทพูดที่เลือก ตามแนวพาดหัวของ Shorts ที่ทำไว้">
                  {thinking ? <Loader2 size={13} className="spin-icon" /> : <Sparkles size={13} />} ให้ AI เสนอพาดหัว
                </button>
                {ideas[current]?.map((idea) => (
                  <button key={idea} className="shorts-idea" onClick={() => change({ headline: idea })}>{idea}</button>
                ))}
                {ideas[current]?.length === 0 && <small>AI ยังคิดได้ไม่ดีพอ ลองกดอีกครั้งหรือพิมพ์เอง</small>}

                <label>
                  เพลง
                  <select value={songPath ?? ''} onChange={(e) => change({ song: e.target.value || null })}>
                    <option value="">ไม่ใส่เพลง</option>
                    {folders.map((folder) => (
                      <optgroup key={folder} label={`${folderLabel(folder)}${hasVocals(folder) ? ' (มีเสียงร้อง)' : ''}`}>
                        {library.songs.filter((s) => s.folder === folder).map((s) => (
                          <option key={s.path} value={s.path}>
                            {songTitle(s.name)}{usedSong(s.path) ? ` · ใช้แล้วใน ${usedSong(s.path)}` : ''}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>

                <div className="shorts-switches">
                  <Switch on={options.tight} set={(tight) => setOption({ tight })} label="ตัดจังหวะเงียบให้กระชับ" />
                  <Switch on={options.zoom} set={(zoom) => setOption({ zoom })} label="ซูมสลับที่รอยตัด" />
                  <Switch on={options.boxes} set={(boxes) => setOption({ boxes })} label="กล่องตัวเลขจากคลิปยาว" />
                  {library.subscribe && <Switch on={options.subscribe} set={(subscribe) => setOption({ subscribe })} label="ปุ่ม Subscribe 4 วิท้าย" />}
                  <Switch on={options.broll} set={(broll) => setOption({ broll })} label="ภาพแทรกจากคลิปยาว (ครอปกลางภาพ)" />
                </div>

                {library.categories.length > 0 && (
                  <label>
                    หมวด
                    <select value={category} onChange={(e) => change({ category: e.target.value })}>
                      {library.categories.map((c) => (
                        <option key={c} value={c}>{folderLabel(c)}</option>
                      ))}
                      <option value="">ไม่แยกหมวด</option>
                    </select>
                  </label>
                )}
                <label>
                  ชื่อไฟล์
                  <input value={name} onChange={(e) => change({ name: e.target.value })} onBlur={() => !name.trim() && change({ name: undefined })} />
                </label>
                {folder && <small title={folder}>สร้างเป็นไฟล์ใหม่ใน {folder.split('/').slice(-2).join('/')}</small>}
                {soft && <small className="warn">ภาพต้นฉบับเล็กกว่า 4K ครอปเป็น 9:16 แล้วจะไม่คมนัก</small>}
              </div>

              {error && <div className="speech-notice warn"><TriangleAlert size={13} /><span>{error}</span></div>}
              {result && (
                <div className="speech-notice">
                  <span>สร้าง {result.name} แล้ว</span>
                  <a className="btn" href={result.url} target="_blank" rel="noopener"><ExternalLink size={12} /> เปิด</a>
                </div>
              )}
              <button className="btn btn-primary shorts-create" disabled={!project || !library.dir || creating || !name.trim()} onClick={create}>
                {creating ? <Loader2 size={15} className="spin-icon" /> : <Smartphone size={15} />} สร้าง Short
              </button>
            </aside>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

/** id คลิปคงเดิมทุกครั้งที่จัดใหม่ วิดีโอในจอพรีวิวจะได้ไม่โหลดซ้ำทุกตัวอักษรที่พิมพ์ */
const steady = (project: ProjectData): ProjectData => ({
  ...project,
  clips: project.clips.map((c) => ({ ...c, id: `${c.trackId}_${c.assetId || 'text'}_${c.startTime}` })),
});

const TopicButton: React.FC<{ title: string; meta: string; done?: string; active: boolean; onClick: () => void }> = ({ title, meta, done, active, onClick }) => (
  <button className={active ? 'active' : ''} onClick={onClick}>
    {title}
    <small>
      {meta}
      {done && <em>ทำแล้ว · {done}</em>}
    </small>
  </button>
);

const Switch: React.FC<{ on: boolean; set: (on: boolean) => void; label: string }> = ({ on, set, label }) => (
  <label>
    <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> {label}
  </label>
);

const ScriptLine = React.memo<{ line: SpokenLine; number: number; marks: string; opening: boolean; used?: string }>(({ line, number, marks, opening, used }) => {
  const on = marks.includes('1');
  const hasNumber = line.items.some((w) => /\d/.test(w.text));
  return (
    <div className={`shorts-line${on ? ' on' : ''}${opening ? ' opening' : ''}`} data-line={number}>
      <input type="checkbox" checked={on} readOnly aria-label="ใช้บรรทัดนี้" title="⇧ คลิก = เลือกหลายบรรทัด" />
      <button className="speech-time" data-play tabIndex={-1} title={on ? 'เล่นจากบรรทัดนี้' : 'ใช้บรรทัดนี้'}>{clock(line.items[0].start)}</button>
      <p title={on ? 'คลิกคำเพื่อเอาออกหรือใส่กลับ' : undefined}>
        {line.items.map((w, i) => (
          <React.Fragment key={w.id}>
            {i > 0 && (w.start - line.items[i - 1].end > 0.25 || joinWords([line.items[i - 1].text, w.text]).includes(' ')) && ' '}
            <span data-w={i} className={on && marks[i] === '0' ? 'off' : w.flag === 'filler' ? 'filler' : undefined}>{w.text}</span>
          </React.Fragment>
        ))}
        {used && <small title="ใช้ใน Short นี้ไปแล้ว">{used}</small>}
      </p>
      {on && (
        <button className={`shorts-open${opening || hasNumber ? ' show' : ''}`} data-open title="ยกบรรทัดนี้ไปเป็นประโยคแรกของ Short">
          <FastForward size={11} /> {opening ? 'เปิดคลิปด้วยบรรทัดนี้' : 'เปิดคลิป'}
        </button>
      )}
    </div>
  );
});

const FIRST_LOOK = 0.6; // ภาพนิ่งก่อนกดเล่น (พาดหัวขึ้นเต็มแล้ว)

const Preview: React.FC<{
  project: ProjectData | null;
  proxyEnabled: boolean;
  seek: { time: number } | null;
  onTime: (time: number) => void;
  toggleRef: React.RefObject<(() => void) | null>;
}> = ({ project, proxyEnabled, seek, onTime, toggleRef }) => {
  const [playhead, setPlayhead] = useState(FIRST_LOOK);
  const [playing, setPlaying] = useState(false);
  const total = project ? Math.max(...project.clips.map(endOf)) : 0;
  const at = Math.min(playhead, Math.max(0, total - 0.01));

  const firstSeek = useRef(seek);
  useEffect(() => {
    if (!seek || seek === firstSeek.current) return;
    setPlayhead(seek.time);
    setPlaying(true);
  }, [seek]);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const passed = (now - last) / 1000;
      last = now;
      setPlayhead((t) => Math.min(total, t + passed));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, total]);
  useEffect(() => {
    if (playing && playhead >= total) setPlaying(false);
  }, [playing, playhead, total]);
  useEffect(() => onTime(at));

  const toggle = () => {
    if (!playing && (playhead === FIRST_LOOK || playhead >= total - 0.05)) setPlayhead(0);
    setPlaying(!playing);
  };
  useEffect(() => {
    toggleRef.current = toggle;
  });

  return (
    <section className="shorts-preview">
      {project && (
        <PreviewScreen
          sequence={project.sequence}
          tracks={project.tracks}
          clips={project.clips}
          assets={project.assets}
          playhead={at}
          timelineDuration={total}
          isPlaying={playing}
          proxyEnabled={proxyEnabled}
        />
      )}
      <div className="shorts-transport">
        <button className="btn-icon" disabled={!project} onClick={toggle} title="เล่น / หยุด (Space)">{playing ? <Pause size={16} /> : <Play size={16} />}</button>
        <input
          type="range"
          min={0}
          max={total}
          step={0.01}
          value={at}
          aria-label="ตำแหน่งในพรีวิว"
          onChange={(e) => {
            setPlaying(false);
            setPlayhead(Number(e.target.value));
          }}
        />
        <span>{clock(at)} / {clock(total)}</span>
      </div>
    </section>
  );
};
