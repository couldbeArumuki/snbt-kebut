import {
  getAllAttempts,
  getAllMateri,
  getAllQuestions,
  getAllSessions,
  resetAllLocalUserData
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
import { getInstallState, onInstallStateChange, promptPwaInstall } from '../services/pwaInstall.js';
import { playComplete } from '../services/sound.js';
import { loadSettings, resetSettings, saveSettings } from '../state/settings.js';
import { escapeHtml, openModal, renderAvatarHtml, showToast } from './components.js';
import { getIconSvg } from './icons.js';

function syncThemeColorMeta() {
  const meta = document.getElementById('meta-theme-color');
  if (!meta) return;
  const resolvedTheme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const resolvedStyle = document.documentElement.getAttribute('data-style') === 'ringan' ? 'ringan' : 'glass';
  if (resolvedStyle === 'ringan') {
    meta.setAttribute('content', resolvedTheme === 'light' ? '#F3F6FA' : '#000000');
  } else {
    meta.setAttribute('content', resolvedTheme === 'light' ? '#EAF0F7' : '#000000');
  }
}

export function applyTheme(theme) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', resolved);
  syncThemeColorMeta();
}

export function applyUiStyle(uiStyle) {
  const resolved = uiStyle === 'ringan' ? 'ringan' : 'glass';
  document.documentElement.setAttribute('data-style', resolved);
  syncThemeColorMeta();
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

export async function renderPengaturanView(container, _navigate, focusSection = '') {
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
  const installState = getInstallState();
  const installStatusText = installState.installed
    ? 'Sudah terpasang'
    : installState.canPrompt
      ? 'Siap dipasang'
      : 'Panduan instal';
  const installDescText = installState.installed
    ? 'Berjalan layar penuh sebagai aplikasi terpasang di perangkat ini.'
    : installState.canPrompt
      ? 'Pasang langsung ke layar utama Android — jalan penuh tanpa browser & offline.'
      : 'Tambahkan ke layar utama HP agar tampil layar penuh seperti aplikasi.';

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
          ${renderAvatarHtml({ name: settings.profileName, photoUrl: settings.profilePhotoUrl, className: 'settings-avatar-lg', id: 'settings-avatar-preview' })}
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
        <div class="settings-row settings-row-wrap" id="gaya-tema-row">
          <div class="settings-row-copy">
            <span class="settings-row-title">Gaya Tema</span>
            <span class="settings-row-desc">${settings.uiStyle === 'ringan' ? 'Ringan aktif — tanpa blur agar mulus & hemat baterai.' : 'Glassmorphism aktif — efek kaca frosted (default).'}</span>
          </div>
          <div class="segmented" style="width:min(100%, 168px);flex-shrink:0;" role="group" aria-label="Pilih gaya tema">
            <button type="button" class="segmented-btn ${settings.uiStyle !== 'ringan' ? 'active' : ''}" data-style-val="glass">Glass</button>
            <button type="button" class="segmented-btn ${settings.uiStyle === 'ringan' ? 'active' : ''}" data-style-val="ringan">Ringan</button>
          </div>
        </div>

        <div class="settings-row settings-row-wrap">
          <div class="settings-row-copy">
            <span class="settings-row-title">Mode Warna</span>
            <span class="settings-row-desc">Pilih tampilan terang atau gelap.</span>
          </div>
          <div class="segmented" style="width:min(100%, 168px);flex-shrink:0;" role="group" aria-label="Pilih mode warna">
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
              <input type="number" min="5" max="200" id="goal-questions-input" class="input tabular-nums" value="${Math.max(5, Number(settings.dailyGoalQuestions) || 10)}">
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

    <!-- Android / PWA Install Section -->
    <div class="settings-group" id="pwa-install-group">
      <span class="settings-group-label">Aplikasi Android</span>
      <section class="settings-list">
        ${installState.installed ? `
          <div class="settings-row">
            <div class="settings-row-copy">
              <span class="settings-row-title">SNBT Kebut Terpasang</span>
              <span class="settings-row-desc">${escapeHtml(installDescText)}</span>
            </div>
            <span class="settings-row-value is-good">Aktif</span>
          </div>
        ` : `
          <button type="button" class="settings-row settings-action-row" id="install-pwa-btn">
            <div class="settings-row-copy">
              <span class="settings-row-title" style="color:var(--primary);">${installState.canPrompt ? 'Pasang Aplikasi Sekarang' : 'Pasang di HP (Android / iOS)'}</span>
              <span class="settings-row-desc">${escapeHtml(installDescText)}</span>
            </div>
            <div class="settings-row-end">
              <span class="settings-row-value ${installState.canPrompt ? 'is-accent' : ''}">${escapeHtml(installStatusText)}</span>
              <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
            </div>
          </button>
        `}
      </section>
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

        <button type="button" class="settings-row settings-action-row is-danger" id="reset-progress-btn">
          <div class="settings-row-copy">
            <span class="settings-row-title">Reset Semua Progres Belajar</span>
            <span class="settings-row-desc">Hapus streak, XP, level, lencana, riwayat sesi, dan progres materi menjadi 0.</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
        </button>

        <button type="button" class="settings-row settings-action-row is-danger" id="reset-settings-btn">
          <div class="settings-row-copy">
            <span class="settings-row-title">Kembalikan Pengaturan Default</span>
            <span class="settings-row-desc">Reset tema, suara, target & pengingat (riwayat belajar tetap aman).</span>
          </div>
          <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
        </button>
      </section>
    </div>

    <!-- Developer & Honorable Mention Credits at very bottom -->
    <div class="settings-group settings-dev-group">
      <span class="settings-group-label">Kepemilikan &amp; Kredit</span>
      <section class="settings-list settings-dev-card">
        <div class="settings-row">
          <div class="row-wrap" style="gap:11px;flex-wrap:nowrap;min-width:0;flex:1;">
            <div class="avatar-pill avatar-wrap brand-logo-wrap settings-dev-logo" aria-hidden="true">
              <img src="./assets/icons/icon-192.png" alt="" class="avatar-img">
            </div>
            <div class="settings-row-copy">
              <span class="settings-row-title">Zizou Almulki (Developer)</span>
              <span class="settings-row-desc">Pembuat &amp; pengembang SNBT Kebut</span>
            </div>
          </div>
          <span class="settings-dev-badge">DEV</span>
        </div>
      </section>

      <section class="settings-list settings-honor-card" aria-label="Honorable Mention">
        <div class="settings-row">
          <div class="row-wrap" style="gap:11px;flex-wrap:nowrap;min-width:0;flex:1;">
            <div class="avatar-pill avatar-wrap brand-logo-wrap settings-honor-logo" aria-hidden="true">
              <img src="./assets/icons/katkiel-pfp.png" alt="Kat & Kiel" class="avatar-img">
            </div>
            <div class="settings-row-copy">
              <span class="settings-row-title">@katalisriz &amp; @accsounting</span>
              <span class="settings-row-desc">Honorable Mention · Penyusun &amp; penata letak Modul KatKiel Project 2026 (X/Twitter) · CC BY-NC 4.0</span>
            </div>
          </div>
          <span class="settings-honor-badge">HONOR</span>
        </div>
      </section>
    </div>
  `;

  // Profile live save
  container.querySelector('#save-profile-btn').addEventListener('click', () => {
    const profileName = container.querySelector('#profile-name-input').value.trim();
    const profileTarget = container.querySelector('#profile-target-input').value.trim();
    saveSettings({ profileName, profileTarget });
    const latest = loadSettings();
    const avatarEl = container.querySelector('#settings-avatar-preview');
    if (avatarEl) {
      const initialsSpan = avatarEl.querySelector('.avatar-initials');
      if (initialsSpan) initialsSpan.textContent = getInitials(profileName);
      else avatarEl.textContent = getInitials(profileName);
    }
    container.querySelector('#settings-name-preview').textContent = profileName || 'Pelajar SNBT';
    container.querySelector('#settings-target-preview').textContent = profileTarget || 'Atur target PTN & jurusanmu';
    container.querySelector('#profile-disclosure').open = false;
    if (latest.profilePhotoUrl) {
      showToast('Profil lokal tersimpan (foto otomatis mengikuti akun Google).');
    } else {
      showToast('Profil lokal tersimpan.');
    }
  });

  // UI Style segmented control (Glassmorphism vs Ringan)
  container.querySelectorAll('[data-style-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.dataset.styleVal === 'ringan' ? 'ringan' : 'glass';
      saveSettings({ uiStyle: nextStyle });
      applyUiStyle(nextStyle);
      window.dispatchEvent(new CustomEvent('snbt:style-changed', { detail: nextStyle }));
      showToast(nextStyle === 'ringan' ? 'Gaya Ringan aktif (lebih enteng & cepat).' : 'Gaya Glassmorphism aktif.');
      renderPengaturanView(container);
    });
  });

  // Theme segmented control
  container.querySelectorAll('[data-theme-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = btn.dataset.themeVal;
      saveSettings({ theme: nextTheme });
      applyTheme(nextTheme);
      showToast(`Mode warna diubah ke ${nextTheme === 'light' ? 'terang' : 'gelap'}.`);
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
    const qInput = container.querySelector('#goal-questions-input');
    const qVal = Math.max(5, Math.min(200, Number(qInput.value) || 10));
    const mVal = Math.max(1, Math.min(20, Number(container.querySelector('#goal-materi-input').value) || 1));
    qInput.value = String(qVal);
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
      applyUiStyle(latest.uiStyle);
      showImportSuccess(`Progress dipulihkan: ${res.sessionsCount} sesi, ${res.attemptsCount} riwayat jawaban, ${res.daysCount} hari aktivitas.`);
      showToast('Progress berhasil dipulihkan.');
    }
    e.target.value = '';
  });

  // Install Android / PWA handler
  const installBtn = container.querySelector('#install-pwa-btn');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      const latestState = getInstallState();
      if (latestState.canPrompt) {
        const res = await promptPwaInstall();
        if (res.outcome === 'accepted') {
          showToast('SNBT Kebut sedang dipasang ke layar utama...');
          renderPengaturanView(container);
        }
        return;
      }

      const guideHtml = latestState.isIOS
        ? `
          <ol style="margin:0;padding-left:18px;line-height:1.6;font-size:14px;">
            <li>Buka situs ini lewat <strong>Safari</strong> di iPhone/iPad.</li>
            <li>Ketuk ikon <strong>Bagikan</strong> (kotak dengan panah ke atas).</li>
            <li>Pilih <strong>Tambahkan ke Layar Utama</strong> lalu tekan <strong>Tambah</strong>.</li>
          </ol>
        `
        : `
          <ol style="margin:0;padding-left:18px;line-height:1.6;font-size:14px;">
            <li>Buka alamat web aplikasi ini lewat <strong>Google Chrome</strong> di HP Android.</li>
            <li>Ketuk menu titik tiga (<strong>⋮</strong>) di pojok kanan atas.</li>
            <li>Pilih <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.</li>
          </ol>
          <p class="form-hint" style="margin:10px 0 0;">
            Setelah terpasang, ikon <strong>SNBT Kebut</strong> muncul di layar HP, tampil layar penuh, dan semua soal berjalan 100% offline. Jika ingin file <strong>.apk / .aab</strong> terpisah, kamu bisa bungkus URL HTTPS-nya lewat <strong>PWABuilder</strong>.
          </p>
        `;

      openModal({
        title: latestState.isIOS ? 'Pasang di iPhone / iPad' : 'Pasang sebagai Aplikasi Android',
        bodyHtml: guideHtml,
        actions: [{ label: 'Mengerti', variant: 'btn-primary', onClick: (close) => close() }]
      });
    });
  }

  // Re-render only when install readiness changes while user is still on Pengaturan
  if (window._snbtInstallUnsub) {
    window._snbtInstallUnsub();
  }
  window._snbtInstallUnsub = onInstallStateChange(() => {
    if (container.querySelector('#pwa-install-group')) {
      const next = getInstallState();
      if (next.installed || next.canPrompt !== installState.canPrompt) {
        renderPengaturanView(container);
      }
    }
  });

  // Full local progress wipe to 0 (streak, XP, badges, sessions, attempts, materi status/notes)
  container.querySelector('#reset-progress-btn')?.addEventListener('click', () => {
    openModal({
      title: 'Reset Semua Progres ke 0?',
      bodyHtml: `
        <p class="page-subtitle" style="margin:0;">
          Seluruh streak, XP, level, lencana, riwayat sesi, jawaban, aktivitas harian, progres &amp; catatan materi, serta nama/target profil di perangkat ini akan dihapus menjadi 0. Bank soal tetap utuh. Untuk menghapus data cloud juga, gunakan menu <strong>Online → Hapus Semua Data</strong>.
        </p>
      `,
      actions: [
        { label: 'Batal', variant: 'btn-ghost', onClick: (close) => close() },
        {
          label: 'Reset ke 0',
          variant: 'btn-danger',
          onClick: async (close, btn) => {
            if (btn) {
              btn.disabled = true;
              btn.textContent = 'Mereset...';
            }
            try {
              await resetAllLocalUserData();
              saveSettings({
                profileName: '',
                profileTarget: '',
                profileBio: '',
                lastReminderDate: ''
              });
              close();
              showToast('Semua progres belajar berhasil direset ke 0.');
              renderPengaturanView(container);
            } catch (err) {
              close();
              showToast(err?.message || 'Gagal mereset progres belajar.');
            }
          }
        }
      ]
    });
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
            applyUiStyle(next.uiStyle);
            close();
            showToast('Pengaturan dikembalikan ke default.');
            renderPengaturanView(container);
          }
        }
      ]
    });
  });

  if (focusSection === 'tema') {
    const temaRow = container.querySelector('#gaya-tema-row');
    if (temaRow) {
      setTimeout(() => {
        temaRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        temaRow.classList.add('settings-highlight');
        setTimeout(() => temaRow.classList.remove('settings-highlight'), 2400);
      }, 120);
    }
  } else if (focusSection === 'apikey') {
    const aiDisc = container.querySelector('#ai-coach-disclosure');
    const aiInput = container.querySelector('#gemini-key-input');
    if (aiDisc) {
      aiDisc.open = true;
      setTimeout(() => {
        aiDisc.scrollIntoView({ behavior: 'smooth', block: 'center' });
        aiInput?.focus();
      }, 120);
    }
  }
}
