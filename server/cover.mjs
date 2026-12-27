// ============================================================
// ปกของคลิป: ภาพหนึ่งเฟรมจากไทม์ไลน์ วิดีโอ หรือรูป พร้อมพาดหัว · วาดด้วยตัวเดียวกับ Export จึงได้สีและฟอนต์เดียวกับในคลิป
// ที่นี่ประกอบเป็นงานเล็ก ๆ ที่มีภาพเดียว ผู้เรียกเป็นคนวาด (ดู posting.mjs)
// ============================================================
import { templateOf } from '../shared/titleTemplates.mjs';
import { INK, MINT, newTimeline, WHITE, YELLOW } from './draftKit.mjs';
import { cover as fill } from './shotLook.mjs';

const NOW = 100; // วินาทีของภาพในงานเล็กนี้ เผื่อที่ให้ข้อความขึ้นมาก่อนนานพอจนลูกเล่นตอนเข้าจบแล้ว
const SHOWN = [NOW - 8.5, NOW + 1.5];

/** พาดหัวมาตรฐาน: 3 บรรทัด = คำนำ คำใหญ่ คำปิด · 2 บรรทัด = คำใหญ่ บรรทัดรอง · ตัวเลขเป็นของจอ 1080×1920 และ 1920×1080 */
const LOOKS = {
  tall: {
    lead: { size: 96, stroke: 10, fit: 760, least: 60, color: MINT, rotation: -5 },
    big: { size: 156, stroke: 14, fit: 900, least: 92, color: WHITE },
    under: { size: 104, stroke: 11, fit: 900, least: 60, color: YELLOW },
  },
  wide: {
    lead: { size: 84, stroke: 9, fit: 820, least: 54, color: MINT, rotation: -4 },
    big: { size: 164, stroke: 14, fit: 980, least: 96, color: WHITE },
    under: { size: 92, stroke: 10, fit: 980, least: 56, color: YELLOW },
  },
};
/**
 * ที่วางพาดหัว (กลางก้อน เป็น % ของภาพ) · แนวตั้งอยู่ในช่วง 3:4 กลางภาพ เพราะหน้าโปรไฟล์ของ Instagram และ TikTok ตัดหัวท้ายออก
 * แนวนอนชิดซ้ายบน มุมขวาล่างมีเวลาของคลิปทับ
 */
const PLACE = { tall: { x: 50, y: 25, top: 0.135, bottom: 0.865 }, wide: { x: 30, y: 27, top: 0.05, bottom: 0.9 } };
const SIDE = 0.04;
const SHADOW = INK.shadowOffsetY;
/** ปุ่มติดตามที่ลอยอยู่บนภาพ ไม่ควรอยู่บนปก */
const isButton = (asset) => /subscribe|ปุ่มติดตาม/i.test(asset?.name ?? '');

/** บรรทัดของพาดหัว → [{ role, content }] · ใส่มาครบ 3 ช่อง บรรทัดที่เว้นว่างไม่ทำให้บรรทัดอื่นเปลี่ยนหน้าที่ */
const linesOf = (title = []) =>
  title.map((l, i) => ({ role: (title.length > 2 ? ['lead', 'big', 'under'] : ['big', 'under'])[i], content: l.trim() })).filter((l) => l.content);

/**
 * project = งานที่จะหยิบเฟรม (null = ใช้ asset แทน) · asset = ข้อมูลไฟล์วิดีโอหรือรูปที่ใช้เป็นภาพ
 * look = { at, title: [บรรทัด], template, keepText, textX, textY, textSize, x, y, zoom } · measure = titles.measure
 * → { project, time, notes } งานที่วาดเฟรมเดียวที่ time แล้วได้ปก
 */
export async function coverProject({ project, asset, look, measure }) {
  const notes = [];
  const lines = linesOf(look.title);
  let [width, height] = project ? [project.sequence.width, project.sequence.height] : [look.width, look.height];
  const vertical = height > width;
  [width, height] = vertical ? [1080, Math.round((1080 * height) / width)] : [1920, Math.round((1920 * height) / width)];

  const out = newTimeline();
  let made;
  if (asset) {
    const { scale, posX, posY, enlarged } = fill(asset, { x: look.x, y: look.y, zoom: look.zoom }, { width, height });
    if (enlarged > 1.5) notes.push(`ภาพถูกขยาย ${Math.round(enlarged * 10) / 10} เท่าของจริง ปกจะไม่ค่อยคม`);
    out.add('v1', asset.mediaType, NOW - 0.5, NOW + 0.5, asset, { sourceStart: 0 }, { scale, posX, posY, muted: true });
    made = out.project('cover', { width, height }, [1, 0]);
    // วางให้วินาทีที่เลือกตรงกับเวลาของภาพพอดี แม้เลือกเฟรมแรกของไฟล์
    const at = look.at ?? 0;
    Object.assign(made.clips[0], { startTime: NOW, sourceStart: asset.mediaType === 'image' ? 0 : at, duration: 1 });
  } else {
    const at = look.at ?? 0;
    const shown = new Set(project.tracks.filter((t) => t.type === 'video' && !t.muted).map((t) => t.id));
    const hideText = lines.length > 0 && !look.keepText;
    const here = project.clips.filter((c) => shown.has(c.trackId) && c.enabled !== false && c.startTime <= at + 1e-3 && c.startTime + c.duration > at + 1e-3);
    const kept = here.filter((c) => !(hideText && c.type === 'text') && !isButton(project.assets[c.assetId]));
    if (!kept.some((c) => c.type !== 'text')) throw new Error(`ไม่มีภาพบนไทม์ไลน์ที่วินาที ${at}`);
    made = {
      ...project,
      sequence: { ...project.sequence },
      markers: [], inPoint: null, outPoint: null,
      tracks: project.tracks.filter((t) => t.type === 'video'),
      clips: kept.map((c) => ({ ...c, startTime: c.startTime - at + NOW })),
    };
    ({ width, height } = project.sequence);
  }
  if (lines.length) made = await withTitle(made, { width, height, vertical, lines, look, measure, notes });
  return { project: made, time: NOW, notes };
}

async function withTitle(project, { width, height, vertical, lines, look, measure, notes }) {
  const k = vertical ? width / 1080 : width / 1920;
  const place = PLACE[vertical ? 'tall' : 'wide'];
  const grow = (look.textSize ?? 100) / 100;
  const styled = look.template ? templateOf(look.template) : null;
  if (look.template && !styled) throw new Error(`ไม่มีเทมเพลตชื่อ "${look.template}" ดูชื่อจาก cutpro titles`);

  const texts = styled
    ? [{ template: look.template, content: lines.map((l) => l.content).join('\n'), size: null, fit: 0.88 * width, rotation: styled.rotation ?? 0 }]
    : lines.map(({ role, content }) => {
        const l = LOOKS[vertical ? 'tall' : 'wide'][role];
        return { content, size: Math.round(l.size * k * grow), stroke: Math.round(l.stroke * k * grow), fit: l.fit * k * Math.max(1, grow), least: Math.round(l.least * k), color: l.color, rotation: l.rotation ?? 0 };
      });
  const styleOf = (t) =>
    t.template
      ? { template: t.template, content: t.content, ...(t.size && { fontSize: t.size }) }
      : { ...INK, content: t.content, fontSize: t.size, strokeWidth: t.stroke, color: t.color };
  const sizeUp = () => measure(texts.map((t) => ({ textStyle: styleOf(t), effects: { rotation: t.rotation } })), { width, height });
  let sizes = await sizeUp();
  if (styled) {
    texts[0].size = Math.round((styled.style.fontSize ?? 100) * k * grow);
    texts[0].least = Math.round(texts[0].size * 0.4);
    sizes = await sizeUp();
  }
  for (let round = 0; round < 12; round++) {
    let done = true;
    texts.forEach((t, i) => {
      const wide = sizes[i].right - sizes[i].left;
      if ((wide <= t.fit && !sizes[i].wrapped) || t.size <= t.least) return;
      t.size = Math.max(t.least, Math.floor(t.size * Math.min(0.97, sizes[i].wrapped ? 0.88 : t.fit / wide)));
      if (t.stroke) t.stroke = Math.max(4, Math.round(t.size * 0.09));
      done = false;
    });
    if (done) break;
    sizes = await sizeUp();
  }
  texts.forEach((t, i) => {
    const { left, right, top, bottom } = sizes[i];
    // ตัวอักษรที่เห็นจริงห่างจากกลางข้อความเท่าไร สระบนและวรรณยุกต์ทำให้แต่ละบรรทัดสูงไม่เท่ากัน
    Object.assign(t, { wide: right - left, tall: bottom - top, midX: (left + right - width) / 2, midY: (top + bottom - height) / 2 });
    if (sizes[i].wrapped) notes.push(`พาดหัว "${t.content.replace(/\n/g, ' / ')}" ยาวเกินภาพ ตัดให้สั้นลงหรือใส่ \\n แบ่งบรรทัด`);
  });

  // เรียงลงมาเป็นก้อนเดียว แล้ววางทั้งก้อนไม่ให้พ้นขอบที่ปลอดภัย
  const wide = Math.max(...texts.map((t) => t.wide));
  const gap = (i) => (i ? (texts[i - 1].stroke + texts[i].stroke) / 2 + SHADOW * k * 2 : 0); // เส้นขอบและเงาของบรรทัดล่างไม่ทับตัวอักษรบรรทัดบน
  const tall = texts.reduce((sum, t, i) => sum + t.tall + gap(i), 0);
  const hold = (v, min, max) => (min > max ? (min + max) / 2 : Math.max(min, Math.min(max, v)));
  const cx = hold(((look.textX ?? place.x) / 100) * width, width * SIDE + wide / 2, width * (1 - SIDE) - wide / 2);
  const cy = hold(((look.textY ?? place.y) / 100) * height, height * place.top + tall / 2, height * place.bottom - tall / 2);
  let y = cy - tall / 2;
  const order = Math.max(...project.tracks.map((t) => t.order), 0);
  const tracks = [...project.tracks];
  const clips = [...project.clips];
  texts.forEach((t, i) => {
    y += gap(i);
    const id = `cover-text-${i}`;
    // แนวนอนชิดซ้ายเท่ากันทุกบรรทัด แนวตั้งอยู่กลาง
    const x = vertical || t.template ? cx : cx - wide / 2 + t.wide / 2;
    tracks.push({ id, name: `V${90 + i}`, type: 'video', order: order + 1 + i, muted: false, solo: false, locked: false });
    clips.push({
      id, trackId: id, type: 'text', assetId: '', name: 'cover', sourceDuration: 60, sourceStart: 0, enabled: true, startTime: SHOWN[0], duration: SHOWN[1] - SHOWN[0],
      textStyle: styleOf(t),
      effects: { posX: Math.round(x - width / 2 - t.midX), posY: Math.round(y + t.tall / 2 - height / 2 - t.midY), scale: 100, rotation: t.rotation, opacity: 100, speed: 1, brightness: 100, contrast: 100, saturation: 100, hue: 0, volume: 100, fadeIn: 0, fadeOut: 0, muted: false },
    });
    y += t.tall;
  });
  return { ...project, tracks, clips };
}
