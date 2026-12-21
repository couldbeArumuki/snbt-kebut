import {
  getAllAttempts,
  getAllDailyActivity,
  getAllMateri,
  getAllSessions,
  getProfile,
  getSubtests
} from '../db/database.js';
import {
  BADGE_DEFINITIONS,
  TIER_META,
  buildHeatmapWeeks,
  buildWeeklyStudyMinutes,
  computeTopicStats,
  countFixedQuestions
} from '../domain/motivation.js';
import { escapeHtml, formatDuration, renderEmptyState, renderErrorState, renderLoadingSkeleton } from './components.js';
import { getIconSvg } from './icons.js';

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
        <rect x="${x}" y="${y}" width="${barWidth}" height="${barH}" rx="8" fill="var(--primary)" opacity="0.88"></rect>
        <text x="${x + barWidth / 2}" y="${y - 6}" text-anchor="middle" font-size="10" font-weight="600" fill="var(--text-muted)">${w.minutes}m</text>
        <text x="${x + barWidth / 2}" y="104" text-anchor="middle" font-size="10" fill="var(--text-muted)">${escapeHtml(w.label)}</text>
      </g>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Grafik waktu belajar mingguan dalam menit">
      <line x1="10" y1="85" x2="${width - 10}" y2="85" stroke="var(--border-subtle)" stroke-width="1"></line>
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
  const height = 104;
  const padX = 18;
  const padY = 16;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = ordered.map((s, idx) => {
    const x = padX + (idx / Math.max(1, ordered.length - 1)) * innerW;
    const y = padY + (1 - (s.accuracyPercent || 0) / 100) * innerH;
    return { x: Math.round(x), y: Math.round(y), acc: s.accuracyPercent || 0 };
  });

  const polylinePts = points.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPts = `${points[0].x},${padY + innerH} ${polylinePts} ${points[points.length - 1].x},${padY + innerH}`;

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Grafik tren akurasi sesi terakhir">
      <line x1="${padX}" y1="${padY}" x2="${width - padX}" y2="${padY}" stroke="var(--border-subtle)" stroke-dasharray="3 3"></line>
      <line x1="${padX}" y1="${padY + innerH / 2}" x2="${width - padX}" y2="${padY + innerH / 2}" stroke="var(--border-subtle)" stroke-dasharray="3 3"></line>
      <line x1="${padX}" y1="${padY + innerH}" x2="${width - padX}" y2="${padY + innerH}" stroke="var(--border-subtle)"></line>
      <polygon fill="var(--primary)" opacity="0.09" points="${areaPts}"></polygon>
      <polyline fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${polylinePts}"></polyline>
      ${points.map((p) => `
        <circle cx="${p.x}" cy="${p.y}" r="4.5" fill="var(--flame-solid)" stroke="var(--bg)" stroke-width="1.5"></circle>
        <text x="${p.x}" y="${Math.max(11, p.y - 8)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--text-muted)">${p.acc}%</text>
      `).join('')}
    </svg>
  `;
}

function buildPraiseHeroCopy({ unlockedBadges, totalBadges, totalAnswered, materiDoneCount, longestStreak, overallAccuracy }) {
  const earnedCount = unlockedBadges.length;
  let highestTier = null;
  for (const b of unlockedBadges) {
    const meta = TIER_META[b.tier];
    if (meta && (!highestTier || meta.rank > highestTier.rank)) {
      highestTier = { key: b.tier, ...meta };
    }
  }

  if (earnedCount === totalBadges && totalBadges > 0) {
    return {
      tierKey: 'berlian',
      eyebrow: 'Semua Lencana Tercapai',
      title: 'Kamu Benar-Benar Luar Biasa!',
      message: `Seluruh ${totalBadges} lencana pencapaian berhasil kamu koleksi. Disiplin dan kerja kerasmu layak mendapat tepuk tangan meriah—terus jaga ritme sampai hari H!`
    };
  }

  if (highestTier) {
    if (highestTier.key === 'berlian') {
      return {
        tierKey: 'berlian',
        eyebrow: `Tingkat Tertinggi: ${highestTier.label}`,
        title: 'Dedikasi Kelas Legenda!',
        message: `Hebat banget! Kamu sudah mengoleksi ${earnedCount}/${totalBadges} lencana hingga tier Berlian dengan ${totalAnswered} soal & rekor streak ${longestStreak} hari.`
      };
    }
    if (highestTier.key === 'emas') {
      return {
        tierKey: 'emas',
        eyebrow: `Tingkat Tertinggi: ${highestTier.label}`,
        title: 'Kualitas Juaramu Sudah Terlihat!',
        message: `Keren maksimal! ${earnedCount}/${totalBadges} lencana sudah kamu raih hingga tier Emas. Akurasimu ${overallAccuracy}% membuktikan usahamu membuahkan hasil nyata.`
      };
    }
    if (highestTier.key === 'perak') {
      return {
        tierKey: 'perak',
        eyebrow: `Tingkat Tertinggi: ${highestTier.label}`,
        title: 'Konsistensimu Patut Dibanggakan!',
        message: `Salut! Kamu sudah menembus tier Perak dengan ${earnedCount}/${totalBadges} lencana terbuka. Sedikit lagi melangkah ke deretan Emas!`
      };
    }
    return {
      tierKey: 'perunggu',
      eyebrow: `Tingkat Tertinggi: ${highestTier.label}`,
      title: 'Awal yang Super Mantap!',
      message: `Bangga banget kamu sudah berani memulai! ${earnedCount}/${totalBadges} lencana sudah di tangan dan ${materiDoneCount} materi tuntas. Lanjutkan perlahan tapi pasti!`
    };
  }

  return {
    tierKey: 'none',
    eyebrow: 'Setiap Langkah Berarti',
    title: 'Progresmu Mulai Terlihat!',
    message: 'Terima kasih sudah meluangkan waktu belajar hari ini. Satu sesi kecil lagi saja untuk membuka lencana Perunggu pertamamu!'
  };
}

export async function renderStatistikView(container, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const [sessions, attempts, subtests, dailyList, profile, allMateri] = await Promise.all([
      getAllSessions(),
      getAllAttempts(),
      getSubtests(),
      getAllDailyActivity(),
      getProfile(),
      getAllMateri()
    ]);

    const materiDoneCount = allMateri.filter((m) => m.status === 'selesai').length;
    const heatmapCells = buildHeatmapWeeks(dailyList, 16);
    const weeklyMinutes = buildWeeklyStudyMinutes(dailyList, 6);
    const unlockedSet = new Set(profile?.unlockedBadges || []);

    if (sessions.length === 0 && dailyList.length === 0 && materiDoneCount === 0) {
      container.innerHTML = `
        <header class="page-header">
          <div>
            <h1 class="page-title">Statistik</h1>
            <p class="page-subtitle">Pantau progres, streak, dan koleksi lencana belajarmu.</p>
          </div>
        </header>
        ${renderEmptyState({
          title: 'Siap memulai catatan hebatmu?',
          description: 'Selesaikan satu sesi latihan singkat atau tandai 1 topik materi selesai untuk membuka statistik dan lencana pertamamu.',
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
    const longestStreak = profile?.longestStreak || 0;
    const currentStreak = profile?.currentStreak || 0;
    const fixedQuestionsCount = countFixedQuestions(attempts);

    const subtestMap = new Map(subtests.map((s) => [s.id, s.nama]));
    const bySubtest = new Map();
    for (const att of attempts) {
      const cur = bySubtest.get(att.subtest) || { total: 0, correct: 0 };
      cur.total += 1;
      if (att.isCorrect) cur.correct += 1;
      bySubtest.set(att.subtest, cur);
    }

    const topicStats = computeTopicStats(attempts).sort((a, b) => a.accuracy - b.accuracy);
    const badgeCtx = {
      profile: profile || { longestStreak: 0, currentStreak: 0 },
      sessions,
      attempts,
      fixedQuestionsCount,
      topicStats,
      materiDoneCount
    };

    const unlockedBadges = BADGE_DEFINITIONS.filter((b) => unlockedSet.has(b.id));
    const heroCopy = buildPraiseHeroCopy({
      unlockedBadges,
      totalBadges: BADGE_DEFINITIONS.length,
      totalAnswered,
      materiDoneCount,
      longestStreak,
      overallAccuracy
    });

    const tierCounts = {
      perunggu: { done: 0, total: 0 },
      perak: { done: 0, total: 0 },
      emas: { done: 0, total: 0 },
      berlian: { done: 0, total: 0 }
    };
    for (const b of BADGE_DEFINITIONS) {
      if (tierCounts[b.tier]) {
        tierCounts[b.tier].total += 1;
        if (unlockedSet.has(b.id)) tierCounts[b.tier].done += 1;
      }
    }

    let selectedTier = 'all';
    let selectedHeatmapIdx = heatmapCells.length - 1;

    container.innerHTML = `
      <header class="page-header">
        <div>
          <h1 class="page-title">Statistik</h1>
          <p class="page-subtitle">Apresiasi progres, tren belajar, dan analisis topik.</p>
        </div>
      </header>

      <section class="stats-praise-hero tier-${heroCopy.tierKey}" aria-label="Apresiasi pencapaian">
        <div class="stats-praise-icon">
          ${getIconSvg('trophy', 24)}
        </div>
        <div class="stats-praise-body">
          <div class="stats-praise-eyebrow">${escapeHtml(heroCopy.eyebrow)}</div>
          <h2 class="stats-praise-title">${escapeHtml(heroCopy.title)}</h2>
          <p class="stats-praise-text">${escapeHtml(heroCopy.message)}</p>
          <div class="stats-praise-pills tabular-nums">
            <span class="tier-tag tier-perunggu">Perunggu ${tierCounts.perunggu.done}/${tierCounts.perunggu.total}</span>
            <span class="tier-tag tier-perak">Perak ${tierCounts.perak.done}/${tierCounts.perak.total}</span>
            <span class="tier-tag tier-emas">Emas ${tierCounts.emas.done}/${tierCounts.emas.total}</span>
            <span class="tier-tag tier-berlian">Berlian ${tierCounts.berlian.done}/${tierCounts.berlian.total}</span>
          </div>
        </div>
      </section>

      <section class="grid-2 stats-kpi-grid" style="margin-top:12px;">
        <div class="card stack-sm stats-kpi-card">
          <div class="stat-label">Total Soal</div>
          <div class="stat-value tabular-nums">${totalAnswered}</div>
          <div class="form-hint tabular-nums">${sessions.length} sesi selesai</div>
        </div>
        <div class="card stack-sm stats-kpi-card">
          <div class="stat-label">Akurasi</div>
          <div class="stat-value tabular-nums">${overallAccuracy}%</div>
          <div class="form-hint tabular-nums">Waktu ${formatDuration(totalStudySec)}</div>
        </div>
        <div class="card stack-sm stats-kpi-card">
          <div class="stat-label">Streak Terbaik</div>
          <div class="stat-value tabular-nums">${longestStreak} hr</div>
          <div class="form-hint tabular-nums">Aktif ${currentStreak} hari</div>
        </div>
        <div class="card stack-sm stats-kpi-card">
          <div class="stat-label">Materi Selesai</div>
          <div class="stat-value tabular-nums">${materiDoneCount}/${allMateri.length || 0}</div>
          <div class="form-hint tabular-nums">${unlockedBadges.length}/${BADGE_DEFINITIONS.length} lencana</div>
        </div>
      </section>

      <section class="card stack-md" style="margin-top:12px;" aria-labelledby="badges-heading">
        <div class="row-between" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h2 id="badges-heading" style="margin:0;font-size:18px;">Lencana Pencapaian</h2>
            <p class="page-subtitle" style="margin:2px 0 0;">Setiap usaha kecilmu layak dirayakan.</p>
          </div>
          <span class="chip chip-flame tabular-nums">${unlockedBadges.length}/${BADGE_DEFINITIONS.length} diraih</span>
        </div>

        <div class="preset-row" id="badge-tier-filters" role="group" aria-label="Filter tier lencana">
          <button type="button" class="preset-btn active" data-tier-filter="all">Semua (${BADGE_DEFINITIONS.length})</button>
          <button type="button" class="preset-btn" data-tier-filter="perunggu">Perunggu</button>
          <button type="button" class="preset-btn" data-tier-filter="perak">Perak</button>
          <button type="button" class="preset-btn" data-tier-filter="emas">Emas</button>
          <button type="button" class="preset-btn" data-tier-filter="berlian">Berlian</button>
        </div>

        <div class="badge-grid" id="badge-grid-root"></div>
      </section>

      <section class="card stack-sm" style="margin-top:12px;">
        <div>
          <h2 style="margin:0;font-size:17px;">Heatmap Aktivitas (16 Minggu)</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Ketuk kotak hari untuk melihat detail aktivitas.</p>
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
        <div class="heatmap-legend" aria-hidden="true">
          <span>Sedikit</span>
          <span class="heatmap-cell"></span>
          <span class="heatmap-cell lvl-1"></span>
          <span class="heatmap-cell lvl-2"></span>
          <span class="heatmap-cell lvl-3"></span>
          <span class="heatmap-cell lvl-4"></span>
          <span>Banyak</span>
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
              <div class="row-between" style="font-size:13px;gap:8px;">
                <span style="min-width:0;overflow-wrap:anywhere;">${escapeHtml(t.topik)}</span>
                <span class="tabular-nums" style="white-space:nowrap;">${t.correct}/${t.total} (${t.accuracy}%)</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${t.accuracy >= 80 ? 'good' : t.accuracy < 60 ? 'weak' : ''}" style="width:${t.accuracy}%;"></div></div>
            </div>
          `).join('')}
        </section>
      ` : ''}

      ${sessions.length > 0 ? `
        <section class="stack-sm" style="margin-top:16px;">
          <h2 class="section-title" style="margin:0;">Riwayat Sesi</h2>
          ${sessions.slice(0, 15).map((ses) => `
            <div class="card breakdown-row">
              <div class="breakdown-info">
                <strong>${escapeHtml(ses.title)}</strong>
                <div class="form-hint tabular-nums">${new Date(ses.startedAt).toLocaleDateString('id-ID')} · ${ses.correctCount}/${ses.totalQuestions} benar (${ses.accuracyPercent}%)</div>
              </div>
              <button type="button" class="btn btn-secondary" data-debrief-id="${escapeHtml(ses.id)}">Bedah</button>
            </div>
          `).join('')}
        </section>
      ` : ''}
    `;

    const badgeGridRoot = container.querySelector('#badge-grid-root');
    const drawBadges = () => {
      const list = selectedTier === 'all'
        ? BADGE_DEFINITIONS
        : BADGE_DEFINITIONS.filter((b) => b.tier === selectedTier);

      badgeGridRoot.innerHTML = list.map((b) => {
        const isUnlocked = unlockedSet.has(b.id);
        const tierMeta = TIER_META[b.tier] || { label: 'Perunggu' };
        const prog = typeof b.progress === 'function' ? b.progress(badgeCtx) : { cur: 0, max: 1, unit: '' };
        const pct = prog.max > 0 ? Math.min(100, Math.round((prog.cur / prog.max) * 100)) : 0;

        return `
          <article class="badge-card tier-${escapeHtml(b.tier)} ${isUnlocked ? 'unlocked' : 'locked'}">
            <div class="badge-card-top">
              <span class="tier-tag tier-${escapeHtml(b.tier)}">${escapeHtml(tierMeta.label)}</span>
              <span class="badge-status ${isUnlocked ? 'is-unlocked' : ''}">
                ${getIconSvg(isUnlocked ? 'check' : 'lock', 12)}
                <span>${isUnlocked ? 'Diraih' : 'Terkunci'}</span>
              </span>
            </div>
            <strong class="badge-card-title">${escapeHtml(b.nama)}</strong>
            <p class="badge-card-desc">${escapeHtml(b.deskripsi)}</p>
            ${isUnlocked ? `
              <p class="badge-card-praise">${escapeHtml(b.praise || tierMeta.praise)}</p>
            ` : `
              <div class="badge-progress-wrap">
                <div class="bar-track" style="height:6px;"><div class="bar-fill badge-fill-${escapeHtml(b.tier)}" style="width:${pct}%;"></div></div>
                <span class="badge-progress-text tabular-nums">${prog.cur}/${prog.max} ${escapeHtml(prog.unit)}</span>
              </div>
            `}
          </article>
        `;
      }).join('');
    };

    drawBadges();

    container.querySelectorAll('[data-tier-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedTier = btn.dataset.tierFilter;
        container.querySelectorAll('[data-tier-filter]').forEach((b) => {
          b.classList.toggle('active', b.dataset.tierFilter === selectedTier);
        });
        drawBadges();
      });
    });

    const detailEl = container.querySelector('#heatmap-detail');
    const updateHeatmapDetail = (idx) => {
      const cell = heatmapCells[idx];
      if (!cell) return;
      const statusText = cell.freezeUsed
        ? 'Streak Freeze dipakai'
        : (cell.goalMet ? 'Target harian tercapai' : 'Belum capai target');
      detailEl.innerHTML = `
        <div class="row-between" style="flex-wrap:wrap;gap:6px;">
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
