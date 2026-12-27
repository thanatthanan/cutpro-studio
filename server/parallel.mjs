import { setTimeout as sleep } from 'node:timers/promises';

/** ทำทีละ n งานพร้อมกัน · ผลลัพธ์เรียงตามเดิม */
export async function inParallel(items, n, fn) {
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return results;
}

/** ทำพร้อมกันได้เท่าที่ weight รวมไม่เกิน limit และไม่เกิน lanes งาน หยิบงานแรกในแถวที่ยังพอที่ · งานที่หนักเกินทำคนเดียว */
export async function inBudget(tasks, limit, lanes, fn) {
  const waiting = [...tasks];
  const busy = new Map();
  while (waiting.length || busy.size) {
    const load = [...busy.values()].reduce((sum, w) => sum + w, 0);
    const next = busy.size < lanes ? waiting.findIndex((task) => !load || load + task.weight <= limit) : -1;
    if (next >= 0) {
      const [task] = waiting.splice(next, 1);
      const work = fn(task).finally(() => busy.delete(work));
      busy.set(work, task.weight);
    } else await Promise.race(busy.keys());
  }
}

/** คิวที่ทุกคำขอใช้ร่วมกัน ทำพร้อมกันไม่เกิน lanes งาน มาก่อนได้ก่อน · signal = ผู้เรียกเลิกรอแล้ว ถึงคิวก็ไม่ต้องทำ */
export function createQueue(lanes) {
  const waiting = [];
  let busy = 0;
  return async function inTurn(fn, signal) {
    if (busy < lanes) busy++;
    else await new Promise((go) => waiting.push(go));
    try {
      signal?.throwIfAborted();
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next(); // ยกที่ว่างให้งานถัดไปเลย busy จึงเท่าเดิม
      else busy--;
    }
  };
}

/**
 * คิวเดียวของทั้งแอปสำหรับ FFmpeg ที่เปิดฟุตเทจมาดูภาพ (คำสั่ง ./cutpro show และการร่างคลิป) สั่งพร้อมกันกี่คำสั่งก็ไม่เกิน 4 ตัว
 * เดิมจำกัดแยกทีละคำขอ หลายคำขอซ้อนกันเคยเปิดพร้อมกัน 23 ตัวจนหน่วยความจำหมดและเครื่องค้าง · Export มีคิวของตัวเอง (exportInTurn)
 */
export const drawInTurn = createQueue(4);

/**
 * Export ทำทีละงานทั้งแอป แต่ละงานใช้ตัวเข้ารหัสในชิปและงบหน่วยความจำเต็มอยู่แล้ว (inBudget)
 * วัดกับ 4K 3 งาน: ทำพร้อมกันใช้ 3.9 GB และทุกงานเสร็จที่ 20.5 วิ · ทีละงานใช้ 1.9 GB งานแรกเสร็จที่ 7.6 วิ
 */
export const exportInTurn = createQueue(1);

/**
 * รอจน work จบ หรือค้างจน meter (วินาที CPU ที่ใช้ไป) ไม่ขยับครบ times รอบ รอบละ every วินาที เช่นตอน NAS หลุด งานถัดไปในคิวจะได้ไม่ต้องรอตลอดไป
 * งานที่ค้างไม่ถูกหยุด อ่านไฟล์ได้อีกเมื่อไรก็ทำต่อ · นับเป็นรอบ ไม่ใช่เวลา เครื่องที่เพิ่งตื่นจากพักจึงไม่นับว่าค้าง
 * วัดไม่ได้ (meter ล้ม) ถือว่ายังทำอยู่
 */
export async function endOrStall(work, meter, { every = 15, times = 12 } = {}) {
  let ended = false;
  const end = work.finally(() => (ended = true));
  for (let [last, still] = [NaN, 0]; !ended && still < times; ) {
    await Promise.race([end, sleep(every * 1000, null, { ref: false })]);
    if (ended) return;
    const now = await meter().catch(() => NaN);
    still = Math.abs(now - last) < 0.1 ? still + 1 : 0; // FFmpeg ที่รอไฟล์อยู่ใช้ CPU ไม่ถึง 0.01 วินาทีต่อรอบ
    last = now;
  }
}
