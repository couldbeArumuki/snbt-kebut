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
import { buildQuizSessionPayload, shuffleArray } from '../domain/quizEngine.js';
import { checkDailyReminder } from '../services/reminder.js';
import { loadSettings } from '../state/settings.js';
import { escapeHtml, renderErrorState, renderLoadingSkeleton } from './components.js';
import { getIconSvg, getSubtestMeta } from './icons.js';

export async function renderHomeView(container, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const motResult = await reconcileMotivationState();
    const [dailyList, sessions, attempts, reviewIds, activeQuiz, subtests, allMateri, allQuestions] = await Promise.all([
      getAllDailyActivity(),
      getAllSessions(),
      getAllAttempts(),
      getWrongOrFlaggedQuestionIds(),
      getActiveQuiz(),
      getSubtests(),
      getAllMateri(),
      getAllQuestions()
    ]);

    const settings = loadSettings();
    const profile = motResult.profile;
    const xpInfo = xpProgressInLevel(profile.xp);
    const comparison = buildTodayVsYesterday(dailyList, settings);
    const reminder = checkDailyReminder({ goalMet: comparison.goalMet });
    const microcopy = pickMotivationalMicrocopy({
      profile,
      sessionsCount: sessions.length,
      comparison,
      attemptsCount: attempts.length
    });

    const utbkTarget = new Date(`${settings.utbkDate}T00:00:00`);
    const now = new Date();
    const daysLeft = Math.max(0, Math.ceil((utbkTarget.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

    const subtestMap = new Map(subtests.map((s) => [s.id, s.nama]));
    const topicStats = computeTopicStats(attempts).sort((a, b) => a.accuracy - b.accuracy);
    const weakestTopic = topicStats.find((t) => t.accuracy < 80) || null;
    const lastMateri = profile.lastTopicId ? allMateri.find((m) => m.id === profile.lastTopicId && m.status !== 'selesai') : null;

    let smartAction = {
      label: 'Mulai Belajar',
      subtitle: 'Pilih subtest di atas untuk belajar santai atau latihan berwaktu.',
      type: 'belajar'
    };
    if (activeQuiz) {
      smartAction = {
        label: 'Lanjutkan Sesi Terakhir',
        subtitle: `${activeQuiz.title} (soal ${activeQuiz.currentIndex + 1} dari ${activeQuiz.items.length})`,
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
    const lastSession = sessions[0] || null;
    const nickname = (settings.profileName || '').trim();
    const initials = nickname
      ? nickname.split(/\s+/).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
      : 'SK';

    const qCountBySub = new Map();
    for (const q of allQuestions) {
      qCountBySub.set(q.subtest, (qCountBySub.get(q.subtest) || 0) + 1);
    }

    container.innerHTML = `
      <header class="page-header">
        <div class="row-wrap" style="gap:11px;flex-wrap:nowrap;">
          <div class="avatar-pill" aria-hidden="true">${escapeHtml(initials)}</div>
          <div>
            <h1 class="page-title" style="font-size:21px;">${nickname ? `Halo, ${escapeHtml(nickname)}` : 'SNBT Kebut'}</h1>
            <p class="page-subtitle" style="margin:2px 0 0;font-size:13px;">${settings.profileTarget ? escapeHtml(settings.profileTarget) : 'Persiapan UTBK-SNBT 2027'}</p>
          </div>
        </div>
        <span class="chip chip-primary tabular-nums">${getIconSvg('trophy', 13)} Lv ${xpInfo.level}</span>
      </header>

      ${reminder.showInAppBanner ? `
        <div class="reminder-banner" role="status" style="margin-bottom:12px;">
          <strong>Pengingat Belajar:</strong> ${escapeHtml(reminder.message)}
        </div>
      ` : ''}

      ${motResult.freezeJustUsed ? `
        <div class="card-muted" style="border-color:var(--flame);margin-bottom:12px;font-size:14px;">
          <strong>Streak Freeze aktif otomatis.</strong> Kemarin terlewat, streak kamu tetap aman. Sisa freeze: ${profile.streakFreezes}.
        </div>
      ` : ''}

      <section class="hero-card stack-md">
        <div class="hero-top">
          <div class="row-wrap" style="gap:12px;flex-wrap:nowrap;min-width:0;">
            <div class="streak-badge-icon">${getIconSvg('flame', 26)}</div>
            <div style="min-width:0;">
              <div class="stat-value tabular-nums" style="color:var(--flame);font-size:22px;">${profile.currentStreak || 0} hari streak</div>
              <div class="form-hint tabular-nums">Rekor ${profile.longestStreak || 0} hari, ${profile.streakFreezes || 0} freeze</div>
            </div>
          </div>

          <div class="ring-wrap" aria-label="Progres target harian ${comparison.goalPercent}%">
            <svg class="ring-svg" viewBox="0 0 72 72">
              <circle class="ring-track" cx="36" cy="36" r="${radius}"></circle>
              <circle
                class="ring-fill"
                cx="36"
                cy="36"
                r="${radius}"
                stroke-dasharray="${circumference.toFixed(2)}"
                stroke-dashoffset="${strokeOffset.toFixed(2)}"
              ></circle>
            </svg>
            <span class="ring-label tabular-nums">${comparison.goalPercent}%</span>
          </div>
        </div>

        <div class="bar-row">
          <div class="row-between" style="font-size:12px;">
            <span class="form-hint tabular-nums">Target hari ini: ${comparison.today.questionsAnswered}/${settings.dailyGoalQuestions} soal atau ${comparison.today.materiFinished}/${settings.dailyGoalMateri} materi</span>
            <strong class="tabular-nums" style="color:${comparison.goalMet ? 'var(--correct)' : 'var(--text-muted)'};">${comparison.goalMet ? 'Tercapai' : 'Berjalan'}</strong>
          </div>
          <div class="row-between" style="font-size:12px;margin-top:2px;">
            <span class="form-hint tabular-nums">${profile.xp || 0} XP</span>
            <span class="form-hint tabular-nums">${xpInfo.currentInLevel}/${xpInfo.neededForNext} XP ke Lv ${xpInfo.level + 1}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${xpInfo.percent}%;"></div></div>
        </div>
      </section>

      <section class="stack-sm" style="margin-top:16px;">
        <div class="row-between">
          <h2 class="section-title" style="margin:0;">Mulai Cepat</h2>
          <span class="chip chip-flame" style="font-size:11px;">Belajar Santai</span>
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
                ${cnt === 0 ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}
              >
                <div class="quick-tile-top">
                  <span class="tile-icon-box tone-${meta.tone}">${getIconSvg(meta.icon, 19)}</span>
                  <span class="quick-code">${escapeHtml(meta.code)}</span>
                </div>
                <div>
                  <div class="quick-name">${escapeHtml(meta.short)}</div>
                  <div class="quick-meta tabular-nums">${cnt} soal</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </section>

      <section class="action-hero-card stack-md" style="margin-top:14px;">
        <div class="row-between" style="flex-wrap:nowrap;">
          <div style="min-width:0;">
            <div class="row-wrap" style="gap:6px;margin-bottom:4px;">
              <span class="tile-icon-box" style="width:26px;height:26px;border-radius:8px;">${getIconSvg('target', 15)}</span>
              <strong style="font-size:15px;">Langkah Berikutnya</strong>
            </div>
            <p class="page-subtitle" style="margin:0;">${escapeHtml(smartAction.subtitle)}</p>
          </div>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-primary" id="home-smart-cta" style="flex:1;">
            ${getIconSvg('play', 16)}
            <span>${escapeHtml(smartAction.label)}</span>
          </button>
          ${reviewIds.length > 0
            ? `<button type="button" class="btn btn-flame" id="home-go-review" style="flex:1;">${getIconSvg('alertCircle', 16)}<span>Review (${reviewIds.length})</span></button>`
            : ''
          }
        </div>
      </section>

      <div class="quote-strip" style="margin-top:12px;">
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

      ${lastSession ? `
        <section class="card breakdown-row" style="margin-top:12px;">
          <div class="row-wrap" style="gap:10px;flex-wrap:nowrap;min-width:0;flex:1;">
            <span class="tile-icon-box tone-emerald">${getIconSvg('checkCircle', 19)}</span>
            <div class="breakdown-info">
              <strong style="font-size:14px;">${escapeHtml(lastSession.title)}</strong>
              <div class="form-hint tabular-nums">${lastSession.correctCount}/${lastSession.totalQuestions} benar (${lastSession.accuracyPercent}%)</div>
            </div>
          </div>
          <button type="button" class="btn btn-secondary" id="open-last-debrief" style="min-height:40px;padding:6px 12px;font-size:13px;">Bedah</button>
        </section>
      ` : ''}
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

    container.querySelector('#open-last-debrief')?.addEventListener('click', () => {
      if (lastSession) navigate(`#debrief/${lastSession.id}`);
    });
  } catch (err) {
    container.innerHTML = renderErrorState({
      title: 'Gagal memuat Home',
      message: err.message || 'Muat ulang aplikasi.',
      retryId: 'retry-home-btn'
    });
    container.querySelector('#retry-home-btn')?.addEventListener('click', () => renderHomeView(container, navigate));
  }
}
