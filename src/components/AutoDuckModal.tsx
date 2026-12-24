import React, { useMemo, useState } from 'react';
import { X, Music2, Eraser } from 'lucide-react';
import { Keyframe, MediaAsset, TimelineClip, Track } from '../types/editor';
import { Range, buildDuckKeyframes, computeSpeechRanges, detectSilencesRemote } from '../utils/silence';
import { addedByAi } from '../utils/transcript';
import { Slider } from './SilenceCutModal';

interface AutoDuckModalProps {
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  /** null = ล้าง keyframe ระดับเสียงของคลิปนั้น */
  onApply: (patches: Record<string, Keyframe[] | null>, summary: string) => void;
  onClose: () => void;
}

const SETTINGS_KEY = 'cutpro.autoDuck.v1';
type Settings = { noiseDb: number; duckPercent: number; attack: number; release: number; holdGap: number };
const DEFAULTS: Settings = { noiseDb: -38, duckPercent: 25, attack: 0.3, release: 0.8, holdGap: 1.0 };

function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return DEFAULTS;
  }
}

const trackLabel = (t: Track) => t.name || t.id.toUpperCase();

export const AutoDuckModal: React.FC<AutoDuckModalProps> = ({ tracks, clips, assets, onApply, onClose }) => {
  const [st, setSt] = useState<Settings>(loadSettings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
    setSt((p) => {
      const n = { ...p, [k]: v };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(n));
      return n;
    });

  const audioTracks = useMemo(() => tracks.filter((t) => t.type === 'audio').sort((a, b) => a.order - b.order), [tracks]);
  const playable = (c: TimelineClip) => c.type === 'audio' && c.enabled && !c.effects.muted && !!assets[c.assetId];
  const isSpeechCandidate = (c: TimelineClip) => playable(c) && !addedByAi(c, assets[c.assetId]);

  const [roles, setRoles] = useState<Record<string, 'speech' | 'music' | 'none'>>(() => {
    const r: Record<string, 'speech' | 'music' | 'none'> = {};
    const speechTrack = audioTracks.find((t) => clips.some((c) => c.trackId === t.id && isSpeechCandidate(c)));
    for (const t of audioTracks) {
      const has = clips.some((c) => c.trackId === t.id && playable(c));
      r[t.id] = t.id === speechTrack?.id ? 'speech' : has && !t.locked ? 'music' : 'none';
    }
    return r;
  });

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<{ sig: string; silences: Record<string, Range[]> } | null>(null);

  const speechClips = clips.filter((c) => roles[c.trackId] === 'speech' && isSpeechCandidate(c));
  const musicClips = clips.filter((c) => roles[c.trackId] === 'music' && playable(c) && !tracks.find((t) => t.id === c.trackId)?.locked);
  const signature = `${st.noiseDb}|${speechClips
    .map((c) => `${c.id}:${c.startTime}:${c.duration}:${c.sourceStart}:${c.effects.speed || 1}`)
    .sort()
    .join(',')}`;
  const stale = !!analysis && analysis.sig !== signature;

  const speech: Range[] = useMemo(() => {
    if (!analysis || stale) return [];
    const ds = speechClips.filter((c) => analysis.silences[c.id]).map((c) => ({ clip: c, silences: analysis.silences[c.id] }));
    return ds.length ? computeSpeechRanges(ds, st.holdGap) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, stale, st.holdGap, signature]);

  const timelineEnd = Math.max(0.1, ...clips.map((c) => c.startTime + c.duration));
  const speechSec = speech.reduce((s, [a, b]) => s + (b - a), 0);

  const handleAnalyze = async () => {
    if (speechClips.length === 0) {
      setMessage('เลือกแทร็กเสียงพูดอย่างน้อย 1 แทร็ก');
      return;
    }
    setRunning(true);
    setProgress(0);
    const sig = signature;
    try {
      const { silences, errors } = await detectSilencesRemote(
        speechClips.map((c) => ({
          key: c.id,
          name: c.name,
          assetId: c.assetId,
          path: assets[c.assetId].path,
          sourceStart: c.sourceStart,
          duration: c.duration * (c.effects.speed || 1),
        })),
        st.noiseDb,
        (p, m) => {
          setProgress(p);
          setMessage(m);
        }
      );
      setAnalysis({ sig, silences });
      setMessage(errors.length ? `ข้าม ${errors.length} คลิป — ${errors.slice(0, 2).join(' · ')}` : 'วิเคราะห์เสร็จ — ปรับระดับ/ความนุ่มได้ทันที แล้วกดใส่ Ducking');
    } catch (err) {
      setMessage(`ผิดพลาด: ${(err as Error).message}`);
    } finally {
      setRunning(false);
    }
  };

  const handleApply = () => {
    const patches: Record<string, Keyframe[] | null> = {};
    let n = 0;
    for (const c of musicClips) {
      const kfs = buildDuckKeyframes(c, speech, st);
      if (kfs) {
        patches[c.id] = kfs;
        n += 1;
      }
    }
    if (n === 0) {
      setMessage('คลิปเพลงที่เลือกไม่ทับกับช่วงเสียงพูดเลย');
      return;
    }
    onApply(patches, `ใส่ Auto Ducking ให้เพลง ${n} คลิป (${speech.length} ช่วงเสียงพูด) — ⌘Z เพื่อย้อนกลับ`);
    onClose();
  };

  const handleClear = () => {
    const patches: Record<string, Keyframe[] | null> = {};
    for (const c of musicClips) if (c.keyframes?.volume?.length) patches[c.id] = null;
    const n = Object.keys(patches).length;
    if (n === 0) {
      setMessage('คลิปเพลงบนแทร็กที่เลือกไม่มี keyframe ระดับเสียง');
      return;
    }
    onApply(patches, `ล้าง keyframe ระดับเสียงของเพลง ${n} คลิปแล้ว`);
    onClose();
  };

  const musicWithKf = musicClips.filter((c) => c.keyframes?.volume?.length).length;

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Music2 size={15} />
            ลดเสียงเพลงอัตโนมัติ (Auto Ducking)
          </span>
          <button className="btn-icon" onClick={onClose} disabled={running}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 11.5, color: '#aaa' }}>
            หาช่วงที่มีคนพูดจากแทร็ก <b style={{ color: '#9cc8ff' }}>เสียงพูด</b> แล้วหรี่เพลงบนแทร็ก <b style={{ color: '#ffb74d' }}>เพลง</b> ลงเฉพาะช่วงนั้น
            (ใส่เป็น keyframe ระดับเสียง ปรับเองต่อได้)
          </div>

          <div style={{ border: '1px solid #333', borderRadius: 4 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 70px 70px 70px', fontSize: 10.5, color: '#888', padding: '4px 8px', borderBottom: '1px solid #2a2a2a' }}>
              <span>แทร็กเสียง</span>
              <span style={{ textAlign: 'center' }}>เสียงพูด</span>
              <span style={{ textAlign: 'center' }}>เพลง</span>
              <span style={{ textAlign: 'center' }}>ไม่ใช้</span>
            </div>
            {audioTracks.map((t) => {
              const count = clips.filter((c) => c.trackId === t.id).length;
              return (
                <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '1fr 70px 70px 70px', alignItems: 'center', fontSize: 11.5, padding: '3px 8px', borderBottom: '1px solid #222' }}>
                  <span style={{ color: count ? '#ddd' : '#666' }}>
                    {trackLabel(t)} <span style={{ color: '#777' }}>· {count} คลิป{t.locked ? ' · ล็อกอยู่' : ''}</span>
                  </span>
                  {(['speech', 'music', 'none'] as const).map((role) => (
                    <input
                      key={role}
                      type="radio"
                      name={`role_${t.id}`}
                      style={{ justifySelf: 'center' }}
                      disabled={running || (role === 'music' && t.locked)}
                      checked={roles[t.id] === role}
                      onChange={() => setRoles((p) => ({ ...p, [t.id]: role }))}
                    />
                  ))}
                </div>
              );
            })}
          </div>

          <Slider label="ระดับเสียงที่ถือว่าเงียบ" value={st.noiseDb} min={-60} max={-20} step={1} unit=" dB" disabled={running} hint="ห้องเงียบใช้ -45 ถึง -40 · มีเสียงพื้นหลังดังใช้ -32 ถึง -28 (เปลี่ยนแล้วต้องวิเคราะห์ใหม่)" onChange={(v) => set('noiseDb', v)} />
          <Slider label="ระดับเพลงตอนมีคนพูด" value={st.duckPercent} min={0} max={80} step={5} unit="%" disabled={running} hint="% ของระดับเสียงปกติของคลิปเพลง (25% ≈ เบาลง 12 dB)" onChange={(v) => set('duckPercent', v)} />
          <Slider label="หรี่ล่วงหน้า" value={st.attack} min={0.05} max={1} step={0.05} unit=" วิ" disabled={running} hint="เพลงเริ่มเบาลงก่อนเสียงพูดเท่านี้" onChange={(v) => set('attack', v)} />
          <Slider label="ดังกลับช้า ๆ" value={st.release} min={0.1} max={2} step={0.1} unit=" วิ" disabled={running} hint="หลังเสียงพูดจบ เพลงค่อย ๆ ดังกลับภายในเวลานี้" onChange={(v) => set('release', v)} />
          <Slider label="เว้นช่วงพูดไม่เกิน" value={st.holdGap} min={0.2} max={3} step={0.1} unit=" วิ" disabled={running} hint="ช่วงหยุดพูดที่สั้นกว่านี้ เพลงจะไม่ดังขึ้นมา (กันเพลงกระพือ)" onChange={(v) => set('holdGap', v)} />

          {analysis && !stale && (
            <div>
              <div style={{ position: 'relative', height: 22, background: '#1f2430', border: '1px solid #333', borderRadius: 3, overflow: 'hidden' }} title="ฟ้า = ช่วงมีเสียงพูด (เพลงจะถูกหรี่)">
                {speech.map(([a, b], i) => (
                  <div
                    key={i}
                    style={{
                      position: 'absolute',
                      left: `${(a / timelineEnd) * 100}%`,
                      width: `max(2px, ${((b - a) / timelineEnd) * 100}%)`,
                      top: 0,
                      bottom: 0,
                      background: 'rgba(79, 140, 255, 0.8)',
                    }}
                  />
                ))}
              </div>
              <div style={{ fontSize: 12, color: '#ddd', marginTop: 6 }}>
                เสียงพูด <b>{speech.length}</b> ช่วง · รวม {speechSec.toFixed(1)} วิ · เพลงที่จะหรี่ <b>{musicClips.length}</b> คลิป
              </div>
            </div>
          )}

          {(running || message || stale) && (
            <div>
              {running && (
                <div style={{ height: 6, background: '#222', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ width: `${progress}%`, height: '100%', background: '#4f8cff', transition: 'width 0.3s' }} />
                </div>
              )}
              <div style={{ fontSize: 11.5, color: stale ? '#ffb74d' : '#ccc', marginTop: 5 }}>
                {stale ? 'ค่า dB หรือคลิปเสียงพูดเปลี่ยนไป — กดวิเคราะห์ใหม่' : message}
              </div>
            </div>
          )}

          {musicWithKf > 0 && (
            <div style={{ fontSize: 10.5, color: '#e0a040' }}>
              เพลง {musicWithKf} คลิปมี keyframe ระดับเสียงอยู่แล้ว — การใส่ Ducking จะเขียนทับของเดิม
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
            <button className="btn" onClick={handleClear} disabled={running || musicWithKf === 0} title="ลบ keyframe ระดับเสียงทั้งหมดของคลิปเพลงที่เลือก">
              <Eraser size={12} /> ล้าง Ducking
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn" onClick={onClose} disabled={running}>ปิด</button>
              <button className="btn" onClick={handleAnalyze} disabled={running || speechClips.length === 0}>
                {running ? `กำลังวิเคราะห์... ${progress}%` : analysis && !stale ? 'วิเคราะห์ใหม่' : 'วิเคราะห์เสียงพูด'}
              </button>
              <button className="btn btn-primary" onClick={handleApply} disabled={running || !analysis || stale || speech.length === 0 || musicClips.length === 0}>
                <Music2 size={13} />
                ใส่ Ducking ({musicClips.length} คลิป)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
