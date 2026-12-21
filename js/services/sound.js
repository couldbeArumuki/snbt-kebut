import { loadSettings } from '../state/settings.js';

let audioCtx = null;
let noiseBuffer = null;
let lastSoundAt = 0;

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

function getNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.025));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  }
  noiseBuffer = buffer;
  return buffer;
}

function canPlay(cooldownMs = 0) {
  const settings = loadSettings();
  if (!settings.soundEnabled) return false;
  const now = performance.now();
  if (cooldownMs > 0 && now - lastSoundAt < cooldownMs) return false;
  lastSoundAt = now;
  return true;
}

function playSweep({ startFreq, endFreq, durationMs, type = 'sine', gainPeak = 0.05, delaySec = 0 }) {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delaySec;
    const dur = durationMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.015);
  } catch {
    // Abaikan jika browser memblokir audio
  }
}

function playTickNoise(centerFreq = 1800, gainPeak = 0.022, durationMs = 14) {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, t0);
    filter.Q.setValueAtTime(1.4, t0);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationMs / 1000);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + durationMs / 1000 + 0.01);
  } catch {
    // Abaikan jika browser memblokir audio
  }
}

// Soft tactile iOS-like glass tap
export function playTap() {
  if (!canPlay(45)) return;
  playSweep({ startFreq: 780, endFreq: 320, durationMs: 28, type: 'sine', gainPeak: 0.042 });
  playTickNoise(2100, 0.018, 12);
}

// Subtle rising tick for bottom dock navigation
export function playNav() {
  if (!canPlay(45)) return;
  playSweep({ startFreq: 520, endFreq: 690, durationMs: 36, type: 'sine', gainPeak: 0.036 });
  playTickNoise(1600, 0.012, 10);
}

// Crisp micro-switch pop for segmented controls, toggles, checkboxes, disclosures
export function playToggle() {
  if (!canPlay(45)) return;
  playSweep({ startFreq: 660, endFreq: 450, durationMs: 24, type: 'triangle', gainPeak: 0.032 });
  playTickNoise(2500, 0.02, 10);
}

// Softer descending pop for back/close/cancel actions
export function playBack() {
  if (!canPlay(45)) return;
  playSweep({ startFreq: 480, endFreq: 270, durationMs: 32, type: 'sine', gainPeak: 0.034 });
}

export function playCorrect() {
  if (!canPlay(0)) return;
  playSweep({ startFreq: 587, endFreq: 587, durationMs: 95, type: 'sine', gainPeak: 0.04 });
  playSweep({ startFreq: 880, endFreq: 880, durationMs: 165, type: 'sine', gainPeak: 0.042, delaySec: 0.075 });
}

export function playWrong() {
  if (!canPlay(0)) return;
  playSweep({ startFreq: 290, endFreq: 215, durationMs: 105, type: 'triangle', gainPeak: 0.038 });
  playSweep({ startFreq: 225, endFreq: 185, durationMs: 135, type: 'triangle', gainPeak: 0.032, delaySec: 0.085 });
}

export function playComplete() {
  if (!canPlay(0)) return;
  playSweep({ startFreq: 523.25, endFreq: 523.25, durationMs: 100, type: 'sine', gainPeak: 0.038 });
  playSweep({ startFreq: 659.25, endFreq: 659.25, durationMs: 110, type: 'sine', gainPeak: 0.038, delaySec: 0.09 });
  playSweep({ startFreq: 783.99, endFreq: 783.99, durationMs: 220, type: 'sine', gainPeak: 0.044, delaySec: 0.18 });
}

export function initClickSfx() {
  if (typeof document === 'undefined') return;
  const interactiveSelector = [
    'button',
    'a[href]',
    'summary',
    'input[type="checkbox"]',
    'input[type="radio"]',
    'select',
    '[role="button"]'
  ].join(',');

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const el = target.closest(interactiveSelector);
    if (!el) return;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;

    if (el.matches('.nav-item')) {
      playNav();
    } else if (el.matches('.back-link, [data-close], .modal-close, .icon-btn[aria-label*="Tutup"], .btn-ghost[id*="close"], .btn-ghost[id*="cancel"]')) {
      playBack();
    } else if (el.matches('summary, .seg-btn, .segmented-btn, .ios-switch, [data-goal-preset], input[type="checkbox"], input[type="radio"], #toggle-sound-btn, [data-theme-val], [data-reminder-val]')) {
      playToggle();
    } else {
      playTap();
    }
  });
}
