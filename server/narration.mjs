// ============================================================
// จับคู่เสียงพากย์ที่อัดรวดเดียวกับบท: อ่านบทที่แชตเขียนไว้ แล้วไล่ดูว่าแต่ละช่วงของเสียงคือประโยคไหน
// พูดซ้ำใช้รอบล่าสุด · พูดเพิ่มจากบทเก็บไว้ตามลำดับที่พูด · ตัวถอดเสียงฟังผิดได้ จึงเทียบแบบใกล้เคียง และซับสะกดตามบท
// ไฟล์นี้ไม่อ่านดิสก์และไม่รู้จักไทม์ไลน์ (การวางลงโปรเจกต์อยู่ใน voice.mjs)
// ============================================================

const thai = new Intl.Segmenter('th', { granularity: 'word' });
const r2 = (n) => Math.round(n * 100) / 100;

// ---------- อ่านบท ----------

const CLOCK = '(\\d{1,2}:)?\\d{1,3}:\\d{2}(?:\\.\\d+)?';
const SPAN = new RegExp(`(${CLOCK})\\s*[–—-]\\s*(${CLOCK})`);
const NUMBERED = new RegExp(`^\\s*(\\d+)[.)]\\s*\\**(${CLOCK})\\**\\s*[·:|–—-]\\s*(.+)$`);
const toSeconds = (clock) => clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

const SILENT = /ไม่ต้องพาก|ไม่ต้องพูด|ปล่อยเงียบ|ไม่ต้องอัด/;
const LATER = /ยังไม่ต้องอัด|เสริม/;

/** ตัดของที่เขียนไว้บอกคนอ่าน: *(หมายเหตุ)* (หน้า) (เสียง) ตัวหนา และ / ที่แปลว่าเว้นจังหวะ */
const spokenText = (s) =>
  s.replace(/\*\([^)]*\)\*/g, ' ').replace(/[([](?:หน้า|เสียง|ภาพ|เว้น|หยุด|ยิ้ม|หัวเราะ)[^)\]]*[)\]]/g, ' ').replace(/^\s*[*_]+[([].*[)\]][*_]+\s*$/, '')
    .replace(/[*_`]+/g, '').replace(/\s\/\s/g, ' ').replace(/\s+/g, ' ').trim();

/** หัวข้อของช่วง: ไม่เอาเวลา เลขข้อ และหมายเหตุในวงเล็บ */
const titleOf = (s) =>
  s.replace(SPAN, '').replace(/[*#]+/g, '').replace(/\([^)]*\)/g, ' ').replace(/^\s*\d+[.)]\s*/, '').replace(/^[\s·:|–—-]+|[\s·:|–—-]+$/g, '').replace(/\s+/g, ' ').trim();

/**
 * บทพากย์ → [{ title, start, end, lines: [{ text, at, optional, no: เลขข้อที่เขียนไว้ }] }] · start, end, at = วินาทีบนไทม์ไลน์ หรือ null ถ้าบทไม่ได้บอก
 * รับบทได้สามแบบ: ข้อที่มีเวลา "1. **0:27.2** · …" · บรรทัด "> …" ใต้หัวข้อ · ย่อหน้าธรรมดา (บทของแอนิเมชัน)
 */
export function readScript(raw) {
  const rows = raw.normalize('NFC').replace(/^\uFEFF/, '').split(/\r?\n/);
  const size = (list) => list.reduce((n, s) => n + s.length, 0);
  const isHead = (s) => /^#{1,6}\s/.test(s) || (/^\*\*.+\*\*(\s*\([^)]*\))?$/.test(s) && !/[.!?]\*\*$/.test(s));
  const isNote = (s) => /^([-*+]\s|---|===|\||!\[|<)/.test(s) || /^[*_]+[([].*[)\]][*_]+$/.test(s);
  const quoted = rows.filter((s) => /^>\s?/.test(s.trim()));
  const plain = rows.map((s) => s.trim()).filter((s) => s && !/^>/.test(s) && !isHead(s) && !isNote(s));
  const style = rows.some((s) => NUMBERED.test(s)) ? 'numbered' : size(quoted) >= size(plain) ? 'quoted' : 'plain';

  const sections = [];
  let now = null;
  const open = (title, span, optional) => sections.push((now = { title, start: span ? toSeconds(span[1]) : null, end: span ? toSeconds(span[3]) : null, optional, lines: [] }));
  for (const row of rows) {
    const s = row.trim();
    if (!s || /^(---|===)/.test(s)) continue;
    if (/^#\s/.test(s) && !sections.length) continue; // ชื่อบท
    if (isHead(s)) {
      const own = LATER.test(s);
      // หัวข้อย่อยใต้หัวข้อที่ "ยังไม่ต้องอัด" ยังเป็นส่วนเสริมอยู่
      open(titleOf(s), SPAN.exec(s), own || (!/^#/.test(s) && Boolean(now?.optional)));
      now.silent = SILENT.test(s) && !own;
      continue;
    }
    let text = null;
    let at = null;
    let no = null;
    if (style === 'numbered') {
      const m = NUMBERED.exec(s);
      if (m) [no, at, text] = [Number(m[1]), toSeconds(m[2]), m[4]];
    } else if (style === 'quoted') text = /^>\s?(.*)$/.exec(s)?.[1] ?? null;
    else if (!isNote(s) && !s.startsWith('>')) text = s;
    if (text === null || (SILENT.test(text) && style !== 'numbered') || now?.silent) continue;
    const numbered = /^\**\s*(\d+)[.)]\s+(?=\D)/.exec(text); // "7. ป้ายบอกว่า…" เลขข้อไม่ใช่คำพูด
    if (numbered && style !== 'numbered') [no, text] = [Number(numbered[1]), text.slice(numbered[0].length)];
    if (/^\([^()]*\)$/.test(text.trim())) continue; // หมายเหตุทั้งบรรทัด
    text = spokenText(text);
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    if (!now && style === 'plain' && rows.some((x) => isHead(x.trim()) && !/^#\s/.test(x.trim()))) continue; // คำอธิบายก่อนถึงช่วงแรก
    if (!now) open('', null, false);
    now.lines.push({ text, at, optional: now.optional, ...(no !== null && { no }) });
  }
  // หัวข้อที่ไม่มีคำพูดใช้บอกได้ว่าช่วงก่อนหน้าจบตรงไหน แต่ไม่มีเวลาด้วยก็ไม่มีประโยชน์
  return sections.filter((x) => x.lines.length || x.start !== null).map(({ silent: _silent, optional: _optional, ...x }) => x);
}

// ---------- เทียบเสียง ----------

const DIGIT = 'ศูนย์ หนึ่ง สอง สาม สี่ ห้า หก เจ็ด แปด เก้า'.split(' ');
const PLACE = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
/** 750 → เจ็ดร้อยห้าสิบ · 15.6 → สิบห้าจุดหก · 1586 ที่เป็นเบอร์โทรอ่านไม่ตรง แต่เทียบแบบใกล้เคียงก็ยังหาเจอ */
export function readNumber(text) {
  const [whole, decimals] = text.replaceAll(',', '').split('.');
  const small = (s) => [...s].map((d, i) => {
    const place = s.length - 1 - i;
    if (d === '0') return '';
    if (place === 1) return d === '1' ? 'สิบ' : d === '2' ? 'ยี่สิบ' : `${DIGIT[d]}สิบ`;
    if (place === 0) return d === '1' && s.length > 1 && s.at(-2) !== '0' ? 'เอ็ด' : DIGIT[d];
    return d === '1' ? PLACE[place] : DIGIT[d] + PLACE[place]; // "หนึ่งร้อย" กับ "ร้อย" ถือว่าเหมือนกัน
  }).join('');
  const long = (s) => (s.length > 6 ? `${long(s.slice(0, -6))}ล้าน` : '') + small(s.slice(-6).replace(/^0+/, ''));
  const said = whole.length > 1 && whole[0] === '0' ? [...whole].map((d) => DIGIT[d]).join('') : long(whole) || DIGIT[0];
  return decimals === undefined ? said : `${said}จุด${[...decimals].map((d) => DIGIT[d]).join('')}`;
}

const LATIN = 'เอ บี ซี ดี อี เอฟ จี เอช ไอ เจ เค แอล เอ็ม เอ็น โอ พี คิว อาร์ เอส ที ยู วี ดับเบิลยู เอ็กซ์ วาย แซด'.split(' ');
/** เสียงเดียวกันแต่เขียนต่างกัน */
const SAME = [[/เค้า/g, 'เขา'], [/นึง/g, 'หนึ่ง'], [/หนึ่ง(?=ร้อย|พัน|หมื่น|แสน)/g, ''], [/มั้ย/g, 'ไหม'], [/%/g, 'เปอร์เซ็น'], [/ฯ/g, '']];
const plainSound = (s) => SAME.reduce((t, [from, to]) => t.replace(from, to), s).replace(/.์/g, '').replace(/[\u0E47-\u0E4E]/g, '').replace(/[^\p{L}\p{M}]/gu, '').toLowerCase();

/** ข้อความ → เสียงทีละตัว พร้อมตำแหน่งในข้อความเดิม [{ c, from, to }] · ตัวเลขและตัวย่ออ่านเป็นคำ ๆ ซ้ำคำก่อนหน้า */
export function soundsOf(text) {
  const out = [];
  let before = '';
  const put = (said, from, to, spread) => {
    const sound = plainSound(said);
    [...sound].forEach((c, i) => {
      const a = spread ? from + Math.floor((i * (to - from)) / sound.length) : from;
      out.push({ c, from: a, to: spread ? Math.max(a + 1, from + Math.floor(((i + 1) * (to - from)) / sound.length)) : to });
    });
    if (sound) before = said;
  };
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?|[A-Za-z]+|[\u0E00-\u0E45\u0E47-\u0E7F]+|ๆ|%/g)) {
    const [s, at] = [m[0], m.index];
    if (/^\d/.test(s)) put(readNumber(s.replace(/,$/, '')), at, at + s.length);
    else if (s === 'ๆ') put(before, at, at + 1);
    else if (/^[A-Z]{1,4}$/.test(s)) put([...s].map((c) => LATIN[c.charCodeAt(0) - 65]).join(''), at, at + s.length);
    else if (/^[A-Za-z]/.test(s)) put(s, at, at + s.length, true);
    else if (s === '%') put('เปอร์เซ็นต์', at, at + 1);
    else for (const { segment, index } of thai.segment(s)) put(segment, at + index, at + index + segment.length, true);
  }
  return out;
}

const PAUSE = 0.3; // เงียบเท่านี้ขึ้นไปนับเป็นการเว้นจังหวะ
const COST = { sub: 1, extra: 0.75, skip: 0.6, off: 0.42 };
const [SAME_CHAR, EXTRA, SKIP, JUMP] = [0, 1, 2, 3];
const BIGGEST = 5e8; // ช่องของตาราง (ไบต์) เสียงราวครึ่งชั่วโมงกับบทยาวเท่ากัน

/**
 * ไล่เสียงที่พูดไปตามบท → ตำแหน่งในบทของเสียงแต่ละตัว (-1 = ไม่อยู่ในบท)
 * กระโดดกลับไปต้นประโยคหรือต้นคำได้ (พูดใหม่) ข้ามประโยคได้ (ไม่ได้พูด) และออกนอกบทได้ (พูดเพิ่ม) แต่ละอย่างมีราคา จึงเลือกแบบที่ตรงบทที่สุดทั้งไฟล์
 */
function follow(heard, script) {
  const [n, m] = [heard.length, script.length];
  if ((n + 1) * (m + 1) > BIGGEST) throw new Error('เสียงกับบทยาวเกินไป แบ่งไฟล์เสียงเป็นสองไฟล์แล้วส่งมาพร้อมกัน');
  const how = new Uint8Array((n + 1) * (m + 1));
  const jumped = new Int32Array(n + 1); // ตำแหน่งที่กระโดดมาตอนได้ยินถึงตัวที่ i · -1 = มาจากนอกบท
  const off = new Int32Array(n + 1).fill(-1); // เข้านอกบทมาจากตำแหน่งไหน · -1 = อยู่นอกบทต่อจากตัวก่อนหน้า
  const starts = script.flatMap((s, j) => (s.lineStart || s.wordStart ? [j] : []));
  let prev = new Float64Array(m + 1).fill(Infinity);
  let cur = new Float64Array(m + 1);
  let outside = 0;
  const reach = (row, i) => {
    let best = 0;
    for (let j = 1; j <= m; j++) if (row[j] < row[best]) best = j;
    const pause = i === 0 || i === n || heard[i].pause;
    const [move, back] = [row[best] + (pause ? 3 : 9), outside + (pause ? 0.8 : 4)];
    jumped[i] = move <= back ? best : -1;
    const cost = Math.min(move, back);
    for (const j of starts) {
      const c = cost + (script[j].lineStart ? 0 : pause ? 2 : 6);
      if (c < row[j]) {
        row[j] = c;
        how[i * (m + 1) + j] = JUMP;
      }
    }
    for (let j = 1; j <= m; j++) {
      if (row[j - 1] + COST.skip < row[j]) {
        row[j] = row[j - 1] + COST.skip;
        how[i * (m + 1) + j] = SKIP;
      }
    }
    return { best, cost: row[best], pause };
  };
  let top = reach(prev, 0);
  for (let i = 1; i <= n; i++) {
    const { c } = heard[i - 1];
    const at = i * (m + 1);
    const enter = top.cost + (top.pause ? 1.5 : 5);
    if (enter < outside) off[i] = top.best;
    outside = Math.min(outside, enter) + COST.off;
    cur[0] = Infinity;
    for (let j = 0; j <= m; j++) {
      const diagonal = j ? prev[j - 1] + (script[j - 1].c === c ? 0 : COST.sub) : Infinity;
      const stay = prev[j] + COST.extra;
      cur[j] = Math.min(diagonal, stay);
      how[at + j] = diagonal <= stay ? SAME_CHAR : EXTRA;
    }
    top = reach(cur, i);
    [prev, cur] = [cur, prev];
  }

  const place = new Int32Array(n).fill(-1);
  let i = n;
  let j = outside < top.cost ? -1 : top.best;
  while (i > 0) {
    if (j < 0) {
      if (off[i] >= 0) j = off[i];
      i--;
      continue;
    }
    const step = how[i * (m + 1) + j];
    if (step === SAME_CHAR) place[--i] = --j;
    else if (step === EXTRA) i--;
    else if (step === SKIP) j--;
    else j = jumped[i];
  }
  return place;
}

/**
 * level = ความดังทุก 10 มิลลิวินาที (transcripts.mjs) → { quiet: เบากว่านี้คือเงียบ, voicedFor(a, b): วินาทีที่ดังระดับเสียงพูด, voiced(a, b): สัดส่วน, islands(a, b): ก้อนเสียงพูด }
 * ตัวถอดเสียงตกคำบ่อย ช่องว่างระหว่างคำที่ยังมีเสียงอยู่จึงไม่ใช่การเว้นจังหวะ และห้ามตัดทิ้ง
 */
export function earOf(level) {
  const all = Array.from(level).sort((a, b) => a - b);
  const [floor, top] = [all[Math.floor(all.length * 0.1)] ?? 0, all[Math.floor(all.length * 0.85)] ?? 0];
  const loud = Math.max(floor + 14, top - 17);
  /** วินาทีที่มีเสียงพูดในช่วงนี้ */
  const voicedFor = (a, b) => {
    let n = 0;
    for (let i = Math.max(0, Math.round(a * 100)); i < Math.min(level.length, Math.round(b * 100)); i++) if (level[i] >= loud) n++;
    return n / 100;
  };
  /** ก้อนเสียงพูดในช่วงนี้ [[เริ่ม, จบ]] ไม่นับเสียงกระแทกสั้น ๆ */
  const islands = (a, b) => {
    const out = [];
    for (let i = Math.max(0, Math.ceil(a * 100)); i < Math.min(level.length, Math.floor(b * 100)); i++) {
      if (level[i] < loud) continue;
      if (out.length && i - out.at(-1)[1] < 20) out.at(-1)[1] = i + 1;
      else out.push([i, i + 1]);
    }
    return out.map(([x, y]) => [x / 100, y / 100]).filter(([x, y]) => voicedFor(x, y) > 0.1).map(([x, y]) => [Math.max(a, x - 0.06), Math.min(b, y + 0.12)]);
  };
  return { quiet: Math.max(floor + 8, top - 28), voicedFor, islands, voiced: (a, b) => (b > a ? voicedFor(a, b) / (b - a) : 0) };
}

/** คำที่ถอดได้ → วลี ตัดตรงที่เว้นจังหวะ */
function phrasesOf(words, ear) {
  const out = [];
  for (const w of words) {
    const last = out.at(-1);
    const [a, b] = last ? [last.at(-1)[2], w[1]] : [0, 0];
    if (last && (b - a < PAUSE || (b - a < 2.5 && ear && ear.voiced(a + 0.05, b - 0.05) > 0.6))) last.push(w);
    else out.push([w]);
  }
  return out;
}

const FILLER = /^(เอ่อ|อ่า|อืม|อ่ะ|อะ|เนี่ย|เงี้ย|น่ะ)$/;
const AGAIN = /^(เอา|ขอ)?(ใหม่|อีกที|อีกรอบ|อีกครั้ง)(นะ|ครับ|ค่ะ)*$|^(ไม่ใช่|ผิด|ขอโทษ|โทษที|เอ้ย|อุ๊ย)(ครับ|ค่ะ|ที)*$/;
/** พูดกับตัวเองว่าจะเริ่มใหม่ ("เอ่อ เอาใหม่") ไม่ใช่เนื้อหา */
const restarts = (words) => AGAIN.test(words.map(([t]) => t).filter((t) => !FILLER.test(t)).join(''));
const share = (part, whole) => (whole ? part / whole : 0);

/** ใกล้กันแค่ไหน 0–1 (ระยะแก้ไขเทียบกับตัวที่ยาวกว่า) */
function likeness(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[b.length] / Math.max(1, a.length, b.length);
}

/**
 * takes = [{ words: [[คำ, เริ่ม, จบ], …], level }] ไฟล์เสียงเรียงตามที่อัด (ไฟล์หลังคืออัดเพิ่มหรืออัดแก้) · sections จาก readScript
 * → { lines: [{ section, index, no, text, at, optional, heard: 0–1, doubt: [ตัวเลขหรือคำปฏิเสธที่ได้ยินไม่ตรง] }], phrases: วลีที่ใช้ เรียงตามบท, dropped: วลีที่ไม่ใช้ }
 * phrase = { take, start, end, words, line (ลำดับในบท), extra: พูดเพิ่มจากบท, text: สะกดตามบท, loose: มีคำที่บทไม่มี }
 */
export function matchTakes(takes, sections) {
  const lines = sections.flatMap((s, section) => s.lines.map((l) => ({ ...l, section })));
  const script = lines.flatMap((l, line) => {
    const sounds = soundsOf(l.text);
    const words = new Set([...thai.segment(l.text)].map((w) => w.index));
    return sounds.map((s, i) => ({ ...s, line, lineStart: i === 0, wordStart: words.has(s.from) && s.from !== sounds[i - 1]?.from }));
  });
  if (!script.length) throw new Error('บทพากย์นี้ไม่มีประโยคที่ต้องพูด');

  const ears = takes.map(({ level }) => (level ? earOf(level) : null));
  const phrases = takes.flatMap(({ words }, take) => {
    const list = phrasesOf(words, ears[take]).map((ws) => ({ take, words: ws }));
    const heard = list.flatMap((p, k) => p.words.flatMap(([text, a, b], w) => {
      const sounds = soundsOf(text);
      return sounds.map((s, i) => ({ ...s, phrase: k, word: w, pause: w === 0 && i === 0, a: a + ((b - a) * i) / sounds.length }));
    }));
    const place = heard.length ? follow(heard, script) : [];
    heard.forEach((h, i) => (h.place = place[i]));
    return joinScraps(list.map((p, k) => ({ ...p, sounds: heard.filter((h) => h.phrase === k) }))).flatMap((p) => splitByLine(p, script, lines));
  });

  // ---------- พูดซ้ำใช้รอบล่าสุด ----------
  const size = lines.map((_, k) => script.filter((s) => s.line === k).length);
  for (const [i, p] of phrases.entries()) {
    p.order = i;
    p.covers = new Set(p.sounds.filter((h) => h.place >= 0).map((h) => h.place));
    p.extra = share(p.covers.size, p.sounds.length) < 0.5 || p.covers.size < 3;
    p.plain = p.sounds.map((h) => h.c).join('');
    p.line = p.extra ? null : script[[...p.covers].sort((a, b) => a - b)[p.covers.size >> 1]].line;
  }
  const common = (p, q) => [...p.covers].filter((x) => q.covers.has(x)).length;
  const drop = (p, why, by) => Object.assign(p, { dropped: why, by });
  phrases.forEach((p, i) => {
    for (const q of phrases.slice(i + 1)) {
      if (p.dropped) break;
      if (q.dropped) continue;
      if (p.extra || q.extra) {
        // พูดเพิ่มจากบทแล้วพูดซ้ำทันที
        const near = q.take === p.take && q.words[0][1] - p.words.at(-1)[2] < 12;
        if (near && Math.min(p.plain.length, q.plain.length) >= 6 && likeness(p.plain, q.plain) > 0.7) drop(p, 'พูดซ้ำ', q);
        continue;
      }
      const both = common(p, q);
      if (both < 3) continue;
      if (both >= p.covers.size * 0.6) drop(p, 'พูดซ้ำ', q);
      else if (both >= q.covers.size * 0.6) drop(q, 'พูดไม่จบ', p); // เริ่มประโยคใหม่แล้วเลิกกลางคัน รอบก่อนครบกว่า
      else trimTail(p, q);
    }
  });
  // ที่พูดคั่นระหว่างรอบที่เสียกับรอบที่ใช้ ("เอาใหม่นะ") ไม่ใช่เนื้อหา
  phrases.forEach((p, i) => {
    if (p.dropped || !p.extra) return;
    if (restarts(p.words)) return void drop(p, 'คำที่พูดคั่น');
    const before = phrases[i - 1];
    if (before?.dropped !== 'พูดซ้ำ' && before?.dropped !== 'คำที่พูดคั่น') return;
    const next = phrases.slice(i + 1).find((q) => !q.extra || q.dropped);
    if (next && phrases.slice(0, i).some((q) => q.by === next)) drop(p, 'คำที่พูดคั่น');
  });

  // "เอาใหม่" ที่พูดติดกับประโยคที่ใช้
  for (const p of phrases) {
    if (p.dropped || p.extra) continue;
    const first = Math.min(...p.sounds.filter((h) => h.place >= 0).map((h) => h.word));
    const cut = [3, 2, 1].find((n) => n <= first && n < p.words.length && restarts(p.words.slice(0, n)));
    if (!cut) continue;
    p.words = p.words.slice(cut);
    p.sounds = p.sounds.filter((h) => h.word >= cut).map((h) => ({ ...h, word: h.word - cut }));
  }

  // ---------- เรียงตามบท ----------
  let last = -1;
  const used = joinMissed(phrases, ears);
  for (const p of used) {
    if (!p.extra) last = Math.min(...p.covers);
    p.key = p.extra ? last + 0.5 : last;
  }
  used.sort((p, q) => p.key - q.key || p.order - q.order);
  const covered = new Set(used.flatMap((p) => [...p.covers]));
  const at = script.map((s, j) => (covered.has(j) ? s.line : -1));
  const heard = lines.map((_, k) => share(at.filter((l) => l === k).length, size[k]));
  const exact = new Set(used.flatMap((p) => p.sounds.filter((h) => h.place >= 0 && script[h.place].c === h.c).map((h) => h.place)));
  let line = 0;
  for (const p of used) line = p.line = p.line ?? line; // ที่พูดเพิ่มไปกับประโยคก่อนหน้า

  const show = (p) => ({
    take: p.take,
    start: p.words[0][1],
    end: p.words.at(-1)[2],
    line: p.line,
    extra: p.extra,
    words: p.words,
    ...(p.dropped ? { why: p.dropped } : { pieces: spell(p, script, lines) }),
  });
  return {
    lines: lines.map((l, k) => ({ index: k, section: l.section, text: l.text, at: l.at, optional: l.optional, ...(l.no !== undefined && { no: l.no }), heard: r2(heard[k]), doubt: heard[k] < 0.4 ? [] : doubtsOf(l, k, script, exact) })),
    phrases: used.map(show),
    dropped: phrases.filter((p) => p.dropped).map(show),
  };
}

/** เศษคำที่ถอดได้แค่พยางค์สองพยางค์ ("โต" ของ "โต๊ะเราสั่ง") เป็นส่วนหนึ่งของวลีข้าง ๆ ที่ใกล้กว่า ไม่ใช่ที่พูดเพิ่ม */
function joinScraps(list) {
  const gap = (p, q) => (p && q ? q.words[0][1] - p.words.at(-1)[2] : Infinity);
  const out = [];
  const push = (p, q) => {
    // ต่อ q เข้าท้าย p
    q.sounds.forEach((h) => (h.word += p.words.length));
    p.words.push(...q.words);
    p.sounds.push(...q.sounds);
  };
  let waiting = null; // เศษที่รอต่อกับวลีถัดไป
  list.forEach((p, k) => {
    const scrap = p.sounds.length < 6 && p.sounds.filter((h) => h.place >= 0).length < 4 && !restarts(p.words);
    const [before, after] = [gap(waiting ?? out.at(-1), p), gap(p, list[k + 1])];
    if (waiting) {
      push(waiting, p);
      if (scrap && after < 0.8) return;
      out.push(waiting);
      waiting = null;
    } else if (scrap && Math.min(before, after) < 0.8) {
      if (before <= after) push(out.at(-1), p);
      else waiting = p;
    } else out.push(p);
  });
  return waiting ? [...out, waiting] : out;
}

/** สองวลีที่อัดติดกันและในบทห่างกันไม่กี่คำ ระหว่างนั้นยังมีเสียงพูด = คำที่ตัวถอดเสียงตกไป รวมเป็นวลีเดียว ซับจะได้ครบคำ */
function joinMissed(phrases, ears) {
  const out = [];
  let before = null;
  for (const q of phrases) {
    const p = before;
    before = q;
    if (q.dropped) continue;
    const last = out.at(-1);
    if (last && (p === last || p.into === last) && !last.extra && !q.extra && last.take === q.take && last.line === q.line) {
      const [from, to] = [last.words.at(-1)[2], q.words[0][1]];
      const missed = Math.min(...q.covers) - Math.max(...last.covers) - 1;
      if (missed > 0 && missed < (to - from) * 16 && ears[q.take]?.voicedFor(from, to) > 0.12) {
        q.sounds.forEach((h) => (h.word += last.words.length));
        last.words.push(...q.words);
        last.sounds.push(...q.sounds);
        for (const x of q.covers) last.covers.add(x);
        q.into = last;
        continue;
      }
    }
    out.push(q);
  }
  return out;
}

/** วลีที่พูดต่อกันข้ามข้อที่มีเวลาของตัวเอง แยกตรงช่องว่างระหว่างคำ จะได้วางคนละเวลาได้ */
function splitByLine(p, script, lines) {
  const lineOf = p.words.map((_, w) => {
    const places = p.sounds.filter((h) => h.word === w && h.place >= 0).map((h) => script[h.place].line);
    return places.length ? places[places.length >> 1] : null;
  });
  const cuts = [];
  let now = null;
  lineOf.forEach((line, w) => {
    if (line === null) return;
    const timed = now !== null && line === now + 1 && (lines[line].at !== null || lines[line].section !== lines[now].section);
    if (timed && w - (cuts.at(-1) ?? 0) >= 2 && p.words[w][1] - p.words[w - 1][2] >= 0.06) cuts.push(w);
    now = line;
  });
  return [0, ...cuts].map((from, i) => {
    const to = cuts[i] ?? p.words.length;
    return { ...p, words: p.words.slice(from, to), sounds: p.sounds.filter((h) => h.word >= from && h.word < to).map((h) => ({ ...h, word: h.word - from })) };
  });
}

/** รอบใหม่เริ่มกลางประโยคของรอบเก่า: ตัดท้ายรอบเก่าตรงคำที่รอบใหม่เริ่ม */
function trimTail(p, q) {
  const from = Math.min(...q.covers);
  const cut = p.words.findIndex((_, w) => p.sounds.some((h) => h.word === w) && p.sounds.filter((h) => h.word === w).every((h) => h.place >= from));
  if (cut <= 0 || Math.max(...p.covers) > Math.max(...q.covers)) return;
  p.words = p.words.slice(0, cut);
  p.sounds = p.sounds.filter((h) => h.word < cut);
  p.covers = new Set(p.sounds.filter((h) => h.place >= 0).map((h) => h.place));
}

// ---------- สะกดตามบท ----------

/** ช่วงนี้ของบทมีคำว่า ไม่ อย่า ห้าม: ถ้าผู้พูดใช้คำอื่นแทนไปแล้ว เติมคำนี้ซ้ำความหมายจะกลับกัน */
function denies(script, lines, from, to) {
  const part = script.slice(from, to);
  return [...new Set(part.map((x) => x.line))].some((line) => {
    const own = part.filter((x) => x.line === line);
    return /ไม่|อย่า|ห้าม/.test(lines[line].text.slice(own[0].from, own.at(-1).to));
  });
}

const NUMBER = /(?<![A-Za-z])\d[\d,.]*|(?:ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน|หมื่น|จุด){2,}/g;
/** ตัวเลขและคำว่า ไม่ อย่า ห้าม ในบทที่ได้ยินไม่ตรง: ผิดคำเดียวความหมายเปลี่ยน จึงต้องให้คนฟัง → ข้อความในบท */
function doubtsOf(line, k, script, exact) {
  const own = script.map((x, at) => ({ ...x, at })).filter((x) => x.line === k);
  return [...line.text.matchAll(NUMBER), ...line.text.matchAll(/ไม่(?!้)|อย่า|ห้าม/g)]
    .filter((m) => own.some((x) => x.from < m.index + m[0].length && x.to > m.index && !exact.has(x.at)))
    .map((m) => m[0]);
}

/**
 * คำของวลีนี้สำหรับทำซับ: ช่วงที่พูดตรงบทใช้ตัวสะกดในบท ช่วงที่พูดเองใช้คำที่ถอดได้ → [{ text, a, b, heard }]
 * text ของบทมีวรรคติดท้ายตามที่เขียน · heard = คำที่บทไม่มี (สะกดตามที่ตัวถอดเสียงได้ยิน)
 */
function spell(p, script, lines) {
  const end = p.words.at(-1)[2];
  const asHeard = (from, to) => p.words.slice(from, to).filter(([text]) => !FILLER.test(text)).map(([text, a, b]) => ({ text, a, b, heard: true }));
  if (p.extra) return asHeard(0);

  // แบ่งเป็นช่วงที่ตรงกันสลับกับช่วงที่ต่างกัน แล้วตัดสินทีละช่วงว่าจะเชื่อบทหรือเชื่อหู
  const said = p.sounds.map((h) => ({ ...h, same: h.place >= 0 && script[h.place].c === h.c }));
  const joined = (i) => said[i]?.same && said[i + 1]?.same && said[i + 1].place === said[i].place + 1;
  const solid = said.map((h, i) => h.same && ((joined(i - 1) && joined(i)) || (joined(i) && joined(i + 1)) || (joined(i - 2) && joined(i - 1))));
  const keep = new Map(); // ตำแหน่งในบท → เวลาที่พูด
  const stands = said.map(() => []); // เสียงตัวนี้แทนตำแหน่งไหนในบท
  for (let i = 0; i < said.length; ) {
    if (solid[i]) {
      keep.set(said[i].place, said[i].a);
      stands[i++] = [said[i - 1].place];
      continue;
    }
    let j = i;
    while (j < said.length && !solid[j]) j++;
    const places = said.slice(i, j).map((h) => h.place).filter((x) => x >= 0);
    const first = i ? said[i - 1].place + 1 : Math.min(...places, said[j]?.place ?? Infinity);
    const stop = j < said.length ? said[j].place : Math.max(first, ...places.map((x) => x + 1));
    const [mine, theirs] = [said.slice(i, j).map((h) => h.c).join(''), script.slice(first, stop).map((x) => x.c).join('')];
    const added = mine.length >= 5 && mine.length >= theirs.length * 1.7;
    const different = theirs.length > 9 && mine.length > 6 && likeness(mine, theirs) < 0.35;
    if (!added && !different && stop - first - mine.length < 8) {
      const [a, b] = [said[i].a, said[j]?.a ?? end];
      const every = Array.from({ length: stop - first }, (_, k) => first + k);
      for (const x of every) keep.set(x, a + ((b - a) * (x - first)) / every.length);
      for (let k = i; k < j; k++) stands[k] = every;
    }
    i = j;
  }
  // บทที่หายไปนิดเดียวระหว่างเสียงสองตัวที่ติดกัน = ตัวถอดเสียงตกคำ
  const turned = p.words.some(([text], w) => /^(ไม่|ห้าม|อย่า)/.test(text) && !said.some((h) => h.word === w && h.same)); // "ห้ามวิ่งเกิน" ที่บทเขียนว่า "วิ่งไม่เกิน"
  for (let i = 1; i < said.length; i++) {
    const [x, y] = [said[i - 1].place, said[i].place];
    const most = Math.max(8, (said[i].a - said[i - 1].a) * 16); // พูดได้ราววินาทีละ 16 เสียง
    if (solid[i - 1] && solid[i] && y - x > 1 && y - x < most && !(turned && denies(script, lines, x + 1, y))) for (let k = x + 1; k < y; k++) keep.set(k, said[i - 1].a + ((said[i].a - said[i - 1].a) * (k - x)) / (y - x));
  }

  // เป็นคำ: คำในบทที่ได้ยินเกินครึ่ง แล้วเติมคำที่ถอดได้ตรงที่ไม่มีคำในบทมาแทน
  const out = [];
  const shown = new Set();
  for (const line of new Set([...keep.keys()].map((x) => script[x].line))) {
    const { text } = lines[line];
    const sounds = script.map((x, at) => ({ ...x, at })).filter((x) => x.line === line);
    const words = [];
    for (const { segment, index } of thai.segment(text)) {
      if (/[\p{L}\p{N}]/u.test(segment) || !words.length) words.push({ text: segment, from: index });
      else words.at(-1).text += segment; // ช่องว่าง ๆ และเครื่องหมายไปกับคำก่อนหน้า
    }
    for (const w of words) {
      const inside = sounds.filter((x) => x.from < w.from + w.text.length && x.to > w.from);
      const got = inside.filter((x) => keep.has(x.at));
      if (got.length <= inside.length / 2) continue;
      for (const x of inside) shown.add(x.at);
      out.push({ text: w.text, a: keep.get(got[0].at), heard: false, line });
    }
  }
  p.words.forEach(([text, a], w) => {
    if (FILLER.test(text)) return;
    const mine = said.map((h, i) => i).filter((i) => said[i].word === w);
    const spare = mine.filter((i) => !stands[i].some((x) => shown.has(x)));
    if (spare.length > mine.length / 2) out.push({ text, a, heard: true });
    // "ของผม" ที่บทเขียนว่า "ของเรา": คำในบทแทนไปแล้วครึ่งเดียว เหลือ "ผม"
    else if (spare.length > 1 && spare.at(-1) - spare[0] === spare.length - 1) {
      const [from, to] = [said[spare[0]].from, said[spare.at(-1)].to];
      const rest = [...thai.segment(text)].filter((x) => x.index < to && x.index + x.segment.length > from).map((x) => x.segment).join('');
      if (rest !== text) out.push({ text: rest, a: said[spare[0]].a, heard: true });
    }
  });
  out.sort((x, y) => x.a - y.a);
  // คำที่ถอดได้ซ้ำกับคำในบทที่อยู่ติดกัน ("อาทิตย์หน้า|หน้า", "หลวง|หลวงพ่อ") เก็บไว้แค่ครั้งเดียว
  const sound = (w) => soundsOf(w.text).map((x) => x.c).join('');
  for (let i = out.length - 1; i >= 0; i--) {
    const [w, next, back] = [out[i], out[i + 1], out[i - 1]];
    if (!w.heard || !sound(w)) continue;
    const [mine, after, before] = [sound(w), next && !next.heard ? sound(next) : '', back && !back.heard ? sound(back) : ''];
    if ((after && after.startsWith(mine)) || (before && before.endsWith(mine))) out.splice(i, 1);
    else if (after.length > 2 && mine.endsWith(after) && next.text.trim() === w.text.slice(-next.text.trim().length)) w.text = w.text.slice(0, -next.text.trim().length);
  }
  if (!out.length) return asHeard(0);
  return out.map((w, i) => ({ text: w.text, a: r2(w.a), b: r2(out[i + 1]?.a ?? end), heard: w.heard, ...(w.line !== undefined && out[i - 1]?.line !== undefined && out[i - 1].line !== w.line && { newLine: true }) }));
}
