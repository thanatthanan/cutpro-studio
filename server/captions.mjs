// ============================================================
// แคปชันของหนึ่งคลิป: อ่านไฟล์ที่มีอยู่ (ทั้งที่แอปและแชตเขียน) ใส่เครดิตเพลงให้ครบทุกช่องทาง ตรวจข้อจำกัดของแต่ละที่
// แล้วเขียนเป็นไฟล์ที่ PostDesk อ่านได้ · ไม่แตะดิสก์และไม่โพสต์ (ดู posting.mjs)
// ============================================================

/** ช่องทางที่แอปรู้จัก เรียงตามที่เขียนลงไฟล์ */
export const CHANNELS = { youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', shopee: 'Shopee Video' };
/** ชนิดของคลิป → ช่องที่ต้องมี */
export const NEEDED = {
  affiliate: ['shopee', 'tiktok', 'facebook', 'instagram', 'youtube', 'title', 'pinned'],
  short: ['title', 'youtube', 'facebook', 'instagram', 'tiktok'],
  long: ['title', 'youtube', 'facebook'],
};
export const PARTS = ['title', ...Object.keys(CHANNELS), 'pinned', 'tags'];
export const NAMES = { ...CHANNELS, title: 'ชื่อคลิปใน YouTube', pinned: 'คอมเมนต์ปักหมุด', tags: 'แท็กของ YouTube' };

/** ตัวอักษรที่แพลตฟอร์มรับ · เช็กเมื่อ 27 ธ.ค. 2026 · Instagram ลดแฮชแท็กจาก 30 เหลือ 5 เมื่อ ธ.ค. 2025 */
const MOST = { title: 100, youtube: 5000, instagram: 2200, tiktok: 4000, shopee: 150, tags: 500 };
const MOST_TAGS = { instagram: 5 };
export const LIMITS = Object.fromEntries(Object.entries(MOST).map(([part, chars]) => [part, { chars, ...(MOST_TAGS[part] && { hashtags: MOST_TAGS[part] }) }]));

const HASHTAG = /#[^\s#]+/g;
export const hashtagsIn = (text) => String(text ?? '').match(HASHTAG) ?? [];
/** จำนวนตัวอักษรแบบที่แพลตฟอร์มนับ (สระและวรรณยุกต์นับด้วย อีโมจินับตามรหัส) */
export const sizeOf = (text) => String(text ?? '').trim().length;
const tidy = (text) => String(text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

// ---------- อ่านไฟล์แคปชันที่มีอยู่ ----------

/** หัวข้อ → ช่องที่หัวข้อนั้นพูดถึง · "YouTube และ Facebook" ใช้กับทั้งสองที่ */
function partsOf(heading) {
  const has = (re) => re.test(heading);
  if (has(/ปักหมุด|pinned/i)) return ['pinned'];
  if (has(/^\W*\d*[.)]?\s*(แท็ก|tags?\b)/i)) return ['tags'];
  if (has(/สั้น\s*\d\s*บรรทัด|ก่อนกดโพสต์|ที่มา|ป้าย\s*AI/i)) return [];
  if (has(/ชื่อคลิป/) || (has(/title/i) && !has(/description|คำอธิบาย/i))) return ['title'];
  const facebook = has(/facebook|\bFB\b/i);
  const instagram = has(/instagram|\bIG\b/i) || (!facebook && has(/reels/i));
  const out = [];
  if (has(/youtube|\bYT\b|\bshorts\b/i) || has(/^\W*คำอธิบาย/)) out.push('youtube');
  if (facebook) out.push('facebook');
  if (instagram) out.push('instagram');
  if (has(/tiktok/i)) out.push('tiktok');
  if (has(/shopee/i)) out.push('shopee');
  return out;
}

/** ข้อความที่จะคัดลอกไปวาง: ในกรอบ ``` ถ้ามี ไม่อย่างนั้นทั้งหัวข้อ · ตารางไม่ใช่แคปชัน */
function bodyOf(lines) {
  const text = lines.join('\n');
  const boxed = /^```[^\n]*\n([\s\S]*?)\n?```/m.exec(text)?.[1];
  const body = tidy(boxed ?? text.replace(/^\s*-{3,}\s*$/gm, (line, at) => (text.slice(at + line.length).trim() && text.slice(0, at).trim() ? line : '')));
  return body.startsWith('|') || body === '(ว่าง)' ? '' : body;
}

/** "ชื่อคลิป --- คำอธิบาย" แบบในชีตและแบบที่แอปเคยเขียน → [ชื่อ, คำอธิบาย] */
export function splitYoutube(text) {
  const [first, ...rest] = tidy(text).split(/\n\s*-{3,}\s*\n/);
  return rest.length ? [first.trim(), tidy(rest.join('\n\n'))] : [null, first];
}

/** ไฟล์แคปชัน .md → { title, youtube, facebook, … } เฉพาะช่องที่พบ */
export function readCaptions(text) {
  const out = {};
  const put = (part, body) => {
    if (!body || out[part]) return;
    if (part === 'youtube') {
      const [title, rest] = splitYoutube(body);
      if (title && !out.title) out.title = title;
      out.youtube = rest;
    } else out[part] = part === 'title' ? body.split('\n').find((l) => l.trim()).replace(/^\s*(\d+[.)]|-)\s+/, '').trim() : body;
  };
  const plain = String(text ?? '').replace(/\r\n?/g, '\n');
  const sections = [];
  for (const line of plain.split('\n')) {
    const heading = /^#{2,4}\s+(.+)$/.exec(line)?.[1];
    if (heading) sections.push({ heading, lines: [] });
    else sections.at(-1)?.lines.push(line);
  }
  for (const { heading, lines } of sections) for (const part of partsOf(heading)) put(part, bodyOf(lines));
  // หัวข้อ "แคปชัน" ที่ไม่บอกช่องทาง ใช้กับทุกที่ที่ยังไม่มีของตัวเอง
  const common = sections.find(({ heading }) => /^\W*\d*[.)]?\s*(?:แคปชัน|captions?\b)/i.test(heading) && !partsOf(heading).length);
  if (common) for (const part of ['youtube', 'facebook', 'instagram', 'tiktok']) put(part, bodyOf(common.lines));
  // ไฟล์ที่มีแคปชันเดียวใช้ทุกช่องทาง (คลิปแอนิเมชัน) ไม่มีหัวข้อ มีแต่กรอบ ```
  if (!Object.keys(out).length) {
    const only = /^```[^\n]*\n([\s\S]*?)\n?```/m.exec(plain)?.[1];
    if (only?.trim()) for (const part of ['youtube', 'facebook', 'instagram', 'tiktok']) out[part] = tidy(only);
  }
  return out;
}

// ---------- เครดิตเพลง ----------

/** มีชื่อเพลงและชื่อคนทำครบ แม้เขียนคนละแบบกับบรรทัดที่เตรียมไว้ */
export function hasCredit(text, credit) {
  const flat = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ');
  const [title, artist] = [/"([^"]+)"/.exec(credit)?.[1], /\bby ([^(·|]+)/i.exec(credit)?.[1]?.trim()];
  if (!title || !artist) return flat(text).includes(flat(credit));
  return flat(text).includes(flat(title)) && flat(text).includes(flat(artist));
}

/** ใส่บรรทัดเครดิตที่ยังขาด ก่อนกลุ่มแฮชแท็กท้ายแคปชัน · ช่องที่ว่างอยู่ปล่อยว่าง · tight = ไม่เว้นบรรทัด (ที่จำกัดตัวอักษร) */
export function withCredits(text, credits, tight = false) {
  const body = tidy(text);
  const missing = credits.filter((c) => !hasCredit(body, c));
  if (!body || !missing.length) return body;
  const lines = body.split('\n');
  let at = lines.length;
  while (at > 0 && (!lines[at - 1].trim() || !lines[at - 1].replace(HASHTAG, '').trim())) at--;
  const gap = tight ? '\n' : '\n\n';
  return [lines.slice(0, at).join('\n').trim(), missing.join('\n'), lines.slice(at).join('\n').trim()].filter(Boolean).join(gap);
}

// ---------- บทของคลิปยาว ----------

const hasChapters = (text) => /^\s*0?0:00\b/m.test(text ?? '');
/** ใส่รายการบทในคำอธิบาย YouTube ก่อนเครดิตและแฮชแท็ก · มีอยู่แล้วแต่เวลาไม่ตรงกับไทม์ไลน์ = เปลี่ยนให้ */
export function withChapters(text, chapters) {
  const body = tidy(text);
  if (!body || !chapters.length) return body;
  const lines = body.split('\n');
  if (hasChapters(body)) {
    const isMark = (l) => /^\s*(\d+:)?\d{1,2}:\d{2}\s+\S/.test(l);
    const from = lines.findIndex(isMark);
    let to = from;
    while (to < lines.length && isMark(lines[to])) to++;
    return [...lines.slice(0, from), ...chapters, ...lines.slice(to)].join('\n');
  }
  let at = lines.length;
  while (at > 0 && (!lines[at - 1].trim() || !lines[at - 1].replace(HASHTAG, '').trim())) at--;
  return [lines.slice(0, at).join('\n').trim(), chapters.join('\n'), lines.slice(at).join('\n').trim()].filter(Boolean).join('\n\n');
}

// ---------- ตรวจ ----------

const PRICE = /(?:฿\s*\d|\d[\d,.]*\s*(?:บาท|฿)|(?:ราคา|เหลือ)\s*(?:แค่|เพียง)?\s*\d)/;

/**
 * kind = affiliate, short หรือ long · credits = บรรทัดเครดิตที่ต้องมี · banned = คำที่ห้ามใช้ · link = ลิงก์สินค้า · skipped = ช่องที่ผู้ใช้ไม่ลง
 * → [{ level: 'fix' | 'look', part, text }] ช่องที่ยังว่างรวมเป็นข้อเดียว (missing) · fix = โพสต์ไม่ได้หรือผิดกติกา · look = อาจตั้งใจไว้แล้ว
 */
export function reviewCaptions(captions, { kind, credits = [], banned = [], link = '', skipped = [] }) {
  const out = [];
  const say = (level, part, text) => out.push({ level, part, text });
  const missing = NEEDED[kind].filter((p) => !captions[p]?.trim() && !skipped.includes(p));
  if (missing.length) out.push({ level: 'fix', missing, text: `ยังไม่มีข้อความของ ${missing.map((p) => NAMES[p]).join(', ')}` });

  for (const [p, text] of Object.entries(captions)) {
    if (!text?.trim() || !NAMES[p]) continue;
    const over = sizeOf(text) - (MOST[p] ?? Infinity);
    if (over > 0) say(p === 'shopee' ? 'look' : 'fix', p, `${NAMES[p]} เกิน ${MOST[p]} ตัวอักษรไป ${over} ตัว${p === 'shopee' && credits.length ? ' (นับบรรทัดเครดิตเพลงด้วย)' : ''}`);
    const tags = hashtagsIn(text).length;
    if (tags > (MOST_TAGS[p] ?? Infinity)) say('fix', p, `${NAMES[p]} รับแฮชแท็กไม่เกิน ${MOST_TAGS[p]} อัน ตอนนี้มี ${tags}`);
    if ((p === 'title' || p === 'youtube') && /[<>]/.test(text)) say('fix', p, `${NAMES[p]} ใช้เครื่องหมาย < และ > ไม่ได้`);
    const uncredited = CHANNELS[p] ? credits.filter((c) => !hasCredit(text, c)) : [];
    if (uncredited.length) say('fix', p, `${NAMES[p]} ยังไม่มีเครดิตเพลง ${uncredited.map((c) => /"([^"]+)"/.exec(c)?.[1] ?? c).join(', ')}`);
    const words = banned.filter((w) => w.trim() && text.toLowerCase().includes(w.trim().toLowerCase()));
    if (words.length) say('fix', p, `${NAMES[p]} มีคำที่ห้ามใช้: ${words.join(', ')}`);
    if (kind === 'affiliate' && PRICE.test(text)) say('fix', p, `${NAMES[p]} มีตัวเลขราคา: "${PRICE.exec(text)[0].trim()}"`);
    const links = text.match(/https?:\/\/\S*shopee\S*/g) ?? [];
    if (link && links.some((l) => l.replace(/[/)\].,]+$/, '') !== link.replace(/\/+$/, ''))) say('fix', p, `${NAMES[p]} มีลิงก์สินค้าไม่ตรงกับในชีต`);
  }
  if (kind === 'affiliate' && link && captions.pinned && !captions.pinned.includes(link.replace(/\/+$/, ''))) say('look', 'pinned', 'คอมเมนต์ปักหมุดไม่มีลิงก์สินค้า');
  if (kind === 'long' && captions.youtube && !hasChapters(captions.youtube)) say('look', 'youtube', 'คำอธิบาย YouTube ไม่มีรายการบท (ตั้งชื่อ Marker บนไทม์ไลน์ แล้วแอปใส่ให้)');
  return out;
}

// ---------- เขียนเป็นไฟล์ ----------

const stripTags = (s) => String(s || '').replace(HASHTAG, '').replace(/\s+\n/g, '\n').trim();

/**
 * facts = บรรทัดบอกข้อมูลของคลิป · todo = สิ่งที่ต้องทำก่อนกดโพสต์ อยู่ก่อนหัวข้อแรก PostDesk จึงไม่เอาไปปนกับแคปชัน
 * PostDesk เอาข้อความใต้หัวข้อ ## ไปทำเป็นกล่องคัดลอกทั้งก้อน จึงไม่ใส่กรอบ ``` และไม่เขียนหมายเหตุไว้ใต้หัวข้อ
 */
export function writeCaptions({ name, kind, facts = [], todo = [], captions: c, link = '' }) {
  const sections = [];
  const add = (heading, body) => body?.trim() && sections.push(`## ${heading}\n${body.trim()}\n`);
  if (kind === 'affiliate') {
    add('Shopee Video', c.shopee);
    add('TikTok', c.tiktok);
    add('Facebook Reels', c.facebook);
    add('Instagram Reels', c.instagram);
    add('YouTube Shorts (Title + Description)', c.title && c.youtube ? `${c.title}\n---\n${c.youtube}` : c.youtube);
    if (!c.youtube) add('ชื่อคลิป YouTube', c.title);
    add('ข้อความปักหมุดคอมเมนต์ (FB / IG / YT)', c.pinned);
    const first = stripTags(c.shopee || c.tiktok).split(/(?<=[!?.])\s|\n/)[0].trim();
    if (first) {
      add('สั้น 2 บรรทัด', `${first}\n🛒 ${link || '(ลิงก์ในตะกร้า)'}`);
      add('สั้น 1 บรรทัด', first);
    }
  } else {
    add('ชื่อคลิป YouTube', c.title);
    for (const p of ['youtube', 'facebook', 'instagram', 'tiktok', 'shopee']) add(`แคปชัน ${CHANNELS[p]}`, c[p]);
    add('คอมเมนต์ปักหมุด', c.pinned);
  }
  add('แท็ก YouTube', c.tags);
  const head = [`# ${name}`, '', ...facts.map((f) => `- ${f}`)];
  if (todo.length) head.push('', '**ก่อนกดโพสต์**', ...todo.map((t) => `- [ ] ${t}`));
  return `${head.join('\n')}\n\n${sections.join('\n')}`;
}
