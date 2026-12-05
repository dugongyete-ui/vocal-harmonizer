/**
 * VocalMash — Granular pitch shifter (overlap-add).
 *
 * Ide dasar: potong sinyal jadi grain ber-window Hann yang saling
 * tumpang tindih 50%. Tiap grain dibaca dari input dengan kecepatan
 * `ratio` (resample), lalu ditempel di posisi waktu yang SAMA di output
 * -> durasi terjaga, pitch berubah.
 *
 * ratioFn mengembalikan rasio berdasarkan posisi sample di output, jadi
 * fungsi yang sama dipakai untuk shift konstan maupun autotune per-frame.
 */

function hann(n: number): Float32Array {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / n));
  }
  return w;
}

/** Interpolasi linear, aman di tepi. */
function readSample(x: Float32Array, pos: number): number {
  if (pos < 0 || pos >= x.length - 1) return 0;
  const i = Math.floor(pos);
  const frac = pos - i;
  return x[i] * (1 - frac) + x[i + 1] * frac;
}

/**
 * Pitch shift dengan durasi tetap.
 * @param input        sinyal mono
 * @param ratioFn      rasio pitch (>=1 naik) di posisi sample output
 * @param grainSize    panjang grain (sample), 512 = cepat/agresif, 2048 = halus
 */
export function granularShift(
  input: Float32Array,
  ratioFn: (outPos: number) => number,
  grainSize = 1024
): Float32Array {
  const len = input.length;
  const out = new Float32Array(len);
  const norm = new Float32Array(len);
  const win = hann(grainSize);
  const hop = grainSize >> 1;

  for (let outStart = 0; outStart < len; outStart += hop) {
    const center = outStart + hop / 2;
    const ratio = Math.max(0.25, Math.min(4, ratioFn(center)));

    // pastikan seluruh grain bisa dibaca dari input
    const readEnd = outStart + grainSize * ratio;
    if (readEnd > len) {
      // salin passthrough untuk ekor sinyal
      const copyEnd = Math.min(len, outStart + hop);
      for (let i = outStart; i < copyEnd; i++) {
        out[i] += input[i] * win[i - outStart];
        norm[i] += win[i - outStart];
      }
      continue;
    }

    for (let j = 0; j < grainSize; j++) {
      const outIdx = outStart + j;
      if (outIdx >= len) break;
      const inPos = outStart + j * ratio;
      out[outIdx] += win[j] * readSample(input, inPos);
      norm[outIdx] += win[j];
    }
  }

  for (let i = 0; i < len; i++) {
    out[i] = norm[i] > 1e-4 ? out[i] / norm[i] : input[i];
  }
  return out;
}

/** Shift konstan (untuk voice harmoni). */
export function shiftSemitones(
  input: Float32Array,
  semitones: number,
  grainSize = 1024
): Float32Array {
  const ratio = Math.pow(2, semitones / 12);
  if (Math.abs(semitones) < 1e-6) return input.slice();
  return granularShift(input, () => ratio, grainSize);
}

/** Hitung peaks (pasangan min/max per bucket) untuk gambar waveform. */
export function computePeaks(x: Float32Array, buckets = 900): Float32Array {
  const peaks = new Float32Array(buckets * 2);
  const per = Math.max(1, Math.floor(x.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let min = 0;
    let max = 0;
    const start = b * per;
    const end = Math.min(x.length, start + per);
    for (let i = start; i < end; i++) {
      const v = x[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    peaks[b * 2] = min;
    peaks[b * 2 + 1] = max;
  }
  return peaks;
}
