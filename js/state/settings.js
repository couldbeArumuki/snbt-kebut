const SETTINGS_KEY = 'snbt_kebut_settings_v1';

const DEFAULT_SETTINGS = {
  theme: 'light',
  uiStyle: 'glass',
  soundEnabled: true,
  profileName: '',
  profileTarget: '',
  profileBio: '',
  profilePhotoUrl: '',
  dailyGoalQuestions: 10,
  dailyGoalMateri: 1,
  utbkDate: '2027-05-15',
  reminderEnabled: false,
  reminderTime: '19:30',
  lastReminderDate: '',
  geminiApiKey: '',
  dismissedRinganTip: false
};

function cleanString(val, maxLen) {
  return String(val ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizePhotoUrl(raw) {
  const val = cleanString(raw, 500);
  if (!val || /\s/.test(val)) return '';
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function sanitizeDate(raw, fallback) {
  const val = cleanString(raw, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : fallback;
}

function sanitizeTime(raw, fallback) {
  const val = cleanString(raw, 5);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val) ? val : fallback;
}

function clampInt(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    theme: src.theme === 'dark' ? 'dark' : 'light',
    uiStyle: src.uiStyle === 'ringan' ? 'ringan' : 'glass',
    soundEnabled: src.soundEnabled !== false,
    profileName: cleanString(src.profileName, 40),
    profileTarget: cleanString(src.profileTarget, 80),
    profileBio: cleanString(src.profileBio, 120),
    profilePhotoUrl: sanitizePhotoUrl(src.profilePhotoUrl),
    dailyGoalQuestions: clampInt(src.dailyGoalQuestions, 5, 200, DEFAULT_SETTINGS.dailyGoalQuestions),
    dailyGoalMateri: clampInt(src.dailyGoalMateri, 1, 20, DEFAULT_SETTINGS.dailyGoalMateri),
    utbkDate: sanitizeDate(src.utbkDate, DEFAULT_SETTINGS.utbkDate),
    reminderEnabled: Boolean(src.reminderEnabled),
    reminderTime: sanitizeTime(src.reminderTime, DEFAULT_SETTINGS.reminderTime),
    lastReminderDate: sanitizeDate(src.lastReminderDate, ''),
    geminiApiKey: cleanString(src.geminiApiKey, 256).replace(/\s+/g, ''),
    dismissedRinganTip: Boolean(src.dismissedRinganTip)
  };
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return sanitizeSettings({ ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial) {
  const safePartial = partial && typeof partial === 'object' ? partial : {};
  const next = sanitizeSettings({ ...loadSettings(), ...safePartial });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Gagal menyimpan pengaturan ke localStorage:', err);
  }
  return next;
}

export function resetSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(DEFAULT_SETTINGS));
  } catch {
    // Abaikan jika storage penuh
  }
  return { ...DEFAULT_SETTINGS };
}

