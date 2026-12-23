// งานที่เปิดอยู่ (ข้อมูลโปรเจกต์ + ไฟล์ที่ผูกไว้) เก็บแยกต่อแท็บใน sessionStorage
// localStorage เก็บสำเนาของแท็บที่แก้ล่าสุด ไว้กู้คืนเมื่อเปิดแท็บ/เบราว์เซอร์ใหม่
// ค่าเหล่านี้ต้องมาจากแท็บเดียวกันเสมอ ไม่อย่างนั้น ⌘S จะเซฟงานหนึ่งทับไฟล์ของอีกงาน
import { ProjectData } from '../types/editor';
import { uid } from './timecode';

const DATA_KEY = 'cutpro_studio_autosave_v1';
const PATH_KEY = 'cutpro_studio_project_path_v1';
const VERSION_KEY = 'cutpro_studio_project_version_v1'; // เวอร์ชันไฟล์ตอนแท็บนี้เปิด/เซฟล่าสุด
const AUTOSAVE_ID_KEY = 'cutpro_studio_autosave_id_v1'; // ไฟล์บันทึกอัตโนมัติของงานนี้ใน .cache/autosave

const LOCK_PREFIX = 'cutpro-autosave-';

interface TabState {
  path: string | null;
  version: string | null;
  lastJson: string | null;
  autosaveId: string;
  releaseLock: (() => void) | null;
  openedContent: string | null; // เนื้องานตอนเปิด
  changed: boolean;
}

// เก็บไว้ที่หน้าเว็บ ไม่ใช่ในตัวแปรของไฟล์นี้: ถ้าไฟล์นี้ถูกแก้ระหว่างเปิดแอป Vite จะโหลดไฟล์ใหม่โดยไม่สร้างหน้าจอใหม่
// ค่าที่เริ่มจากศูนย์จะทำให้แท็บลืมว่างานเป็นของไฟล์ไหน และหยุดบันทึกอัตโนมัติ
const page = globalThis as { cutproTab?: TabState };
const tab: TabState = (page.cutproTab ??= {
  path: null,
  version: null,
  lastJson: null,
  autosaveId: '',
  releaseLock: null,
  openedContent: null,
  changed: false,
});

/**
 * อ่านงานล่าสุดของแท็บนี้ — เรียกทุกครั้งที่หน้าจอถูกสร้างใหม่ ไม่ใช่แค่ตอนโหลดหน้า
 * (แก้โค้ดระหว่างเปิดแอป หน้าจอจะถูกสร้างใหม่ ถ้าใช้ค่าที่อ่านไว้ตอนโหลดหน้า งานที่ทำหลังจากนั้นจะหาย)
 */
export function restoreTabProject(): string | null {
  try {
    const own = sessionStorage.getItem(DATA_KEY);
    const source = own !== null ? sessionStorage : localStorage;
    tab.path = source.getItem(PATH_KEY) || null;
    tab.version = source.getItem(VERSION_KEY) || null;
    tab.lastJson = own ?? localStorage.getItem(DATA_KEY);
    if (!tab.autosaveId) claimAutosaveId(source.getItem(AUTOSAVE_ID_KEY) || uid('tab'));
  } catch {
    tab.lastJson = null;
  }
  return tab.lastJson;
}

/** ถือ lock ของ id ไว้จนปิดแท็บ: แท็บใหม่ที่ได้งานเดียวกันมาทั้งที่แท็บเดิมยังเปิดอยู่ จะเห็นว่าไม่ว่างแล้วใช้ id ใหม่ */
function claimAutosaveId(id: string) {
  tab.releaseLock?.();
  tab.releaseLock = null;
  tab.autosaveId = id;
  void navigator.locks?.request(LOCK_PREFIX + id, { ifAvailable: true }, (lock) => {
    if (tab.autosaveId !== id) return; // เปลี่ยนงานไปแล้วระหว่างรอ
    if (!lock) {
      claimAutosaveId(uid('tab'));
      // จำ id ใหม่ทันที ไม่รอจนแก้งาน: ถ้าแท็บแรกปิดไปแล้วโหลดหน้านี้ใหม่ จะได้ id ของแท็บแรกมา แล้วทับงานที่แท็บนั้นยังไม่ได้เซฟ
      sessionStorage.setItem(AUTOSAVE_ID_KEY, tab.autosaveId);
      return;
    }
    return new Promise<void>((resolve) => {
      tab.releaseLock = resolve;
    });
  });
}

export function getAutosaveId(): string {
  return tab.autosaveId;
}

/** เปลี่ยนไปทำอีกงานในแท็บนี้ — ไฟล์บันทึกอัตโนมัติของงานเดิมไม่ถูกเขียนทับ */
export function startNewAutosave(id = uid('tab')) {
  tab.openedContent = null;
  tab.changed = false;
  claimAutosaveId(id);
}

/** แค่เปิดดูไม่นับเป็นงานค้าง: false จนกว่างานจะต่างจากตอนเปิด (ไม่นับตำแหน่งไฟล์สื่อ) */
export function changedSinceOpened(p: ProjectData): boolean {
  if (tab.changed) return true;
  const content = JSON.stringify({ ...p, assets: Object.keys(p.assets) });
  tab.openedContent ??= content;
  tab.changed = content !== tab.openedContent;
  return tab.changed;
}

/** id ของงานที่ยังเปิดอยู่ในแท็บใดแท็บหนึ่ง */
export async function openAutosaveIds(): Promise<Set<string>> {
  const locks = await navigator.locks?.query();
  return new Set((locks?.held ?? []).map((l) => (l.name ?? '').slice(LOCK_PREFIX.length)));
}

export function getTabProjectPath(): string | null {
  return tab.path;
}

export function getTabProjectVersion(): string | null {
  return tab.version;
}

export function setTabProjectPath(next: string | null, nextVersion: string | null) {
  tab.path = next;
  tab.version = nextVersion;
  if (tab.lastJson !== null) saveTabProject(tab.lastJson);
}

export function saveTabProject(json: string) {
  tab.lastJson = json;
  try {
    sessionStorage.setItem(DATA_KEY, json);
    sessionStorage.setItem(PATH_KEY, tab.path ?? '');
    sessionStorage.setItem(VERSION_KEY, tab.version ?? '');
    sessionStorage.setItem(AUTOSAVE_ID_KEY, tab.autosaveId);
  } catch {
    // ห้ามเหลือข้อมูลเก่าไว้ ไม่งั้นโหลดหน้าใหม่จะได้งานเวอร์ชันเก่า
    sessionStorage.removeItem(DATA_KEY);
    sessionStorage.removeItem(PATH_KEY);
    sessionStorage.removeItem(VERSION_KEY);
    sessionStorage.removeItem(AUTOSAVE_ID_KEY);
  }
  try {
    localStorage.setItem(DATA_KEY, json);
    localStorage.setItem(PATH_KEY, tab.path ?? '');
    localStorage.setItem(VERSION_KEY, tab.version ?? '');
    localStorage.setItem(AUTOSAVE_ID_KEY, tab.autosaveId);
  } catch {}
}
