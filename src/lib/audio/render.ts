/**
 * VocalMash — Pipeline render penuh (offline).
 *
 * Langkah:
 *  1. Mixdown mono + resample ke 44.1 kHz
 *  2. (opsional) Datarin: deteksi pitch YIN -> rasio koreksi -> granular
 *  3. Tiap voice harmoni: granular shift konstan
 *  4. Mixing di OfflineAudioContext: gain + pan per voice,
 *     reverb (convolver IR sintetis), master loudness (compressor+limiter)
 *  5. Render -> AudioBuffer stereo
 */

import type { RenderSettings, PitchCurve } from "./types";
import { detectPitch } from "./pitch";
import { granularShift } from "./shift";
import { buildTuneRatioFn } from "./autotune";

export const TARGET_SR = 44100;

/** AudioContext singleton (butuh gesture user di beberapa browser). */
let sharedCtx: AudioContext | null = null;
export function getAudioContext(): AudioContext {
  if (!sharedCtx) {
    sharedCtx = new AudioContext();
  }
  if (sharedCtx.state === "suspended") void sharedCtx.resume();
  return sharedCtx;
}

/** Mixdown semua channel jadi mono. */
export function toMono(buffer: AudioBuffer): Float32Array {
  const len = buffer.length;
  const out = new Float32Array(len);
  const ch = buffer.numberOfChannels;
  for (let c = 0; c < ch; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] += data[i] / ch;
  }
  return out;
}

/** Resample AudioBuffer ke target SR (offline, berkualitas OK). */
export async function resampleBuffer(
  buffer: AudioBuffer,
  targetSr: number
): Promise<AudioBuffer> {
  if (buffer.sampleRate === targetSr) return buffer;
  const frames = Math.ceil((buffer.length * targetSr) / buffer.sampleRate);
  const ctx = new OfflineAudioContext(1, frames, targetSr);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

/** Decode blob/file apa pun (webm, mp3, wav, ogg, m4a) jadi AudioBuffer. */
export async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  const ctx = getAudioContext();
  const arr = await blob.arrayBuffer();
  return ctx.decodeAudioData(arr);
}

/** IR reverb sintetis: noise stereo dengan decay eksponensial. */
function makeImpulseResponse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const ir = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const data = ir.getChannelData(c);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return ir;
}

/** Kurva tanh sebagai soft limiter. */
function makeLimiterCurve(amount: number): Float32Array {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * (1 + amount * 2));
  }
  return curve;
}

export interface RenderProgress {
  stage: string;
  pct: number;
}

/**
 * Render mashup lengkap dari AudioBuffer sumber.
 * Semua olahan dilakukan di 44.1 kHz stereo.
 */
export async function renderMash(
  source: AudioBuffer,
  settings: RenderSettings,
  onProgress?: (p: RenderProgress) => void
): Promise<{ buffer: AudioBuffer; mono: Float32Array; pitch: PitchCurve | null }> {
  onProgress?.({ stage: "Menyiapkan audio…", pct: 5 });

  // 1) resample + mono
  const at44 = await resampleBuffer(source, TARGET_SR);
  let base = toMono(at44);

  // 2) datarin (autotune)
  let pitch: PitchCurve | null = null;
  if (settings.flatten.enabled) {
    onProgress?.({ stage: "Menganalisis pitch…", pct: 20 });
    pitch = detectPitch(base, TARGET_SR);
    onProgress?.({ stage: "Membetulkan nada (datarin)…", pct: 40 });
    const ratioFn = buildTuneRatioFn(pitch, settings.flatten);
    base = granularShift(base, ratioFn, 512);
  }

  const frames = base.length;
  const ctx = new OfflineAudioContext(2, frames, TARGET_SR);

  // 3) master chain
  const master = ctx.createGain();
  master.gain.value = 0.9;
  let masterTail: AudioNode = master;
  if (settings.masterLoudness) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    const limiter = ctx.createWaveShaper();
    limiter.curve = makeLimiterCurve(1.2);
    limiter.oversample = "4x";
    master.connect(comp);
    comp.connect(limiter);
    limiter.connect(ctx.destination);
  } else {
    master.connect(ctx.destination);
  }
  void masterTail;

  // 4) reverb send
  const reverb = ctx.createConvolver();
  reverb.buffer = makeImpulseResponse(ctx, 2.4, 3.2);
  const reverbGain = ctx.createGain();
  reverbGain.gain.value = settings.reverbMix * 0.9;
  reverb.connect(reverbGain);
  reverbGain.connect(master);

  const addVoice = (mono: Float32Array, gain: number, pan: number, wet: number) => {
    if (gain <= 0.001) return;
    const buf = ctx.createBuffer(1, mono.length, TARGET_SR);
    buf.copyToChannel(mono, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(g);
    g.connect(p);
    p.connect(master);
    if (wet > 0) {
      const send = ctx.createGain();
      send.gain.value = wet;
      p.connect(send);
      send.connect(reverb);
    }
    src.start(0);
  };

  // 5) voices
  onProgress?.({ stage: "Menyusun harmoni…", pct: 60 });
  addVoice(base, settings.originalMix, 0, 0.35);

  const enabled = settings.voices.filter((v) => v.enabled && Math.abs(v.semitones) > 0.001);
  enabled.forEach((v, idx) => {
    onProgress?.({
      stage: `Render voice ${idx + 1}/${enabled.length} (${v.semitones > 0 ? "+" : ""}${v.semitones} st)…`,
      pct: 60 + ((idx + 1) / Math.max(1, enabled.length)) * 20,
    });
    const shifted = granularShift(
      base,
      () => Math.pow(2, v.semitones / 12),
      1024
    );
    addVoice(shifted, v.mix, v.pan, 0.3);
  });

  onProgress?.({ stage: "Mixing final…", pct: 90 });
  const rendered = await ctx.startRendering();
  onProgress?.({ stage: "Selesai", pct: 100 });

  return { buffer: rendered, mono: toMono(rendered), pitch };
}
