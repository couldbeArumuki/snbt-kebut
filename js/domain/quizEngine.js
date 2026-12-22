export function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function extractBalancedNode(xml, startTag, endTag) {
  const open = `<${startTag}>`;
  const close = `</${endTag}>`;
  if (!xml.startsWith(open)) return null;
  let depth = 0;
  let i = 0;
  while (i < xml.length) {
    if (xml.startsWith(open, i)) {
      depth += 1;
      i += open.length;
    } else if (xml.startsWith(close, i)) {
      depth -= 1;
      i += close.length;
      if (depth === 0) {
        return { inner: xml.slice(open.length, i - close.length), rest: xml.slice(i) };
      }
    } else {
      i += 1;
    }
  }
  return null;
}

function readNextMathElement(xml) {
  const s = xml.trimStart();
  if (!s.startsWith('<')) {
    const idx = s.indexOf('<');
    if (idx === -1) return { node: s, rest: '' };
    return { node: s.slice(0, idx), rest: s.slice(idx) };
  }
  const m = s.match(/^<([a-z]+)>/);
  if (!m) return { node: s, rest: '' };
  const tag = m[1];
  const ext = extractBalancedNode(s, tag, tag);
  if (!ext) return { node: s, rest: '' };
  return { tag, inner: ext.inner, rest: ext.rest };
}

function convertMathNodesToText(xml) {
  let out = '';
  let rest = xml;
  while (rest.length > 0) {
    const next = readNextMathElement(rest);
    if (!next.tag) {
      out += next.node;
      rest = next.rest;
      continue;
    }
    if (next.tag === 'mfrac') {
      const numEl = readNextMathElement(next.inner);
      const denEl = readNextMathElement(numEl.rest);
      const numTxt = numEl.tag ? convertMathNodesToText(`<${numEl.tag}>${numEl.inner}</${numEl.tag}>`) : numEl.node;
      const denTxt = denEl.tag ? convertMathNodesToText(`<${denEl.tag}>${denEl.inner}</${denEl.tag}>`) : denEl.node;
      const needJoinSpace = out.length > 0 && /\d$/.test(out) && /^\d/.test(numTxt);
      out += (needJoinSpace ? ' ' : '') + `${numTxt}/${denTxt}`;
    } else if (next.tag === 'msup') {
      const baseEl = readNextMathElement(next.inner);
      const expEl = readNextMathElement(baseEl.rest);
      const baseTxt = baseEl.tag ? convertMathNodesToText(`<${baseEl.tag}>${baseEl.inner}</${baseEl.tag}>`) : baseEl.node;
      const expTxt = expEl.tag ? convertMathNodesToText(`<${expEl.tag}>${expEl.inner}</${expEl.tag}>`) : expEl.node;
      const formattedExp = expTxt.length > 1 && !/^\(.*\)$/.test(expTxt) ? `(${expTxt})` : expTxt;
      out += `${baseTxt}^${formattedExp}`;
    } else if (next.tag === 'msqrt') {
      const bodyTxt = convertMathNodesToText(next.inner);
      out += `√(${bodyTxt})`;
    } else if (next.tag === 'mroot') {
      const baseEl = readNextMathElement(next.inner);
      const idxEl = readNextMathElement(baseEl.rest);
      const baseTxt = baseEl.tag ? convertMathNodesToText(`<${baseEl.tag}>${baseEl.inner}</${baseEl.tag}>`) : baseEl.node;
      const idxTxt = idxEl.tag ? convertMathNodesToText(`<${idxEl.tag}>${idxEl.inner}</${idxEl.tag}>`) : idxEl.node;
      out += `${idxTxt}√(${baseTxt})`;
    } else {
      out += convertMathNodesToText(next.inner);
    }
    rest = next.rest;
  }
  return out;
}

export function mathmlToPlainText(raw) {
  if (raw == null) return '';
  const text = String(raw);
  if (!text.includes('<math>')) return text;
  return text.replace(/<math>([\s\S]*?)<\/math>/g, (_, inner) => convertMathNodesToText(inner));
}

export function normalizeTextAnswer(raw) {
  if (raw == null) return '';
  let str = mathmlToPlainText(raw).trim().toLowerCase().replace(/\s+/g, ' ');
  const supMap = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+', 'ⁿ': 'n' };
  str = str.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿ]+/g, (run) => {
    const mapped = [...run].map((ch) => supMap[ch] || ch).join('');
    return mapped.length > 1 ? `^(${mapped})` : `^${mapped}`;
  });
  // Samakan koma dan titik pada angka desimal murni (misal 30,5 == 30.5), kecuali pemisah ribuan (misal 2.060)
  if (/^-?\d+,\d+$/.test(str)) {
    str = str.replace(',', '.');
  }
  return str;
}

function stripIndonesianThousandDots(s) {
  const trimmed = String(s || '').trim().replace(/−/g, '-');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(trimmed)) {
    return trimmed.replace(/\./g, '').replace(',', '.');
  }
  return trimmed;
}

export function parseNumericOrFraction(raw) {
  let s = normalizeTextAnswer(raw).replace(/−/g, '-');
  if (!s) return NaN;
  s = stripIndonesianThousandDots(s);
  const normalizedNum = s.replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(normalizedNum)) {
    return Number(normalizedNum);
  }
  const fracMatch = s.match(/^(-?\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    return den !== 0 ? num / den : NaN;
  }
  const mixedMatch = s.match(/^(-?)(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixedMatch) {
    const sign = mixedMatch[1] === '-' ? -1 : 1;
    const whole = Number(mixedMatch[2]);
    const num = Number(mixedMatch[3]);
    const den = Number(mixedMatch[4]);
    return den !== 0 ? sign * (whole + num / den) : NaN;
  }
  return NaN;
}

const KNOWN_UNIT_SUFFIX_RE = /\s+(?:paket|orang|buah|ekor|unit|hari|bulan|tahun|minggu|menit|detik|jam|kali|cara|meter|cm\^2|cm\^3|cm2|cm3|m\^2|m\^3|m2|m3|dm\^2|dm2|cm|dm|mm|km|m|liter|kkal|ton|kg|gram|g|rupiah|juta rupiah|juta)$/i;

function compareSingleIsianAnswer(expectedRaw, actualRaw) {
  const expected = normalizeTextAnswer(expectedRaw);
  const actual = normalizeTextAnswer(actualRaw);
  if (!expected || !actual) return false;
  if (expected === actual) return true;

  // Support alternative answers separated by " atau " (misal "10 atau 40", "−1 atau 1")
  if (/\s+atau\s+/i.test(expected)) {
    const parts = expected.split(/\s+atau\s+/i).map((p) => p.trim()).filter(Boolean);
    if (parts.some((p) => compareSingleIsianAnswer(p, actualRaw))) {
      return true;
    }
  }

  const expNum = parseNumericOrFraction(expectedRaw);
  const actNum = parseNumericOrFraction(actualRaw);
  if (!Number.isNaN(expNum) && !Number.isNaN(actNum)) {
    return Math.abs(expNum - actNum) < 1e-6;
  }

  // Tolerate answers with or without explicit unit suffixes (e.g. "23" == "23 paket", "80" == "80 m")
  const expNoUnit = normalizeTextAnswer(String(mathmlToPlainText(expectedRaw)).replace(KNOWN_UNIT_SUFFIX_RE, '').trim());
  const actNoUnit = normalizeTextAnswer(String(mathmlToPlainText(actualRaw)).replace(KNOWN_UNIT_SUFFIX_RE, '').trim());
  if (expNoUnit && actNoUnit && expNoUnit !== expected) {
    if (expNoUnit === actNoUnit) return true;
    const expU = parseNumericOrFraction(expNoUnit);
    const actU = parseNumericOrFraction(actNoUnit);
    if (!Number.isNaN(expU) && !Number.isNaN(actU)) {
      return Math.abs(expU - actU) < 1e-6;
    }
  }

  // Tolerate Indonesian currency format "rp10.666.666,67" == "10666666.67"
  if (/^rp\s*/i.test(expected) || /^rp\s*/i.test(actual)) {
    const expRp = expected.replace(/^rp\s*/i, '').replace(/,00$/, '').trim();
    const actRp = actual.replace(/^rp\s*/i, '').replace(/,00$/, '').trim();
    if (expRp === actRp) return true;
    const expRpNum = parseNumericOrFraction(expRp);
    const actRpNum = parseNumericOrFraction(actRp);
    if (!Number.isNaN(expRpNum) && !Number.isNaN(actRpNum)) {
      return Math.abs(expRpNum - actRpNum) < 0.011;
    }
  }

  return false;
}

export function isQuestionAnswered(item, answer) {
  if (!item) return false;
  if (item.tipe === 'benar_salah') {
    const needed = Array.isArray(item.pernyataan) ? item.pernyataan.length : 0;
    return needed > 0
      && Array.isArray(answer)
      && answer.length === needed
      && answer.every((v) => v === 'Benar' || v === 'Salah');
  }
  if (item.tipe === 'pilihan_majemuk_kompleks') {
    return Array.isArray(answer) && answer.length > 0;
  }
  if (item.tipe === 'isian_singkat' && Array.isArray(item.isian_kolom) && item.isian_kolom.length > 0) {
    return Array.isArray(answer)
      && answer.length === item.isian_kolom.length
      && answer.every((v) => typeof v === 'string' && v.trim().length > 0);
  }
  return typeof answer === 'string' && answer.trim().length > 0;
}

export function isAttemptAnswered(attempt) {
  if (!attempt) return false;
  if (typeof attempt.isAnswered === 'boolean') return attempt.isAnswered;
  if (attempt.tipe === 'benar_salah') {
    const ans = attempt.userAnswer;
    const needed = Array.isArray(attempt.pernyataan) && attempt.pernyataan.length > 0
      ? attempt.pernyataan.length
      : (Array.isArray(ans) ? ans.length : 0);
    return needed > 0
      && Array.isArray(ans)
      && ans.length === needed
      && ans.every((v) => v === 'Benar' || v === 'Salah');
  }
  return isQuestionAnswered(attempt, attempt.userAnswer);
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
    if (Array.isArray(question.isian_kolom) && question.isian_kolom.length > 0) {
      const expectedArr = Array.isArray(question.jawaban_benar) ? question.jawaban_benar : [];
      const actualArr = Array.isArray(userAnswer) ? userAnswer : [];
      if (expectedArr.length !== question.isian_kolom.length || actualArr.length !== question.isian_kolom.length) {
        return false;
      }
      return expectedArr.every((expVal, idx) => compareSingleIsianAnswer(expVal, actualArr[idx]));
    }
    return compareSingleIsianAnswer(question.jawaban_benar, userAnswer);
  }

  // pilihan_ganda: bandingkan teks penuh (tanpa label huruf); pertahankan huruf kapital bila opsi hanya berbeda kapitalisasi
  const opts = Array.isArray(question.opsi) ? question.opsi : [];
  const lowerOpts = opts.map((o) => normalizeTextAnswer(o));
  const hasCaseCollision = new Set(lowerOpts).size < lowerOpts.length;
  if (hasCaseCollision) {
    const clean = (s) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
    return clean(userAnswer) === clean(question.jawaban_benar);
  }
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
    gambar_tambahan: Array.isArray(question.gambar_tambahan) ? [...question.gambar_tambahan] : [],
    isian_kolom: Array.isArray(question.isian_kolom) ? question.isian_kolom.map((col) => ({ ...col })) : [],
    soal: question.soal,
    shuffledOptions: hasOptions ? shuffleArray(question.opsi) : [],
    pernyataan: Array.isArray(question.pernyataan) ? [...question.pernyataan] : [],
    jawaban_benar: Array.isArray(question.jawaban_benar) ? [...question.jawaban_benar] : question.jawaban_benar,
    pembahasan: question.pembahasan || '',
    tingkat: question.tingkat || 'sedang',
    contoh: Boolean(question.contoh),
    ...(question.hanya_tryout === true ? { hanya_tryout: true } : {}),
    ...(question.hanya_belajar === true ? { hanya_belajar: true } : {}),
    ...(typeof question.pool === 'string' && question.pool ? { pool: question.pool } : {})
  };
}

export function isQuestionTryoutOnly(question) {
  if (!question) return false;
  return question.hanya_tryout === true || question.pool === 'tryout';
}

export function isQuestionBelajarOnly(question) {
  if (!question) return false;
  return question.hanya_belajar === true || question.pool === 'belajar';
}

export function isQuestionEligibleForBelajar(question) {
  if (!question) return false;
  return !isQuestionTryoutOnly(question);
}

export function isQuestionEligibleForTryout(question, subtest = null) {
  if (!question) return false;
  if (subtest && subtest.masuk_tryout === false) return false;
  return !isQuestionBelajarOnly(question);
}

export function formatMinutesLabel(minutes) {
  const totalSec = Math.max(0, Math.round(Number(minutes || 0) * 60));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (secs === 0) return `${mins} menit`;
  return `${mins} mnt ${secs} dtk`;
}

function normalizeStimulusKey(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim();
}

function naturalQuestionCompare(a, b) {
  return String(a?.id || '').localeCompare(String(b?.id || ''), 'en', { numeric: true });
}

export function groupQuestionsByContext(pool) {
  const byStimulus = new Map();
  const standalone = [];

  for (const q of pool) {
    const stim = normalizeStimulusKey(q?.teks_stimulus);
    if (!stim) {
      standalone.push([q]);
      continue;
    }
    const key = `${q.subtest || ''}||${q.topik || ''}||${stim}`;
    if (!byStimulus.has(key)) byStimulus.set(key, []);
    byStimulus.get(key).push(q);
  }

  const grouped = [];
  for (const list of byStimulus.values()) {
    list.sort(naturalQuestionCompare);
    grouped.push(list);
  }
  return [...grouped, ...standalone];
}

function pickExactSubset(groups, target) {
  if (target <= 0) return [];
  if (groups.length === 0) return null;

  // dp[sum] stores array of group indices achieving sum
  const dp = new Array(target + 1).fill(null);
  dp[0] = [];

  for (let i = 0; i < groups.length; i++) {
    const len = groups[i].length;
    if (len <= 0 || len > target) continue;
    for (let s = target; s >= len; s--) {
      if (dp[s] === null && dp[s - len] !== null) {
        dp[s] = [...dp[s - len], i];
      }
    }
    if (dp[target] !== null) return dp[target];
  }
  return null;
}

export function selectGroupedQuestions(pool, targetCount) {
  if (!Array.isArray(pool) || pool.length === 0 || targetCount <= 0) return [];
  const cap = Math.min(targetCount, pool.length);
  const allGroups = groupQuestionsByContext(pool);

  // Prioritaskan grup yang berisi soal khusus tryout (hanya_tryout / pool: 'tryout')
  const tryoutOnlyGroups = shuffleArray(allGroups.filter((g) => g.some(isQuestionTryoutOnly)));
  const regularGroups = shuffleArray(allGroups.filter((g) => !g.some(isQuestionTryoutOnly)));
  const orderedGroups = [...tryoutOnlyGroups, ...regularGroups];

  // 1) Coba penuhi target dengan grup utuh milik tryout-only terlebih dulu
  const selected = [];
  const usedIdx = new Set();
  let selectedCount = 0;
  for (let i = 0; i < tryoutOnlyGroups.length; i++) {
    const g = tryoutOnlyGroups[i];
    if (selectedCount + g.length <= cap) {
      selected.push(g);
      selectedCount += g.length;
      usedIdx.add(i);
    }
  }

  let remaining = cap - selectedCount;
  if (remaining > 0) {
    const poolLeft = orderedGroups.filter((_, i) => !usedIdx.has(i));
    const exactIndices = pickExactSubset(poolLeft, remaining);
    if (exactIndices) {
      for (const idx of exactIndices) {
        selected.push(poolLeft[idx]);
      }
    } else {
      // Fallback: pilih grup utuh terbesar yang masih muat, lalu ambil sisanya secara berurutan dari grup terkecil
      const available = [...poolLeft];
      for (let i = 0; i < available.length && remaining > 0; i++) {
        if (available[i].length <= remaining) {
          selected.push(available[i]);
          remaining -= available[i].length;
          available[i] = null;
        }
      }
      if (remaining > 0) {
        const leftovers = available.filter(Boolean).sort((a, b) => a.length - b.length);
        for (const g of leftovers) {
          if (remaining <= 0) break;
          const take = g.slice(0, remaining);
          selected.push(take);
          remaining -= take.length;
        }
      }
    }
  }

  return selected.flat();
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
    } else if (item.tipe === 'isian_singkat' && Array.isArray(item.isian_kolom) && item.isian_kolom.length > 0) {
      answers[item.questionId] = Array(item.isian_kolom.length).fill('');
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
    if (subtest.masuk_tryout === false) continue;
    const pool = allQuestions.filter(
      (q) => q.subtest === subtest.id && isQuestionEligibleForTryout(q, subtest)
    );
    if (pool.length === 0) continue;

    let chosen = [];
    const kuota = subtest.kuota_topik && typeof subtest.kuota_topik === 'object'
      ? Object.entries(subtest.kuota_topik)
      : null;

    if (kuota && kuota.length > 0) {
      const pickedIds = new Set();
      for (const [topikName, count] of kuota) {
        const topikPool = pool.filter((q) => q.topik === topikName && !pickedIds.has(q.id));
        const topikChosen = selectGroupedQuestions(topikPool, Number(count) || 0);
        for (const q of topikChosen) {
          pickedIds.add(q.id);
          chosen.push(q);
        }
      }
      // Jika ada kekurangan kuota karena bank soal kustom lebih kecil, isi dari sisa subtest dengan tetap menjaga grup
      const targetTotal = Math.min(subtest.jumlah_soal_default || pool.length, pool.length);
      if (chosen.length < targetTotal) {
        const restPool = pool.filter((q) => !pickedIds.has(q.id));
        chosen.push(...selectGroupedQuestions(restPool, targetTotal - chosen.length));
      }
    } else {
      const targetCount = Math.min(subtest.jumlah_soal_default || pool.length, pool.length);
      chosen = selectGroupedQuestions(pool, targetCount);
    }

    if (chosen.length === 0) continue;
    const stageItems = chosen.map((q) => prepareQuizItem(q));
    const startIndex = items.length;
    items.push(...stageItems);
    const endIndex = items.length - 1;
    subtestStages.push({
      subtestId: subtest.id,
      nama: subtest.nama,
      komponen: subtest.komponen || '',
      durationSeconds: Math.max(60, Math.round((Number(subtest.durasi_menit_default) || 15) * 60)),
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
    } else if (item.tipe === 'isian_singkat' && Array.isArray(item.isian_kolom) && item.isian_kolom.length > 0) {
      answers[item.questionId] = Array(item.isian_kolom.length).fill('');
    } else {
      answers[item.questionId] = '';
    }
    flagged[item.questionId] = false;
    timeSpentMs[item.questionId] = 0;
    answerChangedCount[item.questionId] = 0;
  }

  const firstStageDuration = subtestStages[0]?.durationSeconds || 0;
  const totalTryoutDurationSeconds = subtestStages.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);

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
    totalTryoutDurationSeconds,
    subtestStages,
    currentStageIndex: 0,
    lastTickAt: Date.now()
  };
}

export function formatAnswerForDisplay(answer, cols = null) {
  if (Array.isArray(answer)) {
    if (answer.length === 0) return '(Belum dijawab)';
    const hasAny = answer.some((v) => String(v ?? '').trim().length > 0);
    if (!hasAny) return '(Belum dijawab)';
    if (Array.isArray(cols) && cols.length === answer.length) {
      return cols
        .map((c, idx) => `${c.label || `Kolom ${idx + 1}`} ${String(answer[idx] ?? '').trim() || '-'}`)
        .join('  |  ');
    }
    return answer.join(' | ');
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
