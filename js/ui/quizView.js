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
import { checkAnswerCorrect, formatAnswerForDisplay } from '../domain/quizEngine.js';
import { reconcileMotivationState } from '../domain/motivation.js';
import { vibrateTap, vibrateSuccess } from '../services/haptics.js';
import { playTap, playCorrect, playWrong } from '../services/sound.js';
import {
  escapeHtml,
  formatDuration,
  openModal,
  renderEmptyState,
  renderErrorState,
  renderLoadingSkeleton,
  showToast
} from './components.js';

function isQuestionAnswered(item, answer) {
  if (item.tipe === 'benar_salah') {
    const needed = Array.isArray(item.pernyataan) ? item.pernyataan.length : 0;
    return needed > 0 && Array.isArray(answer) && answer.length === needed && answer.every((v) => v === 'Benar' || v === 'Salah');
  }
  if (item.tipe === 'pilihan_majemuk_kompleks') {
    return Array.isArray(answer) && answer.length > 0;
  }
  return typeof answer === 'string' && answer.trim().length > 0;
}

export async function renderQuizView(container, navigate) {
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
  let activeLastTick = Date.now();
  let timerIntervalId = null;
  let isFinishing = false;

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

  const cleanup = () => {
    if (timerIntervalId) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('hashchange', cleanup);
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      commitElapsedTime();
      persistState();
    } else {
      activeLastTick = Date.now();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('hashchange', cleanup, { once: true });

  const advanceToNextTryoutStage = async (autoTimeout = false) => {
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
  };

  const finishSession = async (autoTimeout = false) => {
    if (isFinishing) return;
    isFinishing = true;
    commitElapsedTime();
    cleanup();

    const now = Date.now();
    const attempts = state.items.map((item) => {
      const userAnswer = state.answers[item.questionId];
      const isCorrect = checkAnswerCorrect(item, userAnswer);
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
        pernyataan: Array.isArray(item.pernyataan) ? item.pernyataan : [],
        userAnswer,
        correctAnswer: item.jawaban_benar,
        pembahasan: item.pembahasan,
        isCorrect,
        isFlagged: Boolean(state.flagged[item.questionId]),
        timeSpentMs: Math.round(state.timeSpentMs[item.questionId] || 0),
        answerChangedCount: state.answerChangedCount[item.questionId] || 0,
        contoh: Boolean(item.contoh),
        timestamp: now
      };
    });

    const correctCount = attempts.filter((a) => a.isCorrect).length;
    const totalQuestions = attempts.length;
    const totalTimeSec = Math.max(
      1,
      Math.round(attempts.reduce((sum, a) => sum + a.timeSpentMs, 0) / 1000)
    );

    let xpEarned = totalQuestions * 10 + correctCount * 15;
    // Bonus XP untuk setiap soal yang sebelumnya pernah salah dan kini dijawab benar
    let fixedInSession = 0;
    try {
      const priorAttempts = await getAllAttempts();
      const wrongPriorIds = new Set(priorAttempts.filter((a) => !a.isCorrect).map((a) => a.questionId));
      const fixedPriorIds = new Set();
      const sortedPrior = [...priorAttempts].sort((a, b) => a.timestamp - b.timestamp);
      const sawWrong = new Set();
      for (const p of sortedPrior) {
        if (!p.isCorrect) sawWrong.add(p.questionId);
        else if (sawWrong.has(p.questionId)) fixedPriorIds.add(p.questionId);
      }
      for (const att of attempts) {
        if (att.isCorrect && wrongPriorIds.has(att.questionId) && !fixedPriorIds.has(att.questionId)) {
          fixedInSession += 1;
        }
      }
    } catch {
      // Abaikan jika gagal membaca riwayat
    }
    xpEarned += fixedInSession * 10;
    if (state.mode === 'review') {
      xpEarned += correctCount * 5;
    } else if (isTryout) {
      xpEarned += 50;
    }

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
      correctCount,
      accuracyPercent: totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0,
      durationSeconds: totalTimeSec,
      xpEarned,
      autoTimeout,
      subtestBreakdown,
      aiDebrief: null
    };

    try {
      await saveCompletedSession(sessionRecord, attempts);

      const todayStr = getLocalDateString();
      const prevDaily = (await getDailyActivity(todayStr)) || {
        date: todayStr,
        questionsAnswered: 0,
        correctCount: 0,
        materiFinished: 0,
        studySeconds: 0,
        goalMet: false,
        xpEarned: 0
      };
      await saveDailyActivity({
        ...prevDaily,
        questionsAnswered: prevDaily.questionsAnswered + totalQuestions,
        correctCount: prevDaily.correctCount + correctCount,
        studySeconds: prevDaily.studySeconds + totalTimeSec,
        xpEarned: prevDaily.xpEarned + xpEarned
      });

      const motRes = await reconcileMotivationState({ extraXp: xpEarned });
      if (motRes?.profile && !isTryout && state.subtestId !== 'campuran' && state.subtestId !== 'review') {
        const { saveProfile } = await import('../db/database.js');
        await saveProfile({ ...motRes.profile, lastSubtestId: state.subtestId });
      }

      await clearActiveQuiz();
      vibrateSuccess();
      if (autoTimeout) {
        showToast('Waktu habis! Sesi otomatis diselesaikan.');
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
              >
                <span class="option-indicator" aria-hidden="true"></span>
                <span>${escapeHtml(opt)}</span>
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
                    <td class="bs-stmt-cell">${escapeHtml(stmt)}</td>
                    <td class="bs-radio-cell">
                      <label class="bs-radio-hit ${picked === 'Benar' ? 'selected' : ''} ${isRevealed && expected === 'Benar' ? 'key-match' : ''}" aria-label="Pernyataan ${rowIdx + 1} Benar">
                        <input
                          type="radio"
                          name="bs_row_${escapeHtml(item.questionId)}_${rowIdx}"
                          value="Benar"
                          data-bs-row="${rowIdx}"
                          ${picked === 'Benar' ? 'checked' : ''}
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
      answerInputHtml = `
        <p class="form-hint" style="margin:0 0 10px;">Pilih semua pernyataan yang benar (bisa lebih dari satu).</p>
        <div class="option-list" role="group" aria-label="Pilihan majemuk kompleks">
          ${item.shuffledOptions.map((opt, idx) => {
            const isSelected = selectedArr.includes(opt);
            return `
              <button
                type="button"
                class="option-btn multi ${isSelected ? 'selected' : ''}"
                role="checkbox"
                aria-checked="${isSelected}"
                data-opt-idx="${idx}"
              >
                <span class="option-indicator" aria-hidden="true"></span>
                <span>${escapeHtml(opt)}</span>
              </button>
            `;
          }).join('')}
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
            value="${escapeHtml(currentAnswer || '')}"
          >
          <span class="form-hint">Ketik angka atau kata sesuai perintah soal.</span>
        </div>
      `;
    }

    const bsAllPicked = item.tipe !== 'benar_salah' || isQuestionAnswered(item, currentAnswer);
    const instantCheckBtn = (isInstant && !isRevealed && item.tipe !== 'pilihan_ganda')
      ? `<button type="button" class="btn btn-primary btn-full" id="check-instant-btn" style="margin-top:12px;" ${!bsAllPicked && item.tipe === 'benar_salah' ? 'disabled' : ''}>Cek Jawaban & Pembahasan</button>`
      : '';

    const instantFeedbackHtml = isRevealed ? `
      <div class="instant-feedback-box ${isCurCorrect ? 'ok' : 'bad'}">
        <div class="row-between" style="margin-bottom:6px;">
          <strong>${isCurCorrect ? 'Benar!' : 'Kurang tepat'}</strong>
          <span class="chip ${isCurCorrect ? 'chip-correct' : 'chip-wrong'}">${isCurCorrect ? 'Tepat' : 'Cek Pembahasan'}</span>
        </div>
        <div style="margin-bottom:6px;"><strong>Kunci jawaban:</strong> ${escapeHtml(formatAnswerForDisplay(item.jawaban_benar))}</div>
        <div style="white-space:pre-line;"><strong>Pembahasan:</strong>\n${escapeHtml(item.pembahasan || 'Belum ada pembahasan.')}</div>
      </div>
    ` : '';

    const finishBtnLabel = hasNextStage ? 'Selesai Subtest' : 'Selesai';
    const nextBtnLabel = state.currentIndex === endIndex
      ? (hasNextStage ? 'Lanjut Subtest' : 'Cek & Selesai')
      : 'Selanjutnya';

    container.innerHTML = `
      <div class="quiz-topbar">
        <div class="row-between">
          <div>
            <div style="font-size:13px;color:var(--text-muted);">${escapeHtml(headerTitle)}</div>
            <div class="tabular-nums" style="font-weight:700;font-size:16px;">Soal ${localNum} dari ${stageTotal}</div>
          </div>
          <div class="row-wrap">
            <span class="chip tabular-nums" id="quiz-timer-chip">${escapeHtml(timerText)}</span>
            <button type="button" class="btn btn-secondary" id="open-nav-btn" style="padding:8px 12px;">Daftar Soal</button>
          </div>
        </div>
        <div class="quiz-progress-track" aria-hidden="true">
          <div class="quiz-progress-fill" style="width:${progressPct}%;"></div>
        </div>
      </div>

      <article class="card stack-md">
        <div class="row-wrap">
          <span class="chip chip-primary">${escapeHtml(item.topik)}</span>
          <span class="chip">${escapeHtml(item.tingkat)}</span>
          ${item.contoh ? `<span class="chip chip-flame">Soal contoh - verifikasi sendiri</span>` : ''}
        </div>

        ${item.teks_stimulus ? `<div class="stimulus-box">${escapeHtml(item.teks_stimulus)}</div>` : ''}

        ${item.gambar ? `<div class="question-image-wrap"><img src="${escapeHtml(item.gambar)}" alt="Ilustrasi soal" class="question-image" loading="lazy"></div>` : ''}

        <p class="question-text">${escapeHtml(item.soal)}</p>

        ${answerInputHtml}
        ${instantCheckBtn}
        ${instantFeedbackHtml}
      </article>

      <footer class="quiz-footer">
        <div class="row-between">
          <button type="button" class="btn ${isFlagged ? 'btn-flame' : 'btn-ghost'}" id="flag-btn" aria-pressed="${isFlagged}">
            ${isFlagged ? 'Ditandai Ragu-ragu' : 'Tandai Ragu-ragu'}
          </button>
          <button type="button" class="btn btn-primary" id="finish-quiz-btn">${finishBtnLabel}</button>
        </div>

        <div class="quiz-nav-row">
          <button type="button" class="btn btn-secondary" id="prev-btn" ${state.currentIndex <= startIndex ? 'disabled' : ''}>Sebelumnya</button>
          <button type="button" class="btn btn-primary" id="next-btn">${nextBtnLabel}</button>
        </div>
      </footer>
    `;

    if (item.tipe === 'pilihan_ganda') {
      container.querySelectorAll('[data-opt-idx]').forEach((btn) => {
        btn.addEventListener('click', async () => {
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
          const chosen = item.shuffledOptions[Number(btn.dataset.optIdx)];
          const prevArr = Array.isArray(state.answers[item.questionId]) ? [...state.answers[item.questionId]] : [];
          if (prevArr.length > 0) {
            state.answerChangedCount[item.questionId] = (state.answerChangedCount[item.questionId] || 0) + 1;
          }
          const idx = prevArr.indexOf(chosen);
          if (idx >= 0) {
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
    } else {
      const input = container.querySelector('#isian-singkat-input');
      let hadNonEmpty = Boolean((state.answers[item.questionId] || '').trim());
      input.addEventListener('input', async (e) => {
        state.answers[item.questionId] = e.target.value;
        await persistState();
      });
      input.addEventListener('blur', async () => {
        const nowHasVal = Boolean((state.answers[item.questionId] || '').trim());
        if (hadNonEmpty && nowHasVal) {
          state.answerChangedCount[item.questionId] = (state.answerChangedCount[item.questionId] || 0) + 1;
        }
        hadNonEmpty = nowHasVal;
        await persistState();
      });
    }

    container.querySelector('#check-instant-btn')?.addEventListener('click', async () => {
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
    commitElapsedTime();
    if (state.totalDurationSeconds > 0) {
      state.remainingSeconds = Math.max(0, state.remainingSeconds - 1);
      const chip = container.querySelector('#quiz-timer-chip');
      if (chip) chip.textContent = formatDuration(state.remainingSeconds);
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
    persistState();
  }, 1000);
}
