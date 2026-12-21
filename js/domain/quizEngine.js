export function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function normalizeTextAnswer(raw) {
  if (raw == null) return '';
  let str = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
  // Samakan koma dan titik pada angka murni (misal 30,5 == 30.5)
  if (/^-?\d+[,.]\d+$/.test(str)) {
    str = str.replace(',', '.');
  }
  return str;
}

export function checkAnswerCorrect(question, userAnswer) {
  if (userAnswer == null) return false;

  if (question.tipe === 'benar_salah') {
    const expectedList = Array.isArray(question.jawaban_benar)
      ? question.jawaban_benar.map((x) => normalizeTextAnswer(x))
      : [];
    const userList = Array.isArray(userAnswer)
      ? userAnswer.map((x) => normalizeTextAnswer(x))
      : [];
    if (expectedList.length === 0 || userList.length !== expectedList.length) return false;
    return expectedList.every((exp, idx) => userList[idx] === exp);
  }

  if (question.tipe === 'pilihan_majemuk_kompleks') {
    const expectedList = Array.isArray(question.jawaban_benar)
      ? question.jawaban_benar.map((x) => normalizeTextAnswer(x))
      : [normalizeTextAnswer(question.jawaban_benar)];
    const userList = Array.isArray(userAnswer)
      ? userAnswer.map((x) => normalizeTextAnswer(x)).filter(Boolean)
      : [];
    if (userList.length === 0 || userList.length !== expectedList.length) return false;
    const expectedSet = new Set(expectedList);
    const userSet = new Set(userList);
    if (expectedSet.size !== userSet.size) return false;
    for (const val of expectedSet) {
      if (!userSet.has(val)) return false;
    }
    return true;
  }

  if (question.tipe === 'isian_singkat') {
    const expected = normalizeTextAnswer(question.jawaban_benar);
    const actual = normalizeTextAnswer(userAnswer);
    if (!actual) return false;
    if (expected === actual) return true;
    const expNum = Number(expected);
    const actNum = Number(actual);
    if (!Number.isNaN(expNum) && !Number.isNaN(actNum) && expected !== '' && actual !== '') {
      return Math.abs(expNum - actNum) < 1e-6;
    }
    return false;
  }

  // pilihan_ganda: bandingkan teks penuh (tanpa label huruf)
  return normalizeTextAnswer(userAnswer) === normalizeTextAnswer(question.jawaban_benar);
}

export function prepareQuizItem(question) {
  const hasOptions = Array.isArray(question.opsi) && question.opsi.length > 0;
  return {
    questionId: question.id,
    subtest: question.subtest,
    topik: question.topik,
    tipe: question.tipe,
    teks_stimulus: question.teks_stimulus || '',
    gambar: question.gambar || '',
    soal: question.soal,
    shuffledOptions: hasOptions ? shuffleArray(question.opsi) : [],
    pernyataan: Array.isArray(question.pernyataan) ? [...question.pernyataan] : [],
    jawaban_benar: question.jawaban_benar,
    pembahasan: question.pembahasan || '',
    tingkat: question.tingkat || 'sedang',
    contoh: Boolean(question.contoh)
  };
}

export function buildQuizSessionPayload({
  mode,
  title,
  questions,
  timerMinutes = 0,
  subtestId = 'campuran',
  subtestStages = null,
  instantFeedback = false
}) {
  const items = questions.map((q) => prepareQuizItem(q));
  const answers = {};
  const flagged = {};
  const timeSpentMs = {};
  const answerChangedCount = {};

  for (const item of items) {
    if (item.tipe === 'benar_salah') {
      answers[item.questionId] = Array(item.pernyataan.length).fill('');
    } else if (item.tipe === 'pilihan_majemuk_kompleks') {
      answers[item.questionId] = [];
    } else {
      answers[item.questionId] = '';
    }
    flagged[item.questionId] = false;
    timeSpentMs[item.questionId] = 0;
    answerChangedCount[item.questionId] = 0;
  }

  return {
    sessionId: `ses_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    mode,
    title,
    subtestId,
    instantFeedback: Boolean(instantFeedback),
    revealed: {},
    startedAt: Date.now(),
    currentIndex: 0,
    items,
    answers,
    flagged,
    timeSpentMs,
    answerChangedCount,
    totalDurationSeconds: timerMinutes > 0 ? timerMinutes * 60 : 0,
    remainingSeconds: timerMinutes > 0 ? timerMinutes * 60 : 0,
    subtestStages,
    currentStageIndex: 0,
    lastTickAt: Date.now()
  };
}

export function buildTryoutSessionPayload({ subtests, allQuestions }) {
  const items = [];
  const subtestStages = [];

  for (const subtest of subtests) {
    const pool = allQuestions.filter((q) => q.subtest === subtest.id);
    if (pool.length === 0) continue;
    const targetCount = Math.min(subtest.jumlah_soal_default || pool.length, pool.length);
    const chosen = shuffleArray(pool).slice(0, targetCount);
    const stageItems = chosen.map((q) => prepareQuizItem(q));
    const startIndex = items.length;
    items.push(...stageItems);
    const endIndex = items.length - 1;
    subtestStages.push({
      subtestId: subtest.id,
      nama: subtest.nama,
      durationSeconds: Math.max(60, (subtest.durasi_menit_default || 15) * 60),
      startIndex,
      endIndex,
      completed: false
    });
  }

  const answers = {};
  const flagged = {};
  const timeSpentMs = {};
  const answerChangedCount = {};

  for (const item of items) {
    if (item.tipe === 'benar_salah') {
      answers[item.questionId] = Array(item.pernyataan.length).fill('');
    } else if (item.tipe === 'pilihan_majemuk_kompleks') {
      answers[item.questionId] = [];
    } else {
      answers[item.questionId] = '';
    }
    flagged[item.questionId] = false;
    timeSpentMs[item.questionId] = 0;
    answerChangedCount[item.questionId] = 0;
  }

  const firstStageDuration = subtestStages[0]?.durationSeconds || 0;

  return {
    sessionId: `ses_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    mode: 'tryout',
    title: 'Tryout UTBK-SNBT',
    subtestId: 'tryout',
    startedAt: Date.now(),
    currentIndex: 0,
    items,
    answers,
    flagged,
    timeSpentMs,
    answerChangedCount,
    totalDurationSeconds: firstStageDuration,
    remainingSeconds: firstStageDuration,
    subtestStages,
    currentStageIndex: 0,
    lastTickAt: Date.now()
  };
}

export function formatAnswerForDisplay(answer) {
  if (Array.isArray(answer)) {
    return answer.length > 0 ? answer.join(' | ') : '(Belum dijawab)';
  }
  const str = answer != null ? String(answer).trim() : '';
  return str.length > 0 ? str : '(Belum dijawab)';
}

export function analyzeSessionLayerA(session, attempts) {
  const totalQuestions = attempts.length;
  const correctCount = attempts.filter((a) => a.isCorrect).length;
  const totalTimeMs = attempts.reduce((acc, a) => acc + (a.timeSpentMs || 0), 0);
  const avgTimeMs = totalQuestions > 0 ? totalTimeMs / totalQuestions : 0;

  const slowQuestions = attempts
    .filter((a) => avgTimeMs > 0 && a.timeSpentMs > avgTimeMs * 2 && a.timeSpentMs >= 5000)
    .map((a) => ({
      questionId: a.questionId,
      topik: a.topik,
      timeSpentSec: Math.round(a.timeSpentMs / 1000),
      avgSec: Math.round(avgTimeMs / 1000),
      isCorrect: a.isCorrect,
      message: 'Kamu buang waktu di soal ini'
    }));

  const topicMap = new Map();
  for (const a of attempts) {
    const key = a.topik || 'Umum';
    const cur = topicMap.get(key) || { topik: key, total: 0, correct: 0, timeMs: 0 };
    cur.total += 1;
    if (a.isCorrect) cur.correct += 1;
    cur.timeMs += a.timeSpentMs || 0;
    topicMap.set(key, cur);
  }

  const topicBreakdown = [...topicMap.values()].map((t) => ({
    ...t,
    accuracy: t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0,
    avgSec: t.total > 0 ? Math.round(t.timeMs / t.total / 1000) : 0
  })).sort((a, b) => a.accuracy - b.accuracy);

  const weakestTopic = topicBreakdown.length > 0 && topicBreakdown[0].accuracy < 100
    ? topicBreakdown[0]
    : null;

  const wrongAttempts = attempts.filter((a) => !a.isCorrect);

  return {
    totalQuestions,
    correctCount,
    accuracyPercent: totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0,
    totalTimeSec: Math.round(totalTimeMs / 1000),
    avgTimeSec: Math.round(avgTimeMs / 1000),
    slowQuestions,
    topicBreakdown,
    weakestTopic,
    wrongAttempts
  };
}
