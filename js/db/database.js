import {
  openDB,
  getRecord,
  getAllRecords,
  getByIndex,
  putRecord,
  putManyRecords,
  deleteRecord,
  clearStore
} from './idb.js';
import { isAttemptAnswered } from '../domain/quizEngine.js';

const DB_NAME = 'snbt-kebut-db';
const DB_VERSION = 1;
const SEED_BANK_VERSION = '2026-12-22-katkiel-v15-snbt2027-tryout';
const SEED_BANK_KEY = 'snbt_kebut_seed_bank_ver';
const SEED_MATERI_VERSION = '2026-12-22-materi-v5-mathml-exponents';
const SEED_MATERI_KEY = 'snbt_kebut_seed_materi_ver';

export const STORES = {
  SUBTESTS: 'subtests',
  QUESTIONS: 'questions',
  MATERI: 'materi',
  SESSIONS: 'sessions',
  ATTEMPTS: 'attempts',
  DAILY_ACTIVITY: 'dailyActivity',
  PROFILE: 'profile',
  ACTIVE_QUIZ: 'activeQuiz'
};

let dbPromise = null;

export function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, (db) => {
      if (!db.objectStoreNames.contains(STORES.SUBTESTS)) {
        db.createObjectStore(STORES.SUBTESTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.QUESTIONS)) {
        const qStore = db.createObjectStore(STORES.QUESTIONS, { keyPath: 'id' });
        qStore.createIndex('subtest', 'subtest', { unique: false });
        qStore.createIndex('topik', 'topik', { unique: false });
        qStore.createIndex('tingkat', 'tingkat', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.MATERI)) {
        const mStore = db.createObjectStore(STORES.MATERI, { keyPath: 'id' });
        mStore.createIndex('subtest', 'subtest', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.SESSIONS)) {
        const sStore = db.createObjectStore(STORES.SESSIONS, { keyPath: 'id' });
        sStore.createIndex('startedAt', 'startedAt', { unique: false });
        sStore.createIndex('mode', 'mode', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.ATTEMPTS)) {
        const aStore = db.createObjectStore(STORES.ATTEMPTS, { keyPath: 'id' });
        aStore.createIndex('sessionId', 'sessionId', { unique: false });
        aStore.createIndex('questionId', 'questionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.DAILY_ACTIVITY)) {
        db.createObjectStore(STORES.DAILY_ACTIVITY, { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains(STORES.PROFILE)) {
        db.createObjectStore(STORES.PROFILE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.ACTIVE_QUIZ)) {
        db.createObjectStore(STORES.ACTIVE_QUIZ, { keyPath: 'id' });
      }
    });
  }
  return dbPromise;
}

export function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function ensureSeeded() {
  const db = await getDB();

  const existingProfile = await getRecord(db, STORES.PROFILE, 'main');
  if (!existingProfile) {
    await putRecord(db, STORES.PROFILE, {
      id: 'main',
      xp: 0,
      level: 1,
      currentStreak: 0,
      longestStreak: 0,
      streakFreezes: 0,
      lastGoalMetDate: '',
      lastFreezeAwardedStreak: 0,
      unlockedBadges: [],
      lastTopicId: '',
      lastSubtestId: '',
      rewardedMateriIds: []
    });
  }

  const loadedSeedVer = localStorage.getItem(SEED_BANK_KEY);
  let subtests = await getAllRecords(db, STORES.SUBTESTS);
  if (subtests.length === 0 || loadedSeedVer !== SEED_BANK_VERSION) {
    const res = await fetch('./assets/subtests.json');
    if (!res.ok) throw new Error('Gagal memuat konfigurasi subtest (assets/subtests.json)');
    const rawSubtests = await res.json();
    subtests = rawSubtests.map((item, idx) => ({ ...item, order: idx }));
    await clearStore(db, STORES.SUBTESTS);
    await putManyRecords(db, STORES.SUBTESTS, subtests);
  }

  const existingQuestions = await getAllRecords(db, STORES.QUESTIONS);
  const needsReseed = existingQuestions.length === 0 || loadedSeedVer !== SEED_BANK_VERSION;

  if (needsReseed) {
    // Ambil semua file soal lebih dulu sebelum menyentuh IndexedDB agar fetch yang gagal tidak pernah mengosongkan bank soal.
    const importedQuestions = existingQuestions.filter((q) => q.source === 'imported');
    const importedIds = new Set(importedQuestions.map((q) => q.id));
    const allSeedQuestions = [];
    let allFetchesOk = true;

    const results = await Promise.all(
      subtests.map(async (subtest) => {
        try {
          const res = await fetch(`./assets/questions/${subtest.id}.json`);
          if (!res.ok) {
            console.warn(`Gagal memuat soal ${subtest.id}: HTTP ${res.status}`);
            return { ok: false, list: [] };
          }
          const list = await res.json();
          if (!Array.isArray(list)) {
            return { ok: false, list: [] };
          }
          return { ok: true, list };
        } catch (err) {
          console.warn(`Gagal fetch soal ${subtest.id}:`, err);
          return { ok: false, list: [] };
        }
      })
    );

    for (const r of results) {
      if (!r.ok) {
        allFetchesOk = false;
        continue;
      }
      for (const q of r.list) {
        if (!importedIds.has(q.id)) {
          allSeedQuestions.push({ ...q, source: 'seed' });
        }
      }
    }

    if (allSeedQuestions.length > 0) {
      // Hapus hanya jika semua file berhasil dimuat, lalu tulis ulang seluruh soal seed + impor dalam satu batch.
      if (allFetchesOk) {
        await clearStore(db, STORES.QUESTIONS);
        await putManyRecords(db, STORES.QUESTIONS, [...allSeedQuestions, ...importedQuestions]);
        if (loadedSeedVer !== SEED_BANK_VERSION) {
          await deleteRecord(db, STORES.ACTIVE_QUIZ, 'current');
        }
        try {
          localStorage.setItem(SEED_BANK_KEY, SEED_BANK_VERSION);
        } catch {
          // Abaikan
        }
      } else {
        // Tetap simpan hasil yang berhasil dimuat tanpa menandai versi selesai agar reload berikutnya melengkapi sisanya.
        await putManyRecords(db, STORES.QUESTIONS, allSeedQuestions);
      }
    }
  }

  const existingMateri = await getAllRecords(db, STORES.MATERI);
  const loadedMateriVer = localStorage.getItem(SEED_MATERI_KEY);
  if (existingMateri.length === 0 || loadedMateriVer !== SEED_MATERI_VERSION) {
    try {
      const mRes = await fetch('./assets/materi.json');
      if (mRes.ok) {
        const materiList = await mRes.json();
        const existingMateriMap = new Map(existingMateri.map((m) => [m.id, m]));
        const normalizedMateri = materiList.map((m, idx) => {
          const prev = existingMateriMap.get(m.id);
          if (prev) {
            return {
              ...m,
              status: prev.status || m.status || 'belum',
              catatan: typeof prev.catatan === 'string' ? prev.catatan : (m.catatan || ''),
              youtube_video_id: (prev.youtube_video_id || '').trim() || (m.youtube_video_id || '').trim(),
              xpRewarded: Boolean(prev.xpRewarded || prev.status === 'selesai'),
              order: idx
            };
          }
          return {
            status: 'belum',
            catatan: '',
            youtube_video_id: '',
            linked_question_ids: [],
            xpRewarded: false,
            ...m,
            order: idx
          };
        });
        await putManyRecords(db, STORES.MATERI, normalizedMateri);
        try {
          localStorage.setItem(SEED_MATERI_KEY, SEED_MATERI_VERSION);
        } catch {
          // Abaikan
        }
      }
    } catch (err) {
      console.warn('Gagal seed materi.json:', err);
    }
  }

  return { subtests };
}

export async function getSubtests() {
  const db = await getDB();
  const list = await getAllRecords(db, STORES.SUBTESTS);
  return list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function getAllQuestions() {
  const db = await getDB();
  return getAllRecords(db, STORES.QUESTIONS);
}

export async function getQuestionsBySubtest(subtestId) {
  const db = await getDB();
  return getByIndex(db, STORES.QUESTIONS, 'subtest', subtestId);
}

export async function upsertQuestions(questions) {
  const db = await getDB();
  await putManyRecords(db, STORES.QUESTIONS, questions);
}

export async function saveActiveQuiz(quizState) {
  const db = await getDB();
  await putRecord(db, STORES.ACTIVE_QUIZ, { id: 'current', ...quizState, updatedAt: Date.now() });
}

export async function getActiveQuiz() {
  const db = await getDB();
  return getRecord(db, STORES.ACTIVE_QUIZ, 'current');
}

export async function clearActiveQuiz() {
  const db = await getDB();
  await deleteRecord(db, STORES.ACTIVE_QUIZ, 'current');
}

export async function saveCompletedSession(session, attempts) {
  const db = await getDB();
  await putRecord(db, STORES.SESSIONS, session);
  await putManyRecords(db, STORES.ATTEMPTS, attempts);
}

export async function updateSession(session) {
  const db = await getDB();
  await putRecord(db, STORES.SESSIONS, session);
}

export async function getSessionById(id) {
  const db = await getDB();
  return getRecord(db, STORES.SESSIONS, id);
}

export async function getAllSessions() {
  const db = await getDB();
  const list = await getAllRecords(db, STORES.SESSIONS);
  return list.sort((a, b) => b.startedAt - a.startedAt);
}

export async function getAttemptsBySession(sessionId) {
  const db = await getDB();
  return getByIndex(db, STORES.ATTEMPTS, 'sessionId', sessionId);
}

export async function getAllAttempts() {
  const db = await getDB();
  return getAllRecords(db, STORES.ATTEMPTS);
}

export async function getWrongOrFlaggedQuestionIds() {
  const attempts = await getAllAttempts();
  // Kumpulkan status terbaru tiap soal yang benar-benar dijawab atau ditandai ragu-ragu; soal yang dilewati kosong tidak membanjiri daftar review
  const latestByQuestion = new Map();
  const sorted = [...attempts].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  for (const att of sorted) {
    const prev = latestByQuestion.get(att.questionId) || { needsFix: false, latestFlagged: false };
    const answered = isAttemptAnswered(att);
    latestByQuestion.set(att.questionId, {
      needsFix: answered ? !att.isCorrect : prev.needsFix,
      latestFlagged: Boolean(att.isFlagged)
    });
  }
  const ids = [];
  for (const [qId, status] of latestByQuestion.entries()) {
    if (status.needsFix || status.latestFlagged) {
      ids.push(qId);
    }
  }
  return ids;
}

export async function getProfile() {
  const db = await getDB();
  return getRecord(db, STORES.PROFILE, 'main');
}

export async function saveProfile(profile) {
  const db = await getDB();
  return putRecord(db, STORES.PROFILE, { ...profile, id: 'main' });
}

export async function getDailyActivity(dateStr) {
  const db = await getDB();
  return getRecord(db, STORES.DAILY_ACTIVITY, dateStr);
}

export async function saveDailyActivity(record) {
  const db = await getDB();
  return putRecord(db, STORES.DAILY_ACTIVITY, record);
}

export async function getAllDailyActivity() {
  const db = await getDB();
  return getAllRecords(db, STORES.DAILY_ACTIVITY);
}

export async function getAllMateri() {
  const db = await getDB();
  const list = await getAllRecords(db, STORES.MATERI);
  return list.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

export async function getMateriById(id) {
  const db = await getDB();
  return getRecord(db, STORES.MATERI, id);
}

export async function updateMateri(item) {
  const db = await getDB();
  return putRecord(db, STORES.MATERI, item);
}

export async function upsertMateri(items) {
  const db = await getDB();
  await putManyRecords(db, STORES.MATERI, items);
}

export async function clearUserProgressStores() {
  const db = await getDB();
  await clearStore(db, STORES.SESSIONS);
  await clearStore(db, STORES.ATTEMPTS);
  await clearStore(db, STORES.DAILY_ACTIVITY);
  await clearStore(db, STORES.ACTIVE_QUIZ);
}

export async function resetAllLocalUserData() {
  const db = await getDB();
  await clearUserProgressStores();
  await putRecord(db, STORES.PROFILE, {
    id: 'main',
    xp: 0,
    level: 1,
    currentStreak: 0,
    longestStreak: 0,
    streakFreezes: 0,
    lastGoalMetDate: '',
    lastFreezeAwardedStreak: 0,
    unlockedBadges: [],
    lastTopicId: '',
    lastSubtestId: '',
    rewardedMateriIds: []
  });
  const allMateri = await getAllRecords(db, STORES.MATERI);
  if (allMateri.length > 0) {
    const resetMateri = allMateri.map((m) => ({
      ...m,
      status: 'belum',
      catatan: '',
      xpRewarded: false
    }));
    await putManyRecords(db, STORES.MATERI, resetMateri);
  }
}
