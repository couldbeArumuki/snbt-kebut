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

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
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
