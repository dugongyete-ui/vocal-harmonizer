/* FFT + spektrogram gaya Harmor IMG:
   X = waktu, Y = frekuensi (log), warna = magnitudo.
   Dipakai panel VOXBOX untuk menampilkan analisis spectral sample vokal. */

/** Radix-2 Cooley-Tukey in-place. len harus pangkat 2. */
export function fftMag(re: Float32Array, im: Float32Array): Float32Array {
  const n = re.length;
  // bit reversal
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  const mag = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]) / (n / 4);
  return mag;
}

/* Colormap "inferno" ala Harmor IMG (hitam->ungu->merah->oranye->kuning) */
const RAMP: [number, number, number][] = [
  [6, 3, 22],
  [34, 9, 78],
  [72, 16, 118],
  [115, 23, 122],
  [158, 30, 106],
  [205, 43, 77],
  [238, 77, 42],
  [251, 128, 12],
  [253, 186, 44],
  [250, 237, 133],
  [255, 252, 224],
];

function ramp(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(0.999, t)) * (RAMP.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = RAMP[i];
  const b = RAMP[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export interface SpectroOpts {
  fMin?: number; // Hz
  fMax?: number; // Hz (default nyquist*0.9)
  dbMin?: number; // batas bawah dB
  dbMax?: number;
  nfft?: number;
}

/**
 * Render spektrogram buffer ke canvas (log-frequency, colormap IMG).
 * Dipanggil ulang saat buffer / ukuran canvas berubah.
 */
export function renderSpectrogram(
  canvas: HTMLCanvasElement,
  buffer: AudioBuffer,
  opts: SpectroOpts = {}
): void {
  const w = Math.max(80, canvas.clientWidth || 320);
  const h = Math.max(60, canvas.clientHeight || 140);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext("2d");
  if (!c) return;

  const nfft = opts.nfft ?? 1024;
  const sr = buffer.sampleRate;
  const fMax = opts.fMax ?? sr * 0.45;
  const fMin = opts.fMin ?? 60;
  const dbMin = opts.dbMin ?? -78;
  const dbMax = opts.dbMax ?? -12;

  /* mono mix */
  const chs = buffer.numberOfChannels;
  const L = buffer.length;
  const mono = new Float32Array(L);
  for (let ch = 0; ch < chs; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = 0; i < L; i++) mono[i] += d[i] / chs;
  }

  const win = new Float32Array(nfft);
  for (let i = 0; i < nfft; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (nfft - 1));

  const img = c.createImageData(Math.round(w * dpr), Math.round(h * dpr));
  const W = img.width;
  const H = img.height;
  const data = img.data;

  const re = new Float32Array(nfft);
  const im = new Float32Array(nfft);
  const half = nfft / 2;

  for (let x = 0; x < W; x++) {
    // posisi analisis melintasi seluruh buffer
    const center = Math.floor((x / (W - 1)) * (L - nfft));
    const start = Math.max(0, Math.min(L - nfft, center));
    let energy = 0;
    for (let i = 0; i < nfft; i++) {
      const s = mono[start + i] || 0;
      re[i] = s * win[i];
      im[i] = 0;
      energy += s * s;
    }
    // kolom senyap -> hitam saja (hemat FFT)
    if (energy / nfft < 1e-7) continue;
    const mag = fftMag(re, im);

    for (let y = 0; y < H; y++) {
      // y=0 (atas) = fMax, y=H (bawah) = fMin — log scale
      const t = y / (H - 1);
      const freq = fMax * Math.pow(fMin / fMax, t);
      const bin = Math.min(half - 1, (freq / sr) * nfft);
      const b0 = Math.floor(bin);
      const b1 = Math.min(half - 1, b0 + 1);
      const fr = bin - b0;
      const m = mag[b0] * (1 - fr) + mag[b1] * fr;
      const db = 20 * Math.log10(m + 1e-9);
      const v = (db - dbMin) / (dbMax - dbMin);
      const [r, g, bl] = ramp(v * 1.15);
      const o = (y * W + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = bl;
      data[o + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
}
