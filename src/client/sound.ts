/**
 * Studio-Clean Offline Audio Engine for LAN Guandan (Zero VPN, Zero Volume Pumping):
 * - Gapless sample-accurate looping BGM (/assets/audio/bgm_guandan.mp3) with strict single-instance lock
 * - Uniformly normalized (-14.8 dBFS, ±0.1 dB spread) sweet female Mandarin voice pack (/assets/audio/voice/*.mp3)
 * - Clean linear mixer (no aggressive compressor pumping, no jerky BGM ducking)
 * - Crisp mobile-audible card & bomb SFX
 */

import { Card, HandCombo } from '../shared/types.ts';
import { isWildcard } from '../shared/guandanRules.ts';

const BGM_URL = '/assets/audio/bgm_guandan.mp3';
const BGM_LOOP_START = 0.2;
const BGM_LOOP_END = 12.2;
const VOICE_BASE = '/assets/audio/voice';

const BGM_MAX_GAIN = 0.48;
const VOICE_MAX_GAIN = 1.0;
const SFX_MAX_GAIN = 0.8;

export const DEFAULT_AUDIO_MIX = {
  bgmEnabled: true,
  voiceEnabled: true,
  sfxEnabled: true,
  bgmVolume: 0.5, // 0.5 * 0.48 = 0.24
  voiceVolume: 0.92, // 0.92 * 1.0 = 0.92
  sfxVolume: 0.65, // 0.65 * 0.80 = 0.52
};

export interface AudioMixState {
  bgmEnabled: boolean;
  voiceEnabled: boolean;
  sfxEnabled: boolean;
  bgmVolume: number;
  voiceVolume: number;
  sfxVolume: number;
}

const PRELOAD_VOICE_KEYS = [
  'pass_1',
  'pass_2',
  'pass_3',
  'bomb_4',
  'bomb_5',
  'straight_flush',
  'four_jokers',
  'full_house',
  'straight',
  'tube',
  'plate',
  's_15',
  's_16',
  'p_14',
  'p_13',
  'jiefeng',
  'first_out',
];

const CHIME_NOTES = {
  C4: 261.63,
  E4: 329.63,
  G4: 392.0,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880.0,
  C6: 1046.5,
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Single-instance gapless BGM state
  private bgmBuffer: AudioBuffer | null = null;
  private bgmLoading: Promise<AudioBuffer | null> | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmStarting: boolean = false;
  private bgmFallbackAudio: HTMLAudioElement | null = null;

  // Sweet female voice cache & non-clipping handoff queue
  private voiceCache = new Map<string, AudioBuffer>();
  private voiceLoading = new Map<string, Promise<AudioBuffer | null>>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeVoiceHtml: HTMLAudioElement | null = null;
  private activeVoiceKey: string | null = null;
  private queuedVoiceKey: string | null = null;
  private queueTimer: ReturnType<typeof setTimeout> | null = null;
  private voiceSeq: number = 0;

  private sfxEnabled: boolean = DEFAULT_AUDIO_MIX.sfxEnabled;
  private bgmEnabled: boolean = DEFAULT_AUDIO_MIX.bgmEnabled;
  private voiceEnabled: boolean = DEFAULT_AUDIO_MIX.voiceEnabled;
  private bgmVolume: number = DEFAULT_AUDIO_MIX.bgmVolume;
  private voiceVolume: number = DEFAULT_AUDIO_MIX.voiceVolume;
  private sfxVolume: number = DEFAULT_AUDIO_MIX.sfxVolume;
  private unlocked: boolean = false;
  private listenersBound: boolean = false;
  private preloaded: boolean = false;

  constructor() {
    try {
      const savedSfx = localStorage.getItem('guandan_sfx');
      const savedBgm = localStorage.getItem('guandan_bgm');
      const savedVoice = localStorage.getItem('guandan_voice');
      const savedBgmVol = localStorage.getItem('guandan_bgm_vol');
      const savedVoiceVol = localStorage.getItem('guandan_voice_vol');
      const savedSfxVol = localStorage.getItem('guandan_sfx_vol');
      if (savedSfx !== null) this.sfxEnabled = savedSfx === '1';
      if (savedBgm !== null) this.bgmEnabled = savedBgm === '1';
      if (savedVoice !== null) this.voiceEnabled = savedVoice === '1';
      if (savedBgmVol !== null) {
        const v = Number(savedBgmVol);
        if (Number.isFinite(v)) this.bgmVolume = Math.max(0, Math.min(1, v));
      }
      if (savedVoiceVol !== null) {
        const v = Number(savedVoiceVol);
        if (Number.isFinite(v)) this.voiceVolume = Math.max(0, Math.min(1, v));
      }
      if (savedSfxVol !== null) {
        const v = Number(savedSfxVol);
        if (Number.isFinite(v)) this.sfxVolume = Math.max(0, Math.min(1, v));
      }
    } catch {
      // ignore storage errors
    }

    if (typeof window !== 'undefined') {
      this.bindGlobalUnlock();
    }
  }

  private effectiveBgmGain(): number {
    return this.bgmEnabled ? this.bgmVolume * BGM_MAX_GAIN : 0;
  }

  private effectiveVoiceGain(): number {
    return this.voiceEnabled ? this.voiceVolume * VOICE_MAX_GAIN : 0;
  }

  private effectiveSfxGain(): number {
    return this.sfxEnabled ? this.sfxVolume * SFX_MAX_GAIN : 0;
  }

  private persistMix() {
    try {
      localStorage.setItem('guandan_bgm', this.bgmEnabled ? '1' : '0');
      localStorage.setItem('guandan_voice', this.voiceEnabled ? '1' : '0');
      localStorage.setItem('guandan_sfx', this.sfxEnabled ? '1' : '0');
      localStorage.setItem('guandan_bgm_vol', this.bgmVolume.toFixed(2));
      localStorage.setItem('guandan_voice_vol', this.voiceVolume.toFixed(2));
      localStorage.setItem('guandan_sfx_vol', this.sfxVolume.toFixed(2));
    } catch {
      // ignore
    }
  }

  private syncGains(ramp = 0.025) {
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.bgmGain) {
        this.bgmGain.gain.setTargetAtTime(this.effectiveBgmGain(), now, ramp);
      }
      if (this.voiceGain) {
        this.voiceGain.gain.setTargetAtTime(this.effectiveVoiceGain(), now, ramp);
      }
      if (this.sfxGain) {
        this.sfxGain.gain.setTargetAtTime(this.effectiveSfxGain(), now, ramp);
      }
    }
    if (this.bgmFallbackAudio) {
      this.bgmFallbackAudio.volume = this.effectiveBgmGain();
    }
    if (this.activeVoiceHtml) {
      this.activeVoiceHtml.volume = this.effectiveVoiceGain();
    }
  }

  private bindGlobalUnlock() {
    if (this.listenersBound) return;
    this.listenersBound = true;

    const unlockHandler = () => {
      this.unlockAudio();
    };

    window.addEventListener('pointerdown', unlockHandler, { passive: true });
    window.addEventListener('touchstart', unlockHandler, { passive: true });
    window.addEventListener('click', unlockHandler, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.pauseBgm();
      } else if (this.bgmEnabled && this.unlocked) {
        void this.startBgm();
      }
    });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();

      // Clean linear mixer (NO compressor pumping!) so BGM and voices stay rock-steady
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.92;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.effectiveSfxGain();

      this.voiceGain = this.ctx.createGain();
      this.voiceGain.gain.value = this.effectiveVoiceGain();

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.effectiveBgmGain();

      this.sfxGain.connect(this.masterGain);
      this.voiceGain.connect(this.masterGain);
      this.bgmGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // 0.45s white noise buffer for realistic card flicks, slaps & bomb blasts
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * 0.45);
      const buffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlockAudio() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (!this.unlocked) {
      try {
        const silent = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch {
        // ignore
      }
    }

    if (!this.preloaded) {
      this.preloaded = true;
      this.preloadCommonVoices();
    }

    if (this.bgmEnabled && !document.hidden && !this.bgmSource && !this.bgmStarting) {
      void this.startBgm();
    }
  }

  public getMixState(): AudioMixState {
    return {
      bgmEnabled: this.bgmEnabled,
      voiceEnabled: this.voiceEnabled,
      sfxEnabled: this.sfxEnabled,
      bgmVolume: this.bgmVolume,
      voiceVolume: this.voiceVolume,
      sfxVolume: this.sfxVolume,
    };
  }

  public isSfxEnabled(): boolean {
    return this.sfxEnabled;
  }

  public isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  public isVoiceEnabled(): boolean {
    return this.voiceEnabled;
  }

  /** Quick toggle for top-bar sound button (mutes/unmutes Voice + SFX together while preserving slider levels) */
  public toggleSfx(): AudioMixState {
    this.unlockAudio();
    const anyOn = this.sfxEnabled || this.voiceEnabled;
    this.sfxEnabled = !anyOn;
    this.voiceEnabled = !anyOn;
    this.syncGains(0.02);
    this.persistMix();
    if (this.sfxEnabled) {
      this.playSelect();
    } else {
      this.stopActiveVoice();
    }
    return this.getMixState();
  }

  public toggleBgm(): AudioMixState {
    this.unlockAudio();
    this.bgmEnabled = !this.bgmEnabled;
    this.syncGains(0.05);
    this.persistMix();
    if (this.bgmEnabled) {
      void this.startBgm();
    } else {
      this.pauseBgm();
    }
    return this.getMixState();
  }

  public setBgmEnabled(enabled: boolean): AudioMixState {
    this.unlockAudio();
    this.bgmEnabled = enabled;
    this.syncGains(0.05);
    this.persistMix();
    if (this.bgmEnabled) {
      void this.startBgm();
    } else {
      this.pauseBgm();
    }
    return this.getMixState();
  }

  public setVoiceEnabled(enabled: boolean): AudioMixState {
    this.unlockAudio();
    this.voiceEnabled = enabled;
    this.syncGains(0.02);
    this.persistMix();
    if (!this.voiceEnabled) {
      this.stopActiveVoice();
    }
    return this.getMixState();
  }

  public setSfxEnabled(enabled: boolean): AudioMixState {
    this.unlockAudio();
    this.sfxEnabled = enabled;
    this.syncGains(0.02);
    this.persistMix();
    if (this.sfxEnabled) {
      this.playSelect();
    }
    return this.getMixState();
  }

  public setBgmVolume(vol: number): AudioMixState {
    this.unlockAudio();
    this.bgmVolume = Math.max(0, Math.min(1, vol));
    if (this.bgmVolume > 0 && !this.bgmEnabled) {
      this.bgmEnabled = true;
      void this.startBgm();
    }
    this.syncGains(0.03);
    this.persistMix();
    return this.getMixState();
  }

  public setVoiceVolume(vol: number): AudioMixState {
    this.unlockAudio();
    this.voiceVolume = Math.max(0, Math.min(1, vol));
    if (this.voiceVolume > 0 && !this.voiceEnabled) {
      this.voiceEnabled = true;
    }
    this.syncGains(0.02);
    this.persistMix();
    return this.getMixState();
  }

  public setSfxVolume(vol: number): AudioMixState {
    this.unlockAudio();
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    if (this.sfxVolume > 0 && !this.sfxEnabled) {
      this.sfxEnabled = true;
    }
    this.syncGains(0.02);
    this.persistMix();
    return this.getMixState();
  }

  public resetAudioDefaults(): AudioMixState {
    this.unlockAudio();
    this.bgmEnabled = DEFAULT_AUDIO_MIX.bgmEnabled;
    this.voiceEnabled = DEFAULT_AUDIO_MIX.voiceEnabled;
    this.sfxEnabled = DEFAULT_AUDIO_MIX.sfxEnabled;
    this.bgmVolume = DEFAULT_AUDIO_MIX.bgmVolume;
    this.voiceVolume = DEFAULT_AUDIO_MIX.voiceVolume;
    this.sfxVolume = DEFAULT_AUDIO_MIX.sfxVolume;
    this.syncGains(0.04);
    this.persistMix();
    if (this.bgmEnabled) {
      void this.startBgm();
    }
    this.playSelect();
    return this.getMixState();
  }

  public previewVoice() {
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    if (this.activeVoiceSource || this.activeVoiceHtml) return;
    void this.playVoiceKeyNow('s_14');
  }

  // ==================== SINGLE-INSTANCE GAPLESS BGM ====================

  private async loadBgmBuffer(): Promise<AudioBuffer | null> {
    if (this.bgmBuffer) return this.bgmBuffer;
    if (this.bgmLoading) return this.bgmLoading;

    this.bgmLoading = (async () => {
      try {
        const ctx = this.ensureContext();
        if (!ctx) return null;
        const resp = await fetch(BGM_URL);
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.bgmBuffer = decoded;
        return decoded;
      } catch {
        return null;
      } finally {
        this.bgmLoading = null;
      }
    })();

    return this.bgmLoading;
  }

  private async startBgm() {
    if (!this.bgmEnabled || document.hidden) return;
    if (this.bgmSource || this.bgmStarting) return;

    this.bgmStarting = true;
    try {
      // Stop any stale fallback audio before starting Web Audio
      if (this.bgmFallbackAudio) {
        this.bgmFallbackAudio.pause();
      }

      const ctx = this.ensureContext();
      if (ctx && this.bgmGain) {
        const buf = await this.loadBgmBuffer();
        if (!this.bgmEnabled || document.hidden || this.bgmSource) return;

        if (buf) {
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
          }
          if (!this.bgmEnabled || document.hidden || this.bgmSource) return;

          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          // Loop strictly inside the padded sample-accurate [0.20s .. 12.20s] window (zero MP3 priming glitch!)
          const loopStart = buf.duration > BGM_LOOP_END + 0.05 ? BGM_LOOP_START : 0;
          const loopEnd = buf.duration > BGM_LOOP_END + 0.05 ? BGM_LOOP_END : buf.duration;
          src.loopStart = loopStart;
          src.loopEnd = loopEnd;
          src.connect(this.bgmGain);

          this.bgmGain.gain.cancelScheduledValues(ctx.currentTime);
          this.bgmGain.gain.setValueAtTime(this.effectiveBgmGain(), ctx.currentTime);

          src.start(0, loopStart);
          this.bgmSource = src;
          src.onended = () => {
            if (this.bgmSource === src) {
              this.bgmSource = null;
            }
          };
          return;
        }
      }

      // Fallback ONLY when Web Audio decode completely failed (never alongside Web Audio!)
      if (!this.bgmSource && typeof Audio !== 'undefined' && this.bgmEnabled && !document.hidden) {
        if (!this.bgmFallbackAudio) {
          const a = new Audio(BGM_URL);
          a.loop = true;
          a.volume = this.effectiveBgmGain();
          this.bgmFallbackAudio = a;
        } else {
          this.bgmFallbackAudio.volume = this.effectiveBgmGain();
        }
        if (this.bgmFallbackAudio.paused) {
          this.bgmFallbackAudio.play().catch(() => {});
        }
      }
    } finally {
      this.bgmStarting = false;
    }
  }

  private pauseBgm() {
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
        this.bgmSource.disconnect();
      } catch {
        // ignore
      }
      this.bgmSource = null;
    }
    if (this.bgmFallbackAudio) {
      try {
        this.bgmFallbackAudio.pause();
      } catch {
        // ignore
      }
    }
  }

  // ==================== REAL SWEET FEMALE VOICE PACK ====================

  private preloadCommonVoices() {
    PRELOAD_VOICE_KEYS.forEach((key) => {
      void this.loadVoiceBuffer(key);
    });
  }

  private async loadVoiceBuffer(key: string): Promise<AudioBuffer | null> {
    const cached = this.voiceCache.get(key);
    if (cached) return cached;
    const inflight = this.voiceLoading.get(key);
    if (inflight) return inflight;

    const task = (async () => {
      try {
        const ctx = this.ensureContext();
        if (!ctx) return null;
        const resp = await fetch(`${VOICE_BASE}/${key}.mp3`);
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.voiceCache.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.voiceLoading.delete(key);
      }
    })();

    this.voiceLoading.set(key, task);
    return task;
  }

  private isHighPriorityVoice(key: string | null): boolean {
    if (!key) return false;
    return (
      key.startsWith('bomb_') ||
      key === 'straight_flush' ||
      key === 'four_jokers' ||
      key === 'first_out' ||
      key === 'jiefeng' ||
      key === 'win'
    );
  }

  private isPassVoice(key: string | null): boolean {
    return key === 'pass_1' || key === 'pass_2' || key === 'pass_3';
  }

  private stopActiveVoice(clearQueue = true) {
    if (clearQueue) {
      this.queuedVoiceKey = null;
      if (this.queueTimer) {
        clearTimeout(this.queueTimer);
        this.queueTimer = null;
      }
    }
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.onended = null;
        this.activeVoiceSource.stop();
        this.activeVoiceSource.disconnect();
      } catch {
        // ignore
      }
      this.activeVoiceSource = null;
    }
    if (this.activeVoiceHtml) {
      try {
        this.activeVoiceHtml.onended = null;
        this.activeVoiceHtml.pause();
        this.activeVoiceHtml.currentTime = 0;
      } catch {
        // ignore
      }
      this.activeVoiceHtml = null;
    }
    this.activeVoiceKey = null;
  }

  private flushQueuedVoice() {
    const nextKey = this.queuedVoiceKey;
    this.queuedVoiceKey = null;
    if (!nextKey || !this.voiceEnabled || this.voiceVolume <= 0) return;
    if (this.queueTimer) clearTimeout(this.queueTimer);
    this.queueTimer = setTimeout(() => {
      this.queueTimer = null;
      void this.playVoiceKeyNow(nextKey);
    }, 55);
  }

  /** Plays a uniformly normalized sweet female Mandarin voice clip without chopping active speech mid-word */
  public async playVoiceKey(key: string) {
    if (!this.voiceEnabled || this.voiceVolume <= 0 || !key) return;

    // Preload immediately so queued playback starts with 0ms fetch delay
    void this.loadVoiceBuffer(key);

    const isSpeaking = this.activeVoiceSource !== null || this.activeVoiceHtml !== null;
    if (isSpeaking) {
      // Never let a minor "不要/过" interrupt a bomb, 头游, 接风, or win announcement!
      if (this.isHighPriorityVoice(this.activeVoiceKey) && this.isPassVoice(key)) {
        return;
      }
      // If a high-priority bomb/event arrives while only a minor pass is playing, play immediately
      if (this.isHighPriorityVoice(key) && this.isPassVoice(this.activeVoiceKey)) {
        await this.playVoiceKeyNow(key);
        return;
      }
      // Otherwise queue as the single next clip so the current player's voice finishes cleanly!
      this.queuedVoiceKey = key;
      return;
    }

    await this.playVoiceKeyNow(key);
  }

  private async playVoiceKeyNow(key: string) {
    if (!this.voiceEnabled || this.voiceVolume <= 0 || !key) return;
    const mySeq = ++this.voiceSeq;

    const ctx = this.ensureContext();
    if (ctx && this.voiceGain) {
      const buf = await this.loadVoiceBuffer(key);
      if (mySeq !== this.voiceSeq) return;
      if (buf && this.voiceEnabled && this.voiceVolume > 0) {
        try {
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
          }
          if (mySeq !== this.voiceSeq) return;
          this.stopActiveVoice(false);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(this.voiceGain);
          src.start(0);
          this.activeVoiceSource = src;
          this.activeVoiceKey = key;
          src.onended = () => {
            if (this.activeVoiceSource === src) {
              this.activeVoiceSource = null;
              this.activeVoiceKey = null;
              this.flushQueuedVoice();
            }
          };
          return;
        } catch {
          // fall through to HTMLAudio fallback
        }
      }
    }

    if (mySeq !== this.voiceSeq) return;
    if (typeof Audio !== 'undefined' && this.voiceEnabled && this.voiceVolume > 0) {
      try {
        this.stopActiveVoice(false);
        const a = new Audio(`${VOICE_BASE}/${key}.mp3`);
        a.volume = this.effectiveVoiceGain();
        this.activeVoiceHtml = a;
        this.activeVoiceKey = key;
        a.onended = () => {
          if (this.activeVoiceHtml === a) {
            this.activeVoiceHtml = null;
            this.activeVoiceKey = null;
            this.flushQueuedVoice();
          }
        };
        a.play().catch(() => {
          if (this.activeVoiceHtml === a) {
            this.activeVoiceHtml = null;
            this.activeVoiceKey = null;
          }
        });
      } catch {
        // ignore
      }
    }
  }

  private resolveComboSpokenRank(combo: HandCombo, levelRank: number): number {
    const natural = combo.cards.find((c: Card) => !isWildcard(c, levelRank));
    return natural ? natural.rank : levelRank;
  }

  public playComboVoice(combo: HandCombo, levelRank: number) {
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;

    if (combo.type === 'four_jokers') {
      void this.playVoiceKey('four_jokers');
      return;
    }
    if (combo.type === 'straight_flush') {
      void this.playVoiceKey('straight_flush');
      return;
    }
    if (combo.type === 'bomb') {
      const n = combo.cards.length;
      const key = n <= 4 ? 'bomb_4' : n === 5 ? 'bomb_5' : n === 6 ? 'bomb_6' : 'bomb_big';
      void this.playVoiceKey(key);
      return;
    }
    if (combo.type === 'full_house') {
      void this.playVoiceKey('full_house');
      return;
    }
    if (combo.type === 'straight') {
      void this.playVoiceKey('straight');
      return;
    }
    if (combo.type === 'tube') {
      void this.playVoiceKey('tube');
      return;
    }
    if (combo.type === 'plate') {
      void this.playVoiceKey('plate');
      return;
    }

    const r = this.resolveComboSpokenRank(combo, levelRank);
    if (combo.type === 'single' && r >= 2 && r <= 16) {
      void this.playVoiceKey(`s_${r}`);
      return;
    }
    if (combo.type === 'pair' && r >= 2 && r <= 16) {
      void this.playVoiceKey(`p_${r}`);
      return;
    }
    if (combo.type === 'triple' && r >= 2 && r <= 14) {
      void this.playVoiceKey(`t_${r}`);
    }
  }

  public playPassVoice(cannotBeat = false) {
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    if (cannotBeat) {
      void this.playVoiceKey('pass_3');
    } else {
      const key = Math.random() < 0.6 ? 'pass_1' : 'pass_2';
      void this.playVoiceKey(key);
    }
  }

  public playEventVoice(event: 'jiefeng' | 'first_out' | 'win') {
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    void this.playVoiceKey(event);
  }

  public playFunnyVoice(voiceKey: string) {
    if (!voiceKey) return;
    this.playChatPop();
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    void this.playVoiceKey(voiceKey);
  }

  // ==================== CRISP CARD & TABLE SFX ====================

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    endFreq?: number
  ) {
    if (!this.sfxEnabled || this.sfxVolume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  private playNoiseBurst(duration: number, filterFreq: number, volume: number, delay = 0, q = 1.2) {
    if (!this.sfxEnabled || this.sfxVolume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public playSelect() {
    this.playNoiseBurst(0.028, 2900, 0.3);
    this.playTone(720, 0.032, 'triangle', 0.14, 0, 520);
  }

  public playCardSnap() {
    this.playNoiseBurst(0.06, 1850, 0.52);
    this.playTone(280, 0.06, 'triangle', 0.3, 0, 125);
    this.playNoiseBurst(0.035, 3300, 0.24, 0.02);
  }

  public playPass() {
    this.playTone(580, 0.04, 'sine', 0.24, 0, 380);
    this.playTone(430, 0.05, 'sine', 0.18, 0.055, 290);
  }

  public playCannotBeat() {
    this.playTone(400, 0.075, 'triangle', 0.2, 0, 300);
    this.playTone(300, 0.1, 'triangle', 0.18, 0.07, 220);
  }

  public playBomb() {
    this.playNoiseBurst(0.36, 380, 0.72, 0, 0.7);
    this.playNoiseBurst(0.22, 1150, 0.42, 0.04, 1.0);
    this.playTone(120, 0.36, 'sawtooth', 0.38, 0, 36);
    this.playTone(175, 0.24, 'triangle', 0.3, 0.03, 68);
  }

  public playFourJokersBlast() {
    this.playBomb();
    this.playNoiseBurst(0.42, 680, 0.56, 0.1, 0.8);
    this.playTone(95, 0.42, 'sawtooth', 0.36, 0.08, 32);
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.22, 'triangle', 0.22, 0.14 + idx * 0.05);
    });
  }

  public playStraightSweep() {
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.D5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.A5];
    notes.forEach((f, i) => {
      this.playTone(f, 0.11, 'triangle', 0.16, i * 0.036);
    });
    this.playNoiseBurst(0.14, 2600, 0.2, 0.02, 1.8);
  }

  public playStraightFlushFanfare() {
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.A5, CHIME_NOTES.C6];
    notes.forEach((f, i) => {
      this.playTone(f, 0.2, 'triangle', 0.22, i * 0.045);
    });
    this.playNoiseBurst(0.24, 1400, 0.38, 0.02, 1.0);
    this.playTone(150, 0.26, 'sawtooth', 0.24, 0, 58);
  }

  public playJiefengChime() {
    const notes = [CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6];
    notes.forEach((f, i) => {
      this.playTone(f, 0.18, 'sine', 0.2, i * 0.06);
    });
  }

  public playChatPop() {
    this.playTone(540, 0.045, 'sine', 0.2, 0, 880);
    this.playTone(920, 0.055, 'triangle', 0.16, 0.04, 720);
  }

  public playDealChime() {
    const notes = [CHIME_NOTES.C4, CHIME_NOTES.E4, CHIME_NOTES.G4, CHIME_NOTES.C5];
    notes.forEach((f, i) => {
      this.playTone(f, 0.16, 'triangle', 0.18, i * 0.055);
    });
  }

  public playTurnAlert() {
    this.playTone(CHIME_NOTES.G4, 0.1, 'sine', 0.18, 0);
    this.playTone(CHIME_NOTES.C5, 0.14, 'sine', 0.2, 0.075);
  }

  public playWin() {
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.24, 'triangle', 0.24, idx * 0.08);
    });
    setTimeout(() => {
      this.playEventVoice('win');
    }, 350);
  }
}

export const soundEngine = new SoundEngine();
