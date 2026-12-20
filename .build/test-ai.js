/**
 * Grandmaster AI / Smart Hints / Hand Solver & Sorting Verification + Tournament Benchmark
 */
const assert = require('assert');
const core = require('../miniprogram/utils/core.js');

const {
  solveOptimalHand,
  buildAutoColumns,
  decideBotPlay,
  getSmartHints,
  decideBotTributeCard,
  decideBotReturnCard,
  evaluateCombo,
  createGuandanDeck,
  shuffleCards,
  canBeat,
  getSeatTeam,
  getTeammateSeat,
} = core;

let uid = 0;
function C(suit, rank, deck = 0) {
  return { id: `${deck}-${suit}-${rank}-${uid++}`, suit, rank, deck };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  ✓', name);
}

console.log('[1. 理牌与全局最优拆牌算法]');

test('双顺子 (44 55 66 77 88) 最优拆为2手顺子而非5手小对', () => {
  const hand = [
    C('spades', 4, 0), C('clubs', 4, 1),
    C('diamonds', 5, 0), C('spades', 5, 1),
    C('clubs', 6, 0), C('diamonds', 6, 1),
    C('spades', 7, 0), C('clubs', 7, 1),
    C('diamonds', 8, 0), C('spades', 8, 1),
  ];
  const sol = solveOptimalHand(hand, 2);
  assert.strictEqual(sol.turns, 2, `期望2手，实际 ${sol.turns} 手: ${sol.combos.map((c) => c.label).join(', ')}`);
  assert.strictEqual(sol.multiCombos.length, 2);
  const cols = buildAutoColumns(hand, 2, 'smart_combos');
  assert.strictEqual(cols.length, 2);
  assert.strictEqual(cols[0].badge, '顺子');
  assert.strictEqual(cols[1].badge, '顺子');
});

test('逢人配不浪费在低点数四炸上：优先升五炸K而非四炸3', () => {
  const hand = [
    C('hearts', 2, 0), C('hearts', 2, 1), // 2张逢人配 (级牌=2)
    C('spades', 3, 0), C('clubs', 3, 1),
    C('spades', 13, 0), C('clubs', 13, 1), C('diamonds', 13, 0),
    C('spades', 7, 0), C('clubs', 9, 0),
  ];
  const sol = solveOptimalHand(hand, 2);
  assert.ok(
    sol.bombs.some((b) => b.type === 'bomb' && b.cards.length === 5 && b.primaryRank === 13),
    `应组5炸K，实际: ${sol.combos.map((c) => c.label).join(', ')}`
  );
});

test('两张逢人配宁留对级牌也不盲目配对3凑垃圾四炸', () => {
  const hand = [
    C('hearts', 2, 0), C('hearts', 2, 1),
    C('spades', 3, 0), C('clubs', 3, 1),
    C('spades', 5, 0), C('clubs', 7, 0), C('diamonds', 9, 0),
    C('spades', 11, 0), C('clubs', 13, 0), C('diamonds', 14, 0),
  ];
  const sol = solveOptimalHand(hand, 2, { bombsOnly: true });
  const bad3Bomb = sol.bombs.find((b) => b.cards.length === 4 && b.primaryRank === 3);
  assert.ok(!bad3Bomb, `不应把两张红桃级牌浪费在四炸3上，实际: ${sol.bombs.map((b) => b.label).join(', ')}`);
});

test('顺子/同花顺含逢人配理牌时，逢人配精准插入缺口位', () => {
  const hand = [
    C('spades', 6, 0), C('spades', 7, 0), C('hearts', 2, 0), C('spades', 9, 0), C('spades', 10, 0),
  ];
  const cols = buildAutoColumns(hand, 2, 'smart_combos');
  assert.strictEqual(cols.length, 1);
  assert.strictEqual(cols[0].badge, '同花顺');
  // 顺序应为 10, 9, ♥2(充8), 7, 6
  const ranks = cols[0].cards.map((c) => c.rank);
  assert.deepStrictEqual(ranks, [10, 9, 2, 7, 6]);
});

test('三带二选配对子时避开三连对，不拆好牌型', () => {
  // 3x9 + 2x3 + 2x4 + 2x5 (三连对!) + 2x7 (孤立对子) + 大王
  const hand = [
    C('spades', 9, 0), C('clubs', 9, 0), C('diamonds', 9, 0),
    C('spades', 3, 0), C('clubs', 3, 0),
    C('spades', 4, 0), C('clubs', 4, 0),
    C('spades', 5, 0), C('clubs', 5, 0),
    C('spades', 7, 0), C('clubs', 7, 0),
    C('joker', 16, 0),
  ];
  const hints = getSmartHints({
    seat: 0,
    hand,
    levelRank: 2,
    lastCombo: null,
    lastComboSeat: null,
    seatCardCounts: { 0: hand.length, 1: 12, 2: 12, 3: 12 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
  });
  const fh = hints.find((h) => h.combo.type === 'full_house');
  assert.ok(fh, '应推荐三带二');
  const has7 = fh.combo.cards.some((c) => c.rank === 7);
  assert.ok(has7, `三带二应带孤立对7而非拆345三连对，实际: ${fh.combo.label}`);
});

console.log('[2. 进贡与还贡大师算法]');

test('进贡有多张同大牌时，保护同花顺不拆王炸级牌型', () => {
  const hand = [
    C('spades', 10, 0), C('spades', 11, 0), C('spades', 12, 0), C('spades', 13, 0), C('spades', 14, 0), // ♠同花顺!
    C('clubs', 14, 0), // 孤立♣A，同为最大牌!
    C('diamonds', 4, 0), C('clubs', 6, 0),
  ];
  const pickId = decideBotTributeCard(hand, 2);
  const picked = hand.find((c) => c.id === pickId);
  assert.strictEqual(picked.suit, 'clubs', `应进贡孤立♣A，保留♠同花顺！实际进贡了 ${picked.suit}${picked.rank}`);
});

test('还贡优先还非顺子枢纽牌(3而非5/10)，且不拆对子', () => {
  const hand = [
    C('spades', 3, 0), // 孤立3
    C('clubs', 5, 0),  // 孤立5 (顺子枢纽!)
    C('diamonds', 10, 0), // 孤立10 (顺子枢纽!)
    C('spades', 4, 0), C('clubs', 4, 0), // 对4
    C('spades', 14, 0), C('joker', 16, 0),
  ];
  const pickId = decideBotReturnCard(hand, 2, 'hard');
  const picked = hand.find((c) => c.id === pickId);
  assert.strictEqual(picked.rank, 3, `应优先还孤立3，实际还了 ${picked.rank}`);
});

console.log('[3. AI与推荐战术决策]');

test('残局两手绝杀：非炸弹顶张优先于炸弹先出，下轮一手清', () => {
  const hand = [C('joker', 16, 0), C('spades', 4, 0)];
  // 假定另一张大王已经打出
  const played = [C('joker', 16, 1)];
  const play = decideBotPlay({
    seat: 0,
    difficulty: 'hard',
    hand,
    levelRank: 2,
    lastCombo: null,
    lastComboSeat: null,
    seatCardCounts: { 0: 2, 1: 5, 2: 8, 3: 6 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
    playedCards: played,
  });
  assert.strictEqual(play.cards[0].rank, 16, `应先出大王顶张控场，实际出了 ${play.label}`);
});

test('下家报单 + 队友也报单：绝不送小单给下家，优先出对子或大单顶牌', () => {
  const hand = [
    C('spades', 3, 0),
    C('clubs', 7, 0), C('diamonds', 7, 0),
    C('joker', 16, 0),
  ];
  const play = decideBotPlay({
    seat: 0,
    difficulty: 'hard',
    hand,
    levelRank: 2,
    lastCombo: null,
    lastComboSeat: null,
    seatCardCounts: { 0: 4, 1: 1, 2: 1, 3: 8 }, // 下家(1)剩1张！
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
    playedCards: [],
  });
  assert.ok(
    !(play.type === 'single' && play.primaryRank <= 12),
    `下家剩1张绝不能出小单！实际出了 ${play.label}`
  );
});

test('队友报单且下家牌多：精准送最小单牌助队友走牌', () => {
  const hand = [
    C('spades', 3, 0),
    C('clubs', 8, 0), C('diamonds', 8, 0),
    C('spades', 13, 0), C('clubs', 13, 0), C('diamonds', 13, 0),
  ];
  const play = decideBotPlay({
    seat: 0,
    difficulty: 'hard',
    hand,
    levelRank: 2,
    lastCombo: null,
    lastComboSeat: null,
    seatCardCounts: { 0: 6, 1: 9, 2: 1, 3: 10 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
    playedCards: [],
  });
  assert.strictEqual(play.type, 'single');
  assert.strictEqual(play.cards[0].rank, 3, `队友剩1张应送3，实际出了 ${play.label}`);
});

test('队友已控大牌时，AI坚决让牌不抢队友牌权，且智能推荐提示先不出', () => {
  const hand = [
    C('joker', 16, 0),
    C('spades', 5, 0), C('clubs', 5, 0),
    C('diamonds', 8, 0), C('spades', 9, 0), C('clubs', 10, 0),
  ];
  const matePlay = evaluateCombo([C('spades', 14, 0)], 2); // 队友出A
  const botPlay = decideBotPlay({
    seat: 0,
    difficulty: 'hard',
    hand,
    levelRank: 2,
    lastCombo: matePlay,
    lastComboSeat: 2, // 队友
    seatCardCounts: { 0: hand.length, 1: 9, 2: 7, 3: 10 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
    playedCards: [],
  });
  assert.strictEqual(botPlay, null, `队友出A控场应过牌，实际出了 ${botPlay && botPlay.label}`);

  const hints = getSmartHints({
    seat: 0,
    hand,
    levelRank: 2,
    lastCombo: matePlay,
    lastComboSeat: 2,
    seatCardCounts: { 0: hand.length, 1: 9, 2: 7, 3: 10 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
  });
  assert.ok(hints.length > 0 && hints[0].preferPass === true, '推荐应标明建议先不出');
});

test('出牌对手牌还很多(14张)但另一对手剩2张时，不胡乱炸弹打14张对手的小单', () => {
  const hand = [
    C('spades', 6, 0), C('clubs', 6, 0), C('diamonds', 6, 0), C('hearts', 6, 0), // 4炸6
    C('spades', 11, 0), C('clubs', 12, 0),
    C('diamonds', 4, 0), C('spades', 5, 0),
  ];
  const oppPlay = evaluateCombo([C('spades', 13, 0)], 2); // 上家(3, 剩14张)出K
  const botPlay = decideBotPlay({
    seat: 0,
    difficulty: 'hard',
    hand,
    levelRank: 2,
    lastCombo: oppPlay,
    lastComboSeat: 3, // 出牌的是上家(14张)
    seatCardCounts: { 0: hand.length, 1: 6, 2: 9, 3: 14 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
    playedCards: [],
  });
  assert.strictEqual(botPlay, null, `对手还剩14张不应浪费4炸压单K，实际出了 ${botPlay && botPlay.label}`);
});

test('出牌对手只剩2张且打出大牌时，果断炸弹拦截', () => {
  const hand = [
    C('spades', 6, 0), C('clubs', 6, 0), C('diamonds', 6, 0), C('hearts', 6, 0), // 4炸6
    C('spades', 4, 0), C('clubs', 5, 0),
  ];
  const oppPlay = evaluateCombo([C('spades', 14, 0), C('clubs', 14, 0)], 2); // 对手(3)剩2张出对A
  const botPlay = decideBotPlay({
    seat: 0,
    difficulty: 'hard',
    hand,
    levelRank: 2,
    lastCombo: oppPlay,
    lastComboSeat: 3,
    seatCardCounts: { 0: hand.length, 1: 9, 2: 9, 3: 2 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
    playedCards: [],
  });
  assert.ok(botPlay && botPlay.bombTier === 4, `对手剩2张出对A应果断炸弹拦截，实际: ${botPlay && botPlay.label}`);
});

console.log('[4. 大师AI vs 初级AI 实战对抗 & 性能基准 (40局)]');

function simulateRound(redDiff, blueDiff, levelRank = 2) {
  const deck = shuffleCards(createGuandanDeck());
  const hands = {
    0: deck.slice(0, 27),
    1: deck.slice(27, 54),
    2: deck.slice(54, 81),
    3: deck.slice(81, 108),
  };
  const diffs = { 0: redDiff, 1: blueDiff, 2: redDiff, 3: blueDiff };
  const finished = { 0: false, 1: false, 2: false, 3: false };
  const finishOrder = [];
  const playedCards = [];
  const trickHistory = [];
  let currentTurn = Math.floor(Math.random() * 4);
  let lastCombo = null;
  let lastComboSeat = null;
  let passCount = 0;
  let hardDecisionMs = 0;
  let hardDecisions = 0;
  let safety = 0;

  while (safety++ < 500) {
    const isLeading = lastCombo === null || lastComboSeat === currentTurn;
    const seatCardCounts = {
      0: hands[0].length,
      1: hands[1].length,
      2: hands[2].length,
      3: hands[3].length,
    };
    const t0 = performance.now();
    const chosen = decideBotPlay({
      seat: currentTurn,
      difficulty: diffs[currentTurn],
      hand: hands[currentTurn],
      levelRank,
      lastCombo: isLeading ? null : lastCombo,
      lastComboSeat: isLeading ? null : lastComboSeat,
      seatCardCounts,
      seatFinished: finished,
      playedCards,
      finishOrder,
      trickHistory,
    });
    if (diffs[currentTurn] === 'hard') {
      hardDecisionMs += performance.now() - t0;
      hardDecisions++;
    }

    if (chosen) {
      assert.ok(isLeading || canBeat(chosen, lastCombo), `非法出牌: ${chosen.label}`);
      const ids = new Set(chosen.cards.map((c) => c.id));
      hands[currentTurn] = hands[currentTurn].filter((c) => !ids.has(c.id));
      playedCards.push(...chosen.cards);
      trickHistory.push({
        seat: currentTurn,
        type: 'play',
        comboType: chosen.type,
        primaryRank: chosen.primaryRank,
        bombTier: chosen.bombTier,
        cardCount: chosen.cards.length,
      });
      if (trickHistory.length > 48) trickHistory.shift();
      lastCombo = chosen;
      lastComboSeat = currentTurn;
      passCount = 0;
      if (hands[currentTurn].length === 0) {
        finished[currentTurn] = true;
        finishOrder.push(currentTurn);
        const redF = finishOrder.filter((s) => getSeatTeam(s) === 'red').length;
        const blueF = finishOrder.filter((s) => getSeatTeam(s) === 'blue').length;
        if (redF === 2 || blueF === 2 || finishOrder.length >= 3) break;
      }
      for (let step = 1; step <= 4; step++) {
        const nxt = (currentTurn + step) % 4;
        if (!finished[nxt]) {
          currentTurn = nxt;
          break;
        }
      }
    } else {
      assert.ok(!isLeading, '有出牌权时不允许过牌');
      passCount++;
      trickHistory.push({ seat: currentTurn, type: 'pass' });
      if (trickHistory.length > 48) trickHistory.shift();
      const activeSeats = [0, 1, 2, 3].filter((s) => !finished[s]);
      const leaderFinished = lastComboSeat !== null && finished[lastComboSeat];
      const reqPasses = leaderFinished ? activeSeats.length : activeSeats.length - 1;
      if (passCount >= reqPasses) {
        if (leaderFinished && lastComboSeat !== null) {
          const mate = getTeammateSeat(lastComboSeat);
          currentTurn = !finished[mate]
            ? mate
            : [1, 2, 3, 4].map((d) => (lastComboSeat + d) % 4).find((s) => !finished[s]);
        } else {
          currentTurn = lastComboSeat;
        }
        lastCombo = null;
        lastComboSeat = null;
        passCount = 0;
      } else {
        for (let step = 1; step <= 4; step++) {
          const nxt = (currentTurn + step) % 4;
          if (!finished[nxt]) {
            currentTurn = nxt;
            break;
          }
        }
      }
    }
  }

  const rem = [0, 1, 2, 3]
    .filter((s) => !finishOrder.includes(s))
    .sort((a, b) => hands[a].length - hands[b].length);
  finishOrder.push(...rem);

  const winTeam = getSeatTeam(finishOrder[0]);
  const matePos = finishOrder.indexOf(getTeammateSeat(finishOrder[0])) + 1;
  const delta = matePos === 2 ? 3 : matePos === 3 ? 2 : 1;
  return { winTeam, delta, hardDecisionMs, hardDecisions };
}

let redWins = 0;
let redLevels = 0;
let blueLevels = 0;
let totalHardMs = 0;
let totalHardMoves = 0;
const ROUNDS = 40;

for (let i = 0; i < ROUNDS; i++) {
  const res = simulateRound('hard', 'easy', (i % 13) + 2);
  if (res.winTeam === 'red') {
    redWins++;
    redLevels += res.delta;
  } else {
    blueLevels += res.delta;
  }
  totalHardMs += res.hardDecisionMs;
  totalHardMoves += res.hardDecisions;
}

const avgMs = totalHardMs / Math.max(1, totalHardMoves);
console.log(
  `  ✓ 大师(红队) vs 初级(蓝队) ${ROUNDS}局: 胜场 ${redWins}/${ROUNDS} (${Math.round((redWins / ROUNDS) * 100)}%), 升级分 ${redLevels} vs ${blueLevels}, 大师平均决策耗时 ${avgMs.toFixed(2)}ms`
);
assert.ok(redWins >= ROUNDS * 0.55, `大师AI应对初级AI保持明显优势，实际仅赢 ${redWins}/${ROUNDS}`);
assert.ok(avgMs < 25, `大师AI单步决策应 < 25ms，实际 ${avgMs.toFixed(2)}ms`);

// Also test Smart Hints latency on 20 fresh 27-card hands
let hintTotalMs = 0;
for (let i = 0; i < 20; i++) {
  const deck = shuffleCards(createGuandanDeck());
  const hand = deck.slice(0, 27);
  const t0 = performance.now();
  const hints = getSmartHints({
    seat: 0,
    hand,
    levelRank: 2,
    lastCombo: null,
    lastComboSeat: null,
    seatCardCounts: { 0: 27, 1: 27, 2: 27, 3: 27 },
    seatFinished: { 0: false, 1: false, 2: false, 3: false },
  });
  hintTotalMs += performance.now() - t0;
  assert.ok(hints.length > 0, '开局27张牌必须给出有效推荐');
}
console.log(`  ✓ 27张满手牌智能推荐平均耗时: ${(hintTotalMs / 20).toFixed(2)}ms`);
assert.ok(hintTotalMs / 20 < 40, `27张满手推荐耗时偏慢: ${(hintTotalMs / 20).toFixed(2)}ms`);

console.log(`ALL ${passed + 2} GRANDMASTER ALGORITHM TESTS PASSED!`);
