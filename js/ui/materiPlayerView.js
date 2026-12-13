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
import { reconcileMotivationState } from '../domain/motivation.js';
import { vibrateTap, vibrateSuccess } from '../services/haptics.js';
import { escapeHtml, renderEmptyState, renderErrorState, renderLoadingSkeleton, showToast } from './components.js';

export function extractYouTubeId(input) {
  const raw = (input || '').trim();
  if (!raw) return '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.hostname.includes('youtu.be')) {
      return url.pathname.replace(/^\//, '').slice(0, 11);
    }
    const vParam = url.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
    const parts = url.pathname.split('/').filter(Boolean);
    const embedIdx = parts.indexOf('embed');
    if (embedIdx >= 0 && parts[embedIdx + 1]) {
      return parts[embedIdx + 1].slice(0, 11);
    }
  } catch {
    // Bukan URL valid
  }
  return raw;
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

      container.innerHTML = `
        <header class="page-header">
          <div>
            <button type="button" class="btn btn-ghost" id="materi-back-btn" style="padding:6px 10px;margin-bottom:8px;">Kembali ke Belajar</button>
            <div class="row-wrap">
              <span class="chip chip-primary">${escapeHtml(subtestMap.get(topic.subtest) || topic.subtest)}</span>
              <span class="chip ${topic.status === 'selesai' ? 'chip-correct' : topic.status === 'sedang' ? 'chip-flame' : ''}">
                Status: ${topic.status === 'selesai' ? 'Selesai' : topic.status === 'sedang' ? 'Sedang' : 'Belum'}
              </span>
            </div>
            <h1 class="page-title" style="margin-top:8px;">${escapeHtml(topic.judul)}</h1>
          </div>
        </header>

        <section class="card stack-md">
          ${videoId ? `
            ${!isOnline ? `<div class="card-muted" style="font-size:13px;color:var(--flame);">Kamu sedang offline. Video YouTube butuh koneksi internet, tapi catatan dan latihan soal tetap jalan offline.</div>` : ''}
            <div class="video-frame-wrap">
              <iframe
                src="https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0"
                title="${escapeHtml(topic.judul)}"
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
              <strong>Video belum diisi (isi video ID)</strong>
              <p class="page-subtitle" style="margin:0;max-width:340px;">Tempel ID atau tautan YouTube di bawah, atau perbarui file assets/materi.json.</p>
              <a
                href="https://www.youtube.com/results?search_query=${encodeURIComponent('UTBK SNBT ' + topic.judul.replace('(isi video ID)', '').trim())}"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-secondary"
              >Buka di YouTube</a>
            </div>
          `}

          <details class="card-muted">
            <summary style="cursor:pointer;font-weight:600;font-size:14px;">Atur / Ubah YouTube Video ID</summary>
            <div class="stack-sm" style="margin-top:10px;">
              <label class="form-label" for="video-id-input">ID atau Link YouTube</label>
              <div class="row-wrap">
                <input
                  type="text"
                  id="video-id-input"
                  class="input"
                  style="flex:1;min-width:180px;"
                  placeholder="Contoh: dQw4w9WgXcQ atau URL youtube.com"
                  value="${escapeHtml(topic.youtube_video_id || '')}"
                >
                <button type="button" class="btn btn-primary" id="save-video-id-btn">Simpan ID</button>
              </div>
            </div>
          </details>
        </section>

        <section class="card stack-md" style="margin-top:12px;">
          <div>
            <h2 style="margin:0;font-size:17px;">Status Belajar</h2>
            <p class="page-subtitle" style="margin:2px 0 0;">Tandai progres topik ini secara manual.</p>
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
              : `Belum ada soal tertaut khusus; akan menggunakan ${fallbackQuestions.length} soal dari subtest terkait.`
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

      container.querySelectorAll('[data-status-val]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const nextStatus = btn.dataset.statusVal;
          const prevStatus = topic.status;
          topic.status = nextStatus;
          await updateMateri(topic);
          vibrateTap();

          if (nextStatus === 'selesai' && prevStatus !== 'selesai') {
            const todayStr = getLocalDateString();
            const prevDaily = (await getDailyActivity(todayStr)) || {
              date: todayStr,
              questionsAnswered: 0,
              correctCount: 0,
              materiFinished: 0,
              studySeconds: 0,
              goalMet: false,
              xpEarned: 0
            };
            await saveDailyActivity({
              ...prevDaily,
              materiFinished: (prevDaily.materiFinished || 0) + 1,
              xpEarned: (prevDaily.xpEarned || 0) + 25
            });
            const motRes = await reconcileMotivationState({ extraXp: 25 });
            vibrateSuccess();
            if (motRes?.leveledUp) {
              showToast(`Topik selesai! Naik ke Level ${motRes.newLevel}!`);
            } else {
              showToast('Topik selesai! +25 XP');
            }
          } else {
            showToast('Status materi diperbarui.');
          }
          renderView();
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
