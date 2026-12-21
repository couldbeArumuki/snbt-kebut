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

const VALID_TYPES = new Set(['pilihan_ganda', 'pilihan_majemuk_kompleks', 'isian_singkat', 'benar_salah']);
const VALID_LEVELS = new Set(['mudah', 'sedang', 'sulit']);
const VALID_MATERI_STATUS = new Set(['belum', 'sedang', 'selesai']);

export function validateQuestionsPayload(data) {
  const errors = [];
  if (!Array.isArray(data)) {
    return { valid: false, errors: ['File harus berupa array JSON [ ... ].'], items: [] };
  }
  if (data.length === 0) {
    return { valid: false, errors: ['Array soal kosong.'], items: [] };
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
    else if (seenIds.has(item.id.trim())) rowErrors.push(`duplikat id '${item.id}' di dalam file`);
    if (typeof item.subtest !== 'string' || !item.subtest.trim()) rowErrors.push("field 'subtest' wajib diisi");
    if (typeof item.topik !== 'string' || !item.topik.trim()) rowErrors.push("field 'topik' wajib diisi");
    if (!VALID_TYPES.has(item.tipe)) {
      rowErrors.push("field 'tipe' harus pilihan_ganda, pilihan_majemuk_kompleks, isian_singkat, atau benar_salah");
    }
    if (typeof item.soal !== 'string' || !item.soal.trim()) rowErrors.push("field 'soal' wajib diisi");
    if (typeof item.pembahasan !== 'string' || !item.pembahasan.trim()) rowErrors.push("field 'pembahasan' wajib diisi");
    if (!VALID_LEVELS.has(item.tingkat)) rowErrors.push("field 'tingkat' harus mudah, sedang, atau sulit");

    if (item.tipe === 'pilihan_ganda' || item.tipe === 'pilihan_majemuk_kompleks') {
      if (!Array.isArray(item.opsi) || item.opsi.length < 2 || item.opsi.some((o) => typeof o !== 'string' || !o.trim())) {
        rowErrors.push("field 'opsi' wajib array minimal 2 teks pilihan");
      }
    }

    if (item.tipe === 'benar_salah') {
      if (!Array.isArray(item.pernyataan) || item.pernyataan.length === 0 || item.pernyataan.some((p) => typeof p !== 'string' || !p.trim())) {
        rowErrors.push("field 'pernyataan' wajib array minimal 1 teks pernyataan untuk benar_salah");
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
    } else if (typeof item.jawaban_benar !== 'string' || !item.jawaban_benar.trim()) {
      rowErrors.push("field 'jawaban_benar' wajib string non-kosong");
    }

    if (rowErrors.length > 0) {
      errors.push(`${rowLabel}: ${rowErrors.join('; ')}.`);
    } else {
      const cleanId = item.id.trim();
      seenIds.add(cleanId);
      validItems.push({
        id: cleanId,
        subtest: item.subtest.trim(),
        topik: item.topik.trim(),
        tipe: item.tipe,
        teks_stimulus: typeof item.teks_stimulus === 'string' ? item.teks_stimulus : '',
        gambar: typeof item.gambar === 'string' ? item.gambar.trim() : '',
        soal: item.soal.trim(),
        opsi: Array.isArray(item.opsi) ? item.opsi.map((o) => String(o)) : [],
        ...(item.tipe === 'benar_salah' ? { pernyataan: item.pernyataan.map((p) => String(p).trim()) } : {}),
        jawaban_benar: item.jawaban_benar,
        pembahasan: item.pembahasan.trim(),
        tingkat: item.tingkat,
        contoh: Boolean(item.contoh),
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
      const cleanId = item.id.trim();
      seenIds.add(cleanId);
      validItems.push({
        id: cleanId,
        subtest: item.subtest.trim(),
        judul: item.judul.trim(),
        youtube_video_id: typeof item.youtube_video_id === 'string' ? item.youtube_video_id.trim() : '',
        catatan: typeof item.catatan === 'string' ? item.catatan : '',
        status: VALID_MATERI_STATUS.has(item.status) ? item.status : 'belum',
        linked_question_ids: Array.isArray(item.linked_question_ids) ? item.linked_question_ids.map(String) : []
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

export async function importQuestionsFromFile(file) {
  if (!file) return { ok: false, errors: ['Tidak ada file soal yang dipilih.'], added: 0, updated: 0 };
  return importQuestionsJson(await file.text());
}

export async function importMateriFromFile(file) {
  if (!file) return { ok: false, errors: ['Tidak ada file materi yang dipilih.'], added: 0, updated: 0 };
  return importMateriJson(await file.text());
}

export async function exportProgressJson() {
  return buildProgressExportObject();
}

export async function importProgressFromFile(file) {
  if (!file) return { ok: false, errors: ['Tidak ada file cadangan yang dipilih.'] };
  return importProgressJson(await file.text());
}

export async function importQuestionsJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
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
    parsed = JSON.parse(rawText);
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

export async function importProgressJson(rawText) {
  let data;
  try {
    data = JSON.parse(rawText);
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
      return {
        ...m,
        status,
        catatan: typeof bm.catatan === 'string' ? bm.catatan : m.catatan,
        youtube_video_id: typeof bm.youtube_video_id === 'string' ? bm.youtube_video_id : m.youtube_video_id,
        xpRewarded
      };
    });
    await putManyRecords(db, STORES.MATERI, updatedMateri);
  }

  // Hitung ulang batas XP wajar dari sesi & materi tervalidasi agar angka XP di JSON tidak bisa dimanipulasi bebas
  const safeSessions = data.sessions.map((s) => {
    const qCount = Math.max(0, Math.min(2000, Number(s?.totalQuestions) || 0));
    const ansCount = Math.max(0, Math.min(qCount, Number(s?.answeredCount ?? qCount) || 0));
    const maxSessionXp = ansCount * 45 + (s?.mode === 'tryout' && ansCount > 0 ? 50 : 0);
    const cappedXp = ansCount === 0 ? 0 : Math.max(0, Math.min(Number(s?.xpEarned) || 0, maxSessionXp));
    return {
      ...s,
      answeredCount: ansCount,
      xpEarned: cappedXp
    };
  });

  await putManyRecords(db, STORES.SESSIONS, safeSessions);
  await putManyRecords(db, STORES.ATTEMPTS, data.attempts);
  await putManyRecords(db, STORES.DAILY_ACTIVITY, data.dailyActivity);

  const verifiedXp = safeSessions.reduce((sum, s) => sum + (s.xpEarned || 0), 0)
    + (rewardedMateriIds.length * MATERI_FINISH_XP);
  const rawImportedXp = Math.max(0, Number(data.profile?.xp) || 0);
  const safeXp = Math.min(rawImportedXp || verifiedXp, Math.max(verifiedXp, 0));

  if (data.profile && typeof data.profile === 'object') {
    await saveProfile({
      ...data.profile,
      id: 'main',
      xp: safeXp,
      level: levelFromXp(safeXp),
      streakFreezes: Math.max(0, Math.min(1000, Number(data.profile.streakFreezes) || 0)),
      rewardedMateriIds: [...new Set([
        ...(Array.isArray(data.profile.rewardedMateriIds) ? data.profile.rewardedMateriIds : []),
        ...rewardedMateriIds
      ])]
    });
  }
  if (data.settings && typeof data.settings === 'object') {
    saveSettings({
      theme: data.settings.theme === 'light' ? 'light' : 'dark',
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
    attemptsCount: data.attempts.length,
    daysCount: data.dailyActivity.length
  };
}
