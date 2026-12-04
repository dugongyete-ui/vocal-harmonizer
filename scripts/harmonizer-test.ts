/*
 * Real end-to-end harmonizer test (offline, memakai pipeline ASLI aplikasi).
 * Sumber: upload/TELOLET 150BPM Fm.mp3 (F minor, 150 BPM)
 * Alur persis seperti di app:
 *   1) detectPitch(65..700, hop 512, frame 2048) + smoothPitch(5)   [flattenClip]
 *   2) buildTuneRatios(F minor, strength 1) + pitchShift granular   [datarin]
 *   3) Mashup: vokal datar (gain 1, center) + preset "Choir"
 *      (layer varispeed playbackRate = 2^(st/12) seperti exportAudio)
 *   4) Master 0.9 + limiter (approx) -> encodeMp3Lame 192kbps       [exportBlob]
 * Semua DSP di-import dari src/lib/mashvox/* — bukan kode duplikat.
 */
import { detectPitch, smoothPitch, buildTuneRatios, snapToScale } from "../src/lib/mashvox/pitch";
import { psolaShift, resampleBuffer } from "../src/lib/mashvox/shift";
import { HARMONY_PRESETS, NOTE_NAMES } from "../src/lib/mashvox/types";
import type { HarmonyVoice } from "../src/lib/mashvox/types";
import { encodeWav } from "../src/lib/mashvox/wav";
import { encodeMp3Lame } from "../src/lib/mashvox/mp3enc";

const SR = 44100;
const SRC = "upload/TELOLET 150BPM Fm.mp3";
const ROOT = 5; // F (C=0..B=11) — sesuai nama file "Fm"
const MINOR = true;
const STRENGTH = 1; // datarin penuh

/* ---------- mock AudioBuffer / ctx (DSP app hanya butuh getChannelData) ---------- */
interface MockBuf {
  numberOfChannels: number;
  length: number;
  sampleRate: number;
  duration: number;
  _ch: Float32Array[];
  getChannelData(c: number): Float32Array;
}
function mockBuffer(chans: Float32Array[], rate: number): MockBuf {
  return {
    numberOfChannels: chans.length,
    length: chans[0].length,
    sampleRate: rate,
    duration: chans[0].length / rate,
    _ch: chans,
    getChannelData(c: number) {
      return this._ch[c];
    },
  } as unknown as MockBuf;
}
function mockCtx() {
  return {
    createBuffer(ch: number, len: number, rate: number) {
      return mockBuffer(
        Array.from({ length: ch }, () => new Float32Array(len)),
        rate
      );
    },
  } as unknown as BaseAudioContext;
}

/* ---------- helpers ---------- */
function midiName(midi: number): string {
  const n = Math.round(midi);
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}
function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function centsDeviation(
  f0: Float32Array,
  voiced: Uint8Array,
  root: number = ROOT,
  minor: boolean = MINOR
): { med: number; mean: number } {
  const devs: number[] = [];
  for (let i = 0; i < f0.length; i++) {
    if (!voiced[i] || f0[i] <= 0) continue;
    const { hz } = snapToScale(f0[i], root, minor, SR);
    devs.push(1200 * Math.log2(f0[i] / hz));
  }
  const mean = devs.reduce((a, b) => a + Math.abs(b), 0) / (devs.length || 1);
  return { med: median(devs), mean: Number.isFinite(mean) ? mean : 0 };
}
function pitchStats(buf: MockBuf, maxHz = 700) {
  const pt = detectPitch(buf as unknown as AudioBuffer, 65, maxHz, 1024, 2048);
  const voicedHz: number[] = [];
  for (let i = 0; i < pt.f0.length; i++) if (pt.voiced[i] && pt.f0[i] > 0) voicedHz.push(pt.f0[i]);
  const med = median(voicedHz);
  const midi = 69 + 12 * Math.log2(med / 440);
  return { voiced: voicedHz.length, total: pt.f0.length, medHz: med, note: midiName(midi) };
}
function rms(ch: Float32Array): number {
  let s = 0;
  for (let i = 0; i < ch.length; i += 4) s += ch[i] * ch[i];
  return Math.sqrt(s / (ch.length / 4));
}
function peak(ch: Float32Array): number {
  let p = 0;
  for (let i = 0; i < ch.length; i++) p = Math.max(p, Math.abs(ch[i]));
  return p;
}

/* ---------- 1. decode MP3 (ffmpeg) ---------- */
console.log("[1] Decode MP3 asli via ffmpeg:", SRC);
const proc = Bun.spawnSync([
  "ffmpeg", "-y", "-v", "error", "-i", SRC,
  "-ar", String(SR), "-ac", "2", "-f", "f32le", "-acodec", "pcm_f32le",
  "/tmp/mvx_input.f32",
]);
if (proc.exitCode !== 0) {
  console.error(new TextDecoder().decode(proc.stderr));
  process.exit(1);
}
const raw = new Float32Array(await Bun.file("/tmp/mvx_input.f32").arrayBuffer());
const L = new Float32Array(raw.length / 2);
const R = new Float32Array(raw.length / 2);
for (let i = 0; i < L.length; i++) {
  L[i] = raw[2 * i];
  R[i] = raw[2 * i + 1];
}
const ctx = mockCtx();
const srcBuf = mockBuffer([L, R], SR);
console.log(
  `    -> ${srcBuf.duration.toFixed(2)}s, ${SR}Hz, stereo, peak ${(peak(L) * 100).toFixed(1)}%, RMS ${(rms(L) * 100).toFixed(1)}%`
);

/* ---------- 2. datarin (autotune ke F minor) — kode app asli ---------- */
console.log("[2] Datarin: detectPitch + buildTuneRatios(F minor, strength 1) + TD-PSOLA");
const pt = smoothPitch(detectPitch(srcBuf as unknown as AudioBuffer, 65, 700, 512, 2048), 5);
const before = centsDeviation(pt.f0, pt.voiced);
const ratios = buildTuneRatios(pt, ROOT, MINOR, STRENGTH);
const flat = psolaShift(ctx, srcBuf as unknown as AudioBuffer, pt, ratios, 512) as unknown as MockBuf;
const flatPt = smoothPitch(detectPitch(flat as unknown as AudioBuffer, 65, 700, 512, 2048), 5);
const after = centsDeviation(flatPt.f0, flatPt.voiced);
const inStats = pitchStats(srcBuf as unknown as MockBuf, 700);
const flatStats = pitchStats(flat as unknown as MockBuf, 700);
console.log(
  `    -> Nada median: ${inStats.note} (${inStats.medHz.toFixed(1)}Hz) -> ${flatStats.note} (${flatStats.medHz.toFixed(1)}Hz)`
);
console.log(
  `    -> Deviasi ke scale F minor: median ${before.med.toFixed(1)} cents / mean ${before.mean.toFixed(1)} cents  ==>  median ${after.med.toFixed(1)} cents / mean ${after.mean.toFixed(1)} cents`
);
console.log(`    -> Frame voiced: ${inStats.voiced}/${inStats.total} -> ${flatStats.voiced}/${flatStats.total}`);

/* ---------- 3. export datarin-only (MP3) ---------- */
console.log("[3] Export datarin-only (encoder lamejs app, 192kbps)");
const datarinBlob = encodeMp3Lame(flat as unknown as AudioBuffer, 192);
await Bun.write("public/datarin-test.mp3", datarinBlob);
console.log(`    -> public/datarin-test.mp3 (${(datarinBlob.size / 1024).toFixed(0)} KB)`);

/* ---------- 4. mashup: datarin + preset Choir (persis exportAudio) ---------- */
console.log("[4] Mashup: vokal datar + preset 'Choir' (varispeed 2^(st/12), gain, pan)");
const choir = HARMONY_PRESETS.find((p) => p.id === "choir")!;
const voices: HarmonyVoice[] = choir.voices(true).map((v, i) => ({ ...v, id: `v${i}` }));
const len = flat.length;
const outL = new Float32Array(len);
const outR = new Float32Array(len);

function addLayer(buf: MockBuf, gain: number, pan: number) {
  const gl = Math.cos(((pan * 2 - 1) + 1) * Math.PI / 4);
  const gr = Math.sin(((pan * 2 - 1) + 1) * Math.PI / 4);
  const a = buf.getChannelData(0);
  const b = buf.getChannelData(1);
  // AudioBufferSourceNode berhenti di akhir buffer (layer +12 lebih pendek, -12 lebih panjang)
  const n = Math.min(len, buf.length);
  for (let i = 0; i < n; i++) {
    outL[i] += gain * gl * a[i];
    outR[i] += gain * gr * b[i];
  }
}

// vokal utama (datarin) — center, gain 1 (seperti src utama di exportAudio)
addLayer(flat, 1, 0.5);
// layer harmony — playbackRate varispeed = resample, lalu pan/gain per voice
for (const v of voices) {
  if (v.gain <= 0.001) continue;
  const layer = v.semitones === 0
    ? flat
    : (resampleBuffer(ctx, flat as unknown as AudioBuffer, Math.pow(2, v.semitones / 12)) as unknown as MockBuf);
  addLayer(layer, v.gain, v.pan);
  const st = pitchStats(layer as unknown as MockBuf, 1400);
  console.log(
    `    -> layer ${v.semitones >= 0 ? "+" : ""}${v.semitones} st | gain ${v.gain} | pan ${v.pan} | nada median: ${st.note} (${st.medHz.toFixed(1)}Hz) | RMS ${(rms(layer.getChannelData(0)) * 100).toFixed(1)}%`
  );
}

// master 0.9 + limiter (approx DynamicsCompressor -2dB/20:1)
for (let i = 0; i < len; i++) {
  outL[i] *= 0.9;
  outR[i] *= 0.9;
}
const pmax = Math.max(peak(outL), peak(outR));
const norm = pmax > 0 ? 0.95 / pmax : 1;
for (let i = 0; i < len; i++) {
  outL[i] = Math.tanh(outL[i] * norm * 1.25) / Math.tanh(1.25);
  outR[i] = Math.tanh(outR[i] * norm * 1.25) / Math.tanh(1.25);
}
const outBuf = mockBuffer([outL, outR], SR);
console.log(`[5] Export mashup final: peak ${(peak(outL) * 100).toFixed(1)}%, RMS ${(rms(outL) * 100).toFixed(1)}%`);

const mashBlob = encodeMp3Lame(outBuf as unknown as AudioBuffer, 192);
await Bun.write("public/harmonizer-mashup-test.mp3", mashBlob);
const mashWav = encodeWav(outBuf as unknown as AudioBuffer);
await Bun.write("public/harmonizer-mashup-test.wav", mashWav);
console.log(`    -> public/harmonizer-mashup-test.mp3 (${(mashBlob.size / 1024).toFixed(0)} KB)`);
console.log(`    -> public/harmonizer-mashup-test.wav (${(mashWav.size / 1024).toFixed(0)} KB)`);

/* ---------- 6. BUKTI: datarin ke C minor (default app) — pitch benar berpindah ---------- */
console.log("[6] Bukti datarin bekerja: scale C minor (root 0) pada MP3 yang sama (aslinya Fm)");
const ptCm = smoothPitch(detectPitch(srcBuf as unknown as AudioBuffer, 65, 700, 512, 2048), 5);
const ratiosCm = buildTuneRatios(ptCm, 0, true, 1);
const devCmBefore = centsDeviation(ptCm.f0, ptCm.voiced, 0, true);
const flatCm = psolaShift(ctx, srcBuf as unknown as AudioBuffer, ptCm, ratiosCm, 512) as unknown as MockBuf;
const flatCmPt = smoothPitch(detectPitch(flatCm as unknown as AudioBuffer, 65, 700, 512, 2048), 5);
const devCmAfter = centsDeviation(flatCmPt.f0, flatCmPt.voiced, 0, true);
const cmStats = pitchStats(flatCm as unknown as MockBuf, 700);
console.log(
  `    -> Deviasi ke C minor: median ${devCmBefore.med.toFixed(1)} cents  ==>  median ${devCmAfter.med.toFixed(1)} cents`
);
console.log(
    `    -> Nada median: ${inStats.note} -> ${cmStats.note} (${cmStats.medHz.toFixed(1)}Hz)`
);
const blobCm = encodeMp3Lame(flatCm as unknown as AudioBuffer, 192);
await Bun.write("public/datarin-cminor-test.mp3", blobCm);
console.log(`    -> public/datarin-cminor-test.mp3 (${(blobCm.size / 1024).toFixed(0)} KB)`);
console.log("DONE");
