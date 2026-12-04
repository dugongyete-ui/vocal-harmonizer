"use client";

/* Panel rekam mikrofon + demo badge + pattern toolbar + piano roll mini */
import { useCallback, useEffect, useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine } from "@/lib/mashvox/engine";
import { LIMITS } from "@/lib/mashvox/types";

const MAX_MS = LIMITS.audioSec * 1000;

/* ---------------- Rekam mikrofon ---------------- */
export function RecPanel() {
  const s = useMash();
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [denied, setDenied] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);
  const startRef = useRef(0);
  const timerRef = useRef(0);

  const stopEverything = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    window.clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopEverything();
    };
  }, [stopEverything]);

  if (!s.recOpen) return null;

  const track = s.tracks.find((t) => t.id === s.recTrackId);

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = engine.ensure();
      const srcNode = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      srcNode.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 3.5));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();

      const mr = new MediaRecorder(stream);
      chunks.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size) chunks.current.push(e.data);
      };
      mr.onstop = async () => {
        const blob = new Blob(chunks.current, { type: mr.mimeType || "audio/webm" });
        const ab = await blob.arrayBuffer();
        try {
          const ctx2 = engine.ensure();
          const buf = await ctx2.decodeAudioData(ab);
          const id = "rec_" + Date.now();
          engine.buffers.set(id, buf);
          const st = useMash.getState();
          const durBars = Math.max(1, Math.min(LIMITS.bars, Math.max(1, Math.ceil(buf.duration / (60 / st.bpm) / 4))));
          st.addClip({
            id: "c" + Date.now(),
            trackId: s.recTrackId!,
            kind: "audio",
            name: `Take ${st.clips.filter((c) => c.kind === "audio").length + 1}`,
            startBar: Math.min(LIMITS.bars - durBars, Math.floor(st.playheadBeat / 4)),
            lengthBars: durBars,
            bufferId: id,
            flatten: false,
            harmony: [],
            detuneCents: 0,
            gain: 1,
            muted: false,
          });
          useMash.setState({
            toast: `Take tersimpan (${buf.duration.toFixed(1)}s) — pilih clip lalu tekan DATARIN / MASHUP`,
            recOpen: false,
            selectedClipId: st.clips[st.clips.length - 1]?.id ?? null,
          });
        } catch {
          useMash.setState({ toast: "Gagal memproses rekaman", recOpen: false });
        }
        stopEverything();
      };
      mr.start(250);
      recRef.current = mr;
      startRef.current = performance.now();
      setRecording(true);
      setElapsed(0);
      timerRef.current = window.setInterval(() => {
        const ms = performance.now() - startRef.current;
        setElapsed(ms);
        if (ms >= MAX_MS) {
          mr.stop();
          setRecording(false);
        }
      }, 100);
    } catch {
      setDenied(true);
    }
  };

  const cancel = () => {
    if (recording && recRef.current) {
      chunks.current = [];
      recRef.current.stop();
    }
    setRecording(false);
    stopEverything();
    useMash.setState({ recOpen: false });
  };

  const secs = Math.floor(elapsed / 1000);
  const timeStr = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;

  return (
    <div className="rec-panel" role="dialog" aria-modal="true" aria-label="Rekam suara">
      <div className="rec-card">
        <h3>{recording ? "Merekam…" : "Rekam suara"}</h3>
        <p className="rec-sub">
          Track: <strong>{track?.name}</strong> · maksimal {LIMITS.audioSec} detik. Setelah selesai,
          clip muncul di lane — pilih lalu tekan <strong>Datarin</strong> atau <strong>Mashup</strong>.
        </p>
        {denied ? (
          <p className="rec-sub" style={{ color: "#ff5a6e" }}>
            Akses mikrofon ditolak. Izinkan mikrofon di pengaturan browser lalu coba lagi, atau
            upload lewat plugin VOXBOX.
          </p>
        ) : (
          <>
            <div className="rec-time">{timeStr}</div>
            <div className="rec-level" aria-hidden="true">
              <i style={{ width: `${Math.round(level * 100)}%` }} />
            </div>
          </>
        )}
        <div className="rec-actions">
          <button onClick={cancel}>{recording ? "Batal" : "Tutup"}</button>
          {!recording && (
            <button className="primary" onClick={() => void start()} disabled={denied}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                <circle cx="12" cy="12" r="7" />
              </svg>
              &nbsp;Rekam
            </button>
          )}
          {recording && (
            <button className="primary" onClick={() => { recRef.current?.stop(); setRecording(false); }}>
              Stop
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- DEMO badge + info ---------------- */
export function DemoBadge() {
  const s = useMash();
  return (
    <>
      <button className="demo__badge" onClick={() => useMash.setState({ demoInfoOpen: true })}>
        DEMO <i>·</i> info
      </button>
      {s.demoInfoOpen && (
        <div className="demo__ov" role="dialog" aria-modal="true" aria-label="Info versi demo">
          <div className="demo__card">
            <h3>Versi DEMO</h3>
            <p>
              Semua fitur bisa dicoba. Yang dibatasi: {LIMITS.tracks} track, {LIMITS.voxbox} plugin
              VOXBOX, {LIMITS.bars} bar, audio clip {LIMITS.audioSec} detik. <strong>Export MP3/WAV
              dan simpan project tetap berfungsi.</strong>
            </p>
            <h4>Credits</h4>
            <p className="demo__cr">
              UI system mengikuti desain mobile-DAW dark (inspirasi Melvox demo). Engine audio:
              Web Audio API murni. Encoder MP3: lamejs (LGPL). Semua proses berjalan lokal di
              browser — tidak ada audio yang diunggah ke server.
            </p>
            <div className="demo__btns">
              <button className="demo__ok" onClick={() => useMash.setState({ demoInfoOpen: false })}>
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
