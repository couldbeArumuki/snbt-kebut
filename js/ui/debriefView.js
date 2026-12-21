import { getAllQuestions, getAttemptsBySession, getSessionById, saveActiveQuiz, updateSession } from '../db/database.js';
import { analyzeSessionLayerA, buildQuizSessionPayload, formatAnswerForDisplay, shuffleArray } from '../domain/quizEngine.js';
import { requestAiDebrief } from '../services/geminiCoach.js';
import { loadSettings } from '../state/settings.js';
import { escapeHtml, renderMathTextHtml, sanitizeMediaUrl, formatDuration, renderEmptyState, renderErrorState, renderLoadingSkeleton, showToast } from './components.js';
import { getIconSvg } from './icons.js';

function formatAiTextToHtml(text) {
  const safe = escapeHtml(text || '');
  return safe
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 10px;line-height:1.6;">${block.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export async function renderDebriefView(container, sessionId, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const [session, attempts] = await Promise.all([
      getSessionById(sessionId),
      getAttemptsBySession(sessionId)
    ]);

    if (!session || attempts.length === 0) {
      container.innerHTML = renderEmptyState({
        title: 'Data sesi tidak ditemukan',
        description: 'Sesi ini mungkin sudah terhapus atau belum tersimpan.',
        actionLabel: 'Kembali ke Belajar',
        actionId: 'back-belajar-btn'
      });
      container.querySelector('#back-belajar-btn')?.addEventListener('click', () => navigate('#belajar'));
      return;
    }

    const analysis = analyzeSessionLayerA(session, attempts);
    let aiLoading = false;
    let aiError = '';

    const draw = () => {
      const settings = loadSettings();
      const hasKey = Boolean((settings.geminiApiKey || '').trim());
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      const cachedAi = session.aiDebrief;

      let layerBBodyHtml = '';
      if (aiLoading) {
        layerBBodyHtml = `
          <div class="skeleton-page" aria-busy="true" aria-label="Menghubungi AI Coach">
            <div class="skeleton" style="height:18px;width:60%;"></div>
            <div class="skeleton" style="height:84px;width:100%;"></div>
          </div>
        `;
      } else if (cachedAi && cachedAi.text) {
        const savedDate = new Date(cachedAi.generatedAt || Date.now()).toLocaleString('id-ID');
        layerBBodyHtml = `
          <div class="row-between" style="margin-bottom:8px;">
            <span class="chip chip-correct">Tersimpan offline</span>
            <span class="form-hint">${escapeHtml(cachedAi.model || '')} - ${escapeHtml(savedDate)}</span>
          </div>
          ${aiError ? `<div class="card-muted" style="border-color:var(--wrong-border);color:var(--wrong);margin-bottom:10px;font-size:13px;">${escapeHtml(aiError)}</div>` : ''}
          <div class="card-muted" style="font-size:14px;">
            ${formatAiTextToHtml(cachedAi.text)}
          </div>
          ${hasKey && isOnline ? `<button type="button" class="btn btn-secondary" id="refresh-ai-btn">Minta Analisis Ulang</button>` : ''}
        `;
      } else {
        let statusHint = '';
        if (!hasKey) {
          statusHint = 'API key Gemini belum diisi. Analisis offline (Layer A) tetap lengkap, dan kamu bisa isi key di Pengaturan kapan saja untuk mengaktifkan AI Coach.';
        } else if (!isOnline) {
          statusHint = 'Kamu sedang offline. AI Coach butuh internet, sedangkan Bedah Sesi Layer A di atas tetap bisa dipakai penuh.';
        } else {
          statusHint = 'Kirim ringkasan kesalahan & waktu pengerjaan ke Gemini untuk diagnosis pola error dan trik pengerjaan.';
        }

        layerBBodyHtml = `
          ${aiError ? `<div class="card-muted" style="border-color:var(--wrong-border);color:var(--wrong);font-size:14px;">${escapeHtml(aiError)}</div>` : ''}
          <p class="page-subtitle" style="margin:0;">${escapeHtml(statusHint)}</p>
          <div class="row-wrap">
            ${hasKey
              ? `<button type="button" class="btn btn-primary" id="run-ai-btn" ${!isOnline ? 'disabled' : ''}>Minta Analisis AI Coach</button>`
              : `<button type="button" class="btn btn-secondary" id="goto-settings-key-btn">Isi API Key di Pengaturan</button>`
            }
          </div>
        `;
      }

      const scoreRadius = 36;
      const scoreCirc = 2 * Math.PI * scoreRadius;
      const scoreOffset = scoreCirc * (1 - analysis.accuracyPercent / 100);
      const verdictColor = analysis.accuracyPercent >= 80
        ? 'var(--correct-border)'
        : analysis.accuracyPercent >= 55
          ? 'var(--primary)'
          : 'var(--flame-solid)';
      const verdictTitle = analysis.accuracyPercent >= 80
        ? 'Mantap sekali!'
        : analysis.accuracyPercent >= 55
          ? 'Progres bagus!'
          : 'Yuk evaluasi & coba lagi';
      const verdictDesc = analysis.accuracyPercent >= 80
        ? 'Pertahankan ritme pengerjaanmu dan jaga ketelitian.'
        : analysis.weakestTopic
          ? `Fokus berikutnya: perkuat topik ${analysis.weakestTopic.topik}.`
          : 'Pelajari pembahasan di bawah untuk meningkatkan akurasi.';

      container.innerHTML = `
        <header class="page-header">
          <div>
            <button type="button" class="back-link" id="debrief-back-belajar">${getIconSvg('chevronLeft', 18)}<span>Belajar</span></button>
            <h1 class="page-title">${escapeHtml(session.title)}</h1>
            <div class="meta-line tabular-nums" style="margin-top:4px;">
              <span>Bedah Sesi</span>
              <span class="meta-dot" aria-hidden="true">·</span>
              <span>${formatDuration(analysis.totalTimeSec)}</span>
              <span class="meta-dot" aria-hidden="true">·</span>
              <span style="color:var(--flame);font-weight:700;">+${session.xpEarned || 0} XP</span>
            </div>
            ${session.xpNote ? `<div class="form-hint" style="margin-top:4px;">${escapeHtml(session.xpNote)}</div>` : ''}
          </div>
        </header>

        <section class="hero-card stack-md">
          <div class="debrief-hero-row">
            <div class="debrief-ring-wrap" aria-label="Skor akurasi ${analysis.accuracyPercent}%">
              <svg class="debrief-ring-svg" viewBox="0 0 92 92">
                <circle class="ring-track" cx="46" cy="46" r="${scoreRadius}"></circle>
                <circle
                  fill="none"
                  stroke="${verdictColor}"
                  stroke-width="8"
                  stroke-linecap="round"
                  cx="46"
                  cy="46"
                  r="${scoreRadius}"
                  stroke-dasharray="${scoreCirc.toFixed(2)}"
                  stroke-dashoffset="${scoreOffset.toFixed(2)}"
                ></circle>
              </svg>
              <span class="debrief-ring-label tabular-nums">${analysis.accuracyPercent}%</span>
            </div>
            <div class="debrief-hero-copy">
              <h2 style="margin:0;font-size:20px;letter-spacing:-0.02em;">${verdictTitle}</h2>
              <p class="page-subtitle" style="margin:4px 0 0;">${escapeHtml(verdictDesc)}</p>
              <div class="meta-line tabular-nums" style="margin-top:8px;">
                <strong style="color:var(--text);">${analysis.correctCount}/${analysis.totalQuestions} benar</strong>
                <span class="meta-dot" aria-hidden="true">·</span>
                <span>Rata-rata ${analysis.avgTimeSec} dtk/soal</span>
              </div>
            </div>
          </div>
          ${analysis.wrongAttempts.length > 0 ? `
            <div class="row-wrap">
              <button type="button" class="btn btn-flame" id="retry-wrong-btn" style="flex:1;">
                ${getIconSvg('rotateCcw', 16)}
                <span>Ulangi ${analysis.wrongAttempts.length} Soal Salah</span>
              </button>
              <button type="button" class="btn btn-primary" id="top-back-belajar-btn" style="flex:1;">Latihan Lagi</button>
            </div>
          ` : ''}
        </section>

        ${Array.isArray(session.subtestBreakdown) && session.subtestBreakdown.length > 0 ? `
          <section class="card stack-sm" style="margin-top:12px;">
            <h2 style="margin:0;font-size:17px;">Rincian Skor per Subtest (Tryout)</h2>
            ${session.subtestBreakdown.map((sb) => `
              <div class="card-muted breakdown-row">
                <div class="breakdown-info">
                  <strong>${escapeHtml(sb.nama)}</strong>
                  <div class="form-hint tabular-nums">${sb.correct}/${sb.total} benar, waktu ${formatDuration(sb.timeSeconds || 0)}</div>
                </div>
                <span class="chip ${sb.accuracyPercent >= 70 ? 'chip-correct' : 'chip-wrong'} tabular-nums">${sb.accuracyPercent}%</span>
              </div>
            `).join('')}
          </section>
        ` : ''}

        ${analysis.slowQuestions.length > 0 ? `
          <section class="card stack-sm" style="margin-top:12px;">
            <h2 style="margin:0;font-size:17px;">Peringatan Manajemen Waktu</h2>
            <p class="page-subtitle" style="margin:0;">Soal dengan durasi lebih dari 2x rata-rata sesi (${analysis.avgTimeSec} dtk):</p>
            ${analysis.slowQuestions.map((sq) => `
              <div class="card-muted breakdown-row">
                <div class="breakdown-info">
                  <strong>${escapeHtml(sq.topik)}</strong>
                  <div class="form-hint">${escapeHtml(sq.message)} (${sq.timeSpentSec} dtk)</div>
                </div>
                <span class="chip ${sq.isCorrect ? 'chip-correct' : 'chip-wrong'}">${sq.isCorrect ? 'Benar' : 'Salah'}</span>
              </div>
            `).join('')}
          </section>
        ` : ''}

        <section class="card stack-sm" style="margin-top:12px;">
          <h2 style="margin:0;font-size:17px;">Akurasi per Topik</h2>
          ${analysis.topicBreakdown.map((tb) => `
            <div class="card-muted breakdown-row">
              <div class="breakdown-info">
                <strong>${escapeHtml(tb.topik)}</strong>
                <div class="form-hint tabular-nums">${tb.correct}/${tb.total} benar, rata-rata ${tb.avgSec} dtk</div>
              </div>
              <span class="chip ${tb.accuracy >= 70 ? 'chip-correct' : 'chip-wrong'} tabular-nums">${tb.accuracy}%</span>
            </div>
          `).join('')}
        </section>

        <section class="card stack-sm" style="margin-top:12px;" aria-labelledby="ai-coach-heading">
          <div class="row-between">
            <h2 id="ai-coach-heading" style="margin:0;font-size:17px;">AI Coach (Layer B, Opsional)</h2>
            <span class="chip">Gemini API</span>
          </div>
          ${layerBBodyHtml}
        </section>

        <section class="stack-sm" style="margin-top:16px;">
          <div class="row-between">
            <h2 class="section-title" style="margin:0;">Pembahasan Soal Salah (${analysis.wrongAttempts.length})</h2>
            <button type="button" class="btn btn-ghost" id="toggle-all-btn" style="padding:6px 12px;">Lihat Semua Soal</button>
          </div>

          <div id="attempts-list" class="stack-sm">
            ${analysis.wrongAttempts.length === 0
              ? `<div class="card"><p style="margin:0;">Tidak ada jawaban salah di sesi ini. Klik "Lihat Semua Soal" jika ingin meninjau pembahasan.</p></div>`
              : analysis.wrongAttempts.map((att, idx) => renderAttemptCard(att, idx + 1)).join('')
            }
          </div>
        </section>

        <div class="row-wrap" style="margin-top:16px;">
          <button type="button" class="btn btn-primary" id="back-to-belajar-btn" style="flex:1;">Latihan Lagi</button>
          <button type="button" class="btn btn-secondary" id="back-to-home-btn" style="flex:1;">Ke Home</button>
        </div>
      `;

      let showingAll = false;
      const toggleBtn = container.querySelector('#toggle-all-btn');
      const listEl = container.querySelector('#attempts-list');
      toggleBtn.addEventListener('click', () => {
        showingAll = !showingAll;
        toggleBtn.textContent = showingAll ? 'Hanya Soal Salah' : 'Lihat Semua Soal';
        const itemsToShow = showingAll ? attempts : analysis.wrongAttempts;
        if (itemsToShow.length === 0) {
          listEl.innerHTML = `<div class="card"><p style="margin:0;">Tidak ada jawaban salah di sesi ini.</p></div>`;
        } else {
          listEl.innerHTML = itemsToShow.map((att, idx) => renderAttemptCard(att, idx + 1)).join('');
        }
      });

      const triggerAi = async () => {
        aiLoading = true;
        aiError = '';
        draw();
        try {
          const result = await requestAiDebrief({
            apiKey: settings.geminiApiKey,
            session,
            attempts,
            layerA: analysis
          });
          session.aiDebrief = result;
          await updateSession(session);
          showToast('Analisis AI Coach tersimpan untuk dibaca offline.');
        } catch (err) {
          aiError = err.message || 'Gagal menghubungi AI Coach. Layer A tetap tersedia penuh.';
        } finally {
          aiLoading = false;
          draw();
        }
      };

      container.querySelector('#run-ai-btn')?.addEventListener('click', triggerAi);
      container.querySelector('#refresh-ai-btn')?.addEventListener('click', triggerAi);
      container.querySelector('#goto-settings-key-btn')?.addEventListener('click', () => navigate('#pengaturan/apikey'));
      container.querySelector('#debrief-back-belajar')?.addEventListener('click', () => navigate('#belajar'));
      container.querySelector('#top-back-belajar-btn')?.addEventListener('click', () => navigate('#belajar'));
      container.querySelector('#back-to-belajar-btn').addEventListener('click', () => navigate('#belajar'));
      container.querySelector('#back-to-home-btn').addEventListener('click', () => navigate('#home'));

      container.querySelector('#retry-wrong-btn')?.addEventListener('click', async () => {
        const wrongIds = new Set(analysis.wrongAttempts.map((a) => a.questionId));
        const allQuestions = await getAllQuestions();
        const pool = allQuestions.filter((q) => wrongIds.has(q.id));
        if (pool.length === 0) {
          showToast('Soal tidak ditemukan di bank lokal.');
          return;
        }
        const payload = buildQuizSessionPayload({
          mode: 'review',
          title: `Ulangi Salah: ${session.title}`,
          questions: shuffleArray(pool),
          timerMinutes: 0,
          subtestId: session.subtestId || 'review',
          instantFeedback: true
        });
        await saveActiveQuiz(payload);
        navigate('#quiz');
      });
    };

    draw();
  } catch (err) {
    container.innerHTML = renderErrorState({
      title: 'Gagal memuat Bedah Sesi',
      message: err.message || 'Coba muat ulang halaman.',
      retryId: 'retry-debrief-btn'
    });
    container.querySelector('#retry-debrief-btn')?.addEventListener('click', () => renderDebriefView(container, sessionId, navigate));
  }
}

function renderAttemptCard(att, indexNum) {
  const sec = Math.round((att.timeSpentMs || 0) / 1000);
  return `
    <article class="card stack-sm">
      <div class="row-between">
        <div class="row-wrap">
          <span class="chip ${att.isCorrect ? 'chip-correct' : 'chip-wrong'}">${att.isCorrect ? 'Benar' : 'Salah'}</span>
          <span class="chip">${escapeHtml(att.topik)}</span>
          ${att.contoh ? `<span class="chip chip-flame">Soal contoh</span>` : ''}
        </div>
        <span class="form-hint tabular-nums">${sec} dtk</span>
      </div>
      ${att.teks_stimulus ? `<div class="stimulus-box" style="margin-bottom:4px;">${renderMathTextHtml(att.teks_stimulus)}</div>` : ''}
      ${(() => {
        const safeImg = sanitizeMediaUrl(att.gambar);
        return safeImg ? `<div class="question-image-wrap"><img src="${escapeHtml(safeImg)}" alt="Ilustrasi soal" class="question-image" loading="lazy"></div>` : '';
      })()}
      <p style="margin:0;font-weight:600;">${indexNum}. ${renderMathTextHtml(att.soal)}</p>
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
        <div class="card-muted stack-sm" style="font-size:14px;">
          <div><strong>Jawabanmu:</strong> <span style="color:${att.isCorrect ? 'var(--correct)' : 'var(--wrong)'};">${renderMathTextHtml(formatAnswerForDisplay(att.userAnswer))}</span></div>
          <div><strong>Kunci jawaban:</strong> <span style="color:var(--correct);">${renderMathTextHtml(formatAnswerForDisplay(att.correctAnswer))}</span></div>
        </div>
      `}
      <div class="pembahasan-box">
        <strong>Pembahasan:</strong><br>
        ${renderMathTextHtml(att.pembahasan || 'Belum ada pembahasan.')}
      </div>
    </article>
  `;
}
