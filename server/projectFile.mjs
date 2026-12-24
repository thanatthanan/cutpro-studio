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

/** สร้างไฟล์ใหม่ ไม่ทับไฟล์ที่มีอยู่ (false = มีชื่อนี้แล้ว) · อ่านกลับมาไม่ครบ = ลบไฟล์ที่เพิ่งสร้าง แล้วแจ้งข้อผิดพลาด */
export function createProjectFile(filePath, text) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'wx');
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
  try {
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (readProjectText(filePath) !== text) throw new Error('เขียนไฟล์ได้ไม่ครบ');
    return true;
  } catch (err) {
    discard(filePath);
    throw err;
  }
}

/**
 * เนื้อไฟล์โปรเจกต์ · ไฟล์บน NAS ที่เปิดได้แต่อ่านไม่ได้ ทำให้ readFileSync(…, 'utf8') ปิดเซิร์ฟเวอร์ทั้งตัว
 * จึงอ่านเป็น Buffer ก่อน ซึ่งแจ้งเป็นข้อผิดพลาดตามปกติ
 */
export const readProjectText = (filePath) => fs.readFileSync(filePath).toString('utf8');

/**
 * แทร็กชนิดเดียวกันจากล่างขึ้นบน ตัวแรกคือ V1 หรือ A1 (ไม่นับพื้นหลังเบลอที่อยู่ใต้ V1)
 * ไฟล์ที่ทำนอกแอปตั้ง id แทร็กเอง เช่น V1 แทน v1 จึงต้องหาจากชนิดและลำดับ อย่าเทียบกับ id ตรง ๆ
 */
export const tracksUp = (tracks, type) => tracks.filter((t) => t.type === type && t.order >= 0).sort((a, b) => a.order - b.order);

/** ไฟล์บน NAS เคยมีไบต์ว่าง (\0) ค้างท้ายไฟล์ ทั้งที่เนื้อ JSON ครบ — ตัดทิ้งก่อนอ่าน */
export function parseProject(raw) {
  return JSON.parse(raw.replace(/\0+$/, ''));
}
