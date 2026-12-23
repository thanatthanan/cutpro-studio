// อ่าน/เขียนไฟล์โปรเจกต์ ให้ไฟล์บนดิสก์สมบูรณ์เสมอ
import fs from 'node:fs';
import path from 'node:path';

const discard = (p) => {
  try {
    fs.rmSync(p, { force: true });
  } catch {}
};

/**
 * เขียนลงไฟล์ชั่วคราวข้าง ๆ ให้ครบก่อน แล้วค่อยเปลี่ยนชื่อทับไฟล์เดิม
 * NAS หลุดหรือเครื่องดับกลางทาง ไฟล์เดิมยังอยู่ครบ ไม่กลายเป็นไฟล์ครึ่งเดียว
 */
export function writeFileAtomic(filePath, text) {
  const tmp = path.join(path.dirname(filePath), `.cutpro-save-${process.pid}-${Date.now()}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'wx');
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (fs.statSync(tmp).size !== Buffer.byteLength(text)) throw new Error('เขียนไฟล์ได้ไม่ครบ');
  } catch (err) {
    discard(tmp);
    throw err;
  }
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    // NAS ย้ายไฟล์เดิมลงถังขยะก่อนเปลี่ยนชื่อ ถ้าหลุดระหว่างนั้น .tmp คือฉบับเต็มฉบับเดียว จึงลบเฉพาะเมื่อไฟล์เดิมยังอยู่
    if (fs.existsSync(filePath)) discard(tmp);
    throw err;
  }
}

/** ไฟล์บน NAS เคยมีไบต์ว่าง (\0) ค้างท้ายไฟล์ ทั้งที่เนื้อ JSON ครบ — ตัดทิ้งก่อนอ่าน */
export function parseProject(raw) {
  return JSON.parse(raw.replace(/\0+$/, ''));
}
