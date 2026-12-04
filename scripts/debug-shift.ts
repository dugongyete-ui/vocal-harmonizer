/* Debug: NaN tracking + pitchShift isolation test */
import { detectPitch, smoothPitch, buildTuneRatios, snapToScale } from "../src/lib/mashvox/pitch";
import { pitchShift } from "../src/lib/mashvox/shift";

const SR = 44100;
interface MockBuf {
  numberOfChannels: number; length: number; sampleRate: number; duration: number;
  _ch: Float32Array[]; getChannelData(c: number): Float32Array;
}
function mockBuffer(chans: Float32Array[], rate: number): MockBuf {
  return {
    numberOfChannels: chans.length, length: chans[0].length, sampleRate: rate,
    duration: chans[0].length / rate, _ch: chans,
    getChannelData(c: number) { return this._ch[c]; },
  } as unknown as MockBuf;
}
const ctx = {
  createBuffer(ch: number, len: number, rate: number) {
    return mockBuffer(Array.from({ length: ch }, () => new Float32Array(len)), rate);
  },
} as unknown as BaseAudioContext;

function nanCount(a: Float32Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) n++;
  return n;
}

/* ---- 0. cek input ---- */
const raw = new Float32Array(await Bun.file("/tmp/mvx_input.f32").arrayBuffer());
const L = new Float32Array(raw.length / 2);
const R = new Float32Array(raw.length / 2);
for (let i = 0; i < L.length; i++) { L[i] = raw[2 * i]; R[i] = raw[2 * i + 1]; }
console.log("input: NaN L =", nanCount(L), "NaN R =", nanCount(R));

const srcBuf = mockBuffer([L, R], SR);

/* ---- 1. ratios stats ---- */
const pt = smoothPitch(detectPitch(srcBuf as unknown as AudioBuffer, 65, 700, 512, 2048), 5);
const ratios = buildTuneRatios(pt, 5, true, 1);
let rmin = 99, rmax = -99, rsum = 0, changed = 0;
for (let i = 0; i < ratios.length; i++) {
  rmin = Math.min(rmin, ratios[i]); rmax = Math.max(rmax, ratios[i]); rsum += ratios[i];
  if (Math.abs(ratios[i] - 1) > 0.01) changed++;
}
console.log(`ratios: min=${rmin.toFixed(3)} max=${rmax.toFixed(3)} mean=${(rsum / ratios.length).toFixed(3)} changed=${changed}/${ratios.length}`);

/* ---- 2. flatten, cek NaN + sample pertama NaN ---- */
const flat = pitchShift(ctx, srcBuf as unknown as AudioBuffer, { ratioCurve: ratios, hop: 512 }) as unknown as MockBuf;
const fL = flat.getChannelData(0);
const fR = flat.getChannelData(1);
console.log("flat: NaN L =", nanCount(fL), "NaN R =", nanCount(fR));
let firstNaN = -1;
for (let i = 0; i < fL.length; i++) if (!Number.isFinite(fL[i])) { firstNaN = i; break; }
console.log("first NaN L @", firstNaN);
// nilai max abs (selain NaN)
let amax = 0, amaxIdx = -1;
for (let i = 0; i < fL.length; i++) {
  const v = Math.abs(fL[i]);
  if (Number.isFinite(v) && v > amax) { amax = v; amaxIdx = i; }
}
console.log(`flat max abs (finite) = ${amax.toFixed(2)} @ ${amaxIdx}`);

/* ---- 3. isolasi pitchShift: sine 440Hz -> +7 st ---- */
const n = SR * 2;
const sine = new Float32Array(n);
for (let i = 0; i < n; i++) sine[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / SR);
const sineBuf = mockBuffer([sine], SR);
const shifted = pitchShift(ctx, sineBuf as unknown as AudioBuffer, { semitones: 7 }) as unknown as MockBuf;
const sh = shifted.getChannelData(0);
function zeroCrossRate(a: Float32Array): number {
  let c = 0;
  for (let i = 1; i < a.length; i++) if (a[i - 1] <= 0 && a[i] > 0) c++;
  return c / (a.length / SR);
}
function f0FromZcr(z: number): number { return z / 2; }
console.log(`sine 440 -> +7st: ZCR f0 = ${f0FromZcr(zeroCrossRate(sh)).toFixed(1)} Hz (harus ~659 Hz)`);
console.log("shifted sine: NaN =", nanCount(sh), "max abs =", Math.max(...Array.from(sh.slice(0, 40000)).map(Math.abs)).toFixed(2));

/* ---- 4. sine 440 -> flatten-path (ratioCurve konstan 1.29) ---- */
const curve = new Float32Array(Math.ceil(n / 512) + 2).fill(1.29);
const shifted2 = pitchShift(ctx, sineBuf as unknown as AudioBuffer, { ratioCurve: curve, hop: 512 }) as unknown as MockBuf;
const sh2 = shifted2.getChannelData(0);
console.log(`sine 440 -> ratio 1.29: ZCR f0 = ${f0FromZcr(zeroCrossRate(sh2)).toFixed(1)} Hz (harus ~567 Hz), NaN = ${nanCount(sh2)}`);

/* ---- 5. snapToScale check: 67.6 Hz (C#2) di F minor ---- */
const { hz, midi } = snapToScale(67.6, 5, true, SR);
console.log(`snapToScale(67.6Hz, F minor) -> ${hz.toFixed(1)} Hz (midi ${midi}) — semitone offset: ${(12 * Math.log2(hz / 67.6)).toFixed(2)}`);
