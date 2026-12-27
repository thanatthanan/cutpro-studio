// ============================================================
// ร่างคลิปจากเรื่องที่แชตเขียน: ใช้ช็อตไหน เริ่มวินาทีที่เท่าไร ขึ้นข้อความอะไร
// แชตเลือกเรื่องและช็อต ที่นี่ทำส่วนที่คำนวณได้: ภาพเต็มจอ ตัดตรงจังหวะเพลง ปรับสี วางข้อความ ผสมเสียง
// ไฟล์นี้ร่างคลิปสั้น 9:16 (คลิปยาวอยู่ใน draftLong.mjs) ขนาด สี และตำแหน่งมาจากคลิปสั้นของช่องที่ผ่านแล้ว
// ไม่เขียนไฟล์เอง (คำสั่ง ./cutpro draft เป็นคนบันทึก)
// ============================================================
import { beatsOf } from './beats.mjs';
import {
  createKit, duck, FAINT, fields, filled, isFrom, isTexts, isYesNo, letters, levelAt, LINE, lineCount, MINT, mistakes, nameOf, newTimeline,
  nextCut, onFrame, quieter, r1, r3, tooWide, volumeFor, WHITE, YELLOW,
} from './draftKit.mjs';
import { createLong } from './draftLong.mjs';
import { measureLufs } from './loudness.mjs';
import { inParallel } from './parallel.mjs';
import { cover, fastMoves, levels, lookFor, watch } from './shotLook.mjs';

const FRAME = { width: 1080, height: 1920 };

// ---------- แผนที่แชตส่งมา ----------

const PLAN = fields('save song songAt shots', {
  title: [isTexts(3), 'รายการข้อความไม่เกิน 3 บรรทัด ["คำนำ", "คำใหญ่", "📍 สถานที่"]'],
  heading: [isTexts(2), 'รายการข้อความไม่เกิน 2 บรรทัด ["บรรทัดแรก", "บรรทัดที่สอง"]'],
  subscribe: [isYesNo, 'true หรือ false'],
});
const SHOT = fields('file at speed text small strong x y zoom', {
  seconds: [isFrom(0.5, 30), '0.5 ถึง 30'],
  sound: [(v) => v === 'loud' || v === 'soft', '"loud" หรือ "soft"'],
});

/** เวลาตัดของทุกช็อต → [0, …, จบคลิป] · ความยาวรวมเท่าที่ขอ แม้แต่ละจุดจะขยับไปหาจังหวะ */
export function cutTimes(lengths, beats) {
  const cuts = [0];
  let wanted = 0;
  for (const seconds of lengths) cuts.push(nextCut(cuts.at(-1), seconds, beats, (wanted += seconds)));
  return cuts;
}

// ---------- ข้อความ ----------

/** fit = กว้างได้ถึงเท่านี้ (px) ยาวกว่าย่อตัวอักษรลง แต่ไม่ต่ำกว่า least */
const LOOKS = {
  main: { size: 100, stroke: 9, posY: 545, fit: 750, least: 76, color: WHITE },
  small: { size: 62, stroke: 7, posY: 420, fit: 750, least: 46, color: MINT },
  heading1: { size: 76, stroke: 8, posY: -762, fit: 860, least: 56, color: WHITE },
  heading2: { size: 62, stroke: 8, posY: -672, fit: 860, least: 46, color: YELLOW },
  // บนช็อตเปิด: คำนำเอียง คำใหญ่ แล้วสถานที่
  titleTop: { size: 112, stroke: 10, posY: -714, fit: 640, least: 70, color: MINT, rotation: -7 },
  titleBig: { size: 148, stroke: 13, posY: -522, fit: 850, least: 100, color: WHITE },
  titlePlace: { size: 84, stroke: 9, posY: -354, fit: 830, least: 56, color: YELLOW },
};
const TITLE_CENTER = -30; // เยื้องซ้ายเล็กน้อย ด้านขวามีปุ่มของแพลตฟอร์ม
const READ = 15; // อ่านทันราว ๆ นี้ตัวต่อวินาที

/** แยกข้อความเปิดเป็น คำนำ · คำใหญ่ · สถานที่ (บรรทัดเดียว = คำใหญ่เสมอ) */
function titleParts(lines) {
  const rest = lines.map((l) => l.trim()).filter(Boolean);
  const place = rest.length > 2 || (rest.length > 1 && /^📍/u.test(rest.at(-1))) ? rest.pop() : undefined;
  const big = rest.pop();
  return { titleTop: rest.pop(), titleBig: big, titlePlace: place };
}

/** จัดบรรทัดที่ย่อขนาดแล้ว: ข้อความหลายบรรทัดขยายขึ้นข้างบน ข้อความเปิดชิดซ้ายเท่ากัน */
function arrange(texts) {
  const extra = (t) => (lineCount(t.content) - 1) * t.size * LINE;
  for (const t of texts.filter((x) => x.look === 'main')) {
    const above = texts.find((x) => x.look === 'small' && x.start === t.start);
    t.posY -= extra(t) / 2;
    if (above) above.posY -= extra(t);
  }
  const title = texts.filter((t) => t.look.startsWith('title'));
  if (!title.length) return;
  const big = title.find((t) => t.look === 'titleBig');
  const place = title.find((t) => t.look === 'titlePlace');
  big.posY += extra(big) / 2;
  if (place) place.posY += extra(big);
  const widest = Math.max(...title.map((t) => t.width));
  for (const t of title) t.posX = TITLE_CENTER - widest / 2 + t.width / 2 + (t === big || t.width > widest - 40 ? 0 : 25);
}

// ---------- เสียง ----------

const LEVEL = { song: -16, loud: -15, soft: -27 }; // LUFS
/** เสียงจริงที่เด่นต้องดังกว่าเพลงเท่านี้ (dB) จึงฟังออก: เสียงจริงยิ่งเบา เพลงยิ่งต้องเบา */
const UNDER_LOUD = { clear: 6, range: [0.12, 0.28] };
const SUBSCRIBE = { seconds: 4, volume: 60 };
const UNDER_BUTTON = 578; // ข้อความหลักของช็อตที่ปุ่มติดตามขึ้น หลบไปใต้ปุ่ม ส่วนบรรทัดเล็กอยู่เหนือปุ่ม

/** app = { importMedia, shots, shorts, music, transcripts, titles } ของแอปตัวที่เปิดอยู่ */
export function createDraft(app) {
  const { shorts, transcripts } = app;
  const kit = createKit(app);
  const long = createLong(kit, app);
  const given = new Map(); // งานที่กำลังร่าง → เพลงที่เลือกให้ · ร่างหลายแบบพร้อมกันยังไม่มีไฟล์ให้ดูว่าใช้เพลงไหนไปแล้ว

  async function chooseSong(wanted, file, seconds) {
    const { named, others } = await kit.songsFor(wanted, file, true);
    if (named) return named;
    const job = nameOf(file).replace(/_v\d+$/i, '');
    const taken = (song) => [...given].some(([other, g]) => other !== job && g.song === song && Date.now() - g.at < 120_000);
    for (const song of (await others()).filter((s) => !taken(s))) {
      given.set(job, { song, at: Date.now() });
      if ((await beatsOf(song)).duration >= seconds) return song;
    }
    throw new Error(`ในโฟลเดอร์ "${wanted}" ไม่มีเพลงที่ใช้ได้ (ต้องรู้ที่มา ยาวพอ และไม่ซ้ำกับ 3 งานล่าสุด) เลือกแนวอื่นหรือบอกชื่อเพลง`);
  }

  /** เริ่มเพลงตรงไหน: ท่อนที่ดนตรีเต็มแล้ว และเหลือยาวพอถึงจบคลิป */
  function songStart({ beats, clear, full, duration }, wanted, seconds) {
    const latest = Math.max(0, duration - seconds - 0.2);
    const at = wanted ?? Math.min(full, latest);
    if (!clear) return at;
    return beats.filter((b) => b <= Math.max(at, latest)).reduce((x, y) => (Math.abs(y - at) < Math.abs(x - at) ? y : x), beats[0] ?? at);
  }

  async function buildShort(plan, file) {
    const wrong = [
      ...mistakes(plan, PLAN, ['shots'], ''),
      ...(Array.isArray(plan?.shots) ? plan.shots : []).flatMap((s, i) => mistakes(s, SHOT, ['file', 'seconds'], `ช็อต ${i + 1}: `)),
    ];
    if (wrong.length) throw new Error(wrong.join('\n'));
    const asked = plan.shots.map((s, i) => ({ n: i + 1, where: `ช็อต ${i + 1}`, at: 0, speed: 1, ...filled(s) }));
    const notes = [];
    const note = (shot, text) => notes.push(`${shot.where}: ${text}`);
    await kit.findFiles(asked);

    // ---------- เพลงและจุดตัด ----------
    const requested = asked.reduce((n, s) => n + s.seconds, 0);
    const songFile = plan.song ? await chooseSong(plan.song, file, requested) : null;
    const [song, rhythm] = songFile ? await Promise.all([shorts.song({ path: songFile }), beatsOf(songFile)]) : [];
    const begins = song ? r3(songStart(rhythm, plan.songAt ?? undefined, requested)) : 0;
    const cuts = cutTimes(asked.map((s) => s.seconds), rhythm?.clear ? rhythm.beats.map((b) => b - begins) : []);
    const total = cuts.at(-1);
    if (song && rhythm.duration - begins < total - 0.1) notes.push(`เพลงเหลือ ${r1(rhythm.duration - begins)} วิ แต่คลิปยาว ${r1(total)} วิ ช่วงท้ายจะไม่มีเพลง`);

    const timeline = asked.map((s, i) => {
      const { asset } = s;
      const [start, end] = [cuts[i], cuts[i + 1]];
      const used = (end - start) * s.speed;
      let at = asset.mediaType === 'image' ? 0 : s.at;
      if (asset.mediaType === 'audio') wrong.push(`${s.where}: ${asset.name} เป็นไฟล์เสียง ไม่มีภาพ`);
      const over = asset.mediaType === 'video' ? at + used - (asset.duration - 0.05) : 0;
      if (over > at || over > 1) wrong.push(`${s.where}: ${asset.name} ยาว ${r1(asset.duration)} วิ เริ่มที่ ${s.at} แล้วเหลือไม่พอ ${r1(used)} วิ`);
      else if (over > 0) at -= over; // จุดตัดขยับตามจังหวะ เลยท้ายไฟล์ไปนิดเดียว: เริ่มเร็วขึ้นเท่านั้น
      return { ...s, start, end, at: r3(at), used, frame: cover(asset, s, FRAME) };
    });
    for (const s of timeline) if (s.frame.scale > 400) wrong.push(`${s.where}: ซูมได้ไม่เกิน ${Math.floor(((s.zoom ?? 100) * 400) / s.frame.scale)}`);
    if (wrong.length) throw new Error(wrong.join('\n'));

    // ---------- ดูภาพและฟังเสียงของแต่ละช็อต ----------
    await inParallel(timeline, 3, async (s) => {
      const frames = await watch(s.asset, s.at, s.used, s.frame.view);
      if (!frames.length) throw new Error(`${s.where}: อ่านภาพจาก ${s.asset.name} ไม่ได้`);
      s.color = lookFor(levels(frames));
      s.fast = fastMoves(frames, s.speed);
      if (s.sound && !s.asset.hasAudio) s.silent = true;
      else if (s.sound) [s.lufs, s.said] = await Promise.all([measureLufs(s.asset.path, s.at, s.used), transcripts.listen(s.asset.path, s.at, s.at + s.used).catch(() => null)]);
    });
    for (const s of timeline) {
      const twin = timeline.find((o) => o.n < s.n && o.asset.id === s.asset.id && s.asset.mediaType === 'video' && Math.min(o.at + o.used, s.at + s.used) - Math.max(o.at, s.at) > 0.5);
      if (twin) note(s, `ใช้ช่วงเดียวกับช็อต ${twin.n}`);
      if (s.frame.enlarged > 1.4) note(s, `ภาพถูกขยาย ${r1(s.frame.enlarged)} เท่าของจริง จะดูไม่ค่อยคม`);
      if (s.fast.length) note(s, `กล้องกวาดเร็วช่วง ${s.fast.map(([a, b]) => `${r1(s.at + a)}–${r1(s.at + b)}`).join(', ')} วิของไฟล์ ดูไม่ทัน ลองเลื่อนจุดเริ่ม`);
      if (s.silent || (s.sound && s.lufs === null)) note(s, 'ขอเสียงจริงไว้ แต่ช่วงนี้ไม่มีเสียง');
      if (s.said?.length) note(s, `ในเสียงจริงมีคนพูดว่า "${s.said.map(([t]) => t).join(' ')}" ฟังก่อนว่าใช้ได้ไหม`);
    }

    // ---------- ข้อความ ----------
    const button = plan.subscribe === false || total <= SUBSCRIBE.seconds * 2 ? null : await shorts.subscribeButton();
    const buttonAt = button ? Math.max(0, onFrame(total - Math.min(SUBSCRIBE.seconds, button.video.duration))) : total;
    const texts = [];
    const write = (look, content, start, end, trackId, more = {}) => content?.trim() && texts.push({ look, content: content.trim(), start, end, trackId, ...LOOKS[look], ...more });
    const opening = titleParts(plan.title ?? []);
    const [first] = timeline;
    if (opening.titleBig && first.small) note(first, 'มีข้อความเปิด (title) อยู่แล้ว จึงไม่ใส่ small ให้');
    write('titleTop', opening.titleTop, 0, first.end, 'v7');
    write('titleBig', opening.titleBig, 0, first.end, 'v4');
    write('titlePlace', opening.titlePlace, 0, first.end, 'v5');
    const headed = opening.titleBig && timeline.length > 1 ? first.end : 0;
    write('heading1', plan.heading?.[0], headed, total, 'v4');
    write('heading2', plan.heading?.[1], headed, total, 'v7');
    for (const s of timeline) {
      const beside = s.end > buttonAt;
      write('main', s.text, s.start, s.end, 'v3', { ...(beside && { posY: UNDER_BUTTON }), ...(s.strong && { color: YELLOW }) });
      if (s !== first || !opening.titleBig) write('small', s.small, s.start, s.end, 'v5', beside ? { posY: button.above } : {});
      const speed = (letters(s.text) + letters(s.small)) / (s.end - s.start);
      if (speed > READ) note(s, `ข้อความยาวไปสำหรับ ${r1(s.end - s.start)} วิ อ่านไม่ทัน`);
    }
    notes.push(...(await kit.shrink(texts, FRAME)).map(tooWide));
    arrange(texts);

    // ---------- ประกอบเป็นไทม์ไลน์ ----------
    const { add, addText, project } = newTimeline();
    const loud = []; // [[เริ่ม, จบ, ความดังของเสียงจริง]]
    for (const s of timeline) {
      const heard = s.sound && s.lufs !== null && !s.silent;
      const linkId = heard ? `shot${s.n}` : undefined;
      const { scale, posX, posY } = s.frame;
      add('v1', s.asset.mediaType, s.start, s.end, s.asset, { sourceStart: s.at, linkId }, { scale, posX, posY, speed: s.speed, ...s.color, muted: true });
      if (!heard) continue;
      const volume = volumeFor(s.lufs, LEVEL[s.sound], 200);
      add('a1', 'audio', s.start, s.end, s.asset, { sourceStart: s.at, linkId }, { speed: s.speed, volume, fadeIn: 0.1, fadeOut: 0.15 });
      if (s.sound !== 'loud') continue;
      const natural = levelAt(s.lufs, volume);
      if (natural < FAINT) note(s, 'เสียงจริงเบามาก เร่งสุดแล้วก็แทบไม่ได้ยิน');
      const before = loud.at(-1);
      if (before?.[1] === s.start) loud.splice(-1, 1, [before[0], s.end, Math.min(before[2], natural)]);
      else loud.push([s.start, s.end, natural]);
    }
    for (const t of texts) addText(t, 0.1);
    if (song) {
      const volume = volumeFor(song.lufs, LEVEL.song, 100);
      const end = Math.min(total, r3(rhythm.duration - begins));
      const quiet = loud.map(([a, b, natural]) => [a, b, quieter(volume, levelAt(song.lufs, volume), natural, UNDER_LOUD)]);
      add('a2', 'audio', 0, end, song.asset, { sourceStart: begins, keyframes: quiet.length ? { volume: duck(volume, quiet, end) } : undefined }, { volume, fadeIn: 0.02, fadeOut: 0.7 });
    }
    if (button) {
      add('v6', 'video', buttonAt, total, button.video, {}, { posY: button.posY, muted: true });
      if (button.audio) add('a3', 'audio', buttonAt, total, button.audio, {}, { volume: SUBSCRIBE.volume });
    }
    return {
      project: project(file, FRAME, [7, 3]),
      shots: timeline.map((s) => ({ n: s.n, start: s.start, end: s.end, file: s.asset.name, from: s.at, to: r3(s.at + s.used), text: [s.small, s.text].filter(Boolean).join(' / ') })),
      song: song ? { name: song.asset.name, start: begins, bpm: rhythm.bpm, clear: rhythm.clear } : null,
      notes,
    };
  }

  return {
    /**
     * file = ที่อยู่ของไฟล์ที่จะบันทึก ใช้ดูว่าเพลงซ้ำกับงานข้างเคียงไหม → { project, shots, song, notes } (คลิปยาวดูใน draftLong.mjs)
     * until = เวลาที่ต้องตอบ (คลิปยาวอ่านภาพและเสียงนาน ทำไม่ทันจะตอบว่าเหลืออีกเท่าไร สั่งซ้ำแล้วทำต่อจากเดิม)
     */
    build: (plan, file, until) => (plan && 'chapters' in Object(plan) ? long(plan, file, until) : buildShort(plan, file)),
  };
}
