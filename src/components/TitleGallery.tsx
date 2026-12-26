// แท็บ "ข้อความ": พิมพ์ข้อความ แล้วเลือกแบบจากภาพตัวอย่างที่เป็นข้อความของตัวเอง
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Plus, Sliders, Trash2 } from 'lucide-react';
import type { Frame } from '../../shared/titleScene.mjs';
import { TITLE_GROUPS, TITLE_TEMPLATES, fontsOf } from '../../shared/titleTemplates.mjs';
import type { TextStyle, TimelineClip } from '../types/editor';
import { deleteTextPreset, useTextPresets } from '../utils/textPresets';
import { fetchSystemFonts } from '../utils/textStyle';
import { MINE, TitleLook, dressTitles, lookOfPreset, ownText } from '../utils/titles';
import { TitleThumb } from './TitleView';

interface TitleGalleryProps {
  frame: Frame;
  /** ข้อความที่เลือกอยู่บนไทม์ไลน์ */
  selected: TimelineClip[];
  /** ซับบรรทัดอื่นบนแทร็กเดียวกับข้อความที่เลือก */
  otherSubtitles: TimelineClip[];
  /** เพิ่มข้อความใหม่ที่หัวอ่าน · content '' = ใช้ข้อความตัวอย่างของแบบนั้น */
  onAdd: (look: TitleLook, content: string) => void;
  /** เปลี่ยนหน้าตาของข้อความที่เลือก */
  onDress: (look: TitleLook) => void;
  onUpdateText: (clipId: string, patch: Partial<TextStyle>) => void;
  onCaptureHistory: () => void;
  onMatchSubtitles: (modelId: string, subtitleIds: string[]) => void;
  onOpenDetails: () => void;
}

const ALL = 'all';
const last = { group: ALL, draft: '' }; // จำไว้ให้ตอนกลับมาที่แท็บนี้

const Card: React.FC<{ look: TitleLook; content: string; frame: Frame; current: boolean; hint: string; missing: string; onPick: (look: TitleLook) => void }> = React.memo(
  ({ look, content, frame, current, hint, missing, onPick }) => {
    const [over, setOver] = useState(false);
    const text = useCallback(() => dressTitles(look, [content || look.content], frame)[0], [look, content, frame]);
    const lines = look.style.lines?.length ?? 0;
    return (
      <div className={`title-card ${current ? 'active' : ''}`} onMouseEnter={() => setOver(true)} onMouseLeave={() => setOver(false)}>
        <button onClick={() => onPick(look)} title={`${hint}: ${look.name}\nฟอนต์ ${fontsOf(look.style).join(', ') || 'ของระบบ'}${missing ? ` · เครื่องนี้ยังไม่มี ${missing} จึงได้ตัวอักษรของระบบแทน` : ''}${lines > 1 ? `\nแบบนี้จัดไว้ ${lines} บรรทัด กด Enter ในช่องข้อความเพื่อขึ้นบรรทัดใหม่` : ''}`}>
          <span className={look.style.glowEnabled ? 'dark' : undefined}>
            <TitleThumb text={text} frame={frame} playing={over} />
          </span>
          {look.name}
          {lines > 1 && <small> · {lines} บรรทัด</small>}
          {missing && <small> · ไม่มีฟอนต์ {missing}</small>}
        </button>
        {look.group === MINE && (
          <button className="btn-icon" onClick={() => deleteTextPreset(look.id)} title="ลบแบบที่บันทึกไว้นี้">
            <Trash2 size={11} />
          </button>
        )}
      </div>
    );
  }
);

export const TitleGallery: React.FC<TitleGalleryProps> = ({
  frame,
  selected,
  otherSubtitles,
  onAdd,
  onDress,
  onUpdateText,
  onCaptureHistory,
  onMatchSubtitles,
  onOpenDetails,
}) => {
  const presets = useTextPresets();
  const looks = useMemo<TitleLook[]>(() => [...presets.map(lookOfPreset), ...TITLE_TEMPLATES], [presets]);
  const groups = useMemo(
    () => [{ id: ALL, label: 'ทั้งหมด' }, { id: MINE, label: 'ของฉัน' }, ...Object.entries(TITLE_GROUPS).map(([id, label]) => ({ id, label }))]
      .map((g) => ({ ...g, count: g.id === ALL ? looks.length : looks.filter((l) => l.group === g.id).length }))
      .filter((g) => g.count > 0),
    [looks]
  );
  const [group, setGroup] = useState(last.group);
  const [draft, setDraft] = useState(last.draft);
  const [asNewFor, setAsNewFor] = useState(''); // กด "เพิ่มใหม่" ไว้ตอนเลือกข้อความชุดนี้
  const [fonts, setFonts] = useState<Set<string> | null>(null); // ฟอนต์ที่มีในเครื่อง
  useEffect(() => {
    fetchSystemFonts().then((list) => setFonts(new Set(list.map((f) => f.family))), () => {});
  }, []);
  const active = groups.some((g) => g.id === group) ? group : ALL;

  const ids = selected.map((c) => c.id).join();
  const editing = selected.length > 0 && asNewFor !== ids;
  const only = editing && selected.length === 1 ? selected[0] : null;
  const typed = editing ? ownText(selected[0]) : draft.trim();
  const shownContent = useDeferredValue(typed);
  // ขนาดจอเท่าเดิมใช้ object เดิม ภาพตัวอย่างจึงไม่ต้องวาดใหม่ตอนหัวอ่านเดิน
  const screen = useMemo(() => ({ width: frame.width, height: frame.height }), [frame.width, frame.height]);

  const write = (value: string) => {
    if (only) return onUpdateText(only.id, { content: value });
    last.draft = value;
    setDraft(value);
  };
  const pickRef = React.useRef<(look: TitleLook) => void>(() => {});
  pickRef.current = (look) => {
    if (editing) return onDress(look);
    onAdd(look, draft.trim());
    last.draft = '';
    setDraft('');
  };
  const pick = useCallback((look: TitleLook) => pickRef.current(look), []);

  return (
    <div className="title-gallery">
      <div className="title-bar">
        <div>
          <b>{!editing ? 'ข้อความใหม่' : only ? 'ข้อความที่เลือก' : `ข้อความที่เลือก ${selected.length} ชิ้น`}</b>
          {editing ? (
            <>
              <button className="btn" onClick={() => setAsNewFor(ids)} title="พิมพ์และเลือกแบบให้ข้อความอีกชิ้น วางที่หัวอ่าน">
                <Plus size={12} /> เพิ่มใหม่
              </button>
              {only && (
                <button className="btn" onClick={onOpenDetails} title="ฟอนต์ ขนาด สี กรอบ และลูกเล่นของข้อความนี้">
                  <Sliders size={12} /> ปรับละเอียด
                </button>
              )}
            </>
          ) : (
            selected.length > 0 && (
              <button className="btn" onClick={() => setAsNewFor('')}>
                กลับไปแก้ข้อความที่เลือก
              </button>
            )
          )}
        </div>
        {(!editing || only) && (
          <textarea
            rows={2}
            value={only ? only.textStyle?.content ?? '' : draft}
            onFocus={(e) => {
              if (!only) return;
              onCaptureHistory();
              if (!typed) e.target.select(); // ยังเป็นข้อความตัวอย่าง พิมพ์ทับได้เลย
            }}
            onChange={(e) => write(e.target.value)}
            placeholder="พิมพ์ข้อความ แล้วกดแบบที่ชอบด้านล่าง"
          />
        )}
        {only && otherSubtitles.length > 0 && (
          <button className="btn" onClick={() => onMatchSubtitles(only.id, otherSubtitles.map((c) => c.id))} title="แบบ ขนาด และตำแหน่งเหมือนบรรทัดนี้ทุกบรรทัด ข้อความและเวลาคงเดิม">
            ใช้แบบนี้กับซับทุกบรรทัด ({otherSubtitles.length + 1})
          </button>
        )}
      </div>
      <div className="nas-kinds">
        {groups.map((g) => (
          <button
            key={g.id}
            className={`nas-chip ${g.id === active ? 'active' : ''}`}
            aria-pressed={g.id === active}
            onClick={() => {
              last.group = g.id;
              setGroup(g.id);
            }}
          >
            {g.label} <small>{g.count}</small>
          </button>
        ))}
      </div>
      <div className="panel-body title-cards" key={active}>
        {looks
          .filter((l) => active === ALL || l.group === active)
          .map((l) => (
            <Card
              key={l.id}
              look={l}
              content={shownContent}
              frame={screen}
              current={editing && l.id === selected[0].textStyle?.fromTemplate}
              hint={editing ? 'เปลี่ยนเป็นแบบนี้' : 'เพิ่มที่หัวอ่าน'}
              missing={fonts?.size ? fontsOf(l.style).filter((f) => !fonts.has(f)).join(', ') : ''}
              onPick={pick}
            />
          ))}
      </div>
    </div>
  );
};
