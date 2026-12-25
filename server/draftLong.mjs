// ============================================================
// ร่างคลิปยาว 16:9 ของทริปเป็นบท ๆ จากเรื่องที่แชตเขียน (ดู draft.mjs)
// ต่างจากคลิปสั้นตรงที่: ช็อตที่มีคนพูดตัดตรงช่องว่างระหว่างคำ ภาพแทรกวางตรงคำที่พูด เพลงเปลี่ยนตามบทและต่อเพลงให้เมื่อหมด
// ชื่อบทขึ้นจอและเป็น Marker · ประโยคที่จะพากย์ทีหลังกลายเป็นบทพากย์พร้อมเวลา
// ขนาด ตำแหน่ง และความดังมาจากคลิปยาวของช่องที่ทำเสร็จแล้ว
// ============================================================
import { beatsOf } from './beats.mjs';
import {
  clamp, duck, FAINT, fields, filled, isFrom, isList, isText, isTexts, letters, levelAt, LINE, lineCount, mistakes, nameOf, newTimeline, nextCut, onFrame,
  quieter, r1, r3, tooWide, volumeFor, WHITE, YELLOW,
} from './draftKit.mjs';
import { measureLufs } from './loudness.mjs';
import { inParallel } from './parallel.mjs';
import { cover, fastMoves, levels, lookFor, watch } from './shotLook.mjs';

const FRAME = { width: 1920, height: 1080 };

// ---------- แผนที่แชตส่งมา ----------

const PLAN = fields('save', {
  title: [isTexts(2), 'รายการข้อความไม่เกิน 2 บรรทัด ["ชื่อเรื่อง", "บรรทัดรอง"]'],
  chapters: [isList, 'รายการบท'],
});
const CHAPTER = fields('song songAt shots', { title: [isText, 'ชื่อบท'] });
const SOUNDS = ['talk', 'loud', 'soft', false];
const SHOT = fields('file at speed text small strong x y zoom', {
  seconds: [isFrom(0.5, 600), '0.5 ถึง 600'],
  to: [isFrom(0, 1e6), 'วินาทีจบในไฟล์'],
  sound: [(v) => SOUNDS.includes(v), '"talk", "loud", "soft" หรือ false'],
  say: [isText, 'ประโยคที่จะพากย์ทีหลัง'],
  cover: [isList, 'รายการภาพแทรก'],
});
const COVER = fields('file at speed x y zoom', {
  seconds: [isFrom(0.5, 60), '0.5 ถึง 60'],
  on: [(v) => isText(v) || isFrom(0, 1e6)(v), 'คำที่พูด หรือวินาทีในไฟล์ของช็อตที่ถูกแทรก'],
});

/** แผน → รายการบท แต่ละช็อตมี id ตามตำแหน่งในแผน (บท.ช็อต) · ที่เขียนผิดบอกครบในครั้งเดียว */
function readPlan(plan) {
  const wrong = mistakes(plan, PLAN, ['chapters'], '');
  const list = (v) => (Array.isArray(v) ? v : []);
  const chapters = list(plan.chapters).map((c, i) => {
    const where = `บท ${i + 1}`;
    // บทแรกไม่มีชื่อได้ ใช้เป็นภาพเปิดเรื่อง
    wrong.push(...mistakes(c, CHAPTER, i ? ['title', 'shots'] : ['shots'], `${where}: `));
    const shots = list(c?.shots).map((given, k) => {
      const s = { id: `${i + 1}.${k + 1}`, where: `${where} ช็อต ${k + 1}`, at: 0, speed: 1, ...filled(given ?? {}) };
      const say = (text) => wrong.push(`${s.where}: ${text}`);
      wrong.push(...mistakes(given, SHOT, ['file'], `${s.where}: `));
      if ([s.seconds, s.to].every((v) => v === undefined) && !s.say) say('ขาดความยาว ใส่ seconds หรือ to (หรือ say อย่างเดียว แอปคิดความยาวจากประโยคให้)');
      if (s.seconds !== undefined && s.to !== undefined) say('ใส่ seconds หรือ to อย่างเดียว');
      if (s.to <= s.at) say('to ต้องมากกว่า at');
      if (s.say && s.sound === 'talk') say('ช็อตนี้มีคนพูดอยู่แล้ว ใส่ say อีกไม่ได้');
      s.cover = list(s.cover).map((v, n) => {
        const at = `${s.where} ภาพแทรก ${n + 1}`;
        wrong.push(...mistakes(v, COVER, ['file', 'on'], `${at}: `));
        return { id: `${s.id}${String.fromCharCode(97 + n)}`, where: at, at: 0, speed: 1, seconds: 4, ...filled(v ?? {}) };
      });
      return s;
    });
    return { where, ...filled(c ?? {}), shots };
  });
  if (wrong.length) throw new Error(wrong.join('\n'));
  return chapters;
}

// ---------- คำพูด ----------

const [BEFORE, AFTER] = [0.12, 0.25]; // เว้นก่อนคำแรกและหลังคำสุดท้าย

/**
 * จุดเริ่มและจบของช็อตที่มีคนพูด ขยับไปอยู่ในช่องว่างระหว่างคำ จะได้ไม่หั่นกลางคำ · คำที่อยู่ในช่วงเกินครึ่งคำนับว่าเอา
 * words = คำทั้งไฟล์ · loudness = ความดังทุก 10 ms → { from, to, words } · null = ช่วงนั้นไม่มีคำพูด
 */
export function speechEdges(words, loudness, from, to, duration) {
  const middle = ([, a, b]) => (a + b) / 2;
  const first = words.findIndex((w) => middle(w) >= from);
  const last = words.findLastIndex((w) => middle(w) <= to);
  if (first < 0 || last < first) return null;
  /** พูดติดกันจนไม่มีช่องว่าง: ตัดตรงที่เบาที่สุดแถวรอยต่อ */
  const quietest = (a, b) => {
    let best = [Infinity, (a + b) / 2];
    for (let f = Math.max(1, Math.round((a - 0.08) * 100)); f <= Math.round((b + 0.08) * 100); f++) {
      const sum = loudness[f - 1] + loudness[f] + loudness[f + 1];
      if (sum < best[0]) best = [sum, f / 100];
    }
    return best[1];
  };
  const between = (x, y, wanted) => {
    const start = x ? Math.min(x[2] + AFTER, duration) : 0;
    const end = y ? Math.max(y[1] - BEFORE, 0) : duration;
    return r3(start <= end ? clamp(wanted, start, end) : quietest(x[2], y[1]));
  };
  return { from: between(words[first - 1], words[first], from), to: between(words[last], words[last + 1], to), words: words.slice(first, last + 1) };
}

const squash = (s) => s.replace(/\s+/g, '').toLowerCase();
/** วินาทีในไฟล์ที่เริ่มพูดข้อความนี้ · null = ไม่ได้พูด */
function whenSaid(words, text) {
  const at = squash(words.map(([t]) => t).join('')).indexOf(squash(text));
  if (at < 0) return null;
  let length = 0;
  return words.find(([t]) => (length += squash(t).length) > at)[1];
}
const spoken = (words) => words.map(([t]) => t).join(' ');

/** ภาพแทรกของช็อตนี้ขึ้นตอนวินาทีไหนของไฟล์ (ก่อนคำที่ขอนิดหนึ่ง) ใส่ให้ที่ช่อง from */
function placeCovers(s, wrong) {
  for (const v of s.cover) {
    const said = typeof v.on === 'number' ? v.on : whenSaid(s.words ?? [], v.on);
    v.from = typeof v.on === 'number' || said === null ? said : said - 0.15;
    if (said === null) wrong.push(`${v.where}: ไม่ได้พูดคำว่า "${v.on}" ในช่วงที่ใช้ ที่ถอดได้คือ "${spoken(s.words ?? [])}"`);
    else if (v.from < s.at - 0.3 || v.from > s.at + s.used - 0.5) wrong.push(`${v.where}: on ${v.on} อยู่นอกช่วงที่ใช้ (${r1(s.at)}–${r1(s.at + s.used)} วิของไฟล์)`);
  }
  const row = s.cover.filter((v) => v.from !== null).sort((a, b) => a.from - b.from);
  row.forEach((v, i) => {
    if (i && (v.from - Math.max(row[i - 1].from, s.at)) / s.speed < FLASH) wrong.push(`${v.where}: ขึ้นห่างจากภาพแทรกก่อนหน้าไม่ถึง ${FLASH} วิ เปลี่ยน on หรือเอาออกหนึ่งภาพ`);
  });
}

/** วินาทีที่ใช้พากย์ประโยคนี้ (วัดจากเสียงพูดของช่อง) */
const sayTime = (text) => squash(text).length / 12.5 + 0.5;

// ---------- ข้อความ ----------

const INK = { shadowOffsetY: 4 };
const LOOKS = {
  film: { size: 96, stroke: 8, posY: 0, fit: 1600, least: 60, color: WHITE },
  place: { size: 54, stroke: 6, posY: 0, fit: 1600, least: 40, color: YELLOW },
  chapter: { size: 76, stroke: 7, posY: 380, fit: 1560, least: 52, color: WHITE },
  fact: { size: 54, stroke: 5, posY: 380, fit: 1560, least: 42, color: WHITE },
  label: { size: 34, stroke: 5, posY: -455, fit: 1000, least: 28, color: WHITE },
};
const LEFT = -870; // ป้ายมุมซ้ายบนชิดซ้ายตรงนี้ (px จากกลางจอ)
const FADE = 0.3;
/** วินาทีที่ต้องอยู่บนจอจึงอ่านจบ */
const readTime = (text) => Math.max(2.5, letters(text) / 13 + 1.6);

// ---------- เสียง ----------

const LEVEL = { song: -20, talk: -16, loud: -17, soft: -33 }; // LUFS
/** เสียงจริงที่เด่นต้องดังกว่าเพลงกี่ dB · range = เพลงเบาลงได้มากสุดและน้อยสุดกี่เท่า */
const UNDER = { talk: { clear: 18, range: [0.06, 0.5] }, loud: { clear: 6, range: [0.12, 0.28] } };
const JINGLE = 20; // เพลงที่สั้นกว่านี้ (วินาที) ไม่ใช้เป็นเพลงประกอบ
const PUMPING = 1.5; // เพลงไม่ดังขึ้นมาในช่องว่างที่สั้นกว่านี้
const FLASH = 0.8; // ภาพที่โผล่สั้นกว่านี้ดูเหมือนพลาด

/** 83.4 → "1:23" · decimals = ทศนิยมของวินาที */
const clock = (t, decimals = 0) => {
  const seconds = decimals ? r1(t) : Math.floor(t + 0.001);
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(decimals).padStart(decimals ? 4 : 2, '0')}`;
};

/** บทพากย์พร้อมเวลา ให้ผู้ใช้อ่านและอัด · lines = [{ time, text }] */
function scriptOf(name, chapters, total) {
  const all = chapters.flatMap((c) => c.lines);
  if (!all.length) return null;
  let n = 0;
  const parts = chapters.map((c) => {
    const talk = c.shots.some((s) => s.sound === 'talk');
    const body = c.lines.length ? c.lines.map((l) => `${++n}. **${clock(l.time, 1)}** · ${l.text}`).join('\n') : talk ? 'ไม่ต้องพากย์ ใช้เสียงที่พูดไว้ในคลิป' : 'ไม่ต้องพากย์';
    return `## ${clock(c.start)}–${clock(c.end)} · ${c.label}\n\n${body}`;
  });
  return [
    `# บทพากย์ · ${name}`,
    `- คลิปยาว ${clock(total)} นาที · พากย์ ${all.length} ข้อ รวมราว ${clock(all.reduce((sum, l) => sum + sayTime(l.text), 0))} นาที\n` +
      '- เวลาข้างหน้าคือจังหวะเริ่มพูดโดยประมาณ พูดเร็วหรือช้ากว่านี้ได้ และเปลี่ยนเป็นคำของคุณได้เลย\n' +
      '- อัดรวดเดียวเป็นไฟล์เดียวได้ เว้นเงียบระหว่างข้อราว 2 วินาที พูดผิดก็พูดข้อนั้นใหม่ต่อได้เลย',
    ...parts,
  ].join('\n\n') + '\n';
}

export function createLong(kit, { importMedia, shorts, transcripts }) {
  // ---------- ดูภาพและฟังเสียง ----------

  const measured = new Map(); // ช่วงของไฟล์ → { color, fast } หรือ { lufs, words } · แก้แผนแล้วร่างซ้ำ อ่าน NAS เฉพาะช็อตที่เปลี่ยน

  /** ดูต้นและท้ายช็อต (ช็อตยาวดูตรงกลางด้วย) ไม่ต้องอ่านทั้งช็อตจาก NAS */
  async function see({ asset, where, at, used, speed, frame }) {
    const edge = 1.2;
    const parts =
      asset.mediaType === 'image' || used <= edge * 2.5
        ? [[at, used]]
        : [[at, edge], ...(used > 15 ? [[at + used / 2, 0.2]] : []), [at + used - edge, edge]];
    const frames = await inParallel(parts, 2, ([from, seconds]) => watch(asset, from, seconds, frame.view));
    if (!frames[0].length) throw new Error(`${where}: อ่านภาพจาก ${asset.name} ไม่ได้`);
    const fast = parts.flatMap(([from], i) => fastMoves(frames[i], speed).map(([a, b]) => [from + a, from + b]));
    return { color: lookFor(levels(frames.flat())), fast };
  }

  /** ความดังและคำพูดของช่วงที่ใช้ · ไฟล์ที่ถอดเสียงไว้แล้วแทบไม่ต้องอ่านจาก NAS */
  async function hear({ asset, at, used, sound }) {
    const saved = await transcripts.about(asset.path, at, at + used);
    const words = saved?.words ?? (await transcripts.listen(asset.path, at, at + used).catch(() => null)) ?? [];
    const close = !saved || sound === 'talk' || sound === 'loud'; // เสียงที่ได้ยินชัดวัดจากไฟล์จริง
    return { words, lufs: close ? await measureLufs(asset.path, at, Math.min(used, 20)) : saved.lufs };
  }

  /** ทำงานวัดที่ยังไม่เคยทำจนถึงเวลา until → เหลืออีกกี่งาน */
  async function measure(jobs, until) {
    const todo = jobs.filter(({ key }) => !measured.has(key));
    await inParallel(todo, 3, async ({ key, run }) => Date.now() < until && measured.set(key, await run()));
    return todo.filter(({ key }) => !measured.has(key)).length;
  }

  /** รอบทพูดของไฟล์ที่มีช็อตคนพูด → { left } หรือ { said: Map ของที่อยู่ไฟล์ → { words, loudness } } */
  async function speechOf(shots, until) {
    const files = [...new Set(shots.map((s) => s.asset.path))];
    const said = new Map();
    while (files.length) {
      const items = await transcripts.status(files.map((path) => ({ id: path, path, urgent: true })));
      for (const path of files.splice(0)) {
        const { state, key, error } = items[path];
        if (state === 'ready') {
          const { words, level } = transcripts.load(key);
          said.set(path, { words, loudness: Buffer.from(level, 'base64') });
        } else if (state === 'error' || state === 'missing') throw new Error(`${shots.find((s) => s.asset.path === path).where}: ถอดเสียงไม่ได้ ${error ?? 'ไม่พบไฟล์'}`);
        else files.push(path);
      }
      if (files.length && Date.now() > until) return { left: files.length };
      if (files.length) await new Promise((r) => setTimeout(r, 500));
    }
    return { said };
  }

  // ---------- เพลง ----------

  /** เพลงที่ใช้กับบทนี้ได้ เรียงตามที่ควรหยิบ: เพลงที่บอกชื่อ แล้วเพลงอื่นในโฟลเดอร์เดียวกัน */
  async function songsOf(wanted, file) {
    const { named, others } = await kit.songsFor(wanted, file, false);
    const all = [...(named ? [named] : []), ...(await others())];
    const length = new Map(await inParallel(all, 4, async (f) => [f, (await importMedia(f, { transcribe: false })).duration]));
    const files = all.filter((f) => length.get(f) >= JINGLE);
    if (!files.length) throw new Error(`ในโฟลเดอร์ "${wanted}" ไม่มีเพลงที่ใช้ได้ (ต้องรู้ที่มา ยาวเกิน ${JINGLE} วิ และไม่ซ้ำกับ 3 งานล่าสุด) เลือกแนวอื่นหรือบอกชื่อเพลง`);
    return { named, files, length };
  }

  /** ไล่เพลงตามบท: เพลงที่ขอเล่นไปจนกว่าบทใหม่จะขอเพลงอื่น หมดก่อนก็ต่อด้วยเพลงอื่นในโฟลเดอร์เดียวกันตรงรอยตัด */
  function createPlayer(notes) {
    const used = new Set();
    const played = [];
    let folder = '';
    let queue = [];
    let now = null;
    const stop = (t) => {
      if (now && t > now.start) played.push({ ...now, end: Math.min(t, now.ends) });
      now = null;
    };
    async function next(t, at = 0) {
      stop(t);
      if (queue.every((s) => used.has(s))) {
        notes.push(`เพลงใน "${folder}" ใช้ครบแล้วตั้งแต่ ${clock(t)} จึงวนเพลงเดิม ใส่ song อื่นให้บทถัดไปถ้าไม่อยากให้ซ้ำ`);
        for (const s of queue) used.delete(s);
      }
      const file = queue.find((s) => !used.has(s));
      used.add(file);
      const [song, { beats, clear, duration }] = await Promise.all([shorts.song({ path: file }), beatsOf(file)]);
      const from = Math.min(at, Math.max(0, duration - JINGLE));
      now = { ...song, clear, at: from, start: t, ends: t + duration - from, beats: clear ? beats.map((b) => b - from + t) : [] };
    }
    return {
      stop,
      played,
      beats: () => now?.beats ?? [],
      /** need = วินาทีที่อยากให้เพลงเดียวครอบคลุม */
      async start({ song: wanted, songs, songAt }, t, need) {
        stop(t);
        if (!wanted) return;
        const { named, files, length } = songs;
        folder = wanted;
        if (named) used.delete(named); // ขอเพลงเดิมซ้ำโดยบอกชื่อ = ตั้งใจ
        // เพลงที่ยาวพอทั้งบทก่อน ไม่มีก็เริ่มจากเพลงยาวสุด จะได้เปลี่ยนเพลงน้อยครั้ง
        const rest = files.filter((f) => f !== named);
        const enough = rest.filter((f) => length.get(f) > need);
        queue = [...(named ? [named] : []), ...enough, ...rest.filter((f) => !enough.includes(f)).sort((a, b) => length.get(b) - length.get(a))];
        await next(t, songAt);
      },
      /** เพลงจะหมดก่อนช็อตนี้จบ: เปลี่ยนเพลงตรงรอยตัด · ช็อตที่ยาวมากปล่อยให้เพลงเล่นจนหมดก่อน */
      async carryOn(t, end) {
        while (now && now.ends < end - 0.3) await next(now.start >= t || now.ends - t > 20 ? now.ends : t);
      },
    };
  }

  // ---------- ร่าง ----------

  /** → { project, chapters, shots, songs, notes, script } หรือ { left, doing } เมื่อยังดูภาพหรือถอดเสียงไม่ครบ (เรียกซ้ำแล้วทำต่อจากเดิม) */
  return async function buildLong(plan, file, until) {
    const chapters = readPlan(plan);
    const shots = chapters.flatMap((c) => c.shots);
    const pictures = shots.flatMap((s) => [s, ...s.cover]);
    const notes = [];
    const note = (shot, text) => notes.push(`${shot.where}: ${text}`);
    await kit.findFiles(pictures);

    // ---------- ช่วงของไฟล์ที่ใช้ ----------
    // งานที่อ่านไฟล์นานอยู่ท้ายสุด แผนที่ผิดจะได้รู้ตั้งแต่ต้น
    const wrong = [];
    for (const c of chapters.filter((x) => x.song)) {
      const same = chapters.find((x) => x.song === c.song && x.songs);
      c.songs = same?.songs ?? (await songsOf(c.song, file).catch((err) => void wrong.push(`${c.where}: ${err.message}`)));
    }
    for (const s of pictures) {
      const { asset } = s;
      const still = asset.mediaType === 'image';
      if (asset.mediaType === 'audio') wrong.push(`${s.where}: ${asset.name} เป็นไฟล์เสียง ไม่มีภาพ`);
      if (still && s.to !== undefined) wrong.push(`${s.where}: ภาพนิ่งใช้ seconds แทน to`);
      if (s.sound === 'talk' && !asset.hasAudio) wrong.push(`${s.where}: ${asset.name} ไม่มีเสียง`);
      if (still) s.at = 0;
      s.used = s.to !== undefined ? s.to - s.at : (s.seconds ?? sayTime(s.say) + 0.6) * s.speed;
      s.frame = cover(asset, s, FRAME);
      if (s.frame.scale > 400) wrong.push(`${s.where}: ซูมได้ไม่เกิน ${Math.floor(((s.zoom ?? 100) * 400) / s.frame.scale)}`);
      if (!still && s.at + s.used > asset.duration + 1) wrong.push(`${s.where}: ${asset.name} ยาว ${r1(asset.duration)} วิ เริ่มที่ ${s.at} แล้วเหลือไม่พอ ${r1(s.used)} วิ`);
    }
    if (wrong.length) throw new Error(wrong.join('\n'));

    const talks = shots.filter((s) => s.sound === 'talk');
    const { left: silent, said } = await speechOf(talks, until);
    if (silent) return { left: silent, doing: 'ถอดเสียง' };
    for (const s of talks) {
      const { words, loudness } = said.get(s.asset.path);
      const range = speechEdges(words, loudness, s.at, s.at + s.used, s.asset.duration);
      if (range) [s.at, s.used, s.words] = [range.from, range.to - range.from, range.words];
      else wrong.push(`${s.where}: ไม่มีคนพูดในช่วง ${r1(s.at)}–${r1(s.at + s.used)} วิ ดูเวลาจาก cutpro words หรือใช้ sound แบบอื่น`);
      if (range) placeCovers(s, wrong);
    }
    if (wrong.length) throw new Error(wrong.join('\n'));

    // เสียงบรรยากาศคลอให้เองถ้าไม่ได้บอก ยกเว้นภาพเร่งความเร็ว
    const heard = shots.filter((s) => s.asset.hasAudio && s.sound !== false && (s.sound || s.speed < 1.5));
    const keyOf = (s, ...more) => JSON.stringify([s.asset.path, s.asset.size, r1(s.at), r1(s.used), ...more]);
    const look = (s) => keyOf(s, s.speed, s.frame.view);
    const ear = (s) => keyOf(s, s.sound === 'talk' || s.sound === 'loud');
    const jobs = [...pictures.map((s) => ({ key: look(s), run: () => see(s) })), ...heard.map((s) => ({ key: ear(s), run: () => hear(s) }))];
    const left = await measure(jobs, until);
    if (left) return { left, of: jobs.length, doing: 'ดูภาพและฟังเสียง' };

    const hushed = [];
    for (const s of pictures) Object.assign(s, measured.get(look(s)));
    for (const s of heard) {
      const { lufs, words } = measured.get(ear(s));
      s.words ??= words;
      if (!s.sound && words.length) hushed.push(s.id);
      else if (lufs !== null) [s.lufs, s.sound] = [lufs, s.sound || 'soft'];
      else if (s.sound) note(s, 'ขอเสียงจริงไว้ แต่ช่วงนี้เงียบสนิท');
      if (s.sound === 'loud' && words.length) note(s, `ในเสียงจริงมีคนพูดว่า "${spoken(words)}" ฟังก่อนว่าใช้ได้ไหม`);
    }
    for (const s of shots) {
      if (s.sound !== 'talk') placeCovers(s, wrong);
      if (s.sound && !s.asset.hasAudio) note(s, `ขอเสียงจริงไว้ แต่ ${s.asset.name} ไม่มีเสียง`);
    }
    if (wrong.length) throw new Error(wrong.join('\n'));
    if (hushed.length) notes.push(`ปิดเสียงจริงของช็อต ${hushed.join(', ')} ให้ เพราะมีคนพูดอยู่ (จะใช้ให้ใส่ sound)`);

    // ---------- เพลงและจุดตัด ----------
    const player = createPlayer(notes);
    const seconds = (c) => c.shots.reduce((n, s) => n + s.used / s.speed, 0);
    let t = 0;
    for (const [i, c] of chapters.entries()) {
      c.start = t;
      c.label = c.title?.trim() || 'เปิดเรื่อง';
      if (c.song !== undefined) {
        const after = chapters.slice(i + 1);
        const until = after.findIndex((x) => x.song !== undefined);
        await player.start(c, t, [c, ...(until < 0 ? after : after.slice(0, until))].reduce((n, x) => n + seconds(x), 0));
      }
      for (const s of c.shots) {
        const length = s.used / s.speed;
        await player.carryOn(t, t + length);
        s.start = t;
        t = s.end = s.sound === 'talk' ? onFrame(t + length) : nextCut(t, length, player.beats());
        const over = s.asset.mediaType === 'video' ? s.at + (s.end - s.start) * s.speed - (s.asset.duration - 0.05) : 0;
        if (over > 0) s.at = r3(Math.max(0, s.at - over)); // จุดตัดขยับตามจังหวะ เลยท้ายไฟล์ไปนิดเดียว: เริ่มเร็วขึ้นเท่านั้น
      }
      c.end = t;
    }
    const total = t;
    player.stop(total);

    // ---------- ภาพแทรก ----------
    const inserts = [];
    for (const s of shots) {
      const row = s.cover.map((v) => ({ ...v, start: s.start + (v.from - s.at) / s.speed, length: v.used / v.speed })).sort((a, b) => a.start - b.start);
      // ภาพหลักที่โผล่แวบเดียวระหว่างภาพแทรกหรือก่อนตัดช็อต ให้ภาพแทรกคลุมไปเลย
      row.forEach((v, i) => {
        v.start = onFrame(v.start - s.start < FLASH ? s.start : v.start);
        const next = row[i + 1]?.start ?? s.end;
        v.end = onFrame(v.start + v.length > next - FLASH ? next : v.start + v.length);
        const over = v.asset.mediaType === 'video' ? v.at + (v.end - v.start) * v.speed - (v.asset.duration - 0.05) : 0;
        if (over > 0) v.at = r3(Math.max(0, v.at - over));
        inserts.push({ ...v, joins: [v.start === s.start || row[i - 1]?.end === v.start, v.end === s.end || row[i + 1]?.start === v.end] });
      });
    }

    // ---------- สิ่งที่ควรดูอีกที ----------
    const body = shots.filter((s) => !(chapters.length > 1 && s.id.startsWith('1.') && !chapters[0].title)); // ภาพเปิดเรื่องยกไฮไลต์มาซ้ำได้
    for (const s of pictures) {
      if (s.fast.length) note(s, `กล้องกวาดเร็วช่วง ${s.fast.map(([a, b]) => `${r1(a)}–${r1(b)}`).join(', ')} วิของไฟล์ ดูไม่ทัน ลองเลื่อนจุดเริ่มหรือจบ`);
      if (s.frame.enlarged > 1.5) note(s, `ภาพถูกขยาย ${r1(s.frame.enlarged)} เท่าของจริง จะดูไม่ค่อยคม`);
    }
    body.forEach((s, i) => {
      const twin = s.asset.mediaType === 'video' && body.slice(0, i).find((o) => o.asset.id === s.asset.id && Math.min(o.at + o.used, s.at + s.used) - Math.max(o.at, s.at) > 0.5);
      if (twin) note(s, `ใช้ช่วงเดียวกับช็อต ${twin.id}`);
    });

    // ---------- ข้อความ ----------
    const texts = [];
    const write = (look, content, start, end, trackId, more) => texts.push({ look, content: content.trim(), start: onFrame(start), end: onFrame(end), trackId, ink: INK, ...LOOKS[look], ...more });
    /** ชื่อเรื่องและชื่อบทต้องอยู่นานพอให้อ่าน · บทที่สั้นมากไม่มีที่ให้ชื่อ */
    const named = (where, start, end) => {
      if (end - start < 2) notes.push(`${where}: บทสั้นไป ${end - start < 0.5 ? 'ไม่มีที่ให้ขึ้นชื่อ' : `ชื่ออยู่บนจอแค่ ${r1(end - start)} วิ`}`);
      return end - start >= 0.5;
    };
    const [film, place] = (plan.title ?? []).map((l) => l.trim());
    const opened = film ? Math.min(5.5, chapters[0].end - 0.2) : 0;
    if (film && named('ชื่อเรื่อง', 0.5, opened)) {
      write('film', film, 0.5, opened, 'v4');
      if (place) write('place', place, 0.5, opened, 'v3');
    }
    for (const c of chapters) {
      let free = Math.max(c.start + 0.3, c.start < opened ? opened + 0.2 : 0);
      if (c.title?.trim()) {
        const end = Math.min(free + 4, c.end - 0.2);
        if (named(c.where, free, end)) write('chapter', c.title, free, end, 'v4');
        free = Math.max(free, end + 0.2);
      }
      // ข้อความอยู่นานพออ่านจบ จึงเลยไปช็อตถัดไปได้ แต่ไม่ข้ามบทและไม่ทับข้อความถัดไป
      const written = c.shots.filter((s) => s.text?.trim()).map((s) => ({ s, start: Math.max(s.start + 0.2, free) }));
      written.forEach(({ s, start }, i) => {
        const need = readTime(s.text);
        const last = Math.min(c.end - 0.2, (written[i + 1]?.start ?? Infinity) - 0.2);
        const end = Math.min(last, start + Math.max(need, Math.min(8, s.end - 0.2 - start)));
        if (start > s.end - 1) note(s, 'ข้อความต้องรอชื่อบทหายไปก่อน จึงขึ้นตอนช็อตถัดไป ทำช็อตนี้ให้ยาวขึ้นหรือย้ายข้อความ');
        if (end - start < need * 0.75) note(s, `ข้อความอยู่บนจอ ${r1(Math.max(0, end - start))} วิ อ่านไม่ทัน (ต้องราว ${r1(need)} วิ)`);
        if (end - start > 0.5) write('fact', s.text, start, end, 'v3', s.strong && { color: YELLOW });
      });
      // ป้ายเดียวกันในช็อตติดกันขึ้นครั้งเดียวยาวไป
      for (const s of c.shots.filter((x) => x.small?.trim())) {
        const before = texts.at(-1);
        if (before?.look === 'label' && before.content === s.small.trim() && Math.abs(before.next - s.start) < 0.01) Object.assign(before, { end: onFrame(s.end - 0.1), next: s.end });
        else write('label', s.small, s.start + 0.1, s.end - 0.1, 'v5', { next: s.end });
      }
    }
    notes.push(...(await kit.shrink(texts, FRAME)).map(tooWide));
    const tall = (t) => (t ? lineCount(t.content) * t.size * LINE : 0);
    const [big, under] = ['film', 'place'].map((look) => texts.find((x) => x.look === look));
    if (big) big.posY = -tall(under) / 2;
    if (under) under.posY = tall(big) / 2;
    for (const x of texts) {
      if (x.look === 'label') x.posX = LEFT + x.width / 2;
      if (x.look === 'chapter' || x.look === 'fact') x.posY -= (tall(x) - x.size * LINE) / 2; // หลายบรรทัดขยายขึ้นข้างบน
    }

    // ---------- บทพากย์ ----------
    for (const c of chapters) {
      c.lines = c.shots.filter((s) => s.say?.trim()).map((s) => ({ s, time: s.start + 0.4, text: s.say.trim() }));
      c.lines.forEach((l, i) => {
        const busy = c.shots.find((s) => s.start > l.time && (s.sound === 'talk' || s.sound === 'loud'));
        const room = Math.min(c.lines[i + 1]?.time ?? Infinity, busy?.start ?? Infinity, c.end) - l.time;
        const need = sayTime(l.text);
        if (need > room + 0.3) note(l.s, `บทพากย์ต้องใช้ราว ${r1(need)} วิ แต่มีภาพ ${r1(room)} วิ ตัดประโยคให้สั้นลงหรือเพิ่มช็อต`);
      });
    }

    // ---------- ประกอบเป็นไทม์ไลน์ ----------
    const { add, addText, project } = newTimeline();
    const picture = (trackId, s, given) => {
      const { scale, posX, posY } = s.frame;
      add(trackId, s.asset.mediaType, s.start, s.end, s.asset, { sourceStart: s.at, ...given }, { scale, posX, posY, speed: s.speed, ...s.color, muted: true });
    };
    const loud = []; // ช่วงที่เสียงจริงเด่น: { a, b, natural, rule }
    for (const s of shots) {
      const linkId = s.lufs === undefined ? undefined : `shot${s.id}`;
      picture('v1', s, { linkId });
      if (!linkId) continue;
      const talk = s.sound === 'talk';
      const volume = volumeFor(s.lufs, LEVEL[s.sound], 200);
      add('a1', 'audio', s.start, s.end, s.asset, { sourceStart: s.at, linkId }, { speed: s.speed, volume, fadeIn: talk ? 0.05 : 0.3, fadeOut: talk ? 0.1 : 0.3 });
      if (s.sound === 'soft') continue;
      const natural = levelAt(s.lufs, volume);
      if (natural < FAINT) note(s, 'เสียงจริงเบามาก เร่งสุดแล้วก็แทบไม่ได้ยิน');
      loud.push({ a: s.start, b: s.end, natural, rule: UNDER[s.sound] });
    }
    const slow = { type: 'dissolve', duration: FADE };
    for (const v of inserts) picture('v2', v, { transitionIn: v.joins[0] ? undefined : slow, transitionOut: v.joins[1] ? undefined : slow });
    for (const x of texts) addText(x, FADE);
    player.played.forEach(({ asset, lufs, at, start, end }, i) => {
      const volume = volumeFor(lufs, LEVEL.song, 100);
      const quiet = [];
      for (const { a, b, natural, rule } of loud.filter((l) => l.b > start && l.a < end)) {
        const low = quieter(volume, levelAt(lufs, volume), natural, rule);
        const [from, to] = [Math.max(a, start) - start, Math.min(b, end) - start];
        const before = quiet.at(-1);
        if (before && from - before[1] < PUMPING) quiet.splice(-1, 1, [before[0], to, Math.min(before[2], low)]);
        else quiet.push([from, to, low]);
      }
      const keyframes = quiet.length ? { volume: duck(volume, quiet, end - start) } : undefined;
      add('a2', 'audio', start, end, asset, { sourceStart: at, keyframes }, { volume, fadeIn: i ? 0.5 : 0.02, fadeOut: Math.min(2, (end - start) / 4) });
    });

    const markers = chapters.map((c, i) => ({ id: `mk${i + 1}`, time: c.start, label: c.label, color: '#22c55e' }));
    return {
      project: project(file, FRAME, [5, 2], markers),
      chapters: chapters.map(({ label, start, end }) => ({ label, start, end })),
      shots: [...shots, ...inserts]
        .sort((a, b) => a.start - b.start || a.id.length - b.id.length)
        .map((s) => ({ id: s.id, start: s.start, end: s.end, file: s.asset.name, from: s.at, to: r3(s.at + (s.end - s.start) * s.speed), sound: s.lufs === undefined ? null : s.sound, text: s.text ?? '', words: s.sound === 'talk' ? spoken(s.words) : '' })),
      songs: player.played.map(({ asset, at, start, end, clear }) => ({ name: asset.name, from: at, start, end, clear })),
      notes,
      script: scriptOf(nameOf(file), chapters, total),
    };
  };
}
