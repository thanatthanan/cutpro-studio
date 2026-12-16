export type MediaType = 'video' | 'audio' | 'image';
export type ClipType = 'video' | 'audio' | 'image' | 'text';
export type TrackType = 'video' | 'audio';
export type EditorTool = 'select' | 'razor' | 'track-forward' | 'text';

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
}

export interface TextStyle {
  content: string;
  fontSize: number;
  color: string;
  bgEnabled: boolean;
  bgColor: string;
  fontWeight: 'normal' | 'bold';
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
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  order: number; // video: 0=V1 (bottom), 1=V2, 2=V3 (top); audio: 0=A1, 1=A2
  muted: boolean;
  solo: boolean;
  locked: boolean;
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
