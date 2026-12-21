import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  checkAnswerCorrect,
  isAttemptAnswered,
  isQuestionAnswered,
  mathmlToPlainText,
  parseNumericOrFraction
} from '../js/domain/quizEngine.js';
import {
  computeQuizXpBreakdown,
  computeTopicStats,
  countFixedQuestions,
  isDailyGoalMet
} from '../js/domain/motivation.js';
import { renderMathTextHtml } from '../js/ui/components.js';

test('parseNumericOrFraction parses decimals, commas, simple fractions, and mixed fractions', () => {
  assert.equal(parseNumericOrFraction('0,25'), 0.25);
  assert.equal(parseNumericOrFraction('1/4'), 0.25);
  assert.equal(parseNumericOrFraction('3 1/4'), 3.25);
  assert.equal(parseNumericOrFraction('−1/2'), -0.5);
  assert.ok(Number.isNaN(parseNumericOrFraction('1/0')));
});

test('mathmlToPlainText converts MathML simple and mixed fractions to plain expressions', () => {
  assert.equal(mathmlToPlainText('<math><mfrac><mn>1</mn><mn>4</mn></mfrac></math>'), '1/4');
  assert.equal(mathmlToPlainText('<math><mn>3</mn><mfrac><mn>1</mn><mn>4</mn></mfrac></math>'), '3 1/4');
  assert.equal(
    mathmlToPlainText('<math><mfrac><mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow><mn>2</mn></mfrac></math>'),
    'x+1/2'
  );
});

test('checkAnswerCorrect grades equivalent fraction and decimal answers for isian_singkat including MathML keys', () => {
  const q1 = { tipe: 'isian_singkat', jawaban_benar: '<math><mfrac><mn>1</mn><mn>4</mn></mfrac></math>' };
  assert.equal(checkAnswerCorrect(q1, '0.25'), true);
  assert.equal(checkAnswerCorrect(q1, '0,25'), true);
  assert.equal(checkAnswerCorrect(q1, '1/4'), true);
  assert.equal(checkAnswerCorrect(q1, '0.5'), false);

  const q2 = { tipe: 'isian_singkat', jawaban_benar: '<math><mn>3</mn><mfrac><mn>1</mn><mn>4</mn></mfrac></math>' };
  assert.equal(checkAnswerCorrect(q2, '3.25'), true);
  assert.equal(checkAnswerCorrect(q2, '3 1/4'), true);
  assert.equal(checkAnswerCorrect(q2, '13/4'), true);
});

test('renderMathTextHtml preserves allowlisted MathML tags and escapes raw inequalities and unsafe HTML', () => {
  const safe = renderMathTextHtml('Nilai −2 < x dengan p = <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>');
  assert.equal(safe, 'Nilai −2 &lt; x dengan p = <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>');

  const unsafeAttr = renderMathTextHtml('<math><mfrac onclick="alert(1)"><mn>1</mn><mn>2</mn></mfrac></math>');
  assert.ok(!unsafeAttr.includes('<mfrac onclick'));
  assert.ok(unsafeAttr.includes('&lt;math&gt;'));

  const xss = renderMathTextHtml('<math><script>alert(1)</script></math><img src=x onerror=alert(1)>');
  assert.ok(!xss.includes('<script>'));
  assert.ok(!xss.includes('<img'));
});

test('checkAnswerCorrect handles pilihan_ganda fractions and case-sensitive option collisions', () => {
  const qFrac = {
    tipe: 'pilihan_ganda',
    opsi: [
      '<math><mn>3</mn><mfrac><mn>1</mn><mn>4</mn></mfrac></math>',
      '<math><mn>3</mn><mfrac><mn>3</mn><mn>4</mn></mfrac></math>',
      '<math><mn>4</mn><mfrac><mn>1</mn><mn>2</mn></mfrac></math>',
      '<math><mn>4</mn><mfrac><mn>2</mn><mn>3</mn></mfrac></math>',
      '<math><mn>5</mn><mfrac><mn>1</mn><mn>3</mn></mfrac></math>'
    ],
    jawaban_benar: '<math><mn>4</mn><mfrac><mn>1</mn><mn>2</mn></mfrac></math>'
  };
  assert.equal(checkAnswerCorrect(qFrac, '<math><mn>4</mn><mfrac><mn>1</mn><mn>2</mn></mfrac></math>'), true);
  assert.equal(checkAnswerCorrect(qFrac, '<math><mn>3</mn><mfrac><mn>1</mn><mn>4</mn></mfrac></math>'), false);

  const qCase = {
    tipe: 'pilihan_ganda',
    opsi: ['Kata', 'kata', 'KATA', 'kata-kata', 'berkata'],
    jawaban_benar: 'Kata'
  };
  assert.equal(checkAnswerCorrect(qCase, 'Kata'), true);
  assert.equal(checkAnswerCorrect(qCase, 'kata'), false);
});

test('all question bank JSONs have consistent pilihan_ganda answers, valid MathML, and no bracket glitches', () => {
  const dir = 'assets/questions';
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length === 8);
  let total = 0;
  for (const file of files) {
    const items = JSON.parse(fs.readFileSync(`${dir}/${file}`, 'utf8'));
    total += items.length;
    for (const q of items) {
      if (q.tipe === 'pilihan_ganda') {
        assert.ok(Array.isArray(q.opsi) && q.opsi.length >= 2, `${q.id} opsi valid`);
        assert.ok(q.opsi.includes(q.jawaban_benar), `${q.id} jawaban_benar in opsi`);
      }
      const allFields = [
        q.soal,
        q.teks_stimulus,
        q.pembahasan,
        q.jawaban_benar,
        ...(q.opsi || []),
        ...(q.pernyataan || [])
      ].filter((v) => typeof v === 'string');

      for (const val of allFields) {
        assert.equal(/[ÅÆÈÉ†]/.test(val), false, `${q.id} no bracket glitch`);
        assert.equal(
          /<(mn|mi|mo|mrow|mfrac|msqrt|msup|msub)>\s*<\/\1>/.test(val),
          false,
          `${q.id} no empty MathML tags`
        );
        const outsideMath = val.replace(/<math>[\s\S]*?<\/math>/g, ' ').replace(/https?:\/\/\S+/g, ' ');
        assert.equal(/\d\s*\/\s*\d/.test(outsideMath), false, `${q.id} no raw numeric fraction slash outside <math>`);
      }
    }
  }
  assert.equal(total, 1406);
});

test('isQuestionAnswered and isAttemptAnswered validate all question types and legacy attempts', () => {
  assert.equal(isQuestionAnswered({ tipe: 'pilihan_ganda' }, null), false);
  assert.equal(isQuestionAnswered({ tipe: 'pilihan_ganda' }, ''), false);
  assert.equal(isQuestionAnswered({ tipe: 'pilihan_ganda' }, 'Opsi A'), true);

  assert.equal(isQuestionAnswered({ tipe: 'isian_singkat' }, '   '), false);
  assert.equal(isQuestionAnswered({ tipe: 'isian_singkat' }, '42'), true);

  assert.equal(isQuestionAnswered({ tipe: 'pilihan_majemuk_kompleks' }, []), false);
  assert.equal(isQuestionAnswered({ tipe: 'pilihan_majemuk_kompleks' }, ['A']), true);

  const bsQ = { tipe: 'benar_salah', pernyataan: ['P1', 'P2', 'P3'] };
  assert.equal(isQuestionAnswered(bsQ, ['Benar', null, 'Salah']), false);
  assert.equal(isQuestionAnswered(bsQ, ['Benar', 'Salah']), false);
  assert.equal(isQuestionAnswered(bsQ, ['Benar', 'Salah', 'Benar']), true);

  assert.equal(isAttemptAnswered({ tipe: 'benar_salah', userAnswer: ['Benar', 'Salah'] }), true);
  assert.equal(isAttemptAnswered({ tipe: 'benar_salah', userAnswer: ['Benar', null] }), false);
  assert.equal(isAttemptAnswered({ tipe: 'pilihan_ganda', isAnswered: false, userAnswer: 'A' }), false);
});

test('computeQuizXpBreakdown blocks empty submit, fast click-spam, AFK+spam, and same-day question repeats', () => {
  // 1. Empty instant submit in a 20-question session -> 0 XP
  const emptyAttempts = Array.from({ length: 20 }, (_, i) => ({
    questionId: `q-${i}`,
    tipe: 'pilihan_ganda',
    userAnswer: null,
    isCorrect: false,
    timeSpentMs: 100
  }));
  const resEmpty = computeQuizXpBreakdown({ mode: 'latihan', attempts: emptyAttempts });
  assert.equal(resEmpty.xpEarned, 0);
  assert.equal(resEmpty.answeredCount, 0);
  assert.equal(resEmpty.antiExploitReason, 'unanswered');

  // 2. Rush-submit all correct (< 2000ms average) -> 0 XP
  const rushAttempts = Array.from({ length: 5 }, (_, i) => ({
    questionId: `q-rush-${i}`,
    tipe: 'pilihan_ganda',
    userAnswer: 'A',
    isCorrect: true,
    timeSpentMs: 600
  }));
  const resRush = computeQuizXpBreakdown({ mode: 'latihan', attempts: rushAttempts });
  assert.equal(resRush.xpEarned, 0);
  assert.equal(resRush.antiExploitReason, 'too_fast');

  // 3. AFK 10 menit on Q1 + click-spam 200ms on Q2..Q5 -> only Q1 earns XP
  const afkSpamAttempts = [
    { questionId: 'q-afk-1', tipe: 'pilihan_ganda', userAnswer: 'A', isCorrect: true, timeSpentMs: 600000 },
    ...Array.from({ length: 4 }, (_, i) => ({
      questionId: `q-spam-${i}`,
      tipe: 'pilihan_ganda',
      userAnswer: 'A',
      isCorrect: true,
      timeSpentMs: 200
    }))
  ];
  const resAfkSpam = computeQuizXpBreakdown({ mode: 'latihan', attempts: afkSpamAttempts });
  assert.equal(resAfkSpam.eligibleForXpCount, 1);
  assert.equal(resAfkSpam.xpEarned, 25);

  // 4. Legitimate session with prior wrong question fixed (+10 +15 +10 = 35 XP, +10 +15 = 25 XP -> 60 XP)
  const legitAttempts = [
    { questionId: 'q-legit-1', tipe: 'pilihan_ganda', userAnswer: 'A', isCorrect: true, timeSpentMs: 5000 },
    { questionId: 'q-legit-2', tipe: 'pilihan_ganda', userAnswer: 'B', isCorrect: true, timeSpentMs: 4000 }
  ];
  const prior = [
    { questionId: 'q-legit-1', tipe: 'pilihan_ganda', userAnswer: 'C', isCorrect: false, timeSpentMs: 5000, timestamp: 1000 }
  ];
  const resLegit = computeQuizXpBreakdown({ mode: 'latihan', attempts: legitAttempts, priorAttempts: prior });
  assert.equal(resLegit.xpEarned, 60);
  assert.equal(resLegit.fixedInSession, 1);
  assert.deepEqual(resLegit.newlyRewardedQuestionIds, ['q-legit-1', 'q-legit-2']);

  // 5. Repeat same questions on same day -> 0 XP cooldown
  const resRepeat = computeQuizXpBreakdown({
    mode: 'latihan',
    attempts: legitAttempts,
    rewardedQuestionIdsToday: ['q-legit-1', 'q-legit-2'],
    priorAttempts: [
      ...prior,
      { questionId: 'q-legit-1', tipe: 'pilihan_ganda', userAnswer: 'A', isCorrect: true, timeSpentMs: 5000, timestamp: 2000 }
    ]
  });
  assert.equal(resRepeat.xpEarned, 0);
  assert.equal(resRepeat.repeatedTodayCount, 2);
  assert.equal(resRepeat.antiExploitReason, 'already_rewarded_today');

  // 6. Tryout bonus (+50 XP) requires >= 50% answered
  const partialTryout = [
    { questionId: 't-1', tipe: 'pilihan_ganda', userAnswer: 'A', isCorrect: true, timeSpentMs: 5000 },
    { questionId: 't-2', tipe: 'pilihan_ganda', userAnswer: null, isCorrect: false, timeSpentMs: 0 },
    { questionId: 't-3', tipe: 'pilihan_ganda', userAnswer: null, isCorrect: false, timeSpentMs: 0 },
    { questionId: 't-4', tipe: 'pilihan_ganda', userAnswer: null, isCorrect: false, timeSpentMs: 0 }
  ];
  const resPartialTryout = computeQuizXpBreakdown({ mode: 'tryout', attempts: partialTryout });
  assert.equal(resPartialTryout.xpEarned, 25);

  const validTryout = [
    { questionId: 't-1', tipe: 'pilihan_ganda', userAnswer: 'A', isCorrect: true, timeSpentMs: 5000 },
    { questionId: 't-2', tipe: 'pilihan_ganda', userAnswer: 'B', isCorrect: false, timeSpentMs: 5000 },
    { questionId: 't-3', tipe: 'pilihan_ganda', userAnswer: null, isCorrect: false, timeSpentMs: 0 },
    { questionId: 't-4', tipe: 'pilihan_ganda', userAnswer: null, isCorrect: false, timeSpentMs: 0 }
  ];
  const resValidTryout = computeQuizXpBreakdown({ mode: 'tryout', attempts: validTryout });
  assert.equal(resValidTryout.xpEarned, 25 + 10 + 50);
});

test('isDailyGoalMet locks historical dates and enforces min 5 questions for today', () => {
  assert.equal(isDailyGoalMet({ questionsAnswered: 3, materiFinished: 0, goalMet: false }, { dailyGoalQuestions: 1 }, { isHistorical: false }), false);
  assert.equal(isDailyGoalMet({ questionsAnswered: 5, materiFinished: 0, goalMet: false }, { dailyGoalQuestions: 1 }, { isHistorical: false }), true);
  assert.equal(isDailyGoalMet({ questionsAnswered: 8, materiFinished: 0, goalMet: false }, { dailyGoalQuestions: 5 }, { isHistorical: true }), false);
  assert.equal(isDailyGoalMet({ questionsAnswered: 0, materiFinished: 0, goalMet: false, freezeUsed: true }, { dailyGoalQuestions: 10 }, { isHistorical: true }), true);
});

test('countFixedQuestions and computeTopicStats ignore unanswered skipped attempts', () => {
  const attempts = [
    { questionId: 'q1', tipe: 'pilihan_ganda', topik: 'Aljabar', subtest: 'pk', userAnswer: null, isCorrect: false, timestamp: 1 },
    { questionId: 'q1', tipe: 'pilihan_ganda', topik: 'Aljabar', subtest: 'pk', userAnswer: 'A', isCorrect: true, timestamp: 2 },
    { questionId: 'q2', tipe: 'pilihan_ganda', topik: 'Aljabar', subtest: 'pk', userAnswer: 'B', isCorrect: false, timestamp: 3 },
    { questionId: 'q2', tipe: 'pilihan_ganda', topik: 'Aljabar', subtest: 'pk', userAnswer: 'A', isCorrect: true, timestamp: 4 }
  ];
  // q1 was skipped on timestamp 1 (not wrong answered), so only q2 counts as fixed
  assert.equal(countFixedQuestions(attempts), 1);
  const stats = computeTopicStats(attempts);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].total, 3);
  assert.equal(stats[0].correct, 2);
});

