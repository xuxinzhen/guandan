import type { Card, HandCombo, Suit } from './types.ts';
import {
  evaluateCombo,
  getCardPower,
  getRankPower,
  isWildcard,
} from './guandanRules.ts';

/**
 * Grandmaster Global Optimal Guandan Hand Partition Solver:
 * Uses structured diversity beam search + LRU memoization over:
 *   - Optimal 逢人配 (wildcard) ROI (同花顺, 6+/5/4炸升级, 钢板, 三连对, 顺子, 三带二, 保留级牌控场)
 *   - Non-overlapping bombs & straight flushes (competing Straight Flush vs 4/5 Bomb resolved globally)
 *   - Double-straights (双顺) & overlapping multi-card shedding structures (钢板/三连对/顺子/三带二)
 *   - Protects high control pairs (对A/对级牌/对王) from being wasted as cheap full-house kickers early
 *
 * Shared by:
 *   1. Smart Hand Grouping (handGrouping.ts)
 *   2. Grandmaster Bot AI (botAI.ts)
 *   3. Tactical Smart Hints (getSmartHints in botAI.ts)
 */

const NORMAL_SUITS: Suit[] = ['hearts', 'spades', 'diamonds', 'clubs'];

const STRAIGHT_SEQS: number[][] = [
  [10, 11, 12, 13, 14],
  [9, 10, 11, 12, 13],
  [8, 9, 10, 11, 12],
  [7, 8, 9, 10, 11],
  [6, 7, 8, 9, 10],
  [5, 6, 7, 8, 9],
  [4, 5, 6, 7, 8],
  [3, 4, 5, 6, 7],
  [2, 3, 4, 5, 6],
  [14, 2, 3, 4, 5],
];

const TUBE_SEQS: number[][] = [
  [12, 13, 14],
  [11, 12, 13],
  [10, 11, 12],
  [9, 10, 11],
  [8, 9, 10],
  [7, 8, 9],
  [6, 7, 8],
  [5, 6, 7],
  [4, 5, 6],
  [3, 4, 5],
  [2, 3, 4],
  [14, 2, 3],
];

const PLATE_SEQS: number[][] = [
  [13, 14],
  [12, 13],
  [11, 12],
  [10, 11],
  [9, 10],
  [8, 9],
  [7, 8],
  [6, 7],
  [5, 6],
  [4, 5],
  [3, 4],
  [2, 3],
  [14, 2],
];

export interface OptimalHandSolution {
  /** All extracted optimal combos (bombs first, then multi-card combos, then triples/pairs/singles) */
  combos: HandCombo[];
  /** Extracted bombs & straight flushes (sorted strongest first) */
  bombs: HandCombo[];
  /** Extracted non-bomb multi-card combos (钢板/三连对/顺子/三带二) */
  multiCombos: HandCombo[];
  /** Remaining triples, pairs, singles */
  tailCombos: HandCombo[];
  /** True minimum number of turns required to empty the hand */
  turns: number;
  /** Aggregate bomb power score (4炸~36, 5炸~55, 同花顺~70, 6炸~82, 天王炸=120) */
  bombValue: number;
  /** Number of isolated weak singles (power <= 10) */
  weakSingles: number;
  /** High-card control strength (Jokers, Level cards, Aces, Bombs) */
  controlScore: number;
  /** Composite global hand quality score (higher is strictly better) */
  score: number;
  /** Card IDs belonging to bombs / straight flushes in the optimal solution */
  bombCardIds: Set<string>;
  /** Card IDs belonging to optimal multi-card combos (顺子/三连对/钢板/三带二) */
  multiCardIds: Set<string>;
}

interface BranchMove {
  combos: HandCombo[];
  cards: Card[];
  category: 'sf' | 'bomb' | 'plate' | 'tube' | 'straight';
  priority: number;
}

// Fast bounded LRU cache for repeated sub-hand solves across candidate evaluation & UI grouping
const SOLUTION_CACHE = new Map<string, OptimalHandSolution>();
const MAX_CACHE_ENTRIES = 2400;

function makeCacheKey(hand: Card[], levelRank: number, bombsOnly: boolean): string {
  const ids = hand.map((c) => c.id).sort();
  return `${levelRank}:${bombsOnly ? 'b' : 'a'}:${ids.join(',')}`;
}

function getCachedSolution(key: string): OptimalHandSolution | undefined {
  const hit = SOLUTION_CACHE.get(key);
  if (!hit) return undefined;
  // Refresh LRU recency
  SOLUTION_CACHE.delete(key);
  SOLUTION_CACHE.set(key, hit);
  return hit;
}

function setCachedSolution(key: string, sol: OptimalHandSolution): void {
  if (SOLUTION_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = SOLUTION_CACHE.keys().next().value;
    if (oldest !== undefined) SOLUTION_CACHE.delete(oldest);
  }
  SOLUTION_CACHE.set(key, sol);
}

function removeByIds(cards: Card[], used: Card[]): Card[] {
  const s = new Set(used.map((c) => c.id));
  return cards.filter((c) => !s.has(c.id));
}

function countWilds(cards: Card[], levelRank: number): number {
  let n = 0;
  for (const c of cards) {
    if (isWildcard(c, levelRank)) n++;
  }
  return n;
}

/**
 * True Guandan bomb valuation accounting for 逢人配 (wildcard) opportunity cost:
 * - Natural bombs and 1-wild upgrades (3->4, 4->5, 5->6, 同花顺) have massive ROI.
 * - Burning TWO wildcards to turn a low pair (2..10) into a tiny 4-bomb is heavily penalized
 *   because two 红桃级牌 have far higher utility as 对级牌 / 同花顺 / 5+炸升级!
 */
function bombScore(combo: HandCombo, levelRank: number): number {
  const w = countWilds(combo.cards, levelRank);
  if (combo.type === 'four_jokers') return 122;
  if (combo.type === 'straight_flush') {
    const base = 70 + combo.primaryRank * 0.5;
    return base - w * 3.5;
  }
  if (combo.type === 'bomb') {
    const n = combo.cards.length;
    if (n === 4) {
      let base = 36 + combo.primaryRank * 0.55;
      if (w === 1) {
        base -= combo.primaryRank <= 9 ? 5.5 : 2.5;
      } else if (w >= 2) {
        // Never eagerly waste BOTH 红桃级牌 on a weak low 4-bomb!
        if (combo.primaryRank <= 10) base -= 26;
        else if (combo.primaryRank <= 13) base -= 15;
        else base -= 6;
      }
      return base;
    }
    if (n === 5) {
      return 55 + combo.primaryRank * 0.55 - w * 2.2;
    }
    if (n === 6) {
      return 82 + combo.primaryRank * 0.55 - w * 1.5;
    }
    return 98 + (n - 7) * 16 + combo.primaryRank * 0.55 - w * 1.2;
  }
  return 0;
}

function groupNormalsByRank(cards: Card[], levelRank: number): { wilds: Card[]; byRank: Map<number, Card[]> } {
  const wilds: Card[] = [];
  const byRank = new Map<number, Card[]>();
  for (const c of cards) {
    if (isWildcard(c, levelRank)) {
      wilds.push(c);
    } else {
      const list = byRank.get(c.rank) ?? [];
      list.push(c);
      byRank.set(c.rank, list);
    }
  }
  return { wilds, byRank };
}

/**
 * Evaluates a finished tail (no more multi-card extractions) into Triples + Pairs (-> Full Houses) + Singles
 * using leftover wildcards with true Guandan discipline:
 * - Saves high control pairs (对A, 对级牌, 对王) from being sacrificed as cheap Full House kickers early
 * - Uses leftover wildcards only when they genuinely compress turns or rescue weak singles in endgame
 */
function finishTail(
  pool: Card[],
  levelRank: number
): { tailCombos: HandCombo[]; fullHouses: HandCombo[]; weakSingles: number; controlScore: number } {
  const { wilds, byRank } = groupNormalsByRank(pool, levelRank);
  const remWilds = [...wilds];

  const triples: Card[][] = [];
  const pairs: Card[][] = [];
  const singles: Card[][] = [];

  const ranksAsc = Array.from(byRank.keys()).sort(
    (a, b) => getRankPower(a, levelRank) - getRankPower(b, levelRank)
  );

  for (const r of ranksAsc) {
    const list = byRank.get(r)!;
    if (list.length === 3 && r < 15) {
      triples.push([...list]);
    } else if (list.length === 2) {
      pairs.push([...list]);
    } else if (list.length === 1) {
      singles.push([...list]);
    } else if (list.length >= 4 && r < 15) {
      triples.push([...list]);
    }
  }

  // Optimal leftover wildcard assignment in tail:
  while (remWilds.length > 0) {
    const nonJokerSingles = singles.filter((s) => s[0].rank < 15);
    const nonJokerPairs = pairs.filter((p) => p[0].rank < 15);
    const smallNonJokerPairs = nonJokerPairs.filter((p) => getCardPower(p[0], levelRank) <= 13);

    if (triples.length > pairs.length && nonJokerSingles.length > 0) {
      // Pair the lowest weak single to attach to a lone triple (-1 turn & removes weak single!)
      const lowest = nonJokerSingles[0];
      if (getCardPower(lowest[0], levelRank) <= 12 || pool.length <= 8) {
        const idx = singles.indexOf(lowest);
        singles.splice(idx, 1);
        pairs.push([lowest[0], remWilds.pop()!]);
        continue;
      }
    }

    if (nonJokerPairs.length >= 2 && triples.length === 0) {
      // Upgrade a mid/high non-joker pair (preferring <= A, never wasting a pair of level cards if another exists)
      // so it carries the lowest pair as a Full House (-1 turn!)
      const carrierPool = smallNonJokerPairs.length >= 2 ? smallNonJokerPairs : nonJokerPairs;
      const highPair = carrierPool[carrierPool.length - 1];
      const lowPair = nonJokerPairs[0];
      if (highPair !== lowPair && getCardPower(lowPair[0], levelRank) <= 12) {
        const idx = pairs.indexOf(highPair);
        pairs.splice(idx, 1);
        triples.push([...highPair, remWilds.pop()!]);
        continue;
      }
    }

    if (remWilds.length === 2) {
      // Two leftover wildcards are strongest kept together as 对级牌 (trump control pair)
      pairs.push([remWilds.pop()!, remWilds.pop()!]);
      continue;
    }

    if (
      nonJokerSingles.length > 0 &&
      pool.length <= 6 &&
      getCardPower(nonJokerSingles[0][0], levelRank) <= 11
    ) {
      // Endgame single rescue: pair a weak single to cut turns
      const target = nonJokerSingles[0];
      const idx = singles.indexOf(target);
      singles.splice(idx, 1);
      pairs.push([target[0], remWilds.pop()!]);
      continue;
    }

    // Keep single leftover wildcard as a flexible trump card (power 15 + wild control bonus)
    singles.push([remWilds.pop()!]);
  }

  // Match triples with lowest non-joker pairs to form Full Houses (三带二)
  const fullHouses: HandCombo[] = [];
  const remainingTriples: Card[][] = [];
  const usedPairIndices = new Set<number>();

  triples.sort((a, b) => getCardPower(a[0], levelRank) - getCardPower(b[0], levelRank));
  pairs.sort((a, b) => getCardPower(a[0], levelRank) - getCardPower(b[0], levelRank));

  for (const tri of triples) {
    if (tri.length >= 4) {
      remainingTriples.push(tri);
      continue;
    }
    const triPower = getCardPower(tri[0], levelRank);
    let matchedIdx = -1;
    for (let i = 0; i < pairs.length; i++) {
      if (usedPairIndices.has(i)) continue;
      const p = pairs[i];
      if (p[0].suit === 'joker') continue; // Jokers cannot be Full House kickers in Guandan
      const pPower = getCardPower(p[0], levelRank);
      // Protect 对级牌 early/midgame
      if (pPower >= 15 && pool.length > 7) continue;
      // Protect 对A from being wasted as a cheap kicker for a weak triple early/midgame
      if (pPower === 14 && triPower <= 10 && pool.length > 9) continue;
      matchedIdx = i;
      break;
    }
    if (matchedIdx !== -1) {
      usedPairIndices.add(matchedIdx);
      const combo = evaluateCombo([...tri, ...pairs[matchedIdx]], levelRank);
      if (combo) fullHouses.push(combo);
      else remainingTriples.push(tri);
    } else {
      remainingTriples.push(tri);
    }
  }

  const tailCombos: HandCombo[] = [];
  let weakSingles = 0;
  let controlScore = 0;

  for (const tri of remainingTriples) {
    const combo = evaluateCombo(tri, levelRank);
    if (combo) {
      tailCombos.push(combo);
      if (combo.primaryRank >= 15) controlScore += 12;
      else if (combo.primaryRank === 14) controlScore += 6;
    }
  }
  for (let i = 0; i < pairs.length; i++) {
    if (usedPairIndices.has(i)) continue;
    const combo = evaluateCombo(pairs[i], levelRank);
    if (combo) {
      tailCombos.push(combo);
      const wInPair = countWilds(pairs[i], levelRank);
      if (wInPair === 2) controlScore += 22; // Pair of 逢人配!
      else if (combo.primaryRank === 17) controlScore += 20; // Pair of Big Jokers
      else if (combo.primaryRank === 16) controlScore += 15; // Pair of Small Jokers
      else if (combo.primaryRank === 15) controlScore += 11; // Pair of Level cards
      else if (combo.primaryRank === 14) controlScore += 5.5; // Pair of Aces
    }
  }
  for (const s of singles) {
    const combo = evaluateCombo(s, levelRank);
    if (combo) {
      tailCombos.push(combo);
      if (isWildcard(s[0], levelRank)) {
        controlScore += 19;
      } else if (combo.primaryRank === 17) {
        controlScore += 17; // Big Joker
      } else if (combo.primaryRank === 16) {
        controlScore += 12; // Small Joker
      } else if (combo.primaryRank === 15) {
        controlScore += 7.5; // Level card
      } else if (combo.primaryRank === 14) {
        controlScore += 3.8; // Ace
      } else if (combo.primaryRank <= 9) {
        weakSingles += 1;
      } else if (combo.primaryRank <= 11) {
        weakSingles += 0.45;
      }
    }
  }

  return { tailCombos, fullHouses, weakSingles, controlScore };
}

function buildSolution(
  bombs: HandCombo[],
  multiExtracted: HandCombo[],
  tailPool: Card[],
  levelRank: number
): OptimalHandSolution {
  const { tailCombos, fullHouses, weakSingles, controlScore: tailControl } = finishTail(
    tailPool,
    levelRank
  );

  // Move any leftover 4+ bombs from tail into bombs
  const finalBombs = [...bombs];
  const finalTail: HandCombo[] = [];
  for (const c of tailCombos) {
    if (c.bombTier > 0) finalBombs.push(c);
    else finalTail.push(c);
  }

  // Sort bombs strongest first: 天王炸 -> 6+炸 -> 同花顺 -> 5炸 -> 4炸
  finalBombs.sort((a, b) => {
    if (a.bombTier !== b.bombTier) return b.bombTier - a.bombTier;
    return b.primaryRank - a.primaryRank;
  });

  const multiCombos = [...multiExtracted, ...fullHouses];
  const turns = finalBombs.length + multiCombos.length + finalTail.length;

  let bombValue = 0;
  let controlScore = tailControl;
  const bombCardIds = new Set<string>();
  for (const b of finalBombs) {
    const bv = bombScore(b, levelRank);
    bombValue += bv;
    controlScore += Math.max(0, bv) * 0.52;
    for (const c of b.cards) bombCardIds.add(c.id);
  }

  const multiCardIds = new Set<string>();
  let multiBonus = 0;
  for (const m of multiCombos) {
    for (const c of m.cards) multiCardIds.add(c.id);
    const wUsed = countWilds(m.cards, levelRank);
    // Reward clean multi-card shedding structures; slight cost for spending wildcards on non-bomb combos
    if (m.type === 'plate') {
      multiBonus += 11 + (m.primaryRank >= 12 ? 3 : 0) - wUsed * 7;
    } else if (m.type === 'tube') {
      multiBonus += 10 + (m.primaryRank >= 12 ? 2.5 : 0) - wUsed * 7;
    } else if (m.type === 'straight') {
      multiBonus += 8 + (m.primaryRank >= 13 ? 2.5 : 0) - wUsed * 8;
    } else if (m.type === 'full_house') {
      multiBonus += 6.5 + (m.primaryRank >= 13 ? 2 : 0) - wUsed * 6;
    }
  }

  // Penalty for low pairs / low triples sitting unattached in tail
  let lowTailPenalty = 0;
  for (const t of finalTail) {
    if (t.type === 'pair' && t.primaryRank <= 7) lowTailPenalty += 3.8;
    if (t.type === 'triple' && t.primaryRank <= 7) lowTailPenalty += 3.2;
  }

  // Composite global score:
  // Fewer turns is king (-25 per turn), true bombs are huge (+bombValue), isolated weak singles hurt (-8 each)
  const score =
    -turns * 25 +
    bombValue +
    multiBonus +
    controlScore * 0.56 -
    weakSingles * 8.0 -
    lowTailPenalty;

  return {
    combos: [...finalBombs, ...multiCombos, ...finalTail],
    bombs: finalBombs,
    multiCombos,
    tailCombos: finalTail,
    turns,
    bombValue,
    weakSingles,
    controlScore,
    score,
    bombCardIds,
    multiCardIds,
  };
}

/**
 * Generates diverse high-value candidate extractions from `pool`:
 * - Straight Flushes (natural & 1-2 wildcards)
 * - Rank Bombs (natural 4+ & smart wildcard upgrades)
 * - Plates (钢板, natural / 1 wild / 2 wilds in small endgame pools)
 * - Tubes (三连对, natural / 1 wild / 2 wilds in small endgame pools)
 * - Double Straights (双顺: 2 identical straights extracted together so 5 pairs -> 2 turns immediately!)
 * - Single Straights (natural & 1-wildcard, including pair-assisted straights)
 *
 * Uses per-category diversity quotas so wildcard bomb permutations NEVER crowd out plates/tubes/straights!
 */
function generateBranchMoves(pool: Card[], levelRank: number, allowMulti: boolean): BranchMove[] {
  const { wilds, byRank } = groupNormalsByRank(pool, levelRank);
  const sfMoves: BranchMove[] = [];
  const bombMoves: BranchMove[] = [];
  const plateMoves: BranchMove[] = [];
  const tubeMoves: BranchMove[] = [];
  const straightMoves: BranchMove[] = [];
  const seen = new Set<string>();

  const pushSingle = (
    bucket: BranchMove[],
    cards: Card[],
    tag: string,
    category: BranchMove['category'],
    priority: number
  ) => {
    if (seen.has(tag)) return;
    const combo = evaluateCombo(cards, levelRank);
    if (!combo) return;
    seen.add(tag);
    bucket.push({ combos: [combo], cards: combo.cards, category, priority });
  };

  // 1. Straight Flushes (同花顺)
  for (const suit of NORMAL_SUITS) {
    const suitByRank = new Map<number, Card>();
    for (const c of pool) {
      if (c.suit === suit && !isWildcard(c, levelRank) && !suitByRank.has(c.rank)) {
        suitByRank.set(c.rank, c);
      }
    }
    for (const seq of STRAIGHT_SEQS) {
      const picked: Card[] = [];
      let missing = 0;
      for (const r of seq) {
        const m = suitByRank.get(r);
        if (m) picked.push(m);
        else missing++;
      }
      if (missing <= wilds.length) {
        const cards = [...picked, ...wilds.slice(0, missing)];
        const high = seq[4] === 5 && seq[0] === 14 ? 5 : seq[4];
        pushSingle(
          sfMoves,
          cards,
          `sf_${suit}_${seq[0]}_w${missing}`,
          'sf',
          74 + high * 0.5 - missing * 6
        );
      }
    }
  }

  // 2. Rank Bombs (natural 4+ & wildcard-upgraded)
  for (const [r, list] of byRank.entries()) {
    if (r >= 15) continue;
    const p = getRankPower(r, levelRank);
    if (list.length >= 4) {
      pushSingle(
        bombMoves,
        list,
        `b_${r}_n${list.length}_w0`,
        'bomb',
        list.length * 16 + p * 0.6
      );
      for (let w = 1; w <= wilds.length; w++) {
        pushSingle(
          bombMoves,
          [...list, ...wilds.slice(0, w)],
          `b_${r}_n${list.length}_w${w}`,
          'bomb',
          (list.length + w) * 16 + p * 0.6 - w * 3
        );
      }
    } else if (list.length + wilds.length >= 4) {
      const need = 4 - list.length;
      // Skip 2-wild low 4-bombs unless pool is tiny (endgame)
      if (need === 2 && p <= 10 && pool.length > 7) {
        // Still allow if upgrading to 5? No, list.length === 2 can at most reach 4 with 2 wilds.
      } else {
        pushSingle(
          bombMoves,
          [...list, ...wilds.slice(0, need)],
          `b_${r}_n${list.length}_w${need}`,
          'bomb',
          4 * 15 + p * 0.6 - need * 8
        );
      }
      if (need + 1 <= wilds.length) {
        pushSingle(
          bombMoves,
          [...list, ...wilds.slice(0, need + 1)],
          `b_${r}_n${list.length}_w${need + 1}`,
          'bomb',
          5 * 16 + p * 0.6 - (need + 1) * 4
        );
      }
    }
  }

  if (!allowMulti) {
    sfMoves.sort((a, b) => b.priority - a.priority);
    bombMoves.sort((a, b) => b.priority - a.priority);
    return [...sfMoves.slice(0, 6), ...bombMoves.slice(0, 8)];
  }

  const maxWildForMulti = pool.length <= 9 ? Math.min(2, wilds.length) : Math.min(1, wilds.length);

  // 3. Plates (钢板: 2 consecutive triples)
  for (const seq of PLATE_SEQS) {
    const a = byRank.get(seq[0]) ?? [];
    const b = byRank.get(seq[1]) ?? [];
    if (a.length >= 4 || b.length >= 4) continue;
    const takeA = Math.min(3, a.length);
    const takeB = Math.min(3, b.length);
    const missing = 6 - (takeA + takeB);
    if (missing <= maxWildForMulti && takeA >= 1 && takeB >= 1 && takeA + takeB >= 4) {
      const cards = [...a.slice(0, takeA), ...b.slice(0, takeB), ...wilds.slice(0, missing)];
      pushSingle(
        plateMoves,
        cards,
        `pl_${seq[0]}_w${missing}`,
        'plate',
        44 - missing * 11 + (takeA === 3 ? 4 : 0) + (takeB === 3 ? 4 : 0)
      );
    }
  }

  // 4. Tubes (三连对: 3 consecutive pairs)
  for (const seq of TUBE_SEQS) {
    const lists = seq.map((r) => byRank.get(r) ?? []);
    if (lists.some((l) => l.length >= 4)) continue;
    const picked: Card[] = [];
    let missing = 0;
    let exactPairs = 0;
    for (const l of lists) {
      const t = Math.min(2, l.length);
      picked.push(...l.slice(0, t));
      missing += 2 - t;
      if (l.length === 2) exactPairs++;
    }
    if (missing <= maxWildForMulti && picked.length >= 4) {
      pushSingle(
        tubeMoves,
        [...picked, ...wilds.slice(0, missing)],
        `tb_${seq[0]}_w${missing}`,
        'tube',
        40 - missing * 10 + exactPairs * 4
      );
    }
  }

  // 5. Double Straights (双顺: 2 identical natural straights from 2-deck pairs/triples!)
  // Solves e.g. 4,4,5,5,6,6,7,7,8,8 in 1 step -> 2 turns instead of 5 pairs!
  for (const seq of STRAIGHT_SEQS) {
    const lists = seq.map((r) => byRank.get(r) ?? []);
    if (lists.some((l) => l.length < 2 || l.length >= 4)) continue;
    const s1Cards = lists.map((l) => l[0]);
    const s2Cards = lists.map((l) => l[1]);
    const c1 = evaluateCombo(s1Cards, levelRank);
    const c2 = evaluateCombo(s2Cards, levelRank);
    if (c1 && c2 && c1.bombTier === 0 && c2.bombTier === 0) {
      const tag = `dst_${seq[0]}`;
      if (!seen.has(tag)) {
        seen.add(tag);
        const exactPairHits = lists.filter((l) => l.length === 2).length;
        straightMoves.push({
          combos: [c1, c2],
          cards: [...s1Cards, ...s2Cards],
          category: 'straight',
          priority: 52 + exactPairHits * 4,
        });
      }
    }
  }

  // 6. Single Straights (顺子) — now also permits pair-assisted straights so overlapping straights are found!
  for (const seq of STRAIGHT_SEQS) {
    const lists = seq.map((r) => byRank.get(r) ?? []);
    if (lists.some((l) => l.length >= 4)) continue;
    const picked: Card[] = [];
    let missing = 0;
    let singletonHits = 0;
    let tripleHits = 0;
    for (const l of lists) {
      if (l.length >= 1) {
        picked.push(l[0]);
        if (l.length === 1) singletonHits++;
        else if (l.length === 3) tripleHits++;
      } else {
        missing++;
      }
    }
    if (missing === 0 && (singletonHits >= 1 || tripleHits <= 1)) {
      pushSingle(
        straightMoves,
        picked,
        `st_${seq[0]}_w0`,
        'straight',
        26 + singletonHits * 6 - tripleHits * 3
      );
    } else if (missing === 1 && wilds.length >= 1 && (singletonHits >= 2 || pool.length <= 7)) {
      pushSingle(
        straightMoves,
        [...picked, wilds[0]],
        `st_${seq[0]}_w1`,
        'straight',
        18 + singletonHits * 5
      );
    }
  }

  sfMoves.sort((a, b) => b.priority - a.priority);
  bombMoves.sort((a, b) => b.priority - a.priority);
  plateMoves.sort((a, b) => b.priority - a.priority);
  tubeMoves.sort((a, b) => b.priority - a.priority);
  straightMoves.sort((a, b) => b.priority - a.priority);

  // Category-balanced selection so bombs NEVER starve multi-card combos!
  return [
    ...sfMoves.slice(0, 4),
    ...bombMoves.slice(0, 5),
    ...plateMoves.slice(0, 3),
    ...tubeMoves.slice(0, 3),
    ...straightMoves.slice(0, 5),
  ];
}

/**
 * Globally solves the optimal Guandan hand partition using diversity-preserving beam search + LRU cache!
 */
export function solveOptimalHand(
  hand: Card[],
  levelRank: number,
  options?: { bombsOnly?: boolean; fast?: boolean }
): OptimalHandSolution {
  if (hand.length === 0) {
    return {
      combos: [],
      bombs: [],
      multiCombos: [],
      tailCombos: [],
      turns: 0,
      bombValue: 0,
      weakSingles: 0,
      controlScore: 120,
      score: 1600,
      bombCardIds: new Set(),
      multiCardIds: new Set(),
    };
  }

  const bombsOnly = Boolean(options?.bombsOnly);
  const fast = Boolean(options?.fast) && hand.length >= 14;
  const cacheKey = makeCacheKey(hand, levelRank, bombsOnly) + (fast ? ':f' : '');
  const cached = getCachedSolution(cacheKey);
  if (cached) return cached;

  // Fast 1-shot win check (entire hand is a single legal combo!)
  if (hand.length <= 10) {
    const whole = evaluateCombo(hand, levelRank);
    if (whole) {
      const isBomb = whole.bombTier > 0;
      const bv = isBomb ? bombScore(whole, levelRank) : 0;
      const ids = new Set(hand.map((c) => c.id));
      const sol: OptimalHandSolution = {
        combos: [whole],
        bombs: isBomb ? [whole] : [],
        multiCombos: !isBomb && hand.length >= 5 ? [whole] : [],
        tailCombos: !isBomb && hand.length < 5 ? [whole] : [],
        turns: 1,
        bombValue: bv,
        weakSingles: 0,
        controlScore: 42 + Math.max(0, bv),
        score: 62 + bv,
        bombCardIds: isBomb ? ids : new Set(),
        multiCardIds: !isBomb && hand.length >= 5 ? ids : new Set(),
      };
      setCachedSolution(cacheKey, sol);
      return sol;
    }
  }

  let initialPool = [...hand];
  const fixedBombs: HandCombo[] = [];

  // Always lock Four Jokers (天王炸) — strictly unbeatable and shares cards with nothing else
  const bigJ = initialPool.filter((c) => c.suit === 'joker' && c.rank === 16);
  const smallJ = initialPool.filter((c) => c.suit === 'joker' && c.rank === 15);
  if (bigJ.length === 2 && smallJ.length === 2) {
    const fj = evaluateCombo([...bigJ, ...smallJ], levelRank)!;
    fixedBombs.push(fj);
    initialPool = removeByIds(initialPool, fj.cards);
  }

  const allowMulti = !bombsOnly;

  interface SearchState {
    pool: Card[];
    bombs: HandCombo[];
    multis: HandCombo[];
    solution: OptimalHandSolution;
  }

  const baseSol = buildSolution(fixedBombs, [], initialPool, levelRank);
  let bestSol = baseSol;

  let frontier: SearchState[] = [
    {
      pool: initialPool,
      bombs: fixedBombs,
      multis: [],
      solution: baseSol,
    },
  ];

  // Diversity-preserving beam search (full mode: depth 7 / width 14; fast lookahead on >=14 cards: depth 4 / width 5)
  const MAX_DEPTH = fast ? 4 : 7;
  const BEAM_WIDTH = fast ? 5 : 14;
  const visitedSigs = new Set<string>();

  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth++) {
    const nextStates: SearchState[] = [];

    for (const st of frontier) {
      const rawMoves = generateBranchMoves(st.pool, levelRank, allowMulti);
      if (rawMoves.length === 0) continue;
      const moves = fast ? rawMoves.slice(0, 8) : rawMoves;

      for (const mv of moves) {
        const nextPool = removeByIds(st.pool, mv.cards);
        const nextBombs = [...st.bombs];
        const nextMultis = [...st.multis];
        for (const c of mv.combos) {
          if (c.bombTier > 0) nextBombs.push(c);
          else nextMultis.push(c);
        }

        const remSig =
          nextPool
            .map((c) => c.id)
            .sort()
            .join(',') +
          '|' +
          nextBombs.length +
          '|' +
          nextMultis.length;
        if (visitedSigs.has(remSig)) continue;
        visitedSigs.add(remSig);

        const sol = buildSolution(nextBombs, nextMultis, nextPool, levelRank);
        if (sol.score > bestSol.score) {
          bestSol = sol;
        }

        // Allow deeper 2-step discoveries (e.g., extracting 1st straight of an overlapping pair-straight)
        if (sol.score >= st.solution.score - (fast ? 24 : 32) && nextPool.length >= 4) {
          nextStates.push({
            pool: nextPool,
            bombs: nextBombs,
            multis: nextMultis,
            solution: sol,
          });
        }
      }
    }

    if (nextStates.length === 0) break;
    nextStates.sort((a, b) => b.solution.score - a.solution.score);
    frontier = nextStates.slice(0, BEAM_WIDTH);
  }

  setCachedSolution(cacheKey, bestSol);
  return bestSol;
}
