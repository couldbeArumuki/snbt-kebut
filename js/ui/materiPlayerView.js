import {
  getAllQuestions,
  getDailyActivity,
  getLocalDateString,
  getMateriById,
  getProfile,
  getSubtests,
  saveActiveQuiz,
  saveDailyActivity,
  saveProfile,
  updateMateri
} from '../db/database.js';
import { buildQuizSessionPayload, shuffleArray } from '../domain/quizEngine.js';
import { MATERI_FINISH_XP, reconcileMotivationState } from '../domain/motivation.js';
import { vibrateTap, vibrateSuccess } from '../services/haptics.js';
import { playComplete } from '../services/sound.js';
import { escapeHtml, renderEmptyState, renderErrorState, renderLoadingSkeleton, renderMathTextHtml, sanitizeExternalUrl, showToast } from './components.js';
import { getIconSvg } from './icons.js';

const ALLOWED_YT_HOSTS = new Set([
  'youtu.be',
  'www.youtu.be',
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com'
]);

export function extractYouTubeId(input) {
  const raw = (input || '').trim();
  if (!raw) return '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const host = url.hostname.toLowerCase();
    if (!ALLOWED_YT_HOSTS.has(host)) return '';
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const id = url.pathname.replace(/^\//, '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
    }
    const vParam = url.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
    const parts = url.pathname.split('/').filter(Boolean);
    for (const seg of ['embed', 'shorts', 'live']) {
      const idx = parts.indexOf(seg);
      if (idx >= 0 && parts[idx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[idx + 1].slice(0, 11))) {
        return parts[idx + 1].slice(0, 11);
      }
    }
  } catch {
    // Bukan URL valid
  }
  return '';
}

export async function renderMateriPlayerView(container, topicId, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  try {
    const [topic, subtests, allQuestions, profile] = await Promise.all([
      getMateriById(topicId),
      getSubtests(),
      getAllQuestions(),
      getProfile()
    ]);

    if (!topic) {
      container.innerHTML = renderEmptyState({
        title: 'Topik materi tidak ditemukan',
        description: 'Topik ini mungkin sudah dihapus atau ID tidak valid.',
        actionLabel: 'Kembali ke Materi',
        actionId: 'back-materi-btn'
      });
      container.querySelector('#back-materi-btn')?.addEventListener('click', () => navigate('#belajar'));
      return;
    }

    if (profile && profile.lastTopicId !== topic.id) {
      await saveProfile({ ...profile, lastTopicId: topic.id, lastSubtestId: topic.subtest });
    }

    const subtestMap = new Map(subtests.map((s) => [s.id, s.nama]));
    const linkedIds = new Set(topic.linked_question_ids || []);
    const linkedQuestions = allQuestions.filter((q) => linkedIds.has(q.id));
    const fallbackQuestions = linkedQuestions.length > 0
      ? linkedQuestions
      : allQuestions.filter((q) => q.subtest === topic.subtest);

    const renderView = () => {
      const videoId = extractYouTubeId(topic.youtube_video_id);
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      const cleanTitle = (topic.judul || '').replace('(isi video ID)', '').trim();
      const ytQuery = (topic.youtube_search_query || `UTBK SNBT ${cleanTitle}`).trim();
      const levelLabel = topic.level || 'Dasar';
      const levelClass = levelLabel === 'Dasar' ? 'chip-correct' : levelLabel === 'Menengah' ? 'chip-primary' : 'chip-flame';
      const poinKunci = Array.isArray(topic.poin_kunci) ? topic.poin_kunci : [];
      const contohKasus = topic.contoh_kasus && topic.contoh_kasus.soal ? topic.contoh_kasus : null;
      const sumberList = Array.isArray(topic.sumber) ? topic.sumber : [];

      container.innerHTML = `
        <header class="page-header">
          <div style="min-width:0;">
            <button type="button" class="back-link" id="materi-back-btn">${getIconSvg('chevronLeft', 18)}<span>Materi</span></button>
            <div class="row-wrap">
              <span class="chip chip-primary">${escapeHtml(subtestMap.get(topic.subtest) || topic.subtest)}</span>
              <span class="chip ${levelClass}">Level: ${escapeHtml(levelLabel)}</span>
              ${topic.estimasi_menit ? `<span class="chip tabular-nums">~${escapeHtml(String(topic.estimasi_menit))} mnt</span>` : ''}
              <span class="chip ${topic.status === 'selesai' ? 'chip-correct' : topic.status === 'sedang' ? 'chip-flame' : ''}">
                ${topic.status === 'selesai' ? 'Selesai' : topic.status === 'sedang' ? 'Sedang' : 'Belum'}
              </span>
            </div>
            <h1 class="page-title" style="margin-top:8px;">${escapeHtml(cleanTitle)}</h1>
          </div>
        </header>

        ${topic.ringkasan ? `
          <section class="card stack-md">
            <div>
              <h2 style="margin:0;font-size:17px;">Ringkasan Konsep</h2>
              <p class="page-subtitle" style="margin:4px 0 0;color:var(--text);font-size:14.5px;line-height:1.6;">${renderMathTextHtml(topic.ringkasan)}</p>
            </div>

            ${poinKunci.length > 0 ? `
              <div class="card-muted stack-sm">
                <strong style="font-size:14px;">Poin Kunci & Rumus Cepat</strong>
                <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.6;display:flex;flex-direction:column;gap:5px;">
                  ${poinKunci.map((pt) => `<li>${renderMathTextHtml(pt)}</li>`).join('')}
                </ul>
              </div>
            ` : ''}

            ${contohKasus ? `
              <div class="card-muted stack-sm" style="border-color:rgba(0,102,204,0.22);">
                <strong style="font-size:14px;color:var(--primary);">Contoh & Pembahasan Singkat</strong>
                <p style="margin:0;font-size:14px;line-height:1.55;"><strong>Soal:</strong> ${renderMathTextHtml(contohKasus.soal)}</p>
                <p style="margin:0;font-size:14px;line-height:1.55;color:var(--text-muted);"><strong>Pembahasan:</strong> ${renderMathTextHtml(contohKasus.pembahasan)}</p>
              </div>
            ` : ''}
          </section>
        ` : ''}

        <section class="card stack-md" style="margin-top:12px;">
          <div>
            <h2 style="margin:0;font-size:17px;">Video Penjelasan (YouTube)</h2>
            <p class="page-subtitle" style="margin:2px 0 0;">Cari video tutorial pilihanmu atau tempel link/ID YouTube untuk diputar di sini.</p>
          </div>

          ${videoId ? `
            ${!isOnline ? `<div class="card-muted" style="font-size:13px;color:var(--flame);">Kamu sedang offline. Video YouTube butuh koneksi internet, tapi ringkasan materi, catatan, dan latihan soal tetap jalan offline.</div>` : ''}
            <div class="video-frame-wrap">
              <iframe
                src="https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0"
                title="${escapeHtml(cleanTitle)}"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowfullscreen
                loading="lazy"
              ></iframe>
            </div>
            <div class="row-between">
              <span class="form-hint">Jika pemutar diblokir pemilik video:</span>
              <a
                href="https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-secondary"
              >Buka di YouTube</a>
            </div>
          ` : `
            <div class="video-placeholder">
              <strong>Belum ada video terpasang</strong>
              <p class="page-subtitle" style="margin:0;max-width:360px;">Buka pencarian YouTube terkurasi untuk topik ini (contoh kanal: Privat Al Faiz, Edcent.id, Zenius), lalu tempel ID/link videonya di bawah.</p>
              <a
                href="https://www.youtube.com/results?search_query=${encodeURIComponent(ytQuery)}"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-primary"
              >Cari Video di YouTube</a>
            </div>
          `}

          <details class="card-muted">
            <summary style="cursor:pointer;font-weight:600;font-size:14px;">Atur / Tempel YouTube Video ID</summary>
            <div class="stack-sm" style="margin-top:10px;">
              <label class="form-label" for="video-id-input">ID atau Link YouTube</label>
              <div class="row-wrap">
                <input
                  type="text"
                  id="video-id-input"
                  class="input"
                  style="flex:1;min-width:140px;"
                  placeholder="Contoh: link youtube.com/watch?v=..."
                  value="${escapeHtml(topic.youtube_video_id || '')}"
                >
                <button type="button" class="btn btn-primary" id="save-video-id-btn">Simpan ID</button>
              </div>
            </div>
          </details>
        </section>

        ${sumberList.length > 0 ? `
          <section class="card stack-sm" style="margin-top:12px;">
            <h2 style="margin:0;font-size:17px;">Sumber & Referensi Resmi</h2>
            <div class="stack-sm">
              ${sumberList.map((src) => {
                const safeSrcUrl = sanitizeExternalUrl(src?.url);
                if (!safeSrcUrl) {
                  return `
                    <div class="card-muted row-between" style="color:var(--text-muted);">
                      <div style="min-width:0;flex:1;">
                        <strong style="font-size:13.5px;display:block;">${escapeHtml(src?.nama || 'Referensi')}</strong>
                        <span class="form-hint" style="font-size:12px;">Tautan tidak tersedia atau tidak valid</span>
                      </div>
                    </div>
                  `;
                }
                return `
                  <a
                    href="${escapeHtml(safeSrcUrl)}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="card-muted row-between"
                    style="color:var(--text);text-decoration:none;"
                  >
                    <div style="min-width:0;flex:1;">
                      <strong style="font-size:13.5px;display:block;">${escapeHtml(src?.nama || 'Referensi')}</strong>
                      <span class="form-hint" style="font-size:12px;">${escapeHtml(safeSrcUrl)}</span>
                    </div>
                    ${getIconSvg('chevronRight', 16)}
                  </a>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}

        <section class="card stack-md" style="margin-top:12px;">
          <div>
            <h2 style="margin:0;font-size:17px;">Status Belajar</h2>
            <p class="page-subtitle" style="margin:2px 0 0;">${topic.xpRewarded ? 'Bonus +25 XP untuk topik ini sudah diklaim.' : 'Tandai progres topik ini (+25 XP sekali saat Selesai pertama kali).'}</p>
          </div>
          <div class="segmented" role="group" aria-label="Status topik materi">
            <button type="button" class="segmented-btn ${topic.status === 'belum' ? 'active' : ''}" data-status-val="belum">Belum</button>
            <button type="button" class="segmented-btn ${topic.status === 'sedang' ? 'active' : ''}" data-status-val="sedang">Sedang</button>
            <button type="button" class="segmented-btn ${topic.status === 'selesai' ? 'active' : ''}" data-status-val="selesai">Selesai</button>
          </div>
        </section>

        <section class="card stack-md" style="margin-top:12px;">
          <div class="row-between">
            <h2 style="margin:0;font-size:17px;">Catatan Pribadi</h2>
            <span class="form-hint" id="notes-save-hint">Tersimpan lokal</span>
          </div>
          <textarea
            id="materi-notes-input"
            class="textarea"
            placeholder="Tulis rumus penting, ringkasan konsep, atau jebakan soal di sini..."
          >${escapeHtml(topic.catatan || '')}</textarea>
          <button type="button" class="btn btn-secondary" id="save-notes-btn">Simpan Catatan</button>
        </section>

        <section class="card stack-sm" style="margin-top:12px;">
          <h2 style="margin:0;font-size:17px;">Siap Uji Pemahaman?</h2>
          <p class="page-subtitle" style="margin:0;">
            ${linkedQuestions.length > 0
              ? `Tersedia ${linkedQuestions.length} soal latihan yang terhubung langsung dengan topik ini.`
              : `Akan menggunakan ${fallbackQuestions.length} soal latihan dari subtest terkait.`
            }
          </p>
          <button type="button" class="btn btn-primary btn-full" id="practice-topic-btn" ${fallbackQuestions.length === 0 ? 'disabled' : ''}>
            Latihan Topik Ini (${fallbackQuestions.length} soal)
          </button>
        </section>
      `;

      container.querySelector('#materi-back-btn').addEventListener('click', () => {
        sessionStorage.setItem('snbt_belajar_tab', 'materi');
        navigate('#belajar');
      });

      container.querySelector('#save-video-id-btn').addEventListener('click', async () => {
        const rawVal = container.querySelector('#video-id-input').value;
        const cleanId = extractYouTubeId(rawVal);
        topic.youtube_video_id = cleanId;
        await updateMateri(topic);
        showToast(cleanId ? 'YouTube Video ID tersimpan.' : 'YouTube Video ID dikosongkan.');
        renderView();
      });

      let isUpdatingStatus = false;
      container.querySelectorAll('[data-status-val]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (isUpdatingStatus) return;
          const nextStatus = btn.dataset.statusVal;
          if (nextStatus === topic.status) return;
          isUpdatingStatus = true;

          try {
            const latestProfile = await getProfile();
            const rewardedSet = new Set(latestProfile?.rewardedMateriIds || []);
            const alreadyRewarded = Boolean(topic.xpRewarded) || rewardedSet.has(topic.id);
            const grantXp = nextStatus === 'selesai' && !alreadyRewarded;

            topic.status = nextStatus;
            if (grantXp) {
              topic.xpRewarded = true;
            }
            await updateMateri(topic);
            vibrateTap();

            if (grantXp) {
              if (latestProfile) {
                rewardedSet.add(topic.id);
                await saveProfile({ ...latestProfile, rewardedMateriIds: [...rewardedSet] });
              }
              const todayStr = getLocalDateString();
              const prevDaily = (await getDailyActivity(todayStr)) || {
                date: todayStr,
                questionsAnswered: 0,
                correctCount: 0,
                materiFinished: 0,
                studySeconds: 0,
                rewardedQuestionIds: [],
                goalMet: false,
                xpEarned: 0
              };
              await saveDailyActivity({
                ...prevDaily,
                materiFinished: (prevDaily.materiFinished || 0) + 1,
                xpEarned: (prevDaily.xpEarned || 0) + MATERI_FINISH_XP
              });
              const motRes = await reconcileMotivationState({ extraXp: MATERI_FINISH_XP });
              vibrateSuccess();
              playComplete();
              if (motRes?.leveledUp) {
                showToast(`Topik selesai! Naik ke Level ${motRes.newLevel}! (+${MATERI_FINISH_XP} XP)`);
              } else {
                showToast(`Topik selesai! +${MATERI_FINISH_XP} XP`);
              }
            } else {
              showToast('Status materi diperbarui.');
            }
            renderView();
          } finally {
            isUpdatingStatus = false;
          }
        });
      });

      const notesEl = container.querySelector('#materi-notes-input');
      const hintEl = container.querySelector('#notes-save-hint');
      notesEl.addEventListener('input', () => {
        hintEl.textContent = 'Belum disimpan';
      });

      const saveNotesAction = async () => {
        topic.catatan = notesEl.value;
        await updateMateri(topic);
        hintEl.textContent = 'Tersimpan lokal';
        showToast('Catatan tersimpan.');
      };

      container.querySelector('#save-notes-btn').addEventListener('click', saveNotesAction);

      container.querySelector('#practice-topic-btn')?.addEventListener('click', async () => {
        if (notesEl.value !== topic.catatan) {
          topic.catatan = notesEl.value;
          await updateMateri(topic);
        }
        const payload = buildQuizSessionPayload({
          mode: 'latihan',
          title: `Latihan: ${topic.judul.replace('(isi video ID)', '').trim()}`,
          questions: shuffleArray(fallbackQuestions),
          timerMinutes: 0,
          subtestId: topic.subtest
        });
        await saveActiveQuiz(payload);
        navigate('#quiz');
      });
    };

    renderView();
  } catch (err) {
    container.innerHTML = renderErrorState({
      title: 'Gagal memuat materi',
      message: err.message || 'Coba muat ulang halaman.',
      retryId: 'retry-materi-btn'
    });
    container.querySelector('#retry-materi-btn')?.addEventListener('click', () => renderMateriPlayerView(container, topicId, navigate));
  }
}
