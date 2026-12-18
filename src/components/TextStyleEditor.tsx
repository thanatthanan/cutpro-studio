import React, { useEffect, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, ChevronRight, Italic, RefreshCw, Strikethrough, Trash2 } from 'lucide-react';
import { TextStyle, TextStylePreset } from '../types/editor';
import { StyledText, SystemFont, buildFontGroups, fetchSystemFonts, resolveTextStyle, textBoxCss } from '../utils/textStyle';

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
  presets: TextStylePreset[];
  onApplyPreset: (p: TextStylePreset) => void;
  onDeletePreset: (id: string) => void;
  onUpdateText: (clipId: string, patch: Partial<TextStyle>) => void;
  onCaptureHistory?: () => void;
  SliderRow: React.ComponentType<SliderProps>;
}

const labelCss: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 11,
  color: 'var(--text-muted)',
};

const swatchCss: React.CSSProperties = { width: 28, height: 22, padding: 0, border: 'none', background: 'none' };

export const TextStyleEditor: React.FC<Props> = ({
  clipId,
  txt,
  presets,
  onApplyPreset,
  onDeletePreset,
  onUpdateText,
  onCaptureHistory,
  SliderRow,
}) => {
  const t = resolveTextStyle(txt);
  const set = (patch: Partial<TextStyle>) => onUpdateText(clipId, patch);
  const setNow = (patch: Partial<TextStyle>) => {
    onCaptureHistory?.();
    set(patch);
  };
  const [sysFonts, setSysFonts] = useState<SystemFont[] | null>(null);
  const [fontsLoading, setFontsLoading] = useState(false);
  const loadFonts = (refresh = false) => {
    setFontsLoading(true);
    fetchSystemFonts(refresh)
      .then(setSysFonts)
      .catch(() => {}) // อ่านไม่ได้ → ใช้รายการสำรองที่ฝังไว้
      .finally(() => setFontsLoading(false));
  };
  useEffect(() => {
    loadFonts();
  }, []);
  const fontGroups = buildFontGroups(sysFonts, t.fontFamily);

  const [openSub, setOpenSub] = useState({ fill: true, stroke: false, shadow: false, box: false });

  const color = (value: string, onChange: (v: string) => void, title?: string) => (
    <input
      type="color"
      value={value}
      title={title}
      onPointerDown={() => onCaptureHistory?.()}
      onChange={(e) => onChange(e.target.value)}
      style={swatchCss}
    />
  );

  const sub = (
    id: keyof typeof openSub,
    label: string,
    enabled: boolean | undefined,
    onToggle: ((v: boolean) => void) | undefined,
    children: React.ReactNode
  ) => (
    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 5, marginTop: 2 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <button
          onClick={() => setOpenSub((p) => ({ ...p, [id]: !p[id] }))}
          style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600, color: '#ddd', background: 'none' }}
        >
          {openSub[id] ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {label}
        </button>
        {onToggle && (
          <label style={labelCss}>
            <input type="checkbox" checked={!!enabled} onChange={(e) => onToggle(e.target.checked)} />
            เปิด
          </label>
        )}
      </div>
      {openSub[id] && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 4, opacity: onToggle && !enabled ? 0.5 : 1 }}>
          {children}
        </div>
      )}
    </div>
  );

  const toggleBtn = (active: boolean, onClick: () => void, title: string, icon: React.ReactNode) => (
    <button
      className={`btn-icon ${active ? 'active' : ''}`}
      style={{ width: 24, height: 22, background: active ? 'var(--accent)' : undefined, color: active ? '#fff' : undefined }}
      onClick={onClick}
      title={title}
    >
      {icon}
    </button>
  );

  return (
    <>
      {/* Preset gallery — แต่ละปุ่มแสดงหน้าตาจริงของสไตล์ */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 4 }}>
        {presets.map((p) => {
          const ps = resolveTextStyle(p.textStyle);
          const scale = 22 / ps.fontSize; // ย่อทั้งสไตล์ตามสัดส่วน ให้เส้นขอบ/เงาดูเหมือนของจริง
          return (
            <div key={p.id} style={{ position: 'relative' }}>
              <button
                onClick={() => onApplyPreset(p)}
                title={`ใช้ Preset: ${p.name}`}
                style={{
                  width: '100%',
                  height: 54,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  background: 'repeating-conic-gradient(#2a2f38 0% 25%, #232830 0% 50%) 50% / 12px 12px',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 4,
                  overflow: 'hidden',
                  padding: 2,
                }}
              >
                <div style={{ ...textBoxCss(ps, scale), lineHeight: 1 }}>
                  <StyledText style={{ ...ps, lineHeight: 1.1 }} scale={scale} text="Aa ก" />
                </div>
                <span style={{ fontSize: 9.5, color: '#cfd3da', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                  {p.name}
                </span>
              </button>
              {!p.builtIn && (
                <button
                  className="btn-icon"
                  style={{ position: 'absolute', top: 1, right: 1, width: 16, height: 16 }}
                  onClick={() => onDeletePreset(p.id)}
                  title="ลบ Preset นี้"
                >
                  <Trash2 size={9} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <textarea
        rows={3}
        value={t.content}
        onFocus={() => onCaptureHistory?.()}
        onChange={(e) => set({ content: e.target.value })}
        placeholder="พิมพ์ข้อความภาษาไทยหรืออังกฤษ..."
        style={{ width: '100%', padding: 6, fontSize: 12, resize: 'vertical', fontFamily: t.fontFamily ? `'${t.fontFamily}', sans-serif` : undefined }}
      />

      {/* Font */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <select
          value={t.fontFamily}
          onChange={(e) => setNow({ fontFamily: e.target.value })}
          style={{ flex: 1, minWidth: 0, fontSize: 11.5, padding: '3px 4px', fontFamily: t.fontFamily ? `'${t.fontFamily}', sans-serif` : undefined }}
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
        <button
          className="btn-icon"
          style={{ width: 22, height: 22 }}
          onClick={() => loadFonts(true)}
          disabled={fontsLoading}
          title={sysFonts ? `ฟอนต์ในเครื่อง ${sysFonts.length} ตระกูล · กดเพื่ออ่านใหม่ (หลังติดตั้งฟอนต์เพิ่ม)` : 'อ่านรายชื่อฟอนต์จากเครื่อง'}
        >
          <RefreshCw size={11} className={fontsLoading ? 'spin' : undefined} />
        </button>
        {toggleBtn(t.fontWeight === 'bold', () => setNow({ fontWeight: t.fontWeight === 'bold' ? 'normal' : 'bold' }), 'ตัวหนา', <Bold size={12} />)}
        {toggleBtn(t.italic, () => setNow({ italic: !t.italic }), 'ตัวเอียง', <Italic size={12} />)}
        {toggleBtn(t.strike, () => setNow({ strike: !t.strike }), 'ขีดฆ่า (เช่นราคาเดิม)', <Strikethrough size={12} />)}
        {t.strike && (
          <input
            type="color"
            value={t.strikeColor}
            onChange={(e) => setNow({ strikeColor: e.target.value })}
            title="สีเส้นขีดฆ่า"
            style={{ width: 22, height: 22, padding: 0, border: 'none', background: 'none' }}
          />
        )}
        <span style={{ width: 4 }} />
        {toggleBtn(t.align === 'left', () => setNow({ align: 'left' }), 'ชิดซ้าย', <AlignLeft size={12} />)}
        {toggleBtn(t.align === 'center', () => setNow({ align: 'center' }), 'กึ่งกลาง', <AlignCenter size={12} />)}
        {toggleBtn(t.align === 'right', () => setNow({ align: 'right' }), 'ชิดขวา', <AlignRight size={12} />)}
      </div>
      <SliderRow label="Font Size" value={t.fontSize} min={16} max={240} onChange={(v) => set({ fontSize: v })} />
      <SliderRow label="ระยะตัวอักษร" value={t.letterSpacing} min={-10} max={40} onChange={(v) => set({ letterSpacing: v })} />
      <SliderRow label="ระยะบรรทัด" value={t.lineHeight} min={0.8} max={2.5} step={0.05} onChange={(v) => set({ lineHeight: v })} />

      {/* Fill */}
      {sub(
        'fill',
        'สีตัวอักษร / ไล่สี',
        undefined,
        undefined,
        <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label style={labelCss}>
            {t.gradientEnabled ? 'สีบน' : 'สี'}
            {color(t.color, (v) => set({ color: v }))}
          </label>
          <label style={labelCss}>
            <input type="checkbox" checked={t.gradientEnabled} onChange={(e) => setNow({ gradientEnabled: e.target.checked })} />
            ไล่สี
          </label>
          {t.gradientEnabled && (
            <label style={labelCss}>
              สีล่าง
              {color(t.gradientColor, (v) => set({ gradientColor: v }))}
            </label>
          )}
        </div>
      </>
      )}

      {/* Stroke */}
      {sub(
        'stroke',
        'เส้นขอบตัวอักษร',
        t.strokeEnabled,
        (v) => setNow({ strokeEnabled: v }),
        <>
        <label style={labelCss}>
          สีเส้นขอบ
          {color(t.strokeColor, (v) => set({ strokeColor: v, strokeEnabled: true }))}
        </label>
        <SliderRow label="ความหนา" value={t.strokeWidth} min={1} max={30} onChange={(v) => set({ strokeWidth: v, strokeEnabled: true })} />
      </>
      )}

      {/* Shadow */}
      {sub(
        'shadow',
        'เงา / เรืองแสง',
        t.shadowEnabled,
        (v) => setNow({ shadowEnabled: v }),
        <>
        <label style={labelCss}>
          สีเงา
          {color(t.shadowColor, (v) => set({ shadowColor: v, shadowEnabled: true }))}
        </label>
        <SliderRow label="ความทึบ %" value={t.shadowOpacity} min={0} max={100} onChange={(v) => set({ shadowOpacity: v, shadowEnabled: true })} />
        <SliderRow label="ความฟุ้ง" value={t.shadowBlur} min={0} max={60} onChange={(v) => set({ shadowBlur: v, shadowEnabled: true })} />
        <SliderRow label="เลื่อน X" value={t.shadowOffsetX} min={-30} max={30} onChange={(v) => set({ shadowOffsetX: v, shadowEnabled: true })} />
        <SliderRow label="เลื่อน Y" value={t.shadowOffsetY} min={-30} max={30} onChange={(v) => set({ shadowOffsetY: v, shadowEnabled: true })} />
      </>
      )}

      {/* Background box */}
      {sub(
        'box',
        'กล่องพื้นหลัง / กรอบ',
        t.bgEnabled || t.boxBorderEnabled,
        undefined,
        <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label style={labelCss}>
            <input type="checkbox" checked={t.bgEnabled} onChange={(e) => setNow({ bgEnabled: e.target.checked })} />
            พื้นหลัง
            {color(t.bgColor, (v) => set({ bgColor: v, bgEnabled: true }))}
          </label>
          <label style={labelCss}>
            <input type="checkbox" checked={t.boxBorderEnabled} onChange={(e) => setNow({ boxBorderEnabled: e.target.checked })} />
            เส้นกรอบ
            {color(t.boxBorderColor, (v) => set({ boxBorderColor: v, boxBorderEnabled: true }))}
          </label>
        </div>
        <SliderRow label="ความทึบพื้น %" value={t.bgOpacity} min={0} max={100} onChange={(v) => set({ bgOpacity: v })} />
        <SliderRow label="มุมโค้ง" value={t.bgRadius} min={0} max={80} onChange={(v) => set({ bgRadius: v })} />
        <SliderRow label="ระยะขอบใน" value={t.bgPadding} min={0} max={80} onChange={(v) => set({ bgPadding: v })} />
        <SliderRow label="ความหนากรอบ" value={t.boxBorderWidth} min={1} max={20} onChange={(v) => set({ boxBorderWidth: v, boxBorderEnabled: true })} />
      </>
      )}
    </>
  );
};
