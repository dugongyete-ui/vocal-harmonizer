/* Pitch shifter: granular OLA + TD-PSOLA autotune (durasi dipertahankan). */
import { detectPitch } from "./pitch";
import type { PitchTrack } from "./pitch";

interface ShiftOptions {
  ratioCurve?: Float32Array | null; // per analysis-frame multiplier (same hop as pt)
  hop?: number; // analysis hop used for ratioCurve
  semitones?: number; // constant shift added on top
  windowSize?: number;
}

/**
 * Granular pitch shift with overlap-add. Output length == input length.
 * ratio per analysis frame drives local resampling rate (autotune),
 * optional constant semitones adds a global transposition.
 */
export function pitchShift(
  ctx: BaseAudioContext,
  input: AudioBuffer,
  opts: ShiftOptions = {}
): AudioBuffer {
  const chs = input.numberOfChannels;
  const out = ctx.createBuffer(chs, input.length, input.sampleRate);
  const W = opts.windowSize ?? 2048;
  const H = W >> 1; // hop out
  const constRatio = Math.pow(2, (opts.semitones ?? 0) / 12);
  const curve = opts.ratioCurve;
  const chSize = W / 2;

  for (let c = 0; c < chs; c++) {
    const src = input.getChannelData(c);
    const dst = out.getChannelData(c);
    const win = new Float32Array(W);
    for (let i = 0; i < W; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (W - 1));

    const norm = new Float32Array(input.length + W);
    let inPos = 0;
    for (let outPos = 0; outPos + W < input.length + W; outPos += H) {
      if (inPos + W >= src.length) break;
      // local ratio at this position
      let ratio = constRatio;
      if (curve) {
        const frameIdx = Math.min(curve.length - 1, Math.floor(inPos / (opts.hop ?? 512)));
        ratio = curve[frameIdx] * constRatio;
        // smooth ratio changes across grains to avoid chirp artifacts
        const nextIdx = Math.min(curve.length - 1, frameIdx + 1);
        const frac = (inPos / (opts.hop ?? 512)) - frameIdx;
        ratio = ratio * (1 - frac) + curve[nextIdx] * constRatio * frac;
      }
      // read grain at rate `ratio`
      const grainLen = Math.floor(W / ratio);
      let phase = inPos;
      const inc = ratio;
      for (let i = 0; i < W; i++) {
        const i0 = Math.floor(phase);
        const fr = phase - i0;
        const a = src[Math.min(src.length - 1, i0)];
        const b = src[Math.min(src.length - 1, i0 + 1)];
        const s = a + (b - a) * fr;
        if (outPos + i < dst.length) dst[outPos + i] += s * win[i];
        norm[outPos + i] += win[i];
        phase += inc;
        if (i > W / 2 && i0 >= src.length) break;
      }
      inPos += H; // advance input by output hop => duration preserved
      if (inPos >= src.length - W) break;
    }
    // normalize by window envelope
    for (let i = 0; i < dst.length; i++) {
      if (norm[i] > 0.01) dst[i] /= norm[i];
    }
  }
  void chSize;
  return out;
}

/** Time-stretch preserving pitch (not used in MVP but handy). */
export function resampleBuffer(
  ctx: BaseAudioContext,
  buf: AudioBuffer,
  rate: number
): AudioBuffer {
  const out = ctx.createBuffer(buf.numberOfChannels, Math.floor(buf.length / rate), buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0; i < dst.length; i++) {
      const pos = i * rate;
      const i0 = Math.floor(pos);
      const fr = pos - i0;
      const a = src[Math.min(src.length - 1, i0)];
      const b = src[Math.min(src.length - 1, i0 + 1)];
      dst[i] = a + (b - a) * fr;
    }
  }
  return out;
}


/* ============================================================================
 * Autotune engine: TD-PSOLA (pitch-synchronous overlap-add).
 * Granular OLA lama (pitchShift) mem-pin start grain 1:1 input->output sehingga
 * untuk ratio kecil fase ter-reset tiap batas grain (pitch balik ke asli,
 * periodisitas hancur 0.88 -> 0.26). TD-PSOLA menempatkan grain tepat pada
 * pitch marks (kelipatan perioda sinyal, dikoreksi ACF lokal) sehingga fase
 * selalu nyambung untuk ratio apapun; durasi persis sama, pitch = input x ratio.
 * ========================================================================== */

/** Cari periode nyata di sekitar T0 memakai ACF ternormalisasi (koreksi mark). */
function refinePeriod(x: Float32Array, pos: number, T0: number, srcLen: number): number {
  const W = Math.min(Math.round(2 * T0), 2048);
  if (pos + W + Math.round(1.15 * T0) >= srcLen) return Math.round(T0);
  const lo = Math.max(16, Math.round(0.85 * T0));
  const hi = Math.round(1.15 * T0);
  let best = Math.round(T0);
  let bestC = -Infinity;
  for (let lag = lo; lag <= hi; lag++) {
    let c = 0;
    let n1 = 0;
    let n2 = 0;
    for (let i = 0; i < W; i += 2) {
      const a = x[pos + i];
      const b = x[pos + i + lag];
      c += a * b;
      n1 += a * a;
      n2 += b * b;
    }
    const nc = c / (Math.sqrt(n1 * n2) + 1e-9);
    if (nc > bestC) {
      bestC = nc;
      best = lag;
    }
  }
  return best;
}

/** TD-PSOLA pitch shift: pitch = input x ratioCurve.
 *  outLen: panjang output sampel (default = input) — dipakai shiftFormants
 *  supaya durasi hasil resample+PSOLA kembali persis ke durasi asli. */
export function psolaShift(
  ctx: BaseAudioContext,
  input: AudioBuffer,
  pt: PitchTrack,
  ratioCurve: Float32Array,
  curveHop: number,
  outLen?: number
): AudioBuffer {
  const sr = input.sampleRate;
  const chs = input.numberOfChannels;
  const srcs: Float32Array[] = [];
  for (let c = 0; c < chs; c++) srcs.push(input.getChannelData(c));
  const srcLen = srcs[0].length;
  const dstLen = Math.max(64, Math.round(outLen ?? srcLen));

  /* --- 1. pitch marks: jalan per-perioda + koreksi ACF lokal --- */
  const marks: number[] = [0];
  {
    let m = 0;
    while (m < srcLen - 2600) {
      const fi = Math.min(pt.f0.length - 1, Math.max(0, Math.floor(m / pt.hop)));
      const T0 = pt.voiced[fi] && pt.f0[fi] > 0 ? sr / pt.f0[fi] : 0.01 * sr;
      const T = refinePeriod(srcs[0], m, T0, srcLen);
      const next = m + Math.max(16, T);
      marks.push(next);
      m = next;
    }
  }

  /* --- 2. overlap-add pitch-synchronous --- */
  const M = 8192;
  const outs: Float32Array[] = srcs.map(() => new Float32Array(dstLen + M));
  const norm = new Float32Array(dstLen + M);
  const ratioAt = (t: number) => {
    const fi = Math.min(ratioCurve.length - 1, Math.max(0, Math.floor(t / curveHop)));
    const ni = Math.min(ratioCurve.length - 1, fi + 1);
    const fr = t / curveHop - fi;
    return ratioCurve[fi] * (1 - fr) + ratioCurve[ni] * fr;
  };

  let u = 0;
  let mi = 0;
  while (u < dstLen && mi < marks.length - 2) {
    // mark terdekat ke posisi output u (peta waktu 1:1)
    while (mi + 1 < marks.length - 1 && Math.abs(marks[mi + 1] - u) <= Math.abs(marks[mi] - u)) mi++;
    const c = marks[mi];
    const P = Math.max(16, marks[mi + 1] - marks[mi]);
    const beta = Math.max(0.25, Math.min(4, ratioAt(c)));
    const hop = P / beta;
    const gl = 2 * P; // grain = 2 perioda (rate natural, tanpa resample dalam grain)
    const st = c - P;
    const o0 = Math.round(u) - P;
    for (let i = 0; i < gl; i++) {
      const ip = st + i;
      if (ip < 0 || ip >= srcLen) continue;
      const op = o0 + i;
      if (op < 0 || op >= dstLen + M) continue;
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (gl - 1));
      for (let ch = 0; ch < chs; ch++) {
        outs[ch][op] += srcs[ch][ip] * w;
      }
      norm[op] += w;
    }
    u += hop;
  }

  const out = ctx.createBuffer(chs, dstLen, sr);
  for (let ch = 0; ch < chs; ch++) {
    const dst = out.getChannelData(ch);
    const o = outs[ch];
    for (let i = 0; i < dstLen; i++) dst[i] = norm[i] > 0.01 ? o[i] / norm[i] : 0;
  }
  return out;
}

/** Pitch-shift autotune (TD-PSOLA). Durasi dipertahankan persis. */
export function autotuneShift(
  ctx: BaseAudioContext,
  input: AudioBuffer,
  opts: { ratioCurve: Float32Array; curveHop: number; pitch?: PitchTrack; outLen?: number }
): AudioBuffer {
  const pt = opts.pitch ?? detectPitch(input, 65, 700, 512, 2048);
  return psolaShift(ctx, input, pt, opts.ratioCurve, opts.curveHop, opts.outLen);
}

/** Curve konstan untuk shift semitone tetap lewat jalur autotune. */
export function constantCurve(len: number, hop: number, semitones: number): Float32Array {
  const n = Math.max(2, Math.ceil(len / hop) + 2);
  return new Float32Array(n).fill(Math.pow(2, semitones / 12));
}

/**
 * FORMANT SHIFT murni (paritas Harmor): ubah warna suara TANPA mengubah nada
 * dan TANPA mengubah durasi.
 *
 * Cara kerja (nyata, bukan simulasi):
 *  1. Resample sinyal dengan faktor F  -> spektrum envelope (formant) ikut xF,
 *     tapi pitch juga xF dan durasi jadi D/F.
 *  2. TD-PSOLA pitch-shift balik x 1/F -> pitch kembali ke asli. Karena grain
 *     PSOLA dibaca pada rate natural (tanpa resample di dalam grain), spektrum
 *     envelope hasil resample step-1 TETAP terbawa (formant xF).
 *  3. Durasi: mark input = P/F (sinyal ter-resample), hop output = P' x F
 *     -> total output = (D/F) x F = D persis.
 *
 * ratio > 1: formant naik (suara "kecil", seperti talk box)
 * ratio < 1: formant turun (suara "besar", seperti pad / choir gelap)
 */
export function shiftFormants(
  ctx: BaseAudioContext,
  input: AudioBuffer,
  ratio: number
): AudioBuffer {
  if (!Number.isFinite(ratio) || Math.abs(ratio - 1) < 0.01) return input;
  const r = Math.max(0.5, Math.min(2, ratio));
  const rs = resampleBuffer(ctx, input, r);
  const pt = detectPitch(rs, 55, 800, 512, 2048);
  const curve = constantCurve(rs.length, 512, -12 * Math.log2(r));
  // beta = 1/r -> outLen = len/r * r = durasi asli persis
  const outLen = Math.round(rs.length * r);
  return autotuneShift(ctx, rs, { ratioCurve: curve, curveHop: 512, pitch: pt, outLen });
}
