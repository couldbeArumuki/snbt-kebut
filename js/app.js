import { ensureSeeded } from './db/database.js';
import { loadSettings } from './state/settings.js';
import { renderErrorState, renderLoadingSkeleton, showToast } from './ui/components.js';
import { renderHomeView } from './ui/homeView.js';
import { renderBelajarView } from './ui/belajarView.js';
import { renderQuizView } from './ui/quizView.js';
import { renderDebriefView } from './ui/debriefView.js';
import { renderStatistikView } from './ui/statistikView.js';
import { applyTheme, applyUiStyle, renderPengaturanView } from './ui/pengaturanView.js';
import { renderMateriPlayerView } from './ui/materiPlayerView.js';
import { renderOnlineView } from './ui/onlineView.js';
import { initClickSfx } from './services/sound.js';
import { initPwaInstall } from './services/pwaInstall.js';
import { initRinganTipAndLagMonitor } from './services/perfMonitor.js';
import { playLaunchSplash } from './ui/splash.js';

const appShell = document.getElementById('app');
const mainContent = document.getElementById('main-content');
const navItems = document.querySelectorAll('.nav-item');

let isReady = false;

export function navigate(hash) {
  if (window.location.hash === hash) {
    handleRoute();
  } else {
    window.location.hash = hash;
  }
}

function updateBottomNav(routeName) {
  const hideNav = routeName === 'quiz';
  appShell.classList.toggle('hide-nav', hideNav);
  navItems.forEach((el) => {
    const active = el.dataset.route === routeName;
    el.classList.toggle('active', active);
    if (active) {
      el.setAttribute('aria-current', 'page');
    } else {
      el.removeAttribute('aria-current');
    }
  });
}

function triggerViewTransition() {
  mainContent.classList.remove('page-enter');
  void mainContent.offsetWidth;
  mainContent.classList.add('page-enter');
}

function safeRouteParam(raw) {
  if (!raw) return '';
  let decoded = '';
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return '';
  }
  const cleaned = decoded.trim().slice(0, 128);
  return /^[a-zA-Z0-9_.-]+$/.test(cleaned) ? cleaned : '';
}

async function handleRoute() {
  if (!isReady) return;
  const rawHash = window.location.hash || '#home';
  const cleaned = rawHash.replace(/^#/, '');
  const parts = cleaned.split('/');
  const route = (parts[0] || 'home').trim();
  const param = safeRouteParam(parts[1] || '');

  if (route === 'quiz') {
    updateBottomNav('quiz');
    await renderQuizView(mainContent, navigate);
  } else if (route === 'debrief' && param) {
    updateBottomNav('belajar');
    await renderDebriefView(mainContent, param, navigate);
  } else if (route === 'materi' && param) {
    updateBottomNav('belajar');
    await renderMateriPlayerView(mainContent, param, navigate);
  } else if (route === 'belajar') {
    updateBottomNav('belajar');
    await renderBelajarView(mainContent, navigate);
  } else if (route === 'online') {
    updateBottomNav('online');
    await renderOnlineView(mainContent, navigate);
  } else if (route === 'statistik') {
    updateBottomNav('statistik');
    await renderStatistikView(mainContent, navigate);
  } else if (route === 'pengaturan') {
    updateBottomNav('pengaturan');
    await renderPengaturanView(mainContent, navigate, param);
  } else {
    updateBottomNav('home');
    await renderHomeView(mainContent, navigate);
  }
  triggerViewTransition();
}

async function initApp() {
  const settings = loadSettings();
  applyTheme(settings.theme);
  applyUiStyle(settings.uiStyle);
  mainContent.innerHTML = renderLoadingSkeleton();

  const splashPromise = playLaunchSplash();

  try {
    await ensureSeeded();
    isReady = true;
    await handleRoute();
    await splashPromise;
    initRinganTipAndLagMonitor({ navigate });
  } catch (err) {
    await splashPromise;
    mainContent.innerHTML = renderErrorState({
      title: 'Gagal menyiapkan data lokal',
      message: err.message || 'Pastikan aplikasi dibuka lewat server HTTP atau PWA.',
      retryId: 'init-retry-btn'
    });
    document.getElementById('init-retry-btn')?.addEventListener('click', initApp);
  }
}

async function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js', { scope: './' });
    } catch (err) {
      console.warn('Pendaftaran Service Worker gagal:', err);
    }
  }
}

window.addEventListener('hashchange', handleRoute);
initClickSfx();
initPwaInstall({
  onInstalled: () => showToast('SNBT Kebut berhasil dipasang di perangkatmu!')
});
registerServiceWorker();
initApp();
