import { useMemo } from 'react';
import type { MediaAsset, TimelineClip, Track } from '../types/editor';
import type { SpokenText } from './shots';
import { joinWords, markFillers, spokenItems, spokenLines, voiceClips } from './transcript';
import { useTranscripts } from './useTranscripts';

/** คำที่พูดบนไทม์ไลน์ทีละประโยค สำหรับแผงที่ต้องรู้ว่าตรงไหนพูดเรื่องอะไร */
export function useSpoken(clips: TimelineClip[], tracks: Track[], assets: Record<string, MediaAsset>) {
  const voice = useMemo(() => voiceClips(clips, tracks, assets), [clips, tracks, assets]);
  const files = useMemo(
    () => [...new Set(voice.map((c) => c.assetId))].map((id) => ({ id, path: assets[id].path, urgent: true })),
    [voice, assets]
  );
  const { transcripts, status } = useTranscripts(files);
  const lines = useMemo(
    () =>
      spokenLines(markFillers(spokenItems(voice, transcripts)), transcripts).flatMap((line): SpokenText[] => {
        const words = line.items.filter((w) => w.kind === 'word' && w.flag !== 'filler');
        if (!words.length) return [];
        const text = joinWords(words.map((w) => w.text));
        return [{ id: line.id, words, text, start: words[0].start, end: words[words.length - 1].end, retake: line.retakeAt !== undefined }];
      }),
    [voice, transcripts]
  );
  /** ไฟล์ที่ยังถอดเสียงไม่เสร็จ */
  const pending = new Set(files.filter((f) => ['running', 'waiting'].includes(status[f.id]?.state ?? 'waiting')).map((f) => f.id));
  return { voice, lines, pending };
}
