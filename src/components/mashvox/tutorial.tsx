"use client";

/* Tutorial gelembung chat (28 langkah) gaya demo */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMash } from "@/lib/mashvox/store";

interface Step {
  title: string;
  primary?: string;
  targets?: string[];
  prefer?: string[];
  text: string;
  skip?: () => boolean;
}

const qf = (e: string) => `.trackheader-container ${e}`;

const STEPS: Step[] = [
  {
    title: "Halo, selamat datang!",
    primary: "Mulai",
    text: "Ini tutorial singkat Mashvox. Aku tunjukkan fungsi tiap menu satu per satu. Kamu bisa menutupnya kapan saja, dan membukanya lagi lewat tombol gelembung chat di pojok kanan atas.",
  },
  {
    title: "Tambahkan track",
    targets: [".addtrack"],
    prefer: ["right", "top", "bottom"],
    text: "Mulai dari sini. Ketuk untuk membuat track: Audio clip (vokal & audio), atau Supersaw untuk synth. Di versi demo dibatasi 4 track.",
  },
  {
    title: "Ikon track",
    targets: [qf(".trackheader__left-content")],
    prefer: ["right", "bottom"],
    text: "Ikon di kiri kartu track menandakan jenis track: gelombang = Audio clip (vokal), piano = Supersaw.",
  },
  {
    title: "Nama dan saklar track",
    targets: [qf(".trackheader__top-row")],
    prefer: ["right", "bottom"],
    text: "Baris atas kartu track berisi nama track (klik dua kali untuk mengganti), saklar nyala/mati, dan titik tiga untuk opsi lainnya.",
  },
  {
    title: "Mode rekam",
    targets: [qf(".trackheader__rec-mode-button")],
    prefer: ["right", "bottom"],
    text: "Tombol S adalah Mode rekam. Di track Audio clip, ketuk S untuk membuka panel rekam mikrofon (maksimal 30 detik per take).",
  },
  {
    title: "Volume track",
    targets: [qf(".trackheader__slider")],
    prefer: ["right", "bottom"],
    text: "Geser untuk mengatur volume track, dari 0 sampai 150%.",
  },
  {
    title: "Pan",
    targets: [qf(".trackheader__pan")],
    prefer: ["right", "bottom"],
    text: "Putar knob ini untuk menggeser suara ke kiri atau kanan. Ketuk dua kali untuk mengembalikannya ke tengah.",
  },
  {
    title: "Opsi track",
    targets: [".track-menu"],
    prefer: ["right", "left", "bottom"],
    text: "Titik tiga membuka opsi track: Ganti nama, Duplicate track (gandakan track beserta isinya), Delete track, dan Color untuk mengganti warna track.",
  },
  {
    title: "Lane dan pattern",
    targets: ["#lanes .lane"],
    prefer: ["bottom", "top"],
    text: "Ini lane tempat clip ditaruh. Ketuk area kosong lalu tekan Add untuk membuat pattern. Ketuk clip untuk memunculkan toolbar: Copy, Delete, Snap, Datarin / Mashup (di track audio), Edit, dan More.",
  },
  {
    title: "Datarin & Mashup",
    targets: [".pat-toolbar"],
    prefer: ["bottom", "top"],
    text: "Inilah jantung Mashvox: pilih clip vokalmu lalu tekan DATARIN untuk meluruskan semua nada ke scale, atau MASHUP untuk menambah lapisan harmoni (thirds, oktaf, choir, dan lainnya).",
  },
  {
    title: "Penggaris timeline",
    targets: ["#ruler"],
    prefer: ["bottom", "top"],
    text: "Ketuk atau seret penggaris ini untuk memindahkan playhead ke posisi mana pun di timeline.",
  },
  {
    title: "Kontrol putar",
    targets: [".transport-controls__center"],
    prefer: ["top", "bottom"],
    text: "Mundur (←), Putar/Jeda (Space), dan Maju cepat (→). Tombol keyboard komputer juga bisa dipakai.",
  },
  {
    title: "Pitch project",
    targets: ["#btnPitch"],
    prefer: ["top", "right"],
    text: "Menggeser nada seluruh project dari −12 sampai +12 semitone. Audio clip di timeline tidak ikut berubah.",
  },
  {
    title: "Metronome dan BPM",
    targets: ["#btnMetro"],
    prefer: ["top", "right"],
    text: "Tombol M membuka panel metronome: dial BPM (30–300), tombol − dan +, saklar metronome, Tap untuk menentukan tempo dengan mengetuk, dan Count-in.",
  },
  {
    title: "Opsi transport",
    targets: ["#btnMore"],
    prefer: ["top", "right"],
    text: "Titik tiga ini berisi opsi tambahan transport.",
  },
  {
    title: "Undo dan Redo",
    targets: [".transport-controls__side--right"],
    prefer: ["top", "left"],
    text: "Urungkan (Ctrl+Z) dan Ulangi (Ctrl+Shift+Z) perubahan terakhirmu.",
  },
  {
    title: "Keyboard virtual",
    targets: ["#kbdToggle"],
    prefer: ["top", "left"],
    text: "Panah ini membuka dan menutup panel bawah. Di dalamnya ada keyboard virtual: mainkan sample VOXBOX atau Supersaw lewat sentuhan atau keyboard komputer (baris Z–M dan Q–P), dengan tombol oktaf.",
  },
  {
    title: "Panel Effects",
    targets: ["#fxPanel"],
    prefer: ["bottom", "left"],
    text: "Panel di sisi kanan. Tab Plugin berisi VOXBOX (sampler vokal), tab Effect berisi efek seperti Reverb, EQ, Filter, De-esser, dan Delay. Isinya mengikuti track yang sedang dipilih.",
  },
  {
    title: "Tambah plugin atau efek",
    targets: ["#fxAdd"],
    prefer: ["bottom", "left"],
    text: "Tombol + menambahkan plugin atau efek ke track yang dipilih. Reverb untuk ruangan, EQ untuk mengimbangi nada, De-esser meredakan desis S, Delay menggema.",
  },
  {
    title: "VOXBOX",
    targets: [".fxc--voxbox"],
    prefer: ["bottom", "left"],
    text: "VOXBOX adalah sampler vokal: upload audio (atau pakai hasil rekaman), lalu mainkan ulang di nada mana pun lewat keyboard. Knob SPEED, PITCH, dan VOLUME mengatur hasilnya.",
  },
  {
    title: "Menu utama",
    targets: ["#menuBtn"],
    prefer: ["bottom", "left"],
    text: "Tombol di pojok kanan atas ini membuka tiga kategori: Project, Export, dan Pengaturan.",
  },
  {
    title: "Project",
    targets: [".mp__cat[data-go='project']"],
    prefer: ["left", "bottom"],
    text: "Simpan project ke perangkat ini dan buka lagi nanti lewat tombol SAVE dan daftar project. Bisa juga buka file .json hasil simpanan.",
  },
  {
    title: "Export",
    targets: [".mp__cat[data-go='export']"],
    prefer: ["left", "bottom"],
    text: "Pilih format MP3 atau WAV, lalu tekan Export Audio. Project diputar dari bar 1 sampai akhir isi timeline sambil direkam — export ini benar-benar berfungsi, hasilnya langsung terunduh.",
  },
  {
    title: "Pengaturan: tampilan",
    targets: [".mp__page[data-page='settings'] [data-theme]"],
    prefer: ["left", "bottom"],
    text: "Theme mengganti warna aplikasi. Waveform & bar color mengatur warna waveform. Waveform audio clip memilih bentuknya: 1 batang atau 2 batang.",
  },
  {
    title: "Scale Harmonizer",
    targets: [".mp__scale-row"],
    prefer: ["left", "bottom"],
    text: "Pilih nada dasar & mode (mayor/minor). Datarin akan mematahkan vokalmu ke scale ini, dan harmoni Thirds/Choir mengikuti scale yang sama.",
  },
  {
    title: "Record Mode & Master Loudness",
    targets: [".mp__page[data-page='settings'] [role='switch']"],
    prefer: ["left", "bottom"],
    text: "Record Mode mem-blur track lain saat kamu memilih pattern supaya fokus. Master Loudness membuat output lebih keras dan padat lewat compressor dan limiter.",
  },
  {
    title: "Install aplikasi",
    targets: ["[data-install-card]"],
    prefer: ["left", "top"],
    text: "Pasang Mashvox ke layar utama supaya terbuka seperti aplikasi biasa — dan siap dibungkus jadi APK lewat PWABuilder atau Bubblewrap.",
  },
  {
    title: "Piano roll",
    text: "Untuk track Supersaw, buka piano roll lewat tombol Edit di toolbar pattern untuk menggambar nada. Panel Velocity di bawah mengatur kekuatan tiap nada.",
  },
  {
    title: "Selesai!",
    primary: "Selesai",
    text: "Sekarang kamu sudah kenal semua menunya. Buka tutorial ini lagi kapan saja lewat tombol gelembung chat di pojok kanan atas.",
  },
];

export function Tutorial() {
  const s = useMash();
  const step = s.tutorialStep;
  const open = s.tutorialOpen;
  const bubbleRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const bubbleWrap = useRef<HTMLDivElement>(null);

  const current = STEPS[step];
  const visible = open && current;

  useLayoutEffect(() => {
    const el = bubbleWrap.current;
    if (!el) return;
    const apply = () => {
      const bubble = el.querySelector(".tut__bubble") as HTMLElement | null;
      const tail = el.querySelector(".tut__tail") as HTMLElement | null;
      const ring = el.querySelector(".tut__ring") as HTMLElement | null;
      if (!bubble) return;
      const bw = bubble.offsetWidth || 320;
      const bh = bubble.offsetHeight || 230;
      let left = window.innerWidth / 2 - bw / 2;
      let top = Math.max(12, window.innerHeight - bh - 90);
      let oy = "50%";
      let tailX = `${bw / 2}px`;
      if (current?.targets?.length) {
        const target = document.querySelector(current.targets[0]) as HTMLElement | null;
        if (target) {
          const r = target.getBoundingClientRect();
          const prefer = current.prefer ?? ["bottom"];
          let placed = false;
          for (const p of prefer) {
            if (p === "bottom" && r.bottom + bh + 24 < window.innerHeight) {
              top = r.bottom + 14;
              oy = "0%";
              placed = true;
              break;
            }
            if (p === "top" && r.top - bh - 24 > 0) {
              top = r.top - bh - 14;
              oy = "100%";
              placed = true;
              break;
            }
            if (p === "right" && r.right + bw + 24 < window.innerWidth) {
              left = r.right + 14;
              top = Math.max(10, r.top + r.height / 2 - bh / 2);
              oy = "50%";
              placed = true;
              break;
            }
            if (p === "left" && r.left - bw - 24 > 0) {
              left = r.left - bw - 14;
              top = Math.max(10, r.top + r.height / 2 - bh / 2);
              oy = "50%";
              placed = true;
              break;
            }
          }
          if (!placed) top = Math.min(r.bottom + 14, window.innerHeight - bh - 10);
          left = Math.max(10, Math.min(window.innerWidth - bw - 10, left));
          tailX = `${Math.max(12, Math.min(bw - 12, r.left + r.width / 2 - left))}px`;
          if (ring) {
            ring.style.left = `${r.left - 6}px`;
            ring.style.top = `${r.top - 6}px`;
            ring.style.width = `${r.width + 12}px`;
            ring.style.height = `${r.height + 12}px`;
            ring.style.display = "block";
          }
        } else if (ring) {
          ring.style.display = "none";
        }
      } else if (ring) {
        ring.style.display = "none";
      }
      bubble.style.left = `${left}px`;
      bubble.style.top = `${top}px`;
      bubble.style.transformOrigin = `50% ${oy}`;
      if (tail) tail.style.left = tailX;
    };
    apply();
    const id = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(id);
  }, [visible, step, current?.targets]);

  if (!visible) return null;

  const next = () => {
    if (step >= STEPS.length - 1) {
      try {
        localStorage.setItem("mashvox.tutorialSeen", "1");
      } catch {
        /* noop */
      }
      useMash.setState({ tutorialOpen: false, tutorialStep: 0 });
      return;
    }
    useMash.setState({ tutorialStep: step + 1 });
  };
  const back = () => useMash.setState({ tutorialStep: Math.max(0, step - 1) });
  const close = () => {
    try {
      localStorage.setItem("mashvox.tutorialSeen", "1");
    } catch {
      /* noop */
    }
    useMash.setState({ tutorialOpen: false });
  };

  return (
    <div className="tut" aria-live="polite" ref={bubbleWrap}>
      <div className="tut__ring" ref={ringRef} style={{ display: "none" }} />
      <div className="tut__bubble is-pop" ref={bubbleRef} role="dialog" aria-label={current.title}>
        <span className="tut__tail" style={{ top: -7 }} />
        <div className="tut__body">
          <div className="tut__meta">
            <span>
              {step + 1} / {STEPS.length}
            </span>
            <button className="tut__x" aria-label="Tutup tutorial" onClick={close}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M6 6 L18 18 M18 6 L6 18" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <h3 className="tut__title">{current.title}</h3>
          <p className="tut__text">{current.text}</p>
          <div className="tut__nav">
            {step > 0 && (
              <button className="tut__btn" onClick={back}>
                Kembali
              </button>
            )}
            <button className="tut__btn tut__btn--go" onClick={next}>
              {current.primary ?? (step >= STEPS.length - 1 ? "Selesai" : "Lanjut")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TutorialFab() {
  const s = useMash();
  return (
    <button
      className="tut-btn"
      id="tutBtn"
      aria-label={s.tutorialOpen ? "Tutup tutorial" : "Buka tutorial"}
      title="Tutorial"
      onClick={() => useMash.setState({ tutorialOpen: !s.tutorialOpen, tutorialStep: s.tutorialOpen ? s.tutorialStep : 0 })}
    >
      <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
        <path d="M12 3 C7 3 3.2 6.6 3.2 11 c0 2.4 1.1 4.5 2.9 6 -.1 1-.5 2.2-1.6 3.1 1.9.2 3.4-.4 4.4-1.1 .9.3 2 .5 3.1.5 5 0 8.8-3.6 8.8-8.5 S17 3 12 3 Z M8.5 12.6 a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6 Z m3.5 0 a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6 Z m3.5 0 a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6 Z" />
      </svg>
    </button>
  );
}
