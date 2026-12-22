import {
  getActiveQuiz,
  getAllAttempts,
  getAllDailyActivity,
  getAllMateri,
  getAllQuestions,
  getAllSessions,
  getSubtests,
  getWrongOrFlaggedQuestionIds,
  saveActiveQuiz
} from '../db/database.js';
import {
  buildTodayVsYesterday,
  computeTopicStats,
  pickMotivationalMicrocopy,
  reconcileMotivationState,
  xpProgressInLevel
} from '../domain/motivation.js';
import { buildQuizSessionPayload, isAttemptAnswered, isQuestionEligibleForBelajar, shuffleArray } from '../domain/quizEngine.js';
import { checkDailyReminder } from '../services/reminder.js';
import { fetchLeaderboard } from '../services/firebaseClient.js';
import { loadSettings } from '../state/settings.js';
import { escapeHtml, renderAvatarHtml, renderErrorState, renderLoadingSkeleton } from './components.js';
import { getIconSvg, getSubtestMeta } from './icons.js';

export async function renderHomeView(container, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const motResult = await reconcileMotivationState();
    const [dailyList, sessions, attempts, reviewIds, activeQuiz, subtests, allMateri, rawQuestions] = await Promise.all([
      getAllDailyActivity(),
      getAllSessions(),
      getAllAttempts(),
      getWrongOrFlaggedQuestionIds(),
      getActiveQuiz(),
      getSubtests(),
      getAllMateri(),
      getAllQuestions()
    ]);
    const allQuestions = rawQuestions.filter(isQuestionEligibleForBelajar);

    const settings = loadSettings();
    const profile = motResult.profile;
    const xpInfo = xpProgressInLevel(profile.xp);
    const comparison = buildTodayVsYesterday(dailyList, settings);
    const reminder = checkDailyReminder({ goalMet: comparison.goalMet });
    const answeredAttempts = attempts.filter(isAttemptAnswered);
    const microcopy = pickMotivationalMicrocopy({
      profile,
      sessionsCount: sessions.length,
      comparison,
      attemptsCount: answeredAttempts.length
    });

    const parsedUtbkTarget = new Date(`${settings.utbkDate}T00:00:00`);
    const utbkTarget = Number.isNaN(parsedUtbkTarget.getTime()) ? new Date('2027-05-15T00:00:00') : parsedUtbkTarget;
    const now = new Date();
    const daysLeft = Math.max(0, Math.ceil((utbkTarget.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

    const subtestMap = new Map(subtests.map((s) => [s.id, s.nama]));
    const topicStats = computeTopicStats(answeredAttempts).sort((a, b) => a.accuracy - b.accuracy);
    const weakestTopic = topicStats.find((t) => t.accuracy < 80) || null;
    const lastMateri = profile.lastTopicId ? allMateri.find((m) => m.id === profile.lastTopicId && m.status !== 'selesai') : null;
    const validActiveQuiz = activeQuiz && Array.isArray(activeQuiz.items) && activeQuiz.items.length > 0 ? activeQuiz : null;

    let smartAction = {
      label: 'Mulai Belajar',
      subtitle: 'Pilih subtest di atas untuk belajar santai atau latihan berwaktu.',
      type: 'belajar'
    };
    if (validActiveQuiz) {
      const safeIdx = Math.max(0, Math.min(validActiveQuiz.items.length - 1, Number(validActiveQuiz.currentIndex) || 0));
      smartAction = {
        label: 'Lanjutkan Sesi Terakhir',
        subtitle: `${validActiveQuiz.title} (soal ${safeIdx + 1} dari ${validActiveQuiz.items.length})`,
        type: 'resume'
      };
    } else if (lastMateri) {
      smartAction = {
        label: 'Lanjutkan Materi Terakhir',
        subtitle: lastMateri.judul.replace('(isi video ID)', '').trim(),
        type: 'materi',
        topicId: lastMateri.id
      };
    } else if (weakestTopic) {
      smartAction = {
        label: `Perkuat: ${weakestTopic.topik}`,
        subtitle: `Akurasi saat ini ${weakestTopic.accuracy}% (${weakestTopic.correct}/${weakestTopic.total} benar).`,
        type: 'weak_topic',
        topik: weakestTopic.topik
      };
    }

    const radius = 28;
    const circumference = 2 * Math.PI * radius;
    const strokeOffset = circumference * (1 - comparison.goalPercent / 100);
    const nickname = (settings.profileName || '').trim();

    const qCountBySub = new Map();
    for (const q of allQuestions) {
      qCountBySub.set(q.subtest, (qCountBySub.get(q.subtest) || 0) + 1);
    }

    const remainingDailyQ = Math.max(0, settings.dailyGoalQuestions - comparison.today.questionsAnswered);
    const goalStatusCopy = comparison.goalMet
      ? 'Target hari ini tercapai!'
      : `${remainingDailyQ} soal lagi untuk target hari ini`;

    container.innerHTML = `
      <header class="page-header page-header-home">
        <div class="header-identity">
          ${settings.profilePhotoUrl
            ? renderAvatarHtml({ name: nickname || 'SNBT Kebut', photoUrl: settings.profilePhotoUrl, className: 'avatar-pill' })
            : `<div class="avatar-pill avatar-wrap brand-logo-wrap" aria-hidden="true"><img src="./assets/icons/brand-logo.jpg" alt="SNBT Kebut" class="avatar-img"></div>`}
          <div style="min-width:0;">
            <h1 class="page-title">${nickname ? `Halo, ${escapeHtml(nickname)}` : 'SNBT Kebut'}</h1>
            ${settings.profileTarget ? `<p class="page-subtitle">${escapeHtml(settings.profileTarget)}</p>` : ''}
          </div>
        </div>
        <span class="header-meta tabular-nums">Lv ${xpInfo.level}</span>
      </header>

      ${reminder.showInAppBanner ? `
        <div class="reminder-banner" role="status" style="margin-bottom:12px;">
          <strong>Pengingat Belajar:</strong> ${escapeHtml(reminder.message)}
        </div>
      ` : ''}

      ${motResult.freezeJustUsed ? `
        <div class="card-muted" style="border-color:rgba(245,158,11,0.4);margin-bottom:12px;font-size:14px;">
          <strong>Streak Freeze aktif otomatis.</strong> Kemarin terlewat, streak kamu tetap aman. Sisa freeze: ${profile.streakFreezes}.
        </div>
      ` : ''}

      <div class="home-top-grid">
        <section class="hero-card streak-hero-card stack-md">
          <div class="hero-top">
            <div class="row-wrap" style="gap:13px;flex-wrap:nowrap;min-width:0;">
              <span class="streak-flame-direct" aria-hidden="true">${getIconSvg('flameSolid', 38)}</span>
              <div style="min-width:0;">
                <div class="stat-value tabular-nums streak-count-value">${profile.currentStreak || 0} hari</div>
                <div class="meta-line tabular-nums">
                  <span>Streak</span>
                  <span class="meta-dot" aria-hidden="true">·</span>
                  <span>Rekor ${profile.longestStreak || 0}</span>
                  <span class="meta-dot" aria-hidden="true">·</span>
                  <span>${profile.streakFreezes || 0} freeze</span>
                </div>
              </div>
            </div>

            <div class="ring-wrap" aria-label="Progres target harian ${comparison.goalPercent}%">
              <svg class="ring-svg" viewBox="0 0 76 76">
                <circle class="ring-track" cx="38" cy="38" r="${radius}"></circle>
                <circle
                  class="ring-fill"
                  cx="38"
                  cy="38"
                  r="${radius}"
                  stroke-dasharray="${circumference.toFixed(2)}"
                  stroke-dashoffset="${strokeOffset.toFixed(2)}"
                ></circle>
              </svg>
              <span class="ring-label tabular-nums">${comparison.goalPercent}%</span>
            </div>
          </div>

          <div class="bar-row">
            <div class="row-between" style="font-size:12.5px;">
              <span class="goal-delta-text ${comparison.goalMet ? 'met' : ''} tabular-nums">${escapeHtml(goalStatusCopy)}</span>
              <span class="form-hint tabular-nums">${comparison.today.questionsAnswered}/${settings.dailyGoalQuestions} soal</span>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${xpInfo.percent}%;"></div></div>
            <div class="row-between" style="font-size:12px;">
              <span class="form-hint tabular-nums">${profile.xp || 0} XP</span>
              <span class="form-hint tabular-nums">${xpInfo.currentInLevel}/${xpInfo.neededForNext} XP ke Lv ${xpInfo.level + 1}</span>
            </div>
          </div>
        </section>

        <section class="action-hero-card stack-md">
          <div>
            <div class="row-wrap" style="gap:8px;margin-bottom:6px;">
              <span class="tile-icon-box" style="width:28px;height:28px;border-radius:9px;">${getIconSvg('target', 15)}</span>
              <strong style="font-size:15.5px;letter-spacing:-0.015em;">Langkah Berikutnya</strong>
            </div>
            <p class="page-subtitle" style="margin:0;">${escapeHtml(smartAction.subtitle)}</p>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn btn-primary" id="home-smart-cta" style="flex:1;">
              ${getIconSvg('play', 15)}
              <span>${escapeHtml(smartAction.label)}</span>
            </button>
            ${reviewIds.length > 0
              ? `<button type="button" class="btn btn-flame" id="home-go-review">${getIconSvg('alertCircle', 15)}<span>Review (${reviewIds.length})</span></button>`
              : ''
            }
          </div>
        </section>
      </div>

      <section class="stack-sm" style="margin-top:20px;">
        <div class="row-between">
          <h2 class="section-title" style="margin:0;">Mulai Cepat</h2>
          <span class="form-hint" style="font-weight:600;">10 soal · Belajar Santai</span>
        </div>
        <div class="quick-grid">
          ${subtests.map((s) => {
            const meta = getSubtestMeta(s.id, s.nama);
            const cnt = qCountBySub.get(s.id) || 0;
            return `
              <button
                type="button"
                class="quick-tile"
                data-quick-subtest="${escapeHtml(s.id)}"
                ${cnt === 0 ? 'disabled style="opacity:0.54;cursor:not-allowed;"' : ''}
              >
                <div class="quick-tile-top">
                  <span class="tile-icon-box quick-icon-uniform">${getIconSvg(meta.icon, 19)}</span>
                  <span class="quick-code">${escapeHtml(meta.code)}</span>
                </div>
                <div>
                  <div class="quick-name">${escapeHtml(meta.short)}</div>
                  <div class="quick-meta tabular-nums">${cnt === 0 ? 'Segera hadir' : `${cnt} soal`}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </section>

      <div class="quote-strip" style="margin-top:14px;">
        ${getIconSvg('quote', 18)}
        <span>${escapeHtml(microcopy)}</span>
      </div>

      <section class="grid-2" style="margin-top:12px;">
        <div class="mini-stat-card">
          <div class="mini-stat-head">${getIconSvg('calendar', 14)}<span>Hitung Mundur UTBK</span></div>
          <div class="stat-value tabular-nums" style="color:var(--flame);">${daysLeft} hari</div>
          <div class="form-hint tabular-nums">${escapeHtml(settings.utbkDate)}</div>
        </div>

        <div class="mini-stat-card">
          <div class="mini-stat-head">${getIconSvg(comparison.diffQ >= 0 ? 'trendUp' : 'trendFlat', 14)}<span>Hari Ini vs Kemarin</span></div>
          <div class="stat-value tabular-nums">${comparison.today.questionsAnswered} <span style="font-size:13px;font-weight:600;color:var(--text-muted);">soal</span></div>
          <div class="form-hint tabular-nums">${comparison.diffQ >= 0 ? `+${comparison.diffQ}` : comparison.diffQ} dari kemarin (${comparison.today.accuracy}%)</div>
        </div>
      </section>

      <section class="card stack-md" style="margin-top:14px;" id="home-lb-preview-section" aria-labelledby="home-lb-heading">
        <div class="row-between" style="flex-wrap:wrap;gap:8px;">
          <h2 id="home-lb-heading" class="section-title" style="margin:0;">Leaderboard</h2>
          <button type="button" class="btn btn-ghost" id="home-open-online-btn" style="min-height:36px;padding:6px 10px;font-size:12.5px;">
            <span>Semua</span>
            ${getIconSvg('chevronRight', 15)}
          </button>
        </div>
        <div id="home-lb-preview-body">
          <div class="skeleton" style="height:56px;width:100%;"></div>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-quick-subtest]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const subId = btn.dataset.quickSubtest;
        const pool = allQuestions.filter((q) => q.subtest === subId);
        if (pool.length === 0) return;
        const payload = buildQuizSessionPayload({
          mode: 'belajar_santai',
          title: `Belajar Santai: ${subtestMap.get(subId) || subId}`,
          questions: shuffleArray(pool).slice(0, Math.min(10, pool.length)),
          timerMinutes: 0,
          subtestId: subId,
          instantFeedback: true
        });
        await saveActiveQuiz(payload);
        navigate('#quiz');
      });
    });

    container.querySelector('#home-smart-cta')?.addEventListener('click', async () => {
      if (smartAction.type === 'resume') {
        navigate('#quiz');
      } else if (smartAction.type === 'materi') {
        navigate(`#materi/${smartAction.topicId}`);
      } else if (smartAction.type === 'weak_topic') {
        const pool = allQuestions.filter((q) => q.topik === smartAction.topik);
        if (pool.length > 0) {
          const payload = buildQuizSessionPayload({
            mode: 'belajar_santai',
            title: `Belajar Santai: ${smartAction.topik}`,
            questions: shuffleArray(pool).slice(0, 10),
            timerMinutes: 0,
            subtestId: pool[0].subtest,
            instantFeedback: true
          });
          await saveActiveQuiz(payload);
          navigate('#quiz');
        } else {
          navigate('#belajar');
        }
      } else {
        navigate('#belajar');
      }
    });

    container.querySelector('#home-go-review')?.addEventListener('click', async () => {
      const idSet = new Set(reviewIds);
      const pool = allQuestions.filter((q) => idSet.has(q.id));
      if (pool.length > 0) {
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
      } else {
        navigate('#belajar');
      }
    });

    container.querySelector('#home-open-online-btn')?.addEventListener('click', () => {
      navigate('#online');
    });

    // Muat preview leaderboard secara async agar Home tetap instan & offline-first
    loadHomeLeaderboardPreview(container, navigate);
  } catch (err) {
    container.innerHTML = renderErrorState({
      title: 'Gagal memuat Home',
      message: err.message || 'Muat ulang aplikasi.',
      retryId: 'retry-home-btn'
    });
    container.querySelector('#retry-home-btn')?.addEventListener('click', () => renderHomeView(container, navigate));
  }
}

async function loadHomeLeaderboardPreview(container, navigate) {
  const bodyEl = container.querySelector('#home-lb-preview-body');
  if (!bodyEl) return;

  try {
    const entries = await Promise.race([
      fetchLeaderboard({ limitCount: 25 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000))
    ]);

    // Pastikan user masih berada di halaman Home
    const currentBody = container.querySelector('#home-lb-preview-body');
    if (!currentBody) return;

    const list = Array.isArray(entries) ? entries : [];
    if (list.length === 0) {
      currentBody.innerHTML = `
        <div class="card-muted stack-sm" style="text-align:center;">
          <p class="form-hint" style="margin:0;">Belum ada pelajar di leaderboard. Masuk di menu Online untuk jadi yang pertama!</p>
          <div>
            <button type="button" class="btn btn-secondary" id="home-lb-join-btn" style="min-height:38px;padding:6px 14px;font-size:13px;">Buka Leaderboard</button>
          </div>
        </div>
      `;
      currentBody.querySelector('#home-lb-join-btn')?.addEventListener('click', () => navigate('#online'));
      return;
    }

    const byLevelXp = [...list].sort((a, b) => (b.level || 1) - (a.level || 1) || (b.xp || 0) - (a.xp || 0));
    const byStreak = [...list].sort((a, b) => (b.longestStreak || 0) - (a.longestStreak || 0) || (b.currentStreak || 0) - (a.currentStreak || 0));
    const topXp = byLevelXp[0];
    const topStreak = byStreak[0];
    const top5 = byLevelXp.slice(0, 5);

    currentBody.innerHTML = `
      <div class="stack-sm">
        <div class="grid-2">
          <div class="card-muted" style="padding:10px 12px;">
            <div class="stat-label" style="font-size:11px;">Level Tertinggi</div>
            <div style="font-weight:800;font-size:14.5px;margin-top:2px;overflow-wrap:anywhere;">${escapeHtml(topXp.displayName || 'Pelajar SNBT')}</div>
            <div class="form-hint tabular-nums" style="font-size:11.5px;">Lv ${topXp.level || 1} · ${topXp.xp || 0} XP</div>
          </div>
          <div class="card-muted" style="padding:10px 12px;">
            <div class="stat-label" style="font-size:11px;">Streak Terpanjang</div>
            <div style="font-weight:800;font-size:14.5px;margin-top:2px;overflow-wrap:anywhere;">${escapeHtml(topStreak.displayName || 'Pelajar SNBT')}</div>
            <div class="form-hint tabular-nums" style="font-size:11.5px;">${topStreak.longestStreak || 0} hari · aktif ${topStreak.currentStreak || 0} hr</div>
          </div>
        </div>

        <div class="lb-list">
          ${top5.map((item, idx) => {
            const rank = idx + 1;
            const rankCls = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : '';
            return `
              <button type="button" class="lb-row ${rankCls}" data-home-lb-go="online">
                <span class="lb-rank tabular-nums">${rank}</span>
                ${renderAvatarHtml({ name: item.displayName || 'SNBT', photoUrl: item.photoURL, className: 'lb-avatar' })}
                <div class="lb-info">
                  <div class="lb-name-line">
                    <strong class="lb-name">${escapeHtml(item.displayName || 'Pelajar SNBT')}</strong>
                  </div>
                  <span class="lb-sub">${escapeHtml(item.targetPtn || `Streak ${item.longestStreak || 0} hr`)}</span>
                </div>
                <div class="lb-metric tabular-nums">
                  <strong>Lv ${item.level || 1}</strong>
                  <span>${item.xp || 0} XP</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    currentBody.querySelectorAll('[data-home-lb-go]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('#online'));
    });
  } catch {
    const currentBody = container.querySelector('#home-lb-preview-body');
    if (!currentBody) return;
    currentBody.innerHTML = `
      <div class="card-muted" style="font-size:13px;">
        Mode offline — preview leaderboard akan muncul otomatis saat terhubung ke internet.
      </div>
    `;
  }
}

