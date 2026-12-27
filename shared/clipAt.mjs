// ค่าของคลิป ณ วินาทีหนึ่ง: keyframe และทรานซิชัน · จอพรีวิวใช้กับทุกคลิป ส่วน Export ใช้กับข้อความทั้งหมด และทรานซิชันของภาพ (keyframe ของภาพให้ FFmpeg คิด)

/** ค่าจาก keyframe ที่วินาที localTime (นับจากต้นคลิป) */
export function valueAt(track, localTime, fallback) {
  if (!track || track.length === 0) return fallback;
  const sorted = [...track].sort((a, b) => a.time - b.time);
  if (localTime <= sorted[0].time) return sorted[0].value;
  if (localTime >= sorted.at(-1).time) return sorted.at(-1).value;
  const next = sorted.findIndex((k) => k.time >= localTime);
  const [a, b] = [sorted[next - 1], sorted[next]];
  const span = b.time - a.time;
  return span <= 1e-6 ? b.value : a.value + ((b.value - a.value) * (localTime - a.time)) / span;
}

export function effectsAt(clip, localTime) {
  const { effects, keyframes } = clip;
  if (!keyframes) return effects;
  const now = { ...effects };
  for (const key of ['posX', 'posY', 'scale', 'opacity', 'volume']) now[key] = valueAt(keyframes[key], localTime, effects[key]);
  return now;
}

/** ทรานซิชันหัวและท้ายคลิป → ความทึบ ระยะเลื่อน (px ของโปรเจกต์) และสีที่ย้อม */
export function transitionAt(clip, localTime, sequenceWidth) {
  const out = { opacityMul: 1, slideX: 0, dipColor: null, dipAmount: 0 };
  const apply = (tr, elapsed, side) => {
    if (!tr || tr.type === 'none' || !(tr.duration > 0.01) || elapsed >= tr.duration) return;
    const p = Math.max(0, Math.min(1, elapsed / tr.duration));
    const left = (1 - p) ** 2; // เหลืออีกเท่าไร ช้าลงตอนใกล้ถึง
    if (tr.type === 'dissolve') out.opacityMul *= 1 - left;
    else if (tr.type === 'fade-black' || tr.type === 'fade-white') {
      out.dipColor = tr.type === 'fade-black' ? '#000000' : '#ffffff';
      out.dipAmount = Math.max(out.dipAmount, left);
    } else if (tr.type === 'slide-left') out.slideX += side * left * sequenceWidth;
    else if (tr.type === 'slide-right') out.slideX -= side * left * sequenceWidth;
  };
  apply(clip.transitionIn, localTime, 1);
  apply(clip.transitionOut, clip.duration - localTime, -1);
  return out;
}
