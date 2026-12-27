// ============================================================
// ปิดงาน (กดครั้งเดียว): โฟลเดอร์ NAS → บันทึกโปรเจกต์ → Post_Caption.md → Export → อัปเดต Sheet
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { aiStatus, aiGenerateJson, sanitizeText } from './autoDraft.mjs';
import { writeFileAtomic } from './projectFile.mjs';
import { OLD_VERSIONS } from './versions.mjs';

const TARGET_LUFS = -14; // มาตรฐานคลิปรีวิว: TikTok / Shopee / YouTube / IG
const KEEP = 24 * 3600 * 1000; // งานที่จบแล้วยังถามผลได้หนึ่งวัน
const LATE = 30 * 60 * 1000; // สั่งไว้นานกว่านี้แล้วยังไม่ถึงขั้น Export = แอปถูกปิดไป ไม่เริ่มเอง

const pad3 = (n) => String(n).trim().padStart(3, '0');

export function safeFolderName(name) {
  return String(name || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[\/\\:*?"<>|#%&{}$!'@+`=]/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48)
    .replace(/_+$/g, '');
}

function findOrCreateDir(root, nnn, fallbackBase) {
  fs.mkdirSync(root, { recursive: true });
  const existing = fs
    .readdirSync(root, { withFileTypes: true })
    .find((e) => e.isDirectory() && e.name.normalize('NFC').startsWith(`${nnn}_`));
  if (existing) return path.join(root, existing.name);
  const dir = path.join(root, fallbackBase);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** เลขมากสุดที่เคยมี + 1 นับรุ่นที่ย้ายเข้า _Old_Versions ด้วย */
function nextVersion(dirs) {
  let max = 0;
  for (const d of dirs.flatMap((dir) => [dir, path.join(dir, OLD_VERSIONS)])) {
    let files = [];
    try { files = fs.readdirSync(d); } catch {}
    for (const f of files) {
      const m = f.match(/_v(\d+)\.(cutpro\.json|mp4|md)$/); // _V23 ตัวใหญ่คือชื่อรุ่นสินค้า
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return max + 1;
}

const stripTags = (s) => String(s || '').replace(/#[^\s#]+/g, '').replace(/\s+\n/g, '\n').trim();

export function buildCaptionMd({ nnn, name, link, lazada, captions }) {
  const c = captions;
  const firstLine = stripTags(c.shopee || c.tiktok).split(/(?<=[!?.])\s|\n/)[0].trim();
  const twoLine = `${firstLine}\n🛒 ${link || '(ลิงก์ในตะกร้า)'}`;
  const sec = (title, body) => `## ${title}\n\n\`\`\`\n${String(body || '(ว่าง)').trim()}\n\`\`\`\n`;
  return [
    `# ${nnn} ${name}`,
    '',
    `- ลิงก์ Shopee: ${link || '-'}`,
    lazada ? `- ลิงก์ Lazada: ${lazada}` : null,
    `- สร้างโดย CutPro Studio: ${new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}`,
    '',
    sec('1. Shopee Video (≤150 ตัวอักษร)', c.shopee),
    sec('2. TikTok', c.tiktok),
    sec('3. Facebook Reels', c.facebook),
    sec('4. Instagram Reels', c.instagram),
    sec('5. YouTube Shorts (Title + Description)', c.youtube),
    sec('6. ข้อความปักหมุดคอมเมนต์ (FB / IG / YT)', c.pinned),
    sec('7. สั้น 2 บรรทัด', twoLine),
    sec('8. สั้น 1 บรรทัด', firstLine),
  ]
    .filter((x) => x !== null)
    .join('\n');
}

const CAPTION_RULES =
  'กติกา: ห้ามใส่ยี่ห้อสินค้า (ระบุรุ่นรถ/รุ่นอุปกรณ์ที่ใช้ได้ได้) ห้ามใส่ราคา งบ ส่งฟรี หรือโปรโมชัน ' +
  'ไม่แต่งสเปกเอง ใช้น้ำเสียงผู้ชายลงท้าย "ครับ" เป็นกันเอง\n' +
  '- shopee: ไม่เกิน 150 ตัวอักษร จุดขาย + "เช็กที่ตะกร้าส้ม" + 2-3 hashtag (มี #Shopeeถูกชัวร์)\n' +
  '- facebook: เล่าเรื่อง ปัญหา → สินค้าแก้ยังไง → ดียังไง แล้วขึ้นบรรทัด "." + "พิกัดลิงก์ปักหมุดไว้ในคอมเมนต์เรียบร้อยนะครับ 👇" + 3-5 hashtag\n' +
  '- youtube: Title ≤100 ตัวอักษร ลงท้าย "| พิกัดในคอมเมนต์ #Shorts" → บรรทัด --- → คำอธิบาย 1-2 บรรทัด → "🛒 ลิงก์สินค้า: <LINK>" → #Shorts + 2 hashtag\n' +
  '- instagram: บรรทัดแรกภาษาอังกฤษสั้น + อีโมจิ → คำบรรยาย → "." → "พิกัดลิงก์อยู่ที่หน้าโปรไฟล์ (Link in Bio) หรือคอมเมนต์เลยครับ 🛒👇" → "." → 10-15 hashtag\n' +
  '- tiktok: Hook สั้น + คีย์เวิร์ด + "พิกัดตะกร้าเหลืองซ้ายล่างเลยครับ" + 4-6 hashtag (มี #TikTokช้อปปิ้ง)\n' +
  '- pinned: "พิกัด<ชื่อสินค้าแบบสั้น> กดตรงนี้เลยครับ 👇" ขึ้นบรรทัดใหม่ "🛒 <LINK>"';

async function fillMissingCaptions(product, bannedWords, notes) {
  const keys = ['shopee', 'facebook', 'youtube', 'instagram', 'tiktok', 'pinned'];
  const missing = keys.filter((k) => !String(product.captions[k] || '').trim());
  if (missing.length === 0) return;
  const st = await aiStatus();
  if (!st.ollama || !st.modelInstalled) {
    notes.push(`แคปชันในชีตยังว่าง (${missing.join(', ')}) และไม่มี Local AI — เว้นว่างไว้`);
    return;
  }
  const prompt =
    'เขียนแคปชันโพสต์คลิปรีวิวสินค้าภาษาไทย ตอบ JSON เท่านั้น มีคีย์: ' +
    missing.map((k) => `"${k}"`).join(', ') +
    '\n' +
    CAPTION_RULES +
    `\nสินค้า: ${product.name}\nLINK: ${product.link || '(ลิงก์ในตะกร้า)'}`;
  try {
    const j = await aiGenerateJson(prompt);
    for (const k of missing) {
      const v = String(j[k] || '').replace(/<LINK>/g, product.link || '');
      if (v) product.captions[k] = sanitizeText(v, bannedWords);
    }
    notes.push(`AI ร่างแคปชันที่ยังว่างให้: ${missing.join(', ')} (ควรตรวจก่อนโพสต์)`);
  } catch {
    notes.push('AI ร่างแคปชันไม่สำเร็จ — เว้นว่างไว้');
  }
}

/**
 * past = ขั้นที่ทำไปแล้วก่อนแอปเริ่มใหม่ · keep(more) จดเพิ่มทันทีที่แต่ละขั้นเสร็จ
 *   spot = โฟลเดอร์กับเลขเวอร์ชันที่จองไว้ · ready = เซฟโปรเจกต์และแคปชันแล้ว · exportId = สั่ง Export แล้ว
 */
async function runFinishJob(opts, deps, report, past, keep) {
  const { nasRoot, sheetConfigured, markEdited, startExport, exportState } = deps;
  const { productNo, project, exportSettings = {}, steps = { project: true, captions: true, export: true, sheet: true } } = opts;

  if (!productNo || !/^\d+$/.test(String(productNo).trim())) throw new Error('ใส่เลขลำดับสินค้า (คอลัมน์ A ในชีต)');
  if (!fs.existsSync(nasRoot)) throw new Error(`ไม่พบ NAS (${nasRoot}) — เชื่อมต่อ Media_Library ก่อน`);
  if (!project || !Array.isArray(project.clips) || project.clips.length === 0) throw new Error('ไทม์ไลน์ว่าง');

  if (!past.ready) keep({ ready: await prepare(opts, steps, deps, report, past, keep) });
  const { projDir, exportDir, version, fileBase } = past.spot;
  const { notes, files } = past.ready;

  // 5) Export
  let exportPath = null;
  let loudness = null;
  let check = null;
  if (steps.export) {
    if (!past.exportId) {
      report(18, 'เริ่ม Export...');
      const { jobId } = startExport({
        tracks: project.tracks,
        clips: project.clips,
        assets: project.assets,
        settings: {
          width: project.sequence?.width || 1080,
          height: project.sequence?.height || 1920,
          fps: project.sequence?.fps || 30,
          codec: 'h264_videotoolbox',
          bitrate: (project.sequence?.height || 1920) > (project.sequence?.width || 1080) ? '16M' : '18M',
          rangeStart: 0,
          rangeEnd: 0,
          loudnorm: true,
          loudnormI: TARGET_LUFS,
          ...exportSettings,
          seqWidth: project.sequence?.width || 1080,
          seqHeight: project.sequence?.height || 1920,
          outputDir: exportDir,
          filename: fileBase,
        },
      });
      keep({ exportId: jobId });
    }
    for (;;) {
      await new Promise((r) => setTimeout(r, 1000));
      const job = exportState(past.exportId);
      if (!job) throw new Error('งาน Export หายไป');
      report(
        18 + Math.round((job.progress || 0) * 0.72),
        job.phase === 'queued' ? 'รอ Export งานอื่นให้เสร็จก่อน...' : job.phase === 'loudness' ? `ปรับเสียงเป็น ${TARGET_LUFS} LUFS...` : `กำลัง Export... ${job.progress || 0}%`
      );
      if (job.status === 'done') {
        if (job.check?.running) {
          report(91, 'ตรวจวิดีโอที่ Export แล้ว...');
          continue;
        }
        loudness = job.loudness || null;
        check = job.check || null;
        break;
      }
      if (job.status === 'error' || job.status === 'cancelled') {
        throw new Error(`Export ล้มเหลว: ${job.error || job.status} (ไฟล์โปรเจกต์และแคปชันบันทึกแล้ว)`);
      }
    }
    exportPath = path.join(exportDir, `${fileBase}.mp4`);
    files.push(exportPath);
  }

  // 6) อัปเดต Sheet
  let sheetUpdated = false;
  if (steps.sheet && sheetConfigured()) {
    report(94, 'อัปเดตสถานะใน Google Sheet...');
    try {
      await markEdited(productNo);
      sheetUpdated = true;
    } catch (err) {
      notes.push(`อัปเดต Sheet ไม่สำเร็จ: ${err.message}`);
    }
  }

  return { projDir, exportDir, version, fileBase, files, exportPath, loudness, check, sheetUpdated, notes };
}

/** ขั้นที่ 1–4 → { notes, files } */
async function prepare(opts, steps, deps, report, past, keep) {
  const {
    productNo,
    folderName = '',
    aspectTag = '9x16',
    project,
    bannedWords = [],
    autosaveId = null,
  } = opts;
  const { nasProjectsDir, nasExportsDir, getProduct, sheetConfigured, onProjectSaved } = deps;
  const notes = [];
  const files = [];
  const nnn = pad3(productNo);

  // 1) ข้อมูลสินค้า
  report(3, 'อ่านข้อมูลสินค้าจาก Google Sheet...');
  let product = null;
  if (sheetConfigured()) {
    try {
      product = await getProduct(productNo);
    } catch (err) {
      notes.push(`อ่าน Sheet ไม่สำเร็จ: ${err.message}`);
    }
  } else {
    notes.push('ยังไม่ได้เชื่อม Google Sheet — ข้ามการอ่านแคปชันและอัปเดตสถานะ');
  }
  const baseName = safeFolderName(folderName || product?.name || `สินค้า_${nnn}`);
  if (!baseName) throw new Error('ตั้งชื่อโฟลเดอร์ไม่ได้');

  // 2) โฟลเดอร์ + เวอร์ชัน
  report(8, 'เตรียมโฟลเดอร์บน NAS...');
  if (!past.spot) {
    const projDir = findOrCreateDir(path.join(nasProjectsDir, '02_Affiliate_Reviews'), nnn, `${nnn}_${baseName}`);
    const exportDir = findOrCreateDir(path.join(nasExportsDir, '02_Affiliate_Reviews'), nnn, path.basename(projDir));
    const version = nextVersion([projDir, exportDir]);
    keep({ spot: { projDir, exportDir, version, fileBase: `${path.basename(projDir)}_${aspectTag}_v${version}` } });
  }
  const { projDir, exportDir, version, fileBase } = past.spot;

  // 3) บันทึกโปรเจกต์
  if (steps.project) {
    const p = path.join(projDir, `${fileBase}.cutpro.json`);
    const text = JSON.stringify(project, null, 2);
    writeFileAtomic(p, text);
    onProjectSaved(p, text, project, autosaveId);
    files.push(p);
  }

  // 4) Post_Caption.md
  if (steps.captions) {
    report(12, 'สร้าง Post_Caption.md...');
    const prod = product
      ? { ...product, captions: { ...product.captions } }
      : { name: baseName.replace(/_/g, ' '), link: '', lazada: '', captions: {} };
    await fillMissingCaptions(prod, bannedWords, notes);
    for (const k of Object.keys(prod.captions)) prod.captions[k] = sanitizeText(prod.captions[k], bannedWords);
    const md = buildCaptionMd({ nnn, name: prod.name, link: prod.link, lazada: prod.lazada, captions: prod.captions });
    for (const d of [projDir, exportDir]) {
      const p = path.join(d, `Post_Caption_v${version}.md`);
      writeFileAtomic(p, md);
      files.push(p);
    }
  }
  return { notes, files };
}

/**
 * งาน "ปิดงาน" ทั้งหมด · จดลงไฟล์ทุกขั้น เมื่อแอปเริ่มใหม่กลางทางจึงทำต่อจากขั้นที่ค้างได้ Export เองทำต่ออยู่แล้ว (exports.mjs)
 * deps = { dir, nasRoot, nasProjectsDir, nasExportsDir, startExport, exportState, getProduct, markEdited, sheetConfigured, onProjectSaved }
 */
export function createFinishJobs({ dir, ...deps }) {
  fs.mkdirSync(dir, { recursive: true });
  const jobs = new Map(); // { id, orderedAt, order, past, status, progress, message, result, error }
  const fileOf = (id) => path.join(dir, `${id}.json`);
  const save = (job) => writeFileAtomic(fileOf(job.id), JSON.stringify(job));
  const drop = (id) => {
    jobs.delete(id);
    fs.rmSync(fileOf(id), { force: true });
  };

  function run(job) {
    const keep = (more) => {
      Object.assign(job.past, more);
      save(job);
    };
    runFinishJob(job.order, deps, (progress, message) => Object.assign(job, { progress, message }), job.past, keep)
      .then(
        (result) => ({ status: 'done', progress: 100, message: 'เสร็จแล้ว', result }),
        (err) => ({ status: 'error', error: err.message || String(err) })
      )
      .then((end) => {
        save(Object.assign(job, end, { order: null }));
        setTimeout(() => drop(job.id), KEEP).unref();
      });
  }

  return {
    add(order) {
      const job = { id: crypto.randomBytes(6).toString('hex'), orderedAt: Date.now(), order, past: {}, status: 'running', progress: 0, message: 'เริ่มงาน...', result: null, error: null };
      save(job);
      jobs.set(job.id, job);
      run(job);
      return job.id;
    },

    view(id) {
      const job = jobs.get(id);
      if (!job) return null;
      const { status, progress, message, result, error } = job;
      return { status, progress, message, result, error };
    },

    busy: () => [...jobs.values()].some((job) => job.status === 'running'),

    /** เรียกหลัง exports.restore() เท่านั้น */
    restore() {
      for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        const job = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        const age = Date.now() - job.orderedAt;
        if (job.status !== 'running' && age > KEEP) {
          drop(job.id);
          continue;
        }
        jobs.set(job.id, job);
        if (job.status !== 'running') continue;
        if (job.past.exportId || age < LATE) run(job);
        else save(Object.assign(job, { status: 'error', error: 'แอปถูกปิดไปก่อนเริ่ม Export กด "ปิดงาน" ใหม่ได้เลย', order: null }));
      }
    },
  };
}
