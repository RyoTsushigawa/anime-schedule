// @ts-check
// Sounds for a game night (Jeopardy, Wrapped), computed here instead of loaded: no files, no licences.
const KEY = 'gameSounds'; // 'off' when switched off; one switch for both pages, per browser
const noise = () => Math.random() * 2 - 1;

// each: seconds, then a function (rate) => sample at time t, between -1 and 1
const SOUNDS = {
  // two square waves slightly apart, like a quiz show's buzzer
  buzz: [
    0.55,
    () => t =>
      (Math.sign(Math.sin(2 * Math.PI * 147 * t)) + Math.sign(Math.sin(2 * Math.PI * 185 * t))) *
      0.28 *
      Math.min(1, t * 200, (0.55 - t) * 12)
  ],
  // two falling tones: the time to answer is over
  time: [
    0.5,
    () => t => Math.sin(2 * Math.PI * (t < 0.22 ? 440 : 330) * t) * 0.4 * Math.min(1, (t % 0.22) * 200, (0.5 - t) * 12)
  ],
  // snare strokes that get louder
  roll: [
    0.85,
    () => t =>
      (noise() * 0.6 + Math.sin(2 * Math.PI * 190 * t) * 0.4) *
      Math.exp(-(t % 0.045) * 45) *
      (0.2 + 0.6 * (t / 0.85)) *
      Math.min(1, (0.85 - t) * 60)
  ],
  // the drum and cymbal after it
  hit: [
    1.1,
    () => t =>
      (Math.sin(2 * Math.PI * (55 * t + 6 * (1 - Math.exp(-t * 18)))) * Math.exp(-t * 9) * 0.6 +
        noise() * Math.exp(-t * 5) * 0.3) *
      Math.min(1, (1.1 - t) * 20)
  ],
  // many single claps, first more, then fewer; softened, or it sounds like rain on tin
  applause: [
    3.4,
    rate => {
      const claps = new Float32Array(Math.ceil(3.4 * rate) + 1);
      for (let i = 0; i < 420; i++) {
        const at = Math.floor(3.2 * Math.random() ** 1.3 * rate),
          loud = 0.25 + Math.random() * 0.5;
        for (let n = 0; n < 0.03 * rate && at + n < claps.length; n++)
          claps[at + n] += noise() * loud * Math.exp((-n / rate) * 160);
      }
      let soft = 0;
      return (t, n) => {
        soft += (claps[n] - soft) * 0.45;
        return Math.max(-1, Math.min(1, soft * 0.8)) * Math.min(1, t * 6, (3.4 - t) * 1.2);
      };
    }
  ]
};
/** @param {keyof typeof SOUNDS} name */
export function samples(name, rate) {
  const [seconds, make] = SOUNDS[name],
    at = make(rate);
  return Float32Array.from({ length: Math.floor(seconds * rate) }, (_, n) => at(n / rate, n));
}

/** @type {AudioContext | null} */
let ctx = null;
const buffers = new Map();
const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
let on = stored() !== 'off';
export const soundsOn = () => on && !!window.AudioContext;

// before the first touch of the page a sound would only wait and come far too late: wake with the touch, ask before playing
export function wakeSounds() {
  if (!soundsOn()) return;
  ctx ||= new AudioContext();
  ctx.resume().catch(() => {});
}
export const soundsReady = () => soundsOn() && ctx?.state === 'running';

// a sound from a file (someone's own buzzer sound) under a name of its own
export async function addSound(name, wav) {
  buffers.set(name, await new OfflineAudioContext(1, 1, 22050).decodeAudioData(wav));
}
export const hasSound = name => buffers.has(name);

// → a function that stops it early. always: also when the games' sounds are off (someone asked to hear this one)
export function playSound(name, always = false) {
  if (!always && !soundsOn()) return () => {};
  ctx ||= new AudioContext();
  ctx.resume().catch(() => {}); // suspended until the page was clicked once
  if (!buffers.has(name)) {
    const data = samples(name, ctx.sampleRate),
      buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.copyToChannel(data, 0);
    buffers.set(name, buffer);
  }
  const source = ctx.createBufferSource(),
    volume = ctx.createGain();
  volume.gain.value = 0.4;
  source.buffer = buffers.get(name);
  source.connect(volume).connect(ctx.destination);
  source.start();
  return () => source.stop();
}

// the on/off buttons of a page
const redraws = [];
export function soundButton(button) {
  const draw = () => {
    button.textContent = on ? 'Ton an' : 'Ton aus';
    button.setAttribute('aria-pressed', String(on));
  };
  button.hidden = !window.AudioContext;
  button.addEventListener('click', () => {
    on = !on;
    if (!on) ctx?.suspend();
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch {}
    for (const redraw of redraws) redraw();
  });
  redraws.push(draw);
  draw();
}
