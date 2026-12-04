/* Harmonizer core: "Datarin" (autotune ke scale) + "Mashup" (layer harmoni)
   + "Correct Pitch" (koreksi per blok nada seperti Melodyne). */
import { engine } from "./engine";
import {
  detectPitch,
  smoothPitch,
  buildTuneRatios,
  getPitchTrack,
  segmentBlocks,
  midiToHz,
} from "./pitch";
import { autotuneShift, constantCurve } from "./shift";
import { HARMONY_PRESETS } from "./types";
import type { HarmonyPresetId, HarmonyVoice, ScaleSetting } from "./types";

/** Datarin: patahkan semua nada vokal ke scale yang dipilih. */
export async function flattenClip(
  bufferId: string,
  scale: ScaleSetting,
  strength = 1
): Promise<string | null> {
  const ctx = engine.ensure();
  const buf = engine.buffers.get(bufferId);
  if (!buf) return null;
  const pt = smoothPitch(detectPitch(buf, 65, 700, 512, 2048), 5);
  if (!pt.f0.some((f) => f > 0)) return null; // tidak ada pitch terdeteksi
  const ratios = buildTuneRatios(pt, scale.root, scale.minor, strength);
  const out = autotuneShift(ctx, buf, { ratioCurve: ratios, curveHop: 512, pitch: pt });
  const id = "proc_" + bufferId + "_" + Date.now();
  engine.buffers.set(id, out);
  return id;
}

/** Buat daftar voice dari preset. */
export function voicesFromPreset(
  preset: HarmonyPresetId,
  scaleAware = true
): HarmonyVoice[] {
  const p = HARMONY_PRESETS.find((h) => h.id === preset);
  if (!p) return [];
  return p.voices(scaleAware).map((v, i) => ({ ...v, id: `v${i}_${Date.now()}` }));
}

/** Render satu layer harmony ke buffer baru (dari buffer hasil datarin). */
export async function renderHarmonyLayer(
  bufferId: string,
  semitones: number
): Promise<string | null> {
  const ctx = engine.ensure();
  const buf = engine.buffers.get(bufferId);
  if (!buf) return null;
  if (semitones === 0) return bufferId;
  const hpt = smoothPitch(detectPitch(buf, 65, 700, 512, 2048), 5);
  const curve = constantCurve(buf.length, 512, semitones);
  const out = autotuneShift(ctx, buf, { ratioCurve: curve, curveHop: 512, pitch: hpt });
  const id = "harm_" + bufferId + "_" + semitones + "_" + Date.now();
  engine.buffers.set(id, out);
  return id;
}

/** Correct pitch per blok (seperti fitur correct pitch): setiap blok nada
 *  diproses NYATA dengan TD-PSOLA ke nada target.
 *  - corr: kunci = index blok buffer ASLI, nilai = nada MIDI target
 *  - auto: blok tanpa koreksi ikut di-snap ke scale (Datarin)
 *  - strength: 0..1 kekuatan koreksi
 *  Mengembalikan bufferId hasil render (durasi persis sama). */
export function applyCorrections(
  bufferId: string,
  scale: ScaleSetting,
  corr: Record<string, number>,
  auto: boolean,
  strength = 1
): string | null {
  const ctx = engine.ensure();
  const buf = engine.buffers.get(bufferId);
  if (!buf) return null;
  const pt = getPitchTrack(bufferId, buf);
  if (!pt.f0.some((f) => f > 0)) return null; // tidak ada pitch terdeteksi
  const blocks = segmentBlocks(pt);
  const st = Math.max(0, Math.min(1, strength));
  const ratios = auto
    ? buildTuneRatios(pt, scale.root, scale.minor, st)
    : new Float32Array(pt.f0.length).fill(1);
  for (const key of Object.keys(corr)) {
    const b = blocks[Number(key)];
    if (!b) continue;
    const targetHz = midiToHz(corr[key]);
    for (let f = b.startFrame; f < b.endFrame && f < ratios.length; f++) {
      if (pt.f0[f] <= 0 || !pt.voiced[f]) continue;
      const r = targetHz / pt.f0[f];
      ratios[f] = 1 + (r - 1) * st;
    }
  }
  const out = autotuneShift(ctx, buf, { ratioCurve: ratios, curveHop: pt.hop, pitch: pt });
  const id = "corr_" + bufferId + "_" + Date.now();
  engine.buffers.set(id, out);
  return id;
}

export { detectPitch };
