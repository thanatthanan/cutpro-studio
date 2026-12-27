// ============================================================
// ขนาดของภาพที่เห็นจริง
// กล้องเก็บภาพแนวตั้งเป็นภาพนอนพร้อมป้ายบอกมุม แล้ว Chrome กับ FFmpeg หมุนให้ตอนแสดง
// ป้ายของรูปอยู่กับเฟรม ไม่ได้อยู่กับสตรีมแบบวิดีโอ ffprobe ต้องถอดหนึ่งเฟรมจึงเห็น
// ============================================================
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Chrome ไม่หมุนรูป WebP ตามป้าย Export จึงต้องสั่ง FFmpeg ไม่ให้หมุนด้วย */
export const ignoresTurn = (file) => /\.webp$/i.test(file);

/** { w, h, solid } ของรูปหรือวิดีโอ · solid = ทึบทั้งภาพ (webm โปร่งใสบอกไว้ในป้าย ไม่ใช่ในชนิดพิกเซล) */
export async function readPictureSize(file) {
  const entries = 'frame=width,height,pix_fmt:frame_side_data=rotation:stream_tags=alpha_mode';
  const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1', '-show_entries', entries, '-of', 'json', file]);
  const { frames, streams } = JSON.parse(stdout);
  const { width, height, pix_fmt: format, side_data_list: extra = [] } = frames[0];
  const sideways = !ignoresTurn(file) && Math.abs(extra.find((x) => x.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  const solid = !/a|pal8/.test(format.replace(/^gray/, '')) && streams?.[0]?.tags?.alpha_mode !== '1';
  return sideways ? { w: height, h: width, solid } : { w: width, h: height, solid };
}
