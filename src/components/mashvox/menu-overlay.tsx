"use client";

/* Menu utama: panel geser dari kanan (mp__panel) + tombol menu 3D (menu-btn) */
import { useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { LIMITS, NOTE_NAMES } from "@/lib/mashvox/types";

const IconFolder = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M3.5 6.5 a2 2 0 0 1 2-2 h4 l2 2.5 h7 a2 2 0 0 1 2 2 v8.5 a2 2 0 0 1-2 2 h-13 a2 2 0 0 1-2-2 z" strokeLinejoin="round" />
  </svg>
);
const IconShare = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M12 15 V4 M8.5 7.5 L12 4 l3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M5 13 v5 a2 2 0 0 0 2 2 h10 a2 2 0 0 0 2-2 v-5" strokeLinecap="round" />
  </svg>
);
const IconGear = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 3 v2.4 M12 18.6 V21 M3 12 h2.4 M18.6 12 H21 M5.6 5.6 l1.7 1.7 M16.7 16.7 l1.7 1.7 M18.4 5.6 l-1.7 1.7 M7.3 16.7 l-1.7 1.7" strokeLinecap="round" />
  </svg>
);
const IconBack = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M14.5 5.5 L8 12 l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const IconClose = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M6 6 L18 18 M18 6 L6 18" strokeLinecap="round" />
  </svg>
);
const IconExpand = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
    <path d="M9 4 H4 v5 M15 4 h5 v5 M9 20 H4 v-5 M15 20 h5 v-5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function MenuOverlay() {
  const s = useMash();
  const fileRef = useRef<HTMLInputElement>(null);
  const [projName, setProjName] = useState("");
  const [holding, setHolding] = useState(false);

  const open = s.menuOpen;
  const page = s.menuPage;
  const go = (p: "home" | "project" | "export" | "settings") => useMash.setState({ menuPage: p });

  return (
    <div
      className={`mp mp--ready${open ? " mp--open" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Menu utama"
      aria-hidden={!open}
      inert={!open}
    >
      <div className="mp__panel">
        <header className="mp__head">
          {page !== "home" ? (
            <button className="mp__back" aria-label="Kembali" onClick={() => go("home")}>
              <IconBack />
            </button>
          ) : null}
          <h2 className="mp__heading">
            {page === "home"
              ? "Menu"
              : page === "project"
                ? "Project"
                : page === "export"
                  ? "Export"
                  : "Pengaturan"}
          </h2>
          <div className="mp__topbtns">
            <button
              className="icon-button"
              aria-label="Layar penuh"
              onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}
            >
              <IconExpand />
            </button>
            <button className="icon-button" aria-label="Tutup menu" onClick={() => useMash.setState({ menuOpen: false, menuPage: "home" })}>
              <IconClose />
            </button>
          </div>
        </header>

        <div className="mp__pages">
          {/* HOME */}
          <div className={`mp__page${page === "home" ? " is-in" : ""}`} data-page="home">
            <button className="mp__cat" data-go="project" onClick={() => go("project")} style={{ "--i": 0 } as React.CSSProperties}>
              <IconFolder />
              <span className="mp__cat__t">
                <b>Project</b>
                <small>Simpan &amp; buka project</small>
              </span>
            </button>
            <button className="mp__cat" data-go="export" onClick={() => go("export")} style={{ "--i": 1 } as React.CSSProperties}>
              <IconShare />
              <span className="mp__cat__t">
                <b>Export</b>
                <small>Simpan hasil jadi MP3 / WAV</small>
              </span>
            </button>
            <button className="mp__cat" data-go="settings" onClick={() => go("settings")} style={{ "--i": 2 } as React.CSSProperties}>
              <IconGear />
              <span className="mp__cat__t">
                <b>Pengaturan</b>
                <small>Preferensi aplikasi</small>
              </span>
            </button>
          </div>

          {/* PROJECT */}
          <div className={`mp__page${page === "project" ? " is-in" : ""}`} data-page="project">
            <div className="mp__card mp__item mp__save" style={{ "--i": 0 } as React.CSSProperties}>
              <button
                className={`mp__savebtn${holding ? " is-holding" : ""}`}
                aria-label="Simpan project"
                onPointerDown={() => setHolding(true)}
                onPointerUp={() => setHolding(false)}
                onPointerLeave={() => setHolding(false)}
                onClick={() => {
                  const name = projName || `Project ${new Date().toLocaleDateString("id-ID")}`;
                  s.saveProject(name);
                }}
              >
                <span>SAVE</span>
              </button>
              <p className="mp__hint">Ketuk: simpan sebagai project baru.</p>
              <input
                className="mp__name-input"
                placeholder="Nama project (opsional)"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                aria-label="Nama project"
              />
            </div>
            <div className="mp__card mp__item mp__set" style={{ "--i": 1 } as React.CSSProperties}>
              <div className="mp__row">
                <span className="mp__row__t">
                  <b>File project</b>
                  <small>Buka file .json hasil simpanan</small>
                </span>
                <button className="mp__chipbtn" onClick={() => fileRef.current?.click()}>
                  Buka .json
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    s.loadProject(await f.text());
                  }}
                />
              </div>
              {s.savedProjects.length === 0 ? (
                <p className="mp__muted">Belum ada project tersimpan.</p>
              ) : (
                <ul className="mp__saved">
                  {s.savedProjects.map((p) => (
                    <li key={p.name}>
                      <button className="mp__open" onClick={() => s.loadProject(p.json)} title="Buka project">
                        <strong>{p.name}</strong>
                        <small>{new Date(p.at).toLocaleString("id-ID")}</small>
                      </button>
                      <button
                        className="mp__saved-x"
                        aria-label={`Hapus project ${p.name}`}
                        onClick={() => {
                          const list = s.savedProjects.filter((x) => x.name !== p.name);
                          useMash.setState({ savedProjects: list });
                          try {
                            localStorage.setItem("mashvox.projects", JSON.stringify(list));
                          } catch {
                            /* noop */
                          }
                        }}
                      >
                        <IconClose />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* EXPORT */}
          <div className={`mp__page${page === "export" ? " is-in" : ""}`} data-page="export">
            <div className="mp__card mp__item mp__set" style={{ "--i": 0 } as React.CSSProperties}>
              <strong className="mp__cardtitle">Format file</strong>
              <div className="mp__seg" role="radiogroup" aria-label="Format file">
                <button
                  className={`mp__segbtn${s.exportFormat === "mp3" ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.exportFormat === "mp3"}
                  onClick={() => useMash.setState({ exportFormat: "mp3" })}
                >
                  MP3
                </button>
                <button
                  className={`mp__segbtn${s.exportFormat === "wav" ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.exportFormat === "wav"}
                  onClick={() => useMash.setState({ exportFormat: "wav" })}
                >
                  WAV
                </button>
              </div>
              <p className="mp__muted">
                {s.exportFormat === "mp3"
                  ? "MP3 192 kbps, ukuran kecil, cocok untuk dibagikan."
                  : "WAV 16-bit, kualitas penuh tanpa kompresi."}
              </p>
            </div>
            <div className="mp__card mp__item mp__set" style={{ "--i": 1 } as React.CSSProperties}>
              <button className="mp__expbtn" onClick={() => void s.exportNow()} disabled={s.exporting}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 15 V4 M8.5 7.5 L12 4 l3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M5 13 v5 a2 2 0 0 0 2 2 h10 a2 2 0 0 0 2-2 v-5" strokeLinecap="round" />
                </svg>
                {s.exporting ? "Mengexport…" : "Export Audio"}
              </button>
              <p className="mp__hint">
                Project diputar dari bar 1 sampai akhir isi timeline sambil direkam, jadi lama export
                sama dengan durasi lagu. Jangan tutup atau pindah tab.
              </p>
            </div>
            <div className="mp__card mp__item mp__set" style={{ "--i": 2 } as React.CSSProperties}>
              <strong className="mp__cardtitle">Paket Harmor asli (hasil ekstraksi FL Studio)</strong>
              <a className="mp__expbtn" href="/Harmor_Complete_Package.zip" download>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 4 v11 M8.5 11.5 L12 15 l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M5 13 v5 a2 2 0 0 0 2 2 h10 a2 2 0 0 0 2-2 v-5" strokeLinecap="round" />
                </svg>
                Download ZIP — 14 MB (610 file)
              </a>
              <p className="mp__hint">
                Harmor &amp; Edison asli diekstrak dari installer FL Studio 26.2 (NSISBI): engine DLL,
                340 preset .fst (Pad/Lead/Bass/Resynthesis tutorial), 147 timbre map .fnv, sample speech.
                Referensi untuk engine harmor Android.
              </p>
            </div>
          </div>

          {/* SETTINGS */}
          <div className={`mp__page${page === "settings" ? " is-in" : ""}`} data-page="settings">
            <div className="mp__card mp__item mp__set" style={{ "--i": 0 } as React.CSSProperties}>
              <strong className="mp__cardtitle">Theme</strong>
              <div className="mp__seg" role="radiogroup" aria-label="Theme">
                <button
                  className={`mp__segbtn${s.settings.theme === "default" ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.settings.theme === "default"}
                  data-theme="default"
                  onClick={() => s.setSettings({ theme: "default" })}
                >
                  <i className="mp__sw mp__sw--tdefault" />
                  Default
                </button>
                <button
                  className={`mp__segbtn${s.settings.theme === "jembut" ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.settings.theme === "jembut"}
                  data-theme="jembut"
                  onClick={() => s.setSettings({ theme: "jembut" })}
                >
                  <i className="mp__sw mp__sw--tjembut" />
                  Jembut
                </button>
              </div>
            </div>

            <div className="mp__card mp__item mp__set" style={{ "--i": 1 } as React.CSSProperties}>
              <strong className="mp__cardtitle">Waveform &amp; bar color</strong>
              <div className="mp__seg" role="radiogroup" aria-label="Warna waveform">
                <button
                  className={`mp__segbtn${s.settings.wfColor === "default" ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.settings.wfColor === "default"}
                  data-wf="default"
                  onClick={() => s.setSettings({ wfColor: "default" })}
                >
                  <i className="mp__sw mp__sw--default" />
                  Default
                </button>
                <button
                  className={`mp__segbtn${s.settings.wfColor === "black" ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.settings.wfColor === "black"}
                  data-wf="black"
                  onClick={() => s.setSettings({ wfColor: "black" })}
                >
                  <i className="mp__sw mp__sw--black" />
                  Black
                </button>
              </div>
            </div>

            <div className="mp__card mp__item mp__set" style={{ "--i": 2 } as React.CSSProperties}>
              <strong className="mp__cardtitle">Waveform audio clip</strong>
              <div className="mp__seg" role="radiogroup" aria-label="Bentuk waveform">
                <button
                  className={`mp__segbtn${s.settings.wfm === 1 ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.settings.wfm === 1}
                  data-wfm="1"
                  onClick={() => s.setSettings({ wfm: 1 })}
                >
                  <i className="mp__sw mp__sw--w1" />
                  1 batang
                </button>
                <button
                  className={`mp__segbtn${s.settings.wfm === 2 ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.settings.wfm === 2}
                  data-wfm="2"
                  onClick={() => s.setSettings({ wfm: 2 })}
                >
                  <i className="mp__sw mp__sw--w2" />
                  2 batang
                </button>
              </div>
            </div>

            <div className="mp__card mp__item mp__set" style={{ "--i": 3 } as React.CSSProperties}>
              <strong className="mp__cardtitle">Scale Harmonizer</strong>
              <p className="mp__muted">Nada dasar untuk Datarin &amp; harmoni mashup.</p>
              <div className="mp__scale-notes">
                {NOTE_NAMES.map((n, i) => (
                  <button
                    key={n}
                    className={s.settings.scale.root === i ? "is-on" : ""}
                    aria-pressed={s.settings.scale.root === i}
                    onClick={() => s.setSettings({ scale: { ...s.settings.scale, root: i } })}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <div className="mp__seg" role="radiogroup" aria-label="Mode scale">
                <button
                  className={`mp__segbtn${s.settings.scale.minor ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={s.settings.scale.minor}
                  data-minor
                  onClick={() => s.setSettings({ scale: { ...s.settings.scale, minor: true } })}
                >
                  Minor
                </button>
                <button
                  className={`mp__segbtn${!s.settings.scale.minor ? " is-on" : ""}`}
                  role="radio"
                  aria-checked={!s.settings.scale.minor}
                  data-major
                  onClick={() => s.setSettings({ scale: { ...s.settings.scale, minor: false } })}
                >
                  Mayor
                </button>
              </div>
            </div>

            <div className="mp__card mp__item mp__set" style={{ "--i": 4 } as React.CSSProperties}>
              <div className="mp__row">
                <span className="mp__row__t">
                  <b>Record Mode</b>
                  <small>Pilih pattern: track lain di-blur</small>
                </span>
                <button
                  className={`mp__switch${s.settings.recFocus ? " is-on" : ""}`}
                  role="switch"
                  aria-checked={s.settings.recFocus}
                  aria-label="Record Mode"
                  data-rec
                  onClick={() => s.setSettings({ recFocus: !s.settings.recFocus })}
                >
                  <i />
                </button>
              </div>
            </div>

            <div className="mp__card mp__item mp__set" style={{ "--i": 5 } as React.CSSProperties}>
              <div className="mp__row">
                <span className="mp__row__t">
                  <b>Master Loudness</b>
                  <small>Output lebih keras &amp; padat (compressor + limiter)</small>
                </span>
                <button
                  className={`mp__switch${s.settings.loudness ? " is-on" : ""}`}
                  role="switch"
                  aria-checked={s.settings.loudness}
                  aria-label="Master Loudness"
                  data-loud
                  onClick={() => s.setSettings({ loudness: !s.settings.loudness })}
                >
                  <i />
                </button>
              </div>
            </div>

            <div className="mp__card mp__item mp__set" style={{ "--i": 6 } as React.CSSProperties}>
              <div className="mp__row">
                <span className="mp__row__t">
                  <b>Grid Piano Roll</b>
                  <small>Panjang grid piano roll &amp; note mini di pattern</small>
                </span>
                <span className="mp__val">{s.settings.prBars} bar</span>
              </div>
              <div className="mp__slider-row">
                <button aria-label="Grid minus" onClick={() => s.setSettings({ prBars: Math.max(2, s.settings.prBars - 1) })}>
                  −
                </button>
                <input
                  type="range"
                  min={2}
                  max={LIMITS.bars}
                  value={s.settings.prBars}
                  className="slider"
                  aria-label="Panjang grid piano roll"
                  data-prb-range
                  style={
                    {
                      "--slider-progress": `${((s.settings.prBars - 2) / (LIMITS.bars - 2)) * 100}%`,
                    } as React.CSSProperties
                  }
                  onChange={(e) => s.setSettings({ prBars: Number(e.target.value) })}
                />
                <button aria-label="Grid plus" onClick={() => s.setSettings({ prBars: Math.min(LIMITS.bars, s.settings.prBars + 1) })}>
                  +
                </button>
              </div>
            </div>

            <div className="mp__card mp__item mp__set" data-install-card style={{ "--i": 7 } as React.CSSProperties}>
              <strong className="mp__cardtitle">Install aplikasi</strong>
              <button className="mp__expbtn" onClick={installPwa}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 4 v11 M8.5 11.5 L12 15 l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M5 19 h14" strokeLinecap="round" />
                </svg>
                Install ke layar utama
              </button>
              <p className="mp__hint">
                Pasang Mashvox seperti aplikasi biasa: ikonnya muncul di beranda dan bisa dibuka
                tanpa internet. Layak dibungkus jadi APK lewat PWABuilder / Bubblewrap.
              </p>
            </div>

            <div className="mp__card mp__item mp__set" style={{ "--i": 8 } as React.CSSProperties}>
              <strong className="mp__cardtitle">APK Android (build GitHub Actions)</strong>
              <p className="mp__hint">
                Repo ini punya workflow otomatis: setiap push, APK Android langsung di-build lewat
                Capacitor + Gradle di GitHub Actions. Buka tab Actions di repo, pilih run terbaru,
                lalu unduh artifact <b>Mashvox-APK</b> (app-debug.apk) dan install di HP.
              </p>
              <a
                className="mp__expbtn"
                href="https://github.com/dugongyete-ui/vocal-harmonizer/actions"
                target="_blank"
                rel="noreferrer"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7 v5 l3.5 2" strokeLinecap="round" />
                </svg>
                Buka GitHub Actions (download APK)
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* deferredPrompt PWA */
let deferredPrompt: BeforeInstallPromptEvent | null = null;
export function captureInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
  });
}
export async function installPwa() {
  if (!deferredPrompt) {
    useMash
      .getState()
      .setToast("Buka menu browser (⋮) lalu pilih \"Install app\" / \"Add to Home screen\".");
    return;
  }
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
