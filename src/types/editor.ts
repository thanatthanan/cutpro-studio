export type MediaType = 'video' | 'audio' | 'image';
export type ClipType = 'video' | 'audio' | 'image' | 'text';
export type TrackType = 'video' | 'audio';
export type EditorTool = 'select' | 'razor' | 'slip' | 'track-forward' | 'text';

export type TransitionType =
  | 'none'
  | 'dissolve'
  | 'fade-black'
  | 'fade-white'
  | 'slide-left'
  | 'slide-right';

export interface ClipTransition {
  type: TransitionType;
  duration: number; // seconds
}

export type KeyframeProperty = 'posX' | 'posY' | 'scale' | 'opacity' | 'volume';

export interface Keyframe {
  time: number; // seconds relative to clip startTime
  value: number;
}

export type ClipKeyframes = Partial<Record<KeyframeProperty, Keyframe[]>>;

export interface TextStylePreset {
  id: string;
  name: string;
  posX: number;
  posY: number;
  textStyle: TextStyle;
  builtIn?: boolean;
}

export interface MediaAsset {
  id: string;
  name: string;
  path: string;
  mediaType: MediaType;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  codec: string;
  size: number;
  thumbUrl: string | null;
  streamUrl: string;
  proxyUrl?: string | null;
  binFolder?: string;
}

export interface ClipEffects {
  posX: number;       // px offset from center (-1920..1920)
  posY: number;       // px offset from center (-1080..1080)
  scale: number;      // percentage (10..400)
  rotation: number;   // degrees (-360..360)
  opacity: number;    // percentage (0..100)
  speed: number;      // playback rate (0.25..4)
  brightness: number; // percentage (0..200, 100 = normal)
  contrast: number;   // percentage (0..200, 100 = normal)
  saturation: number; // percentage (0..200, 100 = normal)
  hue: number;        // degrees (-180..180)
  volume: number;     // percentage (0..200, 100 = normal)
  fadeIn: number;     // seconds
  fadeOut: number;    // seconds
  muted: boolean;
  // สีขั้นสูง (ไม่บังคับ — คลิปเก่าไม่มีก็ได้): out = in × gain + lift
  temperature?: number; // -100 เย็น .. 100 อุ่น
  tint?: number; // -100 เขียว .. 100 ม่วงแดง
  gainR?: number; // % (100 = ปกติ)
  gainG?: number;
  gainB?: number;
  liftR?: number; // -30..30
  liftG?: number;
  liftB?: number;
  // Crop (% ของภาพต้นฉบับที่ตัดออกแต่ละด้าน 0..100) และ Blur (px ที่ขนาด sequence) — ไม่บังคับ
  cropLeft?: number;
  cropRight?: number;
  cropTop?: number;
  cropBottom?: number;
  blur?: number;
  // ลดเสียงรบกวน (เฉพาะคลิปเสียง): 0 ปิด · 1 เบา · 2 กลาง · 3 แรง
  denoise?: number;
  // ซูมสลับที่รอยตัด (ใส่โดยโปรแกรม): ตัวคูณขนาด และตำแหน่งที่ขยับเพิ่ม — ใช้ถอดคืนค่าเดิม
  zoomPunch?: number;
  zoomPunchDx?: number;
  zoomPunchDy?: number;
}

export interface TextStyle {
  content: string;
  fontSize: number;
  color: string;
  bgEnabled: boolean;
  bgColor: string;
  fontWeight: 'normal' | 'bold';
  // สไตล์เพิ่มเติม (ไม่บังคับ — คลิปเก่าไม่มีก็ได้ ค่าเริ่มต้นอยู่ใน utils/textStyle.ts)
  fontFamily?: string; // '' = ฟอนต์ระบบ
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  letterSpacing?: number; // px ที่ขนาด sequence
  lineHeight?: number; // เท่าของขนาดฟอนต์
  gradientEnabled?: boolean; // ไล่สีจาก color → gradientColor (บนลงล่าง)
  gradientColor?: string;
  strokeEnabled?: boolean;
  strokeColor?: string;
  strokeWidth?: number; // px ที่ขนาด sequence
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowOpacity?: number; // 0..100
  bgOpacity?: number; // 0..100
  bgRadius?: number;
  bgPadding?: number; // ระยะขอบซ้าย/ขวา (บน/ล่าง = 45%)
  boxBorderEnabled?: boolean; // เส้นกรอบรอบกล่องพื้นหลัง
  boxBorderColor?: string;
  boxBorderWidth?: number;
  strike?: boolean; // ขีดฆ่า (เช่นราคาเดิม)
  strikeColor?: string;
}

export interface TimelineClip {
  id: string;
  assetId: string; // empty for text clips
  type: ClipType;
  name: string;
  trackId: string;
  startTime: number;    // timeline start in seconds
  duration: number;     // timeline visible duration in seconds
  sourceStart: number;  // source media in-point in seconds
  sourceDuration: number; // total source media duration in seconds
  enabled: boolean;
  linkId?: string; // shared ID linking video + audio clips together
  effects: ClipEffects;
  textStyle?: TextStyle;
  transitionIn?: ClipTransition;
  transitionOut?: ClipTransition;
  keyframes?: ClipKeyframes;
  aiTag?: string; // 'ai' = สร้างโดย AI Local (Auto Draft / ตกแต่งไทม์ไลน์) — แทนที่ได้เมื่อรันซ้ำ (ใช้ผ่าน addedByAi)
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  order: number; // video: 0=V1 (bottom), 1=V2, 2=V3 (top); audio: 0=A1, 1=A2
  muted: boolean;
  solo: boolean;
  locked: boolean;
  height?: number; // ความสูงแถว (px) — Ctrl + Scroll บนแทร็กเพื่อปรับ
}

export interface Marker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface TimelineGap {
  trackId: string;
  startTime: number;
  endTime: number;
}

export interface SequenceSettings {
  name: string;
  width: number;
  height: number;
  fps: number;
}

export interface ProjectData {
  version: number;
  sequence: SequenceSettings;
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
}

export const DEFAULT_EFFECTS: ClipEffects = {
  posX: 0,
  posY: 0,
  scale: 100,
  rotation: 0,
  opacity: 100,
  speed: 1,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  volume: 100,
  fadeIn: 0,
  fadeOut: 0,
  muted: false,
};

export const DEFAULT_TEXT_STYLE: TextStyle = {
  content: 'ข้อความใหม่ (Title)',
  fontSize: 64,
  color: '#ffffff',
  bgEnabled: true,
  bgColor: '#000000',
  fontWeight: 'bold',
};

export const INITIAL_TRACKS: Track[] = [
  { id: 'v3', name: 'V3', type: 'video', order: 2, muted: false, solo: false, locked: false },
  { id: 'v2', name: 'V2', type: 'video', order: 1, muted: false, solo: false, locked: false },
  { id: 'v1', name: 'V1', type: 'video', order: 0, muted: false, solo: false, locked: false },
  { id: 'a1', name: 'A1', type: 'audio', order: 0, muted: false, solo: false, locked: false },
  { id: 'a2', name: 'A2', type: 'audio', order: 1, muted: false, solo: false, locked: false },
];
