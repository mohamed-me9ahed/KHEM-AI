import { appPreferences } from './preferences';

export type OrderChimeCategory = 'order' | 'escalation' | 'test';

/**
 * Plays a subtle, modern two-tone notification chime using the Web Audio API
 * when a new order or escalation arrives in real time. Respects user sound preferences
 * unless category === 'test'. Silently no-ops if audio is blocked.
 */
export function playOrderChime(category: OrderChimeCategory = 'order'): void {
  if (category !== 'test') {
    const prefs = appPreferences.get();
    if (!prefs.soundEnabled) return;
    if (category === 'order' && !prefs.soundNewOrders) return;
    if (category === 'escalation' && !prefs.soundEscalations) return;
  }

  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    // Clean uplifting C6 -> E6 chime
    playTone(1046.5, now, 0.22, 0.08);
    playTone(1318.5, now + 0.11, 0.3, 0.07);

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    /* Autoplay policy or unsupported environment — non-fatal */
  }
}

/**
 * Plays a distinct double-pulse kitchen SLA alert chime when an active order
 * exceeds its expected prep time (ETA). Respects user sound preferences unless forceTest is true.
 */
export function playLateOrderAlert(forceTest = false): void {
  if (!forceTest) {
    const prefs = appPreferences.get();
    if (!prefs.soundEnabled || !prefs.soundLateSla) return;
  }

  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playPulse = (freq: number, start: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    // Urgent yet refined kitchen bell: A5 -> F5 -> A5
    playPulse(880, now, 0.16, 0.085);
    playPulse(698.46, now + 0.18, 0.16, 0.075);
    playPulse(880, now + 0.36, 0.28, 0.085);

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 850);
  } catch {
    /* Autoplay policy or unsupported environment — non-fatal */
  }
}

/**
 * Plays a distinct crisp warning tone when an n8n workflow error or critical system incident arrives.
 */
export function playSystemErrorAlert(forceTest = false): void {
  if (!forceTest) {
    const prefs = appPreferences.get();
    if (!prefs.soundEnabled || !prefs.soundSystemErrors) return;
  }

  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    // Distinct urgent double descending tone: D5 -> A4
    playTone(587.33, now, 0.16, 0.055);
    playTone(440.0, now + 0.17, 0.28, 0.06);

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 750);
  } catch {
    /* Autoplay policy or unsupported environment — non-fatal */
  }
}
