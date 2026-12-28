/**
 * CutPro Studio ↔ ตารางติดตามสินค้ารีวิว Affiliate
 * วางโค้ดนี้ใน Extensions → Apps Script ของชีต แล้ว Deploy → New deployment → Web app
 *   Execute as: Me   |   Who has access: Anyone
 * เคยวางไว้แล้ว: วางทับของเดิม กด Save แล้ว Deploy → Manage deployments → ดินสอ → Version: New version → Deploy (URL เดิม)
 * ทำได้แค่ 3 อย่าง: อ่านข้อมูลสินค้า 1 แถว อ่านว่าสินค้าไหนโพสต์ที่ไหนแล้ว และตั้งสถานะงานเป็น "ตัดต่อแล้ว"
 * หาคอลัมน์จากชื่อหัวตารางในแถวแรก จะแทรกหรือสลับคอลัมน์ก็ได้ แต่อย่าเปลี่ยนคำขึ้นต้นของหัวตารางใน HEADERS
 * ต้องมี TOKEN ถูกต้องเท่านั้น (อย่าแชร์ไฟล์นี้หรือ URL ให้คนอื่น)
 */
const TOKEN = '__CUTPRO_TOKEN__';
const SHEET_NAME = 'รายการสินค้า Affiliate ทั้งหมด';
const VERSION = 3;
const EDITED = 'ตัดต่อแล้ว';
const HEADERS = {
  no: 'ลำดับ',
  name: 'ชื่อสินค้า',
  category: 'ประเภทสินค้า',
  link: 'ลิงก์ Affiliate',
  lazada: 'ลิงก์ Lazada',
  status: 'สถานะงาน',
  shopee: 'แคปชัน Shopee',
  facebook: 'แคปชัน Facebook',
  youtube: 'ชื่อคลิป & คำอธิบาย',
  instagram: 'แคปชัน IG',
  tiktok: 'แคปชัน TikTok',
  pinned: 'ข้อความปักหมุด',
};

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
  const head = values[0].map((h) => String(h).replace(/\s+/g, ' ').trim());
  const col = {};
  for (const key in HEADERS) {
    const hits = head.map((h, i) => (h.indexOf(HEADERS[key]) === 0 ? i : -1)).filter((i) => i >= 0);
    if (hits.length !== 1) return out_({ ok: false, error: (hits.length ? 'มีหลายคอลัมน์ที่ขึ้นต้นด้วย "' : 'ไม่พบคอลัมน์ที่ขึ้นต้นด้วย "') + HEADERS[key] + '"' });
    col[key] = hits[0];
  }
  if (p.action === 'list') return out_({ ok: true, version: VERSION, products: list_(values, col) });

  const no = String(p.no || '').trim();
  let idx = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][col.no]).trim() === no) { idx = i; break; }
  }
  if (idx < 0) return out_({ ok: false, error: 'ไม่พบสินค้าลำดับ ' + no });

  if (p.action === 'markEdited') {
    sh.getRange(idx + 1, col.status + 1).setValue(EDITED);
    return out_({ ok: true, version: VERSION, row: idx + 1, status: EDITED });
  }

  const text = (key) => String(values[idx][col[key]] || '');
  return out_({
    ok: true,
    version: VERSION,
    row: idx + 1,
    product: {
      no: no,
      name: text('name'),
      category: text('category'),
      link: text('link'),
      lazada: text('lazada'),
      status: text('status'),
      captions: {
        shopee: text('shopee'),
        facebook: text('facebook'),
        youtube: text('youtube'),
        instagram: text('instagram'),
        tiktok: text('tiktok'),
        pinned: text('pinned'),
      },
    },
  });
}

/** ช่องติ๊กว่าโพสต์แล้วอยู่ติดด้านซ้ายของช่องแคปชันแต่ละแพลตฟอร์ม · อ่านอย่างเดียว */
function list_(values, col) {
  const channels = ['shopee', 'facebook', 'youtube', 'instagram', 'tiktok'];
  return values.slice(1).filter((row) => /^\d+$/.test(String(row[col.no]).trim())).map((row) => {
    const posted = {};
    channels.forEach((key) => {
      const tick = row[col[key] - 1];
      if (typeof tick === 'boolean') posted[key] = tick;
    });
    return { no: String(row[col.no]).trim(), status: String(row[col.status] || ''), posted: posted, filled: channels.filter((key) => String(row[col[key]] || '').trim()) };
  });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
