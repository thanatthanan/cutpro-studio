import React, { useEffect, useRef, useState } from 'react';
import { X, Palette, RotateCcw } from 'lucide-react';
import { ClipEffects, MediaAsset, TimelineClip } from '../types/editor';
import { COLOR_FIELDS } from '../utils/colorMatrix';
import { addedByAi } from '../utils/transcript';

interface ColorMatchModalProps {
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  selectedClipIds: string[];
  onApply: (patches: Record<string, Partial<ClipEffects>>) => void;
  onClose: () => void;
  initialRefId?: string;
  initialTargetIds?: string[];
  onReferenceUsed?: (clipId: string) => void;
}

interface Result {
  effects?: Partial<ClipEffects>;
  summary?: string;
  error?: string;
}

const fmtTime = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export const ColorMatchModal: React.FC<ColorMatchModalProps> = ({
  clips,
  assets,
  selectedClipIds,
  onApply,
  onClose,
  initialRefId,
  initialTargetIds,
  onReferenceUsed,
}) => {
  const videoClips = clips
    .filter((c) => (c.type === 'video' || c.type === 'image') && assets[c.assetId] && !addedByAi(c, assets[c.assetId]))
    .sort((a, b) => a.trackId.localeCompare(b.trackId) || a.startTime - b.startTime);

  const initialRef =
    (initialRefId && videoClips.some((c) => c.id === initialRefId) ? initialRefId : '') ||
    (initialTargetIds ? '' : videoClips.find((c) => selectedClipIds.includes(c.id))?.id) ||
    videoClips.find((c) => !initialTargetIds?.includes(c.id))?.id ||
    '';
  const [refId, setRefId] = useState(initialRef);
  const [targets, setTargets] = useState<Set<string>>(
    () => new Set((initialTargetIds || []).filter((id) => id !== initialRef && videoClips.some((c) => c.id === id)))
  );
  const [strength, setStrength] = useState(80);
  const [copyBasic, setCopyBasic] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const pollRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
  }, []);

  const refClip = videoClips.find((c) => c.id === refId);
  const refAsset = refClip ? assets[refClip.assetId] : undefined;
  const camKey = (a?: MediaAsset) => (a ? `${a.width}x${a.height}:${a.codec}` : '');

  const toggle = (id: string) =>
    setTargets((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const selectOtherCamera = () => {
    const k = camKey(refAsset);
    setTargets(new Set(videoClips.filter((c) => c.id !== refId && camKey(assets[c.assetId]) !== k).map((c) => c.id)));
  };
  const selectAll = () => setTargets(new Set(videoClips.filter((c) => c.id !== refId).map((c) => c.id)));

  const toPayload = (c: TimelineClip) => {
    const a = assets[c.assetId] as MediaAsset & { isHdr?: boolean };
    return {
      clipId: c.id,
      path: a.path,
      sourceStart: c.sourceStart,
      duration: c.duration,
      speed: c.effects.speed || 1,
      isHdr: !!a.isHdr,
      effects: c.effects,
    };
  };

  const handleRun = async () => {
    if (!refClip) return;
    const tgtClips = videoClips.filter((c) => targets.has(c.id) && c.id !== refId);
    if (tgtClips.length === 0) {
      setMessage('เลือกคลิปที่จะปรับอย่างน้อย 1 คลิป');
      return;
    }
    onReferenceUsed?.(refClip.id);
    setRunning(true);
    setResults({});
    setProgress(0);
    setMessage('เริ่มวัดโทนสี...');
    try {
      const res = await fetch('/api/color-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: toPayload(refClip), targets: tgtClips.map(toPayload), strength: strength / 100 }),
      });
      const { jobId, error } = await res.json();
      if (!jobId) throw new Error(error || 'เริ่มงานไม่สำเร็จ');
      pollRef.current = window.setInterval(async () => {
        try {
          const job = await (await fetch(`/api/color-match/${jobId}`)).json();
          setProgress(job.progress || 0);
          setMessage(job.message || null);
          if (job.status === 'done' || job.status === 'error') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = null;
            setRunning(false);
            if (job.status === 'error') {
              setMessage(`ผิดพลาด: ${job.error}`);
              return;
            }
            const r: Record<string, Result> = job.result.results;
            const patches: Record<string, Partial<ClipEffects>> = {};
            for (const [id, v] of Object.entries(r)) {
              if (!v.effects) continue;
              patches[id] = copyBasic
                ? {
                    ...v.effects,
                    brightness: refClip.effects.brightness,
                    contrast: refClip.effects.contrast,
                    saturation: refClip.effects.saturation,
                    hue: refClip.effects.hue,
                  }
                : v.effects;
            }
            onApply(patches);
            setResults(r);
            const ok = Object.values(r).filter((v) => v.effects).length;
            setMessage(`จับคู่สีแล้ว ${ok} คลิป — กด ⌘Z ถ้าต้องการย้อนกลับ · ปรับละเอียดต่อได้ใน Effect Controls → Lumetri Color`);
          }
        } catch {}
      }, 800);
    } catch (err) {
      setRunning(false);
      setMessage(`ผิดพลาด: ${(err as Error).message}`);
    }
  };

  const handleReset = () => {
    const ids = [...targets];
    if (ids.length === 0) return;
    const patch: Partial<ClipEffects> = {};
    for (const f of COLOR_FIELDS) (patch as Record<string, number>)[f] = f.startsWith('gain') ? 100 : 0;
    onApply(Object.fromEntries(ids.map((id) => [id, patch])));
    setResults({});
    setMessage(`รีเซ็ตสีที่จับคู่ของ ${ids.length} คลิปแล้ว`);
  };

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" style={{ width: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Palette size={15} />
            จับคู่สี (Color Match) — ให้โทนสีใกล้คลิปต้นแบบ
          </span>
          <button className="btn-icon" onClick={onClose} disabled={running}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 11.5, color: '#aaa' }}>
            เลือก <b style={{ color: '#ffdd00' }}>ต้นแบบ</b> 1 คลิป (สีที่ชอบ) แล้วติ๊กคลิปที่จะปรับให้โทนใกล้กัน — เหมาะกับฟุตเทจคนละกล้อง
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn" onClick={selectOtherCamera} disabled={!refAsset}>
              เลือกคลิปจากกล้องอื่น (ความละเอียด/codec ต่างจากต้นแบบ)
            </button>
            <button className="btn" onClick={selectAll}>เลือกทั้งหมด</button>
            <button className="btn" onClick={() => setTargets(new Set())}>ล้าง</button>
          </div>

          <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid #333', borderRadius: 4 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '58px 40px 1fr 90px 120px', fontSize: 10.5, color: '#888', padding: '4px 8px', borderBottom: '1px solid #2a2a2a' }}>
              <span>ต้นแบบ</span>
              <span>ปรับ</span>
              <span>คลิป</span>
              <span>เวลา</span>
              <span>ไฟล์</span>
            </div>
            {videoClips.length === 0 && <div style={{ padding: 10, fontSize: 11.5, color: '#888' }}>ยังไม่มีคลิปวิดีโอในไทม์ไลน์</div>}
            {videoClips.map((c) => {
              const a = assets[c.assetId];
              const r = results[c.id];
              const isRef = c.id === refId;
              return (
                <div
                  key={c.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '58px 40px 1fr 90px 120px',
                    alignItems: 'center',
                    fontSize: 11.5,
                    padding: '4px 8px',
                    background: isRef ? 'rgba(255, 221, 0, 0.08)' : 'transparent',
                    borderBottom: '1px solid #222',
                  }}
                >
                  <input type="radio" name="refclip" checked={isRef} onChange={() => { setRefId(c.id); setTargets((p) => { const n = new Set(p); n.delete(c.id); return n; }); }} />
                  <input type="checkbox" checked={targets.has(c.id)} disabled={isRef} onChange={() => toggle(c.id)} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <span style={{ color: '#888' }}>{c.trackId.toUpperCase()} · </span>
                    {c.name}
                    {r && (
                      <span style={{ color: r.error ? '#ff8a80' : '#81c784', marginLeft: 6 }}>
                        {r.error ? `✗ ${r.error}` : `✓ ${r.summary}`}
                      </span>
                    )}
                  </span>
                  <span style={{ color: '#888' }}>{fmtTime(c.startTime)}–{fmtTime(c.startTime + c.duration)}</span>
                  <span style={{ color: '#888' }}>{a.width}×{a.height}</span>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5 }}>
            <span style={{ color: '#ddd', whiteSpace: 'nowrap' }}>ความแรง {strength}%</span>
            <input type="range" min={20} max={100} value={strength} onChange={(e) => setStrength(Number(e.target.value))} style={{ flex: 1 }} />
          </div>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#ddd' }}>
            <input type="checkbox" checked={copyBasic} onChange={(e) => setCopyBasic(e.target.checked)} />
            คัดลอก Brightness / Contrast / Saturation / Hue จากต้นแบบด้วย (ให้โทนรวมตรงกันที่สุด)
          </label>
          <div style={{ fontSize: 10.5, color: '#777' }}>
            เคล็ดลับ: เลือกต้นแบบที่ถ่ายสถานที่/แสงคล้ายกับคลิปที่จะปรับ ถ้าฉากต่างกันมาก (เช่น สนามหญ้า vs ห้องผนังขาว) ให้ลดความแรงลง
          </div>

          {(running || message) && (
            <div>
              <div style={{ height: 6, background: '#222', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${progress}%`, height: '100%', background: '#ffb74d', transition: 'width 0.3s' }} />
              </div>
              <div style={{ fontSize: 11.5, color: '#ccc', marginTop: 5 }}>{message}</div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
            <button className="btn" onClick={handleReset} disabled={running || targets.size === 0} title="ล้างค่า Temperature/Tint/Gain/Lift ของคลิปที่ติ๊ก">
              <RotateCcw size={12} /> รีเซ็ตสีคลิปที่ติ๊ก
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn" onClick={onClose} disabled={running}>ปิด</button>
              <button className="btn btn-primary" onClick={handleRun} disabled={running || !refClip || targets.size === 0}>
                <Palette size={13} />
                {running ? `กำลังวัดสี... ${progress}%` : `จับคู่สี (${targets.size} คลิป)`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
