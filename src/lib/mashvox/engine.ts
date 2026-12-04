/* Mashvox audio engine: Web Audio graph + transport + export.
   Semua proses jalan lokal di browser, tidak ada upload ke server. */
import type { Clip, FxInstance, MashSettings, Track } from "./types";
import { encodeWav } from "./wav";

export type EngineClip = Clip;

interface TrackNodes {
  input: GainNode;
  gain: GainNode;
  panner: StereoPannerNode;
  tail: GainNode; // output of fx chain (or input if none)
  fxNodes: Map<string, { in: AudioNode; out: AudioNode; cleanup?: () => void }>;
}

export interface ActiveVoice {
  stop: (when?: number) => void;
}

/* Nada ditahan (note-on): bersuara TERUS selama ditekan, berhenti saat release() (note-off).
   Dipakai keyboard virtual & tuts piano roll supaya bunyi sustain seperti piano asli. */
export interface HeldVoice {
  release: () => void;
}

export class MashvoxEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  limiter!: DynamicsCompressorNode;
  comp!: DynamicsCompressorNode;
  tracks = new Map<string, TrackNodes>();
  buffers = new Map<string, AudioBuffer>();
  settings: MashSettings | null = null;

  // transport
  playing = false;
  startCtxTime = 0;
  startOffsetBeats = 0;
  bpm = 120;
  private schedTimer: number | null = null;
  private schedUntilBeats = 0;
  private scheduled = new Set<ActiveVoice>();
  private startedAudio = new Set<string>(); // clip audio yang sudah dinyalakan pada sesi play ini
  onPlayhead: ((beats: number) => void) | null = null;
  onBeat: ((beat: number) => void) | null = null;

  // callbacks supplied by app
  getClips: () => Clip[] = () => [];
  getTracks: () => Track[] = () => [];
  getFx: () => FxInstance[] = () => [];
  getSettings: () => MashSettings | null = () => null;
  getMidiHandler: () => ((pitch: number, dur: number, vel: number, trackId: string) => void) | null =
    () => null;

  ensure(): AudioContext {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AC({ latencyHint: "interactive" });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -18;
      this.comp.ratio.value = 4;
      this.comp.attack.value = 0.004;
      this.comp.release.value = 0.18;
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -2;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.001;
      this.limiter.release.value = 0.08;
      this.master.connect(this.comp);
      this.comp.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  setLoudness(on: boolean) {
    this.ensure();
    try {
      this.comp.threshold.value = on ? -18 : 0;
      this.comp.ratio.value = on ? 4 : 1;
      this.limiter.threshold.value = on ? -2 : 0;
      this.limiter.ratio.value = on ? 20 : 1;
    } catch {
      /* noop */
    }
  }

  setPitchProject(semis: number) {
    // pitch project affects MIDI synth notes only (audio clips unaffected, like demo)
    this._pitchProject = semis;
  }
  private _pitchProject = 0;

  ensureTrack(track: Track): TrackNodes {
    const ctx = this.ensure();
    let tn = this.tracks.get(track.id);
    if (!tn) {
      const input = ctx.createGain();
      const gain = ctx.createGain();
      const panner = ctx.createStereoPanner();
      const tail = ctx.createGain();
      gain.gain.value = track.volume / 100;
      panner.pan.value = track.pan * 2 - 1;
      input.connect(gain);
      gain.connect(panner);
      panner.connect(tail);
      tail.connect(this.master);
      tn = { input, gain, panner, tail, fxNodes: new Map() };
      this.tracks.set(track.id, tn);
    }
    tn.gain.gain.value = track.on ? track.volume / 100 : 0;
    tn.panner.pan.value = track.pan * 2 - 1;
    return tn;
  }

  removeTrack(id: string) {
    const tn = this.tracks.get(id);
    if (!tn) return;
    try {
      tn.tail.disconnect();
      tn.input.disconnect();
    } catch {
      /* noop */
    }
    this.tracks.delete(id);
  }

  /* ---------------- Effects ---------------- */

  private makeImpulse(seconds: number): AudioBuffer {
    const ctx = this.ensure();
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const imp = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = imp.getChannelData(c);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
    }
    return imp;
  }

  buildFx(fx: FxInstance, tn: TrackNodes) {
    const ctx = this.ensure();
    // disconnect existing chain
    this.disconnectFx(fx.id, tn);
    if (!fx.on) {
      // pass-through
      tn.gain.disconnect();
      tn.gain.connect(tn.panner);
      return;
    }
    tn.gain.disconnect();
    let inNode: AudioNode = tn.gain;
    const cleanup: (() => void)[] = [];
    const mk = (p: Record<string, number>, build: () => { in: AudioNode; out: AudioNode; cleanup?: () => void }) => {
      const { in: i, out: o, cleanup: c } = build();
      inNode.connect(i);
      inNode = o;
      if (c) cleanup.push(c);
    };

    switch (fx.type) {
      case "reverb": {
        mk(fx.params, () => {
          const pre = ctx.createDelay(0.5);
          pre.delayTime.value = (fx.params.pre ?? 0) / 1000;
          const conv = ctx.createConvolver();
          conv.buffer = this.makeImpulse(fx.params.size ?? 2.2);
          const tone = ctx.createBiquadFilter();
          tone.type = "lowpass";
          tone.frequency.value = fx.params.tone ?? 20000;
          const cut = ctx.createBiquadFilter();
          cut.type = "highpass";
          cut.frequency.value = fx.params.lowcut ?? 20;
          const wet = ctx.createGain();
          wet.gain.value = (fx.params.mix ?? 30) / 100;
          const dry = ctx.createGain();
          dry.gain.value = 1;
          inNode?.connect?.(pre);
          pre.connect(conv);
          conv.connect(tone);
          tone.connect(cut);
          cut.connect(wet);
          const input = inNode;
          input.connect(dry);
          return { in: input as AudioNode, out: wet, cleanup: undefined };
        });
        break;
      }
      case "eq": {
        mk(fx.params, () => {
          const freqs = [80, 250, 1000, 3500, 10000];
          const keys = ["low", "lm", "mid", "hm", "high"];
          let first: AudioNode | null = null;
          let prev: AudioNode | null = null;
          keys.forEach((k, i) => {
            const f = ctx.createBiquadFilter();
            f.type = i === 0 ? "lowshelf" : i === 4 ? "highshelf" : "peaking";
            f.frequency.value = freqs[i];
            f.Q.value = fx.params.q ?? 0.8;
            f.gain.value = fx.params[k] ?? 0;
            if (prev) prev.connect(f);
            else first = f;
            prev = f;
          });
          const outg = ctx.createGain();
          outg.gain.value = Math.pow(10, (fx.params.out ?? 0) / 20);
          prev!.connect(outg);
          return { in: first as AudioNode, out: outg };
        });
        break;
      }
      case "filter": {
        mk(fx.params, () => {
          const f = ctx.createBiquadFilter();
          f.type = (fx.params.type ?? 0) === 1 ? "highpass" : "lowpass";
          f.frequency.value = fx.params.cutoff ?? 20000;
          f.Q.value = fx.params.reso ?? 0.7;
          return { in: f, out: f };
        });
        break;
      }
      case "deesser": {
        mk(fx.params, () => {
          const split = ctx.createGain();
          const band = ctx.createBiquadFilter();
          band.type = "bandpass";
          band.frequency.value = fx.params.freq ?? 6000;
          band.Q.value = 2.5;
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = fx.params.thresh ?? -30;
          comp.ratio.value = 1 + ((fx.params.amount ?? 50) / 100) * 11;
          comp.attack.value = 0.001;
          comp.release.value = 0.05;
          const wetg = ctx.createGain();
          const dryg = ctx.createGain();
          dryg.gain.value = 1;
          split.connect(dryg);
          split.connect(band);
          band.connect(comp);
          comp.connect(wetg);
          const sum = ctx.createGain();
          dryg.connect(sum);
          wetg.connect(sum);
          return { in: split, out: sum };
        });
        break;
      }
      case "delay": {
        mk(fx.params, () => {
          const dl = ctx.createDelay(4);
          dl.delayTime.value = (fx.params.time ?? 300) / 1000;
          const fb = ctx.createGain();
          fb.gain.value = (fx.params.feedback ?? 30) / 100;
          const tone = ctx.createBiquadFilter();
          tone.type = "lowpass";
          tone.frequency.value = 4500;
          const wet = ctx.createGain();
          wet.gain.value = (fx.params.drywet ?? 30) / 100;
          const dry = ctx.createGain();
          dry.gain.value = 1;
          const sum = ctx.createGain();
          const input = inNode;
          input.connect(dry);
          dry.connect(sum);
          input.connect(dl);
          dl.connect(tone);
          tone.connect(fb);
          fb.connect(dl);
          tone.connect(wet);
          wet.connect(sum);
          return { in: input as AudioNode, out: sum };
        });
        break;
      }
      default:
        break;
    }
    inNode.connect(tn.panner);
    tn.fxNodes.set(fx.id, {
      in: tn.gain,
      out: tn.panner,
      cleanup: () => cleanup.forEach((f) => f()),
    });
  }

  rebuildFxForTrack(trackId: string, list: FxInstance[]) {
    const tn = this.ensureTrack(this.getTracks().find((t) => t.id === trackId)!);
    const mine = list.filter((f) => f.trackId === trackId);
    // rebuild full chain in list order
    tn.gain.disconnect();
    try {
      tn.panner.disconnect();
    } catch {
      /* noop */
    }
    tn.panner.connect(tn.tail);
    let node: AudioNode = tn.gain;
    for (const fx of mine) {
      if (!fx.on) continue;
      const chain = this.makeFxChain(fx);
      node.connect(chain.in);
      node = chain.out;
    }
    node.connect(tn.panner);
  }

  private makeFxChain(fx: FxInstance): { in: AudioNode; out: AudioNode } {
    const ctx = this.ensure();
    switch (fx.type) {
      case "reverb": {
        const pre = ctx.createDelay(0.5);
        pre.delayTime.value = (fx.params.pre ?? 0) / 1000;
        const conv = ctx.createConvolver();
        conv.buffer = this.makeImpulse(fx.params.size ?? 2.2);
        const tone = ctx.createBiquadFilter();
        tone.type = "lowpass";
        tone.frequency.value = fx.params.tone ?? 20000;
        const cut = ctx.createBiquadFilter();
        cut.type = "highpass";
        cut.frequency.value = fx.params.lowcut ?? 20;
        const wet = ctx.createGain();
        wet.gain.value = (fx.params.mix ?? 30) / 100;
        const dry = ctx.createGain();
        dry.gain.value = 1;
        const sum = ctx.createGain();
        pre.connect(conv);
        conv.connect(tone);
        tone.connect(cut);
        cut.connect(wet);
        wet.connect(sum);
        return { in: dry, out: sum };
      }
      case "eq": {
        const freqs = [80, 250, 1000, 3500, 10000];
        const keys = ["low", "lm", "mid", "hm", "high"];
        const filters = keys.map((k, i) => {
          const f = ctx.createBiquadFilter();
          f.type = i === 0 ? "lowshelf" : i === 4 ? "highshelf" : "peaking";
          f.frequency.value = freqs[i];
          f.Q.value = fx.params.q ?? 0.8;
          f.gain.value = fx.params[k] ?? 0;
          return f;
        });
        for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);
        const outg = ctx.createGain();
        outg.gain.value = Math.pow(10, (fx.params.out ?? 0) / 20);
        filters[filters.length - 1].connect(outg);
        return { in: filters[0], out: outg };
      }
      case "filter": {
        const f = ctx.createBiquadFilter();
        f.type = (fx.params.type ?? 0) === 1 ? "highpass" : "lowpass";
        f.frequency.value = fx.params.cutoff ?? 20000;
        f.Q.value = fx.params.reso ?? 0.7;
        return { in: f, out: f };
      }
      case "deesser": {
        const split = ctx.createGain();
        const band = ctx.createBiquadFilter();
        band.type = "bandpass";
        band.frequency.value = fx.params.freq ?? 6000;
        band.Q.value = 2.5;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = fx.params.thresh ?? -30;
        comp.ratio.value = 1 + ((fx.params.amount ?? 50) / 100) * 11;
        comp.attack.value = 0.001;
        comp.release.value = 0.05;
        const dryg = ctx.createGain();
        const sum = ctx.createGain();
        split.connect(dryg);
        dryg.connect(sum);
        split.connect(band);
        band.connect(comp);
        comp.connect(sum);
        return { in: split, out: sum };
      }
      case "delay": {
        const dl = ctx.createDelay(4);
        dl.delayTime.value = (fx.params.time ?? 300) / 1000;
        const fb = ctx.createGain();
        fb.gain.value = (fx.params.feedback ?? 30) / 100;
        const tone = ctx.createBiquadFilter();
        tone.type = "lowpass";
        tone.frequency.value = 4500;
        const wet = ctx.createGain();
        wet.gain.value = (fx.params.drywet ?? 30) / 100;
        const sum = ctx.createGain();
        dl.connect(tone);
        tone.connect(fb);
        fb.connect(dl);
        tone.connect(wet);
        wet.connect(sum);
        return { in: dl, out: sum };
      }
      default:
        return { in: this.master, out: this.master };
    }
  }

  disconnectFx(_id: string, _tn: TrackNodes) {
    /* chains are rebuilt wholesale */
  }

  /* ---------------- Playback ---------------- */

  playNoteAt(
    trackId: string,
    bufferId: string,
    when: number,
    semis: number,
    gainMul = 1,
    pan = 0.5,
    durSec?: number
  ): ActiveVoice {
    const ctx = this.ensure();
    const buf = this.buffers.get(bufferId);
    const tn = this.tracks.get(trackId);
    if (!buf || !tn) return { stop: () => undefined };
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2, semis / 12);
    const g = ctx.createGain();
    g.gain.value = gainMul;
    const p = ctx.createStereoPanner();
    p.pan.value = pan * 2 - 1;
    src.connect(g);
    g.connect(p);
    p.connect(tn.input);
    const t = when ?? ctx.currentTime;
    src.start(t);
    const stop = (w?: number) => {
      try {
        src.stop(w ?? ctx.currentTime);
      } catch {
        /* noop */
      }
    };
    src.onended = () => {
      try {
        g.disconnect();
        p.disconnect();
      } catch {
        /* noop */
      }
    };
    if (durSec) src.stop(t + durSec);
    return { stop };
  }

  playSynthNote(
    trackId: string,
    pitch: number,
    when: number,
    dur: number,
    vel = 0.8
  ): ActiveVoice {
    const ctx = this.ensure();
    const tn = this.tracks.get(trackId);
    if (!tn) return { stop: () => undefined };
    const freq = 440 * Math.pow(2, (pitch + this._pitchProject - 69) / 12);
    const t = when ?? ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vel * 0.28), t + 0.02);
    g.gain.setValueAtTime(Math.max(0.001, vel * 0.28), t + Math.max(0.03, dur - 0.08));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 6200;
    filter.Q.value = 0.8;
    const pan = ctx.createStereoPanner();
    pan.pan.value = 0;
    g.connect(filter);
    filter.connect(pan);
    pan.connect(tn.input);
    const oscs: OscillatorNode[] = [];
    const detunes = [-14, -9, -5, 0, 5, 9, 14];
    for (const dt of detunes) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = freq;
      o.detune.value = dt;
      const og = ctx.createGain();
      og.gain.value = 0.18;
      o.connect(og);
      og.connect(g);
      o.start(t);
      o.stop(t + dur + 0.05);
      oscs.push(o);
    }
    oscs[0].onended = () => {
      try {
        g.disconnect();
        filter.disconnect();
        pan.disconnect();
      } catch {
        /* noop */
      }
    };
    return { stop: () => oscs.forEach((o) => { try { o.stop(); } catch { /* noop */ } }) };
  }

  /* ---------- Nada ditahan (sustain): bersuara terus sampai release / batas wajar ---------- */

  /** Synth Supersaw sustain: bunyi terus selama ditahan, berhenti mulus saat release. */
  playSynthNoteHold(trackId: string, pitch: number, vel = 0.8): HeldVoice {
    const ctx = this.ensure();
    const tn = this.tracks.get(trackId);
    if (!tn) return { release: () => undefined };
    const freq = 440 * Math.pow(2, (pitch + this._pitchProject - 69) / 12);
    const t = ctx.currentTime;
    const level = Math.max(0.001, vel * 0.28);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.02);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 6200;
    filter.Q.value = 0.8;
    const pan = ctx.createStereoPanner();
    pan.pan.value = 0;
    g.connect(filter);
    filter.connect(pan);
    pan.connect(tn.input);
    const oscs: OscillatorNode[] = [];
    const detunes = [-14, -9, -5, 0, 5, 9, 14];
    for (const dt of detunes) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = freq;
      o.detune.value = dt;
      const og = ctx.createGain();
      og.gain.value = 0.18;
      o.connect(og);
      og.connect(g);
      o.start(t);
      oscs.push(o);
    }
    let released = false;
    let guard = 0;
    const cleanup = () => {
      if (guard) window.clearTimeout(guard);
      try {
        g.disconnect();
        filter.disconnect();
        pan.disconnect();
      } catch {
        /* noop */
      }
    };
    oscs[0].onended = cleanup;
    const voice: HeldVoice = {
      release: () => {
        if (released) return;
        released = true;
        const now = ctx.currentTime;
        try {
          g.gain.cancelScheduledValues(now);
          g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        } catch {
          /* noop */
        }
        oscs.forEach((o) => {
          try {
            o.stop(now + 0.2);
          } catch {
            /* noop */
          }
        });
      },
    };
    /* pengaman: bila pointerup hilang, lepas otomatis (batas wajar 20 detik) */
    guard = window.setTimeout(() => voice.release(), 20000);
    return voice;
  }

  /** Sample DERIZ sustain: sample di-LOOP selama ditahan, fade out saat release. */
  playSampleNoteHold(trackId: string, pitch: number, vel = 0.8): HeldVoice {
    const ctx = this.ensure();
    const track = this.getTracks().find((t) => t.id === trackId);
    const tn = this.tracks.get(trackId);
    if (!track || !tn) return { release: () => undefined };
    const bufId = track.derizBufId;
    const buf = bufId ? this.buffers.get(bufId) : null;
    if (!buf) return this.playSynthNoteHold(trackId, pitch, Math.max(0.12, vel * 0.35));
    const base = track.derizBase ?? 60;
    const speed = Math.max(0.25, Math.min(4, track.derizSpeed ?? 1));
    const semis = track.derizPitch ?? 0;
    const rate =
      Math.pow(2, (pitch - base) / 12) * speed * Math.pow(2, (semis + this._pitchProject) / 12);
    const vol = Math.max(0, Math.min(1.5, track.derizVol ?? 0.8));
    const peak = Math.max(0.001, vel * vol * 0.9);
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true; // sustain: ulangi sample selama ditahan
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    src.connect(g);
    g.connect(tn.input);
    src.start(t);
    let released = false;
    let guard = 0;
    src.onended = () => {
      if (guard) window.clearTimeout(guard);
      try {
        g.disconnect();
      } catch {
        /* noop */
      }
    };
    const voice: HeldVoice = {
      release: () => {
        if (released) return;
        released = true;
        const now = ctx.currentTime;
        try {
          g.gain.cancelScheduledValues(now);
          g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        } catch {
          /* noop */
        }
        try {
          src.stop(now + 0.18);
        } catch {
          /* noop */
        }
      },
    };
    guard = window.setTimeout(() => voice.release(), 15000);
    return voice;
  }

  /** Buffer vokal/VOXBOX sustain: buffer berbunyi sampai habis natural (batas wajar),
      dilepas lebih awal = berhenti dengan fade pendek. */
  playBufferNoteHold(
    trackId: string,
    bufferId: string,
    semis: number,
    gainMul = 1,
    pan = 0.5
  ): HeldVoice {
    const ctx = this.ensure();
    const buf = this.buffers.get(bufferId);
    const tn = this.tracks.get(trackId);
    if (!buf || !tn) return { release: () => undefined };
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2, semis / 12);
    const g = ctx.createGain();
    g.gain.value = gainMul;
    const p = ctx.createStereoPanner();
    p.pan.value = pan * 2 - 1;
    src.connect(g);
    g.connect(p);
    p.connect(tn.input);
    const t = ctx.currentTime;
    src.start(t);
    let released = false;
    src.onended = () => {
      try {
        g.disconnect();
        p.disconnect();
      } catch {
        /* noop */
      }
    };
    return {
      release: () => {
        if (released) return;
        released = true;
        const now = ctx.currentTime;
        try {
          g.gain.cancelScheduledValues(now);
          g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
        } catch {
          /* noop */
        }
        try {
          src.stop(now + 0.12);
        } catch {
          /* noop */
        }
      },
    };
  }

  click(when: number, accent: boolean) {
    const ctx = this.ensure();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = accent ? 1600 : 1000;
    g.gain.setValueAtTime(0.25, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
    o.connect(g);
    g.connect(this.master);
    o.start(when);
    o.stop(when + 0.05);
  }

  beatsPerSec() {
    return this.bpm / 60;
  }

  private schedule() {
    const ctx = this.ensure();
    const spb = 60 / this.bpm;
    const lookahead = 0.12;
    const until = ctx.currentTime + lookahead;
    const untilBeats = (until - this.startCtxTime) * this.beatsPerSec() + this.startOffsetBeats;
    const s = this.getSettings();
    const clips = this.getClips();
    const from = this.schedUntilBeats;

    /* metronome: per beat bulat (seperti demo asli) */
    if (s?.metronome) {
      for (let beat = Math.ceil(from); beat < untilBeats; beat++) {
        if (beat < this.startOffsetBeats) continue;
        const when = this.startCtxTime + (beat - this.startOffsetBeats) / this.beatsPerSec();
        this.click(when, beat % 4 === 0);
      }
    }

    /* clip audio: mulai tepat saat playhead melewati awal clip,
       ATAU langsung dari offset kalau play sudah berjalan di tengah clip */
    for (const clip of clips) {
      const track = this.getTracks().find((t) => t.id === clip.trackId);
      if (!track || !track.on) continue;
      if (clip.kind === "audio") {
        if (clip.muted) continue;
        const startBeat = clip.startBar * 4;
        const bufId = (clip.flatten && clip.procBufferId) ? clip.procBufferId : clip.bufferId;
        const durBeats = (this.buffers.get(bufId)?.duration ?? 0) * this.beatsPerSec();
        const endBeat = startBeat + durBeats;
        if (startBeat >= from && startBeat < untilBeats) {
          const when = this.startCtxTime + (startBeat - this.startOffsetBeats) / this.beatsPerSec();
          this.startedAudio.add(clip.id);
          this.scheduleAudioClip(clip, when, spb, 0);
        } else if (
          startBeat < from &&
          untilBeats > startBeat &&
          from < endBeat &&
          !this.startedAudio.has(clip.id)
        ) {
          // play dimulai di tengah clip: mainkan dari posisi playhead
          this.startedAudio.add(clip.id);
          const offsetSec = (from - startBeat) * spb;
          this.scheduleAudioClip(clip, ctx.currentTime + 0.02, spb, offsetSec);
        }
      } else {
        /* MIDI: jadwalkan PER NADA pakai beat absolut — supaya note tetap
           bunyi walau play dimulai setelah awal clip (paritas demo asli) */
        for (const note of clip.notes) {
          const absBeat = clip.startBar * 4 + note.start;
          if (absBeat >= from && absBeat < untilBeats && absBeat >= this.startOffsetBeats) {
            const when = this.startCtxTime + (absBeat - this.startOffsetBeats) / this.beatsPerSec();
            this.scheduleMidiNote(clip, note, when, spb);
          }
        }
      }
    }
    this.schedUntilBeats = untilBeats;
  }

  private scheduleMidiNote(
    clip: Extract<Clip, { kind: "midi" }>,
    note: clip["notes"][number],
    when: number,
    spb: number
  ) {
    const track = this.getTracks().find((t) => t.id === clip.trackId);
    if (!track || !track.on) return;
    if (track.kind === "deriz") {
      this.playSampleNote(track.id, note.pitch, when, note.dur * spb, note.vel);
    } else {
      this.playSynthNote(track.id, note.pitch, when, note.dur * spb, note.vel);
    }
  }

  private scheduleAudioClip(clip: Extract<Clip, { kind: "audio" }>, when: number, _spb: number, offsetSec = 0) {
    const track = this.getTracks().find((t) => t.id === clip.trackId);
    if (!track || !track.on) return;
    const bufId = (clip.flatten && clip.procBufferId) ? clip.procBufferId : clip.bufferId;
    const buf = this.buffers.get(bufId);
    if (!buf) return;
    const ctx = this.ensure();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const tn = this.ensureTrack(track);
    // clip gain
    const g = ctx.createGain();
    g.gain.value = clip.gain * (clip.flatten ? 1 : 1);
    src.connect(g);
    g.connect(tn.input);
    src.start(when, offsetSec);
    this.scheduled.add({
      stop: (w?: number) => {
        try {
          src.stop(w ?? ctx.currentTime);
        } catch {
          /* noop */
        }
      },
    });
    // harmony voices
    for (const v of clip.harmony) {
      if (v.gain <= 0.001) continue;
      const srcH = ctx.createBufferSource();
      srcH.buffer = buf;
      srcH.playbackRate.value = Math.pow(2, v.semitones / 12);
      const gH = ctx.createGain();
      gH.gain.value = v.gain;
      const pH = ctx.createStereoPanner();
      pH.pan.value = v.pan * 2 - 1;
      srcH.connect(gH);
      gH.connect(pH);
      pH.connect(tn.input);
      srcH.start(when, offsetSec);
      this.scheduled.add({
        stop: (w?: number) => {
          try {
            srcH.stop(w ?? ctx.currentTime);
          } catch {
            /* noop */
          }
        },
      });
    }
  }

  /* ---------------- DERIZ sampler ---------------- */

  /** Mainkan sample DERIZ pada nada MIDI tertentu (pitch-shift via playbackRate). */
  playSampleNote(
    trackId: string,
    pitch: number,
    when?: number,
    dur = 0.5,
    vel = 0.8
  ): ActiveVoice {
    const ctx = this.ensure();
    const track = this.getTracks().find((t) => t.id === trackId);
    const tn = this.tracks.get(trackId);
    if (!track || !tn) return { stop: () => undefined };
    const bufId = track.derizBufId;
    const buf = bufId ? this.buffers.get(bufId) : null;
    const t = when ?? ctx.currentTime;
    if (!buf) {
      // belum ada sample: bunyi blip penanda supaya keyboard tetap "hidup"
      return this.playSynthNote(trackId, pitch, t, Math.min(0.18, dur), Math.max(0.12, vel * 0.35));
    }
    const base = track.derizBase ?? 60;
    const speed = Math.max(0.25, Math.min(4, track.derizSpeed ?? 1));
    const semis = track.derizPitch ?? 0;
    const rate =
      Math.pow(2, (pitch - base) / 12) * speed * Math.pow(2, (semis + this._pitchProject) / 12);
    const vol = Math.max(0, Math.min(1.5, track.derizVol ?? 0.8));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const peak = Math.max(0.001, vel * vol * 0.9);
    const playDur = Math.min(dur, buf.duration / rate);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    g.gain.setValueAtTime(peak, t + Math.max(0.02, playDur - 0.06));
    g.gain.exponentialRampToValueAtTime(0.0001, t + playDur);
    src.connect(g);
    g.connect(tn.input);
    src.start(t);
    src.stop(t + playDur + 0.05);
    src.onended = () => {
      try {
        g.disconnect();
      } catch {
        /* noop */
      }
    };
    return {
      stop: (w?: number) => {
        try {
          src.stop(w ?? ctx.currentTime);
        } catch {
          /* noop */
        }
      },
    };
  }

  async play(fromBeat: number) {
    const ctx = this.ensure();
    await ctx.resume();
    this.playing = true;
    this.startOffsetBeats = fromBeat;
    this.startCtxTime = ctx.currentTime + 0.06;
    this.schedUntilBeats = fromBeat;
    this.startedAudio.clear();
    this.schedule();
    this.schedTimer = window.setInterval(() => this.schedule(), 40);
    const tick = () => {
      if (!this.playing) return;
      const ctx2 = this.ctx!;
      const beats = (ctx2.currentTime - this.startCtxTime) * this.beatsPerSec() + this.startOffsetBeats;
      this.onPlayhead?.(Math.max(0, beats));
      const whole = Math.floor(beats);
      if (whole !== this._lastBeat) {
        this._lastBeat = whole;
        this.onBeat?.(whole);
      }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }
  private _raf = 0;
  private _lastBeat = -1;

  stop() {
    this.playing = false;
    if (this.schedTimer) window.clearInterval(this.schedTimer);
    this.schedTimer = null;
    cancelAnimationFrame(this._raf);
    for (const v of this.scheduled) {
      try {
        v.stop();
      } catch {
        /* noop */
      }
    }
    this.scheduled.clear();
  }

  /* ---------------- Export (offline render) ---------------- */

  async exportAudio(): Promise<AudioBuffer> {
    const settings = this.getSettings();
    const clips = this.getClips().filter((c) => {
      const tr = this.getTracks().find((t) => t.id === c.trackId);
      return tr?.on && !c.muted;
    });
    if (!clips.length) throw new Error("Timeline masih kosong");
    const spb = 60 / this.bpm;
    let endBeat = 0;
    for (const c of clips) {
      const start = c.startBar * 4;
      const len =
        c.kind === "audio"
          ? ((this.buffers.get(c.bufferId)?.duration ?? 0) / spb)
          : Math.max(0, ...c.notes.map((n) => n.start + n.dur), c.lengthBars * 4);
      endBeat = Math.max(endBeat, start + len);
    }
    const durSec = Math.ceil(endBeat / this.beatsPerSec()) + 0.5;
    const sr = 44100;
    const off = new OfflineAudioContext(2, Math.ceil(sr * durSec), sr);
    const oMaster = off.createGain();
    oMaster.gain.value = 0.9;
    const oComp = off.createDynamicsCompressor();
    oComp.threshold.value = settings?.loudness === false ? 0 : -18;
    oComp.ratio.value = settings?.loudness === false ? 1 : 4;
    const oLim = off.createDynamicsCompressor();
    oLim.threshold.value = settings?.loudness === false ? 0 : -2;
    oLim.ratio.value = settings?.loudness === false ? 1 : 20;
    oMaster.connect(oComp);
    oComp.connect(oLim);
    oLim.connect(off.destination);

    const trackOut = new Map<string, GainNode>();
    for (const tr of this.getTracks()) {
      if (!tr.on) continue;
      const g = off.createGain();
      g.gain.value = tr.volume / 100;
      const p = off.createStereoPanner();
      p.pan.value = tr.pan * 2 - 1;
      g.connect(p);
      p.connect(oMaster);
      trackOut.set(tr.id, g);
    }

    for (const clip of clips) {
      const dest = trackOut.get(clip.trackId);
      if (!dest) continue;
      const when = 0.05 + (clip.startBar * 4) / this.beatsPerSec();
      if (clip.kind === "audio") {
        const bufId = (clip.flatten && clip.procBufferId) ? clip.procBufferId : clip.bufferId;
        const buf = this.buffers.get(bufId);
        if (!buf) continue;
        const src = off.createBufferSource();
        src.buffer = buf;
        const g = off.createGain();
        g.gain.value = clip.gain;
        src.connect(g);
        g.connect(dest);
        src.start(when);
        for (const v of clip.harmony) {
          if (v.gain <= 0.001) continue;
          const sh = off.createBufferSource();
          sh.buffer = buf;
          sh.playbackRate.value = Math.pow(2, v.semitones / 12);
          const gh = off.createGain();
          gh.gain.value = v.gain;
          const ph = off.createStereoPanner();
          ph.pan.value = v.pan * 2 - 1;
          sh.connect(gh);
          gh.connect(ph);
          ph.connect(dest);
          sh.start(when);
        }
      } else {
        for (const note of clip.notes) {
          const t = when + note.start * spb;
          const freq = 440 * Math.pow(2, (note.pitch + this._pitchProject - 69) / 12);
          const g = off.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(Math.max(0.001, note.vel * 0.28), t + 0.02);
          g.gain.setValueAtTime(Math.max(0.001, note.vel * 0.28), t + Math.max(0.03, note.dur * spb - 0.08));
          g.gain.exponentialRampToValueAtTime(0.0001, t + note.dur * spb);
          const filter = off.createBiquadFilter();
          filter.type = "lowpass";
          filter.frequency.value = 6200;
          g.connect(filter);
          filter.connect(dest);
          for (const dt of [-14, -9, -5, 0, 5, 9, 14]) {
            const o = off.createOscillator();
            o.type = "sawtooth";
            o.frequency.value = freq;
            o.detune.value = dt;
            const og = off.createGain();
            og.gain.value = 0.18;
            o.connect(og);
            og.connect(g);
            o.start(t);
            o.stop(t + note.dur * spb + 0.05);
          }
        }
      }
    }
    return await off.startRendering();
  }

  async exportBlob(format: "mp3" | "wav"): Promise<Blob> {
    const buf = await this.exportAudio();
    if (format === "wav") return encodeWav(buf);
    const { encodeMp3Lame } = await import("./mp3enc");
    return encodeMp3Lame(buf, 192);
  }
}

export const engine = new MashvoxEngine();

if (typeof window !== "undefined") {
  (window as unknown as { __mashEngine?: MashvoxEngine }).__mashEngine = engine;
}
