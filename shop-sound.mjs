// @ts-check
// The own buzzer sound from the Taler-Shop: any sound file becomes a short mono WAV here in the browser, so every
// device can play it and the votes helper only stores something small.
export const SOUND_SECONDS = 3;
const RATE = 22050;

// samples (-1 to 1) as a 16-bit mono WAV: about as loud as the other game sounds, faded out at the end so it doesn't click
export function wavOf(samples, rate = RATE) {
  let peak = 0,
    power = 0;
  for (const s of samples) {
    peak = Math.max(peak, Math.abs(s));
    power += s * s;
  }
  if (!peak) throw new Error('An dieser Stelle ist nichts zu hören.');
  const gain = Math.min(0.25 / Math.sqrt(power / samples.length), 1 / peak),
    fade = Math.min(samples.length, rate * 0.05);
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2)),
    text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) =>
    view.setInt16(44 + i * 2, s * gain * Math.min(1, (samples.length - i) / fade) * 32767, true)
  );
  return new Uint8Array(view.buffer);
}

export async function readSound(file) {
  if (file.size > 30e6) throw new Error('Die Datei ist zu groß (höchstens 30 MB).');
  try {
    return await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('Diese Datei kann der Browser nicht als Ton lesen. MP3, WAV, OGG oder M4A gehen.');
  }
}
// at most SOUND_SECONDS of it, from second start on
export async function cutSound(buffer, start = 0) {
  const seconds = Math.min(SOUND_SECONDS, buffer.duration - start),
    ctx = new OfflineAudioContext(1, Math.max(1, Math.floor(seconds * RATE)), RATE),
    source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0, start);
  return wavOf((await ctx.startRendering()).getChannelData(0));
}
export const base64 = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
