// ============================================================
// เชื่อม Google Sheet "ตารางติดตามสินค้ารีวิว Affiliate" ผ่าน Apps Script Web App
// (ไฟล์ apps-script/AffiliateTrackerAPI.gs — ติดตั้งครั้งเดียวในชีต)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

let CONFIG_PATH = '';

export function initSheetClient(rootDir) {
  CONFIG_PATH = path.join(rootDir, 'cutpro.config.json');
  const cfg = loadConfig();
  if (!cfg.sheetToken) {
    cfg.sheetToken = crypto.randomBytes(18).toString('base64url');
    saveConfig(cfg);
  }
  // เขียนไฟล์ Apps Script พร้อม token ให้ copy ไปวางได้ทันที
  const tplPath = path.join(rootDir, 'apps-script', 'AffiliateTrackerAPI.template.gs');
  const outPath = path.join(rootDir, 'apps-script', 'AffiliateTrackerAPI.gs');
  try {
    const tpl = fs.readFileSync(tplPath, 'utf8');
    const rendered = tpl.replace('__CUTPRO_TOKEN__', cfg.sheetToken);
    if (!fs.existsSync(outPath) || fs.readFileSync(outPath, 'utf8') !== rendered) {
      fs.writeFileSync(outPath, rendered);
    }
  } catch {}
  return cfg;
}

export function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {
    return {};
  }
}

export function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}

export function sheetStatus() {
  const cfg = loadConfig();
  return { configured: !!cfg.sheetUrl, sheetUrl: cfg.sheetUrl || '' };
}

export function setSheetUrl(url) {
  const u = String(url || '').trim();
  if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)) {
    throw new Error('URL ต้องเป็น Web App ของ Apps Script (https://script.google.com/macros/s/.../exec)');
  }
  const cfg = loadConfig();
  cfg.sheetUrl = u;
  saveConfig(cfg);
  return sheetStatus();
}

async function callSheet(params, method = 'GET') {
  const cfg = loadConfig();
  if (!cfg.sheetUrl) throw new Error('ยังไม่ได้เชื่อม Google Sheet (ตั้งค่าในหน้าต่าง "ปิดงาน")');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    let res;
    if (method === 'GET') {
      const qs = new URLSearchParams({ ...params, token: cfg.sheetToken });
      res = await fetch(`${cfg.sheetUrl}?${qs}`, { redirect: 'follow', signal: ctrl.signal });
    } else {
      res = await fetch(cfg.sheetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...params, token: cfg.sheetToken }),
        redirect: 'follow',
        signal: ctrl.signal,
      });
    }
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Google Sheet ตอบกลับไม่ใช่ JSON — ตรวจว่า Deploy เป็น Web App แบบ "Anyone" แล้ว');
    }
    if (!data.ok) throw new Error(`Google Sheet: ${data.error || 'unknown error'}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

// สคริปต์รุ่นแรกนับคอลัมน์เป็นเลขตายตัว พอชีตมีคอลัมน์ค่าคอมเพิ่ม แคปชันจึงเลื่อนไปผิดช่อง และสถานะถูกเขียนลงช่องค่าคอม
// รุ่น 2 หาคอลัมน์จากหัวตารางและส่ง version มาด้วย · เจอรุ่นแรกให้ใช้แค่ชื่อกับลิงก์ (สองช่องนี้ไม่เคยขยับ)
const isOldScript = (data) => !(data.version >= 2);
const OLD_SCRIPT = 'สคริปต์ในชีตเป็นรุ่นเก่าและอ่านคอลัมน์ผิดช่อง แอปจึงไม่ใช้แคปชันจากชีตและไม่แก้สถานะให้ วางโค้ดใหม่ได้ที่ AI Local › ปิดงาน › ตั้งค่า';

/** ข้อมูลสินค้าหนึ่งแถว · outdated = เหตุผลที่ไม่มีแคปชันกับสถานะ */
export async function getProduct(no) {
  const data = await callSheet({ action: 'get', no: String(no) });
  return isOldScript(data) ? { ...data.product, status: '', captions: {}, outdated: OLD_SCRIPT } : data.product;
}

/** ตั้งสถานะเป็น "ตัดต่อแล้ว" · สคริปต์รุ่นแรกไม่รู้จักคำสั่งนี้ จึงแค่ตอบข้อมูลสินค้ากลับมา ไม่เขียนอะไรลงชีต */
export async function markEdited(no) {
  const data = await callSheet({ action: 'markEdited', no: String(no) }, 'POST');
  if (isOldScript(data)) throw new Error(OLD_SCRIPT);
  return data;
}

/** สถานะโพสต์ของทุกสินค้า (ช่องที่ติ๊กในชีต) → { products: { เลข: { status, posted, filled } } } · ต้องใช้สคริปต์รุ่น 3 */
export async function getTicks() {
  const old = new Error('สคริปต์ในชีตเป็นรุ่นที่ยังไม่ส่งสถานะโพสต์ วางโค้ดใหม่ได้ที่ AI Local › ปิดงาน › ตั้งค่า');
  const data = await callSheet({ action: 'list' }).catch((err) => {
    throw /ไม่พบสินค้าลำดับ/.test(err.message) ? old : err; // รุ่น 2 ไม่รู้จักคำสั่งนี้ จึงไปหาสินค้าที่ไม่มีเลข
  });
  if (!(data.version >= 3) || !Array.isArray(data.products)) throw old;
  return { products: Object.fromEntries(data.products.map(({ no, ...rest }) => [Number(no), rest])) };
}

export const CATEGORY_MAP = {
  'แก็ดเจ็ต / ไอที': 'it',
  'แต่งรถ / ยานยนต์': 'car',
  'บ้าน / DIY': 'home',
  'แคมป์ปิ้ง / เอาท์ดอร์': 'home',
  'สัตว์เลี้ยง': 'home',
};
