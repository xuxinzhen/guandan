import { type Card, type HandCombo, type Suit, formatRankLabel } from './types.ts';
import {
  evaluateCombo,
  getCardPower,
  getRankPower,
  isWildcard,
  sortHand,
} from './guandanRules.ts';
import { solveOptimalHand } from './handSolver.ts';

/**
 * Authentic Guandan vertical-column card organization modes:
 * - 'rank': Classic vertical columns by rank (Big Joker -> Small Joker -> Wildcard -> Level -> A -> ... -> 2),
 *           automatically tagging 4+ bombs with bottom badges (四炸/五炸/六炸/天王炸).
 * - 'smart_bombs': "炸弹同花顺最优": Uses global beam-search solver to extract the strongest non-overlapping
 *                  bombs & straight flushes (including optimal 逢人配 placement!) on the left, rest by rank.
 * - 'smart_combos': "大师全局理牌": Displays the true minimum-turn global optimal partition
 *                   (炸弹/同花顺 -> 钢板 -> 三连对 -> 顺子 -> 三带二 -> 其余按点数竖排) ready to double-tap & play!
 * - 'suit': Columns grouped by suit (♥ ♠ ♦ ♣) to inspect straight flush potential.
 */
export type AutoGroupMode = 'rank' | 'smart_bombs' | 'smart_combos' | 'suit';

export const AUTO_GROUP_MODES: { mode: AutoGroupMode; label: string; short: string }[] = [
  { mode: 'rank', label: '按点数竖排', short: '点数' },
  { mode: 'smart_bombs', label: '炸弹同花顺最优', short: '智能炸弹' },
  { mode: 'smart_combos', label: '大师全局理牌', short: '大师理牌' },
  { mode: 'suit', label: '按花色分列', short: '花色' },
];

export interface CardColumn {
  id: string;
  /** Optional bottom badge shown directly beneath the column (e.g. "五炸", "四炸", "同花顺", "顺子", "自组") */
  badge: string;
  kind: 'manual' | 'bomb' | 'combo' | 'suit' | 'rank';
  /** Ordered top-to-bottom within the vertical column */
  cards: Card[];
}

const NORMAL_SUITS: Suit[] = ['hearts', 'spades', 'diamonds', 'clubs'];

const SUIT_LABEL: Record<Suit, string> = {
  hearts: '♥红桃',
  spades: '♠黑桃',
  diamonds: '♦方块',
  clubs: '♣梅花',
  joker: '王牌',
};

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

function extractFromPool(pool: Card[], chosen: Card[]): Card[] {
  const chosenIds = new Set(chosen.map((c) => c.id));
  return pool.filter((c) => !chosenIds.has(c.id));
}

function buildRankMap(cards: Card[], levelRank: number): { wilds: Card[]; byRank: Map<number, Card[]> } {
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

function bombBadgeForCount(count: number): string {
  const map: Record<number, string> = {
    4: '四炸',
    5: '五炸',
    6: '六炸',
    7: '七炸',
    8: '八炸',
    9: '九炸',
    10: '十炸',
  };
  return map[count] ?? `${count}炸`;
}

function badgeForCombo(combo: HandCombo): string {
  if (combo.type === 'four_jokers') return '天王炸';
  if (combo.type === 'straight_flush') return '同花顺';
  if (combo.type === 'bomb') return bombBadgeForCount(combo.cards.length);
  if (combo.type === 'plate') return '钢板';
  if (combo.type === 'tube') return '三连对';
  if (combo.type === 'straight') return '顺子';
  if (combo.type === 'full_house') return '三带二';
  return combo.label.split(' ')[0] || '';
}

/** Orders cards cleanly top-to-bottom inside a grouped vertical column for instant visual scanning */
function orderCardsInComboColumn(combo: HandCombo, levelRank: number): Card[] {
  const copy = [...combo.cards];
  if (
    combo.type === 'straight' ||
    combo.type === 'straight_flush' ||
    combo.type === 'tube' ||
    combo.type === 'plate'
  ) {
    // Place wildcards directly into the exact missing rank slot(s) of the sequence!
    const wilds = copy.filter((c) => isWildcard(c, levelRank));
    const normals = copy.filter((c) => !isWildcard(c, levelRank));
    const isLowAce =
      (combo.type === 'straight' || combo.type === 'straight_flush')
        ? combo.primaryRank === 5
        : combo.type === 'tube'
        ? combo.primaryRank === 3
        : combo.primaryRank === 2;

    const seqLen = combo.type === 'plate' ? 2 : combo.type === 'tube' ? 3 : 5;
    const perRank = combo.type === 'plate' ? 3 : combo.type === 'tube' ? 2 : 1;

    // Build expected descending sequence ranks: e.g. [10, 9, 8, 7, 6] or [5, 4, 3, 2, 14]
    const seqRanksDesc: number[] = [];
    for (let i = 0; i < seqLen; i++) {
      let r = combo.primaryRank - i;
      if (isLowAce && r === 1) r = 14;
      seqRanksDesc.push(r);
    }

    const byRank = new Map<number, Card[]>();
    for (const c of normals) {
      const list = byRank.get(c.rank) ?? [];
      list.push(c);
      byRank.set(c.rank, list);
    }

    const ordered: Card[] = [];
    let wIdx = 0;
    for (const r of seqRanksDesc) {
      const list = byRank.get(r) ?? [];
      for (const c of list) ordered.push(c);
      const missing = Math.max(0, perRank - list.length);
      for (let m = 0; m < missing && wIdx < wilds.length; m++) {
        ordered.push(wilds[wIdx++]);
      }
    }
    while (wIdx < wilds.length) ordered.push(wilds[wIdx++]);
    return ordered.length === copy.length ? ordered : copy;
  }
  if (combo.type === 'full_house') {
    // Put the triple on top (with any wildcard completing it), attached pair below!
    const counts = new Map<number, number>();
    for (const c of copy) {
      if (!isWildcard(c, levelRank)) {
        counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
      }
    }
    // Determine which rank is the triple (matches combo.primaryRank)
    copy.sort((a, b) => {
      const aIsTri = !isWildcard(a, levelRank) && getCardPower(a, levelRank) === combo.primaryRank;
      const bIsTri = !isWildcard(b, levelRank) && getCardPower(b, levelRank) === combo.primaryRank;
      const aScore = aIsTri ? 3 : isWildcard(a, levelRank) ? 2 : 1;
      const bScore = bIsTri ? 3 : isWildcard(b, levelRank) ? 2 : 1;
      if (aScore !== bScore) return bScore - aScore;
      const ca = counts.get(a.rank) ?? 0;
      const cb = counts.get(b.rank) ?? 0;
      if (ca !== cb) return cb - ca;
      return getCardPower(b, levelRank) - getCardPower(a, levelRank);
    });
    return copy;
  }
  return sortHand(copy, levelRank, 'rank');
}

/**
 * Turns a pool of ungrouped cards into classic vertical columns by rank (like 边锋掼蛋):
 * Big Joker, Small Joker, Wildcard, Level, A, K, Q ... 2.
 */
function buildRankColumns(cards: Card[], levelRank: number, idPrefix = 'rk'): CardColumn[] {
  if (cards.length === 0) return [];
  const cols: CardColumn[] = [];
  let pool = [...cards];

  const bigJ = pool.filter((c) => c.suit === 'joker' && c.rank === 16);
  const smallJ = pool.filter((c) => c.suit === 'joker' && c.rank === 15);
  if (bigJ.length === 2 && smallJ.length === 2) {
    cols.push({
      id: `${idPrefix}_4jokers`,
      badge: '天王炸',
      kind: 'bomb',
      cards: [...bigJ, ...smallJ],
    });
    pool = extractFromPool(pool, [...bigJ, ...smallJ]);
  }

  const byRank = new Map<number, Card[]>();
  const wilds: Card[] = [];
  for (const c of pool) {
    if (isWildcard(c, levelRank)) {
      wilds.push(c);
    } else {
      const list = byRank.get(c.rank) ?? [];
      list.push(c);
      byRank.set(c.rank, list);
    }
  }

  const sortedRanks = Array.from(byRank.keys()).sort(
    (a, b) => getRankPower(b, levelRank) - getRankPower(a, levelRank)
  );

  let wildInserted = false;
  for (const r of sortedRanks) {
    if (!wildInserted && wilds.length > 0 && getRankPower(r, levelRank) <= 15) {
      cols.push({
        id: `${idPrefix}_wild`,
        badge: '逢人配',
        kind: 'rank',
        cards: wilds,
      });
      wildInserted = true;
    }

    const list = sortHand(byRank.get(r)!, levelRank, 'rank');
    const isBomb = r < 15 && list.length >= 4;
    cols.push({
      id: `${idPrefix}_r${r}`,
      badge: isBomb ? bombBadgeForCount(list.length) : '',
      kind: isBomb ? 'bomb' : 'rank',
      cards: list,
    });
  }

  if (!wildInserted && wilds.length > 0) {
    cols.push({
      id: `${idPrefix}_wild`,
      badge: '逢人配',
      kind: 'rank',
      cards: wilds,
    });
  }

  return cols;
}

/**
 * Finds all distinct Straight Flushes available in `hand` (for the bottom "同花顺" quick finder bar),
 * prioritizing natural (0-wildcard) and higher-rank straight flushes first.
 */
export function findAllStraightFlushes(hand: Card[], levelRank: number): { suit: Suit; cards: Card[] }[] {
  const results: { suit: Suit; cards: Card[]; wildsUsed: number; high: number }[] = [];
  const seen = new Set<string>();
  const { wilds, byRank } = buildRankMap(hand, levelRank);

  for (const suit of NORMAL_SUITS) {
    for (const seq of STRAIGHT_SEQS) {
      const picked: Card[] = [];
      let missing = 0;
      for (const r of seq) {
        const match = (byRank.get(r) ?? []).find((c) => c.suit === suit);
        if (match) picked.push(match);
        else missing++;
      }
      if (missing <= wilds.length) {
        const full = [...picked, ...wilds.slice(0, missing)];
        const key = `${suit}:${seq.join('-')}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ suit, cards: full, wildsUsed: missing, high: seq[4] });
        }
      }
    }
  }
  results.sort((a, b) => {
    if (a.wildsUsed !== b.wildsUsed) return a.wildsUsed - b.wildsUsed;
    return b.high - a.high;
  });
  return results.map(({ suit, cards }) => ({ suit, cards }));
}

/**
 * Builds vertical columns according to the selected AutoGroupMode using the global optimal solver!
 */
export function buildAutoColumns(cards: Card[], levelRank: number, mode: AutoGroupMode): CardColumn[] {
  if (cards.length === 0) return [];

  if (mode === 'rank') {
    return buildRankColumns(cards, levelRank, 'rk');
  }

  if (mode === 'suit') {
    const cols: CardColumn[] = [];
    const jokers = cards.filter((c) => c.suit === 'joker').sort((a, b) => b.rank - a.rank);
    const wilds = cards.filter((c) => isWildcard(c, levelRank));
    if (jokers.length > 0) {
      cols.push({ id: 'suit_jokers', badge: '大小王', kind: 'suit', cards: jokers });
    }
    if (wilds.length > 0) {
      cols.push({ id: 'suit_wilds', badge: '逢人配', kind: 'suit', cards: wilds });
    }
    for (const s of NORMAL_SUITS) {
      const sc = cards
        .filter((c) => c.suit === s && !isWildcard(c, levelRank))
        .sort((a, b) => b.rank - a.rank);
      if (sc.length > 0) {
        if (sc.length > 6) {
          const mid = Math.ceil(sc.length / 2);
          cols.push({ id: `suit_${s}_1`, badge: SUIT_LABEL[s], kind: 'suit', cards: sc.slice(0, mid) });
          cols.push({ id: `suit_${s}_2`, badge: SUIT_LABEL[s], kind: 'suit', cards: sc.slice(mid) });
        } else {
          cols.push({ id: `suit_${s}`, badge: SUIT_LABEL[s], kind: 'suit', cards: sc });
        }
      }
    }
    return cols;
  }

  // Global Optimal Solver for 'smart_bombs' and 'smart_combos'!
  const solution = solveOptimalHand(cards, levelRank, {
    bombsOnly: mode === 'smart_bombs',
  });

  const leftCols: CardColumn[] = [];
  let pool = [...cards];
  let idx = 0;

  // 1. Place globally optimal Bombs & Straight Flushes on the left (strongest first!)
  for (const bomb of solution.bombs) {
    leftCols.push({
      id: `sb_${idx++}`,
      badge: badgeForCombo(bomb),
      kind: 'bomb',
      cards: orderCardsInComboColumn(bomb, levelRank),
    });
    pool = extractFromPool(pool, bomb.cards);
  }

  // 2. In 'smart_combos' ("大师全局理牌"), also place globally optimal 钢板/三连对/顺子/三带二 next!
  if (mode === 'smart_combos') {
    const comboPriority: Record<string, number> = {
      plate: 4,
      tube: 3,
      straight: 2,
      full_house: 1,
    };
    const sortedMultis = [...solution.multiCombos].sort((a, b) => {
      const pa = comboPriority[a.type] ?? 0;
      const pb = comboPriority[b.type] ?? 0;
      if (pa !== pb) return pb - pa;
      return a.primaryRank - b.primaryRank;
    });
    for (const mc of sortedMultis) {
      leftCols.push({
        id: `sc_${idx++}`,
        badge: badgeForCombo(mc),
        kind: 'combo',
        cards: orderCardsInComboColumn(mc, levelRank),
      });
      pool = extractFromPool(pool, mc.cards);
    }
  }

  // 3. Stack all remaining tail cards cleanly by rank on the right
  const rightCols = buildRankColumns(pool, levelRank, 'rem');
  return [...leftCols, ...rightCols];
}

/**
 * Combines player's manual columns (always placed cleanly on the left) with
 * automatic vertical columns for all remaining cards.
 */
export function buildHandColumns(
  hand: Card[],
  levelRank: number,
  manualColumnIds: string[][],
  autoMode: AutoGroupMode
): CardColumn[] {
  const cardById = new Map(hand.map((c) => [c.id, c]));
  const usedIds = new Set<string>();
  const manualCols: CardColumn[] = [];

  manualColumnIds.forEach((idList, idx) => {
    const cards: Card[] = [];
    for (const id of idList) {
      const c = cardById.get(id);
      if (c && !usedIds.has(id)) {
        cards.push(c);
        usedIds.add(id);
      }
    }
    if (cards.length > 0) {
      const combo = evaluateCombo(cards, levelRank);
      const ordered = combo
        ? orderCardsInComboColumn(combo, levelRank)
        : [...cards].sort((a, b) => getCardPower(b, levelRank) - getCardPower(a, levelRank));
      const badge = combo ? badgeForCombo(combo) : `自组(${cards.length})`;
      manualCols.push({
        id: `manual_${idx}`,
        badge,
        kind: 'manual',
        cards: ordered,
      });
    }
  });

  const remaining = hand.filter((c) => !usedIds.has(c.id));
  const autoCols = buildAutoColumns(remaining, levelRank, autoMode);
  return [...manualCols, ...autoCols];
}

/**
 * Helper to format Chinese spoken callout text for any played combo.
 */
export function getComboVoiceText(combo: { type: string; cards: Card[]; primaryRank: number; bombTier: number }): string {
  const rankWord = (r: number) => {
    if (r === 16) return '大王';
    if (r === 15) return '小王';
    if (r === 14) return '尖';
    if (r === 13) return '老K';
    if (r === 12) return '圈';
    if (r === 11) return '钩';
    return formatRankLabel(r);
  };

  if (combo.type === 'four_jokers') return '天王炸！';
  if (combo.type === 'straight_flush') return '同花顺！';
  if (combo.type === 'bomb') return '炸！';
  if (combo.type === 'full_house') return '三带二';
  if (combo.type === 'straight') return '顺子';
  if (combo.type === 'tube') return '三连对';
  if (combo.type === 'plate') return '钢板';

  const sampleRank = combo.cards[0]?.rank ?? 2;
  if (combo.type === 'single') {
    if (sampleRank === 16) return '大王';
    if (sampleRank === 15) return '小王';
    return rankWord(sampleRank);
  }
  if (combo.type === 'pair') {
    return `对${rankWord(sampleRank)}`;
  }
  if (combo.type === 'triple') {
    return `三个${rankWord(sampleRank)}`;
  }
  return '';
}
