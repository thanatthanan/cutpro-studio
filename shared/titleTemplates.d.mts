import type { TextStyle } from '../src/types/editor';

type Frame = { width: number; height: number };

export interface TitleTemplate {
  id: string;
  name: string;
  group: string;
  content: string;
  style: Partial<TextStyle>;
  spot?: 'top' | 'middle' | 'bottom';
  rotation?: number;
}
export const TITLE_GROUPS: Record<string, string>;
export const TITLE_TEMPLATES: TitleTemplate[];
export function templateOf(id?: string): TitleTemplate | undefined;
export function templateStyle(id?: string, frame?: Partial<Frame>): Partial<TextStyle>;
export function fontsOf(style: Partial<TextStyle>): string[];
export function fillTemplate(style: TextStyle, frame: Frame): TextStyle;
export function scaleTitle<T extends Partial<TextStyle>>(style: T, k: number): T;
export function spotOf(template: TitleTemplate, frame: Frame): { posX: number; posY: number; rotation: number };
