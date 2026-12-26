import type { TextStyle } from '../src/types/editor';

export type Matrix = [number, number, number, number, number, number];
export interface Area {
  l: number;
  t: number;
  r: number;
  b: number;
}
export interface TitleFont {
  family: string;
  weight: number;
  italic: boolean;
  size: number;
}
export type Paint = string | { from: [number, number]; to: [number, number]; stops: Array<[number, string]> };
export interface PathNode {
  d: string;
  fill?: Paint;
  line?: string;
  w?: number;
  dash?: number[];
}
export interface TextNode {
  text: 'line2' | 'line' | 'fill' | 'cut';
  paint?: string;
  dx?: number;
  dy?: number;
}
export interface GroupNode {
  kids: SceneNode[];
  m?: Matrix;
  a?: number;
  clip?: string;
  blur?: number;
  shadow?: Array<{ x: number; y: number; blur: number; color: string }>;
  over?: Array<{ d: string; fill: Paint }>;
  alone?: boolean;
}
export type SceneNode = PathNode | TextNode | GroupNode;
export interface TitleFrame {
  inks: Array<{ fill: Paint; line: string; w: number; line2: string; w2: number }>;
  units: Array<{ r: number; k: number; m?: Matrix; a?: number; c?: [number, number, number, number] }>;
  tree: GroupNode;
}
export interface TitleLayout {
  t: Required<TextStyle>;
  size: { w: number; h: number }; // กล่องข้อความ
  ink: Area; // ตัวอักษรที่เห็นจริง
  lines: Array<{ text: string; x: number; top: number; base: number; w: number; h: number }>;
  runs: Array<{ text: string; x: number; y: number; w: number; font: TitleFont; emoji: boolean }>;
  wrapped: boolean; // ยาวเกินจนต้องตัดบรรทัดเพิ่มจากที่พิมพ์
}
export type MeasureText = (text: string, font: TitleFont) => { ascent: number; descent: number; ink: number[]; span: (from: number, to: number) => number };
export type Frame = { width: number; height: number };
type Style = Partial<TextStyle> | null | undefined;
interface Motion {
  label: string;
  out?: string; // ชื่อเมื่อใช้เป็นท่าออก
  by?: string; // แบ่งชิ้นแบบไหนเมื่อเลือกท่านี้
  seconds?: number;
  whole?: boolean; // เล่นได้เฉพาะทั้งก้อน
  words?: boolean;
}

export const TITLE_DEFAULTS: Required<TextStyle>;
export const PIECES: Record<string, string>;
export const MOVES: Record<string, Motion>;
export const LOOPS: Record<string, Motion>;
export const SHAPES: Record<string, { label: string; lines?: boolean; accent?: boolean }>;
export function resolveTitle(style: Style, frame?: Frame): Required<TextStyle>;
export function weightOf(weight: TextStyle['fontWeight']): number;
export function layoutTitle(style: Style, measure: MeasureText, frame: Frame): TitleLayout;
export function titleAt(layout: TitleLayout, time: number, duration: number, options?: { tint?: { color: string; amount: number } }): TitleFrame;
export function extent(layout: TitleLayout, frame: TitleFrame): Area | null;
export function reach(layout: TitleLayout, duration: number): Area;
export function timing(layout: TitleLayout, duration: number): { in: number; out: number };
export function isResting(layout: TitleLayout, time: number, duration: number): boolean;
export function restingTime(layout: TitleLayout, duration: number): number;
