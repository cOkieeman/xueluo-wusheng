/**
 * Three-channel local audio engine (`bgm`, `ambience`, `sfx`) + understated
 * procedural antique foley for 《哀鸿 · 雪落无声》.
 *
 * - Plays real local audio files resolved from PublicAssetManifest when present.
 * - Crossfades BGM & ambience smoothly (~1.2s) and NEVER restarts when trackId stays unchanged (R16).
 * - When no BGM/ambience files are registered yet, synthesizes a whisper-quiet winter pentatonic pad
 *   + gentle filtered snow-wind bed (distinct outdoor vs indoor warmth).
 * - Provides subtle antique foley SFX (`dice`, `pass`, `fail`, `cg`, `scene`) via Web Audio API.
 * - Suspends automatically when the app or window enters background.
 */

export type UiSfxKind = 'dice' | 'pass' | 'fail' | 'cg' | 'scene';

interface LoopingChannelState {
  trackId: string | null;
  url: string | null;
  audioEl: HTMLAudioElement | null;
  fadeTimer: number | null;
}

class ThreeChannelAudioEngine {
  private unlocked = false;
  private enabled = false;
  private muted = false;
  private masterVolume = 0.55;
  private isOutdoorScene = true;

  private bgm: LoopingChannelState = { trackId: null, url: null, audioEl: null, fadeTimer: null };
  private ambience: LoopingChannelState = { trackId: null, url: null, audioEl: null, fadeTimer: null };

  private synthCtx: AudioContext | null = null;
  private padGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private synthRunning = false;

  private playedSfxCueIds = new Set<string>();
  private visibilityBound = false;
  private sfxFileUrls: Record<UiSfxKind, string> = {
    dice: './media/v0.1/audio/sfx_dice_roll.ogg',
    pass: './media/v0.1/audio/sfx_check_pass.ogg',
    fail: './media/v0.1/audio/sfx_check_fail.ogg',
    cg: './media/v0.1/audio/sfx_cg_unveil.ogg',
    scene: './media/v0.1/audio/sfx_scene_shift.ogg'
  };

  private bindVisibility(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.suspendForBackground();
      } else if (this.enabled && !this.muted) {
        void this.resumeFromBackground();
      }
    });
  }

  private getEffectiveVolume(channelWeight: number): number {
    if (!this.enabled || this.muted) return 0;
    return Math.max(0, Math.min(1, this.masterVolume * channelWeight));
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.synthCtx) {
      const ctx = new AudioCtx();

      // Shared SFX bus (can sound cleanly even before continuous BGM toggle if user interacted!)
      const sfx = ctx.createGain();
      sfx.gain.value = Math.max(0.0001, this.muted ? 0.0001 : this.masterVolume * 0.45);
      sfx.connect(ctx.destination);
      this.sfxBus = sfx;

      // Prebuild a 2-second soft pink-tinted noise buffer for wind & paper/dice foley
      const sampleCount = Math.floor(ctx.sampleRate * 2);
      const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < sampleCount; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        ch[i] = (b0 + b1 + b2 + white * 0.015) * 0.6;
      }
      this.noiseBuffer = buf;
      this.synthCtx = ctx;
    }
    return this.synthCtx;
  }

  private async ensureAmbientBed(): Promise<void> {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    if (!this.padGain) {
      const pad = ctx.createGain();
      pad.gain.value = 0.0001;
      pad.connect(ctx.destination);

      // Gentle winter pentatonic drone (D3 + A3 + E4) filtered softly
      const freqs = [146.83, 220.0, 329.63];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const subGain = ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        filter.type = 'lowpass';
        filter.frequency.value = 400;
        subGain.gain.value = idx === 0 ? 0.085 : 0.03;
        osc.connect(filter);
        filter.connect(subGain);
        subGain.connect(pad);
        osc.start();
      });
      this.padGain = pad;
    }

    if (!this.windGain && this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = this.isOutdoorScene ? 340 : 210;
      filter.Q.value = 1.4;

      const wind = ctx.createGain();
      wind.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(wind);
      wind.connect(ctx.destination);
      src.start();

      this.windFilter = filter;
      this.windGain = wind;
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.synthRunning = true;
    this.syncSynthLevels();
  }

  private syncSynthLevels(): void {
    if (!this.synthCtx) return;
    const now = this.synthCtx.currentTime;

    if (this.sfxBus) {
      const sfxTarget = this.muted ? 0.0001 : Math.max(0.001, this.masterVolume * 0.48);
      this.sfxBus.gain.setTargetAtTime(sfxTarget, now, 0.08);
    }

    if (this.padGain) {
      const usingRealBgm = Boolean(this.bgm.audioEl && this.bgm.url);
      const padActive = this.enabled && !this.muted && !usingRealBgm;
      const target = padActive ? Math.max(0.004, this.masterVolume * 0.19) : 0.0001;
      this.padGain.gain.setTargetAtTime(target, now, 0.35);
    }

    if (this.windGain && this.windFilter) {
      const usingRealAmb = Boolean(this.ambience.audioEl && this.ambience.url);
      const windActive = this.enabled && !this.muted && !usingRealAmb;
      const windWeight = this.isOutdoorScene ? 0.11 : 0.045;
      const target = windActive ? Math.max(0.002, this.masterVolume * windWeight) : 0.0001;
      this.windFilter.frequency.setTargetAtTime(this.isOutdoorScene ? 350 : 200, now, 0.5);
      this.windGain.gain.setTargetAtTime(target, now, 0.4);
    }
  }

  private fadeElement(
    el: HTMLAudioElement,
    channel: LoopingChannelState,
    targetVol: number,
    durationMs: number,
    pauseOnZero = false
  ): void {
    if (channel.fadeTimer !== null) {
      window.clearInterval(channel.fadeTimer);
      channel.fadeTimer = null;
    }
    const startVol = el.volume;
    const steps = Math.max(1, Math.round(durationMs / 40));
    let currentStep = 0;
    channel.fadeTimer = window.setInterval(() => {
      currentStep += 1;
      const ratio = Math.min(1, currentStep / steps);
      el.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * ratio));
      if (ratio >= 1) {
        if (channel.fadeTimer !== null) {
          window.clearInterval(channel.fadeTimer);
          channel.fadeTimer = null;
        }
        if (pauseOnZero && targetVol <= 0.001) {
          el.pause();
        }
      }
    }, 40);
  }

  private async setLoopingChannel(
    channel: LoopingChannelState,
    trackId: string | null,
    url: string | null,
    channelWeight: number
  ): Promise<void> {
    // R16: Never restart an unchanged active track across turns!
    if (channel.trackId === trackId && channel.url === url) {
      if (channel.audioEl && this.enabled && !this.muted && channel.audioEl.paused) {
        try {
          await channel.audioEl.play();
          this.fadeElement(channel.audioEl, channel, this.getEffectiveVolume(channelWeight), 600);
        } catch {
          // wait for user gesture
        }
      }
      return;
    }

    const oldEl = channel.audioEl;
    if (oldEl) {
      this.fadeElement(oldEl, channel, 0, 900, true);
    }

    channel.trackId = trackId;
    channel.url = url;
    channel.audioEl = null;

    if (!url || !this.unlocked) return;

    const nextEl = new Audio(url);
    nextEl.loop = true;
    nextEl.preload = 'auto';
    nextEl.volume = 0;
    channel.audioEl = nextEl;

    if (this.enabled && !this.muted) {
      try {
        await nextEl.play();
        this.fadeElement(nextEl, channel, this.getEffectiveVolume(channelWeight), 1200);
      } catch {
        channel.url = null;
        channel.audioEl = null;
      }
    }
  }

  setSceneOutdoor(outdoor: boolean): void {
    if (this.isOutdoorScene === outdoor) return;
    this.isOutdoorScene = outdoor;
    this.syncSynthLevels();
  }

  async unlockAndEnable(bgmTrackId: string | null, bgmUrl: string | null): Promise<void> {
    this.bindVisibility();
    this.unlocked = true;
    this.enabled = true;
    this.muted = false;

    if (bgmUrl) {
      await this.setLoopingChannel(this.bgm, bgmTrackId, bgmUrl, 0.82);
    }
    await this.ensureAmbientBed();
  }

  pauseAll(): void {
    this.enabled = false;
    if (this.bgm.audioEl) {
      this.fadeElement(this.bgm.audioEl, this.bgm, 0, 450, true);
    }
    if (this.ambience.audioEl) {
      this.fadeElement(this.ambience.audioEl, this.ambience, 0, 450, true);
    }
    this.syncSynthLevels();
  }

  setVolumeAndMute(volume: number, muted: boolean): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    this.muted = muted;

    if (this.bgm.audioEl) {
      this.fadeElement(this.bgm.audioEl, this.bgm, this.getEffectiveVolume(0.82), 250, muted);
    }
    if (this.ambience.audioEl) {
      this.fadeElement(
        this.ambience.audioEl,
        this.ambience,
        this.getEffectiveVolume(0.55),
        250,
        muted
      );
    }
    this.syncSynthLevels();
  }

  async syncBgm(trackId: string | null, url: string | null): Promise<void> {
    await this.setLoopingChannel(this.bgm, trackId, url, 0.82);
    if (this.enabled && !this.muted && this.unlocked) {
      await this.ensureAmbientBed();
    } else {
      this.syncSynthLevels();
    }
  }

  async syncAmbience(trackId: string | null, url: string | null): Promise<void> {
    await this.setLoopingChannel(this.ambience, trackId, url, 0.55);
    this.syncSynthLevels();
  }

  playSfxOnce(cueId: string, url: string | null): void {
    if (!url || !this.unlocked || !this.enabled || this.muted) return;
    if (this.playedSfxCueIds.has(cueId)) return;
    this.playedSfxCueIds.add(cueId);
    const el = new Audio(url);
    el.volume = this.getEffectiveVolume(0.9);
    void el.play().catch(() => undefined);
  }

  /**
   * Understated procedural antique foley for tactile feedback (wooden dice rattle,
   * jade seal pass chime, muted knock fail, silk-string CG reveal, paper whisper).
   * Fires only when audio is unmuted and the user has interacted.
   */
  playUiSfx(kind: UiSfxKind): void {
    if (this.muted || this.masterVolume <= 0.01) return;
    const fileUrl = this.sfxFileUrls[kind];
    if (fileUrl && typeof Audio !== 'undefined') {
      try {
        const el = new Audio(fileUrl);
        el.volume = Math.max(0.05, Math.min(1, this.masterVolume * 0.68));
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          void playPromise.catch(() => this.playSynthUiSfx(kind));
        }
        return;
      } catch {
        // fall through to Web Audio synth fallback
      }
    }
    this.playSynthUiSfx(kind);
  }

  private playSynthUiSfx(kind: UiSfxKind): void {
    if (this.muted || this.masterVolume <= 0.01) return;
    const ctx = this.ensureAudioContext();
    if (!ctx || !this.sfxBus) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;

    if (kind === 'dice') {
      // Four crisp wooden-bone d20 taps decelerating naturally
      const offsets = [0, 0.065, 0.145, 0.255];
      const freqs = [920, 790, 1040, 680];
      offsets.forEach((dt, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freqs[i], now + dt);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.45, now + dt + 0.045);
        g.gain.setValueAtTime(0.001, now + dt);
        g.gain.linearRampToValueAtTime(0.24 - i * 0.03, now + dt + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0008, now + dt + 0.055);
        osc.connect(g);
        g.connect(this.sfxBus!);
        osc.start(now + dt);
        osc.stop(now + dt + 0.06);
      });
      return;
    }

    if (kind === 'pass') {
      // Warm pentatonic jade fifth (D5 -> A5)
      [587.33, 880.0].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const start = now + idx * 0.07;
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.18 : 0.12, start + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0008, start + 0.45);
        osc.connect(g);
        g.connect(this.sfxBus!);
        osc.start(start);
        osc.stop(start + 0.48);
      });
      return;
    }

    if (kind === 'fail') {
      // Muted wooden knock
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.18);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.22);
      return;
    }

    if (kind === 'cg') {
      // Delicate guqin-like harmonic chime (A4 + E5)
      [440.0, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const start = now + idx * 0.09;
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.09, start + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0008, start + 0.95);
        osc.connect(g);
        g.connect(this.sfxBus!);
        osc.start(start);
        osc.stop(start + 1.0);
      });
      return;
    }

    if (kind === 'scene' && this.noiseBuffer) {
      // Whisper-soft paper brush on scene transition
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100, now);
      filter.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxBus);
      src.start(now);
      src.stop(now + 0.26);
    }
  }

  private suspendForBackground(): void {
    if (this.bgm.audioEl && !this.bgm.audioEl.paused) {
      this.bgm.audioEl.pause();
    }
    if (this.ambience.audioEl && !this.ambience.audioEl.paused) {
      this.ambience.audioEl.pause();
    }
    if (this.synthCtx && this.synthCtx.state === 'running') {
      void this.synthCtx.suspend();
    }
  }

  private async resumeFromBackground(): Promise<void> {
    if (this.bgm.audioEl) {
      await this.bgm.audioEl.play().catch(() => undefined);
    }
    if (this.ambience.audioEl) {
      await this.ambience.audioEl.play().catch(() => undefined);
    }
    if (this.synthCtx && this.synthRunning && this.synthCtx.state === 'suspended') {
      await this.synthCtx.resume().catch(() => undefined);
    }
  }
}

export const audioEngine = new ThreeChannelAudioEngine();
