/**
 * 小程序音频引擎（腾讯大厂级声学打磨版）
 * - 背景音乐：wx.createInnerAudioContext 循环播放本地 bgm_guandan.mp3，播报语音时自动柔和闪避（Ducking）
 * - 真人语音：4 套神经网络女声语音包（甜美少女 / 软萌台妹 / 俏皮东北 / 温柔粤语），优先级排队不互掐
 * - 牌桌音效：分层 WebAudio 声学合成（纸牌轻弹、多层甩牌、发牌洗切、重低音炸弹、天王炸雷鸣、
 *   同花顺五声琶音、接风清风铃、倒计时最后5秒紧迫木鱼、胜负差异化音效、按钮清脆反馈）
 * 音量设置持久化到本地存储。
 */

const BGM_SRC = '/assets/audio/bgm_guandan.mp3';
const VOICE_BASE = '/assets/audio/voice';

const VOICE_PACKS = [
  { id: 'sweet', name: '甜美少女', dialect: '普通话', desc: '清甜活泼女声' },
  { id: 'taiwan', name: '软萌台妹', dialect: '台湾腔', desc: '温柔软糯甜妹' },
  { id: 'dongbei', name: '俏皮东北', dialect: '东北话', desc: '爽朗搞笑女声' },
  { id: 'cantonese', name: '温柔粤语', dialect: '粤语', desc: '港味甜美女声' },
];
const DEFAULT_VOICE_PACK = 'sweet';

const BGM_MAX_GAIN = 0.48;
const BGM_DUCK_FACTOR = 0.45;
const VOICE_MAX_GAIN = 1.0;
const SFX_MAX_GAIN = 0.82;

const DEFAULT_AUDIO_MIX = {
  bgmEnabled: true,
  voiceEnabled: true,
  sfxEnabled: true,
  bgmVolume: 0.5,
  voiceVolume: 0.92,
  sfxVolume: 0.65,
  voicePack: DEFAULT_VOICE_PACK,
};

const CHIME_NOTES = {
  A3: 220.0,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  G4: 392.0,
  A4: 440.0,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880.0,
  C6: 1046.5,
  E6: 1318.51,
};

function hasWx() {
  return typeof wx !== 'undefined';
}

function readStorage(key) {
  try {
    if (!hasWx()) return null;
    const v = wx.getStorageSync(key);
    return v === '' || v === undefined || v === null ? null : v;
  } catch (e) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (hasWx()) wx.setStorageSync(key, value);
  } catch (e) {
    // ignore
  }
}

class SoundEngine {
  constructor() {
    this.bgmEnabled = DEFAULT_AUDIO_MIX.bgmEnabled;
    this.voiceEnabled = DEFAULT_AUDIO_MIX.voiceEnabled;
    this.sfxEnabled = DEFAULT_AUDIO_MIX.sfxEnabled;
    this.bgmVolume = DEFAULT_AUDIO_MIX.bgmVolume;
    this.voiceVolume = DEFAULT_AUDIO_MIX.voiceVolume;
    this.sfxVolume = DEFAULT_AUDIO_MIX.sfxVolume;
    this.voicePack = DEFAULT_VOICE_PACK;

    this.bgmCtx = null;
    this.voiceCtx = null;
    this.activeVoiceKey = null;
    this.queuedVoiceKey = null;
    this.queueTimer = null;
    this.winVoiceTimer = null;
    this.bgmDuckTimer = null;
    this.bgmDucked = false;
    this.unlocked = false;
    this.pausedByHide = false;
    this.bgmPlaying = false;
    this.systemInterrupted = false;
    this.audioOptionsSet = false;
    this.interruptionBound = false;

    // 音频自愈：BGM 轮询看门狗 / 语音卡死看门狗 / 错误重建
    this.audioWatchTimer = null;
    this.bgmRetryTimer = null;
    this.bgmRestartTimer = null;
    this.bgmErrorCount = 0;
    this.bgmLastTime = -1;
    this.bgmStallTicks = 0;
    this.voiceWatchTimer = null;
    this.voiceStartedAt = 0;
    this.voicePlaySeq = 0;
    this.voiceErrorCount = 0;

    // WebAudio SFX
    this.audioCtx = null;
    this.sfxGain = null;
    this.noiseBuffer = null;
    this.sfxUnavailable = false;

    this.loadPersistedMix();
    this.ensureAudioOptions();
    this.listenInterruptions();
  }

  /** 全局音频选项：与微信内其他音频混播、静音开关下仍播放 */
  ensureAudioOptions() {
    if (this.audioOptionsSet) return;
    if (!hasWx() || typeof wx.setInnerAudioOption !== 'function') return;
    this.audioOptionsSet = true;
    try {
      wx.setInnerAudioOption({
        mixWithOther: true,
        obeyMuteSwitch: false,
        speakerOn: true,
        fail: () => {},
      });
    } catch (e) {}
  }

  /** 监听系统级音频中断（来电、语音通话等），中断结束后续播背景音乐 */
  listenInterruptions() {
    if (this.interruptionBound || !hasWx()) return;
    this.interruptionBound = true;
    try {
      if (typeof wx.onAudioInterruptionBegin === 'function') {
        wx.onAudioInterruptionBegin(() => {
          this.systemInterrupted = true;
          this.stopActiveVoice();
        });
      }
    } catch (e) {}
    try {
      if (typeof wx.onAudioInterruptionEnd === 'function') {
        wx.onAudioInterruptionEnd(() => {
          this.systemInterrupted = false;
          this.resumeSfxContext();
          if (this.unlocked && this.bgmEnabled && this.bgmVolume > 0 && !this.pausedByHide) {
            this.bgmPlaying = false;
            this.startBgm(true);
          }
        });
      }
    } catch (e) {}
  }

  /** 启动时预热音频上下文，避免首次操作时创建上下文打断背景音乐 */
  prepare() {
    this.ensureAudioOptions();
    this.listenInterruptions();
    this.ensureSfxContext();
    this.resumeSfxContext();
    this.startAudioWatchdog();
  }

  /** 周期性自愈：Android 上 InnerAudioContext / WebAudio 偶发静默失效时自动恢复 */
  startAudioWatchdog() {
    if (this.audioWatchTimer || !hasWx()) return;
    try {
      this.audioWatchTimer = setInterval(() => this.audioWatchdogTick(), 2500);
      if (this.audioWatchTimer && typeof this.audioWatchTimer.unref === 'function') {
        this.audioWatchTimer.unref();
      }
    } catch (e) {
      this.audioWatchTimer = null;
    }
  }

  audioWatchdogTick() {
    if (this.audioCtx) {
      try {
        if (this.audioCtx.state === 'suspended' || this.audioCtx.state === 'interrupted') {
          this.resumeSfxContext();
        } else if (this.audioCtx.state === 'closed') {
          this.audioCtx = null;
          this.sfxGain = null;
          this.sfxUnavailable = false;
          this.ensureSfxContext();
        }
      } catch (e) {}
    }
    if (!this.unlocked || this.pausedByHide || this.systemInterrupted) return;
    if (this.bgmEnabled && this.bgmVolume > 0) {
      let needRestart = false;
      if (!this.bgmCtx || !this.bgmPlaying) {
        needRestart = !this.bgmPlaying;
      } else {
        try {
          if (this.bgmCtx.paused === true) needRestart = true;
          const curTime = Number(this.bgmCtx.currentTime);
          if (!needRestart && isFinite(curTime)) {
            if (this.bgmLastTime >= 0 && Math.abs(curTime - this.bgmLastTime) < 0.02) {
              this.bgmStallTicks += 1;
            } else {
              this.bgmStallTicks = 0;
            }
            this.bgmLastTime = curTime;
            if (this.bgmStallTicks >= 3) {
              this.bgmStallTicks = 0;
              this.bgmLastTime = -1;
              needRestart = true;
              this.resetBgmCtx();
            }
          }
        } catch (e) {}
      }
      if (needRestart) {
        this.bgmPlaying = false;
        this.startBgm(true);
      }
    }
    if (this.activeVoiceKey && this.voiceStartedAt && Date.now() - this.voiceStartedAt > 7000) {
      this.activeVoiceKey = null;
      this.voiceStartedAt = 0;
      this.clearVoiceWatch();
      this.flushQueuedVoice();
    }
  }

  loadPersistedMix() {
    const savedSfx = readStorage('guandan_sfx');
    const savedBgm = readStorage('guandan_bgm');
    const savedVoice = readStorage('guandan_voice');
    const savedBgmVol = readStorage('guandan_bgm_vol');
    const savedVoiceVol = readStorage('guandan_voice_vol');
    const savedSfxVol = readStorage('guandan_sfx_vol');
    if (savedSfx !== null) this.sfxEnabled = savedSfx === '1';
    if (savedBgm !== null) this.bgmEnabled = savedBgm === '1';
    if (savedVoice !== null) this.voiceEnabled = savedVoice === '1';
    const parseVol = (raw) => {
      if (raw === null || raw === undefined || raw === '') return null;
      const v = Number(raw);
      if (!isFinite(v)) return null;
      return Math.max(0, Math.min(1, v));
    };
    const bv = parseVol(savedBgmVol);
    const vv = parseVol(savedVoiceVol);
    const sv = parseVol(savedSfxVol);
    if (bv !== null) this.bgmVolume = bv;
    if (vv !== null) this.voiceVolume = vv;
    if (sv !== null) this.sfxVolume = sv;
    const savedPack = readStorage('guandan_voice_pack');
    if (savedPack && VOICE_PACKS.some((p) => p.id === savedPack)) {
      this.voicePack = savedPack;
    }
  }

  persistMix() {
    writeStorage('guandan_bgm', this.bgmEnabled ? '1' : '0');
    writeStorage('guandan_voice', this.voiceEnabled ? '1' : '0');
    writeStorage('guandan_sfx', this.sfxEnabled ? '1' : '0');
    writeStorage('guandan_bgm_vol', this.bgmVolume.toFixed(2));
    writeStorage('guandan_voice_vol', this.voiceVolume.toFixed(2));
    writeStorage('guandan_sfx_vol', this.sfxVolume.toFixed(2));
    writeStorage('guandan_voice_pack', this.voicePack);
  }

  effectiveBgmGain() {
    if (!this.bgmEnabled) return 0;
    const base = this.bgmVolume * BGM_MAX_GAIN;
    return this.bgmDucked ? base * BGM_DUCK_FACTOR : base;
  }

  effectiveVoiceGain() {
    return this.voiceEnabled ? this.voiceVolume * VOICE_MAX_GAIN : 0;
  }

  effectiveSfxGain() {
    return this.sfxEnabled ? this.sfxVolume * SFX_MAX_GAIN : 0;
  }

  /** 播报语音期间自动柔和压低背景音乐，不暂停不打断，结束后恢复 */
  duckBgm(active) {
    if (this.bgmDuckTimer) {
      clearTimeout(this.bgmDuckTimer);
      this.bgmDuckTimer = null;
    }
    if (active) {
      this.bgmDucked = true;
      this.applyBgmVolume();
      // 兜底：若某些机型未触发 onEnded，3.2 秒后自动恢复音量
      this.bgmDuckTimer = setTimeout(() => {
        this.bgmDuckTimer = null;
        this.bgmDucked = false;
        this.applyBgmVolume();
      }, 3200);
    } else {
      this.bgmDucked = false;
      this.applyBgmVolume();
    }
  }

  applyBgmVolume() {
    if (!this.bgmCtx) return;
    try {
      this.bgmCtx.volume = this.effectiveBgmGain();
    } catch (e) {}
  }

  getVoicePacks() {
    return VOICE_PACKS.slice();
  }

  getVoicePack() {
    return this.voicePack || DEFAULT_VOICE_PACK;
  }

  setVoicePack(packId, withPreview) {
    this.unlockAudio();
    if (!VOICE_PACKS.some((p) => p.id === packId)) return this.getMixState();
    this.voicePack = packId;
    if (!this.voiceEnabled) this.voiceEnabled = true;
    this.persistMix();
    if (withPreview !== false) {
      this.stopActiveVoice();
      this.playVoiceKeyNow('chat_tea');
    }
    return this.getMixState();
  }

  getMixState() {
    return {
      bgmEnabled: this.bgmEnabled,
      voiceEnabled: this.voiceEnabled,
      sfxEnabled: this.sfxEnabled,
      bgmVolume: this.bgmVolume,
      voiceVolume: this.voiceVolume,
      sfxVolume: this.sfxVolume,
      voicePack: this.voicePack,
    };
  }

  // ==================== 生命周期 ====================

  unlockAudio() {
    this.unlocked = true;
    this.pausedByHide = false;
    this.ensureAudioOptions();
    this.ensureSfxContext();
    this.resumeSfxContext();
    this.startAudioWatchdog();
    if (this.bgmEnabled && this.bgmVolume > 0) this.startBgm();
  }

  onAppHide() {
    this.pausedByHide = true;
    this.pauseBgm();
    this.stopActiveVoice();
  }

  onAppShow() {
    this.pausedByHide = false;
    this.systemInterrupted = false;
    this.ensureAudioOptions();
    this.startAudioWatchdog();
    this.resumeSfxContext();
    if (this.unlocked && this.bgmEnabled && this.bgmVolume > 0) {
      let needResume = !this.bgmPlaying;
      if (!needResume && this.bgmCtx) {
        try {
          if (this.bgmCtx.paused === true) needResume = true;
        } catch (e) {}
      }
      if (needResume) this.startBgm(true);
    }
  }

  // ==================== 背景音乐 ====================

  canPlayBgm() {
    return Boolean(
      this.bgmEnabled &&
        this.bgmVolume > 0 &&
        this.unlocked &&
        !this.pausedByHide &&
        !this.systemInterrupted
    );
  }

  ensureBgmCtx() {
    if (this.bgmCtx || !hasWx() || typeof wx.createInnerAudioContext !== 'function') return this.bgmCtx;
    this.ensureAudioOptions();
    try {
      const ctx = wx.createInnerAudioContext({ useWebAudioImplement: false });
      ctx.src = BGM_SRC;
      ctx.loop = true;
      ctx.volume = this.effectiveBgmGain();
      ctx.onPlay(() => {
        if (this.bgmCtx !== ctx) return;
        this.bgmPlaying = true;
        this.bgmErrorCount = 0;
        this.bgmLastTime = -1;
        this.bgmStallTicks = 0;
      });
      ctx.onPause(() => {
        if (this.bgmCtx !== ctx) return;
        this.bgmPlaying = false;
      });
      ctx.onStop(() => {
        if (this.bgmCtx !== ctx) return;
        this.bgmPlaying = false;
      });
      ctx.onEnded(() => {
        if (this.bgmCtx !== ctx) return;
        this.bgmPlaying = false;
        if (this.canPlayBgm()) {
          if (this.bgmRestartTimer) clearTimeout(this.bgmRestartTimer);
          this.bgmRestartTimer = setTimeout(() => {
            this.bgmRestartTimer = null;
            if (this.canPlayBgm() && (!this.bgmCtx || !this.bgmPlaying)) {
              this.bgmPlaying = false;
              this.startBgm(true);
            }
          }, 60);
          if (this.bgmRestartTimer && typeof this.bgmRestartTimer.unref === 'function') {
            this.bgmRestartTimer.unref();
          }
        }
      });
      ctx.onError(() => {
        if (this.bgmCtx !== ctx) return;
        this.bgmPlaying = false;
        this.bgmCtx = null;
        this.bgmErrorCount += 1;
        try {
          if (typeof ctx.destroy === 'function') ctx.destroy();
        } catch (e) {}
        const delay = Math.min(5000, 250 * Math.pow(2, Math.min(4, this.bgmErrorCount)));
        this.scheduleBgmRecovery(delay);
      });
      this.bgmCtx = ctx;
    } catch (e) {
      this.bgmCtx = null;
    }
    return this.bgmCtx;
  }

  scheduleBgmRecovery(delay) {
    if (this.bgmRetryTimer) return;
    const wait = Math.max(80, Number(delay) || 300);
    this.bgmRetryTimer = setTimeout(() => {
      this.bgmRetryTimer = null;
      if (!this.canPlayBgm()) return;
      this.bgmPlaying = false;
      this.startBgm(true);
    }, wait);
    if (this.bgmRetryTimer && typeof this.bgmRetryTimer.unref === 'function') {
      this.bgmRetryTimer.unref();
    }
  }

  resetBgmCtx() {
    const ctx = this.bgmCtx;
    this.bgmCtx = null;
    this.bgmPlaying = false;
    this.bgmLastTime = -1;
    this.bgmStallTicks = 0;
    if (ctx) {
      try {
        if (typeof ctx.destroy === 'function') ctx.destroy();
      } catch (e) {}
    }
  }

  startBgm(forceRestart) {
    if (!this.canPlayBgm()) return;
    const ctx = this.ensureBgmCtx();
    if (!ctx) return;
    this.applyBgmVolume();
    if (this.bgmPlaying && !forceRestart) return;
    try {
      if (!forceRestart && ctx.paused === false) {
        this.bgmPlaying = true;
        return;
      }
    } catch (e) {}
    this.bgmPlaying = true;
    try {
      ctx.play();
    } catch (e) {
      this.bgmPlaying = false;
      this.scheduleBgmRecovery(400);
    }
  }

  pauseBgm() {
    this.bgmPlaying = false;
    this.bgmLastTime = -1;
    this.bgmStallTicks = 0;
    if (this.bgmRestartTimer) {
      clearTimeout(this.bgmRestartTimer);
      this.bgmRestartTimer = null;
    }
    if (!this.bgmCtx) return;
    try {
      this.bgmCtx.pause();
    } catch (e) {}
  }

  resumeSfxContext() {
    const ctx = this.audioCtx;
    if (!ctx) return;
    try {
      if (ctx.state === 'closed') {
        this.audioCtx = null;
        this.sfxGain = null;
        this.sfxUnavailable = false;
        this.ensureSfxContext();
        return;
      }
      if (typeof ctx.resume === 'function' && (ctx.state === 'suspended' || ctx.state === 'interrupted')) {
        const ret = ctx.resume();
        if (ret && typeof ret.catch === 'function') ret.catch(() => {});
      }
    } catch (e) {}
  }

  // ==================== 语音包 ====================

  ensureVoiceCtx() {
    if (this.voiceCtx || !hasWx() || typeof wx.createInnerAudioContext !== 'function') return this.voiceCtx;
    this.ensureAudioOptions();
    try {
      const ctx = wx.createInnerAudioContext({ useWebAudioImplement: false });
      ctx.volume = this.effectiveVoiceGain();
      ctx.onEnded(() => {
        if (this.voiceCtx !== ctx) return;
        this.finishVoicePlayback(false);
      });
      ctx.onError(() => {
        if (this.voiceCtx !== ctx) return;
        this.finishVoicePlayback(true);
      });
      this.voiceCtx = ctx;
    } catch (e) {
      this.voiceCtx = null;
    }
    return this.voiceCtx;
  }

  finishVoicePlayback(failed) {
    this.clearVoiceWatch();
    this.activeVoiceKey = null;
    this.voiceStartedAt = 0;
    if (failed) {
      this.voiceErrorCount += 1;
      this.resetVoiceCtx();
    } else {
      this.voiceErrorCount = 0;
    }
    if (!this.queuedVoiceKey) this.duckBgm(false);
    this.flushQueuedVoice();
  }

  resetVoiceCtx() {
    const ctx = this.voiceCtx;
    this.voiceCtx = null;
    if (ctx) {
      try {
        if (typeof ctx.destroy === 'function') ctx.destroy();
      } catch (e) {}
    }
  }

  clearVoiceWatch() {
    if (this.voiceWatchTimer) {
      clearTimeout(this.voiceWatchTimer);
      this.voiceWatchTimer = null;
    }
  }

  armVoiceWatch(key) {
    this.clearVoiceWatch();
    const seq = this.voicePlaySeq;
    this.voiceWatchTimer = setTimeout(() => {
      this.voiceWatchTimer = null;
      if (this.voicePlaySeq !== seq) return;
      if (this.activeVoiceKey !== key) return;
      this.activeVoiceKey = null;
      this.voiceStartedAt = 0;
      if (!this.queuedVoiceKey) this.duckBgm(false);
      this.flushQueuedVoice();
    }, 7000);
    if (this.voiceWatchTimer && typeof this.voiceWatchTimer.unref === 'function') {
      this.voiceWatchTimer.unref();
    }
  }

  isHighPriorityVoice(key) {
    if (!key) return false;
    return (
      key.indexOf('bomb_') === 0 ||
      key === 'straight_flush' ||
      key === 'four_jokers' ||
      key === 'first_out' ||
      key === 'jiefeng' ||
      key === 'win'
    );
  }

  isPassVoice(key) {
    return key === 'pass_1' || key === 'pass_2' || key === 'pass_3';
  }

  stopActiveVoice() {
    this.queuedVoiceKey = null;
    this.clearVoiceWatch();
    if (this.queueTimer) {
      clearTimeout(this.queueTimer);
      this.queueTimer = null;
    }
    if (this.winVoiceTimer) {
      clearTimeout(this.winVoiceTimer);
      this.winVoiceTimer = null;
    }
    if (this.voiceCtx) {
      try {
        this.voiceCtx.stop();
      } catch (e) {}
    }
    this.activeVoiceKey = null;
    this.voiceStartedAt = 0;
    this.duckBgm(false);
  }

  flushQueuedVoice() {
    const nextKey = this.queuedVoiceKey;
    this.queuedVoiceKey = null;
    if (!nextKey || !this.voiceEnabled || this.voiceVolume <= 0) {
      this.duckBgm(false);
      return;
    }
    if (this.queueTimer) clearTimeout(this.queueTimer);
    this.queueTimer = setTimeout(() => {
      this.queueTimer = null;
      if (this.activeVoiceKey) return;
      this.playVoiceKeyNow(nextKey);
    }, 60);
    if (this.queueTimer && typeof this.queueTimer.unref === 'function') {
      this.queueTimer.unref();
    }
  }

  playVoiceKey(key) {
    if (!this.voiceEnabled || this.voiceVolume <= 0 || !key) return;
    const ctx = this.ensureVoiceCtx();
    if (!ctx) return;
    if (this.activeVoiceKey) {
      if (this.voiceStartedAt && Date.now() - this.voiceStartedAt > 7000) {
        this.clearVoiceWatch();
        this.activeVoiceKey = null;
        this.voiceStartedAt = 0;
      } else {
        if (this.isHighPriorityVoice(this.activeVoiceKey) && this.isPassVoice(key)) return;
        this.queuedVoiceKey = key;
        if (!this.voiceWatchTimer) this.armVoiceWatch(this.activeVoiceKey);
        return;
      }
    }
    this.playVoiceKeyNow(key);
  }

  playVoiceKeyNow(key) {
    if (!this.voiceEnabled || this.voiceVolume <= 0 || !key) return;
    const ctx = this.ensureVoiceCtx();
    if (!ctx) return;
    this.voicePlaySeq += 1;
    this.activeVoiceKey = key;
    this.voiceStartedAt = Date.now();
    this.armVoiceWatch(key);
    this.duckBgm(true);
    try {
      ctx.stop();
      ctx.src = `${VOICE_BASE}/${this.voicePack || DEFAULT_VOICE_PACK}/${key}.mp3`;
      ctx.volume = this.effectiveVoiceGain();
      ctx.play();
    } catch (e) {
      this.clearVoiceWatch();
      this.activeVoiceKey = null;
      this.voiceStartedAt = 0;
      this.duckBgm(false);
      this.resetVoiceCtx();
    }
  }

  previewVoice() {
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    if (this.activeVoiceKey) return;
    this.playVoiceKeyNow('p_14');
  }

  playComboVoice(combo, levelRank) {
    if (!combo || !this.voiceEnabled || this.voiceVolume <= 0) return;
    if (combo.type === 'four_jokers') return this.playVoiceKey('four_jokers');
    if (combo.type === 'straight_flush') return this.playVoiceKey('straight_flush');
    if (combo.type === 'bomb') {
      const n = combo.cards.length;
      const key = n <= 4 ? 'bomb_4' : n === 5 ? 'bomb_5' : n === 6 ? 'bomb_6' : 'bomb_big';
      return this.playVoiceKey(key);
    }
    if (combo.type === 'full_house') return this.playVoiceKey('full_house');
    if (combo.type === 'straight') return this.playVoiceKey('straight');
    if (combo.type === 'tube') return this.playVoiceKey('tube');
    if (combo.type === 'plate') return this.playVoiceKey('plate');

    let natural = null;
    for (let i = 0; i < combo.cards.length; i++) {
      const c = combo.cards[i];
      const wild = c.suit === 'hearts' && c.rank === levelRank;
      if (!wild) {
        natural = c;
        break;
      }
    }
    const r = natural ? natural.rank : levelRank;
    if (combo.type === 'single' && r >= 2 && r <= 16) return this.playVoiceKey(`s_${r}`);
    if (combo.type === 'pair' && r >= 2 && r <= 16) return this.playVoiceKey(`p_${r}`);
    if (combo.type === 'triple' && r >= 2 && r <= 14) return this.playVoiceKey(`t_${r}`);
  }

  playPassVoice(cannotBeat) {
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    if (cannotBeat) this.playVoiceKey('pass_3');
    else this.playVoiceKey(Math.random() < 0.6 ? 'pass_1' : 'pass_2');
  }

  playEventVoice(event) {
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    this.playVoiceKey(event);
  }

  playFunnyVoice(voiceKey) {
    if (!voiceKey) return;
    this.playChatPop();
    if (!this.voiceEnabled || this.voiceVolume <= 0) return;
    this.playVoiceKey(voiceKey);
  }

  // ==================== 音量控制 ====================

  toggleSfx() {
    this.unlockAudio();
    const anyOn = this.sfxEnabled || this.voiceEnabled;
    this.sfxEnabled = !anyOn;
    this.voiceEnabled = !anyOn;
    this.syncSfxGain();
    this.persistMix();
    if (this.sfxEnabled) this.playSelect();
    else this.stopActiveVoice();
    return this.getMixState();
  }

  toggleBgm() {
    this.unlockAudio();
    this.bgmEnabled = !this.bgmEnabled;
    this.persistMix();
    if (this.bgmEnabled) this.startBgm();
    else this.pauseBgm();
    return this.getMixState();
  }

  setBgmEnabled(enabled) {
    this.unlockAudio();
    this.bgmEnabled = Boolean(enabled);
    this.persistMix();
    if (this.bgmEnabled) this.startBgm();
    else this.pauseBgm();
    return this.getMixState();
  }

  setVoiceEnabled(enabled) {
    this.unlockAudio();
    this.voiceEnabled = Boolean(enabled);
    this.persistMix();
    if (!this.voiceEnabled) this.stopActiveVoice();
    return this.getMixState();
  }

  setSfxEnabled(enabled) {
    this.unlockAudio();
    this.sfxEnabled = Boolean(enabled);
    this.syncSfxGain();
    this.persistMix();
    if (this.sfxEnabled) this.playSelect();
    return this.getMixState();
  }

  setBgmVolume(vol) {
    this.unlockAudio();
    this.bgmVolume = Math.max(0, Math.min(1, vol));
    if (this.bgmVolume > 0 && !this.bgmEnabled) {
      this.bgmEnabled = true;
      this.startBgm();
    }
    this.applyBgmVolume();
    this.persistMix();
    return this.getMixState();
  }

  setVoiceVolume(vol) {
    this.unlockAudio();
    this.voiceVolume = Math.max(0, Math.min(1, vol));
    if (this.voiceVolume > 0 && !this.voiceEnabled) this.voiceEnabled = true;
    if (this.voiceCtx) {
      try {
        this.voiceCtx.volume = this.effectiveVoiceGain();
      } catch (e) {}
    }
    this.persistMix();
    return this.getMixState();
  }

  setSfxVolume(vol) {
    this.unlockAudio();
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    if (this.sfxVolume > 0 && !this.sfxEnabled) this.sfxEnabled = true;
    this.syncSfxGain();
    this.persistMix();
    return this.getMixState();
  }

  resetAudioDefaults() {
    this.unlockAudio();
    this.bgmEnabled = DEFAULT_AUDIO_MIX.bgmEnabled;
    this.voiceEnabled = DEFAULT_AUDIO_MIX.voiceEnabled;
    this.sfxEnabled = DEFAULT_AUDIO_MIX.sfxEnabled;
    this.bgmVolume = DEFAULT_AUDIO_MIX.bgmVolume;
    this.voiceVolume = DEFAULT_AUDIO_MIX.voiceVolume;
    this.sfxVolume = DEFAULT_AUDIO_MIX.sfxVolume;
    this.voicePack = DEFAULT_VOICE_PACK;
    this.syncSfxGain();
    this.persistMix();
    this.applyBgmVolume();
    if (this.bgmEnabled) this.startBgm();
    this.playSelect();
    return this.getMixState();
  }

  // ==================== 分层声学 WebAudio 合成音效 ====================

  ensureSfxContext() {
    if (this.audioCtx) {
      try {
        if (this.audioCtx.state !== 'closed') return this.audioCtx;
      } catch (e) {}
      this.audioCtx = null;
      this.sfxGain = null;
    }
    if (this.sfxUnavailable) return this.audioCtx;
    if (!hasWx() || typeof wx.createWebAudioContext !== 'function') {
      this.sfxUnavailable = true;
      return null;
    }
    try {
      const ctx = wx.createWebAudioContext();
      if (!ctx) {
        this.sfxUnavailable = true;
        return null;
      }
      const gain = ctx.createGain();
      gain.gain.value = this.effectiveSfxGain();
      gain.connect(ctx.destination);
      this.audioCtx = ctx;
      this.sfxGain = gain;

      const sampleRate = ctx.sampleRate || 44100;
      const len = Math.floor(sampleRate * 0.55);
      const buffer = ctx.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    } catch (e) {
      this.sfxUnavailable = true;
      this.audioCtx = null;
      this.sfxGain = null;
    }
    return this.audioCtx;
  }

  syncSfxGain() {
    if (!this.audioCtx || !this.sfxGain) return;
    try {
      this.sfxGain.gain.value = this.effectiveSfxGain();
    } catch (e) {}
  }

  playTone(freq, duration, type, volume, delay, endFreq) {
    if (!this.sfxEnabled || this.sfxVolume <= 0) return;
    const ctx = this.audioCtx;
    if (!ctx || !this.sfxGain) return;
    try {
      const now = ctx.currentTime + (delay || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    } catch (e) {}
  }

  playNoiseBurst(duration, filterFreq, volume, delay, q, filterType) {
    if (!this.sfxEnabled || this.sfxVolume <= 0) return;
    const ctx = this.audioCtx;
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;
    try {
      const now = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType || 'bandpass';
      filter.frequency.setValueAtTime(filterFreq, now);
      filter.Q.value = q || 1.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now);
      src.stop(now + duration + 0.02);
    } catch (e) {}
  }

  /** 清脆拟真选牌（覆膜纸牌轻弹声） */
  playSelect() {
    this.ensureSfxContext();
    this.playNoiseBurst(0.022, 3400, 0.34, 0, 1.8, 'highpass');
    this.playNoiseBurst(0.028, 1700, 0.18, 0.003, 1.4);
    this.playTone(860, 0.028, 'triangle', 0.14, 0, 610);
  }

  /** 按钮清脆触感音 */
  playButtonTap() {
    this.ensureSfxContext();
    this.playNoiseBurst(0.016, 4200, 0.2, 0, 2.0, 'highpass');
    this.playTone(980, 0.024, 'sine', 0.12, 0, 740);
  }

  /** 拟真落桌拍牌（纸牌空气风声 + 绒布闷击 + 尾音回弹） */
  playCardSnap(cardCount) {
    this.ensureSfxContext();
    const n = Math.max(1, Math.min(6, Number(cardCount) || 1));
    this.playNoiseBurst(0.055, 2200, 0.48, 0, 1.1);
    this.playTone(230, 0.065, 'triangle', 0.32, 0, 96);
    this.playNoiseBurst(0.032, 3800, 0.26, 0.018, 1.5, 'highpass');
    if (n >= 2) {
      const steps = Math.min(3, n - 1);
      for (let i = 1; i <= steps; i++) {
        this.playNoiseBurst(0.03, 2700 + i * 320, 0.22, i * 0.024, 1.5);
      }
    }
  }

  /** 过牌柔和下沉提示 */
  playPass() {
    this.ensureSfxContext();
    this.playTone(540, 0.045, 'sine', 0.2, 0, 390);
    this.playTone(410, 0.06, 'sine', 0.16, 0.05, 280);
  }

  /** 要不起提示 */
  playCannotBeat() {
    this.ensureSfxContext();
    this.playTone(390, 0.08, 'triangle', 0.2, 0, 290);
    this.playTone(290, 0.11, 'triangle', 0.18, 0.075, 210);
  }

  /** 炸弹重低音爆裂（4炸起，6炸以上附加金属余震） */
  playBomb(bombSize) {
    this.ensureSfxContext();
    const heavy = Number(bombSize) >= 6;
    this.playNoiseBurst(0.42, 320, 0.78, 0, 0.65);
    this.playNoiseBurst(0.26, 1250, 0.48, 0.035, 1.0);
    this.playNoiseBurst(0.14, 3400, 0.32, 0.06, 1.4, 'highpass');
    this.playTone(135, 0.4, 'sawtooth', 0.42, 0, 34);
    this.playTone(195, 0.26, 'triangle', 0.32, 0.025, 62);
    if (heavy) {
      this.playTone(CHIME_NOTES.G5, 0.24, 'triangle', 0.18, 0.12, CHIME_NOTES.C6);
    }
  }

  /** 天王炸：雷霆重击 + 帝王铜管华彩 */
  playFourJokersBlast() {
    this.ensureSfxContext();
    this.playBomb(8);
    this.playNoiseBurst(0.5, 620, 0.62, 0.09, 0.75);
    this.playTone(92, 0.48, 'sawtooth', 0.4, 0.07, 28);
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6, CHIME_NOTES.E6];
    notes.forEach((n, idx) => this.playTone(n, 0.24, 'triangle', 0.24, 0.13 + idx * 0.048));
  }

  /** 顺子 / 连对 / 钢板：丝滑刷牌滑音 + 玉磬五声 */
  playStraightSweep() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.D5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.A5];
    notes.forEach((f, i) => {
      this.playTone(f, 0.12, 'triangle', 0.18, i * 0.034);
      this.playNoiseBurst(0.025, 2500 + i * 260, 0.15, i * 0.032, 1.6);
    });
  }

  /** 同花顺：金光琶音 + 威严冲击 */
  playStraightFlushFanfare() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.A5, CHIME_NOTES.C6, CHIME_NOTES.E6];
    notes.forEach((f, i) => this.playTone(f, 0.22, 'triangle', 0.22, i * 0.042));
    this.playNoiseBurst(0.28, 1500, 0.42, 0.02, 1.0);
    this.playTone(155, 0.28, 'sawtooth', 0.26, 0, 56);
  }

  /** 接风成功：清风玉铃 */
  playJiefengChime() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6, CHIME_NOTES.E6];
    notes.forEach((f, i) => this.playTone(f, 0.2, 'sine', 0.2, i * 0.055));
    this.playNoiseBurst(0.14, 3200, 0.18, 0, 2.0, 'highpass');
  }

  /** 快捷语音气泡弹出音 */
  playChatPop() {
    this.ensureSfxContext();
    this.playTone(580, 0.045, 'sine', 0.2, 0, 920);
    this.playTone(960, 0.055, 'triangle', 0.16, 0.038, 760);
  }

  /** 发牌仪式：高速洗切叠牌 + 开局清磬 */
  playDealChime() {
    this.ensureSfxContext();
    for (let i = 0; i < 6; i++) {
      this.playNoiseBurst(0.024, 2400 + i * 220, 0.22, i * 0.042, 1.6);
    }
    const notes = [CHIME_NOTES.C4, CHIME_NOTES.E4, CHIME_NOTES.G4, CHIME_NOTES.C5];
    notes.forEach((f, i) => this.playTone(f, 0.18, 'triangle', 0.18, 0.12 + i * 0.055));
  }

  /** 轮到你出牌提示音 */
  playTurnAlert() {
    this.ensureSfxContext();
    this.playTone(CHIME_NOTES.G4, 0.09, 'sine', 0.18, 0);
    this.playTone(CHIME_NOTES.C5, 0.15, 'sine', 0.22, 0.07);
  }

  /** 倒计时最后 5 秒紧迫节拍音 */
  playTickUrgent(secLeft) {
    this.ensureSfxContext();
    const pitch = Number(secLeft) <= 2 ? 1120 : 880;
    this.playTone(pitch, 0.045, 'triangle', 0.22, 0, pitch * 0.82);
    this.playNoiseBurst(0.018, 3600, 0.18, 0, 2.2, 'highpass');
  }

  /** 胜利号角 + 甜美胜利语音（支持退出牌桌自动取消定时器） */
  playWin() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6, CHIME_NOTES.E6];
    notes.forEach((n, idx) => this.playTone(n, 0.28, 'triangle', 0.24, idx * 0.075));
    this.playTone(CHIME_NOTES.C4, 0.45, 'sine', 0.2, 0.3);
    if (this.winVoiceTimer) clearTimeout(this.winVoiceTimer);
    this.winVoiceTimer = setTimeout(() => {
      this.winVoiceTimer = null;
      this.playEventVoice('win');
    }, 340);
  }

  /** 惜败柔和落幕和弦（不误播胜利语音） */
  playLose() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.E5, CHIME_NOTES.D5, CHIME_NOTES.C5, CHIME_NOTES.A4];
    notes.forEach((n, idx) => this.playTone(n, 0.24, 'sine', 0.18, idx * 0.11));
    this.playTone(CHIME_NOTES.A3, 0.42, 'triangle', 0.14, 0.33);
  }
}

const soundEngine = new SoundEngine();

module.exports = {
  soundEngine,
  DEFAULT_AUDIO_MIX,
  VOICE_PACKS,
  DEFAULT_VOICE_PACK,
};
