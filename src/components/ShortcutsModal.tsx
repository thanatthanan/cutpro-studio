import React from 'react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  onClose: () => void;
}

const GROUPS = [
  {
    title: 'เครื่องมือและตัดต่อ (Editing Tools)',
    items: [
      ['V', 'Selection Tool (เลือก / ลากคลุมหลายคลิป / ⌥+ลากทำสำเนา)'],
      ['A', 'Track Select Forward (เลือกคลิปทั้งหมดไปข้างหน้า · กด ⇧ ค้าง = เฉพาะแทร็กเดียว)'],
      ['C', 'Razor Tool (คลิกที่คลิปเพื่อตัด)'],
      ['Y', 'Slip Tool (ลากในช็อตเพื่อเลือกช่วงภาพใหม่ ตำแหน่งและความยาวไม่ขยับ · กด ⌥ ค้าง = เฉพาะภาพหรือเสียงที่จับ)'],
      ['T', 'Add Title / Text (เพิ่มข้อความที่หัวอ่าน)'],
      ['⌘ + C / ⌘ + V / ⌘ + D', 'คัดลอก / วางที่หัวอ่าน / ทำสำเนาคลิป'],
      ['⌥ + ⌘ + C / ⌥ + ⌘ + V', 'Copy / Paste Attributes (สี, ขนาด, เสียง, Transition, สไตล์ข้อความ)'],
      ['⌥ + ⇧ + ⌘ + V', 'Paste เฉพาะค่าสี (Color) — ไม่แตะขนาด/ตำแหน่ง/เสียง'],
      ['⌘ + K', 'Add Edit (ตัดคลิปที่ตำแหน่งหัวอ่านทันที)'],
      ['⇧ + F', 'Freeze Frame — ภาพค้าง 2 วินาทีที่หัวอ่าน แล้วดันคลิปด้านหลังออกไป'],
      ['Q', 'Ripple Trim Previous Edit to Playhead (ตัดหัวคลิปแล้วดึงชิดซ้าย)'],
      ['W', 'Ripple Trim Next Edit to Playhead (ตัดท้ายคลิปแล้วดึงคลิปถัดไปชิดซ้าย)'],
      ['Delete / Backspace', 'ลบคลิปที่เลือกตามโหมดลบที่ตั้งไว้ (ปุ่ม Ripple/Gap บนแถบ Timeline) หรือลบช่องว่างที่เลือก'],
      ['คลิกช่องว่าง + Delete', 'Ripple Delete ช่องว่าง (ดึงคลิปด้านหลังมาต่อกับคลิปหน้าเฉพาะชั้น/แทร็กที่กด)'],
      ['⇧ + Delete', 'ลบคลิปด้วยโหมดตรงข้ามชั่วคราว (Ripple ↔ เว้นช่องว่าง)'],
      ['S', 'เปิด / ปิด Snap (ดูดติดขอบคลิปและหัวอ่าน)'],
    ],
  },
  {
    title: 'การเล่นวิดีโอและนำทาง (Playback & Navigation)',
    items: [
      ['Space', 'Play / Pause'],
      ['J / K / L', 'ถอยหลัง (1x–4x) / หยุด / เดินหน้าเร็ว (1x–4x)'],
      ['← / →', 'เลื่อนทีละ 1 เฟรม'],
      ['⇧ + ← / ⇧ + →', 'เลื่อนทีละ 5 เฟรม'],
      ['I / O', 'ตั้งจุด Mark In / Mark Out'],
      ['⌥ + X', 'ล้างจุด In / Out'],
      ['M', 'ปักหมุด Marker ที่ตำแหน่งหัวอ่าน'],
    ],
  },
  {
    title: 'มุมมองและโปรเจกต์ (Timeline & Project)',
    items: [
      ['Scroll (ลูกกลิ้งเมาส์)', 'เลื่อน Timeline ซ้าย / ขวา เพื่อดูคลิป (หรือคลิกกลางค้างแล้วลาก)'],
      ['⌥ / ⌘ + Scroll', 'ซูมเข้า / ซูมออก Timeline ตรงตำแหน่งเมาส์ (หรือ Pinch บน Trackpad)'],
      ['+ / -', 'ซูมเข้า / ซูมออก Timeline'],
      ['\\', 'Zoom to Fit (พอดีหน้าจอ)'],
      ['⌘ + Z / ⌘ + ⇧ + Z', 'Undo / Redo'],
      ['⌘ + S', 'Save (บันทึกทับไฟล์โปรเจกต์เดิม)'],
      ['⌥ + ⌘ + S', 'เวอร์ชันใหม่ (บันทึกเป็นเลขถัดไป แล้วเก็บรุ่นเดิมเข้า _Old_Versions)'],
      ['⌘ + ⇧ + S', 'Save As (บันทึกเป็นไฟล์โปรเจกต์ใหม่)'],
      ['⌘ + O', 'Open (เปิดไฟล์โปรเจกต์จาก Mac / NAS)'],
      ['⌘ + M', 'เปิดหน้าต่าง Export Media'],
    ],
  },
  {
    title: 'Source Monitor (ดับเบิลคลิก footage ใน Project)',
    items: [
      ['I / O', 'ตั้งจุด In / Out ของ footage (เมื่อคลิกที่แผง Source อยู่)'],
      ['⇧ + I / ⇧ + O', 'ไปที่จุด In / Out'],
      ['X', 'ล้างจุด In / Out'],
      ['Space / ← →', 'เล่น-หยุด / เลื่อนทีละเฟรม (⇧ = 10 เฟรม)'],
      [',', 'Insert — แทรกช่วงที่เลือกลง Timeline ที่ playhead แล้วดันคลิปเดิมไปข้างหลัง'],
      ['.', 'Overwrite — วางทับลง Timeline ที่ playhead โดยไม่ขยับคลิปอื่น'],
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>คีย์ลัด Adobe Premiere Pro ใน CutPro Studio</span>
          <button className="btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body" style={{ gap: 16 }}>
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div style={{ fontWeight: 600, color: 'var(--accent-hover)', marginBottom: 8, fontSize: 12 }}>
                {g.title}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {g.items.map(([key, desc]) => (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '4px 8px',
                      background: '#1a1a1a',
                      borderRadius: 4,
                    }}
                  >
                    <span style={{ color: '#ccc', fontSize: 11.5 }}>{desc}</span>
                    <span className="kbd">{key}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>
            เข้าใจแล้ว
          </button>
        </div>
      </div>
    </div>
  );
};
