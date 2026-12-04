"use client";

/* Track panel: daftar track + header kartu + tombol tambah track (struktur identik demo) */
import { useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";
import { TRACK_COLORS } from "@/lib/mashvox/types";
import { Knob, VolumeSlider } from "./knob";

const IconPiano = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <rect x="6" y="5" width="2.2" height="7" />
    <rect x="10.9" y="5" width="2.2" height="7" />
    <rect x="15.8" y="5" width="2.2" height="7" />
  </svg>
);

const IconWave = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="3" y="9" width="2.6" height="6" rx="1.3" />
    <rect x="7.2" y="6" width="2.6" height="12" rx="1.3" />
    <rect x="11.4" y="3" width="2.6" height="18" rx="1.3" />
    <rect x="15.6" y="7" width="2.6" height="10" rx="1.3" />
    <rect x="19.8" y="10" width="2.6" height="4" rx="1.3" />
  </svg>
);

const IconDots = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5.5" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="12" cy="18.5" r="1.7" />
  </svg>
);

const IconPlus = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
    <path d="M12 5v14M5 12h14" strokeLinecap="round" />
  </svg>
);

const IconChevL = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M14.5 5.5 L8 12 l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconClose = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M6 6 L18 18 M18 6 L6 18" strokeLinecap="round" />
  </svg>
);

const IconPencil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M4 20 l4.5-1 11-11 a2.1 2.1 0 0 0-3-3 l-11 11 z" strokeLinejoin="round" />
  </svg>
);

const IconDup = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 4 H6 a2 2 0 0 0-2 2 v10" strokeLinecap="round" />
  </svg>
);

const IconTrash = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M4 7 h16 M9 7 V5 a1 1 0 0 1 1-1 h4 a1 1 0 0 1 1 1 v2 M6.5 7 l1 13 h9 l1-13" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconChevR = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M9.5 5.5 L16 12 l-6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function TrackPanel() {
  const s = useMash();
  const listRef = useRef<HTMLDivElement>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");

  return (
    <div className="tracklist" data-testid="tracklist">
      <button
        className="panel-toggle"
        id="panelToggle"
        type="button"
        aria-expanded={s.tracklistOpen}
        aria-label={s.tracklistOpen ? "Tutup panel track" : "Buka panel track"}
        title={s.tracklistOpen ? "Tutup panel track" : "Buka panel track"}
        onClick={() => useMash.setState({ tracklistOpen: !s.tracklistOpen })}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          {s.tracklistOpen ? (
            <path d="M14.5 5.5 L8 12 l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M9.5 5.5 L16 12 l-6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
      </button>

      <section className="headers" aria-label="Daftar Track">
        <div className="headers-list" ref={listRef}>
          {s.tracks.map((t, i) => {
            const selected = s.selectedTrackId === t.id;
            const color = TRACK_COLORS[t.color] ?? TRACK_COLORS.purple;
            return (
              <div className="trackheader-container" data-track={i + 1} key={t.id}>
                <div
                  className={`trackheader${selected ? " trackheader--selected" : ""}${
                    i === 0 ? " trackheader--first" : ""
                  }`}
                  onClick={() => useMash.setState({ selectedTrackId: t.id })}
                >
                  <div className="trackheader__border-left" style={{ background: color }} />
                  <div className="trackheader-inner">
                    <button
                      title={t.kind === "deriz" ? "Buka plugin DERIZ" : "Tampilkan instrumen"}
                      className="trackheader__left-content btn-naked"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (t.kind === "deriz") {
                          useMash.setState({ derizOpen: t.id, selectedTrackId: t.id, prOpen: false, recOpen: false });
                        } else {
                          useMash.setState({ tracklistOpen: false, selectedTrackId: t.id });
                        }
                      }}
                    >
                      <span
                        className="trackheader__instrument-button"
                        style={{ background: color }}
                      >
                        <span className="app-icon">
                          {t.kind === "audio" ? <IconWave /> : <IconPiano />}
                        </span>
                      </span>
                    </button>
                    <div className="trackheader__content-rows">
                      <div className="trackheader__top-row">
                        <div className="trackheader__track-name">
                          {renameId === t.id ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                s.renameTrack(t.id, renameVal || t.name);
                                setRenameId(null);
                              }}
                            >
                              <input
                                autoFocus
                                className="trackheader__track-name-button btn-plain"
                                value={renameVal}
                                onChange={(e) => setRenameVal(e.target.value)}
                                onBlur={() => {
                                  s.renameTrack(t.id, renameVal || t.name);
                                  setRenameId(null);
                                }}
                                style={{
                                  width: "100%",
                                  background: "transparent",
                                  border: 0,
                                  outline: "1px solid var(--accent)",
                                  borderRadius: 6,
                                  padding: "2px 6px",
                                  color: "var(--text)",
                                  font: "inherit",
                                }}
                              />
                            </form>
                          ) : (
                            <button
                              title={t.name}
                              className="trackheader__track-name-button btn-plain"
                              onDoubleClick={() => {
                                setRenameId(t.id);
                                setRenameVal(t.name);
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span id={`track-name-${i + 1}`}>{t.name}</span>
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={t.on}
                          aria-label="Track nyala / mati"
                          title="Track nyala / mati"
                          className={`trackheader__pwr${t.on ? " is-on" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            s.updateTrack(t.id, { on: !t.on });
                          }}
                        />
                        <button
                          title="Opsi track…"
                          aria-haspopup="menu"
                          aria-expanded={s.trackMenuTrackId === t.id}
                          className="icon-button trackheader__more-options"
                          onClick={(e) => {
                            e.stopPropagation();
                            useMash.setState({
                              trackMenuTrackId: s.trackMenuTrackId === t.id ? null : t.id,
                              trackMenuColorOpen: false,
                            });
                          }}
                        >
                          <span className="app-icon" style={{ width: 16, height: 16 }}>
                            <IconDots />
                          </span>
                        </button>
                      </div>
                      <div className="trackheader__bottom-row">
                        <div className="trackheader__bottom-row-inner">
                          <button
                            role="switch"
                            aria-checked={t.recMode}
                            aria-label="Mode rekam"
                            title={t.kind === "audio" ? "Mode rekam (buka panel rekam)" : t.kind === "deriz" ? "Buka plugin DERIZ" : "Mode rekam"}
                            className={`trackheader__rec-mode-button btn-naked${t.recMode ? " is-on" : ""}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (t.kind === "audio") {
                                useMash.setState({ recOpen: true, recTrackId: t.id, selectedTrackId: t.id, prOpen: false, derizOpen: null });
                              } else if (t.kind === "deriz") {
                                useMash.setState({ derizOpen: t.id, selectedTrackId: t.id, prOpen: false, recOpen: false });
                              } else {
                                s.updateTrack(t.id, { recMode: !t.recMode });
                              }
                            }}
                          >
                            S
                          </button>
                          <VolumeSlider
                            value={t.volume}
                            label={`Volume, ${t.name}`}
                            onChange={(v) => s.updateTrack(t.id, { volume: v })}
                          />
                          <div className="trackheader__pan">
                            <div className="knob mini">
                              <Knob
                                value={t.pan}
                                size={28}
                                label="Pan"
                                ariaText={`Pan ${Math.round((t.pan * 2 - 1) * 100)}`}
                                onChange={(v) => s.updateTrack(t.id, { pan: v })}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="trackmeter" aria-hidden="true">
                    <i className="trackmeter__bar">
                      <b />
                      <s />
                    </i>
                    <i className="trackmeter__bar">
                      <b />
                      <s />
                    </i>
                  </div>
                  <div role="separator" className="trackheader-separator" />
                </div>

                {/* Track options menu — di luar .trackheader (yang overflow:hidden) */}
                {s.trackMenuTrackId === t.id && (
                  <div className="track-menu track-menu--inline" role="menu" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="track-menu__item"
                      role="menuitem"
                      onClick={() => {
                        setRenameId(t.id);
                        setRenameVal(t.name);
                        useMash.setState({ trackMenuTrackId: null });
                      }}
                    >
                      <span className="track-menu__ico">
                        <IconPencil />
                      </span>
                      Ganti nama track
                    </button>
                    <button
                      className="track-menu__item"
                      role="menuitem"
                      onClick={() => {
                        s.duplicateTrack(t.id);
                        useMash.setState({ trackMenuTrackId: null });
                      }}
                    >
                      <span className="track-menu__ico">
                        <IconDup />
                      </span>
                      Duplicate track
                    </button>
                    <button
                      className="track-menu__item"
                      role="menuitem"
                      onClick={() => {
                        s.deleteTrack(t.id);
                      }}
                    >
                      <span className="track-menu__ico">
                        <IconTrash />
                      </span>
                      Delete track
                    </button>
                    <button
                      className="track-menu__item"
                      role="menuitem"
                      aria-expanded={s.trackMenuColorOpen}
                      onClick={() =>
                        useMash.setState({ trackMenuColorOpen: !s.trackMenuColorOpen })
                      }
                    >
                      <span className="track-menu__dot" style={{ background: color }} />
                      Color
                      <span className="track-menu__chev">
                        {s.trackMenuColorOpen ? <IconChevL /> : <IconChevR />}
                      </span>
                    </button>
                    {s.trackMenuColorOpen && (
                      <div className="track-menu__swatches">
                        {Object.entries(TRACK_COLORS).map(([key, c], ci) => (
                          <button
                            key={key}
                            aria-label={`Warna ${key}`}
                            className={`track-menu__swatch${t.color === key ? " is-on" : ""}`}
                            style={{ background: c, "--i": ci } as React.CSSProperties}
                            onClick={() => {
                              s.updateTrack(t.id, { color: key });
                              useMash.setState({ trackMenuTrackId: null, trackMenuColorOpen: false });
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="addtrack-wrap" style={{ position: "relative" }}>
          <button
            className="addtrack"
            aria-expanded={s.addTrackOpen}
            aria-haspopup="menu"
            onClick={() => useMash.setState({ addTrackOpen: !s.addTrackOpen })}
          >
            <span className="app-icon" style={{ width: 14, height: 14 }}>
              {s.addTrackOpen ? <IconClose /> : <IconPlus />}
            </span>
            <span>Tambahkan track</span>
          </button>
          {s.addTrackOpen && (
            <div className="track-menu track-menu--add" role="menu">
              <button
                className="track-menu__item"
                role="menuitem"
                onClick={() => s.addTrack("audio")}
              >
                Audio clip
              </button>
              <button
                className="track-menu__item"
                role="menuitem"
                onClick={() => s.addTrack("supersaw")}
              >
                Supersaw
              </button>
              <button
                className="track-menu__item"
                role="menuitem"
                onClick={() => s.addTrack("deriz")}
              >
                DERIZ
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
