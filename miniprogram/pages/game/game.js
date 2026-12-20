const core = require('../../utils/core.js');
const { GameEngine } = require('../../utils/gameEngine.js');
const view = require('../../utils/gameView.js');
const { soundEngine, VOICE_PACKS } = require('../../utils/sound.js');
const user = require('../../utils/user.js');
const invite = require('../../utils/invite.js');
const room = require('../../utils/room.js');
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
  const profile = user.ensureUser();
  const name = profile.nickName || '牌友';
  const avatarData = typeof profile.avatarData === 'string' && profile.avatarData.indexOf('data:image/') === 0
    ? profile.avatarData
    : '';
  const avatar = avatarData || String(profile.avatarUrl || '');
  const diffRaw = readStorage('guandan_difficulty', 'medium');
  const difficulty = diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'medium';
  let startingLevel = Number(readStorage('guandan_start_level', 2));
  if ([2, 5, 10, 14].indexOf(startingLevel) === -1) startingLevel = 2;
  const tributeRaw = readStorage('guandan_enable_tribute', true);
  const enableTribute = tributeRaw !== false && tributeRaw !== '0';
  const seatRaw = Number(readStorage('guandan_my_seat', 0));
  const humanSeat = seatRaw === 1 || seatRaw === 2 || seatRaw === 3 ? seatRaw : 0;
  const ruleRaw = readStorage('guandan_rule_settings', null);
  const rule = ruleRaw && typeof ruleRaw === 'object' ? ruleRaw : {};
  const winRule = ['pass6', 'pass10', 'passA', 'passA2'].indexOf(rule.winRule) !== -1 ? rule.winRule : 'passA';
  const doubleDownDelta = Number(rule.doubleDownDelta) === 4 ? 4 : 3;
  const turnRaw = Number(rule.turnSeconds);
  const turnSeconds = turnRaw === 0 || turnRaw === 15 || turnRaw === 30 ? turnRaw : 30;
  return {
    playerName: name,
    difficulty,
    startingLevel,
    enableTribute,
    humanSeat,
    avatar,
    winRule,
    doubleDownDelta,
    turnSeconds,
  };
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
    selectedPreview: '',
    selectedPreviewOk: false,
    tributeLabel: '确认进贡',
    tributeHint: '',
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
    myReady: false,
    readyCount: 0,
    readyTotal: 0,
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
    myAvatar: '',
    myCount: 0,
    myCompass: '南',
    myTeamClass: 'team-red',
    invitedBy: '',
    isLandscape: false,
    hudStyle: '',
    hudRowStyle: '',
    dockStyle: '',
    gameStyle: '',
    turnTimerOn: false,
    turnSec: 0,
    turnHurry: false,
    seatClocks: { top: null, left: null, right: null, bottom: null },
    // 联机牌桌
    onlineMode: false,
    onlineRole: 'local',
    onlineLoading: false,
    onlineError: '',
    roomCode: '',
    onlineHostName: '',
    confirmTitle: '确认退出当前牌局？',
    confirmDesc: '退出后当前牌局进度将不会保留，您可以回到大厅重新开始一局。',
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
    this._turnSeat = null;
    this._turnIsHuman = false;
    this._turnDeadline = 0;
    this._lastUrgentTickSec = 0;
    this._layoutSettleTimer = null;
    this._layoutSettleUntil = 0;
    this._settleStart = 0;
    this._settleRefreshed = false;
    this._windowResizeHandler = null;
    this._layoutRecalcTimer = null;

    // 全屏沉浸式 + 横屏适配：读取状态栏/胶囊与窗口尺寸
    const layout = ui.getWindowMetrics();
    this._layout = layout;
    this._isLandscape = layout.isLandscape;
    const hudStyles = this.buildHudStyles(layout, this._isLandscape);

    this.applySystemChrome();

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
      dockStyle: this.buildDockStyle(layout, this._isLandscape),
      gameStyle: this.buildGameStyle(layout, this._isLandscape),
    });
    // 首次从竖屏大厅进入横屏牌桌时，窗口尺寸与胶囊坐标是异步旋转完成的：
    // 注册尺寸监听并短暂轮询校准，避免首帧按竖屏旧尺寸计算导致页面显示不全。
    this.bindWindowResize();
    this.startLayoutSettle(2600);

    const options = readMatchOptions();
    this._localAvatar = options.avatar || '';
    if (query && query.room) {
      this.initOnlineRoom(query, options);
    } else {
      this.startLocalEngine(options);
    }
  },

  startLocalEngine(options) {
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

  // ==================== 联机牌桌（房主 / 好友） ====================

  isGuestMode() {
    return this.data.onlineMode && this.data.onlineRole === 'guest';
  },

  clearOnlineTimers() {
    const intervals = ['_viewTimer', '_actionTimer', '_presenceTimer', '_heartbeatTimer'];
    intervals.forEach((k) => {
      if (this[k]) {
        clearInterval(this[k]);
        this[k] = null;
      }
    });
    const timeouts = ['_publishTimer', '_publishRetryTimer', '_sendUnlockTimer'];
    timeouts.forEach((k) => {
      if (this[k]) {
        clearTimeout(this[k]);
        this[k] = null;
      }
    });
    this._pollingView = false;
    this._pollingActions = false;
    this._publishingViews = false;
    this._checkingPresence = false;
    this._checkingAlive = false;
  },

  initOnlineRoom(query, options) {
    const rid = Number(query && query.room) || 0;
    const code = String((query && query.code) || '').trim();
    this._roomId = rid;
    this._roomCode = code;
    this._onlineRole = '';
    this._onlineClosed = false;
    this._pollingView = false;
    this._pollingActions = false;
    this._publishingViews = false;
    this._checkingPresence = false;
    this._checkingAlive = false;
    this._lastActionId = 0;
    this._lastSeq = 0;
    this._lastViewAt = 0;
    this._viewStamp = 0;
    this._hostGoneNotice = false;
    this._guestMissCount = 0;
    this._lastPublished = {};
    this._viewSeq = Date.now();
    this._pendingViews = null;
    this._hostSeats = {};
    this._sendingAction = false;
    this.setData({
      onlineMode: true,
      onlineRole: 'guest',
      onlineLoading: true,
      onlineError: '',
      roomCode: code,
    });
    const uid = room.currentUid();
    if (!rid || !uid) {
      this.failOnlineRoom('登录状态失效，请返回大厅重新进入牌桌');
      return;
    }
    Promise.all([room.fetchRoomById(rid), room.fetchSeats(rid)])
      .then((results) => {
        const infoRes = results[0] || {};
        const seatRes = results[1] || {};
        const roomInfo = infoRes.ok ? infoRes.room : null;
        const seats = seatRes.ok ? seatRes.seats : [];
        if (!roomInfo) {
          this.failOnlineRoom(infoRes.error || '牌桌不存在或已解散');
          return;
        }
        if (roomInfo.status === 'closed') {
          this.failOnlineRoom('牌桌已解散，请返回大厅');
          return;
        }
        const mySeatRow = seats.find((s) => s.ownerId === uid);
        if (!mySeatRow) {
          this.failOnlineRoom('你不在该牌桌中，请返回大厅重新入座');
          return;
        }
        this._roomInfo = roomInfo;
        this._roomCode = roomInfo.code || code;
        this._mySeat = mySeatRow.seatIndex;
        this._hostSeats = {};
        seats.forEach((s) => {
          this._hostSeats[s.ownerId] = s;
        });
        if (roomInfo.hostId === uid) this.startHostGame(roomInfo, seats, options);
        else this.startGuestGame(roomInfo, mySeatRow);
      })
      .catch(() => {
        this.failOnlineRoom('联机牌桌连接失败，请检查网络后重试');
      });
  },

  failOnlineRoom(message) {
    this._onlineRole = '';
    this.clearOnlineTimers();
    this.setData({ onlineLoading: false, onlineError: message || '联机牌桌连接失败' });
  },

  startHostGame(roomInfo, seats, options) {
    this._onlineRole = 'host';
    this._hostUid = roomInfo.hostId;
    this._offlineManaged = {};
    const settings = room.normalizeSettings(roomInfo.settings);
    const seatSpecs = [0, 1, 2, 3].map((i) => {
      const row = seats.find((s) => s.seatIndex === i);
      if (!row) return { isHuman: false };
      return {
        isHuman: true,
        name: row.name,
        avatar: row.avatar || '',
        isHost: row.ownerId === roomInfo.hostId,
      };
    });
    this.setData({
      onlineRole: 'host',
      onlineLoading: false,
      onlineError: '',
      roomCode: roomInfo.code || this._roomCode,
      onlineHostName: roomInfo.hostName || '',
    });
    this._pendingViews = null;
    const engine = new GameEngine(
      {
        seats: seatSpecs,
        mySeat: this._mySeat,
        difficulty: settings.difficulty,
        startingLevel: settings.startingLevel,
        enableTribute: settings.enableTribute,
        winRule: settings.winRule,
        doubleDownDelta: settings.doubleDownDelta,
        turnSeconds: settings.turnSeconds,
        network: true,
        onViews: (views) => this.onEngineViews(views),
      },
      (state) => {
        if (!this._engine || this._engine.destroyed) {
          this._pendingState = state;
          return;
        }
        this.handleState(state);
      }
    );
    this._engine = engine;
    if (this._pendingState) {
      const pending = this._pendingState;
      this._pendingState = null;
      this.handleState(pending);
    }
    if (this._pendingViews) {
      const views = this._pendingViews;
      this._pendingViews = null;
      this.onEngineViews(views);
    }
    room.touchSeat(this._roomId);
    this._heartbeatTimer = setInterval(() => {
      room.touchSeat(this._roomId);
      // 刷新本桌全部真人座位视图的 updated_at，避免好友端思考或结算停顿超过 30s/90s 被误判掉线
      room.heartbeatView(this._roomId);
    }, room.HEARTBEAT_MS);
    this._presenceTimer = setInterval(() => this.checkGuestPresence(), room.PRESENCE_POLL_MS);
    this._actionTimer = setInterval(() => this.pollHostActions(), room.ACTION_POLL_MS);
  },

  startGuestGame(roomInfo, mySeatRow) {
    this._onlineRole = 'guest';
    this._hostUid = roomInfo.hostId;
    this._hostName = roomInfo.hostName || '房主';
    this._onlineClosed = false;
    this._lastSeq = 0;
    this.setData({
      onlineRole: 'guest',
      onlineLoading: true,
      onlineError: '',
      roomCode: roomInfo.code || this._roomCode,
      onlineHostName: this._hostName,
    });
    this._heartbeatTimer = setInterval(() => {
      room.touchSeat(this._roomId);
    }, room.HEARTBEAT_MS);
    this._viewTimer = setInterval(() => this.pollGuestView(), room.VIEW_POLL_MS);
    this.pollGuestView();
  },

  onEngineViews(views) {
    if (!views || views.length === 0) return;
    if (!this._engine) {
      this._pendingViews = views;
      return;
    }
    this._pendingViews = views;
    this.schedulePublishViews();
  },

  schedulePublishViews() {
    if (this._publishTimer) return;
    this._publishTimer = setTimeout(() => {
      this._publishTimer = null;
      this.publishViews();
    }, 120);
  },

  /** 房主把各真人座位变化后的脱敏状态写入云端视图表 */
  publishViews() {
    if (this._onlineRole !== 'host' || !this._roomId || this._publishingViews) return;
    const views = this._pendingViews;
    if (!views || views.length === 0) return;
    this._pendingViews = null;
    const changed = [];
    views.forEach((v) => {
      let sig = '';
      try {
        sig = JSON.stringify(v.state);
      } catch (e) {
        sig = `${Date.now()}_${Math.random()}`;
      }
      if (this._lastPublished[v.seatIndex] !== sig) {
        this._lastPublished[v.seatIndex] = sig;
        changed.push({ seatIndex: v.seatIndex, state: v.state });
      }
    });
    if (changed.length === 0) return;
    this._viewSeq = Math.max(Number(this._viewSeq) || 0, Date.now()) + 1;
    const seq = this._viewSeq;
    this._publishingViews = true;
    const rollback = () => {
      this._publishingViews = false;
      changed.forEach((c) => {
        delete this._lastPublished[c.seatIndex];
      });
      this._pendingViews = views;
      if (!this._publishRetryTimer && this._roomId) {
        this._publishRetryTimer = setTimeout(() => {
          this._publishRetryTimer = null;
          this.publishViews();
        }, 1200);
      }
    };
    room
      .pushViews(this._roomId, changed, seq)
      .then((res) => {
        if (res && !res.ok) {
          rollback();
          return;
        }
        this._publishingViews = false;
        if (this._pendingViews) this.schedulePublishViews();
      })
      .catch(() => rollback());
  },

  pollGuestView() {
    if (this._pollingView || !this._roomId || this._onlineRole !== 'guest') return;
    const roomId = this._roomId;
    this._pollingView = true;
    room
      .fetchView(roomId, this._mySeat)
      .then((res) => {
        this._pollingView = false;
        if (!this._roomId || this._roomId !== roomId) return;
        if (!res.ok) return;
        const view = res.view;
        if (!view) {
          this._guestMissCount += 1;
          if (this._guestMissCount % 5 === 0) this.checkRoomAliveForGuest();
          return;
        }
        this._guestMissCount = 0;
        const stamp = Date.parse(view.updatedAt) || 0;
        this._viewStamp = stamp;
        if (view.seq && view.seq > this._lastSeq) {
          this._lastSeq = view.seq;
          this._lastViewAt = Date.now();
          this._sendingAction = false;
          this._hostGoneNotice = false;
          this.applyGuestState(view.state);
        } else if (stamp) {
          // 同一份状态的心跳：刷新房主在线时间
          this._lastViewAt = Date.now();
        }
        const age = stamp ? Date.now() - stamp : 0;
        if (age > 30000 && !this._hostGoneNotice) {
          this._hostGoneNotice = true;
          this.showNotice('房主连接中断，正在等待恢复…', 2600);
        }
        if (age > 90000 && !this._onlineClosed) {
          this._onlineClosed = true;
          this.showNotice('房主已掉线，联机牌局结束，正在返回大厅…', 2200);
          setTimeout(() => {
            if (this._roomId) this.exitToLobby();
          }, 1800);
        }
      })
      .catch(() => {
        this._pollingView = false;
      });
  },

  applyGuestState(state) {
    if (!state) return;
    if (this.data.onlineLoading || this.data.onlineError) {
      this.setData({ onlineLoading: false, onlineError: '' });
    }
    this.handleState(state);
  },

  checkRoomAliveForGuest() {
    if (this._checkingAlive || !this._roomId || this._onlineRole !== 'guest') return;
    const roomId = this._roomId;
    this._checkingAlive = true;
    room
      .fetchRoomById(roomId)
      .then((res) => {
        this._checkingAlive = false;
        if (!this._roomId || this._roomId !== roomId || !res.ok) return;
        if (!res.room || res.room.status === 'closed') {
          if (this._onlineClosed) return;
          this._onlineClosed = true;
          this.showNotice('房主已解散牌桌，正在返回大厅…', 1600);
          setTimeout(() => {
            if (this._roomId) this.exitToLobby();
          }, 1200);
        }
      })
      .catch(() => {
        this._checkingAlive = false;
      });
  },

  /** 房主轮询处理好友提交的出牌/过牌/进贡/托管/聊天动作 */
  pollHostActions() {
    if (this._onlineRole !== 'host' || !this._roomId || !this._engine || this._pollingActions) return;
    const roomId = this._roomId;
    this._pollingActions = true;
    room
      .pollActions(roomId, this._lastActionId)
      .then((res) => {
        this._pollingActions = false;
        if (!res.ok || !res.actions || res.actions.length === 0) return;
        if (!this._engine || this._roomId !== roomId) return;
        const ids = [];
        res.actions.forEach((action) => {
          if (action.id > this._lastActionId) this._lastActionId = action.id;
          ids.push(action.id);
          const expected = this._hostSeats[action.ownerId];
          if (expected && expected.seatIndex !== action.seatIndex) return;
          if (!this._engine || this._engine.destroyed) return;
          try {
            this._engine.applyRemoteAction(action);
          } catch (e) {}
        });
        if (ids.length > 0) room.ackActions(ids);
      })
      .catch(() => {
        this._pollingActions = false;
      });
  },

  /** 房主定期检查好友心跳，掉线或离开的座位自动切换为 AI 托管 */
  checkGuestPresence() {
    if (this._onlineRole !== 'host' || !this._roomId || this._checkingPresence) return;
    const roomId = this._roomId;
    this._checkingPresence = true;
    room
      .fetchSeats(roomId)
      .then((res) => {
        this._checkingPresence = false;
        if (!res.ok || !this._engine || this._roomId !== roomId) return;
        const bySeat = {};
        res.seats.forEach((s) => {
          bySeat[s.seatIndex] = s;
        });
        this._hostSeats = {};
        res.seats.forEach((s) => {
          this._hostSeats[s.ownerId] = s;
        });
        const now = Date.now();
        if (!this._offlineManaged) this._offlineManaged = {};
        // 牌局进行中可能有好友重新入座/迟到加入：把原本 AI 补位的座位切换为真人接管
        res.seats.forEach((s) => {
          if (!s || s.ownerId === this._hostUid) return;
          const seatIdx = Number(s.seatIndex);
          if (seatIdx < 0 || seatIdx > 3) return;
          if (this._engine.isHumanSeatIndex(seatIdx)) return;
          const joined = this._engine.addHumanSeat(seatIdx, {
            name: s.name,
            avatar: s.avatar,
            isHost: false,
          });
          if (joined && joined.ok) {
            delete this._offlineManaged[seatIdx];
            this.showNotice(`${s.name || '牌友'} 加入牌桌`, 2600);
          }
        });
        for (let i = 0; i < 4; i++) {
          if (i === this._mySeat) continue;
          if (!this._engine.isHumanSeatIndex(i)) continue;
          const seat = this._engine.room.seats[i];
          if (!seat) continue;
          const row = bySeat[i];
          const last = row ? Date.parse(row.lastSeenAt) : 0;
          const gone = !row || !Number.isFinite(last) || now - last > room.OFFLINE_MS;
          if (gone) {
            if (!seat.isManaged) {
              const resManaged = this._engine.setManaged(true, i);
              if (resManaged && resManaged.ok) {
                this._offlineManaged[i] = true;
                this.showNotice(`${seat.name} 掉线，已自动切换为 AI 托管`, 2600);
              }
            }
            continue;
          }
          // 好友重新进入牌桌（心跳恢复）：取消掉线托管，让好友能接着出牌
          if (this._offlineManaged[i]) {
            delete this._offlineManaged[i];
            if (seat.isManaged) {
              const back = this._engine.setManaged(false, i);
              if (back && back.ok) this.showNotice(`${seat.name} 已重新连接`, 2400);
            }
          }
        }
      })
      .catch(() => {
        this._checkingPresence = false;
      });
  },

  /** 好友向云端提交一条动作，由房主轮询处理 */
  sendOnlineAction(kind, payload) {
    if (this._onlineRole !== 'guest' || !this._roomId) return Promise.resolve(false);
    if (this._sendingAction) return Promise.resolve(false);
    this._sendingAction = true;
    if (this._sendUnlockTimer) clearTimeout(this._sendUnlockTimer);
    this._sendUnlockTimer = setTimeout(() => {
      this._sendingAction = false;
      this._sendUnlockTimer = null;
    }, 2200);
    return room
      .sendAction(this._roomId, this._mySeat, kind, payload || {})
      .then((res) => {
        if (res && res.ok) {
          // 准备/取消准备是幂等的切换操作，提交成功后立即解锁，方便连续切换
          if (kind === 'ready') {
            this._sendingAction = false;
            if (this._sendUnlockTimer) {
              clearTimeout(this._sendUnlockTimer);
              this._sendUnlockTimer = null;
            }
          }
          return true;
        }
        this._sendingAction = false;
        if (this._sendUnlockTimer) {
          clearTimeout(this._sendUnlockTimer);
          this._sendUnlockTimer = null;
        }
        this.showNotice((res && res.error) || '操作提交失败，请重试', 2200);
        return false;
      })
      .catch(() => {
        this._sendingAction = false;
        if (this._sendUnlockTimer) {
          clearTimeout(this._sendUnlockTimer);
          this._sendUnlockTimer = null;
        }
        this.showNotice('操作提交失败，请检查网络后重试', 2200);
        return false;
      });
  },

  cleanupOnlineOnExit() {
    this.clearOnlineTimers();
    const rid = this._roomId;
    const role = this._onlineRole || this.data.onlineRole;
    const online = Boolean(this.data.onlineMode);
    this._roomId = 0;
    this._onlineRole = '';
    this._pendingViews = null;
    if (!rid || !online) return;
    if (role === 'host') {
      // 房主离开即解散牌桌，并清理本桌座位
      room.closeRoom(rid, true);
    } else {
      // 好友中途退出：进行中的牌桌保留座位，可从大厅「回到牌桌」或原邀请卡片重新进入续玩；
      // 等待中的牌桌直接让出座位，之后仍可重新入座
      room.leaveRoom(rid, { keepSeatWhenPlaying: true });
    }
    room.clearActiveRoom();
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

  applySystemChrome() {
    if (typeof wx === 'undefined') return;
    try {
      if (typeof wx.setBackgroundColor === 'function') {
        wx.setBackgroundColor({
          backgroundColor: '#0a2119',
          backgroundColorBottom: '#0a2119',
          backgroundColorTop: '#0a2119',
        });
      }
      if (typeof wx.setNavigationBarColor === 'function') {
        wx.setNavigationBarColor({
          frontColor: '#ffffff',
          backgroundColor: '#0a2119',
          animation: { duration: 0, timingFunc: 'linear' },
        });
      }
    } catch (e) {}
  },

  buildDockStyle(layout, isLandscape) {
    if (!isLandscape) return '';
    // 只避让窗口真正压到的底部安全区；窗口已止于系统导航栏上沿时贴底摆放，不再浪费一条空带。
    const overlap = Math.max(0, Math.min(36, Math.round(Number(layout && layout.bottomOverlap) || 0)));
    const pad = overlap > 0 ? overlap + 2 : 2;
    return `padding-bottom:${pad}px;--dock-safe:${overlap}px;`;
  },

  /**
   * 横屏铺底：`.felt` 已固定向下延展 60px；窗口若不含手势区，CSS 画不进系统栏；
   * 窗口若含手势区，`.felt` 的负延展已铺满。保留空实现覆盖旧内联 bottom/padding，
   * 避免底栏内边距被二次叠加。
   */
  buildGameStyle(layout, isLandscape) {
    return '';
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
      prev.capsuleInsetRight !== next.capsuleInsetRight ||
      prev.bottomOverlap !== next.bottomOverlap;
    if (!changed) return;
    this._layout = next;
    this._isLandscape = next.isLandscape;
    const styles = this.buildHudStyles(next, next.isLandscape);
    this.setData({
      isLandscape: next.isLandscape,
      hudStyle: styles.hudStyle,
      hudRowStyle: styles.hudRowStyle,
      dockStyle: this.buildDockStyle(next, next.isLandscape),
      gameStyle: this.buildGameStyle(next, next.isLandscape),
    });
    if (this._state) this.refreshView();
  },

  bindWindowResize() {
    if (typeof wx === 'undefined' || typeof wx.onWindowResize !== 'function') return;
    if (this._windowResizeHandler) return;
    this._windowResizeHandler = (res) => {
      this.onResize(res);
      this.startLayoutSettle(1400);
    };
    try {
      wx.onWindowResize(this._windowResizeHandler);
    } catch (e) {
      this._windowResizeHandler = null;
    }
  },

  unbindWindowResize() {
    if (
      this._windowResizeHandler &&
      typeof wx !== 'undefined' &&
      typeof wx.offWindowResize === 'function'
    ) {
      try {
        wx.offWindowResize(this._windowResizeHandler);
      } catch (e) {}
    }
    this._windowResizeHandler = null;
  },

  /** 横屏旋转/全屏过渡期间持续校准窗口指标，直到尺寸稳定或超时 */
  startLayoutSettle(durationMs) {
    const ttl = Number(durationMs) > 0 ? Number(durationMs) : 1800;
    const until = Date.now() + ttl;
    this._layoutSettleUntil = Math.max(this._layoutSettleUntil || 0, until);
    if (!this._settleStart) this._settleStart = Date.now();
    if (this._layoutSettleTimer) return;
    this.settleLayoutTick();
    this._layoutSettleTimer = setInterval(() => this.settleLayoutTick(), 120);
  },

  stopLayoutSettle() {
    if (this._layoutSettleTimer) {
      clearInterval(this._layoutSettleTimer);
      this._layoutSettleTimer = null;
    }
  },

  settleLayoutTick() {
    if (Date.now() >= (this._layoutSettleUntil || 0)) {
      this.stopLayoutSettle();
      return;
    }
    this.applyLayout(ui.getWindowMetrics());
    // 过渡稳定后再强制重算一次手牌布局，兜底首帧用旧窗口尺寸算出的 rpx 列样式
    if (!this._settleRefreshed && Date.now() - this._settleStart >= 520) {
      this._settleRefreshed = true;
      if (this._state) this.refreshView();
    }
  },

  onResize(res) {
    const size = res && res.size;
    const overrides = size
      ? {
          windowWidth: Number(size.windowWidth) || 0,
          windowHeight: Number(size.windowHeight) || 0,
        }
      : undefined;
    const layout = ui.getWindowMetrics(overrides);
    this.applyLayout(layout);
  },

  onShow() {
    this.applySystemChrome();
    this.applyLayout(ui.getWindowMetrics());
    this.startLayoutSettle(1800);
  },

  onReady() {
    // 横屏旋转完成后再校准一次窗口与胶囊位置，消除底部黑边
    this.applySystemChrome();
    this.applyLayout(ui.getWindowMetrics());
    this.startLayoutSettle(2000);
    if (this._layoutRecalcTimer) clearTimeout(this._layoutRecalcTimer);
    this._layoutRecalcTimer = setTimeout(() => {
      this._layoutRecalcTimer = null;
      this.applyLayout(ui.getWindowMetrics());
    }, 180);
  },

  // ==================== 出牌倒计时（四席全覆盖） ====================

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

  buildSeatClocks(activeSeatIdx, sec, hurry) {
    const clocks = { top: null, left: null, right: null, bottom: null };
    if (activeSeatIdx === null || activeSeatIdx === undefined || !this._state) return clocks;
    const mySeat = this._state.mySeat;
    const anchor =
      mySeat === 0 || mySeat === 1 || mySeat === 2 || mySeat === 3 ? mySeat : 0;
    const rel = (activeSeatIdx - anchor + 4) % 4;
    const entry = { on: true, sec, hurry: Boolean(hurry) };
    if (rel === 0) clocks.bottom = entry;
    else if (rel === 1) clocks.right = entry;
    else if (rel === 2) clocks.top = entry;
    else if (rel === 3) clocks.left = entry;
    return clocks;
  },

  /** 本桌出牌倒计时上限（秒）：房间规则可选 15s / 30s / 0（不限时、不自动托管） */
  turnLimitOf(state) {
    const st = state || this._state;
    const settings = st && st.settings ? st.settings : {};
    const raw = Number(settings.turnSeconds);
    if (raw === 0 || raw === 15 || raw === 30) return raw;
    return TURN_TIME_LIMIT_SEC;
  },

  syncTurnCountdown(state, isMyTurn, isManaged) {
    const turnSeat = state.currentTurn;
    const seatObj =
      turnSeat === 0 || turnSeat === 1 || turnSeat === 2 || turnSeat === 3
        ? state.seats[turnSeat]
        : null;
    const limit = this.turnLimitOf(state);
    const active = Boolean(
      limit > 0 &&
        state.phase === 'playing' &&
        seatObj &&
        seatObj.finishedOrder === null &&
        !(isMyTurn && isManaged) &&
        !(isMyTurn && state.myHand.length === 0)
    );
    if (!active) {
      this.stopTurnCountdown();
      const sc = this.data.seatClocks;
      const hasClock = Boolean(
        this.data.turnTimerOn ||
          this.data.turnSec !== 0 ||
          this.data.turnHurry ||
          (sc && (sc.top || sc.left || sc.right || sc.bottom))
      );
      if (hasClock) {
        this.setData({
          turnTimerOn: false,
          turnSec: 0,
          turnHurry: false,
          seatClocks: { top: null, left: null, right: null, bottom: null },
        });
      }
      return;
    }
    const key = this.buildTurnKey(state);
    if (this._turnTimerOn && this._turnKey === key && this._turnSeat === turnSeat) return;
    this.startTurnCountdown(key, turnSeat, Boolean(isMyTurn && !isManaged));
  },

  startTurnCountdown(key, turnSeat, isHumanActive) {
    this.stopTurnCountdown();
    const limit = this.turnLimitOf(this._state) || TURN_TIME_LIMIT_SEC;
    this._turnTimerOn = true;
    this._turnKey = key;
    this._turnSeat = turnSeat;
    this._turnIsHuman = Boolean(isHumanActive);
    this._turnDeadline = Date.now() + limit * 1000;
    this._lastUrgentTickSec = 0;
    this.setData({
      turnTimerOn: Boolean(isHumanActive),
      turnSec: isHumanActive ? limit : 0,
      turnHurry: false,
      seatClocks: this.buildSeatClocks(turnSeat, limit, false),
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
    const patch = {};
    if (this._turnIsHuman) {
      if (left !== this.data.turnSec || hurry !== Boolean(this.data.turnHurry)) {
        patch.turnSec = left;
        patch.turnHurry = hurry;
        patch.seatClocks = this.buildSeatClocks(this._turnSeat, left, hurry);
      }
      if (left <= 5 && left > 0 && left !== this._lastUrgentTickSec) {
        this._lastUrgentTickSec = left;
        soundEngine.playTickUrgent(left);
        if (left <= 3) this.vibrate('light');
      }
    } else {
      const sc = this.data.seatClocks;
      const cur = sc && (sc.top || sc.left || sc.right || sc.bottom);
      if (!cur || cur.sec !== left || cur.hurry !== hurry) {
        patch.seatClocks = this.buildSeatClocks(this._turnSeat, left, hurry);
      }
    }
    if (Object.keys(patch).length > 0) this.setData(patch);
    if (now >= this._turnDeadline) {
      if (this._turnIsHuman) this.onTurnTimeout();
      else this.stopTurnCountdown();
    }
  },

  stopTurnCountdown() {
    this._turnTimerOn = false;
    this._turnKey = '';
    this._turnSeat = null;
    this._turnIsHuman = false;
    this._lastUrgentTickSec = 0;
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
    if (!this._state) return;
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
    if (this.isGuestMode()) {
      this.refreshView();
      this.sendOnlineAction('managed', { managed: true }).then((ok) => {
        if (ok) {
          soundEngine.playCannotBeat();
          this.showNotice('出牌超时，已自动切换为 AI 托管', 2600);
        }
      });
      return;
    }
    if (!this._engine) return;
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
    const shareCode = this.data.onlineMode ? this.data.roomCode || this._roomCode || '' : '';
    let title = `${profile.nickName} 正在打 ${this.data.levelLabel} 级掼蛋，邀你入桌切磋`;
    if (shareCode) {
      title = `${profile.nickName} 在掼蛋牌社开了牌桌 ${shareCode}，点开直接入座一起打`;
    } else if (rr && rr.isMatchOver) {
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
      // 联机牌桌邀请走新的「好友同玩」规则页：好友点开卡片自动入座房间
      path: invite.buildSharePath(shareCode ? '/pages/rule/rule' : '/pages/index/index', profile, 'game', shareCode),
    };
  },

  onShareTimeline() {
    const profile = user.ensureUser();
    const shareCode = this.data.onlineMode ? this.data.roomCode || this._roomCode || '' : '';
    invite
      .recordShare()
      .then((res) => {
        if (res.warning) this.showNotice(res.warning);
      })
      .catch(() => {});
    return {
      title: shareCode
        ? `${profile.nickName} 的联机牌桌 ${shareCode}，点开入座一起掼蛋`
        : `${profile.nickName} 邀你来掼蛋牌社，两副牌逢人配`,
      query: invite.buildShareQuery(profile, 'game', shareCode),
    };
  },

  onUnload() {
    this.stopTurnCountdown();
    this.clearAllTimers();
    this.stopLayoutSettle();
    this.unbindWindowResize();
    this.cleanupOnlineOnExit();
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
      '_layoutRecalcTimer',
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
    const packId = soundEngine.getVoicePack();
    const pack = VOICE_PACKS.find((p) => p.id === packId) || VOICE_PACKS[0];
    this.setData({
      bgmOn: mix.bgmEnabled,
      soundOn: mix.voiceEnabled || mix.sfxEnabled,
      voiceOn: mix.voiceEnabled,
      sfxOn: mix.sfxEnabled,
      bgmPct: Math.round(mix.bgmVolume * 100),
      voicePct: Math.round(mix.voiceVolume * 100),
      sfxPct: Math.round(mix.sfxVolume * 100),
      voicePack: pack.id,
      voicePackName: pack.name,
      voicePacks: VOICE_PACKS,
    });
  },

  onPickVoicePack(e) {
    const packId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.pack;
    if (!packId) return;
    soundEngine.unlockAudio();
    soundEngine.setVoicePack(packId, true);
    this.refreshAudio();
    const pack = VOICE_PACKS.find((p) => p.id === packId);
    if (pack) this.showNotice(`已切换为「${pack.name}」女声`, 1600);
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
      this.vibrate('medium');
      const firstSeatIdx = state.finishOrder[0];
      const firstSeat = state.seats[firstSeatIdx];
      const firstName = firstSeat ? String(firstSeat.name || '').replace(/\s*\(.*?\)/, '') : '牌友';
      this.triggerVfx({ kind: 'first_out', slot: this.seatSlotOf(firstSeatIdx, state), title: '头游诞生', subtitle: `${firstName} 率先走完！` }, 1150, false);
    }
    this._prevFinishLen = state.finishOrder.length;

    if (state.jiefengNotice && state.jiefengNotice !== this._prevJiefeng) {
      soundEngine.playJiefengChime();
      soundEngine.playEventVoice('jiefeng');
      this.vibrate('medium');
      this.triggerVfx({ kind: 'jiefeng', slot: this.seatSlotOf(state.jiefengSeat !== undefined ? state.jiefengSeat : state.lastComboSeat, state), title: '接风成功', subtitle: state.jiefengNotice }, 1100, false);
    }
    this._prevJiefeng = state.jiefengNotice;

    const prevPhase = this._prevPhase;
    this._prevPhase = state.phase;
    if (
      (state.phase === 'round_over' || state.phase === 'match_over') &&
      (prevPhase === 'playing' || prevPhase === 'tribute')
    ) {
      const anchorSeat = mySeat === 0 || mySeat === 1 || mySeat === 2 || mySeat === 3 ? mySeat : 0;
      const humanWin = Boolean(
        state.lastRoundResult && state.lastRoundResult.winningTeam === getSeatTeam(anchorSeat)
      );
      if (humanWin) soundEngine.playWin();
      else soundEngine.playLose();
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
        if (!this._state) return;
        const cur = this._state;
        if (cur.phase !== 'playing' || cur.currentTurn !== mySeat) return;
        if (this._hints.length > 0) return;
        this._selected = new Set();
        this._hintActive = false;
        if (this.isGuestMode()) {
          this.refreshView();
          this.sendOnlineAction('pass', {});
          return;
        }
        if (!this._engine) return;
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
    const seatRaw = state && state.mySeat;
    const mySeat = seatRaw === 1 || seatRaw === 2 || seatRaw === 3 ? seatRaw : 0;
    const humanTeam = getSeatTeam(mySeat);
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

  /** 计算座位相对当前玩家的牌桌方位：bottom / right / top / left */
  seatSlotOf(seatIndex, state) {
    const st = state || this._state;
    const mySeat = st ? st.mySeat : 0;
    const anchor = mySeat === 0 || mySeat === 1 || mySeat === 2 || mySeat === 3 ? mySeat : 0;
    const seat = Number(seatIndex);
    if (!isFinite(seat)) return 'bottom';
    const rel = ((seat - anchor) % 4 + 4) % 4;
    if (rel === 0) return 'bottom';
    if (rel === 1) return 'right';
    if (rel === 2) return 'top';
    return 'left';
  },

  detectActionEvents(state) {
    let newestTs = this._prevActionTs;
    let newestSeat = null;
    let newestSeatIndex = -1;
    for (let i = 0; i < 4; i++) {
      const seat = state.seats[i];
      if (seat.lastAction && seat.lastAction.timestamp > newestTs) {
        newestTs = seat.lastAction.timestamp;
        newestSeat = seat;
        newestSeatIndex = i;
      }
    }
    if (!newestSeat || newestTs <= this._prevActionTs) return;
    this._prevActionTs = newestTs;
    const act = newestSeat.lastAction;
    const actionSlot = this.seatSlotOf(newestSeatIndex >= 0 ? newestSeatIndex : newestSeat.seatIndex, state);
    const actorName = String(newestSeat.name || '').replace(/\s*\(.*?\)/, '');
    const levelRank = state.currentLevelRank;

    if (act.type === 'play' && act.combo) {
      const combo = act.combo;
      if (combo.type === 'four_jokers') {
        soundEngine.playFourJokersBlast();
        soundEngine.playComboVoice(combo, levelRank);
        this.vibrate('heavy');
        this.triggerVfx({ kind: 'four_jokers', slot: actionSlot, title: '天王炸', subtitle: `${actorName} 霸气清场` }, 1350, true);
      } else if (combo.type === 'straight_flush') {
        soundEngine.playStraightFlushFanfare();
        soundEngine.playComboVoice(combo, levelRank);
        this.vibrate('heavy');
        this.triggerVfx({ kind: 'straight_flush', slot: actionSlot, title: '同花顺', subtitle: `${actorName} 绝杀同花` }, 1200, true);
      } else if (combo.type === 'bomb') {
        soundEngine.playBomb(combo.cards.length);
        soundEngine.playComboVoice(combo, levelRank);
        this.vibrate('heavy');
        this.triggerVfx({ kind: 'bomb', slot: actionSlot, title: `${combo.cards.length}炸`, subtitle: `${actorName} 炸翻全场` }, 1080, true);
      } else if (combo.type === 'straight') {
        soundEngine.playStraightSweep();
        soundEngine.playComboVoice(combo, levelRank);
        this.vibrate('medium');
        this.triggerVfx({ kind: 'straight', slot: actionSlot, title: '顺子', subtitle: `${actorName} 一顺到底` }, 900, false);
      } else if (combo.type === 'tube') {
        soundEngine.playStraightSweep();
        soundEngine.playComboVoice(combo, levelRank);
        this.vibrate('medium');
        this.triggerVfx({ kind: 'tube', slot: actionSlot, title: '三连对', subtitle: `${actorName} 连对冲锋` }, 900, false);
      } else if (combo.type === 'plate') {
        soundEngine.playStraightSweep();
        soundEngine.playComboVoice(combo, levelRank);
        this.vibrate('medium');
        this.triggerVfx({ kind: 'plate', slot: actionSlot, title: '钢板', subtitle: `${actorName} 钢板镇场` }, 900, false);
      } else if (combo.type === 'full_house') {
        soundEngine.playCardSnap(combo.cards.length);
        soundEngine.playComboVoice(combo, levelRank);
        this.vibrate('light');
        this.triggerVfx({ kind: 'full_house', slot: actionSlot, title: '三带二' }, 780, false);
      } else {
        soundEngine.playCardSnap(combo.cards.length);
        soundEngine.playComboVoice(combo, levelRank);
      }
    } else if (act.type === 'pass') {
      soundEngine.playPass();
      soundEngine.playPassVoice(false);
    }
  },

  vibrate(level) {
    try {
      if (typeof wx !== 'undefined' && typeof wx.vibrateShort === 'function') {
        wx.vibrateShort({ type: level || 'light' });
      }
    } catch (e) {}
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
        const anchor = this._state.mySeat !== null ? this._state.mySeat : 0;
        this.setData({ bubbles: view.buildBubbles(this._state.recentChats, Date.now(), anchor) });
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
    const payload = Object.assign({ slot: 'bottom' }, vfx);
    const apply = () => {
      this.setData({ vfx: Object.assign({ key: Date.now() }, payload) });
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
    this._viewingTeammate = viewingTeammate;
    this._tributeRole = tributeRole;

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

    let selectedPreview = '';
    let selectedPreviewOk = false;
    if (!viewingTeammate && this._selected.size > 0 && !isManaged) {
      if (tributeRole) {
        selectedPreview = tributeRole.mode === 'tribute' ? '已选进贡牌 · 点击确认提交' : '已选还贡牌 · 点击确认提交';
        selectedPreviewOk = this._selected.size === 1;
      } else if (isPlaying) {
        if (evalCombo && canSubmit) {
          selectedPreview = `${evalCombo.label} · ${isLeading ? '可出牌' : '可压制'}`;
          selectedPreviewOk = true;
        } else if (evalCombo && myTurn) {
          selectedPreview = `${evalCombo.label} · 管不上当前牌`;
        } else if (evalCombo) {
          selectedPreview = `已预选 · ${evalCombo.label}`;
        } else {
          selectedPreview = `已选 ${this._selected.size} 张 · 尚未成牌型`;
        }
      }
    }

    const autoMeta = view.currentAutoGroupMeta(this._autoMode);
    const sfInfo = view.buildStraightFlushInfo(state.myHand, levelRank, viewingTeammate);
    const bubbleNow = Date.now();
    const bubbles = view.buildBubbles(state.recentChats, bubbleNow, anchor);
    const topSeat = state.seats[topIdx];
    const leftSeat = state.seats[leftIdx];
    const rightSeat = state.seats[rightIdx];
    const bottomSeat = state.seats[bottomIdx];

    const showResult =
      (state.phase === 'round_over' || state.phase === 'match_over') && state.lastRoundResult;
    const online = Boolean(this.data.onlineMode);
    const humanSeats = Array.isArray(state.humanSeats) ? state.humanSeats : [];
    const readySeats = state.readySeats && typeof state.readySeats === 'object' ? state.readySeats : {};
    const mySeatNo = mySeat !== null ? mySeat : 0;
    const readyTotal = online ? humanSeats.length : 0;
    const readyCount = online ? humanSeats.filter((s) => Boolean(readySeats[s])).length : 0;
    const myReady = Boolean(online && showResult && readySeats[mySeatNo]);
    let roundResultVm = showResult ? view.buildRoundResultVM(state) : null;
    if (roundResultVm && online) {
      roundResultVm.isReady = myReady;
      roundResultVm.readyAll = readyTotal > 0 && readyCount >= readyTotal;
      if (roundResultVm.readyAll) {
        roundResultVm.btnLabel = '全员已准备 · 即将开局';
        roundResultVm.readyText = '所有人都已准备，马上进入下一局…';
      } else {
        roundResultVm.btnLabel = myReady
          ? `已准备 ${readyCount}/${readyTotal} · 等牌友`
          : state.phase === 'match_over'
            ? '准备再战'
            : '准备下一局';
        roundResultVm.readyText = myReady
          ? `已准备 ${readyCount}/${readyTotal} 人，其他人准备后自动开始下一局`
          : readyCount > 0
            ? `已有 ${readyCount}/${readyTotal} 人准备，点击「${roundResultVm.btnLabel}」准备下一局`
            : '点击准备下一局，全部牌友准备后自动开局（空位由 AI 自动补位）';
      }
    }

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
      selectedPreview,
      selectedPreviewOk,
      tributeLabel: tributeRole ? tributeRole.label : '确认进贡',
      tributeHint: tributeRole
        ? (tributeRole.mode === 'tribute'
            ? '请点选 1 张最大的牌进贡（红桃级牌除外）'
            : '请点选 1 张点数 ≤10 的牌还贡') + (this._selected.size === 1 ? ' · 已选好' : ' · 已选 ' + this._selected.size + '/1')
        : '',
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
      myReady,
      readyCount,
      readyTotal,
      roundResult: roundResultVm,
      myName: bottomSeat.name,
      myAvatar: (bottomSeat.avatar || this._localAvatar || ''),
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
      this.vibrate('light');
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
      this.vibrate('light');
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
    this.vibrate('light');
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
    this.vibrate('light');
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
    if (!this._state) return;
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
    if (this.isGuestMode()) {
      this.sendOnlineAction('play', { cardIds: ids }).then((ok) => {
        if (!ok) return;
        this._selected = new Set();
        this._lastTap = null;
        this.refreshView();
      });
      return;
    }
    if (!this._engine) return;
    const res = this._engine.playCards(ids);
    if (!res.ok) {
      this.showNotice(res.error || '出牌失败');
      return;
    }
    this._selected = new Set();
    this._lastTap = null;
  },

  onPass() {
    if (!this._state) return;
    soundEngine.unlockAudio();
    this._selected = new Set();
    this._lastTap = null;
    this._hintActive = false;
    if (this.isGuestMode()) {
      this.refreshView();
      this.sendOnlineAction('pass', {});
      return;
    }
    if (!this._engine) return;
    const res = this._engine.pass();
    if (!res.ok) this.showNotice(res.error || '过牌失败');
  },

  onTributeConfirm() {
    if (!this._state || !this._tributeRole) return;
    if (this._selected.size !== 1) {
      this.showNotice('请选择一张需要进贡/还贡的牌');
      return;
    }
    soundEngine.unlockAudio();
    let cardId = '';
    this._selected.forEach((id) => {
      cardId = id;
    });
    if (this.isGuestMode()) {
      this.sendOnlineAction('tribute', { cardId }).then((ok) => {
        if (!ok) return;
        this._selected = new Set();
        this._lastTap = null;
        this.refreshView();
      });
      return;
    }
    if (!this._engine) return;
    const res = this._engine.tributeAction(cardId);
    if (!res.ok) {
      this.showNotice(res.error || '操作失败');
      return;
    }
    this._selected = new Set();
    this._lastTap = null;
  },

  onToggleManaged() {
    if (!this._state) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const next = !this.data.isManaged;
    if (next) {
      this._selected = new Set();
      this._lastTap = null;
      this._hintActive = false;
    }
    if (this.isGuestMode()) {
      this.refreshView();
      this.sendOnlineAction('managed', { managed: next }).then((ok) => {
        if (ok) this.showNotice(next ? '已开启 AI 托管代打' : '已取消托管，恢复手动出牌');
      });
      return;
    }
    if (!this._engine) return;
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
    if (!line) return;
    soundEngine.unlockAudio();
    const mood = FUNNY_VOICE_LINES[idx] ? FUNNY_VOICE_LINES[idx].mood : 'tease';
    if (this.isGuestMode()) {
      const payload = { text: line.text, voiceKey: line.voiceKey, mood };
      this.sendOnlineAction('chat', payload).then((ok) => {
        if (ok) this.setData({ chatOpen: false });
      });
      return;
    }
    if (!this._engine) return;
    const ok = this._engine.sendQuickChat({
      text: line.text,
      voiceKey: line.voiceKey,
      mood,
    });
    if (ok) this.setData({ chatOpen: false });
    else this.showNotice('发得太快啦，稍等一秒', 1200);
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
    soundEngine.unlockAudio();
    soundEngine.playButtonTap();
    // 联机牌桌：一局结束后留在房间内，点「准备」切换准备状态，所有真人（含房主）都准备好后自动开下一局
    if (this.data.onlineMode) {
      const state = this._state;
      const phase = state && state.phase;
      if (phase !== 'round_over' && phase !== 'match_over') return;
      const readySeats = (state && state.readySeats) || {};
      const mySeatNo = this._mySeat !== undefined ? this._mySeat : state.mySeat;
      const nextReady = !readySeats[mySeatNo];
      if (this.isGuestMode()) {
        this.sendOnlineAction('ready', { ready: nextReady }).then((ok) => {
          if (!ok) return;
          // 本地先行更新准备状态，避免下一次状态轮询前连点按钮又发出相同的 ready 值
          const cur = this._state;
          if (cur && cur.readySeats && cur.readySeats[mySeatNo] !== nextReady) {
            cur.readySeats[mySeatNo] = nextReady;
            this.refreshView();
          }
          this.showNotice(nextReady ? '已准备，全员准备后自动开始下一局' : '已取消准备', 1800);
        });
        return;
      }
      if (!this._engine) return;
      const res = this._engine.setReady(nextReady, mySeatNo);
      if (!res || !res.ok) {
        this.showNotice((res && res.error) || '操作失败，请重试');
        return;
      }
      if (nextReady) {
        this.showNotice(res.allReady ? '全员已准备，即将开始下一局' : '已准备，等待其他牌友准备', 1800);
      }
      return;
    }
    if (!this._engine) return;
    this.setData({ roundResult: null });
    const res = this._engine.nextRound();
    if (!res.ok) this.showNotice(res.error || '无法开始下一局');
  },

  onRequestExit() {
    soundEngine.unlockAudio();
    const phase = this.data.phase;
    const online = Boolean(this.data.onlineMode);
    const isHost = online && this.data.onlineRole === 'host';
    if (online) {
      this.setData({
        confirmTitle: isHost ? '确认解散牌桌并退出？' : '确认离开当前联机牌桌？',
        confirmDesc: isHost
          ? `你是本桌房主，离开后牌桌将解散，其他好友会被请回大厅。`
          : `离开后你的座位将由 AI 自动托管，本局牌局继续进行；想再一起玩可在下一桌重新入座。`,
      });
    } else {
      this.setData({
        confirmTitle: '确认退出当前牌局？',
        confirmDesc: '退出后当前牌局进度将不会保留，您可以回到大厅重新开始一局。',
      });
    }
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
    this.cleanupOnlineOnExit();
    if (this._engine) {
      this._engine.destroy();
      this._engine = null;
    }
    wx.navigateBack({
      fail: () => {
        // 新的「好友同玩」流程：规则页 → 房间页 → 牌桌页均用 redirectTo，返回时直接回规则页
        wx.reLaunch({ url: '/pages/rule/rule' });
      },
    });
  },

  goRules() {
    soundEngine.unlockAudio();
    this.setData({ chatOpen: false, showCounter: false });
    wx.navigateTo({ url: '/pages/rules/rules' });
  },
});
