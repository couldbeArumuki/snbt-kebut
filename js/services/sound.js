import { loadSettings } from '../state/settings.js';

let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, durationMs, type = 'sine', gainPeak = 0.04) {
  const settings = loadSettings();
  if (!settings.soundEnabled) return;
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
  } catch {
    // Abaikan jika browser memblokir audio
  }
}

export function playTap() {
  playTone(520, 45, 'sine', 0.025);
}

export function playCorrect() {
  playTone(587, 90, 'sine', 0.035);
  setTimeout(() => playTone(880, 140, 'sine', 0.035), 75);
}

export function playWrong() {
  playTone(260, 140, 'triangle', 0.032);
}
