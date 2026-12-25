import React, { useEffect, useState } from 'react';
import type { MediaAsset, SequenceSettings, TimelineClip } from '../types/editor';
import { fileTime } from '../utils/slip';
import { PreviewScreen } from './ProgramMonitor';

interface SlipPreviewProps {
  clip: TimelineClip;
  sequence: SequenceSettings;
  assets: Record<string, MediaAsset>;
  proxyEnabled: boolean;
  /** จอพรีวิวแคบและสูง: วางสองภาพบนล่างแทนซ้ายขวา */
  stacked: boolean;
  /** ภาพทั้งสองขึ้นครบแล้ว */
  onReady: () => void;
}

const TRACK = { id: 'slip', name: 'V1', type: 'video' as const, order: 0, muted: false, solo: false, locked: false };

/** ระหว่างเลื่อนช่วงภาพ: ภาพแรกคู่กับภาพสุดท้ายของช็อต ครอบภาพและสีเหมือนในงาน แต่ไม่มีเฟดกับทรานซิชันมาบัง */
export const SlipPreview: React.FC<SlipPreviewProps> = ({ clip, sequence, assets, proxyEnabled, stacked, onReady }) => {
  // ภาพยังโหลดไม่ครบทั้งสอง: ให้เห็นจอ Program ข้างล่างไปก่อนแทนจอดำ
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    if (loaded === 2) onReady();
  }, [loaded]);
  const speed = clip.effects.speed || 1;
  const used = clip.duration * speed;
  const shot: TimelineClip = {
    ...clip,
    trackId: TRACK.id,
    startTime: 0,
    enabled: true,
    transitionIn: undefined,
    transitionOut: undefined,
    keyframes: { ...clip.keyframes, opacity: undefined },
    effects: { ...clip.effects, opacity: 100, muted: true },
  };
  const ends = [
    { name: 'ภาพแรก', at: 0 },
    { name: 'ภาพสุดท้าย', at: Math.max(0, clip.duration - 1 / sequence.fps) },
  ];
  const percent = (seconds: number) => `${(100 * seconds) / Math.max(0.01, clip.sourceDuration)}%`;
  return (
    <div className="slip-preview" style={loaded < 2 ? { opacity: 0 } : undefined} onLoadedDataCapture={() => setLoaded((n) => n + 1)}>
      <div className={`slip-ends ${stacked ? 'stacked' : ''}`}>
        {ends.map(({ name, at }) => (
          <figure key={name}>
            <PreviewScreen
              sequence={sequence}
              tracks={[TRACK]}
              clips={[shot]}
              assets={assets}
              playhead={at}
              timelineDuration={clip.duration}
              isPlaying={false}
              proxyEnabled={proxyEnabled}
            />
            <figcaption>
              {name} <span>{fileTime(clip.sourceStart + at * speed)}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="slip-file">
        <span>00:00</span>
        <div>
          <i style={{ left: percent(clip.sourceStart), width: percent(used) }} />
        </div>
        <span>{fileTime(clip.sourceDuration).slice(0, -3)}</span>
      </div>
    </div>
  );
};
