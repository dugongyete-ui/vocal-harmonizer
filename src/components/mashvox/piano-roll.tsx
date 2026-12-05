"use client";

/* Piano roll seperti demo asli:
   - wheel            = pan vertikal (scroll native)
   - Ctrl/Cmd + wheel = zoom horizontal (px/beat), anchor di kursor
   - Alt + wheel      = zoom vertikal (px/baris), anchor di kursor
   - touch drag       = pan; 2 jari = pinch zoom (horizontal + vertikal)
   - mouse: klik kosong = buat nada, drag nada = pindah, tepi kanan = panjang,
     dobel-klik nada = hapus, klik tengah = pan
   - long-press (sentuh) = pilih nada
   - tuts kiri: klik/geser = bersuara (sustain sambil ditahan, glissando)
   - Esc / tombol X   = tutup */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine, type HeldVoice } from "@/lib/mashvox/engine";
import {
  CHORD_QUALITIES,
  LIMITS,
  NOTE_NAMES,
  PR_ZOOM,
  formatChord,
  parseChord,
  type AudioClipData,
  type MidiClipData,
  type MidiNote,
  type ScaleSetting,
} from "@/lib/mashvox/types";
import {
  blocksToBeats,
  getPitchTrack,
  segmentBlocks,
  type BlockBeat,
} from "@/lib/mashvox/pitch";
import { Knob } from "./knob";

const TOP_PITCH = 96; // C7 paling atas
const BOT_PITCH = 24; // C1 paling bawah
const ROWS_N = TOP_PITCH - BOT_PITCH + 1; // 73 baris
const TOP = 32; // tinggi ruler
const KEYS_W = 64;

const pitchName = (m: number) =>
  `${NOTE_NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
const isBlackPc = (m: number) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/* nada anggota scale (pitch class) — untuk highlight baris & snap target */
function scalePcs(scale: ScaleSetting): Set<number> {
  const steps = scale.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return new Set(steps.map((s) => (((s + scale.root) % 12) + 12) % 12));
}
function nearestScaleMidi(midi: number, scale: ScaleSetting): number {
  const pcs = scalePcs(scale);
  const base = Math.round(midi);
  for (let d = 0; d <= 7; d++) {
    for (const m of [base - d, base + d]) {
      if (pcs.has((((m % 12) + 12) % 12 + 12) % 12)) return m;
    }
  }
  return base;
}

interface Gesture {
  kind: "pan" | "draw" | "move" | "resize" | "tapdraw" | "corr";
  id: number;
  x0: number;
  y0: number;
  cx: number; // clientX awal
  cy: number;
  sl0: number;
  st0: number;
  moved: boolean;
  noteId?: string;
  orig?: MidiNote[];
  corrMidi?: number; // nada awal blok yang di-drag (correct pitch)
  timer?: number;
}

/* opsi tampilan piano roll (paritas menu View demo asli) */
const PR_COLORS = [
  { id: "green", label: "Hijau", val: "#3fbf5f" },
  { id: "teal", label: "Teal", val: "#1fb899" },
  { id: "purple", label: "Ungu", val: "#5b3de8" },
  { id: "orange", label: "Jingga", val: "#f59f00" },
  { id: "pink", label: "Pink", val: "#e64980" },
];

interface PinchState {
  ids: [number, number];
  dx0: number;
  dy0: number;
  pxb0: number;
  row0: number;
  cx: number; // client midpoint
  cy: number;
  sl0: number;
  st0: number;
}

let noteClip: { pitch: number; start: number; dur: number; vel: number } | null = null;

export function PianoRoll() {
  const s = useMash();
  const clip = s.clips.find((c) => c.id === s.selectedClipId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<HTMLDivElement>(null);
  const [sl, setSl] = useState(0);
  const [st, setSt] = useState(0);
  const [selNote, setSelNote] = useState<string | null>(null);
  const [client, setClient] = useState({ w: 0, h: 0 });
  const [slideMode, setSlideMode] = useState(false); // Slide: pindah bebas tanpa snap
  const [prMenuOpen, setPrMenuOpen] = useState(false);
  const [prViewOpen, setPrViewOpen] = useState(false);
  const [prColorOpen, setPrColorOpen] = useState(false);
  const [prColor, setPrColor] = useState("#3fbf5f");
  const [prStyle, setPrStyle] = useState<"round" | "flat">("round");
  const [noteKey, setNoteKey] = useState(false); // tampilkan nama nada di note
  const initRef = useRef(false);
  const gestRef = useRef<Gesture | null>(null);
  const pinchRef = useRef<PinchState | null>(null);
  const ptrsRef = useRef(new Map<number, { x: number; y: number }>());
  const rafRef = useRef(0);
  /* tuts kiri yang bisa dimainkan: nada ditahan per pointer (sustain + glissando) */
  const keysRef = useRef<HTMLDivElement>(null);
  const keyHeld = useRef(new Map<number, { pitch: number; voice: HeldVoice }>());
  const [downPitches, setDownPitches] = useState<number[]>([]);

  /* ---------- Correct Pitch (clip audio) ---------- */
  const [corrMode, setCorrMode] = useState(false); // mode koreksi pitch aktif
  const [selBlock, setSelBlock] = useState<number | null>(null); // blok terpilih
  const [corrPreview, setCorrPreview] = useState<{ i: number; midi: number } | null>(null);
  const corrPreviewRef = useRef<{ i: number; midi: number } | null>(null);
  const [busyCorr, setBusyCorr] = useState(false);

  /* ---------- Editor chord (clip MIDI: menyusun chord) ---------- */
  const [prMode, setPrMode] = useState<"notes" | "chord">("notes");
  const [chordPick, setChordPick] = useState<{ bar: number; root: number; q: number } | null>(null);

  const pxb = s.prPxBeat; // px per beat
  const rowH = s.prRowH; // px per baris

  const rows = useMemo(() => Array.from({ length: ROWS_N }, (_, i) => TOP_PITCH - i), []);

  const isMidi = clip?.kind === "midi";
  const bars = clip
    ? isMidi
      ? Math.max((clip as { lengthBars: number }).lengthBars, s.settings.prBars)
      : Math.max(1, Math.min(LIMITS.bars, (clip as { lengthBars: number }).lengthBars))
    : 8;
  const width = bars * 4 * pxb;
  const gridH = ROWS_N * rowH;

  /* ---------- analisis pitch clip audio (blok nada asli + hasil koreksi) ---------- */
  const audioBlocks = useMemo(() => {
    if (!clip || clip.kind !== "audio") return null;
    const c = clip as AudioClipData;
    if (!c.bufferId) return null;
    const rawBuf = engine.buffers.get(c.bufferId);
    if (!rawBuf) return null;
    const rawPt = getPitchTrack(c.bufferId, rawBuf);
    const raw = blocksToBeats(segmentBlocks(rawPt), rawPt, s.settings.bpm);
    const procBufId = c.flatten && c.procBufferId ? c.procBufferId : null;
    let proc: BlockBeat[] | null = null;
    if (procBufId) {
      const pb = engine.buffers.get(procBufId);
      if (pb) {
        const ppt = getPitchTrack(procBufId, pb);
        proc = blocksToBeats(segmentBlocks(ppt), ppt, s.settings.bpm);
      }
    }
    return { raw, proc };
  }, [clip, s.settings.bpm]);

  const mainBlocks = audioBlocks?.proc ?? audioBlocks?.raw ?? [];
  const ghostBlocks = audioBlocks?.proc ? audioBlocks.raw : [];

  /* pilih mode awal: clip MIDI tanpa nada = buka editor chord (menyusun chord) */
  useEffect(() => {
    if (!clip || clip.kind !== "midi") return;
    const c = clip as MidiClipData;
    setPrMode(c.notes.length === 0 ? "chord" : "notes");
    setChordPick(null);
  }, [clip?.id]);

  /* ukur scrollport */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setClient({ w: el.clientWidth, h: el.clientHeight }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [s.prOpen]);

  /* scroll awal: tengah C4 seperti demo (tunggu layout terukur) */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !client.h || initRef.current) return;
    initRef.current = true;
    const c4Top = (TOP_PITCH - 60) * rowH;
    el.scrollTop = Math.max(0, c4Top - client.h / 2 + rowH);
    el.scrollLeft = 0;
  }, [client.h, rowH]);

  /* sync scroll -> transform (rAF) */
  const syncScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      setSl(el.scrollLeft);
      setSt(el.scrollTop);
    });
  }, []);

  /* pan via scrollLeft/scrollTop */
  const panTo = useCallback((newSl: number, newSt: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const maxSl = Math.max(0, width + 200 - el.clientWidth);
    const maxSt = Math.max(0, gridH - el.clientHeight);
    el.scrollLeft = clamp(newSl, 0, maxSl);
    el.scrollTop = clamp(newSt, 0, maxSt);
    syncScroll();
  }, [width, gridH, syncScroll]);

  /* ---------- wheel: scroll native, ctrl = zoom X, alt = zoom Y ---------- */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey || e.altKey)) return; // sisanya scroll native
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const stt = useMash.getState();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const t = Math.max(-24, Math.min(24, dy));
      if (e.altKey) {
        // zoom vertikal
        const a = Math.exp(-t * 0.006);
        const next = clamp(stt.prRowH * a, PR_ZOOM.rowMin, PR_ZOOM.rowMax);
        if (Math.abs(next - stt.prRowH) < 0.01) return;
        const cy = e.clientY - rect.top;
        const anchor = el.scrollTop + cy;
        useMash.setState({ prRowH: next });
        requestAnimationFrame(() => {
          el.scrollTop = Math.max(0, anchor * (next / stt.prRowH) - cy);
          syncScroll();
        });
      } else {
        // zoom horizontal
        const a = Math.exp(-t * 0.012);
        const next = clamp(stt.prPxBeat * a, PR_ZOOM.pxbMin, PR_ZOOM.pxbMax);
        if (Math.abs(next - stt.prPxBeat) < 0.01) return;
        const cx = e.clientX - rect.left;
        const anchor = el.scrollLeft + cx;
        useMash.setState({ prPxBeat: next });
        requestAnimationFrame(() => {
          el.scrollLeft = Math.max(0, anchor * (next / stt.prPxBeat) - cx);
          syncScroll();
        });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [syncScroll, s.prOpen, clip?.id]);

  /* Esc = tutup */
  useEffect(() => {
    if (!s.prOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        useMash.setState({ prOpen: false, selectedClipId: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [s.prOpen]);

  /* Paritas demo asli: transport bar + keyboard bawah tetap terlihat di bawah piano roll.
     Keyboard dipaksa terbuka, dan tinggi dock diukur -> CSS var --pr-bottom. */
  useEffect(() => {
    if (!s.prOpen) return;
    const st = useMash.getState();
    if (!st.kbdOpen) useMash.setState({ kbdOpen: true });
    const root = document.documentElement;
    const update = () => {
      const tb = document.querySelector(".transportbar") as HTMLElement | null;
      const kb = document.getElementById("kbd") as HTMLElement | null;
      const h = (tb?.offsetHeight ?? 0) + (kb?.offsetHeight ?? 0);
      root.style.setProperty("--pr-bottom", `${h}px`);
    };
    update();
    const t1 = window.setTimeout(update, 80);
    const t2 = window.setTimeout(update, 300);
    const t3 = window.setTimeout(update, 520); // setelah transisi height kbd (.38s)
    window.addEventListener("resize", update);
    const ro = new ResizeObserver(update);
    const tb = document.querySelector(".transportbar");
    const kb = document.getElementById("kbd");
    if (tb) ro.observe(tb);
    if (kb) ro.observe(kb);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener("resize", update);
      ro.disconnect();
    };
  }, [s.prOpen, s.kbdOpen, s.dockOpen]);

  /* lepas semua nada tuts kiri saat roll ditutup / clip berganti / unmount */
  useEffect(() => {
    return () => {
      for (const h of keyHeld.current.values()) h.voice.release();
      keyHeld.current.clear();
    };
  }, [clip?.id]);

  if (!s.prOpen || !clip) return null;

  const snap = (beat: number) => (s.snapOn ? Math.max(0, Math.round(beat)) : Math.max(0, beat));

  const updateNotes = (notes: MidiNote[]) => {
    // baca state terkini (anti stale-closure saat dua aksi berurutan sangat cepat)
    useMash.setState((cur) => ({
      clips: cur.clips.map((c) =>
        c.id === clip.id && c.kind === "midi" ? { ...c, notes } : c
      ),
    }));
  };

  const currentNotes = (): MidiNote[] => {
    const cur = useMash.getState().clips.find((c) => c.id === clip.id);
    return cur && cur.kind === "midi" ? cur.notes : [];
  };

  const addNoteAt = (gx: number, gy: number) => {
    if (!isMidi) return;
    const row = clamp(Math.floor(gy / rowH), 0, ROWS_N - 1);
    const pitch = TOP_PITCH - row;
    const start = snap(gx / pxb);
    const note: MidiNote = {
      id: "n" + Date.now() + Math.floor(Math.random() * 999),
      pitch,
      start,
      dur: 1,
      vel: 0.8,
    };
    updateNotes([...currentNotes(), note]);
    setSelNote(note.id);
    engine.playSynthNote(clip.trackId, pitch, engine.ensure().currentTime, 0.3, 0.8);
    return note;
  };

  const noteAt = (gx: number, gy: number) => {
    if (!isMidi) return null;
    const beat = gx / pxb;
    const row = Math.floor(gy / rowH);
    const pitch = TOP_PITCH - row;
    return (
      currentNotes().find(
        (n) =>
          Math.round(n.pitch) === pitch && beat >= n.start && beat <= n.start + Math.max(n.dur, 0.15)
      ) ?? null
    );
  };

  const playNote = (pitch: number, vel = 0.8) => {
    const track = s.tracks.find((t) => t.id === clip.trackId);
    const ctx = engine.ensure();
    if (track?.kind === "deriz") {
      engine.playSampleNote(clip.trackId, pitch, ctx.currentTime, 0.4, vel);
    } else {
      engine.playSynthNote(clip.trackId, pitch, ctx.currentTime, 0.3, vel);
    }
  };

  /* ---------- Correct pitch per blok (nyata, TD-PSOLA) ---------- */
  const playSeg = (bufId: string, startSec: number, durSec: number) => {
    const ctx = engine.ensure();
    const buf = engine.buffers.get(bufId);
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const nodes = engine.tracks.get(clip.trackId);
    src.connect(nodes ? nodes.input : engine.master);
    src.start(ctx.currentTime, Math.max(0, startSec), Math.max(0.05, durSec));
  };

  const applyCorr = async (next: Record<string, number>, auto: boolean) => {
    const c = clip as AudioClipData;
    if (!c.bufferId) return;
    setBusyCorr(true);
    useMash.setState({ toast: "Memproses correct pitch…" });
    try {
      const { applyCorrections } = await import("@/lib/mashvox/harmonizer");
      // koreksi kosong & non-auto = kembali ke audio asli (tanpa render sia-sia)
      if (Object.keys(next).length === 0 && !auto) {
        useMash.getState().updateClip(c.id, {
          flatten: false,
          procBufferId: undefined,
          corrections: {},
          corrAuto: false,
        } as never);
        useMash.getState().saveSnapshot();
        useMash.setState({ toast: "Pitch dikembalikan ke asli" });
        return;
      }
      const id = applyCorrections(c.bufferId, s.settings.scale, next, auto, c.corrStrength ?? 1);
      if (!id) {
        useMash.setState({ toast: "Pitch tidak terdeteksi — vokal perlu jelas" });
        return;
      }
      useMash.getState().updateClip(c.id, {
        flatten: true,
        procBufferId: id,
        corrections: next,
        corrAuto: auto,
      } as never);
      useMash.getState().saveSnapshot();
      useMash.setState({
        toast: auto && Object.keys(next).length === 0
          ? "Semua nada dikoreksi ke scale (Correct pitch)"
          : `Correct pitch: ${Object.keys(next).length} blok dikoreksi`,
      });
    } finally {
      setBusyCorr(false);
    }
  };

  /* index blok buffer ASLI yang meng-cover waktu beat tertentu */
  const rawBlockAtBeat = (beat: number): BlockBeat | null => {
    if (!audioBlocks) return null;
    for (const b of audioBlocks.raw) {
      if (beat >= b.start && beat < b.start + Math.max(b.dur, 0.05)) return b;
    }
    return null;
  };

  const corrTargetOf = (b: BlockBeat): number => {
    const c = clip as AudioClipData;
    const raw = rawBlockAtBeat(b.start);
    if (raw && c.corrections && String(raw.i) in c.corrections) return c.corrections[String(raw.i)];
    return b.midi;
  };

  /* terapkan target baru untuk blok tampilan ke-i (mapping ke index blok asli) */
  const setBlockTarget = (mainIdx: number, target: number, auto?: boolean) => {
    const c = clip as AudioClipData;
    const main = mainBlocks[mainIdx];
    if (!main) return;
    const raw = rawBlockAtBeat(main.start);
    if (!raw) {
      useMash.setState({ toast: "Blok ini tidak punya nada terdeteksi di audio asli" });
      return;
    }
    const next = { ...(c.corrections ?? {}), [String(raw.i)]: clamp(target, BOT_PITCH, TOP_PITCH) };
    void applyCorr(next, auto ?? c.corrAuto ?? false);
  };

  const nudgeBlock = (mainIdx: number, dSemi: number) => {
    const b = mainBlocks[mainIdx];
    if (!b) return;
    const target = clamp(corrTargetOf(b) + dSemi, BOT_PITCH, TOP_PITCH);
    setBlockTarget(mainIdx, target);
  };

  const playSelBlock = () => {
    if (selBlock == null) return;
    const c = clip as AudioClipData;
    const b = mainBlocks[selBlock];
    if (!b) return;
    const bufId = (c.flatten && c.procBufferId) || c.bufferId;
    if (bufId) {
      playSeg(
        bufId,
        (b.start * 60) / s.settings.bpm,
        Math.max(0.08, (b.dur * 60) / s.settings.bpm)
      );
    }
  };

  const resetBlock = (mainIdx: number) => {
    const c = clip as AudioClipData;
    const main = mainBlocks[mainIdx];
    if (!main) return;
    const raw = rawBlockAtBeat(main.start);
    if (!raw || !c.corrections) return;
    const next = { ...c.corrections };
    delete next[String(raw.i)];
    void applyCorr(next, c.corrAuto ?? false);
    setSelBlock(null);
  };

  const blockAt = (gx: number, gy: number): BlockBeat | null => {
    const beat = gx / pxb;
    const row = Math.floor(gy / rowH);
    const pitch = TOP_PITCH - row;
    // cari blok yang mengandung titik ini (toleransi setinggi 1 baris)
    for (const b of mainBlocks) {
      const midi = corrPreview?.i === b.i ? corrPreview.midi : corrTargetOf(b);
      if (beat >= b.start && beat <= b.start + Math.max(b.dur, 0.08)) {
        if (Math.abs(pitch - midi) <= 0.6) return b;
      }
    }
    return null;
  };

  /* ---------- editor chord (menyusun chord per bar) ---------- */
  const chordsOf = (): (string | null)[] => {
    if (!isMidi) return [];
    const c = clip as MidiClipData;
    const arr = c.chords ?? [];
    return Array.from({ length: bars }, (_, i) => arr[i] ?? null);
  };

  const setChordAt = (bar: number, chord: string | null) => {
    if (!isMidi) return;
    const next = chordsOf();
    next[bar] = chord;
    useMash.getState().updateClip(clip.id, { chords: next } as never);
    useMash.getState().saveSnapshot();
  };

  const applyChordsToNotes = () => {
    if (!isMidi) return;
    const chords = chordsOf();
    const notes: MidiNote[] = [];
    let n = 0;
    chords.forEach((ch, b) => {
      if (!ch) return;
      const p = parseChord(ch);
      if (!p) return;
      let rootMidi = 60 + p.root; // C4..B4
      if (rootMidi > 67) rootMidi -= 12;
      const pitches = [rootMidi - 12, rootMidi, rootMidi + p.q.steps[1], rootMidi + p.q.steps[2]];
      for (const pitch of pitches) {
        notes.push({
          id: `n${Date.now()}_${n++}`,
          pitch,
          start: b * 4,
          dur: 4,
          vel: 0.8,
        });
      }
    });
    updateNotes(notes);
    useMash.getState().saveSnapshot();
    setPrMode("notes");
    const played = notes.slice(0, 3);
    const ctx = engine.ensure();
    played.forEach((nt, i) =>
      engine.playSynthNote(clip.trackId, nt.pitch, ctx.currentTime + i * 0.015, 0.5, 0.8)
    );
    useMash.setState({
      toast: notes.length
        ? `Nada disusun dari ${chords.filter(Boolean).length} chord — chord blok per bar`
        : "Belum ada chord — ketuk bar lalu pilih chord",
    });
  };

  /* ---------- Tuts kiri bisa dimainkan (bukan pajangan) ----------
     note-on: nada bersuara TERUS sambil ditahan; geser = glissando; lepas = stop. */
  const prNoteOn = (pitch: number): HeldVoice | null => {
    const track = s.tracks.find((t) => t.id === clip.trackId);
    if (!track) return null;
    if (track.kind === "deriz") return engine.playSampleNoteHold(clip.trackId, pitch, 0.9);
    if (clip.kind === "audio") {
      // clip vokal: mainkan buffer (hasil datarin bila ada) pada pitch yang ditekan
      const c = clip as { flatten?: boolean; procBufferId?: string; bufferId?: string };
      const bufId = (c.flatten && c.procBufferId) || c.bufferId;
      if (bufId) return engine.playBufferNoteHold(clip.trackId, bufId, pitch - 60, 1, 0.5);
    }
    return engine.playSynthNoteHold(clip.trackId, pitch, 0.85);
  };

  const pressKey = (pointerId: number, pitch: number) => {
    const cur = keyHeld.current.get(pointerId);
    if (cur && cur.pitch === pitch) return; // tuts sama: biarkan sustain
    if (cur) {
      cur.voice.release();
      keyHeld.current.delete(pointerId);
      setDownPitches((p) => {
        const still = [...keyHeld.current.values()].some((h) => h.pitch === cur.pitch);
        return still ? p : p.filter((x) => x !== cur.pitch);
      });
    }
    const voice = prNoteOn(pitch);
    if (voice) {
      keyHeld.current.set(pointerId, { pitch, voice });
      setDownPitches((p) => (p.includes(pitch) ? p : [...p, pitch]));
    }
  };

  const releaseKey = (pointerId: number) => {
    const cur = keyHeld.current.get(pointerId);
    if (!cur) return;
    keyHeld.current.delete(pointerId);
    cur.voice.release();
    setDownPitches((p) => {
      const still = [...keyHeld.current.values()].some((h) => h.pitch === cur.pitch);
      return still ? p : p.filter((x) => x !== cur.pitch);
    });
  };

  const pitchFromY = (clientX: number, clientY: number): number | null => {
    const el = keysRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    // keluar kolom tuts (geser ke grid / ke luar) = tidak ada tuts di bawah pointer
    if (clientX < r.left - 4 || clientX > r.right + 4) return null;
    const contentY = clientY - r.top + (scrollRef.current?.scrollTop ?? st);
    const row = Math.floor(contentY / rowH);
    if (row < 0 || row >= ROWS_N) return null;
    return TOP_PITCH - row;
  };

  /* ---------- pointer gestures di grid ---------- */
  const gridPos = (e: { clientX: number; clientY: number }) => {
    const el = clipRef.current;
    const sc = scrollRef.current;
    if (!el) return { gx: 0, gy: 0 };
    const r = el.getBoundingClientRect();
    return {
      gx: e.clientX - r.left + (sc?.scrollLeft ?? sl),
      gy: e.clientY - r.top + (sc?.scrollTop ?? st),
    };
  };

  const endGesture = () => {
    const g = gestRef.current;
    gestRef.current = null;
    if (g?.timer) window.clearTimeout(g.timer);
    window.removeEventListener("pointermove", onWinMove);
    window.removeEventListener("pointerup", onWinUp);
    window.removeEventListener("pointercancel", onWinUp);
  };

  const onWinMove = (ev: PointerEvent) => {
    const g = gestRef.current;
    const pinch = pinchRef.current;
    // update posisi pointer yang sedang bergerak
    const movedPtr = ptrsRef.current.get(ev.pointerId);
    if (movedPtr) {
      movedPtr.x = ev.clientX;
      movedPtr.y = ev.clientY;
    }
    if (pinch) {
      const p1 = ptrsRef.current.get(pinch.ids[0]);
      const p2 = ptrsRef.current.get(pinch.ids[1]);
      if (!p1 || !p2) return;
      const dx = Math.abs(p1.x - p2.x);
      const dy = Math.abs(p1.y - p2.y);
      const stt = useMash.getState();
      const nextPxb = pinch.dx0 > 40 ? clamp((pinch.pxb0 * dx) / pinch.dx0, PR_ZOOM.pxbMin, PR_ZOOM.pxbMax) : stt.prPxBeat;
      const nextRow = pinch.dy0 > 40 ? clamp((pinch.row0 * dy) / pinch.dy0, PR_ZOOM.rowMin, PR_ZOOM.rowMax) : stt.prRowH;
      const rect = scrollRef.current?.getBoundingClientRect();
      if (!rect) return;
      const midSl = (p1.x + p2.x) / 2 - rect.left;
      const midSt = (p1.y + p2.y) / 2 - rect.top;
      const anchorSl = pinch.sl0 + midSl;
      const anchorSt = pinch.st0 + midSt;
      useMash.setState({ prPxBeat: nextPxb, prRowH: nextRow });
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (!el) return;
        el.scrollLeft = Math.max(0, anchorSl * (nextPxb / pinch.pxb0) - midSl);
        el.scrollTop = Math.max(0, anchorSt * (nextRow / pinch.row0) - midSt);
        syncScroll();
      });
      return;
    }
    if (!g || ev.pointerId !== g.id) return;
    const dx = ev.clientX - g.cx;
    const dy = ev.clientY - g.cy;
    if (!g.moved && Math.hypot(dx, dy) > (g.kind === "tapdraw" ? 8 : 5)) {
      g.moved = true;
      if (g.kind === "tapdraw") {
        // sentuh bergeser = pan (batalkan timer long-press)
        if (g.timer) window.clearTimeout(g.timer);
        g.timer = undefined;
        g.kind = "pan";
      }
    }
    if (g.kind === "corr") {
      // Correct pitch: tarik blok vertikal = pilih nada target (snap ke scale bila snap on)
      if (!g.moved) return;
      const { gy: ggy } = gridPos(ev);
      const dRow = -Math.round((ggy - g.y0) / rowH);
      const rawTarget = clamp((g.corrMidi ?? 0) + dRow, BOT_PITCH, TOP_PITCH);
      const target = s.snapOn ? nearestScaleMidi(rawTarget, s.settings.scale) : Math.round(rawTarget);
      const pv = { i: Number(g.noteId), midi: target };
      corrPreviewRef.current = pv;
      setCorrPreview(pv);
      return;
    }
    if (g.kind === "pan") {
      panTo(g.sl0 - dx, g.st0 - dy);
      return;
    }
    const { gx, gy } = gridPos(ev);
    if ((g.kind === "draw" || g.kind === "resize") && g.noteId) {
      const notes = currentNotes();
      const n = notes.find((x) => x.id === g.noteId);
      if (!n) return;
      // snap ke grid 1/4 beat saat snap nyala; panjang min 1/4 beat (paritas demo)
      const raw = gx / pxb - n.start;
      const dur = s.snapOn ? Math.max(0.25, Math.round(raw * 4) / 4) : Math.max(0.25, raw);
      if (dur !== n.dur) {
        updateNotes(notes.map((x) => (x.id === n.id ? { ...x, dur } : x)));
      }
      return;
    }
    if (g.kind === "move" && g.orig && g.noteId) {
      const notes = currentNotes();
      const anchor = notes.find((x) => x.id === g.noteId);
      if (!anchor) return;
      const o = g.orig.find((x) => x.id === anchor.id)!;
      if (slideMode) {
        // Slide: pindah bebas TANPA snap — termasuk pitch fraksional antar baris (paritas demo)
        const dStart = (gx - g.x0) / pxb;
        const dRow = -(gy - g.y0) / rowH;
        updateNotes(
          g.orig.map((x) => ({
            ...x,
            start: Math.max(0, x.start + dStart),
            pitch: clamp(x.pitch + dRow, BOT_PITCH, TOP_PITCH),
          }))
        );
        return;
      }
      const dStart = snap(o.start + (gx - g.x0) / pxb) - o.start;
      const dRow = -Math.round((gy - g.y0) / rowH);
      const newPitch = clamp(o.pitch + dRow, BOT_PITCH, TOP_PITCH);
      updateNotes(
        g.orig.map((x) => ({
          ...x,
          start: Math.max(0, x.start + dStart),
          pitch: clamp(x.pitch + (newPitch - o.pitch), BOT_PITCH, TOP_PITCH),
        }))
      );
    }
  };

  const onWinUp = (ev: PointerEvent) => {
    const g = gestRef.current;
    ptrsRef.current.delete(ev.pointerId);
    document.querySelector(".pr__handle.is-resizing")?.classList.remove("is-resizing");
    if (g && ev.pointerId === g.id) {
      // tap tanpa geser: buat nada (kosong) / pilih nada
      if (!g.moved && (g.kind === "tapdraw" || g.kind === "pan")) {
        const { gx, gy } = gridPos(ev);
        const hit = noteAt(gx, gy);
        if (g.kind === "tapdraw" && !hit) {
          addNoteAt(gx, gy);
        } else if (hit) {
          setSelNote(hit.id);
          playNote(hit.pitch, hit.vel);
        } else {
          setSelNote(null);
        }
      }
      if (g.kind === "corr") {
        // lepas setelah tarik = terapkan koreksi pitch (render PSOLA nyata)
        if (g.moved && corrPreviewRef.current) {
          setBlockTarget(corrPreviewRef.current.i, corrPreviewRef.current.midi);
        } else if (!g.moved) {
          const { gx, gy } = gridPos(ev);
          const hb = blockAt(gx, gy);
          if (hb) {
            setSelBlock(hb.i);
            const c = clip as AudioClipData;
            const bufId = (c.flatten && c.procBufferId) || c.bufferId;
            if (bufId) {
              playSeg(
                bufId,
                (hb.start * 60) / s.settings.bpm,
                Math.max(0.08, (hb.dur * 60) / s.settings.bpm)
              );
            }
          } else {
            setSelBlock(null);
          }
        }
        corrPreviewRef.current = null;
        setCorrPreview(null);
      }
      if (g.moved && (g.kind === "draw" || g.kind === "move" || g.kind === "resize")) {
        useMash.getState().saveSnapshot();
      }
      endGesture();
    }
    if (pinchRef.current && ptrsRef.current.size < 2) pinchRef.current = null;
  };

  const onGridPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    // bersihkan pointer basi dari gesture yang sebelumnya tidak lepas normal
    if (!gestRef.current && !pinchRef.current) ptrsRef.current.clear();
    ptrsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* pointer sintetis / sudah lepas */
    }

    // pinch 2 pointer
    if (ptrsRef.current.size === 2 && !pinchRef.current) {
      endGesture();
      const [a, b] = [...ptrsRef.current.values()];
      const el = scrollRef.current;
      pinchRef.current = {
        ids: [...ptrsRef.current.keys()].slice(0, 2) as [number, number],
        dx0: Math.max(20, Math.abs(a.x - b.x)),
        dy0: Math.max(20, Math.abs(a.y - b.y)),
        pxb0: useMash.getState().prPxBeat,
        row0: useMash.getState().prRowH,
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        sl0: el?.scrollLeft ?? 0,
        st0: el?.scrollTop ?? 0,
      };
      window.addEventListener("pointermove", onWinMove);
      window.addEventListener("pointerup", onWinUp);
      window.addEventListener("pointercancel", onWinUp);
      return;
    }
    if (ptrsRef.current.size > 1 || pinchRef.current) return;

    const { gx, gy } = gridPos(e);
    const base: Gesture = {
      kind: "pan",
      id: e.pointerId,
      x0: gx,
      y0: gy,
      cx: e.clientX,
      cy: e.clientY,
      sl0: scrollRef.current?.scrollLeft ?? 0,
      st0: scrollRef.current?.scrollTop ?? 0,
      moved: false,
    };

    // mode chord (MIDI): grid hanya pan — chord disusun lewat slot chord
    if (isMidi && prMode === "chord") {
      gestRef.current = base;
      setSelNote(null);
      window.addEventListener("pointermove", onWinMove);
      window.addEventListener("pointerup", onWinUp);
      window.addEventListener("pointercancel", onWinUp);
      return;
    }

    // Correct pitch (audio): klik/tarik blok pitch vokal = koreksi nada
    if (!isMidi && corrMode) {
      const hb = blockAt(gx, gy);
      if (hb) {
        setSelBlock(hb.i);
        gestRef.current = {
          ...base,
          kind: "corr",
          noteId: String(hb.i),
          corrMidi: corrTargetOf(hb),
        };
        window.addEventListener("pointermove", onWinMove);
        window.addEventListener("pointerup", onWinUp);
        window.addEventListener("pointercancel", onWinUp);
        return;
      }
      setSelBlock(null);
    }

    // klik tengah mouse = pan
    if (e.pointerType === "mouse" && e.button === 1) {
      gestRef.current = base;
      window.addEventListener("pointermove", onWinMove);
      window.addEventListener("pointerup", onWinUp);
      window.addEventListener("pointercancel", onWinUp);
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const hit = noteAt(gx, gy);
    if (e.pointerType === "touch") {
      // sentuh: tapdraw -> (geser>8px) pan, (320ms diam) pilih nada
      const g: Gesture = { ...base, kind: "tapdraw" };
      g.timer = window.setTimeout(() => {
        const gg = gestRef.current;
        if (gg && gg.id === g.id && !gg.moved) {
          const h = noteAt(gg.x0, gg.y0);
          setSelNote(h ? h.id : null);
          if (h) playNote(h.pitch, h.vel);
          gg.moved = true; // cegah add-nada saat lepas
          if (navigator.vibrate) navigator.vibrate(12);
        }
      }, 320);
      gestRef.current = g;
    } else if (hit) {
      // mouse pada nada: tepi kanan = resize, selain itu = pindah
      setSelNote(hit.id);
      playNote(hit.pitch, hit.vel);
      const rightEdge = (hit.start + hit.dur) * pxb; // px konten
      const localX = gx; // gx sudah px konten
      const resizing = localX > rightEdge - 8 && hit.dur * pxb > 14;
      const origNotes = resizing
        ? currentNotes().filter((n) => n.id === hit.id).map((n) => ({ ...n }))
        : currentNotes().map((n) => ({ ...n }));
      gestRef.current = {
        ...base,
        kind: resizing ? "resize" : "move",
        noteId: hit.id,
        orig: origNotes,
      };
    } else if (isMidi) {
      // mouse pada ruang kosong: buat nada lalu tarik panjangnya
      const n = addNoteAt(gx, gy);
      setSelNote(n?.id ?? null);
      gestRef.current = { ...base, kind: "draw", noteId: n?.id };
    } else {
      gestRef.current = base;
    }
    window.addEventListener("pointermove", onWinMove);
    window.addEventListener("pointerup", onWinUp);
    window.addEventListener("pointercancel", onWinUp);
  };

  /* aksi toolbar nada */
  const selNoteObj = currentNotes().find((n) => n.id === selNote) ?? null;
  const delNote = () => {
    if (!selNote || !isMidi) return;
    updateNotes(currentNotes().filter((n) => n.id !== selNote));
    useMash.getState().saveSnapshot();
    setSelNote(null);
  };
  const copyNote = () => {
    if (!selNoteObj) return;
    noteClip = { pitch: selNoteObj.pitch, start: selNoteObj.start, dur: selNoteObj.dur, vel: selNoteObj.vel };
    useMash.setState({ toast: "Nada disalin" });
  };
  const pasteNote = () => {
    if (!noteClip || !isMidi) return;
    const n: MidiNote = {
      ...noteClip,
      id: "n" + Date.now() + Math.floor(Math.random() * 999),
      start: Math.min(bars * 4 - 1, noteClip.start + noteClip.dur),
    };
    updateNotes([...currentNotes(), n]);
    setSelNote(n.id);
    useMash.getState().saveSnapshot();
    playNote(n.pitch, n.vel);
  };

  /* tarik titik putih di tepi kanan note = panjang/pendek (paritas demo, mouse + sentuh) */
  const startResizeHandle = (e: React.PointerEvent, noteId: string) => {
    e.stopPropagation();
    e.preventDefault();
    if (!isMidi) return;
    setSelNote(noteId);
    gestRef.current = {
      kind: "resize",
      id: e.pointerId,
      x0: 0,
      y0: 0,
      cx: e.clientX,
      cy: e.clientY,
      sl0: scrollRef.current?.scrollLeft ?? 0,
      st0: scrollRef.current?.scrollTop ?? 0,
      moved: false,
      noteId,
      orig: currentNotes().filter((n) => n.id === noteId).map((n) => ({ ...n })),
    };
    (e.currentTarget as HTMLElement).classList.add("is-resizing");
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* noop */
    }
    window.addEventListener("pointermove", onWinMove);
    window.addEventListener("pointerup", onWinUp);
    window.addEventListener("pointercancel", onWinUp);
  };

  const vlineStep = pxb; // garis beat
  const scPcs = scalePcs(s.settings.scale); // pitch class anggota scale (highlight Correct pitch)
  const selBlockData = selBlock != null ? mainBlocks[selBlock] ?? null : null;
  const toolbarLeft = selNoteObj ? clamp(selNoteObj.start * pxb - sl + KEYS_W, KEYS_W + 4, KEYS_W + client.w - 190) : 0;
  /* paritas demo: toolbar tampil DI ATAS note (tidak menutupi note & titik resize) */
  const noteTopPx = selNoteObj ? (TOP_PITCH - selNoteObj.pitch) * rowH - st + TOP : 0;
  const toolbarTop = selNoteObj
    ? noteTopPx - 46 >= TOP + 4
      ? clamp(noteTopPx - 46, TOP + 4, TOP + client.h - 44)
      : clamp(noteTopPx + rowH + 8, TOP + 4, TOP + client.h - 44)
    : 0;

  return (
    <div id="pianoRoll" className="pr is-open" role="dialog" aria-label="Piano roll">
      <div className="pr__bar">
        <button
          className="pr__btn pr__more"
          aria-label="Lainnya"
          title="Lainnya"
          aria-expanded={prMenuOpen}
          onClick={() => {
            setPrMenuOpen(!prMenuOpen);
            setPrViewOpen(false);
            setPrColorOpen(false);
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <circle cx="5.5" cy="12" r="1.7" />
            <circle cx="12" cy="12" r="1.7" />
            <circle cx="18.5" cy="12" r="1.7" />
          </svg>
        </button>
        <button
          className="pr__snap"
          onClick={() => useMash.setState({ snapOn: !s.snapOn })}
          aria-pressed={s.snapOn}
          aria-label="Snap ke grid"
        >
          <i className="pr__led" /> Snap
        </button>
        <span className="pr__lbl">
          {clip.name} — {isMidi ? (prMode === "chord" ? "Chord" : "Piano roll") : "Pitch vokal"}
        </span>
        {!isMidi && (
          <div className="pr__grp pr__grp--corr" role="group" aria-label="Correct pitch">
            <button
              className="pr__snap"
              aria-pressed={corrMode}
              title="Correct pitch: ketuk/tarik blok nada untuk mengubah pitch"
              onClick={() => {
                setCorrMode(!corrMode);
                setSelBlock(null);
              }}
            >
              <i className="pr__led" /> Correct
            </button>
            <button
              className="pr__btn pr__txt"
              disabled={busyCorr}
              title="Correct pitch otomatis: semua nada di-snap ke scale"
              onClick={() => void applyCorr({}, true)}
            >
              {busyCorr ? "…" : "Auto"}
            </button>
            <button
              className="pr__btn pr__txt"
              title="Kembalikan ke audio asli"
              onClick={() => {
                setSelBlock(null);
                void applyCorr({}, false);
              }}
            >
              Reset
            </button>
            <div className="pr__knob" title="Kekuatan koreksi">
              <Knob
                size={22}
                value={(clip as AudioClipData).corrStrength ?? 1}
                onChange={(v) =>
                  useMash
                    .getState()
                    .updateClip((clip as AudioClipData).id, { corrStrength: v } as never)
                }
                ariaText="Kekuatan koreksi"
              />
              <span>Daya</span>
            </div>
          </div>
        )}
        {isMidi && (
          <div className="pr__grp pr__grp--mode" role="group" aria-label="Mode edit pattern">
            <button
              className="pr__snap"
              aria-pressed={prMode === "notes"}
              title="Edit nada di piano roll"
              onClick={() => setPrMode("notes")}
            >
              <i className="pr__led" /> Nada
            </button>
            <button
              className="pr__snap"
              aria-pressed={prMode === "chord"}
              title="Menyusun chord per bar"
              onClick={() => setPrMode("chord")}
            >
              <i className="pr__led" /> Chord
            </button>
            {prMode === "chord" && (
              <>
                <button
                  className="pr__btn pr__txt"
                  title="Susun chord jadi nada blok per bar"
                  onClick={applyChordsToNotes}
                >
                  Susun ke nada
                </button>
                <button
                  className="pr__btn pr__txt"
                  title="Hapus semua chord"
                  onClick={() => {
                    const next = chordsOf().map(() => null);
                    useMash.getState().updateClip(clip.id, { chords: next } as never);
                    useMash.getState().saveSnapshot();
                    useMash.setState({ toast: "Semua chord dihapus" });
                  }}
                >
                  Hapus chord
                </button>
              </>
            )}
          </div>
        )}
        <div className="pr__grp pr__grp--close">
          <button
            className="pr__btn"
            aria-label="Urungkan (Ctrl+Z)"
            title="Urungkan (Ctrl+Z)"
            onClick={() => useMash.getState().undo()}
          >
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M8 5 L3.5 9.5 L8 14" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 9.5 h9 a6 6 0 0 1 0 12 h-3" strokeLinecap="round" />
            </svg>
          </button>
          <button
            className="pr__btn"
            aria-label="Ulangi (Ctrl+Shift+Z)"
            title="Ulangi (Ctrl+Shift+Z)"
            onClick={() => useMash.getState().redo()}
          >
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M16 5 L20.5 9.5 L16 14" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M20 9.5 h-9 a6 6 0 0 0 0 12 h3" strokeLinecap="round" />
            </svg>
          </button>
          <button
            className="pr__btn pr__back"
            aria-label="Tutup piano roll"
            title="Tutup (Esc)"
            onClick={() => {
              useMash.setState({ prOpen: false });
              useMash.getState().saveSnapshot();
            }}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M6 6 L18 18 M18 6 L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* menu ... : View (Color, Style) + Note Key — paritas demo asli */}
      {prMenuOpen && (
        <div className="track-menu pr-menu" role="menu">
          <button
            className="track-menu__item"
            role="menuitem"
            aria-expanded={prViewOpen}
            onClick={() => {
              setPrViewOpen(!prViewOpen);
              setPrColorOpen(false);
            }}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M2.5 12 C6 6.5 10 4.8 12 4.8 C14 4.8 18 6.5 21.5 12 C18 17.5 14 19.2 12 19.2 C10 19.2 6 17.5 2.5 12 Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            View
            <svg className="track-menu__chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d={prViewOpen ? "M5.5 15 L12 8.5 L18.5 15" : "M9 5.5 L15.5 12 L9 18.5"} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            className="track-menu__item pr__mtoggle"
            role="menuitemcheckbox"
            aria-checked={noteKey}
            onClick={() => setNoteKey(!noteKey)}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M9 5 V19 M15 5 V19" />
            </svg>
            Note Key
            <span className={`pr__switch${noteKey ? " is-on" : ""}`} aria-hidden="true">
              <i />
            </span>
          </button>
          {prViewOpen && (
            <div className="track-menu pr-menu pr-menu--sub" role="menu">
              <button
                className="track-menu__item"
                role="menuitem"
                aria-expanded={prColorOpen}
                onClick={() => setPrColorOpen(!prColorOpen)}
              >
                <i className="pr__swatch" style={{ background: prColor }} aria-hidden="true" />
                Color
                <svg className="track-menu__chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                  <path d={prColorOpen ? "M5.5 15 L12 8.5 L18.5 15" : "M9 5.5 L15.5 12 L9 18.5"} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              {prColorOpen &&
                PR_COLORS.map((c) => (
                  <button
                    key={c.id}
                    className="track-menu__item"
                    role="menuitemradio"
                    aria-checked={prColor === c.val}
                    onClick={() => {
                      setPrColor(c.val);
                      setPrColorOpen(false);
                    }}
                  >
                    <i className="pr__swatch" style={{ background: c.val }} aria-hidden="true" />
                    {c.label}
                  </button>
                ))}
              <button
                className="track-menu__item"
                role="menuitemradio"
                aria-checked={prStyle === "round"}
                onClick={() => setPrStyle("round")}
              >
                <i className="pr__swatch pr__swatch--style is-round" aria-hidden="true" />
                Mbulat
              </button>
              <button
                className="track-menu__item"
                role="menuitemradio"
                aria-checked={prStyle === "flat"}
                onClick={() => setPrStyle("flat")}
              >
                <i className="pr__swatch pr__swatch--style is-flat" aria-hidden="true" />
                Kotak
              </button>
            </div>
          )}
        </div>
      )}
      <div className="pr__main">
        <div className="pr__corner" aria-hidden="true" />
        <div className="pr__ruler" aria-hidden="true">
          <div
            className="pr__ruler-inner"
            style={{ transform: `translateX(${-sl}px)`, width, height: TOP }}
          >
            <svg width={width} height={TOP}>
              {Array.from({ length: bars }, (_, b) => (
                <g key={b}>
                  <line x1={b * 4 * pxb} y1={0} x2={b * 4 * pxb} y2={TOP} stroke="rgba(255,255,255,.2)" />
                  <text x={b * 4 * pxb + 6} y={14} fill="var(--muted)" fontSize="11" fontWeight="600">
                    {b + 1}
                  </text>
                  {[1, 2, 3].map((q) => (
                    <line
                      key={q}
                      x1={b * 4 * pxb + q * pxb}
                      y1={TOP - 8}
                      x2={b * 4 * pxb + q * pxb}
                      y2={TOP}
                      stroke="rgba(255,255,255,.12)"
                    />
                  ))}
                </g>
              ))}
            </svg>
          </div>
        </div>
        {/* Tuts kiri BISA dimainkan: tekan = bunyi sustain, geser atas-bawah = glissando */}
        <div
          className="pr__keys"
          ref={keysRef}
          role="group"
          aria-label="Keyboard piano — tekan atau geser untuk membunyikan nada"
          style={{ width: KEYS_W, height: client.h }}
          onPointerDown={(e) => {
            e.preventDefault();
            try {
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            } catch {
              /* pointer sintetis */
            }
            const pitch = pitchFromY(e.clientX, e.clientY);
            if (pitch != null) pressKey(e.pointerId, pitch);
          }}
          onPointerMove={(e) => {
            if (!keyHeld.current.has(e.pointerId)) return;
            const pitch = pitchFromY(e.clientX, e.clientY);
            if (pitch != null) pressKey(e.pointerId, pitch); // glissando vertikal
            else releaseKey(e.pointerId); // keluar kolom tuts = nada berhenti
          }}
          onPointerUp={(e) => releaseKey(e.pointerId)}
          onPointerCancel={(e) => releaseKey(e.pointerId)}
        >
          <div className="pr__keys-inner" style={{ transform: `translateY(${-st}px)`, height: gridH }}>
            {rows.map((p) => (
              <div
                key={p}
                data-pitch={p}
                className={`pr__key${isBlackPc(p) ? " is-black" : ""}${downPitches.includes(p) ? " is-down" : ""}`}
                style={{ height: rowH }}
              >
                {p % 12 === 0 && <span>{pitchName(p)}</span>}
              </div>
            ))}
          </div>
        </div>
        <div
          className="pr__scroll"
          ref={scrollRef}
          onScroll={syncScroll}
        >
          <div className="pr__space" style={{ width: width + 200, height: gridH }} aria-hidden="true" />
          <div
            className="pr__clip"
            ref={clipRef}
            style={{ width: client.w || undefined, height: client.h || undefined }}
          >
            <div
              className="pr__gridbg"
              style={{ width, height: gridH, transform: `translate(${-sl}px, ${-st}px)` }}
              aria-hidden="true"
            >
              {rows.map((p, ri) => (
                <div
                  key={p}
                  className={`pr__row${isBlackPc(p) ? " is-black" : ""}${
                    !isMidi && corrMode && scPcs.has((((p % 12) + 12) % 12 + 12) % 12) ? " is-scale" : ""
                  }`}
                  style={{ top: ri * rowH, height: rowH }}
                />
              ))}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  backgroundImage: `linear-gradient(90deg,rgba(255,255,255,.14) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px)`,
                  backgroundSize: `${pxb * 4}px 100%, ${vlineStep}px 100%`,
                  pointerEvents: "none",
                }}
              />
              {!isMidi &&
                corrMode &&
                ghostBlocks.map((b) => (
                  <div
                    key={`g${b.i}`}
                    className="pr__pitch is-ghost"
                    style={{
                      left: b.start * pxb,
                      top: (TOP_PITCH - b.midi) * rowH + 1,
                      width: Math.max(3, b.dur * pxb - 1),
                      height: Math.max(3, rowH - 2),
                    }}
                  />
                ))}
              {!isMidi &&
                mainBlocks.map((b) => {
                  const midi = corrPreview && corrPreview.i === b.i ? corrPreview.midi : corrTargetOf(b);
                  const isCorr = !!audioBlocks?.proc;
                  const wPx = Math.max(3, b.dur * pxb - 1);
                  return (
                    <div
                      key={b.i}
                      className={`pr__pitch${isCorr ? " is-corr" : ""}${
                        corrMode && selBlock === b.i ? " is-sel" : ""
                      }`}
                      style={{
                        left: b.start * pxb,
                        top: (TOP_PITCH - midi) * rowH + 1,
                        width: wPx,
                        height: Math.max(3, rowH - 2),
                      }}
                    >
                      {corrMode && wPx >= 34 && rowH >= 10 && (
                        <span className="pr__pitchnote">{pitchName(midi)}</span>
                      )}
                    </div>
                  );
                })}
            </div>
            <div
              className="pr__grid"
              style={{ width, height: gridH, transform: `translate(${-sl}px, ${-st}px)` }}
              onPointerDown={onGridPointerDown}
              onDoubleClick={(e) => {
                const { gx, gy } = gridPos(e);
                const hit = noteAt(gx, gy);
                if (!hit || !isMidi) return;
                updateNotes(currentNotes().filter((n) => n.id !== hit.id));
                useMash.getState().saveSnapshot();
                setSelNote(null);
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              {isMidi &&
                (clip as Extract<typeof clip, { kind: "midi" }>).notes.map((n) => {
                  const ri = TOP_PITCH - n.pitch;
                  if (ri < -0.5 || ri >= ROWS_N + 0.5) return null;
                  const wPx = Math.max(6, n.dur * pxb - 2);
                  return (
                    <div
                      key={n.id}
                      className={`pr__note${selNote === n.id ? " is-selected" : ""}${prStyle === "flat" ? " is-flat" : ""}`}
                      style={{
                        left: n.start * pxb,
                        top: ri * rowH,
                        width: wPx,
                        height: Math.max(4, rowH - 2),
                        opacity: 0.45 + n.vel * 0.55,
                        background: prColor,
                        cursor: slideMode ? "move" : "grab",
                      }}
                      title="Klik: pilih · Tarik: pindah · Titik putih: panjang/pendek · Dobel-klik: hapus"
                    >
                      {noteKey && wPx > 34 && (
                        <span className="pr__notekey">{pitchName(Math.round(n.pitch))}</span>
                      )}
                      {selNote === n.id && (
                        <div
                          className="pr__handle"
                          title="Tarik untuk memanjang / memendekkan"
                          aria-label="Panjang nada"
                          onPointerDown={(e) => startResizeHandle(e, n.id)}
                        />
                      )}
                    </div>
                  );
                })}
              {!isMidi && (
                <div className="pr__audio-hint">
                  Pitch vokal dianalisis — {mainBlocks.length} blok nada. Correct: ketuk/tarik blok
                  untuk mengubah pitch (nyata, PSOLA). Geser = pan · Ctrl+scroll = zoom · Alt+scroll
                  = zoom baris · Cubit = zoom.
                </div>
              )}
            </div>

            {/* editor chord: slot chord per bar (menyusun chord seperti demo asli) */}
            {isMidi && prMode === "chord" && (
              <div className="pr__chords" style={{ width: client.w || undefined }}>
                <div className="pr__chords-inner" style={{ transform: `translateX(${-sl}px)`, width }}>
                  {chordsOf().map((ch, b) => (
                    <button
                      key={b}
                      className={`pr__chordslot${ch ? " is-set" : ""}`}
                      style={{ left: b * 4 * pxb + 2, width: 4 * pxb - 4 }}
                      aria-label={`Chord bar ${b + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const p = ch ? parseChord(ch) : null;
                        setChordPick({
                          bar: b,
                          root: p?.root ?? s.settings.scale.root,
                          q: p
                            ? Math.max(
                                0,
                                CHORD_QUALITIES.findIndex((x) => x.id === p.q.id)
                              )
                            : 0,
                        });
                      }}
                    >
                      <span className="pr__chordslot-bar">{b + 1}</span>
                      <span className="pr__chordslot-name">{ch ?? "+ chord"}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* picker chord (root × jenis) */}
            {isMidi && prMode === "chord" && chordPick && (() => {
              const slotCenter = chordPick.bar * 4 * pxb + 2 * pxb - sl;
              const pickW = 248;
              const pickLeft = clamp(
                slotCenter - pickW / 2,
                6,
                Math.max(6, (client.w || 360) - pickW - 6)
              );
              return (
                <div
                  className="pr__chordpick"
                  style={{ left: pickLeft, top: TOP + 66 }}
                  role="dialog"
                  aria-label="Pilih chord"
                >
                  <div className="pr__chordpick__name">
                    {formatChord(chordPick.root, CHORD_QUALITIES[chordPick.q])}
                  </div>
                  <div className="pr__chordpick__lbl">Nada dasar</div>
                  <div className="pr__chordpick__grid pr__chordpick__grid--roots">
                    {NOTE_NAMES.map((nm, pc) => (
                      <button
                        key={nm}
                        className={chordPick.root === pc ? "is-active" : ""}
                        onClick={() => setChordPick({ ...chordPick, root: pc })}
                      >
                        {nm}
                      </button>
                    ))}
                  </div>
                  <div className="pr__chordpick__lbl">Jenis</div>
                  <div className="pr__chordpick__grid">
                    {CHORD_QUALITIES.map((q, qi) => (
                      <button
                        key={q.id}
                        className={chordPick.q === qi ? "is-active" : ""}
                        onClick={() => setChordPick({ ...chordPick, q: qi })}
                      >
                        {q.label || "Maj"}
                      </button>
                    ))}
                  </div>
                  <div className="pr__chordpick__row">
                    <button
                      onClick={() => {
                        setChordAt(chordPick.bar, formatChord(chordPick.root, CHORD_QUALITIES[chordPick.q]));
                        setChordPick(null);
                      }}
                    >
                      Set
                    </button>
                    <button
                      onClick={() => {
                        setChordAt(chordPick.bar, null);
                        setChordPick(null);
                      }}
                    >
                      Hapus
                    </button>
                    <button onClick={() => setChordPick(null)}>Tutup</button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
        {selNoteObj && (
          <div className="pat-bar pr__sel" style={{ left: toolbarLeft, top: toolbarTop }} role="toolbar" aria-label="Aksi nada">
            <button className="pat-btn" title="Salin nada" onClick={copyNote}>
              Copy
            </button>
            <button className="pat-btn" title="Hapus nada (dobel-klik juga)" onClick={delNote}>
              Delete
            </button>
            <button className="pat-btn" title={noteClip ? "Tempel nada" : "Salin dulu untuk tempel"} disabled={!noteClip} onClick={pasteNote}>
              Paste
            </button>
            <button
              className={`pat-btn pat-btn--slide${slideMode ? " is-active" : ""}`}
              title="Slide: pindahkan bebas tanpa snap"
              aria-pressed={slideMode}
              onClick={() => setSlideMode(!slideMode)}
            >
              Slide
            </button>
          </div>
        )}

        {selBlockData && corrMode && !isMidi && (() => {
          const b = selBlockData;
          const midi = corrPreview && corrPreview.i === selBlock ? corrPreview.midi : corrTargetOf(b);
          const bLeft = clamp(b.start * pxb - sl + KEYS_W, KEYS_W + 4, KEYS_W + client.w - 250);
          const bTopPx = (TOP_PITCH - midi) * rowH - st + TOP;
          const bTop =
            bTopPx - 46 >= TOP + 4
              ? clamp(bTopPx - 46, TOP + 4, TOP + client.h - 44)
              : clamp(bTopPx + rowH + 8, TOP + 4, TOP + client.h - 44);
          return (
            <div
              className="pat-bar pr__sel"
              style={{ left: bLeft, top: bTop }}
              role="toolbar"
              aria-label="Aksi blok pitch"
            >
              <button className="pat-btn" title="Turun 1 semitone" onClick={() => nudgeBlock(selBlock!, -1)}>
                −1
              </button>
              <button className="pat-btn" title="Naik 1 semitone" onClick={() => nudgeBlock(selBlock!, 1)}>
                +1
              </button>
              <button className="pat-btn" title="Mainkan blok ini" onClick={playSelBlock}>
                Mainkan
              </button>
              <button className="pat-btn" title="Kembalikan nada asli blok ini" onClick={() => resetBlock(selBlock!)}>
                Reset
              </button>
            </div>
          );
        })()}

        <div className="pr__hud" aria-hidden="true">
          {Math.round(pxb)} px/beat · {Math.round(rowH)} px/baris
        </div>
      </div>
    </div>
  );
}
