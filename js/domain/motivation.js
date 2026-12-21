import {
  getAllAttempts,
  getAllDailyActivity,
  getAllMateri,
  getAllSessions,
  getDailyActivity,
  getLocalDateString,
  getProfile,
  saveDailyActivity,
  saveProfile
} from '../db/database.js';
import { loadSettings } from '../state/settings.js';
import { isAttemptAnswered } from './quizEngine.js';

export const MIN_EFFORT_MS_PER_QUESTION = 2000;
export const MIN_EFFORT_MS_PER_SINGLE_QUESTION = 1000;
export const MAX_CREDIT_MS_PER_QUESTION = 120000;
export const MATERI_FINISH_XP = 25;
export const DAILY_GOAL_MIN_QUESTIONS = 5;

export const TIER_META = {
  perunggu: { label: 'Perunggu', rank: 1, praise: 'Awal yang mantap!' },
  perak: { label: 'Perak', rank: 2, praise: 'Konsistensimu luar biasa!' },
  emas: { label: 'Emas', rank: 3, praise: 'Kualitas juaramu terlihat!' },
  berlian: { label: 'Berlian', rank: 4, praise: 'Dedikasi kelas legenda!' }
};

function countAnsweredAttempts(attempts) {
  if (!Array.isArray(attempts)) return 0;
  let n = 0;
  for (const a of attempts) {
    if (isAttemptAnswered(a)) n += 1;
  }
  return n;
}

function hasSubstantialSession(s) {
  return s && (s.answeredCount == null || s.answeredCount > 0);
}

export const BADGE_DEFINITIONS = [
  {
    id: 'first_session',
    tier: 'perunggu',
    nama: 'Langkah Pertama',
    deskripsi: 'Selesaikan sesi latihan pertamamu dengan minimal 1 soal terjawab.',
    praise: 'Keren banget! Kamu sudah berani mulai—itu langkah paling penting menuju kampus impian.',
    progress: ({ sessions }) => ({ cur: Math.min(1, sessions.filter(hasSubstantialSession).length), max: 1, unit: 'sesi' }),
    check: ({ sessions }) => sessions.some(hasSubstantialSession)
  },
  {
    id: 'streak_3',
    tier: 'perunggu',
    nama: 'Semangat 3 Hari',
    deskripsi: 'Capai target harian 3 hari berturut-turut.',
    praise: 'Hebat! Kebiasaan belajarmu mulai terbentuk kuat. Pertahankan ritmenya!',
    progress: ({ profile }) => ({ cur: Math.min(3, profile.longestStreak || 0), max: 3, unit: 'hari' }),
    check: ({ profile }) => (profile.longestStreak || 0) >= 3
  },
  {
    id: 'materi_5',
    tier: 'perunggu',
    nama: 'Penjelajah Konsep',
    deskripsi: 'Tandai selesai minimal 5 topik materi.',
    praise: 'Mantap! Kamu tidak cuma latihan soal, tapi juga memperkuat fondasi konsepnya.',
    progress: ({ materiDoneCount = 0 }) => ({ cur: Math.min(5, materiDoneCount), max: 5, unit: 'materi' }),
    check: ({ materiDoneCount = 0 }) => materiDoneCount >= 5
  },
  {
    id: 'first_tryout',
    tier: 'perak',
    nama: 'Tryout Pertama',
    deskripsi: 'Selesaikan minimal 1 simulasi Tryout penuh.',
    praise: 'Luar biasa! Kamu sudah berani menghadapi simulasi penuh layaknya UTBK sesungguhnya.',
    progress: ({ sessions }) => ({ cur: Math.min(1, sessions.filter((s) => s.mode === 'tryout' && hasSubstantialSession(s)).length), max: 1, unit: 'tryout' }),
    check: ({ sessions }) => sessions.some((s) => s.mode === 'tryout' && hasSubstantialSession(s))
  },
  {
    id: 'questions_50',
    tier: 'perak',
    nama: 'Pejuang 50 Soal',
    deskripsi: 'Jawab total 50 soal di mode apa saja.',
    praise: 'Salut! 50 soal sudah kamu taklukkan—kemampuan analisismu pasti makin tajam!',
    progress: ({ attempts }) => ({ cur: Math.min(50, countAnsweredAttempts(attempts)), max: 50, unit: 'soal' }),
    check: ({ attempts }) => countAnsweredAttempts(attempts) >= 50
  },
  {
    id: 'streak_7',
    tier: 'perak',
    nama: 'Streak 7 Hari',
    deskripsi: 'Capai target harian 7 hari berturut-turut.',
    praise: 'Gokil, seminggu penuh tanpa bolong! Disiplinmu patut dibanggakan.',
    progress: ({ profile }) => ({ cur: Math.min(7, profile.longestStreak || 0), max: 7, unit: 'hari' }),
    check: ({ profile }) => (profile.longestStreak || 0) >= 7
  },
  {
    id: 'fixes_10',
    tier: 'emas',
    nama: 'Bangkit dari Salah',
    deskripsi: 'Jawab benar 10 soal berbeda yang sebelumnya pernah salah.',
    praise: 'Ini mental juara sejati! Kamu belajar dari kesalahan dan bangkit lebih kuat.',
    progress: ({ fixedQuestionsCount }) => ({ cur: Math.min(10, fixedQuestionsCount), max: 10, unit: 'soal' }),
    check: ({ fixedQuestionsCount }) => fixedQuestionsCount >= 10
  },
  {
    id: 'sharp_shooter',
    tier: 'emas',
    nama: 'Akurasi Emas',
    deskripsi: 'Raih akurasi minimal 85% dalam 1 sesi (minimal 10 soal terjawab).',
    praise: 'Tajam banget! Ketelitianmu benar-benar layak diapresiasi.',
    progress: ({ sessions }) => {
      const best = sessions
        .filter((s) => (s.answeredCount ?? s.totalQuestions ?? 0) >= 10)
        .reduce((m, s) => Math.max(m, s.accuracyPercent || 0), 0);
      return { cur: Math.min(85, best), max: 85, unit: '%' };
    },
    check: ({ sessions }) => sessions.some((s) => (s.answeredCount ?? s.totalQuestions ?? 0) >= 10 && (s.accuracyPercent || 0) >= 85)
  },
  {
    id: 'questions_100',
    tier: 'emas',
    nama: '100 Soal Dilibas',
    deskripsi: 'Jawab total 100 soal di mode apa saja.',
    praise: 'Bangga banget! Tembus 100 soal adalah bukti nyata kerja kerasmu.',
    progress: ({ attempts }) => ({ cur: Math.min(100, countAnsweredAttempts(attempts)), max: 100, unit: 'soal' }),
    check: ({ attempts }) => countAnsweredAttempts(attempts) >= 100
  },
  {
    id: 'topic_master',
    tier: 'emas',
    nama: 'Penguasa Topik',
    deskripsi: 'Raih akurasi minimal 80% pada satu topik (minimal 10 soal).',
    praise: 'Keren maksimal! Satu topik sudah benar-benar ada di genggamanmu.',
    progress: ({ topicStats }) => {
      const eligible = topicStats.filter((t) => t.total >= 10);
      const best = eligible.reduce((m, t) => Math.max(m, t.accuracy), 0);
      return { cur: Math.min(80, best), max: 80, unit: '%' };
    },
    check: ({ topicStats }) => topicStats.some((t) => t.total >= 10 && t.accuracy >= 80)
  },
  {
    id: 'streak_30',
    tier: 'berlian',
    nama: 'Legenda 30 Hari',
    deskripsi: 'Capai target harian 30 hari berturut-turut.',
    praise: 'Luar biasa tak terbendung! Satu bulan penuh konsisten—kampus impian makin dekat!',
    progress: ({ profile }) => ({ cur: Math.min(30, profile.longestStreak || 0), max: 30, unit: 'hari' }),
    check: ({ profile }) => (profile.longestStreak || 0) >= 30
  },
  {
    id: 'questions_300',
    tier: 'berlian',
    nama: 'Master 300 Soal',
    deskripsi: 'Jawab total 300 soal di mode apa saja.',
    praise: 'Dedikasi luar biasa! 300 soal sudah jadi bekal emasmu menghadapi UTBK-SNBT.',
    progress: ({ attempts }) => ({ cur: Math.min(300, countAnsweredAttempts(attempts)), max: 300, unit: 'soal' }),
    check: ({ attempts }) => countAnsweredAttempts(attempts) >= 300
  }
];

export function levelFromXp(xp) {
  return Math.max(1, Math.floor((xp || 0) / 150) + 1);
}

export function xpProgressInLevel(xp) {
  const total = xp || 0;
  const currentLevel = levelFromXp(total);
  const floorXp = (currentLevel - 1) * 150;
  const nextXp = currentLevel * 150;
  return {
    level: currentLevel,
    currentInLevel: total - floorXp,
    neededForNext: 150,
    nextLevelXp: nextXp,
    percent: Math.min(100, Math.round(((total - floorXp) / 150) * 100))
  };
}

export function shiftDateString(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateString(dt);
}

export function isDailyGoalMet(dailyRecord, settings, { isHistorical = false } = {}) {
  if (!dailyRecord) return false;
  if (dailyRecord.freezeUsed) return true;
  if (isHistorical) return Boolean(dailyRecord.goalMet);
  const qGoal = Math.max(DAILY_GOAL_MIN_QUESTIONS, Number(settings.dailyGoalQuestions) || 10);
  const mGoal = Math.max(1, Number(settings.dailyGoalMateri) || 1);
  return (dailyRecord.questionsAnswered || 0) >= qGoal || (dailyRecord.materiFinished || 0) >= mGoal;
}

export function computeQuizXpBreakdown({
  mode = 'latihan',
  attempts = [],
  rewardedQuestionIdsToday = [],
  priorAttempts = []
} = {}) {
  const answeredAttempts = Array.isArray(attempts) ? attempts.filter(isAttemptAnswered) : [];
  const answeredCount = answeredAttempts.length;
  const correctAnsweredCount = answeredAttempts.filter((a) => Boolean(a.isCorrect)).length;

  if (answeredCount === 0) {
    return {
      xpEarned: 0,
      answeredCount: 0,
      correctAnsweredCount: 0,
      eligibleForXpCount: 0,
      newlyRewardedQuestionIds: [],
      repeatedTodayCount: 0,
      fixedInSession: 0,
      antiExploitReason: 'unanswered'
    };
  }

  const effectiveTimeMs = answeredAttempts.reduce(
    (sum, a) => sum + Math.min(MAX_CREDIT_MS_PER_QUESTION, Math.max(0, Number(a.timeSpentMs) || 0)),
    0
  );
  const avgMs = effectiveTimeMs / answeredCount;
  if (avgMs < MIN_EFFORT_MS_PER_QUESTION) {
    return {
      xpEarned: 0,
      answeredCount,
      correctAnsweredCount,
      eligibleForXpCount: 0,
      newlyRewardedQuestionIds: [],
      repeatedTodayCount: 0,
      fixedInSession: 0,
      antiExploitReason: 'too_fast'
    };
  }

  const wrongPriorIds = new Set();
  const fixedPriorIds = new Set();
  const sortedPrior = [...(priorAttempts || [])]
    .filter(isAttemptAnswered)
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  for (const p of sortedPrior) {
    if (!p.isCorrect) wrongPriorIds.add(p.questionId);
    else if (wrongPriorIds.has(p.questionId)) fixedPriorIds.add(p.questionId);
  }

  const alreadyRewardedTodaySet = new Set(rewardedQuestionIdsToday || []);
  const seenInSession = new Set();
  const newlyRewardedQuestionIds = [];
  let xpEarned = 0;
  let eligibleForXpCount = 0;
  let repeatedTodayCount = 0;
  let fixedInSession = 0;

  for (const att of answeredAttempts) {
    const qTimeMs = Math.max(0, Number(att.timeSpentMs) || 0);
    if (qTimeMs < MIN_EFFORT_MS_PER_SINGLE_QUESTION) {
      continue;
    }

    if (alreadyRewardedTodaySet.has(att.questionId) || seenInSession.has(att.questionId)) {
      repeatedTodayCount += 1;
    } else {
      seenInSession.add(att.questionId);
      newlyRewardedQuestionIds.push(att.questionId);
      eligibleForXpCount += 1;
      xpEarned += 10 + (att.isCorrect ? 15 : 0);
      if (mode === 'review' && att.isCorrect) {
        xpEarned += 5;
      }
    }

    if (att.isCorrect && wrongPriorIds.has(att.questionId) && !fixedPriorIds.has(att.questionId)) {
      fixedPriorIds.add(att.questionId);
      fixedInSession += 1;
      xpEarned += 10;
    }
  }

  if (mode === 'tryout' && attempts.length > 0) {
    const minTryoutAnswered = Math.ceil(attempts.length * 0.5);
    if (answeredCount >= minTryoutAnswered && newlyRewardedQuestionIds.length > 0) {
      xpEarned += 50;
    }
  }

  let antiExploitReason = null;
  if (xpEarned === 0) {
    antiExploitReason = repeatedTodayCount > 0 && eligibleForXpCount === 0
      ? 'already_rewarded_today'
      : 'too_fast';
  }

  return {
    xpEarned,
    answeredCount,
    correctAnsweredCount,
    eligibleForXpCount,
    newlyRewardedQuestionIds,
    repeatedTodayCount,
    fixedInSession,
    antiExploitReason
  };
}

export function countFixedQuestions(attempts) {
  const sorted = [...(attempts || [])]
    .filter(isAttemptAnswered)
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  const sawWrong = new Set();
  const fixed = new Set();
  for (const att of sorted) {
    if (!att.isCorrect) {
      sawWrong.add(att.questionId);
    } else if (sawWrong.has(att.questionId)) {
      fixed.add(att.questionId);
    }
  }
  return fixed.size;
}

export function computeTopicStats(attempts) {
  const map = new Map();
  for (const att of (attempts || [])) {
    if (!isAttemptAnswered(att)) continue;
    const key = att.topik || 'Umum';
    const cur = map.get(key) || { topik: key, subtest: att.subtest, total: 0, correct: 0 };
    cur.total += 1;
    if (att.isCorrect) cur.correct += 1;
    map.set(key, cur);
  }
  return [...map.values()].map((t) => ({
    ...t,
    accuracy: t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0
  }));
}

export async function reconcileMotivationState({ extraXp = 0 } = {}) {
  const settings = loadSettings();
  const todayStr = getLocalDateString();
  const yesterdayStr = shiftDateString(todayStr, -1);

  const [profileRaw, allDaily, sessions, attempts, allMateri] = await Promise.all([
    getProfile(),
    getAllDailyActivity(),
    getAllSessions(),
    getAllAttempts(),
    getAllMateri()
  ]);

  const profile = profileRaw || {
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

  const dailyMap = new Map(allDaily.map((d) => [d.date, d]));
  let freezes = profile.streakFreezes || 0;
  let freezeJustUsed = false;

  // Evaluasi apakah ada hari terlewat sebelum hari ini yang bisa diselamatkan freeze
  // Cek berurutan dari tanggal setelah lastGoalMetDate hingga kemarin
  if (profile.lastGoalMetDate && profile.lastGoalMetDate < yesterdayStr) {
    let cursor = shiftDateString(profile.lastGoalMetDate, 1);
    while (cursor <= yesterdayStr) {
      const rec = dailyMap.get(cursor);
      if (!isDailyGoalMet(rec, settings, { isHistorical: cursor < todayStr })) {
        if (freezes > 0) {
          freezes -= 1;
          freezeJustUsed = true;
          const patched = {
            date: cursor,
            questionsAnswered: rec?.questionsAnswered || 0,
            correctCount: rec?.correctCount || 0,
            materiFinished: rec?.materiFinished || 0,
            studySeconds: rec?.studySeconds || 0,
            xpEarned: rec?.xpEarned || 0,
            rewardedQuestionIds: Array.isArray(rec?.rewardedQuestionIds) ? rec.rewardedQuestionIds : [],
            goalMet: true,
            freezeUsed: true
          };
          await saveDailyActivity(patched);
          dailyMap.set(cursor, patched);
        } else {
          break;
        }
      }
      cursor = shiftDateString(cursor, 1);
    }
  }

  // Perbarui status goalMet hari ini jika target terpenuhi
  const todayRec = dailyMap.get(todayStr);
  if (todayRec && !todayRec.goalMet && isDailyGoalMet(todayRec, settings, { isHistorical: false })) {
    const updatedToday = { ...todayRec, goalMet: true };
    await saveDailyActivity(updatedToday);
    dailyMap.set(todayStr, updatedToday);
  }

  // Hitung currentStreak berjalan mundur dari hari ini (jika hari ini goalMet) atau dari kemarin
  let streakCount = 0;
  const todayMet = isDailyGoalMet(dailyMap.get(todayStr), settings, { isHistorical: false });
  let walkDate = todayMet ? todayStr : yesterdayStr;
  while (isDailyGoalMet(dailyMap.get(walkDate), settings, { isHistorical: walkDate < todayStr })) {
    streakCount += 1;
    walkDate = shiftDateString(walkDate, -1);
  }

  let longestStreak = Math.max(profile.longestStreak || 0, streakCount);
  let lastFreezeMilestone = profile.lastFreezeAwardedStreak || 0;
  const currentMilestone = Math.floor(streakCount / 7);
  if (streakCount === 0 || currentMilestone < lastFreezeMilestone) {
    lastFreezeMilestone = currentMilestone;
  } else if (currentMilestone > lastFreezeMilestone) {
    freezes += (currentMilestone - lastFreezeMilestone);
    lastFreezeMilestone = currentMilestone;
  }

  const oldLevel = levelFromXp(profile.xp || 0);
  const nextXp = (profile.xp || 0) + extraXp;
  const newLevel = levelFromXp(nextXp);

  const nextProfile = {
    ...profile,
    xp: nextXp,
    level: newLevel,
    currentStreak: streakCount,
    longestStreak,
    streakFreezes: freezes,
    lastGoalMetDate: todayMet ? todayStr : (isDailyGoalMet(dailyMap.get(yesterdayStr), settings, { isHistorical: true }) ? yesterdayStr : profile.lastGoalMetDate),
    lastFreezeAwardedStreak: lastFreezeMilestone,
    rewardedMateriIds: Array.isArray(profile.rewardedMateriIds) ? profile.rewardedMateriIds : []
  };

  const fixedQuestionsCount = countFixedQuestions(attempts);
  const topicStats = computeTopicStats(attempts);
  const materiDoneCount = allMateri.filter((m) => m.status === 'selesai').length;
  const unlockedSet = new Set(nextProfile.unlockedBadges || []);
  const newlyUnlockedBadges = [];

  for (const badge of BADGE_DEFINITIONS) {
    if (!unlockedSet.has(badge.id)) {
      const ok = badge.check({
        profile: nextProfile,
        sessions,
        attempts,
        fixedQuestionsCount,
        topicStats,
        materiDoneCount
      });
      if (ok) {
        unlockedSet.add(badge.id);
        newlyUnlockedBadges.push(badge);
      }
    }
  }

  nextProfile.unlockedBadges = [...unlockedSet];
  await saveProfile(nextProfile);

  return {
    profile: nextProfile,
    leveledUp: newLevel > oldLevel,
    oldLevel,
    newLevel,
    freezeJustUsed,
    newlyUnlockedBadges
  };
}

export function buildTodayVsYesterday(dailyList, settings) {
  const todayStr = getLocalDateString();
  const yesterdayStr = shiftDateString(todayStr, -1);
  const map = new Map(dailyList.map((d) => [d.date, d]));

  const today = map.get(todayStr) || { questionsAnswered: 0, correctCount: 0, studySeconds: 0, materiFinished: 0 };
  const yesterday = map.get(yesterdayStr) || { questionsAnswered: 0, correctCount: 0, studySeconds: 0, materiFinished: 0 };

  const todayAcc = today.questionsAnswered > 0 ? Math.round((today.correctCount / today.questionsAnswered) * 100) : 0;
  const yestAcc = yesterday.questionsAnswered > 0 ? Math.round((yesterday.correctCount / yesterday.questionsAnswered) * 100) : 0;
  const diffQ = today.questionsAnswered - yesterday.questionsAnswered;

  let summaryText = '';
  if (today.questionsAnswered === 0 && yesterday.questionsAnswered === 0) {
    summaryText = 'Belum ada soal hari ini maupun kemarin. Mulai dengan 5 soal singkat saja.';
  } else if (diffQ > 0) {
    summaryText = `Naik ${diffQ} soal dari kemarin! Pertahankan ritmenya.`;
  } else if (diffQ === 0) {
    summaryText = `Sama dengan kemarin (${today.questionsAnswered} soal). Tambah sedikit lagi biar makin mantap.`;
  } else {
    summaryText = `Baru ${today.questionsAnswered} soal (kemarin ${yesterday.questionsAnswered} soal). Sempatkan 1 set latihan singkat lagi.`;
  }

  const qGoal = Math.max(DAILY_GOAL_MIN_QUESTIONS, Number(settings.dailyGoalQuestions) || 10);
  const mGoal = Math.max(1, Number(settings.dailyGoalMateri) || 1);
  const qRatio = Math.min(1, (today.questionsAnswered || 0) / qGoal);
  const mRatio = Math.min(1, (today.materiFinished || 0) / mGoal);
  const goalPercent = Math.round(Math.max(qRatio, mRatio) * 100);

  return {
    today: { ...today, accuracy: todayAcc, minutes: Math.round((today.studySeconds || 0) / 60) },
    yesterday: { ...yesterday, accuracy: yestAcc, minutes: Math.round((yesterday.studySeconds || 0) / 60) },
    diffQ,
    summaryText,
    goalPercent,
    goalMet: isDailyGoalMet(today, settings, { isHistorical: false })
  };
}

export function buildHeatmapWeeks(dailyList, weeks = 16) {
  const todayStr = getLocalDateString();
  const [y, m, d] = todayStr.split('-').map(Number);
  const todayDate = new Date(y, m - 1, d);
  const dayOfWeekMon0 = (todayDate.getDay() + 6) % 7; // Senin = 0, Minggu = 6

  const totalDays = (weeks - 1) * 7 + (dayOfWeekMon0 + 1);
  const startDate = new Date(todayDate);
  startDate.setDate(todayDate.getDate() - (totalDays - 1));

  const map = new Map(dailyList.map((item) => [item.date, item]));
  const grid = [];

  for (let i = 0; i < totalDays; i++) {
    const cur = new Date(startDate);
    cur.setDate(startDate.getDate() + i);
    const dateStr = getLocalDateString(cur);
    const rec = map.get(dateStr);
    const score = (rec?.questionsAnswered || 0) + (rec?.materiFinished || 0) * 5;
    let level = 0;
    if (rec?.freezeUsed && score === 0) level = 1;
    else if (score >= 25) level = 4;
    else if (score >= 15) level = 3;
    else if (score >= 6) level = 2;
    else if (score >= 1) level = 1;

    grid.push({
      date: dateStr,
      questionsAnswered: rec?.questionsAnswered || 0,
      correctCount: rec?.correctCount || 0,
      materiFinished: rec?.materiFinished || 0,
      studyMinutes: Math.round((rec?.studySeconds || 0) / 60),
      goalMet: Boolean(rec?.goalMet),
      freezeUsed: Boolean(rec?.freezeUsed),
      score,
      level
    });
  }

  return grid;
}

export function buildWeeklyStudyMinutes(dailyList, weeksCount = 6) {
  const todayStr = getLocalDateString();
  const [y, m, d] = todayStr.split('-').map(Number);
  const today = new Date(y, m - 1, d);
  const dayOfWeekMon0 = (today.getDay() + 6) % 7;
  const currentWeekStart = new Date(today);
  currentWeekStart.setDate(today.getDate() - dayOfWeekMon0);

  const map = new Map(dailyList.map((item) => [item.date, item]));
  const result = [];

  for (let w = weeksCount - 1; w >= 0; w--) {
    const start = new Date(currentWeekStart);
    start.setDate(currentWeekStart.getDate() - w * 7);
    let totalSec = 0;
    let totalQ = 0;
    for (let i = 0; i < 7; i++) {
      const cur = new Date(start);
      cur.setDate(start.getDate() + i);
      const rec = map.get(getLocalDateString(cur));
      if (rec) {
        totalSec += rec.studySeconds || 0;
        totalQ += rec.questionsAnswered || 0;
      }
    }
    const label = `${start.getDate()}/${start.getMonth() + 1}`;
    result.push({
      label,
      minutes: Math.round(totalSec / 60),
      questions: totalQ
    });
  }
  return result;
}

export function pickMotivationalMicrocopy({ profile, sessionsCount, comparison, attemptsCount }) {
  const candidates = [];
  if (sessionsCount === 0) {
    return 'Mulai dari satu sesi pendek hari ini. Konsistensi kecil mengalahkan rencana besar yang ditunda.';
  }
  if (comparison.goalMet) {
    candidates.push('Target harianmu hari ini sudah beres. Kalau masih punya energi, review soal yang pernah salah.');
  }
  if ((profile.currentStreak || 0) >= 3) {
    candidates.push(`Sudah ${profile.currentStreak} hari jalan terus. Jaga momentum ini biar konsep makin nempel.`);
  }
  if ((profile.currentStreak || 0) === 0 && sessionsCount > 0) {
    candidates.push('Streak terputus bukan masalah besar. Bangun lagi mulai dari 5 soal hari ini.');
  }
  if (attemptsCount >= 70 && attemptsCount < 100) {
    candidates.push(`Tinggal ${100 - attemptsCount} soal lagi menuju lencana 100 Soal Dilibas.`);
  }
  candidates.push('Fokus pada pemahaman kenapa jawaban salah, bukan sekadar mengejar jumlah soal.');
  candidates.push('Soal sulit yang terasa lambat hari ini akan terasa jauh lebih ringan minggu depan.');

  const dayIndex = new Date().getDate() % candidates.length;
  return candidates[dayIndex];
}
