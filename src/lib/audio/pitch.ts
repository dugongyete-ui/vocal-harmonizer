/**
 * VocalMash — Deteksi pitch (YIN / autocorrelation ter-normalisasi).
 *
 * YIN (de Cheveigné & Kawahara, 2002):
 *   1. d(tau)  = fungsi selisih kuadrat antara frame dan frame yang digeser tau
 *   2. d'(tau) = cumulative mean normalized difference
 *   3. pilih tau pertama yang d' < threshold, lalu interpolasi parabolik
 *
 * Supaya cepat di browser, sinyal didownsample 4x (44.1k -> 11.025k) sebelum
 * analisis. Rentang pitch vokal yang didukung: ~70 Hz .. 1100 Hz.
 */

import type { PitchCurve } from "./types";

const DS_FACTOR = 4;
const FRAME = 512;
const HOP = 128;
const MIN_F0 = 70;
const MAX_F0 = 1100;
const YIN_THRESHOLD = 0.2;

/** Downsample sederhana dengan rata-rata blok (cukup untuk pitch tracking). */
export function downsample(x: Float32Array, factor: number): Float32Array {
  const outLen = Math.floor(x.length / factor);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    let s = 0;
    const base = i * factor;
    for (let j = 0; j < factor; j++) s += x[base + j];
    out[i] = s / factor;
  }
  return out;
}

/**
 * Deteksi f0 per frame. Mengembalikan kurva pitch pada sample rate ASLI
 * (hop dalam sample asli) supaya mudah dipakai oleh granular resampler.
 */
export function detectPitch(
  samples: Float32Array,
  sampleRate: number
): PitchCurve {
  const ds = downsample(samples, DS_FACTOR);
  const dsRate = sampleRate / DS_FACTOR;
  const minLag = Math.max(2, Math.floor(dsRate / MAX_F0));
  const maxLag = Math.min(FRAME, Math.ceil(dsRate / MIN_F0));

  const nFrames = Math.max(
    0,
    Math.floor((ds.length - (FRAME + maxLag)) / HOP) + 1
  );
  const freqs = new Float32Array(nFrames);
  const confs = new Float32Array(nFrames);

  const d = new Float32Array(maxLag + 1);
  const dp = new Float32Array(maxLag + 1);

  for (let f = 0; f < nFrames; f++) {
    const start = f * HOP;
    // 1) fungsi selisih
    let runningSum = 0;
    d[0] = 0;
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < FRAME; i++) {
        const delta = ds[start + i] - ds[start + i + tau];
        sum += delta * delta;
      }
      d[tau] = sum;
      runningSum += sum;
      // 2) CMND
      dp[tau] = runningSum > 0 ? (sum * tau) / runningSum : 1;
    }

    // 3) cari tau pertama di bawah threshold dengan minimum lokal
    let tauEstimate = -1;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (dp[tau] < YIN_THRESHOLD) {
        while (tau + 1 <= maxLag && dp[tau + 1] < dp[tau]) tau++;
        tauEstimate = tau;
        break;
      }
    }
    if (tauEstimate === -1) {
      // fallback: global minimum di rentang
      let best = Infinity;
      let bestTau = -1;
      for (let tau = minLag; tau <= maxLag; tau++) {
        if (dp[tau] < best) {
          best = dp[tau];
          bestTau = tau;
        }
      }
      if (bestTau > 0 && best < 0.85) tauEstimate = bestTau;
    }

    if (tauEstimate > 0) {
      // interpolasi parabolik di sekitar tau
      const t0 = Math.max(1, tauEstimate - 1);
      const t2 = Math.min(maxLag, tauEstimate + 1);
      let betterTau = tauEstimate;
      if (t0 !== tauEstimate && t2 !== tauEstimate) {
        const s0 = dp[t0];
        const s1 = dp[tauEstimate];
        const s2 = dp[t2];
        const denom = 2 * (2 * s1 - s2 - s0);
        if (denom !== 0) {
          betterTau = tauEstimate + (s2 - s0) / denom;
        }
      }
      const f0 = dsRate / betterTau;
      if (f0 >= MIN_F0 && f0 <= MAX_F0) {
        const conf = Math.max(0, Math.min(1, 1 - dp[tauEstimate]));
        freqs[f] = f0;
        confs[f] = conf;
      }
    }
  }

  return { hop: HOP * DS_FACTOR, sampleRate, freqs, confs };
}

/* ---------- util nada ---------- */

/** Hz -> MIDI (69 = A4 = 440 Hz) */
export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

/** MIDI -> Hz */
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Nama nada dari midi (mis. 69 -> "A4") */
export function midiToName(midi: number): string {
  const m = Math.round(midi);
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return `${names[(((m % 12) + 12) % 12)]}${Math.floor(m / 12) - 1}`;
}

/** Snap MIDI ke deret nada terdekat sesuai scale. */
export function quantizeMidi(
  midi: number,
  keyRoot: number,
  scaleDegrees: number[]
): number {
  const rel = midi - keyRoot;
  const octave = Math.floor(rel / 12);
  const within = rel - octave * 12; // 0..11
  let best = scaleDegrees[0];
  let bestDist = Infinity;
  for (const deg of scaleDegrees) {
    const dist = Math.abs(deg - within);
    if (dist < bestDist) {
      bestDist = dist;
      best = deg;
    }
  }
  return keyRoot + octave * 12 + best;
}
