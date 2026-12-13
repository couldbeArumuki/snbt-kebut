import {
  getAllAttempts,
  getAllDailyActivity,
  getAllSessions,
  getProfile,
  getSubtests
} from '../db/database.js';
import {
  BADGE_DEFINITIONS,
  buildHeatmapWeeks,
  buildWeeklyStudyMinutes,
  computeTopicStats
} from '../domain/motivation.js';
import { escapeHtml, formatDuration, renderEmptyState, renderErrorState, renderLoadingSkeleton } from './components.js';

function renderWeeklyMinutesSvg(weeksData) {
  const maxVal = Math.max(10, ...weeksData.map((w) => w.minutes));
  const width = 320;
  const height = 118;
  const barWidth = 30;
  const gap = 18;

  const bars = weeksData.map((w, i) => {
    const x = 14 + i * (barWidth + gap);
    const barH = Math.max(4, Math.round((w.minutes / maxVal) * 72));
    const y = 84 - barH;
    return `
      <g>
        <rect x="${x}" y="${y}" width="${barWidth}" height="${barH}" rx="4" fill="var(--primary)"></rect>
        <text x="${x + barWidth / 2}" y="${y - 4}" text-anchor="middle" font-size="10" fill="var(--text-muted)">${w.minutes}m</text>
        <text x="${x + barWidth / 2}" y="104" text-anchor="middle" font-size="10" fill="var(--text-muted)">${escapeHtml(w.label)}</text>
      </g>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Grafik waktu belajar mingguan dalam menit">
      <line x1="10" y1="85" x2="${width - 10}" y2="85" stroke="var(--border)" stroke-width="1"></line>
      ${bars}
    </svg>
  `;
}

function renderScoreTrendSvg(recentSessions) {
  if (recentSessions.length < 2) {
    return `<p class="form-hint" style="margin:0;">Minimal 2 sesi selesai untuk menampilkan grafik tren skor.</p>`;
  }
  const ordered = [...recentSessions].slice(0, 10).reverse();
  const width = 320;
  const height = 100;
  const padX = 16;
  const padY = 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = ordered.map((s, idx) => {
    const x = padX + (idx / Math.max(1, ordered.length - 1)) * innerW;
    const y = padY + (1 - (s.accuracyPercent || 0) / 100) * innerH;
    return { x: Math.round(x), y: Math.round(y), acc: s.accuracyPercent || 0 };
  });

  const polylinePts = points.map((p) => `${p.x},${p.y}`).join(' ');

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Grafik tren akurasi sesi terakhir">
      <line x1="${padX}" y1="${padY}" x2="${width - padX}" y2="${padY}" stroke="var(--border)" stroke-dasharray="3 3"></line>
      <line x1="${padX}" y1="${padY + innerH / 2}" x2="${width - padX}" y2="${padY + innerH / 2}" stroke="var(--border)" stroke-dasharray="3 3"></line>
      <line x1="${padX}" y1="${padY + innerH}" x2="${width - padX}" y2="${padY + innerH}" stroke="var(--border)"></line>
      <polyline fill="none" stroke="var(--primary)" stroke-width="2.5" points="${polylinePts}"></polyline>
      ${points.map((p) => `
        <circle cx="${p.x}" cy="${p.y}" r="4" fill="var(--flame)"></circle>
        <text x="${p.x}" y="${Math.max(10, p.y - 7)}" text-anchor="middle" font-size="9" fill="var(--text-muted)">${p.acc}%</text>
      `).join('')}
    </svg>
  `;
}

export async function renderStatistikView(container, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const [sessions, attempts, subtests, dailyList, profile] = await Promise.all([
      getAllSessions(),
      getAllAttempts(),
      getSubtests(),
      getAllDailyActivity(),
      getProfile()
    ]);

    const heatmapCells = buildHeatmapWeeks(dailyList, 16);
    const weeklyMinutes = buildWeeklyStudyMinutes(dailyList, 6);
    const unlockedSet = new Set(profile?.unlockedBadges || []);

    if (sessions.length === 0 && dailyList.length === 0) {
      container.innerHTML = `
        <header class="page-header">
          <div>
            <h1 class="page-title">Statistik</h1>
            <p class="page-subtitle">Pantau streak, lencana, dan akurasi belajarmu.</p>
          </div>
        </header>
        ${renderEmptyState({
          title: 'Belum ada data statistik',
          description: 'Selesaikan minimal satu sesi latihan atau materi untuk mulai melihat heatmap, grafik, dan lencana.',
          actionLabel: 'Mulai Latihan',
          actionId: 'stats-start-btn'
        })}
      `;
      container.querySelector('#stats-start-btn')?.addEventListener('click', () => navigate('#belajar'));
      return;
    }

    const totalAnswered = attempts.length;
    const totalCorrect = attempts.filter((a) => a.isCorrect).length;
    const overallAccuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;
    const totalStudySec = sessions.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);

    const subtestMap = new Map(subtests.map((s) => [s.id, s.nama]));
    const bySubtest = new Map();
    for (const att of attempts) {
      const cur = bySubtest.get(att.subtest) || { total: 0, correct: 0 };
      cur.total += 1;
      if (att.isCorrect) cur.correct += 1;
      bySubtest.set(att.subtest, cur);
    }

    const topicStats = computeTopicStats(attempts).sort((a, b) => a.accuracy - b.accuracy);
    let selectedHeatmapIdx = heatmapCells.length - 1;

    container.innerHTML = `
      <header class="page-header">
        <div>
          <h1 class="page-title">Statistik</h1>
          <p class="page-subtitle">Aktivitas 16 minggu, lencana, dan analisis topik.</p>
        </div>
      </header>

      <section class="grid-2">
        <div class="card stack-sm">
          <div class="stat-label">Total Soal Dikerjakan</div>
          <div class="stat-value tabular-nums">${totalAnswered}</div>
          <div class="form-hint tabular-nums">${sessions.length} sesi selesai</div>
        </div>
        <div class="card stack-sm">
          <div class="stat-label">Akurasi Keseluruhan</div>
          <div class="stat-value tabular-nums">${overallAccuracy}%</div>
          <div class="form-hint tabular-nums">Waktu total ${formatDuration(totalStudySec)}</div>
        </div>
      </section>

      <section class="card stack-sm" style="margin-top:12px;">
        <div class="row-between">
          <div>
            <h2 style="margin:0;font-size:17px;">Heatmap Aktivitas (16 Minggu)</h2>
            <p class="page-subtitle" style="margin:2px 0 0;">Ketuk kotak hari untuk melihat detail aktivitas.</p>
          </div>
        </div>
        <div class="heatmap-scroll">
          <div class="heatmap-grid" id="heatmap-grid" role="grid" aria-label="Kalender aktivitas 16 minggu terakhir">
            ${heatmapCells.map((cell, idx) => `
              <button
                type="button"
                class="heatmap-cell lvl-${cell.level} ${idx === selectedHeatmapIdx ? 'selected' : ''}"
                data-cell-idx="${idx}"
                aria-label="${escapeHtml(cell.date)}: ${cell.questionsAnswered} soal, ${cell.materiFinished} materi"
              ></button>
            `).join('')}
          </div>
        </div>
        <div id="heatmap-detail" class="card-muted" style="font-size:13px;"></div>
      </section>

      <section class="card stack-sm" style="margin-top:12px;">
        <h2 style="margin:0;font-size:17px;">Waktu Belajar per Minggu</h2>
        ${renderWeeklyMinutesSvg(weeklyMinutes)}
      </section>

      <section class="card stack-sm" style="margin-top:12px;">
        <h2 style="margin:0;font-size:17px;">Tren Akurasi Sesi</h2>
        ${renderScoreTrendSvg(sessions)}
      </section>

      <section class="card stack-sm" style="margin-top:12px;">
        <div class="row-between">
          <h2 style="margin:0;font-size:17px;">Lencana Pencapaian</h2>
          <span class="chip chip-flame tabular-nums">${unlockedSet.size}/${BADGE_DEFINITIONS.length}</span>
        </div>
        <div class="badge-grid">
          ${BADGE_DEFINITIONS.map((b) => {
            const isUnlocked = unlockedSet.has(b.id);
            return `
              <div class="badge-card ${isUnlocked ? 'unlocked' : 'locked'}">
                <div class="row-between">
                  <strong style="font-size:14px;">${escapeHtml(b.nama)}</strong>
                  <span class="chip ${isUnlocked ? 'chip-flame' : ''}">${isUnlocked ? 'Diraih' : 'Terkunci'}</span>
                </div>
                <span class="form-hint" style="font-size:12px;">${escapeHtml(b.deskripsi)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      ${bySubtest.size > 0 ? `
        <section class="card stack-sm" style="margin-top:12px;">
          <h2 style="margin:0;font-size:17px;">Akurasi per Subtest</h2>
          ${[...bySubtest.entries()].map(([subId, stat]) => {
            const acc = Math.round((stat.correct / stat.total) * 100);
            return `
              <div class="bar-row">
                <div class="breakdown-row" style="font-size:14px;">
                  <strong class="breakdown-info">${escapeHtml(subtestMap.get(subId) || subId)}</strong>
                  <span class="tabular-nums" style="white-space:nowrap;">${stat.correct}/${stat.total} (${acc}%)</span>
                </div>
                <div class="bar-track"><div class="bar-fill ${acc >= 75 ? 'good' : acc < 55 ? 'weak' : ''}" style="width:${acc}%;"></div></div>
              </div>
            `;
          }).join('')}
        </section>
      ` : ''}

      ${topicStats.length > 0 ? `
        <section class="card stack-sm" style="margin-top:12px;">
          <h2 style="margin:0;font-size:17px;">Kekuatan & Kelemahan Topik</h2>
          ${topicStats.map((t) => `
            <div class="bar-row">
              <div class="row-between" style="font-size:13px;">
                <span>${escapeHtml(t.topik)}</span>
                <span class="tabular-nums">${t.correct}/${t.total} (${t.accuracy}%)</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${t.accuracy >= 80 ? 'good' : t.accuracy < 60 ? 'weak' : ''}" style="width:${t.accuracy}%;"></div></div>
            </div>
          `).join('')}
        </section>
      ` : ''}

      <section class="stack-sm" style="margin-top:16px;">
        <h2 class="section-title" style="margin:0;">Riwayat Sesi</h2>
        ${sessions.slice(0, 15).map((ses) => `
          <div class="card breakdown-row">
            <div class="breakdown-info">
              <strong>${escapeHtml(ses.title)}</strong>
              <div class="form-hint tabular-nums">${new Date(ses.startedAt).toLocaleDateString('id-ID')} - ${ses.correctCount}/${ses.totalQuestions} benar (${ses.accuracyPercent}%)</div>
            </div>
            <button type="button" class="btn btn-secondary" data-debrief-id="${escapeHtml(ses.id)}">Bedah</button>
          </div>
        `).join('')}
      </section>
    `;

    const detailEl = container.querySelector('#heatmap-detail');
    const updateHeatmapDetail = (idx) => {
      const cell = heatmapCells[idx];
      if (!cell) return;
      const statusText = cell.freezeUsed
        ? 'Streak Freeze dipakai'
        : (cell.goalMet ? 'Target harian tercapai' : 'Belum capai target');
      detailEl.innerHTML = `
        <div class="row-between">
          <strong>${escapeHtml(cell.date)}</strong>
          <span>${escapeHtml(statusText)}</span>
        </div>
        <div class="form-hint tabular-nums" style="margin-top:4px;">
          ${cell.questionsAnswered} soal dikerjakan, ${cell.materiFinished} materi selesai, ${cell.studyMinutes} menit belajar.
        </div>
      `;
    };

    updateHeatmapDetail(selectedHeatmapIdx);

    container.querySelectorAll('[data-cell-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelector('.heatmap-cell.selected')?.classList.remove('selected');
        btn.classList.add('selected');
        selectedHeatmapIdx = Number(btn.dataset.cellIdx);
        updateHeatmapDetail(selectedHeatmapIdx);
      });
    });

    container.querySelectorAll('[data-debrief-id]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(`#debrief/${btn.dataset.debriefId}`));
    });
  } catch (err) {
    container.innerHTML = renderErrorState({
      title: 'Gagal memuat Statistik',
      message: err.message || 'Coba muat ulang.',
      retryId: 'retry-stats-btn'
    });
    container.querySelector('#retry-stats-btn')?.addEventListener('click', () => renderStatistikView(container, navigate));
  }
}
