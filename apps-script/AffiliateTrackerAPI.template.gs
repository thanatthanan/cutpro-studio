/**
 * CutPro Studio ↔ ตารางติดตามสินค้ารีวิว Affiliate
 * วางโค้ดนี้ใน Extensions → Apps Script ของชีต แล้ว Deploy → New deployment → Web app
 *   Execute as: Me   |   Who has access: Anyone
 * ทำได้แค่ 2 อย่าง: อ่านข้อมูลสินค้า 1 แถว และตั้งสถานะงาน (คอลัมน์ H) เป็น "ตัดต่อแล้ว"
 * ต้องมี TOKEN ถูกต้องเท่านั้น (อย่าแชร์ไฟล์นี้หรือ URL ให้คนอื่น)
 */
const TOKEN = '__CUTPRO_TOKEN__';
const SHEET_NAME = 'รายการสินค้า Affiliate ทั้งหมด';
const ALLOWED_STATUS = ['ตัดต่อแล้ว'];

function doGet(e) {
  return handle_(e.parameter || {});
}

function doPost(e) {
  let body = {};
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {}
  return handle_(Object.assign({}, e.parameter || {}, body));
}

function handle_(p) {
  if (p.token !== TOKEN) return out_({ ok: false, error: 'unauthorized' });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sh) return out_({ ok: false, error: 'ไม่พบแท็บ ' + SHEET_NAME });
  const values = sh.getDataRange().getValues();
  const no = String(p.no || '').trim();
  let idx = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === no) { idx = i; break; }
  }
  if (idx < 0) return out_({ ok: false, error: 'ไม่พบสินค้าลำดับ ' + no });

  if (p.action === 'setStatus') {
    if (ALLOWED_STATUS.indexOf(p.status) < 0) return out_({ ok: false, error: 'status not allowed' });
    sh.getRange(idx + 1, 8).setValue(p.status);
    return out_({ ok: true, row: idx + 1, status: p.status });
  }

  const r = values[idx];
  return out_({
    ok: true,
    row: idx + 1,
    product: {
      no: String(r[0]),
      name: String(r[1] || ''),
      category: String(r[3] || ''),
      link: String(r[4] || ''),
      lazada: String(r[5] || ''),
      status: String(r[7] || ''),
      captions: {
        shopee: String(r[9] || ''),
        facebook: String(r[11] || ''),
        youtube: String(r[13] || ''),
        instagram: String(r[15] || ''),
        tiktok: String(r[17] || ''),
        pinned: String(r[18] || ''),
      },
    },
  });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
