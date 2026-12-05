"use client";

/* Timeline: penggaris + lane + pattern (audio clip dengan waveform SVG / midi) + playhead.
   Interaksi seperti demo asli:
   - scroll native di .workspace (touch pan, wheel, shift+wheel)
   - Ctrl/Cmd + wheel  = zoom horizontal (24..3840 px/bar), anchor di kursor
   - pinch 2 jari      = zoom horizontal
   - track panel sticky kiri (CSS .tracklist) */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine } from "@/lib/mashvox/engine";
import {
  LIMITS,
  TL_ZOOM,
  TRACK_COLORS,
  type AudioClipData,
  type Clip,
  type MidiClipData,
} from "@/lib/mashvox/types";

const RULER_H = 48;
const LANE_H = 64; // sama dengan var(--lane)

/* Waveform SVG seperti demo: path fill mengikuti var(--wave-fill) */
function WavePath({ bufferId }: { bufferId: string }) {
  const points = useMemo(() => {
    const buf = engine.buffers.get(bufferId);
    if (!buf) return null;
    const d = buf.getChannelData(0);
    const W = 800;
    const step = Math.max(1, Math.floor(d.length / W));
    const pts: [number, number][] = [];
    const H = 40;
    const mid = H / 2;
    for (let x = 0; x < W; x++) {
      let min = 1;
      let max = -1;
      const off = x * step;
      for (let i = 0; i < step; i += 4) {
        const v = d[off + i] ?? 0;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      pts.push([x / W, Math.max(0.02, (max - min) * 0.92)]);
    }
    // path atas lalu bawah (fill)
    const top = pts.map(([x, a], i) => `${i === 0 ? "M" : "L"}${(x * 100).toFixed(2)} ${(mid - (a * mid)).toFixed(2)}`).join(" ");
    const bot = [...pts]
      .reverse()
      .map(([x, a], i) => `${i === 0 ? "L" : "L"}${(x * 100).toFixed(2)} ${(mid + (a * mid)).toFixed(2)}`)
      .join(" ");
    return `${top} ${bot} Z`;
  }, [bufferId]);

  if (!points) {
    return (
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 20 L100 20" stroke="rgba(255,255,255,.5)" strokeWidth="1" fill="none" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <path d={points} fill="var(--wave-fill,rgba(255,255,255,.72))" />
    </svg>
  );
}

function AudioPattern({ clip }: { clip: AudioClipData }) {
  const st = useMash((s) => s.settings);
  return (
    <>
      <div className="pattern__head">
        <span className="pattern__title">
          {clip.name}
          {clip.flatten ? " · datar" : ""}
          {clip.harmony.length ? ` · +${clip.harmony.length} harmoni` : ""}
        </span>
      </div>
      <div className="pattern__wave" data-wfm={st.wfm}>
        <WavePath bufferId={(clip.flatten && clip.procBufferId) || clip.bufferId} />
      </div>
    </>
  );
}

function MidiPattern({ clip, pxBar }: { clip: MidiClipData; pxBar: number }) {
  const pxBeat = pxBar / 4;
  return (
    <>
      <div className="pattern__head">
        <span className="pattern__title">{clip.name}</span>
      </div>
      <div className="pattern__notes" aria-hidden="true">
        <svg viewBox={`0 0 ${clip.lengthBars * 4 * pxBeat} 40`} preserveAspectRatio="none">
          {clip.notes.map((n) => {
            const y = 40 - ((n.pitch - 48) / 48) * 40;
            return (
              <rect
                key={n.id}
                x={n.start * pxBeat}
                y={Math.max(0, Math.min(37, y - 2))}
                width={Math.max(2, n.dur * pxBeat - 1)}
                height={3}
                rx={1.5}
                fill="var(--note-fill,rgba(255,255,255,.88))"
              />
            );
          })}
        </svg>
      </div>
    </>
  );
}

export function Timeline() {
  const s = useMash();
  const rootRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<HTMLElement | null>(null);
  const dragging = useRef(false);
  const clipResize = useRef<{ id: string; x0: number; bars0: number } | null>(null);
  /* drag pindah clip (kiri/kanan/antar-lane) — interaksi seperti playlist FL Studio:
     clip menempel di jari (position-based), snap ke bar SAAT JARI DILEPAS,
     auto-scroll kalau jari mendorong ke tepi layar kiri/kanan */
  const clipDrag = useRef<{
    id: string;
    x0: number;
    y0: number;
    px: number;
    py: number;
    grabOffset: number; // offset jari ke tepi kiri clip (dalam bar)
    len0: number;
    moved: boolean;
    lastEl: HTMLElement | null;
  } | null>(null);
  const dragRaf = useRef(0);
  /* trim tepi kiri clip: geser startBar, tepi kanan tetap */
  const clipTrim = useRef<{
    x0: number;
    startBar0: number;
    len0: number;
    id: string;
    patEl: HTMLElement;
  } | null>(null);
  const pinch = useRef<{
    d0: number; cx0: number; sl0: number; px0: number; on: boolean;
  } | null>(null);
  const zoomRaf = useRef(0);

  const pxBar = s.tlPxBar;
  const pxPerBeat = pxBar / 4;

  const totalBars = LIMITS.bars;
  const width = totalBars * pxBar;
  const laneCount = Math.max(s.tracks.length, 6);

  // sinkronkan CSS var --bar (grid lane) + playhead saat zoom/beat berubah
  useEffect(() => {
    document.documentElement.style.setProperty("--bar", `${pxBar}px`);
  }, [pxBar]);

  useEffect(() => {
    const el = document.getElementById("playhead");
    if (el) el.style.transform = `translateX(${s.playheadBeat * pxPerBeat}px)`;
  }, [s.playheadBeat, pxPerBeat, pxBar]);

  /* ---------- zoom (Ctrl/Cmd + wheel) dengan anchor di kursor ---------- */
  const applyZoom = useCallback(
    (next: number, anchorClientX: number) => {
      const clamped = Math.max(TL_ZOOM.min, Math.min(TL_ZOOM.max, next));
      const ws = wsRef.current;
      const tl = rootRef.current;
      if (!ws || !tl || Math.abs(clamped - useMash.getState().tlPxBar) < 0.01) return;
      const a = clamped / useMash.getState().tlPxBar;
      const tlLeft = tl.getBoundingClientRect().left;
      const off = anchorClientX - Math.max(tlLeft, 0);
      useMash.setState({ tlPxBar: clamped });
      // setelah width DOM berubah, geser scroll supaya titik anchor tetap di tempat
      cancelAnimationFrame(zoomRaf.current);
      zoomRaf.current = requestAnimationFrame(() => {
        ws.scrollLeft = Math.max(0, ws.scrollLeft + off * (a - 1));
      });
    },
    []
  );

  useEffect(() => {
    // elemen .workspace induk (scroll container) — dicari saat mount
    const ws = (rootRef.current?.closest(".workspace") as HTMLElement | null) ?? null;
    wsRef.current = ws;
    if (!ws) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return; // wheel biasa = scroll native
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const t = Math.max(-24, Math.min(24, dy));
      applyZoom(useMash.getState().tlPxBar * Math.exp(-t * 0.008), e.clientX);
    };
    ws.addEventListener("wheel", onWheel, { passive: false });
    return () => ws.removeEventListener("wheel", onWheel);
  }, [applyZoom]);

  /* ---------- pinch 2 jari = zoom ---------- */
  const dist2 = (t1: Touch, t2: Touch) =>
    Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

  useEffect(() => {
    const tl = rootRef.current;
    if (!tl) return;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const ws = wsRef.current;
      if (!ws) return;
      const [t1, t2] = [e.touches[0], e.touches[1]];
      pinch.current = {
        d0: Math.max(20, dist2(t1, t2)),
        cx0: (t1.clientX + t2.clientX) / 2,
        sl0: ws.scrollLeft,
        px0: useMash.getState().tlPxBar,
        on: false,
      };
    };
    const onMove = (e: TouchEvent) => {
      const p = pinch.current;
      if (!p || e.touches.length !== 2) return;
      e.preventDefault();
      const d = Math.max(20, dist2(e.touches[0], e.touches[1]));
      p.on = true;
      applyZoom(p.px0 * (d / p.d0), p.cx0);
    };
    const onEnd = () => {
      pinch.current = null;
    };
    tl.addEventListener("touchstart", onStart, { passive: true });
    tl.addEventListener("touchmove", onMove, { passive: false });
    tl.addEventListener("touchend", onEnd);
    tl.addEventListener("touchcancel", onEnd);
    return () => {
      tl.removeEventListener("touchstart", onStart);
      tl.removeEventListener("touchmove", onMove);
      tl.removeEventListener("touchend", onEnd);
      tl.removeEventListener("touchcancel", onEnd);
    };
  }, [applyZoom]);

  const seekFromEvent = useCallback(
    (clientX: number) => {
      const host = document.getElementById("lanes");
      if (!host) return;
      const r = host.getBoundingClientRect();
      const x = clientX - r.left;
      const beat = Math.max(0, Math.round(x / pxPerBeat));
      s.seekBeat(beat);
    },
    [pxPerBeat, s]
  );

  const onRulerDown = (e: React.PointerEvent) => {
    dragging.current = true;
    seekFromEvent(e.clientX);
    const move = (ev: PointerEvent) => {
      if (dragging.current) seekFromEvent(ev.clientX);
    };
    const up = () => {
      dragging.current = false;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const tapLane = useCallback(
    (e: React.PointerEvent, trackId: string) => {
      const host = document.getElementById("lanes");
      if (!host) return;
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const bar = Math.floor(x / pxBar);
      const hit = s.clips.find(
        (c) => c.trackId === trackId && bar >= c.startBar && bar < c.startBar + c.lengthBars
      );
      if (hit) {
        useMash.setState({ selectedClipId: hit.id, selectedTrackId: trackId, laneTap: null });
      } else {
        useMash.setState({
          laneTap: { trackId, bar: Math.min(bar, LIMITS.bars - 1) },
          selectedClipId: null,
          selectedTrackId: trackId,
        });
      }
    },
    [s.clips, pxBar]
  );

  const bars = useMemo(() => Array.from({ length: totalBars }, (_, i) => i + 1), [totalBars]);

  /* ---------- drag pindah clip: geser bebas ke kiri/kanan/antar-lane ---------- */
  const startClipDrag = (e: React.PointerEvent, c: Clip) => {
    const host = document.getElementById("lanes");
    if (!host) return;
    const hr = host.getBoundingClientRect();
    // posisi jari di dalam clip (bar) — clip jadi "menempel" di jari
    const grabOffset = Math.max(0, (e.clientX - (hr.left + c.startBar * pxBar)) / pxBar);
    clipDrag.current = {
      id: c.id,
      x0: e.clientX,
      y0: e.clientY,
      px: e.clientX,
      py: e.clientY,
      grabOffset,
      len0: c.lengthBars,
      moved: false,
      lastEl: e.currentTarget as HTMLElement,
    };
    (e.currentTarget as HTMLElement).classList.add("is-dragging");
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* noop */
    }

    const applyFromPointer = (cx: number, cy: number) => {
      const d = clipDrag.current;
      if (!d) return;
      const h = document.getElementById("lanes");
      if (!h) return;
      const r = h.getBoundingClientRect();
      const pxb = useMash.getState().tlPxBar;
      let nextBar = (cx - r.left) / pxb - d.grabOffset;
      nextBar = Math.round(nextBar * 100) / 100; // halus: snap final dilakukan saat jari dilepas
      nextBar = Math.max(0, Math.min(LIMITS.bars - d.len0, nextBar));
      const st = useMash.getState();
      const tIdx = Math.max(
        0,
        Math.min(st.tracks.length - 1, Math.floor((cy - r.top) / LANE_H))
      );
      const target = st.tracks[tIdx];
      useMash.setState((cur) => ({
        clips: cur.clips.map((x) =>
          x.id === d.id
            ? { ...x, startBar: nextBar, trackId: target?.id ?? x.trackId }
            : x
        ),
      }));
      // visual is-dragging ikut pindah lane (element bisa ke-remount)
      const el = h.querySelector(
        `[data-au-id="${d.id}"], [data-clip="${d.id}"]`
      ) as HTMLElement | null;
      if (el && el !== d.lastEl) {
        d.lastEl?.classList.remove("is-dragging");
        el.classList.add("is-dragging");
        d.lastEl = el;
      }
    };

    /* auto-scroll saat jari menekan tepi kiri/kanan workspace */
    const tick = () => {
      const d = clipDrag.current;
      const ws = wsRef.current;
      if (!d || !ws || !d.moved) {
        dragRaf.current = 0;
        return;
      }
      const r = ws.getBoundingClientRect();
      const m = 64;
      let dxs = 0;
      if (d.px - r.left < m) dxs = -Math.ceil((m - (d.px - r.left)) / 3);
      else if (r.right - d.px < m) dxs = Math.ceil((m - (r.right - d.px)) / 3);
      if (dxs) {
        const max = ws.scrollWidth - ws.clientWidth;
        const next = Math.max(0, Math.min(max, ws.scrollLeft + dxs));
        if (next !== ws.scrollLeft) {
          ws.scrollLeft = next;
          applyFromPointer(d.px, d.py);
        }
      }
      dragRaf.current = requestAnimationFrame(tick);
    };

    const move = (ev: PointerEvent) => {
      const d = clipDrag.current;
      if (!d) return;
      d.px = ev.clientX;
      d.py = ev.clientY;
      const ddx = ev.clientX - d.x0;
      const ddy = ev.clientY - d.y0;
      if (!d.moved && Math.abs(ddx) < 4 && Math.abs(ddy) < 4) return; // dead-zone: masih dianggap tap
      d.moved = true;
      applyFromPointer(ev.clientX, ev.clientY);
      if (!dragRaf.current) dragRaf.current = requestAnimationFrame(tick);
    };
    const up = () => {
      const d = clipDrag.current;
      clipDrag.current = null;
      if (dragRaf.current) {
        cancelAnimationFrame(dragRaf.current);
        dragRaf.current = 0;
      }
      d?.lastEl?.classList.remove("is-dragging");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (d?.moved) {
        // snap final ke bar saat jari dilepas (jika snap aktif) — seperti FL Studio
        useMash.setState((cur) => ({
          clips: cur.clips.map((x) => {
            if (x.id !== d.id) return x;
            if (!useMash.getState().snapOn) return x;
            const sb = Math.max(0, Math.min(LIMITS.bars - x.lengthBars, Math.round(x.startBar)));
            return sb === x.startBar ? x : { ...x, startBar: sb };
          }),
        }));
        useMash.getState().saveSnapshot();
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  /* ---------- trim tepi kiri: geser mulai clip, tepi kanan tetap ---------- */
  const startClipTrim = (e: React.PointerEvent, c: Clip) => {
    e.stopPropagation();
    e.preventDefault();
    const patEl = (e.currentTarget as HTMLElement).closest(".pattern") as HTMLElement;
    clipTrim.current = {
      id: c.id,
      x0: e.clientX,
      startBar0: c.startBar,
      len0: c.lengthBars,
      patEl,
    };
    patEl.classList.add("is-resizing");
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* noop */
    }
    const move = (ev: PointerEvent) => {
      const d = clipTrim.current;
      if (!d) return;
      let ns = d.startBar0 + (ev.clientX - d.x0) / useMash.getState().tlPxBar;
      ns = Math.round(ns * 100) / 100; // halus saat digeser, snap final saat dilepas
      const minStart = 0;
      const maxStart = d.startBar0 + d.len0 - 1; // minimal sisa 1 bar
      ns = Math.max(minStart, Math.min(maxStart, ns));
      const nlen = Math.max(1, Math.round((d.startBar0 + d.len0 - ns) * 100) / 100);
      useMash.setState((cur) => ({
        clips: cur.clips.map((x) =>
          x.id === d.id ? { ...x, startBar: ns, lengthBars: nlen } : x
        ),
      }));
    };
    const up = () => {
      const d = clipTrim.current;
      clipTrim.current = null;
      d?.patEl.classList.remove("is-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (d && useMash.getState().snapOn) {
        useMash.setState((cur) => ({
          clips: cur.clips.map((x) => {
            if (x.id !== d.id) return x;
            const sb = Math.max(0, Math.min(d.startBar0 + d.len0 - 1, Math.round(x.startBar)));
            const lb = Math.max(1, Math.round(d.startBar0 + d.len0 - sb));
            return { ...x, startBar: sb, lengthBars: lb };
          }),
        }));
      }
      useMash.getState().saveSnapshot();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  /* tarik titik putih di tepi kanan clip = ubah panjang clip (paritas demo asli) */
  const startClipResize = (e: React.PointerEvent, c: Clip) => {
    e.stopPropagation();
    e.preventDefault();
    clipResize.current = { id: c.id, x0: e.clientX, bars0: c.lengthBars };
    const patEl = (e.currentTarget as HTMLElement).closest(".pattern");
    patEl?.classList.add("is-resizing");
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* noop */
    }
    const move = (ev: PointerEvent) => {
      const r = clipResize.current;
      if (!r) return;
      const dBars = Math.round((ev.clientX - r.x0) / pxBar); // snap ke bar seperti demo
      const next = Math.max(1, Math.min(LIMITS.bars, r.bars0 + dBars));
      useMash.setState((cur) => ({
        clips: cur.clips.map((x) =>
          x.id === r.id
            ? { ...x, lengthBars: Math.min(next, LIMITS.bars - x.startBar) }
            : x
        ),
      }));
    };
    const up = () => {
      clipResize.current = null;
      patEl?.classList.remove("is-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      useMash.getState().saveSnapshot();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  // posisi toolbar pattern terpilih
  const selClip = s.clips.find((c) => c.id === s.selectedClipId);
  const selTrackIdx = selClip ? s.tracks.findIndex((t) => t.id === selClip.trackId) : -1;

  return (
    <div className="timeline" id="timeline" ref={rootRef} style={{ width }}>
      <div className="timeline-controls-header-wrapper">
        <div
          className="beatruler composition-area-beat-ruler"
          id="ruler"
          onPointerDown={onRulerDown}
          role="slider"
          aria-label="Penggaris timeline"
          aria-valuemin={0}
          aria-valuemax={totalBars * 4}
          aria-valuenow={Math.round(s.playheadBeat)}
          tabIndex={0}
        >
          <div className="beatruler-container" style={{ width, height: RULER_H }}>
            <svg width={width} height={RULER_H} className="axiscanvas" aria-label="Timeline ruler">
              {bars.map((b) => {
                const x = (b - 1) * pxBar;
                return (
                  <g key={b}>
                    <line x1={x} y1={0} x2={x} y2={RULER_H} stroke="rgba(255,255,255,.22)" strokeWidth="1" />
                    <text x={x + 5} y={16} fill="var(--muted)" fontSize="11" fontWeight="600">
                      {b}
                    </text>
                    {[1, 2, 3].map((q) => (
                      <line
                        key={q}
                        x1={x + (pxBar / 4) * q}
                        y1={RULER_H - 8}
                        x2={x + (pxBar / 4) * q}
                        y2={RULER_H}
                        stroke="rgba(255,255,255,.13)"
                        strokeWidth="1"
                      />
                    ))}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>

      <div className="lanes" id="lanes" style={{ width }}>
        {Array.from({ length: laneCount }).map((_, li) => {
          const track = s.tracks[li];
          const clips = track ? s.clips.filter((c) => c.trackId === track.id) : [];
          const color = track ? TRACK_COLORS[track.color] : "#5b3de8";
          return (
            <div
              className={`lane${li % 2 === 1 ? " alt" : ""}${track && !track.on ? " is-off" : ""}`}
              data-track={li + 1}
              style={{ "--track-color": color } as React.CSSProperties}
              key={track?.id ?? `empty-${li}`}
              onPointerDown={(e) => track && tapLane(e, track.id)}
            >
              {clips.map((c) => {
                const selected = s.selectedClipId === c.id;
                const handleInside = c.startBar + c.lengthBars >= LIMITS.bars - 1;
                return (
                  <div
                    key={c.id}
                    className={`pattern${selected ? " is-selected" : ""}${handleInside ? " handle-inside" : ""}`}
                    data-au-id={c.kind === "audio" ? c.id : undefined}
                    data-clip={c.kind === "midi" ? c.id : undefined}
                    style={{
                      left: c.startBar * pxBar,
                      width: c.lengthBars * pxBar,
                      backgroundColor: color,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      useMash.setState({ selectedClipId: c.id, selectedTrackId: c.trackId, laneTap: null });
                      startClipDrag(e, c); // geser kiri/kanan/antar-lane langsung dari clip
                    }}
                    role="button"
                    aria-label={c.name}
                  >
                    {c.kind === "audio" ? (
                      <AudioPattern clip={c} />
                    ) : (
                      <MidiPattern clip={c} pxBar={pxBar} />
                    )}
                    {selected && (
                      <div
                        className="pattern__handle pattern__handle--l"
                        title="Tarik tepi kiri untuk menggeser awal clip"
                        aria-label="Awal clip"
                        onPointerDown={(e) => startClipTrim(e, c)}
                      />
                    )}
                    {selected && (
                      <div
                        className="pattern__handle"
                        title="Tarik untuk memanjang / memendekkan clip"
                        aria-label="Panjang clip"
                        onPointerDown={(e) => startClipResize(e, c)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        <div className="playhead" id="playhead" aria-hidden="true">
          <div className="playhead-head">
            <svg width="9" height="20" viewBox="0 0 9 20">
              <path d="M0 0 L9 10 L0 20 Z" fill="currentColor" />
            </svg>
          </div>
          <div className="playhead-body" />
        </div>

        {/* toolbar pattern terpilih */}
        {selClip && selTrackIdx >= 0 && (
          <div
            className="pat-bar"
            style={{
              left: selClip.startBar * pxBar + 4,
              top: selTrackIdx * 64 + 62,
            }}
          >
            <PatBarButtons />
          </div>
        )}

        {/* tombol Add di lane kosong */}
        {s.laneTap && (
          <button
            className="lane-add"
            style={{
              left: s.laneTap.bar * pxBar + 8,
              top: s.tracks.findIndex((t) => t.id === s.laneTap!.trackId) * 64 + 9,
            }}
            aria-label="Tambah pattern di sini"
            onClick={(e) => {
              e.stopPropagation();
              const st = useMash.getState();
              const track = st.tracks.find((t) => t.id === s.laneTap!.trackId);
              if (!track) return;
              if (track.kind === "audio" && !st.clips.some((c) => c.trackId === track.id && c.kind === "audio")) {
                useMash.setState({
                  laneTap: null,
                  recOpen: true,
                  recTrackId: track.id,
                  prOpen: false,
                  toast: "Rekam dulu suaramu — clip akan muncul di lane ini",
                });
                return;
              }
              const bar = s.laneTap.bar;
              st.addClip({
                id: "c" + Date.now(),
                trackId: track.id,
                kind: track.kind === "audio" ? "audio" : "midi",
                name: track.name,
                startBar: bar,
                lengthBars: track.kind === "audio" ? 2 : Math.min(st.settings.prBars, LIMITS.bars - bar),
                ...(track.kind === "audio"
                  ? {
                      bufferId: st.clips.find((c) => c.trackId === track.id && c.kind === "audio")
                        ? (st.clips.find((c) => c.trackId === track.id && c.kind === "audio") as AudioClipData).bufferId
                        : "",
                      flatten: false,
                      harmony: [],
                      detuneCents: 0,
                      gain: 1,
                      muted: false,
                    }
                  : { notes: [] }),
              } as never);
              useMash.setState({ laneTap: null });
            }}
          >
            Add
          </button>
        )}
      </div>
    </div>
  );
}

function PatBarButtons() {
  const s = useMash();
  const [busyFlat, setBusyFlat] = useState(false);
  const [busyHarm, setBusyHarm] = useState<string | null>(null);
  const clip = s.clips.find((c) => c.id === s.selectedClipId);
  if (!clip) return null;
  const isAudio = clip.kind === "audio";

  const doFlatten = async () => {
    setBusyFlat(true);
    try {
      const { flattenClip } = await import("@/lib/mashvox/harmonizer");
      const st = useMash.getState();
      const c = clip as AudioClipData;
      const procId = await flattenClip(c.bufferId, st.settings.scale, 1);
      if (!procId) {
        useMash.setState({ toast: "Pitch tidak terdeteksi — rekaman perlu vokal yang jelas" });
      } else {
        st.updateClip(c.id, { flatten: true, procBufferId: procId, corrAuto: true } as never);
        useMash.setState({ toast: "Nada diluruskan ke scale (Datarin)" });
      }
    } finally {
      setBusyFlat(false);
    }
  };

  const doHarmonize = async (preset: string) => {
    setBusyHarm(preset);
    try {
      const { voicesFromPreset, flattenClip } = await import("@/lib/mashvox/harmonizer");
      const st = useMash.getState();
      const c = clip as AudioClipData;
      if (!c.flatten) {
        const procId = await flattenClip(c.bufferId, st.settings.scale, 1);
        if (procId) {
          st.updateClip(c.id, { flatten: true, procBufferId: procId, corrAuto: true } as never);
        }
      }
      const voices = voicesFromPreset(preset as never, true);
      st.updateClip(c.id, { harmony: voices } as never);
      useMash.setState({
        mashupOpen: false,
        toast: `Mashup ${preset}: ${voices.length} lapisan harmoni aktif`,
      });
    } finally {
      setBusyHarm(null);
    }
  };
  return (
    <>
      <button
        className="pat-btn"
        title="Salin pattern"
        onClick={() => {
          s.duplicateClip(clip.id);
          useMash.setState({ toast: "Pattern disalin" });
        }}
      >
        Copy
      </button>
      <button
        className="pat-btn"
        title="Hapus pattern"
        onClick={() => {
          s.deleteClip(clip.id);
          useMash.setState({ toast: "Pattern dihapus" });
        }}
      >
        Delete
      </button>
      <button
        className="pat-btn"
        data-act="snap"
        aria-pressed={s.snapOn}
        title="Snap ke grid"
        onClick={() => useMash.setState({ snapOn: !s.snapOn })}
      >
        <i className="pat-led" aria-hidden="true" /> Snap
      </button>
      {isAudio && (
        <>
          <button
            className="pat-btn"
            title="Datarin: luruskan nada ke scale"
            onClick={() => void doFlatten()}
            disabled={busyFlat}
            style={busyFlat ? { opacity: 0.5 } : undefined}
          >
            {busyFlat ? "…" : "Datarin"}
          </button>
          <button
            className="pat-btn"
            title="Mashup: tambah lapisan harmoni"
            aria-expanded={s.mashupOpen}
            onClick={() => useMash.setState({ mashupOpen: !s.mashupOpen })}
          >
            Mashup
          </button>
        </>
      )}
      <button
        className="pat-btn"
        title={isAudio ? "Info pitch vokal" : "Buka piano roll"}
        onClick={() => useMash.setState({ prOpen: true, recOpen: false, derizOpen: null })}
      >
        Edit
      </button>
      <button
        className="pat-btn"
        title="Opsi lainnya"
        aria-expanded={s.patMoreOpen}
        onClick={() => useMash.setState({ patMoreOpen: !s.patMoreOpen })}
      >
        More…
      </button>

      {s.mashupOpen && (
        <div className="track-menu track-menu--mashup" role="menu">
          {[
            ["unison", "Unison x3"],
            ["octaves", "Octaves"],
            ["thirds", "Thirds"],
            ["fifths", "Fifths"],
            ["choir", "Choir"],
            ["robot", "Robot"],
          ].map(([id, label]) => (
            <button
              key={id}
              className="track-menu__item"
              role="menuitem"
              disabled={busyHarm === id}
              onClick={() => void doHarmonize(id)}
            >
              {busyHarm === id ? "Memproses…" : label}
            </button>
          ))}
          <button
            className="track-menu__item"
            role="menuitem"
            onClick={() => {
              s.updateClip(clip.id, { harmony: [] } as never);
              useMash.setState({ mashupOpen: false, toast: "Harmoni dihapus" });
            }}
          >
            Hapus harmoni
          </button>
        </div>
      )}

      {s.patMoreOpen && (
        <div className="track-menu track-menu--patmore" role="menu">
          <button
            className="track-menu__item"
            role="menuitem"
            onClick={() => {
              useMash.getState().updateClip(clip.id, {
                lengthBars: Math.max(1, Math.floor(clip.lengthBars / 2)),
              } as never);
              useMash.setState({ patMoreOpen: false });
            }}
          >
            Bagi dua
          </button>
          <button
            className="track-menu__item"
            role="menuitem"
            onClick={() => {
              useMash.getState().updateClip(clip.id, {
                lengthBars: Math.min(LIMITS.bars, clip.lengthBars * 2),
              } as never);
              useMash.setState({ patMoreOpen: false });
            }}
          >
            Gandakan panjang
          </button>
          <button
            className="track-menu__item"
            role="menuitem"
            onClick={() => {
              useMash.setState({
                patMoreOpen: false,
                toast: isAudio
                  ? `${clip.name} — audio ${clip.lengthBars} bar${clip.flatten ? " · datar" : ""}${clip.harmony.length ? ` · ${clip.harmony.length} harmoni` : ""}`
                  : `${clip.name} — midi ${clip.lengthBars} bar · ${clip.notes.length} nada`,
              });
            }}
          >
            Info clip
          </button>
        </div>
      )}
    </>
  );
}
