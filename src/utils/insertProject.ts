import type { MediaAsset, ProjectData, TimelineClip, Track } from '../types/editor';

export interface InsertPlan {
  clips: TimelineClip[];
  /** แทร็กทั้งหมดหลังแทรก (รวมแทร็กที่สร้างใหม่) */
  tracks: Track[];
  newAssets: MediaAsset[];
  /** ชื่อแทร็กวิดีโอที่ใช้วาง */
  videoTrackNames: string[];
  /** มีข้อความเดิมอยู่ใต้ insert ในช่วงเดียวกัน (จะถูกบัง) */
  coversText: boolean;
  /** คลิปที่ข้ามเพราะไม่พบไฟล์ */
  skipped: number;
}

interface Target {
  tracks: Track[];
  clips: TimelineClip[];
  assets: Record<string, MediaAsset>;
}

const EPS = 0.01;

/** ชื่อไฟล์เดิม ไม่นับเลขเวลาที่ระบบอัปโหลดเติมไว้ข้างหน้า */
const baseName = (name: string) => name.replace(/^\d{13}_/, '').trim().toLowerCase();

function findSameAsset(assets: Record<string, MediaAsset>, incoming: MediaAsset): MediaAsset | undefined {
  // ชื่อซ้ำแต่ขนาดต่างกัน = คนละไฟล์ ห้ามทับ asset ของโปรเจกต์หลัก
  return (
    assets[incoming.id] ||
    Object.values(assets).find(
      (a) =>
        a.path === incoming.path ||
        (a.mediaType === incoming.mediaType && a.size === incoming.size && baseName(a.name) === baseName(incoming.name))
    )
  );
}

/**
 * วางแผนแทรกโปรเจกต์ insert ลงโปรเจกต์หลักที่เวลา `at`
 * - ภาพ/วิดีโอลงใต้แทร็กข้อความที่แสดงอยู่ในช่วงนั้น ไม่ให้บังซับไตเติล
 * - วิดีโอลง V2 ขึ้นไป / เสียงลง A2 ขึ้นไป เฉพาะแทร็กที่ว่างตลอดช่วง ไม่ว่างก็สร้างแทร็กใหม่
 * - คงลำดับซ้อนและระยะห่างระหว่างชิ้นไว้ ไม่แก้คลิปเดิม
 * layer.above = ต้องอยู่เหนือแทร็กวิดีโอลำดับนี้ · layer.onTop(clip) = คลิปที่ต้องไม่ถูกบัง นอกจากข้อความ
 */
export function planProjectInsert(
  target: Target,
  insert: ProjectData,
  at: number,
  uid: (prefix: string) => string,
  layer: { above?: number; onTop?: (c: TimelineClip) => boolean } = {}
): InsertPlan {
  const usable = insert.clips.filter((c) => !c.assetId || insert.assets[c.assetId]);
  const plan: InsertPlan = {
    clips: [],
    tracks: target.tracks,
    newAssets: [],
    videoTrackNames: [],
    coversText: false,
    skipped: insert.clips.length - usable.length,
  };
  if (usable.length === 0) return plan;

  const assetIds = new Map<string, string>();
  for (const [oldId, asset] of Object.entries(insert.assets)) {
    const same = findSameAsset(target.assets, asset);
    if (!same) plan.newAssets.push(asset);
    assetIds.set(oldId, (same || asset).id);
  }

  const shift = Math.max(0, at) - Math.min(...usable.map((c) => c.startTime));
  const trackIds = new Map<string, string>();

  for (const type of ['video', 'audio'] as const) {
    let lastOrder = type === 'video' ? layer.above ?? 0 : 0; // 0 = V1/A1 เก็บไว้ให้ footage หลัก
    const sources = insert.tracks
      .filter((t) => t.type === type && usable.some((c) => c.trackId === t.id))
      .sort((a, b) => a.order - b.order);

    for (const source of sources) {
      const mine = usable.filter((c) => c.trackId === source.id);
      const start = Math.min(...mine.map((c) => c.startTime)) + shift;
      const end = Math.max(...mine.map((c) => c.startTime + c.duration)) + shift;
      const overlaps = (c: TimelineClip) => c.startTime < end - EPS && c.startTime + c.duration > start + EPS;
      const all = plan.tracks;

      // แทร็กข้อความล่างสุดในช่วงนี้ — insert ที่เป็นภาพต้องอยู่ต่ำกว่า
      const isFootage = type === 'video' && mine.some((c) => c.type !== 'text');
      const textOrders = isFootage
        ? target.clips
            .filter((c) => (c.type === 'text' || layer.onTop?.(c)) && overlaps(c))
            .map((c) => all.find((t) => t.id === c.trackId)?.order ?? Infinity)
        : [];
      const lowestText = Math.min(Infinity, ...textOrders);
      const ceiling = lowestText > lastOrder ? lowestText : Infinity;

      let dest = all
        .filter((t) => t.type === type && t.order > lastOrder && t.order < ceiling && !t.locked && !t.muted)
        .sort((a, b) => a.order - b.order)
        .find((t) => !target.clips.some((c) => c.trackId === t.id && overlaps(c)));
      if (!dest) {
        const letter = type === 'video' ? 'V' : 'A';
        const siblings = all.filter((t) => t.type === type);
        let num = siblings.length + 1;
        while (all.some((t) => t.name === `${letter}${num}`)) num += 1;
        const order = Number.isFinite(ceiling)
          ? ceiling
          : Math.max(lastOrder, ...siblings.map((t) => t.order)) + 1;
        const created: Track = {
          id: `${letter.toLowerCase()}${num}_${uid('tr').slice(-4)}`,
          name: `${letter}${num}`,
          type,
          order,
          muted: false,
          solo: false,
          locked: false,
        };
        dest = created;
        // แทรกกลาง: ดันแทร็กชนิดเดียวกันที่อยู่ตั้งแต่ตำแหน่งนี้ขึ้นไป 1 ชั้น
        const shifted = all.map((t) => (t.type === type && t.order >= order ? { ...t, order: t.order + 1 } : t));
        // Timeline แสดงแถวตามลำดับใน array: วิดีโอบน→ล่าง (V สูงก่อน) แล้วตามด้วยเสียง
        const below = type === 'video' ? shifted.findIndex((t) => t.type === 'audio' || t.order < order) : -1;
        shifted.splice(below < 0 ? shifted.length : below, 0, created);
        plan.tracks = shifted;
      }
      lastOrder = dest.order;
      trackIds.set(source.id, dest.id);

      if (type === 'video') {
        plan.videoTrackNames.push(dest.name);
        plan.coversText ||= Number.isFinite(lowestText) && ceiling === Infinity;
      }
    }
  }

  const mutedSources = new Set(insert.tracks.filter((t) => t.muted).map((t) => t.id));
  const linkIds = new Map<string, string>();
  for (const c of usable) {
    const trackId = trackIds.get(c.trackId);
    if (!trackId) {
      plan.skipped += 1;
      continue;
    }
    // aiTag ถูกตัดออก ไม่ให้ AI Local ของโปรเจกต์หลักลบ insert ทิ้งเมื่อรันซ้ำ
    const { aiTag: _aiTag, ...copy } = JSON.parse(JSON.stringify(c)) as TimelineClip;
    if (copy.linkId) {
      if (!linkIds.has(copy.linkId)) linkIds.set(copy.linkId, uid('lnk'));
      copy.linkId = linkIds.get(copy.linkId);
    }
    plan.clips.push({
      ...copy,
      id: uid(c.type === 'text' ? 'txt' : 'clip'),
      assetId: assetIds.get(c.assetId) ?? c.assetId,
      trackId,
      startTime: c.startTime + shift,
      enabled: c.enabled && !mutedSources.has(c.trackId),
    });
  }
  return plan;
}
