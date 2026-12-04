/* Pitch detection + scale snapping for Mashvox harmonizer */

export interface PitchTrack {
  hop: number; // samples between frames
  rate: number; // sample rate
  f0: Float32Array; // Hz, 0 = unvoiced
  voiced: Uint8Array;
}

/** Autocorrelation pitch detector (ACF2+ style).
 *  FIX: (1) jendela korelasi TETAP (frame - maxLag) untuk semua lag — versi lama
 *  memakai jendela (maxLag - lag) yang menyusut sampai ~25 sampel di lag tinggi
 *  sehingga korelasinya acak; (2) octave-guard benar: pilih lag TERKECIL dengan
 *  corr >= 0.9x best — versi lama mudah terpilih lag kelipatan perioda
 *  (subharmonik: sine 440Hz terbaca 110Hz). */
const corrBuf = new Float32Array(8192);

function corrAtFixed(ch: Float32Array, off: number, lag: number, m: number): number {
  let c = 0;
  let n1 = 0;
  let n2 = 0;
  for (let i = 0; i < m; i += 2) {
    const a = ch[off + i];
    const b = ch[off + i + lag];
    c += a * b;
    n1 += a * a;
    n2 += b * b;
  }
  return n1 > 0 && n2 > 0 ? c / Math.sqrt(n1 * n2) : 0;
}

export function detectPitch(
  buffer: AudioBuffer,
  minHz = 65,
  maxHz = 800,
  hop = 1024,
  frame = 2048
): PitchTrack {
  const ch = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  const nFrames = Math.max(1, Math.floor((ch.length - frame) / hop) + 1);
  const f0 = new Float32Array(nFrames);
  const voiced = new Uint8Array(nFrames);

  const minLag = Math.max(2, Math.floor(rate / maxHz));
  const maxLag = Math.min(Math.floor(rate / minHz), frame - 1);
  const m = frame - maxLag; // jendela tetap agar korelasi semua lag sebanding
  if (m < 64) return { hop, rate, f0, voiced };

  for (let f = 0; f < nFrames; f++) {
    const off = f * hop;
    // RMS gate
    let rms = 0;
    for (let i = 0; i < frame; i++) rms += ch[off + i] * ch[off + i];
    rms = Math.sqrt(rms / frame);
    if (rms < 0.006) continue;

    // normalized autocorrelation, jendela tetap
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const nc = corrAtFixed(ch, off, lag, m);
      corrBuf[lag] = nc;
      if (nc > best) best = nc;
    }
    if (best < 0.35) continue;

    // octave guard: ambil LOCAL MAXIMUM terkecil (frekuensi tertinggi)
    // yang corr-nya >= 0.9x best. Cek puncak lokal (bukan sekadar ambang)
    // agar tidak salah ambil lerp kiri puncak ACF yang lebar.
    const thr = 0.9 * best;
    let bestLag = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const c = corrBuf[lag];
      if (c < thr) continue;
      const left = lag > minLag ? corrBuf[lag - 1] : 0;
      const right = lag < maxLag ? corrBuf[lag + 1] : 0;
      if (c >= left && c >= right) {
        bestLag = lag;
        break;
      }
    }
    if (bestLag < 0) {
      // fallback: global argmax
      let b = -1;
      for (let lag = minLag; lag <= maxLag; lag++) {
        if (corrBuf[lag] > b) {
          b = corrBuf[lag];
          bestLag = lag;
        }
      }
    }

    // parabolic interpolation around bestLag
    let lagF = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const y1 = corrAtFixed(ch, off, bestLag - 1, m);
      const y2 = corrBuf[bestLag];
      const y3 = corrAtFixed(ch, off, bestLag + 1, m);
      const denom = y1 + y3 - 2 * y2;
      if (denom !== 0) {
        const a = (y1 - y3) / (2 * denom);
        if (Math.abs(a) < 1) lagF = bestLag + a;
      }
    }
    const hz = rate / lagF;
    if (hz >= minHz && hz <= maxHz) {
      f0[f] = hz;
      voiced[f] = 1;
    }
  }
  return { hop, rate, f0, voiced };
}

/** Median-smooth the pitch curve to kill outliers. */
export function smoothPitch(pt: PitchTrack, win = 5): PitchTrack {
  const f0 = Float32Array.from(pt.f0);
  const half = Math.floor(win / 2);
  for (let i = 0; i < f0.length; i++) {
    const vals: number[] = [];
    for (let j = Math.max(0, i - half); j <= Math.min(f0.length - 1, i + half); j++) {
      if (pt.f0[j] > 0) vals.push(pt.f0[j]);
    }
    if (vals.length) {
      vals.sort((a, b) => a - b);
      f0[i] = vals[Math.floor(vals.length / 2)];
    }
  }
  return { ...pt, f0 };
}

export const SCALE_MAJ = [0, 2, 4, 5, 7, 9, 11];
export const SCALE_MIN = [0, 2, 3, 5, 7, 8, 10];

/** Snap a frequency to the nearest note of the scale (returns Hz).
 *  FIX: cari anggota scale terdekat di sekitar pitch asli (±7 semitone),
 *  relativ ke root. Versi lama hanya mencari oktaf -1..1 sekitar C4 sehingga
 *  hampir semua pitch nyata (vokal rendah/tinggi) ter-snap ke oktaf salah. */
export function snapToScale(
  hz: number,
  root: number,
  minor: boolean,
  rate: number
): { hz: number; midi: number } {
  void rate;
  const midi = 69 + 12 * Math.log2(hz / 440);
  const scale = minor ? SCALE_MIN : SCALE_MAJ;
  // pitch class anggota scale, relativ ke root (root = pitch class tonika)
  const pcs = new Set(scale.map((s) => (((s + root) % 12) + 12) % 12));
  let bestMidi = Math.round(midi);
  let bestDist = 99;
  for (let m = Math.round(midi) - 7; m <= Math.round(midi) + 7; m++) {
    const pc = (((m % 12) + 12) % 12 + 12) % 12;
    if (!pcs.has(pc)) continue;
    const d = Math.abs(midi - m);
    if (d < bestDist) {
      bestDist = d;
      bestMidi = m;
    }
  }
  return { hz: 440 * Math.pow(2, (bestMidi - 69) / 12), midi: bestMidi };
}

/** Build per-frame target ratio array for autotune. ratio = target/source. */
export function buildTuneRatios(
  pt: PitchTrack,
  root: number,
  minor: boolean,
  strength: number // 0..1
): Float32Array {
  const out = new Float32Array(pt.f0.length);
  for (let i = 0; i < pt.f0.length; i++) {
    const f = pt.f0[i];
    if (f <= 0 || !pt.voiced[i]) {
      out[i] = 1;
      continue;
    }
    const { hz } = snapToScale(f, root, minor, pt.rate);
    const rawRatio = hz / f;
    out[i] = 1 + (rawRatio - 1) * strength;
  }
  return out;
}
