// สูตรสีต่อช่อง (ต้องตรงกับ src/utils/colorMatrix.ts): out = in × gain + lift
export function colorChannels(ef = {}) {
  const temp = ef.temperature ?? 0;
  const tint = ef.tint ?? 0;
  const r = { g: ((ef.gainR ?? 100) / 100) * (1 + temp * 0.003) * (1 + tint * 0.0012), o: (ef.liftR ?? 0) / 100 };
  const g = { g: ((ef.gainG ?? 100) / 100) * (1 - tint * 0.003), o: (ef.liftG ?? 0) / 100 };
  const b = { g: ((ef.gainB ?? 100) / 100) * (1 - temp * 0.003) * (1 + tint * 0.0012), o: (ef.liftB ?? 0) / 100 };
  const identity = [r, g, b].every((c) => Math.abs(c.g - 1) < 0.001 && Math.abs(c.o) < 0.001);
  return identity ? null : { r, g, b };
}

// ffmpeg filter — คำนวณบนค่า 0..maxval ของแต่ละช่องสี
export function colorLutFilter(x) {
  const e = (c) => `clip(val*${c.g.toFixed(4)}+${(c.o * 255).toFixed(2)},minval,maxval)`;
  return `lutrgb=r='${e(x.r)}':g='${e(x.g)}':b='${e(x.b)}'`;
}

export const HDR_TO_SDR_FILTERS = [
  'colorspace=all=bt709:ispace=bt2020nc:iprimaries=bt2020:itrc=bt2020-10:format=yuv420p',
  'curves=preset=increase_contrast',
  'eq=saturation=1.22:gamma=1.06',
];

// Brightness / Contrast / Saturation / Hue ให้ตรงกับ CSS filter ที่ใช้ในหน้าจอพรีวิว
// (brightness(%) contrast(%) saturate(%) hue-rotate(deg) — สูตรตาม Filter Effects spec)
// เดิมใช้ ffmpeg eq ซึ่ง brightness เป็นการ "บวก" ค่า → ดำกลายเป็นเทา ภาพซีดกว่าพรีวิว
export function cssColorFilters(ef = {}) {
  const b = (ef.brightness ?? 100) / 100;
  const c = (ef.contrast ?? 100) / 100;
  const s = (ef.saturation ?? 100) / 100;
  const hue = Number(ef.hue || 0);
  const out = [];

  if (Math.abs(b - 1) > 0.001 || Math.abs(c - 1) > 0.001) {
    // CSS: brightness → clamp → contrast → clamp  (ทำงานบนค่า 0..maxval ของแต่ละช่อง)
    const e = `clip((clip(val*${b.toFixed(4)},0,maxval)-maxval/2)*${c.toFixed(4)}+maxval/2,0,maxval)`;
    out.push(`lutrgb=r='${e}':g='${e}':b='${e}'`);
  }

  // saturate × hue-rotate เป็นเมทริกซ์ 3×3 ต่อกัน (CSS ใช้ค่าน้ำหนัก 0.213/0.715/0.072)
  const sat = [
    [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
    [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
    [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
  ];
  const rad = (hue * Math.PI) / 180;
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);
  const hueM = [
    [0.213 + ca * 0.787 - sa * 0.213, 0.715 - ca * 0.715 - sa * 0.715, 0.072 - ca * 0.072 + sa * 0.928],
    [0.213 - ca * 0.213 + sa * 0.143, 0.715 + ca * 0.285 + sa * 0.14, 0.072 - ca * 0.072 - sa * 0.283],
    [0.213 - ca * 0.213 - sa * 0.787, 0.715 - ca * 0.715 + sa * 0.715, 0.072 + ca * 0.928 + sa * 0.072],
  ];
  const m = hueM.map((row) => [0, 1, 2].map((j) => row.reduce((acc, v, k) => acc + v * sat[k][j], 0)));
  const isIdentity = m.every((row, i) => row.every((v, j) => Math.abs(v - (i === j ? 1 : 0)) < 0.0005));
  if (!isIdentity) {
    const f = (v) => v.toFixed(5);
    out.push(
      `colorchannelmixer=rr=${f(m[0][0])}:rg=${f(m[0][1])}:rb=${f(m[0][2])}` +
        `:gr=${f(m[1][0])}:gg=${f(m[1][1])}:gb=${f(m[1][2])}` +
        `:br=${f(m[2][0])}:bg=${f(m[2][1])}:bb=${f(m[2][2])}`
    );
  }
  return out;
}
