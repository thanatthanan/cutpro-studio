import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Scissors, AudioLines } from 'lucide-react';
import { MediaAsset, TimelineClip, Track } from '../types/editor';
import { Range, SilenceDriver, computeSilentRanges } from '../utils/silence';
import { JumpZoomOptions, loadJumpZoomOptions, saveJumpZoomOptions } from '../utils/jumpZoom';
import { addedByAi } from '../utils/transcript';

interface SilenceCutModalProps {
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  onSeek: (time: number) => void;
  onApply: (ranges: Range[], trackIds: string[], opts: { zoom: JumpZoomOptions | null }) => void;
  onClose: () => void;
}

const SETTINGS_KEY = 'cutpro.silenceCut.v1';
const fmt = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};
const trackLabel = (t: Track) => t.name || t.id.toUpperCase();

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as Partial<{ noiseDb: number; minSilence: number; padding: number; jumpZoom: boolean }>;
  } catch {
    return {};
  }
}

export const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  hint: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, unit, hint, disabled, onChange }) => (
  <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr 70px', alignItems: 'center', gap: 10, fontSize: 11.5 }}>
    <span style={{ color: '#ddd' }} title={hint}>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    <span style={{ color: '#9cc8ff', textAlign: 'right' }}>
      {value}
      {unit}
    </span>
  </div>
);

export const SilenceCutModal: React.FC<SilenceCutModalProps> = ({ tracks, clips, assets, onSeek, onApply, onClose }) => {
  const saved = useMemo(loadSettings, []);
  const [noiseDb, setNoiseDb] = useState(saved.noiseDb ?? -38);
  const [minSilence, setMinSilence] = useState(saved.minSilence ?? 0.6);
  const [padding, setPadding] = useState(saved.padding ?? 0.12);
  const [jumpZoomOn, setJumpZoomOn] = useState<boolean>(saved.jumpZoom ?? false);
  const [zoomPercent, setZoomPercent] = useState<number>(() => loadJumpZoomOptions().zoomPercent);

  const sortedTracks = useMemo(
    () =>
      [...tracks].sort((a, b) =>
        a.type === b.type ? (a.type === 'video' ? b.order - a.order : a.order - b.order) : a.type === 'video' ? -1 : 1
      ),
    [tracks]
  );

  // คลิปที่ใช้ฟังเสียงได้: คลิปเสียง หรือวิดีโอที่ไม่ได้ปิดเสียง (และไม่ใช่เพลง/SFX ที่ AI ใส่)
  const isListenable = (c: TimelineClip) => {
    const a = assets[c.assetId];
    if (!a || !c.enabled || c.effects.muted || addedByAi(c, a)) return false;
    return c.type === 'audio' || (c.type === 'video' && a.hasAudio);
  };
  const listenableTracks = sortedTracks.filter((t) => clips.some((c) => c.trackId === t.id && isListenable(c)));

  const [listenIds, setListenIds] = useState<Set<string>>(() => {
    const firstAudio = listenableTracks.find((t) => t.type === 'audio') || listenableTracks[0];
    return new Set(firstAudio ? [firstAudio.id] : []);
  });
  const [cutIds, setCutIds] = useState<Set<string>>(() => new Set(tracks.filter((t) => !t.locked).map((t) => t.id)));

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<{ sig: string; silences: Record<string, Range[]> } | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    },
    []
  );
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ noiseDb, minSilence, padding, jumpZoom: jumpZoomOn }));
  }, [noiseDb, minSilence, padding]);

  const drivers = clips.filter((c) => listenIds.has(c.trackId) && isListenable(c));
  const signature = `${noiseDb}|${drivers
    .map((c) => `${c.id}:${c.startTime}:${c.duration}:${c.sourceStart}:${c.effects.speed || 1}`)
    .sort()
    .join(',')}`;
  const stale = !!analysis && analysis.sig !== signature;

  const ranges: Range[] = useMemo(() => {
    if (!analysis || stale) return [];
    const ds: SilenceDriver[] = drivers
      .filter((c) => analysis.silences[c.id])
      .map((c) => ({ clip: c, silences: analysis.silences[c.id] }));
    if (ds.length === 0) return [];
    return computeSilentRanges(ds, { minSilence, padding });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, stale, minSilence, padding, signature]);

  const timelineEnd = Math.max(0.1, ...clips.map((c) => c.startTime + c.duration));
  const removed = ranges.reduce((s, [a, b]) => s + (b - a), 0);
  const lockedCount = tracks.filter((t) => t.locked).length;

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) =>
    setter((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const handleAnalyze = async () => {
    if (drivers.length === 0) {
      setMessage('เลือกแทร็กเสียงที่มีเสียงพูดอย่างน้อย 1 แทร็ก');
      return;
    }
    setRunning(true);
    setProgress(0);
    setMessage('เริ่มวิเคราะห์เสียง...');
    const sig = signature;
    try {
      const items = drivers.map((c) => ({
        key: c.id,
        name: c.name,
        assetId: c.assetId,
        path: assets[c.assetId].path,
        sourceStart: c.sourceStart,
        duration: c.duration * (c.effects.speed || 1),
      }));
      const res = await fetch('/api/silence-detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, noiseDb }),
      });
      const { jobId, error } = await res.json();
      if (!jobId) throw new Error(error || 'เริ่มงานไม่สำเร็จ');
      pollRef.current = window.setInterval(async () => {
        try {
          const job = await (await fetch(`/api/silence-detect/${jobId}`)).json();
          setProgress(job.progress || 0);
          setMessage(job.message || null);
          if (job.status !== 'done' && job.status !== 'error') return;
          if (pollRef.current) window.clearInterval(pollRef.current);
          pollRef.current = null;
          setRunning(false);
          if (job.status === 'error') {
            setMessage(`ผิดพลาด: ${job.error}`);
            return;
          }
          const results: Record<string, { silences?: Range[]; error?: string }> = job.result.results;
          const silences: Record<string, Range[]> = {};
          const errors: string[] = [];
          for (const [id, r] of Object.entries(results)) {
            if (r.silences) silences[id] = r.silences;
            else errors.push(`${clips.find((c) => c.id === id)?.name || id}: ${r.error}`);
          }
          setAnalysis({ sig, silences });
          setMessage(
            errors.length
              ? `วิเคราะห์เสร็จ แต่ข้าม ${errors.length} คลิป — ${errors.slice(0, 2).join(' · ')}`
              : 'วิเคราะห์เสร็จ — ปรับความยาวขั้นต่ำ / ระยะเผื่อได้ทันที ไม่ต้องวิเคราะห์ใหม่'
          );
        } catch {}
      }, 600);
    } catch (err) {
      setRunning(false);
      setMessage(`ผิดพลาด: ${(err as Error).message}`);
    }
  };

  const handleApply = () => {
    if (ranges.length === 0) return;
    let zoomOpts: JumpZoomOptions | null = null;
    if (jumpZoomOn) {
      zoomOpts = { ...loadJumpZoomOptions(), zoomPercent };
      saveJumpZoomOptions(zoomOpts);
    }
    onApply(ranges, [...cutIds], { zoom: zoomOpts });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <AudioLines size={15} />
            ตัดช่วงเงียบอัตโนมัติ
          </span>
          <button className="btn-icon" onClick={onClose} disabled={running}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 11.5, color: '#aaa' }}>
            ฟังเสียงพูดจากแทร็กที่ติ๊ก <b style={{ color: '#9cc8ff' }}>ฟัง</b> แล้วตัดช่วงที่เงียบออกแบบ Ripple ทุกแทร็กที่ติ๊ก{' '}
            <b style={{ color: '#ffb74d' }}>ตัด</b> (ภาพกับเสียงยังตรงกัน) · ไม่ควรติ๊กฟังแทร็กเพลงประกอบ
          </div>

          <div style={{ border: '1px solid #333', borderRadius: 4 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 60px 60px', fontSize: 10.5, color: '#888', padding: '4px 8px', borderBottom: '1px solid #2a2a2a' }}>
              <span>แทร็ก</span>
              <span style={{ textAlign: 'center' }}>ฟัง</span>
              <span style={{ textAlign: 'center' }}>ตัด</span>
            </div>
            {sortedTracks.map((t) => {
              const canListen = listenableTracks.some((x) => x.id === t.id);
              const count = clips.filter((c) => c.trackId === t.id).length;
              return (
                <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '1fr 60px 60px', alignItems: 'center', fontSize: 11.5, padding: '3px 8px', borderBottom: '1px solid #222' }}>
                  <span style={{ color: count ? '#ddd' : '#666' }}>
                    {trackLabel(t)} <span style={{ color: '#777' }}>· {count} คลิป{t.locked ? ' · ล็อกอยู่' : ''}</span>
                  </span>
                  <input type="checkbox" style={{ justifySelf: 'center' }} disabled={!canListen || running} checked={listenIds.has(t.id)} onChange={() => toggleSet(setListenIds, t.id)} />
                  <input type="checkbox" style={{ justifySelf: 'center' }} disabled={t.locked || running} checked={!t.locked && cutIds.has(t.id)} onChange={() => toggleSet(setCutIds, t.id)} />
                </div>
              );
            })}
          </div>

          <Slider label="ระดับเสียงที่ถือว่าเงียบ" value={noiseDb} min={-60} max={-20} step={1} unit=" dB" disabled={running} hint="ห้องเงียบใช้ -45 ถึง -40 · มีเสียงพื้นหลังดังใช้ -32 ถึง -28 (เปลี่ยนแล้วต้องวิเคราะห์ใหม่)" onChange={setNoiseDb} />
          <Slider label="เงียบอย่างน้อย" value={minSilence} min={0.2} max={3} step={0.1} unit=" วิ" disabled={running} hint="ช่วงเงียบที่สั้นกว่านี้จะไม่ถูกตัด" onChange={setMinSilence} />
          <Slider label="เผื่อขอบก่อน/หลังคำพูด" value={padding} min={0} max={0.5} step={0.02} unit=" วิ" disabled={running} hint="กันไม่ให้ตัดชิดคำจนเสียงขาด" onChange={setPadding} />

          {analysis && !stale && (
            <div>
              <div
                style={{ position: 'relative', height: 22, background: '#1d2a1f', border: '1px solid #333', borderRadius: 3, overflow: 'hidden' }}
                title="แดง = ช่วงที่จะถูกตัด · คลิกเพื่อเลื่อนหัวอ่านไปดู"
              >
                {ranges.map(([a, b], i) => (
                  <div
                    key={i}
                    onClick={() => onSeek(Math.max(0, a - 0.5))}
                    style={{
                      position: 'absolute',
                      left: `${(a / timelineEnd) * 100}%`,
                      width: `max(2px, ${((b - a) / timelineEnd) * 100}%)`,
                      top: 0,
                      bottom: 0,
                      background: 'rgba(229, 83, 83, 0.85)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>
              <div style={{ fontSize: 12, color: '#ddd', marginTop: 6 }}>
                {ranges.length === 0 ? (
                  'ไม่พบช่วงเงียบตามค่าที่ตั้ง — ลองลดค่า "เงียบอย่างน้อย" หรือเพิ่มระดับ dB'
                ) : (
                  <>
                    พบ <b>{ranges.length}</b> ช่วง · ตัดออก <b style={{ color: '#ff8a80' }}>{removed.toFixed(1)} วิ</b> · ความยาว{' '}
                    {fmt(timelineEnd)} → <b style={{ color: '#81c784' }}>{fmt(Math.max(0, timelineEnd - removed))}</b>
                  </>
                )}
              </div>
              {ranges.length > 0 && (
                <div style={{ maxHeight: 110, overflowY: 'auto', marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {ranges.map(([a, b], i) => (
                    <button key={i} className="btn" style={{ fontSize: 10.5, padding: '2px 6px' }} onClick={() => onSeek(Math.max(0, a - 0.5))}>
                      {fmt(a)} ({(b - a).toFixed(1)}s)
                    </button>
                  ))}
                </div>
              )}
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
                {stale ? 'ค่า dB หรือคลิปเปลี่ยนไป — กดวิเคราะห์ใหม่' : message}
              </div>
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#ddd' }}>
            <input type="checkbox" checked={jumpZoomOn} disabled={running} onChange={(e) => setJumpZoomOn(e.target.checked)} />
            ซูมสลับที่รอยตัด
            <select
              className="monitor-zoom-select"
              value={zoomPercent}
              disabled={running || !jumpZoomOn}
              onChange={(e) => setZoomPercent(Number(e.target.value))}
            >
              {[5, 8, 10, 15, 20].map((v) => (
                <option key={v} value={v}>
                  +{v}%
                </option>
              ))}
            </select>
            <span style={{ fontSize: 10.5, color: '#888' }}>ชิ้นถัดจากรอยตัดจะซูมเข้า สลับกับขนาดเดิม ไม่ให้ภาพกระตุกตรงรอยต่อ</span>
          </label>

          <div style={{ fontSize: 10.5, color: '#777' }}>
            เคล็ดลับ: ถ้าไม่อยากให้เพลงประกอบขาดเป็นช่วง ๆ ให้เอาติ๊ก <b>ตัด</b> ของแทร็กเพลงออก
            {lockedCount > 0 ? ` · แทร็กที่ล็อก (${lockedCount}) จะไม่ถูกตัด` : ''}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" onClick={onClose} disabled={running}>ปิด</button>
            <button className="btn" onClick={handleAnalyze} disabled={running || drivers.length === 0}>
              <AudioLines size={13} />
              {running ? `กำลังวิเคราะห์... ${progress}%` : analysis && !stale ? 'วิเคราะห์ใหม่' : 'วิเคราะห์เสียง'}
            </button>
            <button className="btn btn-primary" onClick={handleApply} disabled={running || ranges.length === 0 || cutIds.size === 0}>
              <Scissors size={13} />
              ตัด {ranges.length} ช่วง
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
