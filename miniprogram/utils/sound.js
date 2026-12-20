/**
 * 小程序音频引擎
 * - 背景音乐：wx.createInnerAudioContext 循环播放本地 bgm_guandan.mp3
 * - 真人语音：本地 voice/*.mp3 语音包（出牌报牌、不出、炸弹、头游、接风、搞笑语音）
 * - 牌桌音效：优先使用 wx.createWebAudioContext 合成（不支持时静默降级）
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
const VOICE_MAX_GAIN = 1.0;
const SFX_MAX_GAIN = 0.8;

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
        fail: () => {
          // 低版本基础库可能不支持，忽略即可
        },
      });
    } catch (e) {
      // ignore
    }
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
    } catch (e) {
      // ignore
    }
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
    } catch (e) {
      // ignore
    }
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
    // WebAudio 上下文被系统挂起时主动唤醒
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
          // 部分 Android 机型 paused 标志不准：音乐进度连续多拍不前进视为卡死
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
              // 进度卡死时直接重建实例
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
    // 语音看门狗：单条语音回调丢失时主动释放，避免后续语音永远排队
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
    return this.bgmEnabled ? this.bgmVolume * BGM_MAX_GAIN : 0;
  }

  effectiveVoiceGain() {
    return this.voiceEnabled ? this.voiceVolume * VOICE_MAX_GAIN : 0;
  }

  effectiveSfxGain() {
    return this.sfxEnabled ? this.sfxVolume * SFX_MAX_GAIN : 0;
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
      // 后台切回：只要没有真的在播就续播（兼容部分 Android 机型暂停事件丢失）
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
        // loop 失效兜底：按需续播（不掐断正在播放的实例）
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
        // 音频实例失效（如系统回收、解码异常）：销毁重建并退避续播，避免 BGM 突然消失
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
    try {
      ctx.volume = this.effectiveBgmGain();
    } catch (e) {
      // ignore
    }
    // 关键：已经在播放时不要重复调用 play()，否则每次点击都会掐断/重头播放背景音乐
    if (this.bgmPlaying && !forceRestart) return;
    try {
      if (!forceRestart && ctx.paused === false) {
        this.bgmPlaying = true;
        return;
      }
    } catch (e) {
      // ignore
    }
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
    } catch (e) {
      // ignore
    }
  }

  /** 系统中断/后台恢复时，唤醒处于 suspended 的 WebAudio 上下文 */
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
    } catch (e) {
      // ignore
    }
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
      // 显式 stop 也会触发 onStop：不要把新一次播报的状态清掉，这里不作处理
      this.voiceCtx = ctx;
    } catch (e) {
      this.voiceCtx = null;
    }
    return this.voiceCtx;
  }

  /** 语音播放结束（正常或失败）后的清理与队列续播 */
  finishVoicePlayback(failed) {
    if (!failed && this.activeVoiceKey && this.voiceStartedAt && Date.now() - this.voiceStartedAt < 150) {
      // 旧实例被 stop 后迟到的 onEnded，忽略，避免误清刚开启的新播报
      return;
    }
    this.clearVoiceWatch();
    this.activeVoiceKey = null;
    this.voiceStartedAt = 0;
    if (failed) {
      this.voiceErrorCount += 1;
      // 语音上下文损坏时重建，避免一次异常后长期无声
      this.resetVoiceCtx();
    } else {
      this.voiceErrorCount = 0;
    }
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

  /** 单条语音最长约 5 秒；超时仍未收到 onEnded 时主动释放，防止语音永久卡死 */
  armVoiceWatch(key) {
    this.clearVoiceWatch();
    const seq = this.voicePlaySeq;
    this.voiceWatchTimer = setTimeout(() => {
      this.voiceWatchTimer = null;
      if (this.voicePlaySeq !== seq) return;
      if (this.activeVoiceKey !== key) return;
      this.activeVoiceKey = null;
      this.voiceStartedAt = 0;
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
    if (this.voiceCtx) {
      try {
        this.voiceCtx.stop();
      } catch (e) {
        // ignore
      }
    }
    this.activeVoiceKey = null;
    this.voiceStartedAt = 0;
  }

  flushQueuedVoice() {
    const nextKey = this.queuedVoiceKey;
    this.queuedVoiceKey = null;
    if (!nextKey || !this.voiceEnabled || this.voiceVolume <= 0) return;
    if (this.queueTimer) clearTimeout(this.queueTimer);
    this.queueTimer = setTimeout(() => {
      this.queueTimer = null;
      if (this.activeVoiceKey) return;
      this.playVoiceKeyNow(nextKey);
    }, 60);
    if (this.queueTimer && typeof this.queueTimer.unref === 'function') this.queueTimer.unref();
  }

  playVoiceKey(key) {
    if (!this.voiceEnabled || this.voiceVolume <= 0 || !key) return;
    const ctx = this.ensureVoiceCtx();
    if (!ctx) return;
    if (this.activeVoiceKey) {
      // 兜底：即使 onEnded 丢失，也不能让 activeVoiceKey 永久占位
      if (this.voiceStartedAt && Date.now() - this.voiceStartedAt > 7000) {
        this.clearVoiceWatch();
        this.activeVoiceKey = null;
        this.voiceStartedAt = 0;
      } else {
        // 高优先级播报不被“不出”打断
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
    try {
      ctx.stop();
      ctx.src = `${VOICE_BASE}/${this.voicePack || DEFAULT_VOICE_PACK}/${key}.mp3`;
      ctx.volume = this.effectiveVoiceGain();
      ctx.play();
    } catch (e) {
      this.clearVoiceWatch();
      this.activeVoiceKey = null;
      this.voiceStartedAt = 0;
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
    if (this.bgmCtx) {
      try {
        this.bgmCtx.volume = this.effectiveBgmGain();
      } catch (e) {
        // ignore
      }
    }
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
      } catch (e) {
        // ignore
      }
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
    if (this.bgmCtx) {
      try {
        this.bgmCtx.volume = this.effectiveBgmGain();
      } catch (e) {
        // ignore
      }
    }
    if (this.bgmEnabled) this.startBgm();
    this.playSelect();
    return this.getMixState();
  }

  // ==================== WebAudio 合成音效 ====================

  ensureSfxContext() {
    if (this.sfxUnavailable) return null;
    if (this.audioCtx) {
      try {
        if (this.audioCtx.state !== 'closed') return this.audioCtx;
      } catch (e) {}
      this.audioCtx = null;
      this.sfxGain = null;
    }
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

      // 0.45s 白噪声，用于发牌、拍牌、爆炸声
      const sampleRate = ctx.sampleRate || 44100;
      const len = Math.floor(sampleRate * 0.45);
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
    } catch (e) {
      // ignore
    }
  }

  playTone(freq, duration, type, volume, delay, endFreq) {
    if (!this.sfxEnabled || this.sfxVolume <= 0) return;
    this.ensureSfxContext();
    this.resumeSfxContext();
    const ctx = this.audioCtx;
    if (!ctx || !this.sfxGain) return;
    try {
      const now = ctx.currentTime + (delay || 0);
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
    } catch (e) {
      // ignore
    }
  }

  playNoiseBurst(duration, filterFreq, volume, delay, q) {
    if (!this.sfxEnabled || this.sfxVolume <= 0) return;
    this.ensureSfxContext();
    this.resumeSfxContext();
    const ctx = this.audioCtx;
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;
    try {
      const now = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(filterFreq, now);
      filter.Q.value = q || 1.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now);
      src.stop(now + duration + 0.02);
    } catch (e) {
      // ignore
    }
  }

  playSelect() {
    this.ensureSfxContext();
    this.playNoiseBurst(0.028, 2900, 0.3);
    this.playTone(720, 0.032, 'triangle', 0.14, 0, 520);
  }

  playCardSnap() {
    this.ensureSfxContext();
    this.playNoiseBurst(0.06, 1850, 0.52);
    this.playTone(280, 0.06, 'triangle', 0.3, 0, 125);
    this.playNoiseBurst(0.035, 3300, 0.24, 0.02);
  }

  playPass() {
    this.ensureSfxContext();
    this.playTone(580, 0.04, 'sine', 0.24, 0, 380);
    this.playTone(430, 0.05, 'sine', 0.18, 0.055, 290);
  }

  playCannotBeat() {
    this.ensureSfxContext();
    this.playTone(400, 0.075, 'triangle', 0.2, 0, 300);
    this.playTone(300, 0.1, 'triangle', 0.18, 0.07, 220);
  }

  playBomb() {
    this.ensureSfxContext();
    this.playNoiseBurst(0.36, 380, 0.72, 0, 0.7);
    this.playNoiseBurst(0.22, 1150, 0.42, 0.04, 1.0);
    this.playTone(120, 0.36, 'sawtooth', 0.38, 0, 36);
    this.playTone(175, 0.24, 'triangle', 0.3, 0.03, 68);
  }

  playFourJokersBlast() {
    this.ensureSfxContext();
    this.playBomb();
    this.playNoiseBurst(0.42, 680, 0.56, 0.1, 0.8);
    this.playTone(95, 0.42, 'sawtooth', 0.36, 0.08, 32);
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6];
    notes.forEach((n, idx) => this.playTone(n, 0.22, 'triangle', 0.22, 0.14 + idx * 0.05));
  }

  playStraightSweep() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.D5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.A5];
    notes.forEach((f, i) => this.playTone(f, 0.11, 'triangle', 0.16, i * 0.036));
    this.playNoiseBurst(0.14, 2600, 0.2, 0.02, 1.8);
  }

  playStraightFlushFanfare() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.A5, CHIME_NOTES.C6];
    notes.forEach((f, i) => this.playTone(f, 0.2, 'triangle', 0.22, i * 0.045));
    this.playNoiseBurst(0.24, 1400, 0.38, 0.02, 1.0);
    this.playTone(150, 0.26, 'sawtooth', 0.24, 0, 58);
  }

  playJiefengChime() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6];
    notes.forEach((f, i) => this.playTone(f, 0.18, 'sine', 0.2, i * 0.06));
  }

  playChatPop() {
    this.ensureSfxContext();
    this.playTone(540, 0.045, 'sine', 0.2, 0, 880);
    this.playTone(920, 0.055, 'triangle', 0.16, 0.04, 720);
  }

  playDealChime() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.C4, CHIME_NOTES.E4, CHIME_NOTES.G4, CHIME_NOTES.C5];
    notes.forEach((f, i) => this.playTone(f, 0.16, 'triangle', 0.18, i * 0.055));
  }

  playTurnAlert() {
    this.ensureSfxContext();
    this.playTone(CHIME_NOTES.G4, 0.1, 'sine', 0.18, 0);
    this.playTone(CHIME_NOTES.C5, 0.14, 'sine', 0.2, 0.075);
  }

  playWin() {
    this.ensureSfxContext();
    const notes = [CHIME_NOTES.C5, CHIME_NOTES.E5, CHIME_NOTES.G5, CHIME_NOTES.C6];
    notes.forEach((n, idx) => this.playTone(n, 0.24, 'triangle', 0.24, idx * 0.08));
    setTimeout(() => {
      this.playEventVoice('win');
    }, 350);
  }
}

const soundEngine = new SoundEngine();

module.exports = {
  soundEngine,
  DEFAULT_AUDIO_MIX,
  VOICE_PACKS,
  DEFAULT_VOICE_PACK,
};
