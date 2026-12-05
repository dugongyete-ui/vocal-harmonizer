/**
 * VocalMash — Tipe data untuk pipeline audio harmonizer.
 *
 * Pipeline: [sumber] -> resample 44.1k mono -> deteksi pitch (YIN)
 *   -> datarin/autotune (koreksi per-frame menuju scale)
 *   -> granular pitch shift per voice (harmoni)
 *   -> mixing + reverb + master loudness -> WAV
 */

export type ScaleName =
  | "chromatic"
  | "major"
  | "minor"
  | "majorPent"
  | "minorPent"
  | "single";

export interface FlattenSettings {
  enabled: boolean;
  /** 0..1 — 0 = tidak dikoreksi, 1 = snap instan (hard-tune) */
  strength: number;
  /** 0..11 — 0 = C, 1 = C#, dst */
  keyRoot: number;
  scale: ScaleName;
}

export interface VoiceSettings {
  id: string;
  enabled: boolean;
  /** Interval harmoni dalam semitone, -24..+24 */
  semitones: number;
  /** 0..1.5 gain voice */
  mix: number;
  /** -1 (kiri) .. +1 (kanan) */
  pan: number;
}

export interface RenderSettings {
  flatten: FlattenSettings;
  voices: VoiceSettings[];
  /** gain suara asli 0..1.5 */
  originalMix: number;
  /** 0..1 wet reverb */
  reverbMix: number;
  /** compressor + limiter di master (ala Melvox Master Loudness) */
  masterLoudness: boolean;
}

export interface PitchCurve {
  /** jumlah antar frame (sample) */
  hop: number;
  sampleRate: number;
  /** f0 per frame, 0 = unvoiced */
  freqs: Float32Array;
  /** confidence 0..1 per frame */
  confs: Float32Array;
}

export interface SourceAudio {
  buffer: AudioBuffer;
  name: string;
  /** peaks untuk waveform, pasangan [min,max] per bucket */
  peaks: Float32Array;
  duration: number;
}

export interface RenderResult {
  buffer: AudioBuffer;
  peaks: Float32Array;
  url: string;
  blob: Blob;
}

export const SCALE_SETS: Record<ScaleName, number[]> = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  majorPent: [0, 2, 4, 7, 9],
  minorPent: [0, 3, 5, 7, 10],
  single: [0],
};

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

export const SCALE_LABELS: Record<ScaleName, string> = {
  chromatic: "Kromatis (semua nada)",
  major: "Mayor",
  minor: "Minor",
  majorPent: "Pentatonik Mayor",
  minorPent: "Pentatonik Minor",
  single: "Satu Nada (Flat Total)",
};

export const DEFAULT_SETTINGS: RenderSettings = {
  flatten: {
    enabled: true,
    strength: 0.85,
    keyRoot: 0,
    scale: "major",
  },
  voices: [
    { id: "v1", enabled: true, semitones: 3, mix: 0.65, pan: -0.4 },
    { id: "v2", enabled: true, semitones: 7, mix: 0.55, pan: 0.4 },
  ],
  originalMix: 1.0,
  reverbMix: 0.25,
  masterLoudness: true,
};

/** Preset mashup siap pakai */
export interface MashupPreset {
  id: string;
  name: string;
  desc: string;
  apply: (s: RenderSettings) => RenderSettings;
}

let presetSeq = 0;
const voice = (semitones: number, mix: number, pan: number) => ({
  id: `p${Date.now()}_${presetSeq++}`,
  enabled: true,
  semitones,
  mix,
  pan,
});

export const PRESETS: MashupPreset[] = [
  {
    id: "duo",
    name: "Duo",
    desc: "Suara asli + 1 harmoni kuart, responsif dan bersih",
    apply: (s) => ({
      ...s,
      originalMix: 1,
      reverbMix: 0.15,
      voices: [voice(5, 0.7, 0)],
    }),
  },
  {
    id: "choir",
    name: "Paduan Suara",
    desc: "Tiers + kuint + oktaf, lebar dan megah",
    apply: (s) => ({
      ...s,
      originalMix: 0.9,
      reverbMix: 0.45,
      voices: [voice(3, 0.6, -0.6), voice(7, 0.6, 0.6), voice(12, 0.4, 0)],
    }),
  },
  {
    id: "baritone",
    name: "Bariton",
    desc: "Lapisan suara berat di bawah",
    apply: (s) => ({
      ...s,
      originalMix: 1,
      reverbMix: 0.2,
      voices: [voice(-5, 0.6, -0.3), voice(-12, 0.5, 0.3)],
    }),
  },
  {
    id: "chipmunk",
    name: "Chipmunk",
    desc: "Vokal melompat tinggi, gaya lucu",
    apply: (s) => ({
      ...s,
      originalMix: 0.6,
      reverbMix: 0.1,
      voices: [voice(12, 0.9, 0)],
    }),
  },
  {
    id: "robot",
    name: "Robot Flat",
    desc: "Datarin total ke 1 nada + oktaf bawah-atas",
    apply: (s) => ({
      ...s,
      flatten: { ...s.flatten, enabled: true, strength: 1, scale: "single" },
      originalMix: 0.8,
      reverbMix: 0.5,
      voices: [voice(12, 0.35, -0.5), voice(-12, 0.35, 0.5)],
    }),
  },
  {
    id: "angel",
    name: "Malaikat",
    desc: "Oktaf atas + reverb besar, angin lembut",
    apply: (s) => ({
      ...s,
      flatten: { ...s.flatten, enabled: true, strength: 0.9, scale: "majorPent" },
      originalMix: 0.8,
      reverbMix: 0.6,
      voices: [voice(12, 0.7, 0), voice(19, 0.35, 0.4)],
    }),
  },
];
