import {
  getActiveQuiz,
  saveActiveQuiz,
  clearActiveQuiz,
  saveCompletedSession,
  getDailyActivity,
  saveDailyActivity,
  getAllAttempts,
  getLocalDateString
} from '../db/database.js';
import { checkAnswerCorrect, formatAnswerForDisplay, isQuestionAnswered, normalizeTextAnswer } from '../domain/quizEngine.js';
import { computeQuizXpBreakdown, reconcileMotivationState } from '../domain/motivation.js';
import { vibrateTap, vibrateSuccess } from '../services/haptics.js';
import { playTap, playCorrect, playWrong, playComplete } from '../services/sound.js';
import {
  escapeHtml,
  renderMathTextHtml,
  renderQuestionTextHtml,
  renderQuestionImagesHtml,
  formatDuration,
  openModal,
  renderEmptyState,
  renderErrorState,
  renderLoadingSkeleton,
  showToast
} from './components.js';
import { getIconSvg } from './icons.js';

let activeQuizCleanup = null;

export async function renderQuizView(container, navigate) {
  if (activeQuizCleanup) {
    activeQuizCleanup();
    activeQuizCleanup = null;
  }

  container.innerHTML = renderLoadingSkeleton();

  let state;
  try {
    state = await getActiveQuiz();
  } catch (err) {
    container.innerHTML = renderErrorState({
      title: 'Gagal membuka sesi kuis',
      message: err.message || 'Terjadi kesalahan membaca sesi tersimpan.',
      retryId: 'retry-quiz-btn'
    });
    container.querySelector('#retry-quiz-btn')?.addEventListener('click', () => renderQuizView(container, navigate));
    return;
  }

  if (!state || !Array.isArray(state.items) || state.items.length === 0) {
    container.innerHTML = renderEmptyState({
      title: 'Tidak ada sesi aktif',
      description: 'Pilih subtest atau mode belajar terlebih dahulu untuk mulai mengerjakan soal.',
      actionLabel: 'Ke Halaman Belajar',
      actionId: 'go-belajar-btn'
    });
    container.querySelector('#go-belajar-btn')?.addEventListener('click', () => navigate('#belajar'));
    return;
  }

  const isTryout = state.mode === 'tryout' && Array.isArray(state.subtestStages) && state.subtestStages.length > 0;
  const isInstant = Boolean(state.instantFeedback);
  if (!state.revealed) state.revealed = {};
  state.currentIndex = Math.max(0, Math.min(state.items.length - 1, Number(state.currentIndex) || 0));
  let activeLastTick = Date.now();
  let timerIntervalId = null;
  let isFinishing = false;
  let isAdvancingStage = false;
  let tickCount = 0;

  const getStageBounds = () => {
    if (!isTryout) {
      return {
        stage: null,
        startIndex: 0,
        endIndex: state.items.length - 1,
        stageNumber: 1,
        totalStages: 1,
        hasNextStage: false
      };
    }
    const idx = Math.min(state.currentStageIndex || 0, state.subtestStages.length - 1);
    const stage = state.subtestStages[idx];
    return {
      stage,
      startIndex: stage.startIndex,
      endIndex: stage.endIndex,
      stageNumber: idx + 1,
      totalStages: state.subtestStages.length,
      hasNextStage: idx < state.subtestStages.length - 1
    };
  };

  const commitElapsedTime = () => {
    const now = Date.now();
    const delta = Math.max(0, Math.min(now - activeLastTick, 30000));
    activeLastTick = now;
    const item = state.items[state.currentIndex];
    if (item) {
      state.timeSpentMs[item.questionId] = (state.timeSpentMs[item.questionId] || 0) + delta;
    }
  };

  const persistState = async () => {
    try {
      await saveActiveQuiz(state);
    } catch (err) {
      console.warn('Gagal menyinkronkan activeQuiz:', err);
    }
  };

  const onKeyDown = (e) => {
    const tag = (e.target?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.getElementById('modal-root')?.children.length > 0) return;

    const { startIndex, endIndex } = getStageBounds();
    const item = state.items[state.currentIndex];
    if (!item) return;

    if (e.key === 'ArrowLeft' && state.currentIndex > startIndex) {
      e.preventDefault();
      container.querySelector('#prev-btn')?.click();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (state.currentIndex < endIndex) {
        container.querySelector('#next-btn')?.click();
      }
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      container.querySelector('#flag-btn')?.click();
    } else if (/^[1-5]$/.test(e.key) && (item.tipe === 'pilihan_ganda' || item.tipe === 'pilihan_majemuk_kompleks')) {
      if (isInstant && state.revealed[item.questionId]) return;
      const idx = Number(e.key) - 1;
      const optBtn = container.querySelector(`[data-opt-idx="${idx}"]`);
      if (optBtn && !optBtn.disabled) {
        e.preventDefault();
        optBtn.click();
      }
    } else if (e.key === 'Enter' && e.target?.tagName !== 'BUTTON') {
      const checkBtn = container.querySelector('#check-instant-btn');
      if (checkBtn && !checkBtn.disabled) {
        e.preventDefault();
        checkBtn.click();
      }
    }
  };

  const cleanup = () => {
    if (timerIntervalId) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('hashchange', cleanup);
    if (activeQuizCleanup === cleanup) {
      activeQuizCleanup = null;
    }
  };
  activeQuizCleanup = cleanup;

  const onVisibilityChange = () => {
    if (document.hidden) {
      commitElapsedTime();
      persistState();
    } else {
      activeLastTick = Date.now();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('hashchange', cleanup, { once: true });

  const advanceToNextTryoutStage = async (autoTimeout = false) => {
    if (isAdvancingStage || isFinishing) return;
    isAdvancingStage = true;
    try {
      commitElapsedTime();
      const curStage = state.subtestStages[state.currentStageIndex];
      if (curStage) {
        curStage.completed = true;
        curStage.autoTimeout = autoTimeout;
      }
      state.currentStageIndex += 1;
      const nextStage = state.subtestStages[state.currentStageIndex];
      state.currentIndex = nextStage.startIndex;
      state.totalDurationSeconds = nextStage.durationSeconds;
      state.remainingSeconds = nextStage.durationSeconds;
      await persistState();
      vibrateSuccess();
      showToast(autoTimeout
        ? `Waktu subtest habis! Lanjut ke ${nextStage.nama}.`
        : `Lanjut ke subtest: ${nextStage.nama}.`
      );
      renderQuestion();
    } finally {
      isAdvancingStage = false;
    }
  };

  const finishSession = async (autoTimeout = false) => {
    if (isFinishing) return;
    isFinishing = true;
    commitElapsedTime();
    cleanup();

    const now = Date.now();
    const attempts = state.items.map((item) => {
      const userAnswer = state.answers[item.questionId];
      const isAnswered = isQuestionAnswered(item, userAnswer);
      const isCorrect = isAnswered && checkAnswerCorrect(item, userAnswer);
      return {
        id: `att_${state.sessionId}_${item.questionId}`,
        sessionId: state.sessionId,
        questionId: item.questionId,
        subtest: item.subtest,
        topik: item.topik,
        tipe: item.tipe,
        soal: item.soal,
        teks_stimulus: item.teks_stimulus,
        gambar: item.gambar || '',
        gambar_tambahan: Array.isArray(item.gambar_tambahan) ? item.gambar_tambahan : [],
        isian_kolom: Array.isArray(item.isian_kolom) ? item.isian_kolom : [],
        pernyataan: Array.isArray(item.pernyataan) ? item.pernyataan : [],
        userAnswer,
        correctAnswer: item.jawaban_benar,
        pembahasan: item.pembahasan,
        isAnswered,
        isCorrect,
        isFlagged: Boolean(state.flagged[item.questionId]),
        timeSpentMs: Math.round(state.timeSpentMs[item.questionId] || 0),
        answerChangedCount: state.answerChangedCount[item.questionId] || 0,
        contoh: Boolean(item.contoh),
        timestamp: now
      };
    });

    const totalQuestions = attempts.length;
    const totalTimeSec = Math.max(
      1,
      Math.round(attempts.reduce((sum, a) => sum + a.timeSpentMs, 0) / 1000)
    );

    const todayStr = getLocalDateString();
    let prevDaily = null;
    let priorAttempts = [];
    try {
      [prevDaily, priorAttempts] = await Promise.all([
        getDailyActivity(todayStr),
        getAllAttempts()
      ]);
    } catch {
      // Abaikan jika gagal membaca riwayat
    }

    const dailyRecord = prevDaily || {
      date: todayStr,
      questionsAnswered: 0,
      correctCount: 0,
      materiFinished: 0,
      studySeconds: 0,
      rewardedQuestionIds: [],
      goalMet: false,
      xpEarned: 0
    };

    const xpResult = computeQuizXpBreakdown({
      mode: state.mode,
      attempts,
      rewardedQuestionIdsToday: dailyRecord.rewardedQuestionIds || [],
      priorAttempts
    });

    const answeredCount = xpResult.answeredCount;
    const correctCount = xpResult.correctAnsweredCount;
    const xpEarned = xpResult.xpEarned;
    const xpNoteMap = {
      unanswered: 'Belum ada soal yang dijawab (+0 XP).',
      too_fast: 'Pengerjaan terlalu cepat (< 2 dtk/soal), XP tidak dihitung.',
      already_rewarded_today: 'Soal yang sama sudah memberi XP hari ini (+0 XP).'
    };
    const xpNote = xpResult.antiExploitReason ? (xpNoteMap[xpResult.antiExploitReason] || '') : '';

    let subtestBreakdown = null;
    if (isTryout) {
      subtestBreakdown = state.subtestStages.map((stage) => {
        const stageAttempts = attempts.slice(stage.startIndex, stage.endIndex + 1);
        const stCorrect = stageAttempts.filter((a) => a.isCorrect).length;
        const stTotal = stageAttempts.length;
        const stTimeSec = Math.round(stageAttempts.reduce((sum, a) => sum + a.timeSpentMs, 0) / 1000);
        return {
          subtestId: stage.subtestId,
          nama: stage.nama,
          correct: stCorrect,
          total: stTotal,
          accuracyPercent: stTotal > 0 ? Math.round((stCorrect / stTotal) * 100) : 0,
          timeSeconds: stTimeSec
        };
      });
    }

    const sessionRecord = {
      id: state.sessionId,
      mode: state.mode,
      title: state.title,
      subtestId: state.subtestId,
      startedAt: state.startedAt,
      finishedAt: now,
      totalQuestions,
      answeredCount,
      correctCount,
      accuracyPercent: totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0,
      durationSeconds: totalTimeSec,
      xpEarned,
      xpNote,
      autoTimeout,
      subtestBreakdown,
      aiDebrief: null
    };

    try {
      await saveCompletedSession(sessionRecord, attempts);

      const mergedRewardedIds = [...new Set([
        ...(Array.isArray(dailyRecord.rewardedQuestionIds) ? dailyRecord.rewardedQuestionIds : []),
        ...xpResult.newlyRewardedQuestionIds
      ])];
      await saveDailyActivity({
        ...dailyRecord,
        questionsAnswered: (dailyRecord.questionsAnswered || 0) + answeredCount,
        correctCount: (dailyRecord.correctCount || 0) + correctCount,
        studySeconds: (dailyRecord.studySeconds || 0) + totalTimeSec,
        xpEarned: (dailyRecord.xpEarned || 0) + xpEarned,
        rewardedQuestionIds: mergedRewardedIds
      });

      const motRes = await reconcileMotivationState({ extraXp: xpEarned });
      if (motRes?.profile && !isTryout && state.subtestId !== 'campuran' && state.subtestId !== 'review') {
        const { saveProfile } = await import('../db/database.js');
        await saveProfile({ ...motRes.profile, lastSubtestId: state.subtestId });
      }

      await clearActiveQuiz();
      vibrateSuccess();
      playComplete();
      if (autoTimeout) {
        showToast(`Waktu habis! Sesi otomatis diselesaikan (${xpEarned > 0 ? `+${xpEarned} XP` : '+0 XP'}).`);
      } else if (xpNote) {
        showToast(xpNote);
      } else if (motRes?.leveledUp) {
        showToast(`Naik ke Level ${motRes.newLevel}! (+${xpEarned} XP)`);
      } else if (motRes?.newlyUnlockedBadges?.length > 0) {
        showToast(`Lencana baru: ${motRes.newlyUnlockedBadges[0].nama}!`);
      }
      navigate(`#debrief/${sessionRecord.id}`);
    } catch (err) {
      isFinishing = false;
      showToast(`Gagal menyimpan hasil: ${err.message}`);
    }
  };

  const openNavigatorModal = () => {
    const { startIndex, endIndex, stage } = getStageBounds();
    const stageItems = state.items.slice(startIndex, endIndex + 1);

    const gridHtml = `
      <div class="stack-md">
        ${stage ? `<p class="page-subtitle" style="margin:0;">Subtest aktif: <strong>${escapeHtml(stage.nama)}</strong></p>` : ''}
        <div class="row-wrap" style="font-size:13px;">
          <span class="chip chip-primary">Terjawab</span>
          <span class="chip chip-flame">Ragu-ragu</span>
          <span class="chip">Belum dijawab</span>
        </div>
        <div class="nav-grid">
          ${stageItems.map((item, localIdx) => {
            const globalIdx = startIndex + localIdx;
            const answered = isQuestionAnswered(item, state.answers[item.questionId]);
            const flagged = state.flagged[item.questionId];
            const classes = [
              'nav-grid-btn',
              answered ? 'answered' : '',
              flagged ? 'flagged' : '',
              globalIdx === state.currentIndex ? 'current' : ''
            ].filter(Boolean).join(' ');
            return `<button type="button" class="${classes}" data-jump-idx="${globalIdx}">${localIdx + 1}</button>`;
          }).join('')}
        </div>
      </div>
    `;

    openModal({
      title: 'Daftar Soal',
      bodyHtml: gridHtml,
      onMount: (body, close) => {
        body.querySelectorAll('[data-jump-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            commitElapsedTime();
            state.currentIndex = Number(btn.dataset.jumpIdx);
            await persistState();
            close();
            renderQuestion();
          });
        });
      }
    });
  };

  const openConfirmFinishModal = () => {
    const { stage, startIndex, endIndex, hasNextStage } = getStageBounds();
    const stageItems = state.items.slice(startIndex, endIndex + 1);
    const answeredCount = stageItems.filter((item) => isQuestionAnswered(item, state.answers[item.questionId])).length;
    const unansweredCount = stageItems.length - answeredCount;
    const flaggedCount = stageItems.filter((item) => state.flagged[item.questionId]).length;

    const modalTitle = hasNextStage
      ? `Selesaikan ${stage.nama}?`
      : (isTryout ? 'Selesaikan Tryout?' : 'Selesaikan Sesi?');

    const extraNote = hasNextStage
      ? '<p class="form-hint" style="margin:0;">Setelah lanjut ke subtest berikutnya, kamu tidak bisa kembali ke subtest ini. Pembahasan muncul setelah seluruh Tryout selesai.</p>'
      : '';

    openModal({
      title: modalTitle,
      bodyHtml: `
        <div class="stack-sm">
          <p style="margin:0;">Cek ringkasan pengerjaan sebelum melanjutkan:</p>
          <div class="card-muted stack-sm">
            <div class="row-between"><span>Sudah dijawab</span><strong class="tabular-nums">${answeredCount} / ${stageItems.length}</strong></div>
            <div class="row-between"><span>Belum dijawab</span><strong class="tabular-nums">${unansweredCount}</strong></div>
            <div class="row-between"><span>Ditandai ragu-ragu</span><strong class="tabular-nums">${flaggedCount}</strong></div>
          </div>
          ${extraNote}
        </div>
      `,
      actions: [
        {
          label: 'Lanjut Mengerjakan',
          variant: 'btn-secondary',
          onClick: (close) => close()
        },
        {
          label: hasNextStage ? 'Lanjut Subtest Berikutnya' : 'Ya, Selesai',
          variant: 'btn-primary',
          onClick: (close) => {
            close();
            if (hasNextStage) {
              advanceToNextTryoutStage(false);
            } else {
              finishSession(false);
            }
          }
        }
      ]
    });
  };

  const renderQuestion = () => {
    const { stage, startIndex, endIndex, stageNumber, totalStages, hasNextStage } = getStageBounds();
    const item = state.items[state.currentIndex];
    const stageTotal = (endIndex - startIndex) + 1;
    const localNum = (state.currentIndex - startIndex) + 1;
    const progressPct = Math.round((localNum / stageTotal) * 100);
    const currentAnswer = state.answers[item.questionId];
    const isFlagged = Boolean(state.flagged[item.questionId]);

    const timerText = isInstant
      ? 'Mode Belajar'
      : (state.totalDurationSeconds > 0 ? formatDuration(state.remainingSeconds) : 'Tanpa Timer');

    const isRevealed = isInstant && Boolean(state.revealed[item.questionId]);
    const isCurCorrect = isRevealed ? checkAnswerCorrect(item, currentAnswer) : false;

    const headerTitle = isTryout
      ? `Tryout (${stageNumber}/${totalStages}): ${stage.nama}`
      : state.title;

    let answerInputHtml = '';
    if (item.tipe === 'pilihan_ganda') {
      answerInputHtml = `
        <div class="option-list" role="radiogroup" aria-label="Pilihan jawaban">
          ${item.shuffledOptions.map((opt, idx) => {
            const isSelected = currentAnswer === opt;
            const isRightOpt = isRevealed && opt === item.jawaban_benar;
            const isWrongPick = isRevealed && isSelected && !isRightOpt;
            const cls = [
              'option-btn',
              isSelected && !isRevealed ? 'selected' : '',
              isRightOpt ? 'is-correct' : '',
              isWrongPick ? 'is-wrong' : ''
            ].filter(Boolean).join(' ');
            return `
              <button
                type="button"
                class="${cls}"
                role="radio"
                aria-checked="${isSelected}"
                data-opt-idx="${idx}"
                ${isRevealed ? 'disabled' : ''}
              >
                <span class="option-indicator" aria-hidden="true"></span>
                <span>${renderMathTextHtml(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>
      `;
    } else if (item.tipe === 'benar_salah') {
      const statements = Array.isArray(item.pernyataan) ? item.pernyataan : [];
      const userArr = Array.isArray(currentAnswer) ? currentAnswer : [];
      const keyArr = Array.isArray(item.jawaban_benar) ? item.jawaban_benar : [];
      answerInputHtml = `
        <p class="form-hint" style="margin:0 0 10px;">Tentukan Benar atau Salah untuk setiap pernyataan.</p>
        <div class="bs-table-wrap">
          <table class="bs-table" aria-label="Tabel pernyataan Benar atau Salah">
            <thead>
              <tr>
                <th scope="col">Pernyataan</th>
                <th scope="col" class="bs-col-choice">Benar</th>
                <th scope="col" class="bs-col-choice">Salah</th>
              </tr>
            </thead>
            <tbody>
              ${statements.map((stmt, rowIdx) => {
                const picked = userArr[rowIdx] || '';
                const expected = keyArr[rowIdx] || '';
                const rowRight = isRevealed && picked === expected;
                const rowWrong = isRevealed && picked && picked !== expected;
                const rowCls = rowRight ? 'bs-row-ok' : (rowWrong ? 'bs-row-bad' : '');
                return `
                  <tr class="${rowCls}">
                    <td class="bs-stmt-cell">${renderMathTextHtml(stmt)}</td>
                    <td class="bs-radio-cell">
                      <label class="bs-radio-hit ${picked === 'Benar' ? 'selected' : ''} ${isRevealed && expected === 'Benar' ? 'key-match' : ''}" aria-label="Pernyataan ${rowIdx + 1} Benar">
                        <input
                          type="radio"
                          name="bs_row_${escapeHtml(item.questionId)}_${rowIdx}"
                          value="Benar"
                          data-bs-row="${rowIdx}"
                          ${picked === 'Benar' ? 'checked' : ''}
                          ${isRevealed ? 'disabled' : ''}
                        >
                        <span class="bs-radio-dot" aria-hidden="true"></span>
                      </label>
                    </td>
                    <td class="bs-radio-cell">
                      <label class="bs-radio-hit ${picked === 'Salah' ? 'selected' : ''} ${isRevealed && expected === 'Salah' ? 'key-match' : ''}" aria-label="Pernyataan ${rowIdx + 1} Salah">
                        <input
                          type="radio"
                          name="bs_row_${escapeHtml(item.questionId)}_${rowIdx}"
                          value="Salah"
                          data-bs-row="${rowIdx}"
                          ${picked === 'Salah' ? 'checked' : ''}
                          ${isRevealed ? 'disabled' : ''}
                        >
                        <span class="bs-radio-dot" aria-hidden="true"></span>
                      </label>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (item.tipe === 'pilihan_majemuk_kompleks') {
      const selectedArr = Array.isArray(currentAnswer) ? currentAnswer : [];
      const expectedNormSet = new Set(
        (Array.isArray(item.jawaban_benar) ? item.jawaban_benar : [item.jawaban_benar]).map(normalizeTextAnswer)
      );
      answerInputHtml = `
        <p class="form-hint" style="margin:0 0 10px;">Pilih semua pernyataan yang benar (bisa lebih dari satu).</p>
        <div class="option-list" role="group" aria-label="Pilihan majemuk kompleks">
          ${item.shuffledOptions.map((opt, idx) => {
            const isSelected = selectedArr.includes(opt);
            const isRightOpt = isRevealed && expectedNormSet.has(normalizeTextAnswer(opt));
            const isWrongPick = isRevealed && isSelected && !expectedNormSet.has(normalizeTextAnswer(opt));
            const cls = [
              'option-btn',
              'multi',
              isSelected && (!isRevealed || isRightOpt) ? 'selected' : '',
              isRightOpt ? 'is-correct' : '',
              isWrongPick ? 'is-wrong' : ''
            ].filter(Boolean).join(' ');
            return `
              <button
                type="button"
                class="${cls}"
                role="checkbox"
                aria-checked="${isSelected}"
                data-opt-idx="${idx}"
                ${isRevealed ? 'disabled' : ''}
              >
                <span class="option-indicator" aria-hidden="true"></span>
                <span>${renderMathTextHtml(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>
      `;
    } else if (Array.isArray(item.isian_kolom) && item.isian_kolom.length > 0) {
      const valArr = Array.isArray(currentAnswer)
        ? currentAnswer
        : Array(item.isian_kolom.length).fill('');
      answerInputHtml = `
        <div class="form-group">
          <span class="form-label">Jawaban Singkat (${item.isian_kolom.length} Bagian)</span>
          <div class="isian-multi-grid">
            ${item.isian_kolom.map((col, colIdx) => `
              <label class="isian-col-field">
                <span class="isian-col-label">${renderMathTextHtml(col.label || `Bagian ${colIdx + 1}`)}</span>
                <input
                  type="text"
                  class="input isian-multi-input"
                  data-isian-col="${colIdx}"
                  autocomplete="off"
                  placeholder="${escapeHtml(col.placeholder || 'Ketik jawaban...')}"
                  value="${escapeHtml(valArr[colIdx] || '')}"
                  ${isRevealed ? 'disabled' : ''}
                >
              </label>
            `).join('')}
          </div>
          <span class="form-hint">Isi seluruh kolom sesuai format angka, desimal, atau pecahan (misal -1/2 atau 10,5).</span>
        </div>
      `;
    } else {
      answerInputHtml = `
        <div class="form-group">
          <label class="form-label" for="isian-singkat-input">Jawaban Singkat</label>
          <input
            type="text"
            id="isian-singkat-input"
            class="input"
            autocomplete="off"
            placeholder="Ketik jawabanmu di sini..."
            value="${escapeHtml(typeof currentAnswer === 'string' ? currentAnswer : '')}"
            ${isRevealed ? 'disabled' : ''}
          >
          <span class="form-hint">Ketik angka atau kata sesuai perintah soal.</span>
        </div>
      `;
    }

    const bsTotalRows = Array.isArray(item.pernyataan) ? item.pernyataan.length : 0;
    const bsPickedRows = Array.isArray(currentAnswer)
      ? currentAnswer.filter((v) => v === 'Benar' || v === 'Salah').length
      : 0;
    const isianCols = Array.isArray(item.isian_kolom) ? item.isian_kolom : [];
    const isianFilledCols = isianCols.length > 0 && Array.isArray(currentAnswer)
      ? currentAnswer.filter((v) => typeof v === 'string' && v.trim().length > 0).length
      : 0;
    const curAnswered = isQuestionAnswered(item, currentAnswer);
    const checkBtnLabel = !curAnswered
      ? (item.tipe === 'benar_salah'
          ? `Pilih semua pernyataan (${bsPickedRows}/${bsTotalRows})`
          : (item.tipe === 'pilihan_majemuk_kompleks'
              ? 'Pilih minimal 1 jawaban'
              : (isianCols.length > 0
                  ? `Isi semua kolom (${isianFilledCols}/${isianCols.length})`
                  : 'Isi jawaban terlebih dahulu')))
      : 'Cek Jawaban & Pembahasan';
    const instantCheckBtn = (isInstant && !isRevealed && item.tipe !== 'pilihan_ganda')
      ? `<button type="button" class="btn btn-primary btn-full" id="check-instant-btn" style="margin-top:12px;" ${!curAnswered ? 'disabled' : ''}>${checkBtnLabel}</button>`
      : '';

    const instantFeedbackHtml = isRevealed ? `
      <div class="instant-feedback-box ${isCurCorrect ? 'ok' : 'bad'}">
        <div class="row-between" style="margin-bottom:6px;">
          <strong style="display:inline-flex;align-items:center;gap:6px;">${getIconSvg(isCurCorrect ? 'checkCircle' : 'alertCircle', 16)} ${isCurCorrect ? 'Benar!' : 'Kurang tepat'}</strong>
          <span class="meta-line" style="font-weight:700;color:${isCurCorrect ? 'var(--correct)' : 'var(--wrong)'};">${isCurCorrect ? 'Tepat' : 'Cek pembahasan'}</span>
        </div>
        <div style="margin-bottom:6px;"><strong>Kunci jawaban:</strong> ${renderMathTextHtml(formatAnswerForDisplay(item.jawaban_benar, item.isian_kolom))}</div>
        <div style="white-space:pre-line;"><strong>Pembahasan:</strong>\n${renderMathTextHtml(item.pembahasan || 'Belum ada pembahasan.')}</div>
      </div>
    ` : '';

    const finishBtnLabel = hasNextStage ? 'Selesai Subtest' : 'Selesai';
    const isLastQuestion = state.currentIndex === endIndex;
    const nextBtnLabel = isLastQuestion
      ? (hasNextStage ? 'Lanjut Subtest' : 'Cek & Selesai')
      : 'Selanjutnya';

    const stageItems = state.items.slice(startIndex, endIndex + 1);
    const stageAnswered = stageItems.filter((it) => isQuestionAnswered(it, state.answers[it.questionId])).length;
    const timerToneClass = state.totalDurationSeconds > 0
      ? (state.remainingSeconds <= 15 ? 'is-urgent' : (state.remainingSeconds <= 60 ? 'is-warning' : ''))
      : '';

    container.innerHTML = `
      <div class="quiz-topbar">
        <div class="row-between" style="flex-wrap:nowrap;">
          <div style="min-width:0;">
            <div style="font-size:12px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(headerTitle)}</div>
            <div class="tabular-nums" style="font-weight:700;font-size:16px;">Soal ${localNum} / ${stageTotal}</div>
          </div>
          <div class="row-wrap" style="flex-wrap:nowrap;flex-shrink:0;">
            <span class="timer-readout ${timerToneClass} tabular-nums" id="quiz-timer-chip">${getIconSvg('clock', 14)}<span>${escapeHtml(timerText)}</span></span>
            <button type="button" class="btn btn-secondary tabular-nums" id="open-nav-btn" style="min-height:38px;padding:6px 12px;font-size:13px;" aria-label="Buka daftar soal (${stageAnswered} dari ${stageTotal} terjawab)">
              ${getIconSvg('grid', 15)}
              <span>${stageAnswered}/${stageTotal}</span>
            </button>
          </div>
        </div>
        <div class="quiz-progress-track" aria-hidden="true">
          <div class="quiz-progress-fill" style="width:${progressPct}%;"></div>
        </div>
      </div>

      <article class="card stack-md question-card-enter">
        <div class="meta-line">
          <span style="color:var(--primary);font-weight:700;">${escapeHtml(item.topik)}</span>
          <span class="meta-dot" aria-hidden="true">·</span>
          <span>${escapeHtml(item.tingkat)}</span>
          ${item.contoh ? `<span class="meta-dot" aria-hidden="true">·</span><span style="color:var(--flame);font-weight:600;">Soal contoh</span>` : ''}
        </div>

        ${item.teks_stimulus ? `<div class="stimulus-box">${renderQuestionTextHtml(item.teks_stimulus)}</div>` : ''}

        ${renderQuestionImagesHtml(item)}

        <div class="question-text">${renderQuestionTextHtml(item.soal)}</div>

        ${answerInputHtml}
        ${instantCheckBtn}
        ${instantFeedbackHtml}
      </article>

      <footer class="quiz-footer">
        <div class="quiz-nav-row">
          <button type="button" class="btn btn-secondary" id="prev-btn" style="min-height:50px;" ${state.currentIndex <= startIndex ? 'disabled' : ''}>
            ${getIconSvg('chevronLeft', 18)}
            <span>Sebelumnya</span>
          </button>
          <button type="button" class="btn btn-primary" id="next-btn" style="min-height:50px;">
            <span>${nextBtnLabel}</span>
            ${isLastQuestion ? '' : getIconSvg('chevronRight', 18)}
          </button>
        </div>

        <div class="quiz-footer-meta">
          <button type="button" class="btn ${isFlagged ? 'btn-flame' : 'btn-ghost'}" id="flag-btn" style="min-height:42px;padding:6px 14px;font-size:13.5px;" aria-pressed="${isFlagged}">
            ${getIconSvg('flag', 15)}
            <span>${isFlagged ? 'Ragu-ragu' : 'Tandai'}</span>
          </button>
          <button type="button" class="btn btn-ghost" id="finish-quiz-btn" style="min-height:42px;padding:6px 14px;font-size:13.5px;">${finishBtnLabel}</button>
        </div>

        <div class="kbd-hints" aria-hidden="true">
          <span><kbd class="kbd-key">1-5</kbd>Pilih opsi</span>
          <span><kbd class="kbd-key">←</kbd><kbd class="kbd-key">→</kbd>Navigasi</span>
          <span><kbd class="kbd-key">F</kbd>Tandai ragu</span>
        </div>
      </footer>
    `;

    if (item.tipe === 'pilihan_ganda') {
      container.querySelectorAll('[data-opt-idx]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (isInstant && state.revealed[item.questionId]) return;
          const chosen = item.shuffledOptions[Number(btn.dataset.optIdx)];
          const prev = state.answers[item.questionId];
          if (prev && prev !== chosen) {
            state.answerChangedCount[item.questionId] = (state.answerChangedCount[item.questionId] || 0) + 1;
          }
          state.answers[item.questionId] = chosen;
          vibrateTap();
          if (isInstant) {
            state.revealed[item.questionId] = true;
            if (checkAnswerCorrect(item, chosen)) playCorrect();
            else playWrong();
          } else {
            playTap();
          }
          await persistState();
          renderQuestion();
        });
      });
    } else if (item.tipe === 'benar_salah') {
      container.querySelectorAll('[data-bs-row]').forEach((radio) => {
        radio.addEventListener('change', async () => {
          if (isInstant && state.revealed[item.questionId]) return;
          const rowIdx = Number(radio.dataset.bsRow);
          const nextVal = radio.value;
          const totalRows = Array.isArray(item.pernyataan) ? item.pernyataan.length : 0;
          const curArr = Array.isArray(state.answers[item.questionId])
            ? [...state.answers[item.questionId]]
            : Array(totalRows).fill('');
          if (curArr[rowIdx] && curArr[rowIdx] !== nextVal) {
            state.answerChangedCount[item.questionId] = (state.answerChangedCount[item.questionId] || 0) + 1;
          }
          curArr[rowIdx] = nextVal;
          state.answers[item.questionId] = curArr;
          vibrateTap();
          playTap();
          await persistState();
          renderQuestion();
        });
      });
    } else if (item.tipe === 'pilihan_majemuk_kompleks') {
      container.querySelectorAll('[data-opt-idx]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (isInstant && state.revealed[item.questionId]) return;
          const chosen = item.shuffledOptions[Number(btn.dataset.optIdx)];
          const prevArr = Array.isArray(state.answers[item.questionId]) ? [...state.answers[item.questionId]] : [];
          const idx = prevArr.indexOf(chosen);
          if (idx >= 0) {
            state.answerChangedCount[item.questionId] = (state.answerChangedCount[item.questionId] || 0) + 1;
            prevArr.splice(idx, 1);
          } else {
            prevArr.push(chosen);
          }
          state.answers[item.questionId] = prevArr;
          vibrateTap();
          await persistState();
          renderQuestion();
        });
      });
    } else if (Array.isArray(item.isian_kolom) && item.isian_kolom.length > 0) {
      const inputs = container.querySelectorAll('.isian-multi-input');
      const totalCols = item.isian_kolom.length;
      if (!Array.isArray(state.answers[item.questionId]) || state.answers[item.questionId].length !== totalCols) {
        state.answers[item.questionId] = Array(totalCols).fill('');
      }
      inputs.forEach((input) => {
        const colIdx = Number(input.dataset.isianCol);
        let hadNonEmpty = Boolean(String(state.answers[item.questionId][colIdx] || '').trim());
        input.addEventListener('input', (e) => {
          if (isInstant && state.revealed[item.questionId]) {
            e.target.value = state.answers[item.questionId][colIdx] || '';
            return;
          }
          const nextArr = [...state.answers[item.questionId]];
          nextArr[colIdx] = e.target.value;
          state.answers[item.questionId] = nextArr;
          const checkBtn = container.querySelector('#check-instant-btn');
          if (checkBtn) {
            const filledCount = nextArr.filter((v) => typeof v === 'string' && v.trim().length > 0).length;
            const answeredNow = isQuestionAnswered(item, nextArr);
            checkBtn.disabled = !answeredNow;
            checkBtn.textContent = answeredNow
              ? 'Cek Jawaban & Pembahasan'
              : `Isi semua kolom (${filledCount}/${totalCols})`;
          }
          persistState();
        });
        input.addEventListener('blur', async () => {
          if (isInstant && state.revealed[item.questionId]) return;
          const nowHasVal = Boolean(String(state.answers[item.questionId][colIdx] || '').trim());
          if (hadNonEmpty && nowHasVal) {
            state.answerChangedCount[item.questionId] = (state.answerChangedCount[item.questionId] || 0) + 1;
          }
          hadNonEmpty = nowHasVal;
          await persistState();
        });
      });
    } else {
      const input = container.querySelector('#isian-singkat-input');
      let hadNonEmpty = Boolean((typeof state.answers[item.questionId] === 'string' ? state.answers[item.questionId] : '').trim());
      input.addEventListener('input', (e) => {
        if (isInstant && state.revealed[item.questionId]) {
          e.target.value = state.answers[item.questionId] || '';
          return;
        }
        state.answers[item.questionId] = e.target.value;
        const checkBtn = container.querySelector('#check-instant-btn');
        if (checkBtn) {
          const answeredNow = isQuestionAnswered(item, e.target.value);
          checkBtn.disabled = !answeredNow;
          checkBtn.textContent = answeredNow ? 'Cek Jawaban & Pembahasan' : 'Isi jawaban terlebih dahulu';
        }
        persistState();
      });
      input.addEventListener('blur', async () => {
        if (isInstant && state.revealed[item.questionId]) return;
        const nowHasVal = Boolean((state.answers[item.questionId] || '').trim());
        if (hadNonEmpty && nowHasVal) {
          state.answerChangedCount[item.questionId] = (state.answerChangedCount[item.questionId] || 0) + 1;
        }
        hadNonEmpty = nowHasVal;
        await persistState();
      });
    }

    container.querySelector('#check-instant-btn')?.addEventListener('click', async () => {
      if (!isQuestionAnswered(item, state.answers[item.questionId])) return;
      state.revealed[item.questionId] = true;
      if (checkAnswerCorrect(item, state.answers[item.questionId])) playCorrect();
      else playWrong();
      vibrateTap();
      await persistState();
      renderQuestion();
    });

    container.querySelector('#flag-btn').addEventListener('click', async () => {
      state.flagged[item.questionId] = !state.flagged[item.questionId];
      vibrateTap();
      await persistState();
      renderQuestion();
    });

    container.querySelector('#open-nav-btn').addEventListener('click', openNavigatorModal);
    container.querySelector('#finish-quiz-btn').addEventListener('click', openConfirmFinishModal);

    container.querySelector('#prev-btn').addEventListener('click', async () => {
      if (state.currentIndex > startIndex) {
        commitElapsedTime();
        state.currentIndex -= 1;
        await persistState();
        renderQuestion();
      }
    });

    container.querySelector('#next-btn').addEventListener('click', async () => {
      if (state.currentIndex < endIndex) {
        commitElapsedTime();
        state.currentIndex += 1;
        await persistState();
        renderQuestion();
      } else {
        openConfirmFinishModal();
      }
    });
  };

  renderQuestion();

  timerIntervalId = setInterval(() => {
    if (isFinishing || isAdvancingStage) return;
    tickCount += 1;
    commitElapsedTime();
    if (state.totalDurationSeconds > 0) {
      state.remainingSeconds = Math.max(0, state.remainingSeconds - 1);
      const chip = container.querySelector('#quiz-timer-chip');
      if (chip) {
        const span = chip.querySelector('span');
        if (span) span.textContent = formatDuration(state.remainingSeconds);
        chip.classList.toggle('is-warning', state.remainingSeconds > 15 && state.remainingSeconds <= 60);
        chip.classList.toggle('is-urgent', state.remainingSeconds <= 15);
      }
      if (state.remainingSeconds <= 0) {
        const { hasNextStage } = getStageBounds();
        if (hasNextStage) {
          advanceToNextTryoutStage(true);
        } else {
          finishSession(true);
        }
        return;
      }
    }
    if (tickCount % 5 === 0) {
      persistState();
    }
  }, 1000);
}
