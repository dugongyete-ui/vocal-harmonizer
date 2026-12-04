/* Mashvox core types */

export type TrackKind = "audio" | "supersaw" | "deriz";
export type FxType =
  | "voxbox"
  | "reverb"
  | "eq"
  | "filter"
  | "deesser"
  | "delay";

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  color: string; // key into TRACK_COLORS
  on: boolean;
  recMode: boolean;
  volume: number; // 0..150 (%)
  pan: number; // 0..1
  /* DERIZ sampler (kind === "deriz") */
  derizBufId?: string; // sample buffer id di engine.buffers
  derizName?: string; // nama sample (untuk layar)
  derizBase?: number; // nada MIDI asli sample (pitch 0 = nada ini)
  derizSpeed?: number; // 0.25..4 (1 = normal)
  derizPitch?: number; // -12..12 semitone
  derizVol?: number; // 0..1
}

export interface FxInstance {
  id: string;
  type: FxType;
  trackId: string;
  on: boolean;
  params: Record<string, number>;
}

export type Clip = AudioClipData | MidiClipData;

export interface AudioClipData {
  id: string;
  trackId: string;
  kind: "audio";
  name: string;
  startBar: number;
  lengthBars: number;
  bufferId: string; // original (raw) audio buffer id
  procBufferId?: string; // flattened / processed buffer id (datarin)
  flatten: boolean;
  harmony: HarmonyVoice[]; // active mashup layers
  detuneCents: number;
  gain: number; // 0..1.5
  muted: boolean;
  /* Correct pitch per blok (editor piano roll) */
  corrections?: Record<string, number>; // index blok buffer ASLI -> nada MIDI target
  corrAuto?: boolean; // blok tanpa koreksi ikut di-snap ke scale (Datarin)
  corrStrength?: number; // 0..1 kekuatan koreksi
}

export interface MidiNote {
  id: string;
  pitch: number; // MIDI number
  start: number; // beats within pattern
  dur: number; // beats
  vel: number; // 0..1
}

export interface MidiClipData {
  id: string;
  trackId: string;
  kind: "midi";
  name: string;
  startBar: number;
  lengthBars: number;
  notes: MidiNote[];
  chords?: (string | null)[]; // chord per bar (editor menyusun chord)
}

export interface HarmonyVoice {
  id: string;
  semitones: number;
  gain: number;
  pan: number;
}

export type HarmonyPresetId =
  | "unison"
  | "octaves"
  | "thirds"
  | "fifths"
  | "choir"
  | "robot";

export const HARMONY_PRESETS: {
  id: HarmonyPresetId;
  label: string;
  desc: string;
  voices: (scaleAware: boolean) => Omit<HarmonyVoice, "id">[];
}[] = [
  {
    id: "unison",
    label: "Unison x3",
    desc: "Tebal, lebar, tanpa nada tambahan",
    voices: () => [
      { semitones: 0, gain: 0.9, pan: 0.15 },
      { semitones: 0, gain: 0.7, pan: 0.85 },
      { semitones: 0, gain: 1, pan: 0.5 },
    ],
  },
  {
    id: "octaves",
    label: "Octaves",
    desc: "Oktaf bawah & atas",
    voices: () => [
      { semitones: -12, gain: 0.8, pan: 0.3 },
      { semitones: 0, gain: 1, pan: 0.5 },
      { semitones: 12, gain: 0.55, pan: 0.7 },
    ],
  },
  {
    id: "thirds",
    label: "Thirds",
    desc: "Harmoni tengah atas (mengikuti scale)",
    voices: (sa) => [
      { semitones: 0, gain: 1, pan: 0.4 },
      { semitones: sa ? 3 : 4, gain: 0.8, pan: 0.6 },
      { semitones: 7, gain: 0.5, pan: 0.75 },
    ],
  },
  {
    id: "fifths",
    label: "Fifths",
    desc: "Kuart & kuint di sekeliling",
    voices: () => [
      { semitones: -5, gain: 0.7, pan: 0.35 },
      { semitones: 0, gain: 1, pan: 0.5 },
      { semitones: 7, gain: 0.7, pan: 0.65 },
    ],
  },
  {
    id: "choir",
    label: "Choir",
    desc: "4 suara paduan suara lebar",
    voices: (sa) => [
      { semitones: -12, gain: 0.6, pan: 0.12 },
      { semitones: sa ? 3 : 4, gain: 0.75, pan: 0.34 },
      { semitones: 7, gain: 0.75, pan: 0.66 },
      { semitones: 12, gain: 0.5, pan: 0.88 },
    ],
  },
  {
    id: "robot",
    label: "Robot",
    desc: "Oktaf bawah, vokal keras & presisi",
    voices: () => [
      { semitones: -12, gain: 0.75, pan: 0.5 },
      { semitones: 0, gain: 1, pan: 0.5 },
    ],
  },
];

export const TRACK_COLORS: Record<string, string> = {
  purple: "#5b3de8",
  blue: "#2f7bff",
  teal: "#1fb899",
  green: "#37b24d",
  orange: "#f59f00",
  pink: "#e64980",
  red: "#e03131",
  yellow: "#f1c40f",
};

export interface ScaleSetting {
  root: number; // 0..11 (C..B)
  minor: boolean;
}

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

/* ---------- Chord (editor menyusun chord) ---------- */
export interface ChordQuality {
  id: string;
  label: string; // suffix nama chord, "" = mayor
  steps: number[]; // interval dari root (semitone)
}

export const CHORD_QUALITIES: ChordQuality[] = [
  { id: "maj", label: "", steps: [0, 4, 7] },
  { id: "min", label: "m", steps: [0, 3, 7] },
  { id: "7", label: "7", steps: [0, 4, 7, 10] },
  { id: "maj7", label: "maj7", steps: [0, 4, 7, 11] },
  { id: "m7", label: "m7", steps: [0, 3, 7, 10] },
  { id: "sus4", label: "sus4", steps: [0, 5, 7] },
];

/** "F#m7" -> { root: 6, q } */
export function parseChord(s: string): { root: number; q: ChordQuality } | null {
  const m = /^([A-G])(#|b)?(maj7|m7|sus4|dim|m|7)?$/.exec(s);
  if (!m) return null;
  let root = NOTE_NAMES.indexOf(m[1]);
  if (m[2] === "#") root = (root + 1) % 12;
  if (m[2] === "b") root = (root + 11) % 12;
  const q =
    m[3] === "dim"
      ? { id: "dim", label: "dim", steps: [0, 3, 6] }
      : CHORD_QUALITIES.find((x) => x.label === (m[3] ?? "")) ?? CHORD_QUALITIES[0];
  return { root, q };
}

/** { root: 5, min } -> "Fm" */
export function formatChord(root: number, q: ChordQuality): string {
  return NOTE_NAMES[((root % 12) + 12) % 12] + q.label;
}

export interface MashSettings {
  theme: "default" | "jembut";
  wfColor: "default" | "black";
  wfm: 1 | 2;
  recFocus: boolean;
  loudness: boolean;
  prBars: number;
  bpm: number;
  metronome: boolean;
  countIn: boolean;
  pitchProject: number;
  scale: ScaleSetting;
}

export const DEFAULT_SETTINGS: MashSettings = {
  theme: "default",
  wfColor: "default",
  wfm: 2,
  recFocus: false,
  loudness: true,
  prBars: 8,
  bpm: 120,
  metronome: false,
  countIn: false,
  pitchProject: 0,
  scale: { root: 0, minor: true },
};

/* Demo limits (kecil, biar ringan di HP) */
export const LIMITS = {
  tracks: 4,
  deriz: 2,
  voxbox: 4,
  bars: 32,
  audioSec: 30,
  supersawSec: 15,
};

/* Rentang zoom seperti demo asli */
export const TL_ZOOM = { min: 24, max: 3840, def: 80 }; // px per bar
export const PR_ZOOM = { pxbMin: 16, pxbMax: 960, pxbDef: 60, rowMin: 8, rowMax: 40, rowDef: 14 };
