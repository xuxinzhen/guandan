/**
 * 掼蛋对局引擎：支持单机（1 真人 + 3 AI）与联机房主模式（多真人 + 空位 AI 补位）。
 * 规则遵循经典淮安掼蛋：
 * 发牌、出牌/过牌、接风、进贡/还贡/抗贡、升级、过 A 结算、托管代打、机器人出牌节奏。
 * 联机模式下引擎跑在房主端，通过 buildStateForSeat 给每个真人座位输出脱敏状态。
 */
const core = require('./core.js');
const {
  BOT_DIFFICULTY_LABELS,
  FUNNY_VOICE_LINES,
  SEAT_COMPASS,
  canBeat,
  createGuandanDeck,
  decideBotPlay,
  decideBotReturnCard,
  decideBotTributeCard,
  evaluateCombo,
  formatRankLabel,
  getCardPower,
  getEligibleReturnCardIds,
  getEligibleTributeCardIds,
  getSeatTeam,
  getTeammateSeat,
  shuffleCards,
  sortHand,
} = core;

const HUMAN_SEAT = 0;

function normalizeHumanSeat(value) {
  const n = Number(value);
  return n === 0 || n === 1 || n === 2 || n === 3 ? n : HUMAN_SEAT;
}

const BOT_NAMES = {
  easy: ['新手小陈', '练习阿明', '休闲小林', '萌新小赵'],
  medium: ['茶社老周', '熟手阿强', '牌友老吴', '雀坛小郑'],
  hard: ['金陵大师', '淮安棋圣', '宗师老沈', '冠军阿哲'],
};

function cloneSeat(seat) {
  return Object.assign({}, seat);
}

function normalizeSeatAvatar(value) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s || s.length > 90000) return '';
  return s;
}

function createSeat(seatIndex, difficulty, spec) {
  const cfg = spec || {};
  const isHumanSeat = Boolean(cfg.isHuman);
  const botName = `${BOT_NAMES[difficulty][seatIndex % BOT_NAMES[difficulty].length]} (${
    BOT_DIFFICULTY_LABELS[difficulty].short
  }AI)`;
  const humanName = String(cfg.name || '').trim().slice(0, 12) || `牌友${seatIndex + 1}`;
  return {
    seatIndex,
    team: getSeatTeam(seatIndex),
    compassLabel: SEAT_COMPASS[seatIndex],
    occupiedBy: isHumanSeat ? 'human' : 'bot',
    playerId: isHumanSeat ? `player_${seatIndex}` : `bot_${seatIndex}`,
    name: isHumanSeat ? humanName : botName,
    avatar: isHumanSeat ? normalizeSeatAvatar(cfg.avatar) : '',
    connected: true,
    isHost: Boolean(cfg.isHost),
    botDifficulty: difficulty,
    isManaged: false,
    cardCount: 0,
    finishedOrder: null,
    lastAction: null,
  };
}

/** 解析传入的座位配置（支持单机 humanSeat 与联机 seats/humanSeats 两种写法） */
function resolveSeatSpecs(opts) {
  const explicit = Array.isArray(opts.seats) ? opts.seats : null;
  const fallbackName = String(opts.playerName || '牌友').trim().slice(0, 12) || '牌友';
  if (explicit) {
    const specs = [0, 1, 2, 3].map((i) => {
      const src = explicit[i] && typeof explicit[i] === 'object' ? explicit[i] : {};
      const isHuman =
        src.isHuman !== undefined
          ? Boolean(src.isHuman)
          : src.occupiedBy === 'human' || src.type === 'human' || src.type === 'player';
      return {
        isHuman,
        name: isHuman ? String(src.name || '').trim().slice(0, 12) || fallbackName : '',
        avatar: isHuman ? normalizeSeatAvatar(src.avatar) : '',
        isHost: Boolean(src.isHost),
      };
    });
    if (!specs.some((s) => s.isHuman)) {
      const seat = normalizeHumanSeat(opts.mySeat !== undefined ? opts.mySeat : opts.humanSeat);
      specs[seat].isHuman = true;
      specs[seat].name = fallbackName;
    }
    return specs;
  }
  let humanSeats = [];
  if (Array.isArray(opts.humanSeats)) {
    humanSeats = opts.humanSeats
      .map((n) => Number(n))
      .filter((n, idx, arr) => n >= 0 && n <= 3 && arr.indexOf(n) === idx);
  }
  if (humanSeats.length === 0) {
    humanSeats = [normalizeHumanSeat(opts.humanSeat)];
  }
  if (opts.mySeat !== undefined) {
    const mine = Number(opts.mySeat);
    if (mine >= 0 && mine <= 3 && humanSeats.indexOf(mine) === -1) humanSeats = [mine].concat(humanSeats);
  }
  const names = Array.isArray(opts.seatNames) ? opts.seatNames : [];
  return [0, 1, 2, 3].map((i) => {
    const isHuman = humanSeats.indexOf(i) !== -1;
    const rawName = names[i] !== undefined && names[i] !== null ? names[i] : fallbackName;
    return {
      isHuman,
      name: isHuman ? String(rawName || '').trim().slice(0, 12) || fallbackName : '',
      avatar: isHuman ? normalizeSeatAvatar(opts.avatar) : '',
      isHost: i === humanSeats[0],
    };
  });
}

class GameEngine {
  constructor(options, onState) {
    const opts = options || {};
    this.onState = typeof onState === 'function' ? onState : function () {};
    this.speed = typeof opts.speed === 'number' && opts.speed > 0 ? opts.speed : 1;
    this.destroyed = false;
    this.extraTimers = new Set();
    this.chatCooldownBySeat = {};
    this.botChatCooldownUntil = 0;

    const difficulty = opts.difficulty === 'easy' || opts.difficulty === 'hard' ? opts.difficulty : 'medium';
    const startingLevel = Math.min(14, Math.max(2, Number(opts.startingLevel) || 2));
    // 规则页设置：过几（整场通关目标级牌）、双下升级级数、过A翻山（3 把不过回 2）
    const winRule = ['pass6', 'pass10', 'passA', 'passA2'].indexOf(opts.winRule) !== -1 ? opts.winRule : 'passA';
    const winLevel = winRule === 'pass6' ? 6 : winRule === 'pass10' ? 10 : 14;
    const doubleDownDelta = Number(opts.doubleDownDelta) === 4 ? 4 : 3;
    const bounceBackAtA = winRule === 'passA2';
    const turnRaw = Number(opts.turnSeconds);
    const turnSeconds = turnRaw === 0 || turnRaw === 15 || turnRaw === 30 ? turnRaw : 30;
    const seatSpecs = resolveSeatSpecs(opts);
    const humanSeats = [];
    for (let i = 0; i < 4; i++) {
      if (seatSpecs[i].isHuman) humanSeats.push(i);
    }
    const wantedSeat = Number(opts.mySeat !== undefined ? opts.mySeat : opts.humanSeat);
    const humanSeat = humanSeats.indexOf(wantedSeat) !== -1 ? wantedSeat : humanSeats[0];
    this.humanSeats = humanSeats;
    this.humanSeat = humanSeat;
    this.botSeatList = [0, 1, 2, 3].filter((idx) => !seatSpecs[idx].isHuman);
    this.network = Boolean(opts.network) || humanSeats.length > 1;
    this.onViews = typeof opts.onViews === 'function' ? opts.onViews : null;

    this.room = {
      roomId: 'LOCAL',
      roomName: opts.playerName ? `${opts.playerName}的牌桌` : '牌桌',
      phase: 'playing',
      roundNumber: 0,
      settings: {
        defaultBotDifficulty: difficulty,
        enableTribute: opts.enableTribute !== false,
        startingLevel,
        winRule,
        winLevel,
        doubleDownDelta,
        bounceBackAtA,
        turnSeconds,
      },
      readySeats: {},
      aFailByTeam: { red: 0, blue: 0 },
      seats: [
        createSeat(0, difficulty, seatSpecs[0]),
        createSeat(1, difficulty, seatSpecs[1]),
        createSeat(2, difficulty, seatSpecs[2]),
        createSeat(3, difficulty, seatSpecs[3]),
      ],
      hands: { 0: [], 1: [], 2: [], 3: [] },
      teamLevels: { red: startingLevel, blue: startingLevel },
      bankerTeam: 'red',
      currentLevelRank: startingLevel,
      currentTurn: null,
      trickLeader: null,
      lastCombo: null,
      lastComboSeat: null,
      passCountSinceLastPlay: 0,
      finishOrder: [],
      lastRoundFinishOrder: [],
      jiefengNotice: null,
      tribute: null,
      lastRoundResult: null,
      playedCards: [],
      trickHistory: [],
      recentChats: [],
      botTimer: null,
      lastActivityAt: Date.now(),
    };

    this.startNewRound();
  }

  // ==================== 定时器管理 ====================

  later(fn, ms) {
    if (this.destroyed) return null;
    const realMs = Math.max(0, Math.round(ms * this.speed));
    const timer = setTimeout(() => {
      this.extraTimers.delete(timer);
      if (!this.destroyed) fn();
    }, realMs);
    this.extraTimers.add(timer);
    return timer;
  }

  clearBotTimer() {
    const room = this.room;
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  destroy() {
    this.destroyed = true;
    this.clearBotTimer();
    this.extraTimers.forEach((t) => clearTimeout(t));
    this.extraTimers.clear();
  }

  // ==================== 对外操作接口 ====================

  getState() {
    return this.buildState();
  }

  /** 把可选座位参数解析为合法座位号；未传时默认当前视角座位 */
  resolveSeat(seatIndex) {
    if (seatIndex === undefined || seatIndex === null) return this.humanSeat;
    const n = Number(seatIndex);
    if (n === 0 || n === 1 || n === 2 || n === 3) return n;
    return this.humanSeat;
  }

  isHumanSeatIndex(seatIndex) {
    return this.humanSeats.indexOf(seatIndex) !== -1;
  }

  /**
   * 联机中途加入（房主端）：把原本由 AI 代打的座位切换为真人座位，并广播新状态。
   * 用于好友在牌局进行中重新入座 / 迟到加入空位。
   */
  addHumanSeat(seatIndex, spec) {
    const room = this.room;
    const idx = Number(seatIndex);
    if (idx !== 0 && idx !== 1 && idx !== 2 && idx !== 3) return { ok: false, error: '座位无效' };
    if (this.isHumanSeatIndex(idx)) return { ok: false, error: '该座位已是真人玩家' };
    const seat = room.seats[idx];
    if (!seat) return { ok: false, error: '座位不存在' };
    const info = spec && typeof spec === 'object' ? spec : {};
    const name = String(info.name || '').trim().slice(0, 12) || `牌友${idx + 1}`;
    const wasBot = seat.occupiedBy !== 'human';
    seat.occupiedBy = 'human';
    seat.playerId = `player_${idx}`;
    seat.name = name;
    seat.avatar = normalizeSeatAvatar(info.avatar);
    seat.isHost = Boolean(info.isHost);
    seat.isManaged = false;
    seat.connected = true;
    this.humanSeats = this.humanSeats.concat([idx]).sort((a, b) => a - b);
    this.botSeatList = [0, 1, 2, 3].filter((i) => this.humanSeats.indexOf(i) === -1);
    // 若当前正轮到该座位且已经排了 AI 出牌定时器，取消它，由真人自己出牌
    if (wasBot && room.currentTurn === idx) this.clearBotTimer();
    this.broadcast();
    return { ok: true, seat: idx };
  }

  playCards(cardIds, seatIndex) {
    const room = this.room;
    const seatIdx = this.resolveSeat(seatIndex);
    if (!this.isHumanSeatIndex(seatIdx)) return { ok: false, error: '该座位不是真人玩家' };
    if (room.phase !== 'playing') return { ok: false, error: '当前不在出牌阶段' };
    const seat = room.seats[seatIdx];
    if (room.currentTurn !== seatIdx) return { ok: false, error: '还没轮到您出牌' };

    const ids = Array.isArray(cardIds) ? cardIds : [];
    if (ids.length === 0) return { ok: false, error: '请选择要出的牌' };

    const hand = room.hands[seatIdx];
    const cardMap = new Map(hand.map((c) => [c.id, c]));
    const selectedCards = [];
    const uniqueIds = new Set(ids);
    if (uniqueIds.size !== ids.length) return { ok: false, error: '重复的卡牌选择' };
    for (let i = 0; i < ids.length; i++) {
      const c = cardMap.get(ids[i]);
      if (!c) return { ok: false, error: '手牌中不存在所选牌' };
      selectedCards.push(c);
    }

    const combo = evaluateCombo(selectedCards, room.currentLevelRank);
    if (!combo) return { ok: false, error: '所选牌型不合法，请重新选牌' };

    const isLeading = room.lastCombo === null || room.lastComboSeat === seatIdx;
    if (!isLeading && !canBeat(combo, room.lastCombo)) {
      return { ok: false, error: '所选牌型管不上当前桌面上的牌' };
    }

    if (seat.isManaged) seat.isManaged = false;
    this.executePlay(seatIdx, combo);
    return { ok: true };
  }

  pass(seatIndex) {
    const room = this.room;
    const seatIdx = this.resolveSeat(seatIndex);
    if (!this.isHumanSeatIndex(seatIdx)) return { ok: false, error: '该座位不是真人玩家' };
    if (room.phase !== 'playing') return { ok: false, error: '当前不在出牌阶段' };
    if (room.currentTurn !== seatIdx) return { ok: false, error: '还没轮到您出牌' };
    const isLeading = room.lastCombo === null || room.lastComboSeat === seatIdx;
    if (isLeading) return { ok: false, error: '您当前拥有出牌权，必须出牌' };

    const seat = room.seats[seatIdx];
    if (seat.isManaged) seat.isManaged = false;
    this.executePass(seatIdx);
    return { ok: true };
  }

  setManaged(managed, seatIndex) {
    const room = this.room;
    const seatIdx = this.resolveSeat(seatIndex);
    if (!this.isHumanSeatIndex(seatIdx)) return { ok: false, error: '该座位不是真人玩家' };
    if (room.phase !== 'playing' && room.phase !== 'tribute') {
      return { ok: false, error: '当前阶段无需托管' };
    }
    const seat = room.seats[seatIdx];
    seat.isManaged = Boolean(managed);
    room.lastActivityAt = Date.now();
    this.broadcast();
    this.scheduleBotIfNeeded();
    return { ok: true, managed: seat.isManaged };
  }

  /**
   * 一局结束后准备下一局：记录真人座位的准备状态，全部真人（含房主）都准备好后自动开下一局。
   * 仅 round_over / match_over 阶段可用；AI 座位视为自动准备，无需等待。
   */
  setReady(ready, seatIndex) {
    const room = this.room;
    const seatIdx = this.resolveSeat(seatIndex);
    if (!this.isHumanSeatIndex(seatIdx)) return { ok: false, error: '该座位不是真人玩家' };
    if (room.phase !== 'round_over' && room.phase !== 'match_over') {
      return { ok: false, error: '当前不在结算阶段，无需准备' };
    }
    if (!room.readySeats || typeof room.readySeats !== 'object') room.readySeats = {};
    const flag = Boolean(ready);
    room.readySeats[seatIdx] = flag;
    const allReady = this.humanSeats.every((s) => Boolean(room.readySeats[s]));
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
    if (allReady) {
      this.readyTimer = this.later(() => {
        this.readyTimer = null;
        if (this.destroyed) return;
        const cur = this.room;
        if (cur.phase === 'round_over' || cur.phase === 'match_over') this.nextRound();
      }, 900);
    }
    this.broadcast();
    return { ok: true, ready: flag, allReady };
  }

  tributeAction(cardId, seatIndex) {
    const room = this.room;
    const seatIdx = this.resolveSeat(seatIndex);
    if (!this.isHumanSeatIndex(seatIdx)) return { ok: false, error: '该座位不是真人玩家' };
    if (room.phase !== 'tribute' || !room.tribute) {
      return { ok: false, error: '当前不在进贡/还贡阶段' };
    }
    const seat = room.seats[seatIdx];
    if (seat.isManaged) seat.isManaged = false;
    return this.handleTributeCard(seatIdx, cardId);
  }

  sendQuickChat(payload, seatIndex) {
    const room = this.room;
    const seatIdx = this.resolveSeat(seatIndex);
    if (!this.isHumanSeatIndex(seatIdx)) return false;
    const text = String((payload && payload.text) || '').trim().slice(0, 40);
    if (!text) return false;
    const now = Date.now();
    const until = Number(this.chatCooldownBySeat[seatIdx]) || 0;
    if (now < until) return false;
    this.chatCooldownBySeat[seatIdx] = now + 1100;

    const rawKey = typeof (payload && payload.voiceKey) === 'string' ? payload.voiceKey.trim() : '';
    const voiceKey = /^chat_[a-z_]{2,24}$/.test(rawKey) ? rawKey : undefined;
    const validMoods = ['tease', 'hype', 'cry', 'coop'];
    const mood = payload && validMoods.indexOf(payload.mood) !== -1 ? payload.mood : undefined;

    const seat = room.seats[seatIdx];
    const bubble = {
      id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
      seatIndex: seatIdx,
      senderName: seat.name,
      text,
      voiceKey,
      mood,
      timestamp: now,
    };
    room.recentChats = room.recentChats.slice(-11).concat([bubble]);
    this.broadcast();

    // 机器人有一定概率接话，增加牌桌气氛（没有 AI 座位时不触发）
    if (this.botSeatList.length > 0 && Math.random() < 0.62) {
      const delay = 1200 + Math.random() * 1400;
      this.later(() => this.botReplyChat(voiceKey), delay);
    }
    return true;
  }

  /**
   * 联机房主处理一条来自好友座位的动作（已通过云数据库按成员身份校验）。
   * action: { seatIndex, kind, payload }
   */
  applyRemoteAction(action) {
    if (!action || typeof action !== 'object') return { ok: false, error: '空动作' };
    const room = this.room;
    const seat = Number(action.seatIndex);
    if ((seat !== 0 && seat !== 1 && seat !== 2 && seat !== 3) || !this.isHumanSeatIndex(seat)) {
      return { ok: false, error: '座位无效' };
    }
    const kind = String(action.kind || '');
    const payload = action.payload && typeof action.payload === 'object' ? action.payload : {};
    if (kind === 'play') {
      if (room.currentTurn !== seat) return { ok: false, error: '还没轮到该玩家出牌' };
      return this.playCards(Array.isArray(payload.cardIds) ? payload.cardIds : [], seat);
    }
    if (kind === 'pass') {
      if (room.currentTurn !== seat) return { ok: false, error: '还没轮到该玩家出牌' };
      return this.pass(seat);
    }
    if (kind === 'tribute') {
      if (room.phase !== 'tribute') return { ok: false, error: '当前不在进贡阶段' };
      return this.tributeAction(String(payload.cardId || ''), seat);
    }
    if (kind === 'managed') return this.setManaged(Boolean(payload.managed), seat);
    if (kind === 'ready') return this.setReady(Boolean(payload.ready), seat);
    if (kind === 'chat') return { ok: this.sendQuickChat(payload, seat) };
    if (kind === 'next') return this.nextRound();
    return { ok: false, error: '未知动作' };
  }

  botReplyChat(excludeVoiceKey) {
    if (this.destroyed) return;
    const room = this.room;
    if (room.phase !== 'playing' && room.phase !== 'tribute') return;
    const candidates = FUNNY_VOICE_LINES.filter((l) => l.voiceKey !== excludeVoiceKey);
    if (candidates.length === 0) return;
    const line = candidates[Math.floor(Math.random() * candidates.length)];
    const botSeats = this.botSeatList;
    if (botSeats.length === 0) return;
    const seatIdx = botSeats[Math.floor(Math.random() * botSeats.length)];
    const now = Date.now();
    const bubble = {
      id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
      seatIndex: seatIdx,
      senderName: room.seats[seatIdx].name,
      text: line.text,
      voiceKey: line.voiceKey,
      mood: line.mood,
      timestamp: now,
    };
    room.recentChats = room.recentChats.slice(-11).concat([bubble]);
    this.broadcast();
  }

  maybeBotChat(trigger) {
    if (this.destroyed) return;
    const now = Date.now();
    if (now < this.botChatCooldownUntil) return;
    if (Math.random() > (trigger === 'bomb' ? 0.4 : 0.16)) return;
    this.botChatCooldownUntil = now + 14000;
    const pool =
      trigger === 'bomb'
        ? FUNNY_VOICE_LINES.filter((l) => l.voiceKey === 'chat_bomb_warn' || l.voiceKey === 'chat_cry' || l.voiceKey === 'chat_boss')
        : FUNNY_VOICE_LINES;
    if (pool.length === 0) return;
    const line = pool[Math.floor(Math.random() * pool.length)];
    const botSeats = this.botSeatList;
    if (botSeats.length === 0) return;
    const seatIdx = botSeats[Math.floor(Math.random() * botSeats.length)];
    this.later(() => {
      if (this.destroyed) return;
      const room = this.room;
      if (room.phase !== 'playing') return;
      const ts = Date.now();
      room.recentChats = room.recentChats
        .slice(-11)
        .concat([
          {
            id: `${ts}_${Math.random().toString(36).slice(2, 6)}`,
            seatIndex: seatIdx,
            senderName: room.seats[seatIdx].name,
            text: line.text,
            voiceKey: line.voiceKey,
            mood: line.mood,
            timestamp: ts,
          },
        ]);
      this.broadcast();
    }, 1200 + Math.random() * 900);
  }

  nextRound() {
    const room = this.room;
    if (room.phase !== 'round_over' && room.phase !== 'match_over') {
      return { ok: false, error: '当前不能开始下一局' };
    }
    if (room.phase === 'match_over') {
      room.teamLevels = {
        red: room.settings.startingLevel,
        blue: room.settings.startingLevel,
      };
      room.bankerTeam = 'red';
      room.currentLevelRank = room.settings.startingLevel;
      room.roundNumber = 0;
      room.lastRoundFinishOrder = [];
      room.aFailByTeam = { red: 0, blue: 0 };
    }
    this.startNewRound();
    return { ok: true };
  }

  // ==================== 回合流程 ====================

  startNewRound() {
    const room = this.room;
    this.clearBotTimer();
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
    room.readySeats = {};
    if (!room.aFailByTeam || typeof room.aFailByTeam !== 'object') room.aFailByTeam = { red: 0, blue: 0 };
    room.roundNumber += 1;
    room.currentLevelRank = room.teamLevels[room.bankerTeam];
    room.lastCombo = null;
    room.lastComboSeat = null;
    room.passCountSinceLastPlay = 0;
    room.finishOrder = [];
    room.jiefengNotice = null;
    room.tribute = null;
    room.lastRoundResult = null;
    room.playedCards = [];
    room.trickHistory = [];
    room.lastActivityAt = Date.now();

    const deck = shuffleCards(createGuandanDeck());
    for (let i = 0; i < 4; i++) {
      const dealt = sortHand(deck.slice(i * 27, (i + 1) * 27), room.currentLevelRank, 'rank');
      room.hands[i] = dealt;
      room.seats[i].cardCount = dealt.length;
      room.seats[i].finishedOrder = null;
      room.seats[i].lastAction = null;
    }

    if (room.settings.enableTribute && room.roundNumber > 1 && room.lastRoundFinishOrder.length === 4) {
      const tributeSetup = this.setupTributePhase();
      if (tributeSetup) {
        room.phase = 'tribute';
        room.tribute = tributeSetup;
        this.broadcast();
        this.scheduleBotIfNeeded();
        return;
      }
    }

    const starter =
      room.lastRoundFinishOrder.length === 4
        ? room.lastRoundFinishOrder[0]
        : Math.floor(Math.random() * 4);
    room.phase = 'playing';
    room.currentTurn = starter;
    room.trickLeader = starter;
    this.broadcast();
    this.scheduleBotIfNeeded();
  }

  setupTributePhase() {
    const room = this.room;
    const order = room.lastRoundFinishOrder;
    const first = order[0];
    const second = order[1];
    const third = order[2];
    const fourth = order[3];
    const isDoubleDown = getSeatTeam(first) === getSeatTeam(second);

    const countBigJokers = (seat) =>
      room.hands[seat].filter((c) => c.suit === 'joker' && c.rank === 16).length;

    const beginAfterResist = () => {
      room.botTimer = setTimeout(() => {
        room.botTimer = null;
        if (this.destroyed) return;
        room.tribute = null;
        room.phase = 'playing';
        room.currentTurn = first;
        room.trickLeader = first;
        for (let i = 0; i < 4; i++) room.seats[i].lastAction = null;
        this.broadcast();
        this.scheduleBotIfNeeded();
      }, Math.max(0, Math.round(2200 * this.speed)));
    };

    if (isDoubleDown) {
      const losingBigJokers = countBigJokers(third) + countBigJokers(fourth);
      if (losingBigJokers >= 2) {
        const losingTeam = getSeatTeam(fourth);
        room.seats[third].lastAction = { type: 'resist_tribute', text: '抗贡成功！', timestamp: Date.now() };
        room.seats[fourth].lastAction = { type: 'resist_tribute', text: '抗贡成功！', timestamp: Date.now() };
        room.tribute = {
          resisted: true,
          resistedByTeam: losingTeam,
          requirements: [],
          message: `${losingTeam === 'red' ? '红队' : '蓝队'}手握双大王，抗贡成功！由头游先出牌。`,
        };
        beginAfterResist();
        return room.tribute;
      }
      return {
        resisted: false,
        requirements: [
          { fromSeat: fourth, toSeat: first, status: 'waiting_tribute' },
          { fromSeat: third, toSeat: second, status: 'waiting_tribute' },
        ],
        message: '上局双下！末游与三游请向头游与二游进贡最大非逢人配牌。',
      };
    }

    if (countBigJokers(fourth) >= 2) {
      const losingTeam = getSeatTeam(fourth);
      room.seats[fourth].lastAction = { type: 'resist_tribute', text: '抗贡成功！', timestamp: Date.now() };
      room.tribute = {
        resisted: true,
        resistedByTeam: losingTeam,
        requirements: [],
        message: `${room.seats[fourth].name}手握双大王，抗贡成功！由头游先出牌。`,
      };
      beginAfterResist();
      return room.tribute;
    }

    return {
      resisted: false,
      requirements: [{ fromSeat: fourth, toSeat: first, status: 'waiting_tribute' }],
      message: `请末游 ${room.seats[fourth].name} 向头游 ${room.seats[first].name} 进贡一张最大非逢人配牌。`,
    };
  }

  handleTributeCard(seatIndex, cardId) {
    const room = this.room;
    const tribute = room.tribute;
    if (!tribute || tribute.resisted) return { ok: false, error: '当前无需进贡' };

    const tributeReq = tribute.requirements.find(
      (r) => r.fromSeat === seatIndex && r.status === 'waiting_tribute'
    );
    if (tributeReq) {
      const hand = room.hands[seatIndex];
      const eligible = getEligibleTributeCardIds(hand, room.currentLevelRank);
      if (eligible.indexOf(cardId) === -1) {
        return { ok: false, error: '进贡必须选择手中最大的非逢人配牌' };
      }
      const card = hand.find((c) => c.id === cardId);
      room.hands[seatIndex] = hand.filter((c) => c.id !== cardId);
      tributeReq.tributeCard = card;
      tributeReq.status = 'waiting_return';
      room.seats[seatIndex].cardCount = room.hands[seatIndex].length;
      room.seats[seatIndex].lastAction = {
        type: 'tribute',
        text: `进贡 ${formatRankLabel(card.rank)}`,
        timestamp: Date.now(),
      };

      const allTributed = tribute.requirements.every((r) => r.tributeCard !== undefined);
      if (allTributed) {
        if (tribute.requirements.length === 2) {
          const r0 = tribute.requirements[0];
          const r1 = tribute.requirements[1];
          const p0 = getCardPower(r0.tributeCard, room.currentLevelRank);
          const p1 = getCardPower(r1.tributeCard, room.currentLevelRank);
          if (p1 > p0) {
            const tmpTo = r0.toSeat;
            r0.toSeat = r1.toSeat;
            r1.toSeat = tmpTo;
          }
        }
        tribute.requirements.forEach((r) => {
          if (r.tributeCard) {
            room.hands[r.toSeat] = sortHand(
              room.hands[r.toSeat].concat([r.tributeCard]),
              room.currentLevelRank,
              'rank'
            );
            room.seats[r.toSeat].cardCount = room.hands[r.toSeat].length;
          }
        });
        tribute.message = '进贡完成！请收贡方各还贡一张点数 ≤ 10 的牌。';
      }

      this.broadcast();
      this.scheduleBotIfNeeded();
      return { ok: true };
    }

    const allTributed = tribute.requirements.every((r) => r.tributeCard !== undefined);
    if (!allTributed) return { ok: false, error: '请等待所有进贡牌提交后再还贡' };

    const returnReq = tribute.requirements.find(
      (r) => r.toSeat === seatIndex && r.status === 'waiting_return'
    );
    if (returnReq) {
      const hand = room.hands[seatIndex];
      const eligible = getEligibleReturnCardIds(hand, room.currentLevelRank);
      if (eligible.indexOf(cardId) === -1) {
        return { ok: false, error: '还贡请选择一张 10 及以下的非逢人配牌' };
      }
      const card = hand.find((c) => c.id === cardId);
      room.hands[seatIndex] = hand.filter((c) => c.id !== cardId);
      room.hands[returnReq.fromSeat] = sortHand(
        room.hands[returnReq.fromSeat].concat([card]),
        room.currentLevelRank,
        'rank'
      );
      room.seats[seatIndex].cardCount = room.hands[seatIndex].length;
      room.seats[returnReq.fromSeat].cardCount = room.hands[returnReq.fromSeat].length;
      returnReq.returnCard = card;
      returnReq.status = 'done';
      room.seats[seatIndex].lastAction = {
        type: 'return_tribute',
        text: `还贡 ${formatRankLabel(card.rank)}`,
        timestamp: Date.now(),
      };

      const allDone = tribute.requirements.every((r) => r.status === 'done');
      if (allDone) {
        let starter = tribute.requirements[0].fromSeat;
        let maxP = -1;
        tribute.requirements.forEach((r) => {
          const p = getCardPower(r.tributeCard, room.currentLevelRank);
          if (p > maxP) {
            maxP = p;
            starter = r.fromSeat;
          }
        });
        tribute.message = `还贡完成！由进贡大牌方 ${room.seats[starter].name} 率先出牌。`;
        this.broadcast();

        this.clearBotTimer();
        room.botTimer = setTimeout(() => {
          room.botTimer = null;
          if (this.destroyed) return;
          room.tribute = null;
          room.phase = 'playing';
          room.currentTurn = starter;
          room.trickLeader = starter;
          for (let i = 0; i < 4; i++) room.seats[i].lastAction = null;
          this.broadcast();
          this.scheduleBotIfNeeded();
        }, Math.max(0, Math.round(1200 * this.speed)));
        return { ok: true };
      }

      this.broadcast();
      this.scheduleBotIfNeeded();
      return { ok: true };
    }

    return { ok: false, error: '当前无需您进行进贡或还贡操作' };
  }

  executePlay(seatIndex, combo) {
    const room = this.room;
    this.clearBotTimer();
    room.lastActivityAt = Date.now();
    room.jiefengNotice = null;

    const isFreshTrick = room.lastCombo === null || room.lastComboSeat === seatIndex;
    if (isFreshTrick) {
      for (let i = 0; i < 4; i++) room.seats[i].lastAction = null;
    }

    const playedIds = new Set(combo.cards.map((c) => c.id));
    room.hands[seatIndex] = room.hands[seatIndex].filter((c) => !playedIds.has(c.id));
    combo.cards.forEach((c) => room.playedCards.push(c));
    room.trickHistory.push({
      seat: seatIndex,
      type: 'play',
      comboType: combo.type,
      primaryRank: combo.primaryRank,
      bombTier: combo.bombTier,
      cardCount: combo.cards.length,
    });
    if (room.trickHistory.length > 48) room.trickHistory.shift();

    const seat = room.seats[seatIndex];
    seat.cardCount = room.hands[seatIndex].length;
    seat.lastAction = { type: 'play', combo, timestamp: Date.now() };

    room.lastCombo = combo;
    room.lastComboSeat = seatIndex;
    room.trickLeader = seatIndex;
    room.passCountSinceLastPlay = 0;

    if (seat.cardCount === 0 && seat.finishedOrder === null) {
      room.finishOrder.push(seatIndex);
      seat.finishedOrder = room.finishOrder.length;
    }

    if (this.checkAndFinalizeRound()) return;

    room.currentTurn = this.findNextActiveSeat(seatIndex);
    this.broadcast();
    this.scheduleBotIfNeeded();
    if (combo.bombTier > 0) this.maybeBotChat('bomb');
  }

  executePass(seatIndex) {
    const room = this.room;
    this.clearBotTimer();
    room.lastActivityAt = Date.now();
    room.jiefengNotice = null;

    room.seats[seatIndex].lastAction = { type: 'pass', text: '不出', timestamp: Date.now() };
    room.passCountSinceLastPlay += 1;
    room.trickHistory.push({ seat: seatIndex, type: 'pass' });
    if (room.trickHistory.length > 48) room.trickHistory.shift();

    const activeSeats = [0, 1, 2, 3].filter((idx) => room.seats[idx].finishedOrder === null);
    const leaderFinished =
      room.lastComboSeat !== null && room.seats[room.lastComboSeat].finishedOrder !== null;
    const requiredPasses = leaderFinished ? activeSeats.length : activeSeats.length - 1;

    if (room.passCountSinceLastPlay >= requiredPasses) {
      if (leaderFinished && room.lastComboSeat !== null) {
        const teammate = getTeammateSeat(room.lastComboSeat);
        const nextLeader =
          room.seats[teammate].finishedOrder === null
            ? teammate
            : this.findNextActiveSeat(room.lastComboSeat);
        room.jiefengNotice = `${room.seats[nextLeader].name} 接风出牌！`;
        room.lastCombo = null;
        room.lastComboSeat = null;
        room.passCountSinceLastPlay = 0;
        room.trickLeader = nextLeader;
        room.currentTurn = nextLeader;
      } else {
        const nextLeader = room.lastComboSeat;
        room.lastCombo = null;
        room.lastComboSeat = null;
        room.passCountSinceLastPlay = 0;
        room.trickLeader = nextLeader;
        room.currentTurn = nextLeader;
      }
    } else {
      room.currentTurn = this.findNextActiveSeat(seatIndex);
    }

    this.broadcast();
    this.scheduleBotIfNeeded();
  }

  findNextActiveSeat(fromSeat) {
    const room = this.room;
    for (let step = 1; step <= 4; step++) {
      const candidate = (fromSeat + step) % 4;
      if (room.seats[candidate].finishedOrder === null) return candidate;
    }
    return fromSeat;
  }

  checkAndFinalizeRound() {
    const room = this.room;
    const redFinished = room.finishOrder.filter((s) => getSeatTeam(s) === 'red').length;
    const blueFinished = room.finishOrder.filter((s) => getSeatTeam(s) === 'blue').length;
    const isDone = redFinished === 2 || blueFinished === 2 || room.finishOrder.length >= 3;
    if (!isDone) return false;

    const remaining = [0, 1, 2, 3]
      .filter((idx) => room.finishOrder.indexOf(idx) === -1)
      .sort((a, b) => room.seats[a].cardCount - room.seats[b].cardCount);
    remaining.forEach((r) => {
      room.finishOrder.push(r);
      room.seats[r].finishedOrder = room.finishOrder.length;
    });

    const first = room.finishOrder[0];
    const winningTeam = getSeatTeam(first);
    const teammate = getTeammateSeat(first);
    const teammatePos = room.finishOrder.indexOf(teammate) + 1;

    const targetLevel = Math.min(14, Number(room.settings.winLevel) || 14);
    const doubleDelta = room.settings.doubleDownDelta === 4 ? 4 : 3;
    let levelDelta = 1;
    let resultLabel = '保级 (+1级)';
    if (teammatePos === 2) {
      levelDelta = doubleDelta;
      resultLabel = `双下 (+${doubleDelta}级)`;
    } else if (teammatePos === 3) {
      levelDelta = 2;
      resultLabel = '单下 (+2级)';
    }

    const prevLevel = room.teamLevels[winningTeam];
    const bankerBefore = room.bankerTeam;
    let matchWinner = null;
    if (prevLevel >= targetLevel && teammatePos <= 3) {
      matchWinner = winningTeam;
    } else {
      const cap = Math.max(prevLevel, targetLevel);
      room.teamLevels[winningTeam] = Math.min(cap, prevLevel + levelDelta);
      // 过A翻山（3 把不过回 2）：打 A 的一方本局没能过 A 记一次，累计 3 次退回起始级牌
      if (room.settings.bounceBackAtA) {
        if (!room.aFailByTeam || typeof room.aFailByTeam !== 'object') {
          room.aFailByTeam = { red: 0, blue: 0 };
        }
        const aTeam = room.teamLevels[bankerBefore] >= 14 ? bankerBefore : '';
        if (aTeam) {
          const fails = (Number(room.aFailByTeam[aTeam]) || 0) + 1;
          if (fails >= 3) {
            room.teamLevels[aTeam] = room.settings.startingLevel;
            room.aFailByTeam[aTeam] = 0;
          } else {
            room.aFailByTeam[aTeam] = fails;
          }
        }
      }
    }

    room.bankerTeam = winningTeam;
    room.lastRoundFinishOrder = room.finishOrder.slice();
    room.currentTurn = null;
    room.phase = matchWinner ? 'match_over' : 'round_over';

    room.lastRoundResult = {
      roundNumber: room.roundNumber,
      finishOrder: room.finishOrder.slice(),
      winningTeam,
      resultLabel: matchWinner
        ? `成功过${formatRankLabel(targetLevel)}，赢得整场胜利！`
        : resultLabel,
      levelDelta: matchWinner ? 0 : levelDelta,
      newLevels: { red: room.teamLevels.red, blue: room.teamLevels.blue },
      matchWinner,
    };

    this.broadcast();
    return true;
  }

  scheduleBotIfNeeded() {
    const room = this.room;
    // 抗贡展示期间保留既有的 2.2s 开场计时器，不要清除
    if (room.phase === 'tribute' && room.tribute && room.tribute.resisted) return;
    this.clearBotTimer();
    if (this.destroyed) return;

    const isAiControlled = (seat) =>
      seat.occupiedBy === 'bot' || (seat.occupiedBy === 'human' && Boolean(seat.isManaged));

    if (room.phase === 'tribute' && room.tribute && !room.tribute.resisted) {
      const waitingTributeBot = room.tribute.requirements.find(
        (r) => r.status === 'waiting_tribute' && isAiControlled(room.seats[r.fromSeat])
      );
      if (waitingTributeBot) {
        room.botTimer = setTimeout(() => {
          room.botTimer = null;
          if (this.destroyed) return;
          const cardId = decideBotTributeCard(room.hands[waitingTributeBot.fromSeat], room.currentLevelRank);
          this.handleTributeCard(waitingTributeBot.fromSeat, cardId);
        }, Math.max(0, Math.round(700 * this.speed)));
        return;
      }

      const allTributed = room.tribute.requirements.every((r) => r.tributeCard !== undefined);
      if (allTributed) {
        const waitingReturnBot = room.tribute.requirements.find(
          (r) => r.status === 'waiting_return' && isAiControlled(room.seats[r.toSeat])
        );
        if (waitingReturnBot) {
          room.botTimer = setTimeout(() => {
            room.botTimer = null;
            if (this.destroyed) return;
            const seatInfo = room.seats[waitingReturnBot.toSeat];
            const aiDiff = seatInfo.occupiedBy === 'human' ? 'hard' : seatInfo.botDifficulty;
            const cardId = decideBotReturnCard(
              room.hands[waitingReturnBot.toSeat],
              room.currentLevelRank,
              aiDiff
            );
            this.handleTributeCard(waitingReturnBot.toSeat, cardId);
          }, Math.max(0, Math.round(700 * this.speed)));
        }
      }
      return;
    }

    if (room.phase !== 'playing' || room.currentTurn === null) return;
    const currentSeat = room.seats[room.currentTurn];
    if (!isAiControlled(currentSeat)) return;

    let newestActionTs = 0;
    let newestAction = null;
    let newestActionSeat = null;
    for (let i = 0; i < 4; i++) {
      const s = room.seats[i];
      if (s.lastAction && s.lastAction.timestamp > newestActionTs) {
        newestActionTs = s.lastAction.timestamp;
        newestAction = s.lastAction;
        newestActionSeat = s.seatIndex;
      }
    }

    let delayMs = 1350;
    if (!newestAction) {
      delayMs = 1600;
    } else if (
      room.finishOrder.length === 1 &&
      newestActionSeat !== null &&
      room.finishOrder[0] === newestActionSeat
    ) {
      delayMs = 2300;
    } else if (room.jiefengNotice) {
      delayMs = 1750;
    } else if (newestAction.type === 'play' && newestAction.combo) {
      if (newestAction.combo.bombTier > 0) delayMs = 1950;
      else if (newestAction.combo.cards.length >= 3) delayMs = 1450;
      else delayMs = 1300;
    } else if (newestAction.type === 'pass') {
      delayMs = 1050;
    }

    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (this.destroyed) return;
      if (room.phase !== 'playing' || room.currentTurn !== currentSeat.seatIndex) return;
      if (!isAiControlled(currentSeat)) return;

      const seatCardCounts = {
        0: room.seats[0].cardCount,
        1: room.seats[1].cardCount,
        2: room.seats[2].cardCount,
        3: room.seats[3].cardCount,
      };
      const seatFinished = {
        0: room.seats[0].finishedOrder !== null,
        1: room.seats[1].finishedOrder !== null,
        2: room.seats[2].finishedOrder !== null,
        3: room.seats[3].finishedOrder !== null,
      };

      const aiDifficulty = currentSeat.occupiedBy === 'human' ? 'hard' : currentSeat.botDifficulty;
      const chosen = decideBotPlay({
        seat: currentSeat.seatIndex,
        difficulty: aiDifficulty,
        hand: room.hands[currentSeat.seatIndex],
        levelRank: room.currentLevelRank,
        lastCombo: room.lastCombo,
        lastComboSeat: room.lastComboSeat,
        seatCardCounts,
        seatFinished,
        playedCards: room.playedCards,
        finishOrder: room.finishOrder,
        trickHistory: room.trickHistory,
      });

      if (chosen) {
        this.executePlay(currentSeat.seatIndex, chosen);
      } else {
        const isLeading =
          room.lastCombo === null || room.lastComboSeat === currentSeat.seatIndex;
        const hand = room.hands[currentSeat.seatIndex];
        if (isLeading && hand.length > 0) {
          const fallbackCard = hand[hand.length - 1];
          const fallbackCombo = evaluateCombo([fallbackCard], room.currentLevelRank);
          this.executePlay(currentSeat.seatIndex, fallbackCombo);
        } else {
          this.executePass(currentSeat.seatIndex);
        }
      }
    }, Math.max(0, Math.round(delayMs * this.speed)));
  }

  // ==================== 状态构建 ====================

  buildState(seatOverride) {
    const room = this.room;
    const override = Number(seatOverride);
    const mySeat =
      seatOverride !== undefined && (override === 0 || override === 1 || override === 2 || override === 3)
        ? override
        : this.humanSeat;
    const myHand = room.hands[mySeat];
    let teammateHand = [];
    // 本地单机保留“出完后看队友手牌”的辅助；联机模式不向队友暴露手牌
    if (!this.network && room.seats[mySeat].finishedOrder !== null) {
      teammateHand = room.hands[getTeammateSeat(mySeat)];
    }

    const remainingRankCounts = {};
    for (let r = 2; r <= 16; r++) remainingRankCounts[r] = 0;
    if (room.phase === 'playing' || room.phase === 'tribute') {
      for (let idx = 0; idx < 4; idx++) {
        if (idx === mySeat) continue;
        const hand = room.hands[idx];
        for (let i = 0; i < hand.length; i++) {
          const c = hand[i];
          remainingRankCounts[c.rank] = (remainingRankCounts[c.rank] || 0) + 1;
        }
      }
    }

    const cloneAction = (action) => {
      if (!action) return null;
      const copy = Object.assign({}, action);
      if (action.combo) {
        copy.combo = Object.assign({}, action.combo, { cards: action.combo.cards.slice() });
      }
      return copy;
    };

    const seats = room.seats.map((s) => {
      const copy = cloneSeat(s);
      copy.lastAction = cloneAction(s.lastAction);
      return copy;
    });

    return {
      roomId: room.roomId,
      roomName: room.roomName,
      phase: room.phase,
      roundNumber: room.roundNumber,
      settings: Object.assign({}, room.settings),
      seats,
      humanSeats: this.humanSeats.slice(),
      readySeats: Object.assign({}, room.readySeats || {}),
      teamLevels: Object.assign({}, room.teamLevels),
      bankerTeam: room.bankerTeam,
      currentLevelRank: room.currentLevelRank,
      currentTurn: room.currentTurn,
      trickLeader: room.trickLeader,
      lastCombo: room.lastCombo,
      lastComboSeat: room.lastComboSeat,
      passCountSinceLastPlay: room.passCountSinceLastPlay,
      finishOrder: room.finishOrder.slice(),
      jiefengNotice: room.jiefengNotice,
      tribute: room.tribute
        ? {
            resisted: room.tribute.resisted,
            resistedByTeam: room.tribute.resistedByTeam,
            message: room.tribute.message,
            requirements: room.tribute.requirements.map((r) => Object.assign({}, r)),
          }
        : null,
      lastRoundResult: room.lastRoundResult
        ? Object.assign({}, room.lastRoundResult, {
            finishOrder: room.lastRoundResult.finishOrder.slice(),
            newLevels: Object.assign({}, room.lastRoundResult.newLevels),
          })
        : null,
      mySeat,
      myHand: myHand.slice(),
      teammateHand: teammateHand.slice(),
      remainingRankCounts,
      recentChats: room.recentChats.slice(),
      playedCardCount: room.playedCards.length,
      trickHistory: room.trickHistory.slice(),
    };
  }

  /** 生成指定座位视角的脱敏状态（只含该座位自己的手牌与公开信息） */
  buildStateForSeat(seatIndex) {
    return this.buildState(seatIndex);
  }

  /** 联机模式：返回全部真人座位各自的状态快照，供房主写入云端视图表 */
  getViews() {
    const list = [];
    for (let i = 0; i < this.humanSeats.length; i++) {
      const seat = this.humanSeats[i];
      list.push({ seatIndex: seat, state: this.buildState(seat) });
    }
    return list;
  }

  broadcast() {
    if (this.destroyed) return;
    this.onState(this.buildState());
    if (this.onViews) {
      try {
        this.onViews(
          this.humanSeats.map((seat) => ({ seatIndex: seat, state: this.buildState(seat) }))
        );
      } catch (e) {}
    }
  }
}

module.exports = {
  GameEngine,
  HUMAN_SEAT,
};
