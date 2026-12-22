// งานที่เปิดอยู่ (ข้อมูลโปรเจกต์ + ไฟล์ที่ผูกไว้) เก็บแยกต่อแท็บใน sessionStorage
// localStorage เก็บสำเนาของแท็บที่แก้ล่าสุด ไว้กู้คืนเมื่อเปิดแท็บ/เบราว์เซอร์ใหม่
// ค่าเหล่านี้ต้องมาจากแท็บเดียวกันเสมอ ไม่อย่างนั้น ⌘S จะเซฟงานหนึ่งทับไฟล์ของอีกงาน
const DATA_KEY = 'cutpro_studio_autosave_v1';
const PATH_KEY = 'cutpro_studio_project_path_v1';
const VERSION_KEY = 'cutpro_studio_project_version_v1'; // เวอร์ชันไฟล์ตอนแท็บนี้เปิด/เซฟล่าสุด

let path: string | null = null;
let version: string | null = null;

/** เรียกครั้งเดียวตอนโหลดหน้า */
function restore(): string | null {
  try {
    const own = sessionStorage.getItem(DATA_KEY);
    const source = own !== null ? sessionStorage : localStorage;
    path = source.getItem(PATH_KEY) || null;
    version = source.getItem(VERSION_KEY) || null;
    return own ?? localStorage.getItem(DATA_KEY);
  } catch {
    return null;
  }
}

export const restoredProjectJson: string | null = restore();

let lastJson = restoredProjectJson;

export function getTabProjectPath(): string | null {
  return path;
}

export function getTabProjectVersion(): string | null {
  return version;
}

export function setTabProjectPath(next: string | null, nextVersion: string | null) {
  path = next;
  version = nextVersion;
  if (lastJson !== null) saveTabProject(lastJson);
}

export function saveTabProject(json: string) {
  lastJson = json;
  try {
    sessionStorage.setItem(DATA_KEY, json);
    sessionStorage.setItem(PATH_KEY, path ?? '');
    sessionStorage.setItem(VERSION_KEY, version ?? '');
  } catch {
    // ห้ามเหลือข้อมูลเก่าไว้ ไม่งั้นโหลดหน้าใหม่จะได้งานเวอร์ชันเก่า
    sessionStorage.removeItem(DATA_KEY);
    sessionStorage.removeItem(PATH_KEY);
    sessionStorage.removeItem(VERSION_KEY);
  }
  try {
    localStorage.setItem(DATA_KEY, json);
    localStorage.setItem(PATH_KEY, path ?? '');
    localStorage.setItem(VERSION_KEY, version ?? '');
  } catch {}
}
