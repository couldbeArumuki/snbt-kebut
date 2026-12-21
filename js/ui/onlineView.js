import { TIER_META } from '../domain/motivation.js';
import {
  CHEER_PRESETS,
  computeLocalOnlineStats,
  deleteMyOnlineData,
  ensureFirebase,
  fetchLeaderboard,
  fetchMyLeaderboardEntry,
  fetchMyReceivedCheers,
  getAuthSnapshot,
  parseFriendlyError,
  publishOnlineProfileAndSync,
  restoreFromCloudBackup,
  sendCheer,
  signInWithGoogle,
  signOutUser,
  subscribeAuth
} from '../services/firebaseClient.js';
import { escapeHtml, openModal, renderAvatarHtml, renderEmptyState, renderLoadingSkeleton, showToast } from './components.js';
import { getIconSvg } from './icons.js';

function getInitials(name) {
  const cleaned = String(name || '').trim();
  if (!cleaned) return 'SK';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function tierBadgeHtml(tierKey) {
  const meta = TIER_META[tierKey];
  if (!meta) return '';
  return `<span class="tier-tag tier-${escapeHtml(tierKey)}">${escapeHtml(meta.label)}</span>`;
}

function sortLeaderboard(entries, sortBy) {
  const list = [...entries];
  if (sortBy === 'streak') {
    list.sort((a, b) => (b.longestStreak || 0) - (a.longestStreak || 0) || (b.currentStreak || 0) - (a.currentStreak || 0) || (b.xp || 0) - (a.xp || 0));
  } else if (sortBy === 'accuracy') {
    list.sort((a, b) => {
      const aElig = (a.totalQuestions || 0) >= 5 ? 1 : 0;
      const bElig = (b.totalQuestions || 0) >= 5 ? 1 : 0;
      if (bElig !== aElig) return bElig - aElig;
      return (b.accuracyPercent || 0) - (a.accuracyPercent || 0) || (b.totalQuestions || 0) - (a.totalQuestions || 0);
    });
  } else {
    list.sort((a, b) => (b.xp || 0) - (a.xp || 0) || (b.longestStreak || 0) - (a.longestStreak || 0));
  }
  return list;
}

export async function renderOnlineView(container, navigate) {
  container.innerHTML = renderLoadingSkeleton();

  let sortBy = 'xp';
  let entries = [];
  let myEntry = null;
  let cheers = [];
  let localStats = await computeLocalOnlineStats();
  let loadError = '';
  let loginError = '';
  let isUnauthorizedDomain = false;
  let user = getAuthSnapshot().user;

  const withTimeout = (promise, ms = 10000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Koneksi ke server terlalu lama. Periksa internet lalu ketuk Muat Ulang.'));
    }, ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });

  const loadData = async () => {
    loadError = '';
    try {
      await withTimeout(ensureFirebase(), 10000);
      user = getAuthSnapshot().user;
      const [lb, mine, rxCheers, stats] = await withTimeout(Promise.all([
        fetchLeaderboard({ limitCount: 50 }),
        user ? fetchMyLeaderboardEntry() : Promise.resolve(null),
        user ? fetchMyReceivedCheers() : Promise.resolve([]),
        computeLocalOnlineStats()
      ]), 10000);
      entries = Array.isArray(lb) ? lb : [];
      myEntry = mine;
      cheers = Array.isArray(rxCheers) ? rxCheers : [];
      localStats = stats;
    } catch (err) {
      loadError = parseFriendlyError(err);
    }
  };

  const openProfileModal = (entry) => {
    const isMe = Boolean(user && entry.userId === user.uid);
    const bodyHtml = `
      <div class="stack-md">
        <div class="row-wrap" style="gap:12px;flex-wrap:nowrap;">
          ${renderAvatarHtml({ name: entry.displayName, photoUrl: entry.photoURL, className: 'settings-avatar-lg' })}
          <div style="min-width:0;flex:1;">
            <div class="row-wrap" style="gap:6px;">
              <strong style="font-size:17px;">${escapeHtml(entry.displayName || 'Pelajar SNBT')}</strong>
              ${isMe ? `<span class="chip chip-primary">Kamu</span>` : ''}
            </div>
            <div class="form-hint" style="margin-top:2px;">${escapeHtml(entry.targetPtn || 'Pejuang PTN Impian')}</div>
            <div style="margin-top:5px;">${tierBadgeHtml(entry.highestTier)}</div>
          </div>
        </div>

        ${entry.bio ? `<p class="card-muted" style="margin:0;font-size:13.5px;font-style:italic;">“${escapeHtml(entry.bio)}”</p>` : ''}

        <div class="grid-2">
          <div class="card-muted">
            <div class="stat-label">Total XP</div>
            <div class="stat-value tabular-nums" style="font-size:20px;">${entry.xp || 0}</div>
            <div class="form-hint tabular-nums">Level ${entry.level || 1}</div>
          </div>
          <div class="card-muted">
            <div class="stat-label">Rekor Streak</div>
            <div class="stat-value tabular-nums" style="font-size:20px;">${entry.longestStreak || 0} hr</div>
            <div class="form-hint tabular-nums">Aktif ${entry.currentStreak || 0} hari</div>
          </div>
          <div class="card-muted">
            <div class="stat-label">Akurasi</div>
            <div class="stat-value tabular-nums" style="font-size:20px;">${entry.accuracyPercent || 0}%</div>
            <div class="form-hint tabular-nums">${entry.totalCorrect || 0}/${entry.totalQuestions || 0} benar</div>
          </div>
          <div class="card-muted">
            <div class="stat-label">Materi & Lencana</div>
            <div class="stat-value tabular-nums" style="font-size:20px;">${entry.materiDoneCount || 0}</div>
            <div class="form-hint tabular-nums">${entry.badgeCount || 0} lencana diraih</div>
          </div>
        </div>

        ${!isMe ? `
          <div class="stack-sm">
            <strong style="font-size:13.5px;">Kirim Semangat</strong>
            ${user ? `
              <div class="cheer-preset-list">
                ${CHEER_PRESETS.map((msg) => `
                  <button type="button" class="btn btn-secondary cheer-send-btn" data-cheer-msg="${escapeHtml(msg)}" style="justify-content:flex-start;text-align:left;min-height:40px;">
                    ${escapeHtml(msg)}
                  </button>
                `).join('')}
              </div>
            ` : `<p class="form-hint" style="margin:0;">Masuk dengan akun Google untuk mengirim pesan semangat ke teman belajarmu.</p>`}
          </div>
        ` : ''}
      </div>
    `;

    openModal({
      title: 'Profil Online',
      bodyHtml,
      actions: [{ label: 'Tutup', variant: 'btn-ghost', onClick: (close) => close() }]
    });

    document.querySelectorAll('.cheer-send-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await sendCheer({ toUserId: entry.userId, message: btn.dataset.cheerMsg });
          showToast(`Semangat terkirim ke ${entry.displayName}!`);
          document.getElementById('modal-root').innerHTML = '';
        } catch (err) {
          btn.disabled = false;
          showToast(parseFriendlyError(err));
        }
      });
    });
  };

  const renderScreen = () => {
    const sorted = sortLeaderboard(entries, sortBy);
    const myRankIdx = user ? sorted.findIndex((e) => e.userId === user.uid) : -1;
    const communityQuestions = entries.reduce((s, e) => s + (e.totalQuestions || 0), 0);
    const communityGoal = Math.max(500, Math.ceil((communityQuestions + 250) / 500) * 500);
    const communityPct = Math.min(100, Math.round((communityQuestions / communityGoal) * 100));

    const displayNameVal = myEntry?.displayName || localStats.settings.profileName || user?.displayName || '';
    const targetPtnVal = myEntry?.targetPtn || localStats.settings.profileTarget || '';
    const bioVal = myEntry?.bio || '';
    const showOnLbVal = myEntry ? myEntry.showOnLeaderboard !== false : true;

    container.innerHTML = `
      <header class="page-header">
        <div>
          <h1 class="page-title">Online</h1>
          ${sorted.length > 0 ? `<p class="page-subtitle tabular-nums">${sorted.length} pelajar di peringkat</p>` : ''}
        </div>
        <button type="button" class="header-action-btn" id="online-refresh-btn" aria-label="Muat ulang leaderboard">
          ${getIconSvg('rotateCcw', 15)}
          <span>Muat ulang</span>
        </button>
      </header>

      ${loadError ? `
        <div class="reminder-banner" role="alert" style="margin-bottom:12px;">
          <strong>Mode Offline / Kendala Koneksi:</strong> ${escapeHtml(loadError)}
        </div>
      ` : ''}

      <!-- Account / Online Profile Hero -->
      <section class="card stack-md" aria-label="Profil online">
        ${!user ? `
          <div class="stack-sm">
            <div class="row-wrap" style="gap:12px;flex-wrap:nowrap;">
              <div class="settings-avatar-lg" aria-hidden="true">${getIconSvg('trophy', 22)}</div>
              <div style="min-width:0;flex:1;">
                <strong style="font-size:16.5px;">Gabung Leaderboard & Cloud Sync</strong>
                <p class="page-subtitle" style="margin:2px 0 0;font-size:13px;">Login Google opsional untuk tampil di peringkat, kirim semangat, dan backup progres lintas perangkat. Belajar offline tetap jalan tanpa login!</p>
              </div>
            </div>
            <button type="button" class="btn btn-primary btn-full" id="online-login-btn">
              Masuk dengan Google
            </button>
            ${loginError ? `
              <div class="reminder-banner stack-sm" role="alert" style="margin-top:4px;">
                <div><strong>Gagal login Google:</strong> ${escapeHtml(loginError)}</div>
                ${isUnauthorizedDomain ? `
                  <button type="button" class="btn btn-secondary" id="online-copy-domain-btn" style="min-height:38px;align-self:flex-start;">
                    Salin Domain (${escapeHtml(window.location.hostname)})
                  </button>
                ` : ''}
              </div>
            ` : ''}
          </div>
        ` : `
          <div class="row-between" style="flex-wrap:wrap;gap:12px;">
            <div class="row-wrap" style="gap:12px;flex-wrap:nowrap;min-width:0;flex:1;">
              ${renderAvatarHtml({ name: displayNameVal || user.displayName, photoUrl: myEntry?.photoURL || user.photoURL || localStats.settings.profilePhotoUrl, className: 'settings-avatar-lg' })}
              <div style="min-width:0;flex:1;">
                <div class="row-wrap" style="gap:6px;">
                  <strong style="font-size:16.5px;overflow-wrap:anywhere;">${escapeHtml(displayNameVal || 'Pelajar SNBT')}</strong>
                  ${myRankIdx >= 0 ? `<span class="chip chip-primary tabular-nums">#${myRankIdx + 1}</span>` : ''}
                </div>
                <div class="form-hint" style="margin-top:2px;">${escapeHtml(targetPtnVal || 'Tambahkan target PTN-mu')}</div>
                <div class="row-wrap" style="gap:6px;margin-top:5px;">
                  ${tierBadgeHtml(localStats.highestTier)}
                  <span class="form-hint tabular-nums">${localStats.xp} XP · Streak ${localStats.longestStreak} hr</span>
                </div>
              </div>
            </div>
          </div>

          <div class="grid-2">
            <button type="button" class="btn btn-primary" id="online-sync-btn">Sinkronkan Sekarang</button>
            <button type="button" class="btn btn-secondary" id="online-restore-btn">Pulihkan Cloud</button>
          </div>

          <details class="disclosure-panel" id="online-profile-disclosure">
            <summary class="disclosure-summary">
              <span class="disclosure-summary-left">
                ${getIconSvg('sliders', 16)}
                <span>Edit Profil Publik & Privasi</span>
              </span>
              <span class="disclosure-chevron">${getIconSvg('chevronRight', 17)}</span>
            </summary>
            <div class="disclosure-body">
              <div class="form-group">
                <label class="form-label" for="online-name-input">Nama Panggilan Publik</label>
                <input type="text" id="online-name-input" class="input" maxlength="40" value="${escapeHtml(displayNameVal)}" placeholder="Contoh: Raka">
              </div>
              <div class="form-group">
                <label class="form-label" for="online-target-input">Target PTN / Jurusan</label>
                <input type="text" id="online-target-input" class="input" maxlength="80" value="${escapeHtml(targetPtnVal)}" placeholder="Contoh: Teknik Informatika ITB">
              </div>
              <div class="form-group">
                <label class="form-label" for="online-bio-input">Motto Belajar Singkat</label>
                <input type="text" id="online-bio-input" class="input" maxlength="120" value="${escapeHtml(bioVal)}" placeholder="Contoh: Konsisten 15 soal tiap malam">
              </div>
              <div class="row-between">
                <div style="min-width:0;flex:1;">
                  <strong style="font-size:13.5px;">Tampilkan di Leaderboard</strong>
                  <div class="form-hint">Emailmu tetap rahasia. Foto profil otomatis mengikuti akun Google-mu.</div>
                </div>
                <button type="button" class="ios-switch" id="online-visibility-switch" role="switch" aria-checked="${showOnLbVal}" aria-label="Tampilkan di leaderboard"></button>
              </div>
              <button type="button" class="btn btn-primary btn-full" id="online-save-profile-btn">Simpan & Sinkronkan</button>
              <div class="row-between" style="flex-wrap:wrap;gap:8px;padding-top:4px;">
                <button type="button" class="btn btn-ghost" id="online-logout-btn">Keluar Akun</button>
                <button type="button" class="btn btn-ghost" id="online-delete-btn" style="color:var(--wrong);">Hapus Semua Data (Online &amp; Progres)</button>
              </div>
            </div>
          </details>
        `}
      </section>

      <!-- Community Challenge Card (Zero Extra Reads) -->
      ${entries.length > 0 ? `
        <section class="card stack-sm" style="margin-top:12px;">
          <div class="row-between" style="flex-wrap:wrap;gap:8px;">
            <div>
              <h2 style="margin:0;font-size:16px;">Tantangan Bersama Komunitas</h2>
              <p class="page-subtitle" style="margin:2px 0 0;font-size:12.5px;">Akumulasi soal dari ${entries.length} pelajar aktif di leaderboard.</p>
            </div>
            <span class="chip chip-correct tabular-nums">${communityPct}%</span>
          </div>
          <div class="bar-track" style="height:8px;"><div class="bar-fill good" style="width:${communityPct}%;"></div></div>
          <div class="form-hint tabular-nums">${communityQuestions.toLocaleString('id-ID')} / ${communityGoal.toLocaleString('id-ID')} soal terjawab bareng</div>
        </section>
      ` : ''}

      <!-- Global Leaderboard -->
      <section class="card stack-md" style="margin-top:12px;" aria-labelledby="lb-heading">
        <div class="row-between" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h2 id="lb-heading" style="margin:0;font-size:18px;">Leaderboard Global</h2>
            <p class="page-subtitle" style="margin:2px 0 0;font-size:12.5px;">Ketuk nama untuk lihat profil lengkap & kirim semangat.</p>
          </div>
          <span class="chip tabular-nums">${sorted.length} pelajar</span>
        </div>

        <div class="segmented" role="group" aria-label="Urutkan leaderboard">
          <button type="button" class="segmented-btn ${sortBy === 'xp' ? 'active' : ''}" data-lb-sort="xp">XP</button>
          <button type="button" class="segmented-btn ${sortBy === 'streak' ? 'active' : ''}" data-lb-sort="streak">Streak</button>
          <button type="button" class="segmented-btn ${sortBy === 'accuracy' ? 'active' : ''}" data-lb-sort="accuracy">Akurasi</button>
        </div>

        ${sorted.length === 0 ? renderEmptyState({
          title: 'Leaderboard masih kosong',
          description: 'Jadilah yang pertama masuk peringkat! Login Google lalu tekan Sinkronkan Sekarang.'
        }) : `
          <div class="lb-list">
            ${sorted.map((item, idx) => {
              const rank = idx + 1;
              const isMe = Boolean(user && item.userId === user.uid);
              const rankCls = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : '';
              const metricMain = sortBy === 'streak'
                ? `${item.longestStreak || 0} hr`
                : sortBy === 'accuracy'
                  ? `${item.accuracyPercent || 0}%`
                  : `${item.xp || 0} XP`;
              const metricSub = sortBy === 'streak'
                ? `Lv ${item.level || 1} · ${item.xp || 0} XP`
                : sortBy === 'accuracy'
                  ? `${item.totalQuestions || 0} soal`
                  : `Streak ${item.longestStreak || 0} hr`;

              return `
                <button type="button" class="lb-row ${rankCls} ${isMe ? 'is-me' : ''}" data-lb-uid="${escapeHtml(item.userId)}">
                  <span class="lb-rank tabular-nums">${rank}</span>
                  ${renderAvatarHtml({ name: item.displayName || 'SNBT', photoUrl: item.photoURL, className: 'lb-avatar' })}
                  <div class="lb-info">
                    <div class="lb-name-line">
                      <strong class="lb-name">${escapeHtml(item.displayName || 'Pelajar SNBT')}</strong>
                      ${isMe ? `<span class="chip chip-primary" style="padding:1px 7px;font-size:10.5px;">Kamu</span>` : ''}
                      ${tierBadgeHtml(item.highestTier)}
                    </div>
                    <span class="lb-sub">${escapeHtml(item.targetPtn || `Level ${item.level || 1}`)}</span>
                  </div>
                  <div class="lb-metric tabular-nums">
                    <strong>${metricMain}</strong>
                    <span>${metricSub}</span>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        `}
      </section>

      <!-- Received Community Cheers -->
      ${user ? `
        <section class="card stack-sm" style="margin-top:12px;" aria-labelledby="cheers-heading">
          <div class="row-between">
            <h2 id="cheers-heading" style="margin:0;font-size:17px;">Semangat untukmu</h2>
            <span class="chip chip-flame tabular-nums">${cheers.length} pesan</span>
          </div>
          ${cheers.length === 0 ? `
            <p class="form-hint" style="margin:0;">Belum ada pesan semangat masuk. Tampil di leaderboard agar teman belajar bisa menyemangatimu!</p>
          ` : `
            <div class="stack-sm">
              ${cheers.map((c) => `
                <div class="card-muted cheer-item">
                  <strong style="font-size:13.5px;">${escapeHtml(c.fromName || 'Teman Belajar')}</strong>
                  <p style="margin:2px 0 0;font-size:13px;line-height:1.45;">${escapeHtml(c.message || '')}</p>
                </div>
              `).join('')}
            </div>
          `}
        </section>
      ` : ''}
    `;

    // Wire events
    container.querySelector('#online-refresh-btn')?.addEventListener('click', async () => {
      container.querySelector('#online-refresh-btn').disabled = true;
      await loadData();
      renderScreen();
      showToast('Data online diperbarui.');
    });

    container.querySelector('#online-copy-domain-btn')?.addEventListener('click', async () => {
      const host = window.location.hostname;
      try {
        await navigator.clipboard.writeText(host);
        showToast(`Domain "${host}" disalin.`);
      } catch {
        showToast(`Domain: ${host}`);
      }
    });

    container.querySelector('#online-login-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      loginError = '';
      isUnauthorizedDomain = false;
      try {
        await signInWithGoogle();
        await loadData();
        renderScreen();
        showToast('Berhasil masuk dengan Google!');
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err || '');
        isUnauthorizedDomain = raw.includes('unauthorized-domain');
        loginError = parseFriendlyError(err);
        renderScreen();
        showToast(loginError);
      }
    });

    container.querySelector('#online-sync-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await publishOnlineProfileAndSync({
          displayName: displayNameVal || 'Pelajar SNBT',
          targetPtn: targetPtnVal,
          bio: bioVal,
          showOnLeaderboard: showOnLbVal
        });
        await loadData();
        renderScreen();
        showToast('Progres & profil berhasil disinkronkan!');
      } catch (err) {
        btn.disabled = false;
        showToast(parseFriendlyError(err));
      }
    });

    container.querySelector('#online-restore-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await restoreFromCloudBackup();
        if (!res.ok) {
          showToast('Belum ada cadangan cloud tersimpan untuk akun ini.');
        } else {
          await loadData();
          renderScreen();
          showToast(`Progres cloud digabungkan (${res.xp} XP, ${res.badgesCount} lencana).`);
        }
      } catch (err) {
        showToast(parseFriendlyError(err));
      } finally {
        btn.disabled = false;
      }
    });

    const visSwitch = container.querySelector('#online-visibility-switch');
    let draftShowOnLb = showOnLbVal;
    visSwitch?.addEventListener('click', () => {
      draftShowOnLb = !draftShowOnLb;
      visSwitch.setAttribute('aria-checked', String(draftShowOnLb));
    });

    container.querySelector('#online-save-profile-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const nextName = container.querySelector('#online-name-input').value.trim();
      const nextTarget = container.querySelector('#online-target-input').value.trim();
      const nextBio = container.querySelector('#online-bio-input').value.trim();
      try {
        await publishOnlineProfileAndSync({
          displayName: nextName || 'Pelajar SNBT',
          targetPtn: nextTarget,
          bio: nextBio,
          showOnLeaderboard: draftShowOnLb
        });
        await loadData();
        renderScreen();
        showToast('Profil online diperbarui & tersinkron.');
      } catch (err) {
        btn.disabled = false;
        showToast(parseFriendlyError(err));
      }
    });

    container.querySelector('#online-logout-btn')?.addEventListener('click', async () => {
      await signOutUser();
      user = null;
      myEntry = null;
      cheers = [];
      renderScreen();
      showToast('Berhasil keluar dari akun Google.');
    });

    container.querySelector('#online-delete-btn')?.addEventListener('click', () => {
      openModal({
        title: 'Hapus Semua Data?',
        bodyHtml: `<p class="page-subtitle" style="margin:0;">Tindakan ini akan menghapus <strong>semua data akunmu di server</strong> (leaderboard, cadangan cloud, email pribadi, dan pesan semangat) sekaligus <strong>mengosongkan seluruh progres di website ini menjadi 0</strong> (streak, XP, level, lencana, riwayat sesi, jawaban, progres materi, serta nama/target profil). Bank soal tetap utuh.</p>`,
        actions: [
          { label: 'Batal', variant: 'btn-ghost', onClick: (close) => close() },
          {
            label: 'Hapus & Reset ke 0',
            variant: 'btn-danger',
            onClick: async (close, btn) => {
              if (btn) {
                btn.disabled = true;
                btn.textContent = 'Menghapus...';
              }
              try {
                await deleteMyOnlineData({ resetLocal: true });
                myEntry = null;
                cheers = [];
                localStats = await computeLocalOnlineStats();
                close();
                await loadData().catch(() => {});
                renderScreen();
                showToast('Semua data online & progres belajar berhasil dihapus (reset ke 0).');
              } catch (err) {
                localStats = await computeLocalOnlineStats();
                close();
                renderScreen();
                showToast(`Data di website sudah direset ke 0, namun hapus data server gagal: ${parseFriendlyError(err)}`, 4500);
              }
            }
          }
        ]
      });
    });

    container.querySelectorAll('[data-lb-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sortBy = btn.dataset.lbSort;
        renderScreen();
      });
    });

    container.querySelectorAll('[data-lb-uid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = entries.find((item) => item.userId === btn.dataset.lbUid);
        if (entry) openProfileModal(entry);
      });
    });
  };

  if (window._snbtOnlineAuthUnsub) {
    window._snbtOnlineAuthUnsub();
  }
  await loadData();
  renderScreen();

  window._snbtOnlineAuthUnsub = subscribeAuth(async (snap) => {
    const prevUid = user?.uid || null;
    const nextUid = snap.user?.uid || null;
    if (prevUid !== nextUid && container.querySelector('#lb-heading')) {
      user = snap.user;
      await loadData();
      renderScreen();
    }
  });
}
