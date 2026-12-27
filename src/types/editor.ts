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
  voice?: boolean; // เสียงที่วางด้วย "วางเสียงพากย์" ไม่นับเป็นเพลง (server/music.mjs)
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
  fontWeight: 'normal' | 'bold' | number; // ตัวเลข 100–900 สำหรับฟอนต์ที่มีหลายความหนา
  // ที่เหลือไม่บังคับ คลิปเก่าไม่มีก็ได้ ค่าตั้งต้นอยู่ใน TITLE_DEFAULTS (shared/titleScene.mjs) · ขนาดเป็น px ของ sequence
  fontFamily?: string; // '' = ฟอนต์ระบบ
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  letterSpacing?: number;
  lineHeight?: number; // เท่าของขนาดฟอนต์
  balance?: boolean; // ข้อความยาวตัดให้ทุกบรรทัดกว้างใกล้กัน
  lines?: LineStyle[]; // หน้าตาเฉพาะบรรทัดที่ 1, 2, 3 … ที่พิมพ์
  gradientEnabled?: boolean; // ไล่สีจาก color → gradientMiddle (ถ้ามี) → gradientColor
  gradientColor?: string;
  gradientMiddle?: string;
  gradientAngle?: number; // 180 = บนลงล่าง, 90 = ซ้ายไปขวา
  gradientByLine?: boolean;
  strokeEnabled?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  stroke2Enabled?: boolean; // เส้นขอบอีกชั้น อยู่นอกชั้นแรก
  stroke2Color?: string;
  stroke2Width?: number;
  hollow?: boolean; // เหลือแต่เส้นขอบ
  depthEnabled?: boolean; // ความหนาแบบ 3 มิติ
  depthColor?: string;
  depthSize?: number;
  depthAngle?: number; // 90 = ลงล่าง, 0 = ไปทางขวา
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowOpacity?: number; // 0..100
  glowEnabled?: boolean;
  glowColor?: string;
  glowSize?: number;
  strike?: boolean; // ขีดฆ่า (เช่นราคาเดิม)
  strikeColor?: string;
  boxShape?: string; // ชื่อใน SHAPES (shared/titleShapes.mjs)
  boxFit?: 'line' | 'text'; // ความสูงกล่อง: ตามความสูงบรรทัด หรือตามตัวอักษรที่เห็นจริง
  bgOpacity?: number; // 0..100
  bgRadius?: number;
  bgPadding?: number; // ระยะขอบซ้าย/ขวา (บน/ล่าง = 45%)
  bgGradientEnabled?: boolean;
  bgGradientColor?: string;
  bgGradientAngle?: number;
  boxAccent?: string; // สีรองของกรอบบางแบบ เช่น แถบข้าง หัวตั๋ว
  boxBorderEnabled?: boolean;
  boxBorderColor?: string;
  boxBorderWidth?: number;
  boxShadowEnabled?: boolean;
  boxShadowColor?: string;
  boxShadowBlur?: number;
  boxShadowOffsetX?: number;
  boxShadowOffsetY?: number;
  boxShadowOpacity?: number;
  // ลูกเล่น (shared/titleMotion.mjs): In/Out = ชื่อใน MOVES, By = ชื่อใน PIECES, Dur = วินาที, Loop = ชื่อใน LOOPS
  animIn?: string;
  animInBy?: string;
  animInDur?: number;
  animOut?: string;
  animOutBy?: string;
  animOutDur?: number;
  animLoop?: string;
  animLoopSpeed?: number; // % (100 = ปกติ)
  accentColor?: string; // สีของคำที่ถูกเน้น
  template?: string; // เติมทุกค่าที่ไม่ได้ระบุจากเทมเพลตนี้ (แชตเขียนไว้ในไฟล์ แอปเติมให้ตอนเปิด)
  fromTemplate?: string; // เลือกมาจากเทมเพลตไหน ไว้บอกในแท็บข้อความเท่านั้น
}

/** size = % ของขนาดฟอนต์ · ค่าอื่นที่ไม่ใส่ใช้ของทั้งข้อความ */
export type LineStyle = { size?: number } & Partial<
  Pick<
    TextStyle,
    | 'color' | 'fontFamily' | 'fontWeight' | 'italic' | 'letterSpacing' | 'lineHeight' | 'gradientEnabled' | 'gradientColor' | 'gradientMiddle' | 'gradientAngle'
    | 'strokeEnabled' | 'strokeColor' | 'strokeWidth' | 'stroke2Enabled' | 'stroke2Color' | 'stroke2Width' | 'strike' | 'strikeColor'
  >
>;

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
