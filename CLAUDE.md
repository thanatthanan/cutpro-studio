# CutPro Studio

แอปตัดต่อวิดีโอที่รันบน Mac เครื่องนี้ หน้าเว็บ `http://localhost:5173` · API `http://localhost:3001`
ถ้ายังไม่ได้เปิด สั่ง `open ~/cutpro-studio/Start_CutPro.command`
API ตอบเฉพาะโปรแกรมและหน้า localhost ในเครื่องนี้ หน้าที่เปิดเป็นไฟล์ (`file://`) หรืออยู่เว็บอื่นได้ 403

ไฟล์นี้บอกวิธีใช้แอปจากแชต ส่วนกติกาเรื่องชื่อไฟล์ โฟลเดอร์ เพลง ชีต และการโพสต์อยู่บน NAS ที่
`/Volumes/Media_Library/CLAUDE.md` และ `/Volumes/Media_Library/.agents/skills/` อ่านฉบับนั้นก่อนเริ่มตัดคลิป

## 1. หาช็อตและบทพูด

แอปดูภาพฟุตเทจทั้งคลังบน NAS ไว้แล้ว ใช้คำสั่งเหล่านี้แทนการสุ่มเฟรมหรือถอดเสียงเอง เรียกได้จากทุกโฟลเดอร์

```bash
~/cutpro-studio/cutpro find "ทะเล ตอนเย็น"          # ค้นช็อต ได้ไฟล์และช่วงวินาที (--vertical, --skip <โฟลเดอร์>)
~/cutpro-studio/cutpro trip "<ชื่อทริปหรือวันที่>"     # ไล่ดูทุกคลิปในทริป ไม่ใส่ชื่อ = รายชื่อทริป
~/cutpro-studio/cutpro look "<วิดีโอ>" 40 60        # ภาพจริงของวินาทีที่ 40 ถึง 60
~/cutpro-studio/cutpro words "<วิดีโอหรือโปรเจกต์>"   # บทพูดพร้อมเวลา (--each = เวลาของทุกคำ)
~/cutpro-studio/cutpro check "<ไฟล์.cutpro.json>"   # ตรวจไฟล์ก่อนส่งให้ผู้ใช้
~/cutpro-studio/cutpro check "<วิดีโอ.mp4>" "<ไฟล์.cutpro.json>"   # ตรวจวิดีโอที่ Export แล้ว เทียบกับไทม์ไลน์
```

- `find`, `trip` และ `look` ทำแผ่นภาพที่มีเลขกำกับ **เปิดดูแผ่นภาพก่อนเลือกช็อตทุกครั้ง** คำบรรยายมาจาก AI ตัวเล็กในเครื่อง ชื่อรุ่นรถ จำนวนคน และตัวหนังสือในคำบรรยายผิดบ่อย
- `find` กับ `trip` เห็นฉากละภาพเดียว ก่อนกำหนดจุดตัดให้ `look` ช่วงนั้นอีกครั้ง
- ใส่ `--skip <โฟลเดอร์โปรเจกต์>` เพื่อไม่หยิบช่วงที่คลิปอื่นใช้ไปแล้ว
- ทุกคำสั่งใส่ `--json` เพื่อเอาข้อมูลไปใช้ในสคริปต์ได้

## 2. เขียนไฟล์โปรเจกต์

แก้จากไฟล์เดิม หรือเริ่มจากโครงนี้ (Python 3 ไม่ต้องติดตั้งอะไรเพิ่ม)

```python
import json, urllib.request

def media(paths):  # ข้อมูลไฟล์ต้องเอาจากแอปเสมอ ไฟล์ที่หาไม่พบจะหยุดตรงนี้
    req = urllib.request.Request('http://localhost:3001/api/import-paths',
                                 json.dumps({'paths': paths}).encode(), {'Content-Type': 'application/json'})
    found = {a['path']: a for a in json.load(urllib.request.urlopen(req))['assets']}
    return [found[p] for p in paths]

FX = dict(posX=0, posY=0, scale=100, rotation=0, opacity=100, speed=1, brightness=100, contrast=100,
          saturation=100, hue=0, volume=100, fadeIn=0, fadeOut=0, muted=False)
clips = []

def add(track, start, duration, asset=None, at=0, text=None, **fx):  # at = วินาทีเริ่มในไฟล์ต้นฉบับ
    clip = dict(id=f'c{len(clips) + 1}', trackId=track, startTime=start, duration=duration, sourceStart=at,
                enabled=True, effects={**FX, **fx})
    if text:
        clip.update(type='text', assetId='', name=text['content'][:24], sourceDuration=60, textStyle=text)
    else:
        clip.update(type=asset['mediaType'], assetId=asset['id'], name=asset['name'], sourceDuration=asset['duration'])
    clips.append(clip)

def track(name, order):
    return dict(id=name.lower(), name=name, type='video' if name[0] == 'V' else 'audio', order=order,
                muted=False, solo=False, locked=False)

files = media(['/path/shot.mp4', '/path/song.mp3'])
shot, song = files
add('v1', 0, 4, shot, at=12.5, scale=317)
add('v3', 0.3, 3, text=dict(content='พาดหัว', fontSize=84, color='#ffffff', bgEnabled=True, bgColor='#000000',
                            fontWeight='bold'), posY=-480)
add('a2', 0, 4, song, volume=18, fadeOut=1)

project = dict(version=1, sequence=dict(name='ชื่อคลิป_v1', width=1080, height=1920, fps=30),
               tracks=[track('V3', 2), track('V2', 1), track('V1', 0), track('A1', 0), track('A2', 1)],
               clips=clips, assets={a['id']: a for a in files}, markers=[], inPoint=None, outPoint=None)
json.dump(project, open('/path/ชื่อคลิป_v1.cutpro.json', 'x'), ensure_ascii=False, indent=1)  # 'x' = ไม่ทับไฟล์เดิม
```

| เรื่อง | แอปทำอย่างไร |
|---|---|
| ขนาดภาพ | ย่อให้พอดีในเฟรมก่อน แล้วคูณ `scale` คลิป 16:9 ในงาน 9:16 ต้อง 317 จึงเต็มจอ คลิปสัดส่วนเดียวกับงานใช้ 100 |
| ตำแหน่ง | `posX`, `posY` เป็นพิกเซลจากกลางจอ ค่าบวกคือไปทางขวาและลงล่าง |
| เวลา | หน่วยวินาที `duration` คือความยาวบนไทม์ไลน์ ใช้ฟุตเทจยาว `duration × speed` นับจาก `sourceStart` |
| ชั้นภาพ | แทร็ก video ที่ `order` 0 อยู่ล่างสุด ข้อความก็อยู่แทร็ก video |
| เสียงของวิดีโอ | ใช้เสียง: ปล่อย `muted` เป็น false แล้วแอปแยกเป็นคลิปเสียงให้ตอนเปิด ไม่ใช้: ตั้งเป็น true |
| ทรานซิชัน | `transitionIn` และ `transitionOut` เป็น `{"type": …, "duration": วินาที}` ชนิดที่มีคือ dissolve, fade-black, fade-white, slide-left, slide-right |
| ค่าที่เปลี่ยนตามเวลา | `"keyframes": {"volume": [{"time": 0, "value": 100}, …]}` เวลานับจากต้นคลิป ใช้กับ `volume` และ `opacity` เท่านั้น ภาพที่ซูมหรือเลื่อนด้วย keyframe จะไม่ขยับในไฟล์ Export |
| ข้อความ | แอปตัดบรรทัดเองเมื่อกว้างเกิน 88% ของจอ ภาษาไทยอาจถูกตัดกลางวลี ใส่ `\n` แบ่งเองดีกว่า |
| `aiTag` | ป้ายที่แอปใช้กับของที่แอปใส่เอง ไม่ต้องใส่ |

ถ้าไฟล์เดิมบน NAS เปิดไม่ได้หรือถูกเซฟทับไปแล้ว ให้ดูสำเนาใน `~/cutpro-studio/.cache/copies/<ชื่อคลิป>_<รหัส>/` แอปเก็บให้ทุกครั้งที่เปิดหรือเซฟงานในแอป (`v3_…` คือเวอร์ชัน 3) อ่านอย่างเดียว อย่าแก้หรือลบไฟล์ในนั้น

## 3. ตรวจ แล้วส่งให้ผู้ใช้ดู

1. สั่ง `cutpro check` แก้จนไม่เหลือหัวข้อ "ต้องแก้ก่อนส่ง" ส่วนหัวข้อ "ดูอีกที" ให้แก้ หรือบอกผู้ใช้ว่าตั้งใจทำแบบนั้น
   - เพลงซ้ำกับงานล่าสุด หรือยังไม่รู้ที่มา ให้เปลี่ยนเพลง หรือถามผู้ใช้ก่อน
   - บรรทัดเครดิตเพลงที่คำสั่งพิมพ์ให้ ต้องอยู่ในแคปชันทุกแพลตฟอร์ม
2. ส่งลิงก์ที่คำสั่งพิมพ์ให้ ผู้ใช้จะเปิดดูและแก้ต่อในแอป
3. ห้าม Export จนกว่าผู้ใช้จะสั่ง ถ้าสั่ง Export ผ่าน API ให้ส่ง `"overwrite": false` ทุกครั้ง แอปจะตอบ 409 แทนการเขียนทับไฟล์เดิม
4. หลัง Export สั่ง `cutpro check` กับวิดีโอทุกครั้ง แล้วบอกผลให้ผู้ใช้ ไม่ต้องสุ่มเฟรมหรือวัดความดังเอง และอย่าเข้ารหัสไฟล์ใหม่เอง

## แก้โค้ดของแอป

- ทุกครั้งที่เพิ่มหรือแก้ฟีเจอร์: ขึ้นเลขเวอร์ชันใน `package.json` เพิ่มหัวข้อเวอร์ชันเดียวกันไว้บนสุดของ `CHANGELOG` ใน `src/version.ts` และอัปเดต `CutPro_Features_and_Roadmap.html` ตามขั้นตอนที่หัวไฟล์
- บันทึกไฟล์ใน `server/` เมื่อไร API จะเริ่มใหม่ทันที งาน Export หรือถอดเสียงที่ทำค้างอยู่จะหาย ดูก่อนว่าไม่มี `ffmpeg` หรือ `whisper-cli` ทำงานอยู่
- repo นี้เป็น public ห้ามใส่ข้อมูลส่วนตัว รหัส ลิงก์ชีต ชื่อทริป หรือชื่อสินค้าในไฟล์ที่ commit
