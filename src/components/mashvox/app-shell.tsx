"use client";

/* MashvoxApp — root shell: workspace + fx panel + transportbar + keyboard + overlays */
import { useEffect } from "react";
import { useMash } from "@/lib/mashvox/store";
import { engine } from "@/lib/mashvox/engine";
import { TrackPanel } from "./track-panel";
import { Timeline } from "./timeline";
import { FxPanel } from "./fx-panel";
import { TransportBar } from "./transport-bar";
import { KbdPanel } from "./kbd-panel";
import { MenuOverlay, captureInstallPrompt } from "./menu-overlay";
import { Tutorial, TutorialFab } from "./tutorial";
import { RecPanel, DemoBadge } from "./panels";
import { PianoRoll } from "./piano-roll";
import { DerizPanel } from "./deriz-panel";

const IconExpand = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
    <path d="M9 4 H4 v5 M15 4 h5 v5 M9 20 H4 v-5 M15 20 h5 v-5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export function MashvoxApp() {
  const inited = useMash((s) => s.tracks.length > 0 || s.tutorialOpen);
  const toast = useMash((s) => s.toast);
  const menuOpen = useMash((s) => s.menuOpen);
  const recFocus = useMash((s) => s.settings.recFocus);
  const tracklistOpen = useMash((s) => s.tracklistOpen);

  useEffect(() => {
    captureInstallPrompt();
    const st = useMash.getState();
    if (!inited) st.init();
    // register service worker
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    // pastikan AudioContext aktif pada interaksi pertama (kebijakan autoplay browser)
    const resumeAudio = () => {
      const ctx = engine.ctx;
      if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    };
    document.addEventListener("pointerdown", resumeAudio, true);
    document.addEventListener("keydown", resumeAudio, true);
    return () => {
      document.removeEventListener("pointerdown", resumeAudio, true);
      document.removeEventListener("keydown", resumeAudio, true);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => useMash.setState({ toast: null }), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <>
      <div className={`stage${recFocus ? " is-rec-dim" : ""}`} data-app="mashvox">
        <div className="workspace">
          <TrackPanel />
          <Timeline />
        </div>
        <FxPanel />
      </div>

      <TransportBar />
      <KbdPanel />

      {/* tombol pojok kanan atas: fullscreen, gelembung tutorial, menu */}
      <button
        className="icon-button top-actions__btn"
        style={{
          position: "fixed",
          top: "calc(env(safe-area-inset-top, 0px) + 6px)",
          right: "calc(env(safe-area-inset-right, 0px) + 54px)",
        }}
        aria-label="Layar penuh + putar landscape"
        title="Layar penuh"
        onClick={() => {
          const el = document.documentElement;
          if (document.fullscreenElement) {
            void document.exitFullscreen();
          } else {
            void el.requestFullscreen?.().catch(() => undefined);
          }
        }}
      >
        <IconExpand />
      </button>
      <TutorialFab />
      <button
        className="menu-btn"
        id="menuBtn"
        aria-label={menuOpen ? "Tutup menu" : "Buka menu"}
        title="Menu"
        onClick={() => useMash.setState({ menuOpen: !menuOpen })}
      >
        <svg className="menu-btn__ic menu-btn__ic--grid" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
        </svg>
        <svg className="menu-btn__ic menu-btn__ic--x" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          <path d="M6 6 L18 18 M18 6 L6 18" strokeLinecap="round" />
        </svg>
      </button>

      <DemoBadge />
      <MenuOverlay />
      <RecPanel />
      <PianoRoll />
      <DerizPanel />
      <Tutorial />

      {toast && (
        <div className="mash-toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
