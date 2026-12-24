// ============================================================
// Auto Draft — สร้างไทม์ไลน์คลิปรีวิว Affiliate 9:16 อัตโนมัติ
// โครงสร้าง/กฎทั้งหมดมาจาก skill "affiliate-review-edit" (เขียนเป็นโค้ดตรงๆ)
// Local AI (Ollama) ใช้แค่ 2 อย่าง: ให้คะแนนช็อต + ร่างข้อความ — ถ้าไม่มี Ollama ก็ยังทำงานได้
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
export const OLLAMA_MODEL = process.env.CUTPRO_AI_MODEL || 'gemma3:4b';

const MAX_FRAMES_TOTAL = 40;

export const BGM_BY_CATEGORY = {
  it: [
    '00_Universal_Neutral/The_Next_Update.mp3',
    '00_Universal_Neutral/BGM_Chill_Tech_Review.mp3',
    '06_Dynamic_Energy_Beats/ขอแนว edm.mp3',
    '00_Universal_Neutral/Poppers_and_Prosecco.mp3',
  ],
  car: [
    '06_Dynamic_Energy_Beats/Precision_Drive.mp3',
    '06_Dynamic_Energy_Beats/ขอเบสหนัก.mp3',
    '06_Dynamic_Energy_Beats/ขอเพลงใหม่ เน้นอารมณ์ตื่นเต้น.mp3',
    '06_Dynamic_Energy_Beats/rock.mp3',
  ],
  home: [
    '02_Upbeat_Fun/Everything_In_Place.mp3',
    '02_Upbeat_Fun/Wholesome.mp3',
    '01_Chill_Acoustic/Clean_Soul.mp3',
    '01_Chill_Acoustic/Summer_Day.mp3',
  ],
};

export const SFX = {
  impact: 'SFX_04_Impact_Zoom.wav',
  pop: 'SFX_01_Pop_Whoosh.wav',
  swoosh: 'SFX_02_Fast_Swoosh.wav',
  shimmer: 'SFX_03_Metallic_Shimmer.wav',
  ding: 'SFX_05_Ding_CTA.wav',
};
export const FX_FLASH = 'FX_Light_Flash.mp4';

export const DEFAULT_EFFECTS = {
  posX: 0, posY: 0, scale: 100, rotation: 0, opacity: 100, speed: 1,
  brightness: 100, contrast: 100, saturation: 100, hue: 0, volume: 100,
  fadeIn: 0, fadeOut: 0, muted: false,
};

const TRACKS = [
  { id: 'v3', name: 'V3', type: 'video', order: 2, muted: false, solo: false, locked: false },
  { id: 'v2', name: 'V2', type: 'video', order: 1, muted: false, solo: false, locked: false },
  { id: 'v1', name: 'V1', type: 'video', order: 0, muted: false, solo: false, locked: false },
  { id: 'a1', name: 'A1', type: 'audio', order: 0, muted: false, solo: false, locked: false },
  { id: 'a2', name: 'A2', type: 'audio', order: 1, muted: false, solo: false, locked: false },
];

let uidCounter = 0;
function uid(prefix) {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}_${Math.random().toString(36).slice(2, 6)}`;
}
const r3 = (n) => Math.round(n * 1000) / 1000;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------
// Ollama helpers
// ------------------------------------------------------------
async function ollamaFetch(endpoint, body, timeoutMs, stop) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${OLLAMA_URL}${endpoint}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: stop ? AbortSignal.any([ctrl.signal, stop]) : ctrl.signal,
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function aiStatus() {
  try {
    const tags = await ollamaFetch('/api/tags', null, 1500);
    const names = (tags.models || []).map((m) => m.name);
    const base = OLLAMA_MODEL.includes(':') ? OLLAMA_MODEL : `${OLLAMA_MODEL}:latest`;
    return { ollama: true, model: OLLAMA_MODEL, modelInstalled: names.includes(base), installed: names };
  } catch {
    return { ollama: false, model: OLLAMA_MODEL, modelInstalled: false, installed: [] };
  }
}

function parseJsonLoose(text) {
  try {
    return JSON.parse(text);
  } catch {
    const m = String(text || '').match(/\{[\s\S]*\}/);
    if (m) {
      try { return JSON.parse(m[0]); } catch {}
    }
  }
  return null;
}

async function aiScoreFrame(jpgPath) {
  const image = fs.readFileSync(jpgPath).toString('base64');
  const prompt =
    'You are choosing shots for a 25-second vertical product review video. ' +
    'Look at this frame and reply with JSON only: ' +
    '{"score": 0-10 (how eye-catching and sharp it is), ' +
    '"kind": "usage" (product installed or being used), "closeup" (product detail/material close-up), ' +
    '"unboxing" (package, box, parts, hands opening), or "other", ' +
    '"hook": true if this frame would stop someone scrolling in the first 3 seconds}';
  const out = await ollamaFetch(
    '/api/generate',
    {
      model: OLLAMA_MODEL,
      prompt,
      images: [image],
      stream: false,
      format: 'json',
      keep_alive: '2m',
      options: { temperature: 0.1, num_predict: 80 },
    },
    90000
  );
  const j = parseJsonLoose(out.response) || {};
  const kinds = ['usage', 'closeup', 'unboxing', 'other'];
  return {
    score: clamp(Number(j.score) || 0, 0, 10),
    kind: kinds.includes(j.kind) ? j.kind : 'other',
    hook: j.hook === true || j.hook === 'true',
  };
}

/** ถามเรื่องภาพหนึ่งภาพ (base64) ได้คำตอบเป็นข้อความ · stop = AbortSignal สำหรับเลิกกลางคัน */
export async function aiDescribe(prompt, image, stop) {
  const out = await ollamaFetch(
    '/api/generate',
    { model: OLLAMA_MODEL, prompt, images: [image], stream: false, keep_alive: '1m', options: { temperature: 0, num_predict: 90 } },
    90000,
    stop
  );
  return String(out.response || '').trim();
}

export async function aiWriteTexts({ productName, notes }) {
  const prompt =
    'คุณเป็นนักเขียนแคปชันคลิปรีวิวสินค้าสั้นภาษาไทย ตอบเป็น JSON เท่านั้น ในรูปแบบ ' +
    '{"headline": "...", "closing": "...", "caption": "..."}\n' +
    'กฎ: ห้ามใส่ตัวเลขราคาเด็ดขาด ห้ามใส่ชื่อแบรนด์ ใช้คำเรียกสินค้าแบบทั่วไป ไม่แต่งสเปกเอง ' +
    'ใช้น้ำเสียงผู้ชายเป็นกันเอง ลงท้ายด้วย "ครับ" (ห้ามใช้ ค่ะ/คะ/จ้า/นะคะ)\n' +
    '- headline: พาดหัว 3 วินาทีแรก ดึงความสนใจ ไม่เกิน 22 ตัวอักษร\n' +
    '- closing: สรุปความรู้สึกหลังใช้งานจริงแบบเรียบง่าย ไม่เกิน 30 ตัวอักษร ห้ามชวนซื้อ ห้ามพูดถึงตะกร้า ราคา โปร หรือลิงก์\n' +
    '- caption: แคปชัน TikTok/Reels 2-3 บรรทัด ปิดท้ายด้วยแฮชแท็กภาษาไทย 4-6 อัน\n' +
    `สินค้า: ${productName || 'สินค้าในคลิป'}\n` +
    (notes ? `จุดเด่น: ${notes}\n` : '');
  const out = await ollamaFetch(
    '/api/generate',
    {
      model: OLLAMA_MODEL,
      prompt,
      stream: false,
      format: 'json',
      keep_alive: '1m',
      options: { temperature: 0.7, num_predict: 400 },
    },
    120000
  );
  return parseJsonLoose(out.response) || {};
}

export async function aiGenerateJson(prompt, { temperature = 0.6, numPredict = 900, timeoutMs = 180000 } = {}) {
  const out = await ollamaFetch(
    '/api/generate',
    {
      model: OLLAMA_MODEL,
      prompt,
      stream: false,
      format: 'json',
      keep_alive: '1m',
      options: { temperature, num_predict: numPredict },
    },
    timeoutMs
  );
  return parseJsonLoose(out.response) || {};
}

// ------------------------------------------------------------
// Speech → Hook (Whisper ถอดเสียง แล้วให้ AI เลือกประโยคเด็ด)
// ------------------------------------------------------------
const MAX_SPEECH_SECONDS = 480;

export async function transcribeAsset(asset, workDir, whisperBin, whisperModel) {
  const cachePath = path.join(workDir, `${asset.id}.transcript.json`);
  if (fs.existsSync(cachePath)) {
    try { return JSON.parse(fs.readFileSync(cachePath, 'utf8')); } catch {}
  }
  const wav = path.join(workDir, `${asset.id}.wav`);
  const outBase = path.join(workDir, `${asset.id}_whisper`);
  try {
    await execFileAsync('ffmpeg', ['-v', 'error', '-y', '-i', asset.path, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
    await execFileAsync(whisperBin, ['-m', whisperModel, '-l', 'th', '-oj', '-of', outBase, wav], {
      maxBuffer: 64 * 1024 * 1024,
    });
    const j = JSON.parse(fs.readFileSync(`${outBase}.json`, 'utf8'));
    const segs = (j.transcription || [])
      .map((s) => ({
        from: r3((s.offsets?.from || 0) / 1000),
        to: r3((s.offsets?.to || 0) / 1000),
        text: String(s.text || '').trim(),
      }))
      .filter((s) => s.text.replace(/[\s\[\]()♪*.…-]/g, '').length >= 4 && !/^[\[(].*[\])]$/.test(s.text));
    fs.writeFileSync(cachePath, JSON.stringify(segs));
    return segs;
  } finally {
    for (const f of [wav, `${outBase}.json`]) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
}

export async function aiPickHookLine(candidates, productName) {
  const list = candidates
    .map((c, i) => `[${i}] ${c.text.slice(0, 90)}`)
    .join('\n');
  const prompt =
    'นี่คือประโยคที่พูดในคลิปรีวิวสินค้า เลือก 1 ประโยคที่เหมาะเป็น Hook 3 วินาทีแรกที่สุด ' +
    '(บอกปัญหาที่คนเจอ / จุดเด่นที่ว้าว / ผลลัพธ์ชัดเจน) แล้วเขียนพาดหัวภาษาไทยไม่เกิน 22 ตัวอักษรจากประโยคนั้น ' +
    'ห้ามมีราคาและชื่อแบรนด์ ตอบ JSON เท่านั้น: {"index": <เลข>, "headline": "..."}\n' +
    `สินค้า: ${productName || 'สินค้าในคลิป'}\n${list}`;
  const j = await aiGenerateJson(prompt, { temperature: 0.3, numPredict: 120, timeoutMs: 120000 });
  const idx = Number(j.index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= candidates.length) return null;
  return { ...candidates[idx], headline: String(j.headline || '').trim() };
}

export async function ollamaUnload() {
  try {
    await ollamaFetch('/api/generate', { model: OLLAMA_MODEL, keep_alive: 0 }, 5000);
  } catch {}
}

// กฎ "ห้ามราคา / ห้ามชื่อแบรนด์" บังคับด้วยโค้ด ไม่เชื่อโมเดลอย่างเดียว
// กฎคลิปรีวิว (skill affiliate-review-edit บน NAS): ท้ายคลิปห้ามชวนกดตะกร้าหรือเร่งขาย
const SALES_WORDS = /ตะกร้า|สั่งซื้อ|สั่งเลย|กดสั่ง|กดซื้อ|กดเลย|ซื้อเลย|รีบ|(?<!ทาง)ด่วน|ราคา|ส่วนลด|ลดราคา|โปร(?!่|แกรม|เจ|ตีน|ไฟล์|เซส)|พิกัด|ลิงก์|ลิ้งก์|จำนวนจำกัด|🛒|👇/;

/** ข้อความปิดท้ายที่ AI ร่าง: ถ้าหลุดเป็นข้อความขาย ให้เว้นว่าง (ปล่อยภาพคลีน) */
export function closingText(text) {
  const s = String(text || '').trim();
  return SALES_WORDS.test(s) ? '' : s;
}

export function sanitizeText(text, bannedWords = []) {
  let s = String(text || '');
  s = s.replace(/(฿|THB)\s*\d[\d,.]*/gi, '');
  s = s.replace(/\d[\d,.]*\s*(บาท|฿|THB|baht|\.-)/gi, '');
  s = s.replace(/ราคา(เพียง|แค่|พิเศษ|ถูก)?\s*\d[\d,.]*/g, 'ราคาดี');
  for (const w of bannedWords) {
    const word = String(w || '').trim();
    if (!word) continue;
    s = s.split(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')).join('');
  }
  return s.replace(/[ \t]{2,}/g, ' ').replace(/^\s+|\s+$/g, '');
}

// ------------------------------------------------------------
// NAS asset lookup
// ------------------------------------------------------------
export function indexAssets(rootDir, maxDepth = 5, maxFiles = 8000) {
  const map = new Map();
  if (!rootDir || !fs.existsSync(rootDir)) return map;
  let count = 0;
  const walk = (dir, depth) => {
    if (depth > maxDepth || count > maxFiles) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else {
        count += 1;
        const key = e.name.normalize('NFC').toLowerCase();
        if (!map.has(key)) map.set(key, full);
      }
    }
  };
  walk(rootDir, 0);
  return map;
}

export function findAsset(index, nasDir, relOrName) {
  const direct = path.join(nasDir, 'Music & SFX', relOrName);
  if (fs.existsSync(direct)) return direct;
  return index.get(path.basename(relOrName).normalize('NFC').toLowerCase()) || null;
}

export function pickBgm(category, index, nasDir, historyFile) {
  const list = BGM_BY_CATEGORY[category] || BGM_BY_CATEGORY.it;
  let history = [];
  try { history = JSON.parse(fs.readFileSync(historyFile, 'utf8')); } catch {}
  const available = list.map((rel) => findAsset(index, nasDir, rel)).filter(Boolean);
  if (available.length === 0) return null;
  const fresh = available.find((p) => !history.includes(p));
  const chosen = fresh || available.sort((a, b) => history.indexOf(a) - history.indexOf(b))[0];
  const next = [chosen, ...history.filter((p) => p !== chosen)].slice(0, 6);
  try { fs.writeFileSync(historyFile, JSON.stringify(next, null, 2)); } catch {}
  return chosen;
}

// ------------------------------------------------------------
// Frame sampling
// ------------------------------------------------------------
async function sampleFrames(asset, outDir, perClip) {
  const frames = [];
  const dur = asset.duration;
  for (let i = 0; i < perClip; i++) {
    const t = r3(((i + 0.5) * dur) / perClip);
    const out = path.join(outDir, `${asset.id}_${i}.jpg`);
    if (!fs.existsSync(out)) {
      try {
        await execFileAsync('ffmpeg', [
          '-v', 'error', '-ss', String(t), '-i', asset.path,
          '-frames:v', '1', '-vf', 'scale=384:-2', '-q:v', '5', '-y', out,
        ]);
      } catch {
        continue;
      }
    }
    if (fs.existsSync(out)) frames.push({ assetId: asset.id, t, jpg: out });
  }
  return frames;
}

// ถ้าไม่มี AI: เดาจากลำดับการถ่าย (ปกติถ่ายแกะกล่องก่อน → ติดตั้ง/ใช้งานทีหลัง)
function heuristicScore(frames, videoAssets) {
  const order = new Map(videoAssets.map((a, i) => [a.id, i]));
  const total = videoAssets.length;
  return frames.map((f) => {
    const pos = total > 1 ? order.get(f.assetId) / (total - 1) : 1;
    const isLastClip = order.get(f.assetId) === total - 1;
    return {
      ...f,
      score: r3(4 + pos * 5),
      kind: pos < 0.3 ? 'unboxing' : isLastClip ? 'closeup' : 'usage',
      hook: pos >= 0.6,
    };
  });
}

// Crop เต็มเฟรม: CutPro วางภาพแบบ contain → คูณ scale ให้เป็น cover แล้วส่วนเกินถูกตัดตรงกลาง
const SEQ_W = 1080;
const SEQ_H = 1920;
function fillFactor(asset) {
  if (!asset?.width || !asset?.height) return 1;
  const fit = Math.min(SEQ_W / asset.width, SEQ_H / asset.height);
  const fill = Math.max(SEQ_W / asset.width, SEQ_H / asset.height);
  return fill / fit;
}
function isLowResCrop(asset) {
  if (!asset?.width || !asset?.height) return false;
  return Math.max(SEQ_W / asset.width, SEQ_H / asset.height) > 1.1;
}

// ------------------------------------------------------------
// Main builder
// ------------------------------------------------------------
export async function buildAutoDraft(opts, ctx, report = () => {}) {
  const {
    assetPaths = [],
    productName = '',
    headline = '',
    cta = '',
    notes = '',
    category = 'it',
    useAI = true,
    bannedWords = [],
    useSpeech = false,
    autoCrop = true,
    pace = 'normal',
  } = opts;
  const { probeMedia, cacheDir, nasAssetsDir, whisperBin, whisperModel } = ctx;
  const notesOut = [];

  const workDir = path.join(cacheDir, 'autodraft');
  fs.mkdirSync(workDir, { recursive: true });

  // 1) Probe footage
  report(3, 'กำลังอ่านไฟล์ฟุตเทจ...');
  const videoAssets = [];
  for (const p of assetPaths) {
    if (typeof p !== 'string' || !fs.existsSync(p)) continue;
    const a = await probeMedia(p);
    if (a.mediaType === 'video' && a.duration >= 0.8) videoAssets.push(a);
  }
  if (videoAssets.length === 0) throw new Error('ไม่พบไฟล์วิดีโอที่ใช้ได้ใน Project Bin');

  // 2) Sample frames
  const perClip = clamp(Math.floor(MAX_FRAMES_TOTAL / videoAssets.length), 2, 5);
  let frames = [];
  for (let i = 0; i < videoAssets.length; i++) {
    report(5 + Math.round((i / videoAssets.length) * 15), `ดึงภาพตัวอย่าง ${i + 1}/${videoAssets.length}`);
    frames.push(...(await sampleFrames(videoAssets[i], workDir, perClip)));
  }

  // 3) Score frames (AI or heuristic)
  const status = useAI ? await aiStatus() : { ollama: false };
  let aiUsed = false;
  if (useAI && status.ollama && status.modelInstalled) {
    const scored = [];
    let failures = 0;
    for (let i = 0; i < frames.length; i++) {
      report(20 + Math.round((i / frames.length) * 54), `AI ให้คะแนนช็อต ${i + 1}/${frames.length}`);
      try {
        scored.push({ ...frames[i], ...(await aiScoreFrame(frames[i].jpg)) });
      } catch {
        failures += 1;
        scored.push({ ...frames[i], ...heuristicScore([frames[i]], videoAssets)[0] });
      }
    }
    frames = scored;
    aiUsed = failures < frames.length;
    if (failures) notesOut.push(`AI ให้คะแนนไม่สำเร็จ ${failures} ภาพ (ใช้การเดาจากลำดับแทน)`);
  } else {
    frames = heuristicScore(frames, videoAssets);
    if (useAI) {
      notesOut.push(
        status.ollama
          ? `ยังไม่ได้ติดตั้งโมเดล ${OLLAMA_MODEL} ใน Ollama — ใช้การเดาจากลำดับไฟล์แทน`
          : 'ไม่พบ Ollama ที่ทำงานอยู่ — ใช้การเดาจากลำดับไฟล์แทน (รัน Setup_Local_AI.command ก่อน)'
      );
    } else {
      notesOut.push('ปิด AI ไว้ — เลือกช็อตจากลำดับไฟล์ (แกะกล่องก่อน ใช้งานจริงทีหลัง)');
    }
  }

  // 3b) Speech hook
  let speechHook = null;
  if (useSpeech) {
    const aiReady = status.ollama && status.modelInstalled;
    if (!whisperBin || !whisperModel) {
      notesOut.push('ข้ามการหา Hook จากเสียงพูด: ไม่พบ whisper-cli หรือโมเดล Whisper');
    } else if (!aiReady) {
      notesOut.push('ข้ามการหา Hook จากเสียงพูด: ต้องใช้ Local AI (Ollama)');
    } else {
      const candidates = [];
      let budget = MAX_SPEECH_SECONDS;
      const withAudio = videoAssets.filter((a) => a.hasAudio);
      for (let i = 0; i < withAudio.length && budget > 0; i++) {
        const a = withAudio[i];
        report(76 + Math.round((i / withAudio.length) * 6), `ถอดเสียงหา Hook ${i + 1}/${withAudio.length}`);
        try {
          const segs = await transcribeAsset(a, workDir, whisperBin, whisperModel);
          for (const sg of segs) candidates.push({ assetId: a.id, ...sg });
        } catch {
          notesOut.push(`ถอดเสียงไม่สำเร็จ: ${a.name}`);
        }
        budget -= a.duration;
      }
      if (candidates.length === 0) {
        notesOut.push('ไม่พบเสียงพูดในฟุตเทจ — เลือก Hook จากภาพแทน');
      } else {
        report(83, 'AI เลือกประโยคเด็ดสำหรับ Hook...');
        try {
          speechHook = await aiPickHookLine(candidates.slice(0, 60), productName);
        } catch {}
        if (speechHook) notesOut.push(`Hook จากเสียงพูด: "${speechHook.text.slice(0, 60)}"`);
        else notesOut.push('AI เลือกประโยค Hook ไม่สำเร็จ — ใช้ภาพแทน');
      }
    }
  }

  // 4) Pick shots per section
  const assetById = Object.fromEntries(videoAssets.map((a) => [a.id, a]));
  const used = []; // { assetId, t }
  const isFree = (f) => !used.some((u) => u.assetId === f.assetId && Math.abs(u.t - f.t) < 1.5);
  let lastAssetId = null;
  const pick = (kinds, preferHook = false) => {
    const pool = frames.filter(isFree);
    if (pool.length === 0) return null;
    const rank = (f) =>
      (kinds.includes(f.kind) ? (kinds.length - kinds.indexOf(f.kind)) * 10 : 0) +
      (preferHook && f.hook ? 15 : 0) +
      f.score -
      (f.assetId === lastAssetId ? 3 : 0);
    pool.sort((a, b) => rank(b) - rank(a));
    const chosen = pool[0];
    used.push({ assetId: chosen.assetId, t: chosen.t });
    lastAssetId = chosen.assetId;
    return chosen;
  };

  const maxFps = Math.max(...videoAssets.map((a) => a.fps || 30));
  const heroSpeed = maxFps >= 50 ? 0.8 : 0.9;
  // จังหวะตัด: จำนวนช็อตต่อช่วง (ความยาวรวมคงที่ ~25 วิ)
  const PACES = {
    fast: { usage: 4, unbox: 4, unboxSpeed: 1.25, flashEvery: 1 },
    normal: { usage: 3, unbox: 3, unboxSpeed: 1.15, flashEvery: 1 },
    slow: { usage: 2, unbox: 2, unboxSpeed: 1, flashEvery: 2 },
  };
  const P = PACES[pace] || PACES.normal;
  const sections = [
    { key: 'hook', label: 'Hook 3 วิแรก', color: '#ffdd00', budget: 3.0, each: 3.0, speed: 1, kinds: ['usage', 'closeup'], hook: true },
    { key: 'usage', label: 'ภาพรวม + ใช้งานจริง', color: '#4fc3f7', budget: 9.0, each: 9.0 / P.usage, speed: 1, kinds: ['usage', 'closeup'] },
    { key: 'unbox', label: 'แกะกล่อง + วัสดุ', color: '#ba68c8', budget: 6.5, each: 6.5 / P.unbox, speed: P.unboxSpeed, kinds: ['unboxing', 'closeup', 'other'] },
    { key: 'hero', label: 'Hero ปิดท้าย', color: '#81c784', budget: 6.5, each: 3.25, speed: heroSpeed, kinds: ['closeup', 'usage'] },
  ];

  const clips = [];
  const markers = [];
  const croppedAssets = new Set();
  const cuts = []; // { time, section }
  let cursor = 0;

  for (const sec of sections) {
    const secStart = cursor;
    markers.push({ id: uid('mk'), time: r3(secStart), label: sec.label, color: sec.color });
    let remaining = sec.budget;
    while (remaining > 0.3) {
      let f;
      if (sec.key === 'hook' && speechHook && assetById[speechHook.assetId]) {
        f = { assetId: speechHook.assetId, t: r3(speechHook.from + Math.min(sec.each, remaining) / 2) };
        used.push({ assetId: f.assetId, t: f.t });
        lastAssetId = f.assetId;
        speechHook.used = true;
      } else {
        f = pick(sec.kinds, !!sec.hook);
      }
      if (!f) break;
      const asset = assetById[f.assetId];
      let tlDur = Math.min(sec.each, remaining);
      let srcDur = tlDur * sec.speed;
      if (srcDur > asset.duration) {
        srcDur = asset.duration;
        tlDur = srcDur / sec.speed;
      }
      const sourceStart = clamp(f.t - srcDur / 2, 0, Math.max(0, asset.duration - srcDur));
      const effects = { ...DEFAULT_EFFECTS, speed: sec.speed, muted: true };
      if (asset.isHdr) Object.assign(effects, { brightness: 113, contrast: 111, saturation: 113 });
      const clip = {
        id: uid('clip'),
        assetId: asset.id,
        type: 'video',
        name: asset.name,
        trackId: 'v1',
        startTime: r3(cursor),
        duration: r3(tlDur),
        sourceStart: r3(sourceStart),
        sourceDuration: asset.duration,
        enabled: true,
        effects,
      };
      const crop = autoCrop ? fillFactor(asset) : 1;
      const cropMul = crop > 1.01 ? crop : 1;
      const sc = (v) => Math.min(400, Math.round(v * cropMul));
      clip.effects.scale = sc(100);
      if (sec.key === 'hook') {
        clip.keyframes = { scale: [{ time: 0, value: sc(108) }, { time: r3(tlDur), value: sc(115) }] };
        clip.effects.scale = sc(108);
      }
      if (cropMul > 1) croppedAssets.add(asset.id);
      clips.push(clip);
      if (cursor > 0.01) cuts.push({ time: r3(cursor), section: sec.key });
      cursor += tlDur;
      remaining -= tlDur;
    }
    if (cursor - secStart < 0.01) markers.pop();
  }
  const total = r3(cursor);
  if (croppedAssets.size) {
    notesOut.push(`Crop เต็มเฟรม ${croppedAssets.size} ไฟล์ (สัดส่วนไม่ใช่ 9:16 — เลื่อน posX ได้ถ้าสินค้าอยู่ริมภาพ)`);
    const low = [...croppedAssets].map((id) => assetById[id]).filter(isLowResCrop);
    if (low.length) {
      notesOut.push(
        `ความละเอียดต่ำเมื่อ crop (ภาพอาจเบลอ): ${low.map((a) => `${a.name} ${a.width}×${a.height}`).join(', ')} — แนะนำถ่าย 4K หรือแนวตั้ง`
      );
    }
  }
  if (total < 3) throw new Error('ฟุตเทจสั้นเกินไปสำหรับสร้างคลิป');
  if (total < 20) notesOut.push(`ฟุตเทจมีไม่พอ ได้คลิปยาว ${total.toFixed(1)} วินาที (เป้าหมาย 20–25 วินาที)`);

  // 5) NAS assets: FX, SFX, BGM
  report(78, 'ค้นหาเพลงและเอฟเฟกต์จาก NAS...');
  const extraAssets = {};
  const index = indexAssets(nasAssetsDir);
  if (index.size === 0) notesOut.push('ไม่พบ NAS (/Volumes/Media_Library) — ข้ามการใส่ BGM/SFX/FX');
  const loadAsset = async (p) => {
    if (!p) return null;
    try {
      const a = await probeMedia(p);
      extraAssets[a.id] = a;
      return a;
    } catch {
      return null;
    }
  };

  const flash = await loadAsset(index.size ? findAsset(index, nasAssetsDir, FX_FLASH) : null);
  const sfx = {};
  for (const [k, name] of Object.entries(SFX)) {
    sfx[k] = await loadAsset(index.size ? findAsset(index, nasAssetsDir, name) : null);
  }
  const bgmPath = index.size ? pickBgm(category, index, nasAssetsDir, path.join(workDir, 'bgm-history.json')) : null;
  const bgm = await loadAsset(bgmPath);

  const addClip = (asset, trackId, start, dur, effects, name) => {
    if (!asset || dur <= 0.05) return;
    clips.push({
      id: uid(trackId),
      assetId: asset.id,
      type: asset.mediaType === 'audio' ? 'audio' : 'video',
      name: name || asset.name,
      trackId,
      startTime: r3(Math.max(0, start)),
      duration: r3(dur),
      sourceStart: 0,
      sourceDuration: asset.duration,
      enabled: true,
      effects: { ...DEFAULT_EFFECTS, ...effects },
      aiTag: 'ai',
    });
  };

  // Flash + whoosh across cuts in Hook/ใช้งานจริง (≤ 12 วิ)
  const earlyCuts = cuts.filter((c, i, arr) => c.section === 'usage' && arr.filter((x) => x.section === 'usage').indexOf(c) % P.flashEvery === 0);
  if (flash) {
    for (const c of earlyCuts) {
      addClip(flash, 'v2', c.time - 0.2, Math.min(0.45, flash.duration), { opacity: 55, muted: true });
    }
  } else if (index.size) notesOut.push(`ไม่พบ ${FX_FLASH} ใน 03_Assets`);

  // SFX on A1 (เรียงเวลาและไม่ให้ทับกัน)
  const sfxEvents = [];
  const ctaStart = r3(Math.max(0, total - 4.5));
  if (sfx.impact) sfxEvents.push({ a: sfx.impact, t: 0 });
  earlyCuts.forEach((c, i) => {
    const a = i % 2 === 0 ? sfx.pop : sfx.swoosh;
    if (a) sfxEvents.push({ a, t: Math.max(0, c.time - 0.15) });
  });
  const unboxStart = markers.find((m) => m.label === 'แกะกล่อง + วัสดุ');
  if (sfx.shimmer && unboxStart) sfxEvents.push({ a: sfx.shimmer, t: unboxStart.time });
  if (sfx.ding) sfxEvents.push({ a: sfx.ding, t: ctaStart });
  sfxEvents.sort((x, y) => x.t - y.t);
  sfxEvents.forEach((ev, i) => {
    const next = sfxEvents[i + 1];
    const maxDur = Math.min(ev.a.duration, 1.6, next ? next.t - ev.t : total - ev.t);
    addClip(ev.a, 'a1', ev.t, maxDur, { volume: 88 });
  });
  const missingSfx = Object.entries(SFX).filter(([k]) => !sfx[k]).map(([, n]) => n);
  if (index.size && missingSfx.length) notesOut.push(`ไม่พบ SFX: ${missingSfx.join(', ')}`);

  // BGM on A2
  if (bgm) {
    addClip(bgm, 'a2', 0, Math.min(total, bgm.duration), { volume: 40, fadeIn: 0.8, fadeOut: 2.0 });
    notesOut.push(`BGM: ${path.basename(bgm.path)}`);
  } else if (index.size) notesOut.push('ไม่พบไฟล์ BGM ตามรายการในหมวดนี้');

  // 6) Texts
  let headlineText = headline;
  let ctaText = cta;
  let captionDraft = '';
  if (useAI && status.ollama && status.modelInstalled) {
    report(85, 'AI ร่างพาดหัวและแคปชัน...');
    try {
      const t = await aiWriteTexts({ productName, notes });
      if (!headlineText) headlineText = t.headline || '';
      if (!ctaText) ctaText = closingText(t.closing);
      captionDraft = t.caption || '';
    } catch {
      notesOut.push('AI ร่างข้อความไม่สำเร็จ — ใช้ข้อความมาตรฐานแทน');
    }
  }
  if (!headline && speechHook?.headline) headlineText = speechHook.headline;
  if (!headlineText) headlineText = productName ? `${productName} ดีจนต้องบอกต่อ!` : 'ของมันต้องมี! ดูก่อนซื้อ';
  headlineText = sanitizeText(headlineText, bannedWords);
  ctaText = sanitizeText(ctaText, bannedWords);
  captionDraft = sanitizeText(captionDraft, bannedWords);

  const textClip = (content, start, dur, posY, style) => ({
    id: uid('txt'),
    assetId: '',
    type: 'text',
    name: content.slice(0, 24),
    trackId: 'v3',
    startTime: r3(start),
    duration: r3(dur),
    sourceStart: 0,
    sourceDuration: 60,
    enabled: true,
    effects: { ...DEFAULT_EFFECTS, posX: 0, posY },
    textStyle: { content, fontWeight: 'bold', bgEnabled: true, ...style },
    aiTag: 'ai',
  });
  clips.push(textClip(headlineText, 0, Math.min(3.0, total), -480, { fontSize: 84, color: '#ffdd00', bgColor: '#000000' }));
  if (ctaText) clips.push(textClip(ctaText, ctaStart, total - ctaStart, -120, { fontSize: 64, color: '#ffffff', bgColor: '#000000' }));

  if (aiUsed) await ollamaUnload();
  report(97, 'จัดเรียงโปรเจกต์...');

  const assets = { ...Object.fromEntries(videoAssets.map((a) => [a.id, a])), ...extraAssets };
  const project = {
    version: 1,
    sequence: { name: productName ? `AutoDraft_${productName}_9x16` : 'AutoDraft_9x16', width: 1080, height: 1920, fps: 30 },
    tracks: TRACKS.map((t) => ({ ...t })),
    clips,
    assets,
    markers,
    inPoint: null,
    outPoint: null,
  };

  return {
    project,
    captionDraft,
    summary: {
      duration: total,
      shots: clips.filter((c) => c.trackId === 'v1').length,
      aiUsed,
      model: aiUsed ? OLLAMA_MODEL : null,
      notes: notesOut,
    },
  };
}
