/** ชื่อไฟล์โปรเจกต์แบบไม่มีนามสกุล */
export const projectName = (filePath: string) => (filePath.split('/').pop() ?? '').replace(/(\.cutpro)?\.json$/i, '');

/** "คลิป_v3" → "เวอร์ชัน 3" ใช้แทนชื่อเต็มเมื่อรู้อยู่แล้วว่าเป็นคลิปไหน */
export const versionLabel = (name: string) => {
  const version = /_v(\d+)$/.exec(name)?.[1];
  return version ? `เวอร์ชัน ${version}` : 'ไฟล์แรก';
};

export const whenText = (ms: number) => new Date(ms).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
