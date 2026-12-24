import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Loader2, Music, RefreshCw, TriangleAlert } from 'lucide-react';
import type { ProjectData } from '../types/editor';
import { countProblems, worstLevel, type CheckProblem, type CheckSpot, type ProjectCheck, type VideoCheck } from '../utils/exportCheck';

const SHOWN = 3; // จุดที่แสดงต่อเรื่อง ก่อนกด "ดูอีก"

const LevelIcon: React.FC<{ level: 'ok' | 'look' | 'fix' }> = ({ level }) =>
  level === 'ok' ? <CheckCircle2 size={14} color="var(--success)" /> : level === 'fix' ? <AlertCircle size={14} color="var(--danger)" /> : <TriangleAlert size={14} color="#e0b070" />;

const Problem: React.FC<{
  problem: CheckProblem;
  onSeek?: (time: number) => void;
  action?: React.ReactNode;
  spotAction?: (spot: CheckSpot) => React.ReactNode;
}> = ({ problem, onSeek, action, spotAction }) => {
  const [all, setAll] = useState(false);
  const spots = all ? problem.where : problem.where.slice(0, SHOWN);
  const more = problem.where.length - spots.length;
  return (
    <li>
      <div className="check-title">
        <LevelIcon level={problem.level} />
        <span>{problem.text}</span>
        {action}
      </div>
      {spots.map((spot, i) => {
        const { at } = spot;
        return (
          <div className="check-spot" key={i}>
            {at !== undefined && onSeek ? (
              <button onClick={() => onSeek(at)} title="ไปดูจุดนี้บนไทม์ไลน์">
                {spot.text}
              </button>
            ) : (
              <span>{spot.text}</span>
            )}
            {spotAction?.(spot)}
          </div>
        );
      })}
      {more > 0 && (
        <div className="check-spot">
          <button onClick={() => setAll(true)}>ดูอีก {more} จุด</button>
        </div>
      )}
    </li>
  );
};

interface BeforeExportProps {
  project: Pick<ProjectData, 'sequence' | 'tracks' | 'clips' | 'assets'>;
  projectPath: string | null;
  /** ช่วงของไทม์ไลน์และขนาดภาพที่จะ Export */
  range: [number, number];
  width: number;
  height: number;
  onSeek: (time: number) => void;
  onReloadFootage: () => Promise<void>;
}

/** ตรวจไทม์ไลน์ให้ทันทีที่เปิดหน้าต่าง · บอกให้รู้เท่านั้น ไม่ห้าม Export */
export const BeforeExport: React.FC<BeforeExportProps> = ({ project, projectPath, range, width, height, onSeek, onReloadFootage }) => {
  const { sequence, tracks, clips, assets } = project;
  const [from, to] = range;
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<ProjectCheck | null>(null); // null = กำลังตรวจ
  const [error, setError] = useState('');
  const [reloading, setReloading] = useState(false);
  const [known, setKnown] = useState<string[]>([]); // เพลงที่เพิ่งกด "รู้ที่มาแล้ว"
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    setResult(null);
    setError('');
    fetch('/api/project/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: stop.signal,
      body: JSON.stringify({ path: projectPath, project: { sequence, tracks, clips, assets }, forExport: { range: [from, to], width, height } }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setResult(data);
      })
      .catch((err: Error) => {
        if (!stop.signal.aborted) setError(err.message);
      });
    return () => stop.abort();
  }, [projectPath, sequence, tracks, clips, assets, from, to, width, height, round]);

  const setSongKnown = async (name: string, yes: boolean) => {
    const res = await fetch('/api/songs/known', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, known: yes }),
    }).catch(() => null);
    if (res?.ok) setKnown((old) => (yes ? [...old, name] : old.filter((n) => n !== name)));
  };

  const reload = async () => {
    setReloading(true);
    await onReloadFootage();
    setReloading(false);
    setRound((n) => n + 1);
  };

  const left = result?.problems.filter((p) => !p.where.length || p.where.some((w) => !w.song || !known.includes(w.song))) ?? [];
  const { summary, credits = [] } = result ?? {};
  return (
    <section className="check-box">
      <div className="check-head">
        {result ? <LevelIcon level={worstLevel(left)} /> : error ? <AlertCircle size={14} /> : <Loader2 size={14} className="spin-icon" />}
        <b>ตรวจก่อน Export</b>
        <span>
          {error
            ? `ตรวจไม่ได้: ${error}`
            : !result
            ? 'กำลังดูไทม์ไลน์และไฟล์ที่ใช้…'
            : countProblems(left) || `ไม่พบอะไรต้องแก้${summary ? ` · ยาว ${summary.duration} วิ ภาพ ${summary.pictures} ข้อความ ${summary.texts} เสียง ${summary.sounds} ชิ้น` : ''}`}
        </span>
        {(result || error) && (
          <button className="btn-icon" onClick={() => setRound((n) => n + 1)} title="ตรวจใหม่">
            <RefreshCw size={12} />
          </button>
        )}
      </div>

      {result && result.problems.length > 0 && (
        <ul className="check-list">
          {result.problems.map((p) => (
            <Problem
              key={p.text}
              problem={p}
              onSeek={onSeek}
              action={
                p.reload && (
                  <button className="btn" onClick={reload} disabled={reloading}>
                    {reloading ? 'กำลังโหลด…' : 'โหลด Footage ใหม่'}
                  </button>
                )
              }
              spotAction={({ song }) =>
                song &&
                (known.includes(song) ? (
                  <span className="check-known">
                    จำแล้ว ไม่ถามเพลงนี้อีก <button onClick={() => setSongKnown(song, false)}>เลิกจำ</button>
                  </span>
                ) : (
                  <button className="btn" onClick={() => setSongKnown(song, true)} title="ใช้กับเพลงที่คุณรู้แล้วว่ามาจากไหนและใช้ได้ แอปจะไม่ถามเพลงนี้อีก">
                    รู้ที่มาแล้ว
                  </button>
                ))
              }
            />
          ))}
        </ul>
      )}

      {credits.length > 0 && (
        <div className="check-credits">
          <div className="check-title">
            <Music size={14} />
            <span>เพลงในคลิปนี้ต้องใส่เครดิตในแคปชันทุกแพลตฟอร์ม</span>
            <button className="btn" onClick={() => navigator.clipboard.writeText(credits.join('\n')).then(() => setCopied(true))}>
              <Copy size={11} /> {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
            </button>
          </div>
          {credits.map((line) => (
            <div className="check-spot" key={line}>
              <span>{line}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

/** ผลตรวจวิดีโอที่ Export เสร็จ */
export const AfterExport: React.FC<{ check?: VideoCheck | null; onSeek?: (time: number) => void }> = ({ check, onSeek }) => {
  if (!check) return null;
  if (check.running) {
    return (
      <div className="check-title">
        <Loader2 size={13} className="spin-icon" />
        <span>กำลังเปิดตรวจทั้งไฟล์ ใช้วิดีโอได้เลย ไม่ต้องรอ</span>
      </div>
    );
  }
  if (check.error) return <div className="check-spot">ตรวจไฟล์นี้ไม่ได้: {check.error}</div>;
  const { facts: f, problems = [] } = check;
  return (
    <>
      <div className="check-title">
        <LevelIcon level={worstLevel(problems)} />
        <span>
          {countProblems(problems) || 'ตรวจทั้งไฟล์แล้ว ไม่พบปัญหา'}
          {f && ` · ${f.width}×${f.height} · ${f.fps} fps · ยาว ${f.duration} วิ · ${f.lufs === null ? 'ไม่มีเสียง' : `ความดัง ${f.lufs} LUFS`}`}
        </span>
      </div>
      {problems.length > 0 && (
        <ul className="check-list">
          {problems.map((p) => (
            <Problem key={p.text} problem={p} onSeek={onSeek} />
          ))}
        </ul>
      )}
    </>
  );
};
