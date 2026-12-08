// Small synthesised sounds, so there are no audio files to download.
let ctx = null;
let muted = localStorage.getItem('muted') === '1';

export const isMuted = () => muted;

export function toggleMute() {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  return muted;
}

// Browsers only allow audio after a user gesture.
export function unlock() {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, start, length, type = 'triangle', volume = 0.15) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const at = ctx.currentTime + start;
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length);
}

const SOUNDS = {
  tap: () => tone(440, 0, 0.08),
  toss: () => [0, 0.1, 0.2, 0.3, 0.4].forEach((t) => tone(1200, t, 0.06, 'sine')),
  runs: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.07, 0.18)),
  big: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.08, 0.25)),
  out: () => [330, 247, 165].forEach((f, i) => tone(f, i * 0.16, 0.3, 'sawtooth')),
  win: () => [523, 523, 523, 698, 880, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, i * 0.2, 0.35))
};

export function play(name) {
  if (muted || !ctx) return;
  SOUNDS[name]?.();
}
