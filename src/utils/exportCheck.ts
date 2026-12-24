// ผลตรวจก่อน Export (server/projectCheck.mjs) และหลัง Export (server/exportCheck.mjs)

export interface CheckSpot {
  text: string;
  /** วินาทีบนไทม์ไลน์ */
  at?: number;
  /** ชื่อเพลงที่ผู้ใช้ยืนยันได้ว่ารู้ที่มาแล้ว */
  song?: string;
}

export interface CheckProblem {
  /** fix = ควรแก้ · look = อาจตั้งใจไว้แล้ว */
  level: 'fix' | 'look';
  text: string;
  /** แก้ได้ด้วยปุ่ม "โหลด Footage ใหม่" */
  reload?: boolean;
  where: CheckSpot[];
}

export interface ProjectCheck {
  problems: CheckProblem[];
  /** บรรทัดเครดิตเพลงที่ต้องใส่ในแคปชัน */
  credits: string[];
  summary: { duration: number; pictures: number; texts: number; sounds: number } | null;
}

export interface VideoCheck {
  running?: boolean;
  error?: string;
  problems?: CheckProblem[];
  facts?: { width: number; height: number; fps: number; duration: number; lufs: number | null; peak: number | null };
}

/** "ควรแก้ 1 เรื่อง · ดูอีกที 2 เรื่อง" · ว่าง = ไม่มีอะไรค้าง */
export const countProblems = (problems: CheckProblem[]) =>
  (['fix', 'look'] as const)
    .map((level) => [level === 'fix' ? 'ควรแก้' : 'ดูอีกที', problems.filter((p) => p.level === level).length] as const)
    .filter(([, n]) => n)
    .map(([label, n]) => `${label} ${n} เรื่อง`)
    .join(' · ');

export const worstLevel = (problems: CheckProblem[] = []) => (problems.some((p) => p.level === 'fix') ? 'fix' : problems.length ? 'look' : 'ok');
