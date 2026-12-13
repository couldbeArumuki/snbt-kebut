export function vibrateTap() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(12);
    }
  } catch {
    // Abaikan jika browser memblokir getaran
  }
}

export function vibrateSuccess() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([18, 40, 24]);
    }
  } catch {
    // Abaikan jika browser memblokir getaran
  }
}
