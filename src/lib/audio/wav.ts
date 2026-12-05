/**
 * VocalMash — Encoder WAV 16-bit PCM + generator audio demo.
 */

/** Encode AudioBuffer jadi Blob WAV 16-bit PCM (mono/stereo). */
export function encodeWav(buffer: AudioBuffer): Blob {
  const numCh = Math.min(2, buffer.numberOfChannels);
  const len = buffer.length;
  const bytesPerSample = 2;
  const dataSize = len * numCh * bytesPerSample;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numCh, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * numCh * bytesPerSample, true);
  view.setUint16(32, numCh * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const chans: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));

  let off = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      let v = chans[c][i];
      v = v < -1 ? -1 : v > 1 ? 1 : v;
      view.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      off += 2;
    }
  }

  return new Blob([ab], { type: "audio/wav" });
}

/**
 * Audio demo sintetis "nyanyian la-la" — dipakai kalau mic tidak tersedia
 * (mis. browser headless) atau user mau cepat mencoba.
 * Melodi: C4-D4-E4-G4-E4-D4-C4 dengan vibrato + harmonik.
 */
export function makeDemoBuffer(ctx: BaseAudioContext, sr = 44100): AudioBuffer {
  const notes = [
    261.63, 293.66, 329.63, 392.0, 329.63, 293.66, 261.63,
  ];
  const noteDur = 0.42;
  const total = Math.ceil((notes.length * noteDur + 0.5) * sr);
  const buf = ctx.createBuffer(1, total, sr);
  const data = buf.getChannelData(0);

  let t = 0;
  notes.forEach((f0, n) => {
    const start = Math.floor(t * sr);
    const end = Math.floor((t + noteDur) * sr);
    const attack = 0.03;
    for (let i = start; i < end && i < total; i++) {
      const tt = (i - start) / sr;
      const dur = end - start > 0 ? (end - start) / sr : noteDur;
      // envelope: attack + release
      let env = 1;
      if (tt < attack) env = tt / attack;
      if (tt > dur - 0.08) env = Math.max(0, (dur - tt) / 0.08);
      // vibrato 5.5Hz, depth ~25 cent
      const vib = Math.pow(2, (Math.sin(2 * Math.PI * 5.5 * tt) * 25) / 1200);
      const freq = f0 * vib;
      const w = 2 * Math.PI * freq;
      // harmonik ala vokal
      let s =
        Math.sin(w * tt) * 0.55 +
        Math.sin(2 * w * tt) * 0.25 +
        Math.sin(3 * w * tt) * 0.12 +
        Math.sin(4 * w * tt) * 0.06;
      // breath noise kecil
      s += (Math.random() * 2 - 1) * 0.012;
      data[i] += s * env * 0.6;
    }
    t += noteDur * 0.92; // sedikit overlap transisi
  });

  // fade global
  const fade = Math.floor(0.02 * sr);
  for (let i = 0; i < fade; i++) {
    data[i] *= i / fade;
    data[total - 1 - i] *= i / fade;
  }
  return buf;
}
