import {
  getAllAttempts,
  getAllDailyActivity,
  getAllSessions,
  getDailyActivity,
  getLocalDateString,
  getProfile,
  saveDailyActivity,
  saveProfile
} from '../db/database.js';
import { loadSettings } from '../state/settings.js';

export const BADGE_DEFINITIONS = [
  {
    id: 'first_tryout',
    nama: 'Tryout Pertama',
    deskripsi: 'Selesaikan minimal 1 simulasi Tryout penuh.',
    check: ({ sessions }) => sessions.some((s) => s.mode === 'tryout')
  },
  {
    id: 'streak_7',
    nama: 'Streak 7 Hari',
    deskripsi: 'Capai target harian 7 hari berturut-turut.',
    check: ({ profile }) => (profile.longestStreak || 0) >= 7
  },
  {
    id: 'streak_30',
    nama: 'Streak 30 Hari',
    deskripsi: 'Capai target harian 30 hari berturut-turut.',
    check: ({ profile }) => (profile.longestStreak || 0) >= 30
  },
  {
    id: 'questions_100',
    nama: '100 Soal Dilibas',
    deskripsi: 'Jawab total 100 soal di mode apa saja.',
    check: ({ attempts }) => attempts.length >= 100
  },
  {
    id: 'fixes_10',
    nama: '10 Kesalahan Diperbaiki',
    deskripsi: 'Jawab benar 10 soal berbeda yang sebelumnya pernah salah.',
    check: ({ fixedQuestionsCount }) => fixedQuestionsCount >= 10
  },
  {
    id: 'topic_master',
    nama: 'Penguasa Topik',
    deskripsi: 'Raih akurasi minimal 80% pada satu topik (minimal 10 soal).',
    check: ({ topicStats }) => topicStats.some((t) => t.total >= 10 && t.accuracy >= 80)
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

export function isDailyGoalMet(dailyRecord, settings) {
  if (!dailyRecord) return false;
  if (dailyRecord.freezeUsed) return true;
  const qGoal = Math.max(1, Number(settings.dailyGoalQuestions) || 10);
  const mGoal = Math.max(1, Number(settings.dailyGoalMateri) || 1);
  return (dailyRecord.questionsAnswered || 0) >= qGoal || (dailyRecord.materiFinished || 0) >= mGoal;
}

export function countFixedQuestions(attempts) {
  const sorted = [...attempts].sort((a, b) => a.timestamp - b.timestamp);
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
  for (const att of attempts) {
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

  const [profileRaw, allDaily, sessions, attempts] = await Promise.all([
    getProfile(),
    getAllDailyActivity(),
    getAllSessions(),
    getAllAttempts()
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
      if (!isDailyGoalMet(rec, settings)) {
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
  if (todayRec && !todayRec.goalMet && isDailyGoalMet(todayRec, settings)) {
    const updatedToday = { ...todayRec, goalMet: true };
    await saveDailyActivity(updatedToday);
    dailyMap.set(todayStr, updatedToday);
  }

  // Hitung currentStreak berjalan mundur dari hari ini (jika hari ini goalMet) atau dari kemarin
  let streakCount = 0;
  const todayMet = isDailyGoalMet(dailyMap.get(todayStr), settings);
  let walkDate = todayMet ? todayStr : yesterdayStr;
  while (isDailyGoalMet(dailyMap.get(walkDate), settings)) {
    streakCount += 1;
    walkDate = shiftDateString(walkDate, -1);
  }

  let longestStreak = Math.max(profile.longestStreak || 0, streakCount);
  let lastFreezeMilestone = profile.lastFreezeAwardedStreak || 0;
  const currentMilestone = Math.floor(streakCount / 7);
  if (currentMilestone > lastFreezeMilestone) {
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
    lastGoalMetDate: todayMet ? todayStr : (isDailyGoalMet(dailyMap.get(yesterdayStr), settings) ? yesterdayStr : profile.lastGoalMetDate),
    lastFreezeAwardedStreak: lastFreezeMilestone
  };

  const fixedQuestionsCount = countFixedQuestions(attempts);
  const topicStats = computeTopicStats(attempts);
  const unlockedSet = new Set(nextProfile.unlockedBadges || []);
  const newlyUnlockedBadges = [];

  for (const badge of BADGE_DEFINITIONS) {
    if (!unlockedSet.has(badge.id)) {
      const ok = badge.check({ profile: nextProfile, sessions, attempts, fixedQuestionsCount, topicStats });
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

  const qGoal = Math.max(1, Number(settings.dailyGoalQuestions) || 10);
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
    goalMet: isDailyGoalMet(today, settings)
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
