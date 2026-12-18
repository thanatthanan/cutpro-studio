---
name: affiliate-review-edit
description: >-
  Workflow สำหรับตัดต่อคลิปรีวิวสินค้า Affiliate แนวตั้ง 9:16 (ไม่เกิน 30 วินาที,
  ดึงความสนใจใน 3 วินาทีแรก) ด้วย CutPro Studio พร้อมจัดเก็บโปรเจกต์และไฟล์ Export
  บน NAS ตามลำดับ Google Sheet และชื่อภาษาไทยแบบมีเวอร์ชัน
---

# Affiliate Product Review Editing Skill (CutPro Studio + NAS)

ใช้ Skill นี้เมื่อผู้ใช้สั่งตัดต่อคลิปรีวิวสินค้า Affiliate (เช่น "ตัดต่อคลิปสำหรับโพสรีวิวสินค้า...", "ตัดต่อคลิปที่เปิดอยู่...", หรือส่งฟุตเทจรีวิวสินค้ามาให้ทำคลิปสั้น)

## 1. ตรวจสอบแหล่งฟุตเทจและสเปกไฟล์
1. **กรณีเปิด CutPro Studio (`http://localhost:5173/`) อยู่**: ตรวจสอบไฟล์ใน Project Bin (path ภายใต้ `.cache/uploads/` หรือ NAS)
2. **กรณีใช้ฟุตเทจจาก NAS**: ตรวจสอบใน `/Volumes/Media_Library/01_Raw_Footage/02_Affiliate_Reviews/`
3. **วิเคราะห์เนื้อหาวิดีโอก่อนตัดต่อ**:
   - รัน `ffprobe` เพื่อดูความละเอียด, fps, และ color space (`bt2020nc` HDR vs `bt709`)
   - สกัดภาพ contact sheet / keyframe ด้วย `ffmpeg` (`-ss` + `scale=270:-1`) แล้วเปิดดูภาพจริงทุกช็อต เพื่อเลือกช็อตที่ดีที่สุดสำหรับ Hook 3 วินาทีแรก

## 2. เช็กลำดับและชื่อภาษาไทยจาก Google Sheet
- อ่าน Google Sheet **`1cxaNXSkleOnicOb9jNh27jfJpvQADUOXsoh_bN1TXek`** แท็บ `รายการสินค้า Affiliate ทั้งหมด!A1:E150` ด้วย `gsheets readonly read`
- หาเลข **ลำดับ (Column A)** และ **ชื่อสินค้า** เพื่อนำไปตั้งชื่อโฟลเดอร์บน NAS

## 3. มาตรฐานโฟลเดอร์บน NAS และระบบเวอร์ชัน
- **Project Folder**: `/Volumes/Media_Library/02_Projects/02_Affiliate_Reviews/2026/<NNN>_<ชื่อสินค้าภาษาไทย>/`
- **Export Folder**: `/Volumes/Media_Library/04_Exports/02_Affiliate_Reviews/<NNN>_<ชื่อสินค้าภาษาไทย>/`
- **File Naming**: ตั้งชื่อไฟล์ `.cutpro.json` และ `.mp4` ให้ตรงกับชื่อโฟลเดอร์ (เช่น `<NNN>_<ชื่อสินค้าภาษาไทย>_9x16_v1.cutpro.json` และ `<NNN>_<ชื่อสินค้าภาษาไทย>_9x16_v1.mp4`)
- ใช้เลขลำดับ 3 หลักจาก Google Sheet นำหน้า (เช่น `039_ถาดเก็บของหลังหน้าจอ_V23`)
- **ห้ามสร้างโฟลเดอร์ซ้ำ**: หากมีโปรเจกต์ของสินค้านี้อยู่แล้ว ให้เก็บในโฟลเดอร์เดิมและต่อท้ายเวอร์ชัน `_v1`, `_v2` ที่ชื่อไฟล์ (`.cutpro.json`, `.mp4`, `Post_Caption_v1.md`)

## 4. โครงสร้างการตัดต่อ (9:16 `1080×1920`, ความยาว ≤ 30 วินาที — แนะนำ 20–25 วินาที)
- **0.0–3.0 วิ (Hook 3 วิแรก ต้องหยุดนิ้ว!)**:
  - ห้ามเริ่มด้วยช็อตแกะกล่องพัสดุช้าๆ
  - เปิดด้วย **ช็อตใช้งานจริงที่ว้าวที่สุด / จุดเด่น / ช่องลับ / Before-After** + ซูมเข้า (`scale 108–115%`)
  - ใส่ `SFX_04_Impact_Zoom.wav` ที่ `0.0s` และข้อความพาดหัวตัวใหญ่ (`posY = -480`, สี `#ffdd00` บนพื้น `#000000`)
- **3.0–12.0 วิ (ภาพรวม + การใช้งานจริง)**:
  - โชว์สินค้าหลังติดตั้งและการใช้งานจริงหลายมุม ตัดชนแบบไม่มีช่องว่างบน `V1`
  - คั่นจังหวะเปลี่ยนช็อตด้วย `FX_Light_Flash.mp4` (`V2`, `Opacity 55%`) และ `SFX_01_Pop_Whoosh.wav` / `SFX_02_Fast_Swoosh.wav`
- **12.0–18.5 วิ (แกะกล่องกระชับ + งานวัสดุ)**:
  - เร่งความเร็ว (`1.15x–1.35x`) ช็อตแกะกล่อง/หยิบชิ้นส่วน และซูมโชว์วัสดุ (`SFX_03_Metallic_Shimmer.wav`)
  - หากช็อตถ่ายย้อนแสงหรือเป็น 10-bit HDR ให้ปรับ `brightness: 112–114`, `contrast: 110–112`, `saturation: 112–115`
- **18.5–25.0 วิ (Hero Shot + CTA)**:
  - ปิดท้ายด้วยช็อตสวยๆ แบบ smooth slow-mo (`0.75x–0.9x`)
  - วางข้อความ CTA ในโซนปลอดภัย (`posY = -120` เหนือโซนตะกร้าด้านล่าง 35%) + `SFX_05_Ding_CTA.wav`
- **ระบบเสียง**:
  - ปิดเสียงต้นฉบับบน `V1` (`muted: true`)
  - **ห้ามใช้เพลงซ้ำกับงานล่าสุด**: หมุนเวียนเลือก BGM จาก `/Volumes/Media_Library/03_Assets/Music & SFX/` ให้เข้ากับหมวดสินค้าบน `A2` (`Volume 38–45%`, `Fade In 0.8s`, `Fade Out 2.0s`):
    - ไอที / แก็ดเจ็ต / โต๊ะคอม: `00_Universal_Neutral/The_Next_Update.mp3`, `00_Universal_Neutral/BGM_Chill_Tech_Review.mp3`, `06_Dynamic_Energy_Beats/ขอแนว edm.mp3`, `00_Universal_Neutral/Poppers_and_Prosecco.mp3`
    - แต่งรถ / มอเตอร์ไซค์ / แอคชั่น: `06_Dynamic_Energy_Beats/Precision_Drive.mp3`, `06_Dynamic_Energy_Beats/ขอเบสหนัก.mp3`, `06_Dynamic_Energy_Beats/ขอเพลงใหม่ เน้นอารมณ์ตื่นเต้น.mp3`, `06_Dynamic_Energy_Beats/rock.mp3`
    - บ้าน / DIY / แคมป์ปิ้ง: `02_Upbeat_Fun/Everything_In_Place.mp3`, `02_Upbeat_Fun/Wholesome.mp3`, `01_Chill_Acoustic/Clean_Soul.mp3`, `01_Chill_Acoustic/Summer_Day.mp3`
  - วาง SFX จาก `/Volumes/Media_Library/03_Assets/SFX/` บน `A1` (`Volume 85–92%`)

## 5. กฎข้อความและแคปชัน (`Post_Caption.md`)
- **ห้ามระบุตัวเลขราคา** และ **ห้ามระบุชื่อแบรนด์** ทั้งในข้อความบนคลิปและใน `Post_Caption.md` ให้บอกผู้ชมไปเช็กราคาและโปรโมชันล่าสุดในตะกร้าแทน
- สร้าง `Post_Caption.md` 5 รูปแบบ (TikTok/Reels/Shopee, YouTube/FB, Pinned Comment, สั้น 2 บรรทัด, สั้น 1 บรรทัด) แล้วบันทึกไว้ทั้งในโฟลเดอร์ Project และ Export

## 6. โหลดขึ้น CutPro Studio เพื่อรอตรวจสอบ (ยังไม่ Export อัตโนมัติ)
1. โหลดไฟล์ `.cutpro.json` ขึ้น CutPro Studio ผ่าน URL `http://localhost:5173/?project=<encoded-absolute-path>` และตรวจสอบว่าทุกแทร็ก (`V1`, `V2`, `V3`, `A1`, `A2`) และข้อความแสดงผลถูกต้อง
2. **ยังไม่ต้อง Export ทันที**: แจ้งสรุปไทม์ไลน์ให้ผู้ใช้กดเล่นตรวจสอบบนหน้า CutPro Studio ก่อน และรอคำสั่ง Export จากผู้ใช้จึงค่อยกด Export (`⌘M`) ลงโฟลเดอร์ Export บน NAS
