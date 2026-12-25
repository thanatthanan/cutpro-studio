import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Loader2, MessageSquareText, Pause, Play, Search, X } from 'lucide-react';
import type { MediaAsset, SequenceSettings, TimelineClip, Track } from '../types/editor';
import { cutaways, hasRoom, isSoundOf, paceOf, spansFor, speaks, startAt, themeOf, timeOf, withSound, type Placement, type Shot, type SpokenText } from '../utils/shots';
import { isLibraryFile } from '../utils/transcript';
import { useSpoken } from '../utils/useSpoken';
import { request } from '../utils/useTranscripts';

export type ShotMode = 'search' | 'speech' | 'replace';

interface ShotFinderProps {
  mode: ShotMode;
  onMode: (mode: ShotMode) => void;
  clips: TimelineClip[];
  tracks: Track[];
  assets: Record<string, MediaAsset>;
  sequence: SequenceSettings;
  playhead: number;
  /** คลิปวิดีโอที่เลือกอยู่บนไทม์ไลน์ (เลือกคลิปเดียว) */
  selected: TimelineClip | null;
  onSeek: (time: number) => void;
  /** ดึงไฟล์เข้าโปรเจกต์ */
  onFetch: (paths: string[]) => Promise<Map<string, MediaAsset>>;
  /** วางภาพแทรก → id ของคลิปที่วาง */
  onPlace: (shots: Placement[]) => string[];
  /** ใส่ช็อตใหม่ในคลิปเดิม · before = คลิปก่อนเปลี่ยน · shot ว่าง = กลับไปใช้ของเดิม → คลิปหลังเปลี่ยน */
  onReplace: (before: TimelineClip[], shot: { asset: MediaAsset; sourceStart: number } | null) => TimelineClip | null;
  onMessage: (text: string, ms?: number) => void;
}

interface Library {
  total: number;
  read: number;
  usable: number;
  described: number;
  trips: number; // คลิปในโฟลเดอร์ทริป
  heard: number; // คลิปในทริปที่ถอดเสียงรอไว้แล้ว
  current: { kind: 'read' | 'describe' | 'listen'; name: string } | null;
  offline: boolean;
  problem: string | null;
  paused: boolean;
  phone: boolean;
}

const EXAMPLES = ['ชาร์จรถ', 'ขับรถ', 'กางเต็นท์', 'ทำอาหาร', 'นอนในรถ', 'ทะเล', 'หน้าจอรถ', 'ฝนตก', 'พระอาทิตย์ตก'];
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const thaiDate = (d: string) =>
  /^\d{4}-\d\d-\d\d$/.test(d) ? new Date(`${d}T12:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : d;
const percent = (done: number, all: number) => Math.floor((100 * done) / Math.max(1, all));
const plainName = (name: string) => name.replace(/^\d{13}_/, '');
const fileName = (path: string) => plainName(path.slice(path.lastIndexOf('/') + 1));

/** ภาพตัวอย่างหนึ่งช็อต: เลื่อนเมาส์ซ้ายขวาเพื่อดูช่วงอื่นของคลิป */
const ShotCard: React.FC<{
  shot: Shot;
  active?: boolean;
  busy?: boolean;
  /** ป้ายบนภาพ เช่น ใช้แล้ว */
  note?: string | false;
  small?: boolean;
  /** frame = ภาพที่ชี้อยู่ตอนคลิก */
  onPick: (shot: Shot, frame: number) => void;
}> = ({ shot, active, busy, note, small, onPick }) => {
  const [hover, setHover] = useState<number | null>(null);
  const frame = hover ?? shot.frame;
  return (
    <button
      type="button"
      className={`shot-card ${active ? 'active' : ''} ${small ? 'small' : ''}`}
      onMouseMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const x = Math.max(0, Math.min(0.999, (e.clientX - box.left) / box.width));
        setHover(Math.floor(x * shot.times.length));
      }}
      onMouseLeave={() => setHover(null)}
      onClick={() => onPick(shot, frame)}
      title={`${shot.title} · ${shot.name}\nเลื่อนเมาส์ซ้ายขวาเพื่อดูช่วงอื่นของคลิป`}
    >
      <span className="shot-picture">
        <img src={`/api/shots/thumb/${shot.key}-${frame}.jpg`} alt="" loading="lazy" draggable={false} />
        {hover !== null && shot.times.length > 1 && <i style={{ left: `${(100 * (frame + 0.5)) / shot.times.length}%` }} />}
        <em>{hover === null ? clock(shot.duration) : `${clock(shot.times[frame])} / ${clock(shot.duration)}`}</em>
        {note && <b>{note}</b>}
        {busy && <Loader2 className="shot-busy spin-icon" size={20} />}
        {active && !busy && <Check className="shot-check" size={14} />}
      </span>
      {!small && (
        <span className="shot-name">
          {shot.title}
          <small>{thaiDate(shot.date)}</small>
        </span>
      )}
    </button>
  );
};

export const ShotFinder: React.FC<ShotFinderProps> = (props) => {
  const { mode, onMode, clips, tracks, assets, onMessage } = props;
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const check = async () => {
      const now: Library | null = await request('/api/shots/status').catch(() => null);
      if (stopped) return;
      setFailed(!now);
      if (now) setLibrary(now);
      timer = window.setTimeout(check, now && !now.current ? 15000 : 4000);
    };
    void check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  const change = async (patch: { paused?: boolean; phone?: boolean }) => {
    try {
      setLibrary(await request('/api/shots/settings', patch));
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  /** ช่วงของไฟล์ที่อยู่บนไทม์ไลน์แล้ว */
  const onTimeline = useMemo(
    () =>
      clips.flatMap((c) => {
        const a = assets[c.assetId];
        if (c.type !== 'video' || !a || isLibraryFile(a)) return [];
        return [{ name: fileName(a.path), from: c.sourceStart, to: c.sourceStart + c.duration * (c.effects.speed || 1) }];
      }),
    [clips, assets]
  );
  const usedNames = useMemo(() => new Set(onTimeline.map((r) => r.name)), [onTimeline]);
  const spoken = useSpoken(clips, tracks, assets);
  const shared: ModeProps = { ...props, onTimeline, usedNames, spoken };

  const empty = library && !library.usable;
  return (
    <div className="shot-finder">
      <div className="shot-modes">
        {(
          [
            ['search', Search, 'ค้นด้วยคำ'],
            ['speech', MessageSquareText, 'จากคำพูด'],
            ['replace', ArrowLeftRight, 'เปลี่ยนช็อต'],
          ] as const
        ).map(([id, Icon, label]) => (
          <button key={id} className={`nas-chip ${mode === id ? 'active' : ''}`} onClick={() => onMode(id)}>
            <Icon size={12} />
            {label}
          </button>
        ))}
      </div>

      {empty ? (
        <div className="shot-note">
          {library.offline ? 'ยังเชื่อมต่อ NAS ไม่ได้' : 'กำลังอ่านคลิปดิบใน NAS ครั้งแรก เปิดแอปทิ้งไว้ได้เลย'}
          <br />
          อ่านแล้ว {library.read.toLocaleString()} จาก {library.total.toLocaleString()} คลิป
        </div>
      ) : mode === 'search' ? (
        <SearchShots {...shared} />
      ) : mode === 'speech' ? (
        <SpeechShots {...shared} />
      ) : (
        <ReplaceShot {...shared} />
      )}

      <div className="shot-status">
        {failed ? (
          <span>คลังช็อตยังไม่ตอบ กำลังลองใหม่…</span>
        ) : library ? (
          <>
            <span title={library.current ? library.current.name : library.problem ?? undefined}>
              {library.read < library.total ? `อ่านคลิปแล้ว ${library.read.toLocaleString()} / ${library.total.toLocaleString()}` : `คลังช็อต ${library.usable.toLocaleString()} คลิป`}
              {library.described < library.usable && ` · AI ดูภาพแล้ว ${percent(library.described, library.usable)}%`}
              {library.heard < library.trips && ` · ถอดเสียงทริปแล้ว ${percent(library.heard, library.trips)}%`}
              {library.offline ? ' · NAS ไม่ได้เชื่อมต่อ' : library.paused ? ' · หยุดพักอยู่' : library.problem ? ' · มีปัญหา กำลังลองใหม่' : ''}
            </span>
            <label title="ให้ค้นเจอวิดีโอปีนี้และปีที่แล้วจากมือถือที่สำรองไว้ใน NAS (อ่านในเครื่องนี้เท่านั้น)">
              <input type="checkbox" checked={library.phone} onChange={(e) => void change({ phone: e.target.checked })} />
              รวมวิดีโอมือถือ
            </label>
            {(library.read < library.total || library.described < library.usable || library.heard < library.trips || library.paused) && (
              <button className="btn btn-icon" onClick={() => void change({ paused: !library.paused })} title={library.paused ? 'อ่านคลิปต่อ' : 'หยุดอ่านคลิปไว้ก่อน'}>
                {library.paused ? <Play size={12} /> : <Pause size={12} />}
              </button>
            )}
          </>
        ) : (
          <span>กำลังเปิดคลังช็อต…</span>
        )}
      </div>
    </div>
  );
};

type ModeProps = ShotFinderProps & {
  /** ช่วงของไฟล์ที่อยู่บนไทม์ไลน์แล้ว */
  onTimeline: { name: string; from: number; to: number }[];
  usedNames: Set<string>;
  spoken: ReturnType<typeof useSpoken>;
};

/** เปลี่ยนภาพของคลิปนี้แล้วเสียงพูดจะหาย: พูดอยู่ หรือยังถอดเสียงไม่เสร็จจึงยังไม่รู้ */
const voiceIn = (clip: TimelineClip, { voice, lines, pending }: ModeProps['spoken']) =>
  speaks(clip, lines) ? 'speaks' : voice.some((v) => pending.has(v.assetId) && isSoundOf(v, clip)) ? 'unheard' : null;

// ---------- ค้นด้วยคำ ----------

// จำผลค้นไว้ ออกไปแท็บอื่นแล้วกลับมายังอยู่
const NOTHING = { text: '', shots: [] as Shot[], unknown: [] as string[], asked: false };
let lastSearch = NOTHING;

const SearchShots: React.FC<ModeProps> = ({ sequence, playhead, selected, usedNames, clips, assets, spoken, onFetch, onPlace, onReplace, onMessage }) => {
  const [text, setText] = useState(lastSearch.text);
  const [found, setFound] = useState(lastSearch);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<{ shot: Shot; start: number } | null>(null);
  const [working, setWorking] = useState(false);
  const { length } = paceOf(sequence);
  const vertical = sequence.height > sequence.width;

  useEffect(() => {
    const words = text.trim();
    // ได้ผลจากพจนานุกรมแล้ว เหลือคำที่ไม่รู้จัก: รอให้พิมพ์จบก่อน ค่อยถาม AI ในเครื่อง
    const ask = words === found.text;
    if (ask && (found.asked || !found.unknown.length)) return setSearching(false);
    if (!words) {
      setSearching(false);
      lastSearch = NOTHING;
      setFound(lastSearch);
      setPicked(null);
      return;
    }
    let stale = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const { shots, unknown } = await request('/api/shots/search', { text: words, length, vertical, ask });
        if (stale) return;
        lastSearch = { text: words, shots, unknown, asked: ask };
        setFound(lastSearch);
        if (!ask) setPicked(null);
      } catch (err) {
        if (!stale) onMessage((err as Error).message);
      } finally {
        if (!stale) setSearching(false);
      }
    }, ask ? 900 : 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text, found, length, vertical, onMessage]);

  const target = selected && assets[selected.assetId] ? selected : null;
  const use = async (how: 'place' | 'replace' | 'keep') => {
    if (!picked) return;
    setWorking(true);
    try {
      const asset = (await onFetch([picked.shot.path])).get(picked.shot.path);
      if (!asset) throw new Error('เปิดไฟล์นี้ไม่ได้ อาจถูกย้ายหรือ NAS ไม่ได้เชื่อมต่อ');
      const placed = { asset, sourceStart: picked.start };
      if (how === 'place') onPlace([{ ...placed, start: playhead, duration: Math.min(length, asset.duration) }]);
      else if (how === 'replace' && target) {
        const need = target.duration * (target.effects.speed || 1);
        if (asset.duration < need - 0.05) throw new Error(`คลิปนี้ยาวแค่ ${asset.duration.toFixed(1)} วินาที สั้นกว่าช็อตเดิม`);
        if (voiceIn(target, spoken)) onPlace([{ ...placed, start: target.startTime, duration: target.duration }]);
        else onReplace(withSound(target, clips), placed);
      } else onMessage(`เก็บ "${picked.shot.name}" ไว้ใน Project แล้ว`);
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setWorking(false);
    }
  };

  return (
    <>
      <div className="shot-search">
        <input className="bin-search" value={text} onChange={(e) => setText(e.target.value)} placeholder="พิมพ์สิ่งที่อยากเห็น เช่น ชาร์จรถ, ทะเลตอนเย็น" autoFocus />
        {searching ? <Loader2 className="spin-icon" size={14} /> : text && <X size={14} onClick={() => setText('')} role="button" aria-label="ล้างคำค้น" />}
      </div>
      <div className="shot-results">
        {!found.text ? (
          <div className="shot-examples">
            {EXAMPLES.map((w) => (
              <button key={w} className="nas-chip" onClick={() => setText(w)}>
                {w}
              </button>
            ))}
            <p>ค้นได้ทั้งสิ่งที่เห็นในภาพ ชื่อทริป สถานที่ และตัวหนังสือในภาพ พิมพ์หลายคำพร้อมกันได้</p>
          </div>
        ) : (
          <>
            {found.unknown.length > 0 && (
              <div className="shot-note">
                {found.asked ? 'ไม่พบ' : 'กำลังหา'} “{found.unknown.join(' ')}” ในคลัง{found.shots.length ? ' แสดงผลจากคำที่เหลือ' : ''}
              </div>
            )}
            {!found.shots.length && !found.unknown.length && !searching && <div className="shot-note">ไม่พบช็อตที่ตรงกับ “{found.text}”</div>}
            <div className="shot-grid">
              {found.shots.map((shot) => (
                <ShotCard
                  key={shot.id}
                  shot={shot}
                  note={usedNames.has(fileName(shot.path)) && 'ใช้แล้ว'}
                  active={picked?.shot.id === shot.id}
                  onPick={(s, frame) => setPicked({ shot: s, start: startAt(s, frame, length) })}
                />
              ))}
            </div>
          </>
        )}
      </div>
      {picked && (
        <div className="shot-detail">
          <ShotPlayer path={picked.shot.path} start={picked.start} length={Math.min(length, picked.shot.duration)} />
          <div>
            <strong>{picked.shot.title}</strong>
            <small>
              {thaiDate(picked.shot.date)} · {picked.shot.name} · เริ่มที่ {clock(picked.start)}
            </small>
            <div className="shot-actions">
              <button className="btn btn-primary" disabled={working} onClick={() => void use('place')}>
                วางที่หัวอ่าน
              </button>
              <button className="btn" disabled={working || !target} onClick={() => void use('replace')} title={target ? undefined : 'คลิกช็อตบนไทม์ไลน์ที่อยากเปลี่ยนก่อน'}>
                แทนช็อตที่เลือก
              </button>
              <button className="btn" disabled={working} onClick={() => void use('keep')}>
                เก็บไว้ใน Project
              </button>
              {working && <Loader2 className="spin-icon" size={14} />}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

/** เล่นช่วงที่จะใช้วนไป ไม่มีเสียง */
const ShotPlayer: React.FC<{ path: string; start: number; length: number }> = ({ path, start, length }) => {
  const ref = useRef<HTMLVideoElement>(null);
  const url = `/api/media?path=${encodeURIComponent(path)}`;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = start;
    void v.play().catch(() => {});
  }, [url, start]);
  return (
    <video
      ref={ref}
      src={url}
      muted
      playsInline
      preload="metadata"
      onLoadedMetadata={(e) => {
        e.currentTarget.currentTime = start;
        void e.currentTarget.play().catch(() => {});
      }}
      onTimeUpdate={(e) => {
        if (e.currentTarget.currentTime >= start + length) e.currentTarget.currentTime = start;
      }}
    />
  );
};

// ---------- จากคำพูด ----------

interface Spot {
  line: SpokenText;
  /** ประโยคนี้ไม่มีคำที่เห็นเป็นภาพ จึงใช้ภาพของเรื่องนี้แทน */
  topic: string | null;
  shots: Shot[];
  /** ช็อตที่เลือก (null = ไม่ใส่ภาพตรงนี้) และภาพที่เลือกในช็อตนั้น */
  chosen: { id: string; frame: number } | null;
  /** คลิปที่วางไปแล้ว: ซ่อนจุดนี้ไว้จนกว่าจะกด Undo */
  placed?: string;
}

// จำที่เสนอและเลือกไว้ ไปปรับคลิปที่แท็บอื่นแล้วกลับมาทำต่อได้
let lastSpots: Spot[] = [];

const SpeechShots: React.FC<ModeProps> = (props) => {
  const { clips, tracks, assets, sequence, playhead, onTimeline, usedNames, onSeek, onFetch, onPlace, onMessage } = props;
  const { voice, lines, pending } = props.spoken;
  const [spots, setSpots] = useState(lastSpots);
  const [working, setWorking] = useState<'think' | 'place' | null>(null);
  const { length, gap } = paceOf(sequence);
  useEffect(() => {
    lastSpots = spots;
  }, [spots]);

  const suggest = async () => {
    setWorking('think');
    try {
      const there = cutaways({ clips, tracks, assets, sequence });
      const speaking = [...new Set(voice.map((c) => fileName(assets[c.assetId].path)))].map((name) => ({ name }));
      const { lines: found }: { lines: (Pick<Spot, 'topic' | 'shots'> & { id: string })[] } = await request('/api/shots/plan', {
        theme: themeOf(sequence, clips),
        lines: lines
          .filter((l) => !l.retake)
          .map((l) => ({ id: l.id, text: l.text, start: l.start, covered: !hasRoom(l, there, length) })),
        gap,
        length,
        vertical: sequence.height > sequence.width,
        avoid: [...speaking, ...onTimeline],
      });
      const byId = new Map(lines.map((l) => [l.id, l]));
      setSpots(found.map(({ id, topic, shots }) => ({ line: byId.get(id)!, topic, shots, chosen: { id: shots[0].id, frame: shots[0].frame } })));
      if (!found.length) onMessage('ยังไม่พบช็อตที่ตรงกับคำพูดในคลิปนี้');
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setWorking(null);
    }
  };

  const ready = useMemo(() => {
    const now = new Set(lines.map((l) => l.id));
    const there = new Set(clips.map((c) => c.id));
    // ประโยคที่ตัดออกไปหลังจากเสนอแล้ว หรือของโปรเจกต์ก่อนหน้า ไม่อยู่แล้ว
    return spots.filter((s) => now.has(s.line.id) && !(s.placed && there.has(s.placed)));
  }, [spots, lines, clips]);
  const chosen = ready.filter((s) => s.chosen);
  const pathOf = (s: Spot) => s.shots.find((x) => x.id === s.chosen?.id)?.path;
  /** คลิปนี้เลือกไว้ที่จุดอื่นแล้ว */
  const elsewhere = (spot: Spot, shot: Shot) => chosen.some((s) => s !== spot && pathOf(s) === shot.path);

  const place = async () => {
    setWorking('place');
    try {
      const picks = chosen.map((s) => ({ ...s, shot: s.shots.find((x) => x.id === s.chosen!.id)! }));
      const got = await onFetch([...new Set(picks.map((p) => p.shot.path))]);
      const timing = spansFor(picks.map((p) => ({ line: p.line, at: p.shot.at })), lines, length, cutaways({ clips, tracks, assets, sequence }));
      const shots = picks.flatMap((p, i): (Placement & { lineId: string })[] => {
        const asset = got.get(p.shot.path);
        const { start, end } = timing[i];
        const duration = Math.min(end - start, asset?.duration ?? 0);
        const sourceStart = startAt(p.shot, p.chosen!.frame, duration);
        return asset && duration > 0.5 ? [{ asset, start, duration, sourceStart, lineId: p.line.id }] : [];
      });
      if (!shots.length) throw new Error('เปิดไฟล์ไม่ได้ NAS อาจไม่ได้เชื่อมต่อ');
      const ids = onPlace(shots);
      const placed = new Map(shots.map((s, i) => [s.lineId, ids[i]]));
      setSpots((prev) => prev.map((s) => (placed.has(s.line.id) ? { ...s, placed: placed.get(s.line.id) } : s)));
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setWorking(null);
    }
  };

  const pick = (spot: Spot, shot: Shot, frame: number) => {
    const same = spot.chosen?.id === shot.id && spot.chosen.frame === frame;
    setSpots((prev) => prev.map((s) => (s.line.id === spot.line.id ? { ...s, chosen: same ? null : { id: shot.id, frame } } : s)));
    onSeek(timeOf(spot.line, shot.at));
  };

  // เลื่อนรายการตามหัวอ่าน
  const listRef = useRef<HTMLDivElement>(null);
  const nowId = [...ready].reverse().find((s) => s.line.start <= playhead + 0.05)?.line.id;
  useEffect(() => {
    const el = listRef.current;
    if (nowId && el && !el.matches(':hover')) el.querySelector(`[data-line="${CSS.escape(nowId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [nowId]);

  if (!voice.length) return <div className="shot-note">ยังไม่มีเสียงพูดบนไทม์ไลน์</div>;
  if (pending.size && !lines.length)
    return (
      <div className="shot-note">
        <Loader2 className="spin-icon" size={14} /> กำลังถอดเสียงพูด…
      </div>
    );
  return (
    <>
      <div className="shot-search">
        <button className="btn btn-primary" disabled={Boolean(working) || !lines.length} onClick={() => void suggest()}>
          {working === 'think' && <Loader2 className="spin-icon" size={13} />}
          {ready.length ? 'เสนอใหม่' : 'เสนอภาพแทรกทั้งคลิป'}
        </button>
        <span>{ready.length ? `${ready.length} จุด · เลือกไว้ ${chosen.length}` : 'ดูจากคำพูด แล้วหาช็อตที่ตรงให้ทีละจุด ยังไม่วางจนกว่าจะกด'}</span>
      </div>
      <div className="shot-results" ref={listRef}>
        {ready.map((spot) => (
          <div key={spot.line.id} data-line={spot.line.id} className={`shot-line ${spot.line.id === nowId ? 'now' : ''} ${spot.chosen ? '' : 'off'}`}>
            <p onClick={() => onSeek(spot.line.start)}>
              <time>{clock(spot.line.start)}</time>
              <Highlighted text={spot.line.text} word={spot.shots.find((s) => s.id === spot.chosen?.id)?.word ?? spot.shots[0].word} />
              {spot.topic && <small>ภาพเรื่อง “{spot.topic}”</small>}
            </p>
            <div className="shot-row">
              {spot.shots.map((shot) => (
                <ShotCard
                  key={shot.id}
                  small
                  shot={spot.chosen?.id === shot.id ? { ...shot, frame: spot.chosen.frame } : shot}
                  active={spot.chosen?.id === shot.id}
                  note={usedNames.has(fileName(shot.path)) ? 'ใช้แล้ว' : elsewhere(spot, shot) && 'เลือกแล้ว'}
                  onPick={(s, frame) => pick(spot, shot, frame)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {chosen.length > 0 && (
        <div className="shot-place">
          <button className="btn btn-primary" disabled={Boolean(working)} onClick={() => void place()}>
            {working === 'place' && <Loader2 className="spin-icon" size={13} />}
            วางภาพแทรก {chosen.length} จุด
          </button>
          <span>กดภาพที่เลือกอยู่อีกครั้งเพื่อข้ามจุดนั้น · วางแล้วกด ⌘Z ย้อนได้ในครั้งเดียว</span>
        </div>
      )}
    </>
  );
};

/** ประโยค โดยเน้นคำที่ทำให้เสนอภาพนี้ */
const Highlighted: React.FC<{ text: string; word: string | null }> = ({ text, word }) => {
  const at = word ? text.toLowerCase().indexOf(word) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + word!.length)}</mark>
      {text.slice(at + word!.length)}
    </>
  );
};

// ---------- เปลี่ยนช็อต ----------

const ReplaceShot: React.FC<ModeProps> = ({ clips, assets, sequence, selected, playhead, usedNames, onTimeline, spoken, onSeek, onFetch, onPlace, onReplace, onMessage }) => {
  const [state, setState] = useState<{
    /** คลิปตอนที่เลือก สำหรับกลับไปใช้ของเดิม */
    original: TimelineClip[];
    shots: Shot[] | null;
    /** เปลี่ยนครั้งล่าสุด: ช็อตไหน จากคลิปอะไร ได้คลิปอะไร */
    last: { shot: string; before: TimelineClip[]; after: TimelineClip } | null;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const target = selected && assets[selected.assetId] && !isLibraryFile(assets[selected.assetId]) ? selected : null;

  // หาครั้งเดียวต่อคลิปที่เลือก ไม่หาใหม่ทุกครั้งที่ไทม์ไลน์ขยับ
  const now = { target, clips, assets, sequence, lines: spoken.lines, onTimeline };
  const latest = useRef(now);
  latest.current = now;
  const targetId = target?.id ?? null;
  useEffect(() => {
    const { target: clip, clips: all, assets: files, sequence: frame, lines, onTimeline: used } = latest.current;
    if (!clip) return setState(null);
    const asset = files[clip.assetId];
    const need = clip.duration * (clip.effects.speed || 1);
    const end = clip.startTime + clip.duration;
    let stale = false;
    setState({ original: withSound(clip, all), shots: null, last: null });
    request('/api/shots/instead', {
      clip: { path: asset.path, size: asset.size },
      t: clip.sourceStart + need / 2,
      text: lines.filter((l) => l.start < end && l.end > clip.startTime).map((l) => l.text).join(' '),
      length: need,
      vertical: frame.height > frame.width,
      avoid: used,
    })
      .then(({ shots }) => !stale && setState((s) => s && { ...s, shots }))
      .catch((err) => {
        if (stale) return;
        setState((s) => s && { ...s, shots: [] });
        onMessage(err.message);
      });
    return () => {
      stale = true;
    };
  }, [targetId, round, onMessage]);

  if (!target || !state) return <div className="shot-note">คลิกช็อตบนไทม์ไลน์ที่อยากเปลี่ยน แล้วจะหาช็อตแบบเดียวกันมาให้เลือก</div>;

  const length = target.duration * (target.effects.speed || 1);
  const talking = voiceIn(target, spoken);
  const swap = async (shot: Shot, frame: number) => {
    setBusy(shot.id);
    try {
      const asset = (await onFetch([shot.path])).get(shot.path);
      if (!asset) throw new Error('เปิดไฟล์นี้ไม่ได้ อาจถูกย้ายหรือ NAS ไม่ได้เชื่อมต่อ');
      const sourceStart = startAt(shot, frame, length);
      // ให้เห็นช็อตใหม่ในจอพรีวิวทันที
      if (playhead < target.startTime || playhead >= target.startTime + target.duration) onSeek(target.startTime + target.duration * 0.3);
      if (talking) return void onPlace([{ asset, start: target.startTime, duration: target.duration, sourceStart }]);
      // กดลองหลายช็อต: เริ่มจากคลิปก่อนเปลี่ยนทุกครั้ง ค่าที่ตั้งไว้จะได้ไม่เพี้ยนสะสม · ถ้าแก้คลิปหลังเปลี่ยน ใช้ตามที่แก้
      const { last } = state;
      const before = last && JSON.stringify(last.after) === JSON.stringify(target) ? last.before : withSound(target, clips);
      const after = onReplace(before, { asset, sourceStart });
      if (after) setState((s) => s && { ...s, last: { shot: shot.id, before, after } });
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const [first] = state.original;
  const shown = state.last && state.last.after.assetId === target.assetId ? state.last.shot : null;
  // ขยับหรือตัดคลิปไปแล้ว วางของเดิมกลับจะทับคลิปข้าง ๆ: ใช้ Undo แทน
  const canReturn = shown && first.startTime === target.startTime && first.duration === target.duration && first.trackId === target.trackId;
  return (
    <>
      <div className="shot-search">
        <span>
          {talking === 'speaks'
            ? 'ช็อตนี้มีเสียงพูด กดภาพเพื่อวางทับ เสียงเดิมอยู่ครบ'
            : talking
              ? 'ยังฟังเสียงในช็อตนี้ไม่เสร็จ กดภาพเพื่อวางทับ เสียงเดิมอยู่ครบ'
              : 'กดภาพเพื่อเปลี่ยนได้ทันที'}{' '}
          · <strong>{plainName(assets[first.assetId]?.name ?? '')}</strong> {target.duration.toFixed(1)} วิ
        </span>
        <button className="btn" onClick={() => setRound((n) => n + 1)} title="หาใหม่จากช็อตที่อยู่บนไทม์ไลน์ตอนนี้">
          หาใหม่
        </button>
      </div>
      <div className="shot-results">
        {!state.shots ? (
          <div className="shot-note">
            <Loader2 className="spin-icon" size={14} /> กำลังหาช็อตที่คล้ายกัน…
          </div>
        ) : (
          <>
            {!state.shots.length && <div className="shot-note">ไม่พบช็อตที่ใกล้เคียงและยาวพอ</div>}
            <div className="shot-grid">
              {state.shots.map((shot) => (
                <ShotCard
                  key={shot.id}
                  shot={shot}
                  busy={busy === shot.id}
                  active={shown === shot.id}
                  note={usedNames.has(fileName(shot.path)) && shown !== shot.id && 'ใช้แล้ว'}
                  onPick={(s, frame) => !busy && void swap(s, frame)}
                />
              ))}
            </div>
            {canReturn && (
              <button
                className="btn shot-undo"
                disabled={Boolean(busy)}
                onClick={() => {
                  onReplace(state.original, null);
                  setState((s) => s && { ...s, last: null });
                }}
              >
                กลับไปใช้ช็อตเดิม
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
};
