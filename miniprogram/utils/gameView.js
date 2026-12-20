/**
 * 牌桌视图模型构建：把引擎状态 + 页面本地交互状态转成 WXML 可直接渲染的纯数据，
 * 避免在 WXML 表达式里做函数调用或复杂运算。
 */
const core = require('./core.js');
const {
  AUTO_GROUP_MODES,
  BOT_DIFFICULTY_LABELS,
  buildHandColumns,
  evaluateCombo,
  canBeat,
  findAllStraightFlushes,
  formatRankLabel,
  getEligibleReturnCardIds,
  getEligibleTributeCardIds,
  getSeatTeam,
  sortHand,
} = core;

const SUIT_SYMBOL = {
  spades: '♠',
  hearts: '♥',
  clubs: '♣',
  diamonds: '♦',
  joker: '★',
};

const FINISH_LABELS = { 1: '头游', 2: '二游', 3: '三游', 4: '末游' };

const COUNTER_RANKS = [
  { rank: 16, label: '大' },
  { rank: 15, label: '小' },
  { rank: 2, label: '2' },
  { rank: 14, label: 'A' },
  { rank: 13, label: 'K' },
  { rank: 12, label: 'Q' },
  { rank: 11, label: 'J' },
  { rank: 10, label: '10' },
  { rank: 9, label: '9' },
  { rank: 8, label: '8' },
  { rank: 7, label: '7' },
  { rank: 6, label: '6' },
  { rank: 5, label: '5' },
  { rank: 4, label: '4' },
  { rank: 3, label: '3' },
];

const SUIT_DOTS = [
  { suit: 'spades', sym: '♠', red: false },
  { suit: 'hearts', sym: '♥', red: true },
  { suit: 'clubs', sym: '♣', red: false },
  { suit: 'diamonds', sym: '♦', red: true },
];

function cardVM(card, levelRank) {
  const wild = card.suit === 'hearts' && card.rank === levelRank;
  const isLevel = card.suit !== 'joker' && card.rank === levelRank;
  const isJoker = card.suit === 'joker';
  const isRed =
    card.suit === 'hearts' || card.suit === 'diamonds' || (isJoker && card.rank === 16);
  const rankText = isJoker ? (card.rank === 16 ? '大王' : '小王') : formatRankLabel(card.rank);
  return {
    id: card.id,
    rankText,
    suitSym: isJoker ? (card.rank === 16 ? '♛' : '♕') : SUIT_SYMBOL[card.suit],
    red: isRed,
    wild,
    isLevel,
    isJoker,
  };
}

function bannerTextFor(combo) {
  if (combo.type === 'four_jokers') return '天王炸';
  if (combo.type === 'straight_flush') return '同花顺';
  if (combo.type === 'bomb') return `${combo.cards.length}炸`;
  if (combo.type === 'full_house') return '三带二';
  if (combo.type === 'straight') return '顺子';
  if (combo.type === 'tube') return '三连对';
  if (combo.type === 'plate') return '钢板';
  return '';
}

function buildZoneVM(seat, levelRank, landscape) {
  const action = seat.lastAction;
  if (!action) return { visible: false };
  if (action.type === 'pass') {
    return { visible: true, kind: 'pass', text: '不出' };
  }
  if (action.type !== 'play' || !action.combo) {
    return { visible: true, kind: 'text', text: action.text || '' };
  }
  const combo = action.combo;
  const isBomb = combo.bombTier > 0;
  const ordered = sortHand(combo.cards, levelRank, 'rank');
  const len = ordered.length;
  let overlap;
  if (landscape) {
    overlap = len <= 4 ? '-14px' : len <= 6 ? '-17px' : '-19px';
  } else {
    overlap = len <= 4 ? '-20rpx' : len <= 6 ? '-26rpx' : '-30rpx';
  }
  const cards = ordered.map((c, idx) => {
    const vm = cardVM(c, levelRank);
    vm.isFirst = idx === 0;
    vm.zCornerRank = vm.isJoker ? (c.rank === 16 ? '大' : '小') : vm.rankText;
    vm.zRankFont = landscape ? '13px' : '22rpx';
    vm.zSuitFont = landscape ? '11px' : '18rpx';
    vm.zWmFont = landscape ? '20px' : '32rpx';
    vm.zStyle = idx === 0 ? '' : `margin-left:${overlap};`;
    return vm;
  });
  return {
    visible: true,
    kind: 'play',
    isBomb,
    bannerText: bannerTextFor(combo),
    cards,
  };
}

function firstGlyph(str) {
  const text = String(str || '');
  if (!text) return '牌';
  const code = text.charCodeAt(0);
  if (code >= 0xd800 && code <= 0xdbff && text.length > 1) return text.slice(0, 2);
  return text.slice(0, 1);
}

function buildPlateVM(seat, isTeammate, isTurn) {
  const shortName = String(seat.name || '').replace(/\s*\(.*?\)/, '');
  const isBot = seat.occupiedBy === 'bot';
  const avatar = typeof seat.avatar === 'string' ? seat.avatar : '';
  const avatarText = isBot ? 'AI' : firstGlyph(shortName);
  const isRed = seat.team === 'red';
  let statusText = '已就座';
  if (seat.isManaged) statusText = '托管中';
  else if (seat.occupiedBy === 'bot') {
    statusText = `${BOT_DIFFICULTY_LABELS[seat.botDifficulty].short}AI`;
  }
  let countText = String(seat.cardCount);
  let countClass = 'count-normal';
  const finished = seat.finishedOrder !== null && seat.finishedOrder !== undefined;
  let isDanger = false;
  let dangerLabel = '';
  if (finished) {
    countText = FINISH_LABELS[seat.finishedOrder] || '';
    countClass = 'count-finish';
  } else if (seat.cardCount <= 2) {
    countClass = 'count-danger';
    isDanger = true;
    dangerLabel = seat.cardCount === 1 ? '报单' : '报双';
  } else if (seat.cardCount <= 6) {
    countClass = 'count-low';
  }
  let avatarClass = isRed ? 'avatar-red' : 'avatar-blue';
  if (isTeammate) avatarClass = 'avatar-mate';
  return {
    compass: seat.compassLabel,
    shortName,
    avatar,
    avatarText,
    isBot,
    isRed,
    roleLabel: isTeammate ? '队友' : '对手',
    roleClass: isTeammate ? 'role-mate' : 'role-opp',
    avatarClass,
    isTurn,
    isManaged: Boolean(seat.isManaged),
    statusText,
    countText,
    countClass,
    isDanger,
    dangerLabel,
    finished,
  };
}

function buildBubbles(recentChats, now, anchor) {
  const result = { top: null, left: null, right: null, bottom: null };
  if (!recentChats || recentChats.length === 0) return result;
  const base = anchor === 0 || anchor === 1 || anchor === 2 || anchor === 3 ? anchor : 0;
  const latest = {};
  for (let i = 0; i < recentChats.length; i++) {
    const msg = recentChats[i];
    if (now - msg.timestamp < 4800) {
      latest[msg.seatIndex] = msg;
    }
  }
  const mapSeat = (seatIdx) => {
    const msg = latest[seatIdx];
    if (!msg) return null;
    let moodClass = 'bubble-tease';
    if (msg.mood === 'hype') moodClass = 'bubble-hype';
    else if (msg.mood === 'cry') moodClass = 'bubble-cry';
    else if (msg.mood === 'coop') moodClass = 'bubble-coop';
    return {
      id: msg.id,
      text: msg.text,
      voiceKey: msg.voiceKey || '',
      hasVoice: Boolean(msg.voiceKey),
      moodClass,
    };
  };
  // 底部为玩家自己（anchor 号位），右侧为下家（anchor+1），顶部为对家（anchor+2），左侧为上家（anchor+3）
  result.bottom = mapSeat(base);
  result.right = mapSeat((base + 1) % 4);
  result.top = mapSeat((base + 2) % 4);
  result.left = mapSeat((base + 3) % 4);
  return result;
}

/**
 * 计算竖列手牌布局与每张牌的位置、尺寸、选中/禁用状态。
 */
function positionForColumn(col, cards, cw, ch, vs, spacing, isFirstCol, unit, buffer) {
  const height = (cards.length - 1) * vs + ch + buffer;
  let style = `width:${cw}${unit};height:${height}${unit};`;
  if (!isFirstCol) {
    // spacing 可为负（相邻列轻度重叠）或小于默认 gap，始终按适配后的步长排版
    style += `margin-left:${spacing}${unit};`;
  }
  return style;
}

/**
 * 手牌竖列视图模型。
 * options.landscape=true 时按横屏可视尺寸生成 px 布局（手机横屏下 rpx 会被放大一倍，需改用 px）。
 */
function buildHandVM(hand, levelRank, autoMode, manualColumns, selectedSet, tributeEligible, options) {
  const columns = buildHandColumns(hand, levelRank, manualColumns, autoMode);
  if (columns.length === 0) return [];
  const opts = options || {};
  const isLandscape = Boolean(opts.landscape);
  const colCount = columns.length;
  const maxStack = columns.reduce((m, c) => Math.max(m, c.cards.length), 1);
  let cw;
  let ch;
  let vs;
  let unit;
  let avail;
  let availH;
  let gap;
  let buffer;
  let rankFont;
  let suitFont;
  let centerFont;
  let badgeFont;

  if (isLandscape) {
    const winW = Math.max(320, Number(opts.windowWidth) || 844);
    const winH = Math.max(260, Number(opts.windowHeight) || 390);
    unit = 'px';
    // 手牌可用宽度（页面左右各 10px 内边距，两侧再多留 2px 防止阴影贴边被裁）
    avail = Math.max(240, winW - 24);
    // 手牌区高度预算：给顶部 HUD、牌桌、操作栏、底部 dock 留出空间
    const handBudgetH = Math.max(92, Math.min(Math.round(winH * 0.46), winH - 152));
    availH = Math.max(66, handBudgetH - 30);
    gap = 6;
    buffer = 4;
    const baseCw = Math.max(38, Math.min(58, Math.round(Math.min(winH * 0.148, winW * 0.072))));
    // 列数多时限制宽度，列很长时同步缩小牌宽，保证总宽/总高都不会冲出屏幕
    const widthLimitCw = Math.floor(avail / (1 + Math.max(0, colCount - 1) * 0.42));
    const heightLimitCw = Math.floor(Math.max(30, availH - buffer) / (1.38 + Math.max(0, maxStack - 1) * 0.34));
    cw = Math.max(20, Math.min(baseCw, widthLimitCw, heightLimitCw));
    if (colCount <= 4) cw = Math.min(58, cw + 3, widthLimitCw, heightLimitCw + 4);
    cw = Math.max(20, Math.min(58, cw));
    ch = Math.max(26, Math.round(cw * 1.38));
    const rawVs = Math.max(8, Math.round(cw * 0.36));
    if (maxStack > 1) {
      const fitVs = Math.floor(Math.max(4, availH - ch - buffer) / (maxStack - 1));
      vs = Math.max(3, Math.min(rawVs, fitVs));
    } else {
      vs = rawVs;
    }
    rankFont = Math.max(9, Math.round(cw * 0.34));
    suitFont = Math.max(8, Math.round(cw * 0.27));
    centerFont = Math.round(cw * 0.56);
    badgeFont = Math.max(7, Math.round(cw * 0.21));
  } else {
    unit = 'rpx';
    const winW = Math.max(320, Number(opts.windowWidth) || 375);
    const winH = Math.max(480, Number(opts.windowHeight) || 667);
    const winHrpx = Math.round((winH / winW) * 750);
    avail = 718;
    // 竖屏手牌高度预算：避免长牌组（同花顺/多张自组列）把操作栏或底栏顶出屏幕
    const handBudgetH = Math.max(260, Math.min(Math.round(winHrpx * 0.34), Math.round(winHrpx * 0.46)));
    availH = Math.max(200, handBudgetH - 44);
    gap = 8;
    buffer = 10;
    let baseCw;
    if (colCount <= 8) baseCw = 78;
    else if (colCount <= 10) baseCw = 66;
    else if (colCount <= 12) baseCw = 58;
    else baseCw = 50;
    const widthLimitCw = Math.floor(avail / (1 + Math.max(0, colCount - 1) * 0.42));
    const heightLimitCw = Math.floor(Math.max(36, availH - buffer) / (1.38 + Math.max(0, maxStack - 1) * 0.34));
    cw = Math.max(24, Math.min(baseCw, widthLimitCw, heightLimitCw));
    if (colCount <= 4) cw = Math.min(baseCw, cw + 4, widthLimitCw);
    cw = Math.max(24, cw);
    ch = Math.round(cw * 1.38);
    const rawVs = cw <= 58 ? 38 : 44;
    if (maxStack > 1) {
      const fitVs = Math.floor(Math.max(4, availH - ch - buffer) / (maxStack - 1));
      vs = Math.max(4, Math.min(rawVs, fitVs));
    } else {
      vs = rawVs;
    }
    rankFont = Math.max(16, Math.round(cw * 0.35));
    suitFont = Math.max(14, Math.round(cw * 0.3));
    centerFont = Math.round(cw * 0.6);
    badgeFont = Math.max(13, Math.round(cw * 0.24));
  }

  // 总宽度严格适配可视宽度：相邻列间距按可用宽度压缩（可为 0 或负值即重叠），
  // 不再出现“间距受限但退回原始 gap”导致总宽超出屏幕、两端牌被裁掉的问题。
  let spacing = gap;
  if (colCount > 1) {
    const fitStep = Math.floor((avail - cw) / (colCount - 1));
    const step = Math.min(cw + gap, Math.max(4, fitStep));
    spacing = step - cw;
  }

  return columns.map((col, colIdx) => {
    const cards = col.cards.map((card, cardIdx) => {
      const vm = cardVM(card, levelRank);
      const selected = selectedSet.has(card.id);
      const isTributeDisabled = tributeEligible !== null && !tributeEligible.has(card.id);
      const isTributeHighlight = tributeEligible !== null && tributeEligible.has(card.id);
      const showCenter = cardIdx === col.cards.length - 1;
      vm.selected = selected;
      vm.disabled = isTributeDisabled;
      vm.highlighted = isTributeHighlight;
      vm.showCenter = showCenter;
      vm.rankFont = `${rankFont}${unit}`;
      vm.suitFont = `${suitFont}${unit}`;
      vm.centerFont = `${centerFont}${unit}`;
      vm.badgeFont = `${badgeFont}${unit}`;
      vm.style = `top:${cardIdx * vs}${unit};width:${cw}${unit};height:${ch}${unit};z-index:${selected ? 30 + cardIdx : cardIdx + 1};`;
      return vm;
    });
    const allSelected = col.cards.length > 0 && col.cards.every((c) => selectedSet.has(c.id));
    const isManual = col.kind === 'manual';
    let kindClass = 'badge-rank';
    if (col.kind === 'bomb') kindClass = 'badge-bomb';
    else if (isManual) kindClass = 'badge-manual';
    else if (col.kind === 'combo') kindClass = 'badge-combo';
    return {
      id: col.id,
      badge: col.badge,
      kind: col.kind,
      isManual,
      manualIdx: isManual ? Number(col.id.replace('manual_', '')) : -1,
      allSelected,
      badgeClass: allSelected ? 'badge-selected' : kindClass,
      style: positionForColumn(col, col.cards, cw, ch, vs, spacing, colIdx === 0, unit, buffer),
      cards,
    };
  });
}

function buildCounterItems(remainingRankCounts, levelRank) {
  return COUNTER_RANKS.map((item) => {
    const cnt = remainingRankCounts ? remainingRankCounts[item.rank] || 0 : 0;
    let cls = 'cnt-mid';
    if (cnt === 0) cls = 'cnt-zero';
    else if (cnt >= 4) cls = 'cnt-high';
    return {
      rank: item.rank,
      label: item.label,
      cnt,
      isLevel: item.rank === levelRank,
      cls,
    };
  });
}

function buildStraightFlushInfo(hand, levelRank, viewingTeammate) {
  const list = viewingTeammate ? [] : findAllStraightFlushes(hand, levelRank);
  const suitSet = {};
  list.forEach((item) => {
    suitSet[item.suit] = true;
  });
  return {
    count: list.length,
    suits: SUIT_DOTS.map((s) => ({
      sym: s.sym,
      red: s.red,
      on: Boolean(suitSet[s.suit]),
    })),
  };
}

function buildRoundResultVM(state) {
  const result = state.lastRoundResult;
  if (!result) return null;
  const humanSeat =
    state.mySeat === 0 || state.mySeat === 1 || state.mySeat === 2 || state.mySeat === 3
      ? state.mySeat
      : 0;
  const humanTeam = getSeatTeam(humanSeat);
  const humanWin = result.winningTeam === humanTeam;
  const order = result.finishOrder.map((seatIdx, pos) => {
    const seat = state.seats[seatIdx];
    const shortName = String(seat.name || '').replace(/\s*\(.*?\)/, '');
    const isBot = seat.occupiedBy === 'bot';
    return {
      seatIdx,
      posLabel: FINISH_LABELS[pos + 1] || '',
      name: seat.name,
      shortName,
      avatar: typeof seat.avatar === 'string' ? seat.avatar : '',
      avatarText: isBot ? 'AI' : firstGlyph(shortName),
      isBot,
      isFirst: pos === 0,
      isMe: seatIdx === humanSeat,
      teamLabel: seat.team === 'red' ? '红队' : '蓝队',
      teamClass: seat.team === 'red' ? 'team-red' : 'team-blue',
      compass: seat.compassLabel,
    };
  });
  let matchNote = '';
  if (result.matchWinner) {
    matchNote =
      result.matchWinner === humanTeam
        ? '您与队友成功过 A，赢下整场胜利！'
        : '对手成功过 A，本场惜败，再来一场吧！';
  }
  return {
    roundNumber: result.roundNumber,
    humanWin,
    title: humanWin
      ? (result.matchWinner ? '过 A 大胜' : '本局胜利')
      : (result.matchWinner ? '整场惜败' : '本局惜败'),
    winnerTeamLabel: result.winningTeam === 'red' ? '红队胜出' : '蓝队胜出',
    titleClass: humanWin ? 'result-win' : 'result-lose',
    resultLabel: result.resultLabel,
    humanTip: humanWin ? '恭喜您与队友势如破竹，继续升级！' : '胜败乃兵家常事，下局反杀翻盘！',
    order,
    redLabel: `打 ${formatRankLabel(result.newLevels.red)}`,
    blueLabel: `打 ${formatRankLabel(result.newLevels.blue)}`,
    isMatchOver: state.phase === 'match_over',
    matchNote,
    btnLabel: state.phase === 'match_over' ? '再来一场新赛' : '继续下一局',
  };
}

function getTributeRole(state) {
  if (state.phase !== 'tribute' || !state.tribute || state.tribute.resisted) return null;
  const mySeat = state.mySeat;
  const tribute = state.tribute;
  const payReq = tribute.requirements.find(
    (r) => r.fromSeat === mySeat && r.status === 'waiting_tribute'
  );
  if (payReq) {
    return {
      mode: 'tribute',
      label: '确认进贡',
      eligible: new Set(getEligibleTributeCardIds(state.myHand, state.currentLevelRank)),
    };
  }
  const allTributed = tribute.requirements.every((r) => r.tributeCard !== undefined);
  if (allTributed) {
    const returnReq = tribute.requirements.find(
      (r) => r.toSeat === mySeat && r.status === 'waiting_return'
    );
    if (returnReq) {
      return {
        mode: 'return',
        label: '确认还贡',
        eligible: new Set(getEligibleReturnCardIds(state.myHand, state.currentLevelRank)),
      };
    }
  }
  return null;
}

function currentAutoGroupMeta(mode) {
  for (let i = 0; i < AUTO_GROUP_MODES.length; i++) {
    if (AUTO_GROUP_MODES[i].mode === mode) return AUTO_GROUP_MODES[i];
  }
  return AUTO_GROUP_MODES[0];
}

function nextAutoGroupMode(mode) {
  let idx = 0;
  for (let i = 0; i < AUTO_GROUP_MODES.length; i++) {
    if (AUTO_GROUP_MODES[i].mode === mode) idx = i;
  }
  return AUTO_GROUP_MODES[(idx + 1) % AUTO_GROUP_MODES.length];
}

function evaluateSelection(hand, selectedSet, levelRank) {
  if (selectedSet.size === 0) return null;
  const selected = hand.filter((c) => selectedSet.has(c.id));
  return evaluateCombo(selected, levelRank);
}

module.exports = {
  cardVM,
  buildZoneVM,
  buildPlateVM,
  buildBubbles,
  buildHandVM,
  buildCounterItems,
  buildStraightFlushInfo,
  buildRoundResultVM,
  getTributeRole,
  currentAutoGroupMeta,
  nextAutoGroupMode,
  evaluateSelection,
  canBeat,
  FINISH_LABELS,
};
