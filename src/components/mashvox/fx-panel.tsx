"use client";

/* FX panel kanan: tab Plugin / Effect + kartu (VOXBOX memakai faceplate gelap
   gaya DERIZ; efek memakai kartu .fxc + knob .fxk) + overlay tengah layar (derizov) */
import { useCallback, useEffect, useRef, useState } from "react";
import { useMash, FX_DEFAULTS } from "@/lib/mashvox/store";
import { engine } from "@/lib/mashvox/engine";
import { LIMITS, type FxInstance } from "@/lib/mashvox/types";
import { shiftFormants } from "@/lib/mashvox/shift";
import { renderSpectrogram } from "@/lib/mashvox/fft";
import { Knob } from "./knob";

const IconPlus = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 5v14M5 12h14" strokeLinecap="round" />
  </svg>
);
const IconClose = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M6 6 L18 18 M18 6 L6 18" strokeLinecap="round" />
  </svg>
);
const IconDots = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5.5" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="12" cy="18.5" r="1.7" />
  </svg>
);
const IconExpand = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M14 4 h6 v6 M20 4 l-7 7 M10 20 H4 v-6 M4 20 l7-7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ---------------- VOXBOX (sampler vokal — mesin Harmor web) ---------------- */

/* Preset diambil dari nama preset Harmor asli hasil ekstraksi FL Studio:
   Formant Pad, Talk Box Lead, Human Choir, Ooh Pad, Vocal Ghosts, Pure Vibrato.
   Nilainya peta ke knob FORMANT (rasio 0.5x..2x) + PITCH. */
const HARMOR_PRESETS: { name: string; ratio: number; pitch: number }[] = [
  { name: "Pure", ratio: 1, pitch: 0 },
  { name: "Talk Box Lead", ratio: 1.5, pitch: 0 },
  { name: "Vocal Ghosts", ratio: 1.3, pitch: 0 },
  { name: "Human Choir", ratio: 1.12, pitch: 0 },
  { name: "Formant Pad", ratio: 0.8, pitch: -1 },
  { name: "Ooh Pad", ratio: 0.7, pitch: -2 },
];
const knobFromRatio = (ratio: number) => 0.5 + Math.log2(ratio) / 2;

function VoxboxCard({ fx, expanded }: { fx: FxInstance; expanded: boolean }) {
  const s = useMash();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const loadFile = async (f: File) => {
    setBusy(true);
    try {
      const ctx = engine.ensure();
      const arr = await f.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr);
      const id = "vb_" + fx.id;
      engine.buffers.set(id, buf);
      // estimasi pitch dasar = C3 (48) -> keyboard memetakan langsung
      useMash.setState((st) => ({
        voxboxBuffers: {
          ...st.voxboxBuffers,
          [fx.id]: { id, name: f.name, dur: buf.duration, basePitch: 48, formantBufId: undefined },
        },
        toast: `Audio dimuat: ${f.name}`,
      }));
    } catch {
      useMash.setState({ toast: "Format audio tidak didukung" });
    } finally {
      setBusy(false);
    }
  };

  const info = s.voxboxBuffers[fx.id];
  const bufId = info?.id;
  const stageRef = useRef<HTMLCanvasElement>(null);
  const fTimer = useRef<number | null>(null);
  const [fBusy, setFBusy] = useState(false);

  const formantRatio = Math.pow(2, ((fx.params.formant ?? 0.5) - 0.5) * 2);
  const playBufId = info?.formantBufId || bufId;

  /* IMG spektrogram gaya Harmor: X = waktu, Y = frekuensi, warna = magnitudo */
  useEffect(() => {
    if (!bufId) return;
    const cv = stageRef.current;
    const buf = engine.buffers.get(bufId);
    if (!cv || !buf) return;
    const paint = () => renderSpectrogram(cv, buf);
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [bufId]);

  /* Proses FORMANT nyata: resample xF (geser spektrum) lalu TD-PSOLA
     tarik pitch balik — nada & durasi tetap, warna suara berubah. */
  const processFormant = useCallback(async () => {
    const info = useMash.getState().voxboxBuffers[fx.id];
    const srcBuf = info ? engine.buffers.get(info.id) : null;
    if (!info || !srcBuf) return;
    // selalu baca param TERBARU dari store (hindari closure basi saat preset dipilih)
    const knob = useMash.getState().fx.find((x) => x.id === fx.id)?.params.formant ?? 0.5;
    const ratio = Math.pow(2, (knob - 0.5) * 2);
    if (Math.abs(ratio - 1) < 0.02) {
      if (info.formantBufId) {
        useMash.setState((st) => ({
          voxboxBuffers: { ...st.voxboxBuffers, [fx.id]: { ...info, formantBufId: undefined } },
        }));
      }
      return;
    }
    setFBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const out = shiftFormants(engine.ensure(), srcBuf, ratio);
      const fid = `fb_${fx.id}_${Math.round(ratio * 100)}`;
      engine.buffers.set(fid, out);
      useMash.setState((st) => {
        const inf = st.voxboxBuffers[fx.id];
        if (!inf) return {};
        return {
          voxboxBuffers: { ...st.voxboxBuffers, [fx.id]: { ...inf, formantBufId: fid } },
          toast: `Formant ${ratio.toFixed(2)}x siap — nada tetap, warna berubah`,
        };
      });
    } finally {
      setFBusy(false);
    }
  }, [fx.id]);

  const scheduleFormant = useCallback(() => {
    if (fTimer.current) window.clearTimeout(fTimer.current);
    fTimer.current = window.setTimeout(() => void processFormant(), 450);
  }, [processFormant]);

  useEffect(() => {
    return () => {
      if (fTimer.current) window.clearTimeout(fTimer.current);
    };
  }, []);

  const applyPreset = (p: (typeof HARMOR_PRESETS)[number]) => {
    s.updateFx(fx.id, { params: { ...fx.params, formant: knobFromRatio(p.ratio), pitch: p.pitch } });
    useMash.setState({ toast: `Preset Harmor: ${p.name}` });
    window.setTimeout(() => void processFormant(), 60);
  };

  const playAt = (midi: number) => {
    if (!playBufId) return;
    const semis = fx.params.pitch + (midi - (info?.basePitch ?? 48));
    engine.playNoteAt(fx.trackId, playBufId, engine.ensure().currentTime, semis, fx.params.volume, 0.5);
  };

  return (
    <div className={`fxc fxc--deriz${fx.on ? "" : " is-off"}`} data-kind="plugin" data-fx="voxbox" style={{ "--i": 0 } as React.CSSProperties}>
      <div className="fxc__head">
        <h3 className="fxc__name fxc__title" onClick={() => s.setExpandedFx(expanded ? null : fx.id)}>
          VOXBOX
        </h3>
        <button
          type="button"
          role="switch"
          aria-checked={fx.on}
          aria-label="VOXBOX nyala / mati"
          className={`fxc__pwr${fx.on ? " is-on" : ""}`}
          onClick={() => s.updateFx(fx.id, { on: !fx.on })}
        />
        <button
          className="fxc__pop"
          aria-label="Buka VOXBOX di tengah layar"
          title="Buka VOXBOX di tengah layar"
          onClick={() => useMash.setState({ overlayFxId: fx.id, expandedFxId: fx.id })}
        >
          <IconExpand />
        </button>
        <button
          className="fxc__more icon-button"
          aria-label="Opsi VOXBOX"
          title="Hapus VOXBOX"
          onClick={() => s.deleteFx(fx.id)}
        >
          <IconDots />
        </button>
      </div>
      <div className="fxc__body">
        <div className="deriz__row">
          <div className="deriz__knobs">
            <div className="fxc__cell">
              <div className="fxk" style={{ width: 50, height: 50 }}>
                <Knob
                  value={(fx.params.speed - 0.5) / 1.5}
                  label="Speed"
                  size={50}
                  onChange={(v) => s.updateFxParam(fx.id, "speed", 0.5 + v * 1.5)}
                />
              </div>
              <span className="fxc__label">Speed</span>
            </div>
            <div className="fxc__cell">
              <div className="fxk" style={{ width: 50, height: 50 }}>
                <Knob
                  value={(fx.params.pitch + 12) / 24}
                  label="Pitch"
                  size={50}
                  onChange={(v) => s.updateFxParam(fx.id, "pitch", Math.round(v * 24 - 12))}
                />
              </div>
              <span className="fxc__label">Pitch</span>
            </div>
            <div className="fxc__cell">
              <div className="fxk" style={{ width: 50, height: 50 }} data-formant={fBusy ? "busy" : undefined}>
                <Knob
                  value={fx.params.formant ?? 0.5}
                  label={`Formant ${formantRatio.toFixed(2)}x`}
                  size={50}
                  onChange={(v) => {
                    s.updateFxParam(fx.id, "formant", v);
                    scheduleFormant();
                  }}
                />
              </div>
              <span className="fxc__label">Formant</span>
            </div>
          </div>
          <div className="deriz__vol">
            <div className="fxc__cell">
              <div className="fxk" style={{ width: 50, height: 50 }}>
                <Knob
                  value={fx.params.volume}
                  label="Volume"
                  size={50}
                  onChange={(v) => s.updateFxParam(fx.id, "volume", v)}
                />
              </div>
              <span className="fxc__label">Vol</span>
            </div>
          </div>
          <div
            className={`deriz__stage${bufId ? " has-audio" : ""}${busy ? " is-busy" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void loadFile(f);
            }}
          >
            <canvas ref={stageRef} className="deriz__canvas" aria-label="Spektrogram IMG sample" />
            <span className="deriz__scan" aria-hidden="true" />
            {bufId && (
              <span
                style={{
                  position: "absolute",
                  top: 6,
                  left: 8,
                  zIndex: 3,
                  fontSize: 9,
                  letterSpacing: 1.5,
                  fontWeight: 700,
                  color: "rgba(255,255,255,.55)",
                  pointerEvents: "none",
                }}
              >
                IMG
              </span>
            )}
            {fBusy && (
              <span
                style={{
                  position: "absolute",
                  bottom: 6,
                  left: 8,
                  zIndex: 3,
                  fontSize: 9.5,
                  color: "#e6c86a",
                  pointerEvents: "none",
                }}
              >
                memproses formant…
              </span>
            )}
            <button className="deriz__up" onClick={() => fileRef.current?.click()}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 16 V4 M7 9 l5-5 5 5 M5 20 h14" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Upload audio
            </button>
            {bufId && (
              <div style={{ position: "absolute", inset: 0, zIndex: 2, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", pointerEvents: "none" }}>
                <strong style={{ fontSize: 12.5, color: "#e6e2ff", maxWidth: "90%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {info?.name}
                </strong>
                <span style={{ fontSize: 10.5, color: "#8a8aa0" }}>
                  {(info?.dur ?? 0).toFixed(1)}s · sample siap dimainkan
                </span>
              </div>
            )}
            <span className="deriz__glass" aria-hidden="true" />
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadFile(f);
              }}
            />
          </div>
          <div className="deriz__swapwrap">
            <button
              className="deriz__swap"
              onClick={() => {
                if (bufId) {
                  useMash.setState((st) => {
                    const copy = { ...st.voxboxBuffers };
                    delete copy[fx.id];
                    return { voxboxBuffers: copy, toast: "Sample VOXBOX dihapus" };
                  });
                } else {
                  fileRef.current?.click();
                }
              }}
            >
              {bufId ? "Hapus sample" : "Pilih file"}
            </button>
            {bufId && (
              <button
                className="deriz__swap"
                onClick={() => {
                  const st = useMash.getState();
                  const track = st.tracks.find((t) => t.id === (st.selectedTrackId ?? fx.trackId));
                  if (!track) return;
                  const buf = engine.buffers.get(bufId);
                  if (!buf) return;
                  const bars = Math.max(1, Math.min(LIMITS.bars, Math.max(1, Math.ceil(buf.duration / (60 / st.bpm) / 4))));
                  st.addClip({
                    id: "c" + Date.now(),
                    trackId: track.id,
                    kind: "audio",
                    name: info?.name?.replace(/\.[^.]+$/, "").slice(0, 18) || "Audio clip",
                    startBar: Math.min(LIMITS.bars - bars, Math.floor(st.playheadBeat / 4)),
                    lengthBars: bars,
                    bufferId: bufId,
                    flatten: false,
                    harmony: [],
                    detuneCents: 0,
                    gain: 1,
                    muted: false,
                  });
                  useMash.setState({
                    selectedClipId: st.clips[st.clips.length - 1]?.id ?? null,
                    toast: "Audio diletakkan di timeline — pilih clip lalu Datarin / Mashup",
                  });
                }}
              >
                Isi ke timeline
              </button>
            )}
          </div>
        </div>
        {bufId && (
          <div
            className="deriz__swapwrap"
            role="group"
            aria-label="Preset Harmor (hasil ekstraksi FL Studio)"
            style={{ marginTop: 10 }}
          >
            {HARMOR_PRESETS.map((p) => (
              <button
                key={p.name}
                className="deriz__swap"
                style={{ fontSize: 10, padding: "4px 9px", letterSpacing: 0.2 }}
                onClick={() => applyPreset(p)}
                title={`Formant ${p.ratio.toFixed(2)}x`}
              >
                {p.name}
              </button>
            ))}
          </div>
        )}
        {expanded && (
          <div className="voxbox__keys" role="group" aria-label="Keyboard VOXBOX" style={{ marginTop: 12, "--kh": "54px" } as React.CSSProperties}>
            <VoxMiniKeys onKey={playAt} />
          </div>
        )}
      </div>
    </div>
  );
}

function VoxMiniKeys({ onKey }: { onKey: (midi: number) => void }) {
  const octave = 2;
  const whites: { midi: number; idx: number }[] = [];
  const blacks: { midi: number; left: number }[] = [];
  const WHITE_ORDER = [0, 2, 4, 5, 7, 9, 11];
  const BLACK_OFFSET: Record<number, number> = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };
  let w = 0;
  for (let o = 0; o < 3; o++) {
    for (let i = 0; i < 7; i++) {
      const midi = 12 * (octave + o + 1) + WHITE_ORDER[i];
      whites.push({ midi, idx: w++ });
      const b = BLACK_OFFSET[WHITE_ORDER[i]];
      if (b !== undefined) blacks.push({ midi: midi + 1, left: whites[whites.length - 1].idx * 68 + 46 });
    }
  }
  void octave;
  return (
    <div className="keys" style={{ height: 54 }}>
      {whites.map((k) => (
        <button
          key={k.midi}
          className="whitekey unhighlighted pitch-visible"
          style={{ left: k.idx * 68 }}
          onPointerDown={() => onKey(k.midi)}
          aria-label={`Nada ${k.midi}`}
        >
          <span className="pitch-label">{k.midi % 12 === 0 ? `C${Math.floor(k.midi / 12) - 1}` : ""}</span>
        </button>
      ))}
      {blacks.map((k) => (
        <button
          key={k.midi}
          className="blackkey unhighlighted"
          style={{ left: k.left }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onKey(k.midi);
          }}
          aria-label="Nada hitam"
        />
      ))}
    </div>
  );
}

/* ---------------- Knob berparameter ---------------- */
function ParamKnob({
  fxId,
  param,
  min,
  max,
  label,
  fmt,
  size = 42,
}: {
  fxId: string;
  param: string;
  min: number;
  max: number;
  label: string;
  fmt?: (v: number) => string;
  size?: number;
}) {
  const s = useMash();
  const fx = s.fx.find((f) => f.id === fxId);
  if (!fx) return null;
  const v = fx.params[param] ?? min;
  const norm = (v - min) / (max - min);
  return (
    <div className="fxc__cell">
      <div className="fxk" style={{ width: size, height: size }}>
        <Knob
          value={norm}
          label={label}
          size={size}
          onChange={(nv) => {
            const raw = min + nv * (max - min);
            const rounded = raw >= 100 ? Math.round(raw) : Math.round(raw * 100) / 100;
            s.updateFxParam(fxId, param, rounded);
          }}
        />
      </div>
      <span className="fxc__label">{label}</span>
      <span className="fxk__val">{fmt ? fmt(v) : String(v)}</span>
    </div>
  );
}

const eqKeys = ["low", "lm", "mid", "hm", "high"];

/* ---------------- Kartu efek ---------------- */
function EffectCard({ fx, expanded }: { fx: FxInstance; expanded: boolean }) {
  const s = useMash();
  const meta = FX_DEFAULTS[fx.type];
  const cls =
    fx.type === "reverb"
      ? "fxc--rv"
      : fx.type === "eq"
        ? "fxc--eq"
        : fx.type === "delay"
          ? "fxc--delay"
          : fx.type === "deesser"
            ? "fxc--ds"
            : "fxc--flt";

  return (
    <div
      className={`fxc ${cls}${fx.on ? "" : " is-off"}`}
      data-kind="effect"
      data-fx={fx.type}
      style={{ "--i": 1 } as React.CSSProperties}
    >
      <div className="fxc__head">
        <h3 className="fxc__name fxc__title" onClick={() => s.setExpandedFx(expanded ? null : fx.id)}>
          {meta.label}
        </h3>
        <button
          type="button"
          role="switch"
          aria-checked={fx.on}
          aria-label={`${meta.label} nyala / mati`}
          className={`fxc__pwr${fx.on ? " is-on" : ""}`}
          onClick={() => s.updateFx(fx.id, { on: !fx.on })}
        />
        <button
          className="fxc__pop"
          aria-label={`Buka ${meta.label} di tengah layar`}
          title={`Buka ${meta.label} di tengah layar`}
          onClick={() => useMash.setState({ overlayFxId: fx.id, expandedFxId: fx.id })}
        >
          <IconExpand />
        </button>
        <button
          className="fxc__more icon-button"
          aria-label={`Opsi ${meta.label}`}
          title="Hapus efek"
          onClick={() => s.deleteFx(fx.id)}
        >
          <IconDots />
        </button>
      </div>
      {expanded && (
        <div className="fxc__body">
          {fx.type === "reverb" && (
            <div className="fxk-row fxk-row--rv">
              <ParamKnob fxId={fx.id} param="pre" min={0} max={200} label="Pre" fmt={(v) => `${Math.round(v)} ms`} size={40} />
              <ParamKnob fxId={fx.id} param="size" min={0.3} max={6} label="Size" fmt={(v) => `${v.toFixed(1)} s`} size={40} />
              <ParamKnob fxId={fx.id} param="mix" min={0} max={100} label="Mix" fmt={(v) => `${Math.round(v)}%`} size={48} />
              <ParamKnob fxId={fx.id} param="tone" min={500} max={20000} label="Tone" fmt={(v) => `${(v / 1000).toFixed(1)} kHz`} size={40} />
              <ParamKnob fxId={fx.id} param="lowcut" min={20} max={1000} label="Low Cut" fmt={(v) => `${Math.round(v)} Hz`} size={40} />
            </div>
          )}
          {fx.type === "eq" && (
            <>
              <div className="eq__bands" style={{ display: "flex", justifyContent: "space-between", padding: "2px 4px" }}>
                {[
                  ["low", "LOW", "#2f7bff", 0],
                  ["lm", "LM", "#1fb899", 1],
                  ["mid", "MID", "#f59f00", 2],
                  ["hm", "HM", "#e64980", 3],
                  ["high", "HIGH", "#a66cff", 4],
                ].map(([k, lb, c, idx]) => (
                  <button
                    key={k as string}
                    className={`eq__band${(fx.params.sel ?? 2) === idx ? " is-on" : ""}`}
                    style={{ display: "flex", alignItems: "center", gap: 5, background: "none", border: 0, color: c as string, font: "600 10.5px/1 inherit", fontFamily: "inherit", cursor: "pointer", padding: "4px 6px", borderRadius: 8, backgroundCol: undefined }}
                    onClick={() => s.updateFxParam(fx.id, "sel", idx as number)}
                  >
                    <i style={{ width: 8, height: 8, borderRadius: "50%", background: c as string }} />
                    {lb}
                  </button>
                ))}
              </div>
              <div className="fxk-row fxk-row--eq">
                <ParamKnob
                  fxId={fx.id}
                  param={eqKeys[fx.params.sel ?? 2]}
                  min={-15}
                  max={15}
                  label="Gain"
                  fmt={(v) => `${v.toFixed(1)} dB`}
                />
                <ParamKnob fxId={fx.id} param="q" min={0.3} max={4} label="Q" fmt={(v) => `Q ${v.toFixed(2)}`} />
                <ParamKnob fxId={fx.id} param="out" min={-12} max={12} label="Output" fmt={(v) => `${v.toFixed(1)} dB`} />
              </div>
            </>
          )}
          {fx.type === "filter" && (
            <div className="fxk-row fxk-row--flt">
              <ParamKnob fxId={fx.id} param="cutoff" min={40} max={20000} label="Cutoff" fmt={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`)} size={52} />
              <ParamKnob fxId={fx.id} param="reso" min={0.1} max={12} label="Reso" fmt={(v) => v.toFixed(2)} />
              <div className="fxc__cell">
                <button
                  className="fxk__toggle"
                  onClick={() => s.updateFxParam(fx.id, "type", (fx.params.type ?? 0) === 1 ? 0 : 1)}
                >
                  {(fx.params.type ?? 0) === 1 ? "HIGH PASS" : "LOW PASS"}
                </button>
              </div>
            </div>
          )}
          {fx.type === "deesser" && (
            <div className="fxk-row fxk-row--ds">
              <ParamKnob fxId={fx.id} param="freq" min={2000} max={12000} label="Freq" fmt={(v) => `${(v / 1000).toFixed(1)} kHz`} size={52} />
              <ParamKnob fxId={fx.id} param="thresh" min={-60} max={0} label="Thresh" fmt={(v) => `${Math.round(v)} dB`} size={52} />
              <ParamKnob fxId={fx.id} param="amount" min={0} max={100} label="Amount" fmt={(v) => `${Math.round(v)}%`} size={52} />
            </div>
          )}
          {fx.type === "delay" && (
            <div className="fxk-row fxk-row--delay">
              <ParamKnob fxId={fx.id} param="time" min={40} max={1200} label="Delay" fmt={(v) => `${Math.round(v)} ms`} size={52} />
              <ParamKnob fxId={fx.id} param="feedback" min={0} max={85} label="Feedback" fmt={(v) => `${Math.round(v)}%`} size={52} />
              <ParamKnob fxId={fx.id} param="drywet" min={0} max={100} label="Dry/Wet" fmt={(v) => `${Math.round(v)}%`} size={52} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Panel ---------------- */
export function FxPanel() {
  const s = useMash();
  const [addOpen, setAddOpen] = useState(false);
  const track = s.tracks.find((t) => t.id === s.selectedTrackId);
  const list = s.fx.filter((f) => f.trackId === s.selectedTrackId);
  const page = s.fxPage;

  const addable = page === "plugin" ? (["voxbox"] as const) : (["reverb", "eq", "filter", "deesser", "delay"] as const);

  const overlay = s.overlayFxId ? s.fx.find((f) => f.id === s.overlayFxId) : null;

  return (
    <aside className={`fx fx--ready${s.fxOpen ? " fx--open" : ""}`} id="fxPanel" aria-label="Panel efek">
      <button
        className="fx__toggle"
        id="fxToggle"
        type="button"
        aria-expanded={s.fxOpen}
        aria-controls="fxBody"
        aria-label={s.fxOpen ? "Tutup panel efek" : "Buka panel efek"}
        title={s.fxOpen ? "Tutup panel efek" : "Buka panel efek"}
        onClick={() => useMash.setState({ fxOpen: !s.fxOpen })}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14.5 5.5 L8 12 l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="fx__clip">
        <div className="fx__panel" id="fxBody">
          <header className="fx__head fx__item" style={{ "--i": 0 } as React.CSSProperties}>
            <h2 className="fx__title">Effects</h2>
          </header>
          <div
            className="fx__pages fx__item"
            id="fxPages"
            data-page={page}
            role="tablist"
            aria-label="Halaman panel efek"
            style={{ "--i": 1 } as React.CSSProperties}
          >
            <button
              type="button"
              role="tab"
              className="fx__page"
              id="fxPagePlugin"
              data-page="plugin"
              aria-selected={page === "plugin"}
              aria-controls="fxList"
              onClick={() => useMash.setState({ fxPage: "plugin" })}
            >
              Plugin
            </button>
            <button
              type="button"
              role="tab"
              className="fx__page"
              id="fxPageEffect"
              data-page="effect"
              aria-selected={page === "effect"}
              aria-controls="fxList"
              tabIndex={page === "plugin" ? -1 : 0}
              onClick={() => useMash.setState({ fxPage: "effect" })}
            >
              Effect
            </button>
          </div>
          <div className="fx__body">
            <div className="fx__top fx__item" style={{ "--i": 2 } as React.CSSProperties}>
              <button
                type="button"
                className="fx__add"
                id="fxAdd"
                aria-haspopup="menu"
                aria-expanded={addOpen}
                aria-label={page === "plugin" ? "Tambah plugin" : "Tambah efek"}
                title={page === "plugin" ? "Tambah plugin" : "Tambah efek"}
                onClick={() => setAddOpen(!addOpen)}
              >
                <IconPlus />
              </button>
            </div>
            <div className="fx__list" id="fxList" data-page={page}>
              {/* kartu tetap di DOM; CSS menyembunyikan halaman lain via data-page/data-kind */}
              {list.map((fx) =>
                fx.type === "voxbox" ? (
                  <VoxboxCard key={fx.id} fx={fx} expanded={s.expandedFxId === fx.id || s.overlayFxId === fx.id} />
                ) : (
                  <EffectCard key={fx.id} fx={fx} expanded={s.expandedFxId === fx.id || s.overlayFxId === fx.id} />
                )
              )}
            </div>
            {track && list.length === 0 && (
              <p className="fx__empty">
                {page === "plugin"
                  ? "Belum ada plugin. Tekan + untuk menambah VOXBOX."
                  : "Belum ada efek. Tekan + untuk menambah Reverb, EQ, Filter, De-esser, atau Delay."}
              </p>
            )}
            {!track && <p className="fx__empty">Pilih track dulu — isi panel mengikuti track yang dipilih.</p>}
          </div>
        </div>
      </div>

      {addOpen && (
        <div className="track-menu track-menu--fxadd" role="menu">
          {addable.map((t) => (
            <button
              key={t}
              className="track-menu__item"
              role="menuitem"
              onClick={() => {
                if (!track) {
                  useMash.setState({ toast: "Pilih track dulu" });
                  setAddOpen(false);
                  return;
                }
                s.addFx(t, track.id);
                setAddOpen(false);
              }}
            >
              {FX_DEFAULTS[t].label}
            </button>
          ))}
          {page === "plugin" && <p className="fx__limit">Maksimal {LIMITS.voxbox} VOXBOX per track.</p>}
        </div>
      )}

      {/* overlay tengah layar (derizov) */}
      {overlay && (
        <div className="derizov" role="dialog" aria-label={FX_DEFAULTS[overlay.type].label}>
          <button className="derizov__back" aria-label="Kembalikan ke panel" onClick={() => useMash.setState({ overlayFxId: null })} />
          <div className="derizov__win">
            {overlay.type === "voxbox" ? (
              <VoxboxCard fx={overlay} expanded />
            ) : (
              <EffectCard fx={overlay} expanded />
            )}
            <button
              className="fxc__close"
              aria-label="Tutup"
              onClick={() => useMash.setState({ overlayFxId: null })}
              style={{
                position: "absolute",
                top: 8,
                right: 8,
                width: 24,
                height: 24,
                borderRadius: "50%",
                border: 0,
                cursor: "pointer",
                display: "grid",
                placeItems: "center",
                color: "#a8a8bd",
                background: "radial-gradient(circle at 36% 28%, #2f2f3c, #17171e)",
              }}
            >
              <IconClose />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
