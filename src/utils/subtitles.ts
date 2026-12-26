// ซับไตเติลทั้งไทม์ไลน์จากบทพูด: เรียบเรียงคำ แบ่งบรรทัดให้พอดีจอ หน้าตาเหมือนซับที่ใช้อยู่
import { DEFAULT_EFFECTS, type ClipEffects, type ClipTransition, type MediaAsset, type SequenceSettings, type TextStyle, type TimelineClip, type Track } from '../types/editor';
import type { SrtCue } from './srt';
import { layoutTitle, resolveTitle, weightOf } from '../../shared/titleScene.mjs';
import { cssFont, measureTitle } from './titlePaint';
import { uid } from './timecode';
import { DIGITS, endOf, isLibraryFile, joinWords, PAUSE, splitLines, textWidth, TRAILING, type SpokenItem } from './transcript';

// ---------- ข้อความ ----------

const DROPPED = /^(อ่ะ|อะ|เนี่ย|เงี้ย)$/;

/** "สองสามวัน" → 2–3 วัน · "แปดเก้าแสน" (ถอดมาเป็น แปด 900,000) → 800,000–900,000 */
function numberRange(x: string, y: string): string | null {
  const [first, to] = [x, y].map((t) => Number((DIGITS[t] ?? t).replaceAll(',', '')));
  const step = 10 ** (String(to).length - 1);
  const from = first < 10 ? first * step : first;
  return first >= 1 && to % step === 0 && to - from === step ? `${from.toLocaleString('en-US')}–${to.toLocaleString('en-US')}` : null;
}

/** เรียบเรียงคำพูดเป็นภาษาซับแบบที่ใช้ในคลิปที่ทำเสร็จแล้ว: ไม่มีเอ่อ/เนี่ย/เงี้ย · สี่ → 4 · ยาวยาว → ยาว ๆ · น่ะครับ → นะครับ */
function tidyForSubtitle(items: SpokenItem[]): SpokenItem[] {
  const said = items.filter((w) => w.kind === 'word' && w.flag !== 'filler');
  const out: SpokenItem[] = [];
  for (let i = 0; i < said.length; i++) {
    const { text } = said[i];
    const next = said[i + 1]?.text ?? '';
    const prev = out[out.length - 1];
    if (DROPPED.test(text) || (/^(อะ)?ไร$/.test(text) && next === 'เงี้ย')) continue;
    if (text === 'น่ะ' && !/^(ครับ|ค่ะ|คะ)$/.test(next)) continue;
    if (prev && (prev.text === text || `${prev.text}ๆ` === text) && said[i].start - prev.end < 0.5) {
      out[out.length - 1] = { ...prev, text: `${prev.text} ๆ`, end: said[i].end, index: said[i].index };
      continue;
    }
    const range = next && said[i + 1].start - said[i].end < 0.3 ? numberRange(text, next) : null;
    if (range) {
      out.push({ ...said[++i], text: range, start: said[i - 1].start });
      continue;
    }
    const [, at, number] = /^(ที่)?(.+)$/s.exec(text)!;
    const tidy = DIGITS[number] ? joinWords([at ?? '', DIGITS[number]]) : text === 'น่ะ' ? 'นะ' : text === 'เค้า' ? 'เขา' : text.replace(/\s*ๆ/, ' ๆ');
    out.push(...pieces({ ...said[i], text: tidy }));
  }
  return out;
}

const thai = new Intl.Segmenter('th', { granularity: 'word' });

/** ข้อความยาวที่พิมพ์แก้ไว้เป็นก้อนเดียว แบ่งเป็นคำให้ขึ้นบรรทัดใหม่กลางก้อนได้ เฉลี่ยเวลาตามความยาวคำ */
function pieces(item: SpokenItem): SpokenItem[] {
  const total = textWidth(item.text);
  if (total <= 16) return [item];
  const out: SpokenItem[] = [];
  let at = item.start;
  for (const { segment } of thai.segment(item.text)) {
    const last = out[out.length - 1];
    if (last && !/[\p{L}\p{N}]/u.test(segment)) {
      last.text += segment; // ช่องว่างและเครื่องหมายไปกับคำก่อนหน้า
      continue;
    }
    const end = at + ((item.end - item.start) * textWidth(segment)) / total;
    out.push({ ...item, text: segment, start: at, end });
    at = end;
  }
  return out;
}

/** คำ y พูดต่อจาก x ในไฟล์เดียวกัน (ข้ามคำที่ตัดออกได้นิดหน่อย) */
const follows = (x: SpokenItem, y: SpokenItem) => x.clip!.assetId === y.clip!.assetId && y.index >= x.index && y.index - x.index < 5;
const inFile = ({ clip }: SpokenItem, t: number) => clip!.sourceStart + (t - clip!.startTime) * (clip!.effects.speed || 1);

/** เว้นจังหวะก่อนคำนี้กี่วินาทีตามที่พูดจริงในไฟล์ (บนไทม์ไลน์อาจตัดช่วงเงียบออกไปแล้ว) · ตรงรอยตัดถือว่าขึ้นวลีใหม่ */
function spokenPause(x: SpokenItem | undefined, y: SpokenItem): number {
  if (!x) return 0;
  return follows(x, y) ? inFile(y, y.start) - inFile(x, x.end) : 0.6;
}

/** ต่อคำเป็นข้อความหนึ่งบรรทัด · เว้นวรรคตรงที่เว้นจังหวะพูด หรือตรงรอยต่อของคนละช่วงคลิป */
function lineText(words: SpokenItem[]): string {
  return words.reduce((text, w, i) => {
    const prev = words[i - 1];
    const newPhrase = prev && !TRAILING.test(w.text) && (!follows(prev, w) || (w.index - prev.index <= 1 && spokenPause(prev, w) > 0.3));
    return newPhrase && !text.endsWith(' ') ? `${text} ${w.text}` : joinWords([text, w.text]);
  }, '').trim();
}

/** ซับทั้งไทม์ไลน์จากคำที่เหลืออยู่ แบ่งบรรทัดให้พอดีจอในหน้าตานั้น · measure = ความกว้างข้อความเป็น px */
export function buildCues(items: SpokenItem[], sequence: Pick<SequenceSettings, 'width'>, look: SubtitleLook, measure = measurer(look)): SrtCue[] {
  const words = tidyForSubtitle(items);
  const everything = words.map((w) => w.text).join('');
  const readable = (42 * measure(everything)) / Math.max(1, textWidth(everything)); // ยาวกว่า 42 ตัวอักษรอ่านไม่ทัน แม้จอกว้างพอ
  const max = Math.min(readable, boxWidth(sequence, look));
  const lines = splitLines(
    words.map((w) => ({ t: w.text, a: w.start, b: w.end })),
    { min: max * 0.3, ideal: max * 0.62, max },
    words.map((w, i) => spokenPause(words[i - 1], w)),
    measure
  );
  const groups: SpokenItem[][] = [];
  words.forEach((w, i) => (groups[lines[i]] ??= []).push(w));
  return groups.map((ws, i) => {
    const { end, clip } = ws[ws.length - 1];
    const next = groups[i + 1]?.[0].start ?? Infinity;
    // บรรทัดต่อกันไปเรื่อย ๆ เว้นแค่เสี้ยววินาที · ถ้าเงียบยาวค่อยให้ซับหายไป (ไม่เลยท้ายคลิป)
    return { start: ws[0].start, end: next - end < PAUSE ? next - 0.02 : Math.min(end + 0.4, endOf(clip!)), text: lineText(ws) };
  });
}

/** ความกว้างที่ข้อความใช้ได้ก่อนขึ้นบรรทัดใหม่: ทั้งกรอบไม่เกิน 88% ของจอ เผื่อช่องว่างในบรรทัดไว้เล็กน้อย */
function boxWidth({ width }: Pick<SequenceSettings, 'width'>, { textStyle, effects }: SubtitleLook): number {
  const { size, lines } = layoutTitle({ ...textStyle, content: 'ก' }, measureTitle, { width, height: width });
  return (width * 0.88 * 0.96) / ((effects.scale ?? 100) / 100) - (size.w - lines[0].w);
}

/** วัดความกว้างข้อความด้วยฟอนต์จริงของซับ */
export function measurer({ textStyle }: SubtitleLook): (text: string) => number {
  const t = resolveTitle(textStyle);
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = cssFont({ family: t.fontFamily, weight: weightOf(t.fontWeight), italic: t.italic, size: t.fontSize });
  return (text) => context.measureText(text).width + textWidth(text) * t.letterSpacing;
}

// ---------- หน้าตาและตำแหน่ง ----------

export interface SubtitleLook {
  textStyle: Omit<TextStyle, 'content'>;
  effects: Partial<ClipEffects>;
  transitionIn?: ClipTransition;
  transitionOut?: ClipTransition;
}

/** ค่าเริ่มต้นตามคลิปที่ทำเสร็จแล้ว: แนวตั้งวางล่างจอเหนือปุ่มของแอป แนวนอนวางล่างจอ */
export function defaultLook({ width, height }: Pick<SequenceSettings, 'width' | 'height'>): SubtitleLook {
  const vertical = height > width;
  return {
    textStyle: { fontSize: vertical ? 60 : 64, color: '#ffffff', bgEnabled: true, bgColor: '#000000', fontWeight: 'bold' },
    effects: { posX: 0, posY: vertical ? 560 : 380 },
  };
}

export function lookOf({ textStyle, effects, transitionIn, transitionOut }: TimelineClip): SubtitleLook {
  const { content: _content, ...style } = textStyle!;
  return { textStyle: style, effects: { ...effects }, transitionIn, transitionOut };
}

/** คลิปข้อความหนึ่งชิ้นในหน้าตานั้น (id ที่ขึ้นต้นด้วย sub คือซับ ดู existingSubtitles) */
export const textClip = (look: SubtitleLook, trackId: string, { start, end, text }: SrtCue, kind: 'sub' | 'txt' = 'sub'): TimelineClip => ({
  id: uid(kind),
  assetId: '',
  type: 'text',
  name: text.slice(0, 24),
  trackId,
  startTime: start,
  duration: end - start,
  sourceStart: 0,
  sourceDuration: 60,
  enabled: true,
  effects: { ...DEFAULT_EFFECTS, ...look.effects },
  textStyle: { ...look.textStyle, content: text },
  transitionIn: look.transitionIn,
  transitionOut: look.transitionOut,
});

/**
 * ซับที่มีอยู่แล้วบนไทม์ไลน์: ข้อความที่วางตำแหน่งและขนาดเดียวกันบนแทร็กเดียวกัน ต่อเนื่องกันไปหลายบรรทัด
 * (ป้ายหัวข้อด้านบนจอหรือข้อความที่ใส่ห่าง ๆ ไม่นับ)
 */
export function existingSubtitles(clips: TimelineClip[], { height }: Pick<SequenceSettings, 'height'>): TimelineClip[] {
  const groups = new Map<string, TimelineClip[]>();
  for (const c of clips) {
    if (c.type !== 'text' || !c.textStyle) continue;
    const key = [c.trackId, c.effects.posX, c.effects.posY, c.textStyle.fontSize].join('|');
    const group = groups.get(key);
    if (group) group.push(c);
    else groups.set(key, [c]);
  }
  return [...groups.values()].filter((g) => {
    if (g.some((c) => c.id.startsWith('sub_'))) return true;
    const span = Math.max(...g.map(endOf)) - Math.min(...g.map((c) => c.startTime));
    return g.length >= 5 && g[0].effects.posY > -height / 4 && g.reduce((n, c) => n + c.duration, 0) > span * 0.6;
  }).flat().sort((x, y) => x.startTime - y.startTime);
}

/** หน้าตาที่ซับส่วนใหญ่ใช้ */
export function commonLook(subtitles: TimelineClip[]): SubtitleLook | null {
  const votes = new Map<string, number>();
  for (const c of subtitles) {
    const look = JSON.stringify(lookOf(c));
    votes.set(look, (votes.get(look) || 0) + 1);
  }
  const [best] = [...votes].sort((x, y) => y[1] - x[1]);
  return best ? JSON.parse(best[0]) : null;
}

interface Timeline {
  clips: TimelineClip[];
  tracks: Track[];
  assets: Record<string, MediaAsset>;
}

/** แทร็กที่ว่างตลอดช่วงเหล่านี้และอยู่เหนือภาพ (overText = เหนือข้อความอื่นด้วย) เรียงจากล่างขึ้นบน */
function freeTracks({ clips, tracks, assets }: Timeline, spans: Pick<SrtCue, 'start' | 'end'>[], overText = false): Track[] {
  const video = tracks.filter((t) => t.type === 'video');
  const during = clips.filter((c) => spans.some((s) => c.startTime < s.end - 0.001 && endOf(c) > s.start + 0.001));
  // โลโก้และเอฟเฟกต์จากคลังซ้อนทับข้อความได้ แต่ภาพอื่นต้องอยู่ใต้ข้อความ
  const under = (c: TimelineClip) => c.enabled && (c.type === 'text' ? overText : !isLibraryFile(assets[c.assetId]));
  const highest = Math.max(-1, ...video.filter((t) => during.some((c) => c.trackId === t.id && under(c))).map((t) => t.order));
  return video
    .filter((t) => !t.locked && !t.muted && t.order > highest && !during.some((c) => c.trackId === t.id))
    .sort((x, y) => x.order - y.order);
}

/** แทร็กสำหรับซับ: แทร็กเดิมของซับ → V3 → แทร็กว่างที่ต่ำที่สุด · ไม่มีคืน null */
export function subtitleTrack(timeline: Timeline, cues: SrtCue[], previous?: string): Track | null {
  const free = freeTracks(timeline, cues);
  return free.find((t) => t.id === previous) ?? free.find((t) => t.name === 'V3') ?? free[0] ?? null;
}

/** แทร็กสำหรับข้อความใหม่ ต้องอยู่เหนือข้อความอื่นจึงจะเห็นแน่: V3 → แทร็กว่างที่ต่ำที่สุด · ไม่มีคืน null */
export function titleTrack(timeline: Timeline, start: number, end: number): Track | null {
  const free = freeTracks(timeline, [{ start, end }], true);
  return free.find((t) => t.name === 'V3') ?? free[0] ?? null;
}
