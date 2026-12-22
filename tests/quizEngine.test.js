import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildTryoutSessionPayload,
  checkAnswerCorrect,
  formatAnswerForDisplay,
  formatMinutesLabel,
  isAttemptAnswered,
  isQuestionAnswered,
  isQuestionEligibleForBelajar,
  isQuestionEligibleForTryout,
  mathmlToPlainText,
  parseNumericOrFraction
} from '../js/domain/quizEngine.js';
import {
  computeQuizXpBreakdown,
  computeTopicStats,
  countFixedQuestions,
  isDailyGoalMet
} from '../js/domain/motivation.js';
import { renderMathTextHtml, renderQuestionTextHtml } from '../js/ui/components.js';

test('parseNumericOrFraction parses decimals, commas, simple fractions, mixed fractions, and Indonesian thousand dots', () => {
  assert.equal(parseNumericOrFraction('0,25'), 0.25);
  assert.equal(parseNumericOrFraction('1/4'), 0.25);
  assert.equal(parseNumericOrFraction('3 1/4'), 3.25);
  assert.equal(parseNumericOrFraction('−1/2'), -0.5);
  assert.equal(parseNumericOrFraction('2.060'), 2060);
  assert.equal(parseNumericOrFraction('1.500,5'), 1500.5);
  assert.ok(Number.isNaN(parseNumericOrFraction('1/0')));
});

test('mathmlToPlainText converts MathML fractions, msup exponents, and mroot radicals', () => {
  assert.equal(mathmlToPlainText('<math><mfrac><mn>1</mn><mn>4</mn></mfrac></math>'), '1/4');
  assert.equal(mathmlToPlainText('<math><mn>3</mn><mfrac><mn>1</mn><mn>4</mn></mfrac></math>'), '3 1/4');
  assert.equal(
    mathmlToPlainText('<math><mfrac><mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow><mn>2</mn></mfrac></math>'),
    'x+1/2'
  );
  assert.equal(mathmlToPlainText('<math><msup><mi>x</mi><mn>2</mn></msup></math>'), 'x^2');
  assert.equal(mathmlToPlainText('<math><msup><mn>2</mn><mrow><mi>n</mi><mo>−</mo><mn>1</mn></mrow></msup></math>'), '2^(n−1)');
  assert.equal(mathmlToPlainText('<math><mroot><mn>27</mn><mn>3</mn></mroot></math>'), '3√(27)');
});

test('checkAnswerCorrect grades equivalent fraction, decimal, thousand-dot, unit-suffix, multi-value, and multi-column isian answers', () => {
  const q1 = { tipe: 'isian_singkat', jawaban_benar: '<math><mfrac><mn>1</mn><mn>4</mn></mfrac></math>' };
  assert.equal(checkAnswerCorrect(q1, '0.25'), true);
  assert.equal(checkAnswerCorrect(q1, '0,25'), true);
  assert.equal(checkAnswerCorrect(q1, '1/4'), true);
  assert.equal(checkAnswerCorrect(q1, '0.5'), false);

  const q2 = { tipe: 'isian_singkat', jawaban_benar: '<math><mn>3</mn><mfrac><mn>1</mn><mn>4</mn></mfrac></math>' };
  assert.equal(checkAnswerCorrect(q2, '3.25'), true);
  assert.equal(checkAnswerCorrect(q2, '3 1/4'), true);
  assert.equal(checkAnswerCorrect(q2, '13/4'), true);

  const q3 = { tipe: 'isian_singkat', jawaban_benar: '100 <math><msup><mi>m</mi><mn>2</mn></msup></math>' };
  assert.equal(checkAnswerCorrect(q3, '100 m²'), true);
  assert.equal(checkAnswerCorrect(q3, '100 m^2'), true);
  assert.equal(checkAnswerCorrect(q3, '100 m³'), false);

  const qThousand = { tipe: 'isian_singkat', jawaban_benar: '2.060' };
  assert.equal(checkAnswerCorrect(qThousand, '2060'), true);
  assert.equal(checkAnswerCorrect(qThousand, '2.060'), true);
  assert.equal(checkAnswerCorrect(qThousand, '2.06'), false);

  const qAtau = { tipe: 'isian_singkat', jawaban_benar: '10 atau 40' };
  assert.equal(checkAnswerCorrect(qAtau, '10'), true);
  assert.equal(checkAnswerCorrect(qAtau, '40'), true);
  assert.equal(checkAnswerCorrect(qAtau, '20'), false);

  const qUnit = { tipe: 'isian_singkat', jawaban_benar: '23 paket' };
  assert.equal(checkAnswerCorrect(qUnit, '23'), true);
  assert.equal(checkAnswerCorrect(qUnit, '23 paket'), true);

  const qMultiCol = {
    tipe: 'isian_singkat',
    isian_kolom: [{ label: 'Nilai k =' }, { label: 'Nilai p =' }],
    jawaban_benar: ['<math><mfrac><mrow><mo>−</mo><mn>1</mn></mrow><mn>2</mn></mfrac></math>', '10,5']
  };
  assert.equal(isQuestionAnswered(qMultiCol, ['-0.5', '']), false);
  assert.equal(isQuestionAnswered(qMultiCol, ['-0.5', '10.5']), true);
  assert.equal(checkAnswerCorrect(qMultiCol, ['-0.5', '10.5']), true);
  assert.equal(checkAnswerCorrect(qMultiCol, ['1/2', '10,5']), false);
  assert.equal(formatAnswerForDisplay(['-0,5', '10,5'], qMultiCol.isian_kolom), 'Nilai k = -0,5  |  Nilai p = 10,5');
});

test('renderMathTextHtml and renderQuestionTextHtml preserve MathML, render P | Q tables, and escape unsafe HTML', () => {
  const safe = renderMathTextHtml('Nilai −2 < x dengan p = <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> dan <math><msup><mi>x</mi><mn>2</mn></msup></math>');
  assert.equal(safe, 'Nilai −2 &lt; x dengan p = <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> dan <math><msup><mi>x</mi><mn>2</mn></msup></math>');

  const unsafeAttr = renderMathTextHtml('<math><mfrac onclick="alert(1)"><mn>1</mn><mn>2</mn></mfrac></math>');
  assert.ok(!unsafeAttr.includes('<mfrac onclick'));
  assert.ok(unsafeAttr.includes('&lt;math&gt;'));

  const xss = renderMathTextHtml('<math><script>alert(1)</script></math><img src=x onerror=alert(1)>');
  assert.ok(!xss.includes('<script>'));
  assert.ok(!xss.includes('<img'));

  const pqHtml = renderQuestionTextHtml('Tentukan hubungan:\nP | Q\n<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> | <img onerror=alert(1)>');
  assert.ok(pqHtml.includes('<table class="pq-table"'));
  assert.ok(pqHtml.includes('<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>'));
  assert.ok(!pqHtml.includes('<img'));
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

test('all question bank JSONs and materi have valid MathML, raised exponents, clean tables/blanks, and existing image files', () => {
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
      if (Array.isArray(q.isian_kolom) && q.isian_kolom.length > 0) {
        assert.ok(Array.isArray(q.jawaban_benar) && q.jawaban_benar.length === q.isian_kolom.length, `${q.id} isian_kolom matches jawaban_benar length`);
      }
      for (const imgPath of [q.gambar, ...(Array.isArray(q.gambar_tambahan) ? q.gambar_tambahan : [])].filter(Boolean)) {
        const normalizedImg = imgPath.replace(/^\.\//, '');
        assert.equal(fs.existsSync(normalizedImg), true, `${q.id} image exists: ${normalizedImg}`);
      }
      assert.equal(/\nP Q\n/.test(q.soal || ''), false, `${q.id} no unnormalized P Q block`);
      assert.equal(/Pada Bulan 2022|Agustus 2022 sebanyak unit/.test(q.soal || ''), false, `${q.id} no missing blank regression`);

      const answerFields = Array.isArray(q.jawaban_benar) ? q.jawaban_benar : [q.jawaban_benar];
      const allFields = [
        q.soal,
        q.teks_stimulus,
        q.pembahasan,
        ...answerFields,
        ...(q.opsi || []),
        ...(q.pernyataan || [])
      ].filter((v) => typeof v === 'string');

      for (const val of allFields) {
        assert.equal(/[ÅÆÈÉ†]/.test(val), false, `${q.id} no bracket glitch`);
        assert.equal(
          /<(mn|mi|mo|mrow|mfrac|msqrt|mroot|msup|msub)>\s*<\/\1>/.test(val),
          false,
          `${q.id} no empty MathML tags`
        );
        const mathBlocks = val.match(/<math>[\s\S]*?<\/math>/g) || [];
        for (const block of mathBlocks) {
          assert.equal((block.match(/<math>/g) || []).length, 1, `${q.id} no nested <math>`);
          for (const tag of ['msup', 'msub', 'mrow', 'mfrac', 'msqrt', 'mroot']) {
            const openCount = (block.match(new RegExp(`<${tag}>`, 'g')) || []).length;
            const closeCount = (block.match(new RegExp(`</${tag}>`, 'g')) || []).length;
            assert.equal(openCount, closeCount, `${q.id} balanced <${tag}>`);
          }
        }
        const outsideMath = val.replace(/<math>[\s\S]*?<\/math>/g, ' ').replace(/https?:\/\/\S+/g, ' ');
        assert.equal(/\d\s*\/\s*\d/.test(outsideMath), false, `${q.id} no raw numeric fraction slash outside <math>`);
        assert.equal(/\^/.test(outsideMath), false, `${q.id} no raw caret exponent outside <math>`);
        assert.equal(/(?:\b|\d)(cm|dm|mm|km|m)[23]\b/.test(outsideMath), false, `${q.id} no raw unit exponent outside <math>`);
        if (file !== 'pemahaman_bacaan_menulis.json') {
          assert.equal(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿᵐᵃ]/.test(outsideMath), false, `${q.id} no raw Unicode superscript outside <math>`);
        }
        const rendered = renderMathTextHtml(val);
        assert.equal(/&lt;(?:math|msup|msub|mfrac|msqrt|mroot)&gt;/.test(rendered), false, `${q.id} no escaped MathML`);
      }
    }
  }
  assert.equal(total, 1406);

  const materi = JSON.parse(fs.readFileSync('assets/materi.json', 'utf8'));
  for (const m of materi) {
    const serialized = JSON.stringify(m);
    const outsideMath = serialized.replace(/<math>[\s\S]*?<\/math>/g, ' ');
    assert.equal(/\^|\b(cm|dm|mm|km|m)[23]\b|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿᵐᵃ]/.test(outsideMath), false, `${m.id} no flattened exponent in materi`);
    const matFields = [m.ringkasan, ...(m.poin_kunci || []), m.contoh_kasus?.soal, m.contoh_kasus?.pembahasan].filter(Boolean);
    for (const mf of matFields) {
      assert.equal(/&lt;(?:math|msup|msub|mfrac|msqrt|mroot)&gt;/.test(renderMathTextHtml(mf)), false, `${m.id} no escaped MathML in materi`);
    }
  }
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

test('renderQuestionTextHtml renders multi-column Markdown pipe tables safely with MathML inside cells', () => {
  const md = [
    'Perhatikan data berikut:',
    '| Senyawa | Rumus | Nilai |',
    '| --- | --- | --- |',
    '| Gas | CO₂ | <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> |',
    '| Unsafe | <img src=x onerror=alert(1)> | <b>bold</b> |'
  ].join('\n');
  const html = renderQuestionTextHtml(md);
  assert.ok(html.includes('data-table-wrap'));
  assert.ok(html.includes('<table class="data-table">'));
  assert.ok(html.includes('<th scope="col">Senyawa</th>'));
  assert.ok(html.includes('<td>CO₂</td>'));
  assert.ok(html.includes('<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>bold</b>'));
  assert.ok(html.includes('&lt;b&gt;bold&lt;/b&gt;'));
});

test('audited subtests have complete stimulus passages, formatted chemistry, and required PDF images', () => {
  const mustHaveStim = [
    'literasi_bahasa_inggris.json',
    'literasi_ilmu_pengetahuan.json',
    'pengetahuan_pemahaman_umum.json',
    'pemahaman_bacaan_menulis.json',
    'penalaran_matematika.json'
  ];
  for (const file of mustHaveStim) {
    const items = JSON.parse(fs.readFileSync(`assets/questions/${file}`, 'utf8'));
    const empty = items.filter((q) => !String(q.teks_stimulus || '').trim());
    assert.equal(empty.length, 0, `${file} has ${empty.length} empty teks_stimulus items`);
  }

  const lip = JSON.parse(fs.readFileSync('assets/questions/literasi_ilmu_pengetahuan.json', 'utf8'));
  const plainChemRe = /\b(?:CO2|H2O|CH4|C2H6|Fe3O4|ZnO-SiO2|O2|N2|NO2|SO2|H2SO4|CaCO3)\b/;
  for (const q of lip) {
    const text = [q.teks_stimulus, q.soal, q.pembahasan, ...(q.opsi || [])].filter(Boolean).join('\n');
    const outsideMath = text.replace(/<math>[\s\S]*?<\/math>/g, ' ');
    assert.equal(plainChemRe.test(outsideMath), false, `${q.id} has plain-text chemical formula`);
  }

  const allJson = fs.readdirSync('assets/questions')
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(fs.readFileSync(`assets/questions/${f}`, 'utf8')));

  const allImgRefs = new Set();
  for (const q of allJson) {
    for (const p of [q.gambar, ...(Array.isArray(q.gambar_tambahan) ? q.gambar_tambahan : [])].filter(Boolean)) {
      allImgRefs.add(p.replace(/^\.\//, ''));
    }
  }
  assert.equal([...allImgRefs].some((p) => p.includes('pk_p278_q13_2.jpg')), false, 'garbage crop pk_p278_q13_2.jpg must not be referenced');
  const requiredAssets = [
    'assets/question-images/pu_p031_q77.jpg',
    'assets/question-images/pk_p109_q10.jpg',
    'assets/question-images/pk_p224_q19.jpg',
    'assets/question-images/lip_p298_xrd1.jpg',
    'assets/question-images/lip_p300_xrd2.jpg',
    'assets/question-images/lbe_p342_chart.jpg',
    'assets/question-images/lbe_p347_chart.jpg'
  ];
  for (const asset of requiredAssets) {
    assert.equal(allImgRefs.has(asset), true, `required image ${asset} is referenced`);
    assert.equal(fs.existsSync(asset), true, `required image ${asset} exists on disk`);
  }

  const lbe = JSON.parse(fs.readFileSync('assets/questions/literasi_bahasa_inggris.json', 'utf8'));
  const dengueCount = lbe.filter((q) => /dengue/i.test(q.teks_stimulus || '')).length;
  assert.ok(dengueCount <= 10, `expected only the Dengue passage group, got ${dengueCount}`);
});

test('SNBT 2027 Tryout format matches 160 questions, 195 min, PU 10/10/10, LIP 15/15, excludes LBI, keeps stimulus groups intact, and prioritizes hanya_tryout', () => {
  const subtests = JSON.parse(fs.readFileSync('assets/subtests.json', 'utf8'));
  const tryoutSubtests = subtests.filter((s) => s.masuk_tryout !== false);
  const lbiSub = subtests.find((s) => s.id === 'literasi_bahasa_indonesia');
  assert.ok(lbiSub, 'Literasi Bahasa Indonesia must remain in subtests.json for Belajar');
  assert.equal(lbiSub.masuk_tryout, false, 'Literasi Bahasa Indonesia must be excluded from Tryout');

  assert.equal(tryoutSubtests.length, 7);
  assert.equal(tryoutSubtests.reduce((sum, s) => sum + s.jumlah_soal_default, 0), 160);
  assert.equal(tryoutSubtests.reduce((sum, s) => sum + Math.round(s.durasi_menit_default * 60), 0), 195 * 60);
  assert.equal(formatMinutesLabel(42.5), '42 mnt 30 dtk');
  assert.equal(formatMinutesLabel(30), '30 menit');
  assert.equal(formatMinutesLabel(195), '195 menit');

  const allQuestions = fs.readdirSync('assets/questions')
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(fs.readFileSync(`assets/questions/${f}`, 'utf8')));

  // Build map of expected full stimulus group sizes in the real bank
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const realGroupSize = new Map();
  for (const q of allQuestions) {
    const stim = norm(q.teks_stimulus);
    if (!stim) continue;
    const key = `${q.subtest}||${q.topik}||${stim}`;
    realGroupSize.set(key, (realGroupSize.get(key) || 0) + 1);
  }

  // Inject synthetic LBI questions to prove LBI never enters Tryout even when populated
  const withLbi = [
    ...allQuestions,
    { id: 'lbi-test-1', subtest: 'literasi_bahasa_indonesia', topik: 'Teks', tipe: 'pilihan_ganda', soal: 'Uji', opsi: ['A', 'B'], jawaban_benar: 'A', pembahasan: 'Ok', tingkat: 'mudah' }
  ];

  for (let trial = 0; trial < 5; trial++) {
    const session = buildTryoutSessionPayload({ subtests, allQuestions: withLbi });
    assert.equal(session.items.length, 160, `trial ${trial}: exact 160 questions`);
    assert.equal(session.subtestStages.length, 7, `trial ${trial}: exact 7 stages`);
    assert.equal(session.totalTryoutDurationSeconds, 195 * 60, `trial ${trial}: exact 195 min`);
    assert.equal(session.items.some((it) => it.subtest === 'literasi_bahasa_indonesia'), false, 'LBI must never enter Tryout');

    const puItems = session.items.filter((it) => it.subtest === 'penalaran_umum');
    assert.equal(puItems.filter((it) => it.topik === 'Penalaran Induktif').length, 10);
    assert.equal(puItems.filter((it) => it.topik === 'Penalaran Deduktif').length, 10);
    assert.equal(puItems.filter((it) => it.topik === 'Penalaran Kuantitatif').length, 10);

    const lipItems = session.items.filter((it) => it.subtest === 'literasi_ilmu_pengetahuan');
    assert.equal(lipItems.filter((it) => it.topik === 'LIP Soshum').length, 15);
    assert.equal(lipItems.filter((it) => it.topik === 'LIP Saintek').length, 15);

    // Every shared stimulus group present in the session must be COMPLETE and CONTIGUOUS
    const stageSeen = new Map();
    for (let i = 0; i < session.items.length; i++) {
      const it = session.items[i];
      const stim = norm(it.teks_stimulus);
      if (!stim) continue;
      const key = `${it.subtest}||${it.topik}||${stim}`;
      if (!stageSeen.has(key)) stageSeen.set(key, []);
      stageSeen.get(key).push(i);
    }
    for (const [key, indices] of stageSeen.entries()) {
      const expectedSize = realGroupSize.get(key);
      assert.equal(indices.length, expectedSize, `trial ${trial}: incomplete stimulus group ${key.slice(0, 60)}`);
      for (let k = 1; k < indices.length; k++) {
        assert.equal(indices[k], indices[k - 1] + 1, `trial ${trial}: non-contiguous stimulus group ${key.slice(0, 60)}`);
      }
    }
  }

  // Test hanya_tryout & hanya_belajar visibility rules + prioritization
  const exclusivePool = [
    { id: 'to-1', subtest: 'pengetahuan_kuantitatif', topik: 'Paket TO', tipe: 'pilihan_ganda', teks_stimulus: 'Cerita TO eksklusif', soal: 'S1', opsi: ['A', 'B'], jawaban_benar: 'A', pembahasan: 'P', tingkat: 'sedang', hanya_tryout: true },
    { id: 'to-2', subtest: 'pengetahuan_kuantitatif', topik: 'Paket TO', tipe: 'pilihan_ganda', teks_stimulus: 'Cerita TO eksklusif', soal: 'S2', opsi: ['A', 'B'], jawaban_benar: 'A', pembahasan: 'P', tingkat: 'sedang', hanya_tryout: true },
    { id: 'bl-1', subtest: 'pengetahuan_kuantitatif', topik: 'Paket Belajar', tipe: 'pilihan_ganda', soal: 'B1', opsi: ['A', 'B'], jawaban_benar: 'A', pembahasan: 'P', tingkat: 'sedang', hanya_belajar: true },
    { id: 'rg-1', subtest: 'pengetahuan_kuantitatif', topik: 'Umum', tipe: 'pilihan_ganda', soal: 'R1', opsi: ['A', 'B'], jawaban_benar: 'A', pembahasan: 'P', tingkat: 'sedang' },
    { id: 'rg-2', subtest: 'pengetahuan_kuantitatif', topik: 'Umum', tipe: 'pilihan_ganda', soal: 'R2', opsi: ['A', 'B'], jawaban_benar: 'A', pembahasan: 'P', tingkat: 'sedang' }
  ];
  assert.equal(isQuestionEligibleForBelajar(exclusivePool[0]), false);
  assert.equal(isQuestionEligibleForBelajar(exclusivePool[2]), true);
  assert.equal(isQuestionEligibleForTryout(exclusivePool[0]), true);
  assert.equal(isQuestionEligibleForTryout(exclusivePool[2]), false);

  const miniTryout = buildTryoutSessionPayload({
    subtests: [{ id: 'pengetahuan_kuantitatif', nama: 'PK', masuk_tryout: true, jumlah_soal_default: 3, durasi_menit_default: 5 }],
    allQuestions: exclusivePool
  });
  assert.equal(miniTryout.items.length, 3);
  assert.ok(miniTryout.items.some((q) => q.questionId === 'to-1'));
  assert.ok(miniTryout.items.some((q) => q.questionId === 'to-2'));
  assert.equal(miniTryout.items.some((q) => q.questionId === 'bl-1'), false);
});

