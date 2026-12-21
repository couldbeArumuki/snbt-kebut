import {
  getSubtests,
  getAllQuestions,
  getAllMateri,
  getWrongOrFlaggedQuestionIds,
  getActiveQuiz,
  saveActiveQuiz,
  clearActiveQuiz
} from '../db/database.js';
import { buildQuizSessionPayload, buildTryoutSessionPayload, shuffleArray } from '../domain/quizEngine.js';
import { escapeHtml, renderEmptyState, renderErrorState, renderLoadingSkeleton, showToast } from './components.js';
import { getIconSvg, getSubtestMeta } from './icons.js';

export async function renderBelajarView(container, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const [subtests, allQuestions, allMateri, reviewIds, activeQuiz] = await Promise.all([
      getSubtests(),
      getAllQuestions(),
      getAllMateri(),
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

    const subtestNameMap = new Map(subtests.map((s) => [s.id, s.nama]));
    let activeTab = sessionStorage.getItem('snbt_belajar_tab') || '';
    if (!['latihan', 'tryout', 'materi'].includes(activeTab)) activeTab = '';

    const sectionMeta = {
      latihan: { title: 'Latihan & Belajar Santai', subtitle: 'Pilih subtest, topik, tipe soal, dan mode pembahasan.' },
      tryout: { title: 'Tryout Simulasi', subtitle: 'Simulasi berurutan dengan timer per subtest.' },
      materi: { title: 'Materi Video (Coming Soon)', subtitle: 'Video pembelajaran sedang disiapkan. Kamu tetap bisa catat manual.' }
    };

    const animateSection = () => {
      const root = container.querySelector('#belajar-tab-content') || container;
      root.classList.remove('section-swap');
      void root.offsetWidth;
      root.classList.add('section-swap');
    };

    const renderScreen = () => {
      const totalMins = subtests.reduce((sum, s) => sum + (s.durasi_menit_default || 15), 0);
      const isHub = !activeTab;

      container.innerHTML = `
        <header class="page-header">
          <div>
            ${!isHub ? `<button type="button" class="btn btn-ghost" id="belajar-hub-back" style="min-height:36px;padding:4px 10px;font-size:13px;margin-bottom:8px;">Kembali ke Menu Belajar</button>` : ''}
            <h1 class="page-title">${isHub ? 'Belajar' : escapeHtml(sectionMeta[activeTab].title)}</h1>
            <p class="page-subtitle">${isHub ? 'Pilih mau mulai dari mana hari ini.' : escapeHtml(sectionMeta[activeTab].subtitle)}</p>
          </div>
        </header>

        ${activeQuiz ? `
          <section class="card" style="border-color: var(--flame); margin-bottom: 14px;">
            <div class="row-between">
              <div>
                <span class="chip chip-flame">Sesi belum selesai</span>
                <h2 style="margin:6px 0 2px;font-size:17px;">${escapeHtml(activeQuiz.title)}</h2>
                <p class="page-subtitle" style="margin:0;">Soal ${activeQuiz.currentIndex + 1} dari ${activeQuiz.items.length}</p>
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
        sessionStorage.removeItem('snbt_belajar_tab');
        renderScreen();
        animateSection();
      });

      const tabRoot = container.querySelector('#belajar-tab-content');
      if (isHub) {
        tabRoot.innerHTML = `
          <div class="hub-grid">
            <button type="button" class="hub-card" data-open-section="latihan">
              <div class="hub-card-left">
                <span class="tile-icon-box" style="width:46px;height:46px;border-radius:14px;">${getIconSvg('pbm', 22)}</span>
                <div class="hub-card-body">
                  <div class="row-wrap" style="gap:8px;">
                    <strong class="hub-card-title">Latihan Soal</strong>
                    <span class="chip chip-primary tabular-nums">${allQuestions.length} soal</span>
                  </div>
                  <p class="hub-card-desc">Belajar santai (langsung bahas), latihan berwaktu, filter Benar/Salah, dan review kesalahan.</p>
                </div>
              </div>
              <span class="hub-card-arrow">${getIconSvg('chevronRight', 20)}</span>
            </button>

            <button type="button" class="hub-card" data-open-section="tryout">
              <div class="hub-card-left">
                <span class="tile-icon-box tone-teal" style="width:46px;height:46px;border-radius:14px;">${getIconSvg('clock', 22)}</span>
                <div class="hub-card-body">
                  <div class="row-wrap" style="gap:8px;">
                    <strong class="hub-card-title">Tryout Simulasi</strong>
                    <span class="chip tabular-nums">${subtests.length} subtest, ${totalMins} mnt</span>
                  </div>
                  <p class="hub-card-desc">Ujian penuh berurutan dengan timer terpisah per subtest dan rincian skor di akhir.</p>
                </div>
              </div>
              <span class="hub-card-arrow">${getIconSvg('chevronRight', 20)}</span>
            </button>

            <button type="button" class="hub-card hub-card-soon" data-open-section="materi">
              <div class="hub-card-left">
                <span class="tile-icon-box tone-amber" style="width:46px;height:46px;border-radius:14px;">${getIconSvg('ppu', 22)}</span>
                <div class="hub-card-body">
                  <div class="row-wrap" style="gap:8px;">
                    <strong class="hub-card-title">Materi Video</strong>
                    <span class="chip chip-flame">Coming Soon</span>
                  </div>
                  <p class="hub-card-desc">Daftar video YouTube per subtest sedang disiapkan. Sementara kamu bisa isi link video sendiri.</p>
                </div>
              </div>
              <span class="hub-card-arrow">${getIconSvg('chevronRight', 20)}</span>
            </button>
          </div>
        `;

        tabRoot.querySelectorAll('[data-open-section]').forEach((btn) => {
          btn.addEventListener('click', () => {
            activeTab = btn.dataset.openSection;
            sessionStorage.setItem('snbt_belajar_tab', activeTab);
            renderScreen();
            animateSection();
          });
        });
      } else if (activeTab === 'latihan') {
        renderLatihanTab(tabRoot, subtests, allQuestions, reviewIds, subtestNameMap, navigate);
      } else if (activeTab === 'tryout') {
        renderTryoutTab(tabRoot, subtests, allQuestions, navigate);
      } else {
        tabRoot.innerHTML = `<div class="reminder-banner" role="status"><strong>Coming Soon:</strong> Koleksi video materi pilihan masih disiapkan. Kamu tetap bisa membuka topik di bawah untuk menulis catatan atau menempel link YouTube sendiri.</div><div id="materi-inner-root"></div>`;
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
  tabRoot.innerHTML = `
    <section class="card stack-md" aria-labelledby="latihan-heading">
      <div class="row-between">
        <div>
          <h2 id="latihan-heading" style="margin:0;font-size:18px;">Latihan Fokus</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Satu soal per layar, opsi diacak setiap sesi.</p>
        </div>
        <span class="chip chip-primary tabular-nums" id="available-count-chip">0 soal tersedia</span>
      </div>

      <div class="form-group">
        <label class="form-label" for="latihan-subtest">Subtest</label>
        <select id="latihan-subtest" class="select">
          <option value="all">Semua Subtest (Campuran)</option>
          ${subtests.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.nama)}</option>`).join('')}
        </select>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label" for="latihan-topik">Topik (opsional)</label>
          <select id="latihan-topik" class="select">
            <option value="all">Semua Topik</option>
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="latihan-tingkat">Tingkat</label>
          <select id="latihan-tingkat" class="select">
            <option value="all">Semua Tingkat</option>
            <option value="mudah">Mudah</option>
            <option value="sedang">Sedang</option>
            <option value="sulit">Sulit</option>
          </select>
        </div>
      </div>

      <div class="grid-2">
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

        <div class="form-group">
          <label class="form-label" for="latihan-jumlah">Jumlah Soal</label>
          <select id="latihan-jumlah" class="select">
            <option value="5">5 soal</option>
            <option value="10" selected>10 soal</option>
            <option value="15">15 soal</option>
            <option value="20">20 soal</option>
            <option value="999">Semua yang cocok</option>
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="latihan-mode">Mode Belajar</label>
          <select id="latihan-mode" class="select">
            <option value="belajar_santai" selected>Belajar Santai (langsung bahas tiap soal, tanpa timer)</option>
            <option value="latihan">Latihan Fokus (pembahasan di akhir)</option>
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="latihan-timer">Timer (opsional)</label>
          <select id="latihan-timer" class="select">
            <option value="0">Tanpa batas waktu</option>
            <option value="5">5 menit</option>
            <option value="10">10 menit</option>
            <option value="15">15 menit</option>
            <option value="25">25 menit</option>
            <option value="42">42 menit</option>
          </select>
        </div>
      </div>

      <button type="button" class="btn btn-primary btn-full" id="start-latihan-btn">Mulai Latihan</button>
    </section>

    <section class="card stack-sm" aria-labelledby="review-heading" style="margin-top:12px;">
      <div class="row-between">
        <div>
          <h2 id="review-heading" style="margin:0;font-size:18px;">Review Kesalahan</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Latihan ulang soal yang pernah salah atau kamu tandai ragu-ragu.</p>
        </div>
        <span class="chip ${reviewIds.length > 0 ? 'chip-flame' : ''} tabular-nums">${reviewIds.length} soal</span>
      </div>
      ${reviewIds.length > 0
        ? `<button type="button" class="btn btn-flame btn-full" id="start-review-btn">Mulai Review Kesalahan (${reviewIds.length} soal)</button>`
        : `<p class="form-hint" style="margin:4px 0 0;">Belum ada soal salah atau ragu-ragu. Selesaikan latihan dulu untuk mengumpulkan soal review.</p>`
      }
    </section>
  `;

  const subtestSelect = tabRoot.querySelector('#latihan-subtest');
  const topikSelect = tabRoot.querySelector('#latihan-topik');
  const tingkatSelect = tabRoot.querySelector('#latihan-tingkat');
  const tipeSelect = tabRoot.querySelector('#latihan-tipe');
  const jumlahSelect = tabRoot.querySelector('#latihan-jumlah');
  const modeSelect = tabRoot.querySelector('#latihan-mode');
  const timerSelect = tabRoot.querySelector('#latihan-timer');
  const countChip = tabRoot.querySelector('#available-count-chip');
  const startBtn = tabRoot.querySelector('#start-latihan-btn');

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

  const refreshCount = () => {
    const filtered = getFilteredQuestions();
    countChip.textContent = `${filtered.length} soal tersedia`;
    startBtn.disabled = filtered.length === 0;
  };

  subtestSelect.addEventListener('change', () => {
    populateTopics();
    refreshCount();
  });
  topikSelect.addEventListener('change', refreshCount);
  tingkatSelect.addEventListener('change', refreshCount);
  tipeSelect.addEventListener('change', refreshCount);
  populateTopics();
  refreshCount();

  startBtn.addEventListener('click', async () => {
    const pool = getFilteredQuestions();
    if (pool.length === 0) {
      showToast('Tidak ada soal yang cocok dengan filter.');
      return;
    }
    const requested = Number(jumlahSelect.value);
    const picked = shuffleArray(pool).slice(0, Math.min(requested, pool.length));
    const subVal = subtestSelect.value;
    const isSantai = modeSelect?.value === 'belajar_santai';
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
      subtestId: 'review'
    });
    await saveActiveQuiz(payload);
    navigate('#quiz');
  });
}

function renderTryoutTab(tabRoot, subtests, allQuestions, navigate) {
  const stageInfos = subtests.map((s) => {
    const available = allQuestions.filter((q) => q.subtest === s.id).length;
    const used = Math.min(s.jumlah_soal_default || available, available);
    return { ...s, available, used };
  }).filter((s) => s.used > 0);

  const totalUsed = stageInfos.reduce((sum, s) => sum + s.used, 0);
  const totalMins = stageInfos.reduce((sum, s) => sum + (s.durasi_menit_default || 15), 0);

  tabRoot.innerHTML = `
    <section class="card stack-md">
      <div>
        <span class="chip chip-primary">Simulasi Ujian Penuh</span>
        <h2 style="margin:8px 0 4px;font-size:19px;">Tryout UTBK-SNBT</h2>
        <p class="page-subtitle" style="margin:0;">
          Subtest dikerjakan berurutan dengan timer terpisah per subtest. Pembahasan baru terbuka setelah seluruh subtest selesai.
        </p>
      </div>

      <div class="grid-2">
        <div class="card-muted">
          <div class="stat-label">Total Subtest</div>
          <div class="stat-value tabular-nums">${stageInfos.length}</div>
          <div class="form-hint tabular-nums">${totalUsed} soal tersedia</div>
        </div>
        <div class="card-muted">
          <div class="stat-label">Total Durasi</div>
          <div class="stat-value tabular-nums">${totalMins} mnt</div>
          <div class="form-hint">Sesuai subtests.json</div>
        </div>
      </div>

      <div class="stack-sm">
        <strong style="font-size:14px;">Urutan Subtest:</strong>
        ${stageInfos.map((s, idx) => `
          <div class="card-muted row-between">
            <div>
              <strong>${idx + 1}. ${escapeHtml(s.nama)}</strong>
              <div class="form-hint tabular-nums">${s.used} soal (target default ${s.jumlah_soal_default})</div>
            </div>
            <span class="chip tabular-nums">${s.durasi_menit_default} menit</span>
          </div>
        `).join('')}
      </div>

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

  const drawList = () => {
    const filtered = selectedSubtest === 'all'
      ? allMateri
      : allMateri.filter((m) => m.subtest === selectedSubtest);

    const selesaiCount = allMateri.filter((m) => m.status === 'selesai').length;

    tabRoot.innerHTML = `
      <section class="stack-md">
        <div class="card stack-sm">
          <div class="row-between">
            <div>
              <h2 style="margin:0;font-size:18px;">Jalur Materi Video</h2>
              <p class="page-subtitle" style="margin:2px 0 0;">Tonton video penjelasan, tulis catatan, lalu latihan soal terkait.</p>
            </div>
            <span class="chip chip-correct tabular-nums">${selesaiCount}/${allMateri.length} selesai</span>
          </div>

          <div class="form-group">
            <label class="form-label" for="materi-filter-subtest">Filter Subtest</label>
            <select id="materi-filter-subtest" class="select">
              <option value="all">Semua Subtest (${allMateri.length})</option>
              ${subtests.map((s) => `<option value="${escapeHtml(s.id)}" ${selectedSubtest === s.id ? 'selected' : ''}>${escapeHtml(s.nama)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="stack-sm">
          ${filtered.map((m) => {
            const hasVideo = Boolean((m.youtube_video_id || '').trim());
            const meta = getSubtestMeta(m.subtest, subtestNameMap.get(m.subtest));
            const statusClass = m.status === 'selesai' ? 'chip-correct' : m.status === 'sedang' ? 'chip-flame' : '';
            const statusLabel = m.status === 'selesai' ? 'Selesai' : m.status === 'sedang' ? 'Sedang' : 'Belum';
            return `
              <button type="button" class="card stack-sm" data-materi-id="${escapeHtml(m.id)}" style="text-align:left;cursor:pointer;width:100%;">
                <div class="row-between">
                  <div class="row-wrap" style="gap:8px;">
                    <span class="tile-icon-box tone-${meta.tone}" style="width:30px;height:30px;border-radius:8px;">${getIconSvg(meta.icon, 16)}</span>
                    <span class="chip chip-primary">${escapeHtml(meta.short)}</span>
                  </div>
                  <span class="chip ${statusClass}">${statusLabel}</span>
                </div>
                <strong style="font-size:15px;line-height:1.35;">${escapeHtml(m.judul)}</strong>
                <div class="row-between">
                  <span class="form-hint" style="font-size:12px;">${hasVideo ? `Video siap (${escapeHtml(m.youtube_video_id)})` : 'Video belum diisi (isi video ID)'}</span>
                  ${getIconSvg('chevronRight', 16)}
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </section>
    `;

    tabRoot.querySelector('#materi-filter-subtest').addEventListener('change', (e) => {
      selectedSubtest = e.target.value;
      drawList();
    });

    tabRoot.querySelectorAll('[data-materi-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sessionStorage.setItem('snbt_belajar_tab', 'materi');
        navigate(`#materi/${btn.dataset.materiId}`);
      });
    });
  };

  drawList();
}
