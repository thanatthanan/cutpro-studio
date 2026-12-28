// สถานะโพสต์ของคลิปรีวิวจากชีตสินค้า (ช่องที่ผู้ใช้ติ๊กใน PostDesk) · อ่านอย่างเดียว จำครั้งล่าสุดไว้ใช้ตอนต่อเน็ตไม่ได้
import fs from 'node:fs';
import { writeFileAtomic } from './projectFile.mjs';

const FRESH = 3 * 60_000; // ชีตตอบช้า (2–5 วินาที) ไม่ถามซ้ำในช่วงนี้
const PATIENCE = 8000; // หน้างานคลิปรอไม่เกินเท่านี้ ที่เหลืออ่านต่อเบื้องหลัง

/** getTicks() → { products: { เลข: { status, posted: { ช่อง: จริงหรือเท็จ }, filled: [ช่องที่มีแคปชัน] } } } */
export function createSheetTicks({ file, configured, getTicks }) {
  let known = null;
  try {
    known = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* ยังไม่เคยอ่าน */
  }
  let [asked, error, running] = [0, null, null];
  const read = async () => {
    try {
      known = { readAt: Date.now(), ...(await getTicks()) };
      error = null;
      writeFileAtomic(file, JSON.stringify(known));
    } catch (err) {
      error = err.message;
    }
    running = null;
  };
  return {
    known: () => (configured() ? known : null),
    error: () => (configured() ? error : 'ยังไม่ได้เชื่อมชีตสินค้า'),
    async refresh() {
      if (!configured()) return;
      if (!running && Date.now() - asked > FRESH) {
        asked = Date.now();
        running = read();
      }
      let timer;
      await Promise.race([running, new Promise((done) => (timer = setTimeout(done, PATIENCE)))]);
      clearTimeout(timer);
    },
  };
}
