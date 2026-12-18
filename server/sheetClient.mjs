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

export async function getProduct(no) {
  const data = await callSheet({ action: 'get', no: String(no) });
  return data.product;
}

export async function markEdited(no) {
  return callSheet({ action: 'setStatus', no: String(no), status: 'ตัดต่อแล้ว' }, 'POST');
}

export const CATEGORY_MAP = {
  'แก็ดเจ็ต / ไอที': 'it',
  'แต่งรถ / ยานยนต์': 'car',
  'บ้าน / DIY': 'home',
  'แคมป์ปิ้ง / เอาท์ดอร์': 'home',
  'สัตว์เลี้ยง': 'home',
};
