import { getAttemptsBySession, getSessionById, updateSession } from '../db/database.js';
import { analyzeSessionLayerA, formatAnswerForDisplay } from '../domain/quizEngine.js';
import { requestAiDebrief } from '../services/geminiCoach.js';
import { loadSettings } from '../state/settings.js';
import { escapeHtml, formatDuration, renderEmptyState, renderErrorState, renderLoadingSkeleton, showToast } from './components.js';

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

      container.innerHTML = `
        <header class="page-header">
          <div>
            <span class="chip chip-primary">Bedah Sesi</span>
            <h1 class="page-title" style="margin-top:6px;">${escapeHtml(session.title)}</h1>
            <p class="page-subtitle">Ringkasan performa dan evaluasi jawaban langkah demi langkah.</p>
          </div>
        </header>

        <section class="card stack-md">
          <div class="grid-2">
            <div class="card-muted">
              <div class="stat-label">Skor Benar</div>
              <div class="stat-value tabular-nums">${analysis.correctCount} / ${analysis.totalQuestions}</div>
              <div class="stat-label tabular-nums">Akurasi ${analysis.accuracyPercent}%</div>
            </div>
            <div class="card-muted">
              <div class="stat-label">Waktu Belajar</div>
              <div class="stat-value tabular-nums">${formatDuration(analysis.totalTimeSec)}</div>
              <div class="stat-label tabular-nums">Rata-rata ${analysis.avgTimeSec} dtk/soal</div>
            </div>
          </div>
          <div class="row-between">
            <span class="chip chip-flame tabular-nums">+${session.xpEarned || 0} XP diraih</span>
            ${analysis.weakestTopic
              ? `<span class="chip chip-wrong">Topik terlemah: ${escapeHtml(analysis.weakestTopic.topik)} (${analysis.weakestTopic.accuracy}%)</span>`
              : `<span class="chip chip-correct">Semua topik tuntas 100%!</span>`
            }
          </div>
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
      container.querySelector('#goto-settings-key-btn')?.addEventListener('click', () => navigate('#pengaturan'));
      container.querySelector('#back-to-belajar-btn').addEventListener('click', () => navigate('#belajar'));
      container.querySelector('#back-to-home-btn').addEventListener('click', () => navigate('#home'));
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
      ${att.teks_stimulus ? `<div class="stimulus-box" style="margin-bottom:4px;">${escapeHtml(att.teks_stimulus)}</div>` : ''}
      ${att.gambar ? `<div class="question-image-wrap"><img src="${escapeHtml(att.gambar)}" alt="Ilustrasi soal" class="question-image" loading="lazy"></div>` : ''}
      <p style="margin:0;font-weight:600;">${indexNum}. ${escapeHtml(att.soal)}</p>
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
                    <td class="bs-stmt-cell">${escapeHtml(stmt)}</td>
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
          <div><strong>Jawabanmu:</strong> <span style="color:${att.isCorrect ? 'var(--correct)' : 'var(--wrong)'};">${escapeHtml(formatAnswerForDisplay(att.userAnswer))}</span></div>
          <div><strong>Kunci jawaban:</strong> <span style="color:var(--correct);">${escapeHtml(formatAnswerForDisplay(att.correctAnswer))}</span></div>
        </div>
      `}
      <div class="pembahasan-box">
        <strong>Pembahasan:</strong><br>
        ${escapeHtml(att.pembahasan || 'Belum ada pembahasan.')}
      </div>
    </article>
  `;
}
