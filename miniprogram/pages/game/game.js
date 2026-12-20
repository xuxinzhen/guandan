const core = require('../../utils/core.js');
const { GameEngine } = require('../../utils/gameEngine.js');
const view = require('../../utils/gameView.js');
const { soundEngine, VOICE_PACKS } = require('../../utils/sound.js');
const user = require('../../utils/user.js');
const invite = require('../../utils/invite.js');
const ui = require('../../utils/ui.js');

const { FUNNY_VOICE_LINES, formatRankLabel, getSeatTeam } = core;

// 每次轮到自己出牌的倒计时（秒），超时自动开启 AI 托管
const TURN_TIME_LIMIT_SEC = 30;

const MOOD_CLASS = {
  tease: 'bubble-tease',
  hype: 'bubble-hype',
  cry: 'bubble-cry',
  coop: 'bubble-coop',
};
const MOOD_TAG_CLASS = {
  tease: 'tag-tease',
  hype: 'tag-hype',
  cry: 'tag-cry',
  coop: 'tag-coop',
};

const CHAT_LINES = FUNNY_VOICE_LINES.map((line, idx) => ({
  idx,
  voiceKey: line.voiceKey,
  text: line.text,
  tag: line.tag,
  tagClass: MOOD_TAG_CLASS[line.mood] || 'tag-tease',
}));

function readStorage(key, fallback) {
  try {
    const v = wx.getStorageSync(key);
    if (v === '' || v === undefined || v === null) return fallback;
    return v;
  } catch (e) {
    return fallback;
  }
}

function saveStorage(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {}
}

function readMatchOptions() {
  const name = user.ensureUser().nickName || '牌友';
  const diffRaw = readStorage('guandan_difficulty', 'medium');
  const difficulty = diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'medium';
  let startingLevel = Number(readStorage('guandan_start_level', 2));
  if ([2, 5, 10, 14].indexOf(startingLevel) === -1) startingLevel = 2;
  const tributeRaw = readStorage('guandan_enable_tribute', true);
  const enableTribute = tributeRaw !== false && tributeRaw !== '0';
  return { playerName: name, difficulty, startingLevel, enableTribute };
}

function readStats() {
  const raw = readStorage('guandan_stats', null);
  if (raw && typeof raw === 'object') {
    return {
      rounds: Number(raw.rounds) || 0,
      wins: Number(raw.wins) || 0,
      matches: Number(raw.matches) || 0,
      matchWins: Number(raw.matchWins) || 0,
    };
  }
  return { rounds: 0, wins: 0, matches: 0, matchWins: 0 };
}

Page({
  data: {
    ready: false,
    phase: 'playing',
    roundNumber: 1,
    levelLabel: '2',
    redLevelLabel: '2',
    blueLevelLabel: '2',
    isPlaying: false,
    isTribute: false,
    top: { plate: null, zone: { visible: false } },
    left: { plate: null, zone: { visible: false } },
    right: { plate: null, zone: { visible: false } },
    bottomZone: { visible: false },
    bubbles: { top: null, left: null, right: null, bottom: null },
    tributeBox: { show: false, title: '', message: '' },
    columns: [],
    handEmpty: false,
    viewingTeammate: false,
    actionMode: 'none',
    isMyTurn: false,
    isLeading: false,
    isManaged: false,
    canSubmit: false,
    playLabel: '出牌',
    comboLabel: '',
    tributeLabel: '确认进贡',
    selectedCount: 0,
    canRestore: false,
    autoBtnLabel: '一键理牌',
    sfCount: 0,
    sfSuits: [],
    autoPass: false,
    showCounter: false,
    counterItems: [],
    chatOpen: false,
    chatLines: CHAT_LINES,
    notice: '',
    vfx: null,
    tableShake: false,
    showLevelIntro: false,
    levelIntroLabel: '',
    roundResult: null,
    confirmModal: '',
    audioPanelOpen: false,
    bgmOn: true,
    soundOn: true,
    voiceOn: true,
    sfxOn: true,
    bgmPct: 50,
    voicePct: 92,
    sfxPct: 65,
    voicePack: 'sweet',
    voicePackName: '甜美少女',
    voicePacks: VOICE_PACKS,
    myName: '',
    myCount: 0,
    myCompass: '南',
    myTeamClass: 'team-red',
    invitedBy: '',
    isLandscape: false,
    hudStyle: '',
    hudRowStyle: '',
    turnTimerOn: false,
    turnSec: 0,
    turnHurry: false,
    seatClocks: { top: null, left: null, right: null, bottom: null },
  },

  // ==================== 生命周期 ====================

  onLoad(query) {
    this._engine = null;
    this._state = null;
    this._pendingState = null;
    this._selected = new Set();
    this._manualColumns = [];
    this._autoMode = 'rank';
    this._hints = [];
    this._hintIdx = 0;
    this._hintKey = '';
    this._hintActive = false;
    this._lastHintTap = 0;
    this._lastTap = null;
    this._sfIdx = 0;
    this._rawColumns = [];
    this._viewingTeammate = false;
    this._tributeRole = null;
    this._autoPassTimer = null;
    this._levelIntroTimer = null;
    this._vfxTimer = null;
    this._vfxRafTimer = null;
    this._noticeTimer = null;
    this._chatTimer = null;
    this._shakeTimer = null;
    this._chatClock = Date.now();
    this._prevRound = 0;
    this._prevActionTs = 0;
    this._prevPhase = '';
    this._prevFinishLen = 0;
    this._prevJiefeng = null;
    this._prevChatId = '';
    this._prevTurn = null;
    this._autoPass = readStorage('guandan_auto_pass', '0') === '1';
    this._turnCountdownTimer = null;
    this._turnTimerOn = false;
    this._turnKey = '';
    this._turnDeadline = 0;
    this._turnSeat = null;
    this._turnIsHuman = false;
    this._readyResizeTimer = null;

    // 全屏沉浸式 + 横屏适配：读取状态栏/胶囊与窗口尺寸
    const layout = ui.getWindowMetrics();
    this._layout = layout;
    this._isLandscape = layout.isLandscape;
    const hudStyles = this.buildHudStyles(layout, this._isLandscape);

    // 受邀对局：直接点开分享卡片进入牌桌，或从大厅"应邀开局"进入
    const invitedBy = this.resolveInvitedBy(query);
    try {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {}
    this.refreshAudio();
    this.setData({
      autoPass: this._autoPass,
      invitedBy,
      isLandscape: this._isLandscape,
      hudStyle: hudStyles.hudStyle,
      hudRowStyle: hudStyles.hudRowStyle,
    });

    const options = readMatchOptions();
    const engine = new GameEngine(options, (state) => {
      if (!this._engine || this._engine.destroyed) {
        this._pendingState = state;
        return;
      }
      this.handleState(state);
    });
    this._engine = engine;
    if (this._pendingState) {
      const pending = this._pendingState;
      this._pendingState = null;
      this.handleState(pending);
    }
  },

  /** 识别本局是否由好友邀请而来（直接点开分享卡片 / 大厅应邀进入） */
  resolveInvitedBy(query) {
    try {
      const direct = invite.parseInviteOptions(query);
      if (direct && direct.from) {
        if (!invite.isConsumed(direct)) {
          invite.markConsumed(direct);
          invite.clearPendingInvite();
          const app = getApp();
          if (app && app.globalData) app.globalData.pendingInvite = null;
        }
        return direct.from;
      }
      const fromLobby = invite.readInvitedBy();
      return fromLobby && fromLobby.from ? fromLobby.from : '';
    } catch (e) {
      return '';
    }
  },

  // ==================== 全屏 / 横竖屏布局 ====================

  buildHudStyles(layout, isLandscape) {
    const rightPad = Math.max(0, Math.round(layout.capsuleInsetRight || 0));
    if (isLandscape) {
      // 横屏：HUD 与胶囊同一行，左侧排布并给胶囊预留右侧空间
      const topPad = Math.max(4, Math.round(layout.capsuleTop || layout.statusBarHeight || 0));
      return {
        hudStyle: `padding-top:${topPad}px;padding-right:${rightPad}px;`,
        hudRowStyle: '',
      };
    }
    // 竖屏：整块 HUD 放到胶囊下方，避免右上胶囊遮挡按钮
    const capsuleBottom =
      Number(layout.capsuleBottom) || Number(layout.statusBarHeight || 0) + 36;
    const topPad = Math.max(8, Math.round(capsuleBottom + 6));
    return {
      hudStyle: `padding-top:${topPad}px;`,
      hudRowStyle: '',
    };
  },

  applyLayout(layout) {
    const next = layout || ui.getWindowMetrics();
    const prev = this._layout;
    const changed =
      !prev ||
      prev.windowWidth !== next.windowWidth ||
      prev.windowHeight !== next.windowHeight ||
      prev.isLandscape !== next.isLandscape ||
      prev.capsuleTop !== next.capsuleTop ||
      prev.capsuleInsetRight !== next.capsuleInsetRight;
    if (!changed) return;
    this._layout = next;
    this._isLandscape = next.isLandscape;
    const styles = this.buildHudStyles(next, next.isLandscape);
    this.setData({
      isLandscape: next.isLandscape,
      hudStyle: styles.hudStyle,
      hudRowStyle: styles.hudRowStyle,
    });
    if (this._state) this.refreshView();
  },

  onResize(res) {
    const layout = ui.getWindowMetrics();
    if (res && res.size) {
      const w = Number(res.size.windowWidth);
      const h = Number(res.size.windowHeight);
      if (w > 0) layout.windowWidth = w;
      if (h > 0) layout.windowHeight = h;
      layout.isLandscape = layout.windowWidth > layout.windowHeight;
    }
    this.applyLayout(layout);
  },

  onShow() {
    this.applyLayout(ui.getWindowMetrics());
  },

  onReady() {
    // 横屏旋转完成后再校准一次窗口与胶囊位置，避免部分机型首帧高度未更新导致底部黑边
    this.applyLayout(ui.getWindowMetrics());
    if (this._readyResizeTimer) clearTimeout(this._readyResizeTimer);
    this._readyResizeTimer = setTimeout(() => {
      this._readyResizeTimer = null;
      this.applyLayout(ui.getWindowMetrics());
    }, 180);
  },

  // ==================== 全员出牌倒计时 ====================

  buildTurnKey(state) {
    return [
      state.roundNumber,
      state.playedCardCount,
      state.passCountSinceLastPlay,
      state.lastComboSeat,
      state.finishOrder.length,
      state.currentTurn,
    ].join('|');
  },

  buildSeatClocks(activeSeat, sec, hurry) {
    const empty = { top: null, left: null, right: null, bottom: null };
    if (activeSeat === null || activeSeat === undefined || sec <= 0) return empty;
    const anchor = this._state && this._state.mySeat !== null ? this._state.mySeat : 0;
    const rel = (activeSeat - anchor + 4) % 4;
    const payload = { show: true, sec, hurry: Boolean(hurry) };
    if (rel === 0) empty.bottom = payload;
    else if (rel === 1) empty.right = payload;
    else if (rel === 2) empty.top = payload;
    else if (rel === 3) empty.left = payload;
    return empty;
  },

  syncTurnCountdown(state, isMyTurn, isManaged) {
    const currentSeatIdx = state.phase === 'playing' ? state.currentTurn : null;
    const hasActiveSeat = currentSeatIdx !== null && currentSeatIdx !== undefined;
    const isHumanManagedTurn = Boolean(isMyTurn && isManaged);
    const active = Boolean(
      hasActiveSeat &&
      !isHumanManagedTurn &&
      state.seats[currentSeatIdx] &&
      state.seats[currentSeatIdx].cardCount > 0
    );
    if (!active) {
      this.stopTurnCountdown();
      const emptyClocks = { top: null, left: null, right: null, bottom: null };
      if (
        this.data.turnTimerOn ||
        this.data.turnSec !== 0 ||
        this.data.turnHurry ||
        this.data.seatClocks.top ||
        this.data.seatClocks.left ||
        this.data.seatClocks.right ||
        this.data.seatClocks.bottom
      ) {
        this.setData({ turnTimerOn: false, turnSec: 0, turnHurry: false, seatClocks: emptyClocks });
      }
      return;
    }
    const isHumanTurn = Boolean(isMyTurn && !isManaged);
    const key = `${this.buildTurnKey(state)}|${isHumanTurn ? 'h' : 'b'}`;
    if (this._turnTimerOn && this._turnKey === key) return;
    this.startTurnCountdown(key, currentSeatIdx, isHumanTurn);
  },

  startTurnCountdown(key, seatIdx, isHumanTurn) {
    this.stopTurnCountdown();
    this._turnTimerOn = true;
    this._turnKey = key;
    this._turnSeat = seatIdx;
    this._turnIsHuman = Boolean(isHumanTurn);
    this._turnDeadline = Date.now() + TURN_TIME_LIMIT_SEC * 1000;
    const seatClocks = this.buildSeatClocks(seatIdx, TURN_TIME_LIMIT_SEC, false);
    this.setData({
      turnTimerOn: Boolean(isHumanTurn),
      turnSec: isHumanTurn ? TURN_TIME_LIMIT_SEC : 0,
      turnHurry: false,
      seatClocks,
    });
    this._turnCountdownTimer = setInterval(() => {
      this.tickTurnCountdown();
    }, 250);
  },

  tickTurnCountdown() {
    if (!this._turnTimerOn) return;
    const now = Date.now();
    const left = Math.max(0, Math.ceil((this._turnDeadline - now) / 1000));
    const hurry = left <= 10 && left > 0;
    const seatClocks = this.buildSeatClocks(this._turnSeat, left, hurry);
    if (this._turnIsHuman) {
      if (left !== this.data.turnSec || hurry !== Boolean(this.data.turnHurry)) {
        this.setData({ turnSec: left, turnHurry: hurry, seatClocks });
      }
      if (now >= this._turnDeadline) this.onTurnTimeout();
    } else {
      const prev =
        this.data.seatClocks.top ||
        this.data.seatClocks.left ||
        this.data.seatClocks.right ||
        null;
      if (!prev || prev.sec !== left || prev.hurry !== hurry) {
        this.setData({ seatClocks });
      }
      if (now >= this._turnDeadline) {
        this.stopTurnCountdown();
        this.setData({ seatClocks: { top: null, left: null, right: null, bottom: null } });
      }
    }
  },

  stopTurnCountdown() {
    this._turnTimerOn = false;
    this._turnKey = '';
    this._turnSeat = null;
    this._turnIsHuman = false;
    if (this._turnCountdownTimer) {
      clearInterval(this._turnCountdownTimer);
      this._turnCountdownTimer = null;
    }
  },

  onTurnTimeout() {
    this.stopTurnCountdown();
    this.setData({
      turnTimerOn: false,
      turnSec: 0,
      turnHurry: false,
      seatClocks: { top: null, left: null, right: null, bottom: null },
    });
    if (!this._engine || !this._state) return;
    const state = this._state;
    const mySeat = state.mySeat;
    if (state.phase !== 'playing' || state.currentTurn !== mySeat) return;
    const seat = state.seats[mySeat];
    if (!seat || seat.isManaged) return;
    if (this._autoPassTimer) {
      clearTimeout(this._autoPassTimer);
      this._autoPassTimer = null;
    }
    this._selected = new Set();
    this._lastTap = null;
    this._hintActive = false;
    const res = this._engine.setManaged(true);
    if (res && res.ok) {
      soundEngine.playCannotBeat();
      this.showNotice('出牌超时，已自动切换为 AI 托管', 2600);
    }
    this.refreshView();
  },

  onShareAppMessage() {
    const profile = user.ensureUser();
    const rr = this.data.roundResult;
    let title = `${profile.nickName} 正在打 ${this.data.levelLabel} 级掼蛋，邀你入桌切磋`;
    if (rr && rr.isMatchOver) {
      title = `${profile.nickName} 过 A 赢下整场掼蛋，敢来应战吗？`;
    } else if (rr) {
      title = `${profile.nickName} 刚在掼蛋牌社打完一局，邀你上桌过 A`;
    }
    // 分享次数：先记本机，登录后同步到云端档案
    invite
      .recordShare()
      .then((res) => {
        if (res.warning) this.showNotice(res.warning);
      })
      .catch(() => {});
    return {
      title,
      path: invite.buildSharePath('/pages/index/index', profile, 'game'),
    };
  },

  onShareTimeline() {
    const profile = user.ensureUser();
    invite
      .recordShare()
      .then((res) => {
        if (res.warning) this.showNotice(res.warning);
      })
      .catch(() => {});
    return {
      title: `${profile.nickName} 邀你来掼蛋牌社，两副牌逢人配`,
      query: invite.buildShareQuery(profile, 'game'),
    };
  },

  onUnload() {
    this.stopTurnCountdown();
    this.clearAllTimers();
    if (this._engine) {
      this._engine.destroy();
      this._engine = null;
    }
    soundEngine.stopActiveVoice();
  },

  clearAllTimers() {
    const keys = [
      '_autoPassTimer',
      '_levelIntroTimer',
      '_vfxTimer',
      '_vfxRafTimer',
      '_noticeTimer',
      '_chatTimer',
      '_shakeTimer',
      '_readyResizeTimer',
    ];
    keys.forEach((k) => {
      if (this[k]) {
        clearTimeout(this[k]);
        this[k] = null;
      }
    });
  },

  // ==================== 音频设置 ====================

  refreshAudio() {
    const mix = soundEngine.getMixState();
    const matched = VOICE_PACKS.find((p) => p.id === mix.voicePack) || VOICE_PACKS[0];
    this.setData({
      bgmOn: mix.bgmEnabled,
      soundOn: mix.voiceEnabled || mix.sfxEnabled,
      voiceOn: mix.voiceEnabled,
      sfxOn: mix.sfxEnabled,
      bgmPct: Math.round(mix.bgmVolume * 100),
      voicePct: Math.round(mix.voiceVolume * 100),
      sfxPct: Math.round(mix.sfxVolume * 100),
      voicePack: mix.voicePack,
      voicePackName: matched ? matched.name : '甜美少女',
    });
  },

  onPickVoicePack(e) {
    const packId = e.currentTarget.dataset.pack;
    if (!packId) return;
    soundEngine.setVoicePack(packId, true);
    this.refreshAudio();
    const matched = VOICE_PACKS.find((p) => p.id === packId);
    if (matched) this.showNotice(`已切换语音：${matched.name}（${matched.tag}）`, 1800);
  },

  onToggleBgm() {
    soundEngine.toggleBgm();
    this.refreshAudio();
  },

  onToggleSound() {
    soundEngine.toggleSfx();
    this.refreshAudio();
  },

  onOpenAudioPanel() {
    soundEngine.unlockAudio();
    this.setData({ audioPanelOpen: true, chatOpen: false, showCounter: false });
  },

  onCloseAudioPanel() {
    this.setData({ audioPanelOpen: false });
  },

  noop() {},

  onSliderChange(e) {
    const channel = e.currentTarget.dataset.channel;
    const value = Number(e.detail.value) / 100;
    if (channel === 'bgm') soundEngine.setBgmVolume(value);
    else if (channel === 'voice') {
      soundEngine.setVoiceVolume(value);
      soundEngine.previewVoice();
    } else if (channel === 'sfx') {
      soundEngine.setSfxVolume(value);
      soundEngine.playSelect();
    }
    this.refreshAudio();
  },

  onToggleChannel(e) {
    const channel = e.currentTarget.dataset.channel;
    const mix = soundEngine.getMixState();
    if (channel === 'bgm') soundEngine.setBgmEnabled(!mix.bgmEnabled);
    else if (channel === 'voice') {
      const next = soundEngine.setVoiceEnabled(!mix.voiceEnabled);
      if (next.voiceEnabled) soundEngine.previewVoice();
    } else if (channel === 'sfx') soundEngine.setSfxEnabled(!mix.sfxEnabled);
    this.refreshAudio();
  },

  onResetAudio() {
    soundEngine.resetAudioDefaults();
    this.refreshAudio();
  },

  // ==================== 状态处理 ====================

  handleState(state) {
    if (!state) return;
    this._state = state;
    const now = Date.now();

    // 新的一局：重置理牌与选牌，播放发牌音效与级牌提示
    if (state.roundNumber !== this._prevRound) {
      this._prevRound = state.roundNumber;
      this._manualColumns = [];
      this._autoMode = 'rank';
      this._selected = new Set();
      this._hintActive = false;
      this._lastHintTap = 0;
      this._sfIdx = 0;
      this._lastTap = null;
      if (state.roundNumber > 0) {
        soundEngine.playDealChime();
        this.setData({
          showLevelIntro: true,
          levelIntroLabel: formatRankLabel(state.currentLevelRank),
        });
        if (this._levelIntroTimer) clearTimeout(this._levelIntroTimer);
        this._levelIntroTimer = setTimeout(() => {
          this._levelIntroTimer = null;
          this.setData({ showLevelIntro: false });
        }, 1850);
      }
    }

    // 清理已出掉的牌对应的选牌 / 手动列
    const handIds = new Set(state.myHand.map((c) => c.id));
    this._selected.forEach((id) => {
      if (!handIds.has(id)) this._selected.delete(id);
    });
    this._manualColumns = this._manualColumns
      .map((col) => col.filter((id) => handIds.has(id)))
      .filter((col) => col.length > 0);

    this.ensureHints(state);

    const mySeat = state.mySeat;
    const isMyTurn =
      state.phase === 'playing' && mySeat !== null && state.currentTurn === mySeat;
    const isLeading = state.lastCombo === null || state.lastComboSeat === mySeat;
    const cannotBeat = isMyTurn && !isLeading && this._hints.length === 0;
    const isManaged = Boolean(mySeat !== null && state.seats[mySeat] && state.seats[mySeat].isManaged);

    this.detectActionEvents(state);
    this.detectChatEvents(state, now);

    if (state.finishOrder.length > this._prevFinishLen && state.finishOrder.length === 1) {
      soundEngine.playEventVoice('first_out');
    }
    this._prevFinishLen = state.finishOrder.length;

    if (state.jiefengNotice && state.jiefengNotice !== this._prevJiefeng) {
      soundEngine.playJiefengChime();
      soundEngine.playEventVoice('jiefeng');
      this.triggerVfx({ kind: 'jiefeng', title: '接风成功', subtitle: state.jiefengNotice }, 1050, false);
    }
    this._prevJiefeng = state.jiefengNotice;

    const prevPhase = this._prevPhase;
    this._prevPhase = state.phase;
    if (
      (state.phase === 'round_over' || state.phase === 'match_over') &&
      (prevPhase === 'playing' || prevPhase === 'tribute')
    ) {
      soundEngine.playWin();
      this.recordStats(state);
    }

    if (isMyTurn && this._prevTurn !== mySeat && !isManaged) {
      if (cannotBeat) {
        soundEngine.playCannotBeat();
        soundEngine.playPassVoice(true);
      } else {
        soundEngine.playTurnAlert();
      }
    }
    this._prevTurn = state.currentTurn;

    // 要不起自动过牌
    if (this._autoPassTimer) {
      clearTimeout(this._autoPassTimer);
      this._autoPassTimer = null;
    }
    if (this._autoPass && cannotBeat && !isManaged && state.phase === 'playing') {
      this._autoPassTimer = setTimeout(() => {
        this._autoPassTimer = null;
        if (!this._engine || !this._state) return;
        const cur = this._state;
        if (cur.phase !== 'playing' || cur.currentTurn !== mySeat) return;
        if (this._hints.length > 0) return;
        this._selected = new Set();
        this._hintActive = false;
        const res = this._engine.pass();
        if (!res.ok) this.showNotice(res.error || '过牌失败');
      }, 900);
    }

    this.syncTurnCountdown(state, isMyTurn, isManaged);
    this.refreshView();
  },

  recordStats(state) {
    const result = state.lastRoundResult;
    if (!result) return;
    const stats = readStats();
    stats.rounds += 1;
    const humanTeam = getSeatTeam(0);
    if (result.winningTeam === humanTeam) stats.wins += 1;
    if (result.matchWinner) {
      stats.matches += 1;
      if (result.matchWinner === humanTeam) stats.matchWins += 1;
    }
    // 战绩先写本机缓存；已登录时异步同步到云端档案，失败时给牌桌提示
    user
      .saveStats(stats)
      .then((res) => {
        if (res.error) this.showNotice(res.error.message || '战绩云端同步失败，已保存在本机');
      })
      .catch(() => {
        this.showNotice('战绩云端同步失败，已保存在本机');
      });
  },

  ensureHints(state) {
    const mySeat = state.mySeat;
    const active =
      state.phase === 'playing' &&
      mySeat !== null &&
      state.currentTurn === mySeat &&
      !state.seats[mySeat].isManaged &&
      state.myHand.length > 0;
    if (!active) {
      this._hints = [];
      this._hintKey = '';
      return;
    }
    const key = [
      state.roundNumber,
      state.currentLevelRank,
      state.lastComboSeat,
      state.passCountSinceLastPlay,
      state.playedCardCount,
      state.myHand.map((c) => c.id).join(','),
    ].join('|');
    if (key === this._hintKey) return;
    this._hintKey = key;
    const isLeading = state.lastCombo === null || state.lastComboSeat === mySeat;
    const seatCardCounts = {};
    const seatFinished = {};
    for (let i = 0; i < 4; i++) {
      seatCardCounts[i] = state.seats[i].cardCount;
      seatFinished[i] = state.seats[i].finishedOrder !== null;
    }
    try {
      this._hints = core.getSmartHints({
        seat: mySeat,
        hand: state.myHand,
        levelRank: state.currentLevelRank,
        lastCombo: isLeading ? null : state.lastCombo,
        lastComboSeat: isLeading ? null : state.lastComboSeat,
        seatCardCounts,
        seatFinished,
        remainingRankCounts: state.remainingRankCounts,
        finishOrder: state.finishOrder,
        trickHistory: state.trickHistory,
      });
    } catch (e) {
      this._hints = [];
    }
    this._hintIdx = 0;
    this._hintActive = false;
  },

  detectActionEvents(state) {
    let newestTs = this._prevActionTs;
    let newestSeat = null;
    for (let i = 0; i < 4; i++) {
      const seat = state.seats[i];
      if (seat.lastAction && seat.lastAction.timestamp > newestTs) {
        newestTs = seat.lastAction.timestamp;
        newestSeat = seat;
      }
    }
    if (!newestSeat || newestTs <= this._prevActionTs) return;
    this._prevActionTs = newestTs;
    const act = newestSeat.lastAction;
    const actorName = String(newestSeat.name || '').replace(/\s*\(.*?\)/, '');
    const levelRank = state.currentLevelRank;

    if (act.type === 'play' && act.combo) {
      const combo = act.combo;
      if (combo.type === 'four_jokers') {
        soundEngine.playFourJokersBlast();
        soundEngine.playComboVoice(combo, levelRank);
        this.triggerVfx({ kind: 'four_jokers', title: '天王炸', subtitle: `${actorName} 霸气清场` }, 1150, true);
      } else if (combo.type === 'straight_flush') {
        soundEngine.playStraightFlushFanfare();
        soundEngine.playComboVoice(combo, levelRank);
        this.triggerVfx({ kind: 'straight_flush', title: '同花顺', subtitle: `${actorName} 绝杀同花` }, 1050, true);
      } else if (combo.type === 'bomb') {
        soundEngine.playBomb();
        soundEngine.playComboVoice(combo, levelRank);
        this.triggerVfx({ kind: 'bomb', title: `${combo.cards.length}炸`, subtitle: `${actorName} 炸翻全场` }, 980, true);
      } else if (combo.type === 'straight') {
        soundEngine.playStraightSweep();
        soundEngine.playComboVoice(combo, levelRank);
        this.triggerVfx({ kind: 'straight', title: '顺子' }, 860, false);
      } else if (combo.type === 'tube') {
        soundEngine.playStraightSweep();
        soundEngine.playComboVoice(combo, levelRank);
        this.triggerVfx({ kind: 'tube', title: '三连对' }, 860, false);
      } else if (combo.type === 'plate') {
        soundEngine.playStraightSweep();
        soundEngine.playComboVoice(combo, levelRank);
        this.triggerVfx({ kind: 'plate', title: '钢板' }, 860, false);
      } else if (combo.type === 'full_house') {
        soundEngine.playCardSnap();
        soundEngine.playComboVoice(combo, levelRank);
        this.triggerVfx({ kind: 'full_house', title: '三带二' }, 760, false);
      } else {
        soundEngine.playCardSnap();
        soundEngine.playComboVoice(combo, levelRank);
      }
    } else if (act.type === 'pass') {
      soundEngine.playPass();
      soundEngine.playPassVoice(false);
    }
  },

  detectChatEvents(state, now) {
    const chats = state.recentChats || [];
    if (this._chatTimer) {
      clearTimeout(this._chatTimer);
      this._chatTimer = null;
    }
    if (chats.length > 0) {
      const latest = chats[chats.length - 1];
      if (latest.id !== this._prevChatId) {
        this._prevChatId = latest.id;
        this._chatClock = now;
        if (latest.voiceKey) soundEngine.playFunnyVoice(latest.voiceKey);
        else soundEngine.playChatPop();
      }
      this._chatTimer = setTimeout(() => {
        this._chatTimer = null;
        if (!this._state) return;
        this.setData({ bubbles: view.buildBubbles(this._state.recentChats, Date.now()) });
      }, 5000);
    }
  },

  showNotice(msg, duration) {
    if (!msg) return;
    if (this._noticeTimer) clearTimeout(this._noticeTimer);
    this.setData({ notice: msg });
    this._noticeTimer = setTimeout(() => {
      this._noticeTimer = null;
      this.setData({ notice: '' });
    }, duration || 2000);
  },

  triggerVfx(vfx, duration, shake) {
    if (this._vfxTimer) clearTimeout(this._vfxTimer);
    if (this._vfxRafTimer) clearTimeout(this._vfxRafTimer);
    const apply = () => {
      this.setData({ vfx: Object.assign({ key: Date.now() }, vfx) });
    };
    if (this.data.vfx) {
      this.setData({ vfx: null });
      this._vfxRafTimer = setTimeout(() => {
        this._vfxRafTimer = null;
        apply();
      }, 20);
    } else {
      apply();
    }
    if (shake) {
      if (this._shakeTimer) clearTimeout(this._shakeTimer);
      this.setData({ tableShake: true });
      this._shakeTimer = setTimeout(() => {
        this._shakeTimer = null;
        this.setData({ tableShake: false });
      }, 380);
    }
    this._vfxTimer = setTimeout(() => {
      this._vfxTimer = null;
      this.setData({ vfx: null });
    }, duration || 900);
  },

  // ==================== 视图模型 ====================

  refreshView() {
    const state = this._state;
    if (!state) return;
    const levelRank = state.currentLevelRank;
    const mySeat = state.mySeat;
    const landscape = Boolean(this._isLandscape);
    const layout = this._layout || ui.getWindowMetrics();
    const anchor = mySeat !== null ? mySeat : 0;
    const bottomIdx = anchor;
    const rightIdx = (anchor + 1) % 4;
    const topIdx = (anchor + 2) % 4;
    const leftIdx = (anchor + 3) % 4;

    const isPlaying = state.phase === 'playing';
    const isTribute = state.phase === 'tribute';
    const myTurn = isPlaying && mySeat !== null && state.currentTurn === mySeat;
    const isLeading = state.lastCombo === null || state.lastComboSeat === mySeat;
    const isManaged = Boolean(
      mySeat !== null && state.seats[mySeat] && state.seats[mySeat].isManaged
    );
    const viewingTeammate =
      mySeat !== null && state.myHand.length === 0 && state.teammateHand.length > 0;
    const displayedHand = viewingTeammate ? state.teammateHand : state.myHand;
    const tributeRole = view.getTributeRole(state);

    const columns = view.buildHandVM(
      displayedHand,
      levelRank,
      viewingTeammate ? 'rank' : this._autoMode,
      viewingTeammate ? [] : this._manualColumns,
      viewingTeammate ? new Set() : this._selected,
      tributeRole ? tributeRole.eligible : null,
      {
        landscape,
        windowWidth: layout.windowWidth,
        windowHeight: layout.windowHeight,
      }
    );
    this._rawColumns = core.buildHandColumns(
      displayedHand,
      levelRank,
      viewingTeammate ? [] : this._manualColumns,
      viewingTeammate ? 'rank' : this._autoMode
    );

    const cannotBeatTrick = myTurn && !isLeading && this._hints.length === 0;
    const evalCombo =
      viewingTeammate || tributeRole
        ? null
        : view.evaluateSelection(state.myHand, this._selected, levelRank);
    const canSubmit = Boolean(
      myTurn && !isManaged && evalCombo && (isLeading || core.canBeat(evalCombo, state.lastCombo))
    );

    let actionMode = 'none';
    if (isManaged && (isPlaying || isTribute)) actionMode = 'managed';
    else if (tributeRole) actionMode = 'tribute';
    else if (myTurn) actionMode = cannotBeatTrick ? 'cantbeat' : isLeading ? 'lead' : 'follow';

    let playLabel = '出牌';
    const comboLabel = evalCombo ? evalCombo.label : '';
    if (evalCombo && canSubmit) playLabel = `出牌·${evalCombo.label.split(' ')[0]}`;

    const autoMeta = view.currentAutoGroupMeta(this._autoMode);
    const sfInfo = view.buildStraightFlushInfo(state.myHand, levelRank, viewingTeammate);
    const bubbleNow = Date.now();
    const bubbles = view.buildBubbles(state.recentChats, bubbleNow);
    const topSeat = state.seats[topIdx];
    const leftSeat = state.seats[leftIdx];
    const rightSeat = state.seats[rightIdx];
    const bottomSeat = state.seats[bottomIdx];

    const showResult =
      (state.phase === 'round_over' || state.phase === 'match_over') && state.lastRoundResult;

    const counterItems = view.buildCounterItems(state.remainingRankCounts, levelRank);

    const patch = {
      ready: true,
      phase: state.phase,
      roundNumber: state.roundNumber,
      levelLabel: formatRankLabel(levelRank),
      redLevelLabel: formatRankLabel(state.teamLevels.red),
      blueLevelLabel: formatRankLabel(state.teamLevels.blue),
      isPlaying,
      isTribute,
      isMyTurn: myTurn,
      isLeading,
      isManaged,
      actionMode,
      canSubmit,
      playLabel,
      comboLabel,
      tributeLabel: tributeRole ? tributeRole.label : '确认进贡',
      columns,
      handEmpty: columns.length === 0,
      viewingTeammate,
      selectedCount: this._selected.size,
      canRestore: this._manualColumns.length > 0 || this._autoMode !== 'rank',
      autoBtnLabel: this._autoMode === 'rank' ? '一键理牌' : autoMeta.short,
      sfCount: sfInfo.count,
      sfSuits: sfInfo.suits,
      bubbles,
      top: {
        plate: view.buildPlateVM(topSeat, topSeat.seatIndex === ((anchor + 2) % 4), isPlaying && state.currentTurn === topSeat.seatIndex),
        zone: view.buildZoneVM(topSeat, levelRank, landscape),
      },
      left: {
        plate: view.buildPlateVM(leftSeat, false, isPlaying && state.currentTurn === leftSeat.seatIndex),
        zone: view.buildZoneVM(leftSeat, levelRank, landscape),
      },
      right: {
        plate: view.buildPlateVM(rightSeat, false, isPlaying && state.currentTurn === rightSeat.seatIndex),
        zone: view.buildZoneVM(rightSeat, levelRank, landscape),
      },
      bottomZone: view.buildZoneVM(bottomSeat, levelRank, landscape),
      tributeBox: {
        show: isTribute && Boolean(state.tribute),
        title: state.tribute ? (state.tribute.resisted ? '抗贡成功' : '进贡 / 还贡阶段') : '',
        message: state.tribute ? state.tribute.message : '',
      },
      counterItems,
      roundResult: showResult ? view.buildRoundResultVM(state) : null,
      myName: bottomSeat.name,
      myCount: bottomSeat.cardCount,
      myCompass: bottomSeat.compassLabel,
      myTeamClass: bottomSeat.team === 'red' ? 'team-red' : 'team-blue',
    };
    this.setData(patch);
  },

  // ==================== 选牌与理牌 ====================

  findRawColumn(colId) {
    for (let i = 0; i < this._rawColumns.length; i++) {
      if (this._rawColumns[i].id === colId) return this._rawColumns[i];
    }
    return null;
  },

  onCardTap(e) {
    if (!this._state || this._viewingTeammate) return;
    const cardId = e.currentTarget.dataset.cardId;
    const colId = e.currentTarget.dataset.colId;
    const col = this.findRawColumn(colId);
    if (!col) return;
    soundEngine.unlockAudio();
    const tributeRole = this._tributeRole;

    if (tributeRole) {
      if (!tributeRole.eligible.has(cardId)) return;
      soundEngine.playSelect();
      if (this._selected.has(cardId)) this._selected = new Set();
      else this._selected = new Set([cardId]);
      this.refreshView();
      return;
    }

    const now = Date.now();
    const prevTap = this._lastTap;
    if (
      col.cards.length >= 2 &&
      prevTap &&
      prevTap.cardId === cardId &&
      prevTap.colId === colId &&
      now - prevTap.ts <= 380
    ) {
      this._lastTap = null;
      soundEngine.playSelect();
      const colIds = col.cards.map((c) => c.id);
      if (prevTap.wasAllSelected) {
        colIds.forEach((id) => this._selected.delete(id));
      } else if (col.kind === 'bomb' || col.kind === 'combo' || col.kind === 'manual') {
        this._selected = new Set(colIds);
      } else {
        colIds.forEach((id) => this._selected.add(id));
      }
      this._hintActive = false;
      this.refreshView();
      return;
    }

    let wasAllSelected = col.cards.length >= 2;
    if (wasAllSelected) {
      for (let i = 0; i < col.cards.length; i++) {
        if (!this._selected.has(col.cards[i].id)) {
          wasAllSelected = false;
          break;
        }
      }
    }
    this._lastTap = { cardId, colId, ts: now, wasAllSelected };
    soundEngine.playSelect();
    if (this._selected.has(cardId)) this._selected.delete(cardId);
    else this._selected.add(cardId);
    this._hintActive = false;
    this.refreshView();
  },

  onBadgeTap(e) {
    if (!this._state || this._viewingTeammate || this._tributeRole) return;
    const colId = e.currentTarget.dataset.colId;
    const col = this.findRawColumn(colId);
    if (!col || col.cards.length === 0) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const ids = col.cards.map((c) => c.id);
    let allSel = true;
    for (let i = 0; i < ids.length; i++) {
      if (!this._selected.has(ids[i])) {
        allSel = false;
        break;
      }
    }
    if (allSel) {
      ids.forEach((id) => this._selected.delete(id));
    } else {
      this._selected = new Set(ids);
    }
    this._lastTap = null;
    this._hintActive = false;
    this.refreshView();
  },

  onDissolveManual(e) {
    const idx = Number(e.currentTarget.dataset.manualIdx);
    if (isNaN(idx)) return;
    soundEngine.playSelect();
    this._manualColumns = this._manualColumns.filter((_, i) => i !== idx);
    this.refreshView();
  },

  onManualGroup() {
    if (!this._state) return;
    if (this._selected.size === 0) {
      this.showNotice('先点选几张牌，再点「理牌」可手动组成一列');
      return;
    }
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const pickedIds = [];
    this._selected.forEach((id) => pickedIds.push(id));
    const pickedSet = new Set(pickedIds);
    const cleaned = this._manualColumns
      .map((col) => col.filter((id) => !pickedSet.has(id)))
      .filter((col) => col.length > 0);
    this._manualColumns = [pickedIds].concat(cleaned);
    const selectedCards = this._state.myHand.filter((c) => this._selected.has(c.id));
    const combo = core.evaluateCombo(selectedCards, this._state.currentLevelRank);
    this._selected = new Set();
    this._lastTap = null;
    this.showNotice(combo ? `已理成一列：${combo.label}` : `已将 ${pickedIds.length} 张牌理成一列`);
    this.refreshView();
  },

  onRestoreSort() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this._manualColumns = [];
    this._autoMode = 'rank';
    this._selected = new Set();
    this._lastTap = null;
    this.showNotice('已恢复默认点数竖排');
    this.refreshView();
  },

  onSmartSort() {
    if (!this._state) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const next = view.nextAutoGroupMode(this._autoMode);
    this._autoMode = next.mode;
    this._lastTap = null;
    this.showNotice(`智能理牌成功 · ${next.label}`);
    this.refreshView();
  },

  onCancelSelection() {
    if (this._selected.size === 0) return;
    soundEngine.playSelect();
    this._selected = new Set();
    this._lastTap = null;
    this._hintActive = false;
    this.refreshView();
  },

  onPickStraightFlush() {
    if (!this._state || this._viewingTeammate) return;
    soundEngine.unlockAudio();
    const sfList = core.findAllStraightFlushes(this._state.myHand, this._state.currentLevelRank);
    if (sfList.length === 0) {
      this.showNotice('当前手牌暂无法组成同花顺');
      return;
    }
    const pick = sfList[this._sfIdx % sfList.length];
    this._sfIdx += 1;
    this._selected = new Set(pick.cards.map((c) => c.id));
    this._lastTap = null;
    this._hintActive = false;
    soundEngine.playSelect();
    this.showNotice('已选中同花顺，可点「理牌」成列或直接出牌');
    this.refreshView();
  },

  // ==================== 出牌 / 过牌 / 进贡 ====================

  onHint() {
    if (!this._state) return;
    const myTurn = this.data.isMyTurn;
    if (!myTurn) return;
    soundEngine.unlockAudio();
    if (this._hints.length === 0) {
      soundEngine.playCannotBeat();
      soundEngine.playPassVoice(true);
      this.showNotice('没有大过上家的牌，请点「要不起」');
      return;
    }
    const now = Date.now();
    if (this._hintActive && this._selected.size > 0 && now - this._lastHintTap <= 380) {
      this._lastHintTap = 0;
      this._hintActive = false;
      this._selected = new Set();
      this._hintIdx = 0;
      soundEngine.playSelect();
      this.showNotice('已取消推荐');
      this.refreshView();
      return;
    }
    this._lastHintTap = now;
    this._hintActive = true;
    const idx = this._hintIdx % this._hints.length;
    const pick = this._hints[idx];
    this._selected = new Set(pick.combo.cards.map((c) => c.id));
    this._hintIdx += 1;
    soundEngine.playSelect();
    this.showNotice(`推荐(${idx + 1}/${this._hints.length})：${pick.combo.label} · ${pick.reason}`, 2600);
    this.refreshView();
  },

  onPlay() {
    if (!this._state || !this._engine) return;
    if (!this.data.canSubmit) {
      if (!this.data.isMyTurn) return;
      if (this._selected.size === 0) this.showNotice('请先选择要出的牌');
      else if (!this.data.comboLabel) this.showNotice('所选牌型不合法，请重新选牌');
      else this.showNotice('所选牌型管不上当前桌面上的牌');
      return;
    }
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this._hintActive = false;
    const ids = [];
    this._selected.forEach((id) => ids.push(id));
    const res = this._engine.playCards(ids);
    if (!res.ok) {
      this.showNotice(res.error || '出牌失败');
      return;
    }
    this._selected = new Set();
    this._lastTap = null;
  },

  onPass() {
    if (!this._state || !this._engine) return;
    soundEngine.unlockAudio();
    this._selected = new Set();
    this._lastTap = null;
    this._hintActive = false;
    const res = this._engine.pass();
    if (!res.ok) this.showNotice(res.error || '过牌失败');
  },

  onTributeConfirm() {
    if (!this._state || !this._engine || !this._tributeRole) return;
    if (this._selected.size !== 1) {
      this.showNotice('请选择一张需要进贡/还贡的牌');
      return;
    }
    soundEngine.unlockAudio();
    let cardId = '';
    this._selected.forEach((id) => {
      cardId = id;
    });
    const res = this._engine.tributeAction(cardId);
    if (!res.ok) {
      this.showNotice(res.error || '操作失败');
      return;
    }
    this._selected = new Set();
    this._lastTap = null;
  },

  onToggleManaged() {
    if (!this._state || !this._engine) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const next = !this.data.isManaged;
    if (next) {
      this._selected = new Set();
      this._lastTap = null;
      this._hintActive = false;
    }
    const res = this._engine.setManaged(next);
    if (!res.ok) {
      this.showNotice(res.error || '托管失败');
      return;
    }
    this.showNotice(next ? '已开启 AI 托管代打' : '已取消托管，恢复手动出牌');
  },

  onToggleAutoPass() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const next = !this._autoPass;
    this._autoPass = next;
    saveStorage('guandan_auto_pass', next ? '1' : '0');
    this.setData({ autoPass: next });
    this.showNotice(next ? '已开启：要不起自动过牌' : '已关闭：要不起自动过牌');
  },

  onToggleCounter() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ showCounter: !this.data.showCounter, chatOpen: false });
  },

  onToggleChat() {
    soundEngine.unlockAudio();
    this.setData({ chatOpen: !this.data.chatOpen, showCounter: false });
  },

  onCloseChat() {
    this.setData({ chatOpen: false });
  },

  onSendChat(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const line = CHAT_LINES[idx];
    if (!line || !this._engine) return;
    soundEngine.unlockAudio();
    const ok = this._engine.sendQuickChat({
      text: line.text,
      voiceKey: line.voiceKey,
      mood: FUNNY_VOICE_LINES[idx].mood,
    });
    if (ok) this.setData({ chatOpen: false });
  },

  onTableTap() {
    if (this.data.chatOpen || this.data.showCounter) {
      this.setData({ chatOpen: false, showCounter: false });
      return;
    }
    if (this._selected.size > 0 && this.data.phase !== 'round_over' && this.data.phase !== 'match_over') {
      this._selected = new Set();
      this._hintActive = false;
      this._lastTap = null;
      soundEngine.playSelect();
      this.refreshView();
    }
  },

  // ==================== 结算 / 导航 ====================

  onNextRound() {
    if (!this._engine) return;
    soundEngine.unlockAudio();
    this.setData({ roundResult: null });
    const res = this._engine.nextRound();
    if (!res.ok) this.showNotice(res.error || '无法开始下一局');
  },

  onRequestExit() {
    soundEngine.unlockAudio();
    const phase = this.data.phase;
    if (phase === 'playing' || phase === 'tribute') {
      this.setData({ confirmModal: 'leave' });
      return;
    }
    this.exitToLobby();
  },

  onCancelExit() {
    this.setData({ confirmModal: '' });
  },

  onConfirmExit() {
    this.setData({ confirmModal: '' });
    this.exitToLobby();
  },

  exitToLobby() {
    if (this._engine) {
      this._engine.destroy();
      this._engine = null;
    }
    wx.navigateBack({
      fail: () => {
        wx.reLaunch({ url: '/pages/index/index' });
      },
    });
  },

  goRules() {
    soundEngine.unlockAudio();
    this.setData({ chatOpen: false, showCounter: false });
    wx.navigateTo({ url: '/pages/rules/rules' });
  },
});
