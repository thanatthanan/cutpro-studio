// เลขเวอร์ชันมาจาก package.json (ฉีดตอน build ผ่าน vite.config.ts → define)
// เพิ่มฟีเจอร์ใหม่: ขยับเลขกลาง (1.4.0 → 1.5.0) · แก้บั๊ก: ขยับเลขท้าย (1.4.0 → 1.4.1)
// แล้วเพิ่มรายการบนสุดใน CHANGELOG ด้านล่างให้เลขตรงกับ package.json
declare const __APP_VERSION__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

export interface ChangelogEntry {
  version: string;
  date: string; // YYYY-MM-DD
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.8.0',
    date: '2026-12-22',
    items: [
      'แทรกโปรเจกต์ insert ได้: เซฟโปรเจกต์ .json ไว้ใน 03_Assets แล้วกด "แทรก" ในแท็บ NAS Assets — ทุกชิ้นลงที่หัวอ่านบนแทร็กที่ว่าง แก้ต่อได้',
      'insert ที่อ้างไฟล์ในแคชจะใช้ต้นฉบับบน NAS แทนเมื่อหาเจอ',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-18',
    items: [
      'ปรับความดังมาตรฐานตอน Export (-14 LUFS ฯลฯ) วัดทั้งไฟล์แล้วปรับให้ตรงเป้า ทุกคลิปดังเท่ากัน',
      'ป้ายราคา & ปุ่มชวนกด (ปุ่มด้านบน): ราคาเดิมขีดฆ่า, ป้าย % ลด, ราคาใหม่, ปุ่มกดตะกร้า 3 สไตล์ วางเลี่ยงพื้นที่ปุ่มของแพลตฟอร์ม',
      'ข้อความขีดฆ่าได้ (Effect Controls → ข้อความ)',
      'ไอคอนโปรแกรม (favicon) บนแท็บเบราว์เซอร์',
      'แถบเครื่องมือใต้จอพรีวิวขึ้นบรรทัดใหม่เมื่อหน้าต่างแคบ ไม่ดันจอพรีวิวให้ล้น',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-18',
    items: [
      'ซูมสลับที่รอยตัด (AI Local) — ชิ้นถัดจากรอยตัดซูมเข้า สลับกับขนาดเดิม และเลือกใส่พร้อมตอนตัดช่วงเงียบได้',
      'Safe zone แยกตามแพลตฟอร์ม (Shopee Video / TikTok / Reels / Shorts) จำค่าไว้ และเตือนเมื่อข้อความล้นพื้นที่ปลอดภัย',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-18',
    items: [
      'ลดเสียงรบกวน (Denoise) ต่อคลิปเสียง: ปิด / เบา / กลาง / แรง — ฟังผลได้ในพรีวิว (Effect Controls → Audio)',
      'ลดเสียงเพลงอัตโนมัติ (Auto Ducking) ใน AI Local — หรี่เพลงเฉพาะช่วงที่มีคนพูด',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-18',
    items: [
      'ตัดช่วงเงียบอัตโนมัติ (AI Local) — หาช่วงไม่มีเสียงพูดแล้วตัดแบบ Ripple',
      'Crop ซ้าย/ขวา/บน/ล่าง และ Blur ต่อคลิป (Effect Controls → Crop & Blur)',
      'Freeze Frame ที่หัวอ่าน (⇧F) — ภาพค้าง 2 วิ แล้วดันคลิปด้านหลังออกไป',
      'พื้นหลังเบลอ (AI Local) — คลิปที่ไม่เต็มจอได้พื้นหลังเบลอบนแทร็ก BG',
      'แสดงเลขเวอร์ชันโปรแกรมและรายการอัปเดต',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-17',
    items: [
      'เมนู AI Local: Auto Draft คลิปรีวิว 9:16, ตกแต่งไทม์ไลน์, ปิดงาน + อัปเดต Google Sheet',
      'จับคู่สี (Color Match) และ Lumetri Color ขั้นสูง (Temperature / Tint / Gain / Lift)',
      'Crop เต็มเฟรมอัตโนมัติ, Source Monitor, ตัวแก้สไตล์ข้อความแบบละเอียด',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-16',
    items: ['ปรับระบบ Export ช่วง In/Out, เขียนทับ/ลบ asset ได้, โฟลเดอร์ใน Project bin'],
  },
  {
    version: '1.1.0',
    date: '2026-12-10',
    items: ['ชื่อไฟล์โปรเจกต์บนแถบด้านบนและแท็บ, ปรับ Timeline / Export / ซับไตเติล'],
  },
  {
    version: '1.0.0',
    date: '2026-11-27',
    items: ['เวอร์ชันแรก: ตัดต่อหลายแทร็ก, ซูม Timeline ด้วย modifier + scroll'],
  },
];
