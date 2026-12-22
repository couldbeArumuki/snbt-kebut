import {
  getSubtests,
  getAllQuestions,
  getAllMateri,
  getAllAttempts,
  getAllSessions,
  getWrongOrFlaggedQuestionIds,
  getActiveQuiz,
  saveActiveQuiz,
  clearActiveQuiz
} from '../db/database.js';
import {
  buildQuizSessionPayload,
  buildTryoutSessionPayload,
  formatAnswerForDisplay,
  formatMinutesLabel,
  isAttemptAnswered,
  isQuestionEligibleForBelajar,
  isQuestionEligibleForTryout,
  isQuestionTryoutOnly,
  shuffleArray
} from '../domain/quizEngine.js';
import { requestAiExplainQuestion } from '../services/geminiCoach.js';
import { loadSettings } from '../state/settings.js';
import {
  escapeHtml,
  renderQuestionTextHtml,
  renderQuestionImagesHtml,
  formatDuration,
  openModal,
  renderEmptyState,
  renderErrorState,
  renderLoadingSkeleton,
  showToast
} from './components.js';
import { getIconSvg, getSubtestMeta } from './icons.js';

export async function renderBelajarView(container, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const [subtests, allQuestions, allMateri, allAttempts, allSessions, reviewIds, activeQuiz] = await Promise.all([
      getSubtests(),
      getAllQuestions(),
      getAllMateri(),
      getAllAttempts(),
      getAllSessions(),
      getWrongOrFlaggedQuestionIds(),
      getActiveQuiz()
    ]);

    if (subtests.length === 0) {
      container.innerHTML = renderEmptyState({
        title: 'Konfigurasi subtest belum dimuat',
        description: 'Pastikan assets/subtests.json tersedia lalu muat ulang.',
        actionLabel: 'Muat Ulang',
        actionId: 'reload-belajar-btn'
      });
      container.querySelector('#reload-belajar-btn')?.addEventListener('click', () => renderBelajarView(container, navigate));
      return;
    }

    const belajarQuestions = allQuestions.filter(isQuestionEligibleForBelajar);
    const tryoutSubtests = subtests.filter((s) => s.masuk_tryout !== false);
    const tryoutTotalMins = tryoutSubtests.reduce((sum, s) => sum + (Number(s.durasi_menit_default) || 15), 0);
    const subtestNameMap = new Map(subtests.map((s) => [s.id, s.nama]));
    const answeredAttempts = allAttempts.filter(isAttemptAnswered);
    const uniqueAnsweredCount = new Set(answeredAttempts.map((a) => a.questionId)).size;
    const validActiveQuiz = activeQuiz && Array.isArray(activeQuiz.items) && activeQuiz.items.length > 0 ? activeQuiz : null;
    const pendingReturnTab = sessionStorage.getItem('snbt_belajar_tab') || '';
    if (pendingReturnTab) {
      sessionStorage.removeItem('snbt_belajar_tab');
    }
    let activeTab = ['latihan', 'review', 'tryout', 'materi'].includes(pendingReturnTab) ? pendingReturnTab : '';

    const sectionMeta = {
      latihan: { title: 'Latihan Soal', subtitle: `${belajarQuestions.length} soal tersedia` },
      review: { title: 'Review Soal', subtitle: `${uniqueAnsweredCount} soal pernah dikerjakan` },
      tryout: { title: 'Tryout', subtitle: `${tryoutSubtests.length} subtest · ${formatMinutesLabel(tryoutTotalMins)}` },
      materi: { title: 'Materi', subtitle: `${allMateri.length} topik` }
    };

    const animateSection = () => {
      const root = container.querySelector('#belajar-tab-content') || container;
      root.classList.remove('section-swap');
      void root.offsetWidth;
      root.classList.add('section-swap');
    };

    const renderScreen = () => {
      const isHub = !activeTab;

      container.innerHTML = `
        <header class="page-header">
          <div>
            ${!isHub ? `<button type="button" class="back-link" id="belajar-hub-back">${getIconSvg('chevronLeft', 18)}<span>Belajar</span></button>` : ''}
            <h1 class="page-title">${isHub ? 'Belajar' : escapeHtml(sectionMeta[activeTab].title)}</h1>
            ${!isHub ? `<p class="page-subtitle tabular-nums">${escapeHtml(sectionMeta[activeTab].subtitle)}</p>` : ''}
          </div>
          ${isHub ? `<span class="header-meta tabular-nums">${belajarQuestions.length} soal</span>` : ''}
        </header>

        ${validActiveQuiz ? `
          <section class="card" style="border-color: rgba(245,158,11,0.42); margin-bottom: 14px;">
            <div class="row-between">
              <div>
                <div class="meta-line">
                  <span style="color:var(--flame);font-weight:700;">Sesi belum selesai</span>
                  <span class="meta-dot" aria-hidden="true">·</span>
                  <span class="tabular-nums">Soal ${Math.max(0, Math.min(validActiveQuiz.items.length - 1, Number(validActiveQuiz.currentIndex) || 0)) + 1}/${validActiveQuiz.items.length}</span>
                </div>
                <h2 style="margin:4px 0 0;font-size:17px;">${escapeHtml(validActiveQuiz.title)}</h2>
              </div>
              <div class="row-wrap">
                <button type="button" class="btn btn-primary" id="resume-quiz-btn">Lanjutkan</button>
                <button type="button" class="btn btn-ghost" id="discard-quiz-btn">Buang</button>
              </div>
            </div>
          </section>
        ` : ''}

        <div id="belajar-tab-content" class="stack-md"></div>
      `;

      container.querySelector('#resume-quiz-btn')?.addEventListener('click', () => navigate('#quiz'));
      container.querySelector('#discard-quiz-btn')?.addEventListener('click', async () => {
        await clearActiveQuiz();
        showToast('Sesi tertunda dihapus.');
        renderBelajarView(container, navigate);
      });

      container.querySelector('#belajar-hub-back')?.addEventListener('click', () => {
        activeTab = '';
        renderScreen();
        animateSection();
      });

      const tabRoot = container.querySelector('#belajar-tab-content');
      if (isHub) {
        tabRoot.innerHTML = `
          <div class="hub-grid">
            <button type="button" class="hub-card" data-open-section="latihan">
              <div class="hub-card-left">
                <span class="tile-icon-box" style="width:48px;height:48px;border-radius:15px;">${getIconSvg('pbm', 22)}</span>
                <div class="hub-card-body">
                  <strong class="hub-card-title">Latihan Soal</strong>
                  <div class="meta-line tabular-nums" style="margin-top:2px;">
                    <span style="color:var(--primary);font-weight:600;">${belajarQuestions.length} soal</span>
                    <span class="meta-dot" aria-hidden="true">·</span>
                    <span>Belajar santai & berwaktu</span>
                  </div>
                  <p class="hub-card-desc">Filter subtest, topik, Benar/Salah, dan mulai latihan fokus.</p>
                </div>
              </div>
              <span class="hub-card-arrow">${getIconSvg('chevronRight', 20)}</span>
            </button>

            <button type="button" class="hub-card" data-open-section="review">
              <div class="hub-card-left">
                <span class="tile-icon-box tone-emerald" style="width:48px;height:48px;border-radius:15px;">${getIconSvg('checkCircle', 22)}</span>
                <div class="hub-card-body">
                  <strong class="hub-card-title">Review & Bedah Soal</strong>
                  <div class="meta-line tabular-nums" style="margin-top:2px;">
                    <span style="color:var(--correct);font-weight:600;">${uniqueAnsweredCount} dikerjakan</span>
                    <span class="meta-dot" aria-hidden="true">·</span>
                    <span>${allSessions.length} sesi · Bedah AI</span>
                  </div>
                  <p class="hub-card-desc">Tinjau soal yang sudah dikerjakan, pembahasan lengkap, dan bedah AI per soal.</p>
                </div>
              </div>
              <span class="hub-card-arrow">${getIconSvg('chevronRight', 20)}</span>
            </button>

            <button type="button" class="hub-card" data-open-section="tryout">
              <div class="hub-card-left">
                <span class="tile-icon-box tone-teal" style="width:48px;height:48px;border-radius:15px;">${getIconSvg('clock', 22)}</span>
                <div class="hub-card-body">
                  <strong class="hub-card-title">Tryout Simulasi</strong>
                  <div class="meta-line tabular-nums" style="margin-top:2px;">
                    <span>${tryoutSubtests.length} subtest</span>
                    <span class="meta-dot" aria-hidden="true">·</span>
                    <span>${formatMinutesLabel(tryoutTotalMins)}</span>
                  </div>
                  <p class="hub-card-desc">Format UTBK-SNBT 2027 dengan grup soal cerita utuh dan timer per subtest.</p>
                </div>
              </div>
              <span class="hub-card-arrow">${getIconSvg('chevronRight', 20)}</span>
            </button>

            <button type="button" class="hub-card" data-open-section="materi">
              <div class="hub-card-left">
                <span class="tile-icon-box tone-amber" style="width:48px;height:48px;border-radius:15px;">${getIconSvg('ppu', 22)}</span>
                <div class="hub-card-body">
                  <strong class="hub-card-title">Materi & Konsep</strong>
                  <div class="meta-line tabular-nums" style="margin-top:2px;">
                    <span style="color:var(--flame);font-weight:600;">${allMateri.length} topik</span>
                    <span class="meta-dot" aria-hidden="true">·</span>
                    <span>${subtests.length} subtest</span>
                  </div>
                  <p class="hub-card-desc">Ringkasan bertingkat, contoh soal, dan slot link video YouTube pilihanmu.</p>
                </div>
              </div>
              <span class="hub-card-arrow">${getIconSvg('chevronRight', 20)}</span>
            </button>
          </div>
        `;

        tabRoot.querySelectorAll('[data-open-section]').forEach((btn) => {
          btn.addEventListener('click', () => {
            activeTab = btn.dataset.openSection;
            renderScreen();
            animateSection();
          });
        });
      } else if (activeTab === 'latihan') {
        renderLatihanTab(tabRoot, subtests, belajarQuestions, reviewIds, subtestNameMap, navigate);
      } else if (activeTab === 'review') {
        renderReviewBedahTab(tabRoot, subtests, allQuestions, answeredAttempts, allSessions, reviewIds, subtestNameMap, navigate);
      } else if (activeTab === 'tryout') {
        renderTryoutTab(tabRoot, subtests, allQuestions, navigate);
      } else {
        tabRoot.innerHTML = `<div class="reminder-banner" role="status"><strong>Siap diisi video:</strong> Semua judul materi SNBT sudah tersedia lengkap dengan ringkasan offline. Buka topik mana saja untuk membaca konsep atau menempel link video YouTube pilihanmu.</div><div id="materi-inner-root"></div>`;
        renderMateriTab(tabRoot.querySelector('#materi-inner-root'), subtests, allMateri, subtestNameMap, navigate);
      }
    };

    renderScreen();
  } catch (err) {
    container.innerHTML = renderErrorState({
      title: 'Gagal memuat halaman Belajar',
      message: err.message || 'Coba muat ulang halaman ini.',
      retryId: 'retry-belajar-btn'
    });
    container.querySelector('#retry-belajar-btn')?.addEventListener('click', () => renderBelajarView(container, navigate));
  }
}

function renderLatihanTab(tabRoot, subtests, allQuestions, reviewIds, subtestNameMap, navigate) {
  let selectedMode = 'belajar_santai';
  let selectedCount = 10;

  tabRoot.innerHTML = `
    <section class="stack-sm" aria-label="Preset cepat">
      <div class="preset-row">
        <button type="button" class="preset-btn" data-preset="santai-5">Santai 5 Soal</button>
        <button type="button" class="preset-btn active" data-preset="fokus-10">Fokus 10 Soal</button>
        <button type="button" class="preset-btn" data-preset="benar-salah">Tabel Benar/Salah</button>
        <button type="button" class="preset-btn" data-preset="campuran-15">Campuran 15 · 15 mnt</button>
      </div>
    </section>

    <section class="card stack-md" aria-labelledby="latihan-heading">
      <div class="row-between">
        <div>
          <h2 id="latihan-heading" style="margin:0;font-size:18px;">Atur Sesi Latihan</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Satu soal per layar, opsi diacak otomatis.</p>
        </div>
        <span class="form-hint tabular-nums" id="available-count-chip" style="font-weight:700;color:var(--primary);">0 soal cocok</span>
      </div>

      <div class="form-group">
        <span class="form-label">Mode Belajar</span>
        <div class="segmented" role="group" aria-label="Pilih mode belajar">
          <button type="button" class="segmented-btn active" data-mode-val="belajar_santai">Belajar Santai</button>
          <button type="button" class="segmented-btn" data-mode-val="latihan">Latihan Berwaktu</button>
        </div>
        <span class="form-hint" id="mode-helper-text">Pembahasan langsung muncul setelah menjawab, tanpa timer.</span>
      </div>

      <div class="form-group">
        <label class="form-label" for="latihan-subtest">Subtest</label>
        <select id="latihan-subtest" class="select">
          <option value="all">Semua Subtest (Campuran)</option>
          ${subtests.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.nama)}${s.masuk_tryout === false ? ' (Khusus Belajar)' : ''}</option>`).join('')}
        </select>
        <span class="form-hint" id="latihan-subtest-hint" style="display:none;"></span>
      </div>

      <div class="form-group">
        <span class="form-label">Jumlah Soal</span>
        <div class="segmented" role="group" aria-label="Pilih jumlah soal">
          <button type="button" class="segmented-btn" data-count-val="5">5</button>
          <button type="button" class="segmented-btn active" data-count-val="10">10</button>
          <button type="button" class="segmented-btn" data-count-val="15">15</button>
          <button type="button" class="segmented-btn" data-count-val="20">20</button>
          <button type="button" class="segmented-btn" data-count-val="999">Semua</button>
        </div>
      </div>

      <div class="form-group" id="timer-group" style="display:none;">
        <label class="form-label" for="latihan-timer">Batas Waktu</label>
        <select id="latihan-timer" class="select">
          <option value="0">Tanpa batas waktu</option>
          <option value="5">5 menit</option>
          <option value="10">10 menit</option>
          <option value="15" selected>15 menit</option>
          <option value="25">25 menit</option>
          <option value="42">42 menit</option>
        </select>
      </div>

      <details class="disclosure-panel" id="advanced-filters">
        <summary class="disclosure-summary">
          <span class="disclosure-summary-left">
            ${getIconSvg('sliders', 16)}
            <span>Filter Lanjutan</span>
            <span class="form-hint tabular-nums" id="adv-filter-count" style="font-weight:600;"></span>
          </span>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
        </summary>
        <div class="disclosure-body">
          <div class="form-group">
            <label class="form-label" for="latihan-topik">Topik</label>
            <select id="latihan-topik" class="select">
              <option value="all">Semua Topik</option>
            </select>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="latihan-tingkat">Tingkat</label>
              <select id="latihan-tingkat" class="select">
                <option value="all">Semua Tingkat</option>
                <option value="mudah">Mudah</option>
                <option value="sedang">Sedang</option>
                <option value="sulit">Sulit</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="latihan-tipe">Tipe Soal</label>
              <select id="latihan-tipe" class="select">
                <option value="all">Semua Tipe</option>
                <option value="pilihan_ganda">Pilihan Ganda</option>
                <option value="benar_salah">Benar / Salah (Tabel)</option>
                <option value="isian_singkat">Isian Singkat</option>
                <option value="pilihan_majemuk_kompleks">Pilihan Majemuk</option>
              </select>
            </div>
          </div>
        </div>
      </details>

      <button type="button" class="btn btn-primary btn-full" id="start-latihan-btn" style="min-height:48px;">
        ${getIconSvg('play', 16)}
        <span id="start-latihan-label">Mulai 10 Soal</span>
      </button>
    </section>

    <section class="card stack-sm" aria-labelledby="review-heading" style="margin-top:12px;">
      <div class="row-between">
        <div>
          <h2 id="review-heading" style="margin:0;font-size:17px;">Review Kesalahan</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Ulangi soal yang pernah salah atau ditandai ragu-ragu.</p>
        </div>
        <span class="form-hint tabular-nums" style="font-weight:700;color:${reviewIds.length > 0 ? 'var(--flame)' : 'var(--text-muted)'};">${reviewIds.length} soal</span>
      </div>
      ${reviewIds.length > 0
        ? `<button type="button" class="btn btn-flame btn-full" id="start-review-btn">${getIconSvg('rotateCcw', 16)}<span>Mulai Review (${reviewIds.length} soal)</span></button>`
        : `<p class="form-hint" style="margin:2px 0 0;">Belum ada soal salah atau ragu-ragu. Selesaikan latihan dulu untuk mengumpulkan soal review.</p>`
      }
    </section>
  `;

  const subtestSelect = tabRoot.querySelector('#latihan-subtest');
  const topikSelect = tabRoot.querySelector('#latihan-topik');
  const tingkatSelect = tabRoot.querySelector('#latihan-tingkat');
  const tipeSelect = tabRoot.querySelector('#latihan-tipe');
  const timerSelect = tabRoot.querySelector('#latihan-timer');
  const timerGroup = tabRoot.querySelector('#timer-group');
  const modeHelper = tabRoot.querySelector('#mode-helper-text');
  const advCountEl = tabRoot.querySelector('#adv-filter-count');
  const countChip = tabRoot.querySelector('#available-count-chip');
  const startBtn = tabRoot.querySelector('#start-latihan-btn');
  const startLabel = tabRoot.querySelector('#start-latihan-label');
  const advDetails = tabRoot.querySelector('#advanced-filters');

  const getFilteredQuestions = () => {
    const subVal = subtestSelect.value;
    const topVal = topikSelect.value;
    const lvlVal = tingkatSelect.value;
    const tipeVal = tipeSelect.value;
    return allQuestions.filter((q) => {
      if (subVal !== 'all' && q.subtest !== subVal) return false;
      if (topVal !== 'all' && q.topik !== topVal) return false;
      if (lvlVal !== 'all' && q.tingkat !== lvlVal) return false;
      if (tipeVal !== 'all' && q.tipe !== tipeVal) return false;
      return true;
    });
  };

  const populateTopics = () => {
    const subVal = subtestSelect.value;
    const pool = subVal === 'all' ? allQuestions : allQuestions.filter((q) => q.subtest === subVal);
    const topics = [...new Set(pool.map((q) => q.topik).filter(Boolean))].sort();
    const prev = topikSelect.value;
    topikSelect.innerHTML = `<option value="all">Semua Topik</option>` +
      topics.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
    if (topics.includes(prev)) topikSelect.value = prev;
  };

  const syncModeUI = () => {
    const isSantai = selectedMode === 'belajar_santai';
    tabRoot.querySelectorAll('[data-mode-val]').forEach((b) => {
      b.classList.toggle('active', b.dataset.modeVal === selectedMode);
    });
    timerGroup.style.display = isSantai ? 'none' : 'flex';
    modeHelper.textContent = isSantai
      ? 'Pembahasan langsung muncul setelah menjawab, tanpa timer.'
      : 'Simulasi fokus: pembahasan terbuka di Bedah Sesi setelah selesai.';
  };

  const syncCountUI = () => {
    tabRoot.querySelectorAll('[data-count-val]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.countVal) === selectedCount);
    });
  };

  const refreshCount = () => {
    const filtered = getFilteredQuestions();
    const activeAdv = [topikSelect.value, tingkatSelect.value, tipeSelect.value].filter((v) => v !== 'all').length;
    advCountEl.textContent = activeAdv > 0 ? `(${activeAdv} aktif)` : '';
    advCountEl.style.color = activeAdv > 0 ? 'var(--primary)' : '';
    const subHint = tabRoot.querySelector('#latihan-subtest-hint');
    if (subHint) {
      if (subtestSelect.value === 'literasi_bahasa_indonesia' && allQuestions.filter((q) => q.subtest === 'literasi_bahasa_indonesia').length === 0) {
        subHint.style.display = 'block';
        subHint.textContent = 'Belum ada soal Literasi Bahasa Indonesia di bank lokal. Kamu bisa menambahkannya lewat impor JSON di Pengaturan.';
      } else {
        subHint.style.display = 'none';
        subHint.textContent = '';
      }
    }
    countChip.textContent = `${filtered.length} soal cocok`;
    startBtn.disabled = filtered.length === 0;
    if (filtered.length === 0) {
      startLabel.textContent = 'Tidak Ada Soal Cocok';
    } else {
      const willPick = Math.min(selectedCount, filtered.length);
      startLabel.textContent = `Mulai ${willPick} Soal`;
    }
  };

  const markPreset = (presetName) => {
    tabRoot.querySelectorAll('[data-preset]').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === presetName);
    });
  };

  tabRoot.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      markPreset(p);
      if (p === 'santai-5') {
        selectedMode = 'belajar_santai';
        selectedCount = 5;
        tipeSelect.value = 'all';
        tingkatSelect.value = 'all';
        topikSelect.value = 'all';
      } else if (p === 'fokus-10') {
        selectedMode = 'belajar_santai';
        selectedCount = 10;
        tipeSelect.value = 'all';
        tingkatSelect.value = 'all';
        topikSelect.value = 'all';
      } else if (p === 'benar-salah') {
        selectedMode = 'belajar_santai';
        selectedCount = 10;
        subtestSelect.value = 'all';
        populateTopics();
        topikSelect.value = 'all';
        tingkatSelect.value = 'all';
        tipeSelect.value = 'benar_salah';
        advDetails.open = true;
      } else if (p === 'campuran-15') {
        selectedMode = 'latihan';
        selectedCount = 15;
        timerSelect.value = '15';
        subtestSelect.value = 'all';
        populateTopics();
        topikSelect.value = 'all';
        tingkatSelect.value = 'all';
        tipeSelect.value = 'all';
      }
      syncModeUI();
      syncCountUI();
      refreshCount();
    });
  });

  tabRoot.querySelectorAll('[data-mode-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedMode = btn.dataset.modeVal;
      markPreset('');
      syncModeUI();
    });
  });

  tabRoot.querySelectorAll('[data-count-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedCount = Number(btn.dataset.countVal);
      markPreset('');
      syncCountUI();
      refreshCount();
    });
  });

  subtestSelect.addEventListener('change', () => {
    markPreset('');
    populateTopics();
    refreshCount();
  });
  topikSelect.addEventListener('change', () => { markPreset(''); refreshCount(); });
  tingkatSelect.addEventListener('change', () => { markPreset(''); refreshCount(); });
  tipeSelect.addEventListener('change', () => { markPreset(''); refreshCount(); });

  populateTopics();
  syncModeUI();
  syncCountUI();
  refreshCount();

  startBtn.addEventListener('click', async () => {
    const pool = getFilteredQuestions();
    if (pool.length === 0) {
      showToast('Tidak ada soal yang cocok dengan filter.');
      return;
    }
    const picked = shuffleArray(pool).slice(0, Math.min(selectedCount, pool.length));
    const subVal = subtestSelect.value;
    const isSantai = selectedMode === 'belajar_santai';
    const title = subVal === 'all'
      ? (isSantai ? 'Belajar Santai Campuran' : 'Latihan Campuran')
      : `${isSantai ? 'Belajar Santai' : 'Latihan'}: ${subtestNameMap.get(subVal) || subVal}`;
    const payload = buildQuizSessionPayload({
      mode: isSantai ? 'belajar_santai' : 'latihan',
      title,
      questions: picked,
      timerMinutes: isSantai ? 0 : Number(timerSelect.value),
      subtestId: subVal,
      instantFeedback: isSantai
    });
    await saveActiveQuiz(payload);
    navigate('#quiz');
  });

  tabRoot.querySelector('#start-review-btn')?.addEventListener('click', async () => {
    const idSet = new Set(reviewIds);
    const pool = allQuestions.filter((q) => idSet.has(q.id));
    if (pool.length === 0) {
      showToast('Soal review tidak ditemukan.');
      return;
    }
    const payload = buildQuizSessionPayload({
      mode: 'review',
      title: 'Review Kesalahan & Ragu-ragu',
      questions: shuffleArray(pool),
      timerMinutes: 0,
      subtestId: 'review',
      instantFeedback: true
    });
    await saveActiveQuiz(payload);
    navigate('#quiz');
  });
}

function renderTryoutTab(tabRoot, subtests, allQuestions, navigate) {
  const tryoutSubtests = subtests.filter((s) => s.masuk_tryout !== false);
  const excludedSubtests = subtests.filter((s) => s.masuk_tryout === false);

  const stageInfos = tryoutSubtests.map((s) => {
    const pool = allQuestions.filter((q) => q.subtest === s.id && isQuestionEligibleForTryout(q, s));
    const available = pool.length;
    const tryoutOnlyCount = pool.filter(isQuestionTryoutOnly).length;
    const used = Math.min(s.jumlah_soal_default || available, available);
    const kuotaEntries = s.kuota_topik && typeof s.kuota_topik === 'object'
      ? Object.entries(s.kuota_topik)
      : [];
    const kuotaSummary = kuotaEntries.length > 0
      ? kuotaEntries.map(([name, cnt]) => `${name.replace(/^Penalaran\s+|^LIP\s+/, '')} ${cnt}`).join(' · ')
      : '';
    return { ...s, available, tryoutOnlyCount, used, kuotaSummary };
  }).filter((s) => s.used > 0);

  const tpsStages = stageInfos.filter((s) => s.komponen === 'tps');
  const literasiStages = stageInfos.filter((s) => s.komponen !== 'tps');
  const tpsMins = tpsStages.reduce((sum, s) => sum + (Number(s.durasi_menit_default) || 0), 0);
  const literasiMins = literasiStages.reduce((sum, s) => sum + (Number(s.durasi_menit_default) || 0), 0);
  const totalUsed = stageInfos.reduce((sum, s) => sum + s.used, 0);
  const totalMins = stageInfos.reduce((sum, s) => sum + (Number(s.durasi_menit_default) || 15), 0);
  const totalTryoutOnly = stageInfos.reduce((sum, s) => sum + s.tryoutOnlyCount, 0);

  const renderStageRow = (s, idx) => `
    <div class="card-muted row-between" style="gap:10px;align-items:flex-start;">
      <div style="min-width:0;">
        <strong>${idx + 1}. ${escapeHtml(s.nama)}</strong>
        <div class="form-hint tabular-nums">${s.used} soal${s.kuotaSummary ? ` (${escapeHtml(s.kuotaSummary)})` : ''}</div>
        ${s.tryoutOnlyCount > 0 ? `<div class="form-hint tabular-nums" style="color:var(--primary);">${s.tryoutOnlyCount} soal khusus tryout siap diprioritaskan</div>` : ''}
      </div>
      <span class="chip tabular-nums" style="flex-shrink:0;">${escapeHtml(formatMinutesLabel(s.durasi_menit_default))}</span>
    </div>
  `;

  tabRoot.innerHTML = `
    <section class="card stack-md">
      <div>
        <span class="chip chip-primary">Format UTBK-SNBT 2027</span>
        <h2 style="margin:8px 0 4px;font-size:19px;">Tryout UTBK-SNBT</h2>
        <p class="page-subtitle" style="margin:0;">
          Subtest dikerjakan berurutan dengan timer terpisah per subtest. Soal cerita dan bacaan yang berhubungan dikelompokkan berbarengan secara utuh, dan pembahasan terbuka setelah seluruh Tryout selesai.
        </p>
      </div>

      <div class="grid-2">
        <div class="card-muted">
          <div class="stat-label">Total Soal</div>
          <div class="stat-value tabular-nums">${totalUsed}</div>
          <div class="form-hint tabular-nums">${stageInfos.length} subtest aktif${totalTryoutOnly > 0 ? ` · ${totalTryoutOnly} khusus tryout` : ''}</div>
        </div>
        <div class="card-muted">
          <div class="stat-label">Total Durasi</div>
          <div class="stat-value tabular-nums">${escapeHtml(formatMinutesLabel(totalMins))}</div>
          <div class="form-hint tabular-nums">TPS ${escapeHtml(formatMinutesLabel(tpsMins))} · Literasi ${escapeHtml(formatMinutesLabel(literasiMins))}</div>
        </div>
      </div>

      ${tpsStages.length > 0 ? `
        <div class="stack-sm">
          <div class="row-between">
            <strong style="font-size:14px;">Tes Potensi Skolastik (TPS)</strong>
            <span class="form-hint tabular-nums">${tpsStages.reduce((a, b) => a + b.used, 0)} soal · ${escapeHtml(formatMinutesLabel(tpsMins))}</span>
          </div>
          ${tpsStages.map((s, idx) => renderStageRow(s, idx)).join('')}
        </div>
      ` : ''}

      ${literasiStages.length > 0 ? `
        <div class="stack-sm">
          <div class="row-between">
            <strong style="font-size:14px;">Tes Literasi</strong>
            <span class="form-hint tabular-nums">${literasiStages.reduce((a, b) => a + b.used, 0)} soal · ${escapeHtml(formatMinutesLabel(literasiMins))}</span>
          </div>
          ${literasiStages.map((s, idx) => renderStageRow(s, tpsStages.length + idx)).join('')}
        </div>
      ` : ''}

      ${excludedSubtests.length > 0 ? `
        <p class="form-hint" style="margin:0;">
          Catatan: ${escapeHtml(excludedSubtests.map((s) => s.nama).join(', '))} tetap tersedia di menu Belajar & Materi, tetapi tidak masuk ke sesi Tryout.
        </p>
      ` : ''}

      <button type="button" class="btn btn-primary btn-full" id="start-tryout-btn" ${totalUsed === 0 ? 'disabled' : ''}>
        Mulai Tryout Sekarang
      </button>
    </section>
  `;

  tabRoot.querySelector('#start-tryout-btn')?.addEventListener('click', async () => {
    const payload = buildTryoutSessionPayload({ subtests, allQuestions });
    if (!payload.items.length) {
      showToast('Belum ada soal untuk memulai Tryout.');
      return;
    }
    await saveActiveQuiz(payload);
    navigate('#quiz');
  });
}

function renderMateriTab(tabRoot, subtests, allMateri, subtestNameMap, navigate) {
  if (allMateri.length === 0) {
    tabRoot.innerHTML = renderEmptyState({
      title: 'Belum ada daftar materi',
      description: 'Tambahkan topik di assets/materi.json atau impor lewat menu Pengaturan.'
    });
    return;
  }

  let selectedSubtest = 'all';
  let selectedLevel = 'all';
  let searchQuery = '';

  const levelTone = (level) => {
    if (level === 'Dasar') return 'chip-correct';
    if (level === 'Menengah') return 'chip-primary';
    if (level === 'Lanjutan') return 'chip-flame';
    return '';
  };

  const selesaiCount = allMateri.filter((m) => m.status === 'selesai').length;
  const videoCount = allMateri.filter((m) => Boolean((m.youtube_video_id || '').trim())).length;
  const levels = [
    { key: 'all', label: 'Semua' },
    { key: 'Dasar', label: 'Dasar' },
    { key: 'Menengah', label: 'Menengah' },
    { key: 'Lanjutan', label: 'Lanjutan' }
  ];

  tabRoot.innerHTML = `
    <section class="stack-md">
      <div class="card stack-md">
        <div class="row-between" style="flex-wrap:wrap;gap:8px;">
          <div style="min-width:0;flex:1;">
            <h2 style="margin:0;font-size:18px;">Jalur Materi & Konsep</h2>
            <p class="page-subtitle tabular-nums" style="margin:2px 0 0;">${selesaiCount}/${allMateri.length} selesai · ${videoCount} video terpasang</p>
          </div>
          <span class="chip chip-correct tabular-nums">${allMateri.length} topik</span>
        </div>

        <div class="form-group">
          <label class="form-label" for="materi-search-input">Cari Judul Materi</label>
          <input
            id="materi-search-input"
            type="search"
            class="input"
            placeholder="Cari topik, mis. silogisme, PUEBI, integral..."
            autocomplete="off"
          />
        </div>

        <div class="form-group">
          <label class="form-label" for="materi-filter-subtest">Filter Subtest</label>
          <select id="materi-filter-subtest" class="select">
            <option value="all">Semua Subtest (${allMateri.length} materi)</option>
            ${subtests.map((s) => {
              const count = allMateri.filter((m) => m.subtest === s.id).length;
              return `<option value="${escapeHtml(s.id)}">${escapeHtml(s.nama)} (${count})</option>`;
            }).join('')}
          </select>
        </div>

        <div class="form-group">
          <span class="form-label">Level Penjelasan</span>
          <div class="segmented" role="group" aria-label="Filter level materi">
            ${levels.map((lv) => `
              <button type="button" class="segmented-btn ${selectedLevel === lv.key ? 'active' : ''}" data-level-val="${lv.key}">${lv.label}</button>
            `).join('')}
          </div>
        </div>
      </div>

      <div id="materi-list-meta" class="form-hint tabular-nums" style="padding:0 4px;"></div>
      <div id="materi-list-root" class="stack-sm"></div>
    </section>
  `;

  const listRoot = tabRoot.querySelector('#materi-list-root');
  const listMeta = tabRoot.querySelector('#materi-list-meta');
  const searchInput = tabRoot.querySelector('#materi-search-input');
  const subtestSelect = tabRoot.querySelector('#materi-filter-subtest');

  const drawList = () => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = allMateri.filter((m) => {
      const okSubtest = selectedSubtest === 'all' || m.subtest === selectedSubtest;
      const okLevel = selectedLevel === 'all' || (m.level || 'Dasar') === selectedLevel;
      if (!okSubtest || !okLevel) return false;
      if (!q) return true;
      const subName = (subtestNameMap.get(m.subtest) || '').toLowerCase();
      return (m.judul || '').toLowerCase().includes(q)
        || (m.ringkasan || '').toLowerCase().includes(q)
        || subName.includes(q);
    });

    listMeta.textContent = filtered.length === allMateri.length
      ? `Menampilkan semua ${filtered.length} materi.`
      : `Menampilkan ${filtered.length} dari ${allMateri.length} materi.`;

    if (filtered.length === 0) {
      listRoot.innerHTML = renderEmptyState({
        title: 'Tidak ada materi yang cocok',
        description: 'Coba ubah kata kunci pencarian, subtest, atau level penjelasan.'
      });
      return;
    }

    listRoot.innerHTML = filtered.map((m) => {
      const hasVideo = Boolean((m.youtube_video_id || '').trim());
      const hasText = Boolean((m.ringkasan || '').trim());
      const meta = getSubtestMeta(m.subtest, subtestNameMap.get(m.subtest));
      const lv = m.level || 'Dasar';
      const statusClass = m.status === 'selesai' ? 'chip-correct' : m.status === 'sedang' ? 'chip-flame' : '';
      const statusLabel = m.status === 'selesai' ? 'Selesai' : m.status === 'sedang' ? 'Sedang' : 'Belum';
      const metaParts = [];
      if (hasText) metaParts.push('Ringkasan offline');
      if (hasVideo) metaParts.push('Video terpasang');
      else metaParts.push('Siap tambah video');
      if (m.estimasi_menit) metaParts.push(`~${m.estimasi_menit} mnt`);

      return `
        <button type="button" class="card stack-sm" data-materi-id="${escapeHtml(m.id)}" style="text-align:left;cursor:pointer;width:100%;">
          <div class="row-between" style="flex-wrap:wrap;gap:6px;">
            <div class="row-wrap" style="gap:6px;">
              <span class="tile-icon-box tone-${meta.tone}" style="width:30px;height:30px;border-radius:8px;">${getIconSvg(meta.icon, 16)}</span>
              <span class="chip">${escapeHtml(meta.code)}</span>
              <span class="chip ${levelTone(lv)}">${escapeHtml(lv)}</span>
            </div>
            <span class="chip ${statusClass}">${statusLabel}</span>
          </div>
          <strong style="font-size:15px;line-height:1.35;">${escapeHtml(m.judul)}</strong>
          <div class="row-between">
            <span class="form-hint" style="font-size:12px;">${metaParts.join(' · ')}</span>
            ${getIconSvg('chevronRight', 16)}
          </div>
        </button>
      `;
    }).join('');

    listRoot.querySelectorAll('[data-materi-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate(`#materi/${btn.dataset.materiId}`);
      });
    });
  };

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    drawList();
  });

  subtestSelect.addEventListener('change', (e) => {
    selectedSubtest = e.target.value;
    drawList();
  });

  tabRoot.querySelectorAll('[data-level-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedLevel = btn.dataset.levelVal;
      tabRoot.querySelectorAll('[data-level-val]').forEach((b) => {
        b.classList.toggle('active', b.dataset.levelVal === selectedLevel);
      });
      drawList();
    });
  });

  drawList();
}

const AI_Q_CACHE_KEY = 'snbt_kebut_ai_q_cache_v1';

function loadAiQuestionCache() {
  try {
    const raw = localStorage.getItem(AI_Q_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveAiQuestionCache(qId, entry) {
  try {
    const cur = loadAiQuestionCache();
    cur[qId] = entry;
    const keys = Object.keys(cur);
    if (keys.length > 40) {
      keys
        .sort((a, b) => (cur[a]?.generatedAt || 0) - (cur[b]?.generatedAt || 0))
        .slice(0, keys.length - 40)
        .forEach((k) => { delete cur[k]; });
    }
    localStorage.setItem(AI_Q_CACHE_KEY, JSON.stringify(cur));
  } catch {
    // Abaikan jika localStorage penuh
  }
}

function formatSimpleAiHtml(text) {
  return escapeHtml(text || '')
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 8px;line-height:1.55;">${block.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function openApiKeyCautionModal(navigate) {
  openModal({
    title: 'Perlu API Key Gemini',
    bodyHtml: `
      <div class="stack-sm">
        <p class="page-subtitle" style="margin:0;">
          Fitur <strong>Bedah Soal dengan AI</strong> membutuhkan Gemini API key pribadi agar dapat menganalisis soal langkah demi langkah.
        </p>
        <div class="card-muted" style="font-size:13px;">
          Kamu tetap bisa membaca <strong>pembahasan offline</strong> di setiap soal tanpa API key. API key disimpan aman hanya di perangkatmu sendiri.
        </div>
      </div>
    `,
    actions: [
      { label: 'Nanti Saja', variant: 'btn-ghost', onClick: (close) => close() },
      {
        label: 'Atur API Key Sekarang',
        variant: 'btn-primary',
        onClick: (close) => {
          close();
          navigate('#pengaturan/apikey');
        }
      }
    ]
  });
}

function renderReviewBedahTab(tabRoot, subtests, allQuestions, allAttempts, allSessions, reviewIds, subtestNameMap, navigate) {
  const settings = loadSettings();
  const hasKey = Boolean((settings.geminiApiKey || '').trim());
  const aiCache = loadAiQuestionCache();

  // Deduplikasi per questionId dengan mengambil percobaan terbaru
  const latestMap = new Map();
  const sortedAttempts = [...allAttempts].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  for (const att of sortedAttempts) {
    if (!latestMap.has(att.questionId)) {
      latestMap.set(att.questionId, att);
    }
  }
  const uniqueAttempts = [...latestMap.values()];

  let statusFilter = 'all';
  let subtestFilter = 'all';
  let visibleLimit = 12;

  const wrongCount = uniqueAttempts.filter((a) => !a.isCorrect).length;
  const correctCount = uniqueAttempts.filter((a) => a.isCorrect).length;
  const flaggedCount = uniqueAttempts.filter((a) => a.isFlagged).length;

  tabRoot.innerHTML = `
    ${!hasKey ? `
      <section class="reminder-banner stack-sm" role="alert">
        <div>
          <strong>Peringatan Bedah Soal AI:</strong> Kamu belum memasang Gemini API key. Pembahasan offline tetap tersedia, atau atur API key untuk membedah soal lebih dalam dengan AI.
        </div>
        <div>
          <button type="button" class="btn btn-primary" id="review-goto-apikey-btn" style="min-height:40px;padding:8px 14px;font-size:13px;">
            Atur API Key di Pengaturan
          </button>
        </div>
      </section>
    ` : ''}

    ${allSessions.length > 0 ? `
      <section class="card stack-sm">
        <div class="row-between" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h2 style="margin:0;font-size:16.5px;">Bedah Riwayat Sesi</h2>
            <p class="page-subtitle" style="margin:2px 0 0;font-size:12.5px;">Ringkasan waktu, akurasi per topik, & analisis AI per sesi.</p>
          </div>
          <span class="chip tabular-nums">${allSessions.length} sesi</span>
        </div>
        <div class="stack-sm">
          ${allSessions.slice(0, 3).map((s) => `
            <button type="button" class="card-muted breakdown-row" data-open-debrief="${escapeHtml(s.id)}" style="text-align:left;cursor:pointer;width:100%;">
              <div class="breakdown-info">
                <strong style="font-size:14px;">${escapeHtml(s.title)}</strong>
                <div class="form-hint tabular-nums">${s.correctCount}/${s.totalQuestions} benar (${s.accuracyPercent}%) · ${formatDuration(s.durationSeconds || 0)}</div>
              </div>
              <span class="chip ${s.accuracyPercent >= 70 ? 'chip-correct' : 'chip-flame'}">Bedah</span>
            </button>
          `).join('')}
        </div>
      </section>
    ` : ''}

    <section class="card stack-md">
      <div class="row-between" style="flex-wrap:wrap;gap:8px;">
        <div>
          <h2 style="margin:0;font-size:17.5px;">Soal yang Sudah Dikerjakan</h2>
          <p class="page-subtitle tabular-nums" style="margin:2px 0 0;font-size:12.5px;">${uniqueAttempts.length} soal unik · ${wrongCount} salah · ${correctCount} benar</p>
        </div>
        ${reviewIds.length > 0 ? `
          <button type="button" class="btn btn-flame" id="review-retry-wrong-btn" style="min-height:38px;padding:6px 12px;font-size:12.5px;">
            ${getIconSvg('rotateCcw', 14)}
            <span>Ulangi Salah (${reviewIds.length})</span>
          </button>
        ` : ''}
      </div>

      ${uniqueAttempts.length === 0 ? renderEmptyState({
        title: 'Belum ada soal untuk direview',
        description: 'Kerjakan beberapa soal di menu Latihan Soal dulu supaya riwayat & fitur Bedah Soal muncul di sini.'
      }) : `
        <div class="segmented" role="group" aria-label="Filter status soal review">
          <button type="button" class="segmented-btn active" data-rv-status="all">Semua</button>
          <button type="button" class="segmented-btn" data-rv-status="wrong">Salah (${wrongCount})</button>
          <button type="button" class="segmented-btn" data-rv-status="correct">Benar (${correctCount})</button>
          <button type="button" class="segmented-btn" data-rv-status="flagged">Ragu (${flaggedCount})</button>
        </div>

        <div class="form-group">
          <label class="form-label" for="review-subtest-filter">Filter Subtest</label>
          <select id="review-subtest-filter" class="select">
            <option value="all">Semua Subtest</option>
            ${subtests.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.nama)}</option>`).join('')}
          </select>
        </div>
      `}
    </section>

    <div id="review-list-root" class="stack-sm"></div>
  `;

  tabRoot.querySelector('#review-goto-apikey-btn')?.addEventListener('click', () => {
    navigate('#pengaturan/apikey');
  });

  tabRoot.querySelectorAll('[data-open-debrief]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(`#debrief/${btn.dataset.openDebrief}`);
    });
  });

  tabRoot.querySelector('#review-retry-wrong-btn')?.addEventListener('click', async () => {
    const idSet = new Set(reviewIds);
    const pool = allQuestions.filter((q) => idSet.has(q.id));
    if (pool.length === 0) {
      showToast('Soal review tidak ditemukan.');
      return;
    }
    const payload = buildQuizSessionPayload({
      mode: 'review',
      title: 'Review Kesalahan & Ragu-ragu',
      questions: shuffleArray(pool),
      timerMinutes: 0,
      subtestId: 'review',
      instantFeedback: true
    });
    await saveActiveQuiz(payload);
    navigate('#quiz');
  });

  if (uniqueAttempts.length === 0) return;

  const listRoot = tabRoot.querySelector('#review-list-root');
  const subFilterEl = tabRoot.querySelector('#review-subtest-filter');
  const aiLoadingIds = new Set();
  const aiErrorById = {};

  const renderAttemptCards = () => {
    const filtered = uniqueAttempts.filter((att) => {
      if (subtestFilter !== 'all' && att.subtest !== subtestFilter) return false;
      if (statusFilter === 'wrong') return !att.isCorrect;
      if (statusFilter === 'correct') return att.isCorrect;
      if (statusFilter === 'flagged') return Boolean(att.isFlagged);
      return true;
    });

    if (filtered.length === 0) {
      listRoot.innerHTML = renderEmptyState({
        title: 'Tidak ada soal pada filter ini',
        description: 'Ubah status atau filter subtest untuk melihat soal lain.'
      });
      return;
    }

    const slice = filtered.slice(0, visibleLimit);
    listRoot.innerHTML = slice.map((att, idx) => {
      const sec = Math.round((att.timeSpentMs || 0) / 1000);
      const meta = getSubtestMeta(att.subtest, subtestNameMap.get(att.subtest));
      const cached = aiCache[att.questionId];
      const isLoading = aiLoadingIds.has(att.questionId);
      const errMsg = aiErrorById[att.questionId] || '';

      return `
        <article class="card stack-sm">
          <div class="row-between" style="flex-wrap:wrap;gap:6px;">
            <div class="row-wrap" style="gap:6px;">
              <span class="chip ${att.isCorrect ? 'chip-correct' : 'chip-wrong'}">${att.isCorrect ? 'Benar' : 'Salah'}</span>
              ${att.isFlagged ? `<span class="chip chip-flame">Ragu</span>` : ''}
              <span class="chip">${escapeHtml(meta.code)}</span>
              ${att.topik ? `<span class="chip">${escapeHtml(att.topik)}</span>` : ''}
            </div>
            <span class="form-hint tabular-nums">${sec} dtk</span>
          </div>

          ${att.teks_stimulus ? `<div class="stimulus-box" style="margin-bottom:2px;">${renderQuestionTextHtml(att.teks_stimulus)}</div>` : ''}
          ${renderQuestionImagesHtml(att)}
          <p style="margin:0;font-weight:600;white-space:pre-line;overflow-wrap:anywhere;">${idx + 1}. ${renderQuestionTextHtml(att.soal || '')}</p>

          ${att.tipe === 'benar_salah' && Array.isArray(att.pernyataan) && att.pernyataan.length > 0 ? `
            <div class="bs-table-wrap">
              <table class="bs-table">
                <thead>
                  <tr>
                    <th scope="col">Pernyataan</th>
                    <th scope="col" class="bs-col-choice">Kamu</th>
                    <th scope="col" class="bs-col-choice">Kunci</th>
                  </tr>
                </thead>
                <tbody>
                  ${att.pernyataan.map((stmt, i) => {
                    const uVal = Array.isArray(att.userAnswer) ? (att.userAnswer[i] || '-') : '-';
                    const kVal = Array.isArray(att.correctAnswer) ? (att.correctAnswer[i] || '-') : '-';
                    const ok = uVal.toLowerCase() === kVal.toLowerCase();
                    return `
                      <tr class="${ok ? 'bs-row-ok' : 'bs-row-bad'}">
                        <td class="bs-stmt-cell">${renderMathTextHtml(stmt)}</td>
                        <td class="bs-radio-cell" style="font-weight:700;color:${ok ? 'var(--correct)' : 'var(--wrong)'};">${escapeHtml(uVal)}</td>
                        <td class="bs-radio-cell" style="font-weight:700;color:var(--correct);">${escapeHtml(kVal)}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          ` : `
            <div class="card-muted stack-sm" style="font-size:13.5px;">
              <div><strong>Jawabanmu:</strong> <span style="color:${att.isCorrect ? 'var(--correct)' : 'var(--wrong)'};">${renderMathTextHtml(formatAnswerForDisplay(att.userAnswer))}</span></div>
              <div><strong>Kunci jawaban:</strong> <span style="color:var(--correct);">${renderMathTextHtml(formatAnswerForDisplay(att.correctAnswer))}</span></div>
            </div>
          `}

          <div class="pembahasan-box">
            <strong>Pembahasan Offline:</strong><br>
            ${renderMathTextHtml(att.pembahasan || 'Belum ada pembahasan tersimpan.')}
          </div>

          <div class="stack-sm">
            ${cached && cached.text ? `
              <div class="card-muted" style="border-color:var(--primary-soft);font-size:13.5px;">
                <div class="row-between" style="margin-bottom:6px;flex-wrap:wrap;gap:6px;">
                  <strong style="color:var(--primary);">Bedah AI</strong>
                  <span class="form-hint">${escapeHtml(cached.model || '')}</span>
                </div>
                ${formatSimpleAiHtml(cached.text)}
              </div>
            ` : ''}

            ${errMsg ? `<div class="card-muted" style="border-color:var(--wrong-border);color:var(--wrong);font-size:13px;">${escapeHtml(errMsg)}</div>` : ''}

            <button type="button" class="btn btn-secondary btn-full" data-ai-bedah-qid="${escapeHtml(att.questionId)}" ${isLoading ? 'disabled' : ''}>
              ${isLoading ? 'Membedah soal dengan AI...' : cached?.text ? 'Bedah Ulang dengan AI' : 'Bedah Soal dengan AI'}
            </button>
          </div>
        </article>
      `;
    }).join('') + (filtered.length > visibleLimit ? `
      <button type="button" class="btn btn-ghost btn-full" id="review-load-more-btn">
        Tampilkan lebih banyak (${filtered.length - visibleLimit} soal lagi)
      </button>
    ` : '');

    listRoot.querySelector('#review-load-more-btn')?.addEventListener('click', () => {
      visibleLimit += 12;
      renderAttemptCards();
    });

    listRoot.querySelectorAll('[data-ai-bedah-qid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const latestSettings = loadSettings();
        const apiKey = (latestSettings.geminiApiKey || '').trim();
        if (!apiKey) {
          openApiKeyCautionModal(navigate);
          return;
        }
        const qId = btn.dataset.aiBedahQid;
        const att = uniqueAttempts.find((item) => item.questionId === qId);
        if (!att) return;

        aiLoadingIds.add(qId);
        delete aiErrorById[qId];
        renderAttemptCards();

        try {
          const result = await requestAiExplainQuestion({ apiKey, attempt: att });
          aiCache[qId] = result;
          saveAiQuestionCache(qId, result);
          showToast('Bedah AI tersimpan untuk dibaca offline.');
        } catch (err) {
          aiErrorById[qId] = err.message || 'Gagal menghubungi AI. Cek koneksi atau API key di Pengaturan.';
        } finally {
          aiLoadingIds.delete(qId);
          renderAttemptCards();
        }
      });
    });
  };

  tabRoot.querySelectorAll('[data-rv-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      statusFilter = btn.dataset.rvStatus;
      visibleLimit = 12;
      tabRoot.querySelectorAll('[data-rv-status]').forEach((b) => {
        b.classList.toggle('active', b.dataset.rvStatus === statusFilter);
      });
      renderAttemptCards();
    });
  });

  subFilterEl.addEventListener('change', (e) => {
    subtestFilter = e.target.value;
    visibleLimit = 12;
    renderAttemptCards();
  });

  renderAttemptCards();
}

