// ============================================================
// โพสต์ในแผนของช่องบน NAS (ตั้งเวลาแล้ว ลงแล้ว หรือยังเป็นแผน) และจับคู่กับคลิป · อ่านอย่างเดียว ไม่แก้แผนและไม่โพสต์
// ตารางโพสต์จดแค่ชื่อเรื่อง ไม่ได้จดว่าใช้ไฟล์ไหน คู่ที่รู้แน่มาจากบันทึกการโพสต์ที่มีทั้งชื่อวิดีโอและลิงก์ นอกนั้นแอปเสนอจากข้อความแล้วให้ผู้ใช้ยืนยัน
// ============================================================
import fs from 'node:fs/promises';
import path from 'node:path';
import { splitVersion } from './versions.mjs';

const PLAN = 'plan_data.json';
const HISTORY = 'history_data.json';
const VIDEO_TYPE = { คลิปยาว: 'long', คลิปสั้น: 'short' }; // รูปชุดและรูปเดี่ยวไม่ใช่คลิป
const nfc = (s) => String(s ?? '').normalize('NFC');
const flat = (s) => nfc(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

const readDir = async (dir) => {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return [];
    throw err;
  }
};

/** เลขหรือรหัสของโพสต์ในลิงก์: YouTube, TikTok, Instagram, Facebook */
export const idsIn = (text) =>
  [...nfc(text).matchAll(/(?:youtu\.be\/|\/shorts\/|[?&]v=|\/video\/|\/reel\/|\/p\/)([\w-]{8,})/g)].map((m) => m[1]);

/** ตารางโพสต์ของช่อง → { posts: [{ key, title, kind, platform, at, status, url, note, ai }], updated } · ไม่มีตาราง = null */
export async function readPosts(root) {
  const skills = path.join(root, '.agents', 'skills');
  for (const { name } of await readDir(skills)) {
    const dir = path.join(skills, name);
    const files = (await readDir(dir)).map((f) => f.name);
    if (!files.includes(PLAN)) continue;
    const read = async (file) => (files.includes(file) ? JSON.parse(await fs.readFile(path.join(dir, file), 'utf8')) : {});
    const [plan, history] = await Promise.all([read(PLAN), read(HISTORY)]);
    const all = [...(history.posts ?? []).map((p) => ({ status: 'posted', ...p })), ...(plan.posts ?? [])];
    const posts = all
      .filter((p) => VIDEO_TYPE[p.type] && !p.hidden && /^\d{4}-\d{2}-\d{2}$/.test(p.date ?? ''))
      .map((p) => {
        const kind = VIDEO_TYPE[p.type];
        const title = nfc(p.title).trim();
        return {
          key: `${kind}:${flat(title)}`, title, kind, platform: p.platform, date: p.date, time: /^\d{2}:\d{2}$/.test(p.time ?? '') ? p.time : '',
          status: ['posted', 'scheduled'].includes(p.status) ? p.status : 'planned', url: p.url || null, note: nfc(p.note), ai: p.ai ?? null, actual: nfc(p.actual),
        };
      });
    return { posts, updated: plan.plan_updated ?? null };
  }
  return null;
}

/** บันทึกการโพสต์ (*posting*.md) → Map ของรหัสโพสต์ → ชื่อคลิป เฉพาะบรรทัดที่พูดถึงวิดีโอเดียว */
export function readLog(text, found = new Map()) {
  for (const line of nfc(text).split('\n')) {
    const bases = new Set([...line.matchAll(/([^\s|·/`()"“”]+)\.mp4\b/gi)].map((m) => splitVersion(m[1])[0]));
    if (bases.size === 1) for (const id of idsIn(line)) found.set(id, [...bases][0]);
  }
  return found;
}

const grams = (s) => {
  const text = flat(s);
  const out = new Set();
  for (let i = 0; i + 3 <= text.length; i++) out.add(text.slice(i, i + 3));
  return out;
};
/** สัดส่วนของ a ที่พบใน b ชิ้นที่พบในคลิปแทบทุกตัว เช่น "รถไฟฟ้า" มีน้ำหนักน้อย */
const share = (a, b, weight) => {
  let [all, hit] = [0, 0];
  for (const g of a) {
    const w = weight(g);
    all += w;
    if (b.has(g)) hit += w;
  }
  return all ? hit / all : 0;
};

const LIKELY = [[0.5, 0.12], [0.33, 0.25]]; // เสนอเมื่อตรงกันอย่างน้อยเท่านี้ และทิ้งห่างคลิปอันดับสองเท่านี้

/**
 * จับคู่โพสต์กับคลิปเป็นเรื่อง ๆ (ชื่อเรื่องเดียวกันทุกแพลตฟอร์ม = คลิปเดียวกัน)
 * clips = [{ id, kind: long|short, bases: [ชื่อไฟล์วิดีโอไม่รวมเลข], names, words }] · names = ชื่อคลิปและโฟลเดอร์ · words = แคปชัน
 * decided = คู่ที่ผู้ใช้เลือกแล้ว { key: id หรือ null (ไม่มีคลิปในรายการ) } · log = Map จาก readLog
 * → [{ key, title, kind, posts, clip: id หรือ null, sure, why, near }] · sure = ผู้ใช้ยืนยันหรือบันทึกการโพสต์บอกไว้ · near = คลิปที่ใกล้เคียง เรียงให้ผู้ใช้เลือก
 */
export function matchPosts(posts, clips, { decided = {}, log = new Map() } = {}) {
  const topics = new Map();
  for (const p of posts) {
    if (!topics.has(p.key)) topics.set(p.key, { key: p.key, title: p.title, kind: p.kind, posts: [] });
    topics.get(p.key).posts.push(p);
  }
  const docs = clips.map((c) => ({ ...c, names: grams(c.names.join(' ')), all: grams([...c.names, c.words].join(' ')) }));
  const seen = new Map();
  for (const d of docs) for (const g of d.all) seen.set(g, (seen.get(g) ?? 0) + 1);
  const weight = (g) => Math.log((docs.length + 1) / ((seen.get(g) ?? 0) + 0.5));
  const byBase = new Map(clips.flatMap((c) => c.bases.map((b) => [nfc(b).toLowerCase(), c.id])));

  return [...topics.values()].map((topic) => {
    if (topic.key in decided) {
      const clip = decided[topic.key];
      if (clip === null || clips.some((c) => c.id === clip)) return { ...topic, clip, sure: true, why: 'ยืนยันแล้ว' };
    }
    const logged = new Set(topic.posts.flatMap((p) => idsIn(p.url)).map((id) => byBase.get(log.get(id)?.toLowerCase())).filter(Boolean));
    if (logged.size === 1) return { ...topic, clip: [...logged][0], sure: true, why: 'บันทึกการโพสต์บอกชื่อไฟล์ไว้' };
    const [title, actual] = [grams(topic.title), grams(topic.posts.map((p) => p.actual.slice(0, 120)).find(Boolean) ?? '')];
    const ranked = docs
      .filter((d) => d.kind === topic.kind)
      .map((d) => ({ id: d.id, score: Math.max(share(title, d.all, weight), share(title, d.names, weight) * 1.1, actual.size > 12 ? share(actual, d.all, weight) : 0) }))
      .sort((a, b) => b.score - a.score);
    const [best, second] = ranked;
    const lead = best ? best.score - (second?.score ?? 0) : 0;
    const ok = LIKELY.some(([score, ahead]) => best?.score >= score && lead >= ahead);
    const near = ranked.filter((r) => r.score > 0.1).slice(0, 5).map((r) => r.id);
    return { ...topic, clip: ok ? best.id : null, sure: false, why: ok ? 'ข้อความคล้ายกัน' : null, near };
  });
}
