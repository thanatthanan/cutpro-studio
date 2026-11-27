import React, { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Eye, EyeOff, Volume2, VolumeX } from 'lucide-react';
import {
  ClipEffects,
  DEFAULT_EFFECTS,
  DEFAULT_TEXT_STYLE,
  TextStyle,
  TimelineClip,
} from '../types/editor';

interface EffectControlsProps {
  clip: TimelineClip | null;
  onUpdateEffects: (clipId: string, patch: Partial<ClipEffects>) => void;
  onUpdateText: (clipId: string, patch: Partial<TextStyle>) => void;
  onToggleEnabled: (clipId: string) => void;
}

export const EffectControls: React.FC<EffectControlsProps> = ({
  clip,
  onUpdateEffects,
  onUpdateText,
  onToggleEnabled,
}) => {
  const [open, setOpen] = useState({
    motion: true,
    time: true,
    color: true,
    text: true,
    audio: true,
  });

  if (!clip) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          padding: 20,
          textAlign: 'center',
          fontSize: 12,
        }}
      >
        คลิกเลือกคลิปบน Timeline เพื่อปรับค่า Motion, Speed, Color, Text และ Audio
      </div>
    );
  }

  const ef = clip.effects;
  const txt = clip.textStyle || DEFAULT_TEXT_STYLE;

  const SliderRow = ({
    label,
    value,
    min,
    max,
    step = 1,
    onChange,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onChange: (v: number) => void;
  }) => (
    <div className="fx-row">
      <span className="fx-label">{label}</span>
      <input
        type="range"
        className="fx-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <input
        type="number"
        className="fx-num"
        min={min}
        max={max}
        step={step}
        value={Number(value.toFixed(2))}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );

  const toggle = (key: keyof typeof open) => setOpen((p) => ({ ...p, [key]: !p[key] }));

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
          gap: 8,
        }}
      >
        <div style={{ overflow: 'hidden' }}>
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
            ความยาว {clip.duration.toFixed(2)}s · เริ่มที่ {clip.startTime.toFixed(2)}s
          </div>
        </div>
        <button
          className="btn"
          style={{ padding: '3px 8px', fontSize: 11 }}
          onClick={() => onToggleEnabled(clip.id)}
          title="เปิด/ปิดการแสดงผลคลิปนี้"
        >
          {clip.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
          {clip.enabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>

      {/* Text / Essential Graphics (only for text clips) */}
      {clip.type === 'text' && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('text')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.text ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Text (Essential Graphics)
            </span>
          </div>
          {open.text && (
            <div className="fx-section-body">
              <textarea
                rows={3}
                value={txt.content}
                onChange={(e) => onUpdateText(clip.id, { content: e.target.value })}
                placeholder="พิมพ์ข้อความภาษาไทยหรืออังกฤษ..."
                style={{ width: '100%', padding: 6, fontSize: 12, resize: 'vertical' }}
              />
              <SliderRow
                label="Font Size"
                value={txt.fontSize}
                min={16}
                max={200}
                onChange={(v) => onUpdateText(clip.id, { fontSize: v })}
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                  สีข้อความ
                  <input
                    type="color"
                    value={txt.color}
                    onChange={(e) => onUpdateText(clip.id, { color: e.target.value })}
                    style={{ width: 28, height: 22, padding: 0, border: 'none' }}
                  />
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                  <input
                    type="checkbox"
                    checked={txt.bgEnabled}
                    onChange={(e) => onUpdateText(clip.id, { bgEnabled: e.target.checked })}
                  />
                  พื้นหลัง
                  <input
                    type="color"
                    value={txt.bgColor}
                    onChange={(e) => onUpdateText(clip.id, { bgColor: e.target.value })}
                    style={{ width: 28, height: 22, padding: 0, border: 'none' }}
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Motion (for video, image, text) */}
      {clip.type !== 'audio' && (
        <div className="fx-section">
          <div className="fx-section-header" onClick={() => toggle('motion')}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {open.motion ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Motion & Opacity
            </span>
            <button
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              title="Reset Motion"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateEffects(clip.id, {
                  posX: DEFAULT_EFFECTS.posX,
                  posY: DEFAULT_EFFECTS.posY,
                  scale: DEFAULT_EFFECTS.scale,
                  rotation: DEFAULT_EFFECTS.rotation,
                  opacity: DEFAULT_EFFECTS.opacity,
                });
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
          {open.motion && (
            <div className="fx-section-body">
              <SliderRow
                label="Position X"
                value={ef.posX}
                min={-1200}
                max={1200}
                onChange={(v) => onUpdateEffects(clip.id, { posX: v })}
              />
              <SliderRow
                label="Position Y"
                value={ef.posY}
                min={-1000}
                max={1000}
                onChange={(v) => onUpdateEffects(clip.id, { posY: v })}
              />
              <SliderRow
                label="Scale (%)"
                value={ef.scale}
                min={10}
                max={360}
                onChange={(v) => onUpdateEffects(clip.id, { scale: v })}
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
                onChange={(v) => onUpdateEffects(clip.id, { opacity: v })}
              />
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
              <SliderRow
                label="Speed (x)"
                value={ef.speed}
                min={0.25}
                max={4}
                step={0.05}
                onChange={(v) => onUpdateEffects(clip.id, { speed: v })}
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
              Audio Volume & Fades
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
              <SliderRow
                label="Volume (%)"
                value={ef.volume}
                min={0}
                max={200}
                onChange={(v) => onUpdateEffects(clip.id, { volume: v })}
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
