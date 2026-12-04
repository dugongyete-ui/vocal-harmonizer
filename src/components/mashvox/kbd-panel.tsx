"use client";

/* Keyboard virtual bawah: mainkan sample VOXBOX / synth Supersaw */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine } from "@/lib/mashvox/engine";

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

export function KbdPanel() {
  const s = useMash();
  const [octave, setOctave] = useState(3); // C3
  const [pressed, setPressed] = useState<number[]>([]);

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

  const trigger = useCallback(
    (midi: number) => {
      const track = s.tracks.find((t) => t.id === s.selectedTrackId);
      if (!track) return;
      if (activeVox && activeVbFx) {
        const semis = activeVbFx.params.pitch + (midi - activeVox.basePitch);
        engine.playNoteAt(
          track.id,
          activeVox.id,
          engine.ensure().currentTime,
          semis,
          activeVbFx.params.volume,
          0.5
        );
      } else if (track.kind === "supersaw") {
        engine.playSynthNote(track.id, midi, engine.ensure().currentTime, 0.35, 0.85);
      } else if (track.kind === "deriz") {
        engine.playSampleNote(track.id, midi, engine.ensure().currentTime, 0.45, 0.9);
      } else if (track.kind === "audio") {
        // audio clip track tanpa VOXBOX: mainkan clip pertama di pitch dasar
        const clip = s.clips.find((c) => c.trackId === track.id && c.kind === "audio");
        const bufId = clip && clip.kind === "audio" ? (clip.flatten && clip.procBufferId) || clip.bufferId : null;
        if (bufId) {
          engine.playNoteAt(track.id, bufId, engine.ensure().currentTime, midi - 60, 1, 0.5);
        } else {
          useMash.setState({ toast: "Rekam dulu audio di track ini, atau tambahkan plugin VOXBOX." });
        }
      }
    },
    [s.tracks, s.selectedTrackId, s.clips, activeVox, activeVbFx]
  );

  // keyboard komputer
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = KEY_ROWS.find((x) => x.code === e.code);
      if (!k) return;
      const midi = 12 * (octave + 1) + k.off;
      setPressed((p) => (p.includes(midi) ? p : [...p, midi]));
      trigger(midi);
    };
    const up = (e: KeyboardEvent) => {
      const k = KEY_ROWS.find((x) => x.code === e.code);
      if (!k) return;
      const midi = 12 * (octave + 1) + k.off;
      setPressed((p) => p.filter((x) => x !== midi));
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [octave, trigger]);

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
        <div className="keyboardkeyboardcontroller" id="kbdKeys">
          <div className="scrollable" style={{ transform: `translateX(0px)` }}>
            <div className="keys">
              {whites.map((midi, i) => (
                <button
                  key={midi}
                  className={`whitekey${pressed.includes(midi) ? " pressed" : ""} unhighlighted${midi % 12 === 0 ? " pitch-visible" : ""}`}
                  aria-label={`Nada ${midi}`}
                  style={{ left: i * 68 }}
                  onPointerDown={() => {
                    setPressed((p) => [...p, midi]);
                    trigger(midi);
                  }}
                  onPointerUp={() => setPressed((p) => p.filter((x) => x !== midi))}
                  onPointerLeave={() => setPressed((p) => p.filter((x) => x !== midi))}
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
                  className={`blackkey${pressed.includes(k.midi) ? " pressed" : ""} unhighlighted`}
                  aria-label="Nada hitam"
                  style={{ left: k.left }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setPressed((p) => [...p, k.midi]);
                    trigger(k.midi);
                  }}
                  onPointerUp={() => setPressed((p) => p.filter((x) => x !== k.midi))}
                  onPointerLeave={() => setPressed((p) => p.filter((x) => x !== k.midi))}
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
