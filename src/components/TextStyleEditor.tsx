import React, { useEffect, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, ChevronRight, Italic, LayoutTemplate, RefreshCw, Strikethrough } from 'lucide-react';
import { LOOPS, MOVES, PIECES, SHAPES, resolveTitle, weightOf, type Frame } from '../../shared/titleScene.mjs';
import type { LineStyle, TextStyle } from '../types/editor';
import { SystemFont, buildFontGroups, fetchSystemFonts } from '../utils/textStyle';
import { forgetMeasures } from '../utils/titlePaint';
import { TitleThumb } from './TitleView';

type SliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
};

interface Props {
  clipId: string;
  txt: TextStyle;
  /** ขนาดของโปรเจกต์ */
  frame: Frame;
  onOpenTitles: () => void;
  onUpdateText: (clipId: string, patch: Partial<TextStyle>) => void;
  onCaptureHistory?: () => void;
  SliderRow: React.ComponentType<SliderProps>;
}

type NumberKey = { [K in keyof TextStyle]-?: Required<TextStyle>[K] extends number ? K : never }[keyof TextStyle];
type ColorKey = 'color' | 'gradientColor' | 'gradientMiddle' | 'strokeColor' | 'stroke2Color' | 'strikeColor' | 'depthColor' | 'shadowColor' | 'glowColor' | 'bgColor' | 'bgGradientColor' | 'boxBorderColor' | 'boxAccent' | 'boxShadowColor' | 'accentColor';
type SwitchKey = { [K in keyof TextStyle]-?: Required<TextStyle>[K] extends boolean ? K : never }[keyof TextStyle];

const WEIGHTS: Record<number, string> = { 100: 'บางมาก', 200: 'บาง', 300: 'บาง', 400: 'ปกติ', 500: 'กลาง', 600: 'กึ่งหนา', 700: 'หนา', 800: 'หนามาก', 900: 'หนาที่สุด' };
/** คลิปเก่าเก็บตัวหนาและตัวปกติเป็นคำ เก็บแบบเดิมไว้ เวอร์ชันก่อนจึงเปิดไฟล์ได้เหมือนเดิม */
const saveWeight = (w: number): TextStyle['fontWeight'] => (w === 700 ? 'bold' : w === 400 ? 'normal' : w);

/** ภาพตัวอย่างของกรอบแต่ละแบบ สีคงที่ จึงวาดครั้งเดียว */
const SHAPE_SAMPLES = Object.entries(SHAPES).map(([id, { label, lines = false }]) => {
  const sample: Partial<TextStyle> = {
    content: 'กขค', fontSize: 60, shadowEnabled: false, boxShape: id, boxFit: 'text', bgPadding: 30, bgRadius: 12,
    bgEnabled: !lines, bgColor: '#3b7fc4', bgOpacity: 100, boxBorderEnabled: true, boxBorderColor: '#ffffff', boxBorderWidth: 5,
  };
  return { id, label, lines, text: () => sample };
});
const SAMPLE_FRAME = { width: 340, height: 340 };

const options = (list: Record<string, { label: string; out?: string }>, leaving = false) =>
  Object.entries(list).map(([id, { label, out }]) => (
    <option key={id} value={id}>
      {(leaving && out) || label}
    </option>
  ));

export const TextStyleEditor: React.FC<Props> = ({ clipId, txt, frame, onOpenTitles, onUpdateText, onCaptureHistory, SliderRow }) => {
  const t = resolveTitle(txt, frame);
  const set = (patch: Partial<TextStyle>) => onUpdateText(clipId, patch);
  const setNow = (patch: Partial<TextStyle>) => {
    onCaptureHistory?.();
    set(patch);
  };
  const [sysFonts, setSysFonts] = useState<SystemFont[] | null>(null);
  const [fontsLoading, setFontsLoading] = useState(false);
  const loadFonts = (refresh = false) => {
    setFontsLoading(true);
    if (refresh) forgetMeasures();
    fetchSystemFonts(refresh)
      .then(setSysFonts)
      .catch(() => {}) // อ่านไม่ได้ → ใช้รายการสำรองที่ฝังไว้
      .finally(() => setFontsLoading(false));
  };
  useEffect(() => {
    loadFonts();
  }, []);
  const fontGroups = buildFontGroups(sysFonts, t.fontFamily);

  const [open, setOpen] = useState<Record<string, boolean>>({ fill: true, motion: true });

  // ---------- ชิ้นส่วนของฟอร์ม · on = ค่าที่เปิดไปพร้อมกันเมื่อขยับ ----------
  const big = Math.max(1, Math.min(frame.width, frame.height) / 1080); // จอใหญ่กว่า 1080 ตัวเลขเป็น px ก็ใหญ่ตาม
  const slide = (label: string, key: NumberKey, min: number, max: number, step = 1, on: Partial<TextStyle> = {}) => (
    <SliderRow label={label} value={Number(t[key])} min={min} max={max} step={step} onChange={(v) => set({ [key]: v, ...on })} />
  );
  const size = (label: string, key: NumberKey, min: number, max: number, on?: Partial<TextStyle>) => slide(label, key, Math.round(min * big), Math.round(max * big), 1, on);
  const swatch = (value: string, onChange: (v: string) => void, title?: string) => (
    <input type="color" className="text-swatch" value={value} title={title} onPointerDown={() => onCaptureHistory?.()} onChange={(e) => onChange(e.target.value)} />
  );
  const color = (label: string, key: ColorKey, on: Partial<TextStyle> = {}) => (
    <label className="text-field">
      {label}
      {swatch(String(t[key]), (v) => set({ [key]: v, ...on }))}
    </label>
  );
  const check = (label: string, key: SwitchKey) => (
    <label className="text-field">
      <input type="checkbox" checked={Boolean(t[key])} onChange={(e) => setNow({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  const button = (active: boolean, onClick: () => void, title: string, icon: React.ReactNode) => (
    <button className={`btn-icon text-toggle ${active ? 'active' : ''}`} aria-pressed={active} onClick={onClick} title={title}>
      {icon}
    </button>
  );
  const section = (id: string, label: string, children: React.ReactNode, key?: SwitchKey) => (
    <div className="text-section">
      <div>
        <button onClick={() => setOpen((p) => ({ ...p, [id]: !p[id] }))} aria-expanded={Boolean(open[id])}>
          {open[id] ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {label}
        </button>
        {key && (
          <label className="text-field">
            <input
              type="checkbox"
              checked={Boolean(t[key])}
              onChange={(e) => {
                setNow({ [key]: e.target.checked });
                if (e.target.checked) setOpen((p) => ({ ...p, [id]: true }));
              }}
            />
            เปิด
          </label>
        )}
      </div>
      {open[id] && <div style={{ opacity: key && !t[key] ? 0.5 : 1 }}>{children}</div>}
    </div>
  );

  const typed = t.content.split('\n');
  const setLine = (i: number, patch: LineStyle) => set({ lines: typed.map((_, n) => ({ ...t.lines[n], ...(n === i ? patch : null) })) });

  const has = sysFonts?.find((f) => f.family === t.fontFamily)?.weights ?? [400, 700];
  const weight = weightOf(t.fontWeight);
  const weights = [...new Set([...has, ...(has.some((w) => w >= 600) ? [] : [700]), weight])].sort((a, b) => a - b); // ไม่มีตัวหนาก็หนาได้ แอปเติมเส้นให้

  const pickShape = (id: string, lines: boolean) =>
    setNow({
      boxShape: id,
      ...(lines ? { boxBorderEnabled: true } : id === 'marker' || !(t.bgEnabled || t.boxBorderEnabled) ? { bgEnabled: true } : null),
    });

  const motion = (label: string, name: 'animIn' | 'animOut') => {
    const move = MOVES[t[name]] ?? MOVES.none;
    return (
      <>
        <div className="text-motion">
          <span>{label}</span>
          <select
            value={t[name]}
            onChange={(e) => {
              const next = MOVES[e.target.value];
              setNow({ [name]: e.target.value, [`${name}By`]: next.by ?? 'all', [`${name}Dur`]: next.seconds ?? (name === 'animIn' ? 0.5 : 0.3) });
            }}
          >
            {options(MOVES, name === 'animOut')}
          </select>
          <select value={move.whole ? 'all' : t[`${name}By`]} disabled={t[name] === 'none' || move.whole} onChange={(e) => setNow({ [`${name}By`]: e.target.value })} title="ขยับพร้อมกันทั้งก้อน หรือไล่ทีละส่วน">
            {Object.entries(PIECES).map(([id, piece]) => (
              <option key={id} value={id}>
                {piece}
              </option>
            ))}
          </select>
        </div>
        {t[name] !== 'none' && slide('นาน (วินาที)', `${name}Dur`, 0.1, 3, 0.05)}
      </>
    );
  };

  return (
    <>
      <button className="btn" onClick={onOpenTitles} title="แบบสำเร็จรูป ฟอนต์ไทย กรอบ และลูกเล่น เห็นตัวอย่างเป็นข้อความนี้">
        <LayoutTemplate size={12} /> เลือกแบบสำเร็จรูป
      </button>

      <textarea
        rows={3}
        value={t.content}
        onFocus={() => onCaptureHistory?.()}
        onChange={(e) => set({ content: e.target.value })}
        placeholder="พิมพ์ข้อความภาษาไทยหรืออังกฤษ..."
        style={{ width: '100%', padding: 6, fontSize: 12, resize: 'vertical', fontFamily: t.fontFamily ? `'${t.fontFamily}', sans-serif` : undefined }}
      />

      {/* ฟอนต์ */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <select
          value={t.fontFamily}
          onChange={(e) => setNow({ fontFamily: e.target.value })}
          style={{ flex: 2, minWidth: 0, fontSize: 11.5, padding: '3px 4px', fontFamily: t.fontFamily ? `'${t.fontFamily}', sans-serif` : undefined }}
          title="ฟอนต์"
        >
          {fontGroups.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.fonts.map((f) => (
                <option key={f.value || 'system'} value={f.value} style={{ fontFamily: f.value ? `'${f.value}'` : undefined }}>
                  {f.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select
          value={weight}
          onChange={(e) => setNow({ fontWeight: saveWeight(Number(e.target.value)) })}
          style={{ flex: 1, minWidth: 0, fontSize: 11.5, padding: '3px 4px' }}
          title="ความหนาที่ฟอนต์นี้มี"
        >
          {weights.map((w) => (
            <option key={w} value={w}>
              {WEIGHTS[w]} ({w})
            </option>
          ))}
        </select>
        <button
          className="btn-icon"
          style={{ width: 22, height: 22 }}
          onClick={() => loadFonts(true)}
          disabled={fontsLoading}
          title={sysFonts ? `ฟอนต์ในเครื่อง ${sysFonts.length} ตระกูล · กดเพื่ออ่านใหม่ (หลังติดตั้งฟอนต์เพิ่ม)` : 'อ่านรายชื่อฟอนต์จากเครื่อง'}
        >
          <RefreshCw size={11} className={fontsLoading ? 'spin' : undefined} />
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {button(t.italic, () => setNow({ italic: !t.italic }), 'ตัวเอียง', <Italic size={12} />)}
        {button(t.strike, () => setNow({ strike: !t.strike }), 'ขีดฆ่า (เช่นราคาเดิม)', <Strikethrough size={12} />)}
        {t.strike && swatch(t.strikeColor, (v) => set({ strikeColor: v }), 'สีเส้นขีดฆ่า')}
        <span style={{ width: 4 }} />
        {button(t.align === 'left', () => setNow({ align: 'left' }), 'ชิดซ้าย', <AlignLeft size={12} />)}
        {button(t.align === 'center', () => setNow({ align: 'center' }), 'กึ่งกลาง', <AlignCenter size={12} />)}
        {button(t.align === 'right', () => setNow({ align: 'right' }), 'ชิดขวา', <AlignRight size={12} />)}
        <span style={{ flex: 1 }} />
        {check('เฉลี่ยความกว้างบรรทัด', 'balance')}
      </div>
      {size('ขนาดตัวอักษร', 'fontSize', 16, 320)}
      {size('ระยะตัวอักษร', 'letterSpacing', -10, 40)}
      {slide('ระยะบรรทัด', 'lineHeight', 0.8, 2.5, 0.05)}

      {typed.length > 1 &&
        section(
          'lines',
          `แต่ละบรรทัด (${typed.length})`,
          typed.map((text, i) => (
            <div key={i} className="text-line">
              {swatch(t.lines[i]?.color ?? t.color, (v) => setLine(i, { color: v }), `สีของบรรทัดที่ ${i + 1}`)}
              <div>
                <span title={text}>{text.trim() || '(ว่าง)'}</span>
                <SliderRow label="ขนาด %" value={t.lines[i]?.size ?? 100} min={30} max={200} onChange={(v) => setLine(i, { size: v })} />
              </div>
            </div>
          ))
        )}

      {section(
        'fill',
        'สีตัวอักษร / ไล่สี',
        <>
          <div className="text-fields">
            {color(t.gradientEnabled ? 'สีเริ่ม' : 'สี', 'color')}
            {check('ไล่สี', 'gradientEnabled')}
            {t.gradientEnabled && (
              <>
                <label className="text-field">
                  <input type="checkbox" checked={Boolean(t.gradientMiddle)} onChange={(e) => setNow({ gradientMiddle: e.target.checked ? '#ffffff' : '' })} />
                  สีกลาง
                  {t.gradientMiddle && swatch(t.gradientMiddle, (v) => set({ gradientMiddle: v }))}
                </label>
                {color('สีจบ', 'gradientColor')}
              </>
            )}
          </div>
          {t.gradientEnabled && (
            <>
              {slide('มุมไล่สี', 'gradientAngle', 0, 360, 5)}
              {typed.length > 1 && check('ไล่สีใหม่ทุกบรรทัด', 'gradientByLine')}
            </>
          )}
          {check('ตัวโปร่ง เหลือแต่เส้นขอบ', 'hollow')}
          {t.hollow && !t.strokeEnabled && !t.stroke2Enabled && <small className="text-note">เปิดเส้นขอบตัวอักษรด้วย จึงจะเห็นข้อความ</small>}
        </>
      )}

      {section(
        'stroke',
        'เส้นขอบตัวอักษร',
        <>
          {color('สีเส้นขอบ', 'strokeColor', { strokeEnabled: true })}
          {size('ความหนา', 'strokeWidth', 1, 30, { strokeEnabled: true })}
        </>,
        'strokeEnabled'
      )}
      {section(
        'stroke2',
        'เส้นขอบชั้นนอก',
        <>
          {color('สีเส้นขอบ', 'stroke2Color', { stroke2Enabled: true })}
          {size('ความหนา', 'stroke2Width', 1, 40, { stroke2Enabled: true })}
        </>,
        'stroke2Enabled'
      )}
      {section(
        'depth',
        'ตัวหนา 3 มิติ',
        <>
          {color('สีด้านข้าง', 'depthColor', { depthEnabled: true })}
          {size('ความลึก', 'depthSize', 1, 60, { depthEnabled: true })}
          {slide('ทิศ (องศา)', 'depthAngle', 0, 360, 5, { depthEnabled: true })}
        </>,
        'depthEnabled'
      )}
      {section(
        'shadow',
        'เงา',
        <>
          {color('สีเงา', 'shadowColor', { shadowEnabled: true })}
          {slide('ความทึบ %', 'shadowOpacity', 0, 100, 1, { shadowEnabled: true })}
          {size('ความฟุ้ง', 'shadowBlur', 0, 60, { shadowEnabled: true })}
          {size('เลื่อน X', 'shadowOffsetX', -30, 30, { shadowEnabled: true })}
          {size('เลื่อน Y', 'shadowOffsetY', -30, 30, { shadowEnabled: true })}
        </>,
        'shadowEnabled'
      )}
      {section(
        'glow',
        'แสงเรือง',
        <>
          {color('สีแสง', 'glowColor', { glowEnabled: true })}
          {size('ความกว้างของแสง', 'glowSize', 2, 80, { glowEnabled: true })}
        </>,
        'glowEnabled'
      )}

      {section(
        'box',
        `กรอบ / พื้นหลัง (${SHAPE_SAMPLES.length} แบบ)`,
        <>
          <div className="text-fields">
            <label className="text-field">
              <input type="checkbox" checked={t.bgEnabled} onChange={(e) => setNow({ bgEnabled: e.target.checked })} />
              พื้นหลัง
              {swatch(t.bgColor, (v) => set({ bgColor: v, bgEnabled: true }))}
            </label>
            <label className="text-field">
              <input type="checkbox" checked={t.boxBorderEnabled} onChange={(e) => setNow({ boxBorderEnabled: e.target.checked })} />
              เส้นกรอบ
              {swatch(t.boxBorderColor, (v) => set({ boxBorderColor: v, boxBorderEnabled: true }))}
            </label>
            <label className="text-field">
              <input type="checkbox" checked={t.bgGradientEnabled} onChange={(e) => setNow({ bgGradientEnabled: e.target.checked })} />
              ไล่สีพื้น
              {t.bgGradientEnabled && swatch(t.bgGradientColor, (v) => set({ bgGradientColor: v }))}
            </label>
            {SHAPES[t.boxShape]?.accent && color('สีรอง', 'boxAccent')}
          </div>
          <div className="text-shapes">
            {SHAPE_SAMPLES.map(({ id, label, lines, text }) => (
              <button key={id} className={t.boxShape === id && (t.bgEnabled || t.boxBorderEnabled) ? 'active' : ''} onClick={() => pickShape(id, lines)} title={label}>
                <TitleThumb text={text} frame={SAMPLE_FRAME} />
              </button>
            ))}
          </div>
          {slide('ความทึบพื้น %', 'bgOpacity', 0, 100)}
          {t.bgGradientEnabled && slide('มุมไล่สีพื้น', 'bgGradientAngle', 0, 360, 5)}
          {size('ระยะขอบใน', 'bgPadding', 0, 100)}
          {size('มุมโค้ง', 'bgRadius', 0, 100)}
          {size('ความหนาเส้นกรอบ', 'boxBorderWidth', 1, 24, { boxBorderEnabled: true })}
          <label className="text-field">
            <input type="checkbox" checked={t.boxFit === 'text'} onChange={(e) => setNow({ boxFit: e.target.checked ? 'text' : 'line' })} />
            กรอบชิดตัวอักษร (ขอบบนล่างเท่ากันทุกฟอนต์)
          </label>
        </>
      )}
      {(t.bgEnabled || t.boxBorderEnabled) &&
        section(
          'boxShadow',
          'เงาของกรอบ',
          <>
            {color('สีเงา', 'boxShadowColor', { boxShadowEnabled: true })}
            {slide('ความทึบ %', 'boxShadowOpacity', 0, 100, 1, { boxShadowEnabled: true })}
            {size('ความฟุ้ง', 'boxShadowBlur', 0, 80, { boxShadowEnabled: true })}
            {size('เลื่อน X', 'boxShadowOffsetX', -40, 40, { boxShadowEnabled: true })}
            {size('เลื่อน Y', 'boxShadowOffsetY', -40, 40, { boxShadowEnabled: true })}
          </>,
          'boxShadowEnabled'
        )}

      {section(
        'motion',
        'ลูกเล่น',
        <>
          {motion('ตอนเข้า', 'animIn')}
          <div className="text-motion">
            <span>ระหว่างอยู่</span>
            <select value={t.animLoop} onChange={(e) => setNow({ animLoop: e.target.value })}>
              {options(LOOPS)}
            </select>
            {LOOPS[t.animLoop]?.words && color('สีเน้น', 'accentColor')}
          </div>
          {t.animLoop !== 'none' && slide('ความเร็ว %', 'animLoopSpeed', 25, 300, 5)}
          {motion('ตอนออก', 'animOut')}
        </>
      )}
    </>
  );
};
