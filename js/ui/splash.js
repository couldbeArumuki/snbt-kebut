import { escapeHtml } from './components.js';
import { loadSettings } from '../state/settings.js';

function shouldShowLaunchSplash() {
  if (typeof window === 'undefined') return false;
  const isMobileViewport = window.innerWidth <= 639;
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator?.standalone === true
  );
  return isMobileViewport || isStandalone;
}

/**
 * Plays a warm, mascot-led animated welcome splash on mobile / standalone launch.
 * Returns a Promise that resolves once the splash finishes exiting.
 */
export function playLaunchSplash() {
  if (!shouldShowLaunchSplash()) return Promise.resolve();

  const root = document.getElementById('splash-root');
  if (!root) return Promise.resolve();

  const prefersReduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const settings = loadSettings();
  const rawName = String(settings.profileName || '').trim();
  const greetingTitle = rawName
    ? `Selamat datang, ${rawName}`
    : 'Selamat datang';

  root.innerHTML = `
    <div class="launch-splash" role="status" aria-live="polite" aria-label="${escapeHtml(greetingTitle)}">
      <div class="splash-ambient" aria-hidden="true">
        <span class="splash-orb splash-orb-1"></span>
        <span class="splash-orb splash-orb-2"></span>
      </div>

      <div class="splash-stage">
        <div class="splash-mascot-wrap">
          <span class="splash-emblem-glow" aria-hidden="true"></span>
          <span class="splash-ring splash-ring-1" aria-hidden="true"></span>
          <span class="splash-ring splash-ring-2" aria-hidden="true"></span>
          <span class="splash-ring splash-ring-3" aria-hidden="true"></span>
          <div class="splash-mascot" aria-hidden="true">
            <img src="./assets/icons/mascot-owl.png" alt="" class="splash-mascot-img" loading="eager" decoding="sync" />
            <span class="splash-sheen"></span>
          </div>
        </div>

        <div class="splash-brand-row">
          <span class="splash-mini-logo" aria-hidden="true">
            <img src="./assets/icons/icon-192.png" alt="" class="splash-icon-img" loading="eager" decoding="sync" />
          </span>
          <h1 class="splash-brand">SNBT Kebut</h1>
        </div>

        <div class="splash-greeting">
          <p class="splash-greeting-title">${escapeHtml(greetingTitle)}</p>
          <p class="splash-greeting-sub">Menyiapkan ruang belajar UTBK-SNBT kamu</p>
        </div>

        <div class="splash-loader" aria-hidden="true">
          <div class="splash-dots">
            <span class="splash-dot"></span>
            <span class="splash-dot"></span>
            <span class="splash-dot"></span>
          </div>
          <div class="splash-progress-track">
            <span class="splash-progress-fill"></span>
          </div>
        </div>
      </div>

      <span class="splash-skip-hint">Ketuk untuk lanjut</span>
    </div>
  `;

  const overlay = root.querySelector('.launch-splash');
  if (!overlay) return Promise.resolve();

  return new Promise((resolve) => {
    let closed = false;
    const totalMs = prefersReduced ? 550 : 3900;
    const exitMs = prefersReduced ? 220 : 520;

    const finish = () => {
      if (closed) return;
      closed = true;
      clearTimeout(autoTimer);
      overlay.classList.add('is-exiting');
      setTimeout(() => {
        root.innerHTML = '';
        resolve();
      }, exitMs);
    };

    const autoTimer = setTimeout(finish, totalMs);

    // Allow impatient users to tap-to-skip after the opening beats
    const canSkipAt = Date.now() + (prefersReduced ? 100 : 900);
    overlay.addEventListener('click', () => {
      if (Date.now() >= canSkipAt) finish();
    });
  });
}
