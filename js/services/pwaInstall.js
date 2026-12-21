// Service for Android/Desktop PWA install prompt & offline connectivity status

let deferredPrompt = null;
let initialized = false;
const listeners = new Set();

function notifyListeners() {
  const snapshot = getInstallState();
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Abaikan error listener individual
    }
  });
}

export function isAppInstalled() {
  const standaloneMedia = typeof window !== 'undefined'
    && window.matchMedia
    && window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = typeof window !== 'undefined' && window.navigator?.standalone === true;
  return Boolean(standaloneMedia || iosStandalone);
}

export function isIosDevice() {
  const ua = (navigator.userAgent || '').toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

export function isAndroidDevice() {
  const ua = (navigator.userAgent || '').toLowerCase();
  return /android/.test(ua);
}

export function getInstallState() {
  return {
    installed: isAppInstalled(),
    canPrompt: Boolean(deferredPrompt),
    isIOS: isIosDevice(),
    isAndroid: isAndroidDevice(),
    online: typeof navigator !== 'undefined' ? navigator.onLine : true
  };
}

export function onInstallStateChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export async function promptPwaInstall() {
  if (!deferredPrompt) return { outcome: 'unavailable' };
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  notifyListeners();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    notifyListeners();
    return choice || { outcome: 'dismissed' };
  } catch {
    return { outcome: 'dismissed' };
  }
}

export function initPwaInstall({ onInstalled } = {}) {
  if (initialized) return;
  initialized = true;

  const updateOfflineBanner = () => {
    const banner = document.getElementById('offline-banner');
    if (!banner) return;
    banner.hidden = navigator.onLine;
    notifyListeners();
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyListeners();
    if (typeof onInstalled === 'function') {
      onInstalled();
    }
  });

  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);

  // Sinkronisasi awal saat halaman baru dibuka
  updateOfflineBanner();
}
