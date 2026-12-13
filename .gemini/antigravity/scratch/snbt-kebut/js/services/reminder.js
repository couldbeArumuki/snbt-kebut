import { getLocalDateString } from '../db/database.js';
import { loadSettings, saveSettings } from '../state/settings.js';

export function isNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestNotificationPermission() {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function checkDailyReminder({ goalMet }) {
  const settings = loadSettings();
  if (!settings.reminderEnabled || goalMet) {
    return { showInAppBanner: false, message: '' };
  }

  const now = new Date();
  const [targetHour, targetMin] = (settings.reminderTime || '19:30').split(':').map(Number);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const targetMinutes = (targetHour || 19) * 60 + (targetMin || 30);

  if (nowMinutes < targetMinutes) {
    return { showInAppBanner: false, message: '' };
  }

  const todayStr = getLocalDateString(now);
  const message = `Waktunya kebut target harian UTBK! Belum selesai untuk hari ini (target jam ${settings.reminderTime}).`;

  if (isNotificationSupported() && Notification.permission === 'granted' && settings.lastReminderDate !== todayStr) {
    try {
      new Notification('SNBT Kebut: Pengingat Belajar', {
        body: message
      });
      saveSettings({ lastReminderDate: todayStr });
    } catch {
      // Fallback ke banner in-app
    }
  }

  return { showInAppBanner: true, message };
}
