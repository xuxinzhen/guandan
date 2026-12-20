import { type Card, type ComboType, type HandCombo, type Rank, type Suit, formatRankLabel } from './types.ts';

const NORMAL_SUITS: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
const NORMAL_RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

/**
 * Create a standard 108-card Guandan deck (2 full decks with 4 jokers).
 */
export function createGuandanDeck(): Card[] {
  const deck: Card[] = [];
  for (const d of [0, 1] as const) {
    for (const suit of NORMAL_SUITS) {
      for (const rank of NORMAL_RANKS) {
        deck.push({
          id: `${d}-${suit}-${rank}`,
          suit,
          rank,
          deck: d,
        });
      }
    }
    deck.push({ id: `${d}-joker-15`, suit: 'joker', rank: 15, deck: d });
    deck.push({ id: `${d}-joker-16`, suit: 'joker', rank: 16, deck: d });
  }
  return deck;
}

export function shuffleCards<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Heart of the current level rank is the Guandan wildcard (逢人配).
 */
export function isWildcard(card: Card, levelRank: number): boolean {
  return card.suit === 'hearts' && card.rank === levelRank;
}

/**
 * Single-card / rank power for singles, pairs, triples, full houses, and rank bombs.
 * Natural ranks 2..14 stay 2..14, EXCEPT current levelRank is promoted to 15.
 * Small Joker = 16, Big Joker = 17.
 */
export function getRankPower(rank: number, levelRank: number): number {
  if (rank === 16) return 17; // Big Joker
  if (rank === 15) return 16; // Small Joker
  if (rank === levelRank) return 15; // Current level trump card
  return rank; // 2..14
}

export function getCardPower(card: Card, levelRank: number): number {
  return getRankPower(card.rank, levelRank);
}

/**
 * Natural sequences for Straights (len 5), Tubes (len 3 pairs), Plates (len 2 triples).
 * Note: A can be low (1) or high (14).
 */
const STRAIGHT_SEQUENCES: { ranks: number[]; high: number }[] = [
  { ranks: [14, 2, 3, 4, 5], high: 5 },
  { ranks: [2, 3, 4, 5, 6], high: 6 },
  { ranks: [3, 4, 5, 6, 7], high: 7 },
  { ranks: [4, 5, 6, 7, 8], high: 8 },
  { ranks: [5, 6, 7, 8, 9], high: 9 },
  { ranks: [6, 7, 8, 9, 10], high: 10 },
  { ranks: [7, 8, 9, 10, 11], high: 11 },
  { ranks: [8, 9, 10, 11, 12], high: 12 },
  { ranks: [9, 10, 11, 12, 13], high: 13 },
  { ranks: [10, 11, 12, 13, 14], high: 14 },
];

const TUBE_SEQUENCES: { ranks: number[]; high: number }[] = [
  { ranks: [14, 2, 3], high: 3 },
  { ranks: [2, 3, 4], high: 4 },
  { ranks: [3, 4, 5], high: 5 },
  { ranks: [4, 5, 6], high: 6 },
  { ranks: [5, 6, 7], high: 7 },
  { ranks: [6, 7, 8], high: 8 },
  { ranks: [7, 8, 9], high: 9 },
  { ranks: [8, 9, 10], high: 10 },
  { ranks: [9, 10, 11], high: 11 },
  { ranks: [10, 11, 12], high: 12 },
  { ranks: [11, 12, 13], high: 13 },
  { ranks: [12, 13, 14], high: 14 },
];

const PLATE_SEQUENCES: { ranks: number[]; high: number }[] = [
  { ranks: [14, 2], high: 2 },
  { ranks: [2, 3], high: 3 },
  { ranks: [3, 4], high: 4 },
  { ranks: [4, 5], high: 5 },
  { ranks: [5, 6], high: 6 },
  { ranks: [6, 7], high: 7 },
  { ranks: [7, 8], high: 8 },
  { ranks: [8, 9], high: 9 },
  { ranks: [9, 10], high: 10 },
  { ranks: [10, 11], high: 11 },
  { ranks: [11, 12], high: 12 },
  { ranks: [12, 13], high: 13 },
  { ranks: [13, 14], high: 14 },
];

function isBetterInterpretation(a: HandCombo, b: HandCombo): boolean {
  if (a.bombTier !== b.bombTier) return a.bombTier > b.bombTier;
  return a.primaryRank > b.primaryRank;
}

/**
 * Evaluates a selected set of cards under Guandan rules (including 逢人配 wildcards).
 * Returns the strongest legal HandCombo interpretation, or null if invalid.
 */
export function evaluateCombo(cards: Card[], levelRank: number): HandCombo | null {
  const n = cards.length;
  if (n === 0) return null;

  const wilds = cards.filter((c) => isWildcard(c, levelRank));
  const normals = cards.filter((c) => !isWildcard(c, levelRank));
  const wildCount = wilds.length;
  const hasJoker = normals.some((c) => c.suit === 'joker');

  // 1. Single
  if (n === 1) {
    const c = cards[0];
    return {
      type: 'single',
      cards,
      primaryRank: getCardPower(c, levelRank),
      bombTier: 0,
      label: `单张 ${formatRankLabel(c.rank)}`,
    };
  }

  // 2. Four Jokers (天王炸)
  if (n === 4 && wildCount === 0 && normals.every((c) => c.suit === 'joker')) {
    const smalls = normals.filter((c) => c.rank === 15).length;
    const bigs = normals.filter((c) => c.rank === 16).length;
    if (smalls === 2 && bigs === 2) {
      return {
        type: 'four_jokers',
        cards,
        primaryRank: 100,
        bombTier: 100,
        label: '天王炸',
      };
    }
    return null;
  }

  // 3. Pair (2 cards)
  if (n === 2) {
    if (hasJoker) {
      // Jokers cannot use wildcards; must be two identical jokers
      if (wildCount === 0 && normals[0].rank === normals[1].rank) {
        return {
          type: 'pair',
          cards,
          primaryRank: getCardPower(normals[0], levelRank),
          bombTier: 0,
          label: `对${formatRankLabel(normals[0].rank)}`,
        };
      }
      return null;
    }
    if (wildCount === 2) {
      return {
        type: 'pair',
        cards,
        primaryRank: getRankPower(levelRank, levelRank),
        bombTier: 0,
        label: `对${formatRankLabel(levelRank)}`,
      };
    }
    if (wildCount === 1) {
      const r = normals[0].rank;
      return {
        type: 'pair',
        cards,
        primaryRank: getRankPower(r, levelRank),
        bombTier: 0,
        label: `对${formatRankLabel(r)}`,
      };
    }
    if (normals[0].rank === normals[1].rank) {
      return {
        type: 'pair',
        cards,
        primaryRank: getRankPower(normals[0].rank, levelRank),
        bombTier: 0,
        label: `对${formatRankLabel(normals[0].rank)}`,
      };
    }
    return null;
  }

  // All remaining combos of size >= 3 cannot contain jokers (4 jokers handled above)
  if (hasJoker) return null;

  // Count natural ranks among non-wild cards
  const rankCounts = new Map<number, number>();
  for (const c of normals) {
    rankCounts.set(c.rank, (rankCounts.get(c.rank) ?? 0) + 1);
  }
  const distinctRanks = Array.from(rankCounts.keys());

  let best: HandCombo | null = null;
  const consider = (combo: HandCombo) => {
    if (!best || isBetterInterpretation(combo, best)) {
      best = combo;
    }
  };

  // 4. Triple (3 cards)
  if (n === 3 && distinctRanks.length <= 1) {
    const r = distinctRanks.length === 1 ? distinctRanks[0] : levelRank;
    consider({
      type: 'triple',
      cards,
      primaryRank: getRankPower(r, levelRank),
      bombTier: 0,
      label: `三张 ${formatRankLabel(r)}`,
    });
  }

  // 5. Rank Bomb (4..10 cards of same rank)
  if (n >= 4 && distinctRanks.length <= 1) {
    const r = distinctRanks.length === 1 ? distinctRanks[0] : levelRank;
    consider({
      type: 'bomb',
      cards,
      primaryRank: getRankPower(r, levelRank),
      bombTier: n,
      label: `${n}张炸弹 ${formatRankLabel(r)}`,
    });
  }

  // 6. 5-card combos: Straight Flush (同花顺), Full House (三带二), Straight (顺子)
  if (n === 5) {
    // Check Straight / Straight Flush (requires no duplicate natural ranks)
    const noDupNormals = distinctRanks.length === normals.length;
    if (noDupNormals) {
      const suits = new Set(normals.map((c) => c.suit));
      const sameSuit = suits.size <= 1;

      // Scan from highest straight to lowest
      for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i--) {
        const seq = STRAIGHT_SEQUENCES[i];
        const seqSet = new Set(seq.ranks);
        if (distinctRanks.every((r) => seqSet.has(r))) {
          if (sameSuit) {
            consider({
              type: 'straight_flush',
              cards,
              primaryRank: seq.high,
              bombTier: 5.5,
              label: `同花顺 (${formatRankLabel(seq.ranks[0])}-${formatRankLabel(seq.ranks[4])})`,
            });
          } else {
            consider({
              type: 'straight',
              cards,
              primaryRank: seq.high,
              bombTier: 0,
              label: `顺子 (${formatRankLabel(seq.ranks[0])}-${formatRankLabel(seq.ranks[4])})`,
            });
          }
          break;
        }
      }
    }

    // Check Full House (三带二): must have <= 2 distinct non-wild ranks
    if (distinctRanks.length === 2) {
      const [r1, r2] = distinctRanks;
      const c1 = rankCounts.get(r1)!;
      const c2 = rankCounts.get(r2)!;
      const p1 = getRankPower(r1, levelRank);
      const p2 = getRankPower(r2, levelRank);

      // Can r1 be the triple and r2 be the pair?
      if (c1 <= 3 && c2 <= 2 && 3 - c1 + (2 - c2) === wildCount) {
        consider({
          type: 'full_house',
          cards,
          primaryRank: p1,
          bombTier: 0,
          label: `三带二 (${formatRankLabel(r1)}带${formatRankLabel(r2)})`,
        });
      }
      // Can r2 be the triple and r1 be the pair?
      if (c2 <= 3 && c1 <= 2 && 3 - c2 + (2 - c1) === wildCount) {
        consider({
          type: 'full_house',
          cards,
          primaryRank: p2,
          bombTier: 0,
          label: `三带二 (${formatRankLabel(r2)}带${formatRankLabel(r1)})`,
        });
      }
    }
  }

  // 7. 6-card combos: Tube (三连对/木板) and Plate (钢板/三同连张)
  if (n === 6) {
    // Check Tube (3 consecutive pairs)
    for (let i = TUBE_SEQUENCES.length - 1; i >= 0; i--) {
      const seq = TUBE_SEQUENCES[i];
      const seqSet = new Set(seq.ranks);
      let valid = distinctRanks.every((r) => seqSet.has(r));
      let needed = 0;
      if (valid) {
        for (const r of seq.ranks) {
          const cnt = rankCounts.get(r) ?? 0;
          if (cnt > 2) {
            valid = false;
            break;
          }
          needed += 2 - cnt;
        }
      }
      if (valid && needed === wildCount) {
        consider({
          type: 'tube',
          cards,
          primaryRank: seq.high,
          bombTier: 0,
          label: `三连对 (${formatRankLabel(seq.ranks[0])}-${formatRankLabel(seq.ranks[2])})`,
        });
        break;
      }
    }

    // Check Plate (2 consecutive triples)
    for (let i = PLATE_SEQUENCES.length - 1; i >= 0; i--) {
      const seq = PLATE_SEQUENCES[i];
      const seqSet = new Set(seq.ranks);
      let valid = distinctRanks.every((r) => seqSet.has(r));
      let needed = 0;
      if (valid) {
        for (const r of seq.ranks) {
          const cnt = rankCounts.get(r) ?? 0;
          if (cnt > 3) {
            valid = false;
            break;
          }
          needed += 3 - cnt;
        }
      }
      if (valid && needed === wildCount) {
        consider({
          type: 'plate',
          cards,
          primaryRank: seq.high,
          bombTier: 0,
          label: `钢板 (${formatRankLabel(seq.ranks[0])}${formatRankLabel(seq.ranks[1])})`,
        });
        break;
      }
    }
  }

  return best;
}

/**
 * Returns true if `play` legally beats `target`.
 * If `target` is null (leading a fresh trick), any valid combo is allowed.
 */
export function canBeat(play: HandCombo, target: HandCombo | null): boolean {
  if (!target) return true;

  // Bomb vs non-bomb
  if (play.bombTier > 0 && target.bombTier === 0) return true;
  if (play.bombTier === 0 && target.bombTier > 0) return false;

  // Bomb vs bomb
  if (play.bombTier > 0 && target.bombTier > 0) {
    if (play.bombTier !== target.bombTier) {
      return play.bombTier > target.bombTier;
    }
    return play.primaryRank > target.primaryRank;
  }

  // Non-bomb vs non-bomb: must match exact type & card count
  if (play.type !== target.type || play.cards.length !== target.cards.length) {
    return false;
  }
  return play.primaryRank > target.primaryRank;
}

/**
 * Generates candidate legal plays from `hand` that beat `target` (or lead if `target` is null).
 * Preserves structurally clean options (no unnecessary wildcard usage or bomb breaking) so
 * Bot AI and Smart Hints always see the best card-level choices.
 */
export function findBeatingPlays(
  hand: Card[],
  target: HandCombo | null,
  levelRank: number
): HandCombo[] {
  const results: HandCombo[] = [];
  const seenKeys = new Set<string>();

  const wilds = hand.filter((c) => isWildcard(c, levelRank));
  const normals = hand.filter((c) => !isWildcard(c, levelRank));

  // Group non-wildcards by rank
  const byRank = new Map<number, Card[]>();
  for (const c of normals) {
    const list = byRank.get(c.rank) ?? [];
    list.push(c);
    byRank.set(c.rank, list);
  }

  // Precompute natural 5-card Straight Flush card IDs so non-flush plays avoid pulling from them when alternatives exist
  const naturalSFIds = new Set<string>();
  for (const suit of NORMAL_SUITS) {
    const suitByRank = new Map<number, Card>();
    for (const c of normals) {
      if (c.suit === suit && !suitByRank.has(c.rank)) suitByRank.set(c.rank, c);
    }
    for (const seq of STRAIGHT_SEQUENCES) {
      if (seq.ranks.every((r) => suitByRank.has(r))) {
        for (const r of seq.ranks) naturalSFIds.add(suitByRank.get(r)!.id);
      }
    }
  }

  // Sort cards within each rank so non-SF cards come first (preserving Straight Flushes when peeling a single/pair/straight)
  for (const [r, list] of byRank.entries()) {
    list.sort((a, b) => {
      const aSF = naturalSFIds.has(a.id) ? 1 : 0;
      const bSF = naturalSFIds.has(b.id) ? 1 : 0;
      if (aSF !== bSF) return aSF - bSF;
      return a.deck - b.deck;
    });
    byRank.set(r, list);
  }

  const normalRanksSorted = Array.from(byRank.keys()).sort(
    (a, b) => getRankPower(a, levelRank) - getRankPower(b, levelRank)
  );

  // Deduplicate by (type, bombTier, primaryRank, len, wildUsed, kickerRankForFH)
  const addIfValid = (cards: Card[], extraKey = '') => {
    const combo = evaluateCombo(cards, levelRank);
    if (!combo) return;
    if (!canBeat(combo, target)) return;
    const wildUsed = cards.filter((c) => isWildcard(c, levelRank)).length;
    const key = `${combo.type}:${combo.bombTier}:${combo.primaryRank}:${combo.cards.length}:w${wildUsed}:${extraKey}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      results.push(combo);
    }
  };

  // Helper to generate specific types
  const genSingles = () => {
    for (const r of normalRanksSorted) {
      const list = byRank.get(r)!;
      addIfValid([list[0]]);
    }
    if (wilds.length > 0) {
      addIfValid([wilds[0]]);
    }
  };

  const genPairs = () => {
    for (const r of normalRanksSorted) {
      const list = byRank.get(r)!;
      if (list.length >= 2) {
        addIfValid(list.slice(0, 2));
      } else if (list.length === 1 && r < 15 && wilds.length >= 1) {
        addIfValid([list[0], wilds[0]]);
      }
    }
    if (wilds.length >= 2) {
      addIfValid(wilds.slice(0, 2));
    }
  };

  const genTriples = () => {
    for (const r of normalRanksSorted) {
      if (r >= 15) continue;
      const list = byRank.get(r)!;
      if (list.length >= 3) {
        addIfValid(list.slice(0, 3));
      } else if (list.length + wilds.length >= 3) {
        addIfValid([...list, ...wilds.slice(0, 3 - list.length)]);
      }
    }
  };

  const genFullHouses = () => {
    const nonJokerRanks = normalRanksSorted.filter((r) => r < 15);
    for (const triRank of nonJokerRanks) {
      const triList = byRank.get(triRank)!;
      const needForTri = Math.max(0, 3 - triList.length);
      if (needForTri > wilds.length) continue;

      const triCards = [...triList.slice(0, 3), ...wilds.slice(0, needForTri)];
      const remWilds = wilds.slice(needForTri);

      // Rank candidate kicker pairs cleanly:
      // 1) Exact natural pairs (count === 2) first, smallest power first!
      // 2) Natural triples (count === 3) next
      // 3) Singles + 1 wildcard (only if needed)
      // 4) Never casually break a 4+ bomb unless it's the only option
      const exactPairs = nonJokerRanks.filter(
        (r) => r !== triRank && (byRank.get(r)?.length ?? 0) === 2
      );
      const triplePairs = nonJokerRanks.filter(
        (r) => r !== triRank && (byRank.get(r)?.length ?? 0) === 3
      );
      const singlePlusWild =
        remWilds.length >= 1
          ? nonJokerRanks.filter((r) => r !== triRank && (byRank.get(r)?.length ?? 0) === 1)
          : [];
      const bombPairs = nonJokerRanks.filter(
        (r) => r !== triRank && (byRank.get(r)?.length ?? 0) >= 4
      );

      // Consider ALL exact natural pairs (at most ~6-8 in a 27-card hand) so the solver/AI
      // can always pick a kicker that does NOT break a 三连对 (Tube) or 钢板 (Plate)!
      let addedClean = 0;
      for (const pairRank of exactPairs) {
        const pairCards = byRank.get(pairRank)!.slice(0, 2);
        addIfValid([...triCards, ...pairCards], `p${pairRank}`);
        addedClean++;
      }
      // Also include up to 2 lowest triple-derived pairs if few exact pairs existed
      if (addedClean <= 1 && triplePairs.length > 0) {
        for (const pairRank of triplePairs.slice(0, 2)) {
          addIfValid([...triCards, ...byRank.get(pairRank)!.slice(0, 2)], `p${pairRank}`);
        }
      }
      // Include 1 wildcard-assisted kicker only if no clean natural pair existed
      if (addedClean === 0 && singlePlusWild.length > 0) {
        for (const pairRank of singlePlusWild.slice(0, 2)) {
          addIfValid([...triCards, byRank.get(pairRank)![0], remWilds[0]], `pw${pairRank}`);
        }
      }
      // Include bomb-derived kicker ONLY as last resort if nothing else existed
      if (addedClean === 0 && triplePairs.length === 0 && singlePlusWild.length === 0 && bombPairs.length > 0) {
        const pairRank = bombPairs[0];
        addIfValid([...triCards, ...byRank.get(pairRank)!.slice(0, 2)], `pb${pairRank}`);
      }
    }
  };

  const genStraights = (flushOnly: boolean) => {
    for (const seq of STRAIGHT_SEQUENCES) {
      if (flushOnly) {
        for (const suit of NORMAL_SUITS) {
          const picked: Card[] = [];
          let missing = 0;
          for (const r of seq.ranks) {
            const match = (byRank.get(r) ?? []).find((c) => c.suit === suit);
            if (match) {
              picked.push(match);
            } else {
              missing++;
            }
          }
          if (missing <= wilds.length) {
            addIfValid([...picked, ...wilds.slice(0, missing)], `sf_${suit}`);
          }
        }
      } else {
        const picked: Card[] = [];
        let missing = 0;
        for (const r of seq.ranks) {
          const list = byRank.get(r);
          if (list && list.length > 0) {
            // list is already sorted with non-SF cards first!
            picked.push(list[0]);
          } else {
            missing++;
          }
        }
        if (missing <= wilds.length) {
          // If all picked happen to share 1 suit and an alternative suit exists on any rank, also emit a non-flush straight
          const suitsUsed = new Set(picked.map((c) => c.suit));
          if (suitsUsed.size === 1) {
            const altPicked = [...picked];
            let swapped = false;
            for (let i = 0; i < seq.ranks.length; i++) {
              const list = byRank.get(seq.ranks[i]) ?? [];
              const diffSuit = list.find((c) => c.suit !== picked[0].suit);
              if (diffSuit) {
                altPicked[i] = diffSuit;
                swapped = true;
                break;
              }
            }
            if (swapped) {
              addIfValid([...altPicked, ...wilds.slice(0, missing)], 'mix');
            }
          }
          addIfValid([...picked, ...wilds.slice(0, missing)]);
        }
      }
    }
  };

  const genTubes = () => {
    for (const seq of TUBE_SEQUENCES) {
      const picked: Card[] = [];
      let missing = 0;
      for (const r of seq.ranks) {
        const list = byRank.get(r) ?? [];
        const take = Math.min(2, list.length);
        picked.push(...list.slice(0, take));
        missing += 2 - take;
      }
      if (missing <= wilds.length) {
        addIfValid([...picked, ...wilds.slice(0, missing)]);
      }
    }
  };

  const genPlates = () => {
    for (const seq of PLATE_SEQUENCES) {
      const picked: Card[] = [];
      let missing = 0;
      for (const r of seq.ranks) {
        const list = byRank.get(r) ?? [];
        const take = Math.min(3, list.length);
        picked.push(...list.slice(0, take));
        missing += 3 - take;
      }
      if (missing <= wilds.length) {
        addIfValid([...picked, ...wilds.slice(0, missing)]);
      }
    }
  };

  const genBombs = () => {
    // 1. Rank bombs (4..10)
    for (const r of normalRanksSorted) {
      if (r >= 15) continue;
      const list = byRank.get(r)!;
      const maxLen = list.length + wilds.length;
      if (maxLen >= 4) {
        // Also emit natural bomb (0 wilds) and wildcard-upgraded bombs cleanly
        const minLen = Math.max(4, list.length);
        for (let len = minLen; len <= maxLen; len++) {
          const wNeed = Math.max(0, len - list.length);
          addIfValid([...list.slice(0, len - wNeed), ...wilds.slice(0, wNeed)]);
        }
      }
    }
    // 2. Straight flushes
    genStraights(true);
    // 3. Four Jokers (天王炸)
    const smallJokers = byRank.get(15) ?? [];
    const bigJokers = byRank.get(16) ?? [];
    if (smallJokers.length === 2 && bigJokers.length === 2) {
      addIfValid([...smallJokers, ...bigJokers]);
    }
  };

  if (!target) {
    genSingles();
    genPairs();
    genTriples();
    genFullHouses();
    genStraights(false);
    genTubes();
    genPlates();
    genBombs();
  } else {
    if (target.bombTier === 0) {
      switch (target.type) {
        case 'single':
          genSingles();
          break;
        case 'pair':
          genPairs();
          break;
        case 'triple':
          genTriples();
          break;
        case 'full_house':
          genFullHouses();
          break;
        case 'straight':
          genStraights(false);
          break;
        case 'tube':
          genTubes();
          break;
        case 'plate':
          genPlates();
          break;
      }
    }
    genBombs();
  }

  // Sort results: non-bombs first (by primaryRank asc, then card count), then bombs (by bombTier asc, primaryRank asc)
  results.sort((a, b) => {
    const aIsBomb = a.bombTier > 0 ? 1 : 0;
    const bIsBomb = b.bombTier > 0 ? 1 : 0;
    if (aIsBomb !== bIsBomb) return aIsBomb - bIsBomb;
    if (a.bombTier !== b.bombTier) return a.bombTier - b.bombTier;
    if (a.primaryRank !== b.primaryRank) return a.primaryRank - b.primaryRank;
    return a.cards.length - b.cards.length;
  });

  return results;
}

const SUIT_ORDER: Record<Suit, number> = {
  joker: 5,
  hearts: 4,
  spades: 3,
  diamonds: 2,
  clubs: 1,
};

/**
 * Sort hand for display:
 * - 'rank': Descending by Guandan power (Big Joker -> Small Joker -> Wildcard -> Level -> A -> K ... -> 2), bombs grouped cleanly
 * - 'suit': Grouped by suit (for spotting straight flushes), then descending natural rank
 */
export function sortHand(cards: Card[], levelRank: number, mode: 'rank' | 'suit' = 'rank'): Card[] {
  const copy = [...cards];
  if (mode === 'suit') {
    copy.sort((a, b) => {
      const aWild = isWildcard(a, levelRank) ? 1 : 0;
      const bWild = isWildcard(b, levelRank) ? 1 : 0;
      if (aWild !== bWild) return bWild - aWild;
      if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) {
        return SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit];
      }
      return b.rank - a.rank;
    });
    return copy;
  }

  // Count non-wildcard ranks so 4+ bombs can be distinguished if desired, while keeping classic rank order
  copy.sort((a, b) => {
    const pa = getCardPower(a, levelRank);
    const pb = getCardPower(b, levelRank);
    if (pa !== pb) return pb - pa;
    // Wildcards first within level rank
    const wa = isWildcard(a, levelRank) ? 1 : 0;
    const wb = isWildcard(b, levelRank) ? 1 : 0;
    if (wa !== wb) return wb - wa;
    if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) {
      return SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit];
    }
    return a.deck - b.deck;
  });
  return copy;
}

/**
 * Find the highest legal card(s) eligible for Tribute (进贡):
 * Must be the highest non-wildcard card in hand!
 */
export function getEligibleTributeCardIds(hand: Card[], levelRank: number): string[] {
  const nonWilds = hand.filter((c) => !isWildcard(c, levelRank));
  if (nonWilds.length === 0) return hand.map((c) => c.id);
  let maxPower = -1;
  for (const c of nonWilds) {
    const p = getCardPower(c, levelRank);
    if (p > maxPower) maxPower = p;
  }
  return nonWilds.filter((c) => getCardPower(c, levelRank) === maxPower).map((c) => c.id);
}

/**
 * Eligible cards for Return Tribute (还贡):
 * Standard Guandan rule: Any card <= 10 (natural rank 2..10, excluding levelRank/wildcard/jokers;
 * fallback to lowest cards if hand has no <= 10 cards).
 */
export function getEligibleReturnCardIds(hand: Card[], levelRank: number): string[] {
  const eligible = hand.filter(
    (c) => !isWildcard(c, levelRank) && c.suit !== 'joker' && c.rank <= 10 && c.rank !== levelRank
  );
  if (eligible.length > 0) return eligible.map((c) => c.id);
  // Fallback if player somehow has only >10 cards
  const nonWilds = hand.filter((c) => !isWildcard(c, levelRank));
  return (nonWilds.length > 0 ? nonWilds : hand).map((c) => c.id);
}
