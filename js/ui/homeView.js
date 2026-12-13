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
import { escapeHtml, formatDuration, renderErrorState, renderLoadingSkeleton } from './components.js';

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

    let smartAction = { label: 'Lanjutkan Belajar', subtitle: 'Pilih latihan soal untuk memulai ritme hari ini.', type: 'belajar' };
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
        label: `Latih Topik Lemah: ${weakestTopic.topik}`,
        subtitle: `Akurasi saat ini ${weakestTopic.accuracy}% (${weakestTopic.correct}/${weakestTopic.total} benar).`,
        type: 'weak_topic',
        topik: weakestTopic.topik
      };
    }

    const radius = 28;
    const circumference = 2 * Math.PI * radius;
    const strokeOffset = circumference * (1 - comparison.goalPercent / 100);
    const lastSession = sessions[0] || null;

    container.innerHTML = `
      <header class="page-header">
        <div>
          <h1 class="page-title">SNBT Kebut</h1>
          <p class="page-subtitle">Target UTBK-SNBT 2027, konsisten tiap hari.</p>
        </div>
        <span class="chip chip-primary tabular-nums">Lv ${xpInfo.level}</span>
      </header>

      ${reminder.showInAppBanner ? `
        <div class="reminder-banner" role="status" style="margin-bottom:12px;">
          <strong>Pengingat Belajar:</strong> ${escapeHtml(reminder.message)}
        </div>
      ` : ''}

      ${motResult.freezeJustUsed ? `
        <div class="card-muted" style="border-color:var(--flame);margin-bottom:12px;font-size:14px;">
          <strong>Streak Freeze aktif otomatis!</strong> Kemarin terlewat, tapi streak kamu tetap aman. Sisa freeze: ${profile.streakFreezes}.
        </div>
      ` : ''}

      <section class="card stack-md">
        <div class="row-between" style="flex-wrap:nowrap;">
          <div class="row-wrap" style="gap:12px;">
            <div style="width:48px;height:48px;border-radius:12px;background:var(--flame-soft);display:flex;align-items:center;justify-content:center;color:var(--flame);flex-shrink:0;">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12.5 2.2c.3 2.7-1.1 4.4-2.4 5.9-1.1 1.2-2.1 2.4-2.1 4.2 0 2.2 1.7 3.9 4 3.9 2.4 0 4.2-1.8 4.2-4.3 0-2-.9-3.7-2.2-5.1-.1 1.3-.7 2.2-1.5 2.7.2-2.4.7-4.8 0-7.3zM12 22c-4.4 0-7.5-3.1-7.5-7.4 0-3 1.5-5.3 3.4-7.4C9.5 5.4 11 3.7 11 1.3c0-.3.4-.5.7-.3 3.4 2.2 7.8 6.4 7.8 13.6C19.5 18.9 16.4 22 12 22z"/>
              </svg>
            </div>
            <div>
              <div class="stat-value tabular-nums" style="color:var(--flame);">${profile.currentStreak || 0} hari streak</div>
              <div class="form-hint tabular-nums">Terpanjang: ${profile.longestStreak || 0} hari, Freeze: ${profile.streakFreezes || 0}</div>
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
          <div class="row-between" style="font-size:13px;">
            <span class="form-hint">Target hari ini: ${comparison.today.questionsAnswered}/${settings.dailyGoalQuestions} soal atau ${comparison.today.materiFinished}/${settings.dailyGoalMateri} materi</span>
            <strong class="tabular-nums" style="color:${comparison.goalMet ? 'var(--correct)' : 'var(--text-muted)'};">${comparison.goalMet ? 'Tercapai' : 'Proses'}</strong>
          </div>
        </div>

        <div class="bar-row">
          <div class="row-between" style="font-size:12px;">
            <span class="form-hint tabular-nums">Level ${xpInfo.level} (${profile.xp || 0} XP)</span>
            <span class="form-hint tabular-nums">${xpInfo.currentInLevel}/${xpInfo.neededForNext} XP ke Lv ${xpInfo.level + 1}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${xpInfo.percent}%;"></div></div>
        </div>
      </section>

      <section class="card stack-sm" style="margin-top:12px;">
        <p style="margin:0;font-size:15px;font-weight:500;">${escapeHtml(microcopy)}</p>
      </section>

      <section class="card stack-md" style="margin-top:12px;">
        <div>
          <h2 style="margin:0;font-size:18px;">Lanjutkan Belajar</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">${escapeHtml(smartAction.subtitle)}</p>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-primary" id="home-smart-cta" style="flex:1;">${escapeHtml(smartAction.label)}</button>
          ${reviewIds.length > 0
            ? `<button type="button" class="btn btn-flame" id="home-go-review" style="flex:1;">Review Salah (${reviewIds.length})</button>`
            : ''
          }
        </div>
      </section>

      <section class="card stack-sm" style="margin-top:12px;">
        <div class="row-between">
          <h2 style="margin:0;font-size:17px;">Hari Ini vs Kemarin</h2>
          <span class="chip tabular-nums">${comparison.diffQ >= 0 ? `+${comparison.diffQ}` : comparison.diffQ} soal</span>
        </div>
        <p class="page-subtitle" style="margin:0;">${escapeHtml(comparison.summaryText)}</p>
        <div class="grid-2" style="margin-top:4px;">
          <div class="card-muted">
            <div class="stat-label">Hari ini</div>
            <div style="font-weight:700;" class="tabular-nums">${comparison.today.questionsAnswered} soal</div>
            <div class="form-hint tabular-nums">${comparison.today.minutes} mnt, akurasi ${comparison.today.accuracy}%</div>
          </div>
          <div class="card-muted">
            <div class="stat-label">Kemarin</div>
            <div style="font-weight:700;" class="tabular-nums">${comparison.yesterday.questionsAnswered} soal</div>
            <div class="form-hint tabular-nums">${comparison.yesterday.minutes} mnt, akurasi ${comparison.yesterday.accuracy}%</div>
          </div>
        </div>
      </section>

      <section class="grid-2" style="margin-top:12px;">
        <div class="card stack-sm">
          <div class="stat-label">Hitung Mundur UTBK</div>
          <div class="stat-value tabular-nums" style="color:var(--flame);">${daysLeft} hari</div>
          <div class="form-hint">${escapeHtml(settings.utbkDate)}</div>
        </div>
        <div class="card stack-sm">
          <div class="stat-label">Sesi Terakhir</div>
          ${lastSession ? `
            <div style="font-weight:700;font-size:15px;">${escapeHtml(lastSession.title)}</div>
            <div class="form-hint tabular-nums">${lastSession.correctCount}/${lastSession.totalQuestions} (${lastSession.accuracyPercent}%)</div>
            <button type="button" class="btn btn-secondary" id="open-last-debrief" style="min-height:38px;padding:6px 10px;font-size:13px;">Bedah Sesi</button>
          ` : `
            <div class="form-hint">Belum ada sesi selesai.</div>
          `}
        </div>
      </section>
    `;

    container.querySelector('#home-smart-cta')?.addEventListener('click', async () => {
      if (smartAction.type === 'resume') {
        navigate('#quiz');
      } else if (smartAction.type === 'materi') {
        navigate(`#materi/${smartAction.topicId}`);
      } else if (smartAction.type === 'weak_topic') {
        const pool = allQuestions.filter((q) => q.topik === smartAction.topik);
        if (pool.length > 0) {
          const payload = buildQuizSessionPayload({
            mode: 'latihan',
            title: `Latihan: ${smartAction.topik}`,
            questions: shuffleArray(pool).slice(0, 10),
            timerMinutes: 0,
            subtestId: pool[0].subtest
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
          subtestId: 'review'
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
