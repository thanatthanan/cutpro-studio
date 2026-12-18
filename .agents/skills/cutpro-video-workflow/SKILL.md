---
name: cutpro-video-workflow
description: >-
  Personal video editing, NAS organization, CutPro Studio NLE, HDR color grading,
  and Shopee Video / TikTok / Reels Affiliate review workflow for this Mac.
  Activate whenever the user asks to edit a video, organize footage on the NAS,
  run or update CutPro Studio, export vertical/horizontal videos, or write
  Shopee/TikTok review captions.
---

# CutPro Studio & NAS Video Production Workflow

## 1. NAS Directory Standard (`/Volumes/Media_Library`)

Always follow this exact folder convention on the mounted NAS:

- **`/Volumes/Media_Library/01_Raw_Footage/`**
  - Categories: `01_Travel_Vlog`, `02_Affiliate_Reviews`, `03_Home_DIY`, `04_Daily_Events`
  - Standard camera subfolders inside every project folder:
    - `01_RAW_Insta360_X4`
    - `02_RAW_Pocket3` (DJI Osmo Pocket 3)
    - `03_RAW_Canon_D100`
  - **DJI `.LRF` files**: Low-resolution preview files. Safe to delete after confirming matching `.MP4` originals exist.
- **`/Volumes/Media_Library/02_Projects/<Category>/<NNN>_<ชื่อภาษาไทย>/`** (สำหรับ `02_Affiliate_Reviews/2026` ใช้เลขลำดับ 3 หลักจาก Google Sheet นำหน้า เช่น `039_ถาดเก็บของหลังหน้าจอ_V23` และหากมีหลายเวอร์ชันให้เก็บในโฟลเดอร์เดียวกันแบบ `_v1`, `_v2`)
  - Store `.cutpro.json` project files and `Post_Caption.md` here.
- **`/Volumes/Media_Library/03_Assets/`**
  - Reusable shared assets (`Affiliate_Graphics`, `Music & SFX/...`, `SFX`).
  - Always check and reuse BGM, SFX, and FX overlays from here; save newly created reusable assets back into `03_Assets`.
- **`/Volumes/Media_Library/04_Exports/<Category>/<NNN>_<ชื่อภาษาไทย>/`**
  - Store final rendered `.mp4` exports and a copy of `Post_Caption.md` here.

## 2. CutPro Studio Local NLE

- **Project path**: `/Users/maybay/.gemini/antigravity/scratch/cutpro-studio`
- **Launch**: Run `npm run dev` (Express API on `http://localhost:3001`, Vite UI on `http://localhost:5173`) or double-click `Start_CutPro.command`.
- **Key Features**:
  - Premiere Pro dark UI & shortcuts (`V` Select, `C` Razor, `T` Title, `Q`/`W` Ripple Trim, `J`/`K`/`L` Shuttle, `⌘+K` Cut, `⌘+S` Save in-place, `⌘+⇧+S` Save As, `⌘+O` Open, `⌘+M` Export).
  - `localStorage` auto-save + live `%` progress bars for Import/Upload and Export.
  - Direct project load via URL query parameter: `http://localhost:5173/?project=<encoded-absolute-path>`.
  - Built-in **NAS Assets** tab connected to `/Volumes/Media_Library/03_Assets`.

### Critical FFmpeg / macOS Export Details
- **Thai Text & Emojis**: Homebrew FFmpeg 9.1 on this Mac does **not** include `drawtext`. Text overlays are rendered via the native Swift CoreGraphics binary `.cache/render-title` (compiled from `server/render-title.swift`) to transparent PNGs and composited with FFmpeg `overlay`.
- **10-bit HDR (`BT.2020`) → Vibrant Rec.709 SDR**:
  - Phone/camera clips shot in 10-bit HEVC `bt2020nc` look washed out if converted directly to 8-bit `yuv420p`.
  - Always ensure even dimensions (`scale=W:H:force_original_aspect_ratio=decrease:force_divisible_by=2`) and apply `colorspace=all=bt709:ispace=bt2020nc:iprimaries=bt2020:itrc=bt2020-10:format=yuv420p,curves=preset=increase_contrast,eq=saturation=1.22:gamma=1.06`.
  - Encode with `h264_videotoolbox` (or `hevc_videotoolbox`) and tag output with `-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv`.

## 3. Short-Form Affiliate Review Editing Standards (9:16 `1080×1920`)

Before starting a new video project, confirm:
1. Raw footage folder on NAS
2. Target platform & aspect ratio (`9:16` vertical vs `16:9` horizontal)
3. Target duration & pacing style
4. Audio preference (keep voiceover + soft BGM vs mute original + BGM & shot SFX)
5. Product screenshot + affiliate link (for review captions & titles)

### Editing & Visual Rules
- **Text Placement**:
  - **9:16 Vertical (Shopee Video / TikTok / Reels)**: Place text overlays in the **center-readable safe zone (`posY = -120`, `posX = 0`)** (or upper safe zone up to `-540` if needed), keeping them cleanly above the bottom 35% Shopee product card / Buy Now overlay.
  - **16:9 Horizontal (YouTube / Facebook DIY)**: Place text overlays at the **bottom subtitle zone (`posY = 380`, `posX = 0`)** and allow a fuller duration (`~60–90s`) to show assembly/installation clearly.
- **Pacing**: Keep motion smooth and natural (`0.75x–1.25x` — avoid overly rushed cuts; use `0.75x–0.85x` slow-mo on 60fps footage when appropriate), snap clips flush on `V1` with zero gaps, and use jump-cut zoom punch-ins on hero shots.
- **Text-Free Showcase FX**: Add dynamic visual interest (e.g. subtle `±2.5°` tilt, higher metallic contrast, and `FX_Light_Flash.mp4` on `V2` at `Opacity 55%` across the cut).
- **Audio Mix (when replacing original audio)**: Mute all `V1` clips, place BGM on `A2` (`Volume 38–45%`, `Fade In 0.8–1.0s`, `Fade Out 1.5–2.5s`), and place shot-synced SFX from `03_Assets/SFX/` on `A1` (`Volume 85–95%`).
  - **BGM Selection**: Avoid overused stock tracks like `Carefree.mp3`; prefer fresh, modern tracks from the custom AI library (e.g., `06_Dynamic_Energy_Beats/hip hop.mp3`, `00_Universal_Neutral/สร้างดนตรีประกอบ สำหรับลง vlog ท่องเที่ยว.mp3`, etc.).
- **No Hardcoded Prices & No Brand Names**: Never state exact/specific numeric prices **or brand names** in on-screen video titles, `Post_Caption.md`, or Google Sheet captions. Use generic product descriptions and direct viewers to check the latest price and promotions in the product basket/link instead.
- **Post Captions (`Post_Caption.md`)**: Include ready-to-paste versions (TikTok/Reels, YouTube/Facebook Detailed, Pinned Comment, Short 2-line, Ultra-short 1-line) with the product link and Thai hashtags, saved in both `02_Projects/...` and `04_Exports/...`.

## 4. Google Sheet Affiliate Tracker Sync
- **Spreadsheet ID**: `1cxaNXSkleOnicOb9jNh27jfJpvQADUOXsoh_bN1TXek` (`ตารางติดตามสินค้ารีวิว_Affiliate`)
- **Workflow**:
  1. When a product finishes editing, add its complete row to tab **`ตัดต่อแล้ว`** (writing `A:I` and `N:V` to preserve existing `J:M` checkboxes, with no hardcoded prices and no brand names).
  2. **Automatically delete** the completed item (and any duplicate entry of it) from tab **`รอตัดต่อ`**, then **renumber Column A (`1..N`)** so the pending list stays clean and sequential.
