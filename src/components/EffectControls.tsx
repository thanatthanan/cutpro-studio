import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Copy,
  ClipboardPaste,
  Palette,
  Diamond,
  Sparkles,
  BookmarkPlus,
  Trash2,
  Snowflake,
} from 'lucide-react';
import {
  ClipEffects,
  ClipKeyframes,
  ClipTransition,
  DEFAULT_EFFECTS,
  DEFAULT_TEXT_STYLE,
  KeyframeProperty,
  TextStyle,
  TextStylePreset,
  TimelineClip,
  TransitionType,
} from '../types/editor';
import {
  evaluateClipEffects,
  hasKeyframeNear,
  removeKeyframeNear,
  upsertKeyframe,
} from '../utils/clipEvaluation';
import { BUILTIN_TEXT_PRESETS, TEXT_STYLE_EXTRA_DEFAULTS } from '../utils/textStyle';
import { TextStyleEditor } from './TextStyleEditor';

const TEXT_PRESETS_KEY = 'cutpro_text_presets_v1';

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'ไม่มี (None)' },
  { value: 'dissolve', label: 'Cross Dissolve (จางเข้า/ออก)' },
  { value: 'fade-black', label: 'Dip to Black (จางมืด)' },
  { value: 'fade-white', label: 'Dip to White (แฟลชขาว)' },
  { value: 'slide-left', label: 'Slide Left (เลื่อนซ้าย)' },
  { value: 'slide-right', label: 'Slide Right (เลื่อนขวา)' },
];

interface EffectControlsProps {
  clip: TimelineClip | null;
  selectedCount: number;
  playhead: number;
  hasCopiedAttributes: boolean;
  onUpdateEffects: (clipId: string, patch: Partial<ClipEffects>) => void;
  onCaptureHistory?: () => void; // บันทึกจุด Undo ก่อนเริ่มปรับค่า (1 ครั้งต่อการลาก)
  onUpdateText: (clipId: string, patch: Partial<TextStyle>) => void;
  onUpdateTransitions: (
    clipId: string,
    patch: { transitionIn?: ClipTransition; transitionOut?: ClipTransition }
  ) => void;
  onUpdateKeyframes: (clipId: string, keyframes: ClipKeyframes) => void;
  onToggleEnabled: (clipId: string) => void;
  onCopyAttributes: (clipId?: string) => void;
  onPasteAttributes: () => void;
  onPasteColor: () => void;
  onFreezeFrame?: () => void;
  /** จุดเริ่มในไฟล์เลื่อนได้ตั้งแต่วินาทีไหนถึงไหน · null = คลิปนี้เลื่อนไม่ได้ */
  startRange: { min: number; max: number; step: number } | null;
  onSlipStart: (clip: TimelineClip) => void;
  onSlipTo: (clip: TimelineClip, sourceStart: number) => void;
  /** คลิปเสียงที่ลิงก์กับคลิปวิดีโอที่เลือก — ใช้ตั้ง Denoise จากหน้าวิดีโอได้เลย */
  linkedAudioClip?: TimelineClip;
  /** ซับบรรทัดอื่นบนแทร็กเดียวกับข้อความที่เลือก */
  otherSubtitles: TimelineClip[];
  onMatchSubtitles: (modelId: string, subtitleIds: string[]) => void;
}

export const EffectControls: React.FC<EffectControlsProps> = ({
  clip,
  selectedCount,
  playhead,
  hasCopiedAttributes,
  onUpdateEffects,
  onCaptureHistory,
  onUpdateText,
  onUpdateTransitions,
  onUpdateKeyframes,
  onToggleEnabled,
  onCopyAttributes,
  onPasteAttributes,
  onPasteColor,
  onFreezeFrame,
  startRange,
  onSlipStart,
  onSlipTo,
  linkedAudioClip,
  otherSubtitles,
  onMatchSubtitles,
}) => {
  const [open, setOpen] = useState({
    motion: true,
    transitions: true,
    time: true,
    crop: true,
    color: true,
    text: true,
    audio: true,
  });

  const [customPresets, setCustomPresets] = useState<TextStylePreset[]>(() => {
    try {
      const raw = localStorage.getItem(TEXT_PRESETS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(TEXT_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {}
  }, [customPresets]);

  // SliderRow ต้องมี identity คงที่ — ถ้าสร้างใหม่ทุก render แถบเลื่อนจะถูก remount ระหว่างลาก ทำให้ลากต่อเนื่องไม่ได้
  type SliderRowProps = {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onChange: (v: number) => void;
    kfProp?: KeyframeProperty;
  };
  const sliderRenderRef = React.useRef<((p: SliderRowProps) => React.ReactElement) | null>(null);
  const SliderRow = React.useMemo(() => {
    const StableSliderRow = (p: SliderRowProps) => (sliderRenderRef.current ? sliderRenderRef.current(p) : null);
    return StableSliderRow;
  }, []);

  if (!clip) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          color: 'var(--text-muted)',
          padding: 20,
          textAlign: 'center',
          fontSize: 12,
        }}
      >
        {selectedCount > 1 ? (
          <>
            <div>เลือกอยู่ {selectedCount} คลิปพร้อมกัน</div>
            {hasCopiedAttributes && (
              <button className="btn btn-primary" onClick={onPasteAttributes}>
                <ClipboardPaste size={13} />
                วาง Attributes ลงทั้ง {selectedCount} คลิป (⌥⌘V)
              </button>
            )}
            {hasCopiedAttributes && (
              <button className="btn" onClick={onPasteColor}>
                <Palette size={13} />
                วางเฉพาะสีลงทั้ง {selectedCount} คลิป (⌥⇧⌘V)
              </button>
            )}
          </>
        ) : (
          <span>คลิกเลือกคลิปบน Timeline เพื่อปรับค่า Motion, Transitions, Keyframes, Color, Text และ Audio</span>
        )}
      </div>
    );
  }

  const localTime = Math.max(0, Math.min(clip.duration, playhead - clip.startTime));
  const ef = evaluateClipEffects(clip, localTime);
  const txt = clip.textStyle || DEFAULT_TEXT_STYLE;
  const transIn: ClipTransition = clip.transitionIn || { type: 'none', duration: 0.5 };
  const transOut: ClipTransition = clip.transitionOut || { type: 'none', duration: 0.5 };

  const handlePropChange = (prop: KeyframeProperty, value: number) => {
    if (clip.keyframes?.[prop] && clip.keyframes[prop]!.length > 0) {
      const nextKf = upsertKeyframe(clip.keyframes, prop, localTime, value);
      onUpdateKeyframes(clip.id, nextKf);
    } else {
      onUpdateEffects(clip.id, { [prop]: value } as Partial<ClipEffects>);
    }
  };

  const toggleKeyframe = (prop: KeyframeProperty, currentValue: number) => {
    if (hasKeyframeNear(clip.keyframes, prop, localTime)) {
      onUpdateKeyframes(clip.id, removeKeyframeNear(clip.keyframes, prop, localTime));
    } else {
      onUpdateKeyframes(clip.id, upsertKeyframe(clip.keyframes, prop, localTime, currentValue));
    }
  };

  const applyKenBurnsZoom = () => {
    let kf: ClipKeyframes = { ...(clip.keyframes || {}) };
    kf = { ...kf, scale: [{ time: 0, value: 100 }, { time: Number(clip.duration.toFixed(3)), value: 114 }] };
    onUpdateKeyframes(clip.id, kf);
  };

  const applyAudioDucking = () => {
    const baseVol = Math.max(20, clip.effects.volume || 100);
    const duckVol = Math.round(baseVol * 0.28);
    const t0 = Math.max(0, localTime - 0.4);
    const t1 = localTime;
    const t2 = Math.min(clip.duration, localTime + 2.5);
    const t3 = Math.min(clip.duration, t2 + 0.5);
    const kf: ClipKeyframes = {
      ...(clip.keyframes || {}),
      volume: [
        { time: Number(t0.toFixed(3)), value: baseVol },
        { time: Number(t1.toFixed(3)), value: duckVol },
        { time: Number(t2.toFixed(3)), value: duckVol },
        { time: Number(t3.toFixed(3)), value: baseVol },
      ],
    };
    onUpdateKeyframes(clip.id, kf);
  };

  const saveCurrentTextPreset = () => {
    const name = window.prompt('ตั้งชื่อ Text Style Preset:');
    if (!name || !name.trim()) return;
    const preset: TextStylePreset = {
      id: `custom_${Date.now()}`,
      name: name.trim(),
      posX: Math.round(clip.effects.posX),
      posY: Math.round(clip.effects.posY),
      textStyle: { ...txt, content: '' },
    };
    setCustomPresets((prev) => [...prev, preset]);
  };

  const applyTextPreset = (preset: TextStylePreset) => {
    onCaptureHistory?.();
    onUpdateEffects(clip.id, { posX: preset.posX, posY: preset.posY });
    // ค่าที่ Preset ไม่ได้ระบุ → กลับเป็นค่าเริ่มต้น (ไม่ค้างจากสไตล์เดิม)
    const { content: _ignored, ...presetStyle } = preset.textStyle;
    onUpdateText(clip.id, { ...TEXT_STYLE_EXTRA_DEFAULTS, ...presetStyle });
  };

  sliderRenderRef.current = ({ label, value, min, max, step = 1, onChange, kfProp }: SliderRowProps) => {
    // ลากที่ชื่อค่า (label) ซ้าย/ขวาเพื่อปรับ แบบ Premiere — กด Shift ค้าง = ปรับละเอียด
    const startScrub = (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      onCaptureHistory?.();
      const startX = e.clientX;
      const startVal = value;
      const pxForFullRange = 400;
      const move = (ev: MouseEvent) => {
        const fine = ev.shiftKey ? 0.1 : 1;
        const raw = startVal + ((ev.clientX - startX) / pxForFullRange) * (max - min) * fine;
        const snapped = Math.round(raw / step) * step;
        onChange(Number(Math.max(min, Math.min(max, snapped)).toFixed(3)));
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        document.body.style.cursor = '';
      };
      document.body.style.cursor = 'ew-resize';
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    };
    const hasKfHere = kfProp ? hasKeyframeNear(clip.keyframes, kfProp, localTime) : false;
    const kfCount = kfProp ? clip.keyframes?.[kfProp]?.length ?? 0 : 0;
    return (
      <div className="fx-row" style={kfProp ? { gridTemplateColumns: '104px 1fr 54px 20px' } : undefined}>
        <span
          className="fx-label fx-label-scrub"
          onMouseDown={startScrub}
          title={`ลากซ้าย/ขวาเพื่อปรับค่า (Shift = ละเอียด)${kfCount > 0 ? ` · มี ${kfCount} Keyframe` : ''}`}
        >
          {label}
          {kfCount > 0 && <span style={{ color: '#facc15', marginLeft: 3 }}>•</span>}
        </span>
        <input
          type="range"
          className="fx-slider"
          min={min}
          max={max}
          step={step}
          value={value}
          onPointerDown={() => onCaptureHistory?.()}
          onKeyDown={(e) => {
            if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page')) onCaptureHistory?.();
          }}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <input
          type="number"
          className="fx-num"
          min={min}
          max={max}
          step={step}
          value={Number(value.toFixed(2))}
          onFocus={() => onCaptureHistory?.()}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {kfProp && (
          <button
            className={`kf-diamond-btn ${hasKfHere ? 'active' : kfCount > 0 ? 'has-track' : ''}`}
            onClick={() => toggleKeyframe(kfProp, value)}
            title={
              hasKfHere
                ? `ลบ Keyframe ${label} ที่ ${localTime.toFixed(2)}s`
                : `ปัก Keyframe ${label} ที่ ${localTime.toFixed(2)}s`
            }
          >
            <Diamond size={10} fill={hasKfHere ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
    );
  };

  const toggle = (key: keyof typeof open) => setOpen((p) => ({ ...p, [key]: !p[key] }));
  const allPresets = [...BUILTIN_TEXT_PRESETS, ...customPresets];

  return (
    <div className="panel-body">
      {/* Selected Clip Header */}
      <div
        style={{
          padding: '8px 10px',
          background: '#1a1a1a',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <div style={{ overflow: 'hidden', flex: 1 }}>
          <div
            style={{
              fontWeight: 600,
              fontSize: 12,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {clip.name}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            ความยาว {clip.duration.toFixed(2)}s · ตำแหน่งในคลิป {localTime.toFixed(2)}s
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            className="btn-icon"
            style={{ width: 24, height: 24 }}
            onClick={() => onCopyAttributes(clip.id)}
            title="คัดลอก Attributes (สี/ขนาด/เสียง/Transition/สไตล์ข้อความ) (⌥⌘C)"
          >
            <Copy size={12} />
          </button>
          <button
            className="btn-icon"
            style={{ width: 24, height: 24 }}
            onClick={onPasteAttributes}
            disabled={!hasCopiedAttributes}
            title="วาง Attributes ลงคลิปที่เลือก (⌥⌘V)"
          >
            <ClipboardPaste size={12} />
          </button>
          <button
            className="btn-icon"
            style={{ width: 24, height: 24 }}
            onClick={onPasteColor}
            disabled={!hasCopiedAttributes}
            title="วางเฉพาะค่าสีลงคลิปที่เลือก (⌥⇧⌘V)"
          >
            <Palette size={12} />
          </button>
          <button
            className="btn"
            style={{ padding: '3px 7px', fontSize: 10.5 }}
            onClick={() => onToggleEnabled(clip.id)}
            title="เปิด/ปิดการแสดงผลคลิปนี้"
          >
            {clip.enabled ? <Eye size={12} /> : <EyeOff size={12} />}
            {clip.enabled ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      {/* Text / Essential Graphics + Presets */}
      {clip.type === 'text' && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('text')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.text ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Text & Style Presets
            </span>
            <button
              className="btn"
              style={{ padding: '1px 6px', fontSize: 10 }}
              onClick={(e) => {
                e.stopPropagation();
                saveCurrentTextPreset();
              }}
              title="บันทึกสไตล์ข้อความปัจจุบันเป็น Preset ไว้ใช้ซ้ำ"
            >
              <BookmarkPlus size={11} />
              บันทึก Preset
            </button>
          </div>
          {open.text && (
            <div className="fx-section-body">
              {otherSubtitles.length > 0 && (
                <button className="btn" onClick={() => onMatchSubtitles(clip.id, otherSubtitles.map((c) => c.id))} title="ขนาด สี กรอบ และตำแหน่งเหมือนบรรทัดนี้ทุกบรรทัด ข้อความและเวลาคงเดิม">
                  ใช้หน้าตาและตำแหน่งนี้กับซับทุกบรรทัด ({otherSubtitles.length + 1})
                </button>
              )}
              <TextStyleEditor
                clipId={clip.id}
                txt={txt}
                presets={allPresets}
                onApplyPreset={applyTextPreset}
                onDeletePreset={(id) => setCustomPresets((prev) => prev.filter((x) => x.id !== id))}
                onUpdateText={onUpdateText}
                onCaptureHistory={onCaptureHistory}
                SliderRow={SliderRow}
              />
            </div>
          )}
        </div>
      )}

      {/* Motion & Keyframes */}
      {clip.type !== 'audio' && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('motion')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.motion ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Motion, Opacity & Keyframes
            </span>
            <button
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              title="Reset Motion & Keyframes"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateEffects(clip.id, {
                  posX: DEFAULT_EFFECTS.posX,
                  posY: DEFAULT_EFFECTS.posY,
                  scale: DEFAULT_EFFECTS.scale,
                  rotation: DEFAULT_EFFECTS.rotation,
                  opacity: DEFAULT_EFFECTS.opacity,
                });
                const nextKf = { ...(clip.keyframes || {}) };
                delete nextKf.posX;
                delete nextKf.posY;
                delete nextKf.scale;
                delete nextKf.opacity;
                onUpdateKeyframes(clip.id, nextKf);
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
          {open.motion && (
            <div className="fx-section-body">
              <div style={{ display: 'flex', gap: 6, marginBottom: 2 }}>
                <button
                  className="btn"
                  style={{ padding: '2px 7px', fontSize: 10.5 }}
                  onClick={applyKenBurnsZoom}
                  title="สร้าง Keyframe ซูมเข้าช้าๆ (100% → 114%)"
                >
                  <Sparkles size={11} />
                  Zoom In ช้าๆ (Ken Burns)
                </button>
              </div>
              <SliderRow
                label="Position X"
                value={ef.posX}
                min={-1200}
                max={1200}
                kfProp="posX"
                onChange={(v) => handlePropChange('posX', v)}
              />
              <SliderRow
                label="Position Y"
                value={ef.posY}
                min={-1000}
                max={1000}
                kfProp="posY"
                onChange={(v) => handlePropChange('posY', v)}
              />
              <SliderRow
                label="Scale (%)"
                value={ef.scale}
                min={10}
                max={360}
                kfProp="scale"
                onChange={(v) => handlePropChange('scale', v)}
              />
              <SliderRow
                label="Rotation (°)"
                value={ef.rotation}
                min={-180}
                max={180}
                onChange={(v) => onUpdateEffects(clip.id, { rotation: v })}
              />
              <SliderRow
                label="Opacity (%)"
                value={ef.opacity}
                min={0}
                max={100}
                kfProp="opacity"
                onChange={(v) => handlePropChange('opacity', v)}
              />
            </div>
          )}
        </div>
      )}

      {/* Video Transitions (In / Out) */}
      {clip.type !== 'audio' && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('transitions')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.transitions ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Video Transitions (เข้า / ออก)
            </span>
          </div>
          {open.transitions && (
            <div className="fx-section-body">
              <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr 64px', gap: 6, alignItems: 'center' }}>
                <span className="fx-label">Transition In</span>
                <select
                  value={transIn.type}
                  onChange={(e) =>
                    onUpdateTransitions(clip.id, {
                      transitionIn: { ...transIn, type: e.target.value as TransitionType },
                    })
                  }
                  style={{ height: 24, fontSize: 11, padding: '0 6px' }}
                >
                  {TRANSITION_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  className="fx-num"
                  min={0.1}
                  max={3}
                  step={0.1}
                  value={transIn.duration}
                  disabled={transIn.type === 'none'}
                  onChange={(e) =>
                    onUpdateTransitions(clip.id, {
                      transitionIn: { ...transIn, duration: Math.max(0.1, Number(e.target.value) || 0.5) },
                    })
                  }
                  title="ระยะเวลา Transition In (วินาที)"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr 64px', gap: 6, alignItems: 'center' }}>
                <span className="fx-label">Transition Out</span>
                <select
                  value={transOut.type}
                  onChange={(e) =>
                    onUpdateTransitions(clip.id, {
                      transitionOut: { ...transOut, type: e.target.value as TransitionType },
                    })
                  }
                  style={{ height: 24, fontSize: 11, padding: '0 6px' }}
                >
                  {TRANSITION_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  className="fx-num"
                  min={0.1}
                  max={3}
                  step={0.1}
                  value={transOut.duration}
                  disabled={transOut.type === 'none'}
                  onChange={(e) =>
                    onUpdateTransitions(clip.id, {
                      transitionOut: { ...transOut, duration: Math.max(0.1, Number(e.target.value) || 0.5) },
                    })
                  }
                  title="ระยะเวลา Transition Out (วินาที)"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Time / Speed */}
      {(clip.type === 'video' || clip.type === 'audio') && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('time')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.time ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Speed / Duration
            </span>
            <button
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              title="Reset Speed"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateEffects(clip.id, { speed: 1 });
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
          {open.time && (
            <div className="fx-section-body">
              {startRange &&
                (startRange.max - startRange.min < startRange.step ? (
                  <span className="fx-label">ใช้ทั้งไฟล์แล้ว ไม่มีช่วงอื่นให้เลื่อน</span>
                ) : (
                  <div
                    title="เลือกว่าจะใช้ช่วงไหนของไฟล์ ตำแหน่งและความยาวบนไทม์ไลน์ไม่ขยับ (ลากในช็อตบนไทม์ไลน์ก็ได้ กด Y)"
                    onPointerDown={(e) => (e.target as HTMLInputElement).type !== 'number' && onSlipStart(clip)}
                  >
                    <SliderRow
                      label="เริ่มในไฟล์ (วิ)"
                      value={clip.sourceStart}
                      min={startRange.min}
                      max={startRange.max}
                      step={startRange.step}
                      onChange={(v) => onSlipTo(clip, v)}
                    />
                  </div>
                ))}
              <SliderRow
                label="Speed (x)"
                value={ef.speed}
                min={0.25}
                max={4}
                step={0.05}
                onChange={(v) => onUpdateEffects(clip.id, { speed: v })}
              />
              {clip.type === 'video' && onFreezeFrame && (
                <button
                  className="btn"
                  style={{ marginTop: 6, width: '100%', justifyContent: 'center' }}
                  title="หยุดภาพค้างที่ตำแหน่งหัวอ่าน 2 วินาที แล้วดันคลิปด้านหลังออกไป (⇧F)"
                  onClick={onFreezeFrame}
                >
                  <Snowflake size={13} />
                  Freeze Frame ที่หัวอ่าน (⇧F)
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Crop & Blur */}
      {(clip.type === 'video' || clip.type === 'image') && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('crop')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.crop ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Crop &amp; Blur
            </span>
            <button
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              title="Reset Crop & Blur"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateEffects(clip.id, { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, blur: 0 });
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
          {open.crop && (
            <div className="fx-section-body">
              <SliderRow
                label="Crop ซ้าย (%)"
                value={ef.cropLeft ?? 0}
                min={0}
                max={95 - (ef.cropRight ?? 0)}
                onChange={(v) => onUpdateEffects(clip.id, { cropLeft: v })}
              />
              <SliderRow
                label="Crop ขวา (%)"
                value={ef.cropRight ?? 0}
                min={0}
                max={95 - (ef.cropLeft ?? 0)}
                onChange={(v) => onUpdateEffects(clip.id, { cropRight: v })}
              />
              <SliderRow
                label="Crop บน (%)"
                value={ef.cropTop ?? 0}
                min={0}
                max={95 - (ef.cropBottom ?? 0)}
                onChange={(v) => onUpdateEffects(clip.id, { cropTop: v })}
              />
              <SliderRow
                label="Crop ล่าง (%)"
                value={ef.cropBottom ?? 0}
                min={0}
                max={95 - (ef.cropTop ?? 0)}
                onChange={(v) => onUpdateEffects(clip.id, { cropBottom: v })}
              />
              <SliderRow
                label="Blur (px)"
                value={ef.blur ?? 0}
                min={0}
                max={100}
                onChange={(v) => onUpdateEffects(clip.id, { blur: v })}
              />
            </div>
          )}
        </div>
      )}

      {/* Lumetri Color */}
      {(clip.type === 'video' || clip.type === 'image') && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('color')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.color ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Lumetri Color
            </span>
            <button
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              title="Reset Color"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateEffects(clip.id, {
                  brightness: 100,
                  contrast: 100,
                  saturation: 100,
                  hue: 0,
                  temperature: 0,
                  tint: 0,
                  gainR: 100,
                  gainG: 100,
                  gainB: 100,
                  liftR: 0,
                  liftG: 0,
                  liftB: 0,
                });
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
          {open.color && (
            <div className="fx-section-body">
              <SliderRow
                label="Brightness (%)"
                value={ef.brightness}
                min={20}
                max={200}
                onChange={(v) => onUpdateEffects(clip.id, { brightness: v })}
              />
              <SliderRow
                label="Contrast (%)"
                value={ef.contrast}
                min={20}
                max={200}
                onChange={(v) => onUpdateEffects(clip.id, { contrast: v })}
              />
              <SliderRow
                label="Saturation (%)"
                value={ef.saturation}
                min={0}
                max={200}
                onChange={(v) => onUpdateEffects(clip.id, { saturation: v })}
              />
              <SliderRow
                label="Hue (°)"
                value={ef.hue}
                min={-180}
                max={180}
                onChange={(v) => onUpdateEffects(clip.id, { hue: v })}
              />
              <div style={{ fontSize: 10.5, color: '#888', margin: '8px 0 2px' }}>White Balance</div>
              <SliderRow
                label="Temperature (เย็น ↔ อุ่น)"
                value={ef.temperature ?? 0}
                min={-100}
                max={100}
                onChange={(v) => onUpdateEffects(clip.id, { temperature: v })}
              />
              <SliderRow
                label="Tint (เขียว ↔ ม่วงแดง)"
                value={ef.tint ?? 0}
                min={-100}
                max={100}
                onChange={(v) => onUpdateEffects(clip.id, { tint: v })}
              />
              <div style={{ fontSize: 10.5, color: '#888', margin: '8px 0 2px' }}>
                RGB Gain / Lift (ค่าจาก Color Match ปรับต่อได้)
              </div>
              {(['R', 'G', 'B'] as const).map((c) => (
                <SliderRow
                  key={`gain${c}`}
                  label={`Gain ${c} (%)`}
                  value={ef[`gain${c}`] ?? 100}
                  min={50}
                  max={160}
                  onChange={(v) => onUpdateEffects(clip.id, { [`gain${c}`]: v } as Partial<ClipEffects>)}
                />
              ))}
              {(['R', 'G', 'B'] as const).map((c) => (
                <SliderRow
                  key={`lift${c}`}
                  label={`Lift ${c}`}
                  value={ef[`lift${c}`] ?? 0}
                  min={-30}
                  max={30}
                  onChange={(v) => onUpdateEffects(clip.id, { [`lift${c}`]: v } as Partial<ClipEffects>)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Audio */}
      {(clip.type === 'video' || clip.type === 'audio') && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('audio')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.audio ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Audio Volume, Ducking & Fades
            </span>
            <button
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              title="Mute / Unmute Clip"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateEffects(clip.id, { muted: !ef.muted });
              }}
            >
              {ef.muted ? <VolumeX size={13} color="#e05252" /> : <Volume2 size={13} />}
            </button>
          </div>
          {open.audio && (
            <div className="fx-section-body">
              <div style={{ display: 'flex', gap: 6, marginBottom: 2 }}>
                <button
                  className="btn"
                  style={{ padding: '2px 7px', fontSize: 10.5 }}
                  onClick={applyAudioDucking}
                  title="สร้าง Keyframe หรี่เสียงลงชั่วคราว 2.5 วินาที ณ ตำแหน่งหัวอ่าน (เหมาะกับ BGM ตอนมีเสียงพูด)"
                >
                  <Sparkles size={11} />
                  Audio Ducking ที่หัวอ่าน
                </button>
              </div>
              {(() => {
                const target = clip.type === 'audio' ? clip : linkedAudioClip;
                if (!target) {
                  return (
                    <div style={{ fontSize: 10.5, color: '#777', margin: '2px 0 4px' }}>
                      ลดเสียงรบกวน: เลือกคลิปเสียงบนแทร็ก A
                    </div>
                  );
                }
                const cur = Math.round(target.effects.denoise ?? 0);
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, margin: '2px 0 4px' }}>
                    <span
                      style={{ color: '#bbb', minWidth: 92 }}
                      title="ลดเสียงแอร์ พัดลม ลม ซ่า (ฟังผลได้ในพรีวิว — ครั้งแรกรอประมวลผลสักครู่)"
                    >
                      ลดเสียงรบกวน{target !== clip ? ' (เสียงที่ลิงก์)' : ''}
                    </span>
                    {(['ปิด', 'เบา', 'กลาง', 'แรง'] as const).map((label, lvl) => (
                      <button
                        key={label}
                        className="btn"
                        style={{
                          padding: '2px 8px',
                          fontSize: 10.5,
                          background: cur === lvl ? 'var(--accent)' : undefined,
                          color: cur === lvl ? '#fff' : undefined,
                        }}
                        onClick={() => {
                          onCaptureHistory?.();
                          onUpdateEffects(target.id, { denoise: lvl });
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                );
              })()}
              <SliderRow
                label="Volume (%)"
                value={ef.volume}
                min={0}
                max={200}
                kfProp="volume"
                onChange={(v) => handlePropChange('volume', v)}
              />
              <SliderRow
                label="Fade In (s)"
                value={ef.fadeIn}
                min={0}
                max={5}
                step={0.1}
                onChange={(v) => onUpdateEffects(clip.id, { fadeIn: v })}
              />
              <SliderRow
                label="Fade Out (s)"
                value={ef.fadeOut}
                min={0}
                max={5}
                step={0.1}
                onChange={(v) => onUpdateEffects(clip.id, { fadeOut: v })}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
