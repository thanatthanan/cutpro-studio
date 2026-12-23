// จัดหมวดไฟล์ในแท็บ NAS Assets: หมวด (โฟลเดอร์ใน 03_Assets) → หัวข้อ (โฟลเดอร์ย่อย) → กลุ่มเล็ก (ดูจากชื่อไฟล์)
// จัดเฉพาะตอนแสดง ไม่ย้ายไฟล์บน NAS เพราะงานที่ตัดไว้แล้วและระบบอัตโนมัติอ้างที่อยู่เดิม
// โฟลเดอร์ที่ไม่มีในตารางด้านล่างขึ้นเป็นหมวดเองตามชื่อโฟลเดอร์

export interface AssetTopic<T> {
  id: string;
  label: string;
  items: T[];
}
export interface AssetGroup<T> {
  id: string;
  label: string;
  count: number;
  topics: AssetTopic<T>[];
}
export interface AssetKind<T> {
  id: string;
  label: string;
  count: number;
  groups: AssetGroup<T>[];
}

const OTHER = 'อื่นๆ';
const SOURCE = 'ภาพรวม & ต้นฉบับ'; // ชื่อที่ขึ้นต้นด้วย _ เช่น _PREVIEW, _source

/** หมวดใหญ่ เรียงตามลำดับนี้ */
const KINDS: Record<string, string> = {
  'Music & SFX': 'เพลง',
  SFX: 'SFX',
  Car_Inserts: 'Insert รถ',
  Overlays_FX: 'Overlay',
  Stickers_Icons_Gemini: 'สติกเกอร์',
  May2Go_Brand: 'แบรนด์ May2Go',
  Affiliate_Graphics: 'กราฟิก Affiliate',
  Maps_Backgrounds_Gemini: 'แผนที่ & พื้นหลัง',
  LUTs_Color: 'LUT สี',
};

/** หัวข้อย่อย เรียงตามเลขหน้าชื่อโฟลเดอร์ */
const FOLDERS: Record<string, string> = {
  '00_Universal_Neutral': 'ใช้ได้ทุกคลิป',
  '01_Chill_Acoustic': 'อคูสติก ฟังสบาย',
  '02_Upbeat_Fun': 'สดใส สนุก',
  '03_Thai_Songs_Acoustic_Folk': 'เพลงไทย & คำเมือง',
  '04_Archive_Audio': 'เสียงสำรอง',
  '05_Vocal_Road_Trip_Songs': 'เพลงร้องสากล Road Trip',
  '06_Dynamic_Energy_Beats': 'มันส์ EDM ร็อก ฮิปฮอป',
  '07_LoFi_Chill_Beats': 'Lo-fi',
  '08_Cinematic_Epic_Scenery': 'ซีเนมาติก วิวใหญ่',
  '09_Asian_Meditation_Temple': 'เอเชีย & สมาธิ',
  '10_Tropical_Beach_Summer': 'ทะเล & ซัมเมอร์',
  '11_Tech_Review_Corporate': 'รีวิวสินค้า & เทค',
  '12_Seasonal_Christmas_NewYear': 'คริสต์มาส & ปีใหม่',
  '13_Cafe_Jazz': 'แจ๊สคาเฟ่',
  '14_Thai_Traditional_Gemini': 'ดนตรีไทย & พื้นบ้าน',

  '10_Nature_Ambience': 'ธรรมชาติ',
  '11_City_Travel_Ambience': 'เมือง & การเดินทาง',
  '12_Vehicle_Car_EV': 'รถ & EV',
  '13_Transitions_Whoosh_Riser': 'ทรานสิชัน',
  '14_Funny_Reaction': 'ตลก & รีแอคชัน',
  '15_Unboxing_Review_UI': 'รีวิว แกะกล่อง & ปุ่มกด',
  '16_Food_Cafe_Cooking': 'อาหาร & คาเฟ่',

  '01_Light_Leaks_Flares': 'แสงแฟลร์ & Light leak',
  '02_Dust_Particles_Bokeh': 'ฝุ่น อนุภาค & โบเก้',
  '03_Ink_Reveal_Transitions_GreenScreen': 'หมึก & ผ้าปิดจอ (พื้นเขียว)',
  '04_Device_Mockup_GreenScreen': 'มือถือ & ทีวีจอเขียว',
  '05_Atmosphere_Broll': 'B-roll บรรยากาศ',
  '06_Film_Look_Generated': 'ฟิล์ม & ขอบภาพ',
};

/** คำในชื่อไฟล์ที่บอกว่าอยู่กลุ่มไหน: คำที่มาก่อนในชื่อชนะ (Birds near the river = นก) · ใส่ .* หน้าคำที่ต้องชนะเสมอ */
type Rule = [label: string, words: RegExp];

/** กลุ่มเล็กในหัวข้อของ SFX และใช้เลือกหัวข้อให้ไฟล์ที่วางไว้นอกโฟลเดอร์ย่อย */
const SFX_RULES: Record<string, Rule[]> = {
  '10_Nature_Ambience': [
    ['ฝน & ฟ้าร้อง', /rain|thunder|storm/],
    ['ทะเล', /\bsea\b|\bwaves?\b|ocean/],
    ['น้ำตก & ลำธาร', /waterfall|river|stream/],
    ['นก & สัตว์', /bird|rooster|farm/],
    ['กลางคืน & แมลง', /night|cricket|insect|frog/],
    ['ลม', /wind|breeze/],
    ['กองไฟ', /campfire|bonfire/],
  ],
  '11_City_Travel_Ambience': [
    ['ถนน & เมือง', /city|street|traffic|urban/],
    ['ผู้คน & สถานที่', /crowd|hotel|restaurant|shopping|market|tourist/],
    ['เครื่องบิน & สนามบิน', /airplane|jet|.*airport/],
    ['รถไฟ & รถบัส', /train|\bbus\b/],
    ['เรือ', /boat|\bship\b|rowing/],
  ],
  '12_Vehicle_Car_EV': [
    ['ประตู กระจก & กุญแจ', /window|door|getting into|\bkeys?\b/],
    ['สตาร์ต แตร & ชาร์จ', /horn|engine|ignition|charg/],
    ['รถวิ่งผ่าน & มอเตอร์ไซค์', /motorcycle|\bbike\b|drive by|passing/],
    ['ในรถ ขับกลางฝน & ล้างรถ', /interior|driving|car wash|.*car glass/],
  ],
  '13_Transitions_Whoosh_Riser': [
    ['Riser ไต่ระดับ', /.*riser/],
    ['Impact กระแทก', /.*impact/],
    ['Glitch & เทคโนโลยี', /.*glitch|technology|television/],
    ['ประกาย & เวทมนตร์', /.*sparkle|.*shimmer|magical?\b|\bding\b/],
    ['Whoosh & Swoosh', /.*w?h?oosh|sweep/],
  ],
  '14_Funny_Reaction': [
    ['ผิดหวัง & พลาด', /.*fail|.*trombone|.*falling/],
    ['ดีใจ & ชนะ', /.*positive|happy|winning/],
    ['หัวเราะ & ปรบมือ', /.*laugh|.*applause/],
    ['กลองรับมุก', /.*drum/],
    ['การ์ตูน & ของเล่น', /cartoon|boing|funny|silly|rewind/],
  ],
  '15_Unboxing_Review_UI': [
    ['เงิน & ร้านค้า', /.*\bcoins?\b|.*price|\bshop\b|\bstore\b/],
    ['แจ้งเตือน ถูก & ผิด', /.*alert|.*notification|.*answer|success|bell chime/],
    ['ปุ่มกด & พิมพ์', /click|button|select|key press|typing|\bpop\b|plop/],
    ['กล้อง', /camera/],
    ['กระดาษ เทป & แกะกล่อง', /papers?\b|tape|scissors|plastic container/],
    ['ประตู & กริ่ง', /door/],
    ['ประกาย', /.*sparkle/],
  ],
  '16_Food_Cafe_Cooking': [
    ['ทำอาหาร', /chopping|cutting|fry|cook|boil|\bmatch\b/],
    ['เครื่องดื่ม & แก้ว', /pour|glass|sipping/],
    ['จาน & ช้อน', /dish|cutlery|plate/],
  ],
};

/** หัวข้อของหมวดที่ไม่มีโฟลเดอร์ย่อย */
const LOOSE_RULES: Record<string, Rule[]> = {
  Stickers_Icons_Gemini: [
    ['รถ & EV', /battery|\bev\b|scooter|\bsuv\b|\bcar\b/],
    ['ท่องเที่ยว & แคมป์', /airplane|beach|camera|compass|\bmap\b|mountain|rain|tent|temple/],
    ['อาหาร & เครื่องดื่ม', /coffee|noodle|food|drink/],
    ['รีวิว & ราคา', /stars?\b|heart|price|thumbs/],
  ],
  May2Go_Brand: [
    ['Intro เปิดคลิป', /intro/],
    ['ปุ่ม Subscribe', /subscribe/],
    ['Transition คั่นฉาก', /transition/],
  ],
};

const plain = (text: string) => text.normalize('NFC').replace(/_/g, ' ').toLowerCase();

/** ชื่อโฟลเดอร์ที่ขึ้นในแอป: ไม่มีในตารางใช้ชื่อเดิมโดยตัดเลขนำหน้าออก */
export const folderLabel = (folder: string) =>
  FOLDERS[folder] ?? (folder.replace(/^\d+[_\s.-]+/, '').replace(/_/g, ' ').trim() || folder);

interface Spot {
  id: string;
  label: string;
  rank: number;
}

/** กลุ่มที่ตรงกับชื่อไฟล์ (at = ตำแหน่งของคำในชื่อ) */
function matchRule(rules: Rule[], name: string): (Spot & { at: number }) | undefined {
  let best: (Spot & { at: number }) | undefined;
  for (const [rank, [label, words]] of rules.entries()) {
    const at = name.search(words);
    if (at >= 0 && (!best || at < best.at)) best = { id: label, label, rank, at };
  }
  return best;
}

/** โฟลเดอร์ของ SFX ที่เข้ากับไฟล์ซึ่งวางไว้นอกโฟลเดอร์ย่อย */
function sfxFolder(name: string): string | undefined {
  let best: { folder: string; at: number } | undefined;
  for (const [folder, rules] of Object.entries(SFX_RULES)) {
    const at = matchRule(rules, name)?.at;
    if (at !== undefined && (!best || at < best.at)) best = { folder, at };
  }
  return best?.folder;
}

const LAST = 1000;
const byRank = (a: Spot, b: Spot) => a.rank - b.rank || a.label.localeCompare(b.label, 'th', { numeric: true });
const folderSpot = (folder: string): Spot =>
  folder.startsWith('_')
    ? { id: SOURCE, label: SOURCE, rank: LAST + 1 }
    : { id: folder, label: folderLabel(folder), rank: Number(/^\d+/.exec(folder)?.[0] ?? LAST - 1) };
const other: Spot = { id: OTHER, label: OTHER, rank: LAST };
const none: Spot = { id: '', label: '', rank: 0 };

function place(item: { name: string; subCategory: string }) {
  const [top, sub, deeper] = item.subCategory.normalize('NFC').split('/');
  const name = plain(item.name);
  const kindRank = Object.keys(KINDS).indexOf(top);
  const kind: Spot =
    top === 'Root' ? other : { id: top, label: KINDS[top] ?? folderLabel(top), rank: kindRank < 0 ? LAST - 1 : kindRank };

  const folder = sub ?? (item.name.startsWith('_') ? '_' : top === 'SFX' ? sfxFolder(name) : undefined);
  const group = folder ? folderSpot(folder) : matchRule(LOOSE_RULES[top] ?? [], name) ?? other;
  const rules = top === 'SFX' && folder ? SFX_RULES[folder] : undefined;
  const topic = deeper ? folderSpot(deeper) : rules ? matchRule(rules, name) ?? other : none;

  // ชื่อโฟลเดอร์เพลงมีคำว่า SFX อยู่ด้วย ค้น "sfx" ต้องไม่ได้เพลง
  const folders = [top === 'Music & SFX' ? 'Music' : top, sub, deeper].filter(Boolean).join(' ');
  return { kind, group, topic, text: plain(`${kind.label} ${group.label} ${topic.label} ${folders} ${item.name}`) };
}

/** หมวดสุดท้ายในรายการถ้าเป็นหมวดเดียวกัน ไม่ใช่ก็เปิดหมวดใหม่ (ไฟล์เรียงตามหมวดมาแล้ว) */
function bucket<B extends { id: string }>(list: B[], next: B): B {
  const last = list[list.length - 1];
  if (last?.id === next.id) return last;
  list.push(next);
  return next;
}

/** จัดไฟล์เข้าหมวด · query: เอาเฉพาะไฟล์ที่ชื่อหรือชื่อหมวดมีครบทุกคำ */
export function arrangeAssets<T extends { name: string; subCategory: string }>(items: T[], query = ''): AssetKind<T>[] {
  const wanted = plain(query).split(/\s+/).filter(Boolean);
  const placed = items
    .map((item) => ({ item, ...place(item) }))
    .filter((p) => wanted.every((word) => p.text.includes(word)))
    .sort(
      (a, b) =>
        byRank(a.kind, b.kind) ||
        byRank(a.group, b.group) ||
        byRank(a.topic, b.topic) ||
        a.item.name.localeCompare(b.item.name, 'th', { numeric: true })
    );

  const kinds: AssetKind<T>[] = [];
  for (const { item, kind: k, group: g, topic: t } of placed) {
    const kind = bucket(kinds, { id: k.id, label: k.label, count: 0, groups: [] });
    const group = bucket(kind.groups, { id: `${k.id}/${g.id}`, label: g.label, count: 0, topics: [] });
    bucket(group.topics, { id: t.id, label: t.label, items: [] as T[] }).items.push(item);
    kind.count++;
    group.count++;
  }
  // หมวดที่ไม่มีหัวข้อย่อย ใช้ชื่อหมวดเป็นหัวข้อ
  for (const { label, groups } of kinds) {
    if (groups.length === 1 && [OTHER, SOURCE].includes(groups[0].label)) groups[0].label = label;
  }
  return kinds;
}
