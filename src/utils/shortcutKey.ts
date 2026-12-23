const PUNCTUATION: Record<string, string> = { Equal: '=', Minus: '-', Backslash: '\\' };

/**
 * ปุ่มของคีย์ลัดแบบไม่ขึ้นกับภาษาแป้นพิมพ์: แป้นไทยส่ง e.key เป็นตัวไทย (ปุ่ม V = "อ") และ ⌥ ส่งเป็นสัญลักษณ์ (⌥X = "≈")
 * จึงใช้ตำแหน่งปุ่มบนคีย์บอร์ดแทนเมื่อสิ่งที่พิมพ์ได้ไม่ใช่ตัวอักษรอังกฤษ
 */
export function shortcutKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey'>): string {
  const typed = e.key.toLowerCase();
  if (/^[a-z]$/.test(typed)) return typed;
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1];
  if (letter) return letter.toLowerCase();
  if (typed.length === 1 && typed > '~') {
    if (e.code === 'Slash') return e.shiftKey ? '?' : '/';
    return PUNCTUATION[e.code] ?? typed;
  }
  return typed;
}
