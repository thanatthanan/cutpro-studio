import { useCallback, useEffect, useRef, useState } from 'react';
import { splitLines, type Transcript, type Transcripts } from './transcript';

export interface TranscriptFile {
  id: string; // asset id
  path: string;
  /** ต้องใช้ตอนนี้ (มีเสียงบนไทม์ไลน์) — ที่เหลือถอดรอไว้เบื้องหลัง */
  urgent: boolean;
}

interface FileStatus {
  state: 'ready' | 'running' | 'waiting' | 'none' | 'error' | 'missing';
  key?: string;
  rev?: string;
  error?: string;
}

// เก็บข้ามการสลับแท็บ จะได้ไม่ต้องโหลดใหม่ทุกครั้งที่เปิด
const loaded = new Map<string, Transcript>();

function parse(raw: { key: string; rev: string; words: [string, number, number][]; level: string }): Transcript {
  const words = raw.words.map(([t, a, b]) => ({ t, a, b }));
  const levels = Uint8Array.from(atob(raw.level), (c) => c.charCodeAt(0));
  const transcript = { key: raw.key, rev: raw.rev, words, lines: splitLines(words), levels };
  loaded.set(raw.key, transcript);
  return transcript;
}

export async function request(url: string, body?: unknown, method = 'POST') {
  const res = await fetch(url, body === undefined ? undefined : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'เซิร์ฟเวอร์ตอบกลับผิดพลาด');
  return data;
}

/** บทพูดของไฟล์เดียว รอจนถอดเสร็จ */
export async function fetchTranscript(path: string): Promise<Transcript> {
  for (let retry = true; ; retry = false) {
    const { items }: { items: Record<string, FileStatus> } = await request('/api/transcripts/status', { files: [{ id: 'file', path, urgent: true }], retry });
    const { state, key, error } = items.file;
    if (state === 'ready') return parse(await request(`/api/transcripts/${key}`));
    if (state === 'error' || state === 'missing') throw new Error(error ?? 'ไม่พบไฟล์นี้แล้ว อาจถูกย้ายหรือ NAS หลุด');
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** บทพูดของไฟล์บนไทม์ไลน์ — ไฟล์ที่ยังไม่เคยถอดเสียงจะเข้าคิวให้เอง แล้วคอยถามจนเสร็จ */
export function useTranscripts(files: TranscriptFile[]) {
  const [transcripts, setTranscripts] = useState<Transcripts>({});
  const [status, setStatus] = useState<Record<string, FileStatus>>({});
  const [round, setRound] = useState(0);
  const retry = useRef(false);
  const wanted = JSON.stringify(files);

  useEffect(() => {
    const list: TranscriptFile[] = JSON.parse(wanted);
    let stopped = false;
    let timer = 0;
    const check = async () => {
      let wait = 0;
      try {
        const { items }: { items: Record<string, FileStatus> } = await request('/api/transcripts/status', { files: list, retry: retry.current });
        retry.current = false;
        const ready: Transcripts = {};
        for (const { id } of list) {
          const { state, key, rev } = items[id];
          if (state !== 'ready') continue;
          const known = loaded.get(key!);
          ready[id] = known?.rev === rev ? known : parse(await request(`/api/transcripts/${key}`));
          if (stopped) return;
        }
        if (stopped) return;
        setTranscripts((prev) => (list.every(({ id }) => prev[id] === ready[id]) && Object.keys(prev).length === Object.keys(ready).length ? prev : ready));
        setStatus(items);
        const pending = list.filter(({ id }) => ['running', 'waiting'].includes(items[id].state));
        if (pending.length) wait = pending.some((f) => f.urgent) ? 700 : 3000;
      } catch {
        wait = 3000; // เซิร์ฟเวอร์กำลังเริ่มใหม่
      }
      if (wait && !stopped) timer = window.setTimeout(check, wait);
    };
    if (list.length) void check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [wanted, round]);

  const retryFailed = useCallback(() => {
    retry.current = true;
    setRound((n) => n + 1);
  }, []);

  /** แก้คำในช่วงเวลาของไฟล์ · everywhere = จำไว้แก้ให้ทุกคลิป */
  const fixWords = useCallback(async (key: string, fix: { a: number; b: number; text: string; everywhere: boolean }) => {
    parse(await request(`/api/transcripts/${key}/fix`, fix));
    setRound((n) => n + 1);
  }, []);

  const forgetWord = useCallback(async (from: string) => {
    await request('/api/word-fixes', { from }, 'DELETE');
    setRound((n) => n + 1);
  }, []);

  return { transcripts, status, retryFailed, fixWords, forgetWord };
}

export const loadWordRules = async (): Promise<{ from: string; to: string }[]> => (await request('/api/word-fixes')).rules;
