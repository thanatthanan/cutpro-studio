// ============================================================
// ข้อความของโปรเจกต์สำหรับ Export และตัวตรวจ: วัดด้วยฟอนต์จริงของเครื่อง แล้ววาดเป็นภาพพื้นใสให้ FFmpeg วางทับ
// หน้าตาและลูกเล่นทั้งหมดมาจาก shared/titleScene.mjs ตัวเดียวกับจอในแอป
// ============================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { effectsAt, transitionAt } from '../shared/clipAt.mjs';
import { bounds, isResting, layoutTitle, reach, times, titleAt } from '../shared/titleScene.mjs';

const MEASURED = 4000; // จำขนาดของข้อความล่าสุดไว้เท่านี้
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
/** ตัวเลขสั้นลงก่อนส่งให้ตัววาด คลิปที่ขยับทุกเฟรมมีตัวเลขเป็นแสน */
const brief = (_key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

/** สั่ง render-title · started รับโปรเซสไว้ใช้ตอนผู้ใช้กดยกเลิก */
const run = (renderer, mode, input, started) =>
  new Promise((resolve, reject) => {
    const proc = spawn(renderer, [mode]);
    started?.(proc);
    const [out, err] = [[], []];
    proc.stdout.on('data', (d) => out.push(d));
    proc.stderr.on('data', (d) => err.push(d));
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`วาดข้อความไม่สำเร็จ: ${Buffer.concat(err).toString().trim() || `render-title ${code}`}`));
      try {
        resolve(JSON.parse(Buffer.concat(out).toString()));
      } catch (bad) {
        reject(bad);
      }
    });
    proc.stdin.on('error', () => {}); // ปิดไปก่อนอ่านจบ: close ด้านบนบอกแล้ว
    proc.stdin.end(JSON.stringify(input, brief));
  });

export function createTitles({ renderer }) {
  const known = new Map(); // ข้อความ + ฟอนต์ → ขนาดที่วัดได้

  /** จัดวางข้อความของทุกคลิป ตามลำดับเดิม */
  async function layouts(clips, frame) {
    const missing = new Map();
    const nothing = { ascent: 1, descent: 0, ink: [0, 0, 0, 0], span: () => 0 };
    const note = (text, font) => {
      const key = JSON.stringify([text, font]);
      if (!known.has(key)) missing.set(key, { text, ...font });
      return nothing;
    };
    for (const c of clips) layoutTitle(c.textStyle, note, frame);
    if (missing.size) {
      const found = await run(renderer, '--measure', [...missing.values()]);
      [...missing.keys()].forEach((key, i) => known.set(key, { ...found[i], span: (from, to) => found[i].at[to] - found[i].at[from] }));
    }
    const out = clips.map((c) => layoutTitle(c.textStyle, (text, font) => known.get(JSON.stringify([text, font])), frame));
    for (const key of known.keys()) if (known.size > MEASURED) known.delete(key);
    return out;
  }

  /** ที่ของข้อความบนภาพขนาด width × height ณ วินาที t ของคลิป (ลำดับเดียวกับ CSS transform ของจอพรีวิว) */
  function place(clip, t, { width, height, seqWidth, seqHeight }) {
    const ef = effectsAt({ ...clip, effects: clip.effects ?? {} }, t);
    const tr = transitionAt(clip, t, seqWidth);
    const k = (clamp(Number(ef.scale ?? 100), 10, 400) / 100) * Math.min(width / seqWidth, height / seqHeight);
    const a = ((Number(ef.rotation) || 0) * Math.PI) / 180;
    const [c, s] = [Math.cos(a) * k, Math.sin(a) * k];
    return {
      m: [c, s, -s, c, width / 2 + ((Number(ef.posX) || 0) + tr.slideX) * (width / seqWidth), height / 2 + (Number(ef.posY) || 0) * (height / seqHeight)],
      a: clamp((Number(ef.opacity ?? 100) / 100) * tr.opacityMul, 0, 1),
      tint: tr.dipAmount > 0 ? { color: tr.dipColor, amount: tr.dipAmount } : undefined,
    };
  }

  return {
    /**
     * วัดข้อความเมื่อวางบนจอขนาด width × height → [{ lines, wrapped, left, right, top, bottom }]
     * ขอบของตัวอักษรที่เห็นเป็น px จากมุมบนซ้าย ไม่รวมกล่อง เส้นขอบ และเงา · wrapped = ยาวเกินจนต้องตัดบรรทัดเพิ่ม · clips = [{ textStyle, effects }]
     */
    async measure(clips, { width, height }) {
      const all = await layouts(clips, { width, height });
      return all.map((layout, i) => {
        const { textStyle, effects } = clips[i];
        const { l, r, t, b } = bounds(layout.ink, place({ textStyle, effects, duration: 1 }, 0, { width, height, seqWidth: width, seqHeight: height }).m);
        return { lines: layout.lines.map((line) => line.text.trim()), wrapped: layout.wrapped, left: l, right: r, top: t, bottom: b };
      });
    },

    /**
     * วาดข้อความเป็นภาพพื้นใส · jobs = [{ clip, times: วินาทีของแต่ละเฟรมนับจากต้นคลิป }] · frame = { width, height, seqWidth, seqHeight, fps }
     * → ตามลำดับเดิม { input: อาร์กิวเมนต์ของ FFmpeg, filters: ต่อจากนั้น, x, y } หรือ null เมื่อไม่มีอะไรให้เห็น · ทุกไฟล์อยู่ใน dir ผู้เรียกลบเอง
     */
    async draw(jobs, frame, dir, started) {
      if (!jobs.length) return [];
      const all = await layouts(jobs.map((j) => j.clip), { width: frame.seqWidth, height: frame.seqHeight });
      const titles = [];
      const links = [];
      const out = jobs.map(({ clip, times: at }, i) => {
        const layout = all[i];
        const moving = reach(layout, clip.duration);
        const spots = at.map((t) => place(clip, t, frame));
        // แผ่นภาพกว้างแค่ที่ข้อความนี้ไปถึง ขอบเป็นเลขคู่เพราะสีในวิดีโอเก็บทีละสองพิกเซล
        const area = spots.reduce((sum, { m }) => {
          const b = bounds(moving, m);
          return { l: Math.min(sum.l, b.l), t: Math.min(sum.t, b.t), r: Math.max(sum.r, b.r), b: Math.max(sum.b, b.b) };
        }, { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity });
        const even = (v) => Math.floor(v / 2) * 2;
        const [x, y] = [even(clamp(area.l, 0, frame.width)), even(clamp(area.t, 0, frame.height))];
        const [w, h] = [even(clamp(area.r, 0, frame.width) - x + 1.999), even(clamp(area.b, 0, frame.height) - y + 1.999)].map((v, k) => Math.min(v, (k ? frame.height - y : frame.width - x)));
        if (!(w >= 2 && h >= 2)) return null;

        // ภาพของแต่ละเฟรม · ภาพเหมือนกันวาดครั้งเดียว
        const looks = at.map((t, n) => {
          const { m, a, tint } = spots[n];
          const scene = isResting(layout, t, clip.duration) ? null : titleAt(layout, t, clip.duration, { tint });
          return { t, m, a, tint, scene, key: JSON.stringify([m, a, tint, scene], brief) };
        });
        // ช่วงที่ค้างนิ่งนานที่สุดเก็บไว้ 3 เฟรม แล้วให้ FFmpeg เล่นเฟรมกลางซ้ำ ไม่ต้องอ่านไฟล์เดิมทุกเฟรม
        // (loop บางรุ่นนับ start เหลื่อมไปหนึ่งเฟรม เฟรมข้าง ๆ เหมือนกันจึงไม่เป็นไร)
        let [from, count] = [0, 0];
        for (let n = 0, start = 0; n < looks.length; n++) {
          if (looks[n].key !== looks[start].key) start = n;
          if (n - start + 1 > count) [from, count] = [start, n - start + 1];
        }
        const held = Math.min(3, count);
        const kept = looks.filter((_, n) => n < from + held || n >= from + count);

        const folder = path.join(dir, String(i));
        fs.mkdirSync(folder, { recursive: true });
        const drawn = new Map();
        const frames = [];
        kept.forEach(({ t, m, a, tint, scene, key }, n) => {
          const file = path.join(folder, `${String(n).padStart(6, '0')}.png`);
          if (drawn.has(key)) return links.push([drawn.get(key), file]);
          drawn.set(key, file);
          frames.push({ file, m: times([1, 0, 0, 1, -x, -y], m), a, ...(scene ?? titleAt(layout, t, clip.duration, { tint })) });
        });
        const fonts = [...new Map(layout.runs.map((r) => [JSON.stringify(r.font), r.font])).entries()];
        const index = new Map(fonts.map(([key], k) => [key, k]));
        titles.push({ w, h, fonts: fonts.map(([, font]) => font), runs: layout.runs.map((r) => ({ text: r.text, x: r.x, y: r.y, emoji: r.emoji, font: index.get(JSON.stringify(r.font)) })), frames });
        return {
          input: ['-framerate', String(frame.fps), '-start_number', '0', '-i', path.join(folder, '%06d.png')],
          // บอกสูตรสีเอง ไม่อย่างนั้นสีข้อความเพี้ยนเมื่อวางบนพื้นที่ไม่ได้บอกสูตรไว้
          filters: ['scale=out_color_matrix=bt709:out_range=tv', 'format=yuva420p', ...(count > held ? [`loop=loop=${count - held}:size=1:start=${from + 1}`] : [])],
          x,
          y,
        };
      });
      await run(renderer, '--draw', { titles }, started);
      for (const [from, to] of links) fs.linkSync(from, to);
      return out;
    },

    /** ติดตั้งฟอนต์เพิ่มแล้ว ขนาดที่จำไว้ใช้ไม่ได้ */
    forget: () => known.clear(),
  };
}
