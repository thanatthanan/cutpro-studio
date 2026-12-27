import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, ChevronDown, Wand2, Subtitles, CheckCircle2, Crop, Wrench, Circle, Sparkles, Palette, AudioLines, Layers, Music2, ScrollText, Smartphone, ZoomIn, Mic, Send } from 'lucide-react';

interface AiLocalMenuProps {
  selectedVideoCount: number;
  onAutoDraft: () => void;
  onPolish: () => void;
  onSubtitles: () => void;
  onFinishJob: () => void;
  onPostKit: () => void;
  onCropSelected: () => void;
  onCropAll: () => void;
  onColorMatch: () => void;
  onSilenceCut: () => void;
  onSpeech: () => void;
  onShorts: () => void;
  onBlurBgSelected: () => void;
  onBlurBgAll: () => void;
  onAutoDuck: () => void;
  onVoice: () => void;
  onJumpZoom: () => void;
}

interface LocalAiStatus {
  macosSpeech: boolean;
  whisper: { bin: boolean; model: string | null }; // ตัวสำรอง ใช้เมื่อไม่มีตัวถอดเสียงของ macOS
  ollama: { running: boolean; model: string; modelInstalled: boolean };
  sheet: { configured: boolean };
}

const itemStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 9,
  width: '100%',
  padding: '7px 10px',
  background: 'transparent',
  border: 'none',
  borderRadius: 4,
  color: '#ddd',
  fontSize: 12,
  textAlign: 'left',
  cursor: 'pointer',
};

const Dot: React.FC<{ ok: boolean | null }> = ({ ok }) => (
  <Circle size={8} fill={ok === null ? '#666' : ok ? '#4caf50' : '#e0a040'} color="transparent" style={{ marginTop: 3 }} />
);

export const AiLocalMenu: React.FC<AiLocalMenuProps> = ({
  selectedVideoCount,
  onAutoDraft,
  onPolish,
  onSubtitles,
  onFinishJob,
  onPostKit,
  onCropSelected,
  onCropAll,
  onColorMatch,
  onSilenceCut,
  onSpeech,
  onShorts,
  onBlurBgSelected,
  onBlurBgAll,
  onAutoDuck,
  onVoice,
  onJumpZoom,
}) => {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<LocalAiStatus | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const toggle = () => {
    if (!open && ref.current) {
      const r = ref.current.getBoundingClientRect();
      setPos({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 340) });
    }
    setOpen((v) => !v);
  };

  useEffect(() => {
    if (!open) return;
    fetch('/api/local-ai/status')
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setStatus(null));
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  const speechOk = status ? status.macosSpeech || (status.whisper.bin && !!status.whisper.model) : null;
  const ollamaOk = status ? status.ollama.running && status.ollama.modelInstalled : null;
  const sheetOk = status ? status.sheet.configured : null;

  const Item: React.FC<{
    icon: React.ReactNode;
    title: string;
    desc: string;
    onClick: () => void;
    disabled?: boolean;
  }> = ({ icon, title, desc, onClick, disabled }) => (
    <button
      style={{ ...itemStyle, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }}
      onMouseEnter={(e) => !disabled && (e.currentTarget.style.background = '#2a3346')}
      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
    >
      <span style={{ marginTop: 1, color: '#9cc8ff' }}>{icon}</span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: 10.5, color: '#999' }}>{desc}</span>
      </span>
    </button>
  );

  const Section: React.FC<{ label: string }> = ({ label }) => (
    <div style={{ fontSize: 10, color: '#888', padding: '8px 10px 3px', textTransform: 'uppercase', letterSpacing: 0.5 }}>
      {label}
    </div>
  );

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        className="btn"
        onClick={toggle}
        title="เครื่องมือ AI ที่ทำงานในเครื่อง (ไม่ใช้อินเทอร์เน็ต ไม่เสีย token)"
        style={{
          background: open ? 'rgba(79, 140, 255, 0.22)' : 'rgba(79, 140, 255, 0.12)',
          borderColor: 'rgba(79, 140, 255, 0.45)',
          color: '#b9d3ff',
        }}
      >
        <Bot size={14} />
        AI Local
        <ChevronDown size={12} />
      </button>

      {open && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            width: 330,
            maxHeight: `calc(100vh - ${pos.top + 8}px)`,
            overflowY: 'auto',
            background: '#1c1f26',
            border: '1px solid #333b4d',
            borderRadius: 7,
            boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
            padding: 5,
            zIndex: 10000,
          }}
        >
          <div
            style={{
              display: 'flex',
              gap: 12,
              fontSize: 10.5,
              color: '#bbb',
              padding: '6px 10px 8px',
              borderBottom: '1px solid #2c3240',
            }}
          >
            <span style={{ display: 'inline-flex', gap: 4 }}><Dot ok={speechOk} /> ถอดเสียง{speechOk ? (status?.macosSpeech ? ' macOS' : ' Whisper') : ''}</span>
            <span style={{ display: 'inline-flex', gap: 4 }}>
              <Dot ok={ollamaOk} /> {status?.ollama.model || 'Ollama'}
            </span>
            <span style={{ display: 'inline-flex', gap: 4 }}><Dot ok={sheetOk} /> Google Sheet</span>
          </div>

          <Section label="สร้างคลิป" />
          <Item
            icon={<Wand2 size={15} />}
            title="Auto Draft — คลิปรีวิว 9:16"
            desc="AI เลือกช็อต + Hook จากเสียงพูด + crop อัตโนมัติ + SFX/BGM"
            onClick={run(onAutoDraft)}
          />
          <Item
            icon={<Sparkles size={15} />}
            title="ตกแต่งไทม์ไลน์ — งานที่ตัดเองแล้ว"
            desc="เก็บคลิปบน V1 ไว้ แล้วเติมเพลง พาดหัว ข้อความปิดท้าย SFX และปิดช่องว่าง"
            onClick={run(onPolish)}
          />
          <Item
            icon={<ScrollText size={15} />}
            title="ตัดจากบทพูด + ซับทั้งไทม์ไลน์"
            desc="ลบประโยคในบทพูดแล้วคลิปตัดตาม ชี้คำว่าเอ่อและประโยคที่พูดซ้ำให้"
            onClick={run(onSpeech)}
          />
          <Item
            icon={<Mic size={15} />}
            title="วางเสียงพากย์ให้ตรงบทและภาพ"
            desc="อัดรวดเดียวได้ แอปจับคู่กับบท ปรับช็อตให้พอดีเสียง เบาเพลง และใส่ซับ"
            onClick={run(onVoice)}
          />
          <Item
            icon={<Smartphone size={15} />}
            title="ทำ Shorts จากคลิปยาว"
            desc="เลือกช่วงจากบทพูด ได้โปรเจกต์ 9:16 พร้อมซับ พาดหัว เพลง และปุ่ม Subscribe"
            onClick={run(onShorts)}
          />
          <Item
            icon={<AudioLines size={15} />}
            title="ตัดช่วงเงียบอัตโนมัติ"
            desc="หาช่วงที่ไม่มีเสียงพูดแล้วตัดออกแบบ Ripple (ภาพกับเสียงยังตรงกัน)"
            onClick={run(onSilenceCut)}
          />
          <Item
            icon={<ZoomIn size={15} />}
            title="ซูมสลับที่รอยตัด"
            desc="ชิ้นถัดจากรอยตัดซูมเข้า สลับกับขนาดเดิม ให้คลิปพูดหน้ากล้องดูมีจังหวะ"
            onClick={run(onJumpZoom)}
          />
          <Item
            icon={<Music2 size={15} />}
            title="ลดเสียงเพลงอัตโนมัติ (Auto Ducking)"
            desc="หรี่เพลงประกอบลงเฉพาะช่วงที่มีคนพูด แล้วค่อย ๆ ดังกลับ"
            onClick={run(onAutoDuck)}
          />
          <Item
            icon={<Subtitles size={15} />}
            title="ซับทีละคลิป / ไฟล์ .srt"
            desc="ถอดเสียงทีละไฟล์ นำเข้า-ส่งออก .srt (ทั้งไทม์ไลน์ใช้แท็บบทพูด)"
            onClick={run(onSubtitles)}
          />

          <Section label="จัดภาพ" />
          <Item
            icon={<Crop size={15} />}
            title={`Crop เต็มเฟรม — คลิปที่เลือก (${selectedVideoCount})`}
            desc="ขยายคลิปที่สัดส่วนไม่ตรงให้เต็มจอ ตัดส่วนเกินตรงกลาง"
            onClick={run(onCropSelected)}
            disabled={selectedVideoCount === 0}
          />
          <Item
            icon={<Crop size={15} />}
            title="Crop เต็มเฟรม — ทุกคลิปในไทม์ไลน์"
            desc="เช่น ฟุตเทจ 16:9 ในโปรเจกต์ 9:16 (คลิปที่ crop แล้วจะไม่ถูกขยายซ้ำ)"
            onClick={run(onCropAll)}
          />

          <Item
            icon={<Layers size={15} />}
            title={`พื้นหลังเบลอ — คลิปที่เลือก (${selectedVideoCount})`}
            desc="คลิปที่ไม่เต็มจอ (เช่น 16:9 ใน 9:16) ได้พื้นหลังเป็นภาพเดียวกันขยายเต็มจอ + เบลอ บนแทร็ก BG"
            onClick={run(onBlurBgSelected)}
            disabled={selectedVideoCount === 0}
          />
          <Item
            icon={<Layers size={15} />}
            title="พื้นหลังเบลอ — ทุกคลิปที่ไม่เต็มจอ"
            desc="ข้ามคลิปที่ crop เต็มเฟรมแล้ว หรือมีพื้นหลังเบลออยู่แล้ว"
            onClick={run(onBlurBgAll)}
          />

          <Item
            icon={<Palette size={15} />}
            title="จับคู่สี (Color Match)"
            desc="ให้โทนสีคลิปจากกล้องอื่นใกล้คลิปต้นแบบ · ปรับต่อได้ใน Lumetri Color"
            onClick={run(onColorMatch)}
          />

          <Section label="ส่งงาน" />
          <Item
            icon={<CheckCircle2 size={15} />}
            title="ปิดงาน"
            desc="บันทึกโปรเจกต์ + Post_Caption.md + Export ลง NAS + อัปเดต Sheet"
            onClick={run(onFinishJob)}
          />
          <Item
            icon={<Send size={15} />}
            title="เตรียมชุดโพสต์"
            desc="เลือกเฟรมทำปกพร้อมพาดหัว แคปชันแยกช่องทางที่มีเครดิตเพลงแล้ว และรายการที่ต้องทำก่อนโพสต์"
            onClick={run(onPostKit)}
          />

          <Section label="ระบบ" />
          <Item
            icon={<Wrench size={15} />}
            title="ติดตั้ง / ซ่อม Local AI"
            desc="เปิด Setup_Local_AI.command ใน Finder (ดับเบิลคลิกเพื่อรัน)"
            onClick={run(() => {
              fetch('/api/local-ai/reveal-setup', { method: 'POST' });
            })}
          />
          <div style={{ fontSize: 10.5, color: '#888', padding: '6px 10px 4px', borderTop: '1px solid #2c3240', marginTop: 4 }}>
            ทำงานในเครื่องทั้งหมด ไม่ใช้ token ของ Claude / Gemini
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
