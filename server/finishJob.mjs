// ============================================================
// ปิดงาน (กดครั้งเดียว): โฟลเดอร์ NAS → บันทึกโปรเจกต์ → Post_Caption.md → Export → เก็บรุ่นเก่า → อัปเดต Sheet → PostDesk
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeText } from './autoDraft.mjs';
import { CHANNELS, reviewCaptions, splitYoutube, withCredits, writeCaptions } from './captions.mjs';
import { writeMissing } from './captionWriter.mjs';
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

/** โฟลเดอร์ของสินค้าเลข nnn · null = ยังไม่มี */
export function productDir(root, nnn) {
  const existing = fs.existsSync(root) && fs.readdirSync(root, { withFileTypes: true }).find((e) => e.isDirectory() && e.name.normalize('NFC').startsWith(`${nnn}_`));
  return existing ? path.join(root, existing.name) : null;
}
function findOrCreateDir(root, nnn, fallbackBase) {
  const existing = productDir(root, nnn);
  if (existing) return existing;
  const dir = path.join(root, fallbackBase);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** เลขมากสุดที่เคยมี + 1 นับรุ่นที่ย้ายเข้า _Old_Versions ด้วย */
export function nextVersion(dirs) {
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

/**
 * past = ขั้นที่ทำไปแล้วก่อนแอปเริ่มใหม่ · keep(more) จดเพิ่มทันทีที่แต่ละขั้นเสร็จ
 *   spot = โฟลเดอร์กับเลขเวอร์ชันที่จองไว้ · ready = เซฟโปรเจกต์และแคปชันแล้ว · exportId = สั่ง Export แล้ว
 */
async function runFinishJob(opts, deps, report, past, keep) {
  const { nasRoot, sheetConfigured, markEdited, startExport, exportState, moveOld, updatePostDesk } = deps;
  const { productNo, project, exportSettings = {}, steps = { project: true, captions: true, export: true, sheet: true, postdesk: true } } = opts;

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

  // 6) เก็บรุ่นเก่า เมื่อวิดีโอใหม่ใช้ได้แล้วเท่านั้น
  let moved = [];
  if (steps.tidy && exportPath) {
    if (check?.problems?.some((p) => p.level === 'fix')) notes.push('ยังไม่เก็บรุ่นเก่า เพราะวิดีโอใหม่มีเรื่องควรแก้');
    else {
      report(93, 'เก็บรุ่นเก่าเข้า _Old_Versions...');
      try {
        const old = await moveOld(exportPath, { openFile: opts.openFile });
        moved = old.moved.map((m) => m.name);
        notes.push(...old.left.map((l) => `${l.name} ยังอยู่ที่เดิม: ${l.why}`));
      } catch (err) {
        notes.push(`เก็บรุ่นเก่าไม่สำเร็จ: ${err.message}`);
      }
    }
  }

  // 7) อัปเดต Sheet
  let sheetUpdated = false;
  if (steps.sheet && sheetConfigured()) {
    report(94, 'อัปเดตสถานะใน Google Sheet...');
    try {
      await markEdited(productNo);
      sheetUpdated = true;
    } catch (err) {
      if (!notes.includes(err.message)) notes.push(`อัปเดต Sheet ไม่สำเร็จ: ${err.message}`);
    }
  }

  // 8) PostDesk
  let postdesk = false;
  if (steps.postdesk) {
    report(97, 'อัปเดต PostDesk...');
    const desk = await updatePostDesk(productNo);
    postdesk = desk.ok;
    notes.push(...desk.notes);
  }

  return { projDir, exportDir, version, fileBase, files, exportPath, loudness, check, moved, sheetUpdated, postdesk, notes };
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
  const { nasProjectsDir, nasExportsDir, getProduct, sheetConfigured, songNotes, onProjectSaved } = deps;
  const notes = [];
  const files = [];
  const nnn = pad3(productNo);

  // 1) ข้อมูลสินค้า
  report(3, 'อ่านข้อมูลสินค้าจาก Google Sheet...');
  let product = null;
  if (sheetConfigured()) {
    try {
      product = await getProduct(productNo);
      if (product.outdated) notes.push(product.outdated);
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
    const { name, link = '', lazada = '' } = product ?? { name: baseName.replace(/_/g, ' ') };
    const captions = { ...product?.captions };
    [captions.title, captions.youtube] = splitYoutube(captions.youtube);
    // อ่านแคปชันจากชีตไม่ได้ ไม่ได้แปลว่าในชีตว่าง จึงไม่ให้ AI ร่างแทน
    const written = product?.outdated ? 'ไฟล์แคปชันจึงยังว่างอยู่ เติมได้ในหน้าต่าง "เตรียมชุดโพสต์"' : await writeMissing(captions, { kind: 'affiliate', about: { name, link }, bannedWords });
    if (written) notes.push(written);
    const { songs, credits, todo } = await songNotes(project);
    for (const k of Object.keys(captions)) {
      captions[k] = sanitizeText(captions[k], bannedWords);
      if (CHANNELS[k]) captions[k] = withCredits(captions[k], credits, k === 'shopee');
    }
    if (credits.length) notes.push('ใส่เครดิตเพลงในแคปชันทุกช่องทางแล้ว ถ้าโพสต์จากข้อความในชีต ต้องเติมในชีตเอง');
    for (const p of reviewCaptions(captions, { kind: 'affiliate', credits, link })) if (p.level === 'fix' && !p.missing) notes.push(p.text);
    const md = writeCaptions({
      name: `${nnn} ${name}`, kind: 'affiliate', captions, link, todo,
      facts: [`ลิงก์ Shopee: ${link || '-'}`, ...(lazada ? [`ลิงก์ Lazada: ${lazada}`] : []), ...songs.map((s) => `เพลง: ${s.name}${s.credit ? ' · ใส่เครดิตในแคปชันแล้ว' : ''}`)],
    });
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
 * deps = { dir, nasRoot, nasProjectsDir, nasExportsDir, startExport, exportState, getProduct, markEdited, sheetConfigured, songNotes, moveOld, updatePostDesk, onProjectSaved }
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
