"use client";

/* Transport bar bawah: pitch, opsi, metronome, mundur/putar/maju, undo/redo + keyboard toggle */
import { useEffect, useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine } from "@/lib/mashvox/engine";

const IconPlay = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5 L18.5 12 L8 18.5 Z" />
  </svg>
);
const IconPause = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="7" y="5.5" width="3.4" height="13" rx="1.2" />
    <rect x="13.6" y="5.5" width="3.4" height="13" rx="1.2" />
  </svg>
);
const IconRewind = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M11 12 L20 6.5 V17.5 Z M3 12 L12 6.5 V17.5 Z" />
  </svg>
);
const IconForward = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M4 6.5 L13 12 L4 17.5 Z M12 6.5 L21 12 L12 17.5 Z" />
  </svg>
);
const IconUndo = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M8 5 L3.5 9.5 L8 14" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4 9.5 h9 a6 6 0 0 1 0 12 h-3" strokeLinecap="round" />
  </svg>
);
const IconRedo = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M16 5 L20.5 9.5 L16 14" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M20 9.5 h-9 a6 6 0 0 0 0 12 h3" strokeLinecap="round" />
  </svg>
);
const IconChevD = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M5.5 9 L12 15.5 L18.5 9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const IconChevU = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M5.5 15 L12 8.5 L18.5 15" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const IconMetro = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M9 4 L15 4 L19 20 H5 Z" strokeLinejoin="round" />
    <path d="M12 12 L16.5 6" strokeLinecap="round" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
  </svg>
);
const IconDots = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5.5" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="12" cy="18.5" r="1.7" />
  </svg>
);

export function TransportBar() {
  const s = useMash();
  const [pitchOpen, setPitchOpen] = useState(false);
  const [metroOpen, setMetroOpen] = useState(false);
  const pitchDrag = useRef<{ y: number; v: number } | null>(null);
  const dockDrag = useRef<{ id: number; y0: number; h0: number; h: number; moved: boolean } | null>(null);

  /* ---- tinggi keyboard: variabel CSS seperti demo asli ---- */
  const kbdMaxH = () => Math.max(120, Math.min(380, Math.round(window.innerHeight * 0.55)));
  const applyKbdH = (h: number) => {
    const kh = Math.max(60, Math.round(h) - 44 - 12);
    const n = document.documentElement.style;
    n.setProperty("--kbd-h", `${Math.round(h)}px`);
    n.setProperty("--kh", `${kh}px`);
    n.setProperty("--bh", `${Math.round(kh * 0.613)}px`);
  };

  /* clamp saat window resize seperti demo */
  useEffect(() => {
    const onRz = () => {
      const st = useMash.getState();
      if (st.kbdOpen && st.kbdH > kbdMaxH()) {
        const h = kbdMaxH();
        applyKbdH(h);
        useMash.setState({ kbdH: h });
      }
    };
    window.addEventListener("resize", onRz);
    return () => window.removeEventListener("resize", onRz);
  }, []);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        s.play();
      } else if (e.code === "ArrowLeft") {
        s.seekBeat(s.playheadBeat - 4);
      } else if (e.code === "ArrowRight") {
        s.seekBeat(s.playheadBeat + 4);
      } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        if (e.shiftKey) {
          const st = useMash.getState();
          st.redo();
        } else {
          const st = useMash.getState();
          st.undo();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [s]);

  const setPitch = (v: number) => {
    const clamped = Math.max(-12, Math.min(12, v));
    useMash.getState().setSettings({ pitchProject: clamped });
  };

  /* baca state TERBARU saat klik supaya klik cepat berturut-turut tidak hilang langkah */
  const bumpPitch = (d: number) => {
    setPitch(useMash.getState().settings.pitchProject + d);
  };
  const bumpBpm = (d: number) => {
    const cur = useMash.getState().bpm;
    useMash.getState().setSettings({ bpm: Math.max(30, Math.min(300, cur + d)) });
  };

  return (
    <footer className={`transportbar${s.dockOpen ? "" : " is-collapsed"}`} id="dockBar">
      <div className={`dock-clip${s.dockOpen ? "" : " dock-collapsed"}`} id="dockClip">
        <div
          className="studioheader__transport-controls-mobile"
          id="dockCard"
          onPointerDown={(e) => {
            /* ---- drag vertikal = buka/ubah tinggi/tutup keyboard (paritas demo asli) ---- */
            if (e.pointerType === "mouse" && e.button !== 0) return;
            if (dockDrag.current) return;
            const st = useMash.getState();
            const h0 = st.kbdOpen ? st.kbdH : 0;
            dockDrag.current = { id: e.pointerId, y0: e.clientY, h0, h: h0, moved: false };
            const move = (ev: PointerEvent) => {
              const d = dockDrag.current;
              if (!d || ev.pointerId !== d.id) return;
              const dy = d.y0 - ev.clientY; // geser atas = positif
              if (!d.moved) {
                if (Math.abs(dy) < 8) return; // dead-zone seperti demo
                d.moved = true;
                document.documentElement.classList.add("is-dock-dragging");
                document.getElementById("kbd")?.classList.add("is-dragging");
              }
              d.h = Math.max(0, Math.min(kbdMaxH(), d.h0 + dy));
              applyKbdH(d.h);
            };
            const up = (ev: PointerEvent) => {
              const d = dockDrag.current;
              dockDrag.current = null;
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
              window.removeEventListener("pointercancel", up);
              document.documentElement.classList.remove("is-dock-dragging");
              document.getElementById("kbd")?.classList.remove("is-dragging");
              if (!d || ev.pointerId !== d.id || !d.moved) return; // klik biasa, biarkan tombol bekerja
              // tekanan sisa drag bisa memicu click pada tombol transport — blok sekali (paritas demo)
              const block = (c: Event) => {
                c.stopPropagation();
                c.preventDefault();
              };
              window.addEventListener("click", block, { capture: true, once: true });
              if (d.h < 80) {
                // terlalu pendek = tutup keyboard sampai hilang
                useMash.setState({ kbdOpen: false, kbdH: 206 });
                applyKbdH(206);
              } else {
                const hh = Math.max(120, d.h);
                applyKbdH(hh);
                useMash.setState({ kbdOpen: true, kbdH: hh, dockOpen: true });
              }
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
            window.addEventListener("pointercancel", up);
          }}
        >
          <div role="group" aria-label="Kontrol transport" className="transport-controls">
            <div className="transport-controls__side transport-controls__side--left">
              <button
                type="button"
                className="hist-btn pitch-btn"
                id="btnPitch"
                aria-expanded={pitchOpen}
                aria-label="Pitch project"
                title="Pitch project"
                onClick={() => {
                  setPitchOpen(!pitchOpen);
                  setMetroOpen(false);
                }}
              >
                <span className="pitch-btn__val">{s.settings.pitchProject}</span>
              </button>
              <button
                type="button"
                className="hist-btn more-btn"
                id="btnMore"
                aria-haspopup="menu"
                aria-expanded={false}
                aria-label="Opsi transport"
                title="Opsi"
                onClick={() => useMash.setState({ toast: "Opsi transport: belum ada opsi tambahan di demo ini." })}
              >
                <IconDots />
              </button>
              <button
                type="button"
                className="hist-btn metro-btn"
                id="btnMetro"
                aria-expanded={metroOpen}
                aria-label={`Metronome dan BPM, ${s.bpm} BPM, ${s.settings.metronome ? "nyala" : "mati"}`}
                title="Metronome & BPM"
                onClick={() => {
                  setMetroOpen(!metroOpen);
                  setPitchOpen(false);
                }}
              >
                M
              </button>
            </div>
            <div className="transport-controls__center">
              <button
                aria-label="Mundur"
                title="Mundur (←)"
                className="rewind transport-controls__button btn-size-regular label-large btn-naked"
                onClick={() => s.seekBeat(s.playheadBeat - 4)}
              >
                <span className="app-icon app-icon--svg ic-rewind">
                  <IconRewind />
                </span>
              </button>
              <button
                aria-label={s.playing ? "Jeda" : "Putar"}
                title="Putar/jeda (Space)"
                className="play transport-controls__button btn-size-regular label-large inverted-set btn-naked"
                onClick={() => s.play()}
              >
                <span className="app-icon app-icon--svg ic-play">
                  {s.playing ? <IconPause /> : <IconPlay />}
                </span>
              </button>
              <button
                aria-label="Maju cepat"
                title="Maju cepat (→)"
                className="forward transport-controls__button btn-size-regular label-large btn-naked"
                onClick={() => s.seekBeat(s.playheadBeat + 4)}
              >
                <span className="app-icon app-icon--svg ic-forward">
                  <IconForward />
                </span>
              </button>
            </div>
            <div className="transport-controls__side transport-controls__side--right">
              <button
                type="button"
                className="hist-btn hist-ico"
                id="btnUndo"
                aria-label="Urungkan (Ctrl+Z)"
                title="Undo (Ctrl+Z)"
                onClick={() => s.undo()}
              >
                <IconUndo />
              </button>
              <button
                type="button"
                className="hist-btn hist-ico"
                id="btnRedo"
                aria-label="Ulangi (Ctrl+Shift+Z)"
                title="Redo (Ctrl+Shift+Z)"
                onClick={() => s.redo()}
              >
                <IconRedo />
              </button>
            </div>
          </div>
        </div>
      </div>
      <button
        className="kbd-toggle transport-controls__button btn-naked"
        id="kbdToggle"
        type="button"
        aria-controls="dockClip"
        aria-expanded={s.dockOpen}
        aria-label={s.dockOpen ? "Tutup panel bawah" : "Buka panel bawah"}
        title={s.dockOpen ? "Tutup panel bawah" : "Buka panel bawah"}
        onClick={() => useMash.setState({ dockOpen: !s.dockOpen })}
      >
        {s.dockOpen ? <IconChevD /> : <IconChevU />}
      </button>

      {pitchOpen && (
        <div className="tp-panel tp-panel--pitch" role="dialog" aria-label="Pitch project">
          <div className="tp-panel__title">PITCH PROJECT</div>
          <div
            className="pitch-dial"
            role="slider"
            aria-label="Pitch project"
            aria-valuemin={-12}
            aria-valuemax={12}
            aria-valuenow={s.settings.pitchProject}
            tabIndex={0}
            onPointerDown={(e) => {
              pitchDrag.current = { y: e.clientY, v: s.settings.pitchProject };
              const move = (ev: PointerEvent) => {
                if (!pitchDrag.current) return;
                const dy = pitchDrag.current.y - ev.clientY;
                setPitch(Math.round(pitchDrag.current.v + dy / 8));
              };
              const up = () => {
                pitchDrag.current = null;
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", up);
              };
              window.addEventListener("pointermove", move);
              window.addEventListener("pointerup", up);
            }}
          >
            <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
              <circle cx="60" cy="60" r="46" fill="var(--panel2)" stroke="var(--line)" strokeWidth="1" />
              <path
                d="M 60 60 m -46 0 a 46 46 0 0 1 92 0"
                fill="none"
                stroke="rgba(255,255,255,.14)"
                strokeWidth="7"
                strokeLinecap="round"
                transform="rotate(180 60 60)"
              />
              <path
                d="M 60 60 m -46 0 a 46 46 0 0 1 92 0"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={`${(Math.abs(s.settings.pitchProject) / 12) * 144} 400`}
                transform={s.settings.pitchProject >= 0 ? "rotate(180 60 60)" : "rotate(0 60 60)"}
                style={{ transition: "stroke-dasharray .2s ease" }}
              />
              <line
                x1="60"
                y1="60"
                x2="60"
                y2="22"
                stroke="var(--text)"
                strokeWidth="3"
                strokeLinecap="round"
                style={{
                  transformOrigin: "60px 60px",
                  transform: `rotate(${s.settings.pitchProject * 11.25}deg)`,
                  transition: "transform .2s ease",
                }}
              />
            </svg>
          </div>
          <div className="tp-panel__big">
            <strong>
              {s.settings.pitchProject.toFixed(2).replace(".", ",")}
            </strong>
            <span>SEMITONE</span>
          </div>
          <div className="tp-panel__row">
            <button onClick={() => bumpPitch(-1)} aria-label="Pitch minus">
              −
            </button>
            <button className="tp-panel__reset" onClick={() => setPitch(0)}>
              Reset
            </button>
            <button onClick={() => bumpPitch(1)} aria-label="Pitch plus">
              +
            </button>
          </div>
          <div className="tp-panel__row">
            <button onClick={() => bumpPitch(-1)}>−1</button>
            <button onClick={() => bumpPitch(1)}>+1</button>
          </div>
          <p className="tp-panel__note">
            Semua synth (Supersaw) ikut. Audio clip tidak.
          </p>
        </div>
      )}

      {metroOpen && (
        <div className="tp-panel tp-panel--metro" role="dialog" aria-label="Metronome dan BPM">
          <div className="metro-dial" aria-hidden="true">
            <svg viewBox="0 0 200 200" width="180" height="180">
              <circle cx="100" cy="100" r="92" fill="var(--panel2)" />
              <circle
                cx="100"
                cy="100"
                r="92"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={`${((s.bpm - 30) / 270) * 578} 578`}
                transform="rotate(135 100 100)"
                style={{ transition: "stroke-dasharray .2s ease" }}
              />
              <circle
                cx="100"
                cy="100"
                r="92"
                fill="none"
                stroke="rgba(255,255,255,.08)"
                strokeWidth="8"
                transform="rotate(135 100 100)"
                strokeDasharray="578 578"
                pathLength={578}
                opacity="0"
              />
            </svg>
            <div className="metro-dial__val">
              <strong>{s.bpm}</strong>
              <span>BPM</span>
            </div>
          </div>
          <div className="tp-panel__row tp-panel__row--metro">
            <button onClick={() => bumpBpm(-1)} aria-label="BPM minus">−</button>
            <button
              className={`tp-panel__metro-toggle${s.settings.metronome ? " is-on" : ""}`}
              aria-label="Metronome nyala / mati"
              aria-pressed={s.settings.metronome}
              onClick={() => useMash.getState().setSettings({ metronome: !useMash.getState().settings.metronome })}
            >
              <IconMetro />
            </button>
            <button onClick={() => bumpBpm(1)} aria-label="BPM plus">+</button>
          </div>
          <div className="tp-panel__row">
            <button onClick={() => bumpBpm(-4)} aria-label="BPM minus 4">−4</button>
            <button onClick={() => bumpBpm(4)} aria-label="BPM plus 4">+4</button>
          </div>
          <div className="tp-panel__row">
            <TapButton />
            <button
              className={`tp-panel__chip${s.settings.countIn ? " is-on" : ""}`}
              onClick={() => useMash.getState().setSettings({ countIn: !useMash.getState().settings.countIn })}
            >
              Count-in
            </button>
          </div>
        </div>
      )}
    </footer>
  );
}

function TapButton() {
  const taps = useRef<number[]>([]);
  const [pulse, setPulse] = useState(0);
  return (
    <button
      className={`tp-panel__chip${pulse ? " is-tap" : ""}`}
      onClick={() => {
        const now = performance.now();
        taps.current = [...taps.current.filter((t) => now - t < 3000), now];
        setPulse((p) => p + 1);
        if (taps.current.length >= 2) {
          const arr = taps.current;
          let sum = 0;
          for (let i = 1; i < arr.length; i++) sum += arr[i] - arr[i - 1];
          const avg = sum / (arr.length - 1);
          const bpm = Math.max(30, Math.min(300, Math.round(60000 / avg)));
          useMash.getState().setSettings({ bpm });
        }
      }}
    >
      Tap
    </button>
  );
}
