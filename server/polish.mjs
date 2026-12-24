// ============================================================
// ตกแต่งไทม์ไลน์ — เก็บงานตัดของผู้ใช้บน V1 ไว้ทั้งหมด แล้วเติม BGM / SFX / แฟลช / พาดหัว / CTA
// ไม่เปลี่ยนลำดับ ช่วงตัด ความเร็ว scale หรือตำแหน่งของคลิปบน V1
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_EFFECTS,
  SFX,
  FX_FLASH,
  aiStatus,
  aiWriteTexts,
  aiPickHookLine,
  transcribeAsset,
  ollamaUnload,
  sanitizeText,
  indexAssets,
  findAsset,
  pickBgm,
  closingText,
} from './autoDraft.mjs';
import { tracksUp } from './projectFile.mjs';

const r3 = (n) => Math.round(n * 1000) / 1000;
const MAX_SPEECH_SECONDS = 480;
const AI_MARKER_LABELS = new Set(['Hook 3 วิแรก', 'ภาพรวม + ใช้งานจริง', 'แกะกล่อง + วัสดุ', 'Hero + CTA', 'Hero ปิดท้าย', 'Hook', 'CTA', 'ปิดท้าย']);

let uidN = 0;
const uid = (p) => `${p}_${Date.now().toString(36)}_${(uidN += 1)}_${Math.random().toString(36).slice(2, 6)}`;

// คลิปที่ AI เคยใส่ไว้ (รันซ้ำแล้วแทนที่ ไม่ซ้อน)
function isAiGenerated(c, assets, nasAssetsDir) {
  const a = assets[c.assetId];
  if (a?.path && nasAssetsDir && a.path.startsWith(nasAssetsDir)) {
    const n = path.basename(a.path);
    if (c.aiTag === 'ai' || /^SFX_/i.test(n) || n === FX_FLASH) return true;
  }
  // แชตมักติดป้ายเดียวกันให้ฟุตเทจและเสียงพูดของผู้ใช้ด้วย จึงลบเฉพาะข้อความกับของจากคลัง
  if (c.aiTag === 'ai' && c.type === 'text') return true;
  if (c.type === 'text' && c.textStyle) {
    const t = c.textStyle;
    if (c.effects?.posY === -480 && String(t.color).toLowerCase() === '#ffdd00' && c.startTime < 0.05) return true;
  }
  return false;
}

const overlaps = (c, s, e) => c.startTime < e - 0.001 && c.startTime + c.duration > s + 0.001;

function pickTrack(tracks, clips, type, preferred, ranges) {
  const candidates = tracksUp(tracks, type)
    .slice(type === 'video' ? 1 : 0) // V1 เก็บไว้ให้งานตัดของผู้ใช้
    .filter((t) => !t.locked)
    .sort((a, b) => (b.name === preferred) - (a.name === preferred));
  for (const t of candidates) {
    const busy = clips.some((c) => c.trackId === t.id && ranges.some(([s, e]) => overlaps(c, s, e)));
    if (!busy) return t.id;
  }
  const order = Math.max(-1, ...tracks.filter((t) => t.type === type).map((t) => t.order)) + 1;
  const prefix = type === 'video' ? 'V' : 'A';
  let id = `${prefix.toLowerCase()}${order + 1}`;
  while (tracks.some((t) => t.id === id)) id = `${id}x`;
  tracks.push({ id, name: `${prefix}${order + 1}`, type, order, muted: false, solo: false, locked: false });
  return id;
}

export async function runPolish(opts, ctx, report = () => {}) {
  const {
    project,
    category = 'it',
    keepVoice = false,
    closeGaps = true,
    bgm: wantBgm = true,
    sfx: wantSfx = true,
    flash: wantFlash = false,
    texts: wantTexts = true,
    useAI = true,
    useSpeech = true,
    productName = '',
    notes = '',
    headline = '',
    cta = '',
    bannedWords = [],
  } = opts;
  const { probeMedia, cacheDir, nasAssetsDir, whisperBin, whisperModel } = ctx;
  const notesOut = [];
  if (!project || !Array.isArray(project.clips)) throw new Error('ไม่มีข้อมูลโปรเจกต์');

  const assets = { ...(project.assets || {}) };
  const tracks = (project.tracks || []).map((t) => ({ ...t }));
  let clips = project.clips.map((c) => ({ ...c, effects: { ...c.effects } }));
  const workDir = path.join(cacheDir, 'autodraft');
  fs.mkdirSync(workDir, { recursive: true });

  const v1Track = tracksUp(tracks, 'video')[0]?.id;
  const onV1 = (c) => c.trackId === v1Track;
  const v1 = clips
    .filter((c) => onV1(c) && (c.type === 'video' || c.type === 'image'))
    .sort((a, b) => a.startTime - b.startTime);
  if (v1.length === 0) throw new Error('ยังไม่มีคลิปบนแทร็ก V1 — วางและตัดคลิปก่อน แล้วค่อยกดตกแต่ง');

  // 1) ลบสิ่งที่ AI เคยใส่ (เพลง/SFX/แฟลช/พาดหัว/CTA) เพื่อแทนที่
  const before = clips.length;
  clips = clips.filter((c) => onV1(c) || !isAiGenerated(c, assets, nasAssetsDir));
  const removed = before - clips.length;
  if (removed) notesOut.push(`แทนที่ของเดิมที่ AI เคยใส่ ${removed} ชิ้น`);
  let markers = (project.markers || []).filter((m) => !AI_MARKER_LABELS.has(m.label));

  // 2) ปิดช่องว่างบน V1 (คลิปบนแทร็กอื่นที่เริ่มในช่วงคลิปนั้นจะเลื่อนตามไปด้วย)
  if (closeGaps) {
    report(5, 'ปิดช่องว่างบน V1...');
    let cursor = 0;
    let moved = 0;
    const v1Ids = new Set(v1.map((c) => c.id));
    const shifts = [];
    for (const c of v1) {
      const shift = r3(cursor - c.startTime);
      shifts.push({ from: c.startTime, to: c.startTime + c.duration, shift, linkId: c.linkId, id: c.id });
      cursor += c.duration;
    }
    clips = clips.map((c) => {
      if (v1Ids.has(c.id)) {
        const s = shifts.find((x) => x.id === c.id);
        if (Math.abs(s.shift) > 0.001) moved += 1;
        return { ...c, startTime: r3(c.startTime + s.shift) };
      }
      const s =
        (c.linkId && shifts.find((x) => x.linkId === c.linkId)) ||
        shifts.find((x) => c.startTime >= x.from - 0.001 && c.startTime < x.to - 0.001);
      return s && Math.abs(s.shift) > 0.001 ? { ...c, startTime: r3(Math.max(0, c.startTime + s.shift)) } : c;
    });
    markers = markers.map((m) => {
      const s = shifts.find((x) => m.time >= x.from && m.time < x.to);
      return s ? { ...m, time: r3(Math.max(0, m.time + s.shift)) } : m;
    });
    if (moved) notesOut.push(`ปิดช่องว่างบน V1 (เลื่อน ${moved} คลิป)`);
  }

  const v1Now = clips.filter(onV1).sort((a, b) => a.startTime - b.startTime);
  const total = r3(Math.max(...v1Now.map((c) => c.startTime + c.duration)));
  const cuts = v1Now.slice(1).map((c) => c.startTime).filter((t) => t > 0.3 && t < total - 0.3);

  // 3) เสียงพูดเดิม
  const v1Links = new Set(v1Now.map((c) => c.linkId).filter(Boolean));
  if (!keepVoice) {
    clips = clips.map((c) =>
      (onV1(c) && c.type === 'video') || (c.type === 'audio' && c.linkId && v1Links.has(c.linkId))
        ? { ...c, effects: { ...c.effects, muted: true } }
        : c
    );
    notesOut.push('ปิดเสียงต้นฉบับบน V1 (ใช้เพลงแทน)');
  }

  // 4) Assets จาก NAS
  report(12, 'ค้นหาเพลงและเอฟเฟกต์จาก NAS...');
  const index = indexAssets(nasAssetsDir);
  if (index.size === 0 && (wantBgm || wantSfx || wantFlash)) {
    notesOut.push('ไม่พบ NAS (/Volumes/Media_Library) — ข้ามเพลง/SFX/แฟลช');
  }
  const loadAsset = async (p) => {
    if (!p) return null;
    try {
      const a = await probeMedia(p);
      assets[a.id] = a;
      return a;
    } catch {
      return null;
    }
  };
  const add = (asset, trackId, start, dur, effects, extra = {}) => {
    if (!asset || dur <= 0.05) return;
    clips.push({
      id: uid(trackId),
      assetId: asset.id,
      type: asset.mediaType === 'audio' ? 'audio' : 'video',
      name: asset.name,
      trackId,
      startTime: r3(Math.max(0, start)),
      duration: r3(dur),
      sourceStart: 0,
      sourceDuration: asset.duration,
      enabled: true,
      effects: { ...DEFAULT_EFFECTS, ...effects },
      aiTag: 'ai',
      ...extra,
    });
  };

  // 5) BGM
  if (wantBgm && index.size) {
    const bgm = await loadAsset(pickBgm(category, index, nasAssetsDir, path.join(workDir, 'bgm-history.json')));
    if (bgm) {
      const tr = pickTrack(tracks, clips, 'audio', 'A2', [[0, total]]);
      const vol = keepVoice ? 18 : 40;
      add(bgm, tr, 0, Math.min(total, bgm.duration), { volume: vol, fadeIn: 0.8, fadeOut: 2.0 });
      notesOut.push(`BGM: ${path.basename(bgm.path)} (ระดับเสียง ${vol}%${keepVoice ? ' — ลดลงให้ฟังเสียงพูดชัด' : ''})`);
      if (bgm.duration < total) notesOut.push(`เพลงสั้นกว่าคลิป (${bgm.duration.toFixed(0)} วิ) — ช่วงท้ายจะไม่มีเพลง`);
    } else notesOut.push('ไม่พบไฟล์ BGM ในหมวดนี้');
  }

  // 6) SFX + แฟลชตอนตัด
  const ctaStart = r3(Math.max(0, total - Math.min(4.5, total / 3)));
  if (wantSfx && index.size) {
    const s = {};
    for (const [k, n] of Object.entries(SFX)) s[k] = await loadAsset(findAsset(index, nasAssetsDir, n));
    const events = [];
    if (s.impact) events.push({ a: s.impact, t: 0 });
    let last = -10;
    cuts.forEach((t, i) => {
      if (t - last < 1.5) return;
      const a = i % 2 === 0 ? s.pop : s.swoosh;
      if (a) {
        events.push({ a, t: Math.max(0, t - 0.15) });
        last = t;
      }
    });
    if (s.ding && wantTexts) events.push({ a: s.ding, t: ctaStart });
    events.sort((x, y) => x.t - y.t);
    const ranges = events.map((ev) => [ev.t, ev.t + 1.6]);
    const tr = pickTrack(tracks, clips, 'audio', 'A1', ranges);
    const vol = keepVoice ? 60 : 88;
    events.forEach((ev, i) => {
      const next = events[i + 1];
      add(ev.a, tr, ev.t, Math.min(ev.a.duration, 1.6, next ? next.t - ev.t : total - ev.t), { volume: vol });
    });
    if (events.length) notesOut.push(`SFX ${events.length} จุด`);
  }
  if (wantFlash && index.size && cuts.length) {
    const flash = await loadAsset(findAsset(index, nasAssetsDir, FX_FLASH));
    if (flash) {
      const ranges = cuts.map((t) => [t - 0.2, t + 0.25]);
      const tr = pickTrack(tracks, clips, 'video', 'V2', ranges);
      for (const t of cuts) add(flash, tr, t - 0.2, Math.min(0.45, flash.duration), { opacity: 55, muted: true });
      notesOut.push(`แฟลชตอนตัด ${cuts.length} จุด`);
    }
  }

  // 7) พาดหัว + ข้อความปิดท้าย
  if (wantTexts) {
    let headlineText = headline;
    let ctaText = cta;
    const st = useAI ? await aiStatus() : { ollama: false };
    const aiReady = useAI && st.ollama && st.modelInstalled;
    let aiUsed = false;

    if (!headlineText && aiReady && useSpeech && whisperBin && whisperModel) {
      // ถอดเสียงเฉพาะช่วงที่ผู้ใช้ตัดเก็บไว้บน V1
      const candidates = [];
      let budget = MAX_SPEECH_SECONDS;
      const seen = new Set();
      const vids = v1Now.filter((c) => c.type === 'video' && assets[c.assetId]?.hasAudio);
      for (let i = 0; i < vids.length && budget > 0; i++) {
        const c = vids[i];
        const a = assets[c.assetId];
        report(25 + Math.round((i / vids.length) * 40), `ถอดเสียงช่วงที่ตัดไว้ ${i + 1}/${vids.length}`);
        let segs = [];
        try {
          segs = await transcribeAsset(a, workDir, whisperBin, whisperModel);
        } catch {
          continue;
        }
        if (!seen.has(a.id)) {
          budget -= a.duration;
          seen.add(a.id);
        }
        const speed = c.effects?.speed || 1;
        const srcEnd = c.sourceStart + c.duration * speed;
        for (const sg of segs) {
          if (sg.from >= c.sourceStart - 0.2 && sg.to <= srcEnd + 0.5) candidates.push({ ...sg, assetId: a.id });
        }
      }
      if (candidates.length) {
        report(70, 'AI เลือกประโยคเด็ดเป็นพาดหัว...');
        try {
          const pickd = await aiPickHookLine(candidates.slice(0, 60), productName);
          if (pickd?.headline) {
            headlineText = pickd.headline;
            aiUsed = true;
            notesOut.push(`พาดหัวจากเสียงพูด: "${pickd.text.slice(0, 50)}"`);
          }
        } catch {}
      } else notesOut.push('ไม่พบเสียงพูดในช่วงที่ตัดไว้ — ให้ AI เขียนจากข้อมูลสินค้าแทน');
    }
    if ((!headlineText || !ctaText) && aiReady) {
      report(80, 'AI ร่างพาดหัวและข้อความปิดท้าย...');
      try {
        const t = await aiWriteTexts({ productName, notes });
        if (!headlineText) headlineText = t.headline || '';
        if (!ctaText) ctaText = closingText(t.closing);
        aiUsed = true;
      } catch {}
    }
    if (aiUsed) await ollamaUnload();
    if (useAI && !aiReady) notesOut.push('ไม่พบ Local AI ที่พร้อม — ใช้ข้อความมาตรฐาน');
    if (!headlineText) headlineText = productName ? `${productName} ดีจนต้องบอกต่อ!` : 'ของมันต้องมี! ดูก่อนซื้อ';
    headlineText = sanitizeText(headlineText, bannedWords);
    ctaText = sanitizeText(ctaText, bannedWords);

    const isVertical = (project.sequence?.height || 1920) > (project.sequence?.width || 1080);
    const hookEnd = Math.min(3, total);
    const tr = pickTrack(tracks, clips, 'video', 'V3', [
      [0, hookEnd],
      [ctaStart, total],
    ]);
    const text = (content, start, dur, posY, style) =>
      clips.push({
        id: uid('txt'),
        assetId: '',
        type: 'text',
        name: content.slice(0, 24),
        trackId: tr,
        startTime: r3(start),
        duration: r3(dur),
        sourceStart: 0,
        sourceDuration: 60,
        enabled: true,
        effects: { ...DEFAULT_EFFECTS, posX: 0, posY },
        textStyle: { content, fontWeight: 'bold', bgEnabled: true, ...style },
        aiTag: 'ai',
      });
    text(headlineText, 0, hookEnd, isVertical ? -480 : -300, { fontSize: isVertical ? 84 : 72, color: '#ffdd00', bgColor: '#000000' });
    if (total > 6 && ctaText) {
      text(ctaText, ctaStart, total - ctaStart, isVertical ? -120 : 380, {
        fontSize: isVertical ? 64 : 56,
        color: '#ffffff',
        bgColor: '#000000',
      });
    }
    markers.push({ id: uid('mk'), time: 0, label: 'Hook', color: '#ffdd00' });
    if (total > 6) markers.push({ id: uid('mk'), time: ctaStart, label: 'ปิดท้าย', color: '#81c784' });
  }

  report(97, 'จัดเรียงโปรเจกต์...');
  return {
    project: { ...project, tracks, clips, assets, markers },
    summary: { duration: total, cuts: cuts.length, notes: notesOut },
  };
}
