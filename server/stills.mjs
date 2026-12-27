// ============================================================
// ภาพนิ่งของไทม์ไลน์ ณ เวลาต่าง ๆ วาดด้วยตัวเดียวกับ Export (คำสั่ง ./cutpro show และปกของชุดโพสต์) · อ่านอย่างเดียว
// ============================================================
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { buildRangeExportArgs, dropTemp } from './exportRender.mjs';
import { drawInTurn, inParallel } from './parallel.mjs';

const execFileAsync = promisify(execFile);
const LIMIT = 60; // วินาทีต่อภาพ ไฟล์ที่อ่านไม่ออกจะได้ไม่ขวางคิวของคนอื่น

/**
 * สั่ง FFmpeg ที่ส่งภาพออกมาทีละภาพ ในคิววาดภาพของทั้งแอป · name = เรียกภาพนี้ว่าอะไรเมื่อใช้เวลานานเกินไป
 * ปิดเองด้วย SIGKILL เมื่อ signal เลิกรอ: ถ้าส่ง signal ให้ execFile จะได้ SIGTERM ซึ่ง FFmpeg ที่ค้างอยู่ไม่รับ และคืนที่ว่างในคิวก่อนตัวเก่าจบจริง
 * args = อาร์กิวเมนต์ หรือฟังก์ชันที่เตรียมให้เมื่อถึงคิว → { args, done }
 */
export const picture = (args, name, signal) =>
  drawInTurn(async () => {
    const { args: ready, done } = typeof args === 'function' ? await args() : { args };
    let stop;
    try {
      signal?.throwIfAborted();
      const ffmpeg = execFileAsync('ffmpeg', ready, { encoding: 'buffer', maxBuffer: 1 << 26, timeout: LIMIT * 1000, killSignal: 'SIGKILL' });
      stop = () => ffmpeg.child.kill('SIGKILL');
      signal?.addEventListener('abort', stop, { once: true });
      return (await ffmpeg).stdout;
    } catch (err) {
      throw err.killed && !signal?.aborted ? new Error(`${name} ใช้เวลาเกิน ${LIMIT} วินาที ไฟล์ต้นฉบับอาจอ่านไม่ได้ตอนนี้ ลองสั่งใหม่`) : err;
    } finally {
      if (stop) signal?.removeEventListener('abort', stop);
      done?.();
    }
  }, signal);

/** ภาพของโปรเจกต์ที่วินาทีต่าง ๆ ขนาด width × height → [JPEG] ตามลำดับที่ขอ */
export function drawStills({ sequence, tracks, clips, assets }, times, { width, height }, signal) {
  const { width: seqWidth, height: seqHeight, fps } = sequence;
  return inParallel(times, 4, (t) =>
    picture(async () => {
      const rangeStart = Math.floor(Number(t) * fps + 1e-6) / fps;
      const { ffmpegArgs, tempFiles } = await buildRangeExportArgs({
        tracks, clips, assets,
        settings: { width, height, seqWidth, seqHeight, fps },
        rangeStart, rangeEnd: rangeStart + 1 / fps, outputPath: 'pipe:1', jobId: crypto.randomUUID(), still: true,
      });
      return { args: ffmpegArgs, done: () => dropTemp(tempFiles) };
    }, `ภาพที่ ${t} วิ`, signal)
  );
}

/** สัญญาณว่าผู้เรียกเลิกรอแล้ว (คำสั่งถูกตัดกลางทาง หรือปิดหน้าต่าง) · ต้องฟังจาก res เพราะ req ปิดตั้งแต่อ่านคำขอจบ */
export function whenGone(res) {
  const gone = new AbortController();
  res.on('close', () => gone.abort());
  return gone.signal;
}
