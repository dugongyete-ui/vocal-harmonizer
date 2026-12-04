/* Micro test: deteksi pitch pada sinyal yang DIKETAHUI dipindah */
import { detectPitch } from "../src/lib/mashvox/pitch";
import { resampleBuffer } from "../src/lib/mashvox/shift";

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

const SR = 44100;

/* 1. sine 440 */
const n = SR;
const s = new Float32Array(n);
for (let i = 0; i < n; i++) s[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / SR);
const sBuf = mockBuffer([s], SR);

/* 2. resample x2 -> harusnya 880 Hz */
const s2 = resampleBuffer(ctx, sBuf as unknown as AudioBuffer, 2) as unknown as MockBuf;
const d2 = s2.getChannelData(0);
console.log("resample len:", s2.length, "(harus", n / 2, ")");
console.log("s2[100] vs s[200]:", d2[100].toFixed(4), "vs", s[200].toFixed(4), "->", Math.abs(d2[100] - s[200]) < 1e-5 ? "SAMA (resample OK)" : "BEDA (resample rusak)");

/* 3. resample x0.5 -> harusnya 220 Hz */
const s3 = resampleBuffer(ctx, sBuf as unknown as AudioBuffer, 0.5) as unknown as MockBuf;

function stats(buf: MockBuf, maxHz: number, label: string) {
  const pt = detectPitch(buf as unknown as AudioBuffer, 65, maxHz, 1024, 2048);
  const arr: number[] = [];
  for (let i = 0; i < pt.f0.length; i++) if (pt.voiced[i] && pt.f0[i] > 0) arr.push(pt.f0[i]);
  arr.sort((a, b) => a - b);
  const med = arr.length ? arr[Math.floor(arr.length / 2)] : 0;
  console.log(`${label}: voiced=${arr.length}/${pt.f0.length}, median=${med.toFixed(1)} Hz, min=${arr[0]?.toFixed(1)}, max=${arr[arr.length-1]?.toFixed(1)}`);
}

stats(sBuf, 700, "sine 440 (maxHz 700)");
stats(s2, 1400, "sine 440 x2 = 880 (maxHz 1400)");
stats(s3, 700, "sine 440 x0.5 = 220 (maxHz 700)");

/* 4. chord 138.6 + 207.6 Hz (horn) x2 -> 277 + 415 */
const c1 = 138.6, c2 = 207.6;
const h = new Float32Array(SR);
for (let i = 0; i < SR; i++) h[i] = 0.5 * Math.sin(2 * Math.PI * c1 * i / SR) + 0.4 * Math.sin(2 * Math.PI * c2 * i / SR);
const hBuf = mockBuffer([h], SR);
const h2 = resampleBuffer(ctx, hBuf as unknown as AudioBuffer, 2) as unknown as MockBuf;
stats(hBuf, 700, "chord 138.6+207.6 (maxHz 700)");
stats(h2, 1400, "chord x2 = 277+415 (maxHz 1400)");
