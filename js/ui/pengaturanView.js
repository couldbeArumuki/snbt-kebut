import {
  getAllAttempts,
  getAllMateri,
  getAllQuestions,
  getAllSessions
} from '../db/database.js';
import {
  buildProgressExportObject,
  downloadJsonFile,
  getExportFilename,
  importMateriJson,
  importProgressJson,
  importQuestionsJson
} from '../services/backup.js';
import { GEMINI_MODEL, testGeminiConnection } from '../services/geminiCoach.js';
import { isNotificationSupported, requestNotificationPermission } from '../services/reminder.js';
import { playComplete } from '../services/sound.js';
import { loadSettings, resetSettings, saveSettings } from '../state/settings.js';
import { escapeHtml, openModal, showToast } from './components.js';
import { getIconSvg } from './icons.js';

export function applyTheme(theme) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', resolved);
  const meta = document.getElementById('meta-theme-color');
  if (meta) {
    meta.setAttribute('content', resolved === 'light' ? '#EAF0F7' : '#0A111B');
  }
}

function getInitials(name) {
  const cleaned = (name || '').trim();
  if (!cleaned) return 'SK';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getDaysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays;
}

function formatCountdownBadge(dateStr) {
  const days = getDaysUntil(dateStr);
  if (days === null) return { value: '—', label: 'Tanggal UTBK' };
  if (days > 0) return { value: `H-${days}`, label: 'menuju UTBK' };
  if (days === 0) return { value: 'H-0', label: 'Hari UTBK!' };
  return { value: 'Selesai', label: 'Jadwal lewat' };
}

export async function renderPengaturanView(container) {
  const settings = loadSettings();
  const notifSupported = isNotificationSupported();
  const notifPerm = notifSupported ? Notification.permission : 'unsupported';

  let bankStats = { questions: 0, materi: 0, sessions: 0, attempts: 0 };
  try {
    const [qs, mats, sess, atts] = await Promise.all([
      getAllQuestions(),
      getAllMateri(),
      getAllSessions(),
      getAllAttempts()
    ]);
    bankStats = {
      questions: qs.length,
      materi: mats.length,
      sessions: sess.length,
      attempts: atts.length
    };
  } catch {
    // Biarkan default 0 jika IndexedDB sedang sibuk
  }

  const displayName = (settings.profileName || '').trim() || 'Pelajar SNBT';
  const displayTarget = (settings.profileTarget || '').trim() || 'Atur target PTN & jurusanmu';
  const initials = getInitials(settings.profileName);
  const countdown = formatCountdownBadge(settings.utbkDate);
  const notifLabel = notifPerm === 'granted'
    ? 'Izin aktif'
    : notifPerm === 'denied'
      ? 'Izin ditolak'
      : notifPerm === 'unsupported'
        ? 'In-app saja'
        : 'Banner in-app';
  const goalPresets = [5, 10, 15, 20];

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1 class="page-title">Pengaturan</h1>
        <p class="page-subtitle">Preferensi lokal, jadwal belajar, dan cadangan data perangkat ini.</p>
      </div>
    </header>

    <!-- Apple ID-style Profile Hero Card -->
    <section class="settings-list">
      <div class="settings-row settings-profile-card">
        <div class="row-wrap" style="gap:12px;flex-wrap:nowrap;min-width:0;flex:1;">
          <div class="settings-avatar-lg" id="settings-avatar-preview" aria-hidden="true">${escapeHtml(initials)}</div>
          <div class="settings-row-copy">
            <strong style="font-size:17px;letter-spacing:-0.02em;overflow-wrap:break-word;" id="settings-name-preview">${escapeHtml(displayName)}</strong>
            <span class="settings-row-desc" id="settings-target-preview">${escapeHtml(displayTarget)}</span>
          </div>
        </div>
        <div class="settings-countdown" id="settings-countdown-box">
          <span class="settings-countdown-num tabular-nums">${escapeHtml(countdown.value)}</span>
          <span class="settings-countdown-label">${escapeHtml(countdown.label)}</span>
        </div>
      </div>

      <details class="settings-disclosure" id="profile-disclosure">
        <summary class="settings-row">
          <div class="settings-row-copy">
            <span class="settings-row-title" style="color:var(--primary);">Ubah Profil Lokal</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
        </summary>
        <div class="settings-expand">
          <div class="form-group">
            <label class="form-label" for="profile-name-input">Nama Panggilan</label>
            <input type="text" id="profile-name-input" class="input" maxlength="40" placeholder="Contoh: Raka" value="${escapeHtml(settings.profileName || '')}">
          </div>
          <div class="form-group">
            <label class="form-label" for="profile-target-input">Target PTN / Jurusan</label>
            <input type="text" id="profile-target-input" class="input" maxlength="80" placeholder="Contoh: Teknik Informatika ITB" value="${escapeHtml(settings.profileTarget || '')}">
          </div>
          <button type="button" class="btn btn-primary btn-full" id="save-profile-btn">Simpan Profil</button>
          <span class="form-hint">Hanya tersimpan di perangkat ini dan tidak dibagikan ke siapa pun.</span>
        </div>
      </details>
    </section>

    <!-- Grouped Preferences -->
    <div class="settings-group" style="margin-top:18px;">
      <span class="settings-group-label">Preferensi</span>
      <section class="settings-list">
        <div class="settings-row settings-row-wrap">
          <div class="settings-row-copy">
            <span class="settings-row-title">Tema Tampilan</span>
            <span class="settings-row-desc">Daylight glass atau obsidian aurora.</span>
          </div>
          <div class="segmented" style="width:min(100%, 168px);flex-shrink:0;" role="group" aria-label="Pilih tema tampilan">
            <button type="button" class="segmented-btn ${settings.theme === 'dark' ? 'active' : ''}" data-theme-val="dark">Gelap</button>
            <button type="button" class="segmented-btn ${settings.theme === 'light' ? 'active' : ''}" data-theme-val="light">Terang</button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-row-copy">
            <span class="settings-row-title">Efek Suara</span>
            <span class="settings-row-desc">Bunyi klik halus saat menekan tombol & menjawab.</span>
          </div>
          <div class="settings-row-end">
            ${settings.soundEnabled ? `<button type="button" class="settings-test-sfx" id="test-sound-btn">Tes</button>` : ''}
            <button
              type="button"
              class="ios-switch"
              id="toggle-sound-btn"
              role="switch"
              aria-checked="${Boolean(settings.soundEnabled)}"
              aria-label="Aktifkan efek suara"
            ></button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-row-copy">
            <span class="settings-row-title">Pengingat Harian</span>
            <span class="settings-row-desc">${escapeHtml(notifLabel)}${settings.reminderEnabled ? ` · Jam ${escapeHtml(settings.reminderTime || '19:30')}` : ''}</span>
          </div>
          <button
            type="button"
            class="ios-switch"
            id="toggle-reminder-switch"
            role="switch"
            aria-checked="${Boolean(settings.reminderEnabled)}"
            aria-label="Aktifkan pengingat harian"
          ></button>
        </div>

        ${settings.reminderEnabled ? `
          <div class="settings-expand">
            <div class="row-between">
              <label class="form-label" for="reminder-time-input">Jam Pengingat</label>
              <div class="row-wrap" style="flex-wrap:nowrap;">
                <input type="time" id="reminder-time-input" class="input" style="min-height:40px;padding:6px 10px;width:auto;" value="${escapeHtml(settings.reminderTime || '19:30')}">
                <button type="button" class="btn btn-secondary" id="save-reminder-btn" style="min-height:40px;padding:6px 14px;font-size:13px;">Simpan</button>
              </div>
            </div>
          </div>
        ` : ''}
      </section>
    </div>

    <!-- Grouped Target & UTBK Schedule -->
    <div class="settings-group">
      <span class="settings-group-label">Target & Jadwal</span>
      <section class="settings-list">
        <div class="settings-row settings-row-wrap" style="align-items:flex-start;">
          <div class="settings-row-copy" style="width:100%;">
            <span class="settings-row-title">Target Soal Harian</span>
            <span class="settings-row-desc">Pilih cepat atau ketik angka sendiri (streak aktif jika salah satu target tercapai).</span>
          </div>
          <div class="preset-row" style="width:100%;margin-top:4px;" role="group" aria-label="Pilih cepat target soal harian">
            ${goalPresets.map((val) => `
              <button type="button" class="preset-btn tabular-nums ${Number(settings.dailyGoalQuestions) === val ? 'active' : ''}" data-goal-preset="${val}">${val} soal</button>
            `).join('')}
          </div>
        </div>

        <div class="settings-expand">
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="goal-questions-input">Soal / Hari</label>
              <input type="number" min="1" max="200" id="goal-questions-input" class="input tabular-nums" value="${settings.dailyGoalQuestions}">
            </div>
            <div class="form-group">
              <label class="form-label" for="goal-materi-input">Materi / Hari</label>
              <input type="number" min="1" max="20" id="goal-materi-input" class="input tabular-nums" value="${settings.dailyGoalMateri}">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="utbk-date-input">Tanggal UTBK</label>
            <input type="date" id="utbk-date-input" class="input" value="${escapeHtml(settings.utbkDate)}">
          </div>

          <button type="button" class="btn btn-primary btn-full" id="save-goals-btn">Simpan Target & Jadwal</button>
        </div>
      </section>
    </div>

    <!-- Collapsible Optional AI Coach -->
    <div class="settings-group">
      <span class="settings-group-label">Opsional</span>
      <section class="settings-list">
        <details class="settings-disclosure" id="ai-coach-disclosure">
          <summary class="settings-row">
            <div class="settings-row-copy">
              <span class="settings-row-title">AI Coach (Gemini API)</span>
              <span class="settings-row-desc">Analisis tambahan saat bedah sesi (model: ${escapeHtml(GEMINI_MODEL)}).</span>
            </div>
            <div class="settings-row-end">
              <span class="settings-row-value ${settings.geminiApiKey ? 'is-good' : ''}">${settings.geminiApiKey ? 'Aktif' : 'Kosong'}</span>
              <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
            </div>
          </summary>

          <div class="settings-expand">
            <div class="card-muted" style="font-size:12.5px;">
              <strong>Keamanan Key:</strong> Disimpan lokal di <code>localStorage</code> browser perangkat ini dan dikirim langsung ke Google Gemini hanya saat kamu meminta analisis.
            </div>

            <div class="form-group">
              <label class="form-label" for="gemini-key-input">Gemini API Key</label>
              <div class="row-wrap">
                <input
                  type="password"
                  id="gemini-key-input"
                  class="input"
                  style="flex:1;min-width:140px;"
                  autocomplete="off"
                  placeholder="Tempel API key AIza..."
                  value="${escapeHtml(settings.geminiApiKey || '')}"
                >
                <button type="button" class="btn btn-ghost" id="toggle-key-vis-btn">Tampilkan</button>
              </div>
            </div>

            <div class="row-wrap">
              <button type="button" class="btn btn-primary" id="save-key-btn" style="flex:1;">Simpan Key</button>
              <button type="button" class="btn btn-secondary" id="test-key-btn" style="flex:1;">Tes Koneksi</button>
            </div>

            <div id="gemini-test-status" class="form-hint" aria-live="polite"></div>

            <details class="card-muted" style="font-size:12.5px;">
              <summary style="cursor:pointer;font-weight:600;">Cara dapat API key gratis dari Google AI Studio</summary>
              <ol style="margin:8px 0 0;padding-left:18px;line-height:1.55;">
                <li>Buka <code>aistudio.google.com/apikey</code> dan login dengan akun Google.</li>
                <li>Klik <strong>Create API key</strong> lalu pilih proyek baru atau yang sudah ada.</li>
                <li>Salin key tersebut dan tempel ke kolom di atas, lalu tekan <strong>Tes Koneksi</strong>.</li>
              </ol>
            </details>
          </div>
        </details>
      </section>
    </div>

    <!-- Grouped Data & Backup List Rows -->
    <div class="settings-group">
      <span class="settings-group-label">Data & Cadangan</span>
      <section class="settings-list">
        <button type="button" class="settings-row settings-action-row" id="export-progress-btn">
          <div class="settings-row-copy">
            <span class="settings-row-title" style="color:var(--primary);">Ekspor Progress (.json)</span>
            <span class="settings-row-desc tabular-nums">${bankStats.sessions} sesi · ${bankStats.attempts} jawaban tercatat</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
        </button>

        <label class="settings-row settings-action-row" for="import-progress-file">
          <div class="settings-row-copy">
            <span class="settings-row-title">Impor Progress (.json)</span>
            <span class="settings-row-desc">Pulihkan riwayat belajar dari file cadangan.</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
          <input type="file" id="import-progress-file" accept=".json,application/json" style="display:none;">
        </label>

        <label class="settings-row settings-action-row" for="import-soal-file">
          <div class="settings-row-copy">
            <span class="settings-row-title">Impor Bank Soal (.json)</span>
            <span class="settings-row-desc tabular-nums">${bankStats.questions} soal tersedia saat ini</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
          <input type="file" id="import-soal-file" accept=".json,application/json" style="display:none;">
        </label>

        <label class="settings-row settings-action-row" for="import-materi-file">
          <div class="settings-row-copy">
            <span class="settings-row-title">Impor Materi (.json)</span>
            <span class="settings-row-desc tabular-nums">${bankStats.materi} topik materi tersimpan</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
          <input type="file" id="import-materi-file" accept=".json,application/json" style="display:none;">
        </label>
      </section>
      <span class="settings-group-note">Demi keamanan, API key Gemini tidak ikut diekspor dalam file cadangan.</span>
      <div id="backup-feedback" aria-live="polite" style="margin-top:4px;"></div>
    </div>

    <!-- About & Safe Reset -->
    <div class="settings-group">
      <span class="settings-group-label">Tentang</span>
      <section class="settings-list">
        <div class="settings-row">
          <div class="settings-row-copy">
            <span class="settings-row-title">Penyimpanan Offline</span>
            <span class="settings-row-desc">SNBT Kebut · IndexedDB & localStorage</span>
          </div>
          <span class="settings-row-value tabular-nums">${bankStats.questions} soal</span>
        </div>

        <button type="button" class="settings-row settings-action-row is-danger" id="reset-settings-btn">
          <div class="settings-row-copy">
            <span class="settings-row-title">Kembalikan Pengaturan Default</span>
            <span class="settings-row-desc">Reset tema, suara, target & pengingat (riwayat belajar tetap aman).</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
        </button>
      </section>
    </div>
  `;

  // Profile live save
  container.querySelector('#save-profile-btn').addEventListener('click', () => {
    const profileName = container.querySelector('#profile-name-input').value.trim();
    const profileTarget = container.querySelector('#profile-target-input').value.trim();
    saveSettings({ profileName, profileTarget });
    container.querySelector('#settings-avatar-preview').textContent = getInitials(profileName);
    container.querySelector('#settings-name-preview').textContent = profileName || 'Pelajar SNBT';
    container.querySelector('#settings-target-preview').textContent = profileTarget || 'Atur target PTN & jurusanmu';
    container.querySelector('#profile-disclosure').open = false;
    showToast('Profil lokal tersimpan.');
  });

  // Theme segmented control
  container.querySelectorAll('[data-theme-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = btn.dataset.themeVal;
      saveSettings({ theme: nextTheme });
      applyTheme(nextTheme);
      showToast(`Tema diubah ke mode ${nextTheme === 'light' ? 'terang' : 'gelap'}.`);
      renderPengaturanView(container);
    });
  });

  // Sound iOS switch + Test SFX button
  container.querySelector('#toggle-sound-btn').addEventListener('click', () => {
    const next = !loadSettings().soundEnabled;
    saveSettings({ soundEnabled: next });
    showToast(next ? 'Efek suara diaktifkan.' : 'Efek suara dimatikan.');
    renderPengaturanView(container);
  });

  container.querySelector('#test-sound-btn')?.addEventListener('click', () => {
    playComplete();
  });

  // Reminder iOS switch + time picker
  container.querySelector('#toggle-reminder-switch').addEventListener('click', async () => {
    const cur = loadSettings();
    const enabled = !cur.reminderEnabled;
    const timeVal = cur.reminderTime || '19:30';
    if (enabled && isNotificationSupported() && Notification.permission === 'default') {
      await requestNotificationPermission();
    }
    saveSettings({ reminderEnabled: enabled, reminderTime: timeVal });
    showToast(enabled ? `Pengingat aktif jam ${timeVal}.` : 'Pengingat dinonaktifkan.');
    renderPengaturanView(container);
  });

  const reminderTimeInput = container.querySelector('#reminder-time-input');
  const saveReminderTime = () => {
    const timeVal = reminderTimeInput?.value || '19:30';
    saveSettings({ reminderTime: timeVal });
    showToast(`Jam pengingat diperbarui ke ${timeVal}.`);
  };
  reminderTimeInput?.addEventListener('change', saveReminderTime);
  container.querySelector('#save-reminder-btn')?.addEventListener('click', saveReminderTime);

  // Quick goal presets
  container.querySelectorAll('[data-goal-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.goalPreset);
      saveSettings({ dailyGoalQuestions: val });
      const input = container.querySelector('#goal-questions-input');
      if (input) input.value = String(val);
      container.querySelectorAll('[data-goal-preset]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.goalPreset) === val);
      });
      showToast(`Target harian diubah ke ${val} soal.`);
    });
  });

  // Goals & UTBK Date save
  container.querySelector('#save-goals-btn').addEventListener('click', () => {
    const qVal = Math.max(1, Math.min(200, Number(container.querySelector('#goal-questions-input').value) || 10));
    const mVal = Math.max(1, Math.min(20, Number(container.querySelector('#goal-materi-input').value) || 1));
    const dateVal = container.querySelector('#utbk-date-input').value || '2027-05-15';
    saveSettings({ dailyGoalQuestions: qVal, dailyGoalMateri: mVal, utbkDate: dateVal });
    const cd = formatCountdownBadge(dateVal);
    container.querySelector('#settings-countdown-box').innerHTML = `
      <span class="settings-countdown-num tabular-nums">${escapeHtml(cd.value)}</span>
      <span class="settings-countdown-label">${escapeHtml(cd.label)}</span>
    `;
    container.querySelectorAll('[data-goal-preset]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.goalPreset) === qVal);
    });
    showToast('Target harian dan tanggal UTBK tersimpan.');
  });

  // Gemini AI Coach controls
  const keyInput = container.querySelector('#gemini-key-input');
  const toggleVisBtn = container.querySelector('#toggle-key-vis-btn');
  const testStatusEl = container.querySelector('#gemini-test-status');

  toggleVisBtn.addEventListener('click', () => {
    const isHidden = keyInput.type === 'password';
    keyInput.type = isHidden ? 'text' : 'password';
    toggleVisBtn.textContent = isHidden ? 'Sembunyikan' : 'Tampilkan';
  });

  container.querySelector('#save-key-btn').addEventListener('click', () => {
    const val = keyInput.value.trim();
    saveSettings({ geminiApiKey: val });
    showToast(val ? 'API key disimpan lokal.' : 'API key dihapus.');
    renderPengaturanView(container);
  });

  container.querySelector('#test-key-btn').addEventListener('click', async () => {
    const val = keyInput.value.trim();
    saveSettings({ geminiApiKey: val });
    testStatusEl.style.color = 'var(--text-muted)';
    testStatusEl.textContent = 'Menghubungi Gemini API...';
    try {
      const res = await testGeminiConnection(val);
      testStatusEl.style.color = 'var(--correct)';
      testStatusEl.textContent = `Berhasil (${res.model}): ${res.reply}`;
    } catch (err) {
      testStatusEl.style.color = 'var(--wrong)';
      testStatusEl.textContent = err.message || 'Gagal terhubung ke Gemini.';
    }
  });

  // Backup / Import / Export handlers
  const feedbackEl = container.querySelector('#backup-feedback');
  const showValidationErrors = (title, errors) => {
    feedbackEl.innerHTML = `
      <div class="card-muted" style="border-color:var(--wrong-border);font-size:13px;">
        <strong style="color:var(--wrong);">${escapeHtml(title)}</strong>
        <ul style="margin:6px 0 0;padding-left:18px;">
          ${errors.slice(0, 12).map((e) => `<li>${escapeHtml(e)}</li>`).join('')}
          ${errors.length > 12 ? `<li>...dan ${errors.length - 12} kesalahan lainnya.</li>` : ''}
        </ul>
      </div>
    `;
  };

  const showImportSuccess = (msg) => {
    feedbackEl.innerHTML = `
      <div class="card-muted" style="border-color:var(--correct-border);color:var(--correct);font-size:13px;">
        ${escapeHtml(msg)}
      </div>
    `;
  };

  container.querySelector('#import-soal-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await importQuestionsJson(text);
    if (!res.ok) {
      showValidationErrors('Impor Soal gagal:', res.errors);
    } else {
      showImportSuccess(`Impor Soal berhasil: ${res.added} soal baru ditambahkan, ${res.updated} soal diperbarui.`);
      showToast(`${res.total} soal berhasil diimpor.`);
    }
    e.target.value = '';
  });

  container.querySelector('#import-materi-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await importMateriJson(text);
    if (!res.ok) {
      showValidationErrors('Impor Materi gagal:', res.errors);
    } else {
      showImportSuccess(`Impor Materi berhasil: ${res.added} topik baru, ${res.updated} topik diperbarui.`);
      showToast(`${res.total} topik materi berhasil diimpor.`);
    }
    e.target.value = '';
  });

  container.querySelector('#export-progress-btn').addEventListener('click', async () => {
    try {
      const payload = await buildProgressExportObject();
      downloadJsonFile(payload, getExportFilename());
      showImportSuccess(`Cadangan diunduh (${payload.sessions.length} sesi, ${payload.attempts.length} jawaban).`);
      showToast('Ekspor progress selesai.');
    } catch (err) {
      showValidationErrors('Ekspor gagal:', [err.message || 'Tidak dapat membuat file cadangan.']);
    }
  });

  container.querySelector('#import-progress-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await importProgressJson(text);
    if (!res.ok) {
      showValidationErrors('Impor Progress gagal:', res.errors);
    } else {
      const latest = loadSettings();
      applyTheme(latest.theme);
      showImportSuccess(`Progress dipulihkan: ${res.sessionsCount} sesi, ${res.attemptsCount} riwayat jawaban, ${res.daysCount} hari aktivitas.`);
      showToast('Progress berhasil dipulihkan.');
    }
    e.target.value = '';
  });

  // Safe preference reset with confirmation modal
  container.querySelector('#reset-settings-btn').addEventListener('click', () => {
    openModal({
      title: 'Reset Pengaturan?',
      bodyHtml: `
        <p class="page-subtitle" style="margin:0;">
          Tema, efek suara, target harian, pengingat, dan profil lokal akan dikembalikan ke bawaan. Riwayat sesi, nilai, XP, dan bank soalmu <strong>tidak</strong> dihapus.
        </p>
      `,
      actions: [
        { label: 'Batal', variant: 'btn-ghost', onClick: (close) => close() },
        {
          label: 'Reset Pengaturan',
          variant: 'btn-danger',
          onClick: (close) => {
            const next = resetSettings();
            applyTheme(next.theme);
            close();
            showToast('Pengaturan dikembalikan ke default.');
            renderPengaturanView(container);
          }
        }
      ]
    });
  });
}
