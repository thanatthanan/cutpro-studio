// ข้อความบนหน้าเว็บ: วาดลง canvas จากรายการเดียวกับที่ Export ใช้ จึงเห็นเหมือนในวิดีโอ
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { extent, isResting, layoutTitle, reach, restingTime, timing, titleAt, type Area, type Frame, type TitleLayout } from '../../shared/titleScene.mjs';
import type { TextStyle } from '../types/editor';
import { measureTitle, paintTitle } from '../utils/titlePaint';
import { newest } from '../utils/titles';

const MAX_SIDE = 4096; // พิกเซลของแผ่นวาด ใหญ่กว่านี้เบราว์เซอร์ช้า

interface Tint {
  color: string;
  amount: number;
}

/** วาดลงแผ่น · area = ส่วนที่เห็น (px ของโปรเจกต์ จุด 0,0 คือกลางข้อความ) · k = พิกเซลของแผ่นต่อ 1 px ของโปรเจกต์ */
function paint(canvas: HTMLCanvasElement, layout: TitleLayout, time: number, duration: number, area: Area, k: number, tint?: Tint) {
  const [w, h] = [Math.ceil((area.r - area.l) * k), Math.ceil((area.b - area.t) * k)];
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const pen = canvas.getContext('2d')!;
  pen.resetTransform();
  pen.clearRect(0, 0, w, h);
  pen.setTransform(k, 0, 0, k, -area.l * k, -area.t * k);
  paintTitle(pen, layout, titleAt(layout, time, duration, { tint }));
}

/** วางแผ่นให้ตรงพิกเซลของจอ แผ่นที่คร่อมครึ่งพิกเซลเบราว์เซอร์เกลี่ยสีให้ ตัวอักษรจึงไม่คม */
function align(canvas: HTMLCanvasElement) {
  canvas.style.transform = '';
  const { left, top, width } = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const zoom = width / canvas.offsetWidth || 1;
  const [x, y] = [left, top].map((v) => (Math.round(v * dpr) / dpr - v) / zoom);
  canvas.style.transform = `translate(${x}px, ${y}px)`;
}

type Motion = Record<'in' | 'loop' | 'out', string>;
const motionOf = (t: TitleLayout['t']): Motion => ({
  in: [t.animIn, t.animInBy, t.animInDur].join(),
  loop: [t.animLoop, t.animLoopSpeed].join(),
  out: [t.animOut, t.animOutBy, t.animOutDur].join(),
});
/** ลูกเล่นล่าสุดของแต่ละคลิปที่ผู้ใช้ได้เห็นแล้ว */
const watched = new Map<string, Motion>();

/**
 * วินาทีของคลิปที่จะแสดง · ปกติคือตรงที่หัวอ่านอยู่
 * แต่ถ้าหยุดอยู่และเลือกข้อความนี้ไว้ (staging): เล่นลูกเล่นที่เพิ่งเปลี่ยนให้ดูหนึ่งรอบ แล้วค้างตอนเห็นข้อความครบ จนกว่าจะเลื่อนหัวอ่าน
 * ไม่อย่างนั้นข้อความที่เพิ่งใส่ตรงหัวอ่านจะยังไม่โผล่ แก้อะไรก็ไม่เห็น
 */
function useStagedTime(layout: TitleLayout, time: number, duration: number, clipId: string, staging: boolean): number {
  const [staged, setStaged] = useState<{ at: number; head: number } | null>(null);
  const head = useRef(time);
  head.current = time;
  useEffect(() => {
    const [before, now] = [watched.get(clipId), motionOf(layout.t)];
    watched.set(clipId, now);
    if (!staging) return;
    const from = head.current;
    const { in: enter, out: leave } = timing(layout, duration);
    const fresh = newest.id === clipId && performance.now() - newest.at < 1000;
    const changed = (part: keyof Motion) => Boolean(before && before[part] !== now[part]);
    const takes: [number, number][] = [];
    if ((fresh || changed('in')) && enter > 0) takes.push([0, enter]);
    if ((fresh || changed('loop')) && layout.t.animLoop !== 'none') takes.push([enter, Math.min(enter + 2.5, duration - leave)]);
    if (changed('out') && leave > 0) takes.push([duration - leave, duration]);
    const rest = () => setStaged(from >= enter && from <= duration - leave ? null : { at: restingTime(layout, duration), head: from });
    if (!takes.length) return rest();
    const start = performance.now();
    let next = 0;
    const play = () => {
      let gone = (performance.now() - start) / 1000;
      for (const [a, b] of takes) {
        if (gone < b - a && head.current === from) {
          setStaged({ at: a + gone, head: from });
          next = requestAnimationFrame(play);
          return;
        }
        gone -= b - a;
      }
      rest();
    };
    play();
    return () => cancelAnimationFrame(next);
  }, [layout, duration, clipId, staging]);
  return staging && staged?.head === time ? staged.at : time;
}

interface TitleViewProps extends React.HTMLAttributes<HTMLDivElement> {
  text: Partial<TextStyle> | undefined;
  /** ขนาดของโปรเจกต์ */
  frame: Frame;
  /** px บนจอต่อ 1 px ของโปรเจกต์ */
  scale: number;
  /** ผู้เรียกขยายต่อด้วย CSS อีกกี่เท่า ใช้เลือกความละเอียดของแผ่น */
  zoom?: number;
  time: number;
  duration: number;
  tint?: Tint;
  clipId?: string;
  staging?: boolean;
}

/** ข้อความหนึ่งก้อน ณ วินาทีหนึ่ง · <div> มีขนาดเท่ากล่องข้อความ ใช้จับลากและวัดขอบจอ ส่วนเงากับลูกเล่นล้นออกไปได้ */
export const TitleView: React.FC<TitleViewProps> = ({ text, frame, scale, zoom = 1, time, duration, tint, clipId = '', staging = false, style, ...box }) => {
  const { width, height } = frame;
  const layout = useMemo(() => layoutTitle(text, measureTitle, { width, height }), [text, width, height]);
  const area = useMemo(() => reach(layout, duration), [layout, duration]);
  const at = useStagedTime(layout, time, duration, clipId, staging);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [w, h] = [area.r - area.l, area.b - area.t];
  const sharp = Math.min((window.devicePixelRatio || 1) * zoom, MAX_SIDE / (Math.max(w, h) * scale)); // พิกเซลของแผ่นต่อ 1 px บนจอ
  const k = scale * sharp;
  const moment = isResting(layout, at, duration) ? -1 : at; // อยู่นิ่งแล้วไม่ต้องวาดใหม่ทุกเฟรม
  useLayoutEffect(() => {
    paint(canvas.current!, layout, moment < 0 ? duration / 2 : moment, duration, area, k, tint);
    if (moment < 0) align(canvas.current!);
  }, [layout, area, k, moment, duration, tint?.color, tint?.amount]);
  const { size } = layout;
  return (
    <div {...box} style={{ position: 'relative', flexShrink: 0, width: size.w * scale, height: size.h * scale, ...style }}>
      <canvas
        ref={canvas}
        style={{
          position: 'absolute',
          left: (size.w / 2 + area.l) * scale,
          top: (size.h / 2 + area.t) * scale,
          width: Math.ceil(w * k) / sharp,
          height: Math.ceil(h * k) / sharp,
          pointerEvents: 'none',
        }}
      />
    </div>
  );
};

const THUMB = { w: 400, h: 220 }; // พิกเซลของแผ่นภาพตัวอย่าง
const SHOWN = 3; // วินาทีที่เล่นวนเมื่อเอาเมาส์ไปวาง

/** ภาพตัวอย่างของแบบข้อความ พอดีกรอบเสมอ · playing = เล่นลูกเล่นวนไป · วาดเมื่อเลื่อนมาถึงเท่านั้น */
export const TitleThumb: React.FC<{ text: () => Partial<TextStyle>; frame: Frame; playing?: boolean }> = ({ text, frame, playing = false }) => {
  const { width, height } = frame;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const eye = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '200px' });
    eye.observe(canvas.current!);
    return () => eye.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    const layout = layoutTitle(text(), measureTitle, { width, height });
    const rest = restingTime(layout, SHOWN);
    const { l, t, r, b } = extent(layout, titleAt(layout, rest, SHOWN)) ?? { l: -1, t: -1, r: 1, b: 1 };
    const k = Math.min((THUMB.w - 28) / (r - l), (THUMB.h - 24) / (b - t), THUMB.w / (Math.min(width, height) * 0.62));
    const [x, y, halfW, halfH] = [(l + r) / 2, (t + b) / 2, THUMB.w / 2 / k, THUMB.h / 2 / k];
    const area = { l: x - halfW, t: y - halfH, r: x - halfW + (THUMB.w - 0.001) / k, b: y - halfH + (THUMB.h - 0.001) / k };
    const draw = (time: number) => paint(canvas.current!, layout, time, SHOWN, area, k);
    if (!playing) return draw(rest);
    const start = performance.now();
    let next = requestAnimationFrame(function play() {
      draw(((performance.now() - start) / 1000) % (SHOWN + 0.3));
      next = requestAnimationFrame(play);
    });
    return () => cancelAnimationFrame(next);
  }, [near, text, width, height, playing]);
  return <canvas ref={canvas} width={THUMB.w} height={THUMB.h} />;
};
