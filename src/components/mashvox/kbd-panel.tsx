"use client";

/* Keyboard virtual bawah: mainkan sample VOXBOX / synth Supersaw.
   Interaksi seperti piano asli (paritas demo):
   - tekan & tahan        = nada terus bersuara sampai dilepas (note-on/note-off)
   - geser kiri <-> kanan = glissando, tiap tuts yang dilewati ikut bersuara
   - banyak jari          = akor (multi-touch)
   - keyboard komputer    = tahan huruf = sustain, lepas = berhenti */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine, type HeldVoice } from "@/lib/mashvox/engine";

const BLACK_POS: Record<number, number> = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };
const WHITE_ORDER = [0, 2, 4, 5, 7, 9, 11];
/* label huruf keyboard komputer di tiap tuts (paritas demo asli) */
const KEY_LABELS: Record<number, string> = {
  0: "Z", 1: "S", 2: "X", 3: "D", 4: "C", 5: "V", 6: "G", 7: "B", 8: "H",
  9: "N", 10: "J", 11: "M", 12: "Q", 13: "2", 14: "W", 15: "3", 16: "E",
  17: "R", 18: "5", 19: "T", 20: "Y", 21: "6", 22: "U", 23: "I", 24: "9",
  25: "O", 26: "0", 27: "P",
};
const KEY_ROWS = [
  // baris Z-M (bawah) = oktaf rendah, Q-P (atas) = oktaf tinggi
  { code: "KeyZ", off: 0 }, { code: "KeyS", off: 1 }, { code: "KeyX", off: 2 },
  { code: "KeyD", off: 3 }, { code: "KeyC", off: 4 }, { code: "KeyV", off: 5 },
  { code: "KeyG", off: 6 }, { code: "KeyB", off: 7 }, { code: "KeyH", off: 8 },
  { code: "KeyN", off: 9 }, { code: "KeyJ", off: 10 }, { code: "KeyM", off: 11 },
  { code: "KeyQ", off: 12 }, { code: "Key2", off: 13 }, { code: "KeyW", off: 14 },
  { code: "Key3", off: 15 }, { code: "KeyE", off: 16 }, { code: "KeyR", off: 17 },
  { code: "Key5", off: 18 }, { code: "KeyT", off: 19 }, { code: "KeyY", off: 20 },
  { code: "Key6", off: 21 }, { code: "KeyU", off: 22 }, { code: "KeyI", off: 23 },
  { code: "Key9", off: 24 }, { code: "KeyO", off: 25 }, { code: "Key0", off: 26 },
  { code: "KeyP", off: 27 },
];

interface HeldNote {
  midi: number;
  voice: HeldVoice;
}

export function KbdPanel() {
  const s = useMash();
  const [octave, setOctave] = useState(3); // C3
  const [pressed, setPressed] = useState<number[]>([]);
  const ptrHeld = useRef(new Map<number, HeldNote>()); // pointerId -> nada (sentuh/mouse)
  const keyHeld = useRef(new Map<number, HeldNote>()); // midi -> nada (keyboard komputer)
  const keysBoxRef = useRef<HTMLDivElement>(null);

  const activeVox = useMemo(() => {
    const track = s.tracks.find((t) => t.id === s.selectedTrackId);
    if (!track) return null;
    const vb = s.fx.find((f) => f.type === "voxbox" && f.trackId === track.id);
    return vb ? s.voxboxBuffers[vb.id] : null;
  }, [s.tracks, s.selectedTrackId, s.fx, s.voxboxBuffers]);

  const activeVbFx = useMemo(
    () => s.fx.find((f) => f.type === "voxbox" && f.trackId === s.selectedTrackId),
    [s.fx, s.selectedTrackId]
  );

  /* note-on: mulai nada ditahan sesuai instrumen track terpilih (real, bukan simulasi) */
  const noteOn = useCallback(
    (midi: number): HeldVoice | null => {
      const track = s.tracks.find((t) => t.id === s.selectedTrackId);
      if (!track) return null;
      if (activeVox && activeVbFx) {
        const semis = activeVbFx.params.pitch + (midi - activeVox.basePitch);
        // pakai buffer hasil shift FORMANT kalau ada (nada tetap, warna berubah)
        const bufId = activeVox.formantBufId || activeVox.id;
        return engine.playBufferNoteHold(track.id, bufId, semis, activeVbFx.params.volume, 0.5);
      }
      if (track.kind === "supersaw") {
        return engine.playSynthNoteHold(track.id, midi, 0.85);
      }
      if (track.kind === "deriz") {
        return engine.playSampleNoteHold(track.id, midi, 0.9);
      }
      if (track.kind === "audio") {
        // audio clip track tanpa VOXBOX: mainkan clip pertama di pitch dasar
        const clip = s.clips.find((c) => c.trackId === track.id && c.kind === "audio");
        const bufId =
          clip && clip.kind === "audio"
            ? (clip.flatten && clip.procBufferId) || clip.bufferId
            : null;
        if (bufId) {
          return engine.playBufferNoteHold(track.id, bufId, midi - 60, 1, 0.5);
        }
        useMash.setState({
          toast: "Rekam dulu audio di track ini, atau tambahkan plugin VOXBOX.",
        });
      }
      return null;
    },
    [s.tracks, s.selectedTrackId, s.clips, activeVox, activeVbFx]
  );

  const isVisualHeld = useCallback((midi: number) => {
    for (const h of ptrHeld.current.values()) if (h.midi === midi) return true;
    return keyHeld.current.has(midi);
  }, []);

  const addVisual = useCallback((midi: number) => {
    setPressed((p) => (p.includes(midi) ? p : [...p, midi]));
  }, []);

  const removeVisual = useCallback(
    (midi: number) => {
      if (isVisualHeld(midi)) return; // masih ditahan jari/pointer lain
      setPressed((p) => p.filter((x) => x !== midi));
    },
    [isVisualHeld]
  );

  /* tekan tuts lewat pointer (sentuh/mouse): note-on + tahan */
  const pressAt = useCallback(
    (pointerId: number, midi: number) => {
      const cur = ptrHeld.current.get(pointerId);
      if (cur && cur.midi === midi) return; // tuts yang sama, biarkan sustain
      if (cur) {
        cur.voice.release();
        ptrHeld.current.delete(pointerId);
        removeVisual(cur.midi);
      }
      const voice = noteOn(midi);
      if (voice) {
        ptrHeld.current.set(pointerId, { midi, voice });
        addVisual(midi);
      }
    },
    [noteOn, addVisual, removeVisual]
  );

  const releasePointer = useCallback(
    (pointerId: number) => {
      const cur = ptrHeld.current.get(pointerId);
      if (!cur) return;
      ptrHeld.current.delete(pointerId);
      cur.voice.release();
      removeVisual(cur.midi);
    },
    [removeVisual]
  );

  /* cari tuts di bawah koordinat layar (untuk glissando saat digeser) */
  const midiFromPoint = useCallback((x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const key = el?.closest("[data-midi]") as HTMLElement | null;
    if (!key || !keysBoxRef.current?.contains(key)) return null;
    const m = Number(key.dataset.midi);
    return Number.isFinite(m) ? m : null;
  }, []);

  /* keyboard komputer: tahan = sustain, lepas = stop */
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = KEY_ROWS.find((x) => x.code === e.code);
      if (!k) return;
      const midi = 12 * (octave + 1) + k.off;
      if (keyHeld.current.has(midi)) return;
      const voice = noteOn(midi);
      if (voice) {
        keyHeld.current.set(midi, { midi, voice });
        addVisual(midi);
      }
    };
    const up = (e: KeyboardEvent) => {
      const k = KEY_ROWS.find((x) => x.code === e.code);
      if (!k) return;
      const midi = 12 * (octave + 1) + k.off;
      const cur = keyHeld.current.get(midi);
      if (cur) {
        keyHeld.current.delete(midi);
        cur.voice.release();
      }
      removeVisual(midi);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [octave, noteOn, addVisual, removeVisual]);

  /* lepas semua nada saat panel ditutup / komponen unmount */
  useEffect(() => {
    return () => {
      for (const h of ptrHeld.current.values()) h.voice.release();
      ptrHeld.current.clear();
      for (const h of keyHeld.current.values()) h.voice.release();
      keyHeld.current.clear();
    };
  }, []);

  const base = 12 * (octave + 1);
  const whites: number[] = [];
  for (let o = 0; o < 3; o++) for (const w of WHITE_ORDER) whites.push(base + 12 * o + w);
  const blacks: { midi: number; left: number }[] = [];
  for (let o = 0; o < 3; o++) {
    for (let i = 0; i < WHITE_ORDER.length; i++) {
      const b = BLACK_POS[WHITE_ORDER[i] + 1]; // nada hitam SETELAH white pc ini
      if (b !== undefined) {
        const whiteLeft = (o * WHITE_ORDER.length + i) * 68;
        blacks.push({ midi: base + 12 * o + WHITE_ORDER[i] + 1, left: whiteLeft + 46 });
      }
    }
  }
  const labelOf = (midi: number) => KEY_LABELS[midi - base];

  const title = activeVox
    ? `Keyboard · VOXBOX — ${activeVox.name}`
    : `Keyboard · ${s.tracks.find((t) => t.id === s.selectedTrackId)?.name ?? ""}`.trim();

  return (
    <section
      className={`kbd${s.kbdOpen ? " is-open" : ""}`}
      id="kbd"
      aria-label="Keyboard virtual"
      aria-hidden={!s.kbdOpen || !s.dockOpen}
      inert={!s.kbdOpen || !s.dockOpen}
    >
      <div className="kbd__inner">
        <div className="kbd__bar">
          <span className="kbd__title" id="kbdTitle">
            {title}
          </span>
          <div className="kbd__oct" role="group" aria-label="Oktaf">
            <button
              className="kbd__btn"
              id="kbdOctDown"
              type="button"
              aria-label="Oktaf turun"
              onClick={() => setOctave((o) => Math.max(0, o - 1))}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M5.5 9 L12 15.5 L18.5 9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <span className="kbd__octlabel" id="kbdOctLabel">
              C{octave}
            </span>
            <button
              className="kbd__btn"
              id="kbdOctUp"
              type="button"
              aria-label="Oktaf naik"
              onClick={() => setOctave((o) => Math.min(7, o + 1))}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M5.5 15 L12 8.5 L18.5 15" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
        {/* handler di container: tekan = bunyi + sustain, geser = glissando, lepas = stop */}
        <div
          className="keyboardkeyboardcontroller"
          id="kbdKeys"
          ref={keysBoxRef}
          onPointerDown={(e) => {
            e.preventDefault();
            try {
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            } catch {
              /* pointer sintetis */
            }
            const midi = midiFromPoint(e.clientX, e.clientY);
            if (midi != null) pressAt(e.pointerId, midi);
          }}
          onPointerMove={(e) => {
            if (!ptrHeld.current.has(e.pointerId)) return;
            const midi = midiFromPoint(e.clientX, e.clientY);
            if (midi != null) pressAt(e.pointerId, midi); // glissando: tuts baru bunyi, lama berhenti
            else releasePointer(e.pointerId); // keluar area keyboard = nada berhenti
          }}
          onPointerUp={(e) => releasePointer(e.pointerId)}
          onPointerCancel={(e) => releasePointer(e.pointerId)}
        >
          <div className="scrollable" style={{ transform: `translateX(0px)` }}>
            <div className="keys">
              {whites.map((midi, i) => (
                <button
                  key={midi}
                  type="button"
                  data-midi={midi}
                  className={`whitekey${pressed.includes(midi) ? " pressed" : ""} unhighlighted${midi % 12 === 0 ? " pitch-visible" : ""}`}
                  aria-label={`Nada ${midi}`}
                  style={{ left: i * 68 }}
                >
                  <span className="pitch-label">
                    {midi % 12 === 0 ? `C${Math.floor(midi / 12) - 1}` : ""}
                  </span>
                  {labelOf(midi) && (
                    <span className="keycap" aria-hidden="true">
                      {labelOf(midi)}
                    </span>
                  )}
                </button>
              ))}
              {blacks.map((k) => (
                <button
                  key={k.midi}
                  type="button"
                  data-midi={k.midi}
                  className={`blackkey${pressed.includes(k.midi) ? " pressed" : ""} unhighlighted`}
                  aria-label="Nada hitam"
                  style={{ left: k.left }}
                >
                  {labelOf(k.midi) && (
                    <span className="keycap keycap--black" aria-hidden="true">
                      {labelOf(k.midi)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
