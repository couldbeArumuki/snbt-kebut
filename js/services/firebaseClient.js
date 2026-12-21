import {
  getAllAttempts,
  getAllMateri,
  getProfile,
  resetAllLocalUserData,
  updateMateri,
  saveProfile
} from '../db/database.js';
import { BADGE_DEFINITIONS, levelFromXp, TIER_META } from '../domain/motivation.js';
import { isAttemptAnswered } from '../domain/quizEngine.js';
import { loadSettings, saveSettings } from '../state/settings.js';

const FIREBASE_CDN = 'https://www.gstatic.com/firebasejs/11.4.0';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
});

export const CHEER_PRESETS = [
  'Semangat pejuang PTN, pasti bisa!',
  'Keren banget konsistensimu!',
  'Gas terus sampai lolos UTBK!',
  'Inspiratif, ayo kejar target bareng!'
];

let initPromise = null;
let sdk = null;
let fbAuth = null;
let fbDb = null;
let googleProvider = null;
let authReady = false;
let currentUser = null;
const authListeners = new Set();

function safeTrim(str, maxLen) {
  return String(str || '').trim().slice(0, maxLen);
}

export function safePhotoUrl(url) {
  const cleaned = safeTrim(url, 500);
  if (!cleaned) return '';
  if (!/^https:\/\/[a-zA-Z0-9._~:/?#@!$&'()*+,;=%-]+$/.test(cleaned)) return '';
  return cleaned;
}

function clampInt(val, min, max) {
  const n = Math.round(Number(val) || 0);
  return Math.max(min, Math.min(max, n));
}

function isValidDocId(id) {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: fbAuth?.currentUser?.uid || null,
      email: fbAuth?.currentUser?.email || null,
      emailVerified: fbAuth?.currentUser?.emailVerified ?? null,
      isAnonymous: fbAuth?.currentUser?.isAnonymous ?? null,
      tenantId: fbAuth?.currentUser?.tenantId || null,
      providerInfo: fbAuth?.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId || null,
        email: provider.email || null
      })) || []
    },
    operationType,
    path: path || null
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function parseFriendlyError(err) {
  const raw = err instanceof Error ? err.message : String(err || '');
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error) {
      if (parsed.error.includes('permission') || parsed.error.includes('PERMISSION_DENIED')) {
        return 'Akses ditolak oleh aturan keamanan Firestore. Pastikan kamu sudah login dengan akun Google terverifikasi.';
      }
      if (parsed.error.includes('Quota exceeded')) {
        return 'Kuota harian gratis Firestore sedang penuh dan akan reset besok.';
      }
      if (parsed.error.includes('offline') || parsed.error.includes('network')) {
        return 'Tidak dapat terhubung ke server. Periksa koneksi internetmu.';
      }
      return parsed.error;
    }
  } catch {
    // bukan JSON error
  }
  if (raw.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `Domain "${host}" belum diizinkan di Firebase Auth (auth/unauthorized-domain). Tambahkan domain ini di Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (raw.includes('operation-not-allowed')) {
    return 'Login Google belum diaktifkan di Firebase Console (Authentication → Sign-in method → Google).';
  }
  if (raw.includes('popup-closed-by-user')) return 'Jendela login ditutup sebelum selesai.';
  if (raw.includes('cancelled-popup-request')) return 'Permintaan login sebelumnya dibatalkan. Silakan coba lagi.';
  if (raw.includes('popup-blocked')) return 'Popup login diblokir browser. Izinkan popup untuk situs ini.';
  if (raw.includes('web-storage-unsupported')) return 'Browser memblokir penyimpanan/cookie yang dibutuhkan untuk login Google.';
  if (raw.includes('network-request-failed') || raw.includes('offline') || raw.includes('Failed to fetch')) {
    return 'Koneksi internet diperlukan untuk fitur online.';
  }
  return raw || 'Terjadi kesalahan saat menghubungi server.';
}

async function testConnection() {
  if (!fbDb || !sdk) return;
  try {
    await sdk.getDocFromServer(sdk.doc(fbDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function ensureFirebase() {
  if (sdk && fbDb && fbAuth) return { sdk, auth: fbAuth, db: fbDb };
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const [cfgRes, appMod, authMod, fsMod] = await Promise.all([
      fetch('./firebase-applet-config.json', { cache: 'no-cache' }),
      import(`${FIREBASE_CDN}/firebase-app.js`),
      import(`${FIREBASE_CDN}/firebase-auth.js`),
      import(`${FIREBASE_CDN}/firebase-firestore.js`)
    ]);

    if (!cfgRes.ok) {
      throw new Error('Konfigurasi Firebase belum tersedia.');
    }
    const cfg = await cfgRes.json();
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(cfg);

    // CRITICAL: Always pass firestoreDatabaseId explicitly
    fbDb = fsMod.getFirestore(app, cfg.firestoreDatabaseId);
    fbAuth = authMod.getAuth(app);
    googleProvider = new authMod.GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    sdk = {
      ...authMod,
      ...fsMod
    };

    authMod.onAuthStateChanged(fbAuth, (user) => {
      currentUser = user || null;
      authReady = true;
      if (currentUser) {
        const photo = safePhotoUrl(currentUser.photoURL);
        if (photo && loadSettings().profilePhotoUrl !== photo) {
          saveSettings({ profilePhotoUrl: photo });
        }
      }
      authListeners.forEach((cb) => {
        try {
          cb({ user: currentUser, authReady });
        } catch {
          // Abaikan error listener
        }
      });
    });

    if (typeof window !== 'undefined') {
      testConnection();
    }

    return { sdk, auth: fbAuth, db: fbDb };
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export function getAuthSnapshot() {
  return { user: currentUser, authReady };
}

export function subscribeAuth(cb) {
  authListeners.add(cb);
  if (authReady) {
    cb({ user: currentUser, authReady });
  }
  return () => authListeners.delete(cb);
}

function finalizeSignedInUser(result) {
  currentUser = result.user;
  authReady = true;
  const photo = safePhotoUrl(result.user?.photoURL);
  if (photo) {
    saveSettings({ profilePhotoUrl: photo });
  }
  return result.user;
}

export function signInWithGoogle() {
  // Call signInWithPopup synchronously within the tap gesture when initialized to avoid mobile popup blockers
  if (sdk && fbAuth && googleProvider) {
    return sdk.signInWithPopup(fbAuth, googleProvider).then(finalizeSignedInUser);
  }
  return ensureFirebase().then(({ auth, sdk: mod }) =>
    mod.signInWithPopup(auth, googleProvider).then(finalizeSignedInUser)
  );
}

export async function signOutUser() {
  const { auth, sdk: mod } = await ensureFirebase();
  await mod.signOut(auth);
  currentUser = null;
  saveSettings({ profilePhotoUrl: '' });
}

function computeHighestTier(unlockedBadges) {
  const set = new Set(unlockedBadges || []);
  let bestKey = 'none';
  let bestRank = 0;
  for (const b of BADGE_DEFINITIONS) {
    if (set.has(b.id)) {
      const rank = TIER_META[b.tier]?.rank || 0;
      if (rank > bestRank) {
        bestRank = rank;
        bestKey = b.tier;
      }
    }
  }
  return bestKey;
}

export async function computeLocalOnlineStats() {
  const [profileRaw, attempts, allMateri] = await Promise.all([
    getProfile(),
    getAllAttempts(),
    getAllMateri()
  ]);
  const settings = loadSettings();
  const profile = profileRaw || {
    xp: 0,
    level: 1,
    currentStreak: 0,
    longestStreak: 0,
    streakFreezes: 0,
    lastGoalMetDate: '',
    unlockedBadges: []
  };

  const answeredAttempts = attempts.filter(isAttemptAnswered);
  const totalQuestions = clampInt(answeredAttempts.length, 0, 1000000);
  const totalCorrect = clampInt(answeredAttempts.filter((a) => a.isCorrect).length, 0, totalQuestions);
  const accuracyPercent = totalQuestions > 0 ? clampInt(Math.round((totalCorrect / totalQuestions) * 100), 0, 100) : 0;
  const materiDoneIds = allMateri.filter((m) => m.status === 'selesai').map((m) => safeTrim(m.id, 80)).slice(0, 120);
  const unlockedBadges = (profile.unlockedBadges || []).map((id) => safeTrim(id, 80)).slice(0, 30);
  const xp = clampInt(profile.xp, 0, 5000000);
  const level = clampInt(levelFromXp(xp), 1, 50000);
  const currentStreak = clampInt(profile.currentStreak, 0, 5000);
  const longestStreak = Math.max(currentStreak, clampInt(profile.longestStreak, 0, 5000));

  return {
    xp,
    level,
    currentStreak,
    longestStreak,
    streakFreezes: clampInt(profile.streakFreezes, 0, 1000),
    lastGoalMetDate: safeTrim(profile.lastGoalMetDate, 10),
    totalQuestions,
    totalCorrect,
    accuracyPercent,
    materiDoneCount: clampInt(materiDoneIds.length, 0, 500),
    materiDoneIds,
    unlockedBadges,
    badgeCount: clampInt(unlockedBadges.length, 0, 50),
    highestTier: computeHighestTier(unlockedBadges),
    settings
  };
}

export async function fetchLeaderboard({ limitCount = 50 } = {}) {
  const { db, sdk: mod } = await ensureFirebase();
  const path = 'leaderboard';
  try {
    const q = mod.query(
      mod.collection(db, path),
      mod.where('showOnLeaderboard', '==', true),
      mod.limit(clampInt(limitCount, 1, 50))
    );
    const snap = await mod.getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMyLeaderboardEntry() {
  const { auth, db, sdk: mod } = await ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid || !isValidDocId(uid)) return null;
  const path = `leaderboard/${uid}`;
  try {
    const snap = await mod.getDoc(mod.doc(db, 'leaderboard', uid));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function publishOnlineProfileAndSync({
  displayName,
  targetPtn,
  bio,
  showOnLeaderboard = true
} = {}) {
  const { auth, db, sdk: mod } = await ensureFirebase();
  const user = auth.currentUser;
  if (!user || !isValidDocId(user.uid)) {
    throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  }
  const uid = user.uid;
  const stats = await computeLocalOnlineStats();

  const cleanName = safeTrim(
    displayName ?? stats.settings.profileName ?? user.displayName ?? 'Pelajar SNBT',
    40
  ) || 'Pelajar SNBT';
  const cleanTarget = safeTrim(targetPtn ?? stats.settings.profileTarget ?? '', 80);
  const cleanBio = safeTrim(bio ?? '', 120);
  const cleanEmail = safeTrim(user.email || '', 160);
  const cleanPhoto = safePhotoUrl(user.photoURL || stats.settings.profilePhotoUrl || '');

  // Sync nickname, target & Google photo locally too so Pengaturan & Home stay consistent
  saveSettings({
    profileName: cleanName,
    profileTarget: cleanTarget,
    profilePhotoUrl: cleanPhoto
  });

  // 1. Save isolated PII record (/userPrivate/{uid})
  const privRef = mod.doc(db, 'userPrivate', uid);
  const privPath = `userPrivate/${uid}`;
  try {
    const existingPriv = await mod.getDoc(privRef);
    if (existingPriv.exists()) {
      await mod.updateDoc(privRef, {
        email: cleanEmail,
        updatedAt: mod.serverTimestamp()
      });
    } else {
      await mod.setDoc(privRef, {
        userId: uid,
        email: cleanEmail,
        createdAt: mod.serverTimestamp(),
        updatedAt: mod.serverTimestamp()
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privPath);
  }

  // 2. Save public non-PII leaderboard entry (/leaderboard/{uid})
  const lbRef = mod.doc(db, 'leaderboard', uid);
  const lbPath = `leaderboard/${uid}`;
  const lbPayload = {
    displayName: cleanName,
    photoURL: cleanPhoto,
    targetPtn: cleanTarget,
    bio: cleanBio,
    xp: stats.xp,
    level: stats.level,
    currentStreak: stats.currentStreak,
    longestStreak: stats.longestStreak,
    totalQuestions: stats.totalQuestions,
    totalCorrect: stats.totalCorrect,
    accuracyPercent: stats.accuracyPercent,
    materiDoneCount: stats.materiDoneCount,
    badgeCount: stats.badgeCount,
    highestTier: stats.highestTier,
    showOnLeaderboard: Boolean(showOnLeaderboard),
    updatedAt: mod.serverTimestamp()
  };

  try {
    const existingLb = await mod.getDoc(lbRef);
    if (existingLb.exists()) {
      await mod.updateDoc(lbRef, lbPayload);
    } else {
      await mod.setDoc(lbRef, {
        userId: uid,
        ...lbPayload,
        createdAt: mod.serverTimestamp()
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, lbPath);
  }

  // 3. Save private cloud backup snapshot (/userBackups/{uid}) — excludes API keys
  const bkRef = mod.doc(db, 'userBackups', uid);
  const bkPath = `userBackups/${uid}`;
  const bkPayload = {
    xp: stats.xp,
    level: stats.level,
    currentStreak: stats.currentStreak,
    longestStreak: stats.longestStreak,
    streakFreezes: stats.streakFreezes,
    lastGoalMetDate: stats.lastGoalMetDate,
    unlockedBadges: stats.unlockedBadges,
    dailyGoalQuestions: clampInt(stats.settings.dailyGoalQuestions, 5, 200),
    dailyGoalMateri: clampInt(stats.settings.dailyGoalMateri, 1, 20),
    utbkDate: safeTrim(stats.settings.utbkDate, 10),
    profileName: cleanName,
    profileTarget: cleanTarget,
    materiDoneIds: stats.materiDoneIds,
    updatedAt: mod.serverTimestamp()
  };

  try {
    const existingBk = await mod.getDoc(bkRef);
    if (existingBk.exists()) {
      await mod.updateDoc(bkRef, bkPayload);
    } else {
      await mod.setDoc(bkRef, {
        userId: uid,
        ...bkPayload,
        createdAt: mod.serverTimestamp()
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, bkPath);
  }

  return { ok: true, entry: { userId: uid, ...lbPayload } };
}

export async function restoreFromCloudBackup() {
  const { auth, db, sdk: mod } = await ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid || !isValidDocId(uid)) {
    throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  }
  const bkPath = `userBackups/${uid}`;
  let data = null;
  try {
    const snap = await mod.getDoc(mod.doc(db, 'userBackups', uid));
    if (!snap.exists()) {
      return { ok: false, reason: 'not_found' };
    }
    data = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, bkPath);
  }

  const localProfile = (await getProfile()) || {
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
    lastSubtestId: ''
  };

  const cleanDate = (val) => {
    const s = safeTrim(val, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  };
  const cleanIdList = (arr, maxItems) => (
    Array.isArray(arr)
      ? arr.filter((x) => typeof x === 'string').map((x) => safeTrim(x, 80)).filter(Boolean).slice(0, maxItems)
      : []
  );

  const cloudBadges = cleanIdList(data.unlockedBadges, 30);
  const cloudMateriIds = cleanIdList(data.materiDoneIds, 120);
  const mergedXp = clampInt(Math.max(localProfile.xp || 0, clampInt(data.xp, 0, 5000000)), 0, 5000000);
  const mergedBadges = [...new Set([...(localProfile.unlockedBadges || []), ...cloudBadges])];
  const mergedRewardedMateri = [...new Set([
    ...(Array.isArray(localProfile.rewardedMateriIds) ? localProfile.rewardedMateriIds : []),
    ...cloudMateriIds
  ])];
  const restoredCurrentStreak = clampInt(Math.max(localProfile.currentStreak || 0, clampInt(data.currentStreak, 0, 5000)), 0, 5000);
  const restoredLongestStreak = clampInt(
    Math.max(restoredCurrentStreak, localProfile.longestStreak || 0, clampInt(data.longestStreak, 0, 5000)),
    0,
    5000
  );
  const cloudGoalDate = cleanDate(data.lastGoalMetDate);
  const localGoalDate = cleanDate(localProfile.lastGoalMetDate);

  await saveProfile({
    ...localProfile,
    xp: mergedXp,
    level: levelFromXp(mergedXp),
    currentStreak: restoredCurrentStreak,
    longestStreak: restoredLongestStreak,
    streakFreezes: clampInt(Math.max(localProfile.streakFreezes || 0, clampInt(data.streakFreezes, 0, 1000)), 0, 1000),
    lastGoalMetDate: cloudGoalDate > localGoalDate ? cloudGoalDate : localGoalDate,
    unlockedBadges: mergedBadges,
    rewardedMateriIds: mergedRewardedMateri
  });

  if (cloudMateriIds.length > 0) {
    const doneSet = new Set(cloudMateriIds);
    const allMateri = await getAllMateri();
    let updatedMateri = 0;
    for (const m of allMateri) {
      if (doneSet.has(m.id) && (m.status !== 'selesai' || !m.xpRewarded)) {
        await updateMateri({ ...m, status: 'selesai', xpRewarded: true });
        updatedMateri += 1;
      }
    }
    data._restoredMateriCount = updatedMateri;
  }

  saveSettings({
    dailyGoalQuestions: clampInt(data.dailyGoalQuestions, 5, 200),
    dailyGoalMateri: clampInt(data.dailyGoalMateri, 1, 20),
    utbkDate: cleanDate(data.utbkDate) || '2027-05-15',
    ...(data.profileName ? { profileName: safeTrim(data.profileName, 40) } : {}),
    ...(data.profileTarget ? { profileTarget: safeTrim(data.profileTarget, 80) } : {})
  });

  return {
    ok: true,
    xp: mergedXp,
    badgesCount: mergedBadges.length,
    restoredMateriCount: data._restoredMateriCount || 0
  };
}

async function deleteCheersMatching(db, mod, field, uid) {
  const deletedIds = new Set();
  for (let round = 0; round < 5; round += 1) {
    const q = mod.query(
      mod.collection(db, 'cheers'),
      mod.where(field, '==', uid),
      mod.limit(50)
    );
    const snap = await mod.getDocs(q);
    if (snap.empty) break;
    let progressed = 0;
    for (const d of snap.docs) {
      if (deletedIds.has(d.id)) continue;
      deletedIds.add(d.id);
      await mod.deleteDoc(mod.doc(db, 'cheers', d.id));
      progressed += 1;
    }
    if (snap.size < 50 || progressed === 0) break;
  }
  return deletedIds.size;
}

export async function deleteMyOnlineData({ resetLocal = true } = {}) {
  const { auth, db, sdk: mod } = await ensureFirebase();
  const user = auth.currentUser;
  const uid = user?.uid;
  if (!uid || !isValidDocId(uid)) {
    throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  }

  try {
    await user.getIdToken(true);
  } catch {
    // Lanjut memakai token aktif jika refresh tidak tersedia
  }

  const paths = [
    ['leaderboard', uid],
    ['userBackups', uid],
    ['userPrivate', uid]
  ];
  const errors = [];

  for (const [col, id] of paths) {
    try {
      await mod.deleteDoc(mod.doc(db, col, id));
    } catch (error) {
      errors.push({ path: `${col}/${id}`, error });
    }
  }

  try {
    await deleteCheersMatching(db, mod, 'toUserId', uid);
  } catch (error) {
    errors.push({ path: 'cheers(toUserId)', error });
  }

  try {
    await deleteCheersMatching(db, mod, 'fromUserId', uid);
  } catch (error) {
    errors.push({ path: 'cheers(fromUserId)', error });
  }

  if (resetLocal) {
    await resetAllLocalUserData();
    saveSettings({
      profileName: '',
      profileTarget: '',
      profileBio: '',
      profilePhotoUrl: '',
      lastReminderDate: ''
    });
  }

  if (errors.length > 0) {
    const first = errors[0];
    handleFirestoreError(first.error, OperationType.DELETE, first.path);
  }

  return { ok: true, resetLocal };
}

export async function sendCheer({ toUserId, message }) {
  const { auth, db, sdk: mod } = await ensureFirebase();
  const user = auth.currentUser;
  if (!user || !isValidDocId(user.uid)) {
    throw new Error('Silakan masuk dengan Google untuk mengirim semangat.');
  }
  if (!isValidDocId(toUserId) || toUserId === user.uid) {
    throw new Error('Penerima semangat tidak valid.');
  }
  const settings = loadSettings();
  const fromName = safeTrim(settings.profileName || user.displayName || 'Pejuang SNBT', 40) || 'Pejuang SNBT';
  const cleanMsg = safeTrim(message, 80) || CHEER_PRESETS[0];
  const cheerId = `${user.uid}_${toUserId}`;
  const ref = mod.doc(db, 'cheers', cheerId);
  const path = `cheers/${cheerId}`;

  try {
    const existing = await mod.getDoc(ref);
    if (existing.exists()) {
      await mod.updateDoc(ref, {
        fromName,
        message: cleanMsg,
        updatedAt: mod.serverTimestamp()
      });
    } else {
      await mod.setDoc(ref, {
        fromUserId: user.uid,
        fromName,
        toUserId,
        message: cleanMsg,
        createdAt: mod.serverTimestamp(),
        updatedAt: mod.serverTimestamp()
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return { ok: true };
}

export async function fetchMyReceivedCheers() {
  const { auth, db, sdk: mod } = await ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid || !isValidDocId(uid)) return [];
  const path = 'cheers';
  try {
    const q = mod.query(
      mod.collection(db, path),
      mod.where('toUserId', '==', uid),
      mod.limit(20)
    );
    const snap = await mod.getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
