import { loadSettings, saveSettings } from '../state/settings.js';
import { applyUiStyle } from '../ui/pengaturanView.js';
import { showToast } from '../ui/components.js';
import { getIconSvg } from '../ui/icons.js';

let activeCardReason = null; // 'welcome' | 'lag' | null
let lagPromptedThisSession = false;
let lagMonitorStopped = false;
let lagIntervalTimer = null;
let rafId = null;

function getTipRoot() {
  return document.getElementById('tip-root');
}

function clearTipCard() {
  const root = getTipRoot();
  if (!root) return;
  const card = root.querySelector('.ringan-tip-card');
  if (card) {
    card.classList.add('is-leaving');
    setTimeout(() => {
      if (root.contains(card)) root.innerHTML = '';
    }, 200);
  } else {
    root.innerHTML = '';
  }
  activeCardReason = null;
}

function stopLagMonitor() {
  lagMonitorStopped = true;
  if (lagIntervalTimer) {
    clearTimeout(lagIntervalTimer);
    lagIntervalTimer = null;
  }
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function showRinganTipCard({ reason, navigate }) {
  const settings = loadSettings();
  if (settings.uiStyle === 'ringan') return;
  if (activeCardReason) return;

  const root = getTipRoot();
  if (!root) return;

  activeCardReason = reason;
  const isLag = reason === 'lag';

  const title = isLag
    ? 'Perangkat agak terasa berat?'
    : 'Tips biar makin lancar';
  const desc = isLag
    ? 'Sistem mendeteksi animasi agak lambat. Mau ganti ke tema Ringan agar lebih mulus?'
    : 'Jika HP terasa berat, kamu bisa mengganti ke tema Ringan di Pengaturan.';
  const confirmLabel = isLag ? 'Ganti ke Ringan' : 'Ya, saya ganti';

  root.innerHTML = `
    <div class="ringan-tip-card" role="dialog" aria-live="polite" aria-label="${title}">
      <div class="ringan-tip-head">
        <span class="ringan-tip-icon" aria-hidden="true">${getIconSvg(isLag ? 'alertCircle' : 'sliders', 16)}</span>
        <div class="ringan-tip-copy">
          <strong class="ringan-tip-title">${title}</strong>
          <p class="ringan-tip-desc">${desc}</p>
        </div>
        <button type="button" class="ringan-tip-close" id="ringan-tip-close-btn" aria-label="Tutup">&times;</button>
      </div>
      <div class="ringan-tip-actions">
        <button type="button" class="btn btn-primary ringan-tip-btn" id="ringan-tip-confirm-btn">${confirmLabel}</button>
        <button type="button" class="btn btn-ghost ringan-tip-btn" id="ringan-tip-dismiss-btn">Tidak perlu</button>
      </div>
    </div>
  `;

  root.querySelector('#ringan-tip-confirm-btn')?.addEventListener('click', () => {
    clearTipCard();
    if (isLag) {
      saveSettings({ uiStyle: 'ringan' });
      applyUiStyle('ringan');
      stopLagMonitor();
      showToast('Tema diubah ke Ringan agar lebih mulus & hemat baterai.');
      window.dispatchEvent(new CustomEvent('snbt:style-changed', { detail: 'ringan' }));
      if (window.location.hash.startsWith('#pengaturan')) {
        navigate('#pengaturan/tema');
      }
    } else {
      navigate('#pengaturan/tema');
    }
  });

  root.querySelector('#ringan-tip-dismiss-btn')?.addEventListener('click', () => {
    if (!isLag) {
      saveSettings({ dismissedRinganTip: true });
    }
    clearTipCard();
  });

  root.querySelector('#ringan-tip-close-btn')?.addEventListener('click', () => {
    clearTipCard();
  });
}

function startLagDetector(navigate) {
  if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
  if (loadSettings().uiStyle === 'ringan') return;

  let badBursts = 0;

  const scheduleNextSample = (delayMs) => {
    if (lagMonitorStopped || lagPromptedThisSession) return;
    lagIntervalTimer = setTimeout(runBurst, delayMs);
  };

  const runBurst = () => {
    if (lagMonitorStopped || lagPromptedThisSession) return;
    if (loadSettings().uiStyle === 'ringan') {
      stopLagMonitor();
      return;
    }
    if (document.visibilityState !== 'visible') {
      scheduleNextSample(8000);
      return;
    }

    const deltas = [];
    let lastTs = 0;
    const targetFrames = 18;

    const tick = (ts) => {
      if (lagMonitorStopped || lagPromptedThisSession || document.visibilityState !== 'visible') {
        rafId = null;
        scheduleNextSample(8000);
        return;
      }

      if (lastTs > 0) {
        const dt = ts - lastTs;
        // Ignore tab-switch / wake spikes (> 500ms) so we only catch genuine rendering jank
        if (dt > 0 && dt < 500) {
          deltas.push(dt);
        }
      }
      lastTs = ts;

      if (deltas.length >= targetFrames) {
        rafId = null;
        const avg = deltas.reduce((s, v) => s + v, 0) / deltas.length;
        const slowCount = deltas.filter((v) => v >= 68).length;
        const isLaggy = slowCount >= 5 || avg >= 52;

        if (isLaggy) {
          badBursts += 1;
          if (badBursts >= 2 && loadSettings().uiStyle !== 'ringan') {
            lagPromptedThisSession = true;
            showRinganTipCard({ reason: 'lag', navigate });
            return;
          }
          scheduleNextSample(4500);
        } else {
          badBursts = 0;
          scheduleNextSample(14000);
        }
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  };

  // Start checking after initial load settles to avoid false positives during startup
  scheduleNextSample(5000);
}

export function initRinganTipAndLagMonitor({ navigate }) {
  const settings = loadSettings();

  window.addEventListener('snbt:style-changed', (ev) => {
    if (ev.detail === 'ringan') {
      clearTipCard();
      stopLagMonitor();
    } else if (lagMonitorStopped && !lagPromptedThisSession) {
      lagMonitorStopped = false;
      startLagDetector(navigate);
    }
  });

  if (settings.uiStyle === 'ringan') {
    return;
  }

  // Show the gentle startup tip only if user hasn't previously clicked "Tidak perlu"
  if (!settings.dismissedRinganTip) {
    setTimeout(() => {
      if (loadSettings().uiStyle !== 'ringan' && !loadSettings().dismissedRinganTip) {
        showRinganTipCard({ reason: 'welcome', navigate });
      }
    }, 650);
  }

  startLagDetector(navigate);
}
