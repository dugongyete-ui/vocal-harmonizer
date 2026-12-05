/* Debug 2: apakah flatten benar2 menggeser pitch? ukur langsung via ACF common-period + ZCR */
import { detectPitch, smoothPitch, buildTuneRatios } from "../src/lib/mashvox/pitch";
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

/* 1. sine 440 -> ratio 1.025 (ukuran koreksi nyata) */
const n = SR * 2;
const sine = new Float32Array(n);
for (let i = 0; i < n; i++) sine[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / SR);
const sineBuf = mockBuffer([sine], SR);
const curve = new Float32Array(Math.ceil(n / 512) + 2).fill(1.025);
const out1 = pitchShift(ctx, sineBuf as unknown as AudioBuffer, { ratioCurve: curve, hop: 512 }) as unknown as MockBuf;
function posZcr(a: Float32Array): number {
  let c = 0;
  for (let i = 1; i < a.length; i++) if (a[i - 1] <= 0 && a[i] > 0) c++;
  return c / (a.length / SR);
}
console.log(`sine 440 ratio 1.025 -> f0 = ${posZcr(out1.getChannelData(0)).toFixed(1)} Hz (harus ~451)`);

/* 2. data nyata: ukur common-period ACF di [500..700] sebelum & sesudah flatten */
const raw = new Float32Array(await Bun.file("/tmp/mvx_input.f32").arrayBuffer());
const L = new Float32Array(raw.length / 2);
const R = new Float32Array(raw.length / 2);
for (let i = 0; i < L.length; i++) { L[i] = raw[2 * i]; R[i] = raw[2 * i + 1]; }
const srcBuf = mockBuffer([L, R], SR);

// segmen 3 detik yang jelas berbunyi (tengah file)
const segStart = Math.floor(10 * SR);
const segLen = 3 * SR;
const seg = new Float32Array(segLen);
seg.set(L.subarray(segStart, segStart + segLen));
const segBuf = mockBuffer([seg], SR);

const pt = smoothPitch(detectPitch(segBuf as unknown as AudioBuffer, 65, 700, 512, 2048), 5);
const voicedRatio: number[] = [];
for (let i = 0; i < pt.f0.length; i++) if (pt.voiced[i] && pt.f0[i] > 0) voicedRatio.push(pt.f0[i]);
voicedRatio.sort((a, b) => a - b);
const medF0 = voicedRatio[Math.floor(voicedRatio.length / 2)] || 0;
console.log(`segmen 10-13s: voiced=${voicedRatio.length}/${pt.f0.length}, median f0 = ${medF0.toFixed(1)} Hz`);

// ACF common period manual
function acfPeak(ch: Float32Array, off: number, minLag: number, maxLag: number): { lag: number; corr: number } {
  let best = { lag: -1, corr: -1 };
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0, n1 = 0, n2 = 0;
    for (let i = 0; i < 2048; i++) { c += ch[off + i] * ch[off + i + lag]; n1 += ch[off + i] * ch[off + i]; n2 += ch[off + i + lag] * ch[off + i + lag]; }
    const nc = c / Math.sqrt(n1 * n2 + 1e-9);
    if (nc > best.corr) best = { lag, corr: nc };
  }
  return best;
}
const off1 = 0;
const p1 = acfPeak(seg, off1, 400, 700);
console.log(`SRC ACF peak: lag=${p1.lag} -> ${(SR / p1.lag).toFixed(1)} Hz (corr ${p1.corr.toFixed(3)})`);

const ratios = buildTuneRatios(pt, 5, true, 1);
let rmean = 0;
for (let i = 0; i < ratios.length; i++) rmean += ratios[i];
rmean /= ratios.length;
console.log(`ratios mean = ${rmean.toFixed(4)}`);

const flat = pitchShift(ctx, segBuf as unknown as AudioBuffer, { ratioCurve: ratios, hop: 512 }) as unknown as MockBuf;
const fL = flat.getChannelData(0);
const p2 = acfPeak(fL, off1, 400, 700);
console.log(`FLAT ACF peak: lag=${p2.lag} -> ${(SR / p2.lag).toFixed(1)} Hz (corr ${p2.corr.toFixed(3)})`);
console.log(`FLAT ZCR f0 = ${posZcr(fL).toFixed(1)} Hz | SRC ZCR f0 = ${posZcr(seg).toFixed(1)} Hz`);
