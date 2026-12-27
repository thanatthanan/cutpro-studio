// ============================================================
// ให้ AI ในเครื่องร่างแคปชันช่องที่ยังว่าง (ปุ่มปิดงาน และหน้าต่างเตรียมชุดโพสต์) · ผู้ใช้ตรวจก่อนโพสต์เสมอ
// ============================================================
import { aiGenerateJson, aiStatus, sanitizeText } from './autoDraft.mjs';
import { NAMES } from './captions.mjs';

const REVIEW = {
  shopee: 'ไม่เกิน 150 ตัวอักษร จุดขาย + "เช็กที่ตะกร้าส้ม" + 2-3 hashtag (มี #Shopeeถูกชัวร์)',
  facebook: 'เล่าเรื่อง ปัญหา → สินค้าแก้ยังไง → ดียังไง แล้วขึ้นบรรทัด "." + "พิกัดลิงก์ปักหมุดไว้ในคอมเมนต์เรียบร้อยนะครับ 👇" + 3-5 hashtag',
  title: 'ชื่อคลิป YouTube ไม่เกิน 100 ตัวอักษร ลงท้าย "| พิกัดในคอมเมนต์ #Shorts"',
  youtube: 'คำอธิบาย YouTube 1-2 บรรทัด → "🛒 ลิงก์สินค้า: <LINK>" → #Shorts + 2 hashtag',
  instagram:
    'บรรทัดแรกภาษาอังกฤษสั้น + อีโมจิ → คำบรรยาย → "." → "พิกัดลิงก์อยู่ที่หน้าโปรไฟล์ (Link in Bio) หรือคอมเมนต์เลยครับ 🛒👇" → "." → 3-5 hashtag (Instagram รับไม่เกิน 5)',
  tiktok: 'Hook สั้น + คีย์เวิร์ด + "พิกัดตะกร้าเหลืองซ้ายล่างเลยครับ" + 4-6 hashtag (มี #TikTokช้อปปิ้ง)',
  pinned: '"พิกัด<ชื่อสินค้าแบบสั้น> กดตรงนี้เลยครับ 👇" ขึ้นบรรทัดใหม่ "🛒 <LINK>"',
};
const STORY = {
  title: 'ชื่อคลิป YouTube ไม่เกิน 70 ตัวอักษร บอกว่าคลิปนี้ให้อะไร',
  youtube: 'คำอธิบาย YouTube 2-4 บรรทัด + 3 hashtag',
  facebook: 'เล่าเรื่องสั้น ๆ 3-5 บรรทัด จบด้วยคำถามชวนคุย + 3 hashtag',
  instagram: '2-3 บรรทัด + 3-5 hashtag (Instagram รับไม่เกิน 5)',
  tiktok: '1-2 บรรทัด คำค้นอยู่ต้นประโยค + 4 hashtag',
};

/**
 * เติมช่องที่ว่างใน captions (แก้ในที่) · kind = affiliate, short, long · about = สิ่งที่รู้เกี่ยวกับคลิป { name, link, texts }
 * → ข้อความบอกผล หรือ null เมื่อไม่มีช่องว่าง
 */
export async function writeMissing(captions, { kind, about, bannedWords = [], wanted }) {
  const rules = kind === 'affiliate' ? REVIEW : STORY;
  const missing = Object.keys(rules).filter((k) => (!wanted || wanted.includes(k)) && !String(captions[k] || '').trim());
  if (!missing.length) return null;
  const names = missing.map((k) => NAMES[k]).join(', ');
  const st = await aiStatus();
  if (!st.ollama || !st.modelInstalled) return `ยังไม่มีแคปชัน (${names}) และไม่มี Local AI — เว้นว่างไว้`;

  const keys = `ตอบ JSON เท่านั้น มีคีย์: ${missing.map((k) => `"${k}"`).join(', ')}`;
  const each = missing.map((k) => `- ${k}: ${rules[k]}`).join('\n');
  const prompt =
    kind === 'affiliate'
      ? `เขียนแคปชันโพสต์คลิปรีวิวสินค้าภาษาไทย ${keys}\n` +
        'กติกา: ห้ามใส่ยี่ห้อสินค้า (ระบุรุ่นรถ/รุ่นอุปกรณ์ที่ใช้ได้ได้) ห้ามใส่ราคา งบ ส่งฟรี หรือโปรโมชัน ' +
        `ไม่แต่งสเปกเอง ใช้น้ำเสียงผู้ชายลงท้าย "ครับ" เป็นกันเอง\n${each}\nสินค้า: ${about.name}\nLINK: ${about.link || '(ลิงก์ในตะกร้า)'}`
      : `เขียนแคปชันโพสต์คลิปท่องเที่ยวและไลฟ์สไตล์ภาษาไทย ${keys}\n` +
        'กติกา: เล่าได้เฉพาะสิ่งที่อยู่ในข้อความของคลิปด้านล่าง ห้ามแต่งชื่อสถานที่ ราคา ระยะทาง หรือเวลาเพิ่ม ' +
        `น้ำเสียงเป็นกันเอง ลงท้าย "ครับ"\n${each}\nชื่อไฟล์: ${about.name}\nข้อความและบทพูดในคลิป:\n${(about.texts ?? []).join('\n').slice(0, 2500)}`;
  try {
    const answer = await aiGenerateJson(prompt);
    const done = missing.filter((k) => {
      const text = String(answer[k] || '').replace(/<LINK>/g, about.link || '');
      if (text) captions[k] = kind === 'affiliate' ? sanitizeText(text, bannedWords) : text.trim();
      return text;
    });
    return done.length ? `AI ร่างแคปชันที่ยังว่างให้: ${done.map((k) => NAMES[k]).join(', ')} (ควรตรวจก่อนโพสต์)` : 'AI ร่างแคปชันไม่สำเร็จ — เว้นว่างไว้';
  } catch {
    return 'AI ร่างแคปชันไม่สำเร็จ — เว้นว่างไว้';
  }
}
