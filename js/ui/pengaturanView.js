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
import { loadSettings, saveSettings } from '../state/settings.js';
import { escapeHtml, showToast } from './components.js';

export function applyTheme(theme) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', resolved);
  const meta = document.getElementById('meta-theme-color');
  if (meta) {
    meta.setAttribute('content', resolved === 'light' ? '#F4F6FA' : '#0B1020');
  }
}

export async function renderPengaturanView(container) {
  const settings = loadSettings();
  const notifSupported = isNotificationSupported();
  const notifPerm = notifSupported ? Notification.permission : 'unsupported';

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1 class="page-title">Pengaturan</h1>
        <p class="page-subtitle">Semua preferensi, API key, dan data disimpan lokal di perangkat ini.</p>
      </div>
    </header>

    <section class="card stack-md" style="margin-bottom:12px;">
      <div>
        <h2 style="margin:0;font-size:17px;">Profil Lokal</h2>
        <p class="page-subtitle" style="margin:2px 0 0;">Profil ini hanya tersimpan di perangkat ini, tidak memengaruhi skor/peringkat, dan tidak bisa dicari pengguna lain.</p>
      </div>
      <div class="form-group">
        <label class="form-label" for="profile-name-input">Nama Panggilan</label>
        <input type="text" id="profile-name-input" class="input" maxlength="40" placeholder="Contoh: Raka" value="${escapeHtml(settings.profileName || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="profile-target-input">Target PTN / Jurusan</label>
        <input type="text" id="profile-target-input" class="input" maxlength="80" placeholder="Contoh: Teknik Informatika ITB" value="${escapeHtml(settings.profileTarget || '')}">
      </div>
      <button type="button" class="btn btn-primary" id="save-profile-btn">Simpan Profil</button>
    </section>

    <section class="card stack-md">
      <div class="row-between">
        <div>
          <h2 style="margin:0;font-size:17px;">Tampilan & Suara</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Pilih tema gelap atau terang, plus efek suara ringan saat menjawab.</p>
        </div>
        <div class="segmented" style="width:170px;">
          <button type="button" class="segmented-btn ${settings.theme === 'dark' ? 'active' : ''}" data-theme-val="dark">Gelap</button>
          <button type="button" class="segmented-btn ${settings.theme === 'light' ? 'active' : ''}" data-theme-val="light">Terang</button>
        </div>
      </div>
      <div class="row-between">
        <div>
          <strong style="font-size:14px;">Efek Suara Tombol & Jawaban</strong>
          <div class="form-hint">Nada halus saat menjawab di mode Belajar Santai.</div>
        </div>
        <button type="button" class="btn ${settings.soundEnabled ? 'btn-primary' : 'btn-secondary'}" id="toggle-sound-btn">${settings.soundEnabled ? 'Aktif' : 'Nonaktif'}</button>
      </div>
    </section>

    <section class="card stack-md" style="margin-top:12px;">
      <h2 style="margin:0;font-size:17px;">Target Harian & Jadwal UTBK</h2>
      <p class="page-subtitle" style="margin:0;">Streak harian terhitung jika menyelesaikan minimal salah satu target soal atau materi.</p>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label" for="goal-questions-input">Target Soal / Hari</label>
          <input type="number" min="1" max="200" id="goal-questions-input" class="input tabular-nums" value="${settings.dailyGoalQuestions}">
        </div>
        <div class="form-group">
          <label class="form-label" for="goal-materi-input">Target Materi / Hari</label>
          <input type="number" min="1" max="20" id="goal-materi-input" class="input tabular-nums" value="${settings.dailyGoalMateri}">
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="utbk-date-input">Tanggal UTBK</label>
        <input type="date" id="utbk-date-input" class="input" value="${escapeHtml(settings.utbkDate)}">
      </div>

      <button type="button" class="btn btn-primary" id="save-goals-btn">Simpan Target</button>
    </section>

    <section class="card stack-md" style="margin-top:12px;">
      <div class="row-between">
        <div>
          <h2 style="margin:0;font-size:17px;">Pengingat Harian</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Pakai notifikasi browser jika didukung, atau banner pengingat di Home.</p>
        </div>
        <span class="chip">${notifPerm === 'granted' ? 'Izin aktif' : notifPerm === 'denied' ? 'Ditolak' : notifPerm === 'unsupported' ? 'In-app saja' : 'Belum izin'}</span>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label" for="reminder-toggle">Status Pengingat</label>
          <select id="reminder-toggle" class="select">
            <option value="off" ${!settings.reminderEnabled ? 'selected' : ''}>Nonaktif</option>
            <option value="on" ${settings.reminderEnabled ? 'selected' : ''}>Aktif</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="reminder-time-input">Jam Pengingat</label>
          <input type="time" id="reminder-time-input" class="input" value="${escapeHtml(settings.reminderTime || '19:30')}">
        </div>
      </div>

      <button type="button" class="btn btn-secondary" id="save-reminder-btn">Simpan Pengingat</button>
    </section>

    <section class="card stack-md" style="margin-top:12px;">
      <div class="row-between">
        <div>
          <h2 style="margin:0;font-size:17px;">AI Coach (Gemini API)</h2>
          <p class="page-subtitle" style="margin:2px 0 0;">Opsional untuk Layer B Bedah Sesi (model: ${escapeHtml(GEMINI_MODEL)}).</p>
        </div>
        <span class="chip ${settings.geminiApiKey ? 'chip-correct' : ''}">${settings.geminiApiKey ? 'Key tersimpan' : 'Kosong'}</span>
      </div>

      <div class="card-muted" style="font-size:13px;">
        <strong>Keamanan Key:</strong> API key hanya disimpan di <code>localStorage</code> browser perangkat ini dan dikirim langsung ke Google Gemini saat kamu meminta analisis. Jangan pernah membagikan atau mengunggah key ke GitHub.
      </div>

      <div class="form-group">
        <label class="form-label" for="gemini-key-input">Gemini API Key</label>
        <div class="row-wrap">
          <input
            type="password"
            id="gemini-key-input"
            class="input"
            style="flex:1;min-width:180px;"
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

      <details class="card-muted" style="font-size:13px;">
        <summary style="cursor:pointer;font-weight:600;">Cara dapat API key gratis dari Google AI Studio</summary>
        <ol style="margin:8px 0 0;padding-left:18px;line-height:1.55;">
          <li>Buka <code>aistudio.google.com/apikey</code> dan login dengan akun Google.</li>
          <li>Klik <strong>Create API key</strong> lalu pilih proyek baru atau yang sudah ada.</li>
          <li>Salin key tersebut dan tempel ke kolom di atas, lalu tekan <strong>Tes Koneksi</strong>.</li>
        </ol>
      </details>
    </section>

    <section class="card stack-md" style="margin-top:12px;">
      <div>
        <h2 style="margin:0;font-size:17px;">Impor & Ekspor Data</h2>
        <p class="page-subtitle" style="margin:2px 0 0;">Tambah bank soal/materi dari file JSON atau cadangkan seluruh progres belajarmu.</p>
      </div>

      <div class="stack-sm">
        <label class="btn btn-secondary btn-full" for="import-soal-file" style="cursor:pointer;">
          Impor Soal (.json)
          <input type="file" id="import-soal-file" accept=".json,application/json" style="display:none;">
        </label>

        <label class="btn btn-secondary btn-full" for="import-materi-file" style="cursor:pointer;">
          Impor Materi (.json)
          <input type="file" id="import-materi-file" accept=".json,application/json" style="display:none;">
        </label>

        <div class="grid-2">
          <button type="button" class="btn btn-primary" id="export-progress-btn">Ekspor Progress</button>
          <label class="btn btn-flame" for="import-progress-file" style="cursor:pointer;text-align:center;">
            Impor Progress
            <input type="file" id="import-progress-file" accept=".json,application/json" style="display:none;">
          </label>
        </div>
        <span class="form-hint">Demi keamanan, API key Gemini tidak ikut diekspor dalam file cadangan.</span>
      </div>

      <div id="backup-feedback" aria-live="polite"></div>
    </section>
  `;

  container.querySelector('#save-profile-btn').addEventListener('click', () => {
    const profileName = container.querySelector('#profile-name-input').value.trim();
    const profileTarget = container.querySelector('#profile-target-input').value.trim();
    saveSettings({ profileName, profileTarget });
    showToast('Profil lokal tersimpan.');
  });

  container.querySelector('#toggle-sound-btn').addEventListener('click', () => {
    const next = !loadSettings().soundEnabled;
    saveSettings({ soundEnabled: next });
    showToast(next ? 'Efek suara diaktifkan.' : 'Efek suara dimatikan.');
    renderPengaturanView(container);
  });

  container.querySelectorAll('[data-theme-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = btn.dataset.themeVal;
      saveSettings({ theme: nextTheme });
      applyTheme(nextTheme);
      showToast(`Tema diubah ke mode ${nextTheme === 'light' ? 'terang' : 'gelap'}.`);
      renderPengaturanView(container);
    });
  });

  container.querySelector('#save-goals-btn').addEventListener('click', () => {
    const qVal = Math.max(1, Math.min(200, Number(container.querySelector('#goal-questions-input').value) || 10));
    const mVal = Math.max(1, Math.min(20, Number(container.querySelector('#goal-materi-input').value) || 1));
    const dateVal = container.querySelector('#utbk-date-input').value || '2027-05-15';
    saveSettings({ dailyGoalQuestions: qVal, dailyGoalMateri: mVal, utbkDate: dateVal });
    showToast('Target harian dan tanggal UTBK tersimpan.');
  });

  container.querySelector('#save-reminder-btn').addEventListener('click', async () => {
    const enabled = container.querySelector('#reminder-toggle').value === 'on';
    const timeVal = container.querySelector('#reminder-time-input').value || '19:30';
    if (enabled && isNotificationSupported() && Notification.permission === 'default') {
      await requestNotificationPermission();
    }
    saveSettings({ reminderEnabled: enabled, reminderTime: timeVal });
    showToast(enabled ? `Pengingat diaktifkan untuk jam ${timeVal}.` : 'Pengingat dinonaktifkan.');
    renderPengaturanView(container);
  });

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
}
