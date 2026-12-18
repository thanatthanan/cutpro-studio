import React from 'react';
import { TextStyle, TextStylePreset } from '../types/editor';

// ค่าเริ่มต้นของสไตล์เพิ่มเติม — คลิปเก่าที่ไม่มีฟิลด์เหล่านี้จะได้หน้าตาเหมือนเดิม (มีเงา, พื้นหลังโปร่ง 65%)
export const TEXT_STYLE_EXTRA_DEFAULTS: Required<Omit<TextStyle, 'content' | 'fontSize' | 'color' | 'bgEnabled' | 'bgColor' | 'fontWeight'>> = {
  fontFamily: '',
  italic: false,
  align: 'center',
  letterSpacing: 0,
  lineHeight: 1.25,
  gradientEnabled: false,
  gradientColor: '#ff9800',
  strokeEnabled: false,
  strokeColor: '#000000',
  strokeWidth: 6,
  shadowEnabled: true,
  shadowColor: '#000000',
  shadowBlur: 6,
  shadowOffsetX: 0,
  shadowOffsetY: 2,
  shadowOpacity: 85,
  bgOpacity: 65,
  bgRadius: 8,
  bgPadding: 24,
  boxBorderEnabled: false,
  boxBorderColor: '#ffffff',
  boxBorderWidth: 4,
  strike: false,
  strikeColor: '#ff1744',
};

export type ResolvedTextStyle = Required<TextStyle>;

export const resolveTextStyle = (t?: Partial<TextStyle> | null): ResolvedTextStyle => {
  const out = { ...TEXT_STYLE_EXTRA_DEFAULTS } as ResolvedTextStyle;
  out.content = 'Title';
  out.fontSize = 64;
  out.color = '#ffffff';
  out.bgEnabled = false;
  out.bgColor = '#000000';
  out.fontWeight = 'bold';
  if (t) {
    for (const [k, v] of Object.entries(t)) {
      if (v !== undefined && v !== null) (out as any)[k] = v;
    }
  }
  return out;
};

// ฟอนต์ที่มีในเครื่อง Mac (ตัวอย่างบนจอและตอน Export ใช้ฟอนต์ชุดเดียวกัน)
export const FONT_OPTIONS: Array<{ group: string; fonts: Array<{ value: string; label: string }> }> = [
  { group: 'ระบบ', fonts: [{ value: '', label: 'ฟอนต์ระบบ (SF / Thonburi)' }] },
  {
    group: 'ฟอนต์ไทย',
    fonts: [
      { value: 'Sukhumvit Set', label: 'Sukhumvit Set' },
      { value: 'Thonburi', label: 'Thonburi' },
      { value: 'Sarabun', label: 'Sarabun' },
      { value: 'Chakra Petch', label: 'Chakra Petch (เหลี่ยม เกม/เทค)' },
      { value: 'Bai Jamjuree', label: 'Bai Jamjuree' },
      { value: 'K2D', label: 'K2D' },
      { value: 'Krub', label: 'Krub' },
      { value: 'Kodchasan', label: 'Kodchasan' },
      { value: 'KoHo', label: 'KoHo' },
      { value: 'Niramit', label: 'Niramit' },
      { value: 'Fahkwang', label: 'Fahkwang (หัวเรื่องหรู)' },
      { value: 'Mali', label: 'Mali (ลายมือน่ารัก)' },
      { value: 'Charm', label: 'Charm (ลายมือพู่กัน)' },
      { value: 'Charmonman', label: 'Charmonman (ลายมือ)' },
      { value: 'Srisakdi', label: 'Srisakdi (ไทยโบราณ)' },
      { value: 'PSL Ornanong Pro', label: 'PSL Ornanong Pro' },
      { value: 'Krungthep', label: 'Krungthep (หนาทึบ)' },
      { value: 'Silom', label: 'Silom' },
      { value: 'Sathu', label: 'Sathu' },
      { value: 'Ayuthaya', label: 'Ayuthaya' },
      { value: 'Tahoma', label: 'Tahoma' },
    ],
  },
  {
    group: 'ฟอนต์อังกฤษ (ตัวไทยใช้ฟอนต์ระบบแทน)',
    fonts: [
      { value: 'Impact', label: 'Impact' },
      { value: 'Arial Black', label: 'Arial Black' },
      { value: 'Futura', label: 'Futura' },
      { value: 'Avenir Next', label: 'Avenir Next' },
      { value: 'Avenir Next Condensed', label: 'Avenir Next Condensed' },
      { value: 'Helvetica Neue', label: 'Helvetica Neue' },
      { value: 'Gill Sans', label: 'Gill Sans' },
      { value: 'Verdana', label: 'Verdana' },
      { value: 'Georgia', label: 'Georgia' },
      { value: 'Didot', label: 'Didot' },
      { value: 'Baskerville', label: 'Baskerville' },
      { value: 'Copperplate', label: 'Copperplate' },
      { value: 'American Typewriter', label: 'American Typewriter' },
      { value: 'Courier New', label: 'Courier New' },
      { value: 'Marker Felt', label: 'Marker Felt' },
      { value: 'Chalkboard SE', label: 'Chalkboard SE' },
      { value: 'Chalkduster', label: 'Chalkduster' },
      { value: 'Noteworthy', label: 'Noteworthy' },
      { value: 'Bradley Hand', label: 'Bradley Hand' },
      { value: 'Snell Roundhand', label: 'Snell Roundhand' },
      { value: 'Phosphate', label: 'Phosphate' },
    ],
  },
];

const SYSTEM_STACK = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Thonburi', sans-serif";
export const cssFontFamily = (family: string) => (family ? `'${family}', ${SYSTEM_STACK}` : SYSTEM_STACK);

export const hexWithAlpha = (hex: string, pct: number) => {
  const clean = (hex || '#000000').replace('#', '').slice(0, 6).padEnd(6, '0');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(100, pct)) / 100})`;
};

/** กรอบ/พื้นหลังของข้อความ — `s` = จำนวน px บนจอต่อ 1 px ของ sequence */
export const textBoxCss = (t: ResolvedTextStyle, s: number): React.CSSProperties => {
  const boxed = t.bgEnabled || t.boxBorderEnabled;
  const padX = t.bgPadding * s;
  return {
    background: t.bgEnabled ? hexWithAlpha(t.bgColor, t.bgOpacity) : 'transparent',
    padding: boxed ? `${padX * 0.45}px ${padX}px` : 0,
    borderRadius: t.bgRadius * s,
    border: t.boxBorderEnabled ? `${Math.max(0.5, t.boxBorderWidth * s)}px solid ${t.boxBorderColor}` : 'none',
    textAlign: t.align,
  };
};

/** ตัวอักษร (ฟอนต์ ขนาด สี ไล่สี เส้นขอบ เงา) — ซ้อน 2 ชั้น: ชั้นล่างเป็นเส้นขอบ ชั้นบนเป็นสีตัวอักษร เหมือนตอน Export */
export const StyledText: React.FC<{ style: ResolvedTextStyle; scale: number; text: string }> = ({ style: t, scale: s, text }) => {
  const base: React.CSSProperties = {
    fontFamily: cssFontFamily(t.fontFamily),
    fontSize: t.fontSize * s,
    fontWeight: t.fontWeight,
    fontStyle: t.italic ? 'italic' : 'normal',
    letterSpacing: t.letterSpacing * s,
    lineHeight: t.lineHeight,
    whiteSpace: 'pre-wrap',
    textAlign: t.align,
  };
  const fill: React.CSSProperties = t.gradientEnabled
    ? {
        backgroundImage: `linear-gradient(to bottom, ${t.color}, ${t.gradientColor})`,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
        WebkitTextFillColor: 'transparent',
      }
    : { color: t.color };
  const shadow =
    t.shadowEnabled && t.shadowOpacity > 0
      ? `drop-shadow(${t.shadowOffsetX * s}px ${t.shadowOffsetY * s}px ${t.shadowBlur * s * 0.5}px ${hexWithAlpha(t.shadowColor, t.shadowOpacity)})`
      : undefined;
  return (
    <span style={{ position: 'relative', display: 'inline-block', filter: shadow, verticalAlign: 'top' }}>
      {t.strokeEnabled && t.strokeWidth > 0 && (
        <span
          aria-hidden
          style={{
            ...base,
            position: 'absolute',
            inset: 0,
            color: 'transparent',
            WebkitTextStroke: `${t.strokeWidth * 2 * s}px ${t.strokeColor}`,
            WebkitTextStrokeColor: t.strokeColor,
          } as React.CSSProperties}
        >
          {text}
        </span>
      )}
      <span
        style={{
          ...base,
          ...fill,
          position: 'relative',
          display: 'block',
          ...(t.strike
            ? {
                textDecorationLine: 'line-through',
                textDecorationColor: t.strikeColor,
                textDecorationThickness: Math.max(1, t.fontSize * s * 0.07),
                textDecorationSkipInk: 'none',
              }
            : null),
        }}
      >
        {text}
      </span>
    </span>
  );
};

type PresetStyle = Partial<TextStyle> & Pick<TextStyle, 'fontSize' | 'color' | 'bgEnabled' | 'bgColor' | 'fontWeight'>;
const preset = (id: string, name: string, posX: number, posY: number, s: PresetStyle): TextStylePreset => ({
  id,
  name,
  posX,
  posY,
  builtIn: true,
  textStyle: { content: '', ...s } as TextStyle,
});

export const BUILTIN_TEXT_PRESETS: TextStylePreset[] = [
  preset('yt_sub', 'YouTube ซับล่าง', 0, 380, {
    fontSize: 48, color: '#ffffff', bgEnabled: true, bgColor: '#000000', fontWeight: 'bold',
  }),
  preset('tiktok_center', 'TikTok กลางจอ', 0, -120, {
    fontSize: 64, color: '#ffeb3b', bgEnabled: true, bgColor: '#000000', fontWeight: 'bold',
  }),
  preset('chapter_big', 'หัวข้อใหญ่', 0, 0, {
    fontSize: 80, color: '#ffffff', bgEnabled: true, bgColor: '#1e3a8a', fontWeight: 'bold', bgOpacity: 90,
  }),
  preset('outline_white', 'ขาวขอบดำ', 0, 0, {
    fontSize: 72, color: '#ffffff', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Sukhumvit Set', strokeEnabled: true, strokeColor: '#000000', strokeWidth: 7,
  }),
  preset('variety_yellow', 'วาไรตี้ เหลืองขอบแดง', 0, 0, {
    fontSize: 84, color: '#fff200', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Krungthep', strokeEnabled: true, strokeColor: '#d50000', strokeWidth: 8,
    shadowColor: '#000000', shadowBlur: 0, shadowOffsetX: 5, shadowOffsetY: 6, shadowOpacity: 100,
  }),
  preset('gradient_sunset', 'ไล่สี ชมพู-ส้ม', 0, 0, {
    fontSize: 84, color: '#ff4d9d', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Chakra Petch', gradientEnabled: true, gradientColor: '#ffb300',
    strokeEnabled: true, strokeColor: '#ffffff', strokeWidth: 5,
  }),
  preset('gradient_gold', 'ทองหรู', 0, 0, {
    fontSize: 80, color: '#fff3b0', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Fahkwang', gradientEnabled: true, gradientColor: '#b8860b',
    strokeEnabled: true, strokeColor: '#3e2a00', strokeWidth: 3, shadowBlur: 12, shadowOpacity: 80,
  }),
  preset('neon_pink', 'นีออนชมพู', 0, 0, {
    fontSize: 76, color: '#ffe6f7', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Bai Jamjuree', strokeEnabled: true, strokeColor: '#ff2bd6', strokeWidth: 3,
    shadowColor: '#ff2bd6', shadowBlur: 28, shadowOffsetY: 0, shadowOpacity: 100,
  }),
  preset('neon_cyan', 'นีออนฟ้า', 0, 0, {
    fontSize: 76, color: '#e0fbff', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Chakra Petch', strokeEnabled: true, strokeColor: '#00e5ff', strokeWidth: 3,
    shadowColor: '#00e5ff', shadowBlur: 28, shadowOffsetY: 0, shadowOpacity: 100,
  }),
  preset('shopee_orange', 'ป้ายส้ม Shopee', 0, 300, {
    fontSize: 60, color: '#ffffff', bgEnabled: true, bgColor: '#ee4d2d', fontWeight: 'bold',
    fontFamily: 'Sukhumvit Set', bgOpacity: 100, bgRadius: 14, shadowEnabled: false,
  }),
  preset('price_tag', 'ป้ายราคา แดง', 0, 300, {
    fontSize: 72, color: '#fff200', bgEnabled: true, bgColor: '#d50000', fontWeight: 'bold',
    fontFamily: 'Krungthep', bgOpacity: 100, bgRadius: 40, bgPadding: 36,
    boxBorderEnabled: true, boxBorderColor: '#fff200', boxBorderWidth: 5, shadowBlur: 10,
  }),
  preset('white_card', 'การ์ดขาว ตัวดำ', 0, 0, {
    fontSize: 56, color: '#111111', bgEnabled: true, bgColor: '#ffffff', fontWeight: 'bold',
    fontFamily: 'Sukhumvit Set', bgOpacity: 100, bgRadius: 18, shadowColor: '#000000', shadowBlur: 20,
    shadowOffsetY: 6, shadowOpacity: 45,
  }),
  preset('outline_box', 'กรอบเส้นขาว', 0, 0, {
    fontSize: 56, color: '#ffffff', bgEnabled: false, bgColor: '#000000', fontWeight: 'normal',
    fontFamily: 'Bai Jamjuree', letterSpacing: 4, boxBorderEnabled: true, boxBorderColor: '#ffffff',
    boxBorderWidth: 4, bgRadius: 0, bgPadding: 32,
  }),
  preset('minimal', 'มินิมอล', 0, 0, {
    fontSize: 54, color: '#ffffff', bgEnabled: false, bgColor: '#000000', fontWeight: 'normal',
    fontFamily: 'Sarabun', letterSpacing: 2, shadowBlur: 10, shadowOffsetY: 1, shadowOpacity: 55,
  }),
  preset('handwrite', 'ลายมือน่ารัก', 0, 0, {
    fontSize: 72, color: '#ffffff', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Mali', strokeEnabled: true, strokeColor: '#ff6fa8', strokeWidth: 6, shadowEnabled: false,
  }),
  preset('comic', 'การ์ตูน', 0, 0, {
    fontSize: 80, color: '#ffffff', bgEnabled: false, bgColor: '#000000', fontWeight: 'bold',
    fontFamily: 'Kodchasan', gradientEnabled: true, gradientColor: '#7dd3fc', strokeEnabled: true,
    strokeColor: '#1e3a8a', strokeWidth: 8, shadowColor: '#1e3a8a', shadowBlur: 0, shadowOffsetX: 0,
    shadowOffsetY: 8, shadowOpacity: 100,
  }),
];

// ---- รายชื่อฟอนต์จากเครื่อง (ผ่าน /api/fonts) ----
export interface SystemFont {
  family: string;
  thai: boolean;
  styles: string[];
}
export type FontGroup = (typeof FONT_OPTIONS)[number];

let systemFontsCache: SystemFont[] | null = null;
let systemFontsPromise: Promise<SystemFont[]> | null = null;

export const fetchSystemFonts = (refresh = false): Promise<SystemFont[]> => {
  if (!refresh && systemFontsCache) return Promise.resolve(systemFontsCache);
  if (!refresh && systemFontsPromise) return systemFontsPromise;
  systemFontsPromise = fetch(`/api/fonts${refresh ? '?refresh=1' : ''}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((d) => {
      systemFontsCache = Array.isArray(d.fonts) ? d.fonts : [];
      return systemFontsCache!;
    })
    .finally(() => {
      systemFontsPromise = null;
    });
  return systemFontsPromise;
};

// คำอธิบายสั้นๆ ของฟอนต์ที่รู้จัก (ใช้ต่อท้ายชื่อในรายการ)
const FONT_HINTS: Record<string, string> = Object.fromEntries(
  FONT_OPTIONS.flatMap((g) => g.fonts)
    .filter((f) => f.value && f.label !== f.value)
    .map((f) => [f.value, f.label])
);

/** จัดกลุ่มฟอนต์จากเครื่อง: ระบบ / ไทย / อื่นๆ — ใส่ฟอนต์ที่เลือกอยู่ไว้เสมอแม้ไม่มีในเครื่องแล้ว */
export const buildFontGroups = (fonts: SystemFont[] | null, current: string): FontGroup[] => {
  if (!fonts || fonts.length === 0) return FONT_OPTIONS;
  const toOpt = (f: SystemFont) => ({ value: f.family, label: FONT_HINTS[f.family] || f.family });
  const groups: FontGroup[] = [
    FONT_OPTIONS[0],
    { group: `ฟอนต์ไทย (${fonts.filter((f) => f.thai).length})`, fonts: fonts.filter((f) => f.thai).map(toOpt) },
    {
      group: `ฟอนต์อื่นๆ — ตัวไทยใช้ฟอนต์ระบบแทน (${fonts.filter((f) => !f.thai).length})`,
      fonts: fonts.filter((f) => !f.thai).map(toOpt),
    },
  ];
  if (current && !fonts.some((f) => f.family === current)) {
    groups.push({ group: 'ไม่พบในเครื่องนี้', fonts: [{ value: current, label: `${current} (ไม่พบ)` }] });
  }
  return groups;
};
