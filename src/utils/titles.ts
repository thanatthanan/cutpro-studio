// ใส่เทมเพลตให้ข้อความ: ขยายตามขนาดจอ และย่อลงเมื่อข้อความยาว
import { extent, layoutTitle, restingTime, titleAt, type Frame } from '../../shared/titleScene.mjs';
import { fillTemplate, scaleTitle, spotOf, templateOf, type TitleTemplate } from '../../shared/titleTemplates.mjs';
import { DEFAULT_TEXT_STYLE, type ClipEffects, type TextStyle, type TextStylePreset, type TimelineClip } from '../types/editor';
import { measureTitle } from './titlePaint';

/** แบบหนึ่งในคลัง · place = ตำแหน่งที่จำไว้กับแบบที่ผู้ใช้บันทึกเอง */
export type TitleLook = Pick<TitleTemplate, 'id' | 'name' | 'group' | 'content' | 'style' | 'spot' | 'rotation'> & { place?: { posX: number; posY: number } };

export const MINE = 'mine';
export const lookOfPreset = ({ id, name, textStyle, posX, posY }: TextStylePreset): TitleLook => ({ id, name, group: MINE, content: 'ข้อความ', style: textStyle, place: { posX, posY } });

/** ข้อความในคลิปที่เขียนไว้แค่ชื่อเทมเพลต → เติมหน้าตาให้ครบ */
export const fillTitles = (clips: TimelineClip[], frame: Frame): TimelineClip[] =>
  clips.map((c) => (c.textStyle?.template ? { ...c, textStyle: fillTemplate(c.textStyle, frame) } : c));

/** ข้อความที่ผู้ใช้พิมพ์เอง · '' = ยังเป็นข้อความตัวอย่างที่มากับแบบ เปลี่ยนแบบแล้วจึงเปลี่ยนตามได้ */
export function ownText({ textStyle }: TimelineClip): string {
  const content = textStyle?.content ?? '';
  return content === DEFAULT_TEXT_STYLE.content || content === templateOf(textStyle?.fromTemplate)?.content ? '' : content;
}

/** ข้อความที่เพิ่งเพิ่ม: จอพรีวิวเล่นท่าเข้าให้ดูหนึ่งรอบ (ดู TitleView) */
export const newest = { id: '', at: 0 };

const ONE_LINE = [1, 0.92, 0.84, 0.77]; // ย่อเท่านี้แล้วยังอ่านง่าย ดีกว่าขึ้นบรรทัดใหม่
const SMALLER = [1, 0.88, 0.77, 0.67, 0.58, 0.5, 0.42];

/** ย่อกี่เท่าข้อความนี้จึงไม่ล้นจอและไม่กินพื้นที่เกินไป */
function fitting(style: TextStyle, frame: Frame, keepLines: boolean): number {
  const tallest = frame.height * (frame.height > frame.width ? 0.36 : 0.66);
  const fits = (k: number, unbroken: boolean) => {
    const layout = layoutTitle(scaleTitle(style, k), measureTitle, frame);
    if ((unbroken && layout.wrapped) || layout.size.h > tallest) return false;
    const area = extent(layout, titleAt(layout, restingTime(layout, 4), 4));
    return !area || area.r - area.l <= frame.width;
  };
  return (keepLines && ONE_LINE.find((k) => fits(k, true))) || SMALLER.find((k) => fits(k, false)) || SMALLER[SMALLER.length - 1];
}

/** ใส่แบบเดียวกันให้ทุกข้อความ ขนาดตัวอักษรเท่ากันหมด (ซับหลายบรรทัดจึงไม่ใหญ่บ้างเล็กบ้าง) */
export function dressTitles(look: TitleLook, contents: string[], frame: Frame): TextStyle[] {
  const styles = contents.map((content) =>
    look.group === MINE ? ({ ...look.style, content } as TextStyle) : fillTemplate({ template: look.id, content } as TextStyle, frame)
  );
  if (look.group === MINE) return styles;
  const k = Math.min(...styles.map((s) => fitting(s, frame, look.group !== 'sub')));
  return styles.map((s) => scaleTitle(s, k));
}

/** ที่วางของข้อความใหม่ในแบบนี้ */
export const placeOf = (look: TitleLook, frame: Frame): Partial<ClipEffects> => look.place ?? spotOf(look, frame);

/** ข้อความหนึ่งบรรทัดสั้น ๆ ไว้เป็นชื่อคลิป */
export const titleName = (content: string) => content.replace(/\s+/g, ' ').trim().slice(0, 24);

/** คลิปข้อความเดิมในหน้าตาใหม่: ข้อความที่พิมพ์ไว้ เวลา และตำแหน่งคงเดิม */
export function dressClips(clips: TimelineClip[], look: TitleLook, frame: Frame): Map<string, TimelineClip> {
  const contents = clips.map((c) => ownText(c) || (look.group === MINE && c.textStyle?.content) || look.content);
  const styles = dressTitles(look, contents, frame);
  return new Map(clips.map((c, i) => [c.id, dressClip(c, styles[i], look)]));
}

function dressClip(clip: TimelineClip, textStyle: TextStyle, look: TitleLook): TimelineClip {
  const { rotation } = clip.effects;
  const tilted = rotation !== 0 && rotation === templateOf(clip.textStyle?.fromTemplate)?.rotation; // เอียงเพราะแบบเดิม
  return {
    ...clip,
    name: titleName(textStyle.content) || clip.name,
    textStyle,
    effects: { ...clip.effects, ...look.place, rotation: look.rotation ?? (tilted ? 0 : rotation) },
    // แบบที่มีท่าเข้าออกของตัวเองไม่ต้องจางซ้อนอีกชั้น
    transitionIn: textStyle.animIn && textStyle.animIn !== 'none' ? undefined : clip.transitionIn,
    transitionOut: textStyle.animOut && textStyle.animOut !== 'none' ? undefined : clip.transitionOut,
  };
}
