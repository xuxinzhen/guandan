/**
 * 本地单机对局引擎：玩家固定坐南位（0 号位，红队），其余三席由 AI 机器人补位。
 * 规则遵循经典淮安掼蛋：
 * 发牌、出牌/过牌、接风、进贡/还贡/抗贡、升级、过 A 结算、托管代打、机器人出牌节奏。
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

const BOT_NAMES = {
  easy: ['新手小陈', '练习阿明', '休闲小林', '萌新小赵'],
  medium: ['茶社老周', '熟手阿强', '牌友老吴', '雀坛小郑'],
  hard: ['金陵大师', '淮安棋圣', '宗师老沈', '冠军阿哲'],
};

function cloneSeat(seat) {
  return Object.assign({}, seat);
}

function createSeat(seatIndex, difficulty, isHuman, humanName) {
  const isHumanSeat = isHuman && seatIndex === HUMAN_SEAT;
  const botName = `${BOT_NAMES[difficulty][seatIndex % BOT_NAMES[difficulty].length]} (${
    BOT_DIFFICULTY_LABELS[difficulty].short
  }AI)`;
  return {
    seatIndex,
    team: getSeatTeam(seatIndex),
    compassLabel: SEAT_COMPASS[seatIndex],
    occupiedBy: isHumanSeat ? 'human' : 'bot',
    playerId: isHumanSeat ? 'player_me' : `bot_${seatIndex}`,
    name: isHumanSeat ? humanName : botName,
    connected: true,
    isHost: isHumanSeat,
    botDifficulty: difficulty,
    isManaged: false,
    cardCount: 0,
    finishedOrder: null,
    lastAction: null,
  };
}

class GameEngine {
  constructor(options, onState) {
    const opts = options || {};
    this.onState = typeof onState === 'function' ? onState : function () {};
    this.speed = typeof opts.speed === 'number' && opts.speed > 0 ? opts.speed : 1;
    this.destroyed = false;
    this.extraTimers = new Set();
    this.chatCooldownUntil = 0;
    this.botChatCooldownUntil = 0;

    const difficulty = opts.difficulty === 'easy' || opts.difficulty === 'hard' ? opts.difficulty : 'medium';
    const startingLevel = Math.min(14, Math.max(2, Number(opts.startingLevel) || 2));

    this.room = {
      roomId: 'LOCAL',
      roomName: opts.playerName ? `${opts.playerName}的牌桌` : '牌桌',
      phase: 'playing',
      roundNumber: 0,
      settings: {
        defaultBotDifficulty: difficulty,
        enableTribute: opts.enableTribute !== false,
        startingLevel,
      },
      seats: [
        createSeat(0, difficulty, true, opts.playerName || '牌友'),
        createSeat(1, difficulty, false, ''),
        createSeat(2, difficulty, false, ''),
        createSeat(3, difficulty, false, ''),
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

  playCards(cardIds) {
    const room = this.room;
    if (room.phase !== 'playing') return { ok: false, error: '当前不在出牌阶段' };
    const seat = room.seats[HUMAN_SEAT];
    if (room.currentTurn !== HUMAN_SEAT) return { ok: false, error: '还没轮到您出牌' };

    const ids = Array.isArray(cardIds) ? cardIds : [];
    if (ids.length === 0) return { ok: false, error: '请选择要出的牌' };

    const hand = room.hands[HUMAN_SEAT];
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

    const isLeading = room.lastCombo === null || room.lastComboSeat === HUMAN_SEAT;
    if (!isLeading && !canBeat(combo, room.lastCombo)) {
      return { ok: false, error: '所选牌型管不上当前桌面上的牌' };
    }

    if (seat.isManaged) seat.isManaged = false;
    this.executePlay(HUMAN_SEAT, combo);
    return { ok: true };
  }

  pass() {
    const room = this.room;
    if (room.phase !== 'playing') return { ok: false, error: '当前不在出牌阶段' };
    if (room.currentTurn !== HUMAN_SEAT) return { ok: false, error: '还没轮到您出牌' };
    const isLeading = room.lastCombo === null || room.lastComboSeat === HUMAN_SEAT;
    if (isLeading) return { ok: false, error: '您当前拥有出牌权，必须出牌' };

    const seat = room.seats[HUMAN_SEAT];
    if (seat.isManaged) seat.isManaged = false;
    this.executePass(HUMAN_SEAT);
    return { ok: true };
  }

  setManaged(managed) {
    const room = this.room;
    if (room.phase !== 'playing' && room.phase !== 'tribute') {
      return { ok: false, error: '当前阶段无需托管' };
    }
    const seat = room.seats[HUMAN_SEAT];
    seat.isManaged = Boolean(managed);
    room.lastActivityAt = Date.now();
    this.broadcast();
    this.scheduleBotIfNeeded();
    return { ok: true, managed: seat.isManaged };
  }

  tributeAction(cardId) {
    const room = this.room;
    if (room.phase !== 'tribute' || !room.tribute) {
      return { ok: false, error: '当前不在进贡/还贡阶段' };
    }
    const seat = room.seats[HUMAN_SEAT];
    if (seat.isManaged) seat.isManaged = false;
    return this.handleTributeCard(HUMAN_SEAT, cardId);
  }

  sendQuickChat(payload) {
    const room = this.room;
    const text = String((payload && payload.text) || '').trim().slice(0, 40);
    if (!text) return false;
    const now = Date.now();
    if (now < this.chatCooldownUntil) return false;
    this.chatCooldownUntil = now + 1100;

    const rawKey = typeof (payload && payload.voiceKey) === 'string' ? payload.voiceKey.trim() : '';
    const voiceKey = /^chat_[a-z_]{2,24}$/.test(rawKey) ? rawKey : undefined;
    const validMoods = ['tease', 'hype', 'cry', 'coop'];
    const mood = payload && validMoods.indexOf(payload.mood) !== -1 ? payload.mood : undefined;

    const seat = room.seats[HUMAN_SEAT];
    const bubble = {
      id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
      seatIndex: HUMAN_SEAT,
      senderName: seat.name,
      text,
      voiceKey,
      mood,
      timestamp: now,
    };
    room.recentChats = room.recentChats.slice(-11).concat([bubble]);
    this.broadcast();

    // 机器人有一定概率接话，增加牌桌气氛
    if (Math.random() < 0.62) {
      const delay = 1200 + Math.random() * 1400;
      this.later(() => this.botReplyChat(voiceKey), delay);
    }
    return true;
  }

  botReplyChat(excludeVoiceKey) {
    if (this.destroyed) return;
    const room = this.room;
    if (room.phase !== 'playing' && room.phase !== 'tribute') return;
    const candidates = FUNNY_VOICE_LINES.filter((l) => l.voiceKey !== excludeVoiceKey);
    if (candidates.length === 0) return;
    const line = candidates[Math.floor(Math.random() * candidates.length)];
    const botSeats = [1, 2, 3];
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
    const botSeats = [1, 2, 3];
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
    }
    this.startNewRound();
    return { ok: true };
  }

  // ==================== 回合流程 ====================

  startNewRound() {
    const room = this.room;
    this.clearBotTimer();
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

    let levelDelta = 1;
    let resultLabel = '保级 (+1级)';
    if (teammatePos === 2) {
      levelDelta = 3;
      resultLabel = '双下 (+3级)';
    } else if (teammatePos === 3) {
      levelDelta = 2;
      resultLabel = '单下 (+2级)';
    }

    const prevLevel = room.teamLevels[winningTeam];
    let matchWinner = null;
    if (prevLevel >= 14 && teammatePos <= 3) {
      matchWinner = winningTeam;
    } else {
      room.teamLevels[winningTeam] = Math.min(14, prevLevel + levelDelta);
    }

    room.bankerTeam = winningTeam;
    room.lastRoundFinishOrder = room.finishOrder.slice();
    room.currentTurn = null;
    room.phase = matchWinner ? 'match_over' : 'round_over';

    room.lastRoundResult = {
      roundNumber: room.roundNumber,
      finishOrder: room.finishOrder.slice(),
      winningTeam,
      resultLabel: matchWinner ? '成功过A，赢得整场胜利！' : resultLabel,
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

  buildState() {
    const room = this.room;
    const mySeat = HUMAN_SEAT;
    const myHand = room.hands[mySeat];
    let teammateHand = [];
    if (room.seats[mySeat].finishedOrder !== null) {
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

  broadcast() {
    if (this.destroyed) return;
    this.onState(this.buildState());
  }
}

module.exports = {
  GameEngine,
  HUMAN_SEAT,
};
