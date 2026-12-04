/**
 * VocalMash — Autotune "datarin".
 *
 * Mengubah kurva pitch mentah jadi kurva rasio koreksi per-frame:
 *   ratio(t) = targetHz / detectedHz  (di-blend strength, dihaluskan portamento)
 * Lalu diterapkan granular (grain kecil 512) supaya suara "menempel"
 * ke nada terdekat di scale — efek khas hard-tune.
 */

import type { PitchCurve, FlattenSettings } from "./types";
import { SCALE_SETS } from "./types";
import { hzToMidi, quantizeMidi } from "./pitch";

/**
 * Bangun fungsi rasio berdasarkan posisi sample output.
 * Semua perhitungan dijalankan di sample rate asli sumber.
 */
export function buildTuneRatioFn(
  pitch: PitchCurve,
  flatten: FlattenSettings
): (outPos: number) => number {
  const { freqs, confs, hop } = pitch;
  const n = freqs.length;
  const ratios = new Float32Array(n);
  const degrees = SCALE_SETS[flatten.scale];
  const strength = flatten.enabled ? flatten.strength : 0;

  // 1) rasio target per frame (blend dengan 1.0 sesuai strength)
  for (let i = 0; i < n; i++) {
    const f0 = freqs[i];
    if (f0 <= 0 || confs[i] < 0.45) {
      ratios[i] = 1;
      continue;
    }
    const midi = hzToMidi(f0);
    const target = quantizeMidi(midi, flatten.keyRoot, degrees);
    const ratio = Math.pow(2, (target - midi) / 12);
    ratios[i] = 1 + (ratio - 1) * strength;
  }

  // 2) haluskan (portamento) — satu pole dua arah biar zero-phase
  // strength 1 -> tau pendek (snap cepat), strength kecil -> glide lambat
  const frameSec = hop / pitch.sampleRate;
  const tau = Math.max(0.008, 0.05 - 0.04 * strength);
  const alpha = 1 - Math.exp(-frameSec / tau);

  const smoothed = new Float32Array(n);
  let prev = 1;
  for (let i = 0; i < n; i++) {
    prev += alpha * (ratios[i] - prev);
    smoothed[i] = prev;
  }
  prev = smoothed[n - 1] || 1;
  for (let i = n - 1; i >= 0; i--) {
    prev += alpha * (smoothed[i] - prev);
    smoothed[i] = prev;
  }

  // 3) rasio pada posisi sample (interpolasi antar frame)
  return (outPos: number) => {
    const t = outPos / hop;
    const i0 = Math.floor(t);
    if (i0 < 0) return smoothed[0] || 1;
    if (i0 >= n - 1) return smoothed[n - 1] || 1;
    const frac = t - i0;
    return smoothed[i0] * (1 - frac) + smoothed[i0 + 1] * frac;
  };
}
