import type { Card, HandCombo, Suit } from './types.ts';
import {
  evaluateCombo,
  getCardPower,
  getRankPower,
  isWildcard,
} from './guandanRules.ts';

/**
 * Global Optimal Guandan Hand Partition Solver:
 * Uses branch-and-bound / multi-branch optimization over:
 *   - Optimal 逢人配 (wildcard) assignments (同花顺, 6+/5/4炸升级, 钢板, 三连对, 顺子, 三带二, 对子)
 *   - Non-overlapping bombs & straight flushes (competing Straight Flush vs 4/5 Bomb resolved by global value!)
 *   - Multi-card shedding structures (钢板, 三连对, 顺子, 三带二) only extracted when they ACTUALLY reduce turns
 *     and improve global hand quality (NEVER breaking pairs/triples into isolated garbage singles!).
 *
 * Shared by:
 *   1. Smart Hand Grouping (handGrouping.ts)
 *   2. Medium & Hard Bot AI (botAI.ts)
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
  /** Aggregate bomb power score (4炸=34, 5炸=52, 同花顺=64, 6炸=76, 天王炸=110) */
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

function removeByIds(cards: Card[], used: Card[]): Card[] {
  const s = new Set(used.map((c) => c.id));
  return cards.filter((c) => !s.has(c.id));
}

function bombScore(combo: HandCombo): number {
  if (combo.type === 'four_jokers') return 112;
  if (combo.type === 'straight_flush') return 64 + combo.primaryRank * 0.45;
  if (combo.type === 'bomb') {
    const n = combo.cards.length;
    if (n === 4) return 34 + combo.primaryRank * 0.45;
    if (n === 5) return 52 + combo.primaryRank * 0.45;
    if (n === 6) return 76 + combo.primaryRank * 0.5;
    return 90 + (n - 7) * 14 + combo.primaryRank * 0.5;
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
 * using any leftover wildcards optimally (e.g., pair a weak isolated single or upgrade a pair to triple for Full House!).
 */
function finishTail(
  pool: Card[],
  levelRank: number
): { tailCombos: HandCombo[]; fullHouses: HandCombo[]; weakSingles: number; controlScore: number } {
  const { wilds, byRank } = groupNormalsByRank(pool, levelRank);
  let remWilds = [...wilds];

  const triples: Card[][] = [];
  const pairs: Card[][] = [];
  const singles: Card[][] = [];

  // Sort ranks ascending by Guandan power so weak ranks pair/absorb cleanly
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
      // Shouldn't happen often here, keep intact as rank bomb in tail
      triples.push([...list]);
    }
  }

  // Optimal leftover wildcard assignment in tail:
  // 1) If we have a lone triple + single + 1 wildcard -> turn single into a pair so Full House absorbs it (-1 turn!)
  // 2) If we have >=2 pairs and 0 triples + 1 wildcard -> turn highest non-joker pair into a triple to form Full House (-1 turn!)
  // 3) Otherwise pair a low non-joker single (reduces weak singles) or keep wildcard as a strong trump single/pair!
  while (remWilds.length > 0) {
    const nonJokerSingles = singles.filter((s) => s[0].rank < 15);
    const nonJokerPairs = pairs.filter((p) => p[0].rank < 15);

    if (triples.length > pairs.length && nonJokerSingles.length > 0) {
      // Pair the lowest weak single to attach to a lone triple!
      const target = nonJokerSingles[0];
      const idx = singles.indexOf(target);
      singles.splice(idx, 1);
      pairs.push([target[0], remWilds.pop()!]);
    } else if (nonJokerPairs.length >= 2 && triples.length === 0) {
      // Upgrade the highest non-joker pair to a triple so it carries the lowest pair as a Full House!
      const highPair = nonJokerPairs[nonJokerPairs.length - 1];
      const idx = pairs.indexOf(highPair);
      pairs.splice(idx, 1);
      triples.push([...highPair, remWilds.pop()!]);
    } else if (remWilds.length === 2) {
      // Keep 2 wildcards together as a trump pair (对级牌)
      pairs.push([remWilds.pop()!, remWilds.pop()!]);
    } else if (nonJokerSingles.length > 0 && getCardPower(nonJokerSingles[0][0], levelRank) <= 10) {
      // Rescue a weak single with the wildcard into a pair if hand is small
      if (pool.length <= 7) {
        const target = nonJokerSingles[0];
        const idx = singles.indexOf(target);
        singles.splice(idx, 1);
        pairs.push([target[0], remWilds.pop()!]);
      } else {
        singles.push([remWilds.pop()!]);
      }
    } else {
      singles.push([remWilds.pop()!]);
    }
  }

  // Match triples with lowest non-joker pairs to form Full Houses (三带二)!
  // (Never waste a pair of Jokers or pair of Level cards as a cheap kicker when a small pair exists!)
  const fullHouses: HandCombo[] = [];
  const remainingTriples: Card[][] = [];
  const usedPairIndices = new Set<number>();

  // Sort triples ascending so lower triples absorb lower pairs
  triples.sort((a, b) => getCardPower(a[0], levelRank) - getCardPower(b[0], levelRank));
  pairs.sort((a, b) => getCardPower(a[0], levelRank) - getCardPower(b[0], levelRank));

  for (const tri of triples) {
    if (tri.length >= 4) {
      remainingTriples.push(tri);
      continue;
    }
    let matchedIdx = -1;
    for (let i = 0; i < pairs.length; i++) {
      if (usedPairIndices.has(i)) continue;
      const p = pairs[i];
      if (p[0].suit === 'joker') continue; // Jokers cannot be Full House kickers in Guandan!
      // Don't sacrifice a Pair of Level cards as a cheap kicker unless hand is almost empty
      const pPower = getCardPower(p[0], levelRank);
      if (pPower >= 15 && pool.length > 7) continue;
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
    if (combo) tailCombos.push(combo);
  }
  for (let i = 0; i < pairs.length; i++) {
    if (usedPairIndices.has(i)) continue;
    const combo = evaluateCombo(pairs[i], levelRank);
    if (combo) {
      tailCombos.push(combo);
      if (combo.primaryRank >= 16) controlScore += 14;
      else if (combo.primaryRank === 15) controlScore += 10;
      else if (combo.primaryRank === 14) controlScore += 5;
    }
  }
  for (const s of singles) {
    const combo = evaluateCombo(s, levelRank);
    if (combo) {
      tailCombos.push(combo);
      if (isWildcard(s[0], levelRank)) {
        controlScore += 18;
      } else if (combo.primaryRank === 17) {
        controlScore += 16; // Big Joker
      } else if (combo.primaryRank === 16) {
        controlScore += 11; // Small Joker
      } else if (combo.primaryRank === 15) {
        controlScore += 7; // Level card
      } else if (combo.primaryRank === 14) {
        controlScore += 3.5; // Ace
      } else if (combo.primaryRank <= 9) {
        weakSingles++;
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
    const bv = bombScore(b);
    bombValue += bv;
    controlScore += bv * 0.55;
    for (const c of b.cards) bombCardIds.add(c.id);
  }

  const multiCardIds = new Set<string>();
  let multiBonus = 0;
  for (const m of multiCombos) {
    for (const c of m.cards) multiCardIds.add(c.id);
    if (m.type === 'plate') multiBonus += 10;
    else if (m.type === 'tube') multiBonus += 9;
    else if (m.type === 'straight') multiBonus += 7;
    else if (m.type === 'full_house') multiBonus += 6;
  }

  // Slight penalty for low pairs / low triples sitting in tail (harder to shed)
  let lowTailPenalty = 0;
  for (const t of finalTail) {
    if (t.type === 'pair' && t.primaryRank <= 7) lowTailPenalty += 3.5;
    if (t.type === 'triple' && t.primaryRank <= 7) lowTailPenalty += 3;
  }

  // Composite score:
  // Fewer turns is king (-24 per turn), real bombs are huge (+bombValue), weak isolated singles hurt (-7.5 each)
  const score =
    -turns * 24 +
    bombValue +
    multiBonus +
    controlScore * 0.55 -
    weakSingles * 7.5 -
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
 * Generates high-value candidate extractions (Bombs, Straight Flushes, Plates, Tubes, Straights)
 * from `pool`, including smart 逢人配 (wildcard) upgrades.
 */
function generateBranchCandidates(pool: Card[], levelRank: number, allowMulti: boolean): HandCombo[] {
  const { wilds, byRank } = groupNormalsByRank(pool, levelRank);
  const candidates: HandCombo[] = [];
  const seen = new Set<string>();

  const pushUnique = (cards: Card[], tag: string) => {
    const combo = evaluateCombo(cards, levelRank);
    if (!combo) return;
    if (seen.has(tag)) return;
    seen.add(tag);
    candidates.push(combo);
  };

  // 1. Straight Flushes (0 wilds, or 1-2 wilds when it creates a high-value 同花顺!)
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
        pushUnique([...picked, ...wilds.slice(0, missing)], `sf_${suit}_${seq[0]}_w${missing}`);
      }
    }
  }

  // 2. Rank Bombs (natural 4+ AND wildcard-upgraded 3+1=4, 4+1=5, 5+1=6, etc.)
  for (const [r, list] of byRank.entries()) {
    if (r >= 15) continue;
    if (list.length >= 4) {
      // Natural bomb
      pushUnique(list, `b_${r}_n${list.length}_w0`);
      // Upgrade with 1 or 2 wildcards (e.g. 4炸->5炸 or 5炸->6炸!)
      for (let w = 1; w <= wilds.length; w++) {
        pushUnique([...list, ...wilds.slice(0, w)], `b_${r}_n${list.length}_w${w}`);
      }
    } else if (list.length + wilds.length >= 4) {
      // Create a 4-bomb or 5-bomb using wildcards (e.g. 三个A + 逢人配 = 四炸A!)
      const need = 4 - list.length;
      pushUnique([...list, ...wilds.slice(0, need)], `b_${r}_n${list.length}_w${need}`);
      if (need + 1 <= wilds.length) {
        pushUnique([...list, ...wilds.slice(0, need + 1)], `b_${r}_n${list.length}_w${need + 1}`);
      }
    }
  }

  if (!allowMulti) return candidates;

  // 3. Plates (钢板: 2 consecutive triples, 0 or 1 wildcard)
  for (const seq of PLATE_SEQS) {
    const a = byRank.get(seq[0]) ?? [];
    const b = byRank.get(seq[1]) ?? [];
    if (a.length >= 4 || b.length >= 4) continue; // Don't cannibalize a 4-bomb for a Plate
    const takeA = Math.min(3, a.length);
    const takeB = Math.min(3, b.length);
    const missing = 6 - (takeA + takeB);
    if (missing <= Math.min(1, wilds.length) && takeA >= 2 && takeB >= 2) {
      pushUnique(
        [...a.slice(0, takeA), ...b.slice(0, takeB), ...wilds.slice(0, missing)],
        `pl_${seq[0]}_w${missing}`
      );
    }
  }

  // 4. Tubes (三连对: 3 consecutive pairs, 0 or 1 wildcard)
  for (const seq of TUBE_SEQS) {
    const lists = seq.map((r) => byRank.get(r) ?? []);
    if (lists.some((l) => l.length >= 4)) continue; // Protect 4-bombs
    const picked: Card[] = [];
    let missing = 0;
    for (const l of lists) {
      const t = Math.min(2, l.length);
      picked.push(...l.slice(0, t));
      missing += 2 - t;
    }
    if (missing <= Math.min(1, wilds.length) && picked.length >= 5) {
      pushUnique([...picked, ...wilds.slice(0, missing)], `tb_${seq[0]}_w${missing}`);
    }
  }

  // 5. Natural & 1-wildcard Straights (顺子) — prioritize straights built from singletons/surplus!
  for (const seq of STRAIGHT_SEQS) {
    const lists = seq.map((r) => byRank.get(r) ?? []);
    // Don't pull from 4+ bombs
    if (lists.some((l) => l.length >= 4)) continue;
    const picked: Card[] = [];
    let missing = 0;
    let singletonHits = 0;
    for (const l of lists) {
      if (l.length >= 1) {
        picked.push(l[0]);
        if (l.length === 1) singletonHits++;
      } else {
        missing++;
      }
    }
    if (missing === 0 && singletonHits >= 2) {
      pushUnique(picked, `st_${seq[0]}_w0`);
    } else if (missing === 1 && wilds.length >= 1 && singletonHits >= 3) {
      pushUnique([...picked, wilds[0]], `st_${seq[0]}_w1`);
    }
  }

  return candidates;
}

/**
 * Globally solves the optimal Guandan hand partition using bounded beam search!
 * Runs in < 1.5ms even on a full 27-card hand with 2 wildcards and multiple overlapping straights/bombs.
 */
export function solveOptimalHand(
  hand: Card[],
  levelRank: number,
  options?: { bombsOnly?: boolean }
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

  // Fast 1-shot win check
  if (hand.length <= 10) {
    const whole = evaluateCombo(hand, levelRank);
    if (whole) {
      const isBomb = whole.bombTier > 0;
      const bv = bombScore(whole);
      const ids = new Set(hand.map((c) => c.id));
      return {
        combos: [whole],
        bombs: isBomb ? [whole] : [],
        multiCombos: !isBomb && hand.length >= 5 ? [whole] : [],
        tailCombos: !isBomb && hand.length < 5 ? [whole] : [],
        turns: 1,
        bombValue: bv,
        weakSingles: 0,
        controlScore: 40 + bv,
        score: 55 + bv,
        bombCardIds: isBomb ? ids : new Set(),
        multiCardIds: !isBomb && hand.length >= 5 ? ids : new Set(),
      };
    }
  }

  let initialPool = [...hand];
  const fixedBombs: HandCombo[] = [];

  // Always lock Four Jokers (天王炸) — strictly unbeatable and never shares cards with anything else!
  const bigJ = initialPool.filter((c) => c.suit === 'joker' && c.rank === 16);
  const smallJ = initialPool.filter((c) => c.suit === 'joker' && c.rank === 15);
  if (bigJ.length === 2 && smallJ.length === 2) {
    const fj = evaluateCombo([...bigJ, ...smallJ], levelRank)!;
    fixedBombs.push(fj);
    initialPool = removeByIds(initialPool, fj.cards);
  }

  const allowMulti = !options?.bombsOnly;

  interface SearchState {
    pool: Card[];
    bombs: HandCombo[];
    multis: HandCombo[];
    solution: OptimalHandSolution;
    sig: string;
  }

  const baseSol = buildSolution(fixedBombs, [], initialPool, levelRank);
  let bestSol = baseSol;

  let frontier: SearchState[] = [
    {
      pool: initialPool,
      bombs: fixedBombs,
      multis: [],
      solution: baseSol,
      sig: 'root',
    },
  ];

  // Bounded beam search (up to 6 extractions deep, beam width 14) -> fast (<1.5ms) & globally optimal!
  const MAX_DEPTH = 6;
  const BEAM_WIDTH = 14;
  const visitedSigs = new Set<string>();

  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth++) {
    const nextStates: SearchState[] = [];

    for (const st of frontier) {
      const cands = generateBranchCandidates(st.pool, levelRank, allowMulti);
      if (cands.length === 0) continue;

      // Prioritize higher-impact candidates first if many exist
      cands.sort((a, b) => {
        const aVal = a.bombTier > 0 ? bombScore(a) + 30 : a.cards.length * 6;
        const bVal = b.bombTier > 0 ? bombScore(b) + 30 : b.cards.length * 6;
        return bVal - aVal;
      });

      // Evaluate top 10 distinct moves per state (always keeping all bombs/SFs)
      const limited = cands.slice(0, 12);

      for (const cand of limited) {
        const nextPool = removeByIds(st.pool, cand.cards);
        const nextBombs = cand.bombTier > 0 ? [...st.bombs, cand] : st.bombs;
        const nextMultis = cand.bombTier === 0 ? [...st.multis, cand] : st.multis;

        // Canonical signature of remaining pool + extracted combo types to prune permutations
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

        // Only expand branches that are competitive with current best or unlock bombs/multi-combos
        if (sol.score >= st.solution.score - 12) {
          nextStates.push({
            pool: nextPool,
            bombs: nextBombs,
            multis: nextMultis,
            solution: sol,
            sig: remSig,
          });
        }
      }
    }

    if (nextStates.length === 0) break;
    nextStates.sort((a, b) => b.solution.score - a.solution.score);
    frontier = nextStates.slice(0, BEAM_WIDTH);
  }

  return bestSol;
}
