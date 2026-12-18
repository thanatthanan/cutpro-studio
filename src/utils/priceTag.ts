// ป้ายราคา + ปุ่มชวนกด: สร้างชุดข้อความ (ราคาเดิมขีดฆ่า, ป้าย % ลด, ราคาใหม่, ปุ่มชวนกด)
// วางซ้อนกันเป็นบล็อกเดียว ไม่ให้ทับพื้นที่ที่ปุ่มของแพลตฟอร์มบัง (ใช้ Safe zone ที่เลือกไว้)
import { SequenceSettings, TextStyle } from '../types/editor';
import { getSafeZonePreset, safeZoneFractions } from './safeZone';

export type PriceTagTheme = 'shopee' | 'gold' | 'clean';
export type PriceTagAnchor = 'top' | 'center' | 'bottom';

export interface PriceTagOptions {
  oldPrice: string;
  newPrice: string;
  showOld: boolean;
  showBadge: boolean;
  showCta: boolean;
  ctaText: string;
  theme: PriceTagTheme;
  anchor: PriceTagAnchor;
  duration: number;
}

export const DEFAULT_PRICE_TAG: PriceTagOptions = {
  oldPrice: '599',
  newPrice: '299',
  showOld: true,
  showBadge: true,
  showCta: true,
  ctaText: 'กดตะกร้าเลย 👇',
  theme: 'shopee',
  anchor: 'bottom',
  duration: 4,
};

export const PRICE_TAG_THEMES: { id: PriceTagTheme; label: string }[] = [
  { id: 'shopee', label: 'ส้มแดง Shopee' },
  { id: 'gold', label: 'ดำทอง' },
  { id: 'clean', label: 'การ์ดขาว' },
];

export interface OverlayItem {
  key: string;
  name: string;
  posX: number;
  posY: number;
  textStyle: TextStyle;
}

const parsePrice = (s: string) => {
  const n = Number(String(s).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export const formatBaht = (s: string) => {
  const n = parsePrice(s);
  if (n === null) return s.trim();
  return `฿${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
};

export function discountPercent(oldPrice: string, newPrice: string): number | null {
  const o = parsePrice(oldPrice);
  const n = parsePrice(newPrice);
  if (o === null || n === null || n >= o) return null;
  return Math.round(((o - n) / o) * 100);
}

const FONT = 'Sukhumvit Set';

function themeStyles(theme: PriceTagTheme, k: number) {
  const base = { fontFamily: FONT, fontWeight: 'bold' as const, content: '', shadowEnabled: true, shadowOpacity: 60, shadowBlur: 10 * k, shadowOffsetY: 3 * k };
  if (theme === 'gold') {
    return {
      old: { ...base, fontSize: 60 * k, color: '#c9c9c9', bgEnabled: false, bgColor: '#000000', strokeEnabled: true, strokeColor: '#000000', strokeWidth: 4 * k, strike: true, strikeColor: '#ff5252' },
      badge: { ...base, fontSize: 52 * k, color: '#111111', bgEnabled: true, bgColor: '#ffd54f', bgOpacity: 100, bgRadius: 12 * k, bgPadding: 22 * k, shadowEnabled: false },
      price: { ...base, fontSize: 132 * k, color: '#fff3b0', bgEnabled: false, bgColor: '#000000', gradientEnabled: true, gradientColor: '#d4a017', strokeEnabled: true, strokeColor: '#2b1d00', strokeWidth: 6 * k, shadowBlur: 14 * k, shadowOpacity: 80 },
      cta: { ...base, fontSize: 58 * k, color: '#ffd54f', bgEnabled: true, bgColor: '#111111', bgOpacity: 92, bgRadius: 40 * k, bgPadding: 40 * k, boxBorderEnabled: true, boxBorderColor: '#ffd54f', boxBorderWidth: 4 * k },
    };
  }
  if (theme === 'clean') {
    return {
      old: { ...base, fontSize: 58 * k, color: '#ffffff', bgEnabled: false, bgColor: '#000000', strokeEnabled: true, strokeColor: '#222222', strokeWidth: 4 * k, strike: true, strikeColor: '#ff1744' },
      badge: { ...base, fontSize: 50 * k, color: '#ffffff', bgEnabled: true, bgColor: '#d50000', bgOpacity: 100, bgRadius: 30 * k, bgPadding: 24 * k, shadowEnabled: false },
      price: { ...base, fontSize: 124 * k, color: '#d50000', bgEnabled: true, bgColor: '#ffffff', bgOpacity: 100, bgRadius: 22 * k, bgPadding: 44 * k, shadowColor: '#000000', shadowBlur: 22 * k, shadowOffsetY: 6 * k, shadowOpacity: 45 },
      cta: { ...base, fontSize: 56 * k, color: '#ffffff', bgEnabled: true, bgColor: '#111111', bgOpacity: 92, bgRadius: 40 * k, bgPadding: 40 * k },
    };
  }
  return {
    old: { ...base, fontSize: 62 * k, color: '#f1f1f1', bgEnabled: false, bgColor: '#000000', strokeEnabled: true, strokeColor: '#000000', strokeWidth: 5 * k, strike: true, strikeColor: '#ff1744' },
    badge: { ...base, fontSize: 54 * k, color: '#ffffff', bgEnabled: true, bgColor: '#ee4d2d', bgOpacity: 100, bgRadius: 14 * k, bgPadding: 22 * k, boxBorderEnabled: true, boxBorderColor: '#ffffff', boxBorderWidth: 3 * k, shadowEnabled: false },
    price: { ...base, fontSize: 136 * k, color: '#fff200', bgEnabled: false, bgColor: '#000000', strokeEnabled: true, strokeColor: '#d50000', strokeWidth: 9 * k, shadowColor: '#000000', shadowBlur: 12 * k, shadowOffsetY: 5 * k, shadowOpacity: 70 },
    cta: { ...base, fontSize: 60 * k, color: '#ffffff', bgEnabled: true, bgColor: '#ee4d2d', bgOpacity: 100, bgRadius: 44 * k, bgPadding: 42 * k, shadowColor: '#000000', shadowBlur: 16 * k, shadowOpacity: 45 },
  };
}

type S = Partial<TextStyle> & { fontSize: number; bgEnabled: boolean; strokeWidth?: number; bgPadding?: number; boxBorderEnabled?: boolean };

// ขนาดโดยประมาณของกล่องข้อความ (px ที่ขนาด sequence) — ใช้จัดวางเท่านั้น
function estimateBox(text: string, s: S) {
  const boxed = s.bgEnabled || !!s.boxBorderEnabled;
  const pad = boxed ? s.bgPadding ?? 24 : 0;
  const stroke = s.strokeEnabled ? (s.strokeWidth ?? 0) * 2 : 0;
  const chars = [...text].length;
  return {
    w: chars * s.fontSize * 0.6 + pad * 2 + stroke,
    h: s.fontSize * 1.25 + pad * 0.9 + stroke,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

export function buildPriceTagItems(opts: PriceTagOptions, seq: Pick<SequenceSettings, 'width' | 'height'>, safePresetId?: string): OverlayItem[] {
  const W = seq.width;
  const H = seq.height;
  const k = Math.min(W, H) / 1080;
  const st = themeStyles(opts.theme, k);
  const gap = 14 * k;
  const pct = discountPercent(opts.oldPrice, opts.newPrice);

  type Piece = { key: string; name: string; text: string; style: S };
  const rows: Piece[][] = [];
  const row1: Piece[] = [];
  if (opts.showOld && opts.oldPrice.trim()) row1.push({ key: 'old', name: 'ราคาเดิม', text: formatBaht(opts.oldPrice), style: st.old });
  if (opts.showBadge && pct !== null) row1.push({ key: 'badge', name: 'ป้ายลด', text: `-${pct}%`, style: st.badge });
  if (row1.length) rows.push(row1);
  if (opts.newPrice.trim()) rows.push([{ key: 'price', name: 'ราคาใหม่', text: formatBaht(opts.newPrice), style: st.price }]);
  if (opts.showCta && opts.ctaText.trim()) rows.push([{ key: 'cta', name: 'ปุ่มชวนกด', text: opts.ctaText.trim(), style: st.cta }]);
  if (!rows.length) return [];

  const rowSizes = rows.map((r) => {
    const boxes = r.map((p) => estimateBox(p.text, p.style));
    return { boxes, w: boxes.reduce((a, b) => a + b.w, 0) + gap * 2 * (r.length - 1), h: Math.max(...boxes.map((b) => b.h)) };
  });
  const totalH = rowSizes.reduce((a, r) => a + r.h, 0) + gap * (rows.length - 1);

  let safeTop = 0.08 * H;
  let safeBottom = 0.1 * H;
  if (H > W) {
    const f = safeZoneFractions(getSafeZonePreset(safePresetId));
    safeTop = f.top * H;
    safeBottom = f.bottom * H;
  }
  const margin = 24 * k;
  let top: number;
  if (opts.anchor === 'top') top = -H / 2 + safeTop + margin;
  else if (opts.anchor === 'center') top = -totalH / 2;
  else top = H / 2 - safeBottom - margin - totalH;

  const items: OverlayItem[] = [];
  let y = top;
  rows.forEach((r, ri) => {
    const size = rowSizes[ri];
    const cy = y + size.h / 2;
    let x = -size.w / 2;
    r.forEach((p, pi) => {
      const b = size.boxes[pi];
      items.push({
        key: p.key,
        name: `${p.name}: ${p.text}`,
        posX: round(r.length > 1 ? x + b.w / 2 : 0),
        posY: round(cy),
        textStyle: { ...(p.style as TextStyle), content: p.text },
      });
      x += b.w + gap * 2;
    });
    y += size.h + gap;
  });
  return items;
}

const STORE_KEY = 'cutpro.priceTag.v1';
export function loadPriceTagOptions(): PriceTagOptions {
  try {
    return { ...DEFAULT_PRICE_TAG, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_PRICE_TAG };
  }
}
export function savePriceTagOptions(o: PriceTagOptions) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(o));
  } catch {
    /* ignore */
  }
}
