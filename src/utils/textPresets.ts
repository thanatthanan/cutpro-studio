// แบบข้อความที่ผู้ใช้บันทึกเอง เก็บไว้ในเครื่องนี้ · แท็บข้อความกับ Effect Controls ใช้รายการเดียวกัน
import { useSyncExternalStore } from 'react';
import type { TextStylePreset } from '../types/editor';

const KEY = 'cutpro_text_presets_v1';
const watchers = new Set<() => void>();
let saved: TextStylePreset[] | null = null;

const read = (): TextStylePreset[] => {
  if (saved) return saved;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '[]') as TextStylePreset[];
  } catch {
    saved = [];
  }
  return saved;
};
const write = (next: TextStylePreset[]) => {
  saved = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* เก็บไม่ได้ก็ยังใช้ได้จนปิดหน้า */
  }
  watchers.forEach((tell) => tell());
};
const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

export const useTextPresets = () => useSyncExternalStore(watch, read);
export const saveTextPreset = (preset: Omit<TextStylePreset, 'id'>) => write([...read(), { ...preset, id: `custom_${Date.now()}` }]);
export const deleteTextPreset = (id: string) => write(read().filter((p) => p.id !== id));
