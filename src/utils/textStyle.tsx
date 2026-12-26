import { TextStyle } from '../types/editor';

/** ข้อความที่โดนตัดหัวหรือท้าย: ไม่เล่นท่าเข้าหรือท่าออกตรงรอยตัด */
export const cutMotion = <T extends TextStyle | undefined>(style: T, keepIn: boolean, keepOut: boolean): T =>
  style && {
    ...style,
    ...(!keepIn && style.animIn ? { animIn: 'none' } : null),
    ...(!keepOut && style.animOut ? { animOut: 'none' } : null),
  };

// ฟอนต์ที่มีในเครื่อง Mac (ตัวอย่างบนจอและตอน Export ใช้ฟอนต์ชุดเดียวกัน)
export const FONT_OPTIONS: Array<{ group: string; fonts: Array<{ value: string; label: string }> }> = [
  { group: 'ระบบ', fonts: [{ value: '', label: 'ฟอนต์ระบบ (SF / Thonburi)' }] },
  {
    group: 'ฟอนต์ไทย',
    fonts: [
      { value: 'Sukhumvit Set', label: 'Sukhumvit Set' },
      { value: 'Kanit', label: 'Kanit (พาดหัว หนาเต็ม)' },
      { value: 'Prompt', label: 'Prompt (ทันสมัย ตัวกว้าง)' },
      { value: 'Mitr', label: 'Mitr (มนน่ารัก เลข 0 มีขีด)' },
      { value: 'Anuphan', label: 'Anuphan (ซับ อ่านง่าย)' },
      { value: 'Noto Sans Thai', label: 'Noto Sans Thai (ซับ อ่านง่าย)' },
      { value: 'IBM Plex Sans Thai', label: 'IBM Plex Sans Thai (ข้อมูล ตัวเลข)' },
      { value: 'Itim', label: 'Itim (ลายมือปากกาเมจิก)' },
      { value: 'Sriracha', label: 'Sriracha (ลายมือเอียง)' },
      { value: 'Pattaya', label: 'Pattaya (ป้ายร้าน เรโทร)' },
      { value: 'Chonburi', label: 'Chonburi (หัวเรื่องคลาสสิก)' },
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

// ---- รายชื่อฟอนต์จากเครื่อง (ผ่าน /api/fonts) ----
export interface SystemFont {
  family: string;
  thai: boolean;
  weights: number[]; // ความหนาที่มีจริง 100–900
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
