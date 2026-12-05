/* Mashvox store: tracks, clips, fx, settings, transport, history */
import { create } from "zustand";
import { engine } from "./engine";
import {
  DEFAULT_SETTINGS,
  LIMITS,
  TRACK_COLORS,
  type Clip,
  type FxInstance,
  type FxType,
  type MashSettings,
  type Track,
} from "./types";

export const FX_DEFAULTS: Record<
  FxType,
  { label: string; params: Record<string, number> }
> = {
  voxbox: { label: "VOXBOX", params: { speed: 1, pitch: 0, volume: 0.8, formant: 0.5 } },
  reverb: {
    label: "Reverb",
    params: { pre: 0, size: 2.2, mix: 30, tone: 20000, lowcut: 20 },
  },
  eq: {
    label: "Equalizer",
    params: { low: 0, lm: 0, mid: 0, hm: 0, high: 0, q: 0.8, out: 0 },
  },
  filter: { label: "Filter", params: { cutoff: 20000, reso: 0.7, type: 0 } },
  deesser: { label: "De-esser", params: { freq: 6000, thresh: -30, amount: 50 } },
  delay: {
    label: "Delay",
    params: { time: 300, feedback: 30, drywet: 30 },
  },
};

let uid = 0;
const nid = (p: string) => `${p}${++uid}_${Date.now().toString(36)}`;

export interface MashState {
  tracks: Track[];
  clips: Clip[];
  fx: FxInstance[];
  settings: MashSettings;
  selectedTrackId: string | null;
  selectedClipId: string | null;
  selectedFxId: string | null;
  playing: boolean;
  playheadBeat: number;
  bpm: number;
  expandedFxId: string | null;
  // menus/overlays
  addTrackOpen: boolean;
  laneTap: { trackId: string; bar: number } | null;
  voxboxBuffers: Record<
    string,
    { id: string; name: string; dur: number; basePitch: number; formantBufId?: string }
  >;
  fxPage: "plugin" | "effect";
  overlayFxId: string | null;
  prOpen: boolean;
  prPxBeat: number; // zoom piano roll horizontal (px per beat)
  prRowH: number; // zoom piano roll vertikal (px per baris)
  tlPxBar: number; // zoom timeline (px per bar)
  snapOn: boolean;
  tracklistOpen: boolean;
  fxOpen: boolean;
  dockOpen: boolean;
  kbdOpen: boolean; // panel keyboard terlihat (di-drag / dibuka)
  kbdH: number; // tinggi panel keyboard px (hasil drag)
  trackMenuTrackId: string | null;
  trackMenuColorOpen: boolean;
  patMoreOpen: boolean;
  mashupOpen: boolean;
  scaleMenuOpen: boolean;
  recOpen: boolean;
  recTrackId: string | null;
  derizOpen: string | null; // trackId DERIZ yang plugin-nya terbuka
  menuOpen: boolean;
  menuPage: "home" | "project" | "export" | "settings";
  tutorialOpen: boolean;
  tutorialStep: number;
  demoInfoOpen: boolean;
  exportFormat: "mp3" | "wav";
  exporting: boolean;
  toast: string | null;
  savedProjects: { name: string; json: string; at: number }[];

  // actions
  init: () => void;
  setToast: (t: string | null) => void;
  addTrack: (kind: Track["kind"]) => void;
  updateTrack: (id: string, patch: Partial<Track>) => void;
  duplicateTrack: (id: string) => void;
  deleteTrack: (id: string) => void;
  renameTrack: (id: string, name: string) => void;
  selectTrack: (id: string | null) => void;

  addClip: (clip: Clip) => void;
  updateClip: (id: string, patch: Partial<Clip>) => void;
  deleteClip: (id: string) => void;
  duplicateClip: (id: string) => void;
  selectClip: (id: string | null) => void;

  addFx: (type: FxType, trackId: string) => void;
  updateFx: (id: string, patch: Partial<FxInstance>) => void;
  updateFxParam: (id: string, key: string, value: number) => void;
  deleteFx: (id: string) => void;
  duplicateFx: (id: string) => void;
  selectFx: (id: string | null) => void;
  setExpandedFx: (id: string | null) => void;

  setSettings: (patch: Partial<MashSettings>) => void;

  play: () => void;
  stop: () => void;
  seekBeat: (beat: number) => void;
  setPlayheadBeat: (b: number) => void;

  saveSnapshot: () => void;
  undo: () => void;
  redo: () => void;

  saveProject: (name: string) => void;
  loadProject: (json: string) => void;
  exportNow: () => Promise<void>;
}

const emptyProject = () => ({
  tracks: [] as Track[],
  clips: [] as Clip[],
  fx: [] as FxInstance[],
  settings: DEFAULT_SETTINGS,
});

let history: string[] = [];
let historyIdx = -1;
let restoring = false;

const LS = {
  settings: "mashvox.settings",
  theme: "mashvox.theme",
  tutorial: "mashvox.tutorialSeen",
  projects: "mashvox.projects",
};

export const useMash = create<MashState>((set, get) => ({
  tracks: [],
  clips: [],
  fx: [],
  settings: DEFAULT_SETTINGS,
  selectedTrackId: null,
  selectedClipId: null,
  selectedFxId: null,
  playing: false,
  playheadBeat: 0,
  bpm: DEFAULT_SETTINGS.bpm,
  expandedFxId: null,
  addTrackOpen: false,
  laneTap: null,
  voxboxBuffers: {},
  fxPage: "plugin",
  overlayFxId: null,
  prOpen: false,
  prPxBeat: 60,
  prRowH: 14,
  tlPxBar: 80,
  snapOn: true,
  tracklistOpen: true,
  fxOpen: false,
  dockOpen: true,
  kbdOpen: true, // keyboard piano terlihat saat load (paritas demo asli)
  kbdH: 206,
  trackMenuTrackId: null,
  trackMenuColorOpen: false,
  patMoreOpen: false,
  mashupOpen: false,
  scaleMenuOpen: false,
  recOpen: false,
  recTrackId: null,
  derizOpen: null,
  menuOpen: false,
  menuPage: "home",
  tutorialOpen: false,
  tutorialStep: 0,
  demoInfoOpen: false,
  exportFormat: "mp3",
  exporting: false,
  toast: null,
  savedProjects: [],

  init: () => {
    const s = { ...DEFAULT_SETTINGS };
    try {
      const raw = localStorage.getItem(LS.settings);
      if (raw) Object.assign(s, JSON.parse(raw));
    } catch {
      /* noop */
    }
    let projects: { name: string; json: string; at: number }[] = [];
    try {
      projects = JSON.parse(localStorage.getItem(LS.projects) || "[]");
    } catch {
      /* noop */
    }
    const seen = localStorage.getItem(LS.tutorial) === "1";
    engine.getClips = () => get().clips;
    engine.getTracks = () => get().tracks;
    engine.getFx = () => get().fx;
    engine.getSettings = () => get().settings;
    engine.bpm = s.bpm;
    engine.setPitchProject(s.pitchProject);
    engine.setLoudness(s.loudness);
    engine.onPlayhead = (b) => {
      if (get().playing) set({ playheadBeat: b });
    };
    set({ settings: s, bpm: s.bpm, savedProjects: projects, tutorialOpen: !seen });
    document.documentElement.dataset.theme = s.theme === "jembut" ? "jembut" : "default";
    document.documentElement.dataset.wf = s.wfColor;
    // starter track seperti demo: Grand Piano (synth, pattern MIDI langsung bisa dibuat)
    get().addTrack("supersaw");
    const tr = get().tracks[0];
    if (tr) {
      get().updateTrack(tr.id, { name: "Grand Piano", color: "purple" });
      set({ selectedTrackId: tr.id });
    }
    get().saveSnapshot();
  },

  setToast: (t) => set({ toast: t }),

  addTrack: (kind) => {
    const st = get();
    if (st.tracks.length >= LIMITS.tracks) {
      set({
        toast: `Batas demo: ${LIMITS.tracks} track.`,
      });
      return;
    }
    if (kind === "deriz" && st.tracks.filter((t) => t.kind === "deriz").length >= LIMITS.deriz) {
      set({ toast: `Batas demo: ${LIMITS.deriz} DERIZ per project.` });
      return;
    }
    const colorKeys = Object.keys(TRACK_COLORS);
    const track: Track = {
      id: nid("t"),
      kind,
      name: kind === "audio" ? "Audio clip" : kind === "deriz" ? "DERIZ" : "Supersaw",
      color: kind === "deriz" ? "teal" : colorKeys[st.tracks.length % colorKeys.length],
      on: true,
      recMode: false,
      volume: 100,
      pan: 0.5,
      ...(kind === "deriz" ? { derizSpeed: 1, derizPitch: 0, derizVol: 0.8 } : {}),
    };
    engine.ensureTrack(track);
    set({ tracks: [...st.tracks, track], addTrackOpen: false });
    if (kind === "deriz") set({ derizOpen: track.id, selectedTrackId: track.id });
    get().saveSnapshot();
  },

  updateTrack: (id, patch) => {
    const st = get();
    set({ tracks: st.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
    const t = get().tracks.find((x) => x.id === id);
    if (t) engine.ensureTrack(t);
  },

  duplicateTrack: (id) => {
    const st = get();
    if (st.tracks.length >= LIMITS.tracks) {
      set({ toast: `Batas demo: ${LIMITS.tracks} track.` });
      return;
    }
    const src = st.tracks.find((t) => t.id === id);
    if (!src) return;
    const copy: Track = { ...src, id: nid("t"), name: src.name + " copy" };
    engine.ensureTrack(copy);
    const newClips = st.clips
      .filter((c) => c.trackId === id)
      .map((c) =>
        c.kind === "audio"
          ? { ...c, id: nid("c"), trackId: copy.id }
          : { ...c, id: nid("c"), trackId: copy.id, notes: c.notes.map((n) => ({ ...n, id: nid("n") })) }
      );
    const newFx = st.fx
      .filter((f) => f.trackId === id)
      .map((f) => ({ ...f, id: nid("f"), trackId: copy.id }));
    set({
      tracks: [...st.tracks, copy],
      clips: [...st.clips, ...newClips],
      fx: [...st.fx, ...newFx],
    });
    get().saveSnapshot();
  },

  deleteTrack: (id) => {
    const st = get();
    if (st.tracks.length <= 1) {
      set({ toast: "Minimal 1 track." });
      return;
    }
    engine.removeTrack(id);
    const idx = st.tracks.findIndex((t) => t.id === id);
    const tracks = st.tracks.filter((t) => t.id !== id);
    set({
      tracks,
      clips: st.clips.filter((c) => c.trackId !== id),
      fx: st.fx.filter((f) => f.trackId !== id),
      selectedTrackId: tracks[Math.max(0, idx - 1)]?.id ?? null,
      selectedClipId: null,
      trackMenuTrackId: null,
    });
    get().saveSnapshot();
  },

  renameTrack: (id, name) => {
    get().updateTrack(id, { name });
    get().saveSnapshot();
  },

  selectTrack: (id) => set({ selectedTrackId: id }),

  addClip: (clip) => {
    set((st) => ({ clips: [...st.clips, clip] }));
    get().saveSnapshot();
  },

  updateClip: (id, patch) => {
    set((st) => ({
      clips: st.clips.map((c) => (c.id === id ? ({ ...c, ...patch } as Clip) : c)),
    }));
  },

  deleteClip: (id) => {
    set((st) => ({
      clips: st.clips.filter((c) => c.id !== id),
      selectedClipId: st.selectedClipId === id ? null : st.selectedClipId,
    }));
    get().saveSnapshot();
  },

  duplicateClip: (id) => {
    const st = get();
    const c = st.clips.find((x) => x.id === id);
    if (!c) return;
    const startBar = Math.min(LIMITS.bars - c.lengthBars, c.startBar + c.lengthBars);
    const copy =
      c.kind === "audio"
        ? { ...c, id: nid("c"), startBar }
        : { ...c, id: nid("c"), startBar, notes: c.notes.map((n) => ({ ...n, id: nid("n") })) };
    set({ clips: [...st.clips, copy as Clip] });
    get().saveSnapshot();
  },

  selectClip: (id) => set({ selectedClipId: id, selectedTrackId: id ? get().clips.find((c) => c.id === id)?.trackId ?? get().selectedTrackId : get().selectedTrackId }),

  addFx: (type, trackId) => {
    const st = get();
    const exists = st.fx.filter((f) => f.type === type && f.trackId === trackId).length;
    const maxPer = { voxbox: LIMITS.voxbox, reverb: 3, eq: 2, filter: 3, deesser: 2, delay: 3 }[
      type
    ];
    if (exists >= maxPer) {
      set({ toast: `Maksimal ${maxPer} ${FX_DEFAULTS[type].label} per track.` });
      return;
    }
    const fx: FxInstance = {
      id: nid("f"),
      type,
      trackId,
      on: true,
      params: { ...FX_DEFAULTS[type].params },
    };
    set({ fx: [...st.fx, fx], selectedFxId: fx.id, selectedTrackId: trackId });
    engine.rebuildFxForTrack(trackId, get().fx);
    get().saveSnapshot();
  },

  updateFx: (id, patch) => {
    const st = get();
    set({ fx: st.fx.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
    const f = get().fx.find((x) => x.id === id);
    if (f) engine.rebuildFxForTrack(f.trackId, get().fx);
  },

  updateFxParam: (id, key, value) => {
    const st = get();
    set({
      fx: st.fx.map((f) =>
        f.id === id ? { ...f, params: { ...f.params, [key]: value } } : f
      ),
    });
    const f = get().fx.find((x) => x.id === id);
    if (f) engine.rebuildFxForTrack(f.trackId, get().fx);
  },

  deleteFx: (id) => {
    const st = get();
    const f = st.fx.find((x) => x.id === id);
    set({
      fx: st.fx.filter((x) => x.id !== id),
      selectedFxId: st.selectedFxId === id ? null : st.selectedFxId,
      expandedFxId: st.expandedFxId === id ? null : st.expandedFxId,
    });
    if (f) engine.rebuildFxForTrack(f.trackId, get().fx);
    get().saveSnapshot();
  },

  duplicateFx: (id) => {
    const st = get();
    const f = st.fx.find((x) => x.id === id);
    if (!f) return;
    const copy: FxInstance = { ...f, id: nid("f"), params: { ...f.params } };
    set({ fx: [...st.fx, copy] });
    engine.rebuildFxForTrack(copy.trackId, get().fx);
    get().saveSnapshot();
  },

  selectFx: (id) => set({ selectedFxId: id }),

  setExpandedFx: (id) => set({ expandedFxId: id }),

  setSettings: (patch) => {
    const st = get();
    const s = { ...st.settings, ...patch };
    set({ settings: s, bpm: s.bpm });
    try {
      localStorage.setItem(LS.settings, JSON.stringify(s));
    } catch {
      /* noop */
    }
    document.documentElement.dataset.theme = s.theme === "jembut" ? "jembut" : "default";
    document.documentElement.dataset.wf = s.wfColor;
    engine.bpm = s.bpm;
    engine.setPitchProject(s.pitchProject);
    engine.setLoudness(s.loudness);
  },

  play: () => {
    if (get().playing) {
      engine.stop();
      set({ playing: false });
      return;
    }
    void engine.play(get().playheadBeat);
    set({ playing: true });
  },

  stop: () => {
    engine.stop();
    set({ playing: false, playheadBeat: 0 });
  },

  seekBeat: (beat) => {
    const clamped = Math.max(0, Math.min(LIMITS.bars * 4, beat));
    set({ playheadBeat: clamped });
    if (get().playing) {
      engine.stop();
      void engine.play(clamped);
    }
  },

  setPlayheadBeat: (b) => set({ playheadBeat: b }),

  saveSnapshot: () => {
    if (restoring) return;
    const snap = JSON.stringify({
      tracks: get().tracks,
      clips: get().clips.map((c) => ({ ...c })),
      fx: get().fx,
      settings: get().settings,
    });
    history = history.slice(0, historyIdx + 1);
    history.push(snap);
    if (history.length > 60) history.shift();
    historyIdx = history.length - 1;
  },

  undo: () => {
    if (historyIdx <= 0) return;
    historyIdx--;
    restoring = true;
    try {
      const snap = JSON.parse(history[historyIdx]) as {
        tracks: Track[];
        clips: Clip[];
        fx: FxInstance[];
        settings: MashSettings;
      };
      set({
        tracks: snap.tracks,
        clips: snap.clips,
        fx: snap.fx,
        selectedClipId: null,
      });
      get().setSettings(snap.settings);
      for (const t of snap.tracks) engine.ensureTrack(t);
    } finally {
      restoring = false;
    }
  },

  redo: () => {
    if (historyIdx >= history.length - 1) return;
    historyIdx++;
    restoring = true;
    try {
      const snap = JSON.parse(history[historyIdx]) as {
        tracks: Track[];
        clips: Clip[];
        fx: FxInstance[];
        settings: MashSettings;
      };
      set({ tracks: snap.tracks, clips: snap.clips, fx: snap.fx, selectedClipId: null });
      get().setSettings(snap.settings);
      for (const t of snap.tracks) engine.ensureTrack(t);
    } finally {
      restoring = false;
    }
  },

  saveProject: (name) => {
    const st = get();
    // audio buffers disimpan sebagai WAV kecil (mono 22k) supaya project bisa dibuka lagi
    const bufs: Record<string, number[]> = {};
    for (const c of st.clips) {
      if (c.kind !== "audio") continue;
      for (const bid of [c.bufferId, c.procBufferId ?? ""]) {
        if (!bid || bufs[bid]) continue;
        const buf = engine.buffers.get(bid);
        if (!buf) continue;
        const d = buf.getChannelData(0);
        const step = Math.max(1, Math.floor(d.length / 20000));
        const arr: number[] = [];
        for (let i = 0; i < d.length; i += step) arr.push(Math.round(d[i] * 500) / 500);
        bufs[bid] = arr;
      }
    }
    const json = JSON.stringify({
      v: 1,
      name,
      at: Date.now(),
      tracks: st.tracks,
      clips: st.clips,
      fx: st.fx,
      settings: st.settings,
      buffers: bufs,
    });
    const list = [
      { name, json, at: Date.now() },
      ...st.savedProjects.filter((p) => p.name !== name),
    ].slice(0, 6);
    set({ savedProjects: list, toast: `Project "${name}" tersimpan` });
    try {
      localStorage.setItem(LS.projects, JSON.stringify(list));
    } catch {
      /* quota */
    }
    get().saveSnapshot();
  },

  loadProject: (json) => {
    restoring = true;
    try {
      const p = JSON.parse(json) as {
        tracks: Track[];
        clips: Clip[];
        fx: FxInstance[];
        settings: MashSettings;
        buffers: Record<string, number[]>;
      };
      for (const t of get().tracks) engine.removeTrack(t.id);
      const ctx = engine.ensure();
      const rate = ctx.sampleRate;
      for (const [bid, arr] of Object.entries(p.buffers ?? {})) {
        const buf = ctx.createBuffer(1, arr.length, rate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < arr.length; i++) d[i] = arr[i];
        engine.buffers.set(bid, buf);
      }
      for (const t of p.tracks) engine.ensureTrack(t);
      get().setSettings(p.settings);
      set({
        tracks: p.tracks,
        clips: p.clips,
        fx: p.fx,
        selectedTrackId: p.tracks[0]?.id ?? null,
        selectedClipId: null,
        toast: "Project dibuka",
      });
      history = [];
      historyIdx = -1;
      get().saveSnapshot();
    } catch {
      set({ toast: "File project tidak valid" });
    } finally {
      restoring = false;
    }
  },

  exportNow: async () => {
    set({ exporting: true });
    try {
      const blob = await engine.exportBlob(get().exportFormat);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `mashvox-export.${get().exportFormat}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      set({ toast: `Export ${get().exportFormat.toUpperCase()} selesai!` });
    } catch (e) {
      set({ toast: e instanceof Error ? e.message : "Export gagal" });
    } finally {
      set({ exporting: false });
    }
  },
}));

if (typeof window !== "undefined") {
  (window as unknown as { __mashStore?: unknown }).__mashStore = useMash;
  (window as unknown as { __mashEngine?: unknown }).__mashEngine = engine;
}
