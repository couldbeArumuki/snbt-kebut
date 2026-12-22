import {
  clearUserProgressStores,
  getAllAttempts,
  getAllDailyActivity,
  getAllMateri,
  getAllQuestions,
  getAllSessions,
  getDB,
  getLocalDateString,
  getProfile,
  getSubtests,
  saveProfile,
  STORES,
  upsertMateri,
  upsertQuestions
} from '../db/database.js';
import { putManyRecords } from '../db/idb.js';
import { levelFromXp, MATERI_FINISH_XP, reconcileMotivationState } from '../domain/motivation.js';
import { loadSettings, saveSettings } from '../state/settings.js';
import { sanitizeExternalUrl, sanitizeMediaUrl } from '../ui/components.js';

const VALID_TYPES = new Set(['pilihan_ganda', 'pilihan_majemuk_kompleks', 'isian_singkat', 'benar_salah']);
const VALID_LEVELS = new Set(['mudah', 'sedang', 'sulit']);
const VALID_MATERI_STATUS = new Set(['belum', 'sedang', 'selesai']);
const VALID_MATERI_LEVELS = new Set(['Dasar', 'Menengah', 'Lanjutan']);

export const MAX_IMPORT_BYTES = 15 * 1024 * 1024; // 15 MB limit to prevent memory exhaustion
const MAX_ARRAY_ITEMS = 10000;
const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeJsonParse(rawText) {
  if (typeof rawText !== 'string') {
    throw new Error('Konten harus berupa teks JSON.');
  }
  if (rawText.length > MAX_IMPORT_BYTES) {
    throw new Error('Ukuran file JSON melebihi batas aman (maksimal 15 MB).');
  }
  return JSON.parse(rawText, (key, value) => (BANNED_KEYS.has(key) ? undefined : value));
}

function cleanStr(val, maxLen = 10000) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function normalizeYouTubeId(raw) {
  const val = cleanStr(raw, 300);
  if (!val) return '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(val)) return val;
  try {
    const u = new URL(val);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const host = u.hostname.toLowerCase();
    if (!['youtu.be', 'www.youtu.be', 'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) {
      return '';
    }
    if (host.endsWith('youtu.be')) {
      const id = u.pathname.replace(/^\//, '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
    }
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    for (const seg of ['embed', 'shorts', 'live']) {
      const idx = parts.indexOf(seg);
      if (idx >= 0 && parts[idx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[idx + 1].slice(0, 11))) {
        return parts[idx + 1].slice(0, 11);
      }
    }
  } catch {
    return '';
  }
  return '';
}

export function validateQuestionsPayload(data) {
  const errors = [];
  if (!Array.isArray(data)) {
    return { valid: false, errors: ['File harus berupa array JSON [ ... ].'], items: [] };
  }
  if (data.length === 0) {
    return { valid: false, errors: ['Array soal kosong.'], items: [] };
  }
  if (data.length > MAX_ARRAY_ITEMS) {
    return { valid: false, errors: [`Jumlah soal melebihi batas maksimal (${MAX_ARRAY_ITEMS}).`], items: [] };
  }

  const validItems = [];
  const seenIds = new Set();

  data.forEach((item, index) => {
    const rowLabel = `Item #${index + 1}${item?.id ? ` (${item.id})` : ''}`;
    if (!item || typeof item !== 'object') {
      errors.push(`${rowLabel}: bukan objek JSON yang valid.`);
      return;
    }
    const rowErrors = [];
    if (typeof item.id !== 'string' || !item.id.trim()) rowErrors.push("field 'id' wajib string non-kosong");
    else if (item.id.trim().length > 128) rowErrors.push("field 'id' terlalu panjang (maks 128 karakter)");
    else if (seenIds.has(item.id.trim())) rowErrors.push(`duplikat id '${item.id}' di dalam file`);
    if (typeof item.subtest !== 'string' || !item.subtest.trim()) rowErrors.push("field 'subtest' wajib diisi");
    if (typeof item.topik !== 'string' || !item.topik.trim()) rowErrors.push("field 'topik' wajib diisi");
    if (!VALID_TYPES.has(item.tipe)) {
      rowErrors.push("field 'tipe' harus pilihan_ganda, pilihan_majemuk_kompleks, isian_singkat, atau benar_salah");
    }
    if (typeof item.soal !== 'string' || !item.soal.trim()) rowErrors.push("field 'soal' wajib diisi");
    if (typeof item.pembahasan !== 'string' || !item.pembahasan.trim()) rowErrors.push("field 'pembahasan' wajib diisi");
    if (!VALID_LEVELS.has(item.tingkat)) rowErrors.push("field 'tingkat' harus mudah, sedang, atau sulit");

    const rawGambar = typeof item.gambar === 'string' ? item.gambar.trim() : '';
    const safeGambar = rawGambar ? sanitizeMediaUrl(rawGambar) : '';
    if (rawGambar && !safeGambar) {
      rowErrors.push("field 'gambar' harus URL https://, http://, atau path ./assets/ yang valid");
    }

    let safeExtraImages = [];
    if (item.gambar_tambahan != null) {
      if (!Array.isArray(item.gambar_tambahan) || item.gambar_tambahan.length > 6) {
        rowErrors.push("field 'gambar_tambahan' harus array maksimal 6 path gambar");
      } else {
        for (const extraRaw of item.gambar_tambahan) {
          const safeExtra = typeof extraRaw === 'string' ? sanitizeMediaUrl(extraRaw.trim()) : '';
          if (!safeExtra) {
            rowErrors.push("item pada 'gambar_tambahan' harus URL https://, http://, atau path ./assets/ yang valid");
            break;
          }
          safeExtraImages.push(safeExtra);
        }
      }
    }

    let safeIsianKolom = [];
    if (item.isian_kolom != null) {
      if (!Array.isArray(item.isian_kolom) || item.isian_kolom.length > 6 || item.isian_kolom.some((c) => !c || typeof c !== 'object' || typeof c.label !== 'string' || !c.label.trim())) {
        rowErrors.push("field 'isian_kolom' harus array objek { label } maksimal 6 kolom");
      } else {
        safeIsianKolom = item.isian_kolom.map((c) => ({
          label: cleanStr(c.label, 80),
          ...(typeof c.placeholder === 'string' ? { placeholder: cleanStr(c.placeholder, 80) } : {})
        }));
      }
    }

    if (item.tipe === 'pilihan_ganda' || item.tipe === 'pilihan_majemuk_kompleks') {
      if (!Array.isArray(item.opsi) || item.opsi.length < 2 || item.opsi.length > 10 || item.opsi.some((o) => typeof o !== 'string' || !o.trim())) {
        rowErrors.push("field 'opsi' wajib array 2-10 teks pilihan");
      }
    }

    if (item.tipe === 'benar_salah') {
      if (!Array.isArray(item.pernyataan) || item.pernyataan.length === 0 || item.pernyataan.length > 15 || item.pernyataan.some((p) => typeof p !== 'string' || !p.trim())) {
        rowErrors.push("field 'pernyataan' wajib array 1-15 teks pernyataan untuk benar_salah");
      }
      if (
        !Array.isArray(item.jawaban_benar)
        || !Array.isArray(item.pernyataan)
        || item.jawaban_benar.length !== item.pernyataan.length
        || item.jawaban_benar.some((a) => !['benar', 'salah'].includes(String(a).trim().toLowerCase()))
      ) {
        rowErrors.push("field 'jawaban_benar' wajib array 'Benar'/'Salah' sepanjang jumlah 'pernyataan'");
      }
    } else if (item.tipe === 'pilihan_majemuk_kompleks') {
      if (!Array.isArray(item.jawaban_benar) || item.jawaban_benar.length === 0) {
        rowErrors.push("field 'jawaban_benar' wajib array minimal 1 jawaban untuk pilihan_majemuk_kompleks");
      }
    } else if (item.tipe === 'isian_singkat' && safeIsianKolom.length > 0) {
      if (!Array.isArray(item.jawaban_benar) || item.jawaban_benar.length !== safeIsianKolom.length || item.jawaban_benar.some((a) => typeof a !== 'string' || !a.trim())) {
        rowErrors.push("field 'jawaban_benar' wajib array jawaban sepanjang jumlah 'isian_kolom'");
      }
    } else if (typeof item.jawaban_benar !== 'string' || !item.jawaban_benar.trim()) {
      rowErrors.push("field 'jawaban_benar' wajib string non-kosong");
    }

    if (rowErrors.length > 0) {
      errors.push(`${rowLabel}: ${rowErrors.join('; ')}.`);
    } else {
      const cleanId = cleanStr(item.id, 128);
      seenIds.add(cleanId);
      validItems.push({
        id: cleanId,
        subtest: cleanStr(item.subtest, 64),
        topik: cleanStr(item.topik, 120),
        tipe: item.tipe,
        teks_stimulus: typeof item.teks_stimulus === 'string' ? cleanStr(item.teks_stimulus, 20000) : '',
        gambar: safeGambar,
        ...(safeExtraImages.length > 0 ? { gambar_tambahan: safeExtraImages } : {}),
        ...(safeIsianKolom.length > 0 ? { isian_kolom: safeIsianKolom } : {}),
        soal: cleanStr(item.soal, 10000),
        opsi: Array.isArray(item.opsi) ? item.opsi.map((o) => cleanStr(String(o), 2000)) : [],
        ...(item.tipe === 'benar_salah' ? { pernyataan: item.pernyataan.map((p) => cleanStr(String(p), 2000)) } : {}),
        jawaban_benar: Array.isArray(item.jawaban_benar)
          ? item.jawaban_benar.map((a) => cleanStr(String(a), 2000))
          : cleanStr(String(item.jawaban_benar), 2000),
        pembahasan: cleanStr(item.pembahasan, 20000),
        tingkat: item.tingkat,
        contoh: Boolean(item.contoh),
        ...(item.hanya_tryout === true ? { hanya_tryout: true } : {}),
        ...(item.hanya_belajar === true ? { hanya_belajar: true } : {}),
        ...(item.pool === 'tryout' || item.pool === 'belajar' || item.pool === 'semua' ? { pool: item.pool } : {}),
        source: 'imported'
      });
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    items: validItems
  };
}

export function validateMateriPayload(data) {
  const errors = [];
  if (!Array.isArray(data)) {
    return { valid: false, errors: ['File materi harus berupa array JSON [ ... ].'], items: [] };
  }
  if (data.length === 0) {
    return { valid: false, errors: ['Array materi kosong.'], items: [] };
  }
  if (data.length > 1000) {
    return { valid: false, errors: ['Jumlah materi melebihi batas maksimal (1000).'], items: [] };
  }

  const validItems = [];
  const seenIds = new Set();

  data.forEach((item, index) => {
    const rowLabel = `Materi #${index + 1}${item?.id ? ` (${item.id})` : ''}`;
    if (!item || typeof item !== 'object') {
      errors.push(`${rowLabel}: bukan objek JSON.`);
      return;
    }
    const rowErrors = [];
    if (typeof item.id !== 'string' || !item.id.trim()) rowErrors.push("field 'id' wajib string non-kosong");
    else if (item.id.trim().length > 128) rowErrors.push("field 'id' terlalu panjang (maks 128 karakter)");
    else if (seenIds.has(item.id.trim())) rowErrors.push(`duplikat id '${item.id}' di dalam file`);
    if (typeof item.subtest !== 'string' || !item.subtest.trim()) rowErrors.push("field 'subtest' wajib diisi");
    if (typeof item.judul !== 'string' || !item.judul.trim()) rowErrors.push("field 'judul' wajib diisi");
    if (item.youtube_video_id != null && typeof item.youtube_video_id !== 'string') {
      rowErrors.push("field 'youtube_video_id' harus berupa string");
    }
    if (item.linked_question_ids != null && !Array.isArray(item.linked_question_ids)) {
      rowErrors.push("field 'linked_question_ids' harus berupa array ID soal");
    }
    if (item.status != null && !VALID_MATERI_STATUS.has(item.status)) {
      rowErrors.push("field 'status' harus belum, sedang, atau selesai");
    }

    if (rowErrors.length > 0) {
      errors.push(`${rowLabel}: ${rowErrors.join('; ')}.`);
    } else {
      const cleanId = cleanStr(item.id, 128);
      seenIds.add(cleanId);
      const safeSumber = Array.isArray(item.sumber)
        ? item.sumber
          .map((s) => {
            if (!s || typeof s !== 'object') return null;
            const url = sanitizeExternalUrl(s.url);
            const nama = cleanStr(String(s.nama || ''), 120);
            return url && nama ? { nama, url } : null;
          })
          .filter(Boolean)
          .slice(0, 20)
        : [];
      const safeContoh = item.contoh_kasus && typeof item.contoh_kasus === 'object' && typeof item.contoh_kasus.soal === 'string'
        ? {
            soal: cleanStr(item.contoh_kasus.soal, 5000),
            pembahasan: cleanStr(String(item.contoh_kasus.pembahasan || ''), 10000)
          }
        : undefined;

      validItems.push({
        id: cleanId,
        subtest: cleanStr(item.subtest, 64),
        judul: cleanStr(item.judul, 200),
        level: VALID_MATERI_LEVELS.has(item.level) ? item.level : 'Dasar',
        estimasi_menit: Math.max(1, Math.min(240, Math.round(Number(item.estimasi_menit) || 10))),
        ringkasan: cleanStr(String(item.ringkasan || ''), 20000),
        poin_kunci: Array.isArray(item.poin_kunci)
          ? item.poin_kunci.filter((p) => typeof p === 'string').map((p) => cleanStr(p, 1000)).slice(0, 30)
          : [],
        ...(safeContoh ? { contoh_kasus: safeContoh } : {}),
        ...(safeSumber.length > 0 ? { sumber: safeSumber } : {}),
        youtube_search_query: cleanStr(String(item.youtube_search_query || ''), 200),
        youtube_video_id: normalizeYouTubeId(item.youtube_video_id || ''),
        catatan: cleanStr(String(item.catatan || ''), 20000),
        status: VALID_MATERI_STATUS.has(item.status) ? item.status : 'belum',
        linked_question_ids: Array.isArray(item.linked_question_ids)
          ? item.linked_question_ids.map((qid) => cleanStr(String(qid), 128)).filter(Boolean).slice(0, 200)
          : []
      });
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    items: validItems
  };
}

// Nama publik yang mudah dipakai oleh UI dan berkas alat.
export const validateQuestionsJson = validateQuestionsPayload;
export const validateMateriJson = validateMateriPayload;

function checkFileSize(file) {
  if (typeof file?.size === 'number' && file.size > MAX_IMPORT_BYTES) {
    return 'Ukuran file terlalu besar (maksimal 15 MB).';
  }
  return '';
}

export async function importQuestionsFromFile(file) {
  if (!file) return { ok: false, errors: ['Tidak ada file soal yang dipilih.'], added: 0, updated: 0 };
  const sizeErr = checkFileSize(file);
  if (sizeErr) return { ok: false, errors: [sizeErr], added: 0, updated: 0 };
  return importQuestionsJson(await file.text());
}

export async function importMateriFromFile(file) {
  if (!file) return { ok: false, errors: ['Tidak ada file materi yang dipilih.'], added: 0, updated: 0 };
  const sizeErr = checkFileSize(file);
  if (sizeErr) return { ok: false, errors: [sizeErr], added: 0, updated: 0 };
  return importMateriJson(await file.text());
}

export async function exportProgressJson() {
  return buildProgressExportObject();
}

export async function importProgressFromFile(file) {
  if (!file) return { ok: false, errors: ['Tidak ada file cadangan yang dipilih.'] };
  const sizeErr = checkFileSize(file);
  if (sizeErr) return { ok: false, errors: [sizeErr] };
  return importProgressJson(await file.text());
}

export async function importQuestionsJson(rawText) {
  let parsed;
  try {
    parsed = safeJsonParse(rawText);
  } catch (err) {
    return { ok: false, errors: [`Format JSON tidak valid: ${err.message}`], added: 0, updated: 0 };
  }

  const check = validateQuestionsPayload(parsed);
  if (!check.valid) {
    return { ok: false, errors: check.errors, added: 0, updated: 0 };
  }

  const existing = await getAllQuestions();
  const existingIds = new Set(existing.map((q) => q.id));
  let added = 0;
  let updated = 0;
  for (const item of check.items) {
    if (existingIds.has(item.id)) updated += 1;
    else added += 1;
  }
  await upsertQuestions(check.items);
  return { ok: true, errors: [], added, updated, total: check.items.length };
}

export async function importMateriJson(rawText) {
  let parsed;
  try {
    parsed = safeJsonParse(rawText);
  } catch (err) {
    return { ok: false, errors: [`Format JSON tidak valid: ${err.message}`], added: 0, updated: 0 };
  }

  const check = validateMateriPayload(parsed);
  if (!check.valid) {
    return { ok: false, errors: check.errors, added: 0, updated: 0 };
  }

  const existing = await getAllMateri();
  const existingMap = new Map(existing.map((m) => [m.id, m]));
  let added = 0;
  let updated = 0;
  const merged = check.items.map((item, idx) => {
    const prev = existingMap.get(item.id);
    if (prev) {
      updated += 1;
      return {
        ...item,
        catatan: item.catatan || prev.catatan || '',
        status: prev.status || item.status,
        order: prev.order ?? idx
      };
    }
    added += 1;
    return { ...item, order: existing.length + idx };
  });

  await upsertMateri(merged);
  return { ok: true, errors: [], added, updated, total: merged.length };
}

export async function buildProgressExportObject() {
  const [subtests, questions, materi, sessions, attempts, dailyActivity, profile] = await Promise.all([
    getSubtests(),
    getAllQuestions(),
    getAllMateri(),
    getAllSessions(),
    getAllAttempts(),
    getAllDailyActivity(),
    getProfile()
  ]);

  const settings = loadSettings();
  const safeSettings = {
    theme: settings.theme,
    uiStyle: settings.uiStyle,
    soundEnabled: settings.soundEnabled,
    dailyGoalQuestions: settings.dailyGoalQuestions,
    dailyGoalMateri: settings.dailyGoalMateri,
    utbkDate: settings.utbkDate,
    reminderEnabled: settings.reminderEnabled,
    reminderTime: settings.reminderTime
  };

  return {
    app: 'SNBT Kebut',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    subtests,
    questions,
    materi,
    sessions,
    attempts,
    dailyActivity,
    profile,
    settings: safeSettings
  };
}

export function downloadJsonFile(dataObj, filename) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function getExportFilename() {
  return `snbt-kebut-backup-${getLocalDateString()}.json`;
}

function sanitizeSessionRecord(s, idx) {
  if (!s || typeof s !== 'object') return null;
  const id = cleanStr(String(s.id || `ses_imp_${idx}`), 128);
  if (!id) return null;
  const totalQuestions = Math.max(0, Math.min(2000, Math.round(Number(s.totalQuestions) || 0)));
  const answeredCount = Math.max(0, Math.min(totalQuestions, Math.round(Number(s.answeredCount ?? totalQuestions) || 0)));
  const correctCount = Math.max(0, Math.min(totalQuestions, Math.round(Number(s.correctCount) || 0)));
  const maxSessionXp = answeredCount * 45 + (s.mode === 'tryout' && answeredCount > 0 ? 50 : 0);
  const cappedXp = answeredCount === 0 ? 0 : Math.max(0, Math.min(Math.round(Number(s.xpEarned) || 0), maxSessionXp));
  const accuracyPercent = totalQuestions > 0 ? Math.max(0, Math.min(100, Math.round(Number(s.accuracyPercent) || 0))) : 0;

  return {
    id,
    mode: cleanStr(String(s.mode || 'latihan'), 40) || 'latihan',
    title: cleanStr(String(s.title || 'Sesi Latihan'), 160) || 'Sesi Latihan',
    subtestId: cleanStr(String(s.subtestId || 'all'), 64),
    startedAt: Math.max(0, Number(s.startedAt) || Date.now()),
    finishedAt: Math.max(0, Number(s.finishedAt) || Date.now()),
    totalQuestions,
    answeredCount,
    correctCount,
    accuracyPercent,
    durationSeconds: Math.max(0, Math.min(86400, Math.round(Number(s.durationSeconds) || 0))),
    xpEarned: cappedXp,
    xpNote: cleanStr(String(s.xpNote || ''), 200),
    autoTimeout: Boolean(s.autoTimeout),
    subtestBreakdown: Array.isArray(s.subtestBreakdown)
      ? s.subtestBreakdown
        .filter((sb) => sb && typeof sb === 'object')
        .slice(0, 20)
        .map((sb) => {
          const total = Math.max(0, Math.min(500, Math.round(Number(sb.total) || 0)));
          const correct = Math.max(0, Math.min(total, Math.round(Number(sb.correct) || 0)));
          return {
            subtestId: cleanStr(String(sb.subtestId || ''), 64),
            nama: cleanStr(String(sb.nama || ''), 120),
            correct,
            total,
            accuracyPercent: total > 0 ? Math.max(0, Math.min(100, Math.round(Number(sb.accuracyPercent) || 0))) : 0,
            timeSeconds: Math.max(0, Math.min(86400, Math.round(Number(sb.timeSeconds) || 0)))
          };
        })
      : null,
    aiDebrief: s.aiDebrief && typeof s.aiDebrief === 'object' && typeof s.aiDebrief.text === 'string'
      ? {
          model: cleanStr(String(s.aiDebrief.model || ''), 64),
          generatedAt: Math.max(0, Number(s.aiDebrief.generatedAt) || Date.now()),
          text: cleanStr(s.aiDebrief.text, 25000)
        }
      : null
  };
}

function sanitizeAttemptRecord(a, idx) {
  if (!a || typeof a !== 'object') return null;
  const id = cleanStr(String(a.id || `att_imp_${idx}`), 160);
  const questionId = cleanStr(String(a.questionId || ''), 128);
  const sessionId = cleanStr(String(a.sessionId || ''), 128);
  if (!id || !questionId || !sessionId) return null;
  const sanitizeAnswer = (val) => {
    if (val == null) return null;
    if (Array.isArray(val)) return val.slice(0, 20).map((x) => cleanStr(String(x ?? ''), 2000));
    return cleanStr(String(val), 2000);
  };
  return {
    id,
    sessionId,
    questionId,
    subtest: cleanStr(String(a.subtest || ''), 64),
    topik: cleanStr(String(a.topik || ''), 120),
    tipe: VALID_TYPES.has(a.tipe) ? a.tipe : 'pilihan_ganda',
    soal: cleanStr(String(a.soal || ''), 10000),
    teks_stimulus: cleanStr(String(a.teks_stimulus || ''), 20000),
    gambar: sanitizeMediaUrl(a.gambar || ''),
    ...(Array.isArray(a.gambar_tambahan)
      ? { gambar_tambahan: a.gambar_tambahan.slice(0, 6).map((u) => sanitizeMediaUrl(u || '')).filter(Boolean) }
      : {}),
    ...(Array.isArray(a.isian_kolom)
      ? {
          isian_kolom: a.isian_kolom
            .filter((c) => c && typeof c === 'object' && typeof c.label === 'string' && c.label.trim())
            .slice(0, 6)
            .map((c) => ({ label: cleanStr(c.label, 80) }))
        }
      : {}),
    pernyataan: Array.isArray(a.pernyataan)
      ? a.pernyataan.slice(0, 20).map((p) => cleanStr(String(p || ''), 2000))
      : [],
    userAnswer: sanitizeAnswer(a.userAnswer),
    correctAnswer: sanitizeAnswer(a.correctAnswer),
    pembahasan: cleanStr(String(a.pembahasan || ''), 20000),
    isAnswered: typeof a.isAnswered === 'boolean' ? a.isAnswered : undefined,
    isCorrect: Boolean(a.isCorrect),
    isFlagged: Boolean(a.isFlagged),
    timeSpentMs: Math.max(0, Math.min(86400000, Math.round(Number(a.timeSpentMs) || 0))),
    answerChangedCount: Math.max(0, Math.min(1000, Math.round(Number(a.answerChangedCount) || 0))),
    contoh: Boolean(a.contoh),
    timestamp: Math.max(0, Number(a.timestamp) || Date.now())
  };
}

function sanitizeDailyRecord(d) {
  if (!d || typeof d !== 'object') return null;
  const date = cleanStr(String(d.date || ''), 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    date,
    questionsAnswered: Math.max(0, Math.min(10000, Math.round(Number(d.questionsAnswered) || 0))),
    correctCount: Math.max(0, Math.min(10000, Math.round(Number(d.correctCount) || 0))),
    materiFinished: Math.max(0, Math.min(500, Math.round(Number(d.materiFinished) || 0))),
    studySeconds: Math.max(0, Math.min(86400, Math.round(Number(d.studySeconds) || 0))),
    rewardedQuestionIds: Array.isArray(d.rewardedQuestionIds)
      ? [...new Set(d.rewardedQuestionIds.filter((q) => typeof q === 'string').map((q) => cleanStr(q, 128)).filter(Boolean))].slice(0, 2000)
      : [],
    goalMet: Boolean(d.goalMet),
    freezeUsed: Boolean(d.freezeUsed),
    xpEarned: Math.max(0, Math.min(500000, Math.round(Number(d.xpEarned) || 0)))
  };
}

export async function importProgressJson(rawText) {
  let data;
  try {
    data = safeJsonParse(rawText);
  } catch (err) {
    return { ok: false, errors: [`Format JSON tidak valid: ${err.message}`] };
  }

  const errors = [];
  if (!data || typeof data !== 'object' || data.app !== 'SNBT Kebut') {
    errors.push("File bukan cadangan resmi SNBT Kebut (field 'app' harus 'SNBT Kebut').");
  }
  if (!Array.isArray(data?.sessions)) errors.push("Field 'sessions' wajib berupa array.");
  if (!Array.isArray(data?.attempts)) errors.push("Field 'attempts' wajib berupa array.");
  if (!Array.isArray(data?.dailyActivity)) errors.push("Field 'dailyActivity' wajib berupa array.");
  if (Array.isArray(data?.sessions) && data.sessions.length > MAX_ARRAY_ITEMS) errors.push('Jumlah sessions melebihi batas maksimal.');
  if (Array.isArray(data?.attempts) && data.attempts.length > MAX_ARRAY_ITEMS * 5) errors.push('Jumlah attempts melebihi batas maksimal.');
  if (Array.isArray(data?.dailyActivity) && data.dailyActivity.length > 5000) errors.push('Jumlah dailyActivity melebihi batas maksimal.');
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const db = await getDB();
  await clearUserProgressStores();

  // Hanya impor soal kustom ('imported') agar bank soal bawaan (MathML) tidak tertimpa versi lama
  if (Array.isArray(data.questions) && data.questions.length > 0) {
    const customQuestions = data.questions.filter((q) => q && q.source === 'imported');
    const validatedCustom = customQuestions.length > 0 ? validateQuestionsPayload(customQuestions) : null;
    if (validatedCustom && validatedCustom.items.length > 0) {
      await putManyRecords(db, STORES.QUESTIONS, validatedCustom.items);
    }
  }

  // Gabungkan progres/catatan materi ke topik yang ada tanpa menimpa ringkasan bawaan
  const existingMateri = await getAllMateri();
  const rewardedMateriIds = [];
  if (Array.isArray(data.materi) && data.materi.length > 0 && existingMateri.length > 0) {
    const backupMateriMap = new Map(data.materi.filter((m) => m && typeof m.id === 'string').map((m) => [m.id, m]));
    const updatedMateri = existingMateri.map((m) => {
      const bm = backupMateriMap.get(m.id);
      if (!bm) return m;
      const status = VALID_MATERI_STATUS.has(bm.status) ? bm.status : m.status;
      const xpRewarded = Boolean(bm.xpRewarded || status === 'selesai');
      if (xpRewarded) rewardedMateriIds.push(m.id);
      const safeYt = normalizeYouTubeId(typeof bm.youtube_video_id === 'string' ? bm.youtube_video_id : '');
      return {
        ...m,
        status,
        catatan: typeof bm.catatan === 'string' ? cleanStr(bm.catatan, 20000) : m.catatan,
        youtube_video_id: safeYt || m.youtube_video_id,
        xpRewarded
      };
    });
    await putManyRecords(db, STORES.MATERI, updatedMateri);
  }

  // Sanitasi dan hitung ulang batas XP wajar dari sesi & materi tervalidasi agar angka XP & konten JSON tidak bisa dimanipulasi bebas
  const safeSessions = data.sessions.map(sanitizeSessionRecord).filter(Boolean);
  const safeAttempts = data.attempts.map(sanitizeAttemptRecord).filter(Boolean);
  const safeDailyActivity = data.dailyActivity.map(sanitizeDailyRecord).filter(Boolean);

  await putManyRecords(db, STORES.SESSIONS, safeSessions);
  await putManyRecords(db, STORES.ATTEMPTS, safeAttempts);
  await putManyRecords(db, STORES.DAILY_ACTIVITY, safeDailyActivity);

  const verifiedXp = safeSessions.reduce((sum, s) => sum + (s.xpEarned || 0), 0)
    + (rewardedMateriIds.length * MATERI_FINISH_XP);
  const rawImportedXp = Math.max(0, Number(data.profile?.xp) || 0);
  const safeXp = Math.min(rawImportedXp || verifiedXp, Math.max(verifiedXp, 0));

  if (data.profile && typeof data.profile === 'object') {
    const p = data.profile;
    const currentStreak = Math.max(0, Math.min(5000, Math.round(Number(p.currentStreak) || 0)));
    const longestStreak = Math.max(currentStreak, Math.min(5000, Math.round(Number(p.longestStreak) || 0)));
    await saveProfile({
      id: 'main',
      xp: safeXp,
      level: levelFromXp(safeXp),
      currentStreak,
      longestStreak,
      streakFreezes: Math.max(0, Math.min(1000, Math.round(Number(p.streakFreezes) || 0))),
      lastGoalMetDate: /^\d{4}-\d{2}-\d{2}$/.test(String(p.lastGoalMetDate || '')) ? String(p.lastGoalMetDate) : '',
      lastFreezeAwardedStreak: Math.max(0, Math.min(5000, Math.round(Number(p.lastFreezeAwardedStreak) || 0))),
      unlockedBadges: Array.isArray(p.unlockedBadges)
        ? [...new Set(p.unlockedBadges.filter((b) => typeof b === 'string').map((b) => cleanStr(b, 80)).filter(Boolean))].slice(0, 50)
        : [],
      lastTopicId: cleanStr(String(p.lastTopicId || ''), 128),
      lastSubtestId: cleanStr(String(p.lastSubtestId || ''), 64),
      rewardedMateriIds: [...new Set([
        ...(Array.isArray(p.rewardedMateriIds) ? p.rewardedMateriIds.filter((id) => typeof id === 'string').map((id) => cleanStr(id, 128)).filter(Boolean) : []),
        ...rewardedMateriIds
      ])].slice(0, 500)
    });
  }
  if (data.settings && typeof data.settings === 'object') {
    saveSettings({
      theme: data.settings.theme === 'dark' ? 'dark' : 'light',
      uiStyle: data.settings.uiStyle === 'ringan' ? 'ringan' : 'glass',
      soundEnabled: data.settings.soundEnabled !== false,
      dailyGoalQuestions: Math.max(5, Math.min(200, Number(data.settings.dailyGoalQuestions) || 10)),
      dailyGoalMateri: Math.max(1, Math.min(20, Number(data.settings.dailyGoalMateri) || 1)),
      utbkDate: data.settings.utbkDate || '2027-05-15',
      reminderEnabled: Boolean(data.settings.reminderEnabled),
      reminderTime: data.settings.reminderTime || '19:30'
    });
  }

  await reconcileMotivationState();

  return {
    ok: true,
    errors: [],
    sessionsCount: safeSessions.length,
    attemptsCount: safeAttempts.length,
    daysCount: safeDailyActivity.length
  };
}
