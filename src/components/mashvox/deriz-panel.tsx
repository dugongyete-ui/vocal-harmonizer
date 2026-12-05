"use client";

/* Panel plugin DERIZ (sampler): upload audio → sample dipitch-shift per nada.
   Tampilan memakai class asli demo: .derizov > .derizov__win > .fxc.fxc--deriz
   dengan layar .deriz__stage, knob Speed/Pitch/Volume, dan keyboard .deriz__kb. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine } from "@/lib/mashvox/engine";
import { detectPitch, smoothPitch } from "@/lib/mashvox/pitch";
import { Knob } from "./knob";
import { LIMITS } from "@/lib/mashvox/types";

const WHITE_POS = [0, 2, 4, 5, 7, 9, 11];
const BLACK_POS: Record<number, number> = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };

function drawWave(cv: HTMLCanvasElement, buffer: AudioBuffer | null) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.clientWidth || 300;
  const h = cv.clientHeight || 80;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const c = cv.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  if (!buffer) return;
  const d = buffer.getChannelData(0);
  const mid = h / 2;
  c.strokeStyle = "rgba(166,108,255,.9)";
  c.lineWidth = 1.4;
  c.beginPath();
  for (let x = 0; x < w; x++) {
    const i0 = Math.floor((x / w) * d.length);
    const i1 = Math.max(i0 + 1, Math.floor(((x + 1) / w) * d.length));
    let min = 1;
    let max = -1;
    for (let i = i0; i < i1; i += 3) {
      const v = d[i] ?? 0;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    c.moveTo(x, mid - max * mid * 0.92);
    c.lineTo(x, mid - min * mid * 0.92);
  }
  c.stroke();
}

export function DerizPanel() {
  const s = useMash();
  const track = s.tracks.find((t) => t.id === s.derizOpen);
  const open = !!track;
  const cvRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [octave, setOctave] = useState(3);
  const [pressed, setPressed] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);

  const buf = track?.derizBufId ? engine.buffers.get(track.derizBufId) : null;

  /* gambar waveform saat buffer / ukuran berubah */
  useEffect(() => {
    if (!open) return;
    const cv = cvRef.current;
    if (!cv) return;
    const paint = () => drawWave(cv, track?.derizBufId ? engine.buffers.get(track.derizBufId) ?? null : null);
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [open, track?.derizBufId]);

  const close = useCallback(() => useMash.setState({ derizOpen: null }), []);

  /* Esc = tutup */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open || !track) return null;

  const patch = (p: Partial<typeof track>) => useMash.getState().updateTrack(track.id, p);

  const play = (midi: number) => {
    engine.ensure();
    engine.playSampleNote(track.id, midi, engine.ensure().currentTime, 0.45, 0.9);
  };

  /* upload / ganti sample */
  const onFile = async (file: File) => {
    setLoading(true);
    useMash.setState({ toast: "Memuat sample…" });
    try {
      const ab = await file.arrayBuffer();
      const ctx = engine.ensure();
      const audio = await ctx.decodeAudioData(ab);
      if (audio.duration > 30) {
        useMash.setState({ toast: "Sample maksimal 30 detik (batas demo)" });
        setLoading(false);
        return;
      }
      const id = "dz_" + Date.now();
      engine.buffers.set(id, audio);
      // deteksi nada dasar sample (median f0 voiced)
      const pt = smoothPitch(detectPitch(audio, 65, 700, 512, 2048), 5);
      const f0s = [...pt.f0].filter((f) => f > 0).sort((a, b) => a - b);
      const base = f0s.length
        ? Math.max(24, Math.min(96, Math.round(69 + 12 * Math.log2(f0s[Math.floor(f0s.length / 2)] / 440))))
        : 60;
      patch({ derizBufId: id, derizName: file.name.replace(/\.[^.]+$/, "").slice(0, 24), derizBase: base });
      const nm = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][base % 12] + (Math.floor(base / 12) - 1);
      useMash.setState({
        toast: `Sample "derizName" termuat — nada dasar ${nm}`,
      });
    } catch {
      useMash.setState({ toast: "Format audio tidak dikenali" });
    } finally {
      setLoading(false);
    }
  };

  const hasAudio = !!track.derizBufId;
  const speed = track.derizSpeed ?? 1;
  const pitch = track.derizPitch ?? 0;
  const vol = track.derizVol ?? 0.8;

  // keyboard 2 oktaf mulai C(octave)
  const base = 12 * (octave + 1);
  const whites: number[] = [];
  for (let o = 0; o < 2; o++) for (const w of WHITE_POS) whites.push(base + 12 * o + w);
  const blacks: { midi: number; left: string }[] = [];
  for (let o = 0; o < 2; o++) {
    for (let i = 0; i < WHITE_POS.length; i++) {
      const b = BLACK_POS[WHITE_POS[i] + 1]; // nada hitam SETELAH white pc ini
      if (b !== undefined) {
        const boundary = ((o * WHITE_POS.length + i + 1) / whites.length) * 100;
        blacks.push({ midi: base + 12 * o + WHITE_POS[i] + 1, left: `calc(${boundary}% - 2.2%)` });
      }
    }
  }

  return (
    <div className="derizov" role="dialog" aria-label="Plugin DERIZ">
      <button
        className="derizov__back"
        aria-label="Tutup plugin DERIZ"
        onClick={close}
      />
      <div className="derizov__win">
        <div className="fxc fxc--deriz">
          <div className="fxc__head">
            <h3 className="fxc__name fxc__title">DERIZ</h3>
            <button
              className="fxc__close"
              aria-label="Tutup DERIZ"
              title="Tutup (Esc)"
              onClick={close}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <path d="M6 6 L18 18 M18 6 L6 18" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="fxc__body">
            <div className="deriz__cell">
              <div className="deriz__row">
                <div className="deriz__knobs">
                  <div className="fxc__cell">
                    <div className="fxk" style={{ width: 44, height: 44 }}>
                      <Knob
                        value={(Math.log2(speed) + 2) / 4}
                        size={44}
                        label="Speed"
                        ariaText={`Speed ${speed.toFixed(2)}x`}
                        onChange={(v) => patch({ derizSpeed: Math.max(0.25, Math.min(4, Math.pow(2, v * 4 - 2))) })}
                      />
                    </div>
                    <span className="fxc__label">Speed</span>
                  </div>
                  <div className="fxc__cell">
                    <div className="fxk" style={{ width: 44, height: 44 }}>
                      <Knob
                        value={(pitch + 12) / 24}
                        size={44}
                        label="Pitch"
                        ariaText={`Pitch ${pitch > 0 ? "+" : ""}${pitch} semitone`}
                        onChange={(v) => patch({ derizPitch: Math.round(v * 24 - 12) })}
                      />
                    </div>
                    <span className="fxc__label">Pitch</span>
                  </div>
                </div>
                <div className="deriz__vol">
                  <div className="fxc__cell">
                    <div className="fxk" style={{ width: 44, height: 44 }}>
                      <Knob
                        value={vol / 1.5}
                        size={44}
                        label="Volume"
                        ariaText={`Volume ${Math.round(vol * 100)}`}
                        onChange={(v) => patch({ derizVol: v * 1.5 })}
                      />
                    </div>
                    <span className="fxc__label">Volume</span>
                  </div>
                </div>
                <div
                  className={`deriz__stage${hasAudio ? " has-audio" : ""}${loading ? " is-loading" : ""}`}
                >
                  <canvas className="deriz__canvas" ref={cvRef} />
                  <div className="deriz__glass" />
                  <button
                    className="deriz__up"
                    onClick={() => fileRef.current?.click()}
                    title="Upload audio untuk sample DERIZ"
                  >
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M12 16 V5 M7 9.5 L12 4.5 L17 9.5 M4 19 h16" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Upload audio
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="audio/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onFile(f);
                      e.target.value = "";
                    }}
                  />
                  {hasAudio && (
                    <span
                      className="deriz__info"
                      style={{
                        position: "absolute",
                        left: 8,
                        bottom: 6,
                        zIndex: 5,
                        fontSize: 10,
                        fontWeight: 600,
                        letterSpacing: ".04em",
                        color: "#9a9ab0",
                        pointerEvents: "none",
                      }}
                    >
                      {track.derizName ?? "sample"} · {buf ? buf.duration.toFixed(1) : "0.0"}s ·
                      dasar {track.derizBase ?? 60}
                    </span>
                  )}
                </div>
                <div className="deriz__nav is-idle" aria-hidden="true">
                  <div className="deriz__thumb" style={{ left: "2%", right: "2%" }} />
                </div>
                {hasAudio && (
                  <button
                    className="deriz__swap"
                    onClick={() => fileRef.current?.click()}
                    title="Ganti sample"
                  >
                    Ganti sample
                  </button>
                )}
              </div>
            </div>
            <div className="deriz__kb">
              <div className="deriz__keys">
                <div className="keyboardkeyboardcontroller">
                  <div className="keys" style={{ height: "var(--kh,54px)" }}>
                    {whites.map((midi, i) => (
                      <button
                        key={midi}
                        className={`whitekey${pressed.includes(midi) ? " pressed" : ""} unhighlighted${midi % 12 === 0 ? " pitch-visible" : ""}`}
                        aria-label={`Nada ${midi}`}
                        style={{ left: `${(i / whites.length) * 100}%`, width: `${100 / whites.length}%` }}
                        onPointerDown={() => {
                          setPressed((p) => (p.includes(midi) ? p : [...p, midi]));
                          play(midi);
                        }}
                        onPointerUp={() => setPressed((p) => p.filter((x) => x !== midi))}
                        onPointerLeave={() => setPressed((p) => p.filter((x) => x !== midi))}
                      >
                        <span className="pitch-label">
                          {midi % 12 === 0 ? `C${Math.floor(midi / 12) - 1}` : ""}
                        </span>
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
                          setPressed((p) => (p.includes(k.midi) ? p : [...p, k.midi]));
                          play(k.midi);
                        }}
                        onPointerUp={() => setPressed((p) => p.filter((x) => x !== k.midi))}
                        onPointerLeave={() => setPressed((p) => p.filter((x) => x !== k.midi))}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div className="deriz__oct" role="group" aria-label="Oktaf keyboard DERIZ">
                <button
                  className="kbd__btn"
                  type="button"
                  aria-label="Oktaf turun"
                  onClick={() => setOctave((o) => Math.max(0, o - 1))}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M5.5 9 L12 15.5 L18.5 9" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <span className="deriz__octlabel">C{octave}</span>
                <button
                  className="kbd__btn"
                  type="button"
                  aria-label="Oktaf naik"
                  onClick={() => setOctave((o) => Math.min(7, o + 1))}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M5.5 15 L12 8.5 L18.5 15" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                {!hasAudio && (
                  <span className="deriz__octhint">
                    Upload audio dulu — lalu mainkan di keyboard (batas {LIMITS.deriz} DERIZ/project)
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
