import {
  type BotDifficulty,
  type Card,
  type ComboType,
  type HandCombo,
  type SeatIndex,
  getSeatTeam,
  getTeammateSeat,
} from './types.ts';
import {
  findBeatingPlays,
  getCardPower,
  getEligibleReturnCardIds,
  getEligibleTributeCardIds,
  getRankPower,
  isWildcard,
} from './guandanRules.ts';
import { type OptimalHandSolution, solveOptimalHand } from './handSolver.ts';

export interface TrickHistoryEntry {
  seat: SeatIndex;
  type: 'play' | 'pass';
  comboType?: ComboType;
  primaryRank?: number;
  bombTier?: number;
  cardCount?: number;
}

export interface BotContext {
  seat: SeatIndex;
  difficulty: BotDifficulty;
  hand: Card[];
  levelRank: number;
  lastCombo: HandCombo | null;
  lastComboSeat: SeatIndex | null;
  seatCardCounts: Record<SeatIndex, number>;
  seatFinished: Record<SeatIndex, boolean>;
  playedCards: Card[];
  /** Optional round finish order so AI knows 冲双下 vs 防双下 */
  finishOrder?: SeatIndex[];
  /** Optional recent trick action history for opponent void & teammate style inference */
  trickHistory?: TrickHistoryEntry[];
}

export interface SmartHintContext {
  seat: SeatIndex;
  hand: Card[];
  levelRank: number;
  lastCombo: HandCombo | null;
  lastComboSeat: SeatIndex | null;
  seatCardCounts: Record<SeatIndex, number>;
  seatFinished: Record<SeatIndex, boolean>;
  playedCards?: Card[];
  /** Live remaining card counts per rank (2..16) outside the player's hand — from 记牌器! */
  remainingRankCounts?: Record<number, number>;
  /** Optional round finish order so Smart Hints optimize for 冲双下 vs 防双下 */
  finishOrder?: SeatIndex[];
  /** Optional recent trick action history */
  trickHistory?: TrickHistoryEntry[];
}

export interface SmartHint {
  combo: HandCombo;
  reason: string;
  preferPass?: boolean;
}

const STRAIGHT_SEQS: { ranks: number[]; high: number }[] = [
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

const TUBE_SEQS: { ranks: number[]; high: number }[] = [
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

const PLATE_SEQS: { ranks: number[]; high: number }[] = [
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

function removeCards(hand: Card[], toRemove: Card[]): Card[] {
  const removeIds = new Set(toRemove.map((c) => c.id));
  return hand.filter((c) => !removeIds.has(c.id));
}

function usesWildcardCount(cards: Card[], levelRank: number): number {
  let n = 0;
  for (const c of cards) {
    if (isWildcard(c, levelRank)) n++;
  }
  return n;
}

function cardSetSignature(cards: Card[]): string {
  return cards
    .map((c) => c.id)
    .sort()
    .join(',');
}

// ==================== GRANDMASTER CARD COUNTER ====================

interface CardCounter {
  /** Unseen card counts (across the other 3 seats) by natural rank 2..16 */
  unseenByRank: Record<number, number>;
  /** Maximum unseen 逢人配 (♥levelRank) cards (0..2) */
  unseenWilds: number;
  /** Maximum hand size among active opponents */
  maxOppHand: number;
  /** Highest bomb tier mathematically constructible by any active opponent */
  maxPossibleOppBombTier: number;
  /** Heuristic probability (0..1) that opponents hold at least one bomb */
  oppBombDanger: number;
}

function buildCardCounter(
  hand: Card[],
  levelRank: number,
  maxOppHand: number,
  playedCards?: Card[],
  remainingRankCounts?: Record<number, number>
): CardCounter {
  const unseenByRank: Record<number, number> = {};
  let unseenWilds = 0;

  if (remainingRankCounts) {
    for (let r = 2; r <= 16; r++) {
      unseenByRank[r] = Math.max(0, remainingRankCounts[r] ?? 0);
    }
    const myWilds = usesWildcardCount(hand, levelRank);
    const playedWilds = playedCards ? usesWildcardCount(playedCards, levelRank) : 0;
    unseenWilds = Math.min(
      Math.max(0, 2 - myWilds - playedWilds),
      unseenByRank[levelRank] ?? 0
    );
  } else {
    const seenByRank: Record<number, number> = {};
    let seenWilds = 0;
    for (const c of playedCards ?? []) {
      seenByRank[c.rank] = (seenByRank[c.rank] ?? 0) + 1;
      if (isWildcard(c, levelRank)) seenWilds++;
    }
    for (const c of hand) {
      seenByRank[c.rank] = (seenByRank[c.rank] ?? 0) + 1;
      if (isWildcard(c, levelRank)) seenWilds++;
    }
    for (let r = 2; r <= 16; r++) {
      const total = r >= 15 ? 2 : 8;
      unseenByRank[r] = Math.max(0, total - (seenByRank[r] ?? 0));
    }
    unseenWilds = Math.max(0, 2 - seenWilds);
  }

  let maxPossibleOppBombTier = 0;
  let clusters4Plus = 0;

  if (maxOppHand >= 4) {
    // Check 天王炸
    if (unseenByRank[15] >= 2 && unseenByRank[16] >= 2) {
      maxPossibleOppBombTier = 100;
      clusters4Plus += 1.5;
    }
    // Check rank bombs (4..10)
    for (let r = 2; r <= 14; r++) {
      const cnt = unseenByRank[r] ?? 0;
      const nonWildCnt = r === levelRank ? Math.max(0, cnt - unseenWilds) : cnt;
      const maxLen = Math.min(maxOppHand, nonWildCnt + unseenWilds);
      if (maxLen >= 4) {
        if (maxLen > maxPossibleOppBombTier) maxPossibleOppBombTier = maxLen;
        if (cnt >= 5) clusters4Plus += 0.6;
        else if (cnt >= 4) clusters4Plus += 0.28;
      }
    }
    // Check Straight Flush possibility (tier 5.5)
    if (maxOppHand >= 5 && maxPossibleOppBombTier < 5.5) {
      for (const seq of STRAIGHT_SEQS) {
        let missing = 0;
        for (const r of seq.ranks) {
          if ((unseenByRank[r] ?? 0) === 0) missing++;
        }
        if (missing <= unseenWilds) {
          maxPossibleOppBombTier = 5.5;
          break;
        }
      }
    }
  }

  const oppBombDanger =
    maxOppHand < 4
      ? 0
      : Math.min(1, (clusters4Plus * Math.min(1, maxOppHand / 14)) / 3.2);

  return {
    unseenByRank,
    unseenWilds,
    maxOppHand,
    maxPossibleOppBombTier,
    oppBombDanger,
  };
}

/**
 * Exact mathematical Top-Control detector (顶牌/绝杀判定) across ALL Guandan combo types!
 * Accounts for:
 * - Remaining unseen cards AND unseen 逢人配 (wildcards)
 * - Active opponents' max remaining hand size (if maxOppHand < combo.length, non-bomb cannot beat!)
 * - Exact higher Straight / Tube / Plate feasibility (e.g., if all A's are gone, K-high straight is BOSS!)
 */
function isTopControlPlay(
  combo: HandCombo,
  counter: CardCounter,
  levelRank: number
): boolean {
  const { unseenByRank, unseenWilds, maxOppHand } = counter;

  if (combo.type === 'four_jokers') return true;

  if (combo.bombTier > 0) {
    if (maxOppHand < 4) return true;
    if (combo.bombTier > counter.maxPossibleOppBombTier) return true;
    if (combo.bombTier < counter.maxPossibleOppBombTier) return false;
    // Same tier as max possible opponent bomb: check if any strictly higher rank can form that tier
    if (combo.type === 'straight_flush') {
      for (const seq of STRAIGHT_SEQS) {
        if (seq.high <= combo.primaryRank) continue;
        let missing = 0;
        for (const r of seq.ranks) {
          if ((unseenByRank[r] ?? 0) === 0) missing++;
        }
        if (missing <= unseenWilds) return false;
      }
      return true;
    }
    if (combo.type === 'bomb') {
      const tier = combo.bombTier;
      for (let r = 2; r <= 14; r++) {
        if (getRankPower(r, levelRank) <= combo.primaryRank) continue;
        const cnt = unseenByRank[r] ?? 0;
        const nonWild = r === levelRank ? Math.max(0, cnt - unseenWilds) : cnt;
        if (nonWild + unseenWilds >= tier) return false;
      }
      return true;
    }
    return false;
  }

  // Non-bomb: if no active opponent even has enough cards to match this combo's size, unbeatable by non-bombs!
  if (maxOppHand < combo.cards.length) return true;

  if (combo.type === 'single') {
    for (let r = 2; r <= 16; r++) {
      if (getRankPower(r, levelRank) > combo.primaryRank && (unseenByRank[r] ?? 0) > 0) {
        return false;
      }
    }
    return true;
  }

  if (combo.type === 'pair') {
    if (unseenWilds >= 2 && 15 > combo.primaryRank) return false;
    for (let r = 2; r <= 16; r++) {
      if (getRankPower(r, levelRank) <= combo.primaryRank) continue;
      const cnt = unseenByRank[r] ?? 0;
      if (cnt >= 2) return false;
      if (r < 15 && cnt === 1 && unseenWilds >= 1) return false;
    }
    return true;
  }

  if (combo.type === 'triple' || combo.type === 'full_house') {
    for (let r = 2; r <= 14; r++) {
      if (getRankPower(r, levelRank) <= combo.primaryRank) continue;
      const cnt = unseenByRank[r] ?? 0;
      const nonWild = r === levelRank ? Math.max(0, cnt - unseenWilds) : cnt;
      if (nonWild + unseenWilds >= 3) return false;
    }
    return true;
  }

  if (combo.type === 'straight') {
    for (const seq of STRAIGHT_SEQS) {
      if (seq.high <= combo.primaryRank) continue;
      let missing = 0;
      for (const r of seq.ranks) {
        if ((unseenByRank[r] ?? 0) === 0) missing++;
      }
      if (missing <= unseenWilds) return false;
    }
    return true;
  }

  if (combo.type === 'tube') {
    for (const seq of TUBE_SEQS) {
      if (seq.high <= combo.primaryRank) continue;
      let missing = 0;
      for (const r of seq.ranks) {
        missing += Math.max(0, 2 - (unseenByRank[r] ?? 0));
      }
      if (missing <= unseenWilds) return false;
    }
    return true;
  }

  if (combo.type === 'plate') {
    for (const seq of PLATE_SEQS) {
      if (seq.high <= combo.primaryRank) continue;
      let missing = 0;
      for (const r of seq.ranks) {
        missing += Math.max(0, 3 - (unseenByRank[r] ?? 0));
      }
      if (missing <= unseenWilds) return false;
    }
    return true;
  }

  return false;
}

// ==================== TABLE HISTORY INFERENCE ====================

interface TableInference {
  /** Combo types where opponents showed weakness (passed on low/mid plays) */
  oppWeakTypes: Set<ComboType>;
  /** Combo types that teammate recently led (preferred shapes for feeding!) */
  teammateLeadTypes: Set<ComboType>;
}

function inferFromHistory(
  seat: SeatIndex,
  trickHistory?: TrickHistoryEntry[]
): TableInference {
  const oppWeakTypes = new Set<ComboType>();
  const teammateLeadTypes = new Set<ComboType>();
  if (!trickHistory || trickHistory.length === 0) {
    return { oppWeakTypes, teammateLeadTypes };
  }

  const myTeam = getSeatTeam(seat);
  const teammate = getTeammateSeat(seat);
  let lastPlay: TrickHistoryEntry | null = null;
  let consecutivePasses = 0;

  for (const ev of trickHistory) {
    if (ev.type === 'play') {
      if (ev.seat === teammate && (!lastPlay || consecutivePasses >= 2) && ev.comboType) {
        teammateLeadTypes.add(ev.comboType);
      }
      lastPlay = ev;
      consecutivePasses = 0;
    } else if (ev.type === 'pass') {
      consecutivePasses++;
      if (
        lastPlay &&
        lastPlay.comboType &&
        (lastPlay.bombTier ?? 0) === 0 &&
        getSeatTeam(ev.seat) !== myTeam &&
        (lastPlay.primaryRank ?? 15) <= 11
      ) {
        oppWeakTypes.add(lastPlay.comboType);
      }
    }
  }

  return { oppWeakTypes, teammateLeadTypes };
}

// ==================== GRANDMASTER TACTICAL EVALUATOR ====================

type RoundState = 'all_active' | 'ally_first' | 'opp_first';

interface ScoredDecision {
  combo: HandCombo;
  score: number;
  reason: string;
  breaksOptimalBomb: boolean;
  breaksNaturalGroup: boolean;
  wildsUsed: number;
  turnDelta: number;
  dedupKey: string;
  /** 1 = win now, 2..5 = mathematically forced checkmate in N steps, 0 = normal */
  guaranteedWinSteps: number;
  isTopControl: boolean;
  isExactPlanned: boolean;
}

function evaluateCandidatesMaster(params: {
  seat: SeatIndex;
  hand: Card[];
  levelRank: number;
  lastCombo: HandCombo | null;
  lastComboSeat: SeatIndex | null;
  seatCardCounts: Record<SeatIndex, number>;
  seatFinished: Record<SeatIndex, boolean>;
  playedCards?: Card[];
  remainingRankCounts?: Record<number, number>;
  finishOrder?: SeatIndex[];
  trickHistory?: TrickHistoryEntry[];
  useCardCounting: boolean;
}): {
  isLeading: boolean;
  trickHeldByTeammate: boolean;
  teammateHoldsStrong: boolean;
  isSupportRole: boolean;
  isSprintRole: boolean;
  roundState: RoundState;
  minOppCount: number;
  opp1Count: number;
  actorCount: number;
  teammateCount: number;
  teammateActive: boolean;
  baseSol: OptimalHandSolution;
  counter: CardCounter;
  scored: ScoredDecision[];
} {
  const {
    seat,
    hand,
    levelRank,
    lastCombo,
    lastComboSeat,
    seatCardCounts,
    seatFinished,
    playedCards,
    remainingRankCounts,
    finishOrder,
    trickHistory,
    useCardCounting,
  } = params;

  const isLeading = lastCombo === null || lastComboSeat === seat;
  const target = isLeading ? null : lastCombo;

  const myTeam = getSeatTeam(seat);
  const teammate = getTeammateSeat(seat);
  const nextSeat = ((seat + 1) % 4) as SeatIndex; // 下家 (opponent acting right after me!)
  const prevSeat = ((seat + 3) % 4) as SeatIndex; // 上家 (opponent who acted before me)

  const teammateActive = !seatFinished[teammate];
  const teammateCount = teammateActive ? seatCardCounts[teammate] : 0;
  const opp1Active = !seatFinished[nextSeat];
  const opp2Active = !seatFinished[prevSeat];
  const opp1Count = opp1Active ? seatCardCounts[nextSeat] : 99;
  const opp2Count = opp2Active ? seatCardCounts[prevSeat] : 99;
  const minOppCount = Math.min(opp1Count, opp2Count);
  const maxOppHand = Math.max(opp1Active ? opp1Count : 0, opp2Active ? opp2Count : 0);

  const actorCount =
    !isLeading && lastComboSeat !== null ? seatCardCounts[lastComboSeat] : 99;
  const trickHeldByTeammate = !isLeading && lastComboSeat === teammate;

  // Determine exact Round State: 冲双下 (ally_first) vs 防双下 (opp_first) vs 正常争夺 (all_active)
  let roundState: RoundState = 'all_active';
  if (finishOrder && finishOrder.length > 0) {
    roundState = getSeatTeam(finishOrder[0]) === myTeam ? 'ally_first' : 'opp_first';
  } else if (!teammateActive) {
    roundState = 'ally_first';
  } else if (!opp1Active || !opp2Active) {
    roundState = 'opp_first';
  }

  const baseSol = solveOptimalHand(hand, levelRank);
  const counter = buildCardCounter(
    hand,
    levelRank,
    maxOppHand,
    playedCards,
    remainingRankCounts
  );
  const inference = inferFromHistory(seat, trickHistory);

  // Dynamic Team Role Detection (掼蛋核心：冲双下 / 防双下 / 主攻 / 助攻)
  const isSupportRole =
    teammateActive &&
    (teammateCount <= 4 ||
      (teammateCount <= 6 && baseSol.turns >= 5 && hand.length >= teammateCount + 4) ||
      (roundState === 'opp_first' && teammateCount <= 6 && hand.length >= teammateCount + 3));

  const isSprintRole =
    roundState === 'ally_first' ||
    baseSol.turns <= 3 ||
    (hand.length <= 8 && (!teammateActive || hand.length <= teammateCount)) ||
    (roundState === 'opp_first' && !isSupportRole);

  const targetIsTopControl =
    target !== null &&
    useCardCounting &&
    isTopControlPlay(target, counter, levelRank);

  // Teammate holds strong control if: bomb, >= 5 cards, high single/pair/triple, top control, or teammate is sprinting!
  const teammateHoldsStrong =
    trickHeldByTeammate &&
    target !== null &&
    (target.bombTier > 0 ||
      target.cards.length >= 5 ||
      (target.type === 'single' && target.primaryRank >= 12) ||
      (target.type === 'pair' && target.primaryRank >= 11) ||
      (target.type === 'triple' && target.primaryRank >= 10) ||
      teammateCount <= 4 ||
      isSupportRole ||
      !opp1Active || // 下家已经走完，对家稳拿牌权！
      targetIsTopControl);

  const rawCandidates = findBeatingPlays(hand, target, levelRank);

  if (rawCandidates.length === 0) {
    return {
      isLeading,
      trickHeldByTeammate,
      teammateHoldsStrong,
      isSupportRole,
      isSprintRole,
      roundState,
      minOppCount,
      opp1Count,
      actorCount,
      teammateCount,
      teammateActive,
      baseSol,
      counter,
      scored: [],
    };
  }

  const plannedNonBombSigs = new Set(
    [...baseSol.multiCombos, ...baseSol.tailCombos].map((c) => cardSetSignature(c.cards))
  );
  const plannedBombSigs = new Set(baseSol.bombs.map((c) => cardSetSignature(c.cards)));

  const rankCounts = new Map<number, number>();
  for (const c of hand) {
    if (!isWildcard(c, levelRank)) {
      rankCounts.set(c.rank, (rankCounts.get(c.rank) ?? 0) + 1);
    }
  }

  const useFastRem = hand.length >= 15 && rawCandidates.length > 14;
  const scoredAll: ScoredDecision[] = [];

  // Pre-check whether our hand holds a clean feeder card if teammate is on 1-2 cards (for 抢权送队友!)
  const hasLowSingleFeed = baseSol.tailCombos.some(
    (c) => c.type === 'single' && c.primaryRank <= 10 && usesWildcardCount(c.cards, levelRank) === 0
  );
  const hasLowPairFeed = baseSol.tailCombos.some(
    (c) => c.type === 'pair' && c.primaryRank <= 10 && usesWildcardCount(c.cards, levelRank) === 0
  );

  // Track how many full-house kicker variants we've deeply evaluated per triple rank on large hands
  const fhEvaluatedPerTri = new Map<number, number>();
  const fhPlannedSigs = new Set(
    baseSol.multiCombos.filter((c) => c.type === 'full_house').map((c) => cardSetSignature(c.cards))
  );

  for (const cand of rawCandidates) {
    const candSig = cardSetSignature(cand.cards);

    // Fast skip 1: never waste beam search evaluating leading a bomb when holding 14+ cards!
    if (isLeading && cand.bombTier > 0 && hand.length >= 14) {
      scoredAll.push({
        combo: cand,
        score: -160 - cand.bombTier * 10,
        reason: '炸弹备选（建议保留）',
        breaksOptimalBomb: false,
        breaksNaturalGroup: false,
        wildsUsed: usesWildcardCount(cand.cards, levelRank),
        turnDelta: 1,
        dedupKey: `${cand.type}:${cand.cards.length}:${cand.primaryRank}:${cand.bombTier}`,
        guaranteedWinSteps: 0,
        isTopControl: false,
        isExactPlanned: plannedBombSigs.has(candSig),
      });
      continue;
    }

    // Fast skip 2: on large hands (>=14 cards), if a non-bomb play cannibalizes our optimal bomb/同花顺,
    // score it immediately as bomb-breaking without running beam search!
    if (
      hand.length >= 14 &&
      cand.bombTier === 0 &&
      baseSol.bombCardIds.size > 0 &&
      cand.cards.some((c) => baseSol.bombCardIds.has(c.id))
    ) {
      scoredAll.push({
        combo: cand,
        score: -210 - cand.primaryRank,
        reason: '会拆炸弹/同花顺',
        breaksOptimalBomb: true,
        breaksNaturalGroup: true,
        wildsUsed: usesWildcardCount(cand.cards, levelRank),
        turnDelta: -1,
        dedupKey: `${cand.type}:${cand.cards.length}:${cand.primaryRank}:${cand.bombTier}`,
        guaranteedWinSteps: 0,
        isTopControl: false,
        isExactPlanned: false,
      });
      continue;
    }

    // Fast skip 3: on large leading hands (>=14 cards), evaluate at most 2 kicker pairs per full-house triple
    // (always keeping the globally planned full house + cleanest kicker not in multiCardIds)
    if (isLeading && hand.length >= 14 && cand.type === 'full_house' && !fhPlannedSigs.has(candSig)) {
      const prevCnt = fhEvaluatedPerTri.get(cand.primaryRank) ?? 0;
      const touchesMulti = cand.cards.some((c) => baseSol.multiCardIds.has(c.id));
      if (prevCnt >= 2 || (prevCnt >= 1 && touchesMulti)) {
        continue;
      }
      fhEvaluatedPerTri.set(cand.primaryRank, prevCnt + 1);
    }

    const rem = removeCards(hand, cand.cards);
    const isWinNow = rem.length === 0;
    const remSol = isWinNow ? null : solveOptimalHand(rem, levelRank, { fast: useFastRem });

    const wildsUsed = usesWildcardCount(cand.cards, levelRank);
    const isExactPlanned =
      cand.bombTier > 0 ? plannedBombSigs.has(candSig) : plannedNonBombSigs.has(candSig);

    // Did a non-bomb play destroy bomb power that existed in our optimal global partition?
    const bombValueLost = isWinNow
      ? 0
      : cand.bombTier === 0
      ? Math.max(0, baseSol.bombValue - remSol!.bombValue)
      : 0;
    const breaksOptimalBomb = cand.bombTier === 0 && bombValueLost >= 16;

    const turnDelta = isWinNow ? baseSol.turns : baseSol.turns - remSol!.turns;
    const topControl = useCardCounting && isTopControlPlay(cand, counter, levelRank);

    // ==================== EXACT 1..5 STEP ENDGAME CHECKMATE SOLVER ====================
    let guaranteedWinSteps = 0;
    let isBombAnchorBait = false;

    if (isWinNow) {
      guaranteedWinSteps = 1;
    } else if (remSol!.turns === 1) {
      const lastPiece = remSol!.combos[0];
      if (cand.bombTier > 0 || topControl) {
        // Play unstoppable control now, win next turn with lastPiece!
        guaranteedWinSteps = 2;
      } else if (
        isLeading &&
        lastPiece &&
        lastPiece.bombTier > 0 &&
        minOppCount > cand.cards.length
      ) {
        // GENIUS GUANDAN BAIT: Lead weak tail card while keeping a Bomb as the final closer!
        // Nobody can go out on our tail card (minOppCount > cand.cards.length),
        // and our Bomb beats ANYTHING they play (or wins directly if they pass)!
        guaranteedWinSteps = 2;
        isBombAnchorBait = true;
      }
    } else if (
      remSol!.turns >= 2 &&
      remSol!.turns <= 4 &&
      (cand.bombTier > 0 || topControl)
    ) {
      // Count how many remaining combos are mathematically unstoppable controls (or bombs)
      let remControlCount = 0;
      for (const rc of remSol!.combos) {
        if (rc.bombTier > 0 || (useCardCounting && isTopControlPlay(rc, counter, levelRank))) {
          remControlCount++;
        }
      }
      // If at most 1 non-control tail remains, we have a FORCED N-STEP WIN CHAIN!
      if (remControlCount >= remSol!.turns - 1) {
        guaranteedWinSteps = remSol!.turns + 1;
      }
    }

    // Check if single/pair broke a natural pair/triple
    let breaksNaturalGroup = false;
    if (cand.type === 'single' && wildsUsed === 0) {
      const cnt = rankCounts.get(cand.cards[0].rank) ?? 1;
      if (cnt >= 2) breaksNaturalGroup = true;
    } else if (cand.type === 'pair') {
      for (const c of cand.cards) {
        if (!isWildcard(c, levelRank) && (rankCounts.get(c.rank) ?? 0) === 3) {
          breaksNaturalGroup = true;
          break;
        }
      }
    }

    let score = 0;
    let reason = '推荐出牌';

    if (guaranteedWinSteps === 1) {
      score = 10000;
      reason = '一手清场，直接走牌！';
    } else if (guaranteedWinSteps === 2) {
      if (isBombAnchorBait) {
        // Slightly prefer baiting small card + keeping bomb when opponent might hold a bigger bomb!
        const baitBonus = counter.oppBombDanger >= 0.25 ? 25 : -15;
        score = 5400 + baitBonus - cand.primaryRank * 2;
        reason = '先走小牌诱敌，留炸弹绝杀收尾！';
      } else {
        // Strictly prefer non-bomb top control (大王/顶张) over spending a bomb if both win in 2 steps!
        score = 5420 + (cand.bombTier === 0 ? 220 : 0) - cand.bombTier * 8;
        reason =
          cand.bombTier > 0
            ? '炸弹抢权，下轮一手清！'
            : '记牌顶张控场，下轮一手赢！';
      }
    } else if (
      guaranteedWinSteps >= 3 &&
      (!trickHeldByTeammate || cand.bombTier === 0) &&
      (guaranteedWinSteps === 3 || isSprintRole || minOppCount <= 6 || !isLeading)
    ) {
      // Play non-bomb top controls FIRST in the chain so bombs stay as insurance!
      score =
        4200 -
        guaranteedWinSteps * 320 +
        (cand.bombTier === 0 ? 220 : 0) -
        cand.bombTier * 9;
      reason =
        cand.bombTier > 0
          ? `炸弹强攻，${guaranteedWinSteps}手连控必胜！`
          : `大牌连控，${guaranteedWinSteps}手清场！`;
    } else {
      // ==================== CORE GLOBAL PARTITION DELTA ====================
      score = remSol!.score - baseSol.score;

      // Clean turn reduction is king (+18 per turn saved; fragmenting hand hurts)
      score += turnDelta * 18;

      // Shedding more cards cleanly while preserving high cards
      score += cand.cards.length * 4.5;
      score -= cand.primaryRank * 1.75;

      // Reward executing an exact combo directly from the optimal global hand partition
      if (isExactPlanned && cand.bombTier === 0) {
        score += 20;
      }

      // Hard structural protection: NEVER destroy an optimal bomb or 同花顺 for a normal play!
      if (breaksOptimalBomb) {
        score -= 185 + bombValueLost;
      }

      // Penalize breaking natural pairs/triples
      if (breaksNaturalGroup) {
        if (cand.type === 'single') {
          const cnt = rankCounts.get(cand.cards[0].rank) ?? 2;
          score -= cnt === 2 ? 18 : 30;
        } else {
          score -= 24;
        }
      }

      // Wildcard (逢人配) strict discipline
      if (wildsUsed > 0) {
        if (cand.type === 'straight_flush' || cand.bombTier >= 6) {
          score += 20;
        } else if (cand.bombTier >= 4) {
          score += actorCount <= 4 || minOppCount <= 4 || remSol!.turns <= 2 ? 12 : -26;
        } else if (remSol!.turns <= 2) {
          score += 14;
        } else {
          score -= wildsUsed * 52;
        }
      }

      if (isLeading) {
        // ==================== LEADING STRATEGY (出牌权大师策略) ====================
        if (cand.bombTier > 0) {
          score -= 135 + cand.bombTier * 8;
          reason = '炸弹备选（建议保留）';
        } else {
          // 1. Shed hard-to-follow multi-card structures early (低中段多张优先!)
          if (cand.cards.length >= 5) {
            const multiTypeBonus =
              cand.type === 'plate'
                ? 34
                : cand.type === 'tube'
                ? 32
                : cand.type === 'straight'
                ? 28
                : 25;
            score += multiTypeBonus;
            // Lead weaker multi-card combos first; save A-high / K-high boss combos for later entry!
            if (cand.primaryRank <= 11) score += 9;
            else if (cand.primaryRank >= 14 && remSol!.turns >= 3) score -= 11;

            if (cand.type === 'plate') reason = '大师拆牌·钢板高效清牌';
            else if (cand.type === 'tube') reason = '大师拆牌·三连对高效清牌';
            else if (cand.type === 'straight') reason = '大师拆牌·顺子高效清牌';
            else if (cand.type === 'full_house') reason = '大师拆牌·三带二顺手走牌';
          } else if (cand.type === 'triple') {
            score += 13;
            reason = '三张清手牌';
          } else if (cand.type === 'pair') {
            score += isExactPlanned ? 14 : 2;
            if (cand.primaryRank >= 15 && remSol!.turns >= 3) score -= 18;
            reason = isExactPlanned ? '自然对子稳健走牌' : '拆牌出对';
          } else if (cand.type === 'single') {
            if (isExactPlanned && !breaksNaturalGroup && wildsUsed === 0) {
              score += 6;
              reason = '出孤单牌，不拆好牌';
            } else {
              reason = '拆牌出单';
            }
            // Protect Jokers / Level cards / Aces early unless blocking 1-card 下家
            if (cand.primaryRank >= 15 && remSol!.turns >= 3 && opp1Count > 1) {
              score -= cand.primaryRank >= 16 ? 38 : 20;
            }
          }

          // 2. Exploit opponent weakness from pass history
          if (inference.oppWeakTypes.has(cand.type) && cand.primaryRank <= 12) {
            score += 14;
            if (cand.cards.length >= 2) reason = `针对对手断门·领出${cand.label.split(' ')[0]}`;
          }

          // 3. Teammate Feeding (精准送队友 — 严格校验下家是否会截胡!)
          if (teammateActive && !breaksOptimalBomb && wildsUsed === 0) {
            if (teammateCount === 1 && opp1Count > 1) {
              if (cand.type === 'single' && cand.primaryRank <= 12) {
                score += 250 - cand.primaryRank * 5;
                reason = '队友报单，精准送小单！';
              }
            } else if (teammateCount === 2 && opp1Count > 2) {
              if (cand.type === 'pair' && cand.primaryRank <= 12) {
                score += 240 - cand.primaryRank * 5;
                reason = '队友报双，精准送小对！';
              }
            } else if (teammateCount === 3 && opp1Count > 3) {
              if (cand.type === 'triple' && cand.primaryRank <= 12) {
                score += 165 - cand.primaryRank * 4;
                reason = '队友剩3张，精准送三张！';
              } else if (cand.type === 'pair' && cand.primaryRank <= 9 && turnDelta >= 1) {
                score += 45;
                reason = '助攻送小对，助队友冲刺';
              }
            } else if (teammateCount === 5 && isSupportRole && opp1Count > 5) {
              if (
                (cand.type === 'full_house' || cand.type === 'straight') &&
                cand.primaryRank <= 11
              ) {
                score += 85;
                reason = '助攻送5张牌型，助队友一手清！';
              }
            } else if (isSupportRole) {
              if (inference.teammateLeadTypes.has(cand.type) && cand.primaryRank <= 10 && turnDelta >= 1) {
                score += 32;
                reason = '顺队友牌路，精准传牌';
              } else if (cand.cards.length <= 2 && cand.primaryRank <= 9 && turnDelta >= 1) {
                score += 20;
                reason = '助攻掩护，传小牌给队友';
              }
            }
          }

          // 4. Opponent Blocking (严格防下家报单/报双 — 优先级高于盲目送牌!)
          if (opp1Count === 1) {
            if (cand.type === 'single' && !topControl && cand.primaryRank <= 14) {
              score -= 145; // NEVER feed a small/mid single into 1-card 下家!
              reason = '危险：会送下家单张走牌';
            } else if (cand.cards.length >= 2) {
              score += 54;
              reason = '下家报单，出多张防走牌！';
            } else if (cand.type === 'single' && (topControl || cand.primaryRank >= 15)) {
              score += 36;
              reason = '下家报单，大单顶牌封锁！';
            }
          } else if (opp1Count === 2) {
            if (cand.type === 'pair' && !topControl && cand.primaryRank <= 12) {
              score -= 90;
              reason = '危险：会送下家对子走牌';
            } else if (cand.cards.length >= 3) {
              score += 32;
              reason = '下家报双，出多张防走牌';
            }
          } else if (opp1Count === 3 && cand.type === 'triple' && !topControl && cand.primaryRank <= 11) {
            score -= 45;
          }
        }
      } else {
        // ==================== FOLLOWING STRATEGY (跟牌/顶牌/让牌/炸弹大师策略) ====================
        if (cand.bombTier > 0) {
          if (trickHeldByTeammate) {
            score -= 290;
            reason = '不炸队友牌';
          } else {
            // Distinguish WHICH opponent is dangerous (actorCount vs nextSeat vs roundState!)
            const highTierSavePenalty =
              cand.bombTier >= 6 && minOppCount >= 5 ? 24 : cand.type === 'four_jokers' && minOppCount >= 4 ? 32 : 0;

            if (actorCount <= 2) {
              score += 118 - cand.bombTier * 4 - highTierSavePenalty * 0.3;
              reason = '出牌对手报危，果断炸弹拦截！';
            } else if (
              actorCount <= 4 &&
              target &&
              (target.cards.length >= 2 || target.primaryRank >= 10)
            ) {
              score += 72 - cand.bombTier * 4 - highTierSavePenalty * 0.5;
              reason = '对手快走完，炸弹强势拦截！';
            } else if (roundState === 'ally_first' && actorCount <= 6) {
              score += 58 - cand.bombTier * 4 - highTierSavePenalty * 0.5;
              reason = '冲双下关键手，炸弹抢权！';
            } else if (roundState === 'opp_first' && actorCount <= 5) {
              score += 68 - cand.bombTier * 4 - highTierSavePenalty * 0.4;
              reason = '防双下保二游，果断炸弹拦截！';
            } else if (isSupportRole && teammateCount <= 3 && actorCount <= 7) {
              score += 48 - cand.bombTier * 4;
              reason = '炸弹护航，保队友抢头游！';
            } else if (
              target &&
              target.bombTier > 0 &&
              (actorCount <= 7 || isSprintRole || roundState !== 'all_active')
            ) {
              score += 36 - cand.bombTier * 3;
              reason = '大炸反压，夺回牌权！';
            } else if (
              remSol!.turns <= 2 &&
              baseSol.turns <= 4 &&
              target &&
              target.cards.length >= 2
            ) {
              score += 44 - cand.bombTier * 5;
              reason = '手牌极顺，炸弹抢权冲刺！';
            } else {
              score -= 108 + cand.bombTier * 8 + highTierSavePenalty;
              reason = '炸弹压牌（建议先保留）';
            }
          }
        } else {
          // Non-bomb follow
          if (turnDelta >= 1 && !breaksOptimalBomb && !breaksNaturalGroup && wildsUsed === 0) {
            score += 34;
            reason = topControl ? '不拆牌型·记牌顶张稳拿牌权' : '不拆牌型，最小代价压牌';
          } else if (!breaksOptimalBomb && wildsUsed === 0) {
            score += turnDelta >= 0 ? 8 : -16;
            reason =
              turnDelta < 0
                ? '会拆连牌，谨慎压牌'
                : breaksNaturalGroup
                ? '轻拆对子/三张压牌'
                : '稳健压牌';
          } else if (wildsUsed > 0) {
            reason = '需动用逢人配';
          } else {
            reason = '被迫拆炸弹';
          }

          // Teammate small-card blocking ("对家出小我顶大，防下家白嫖牌权")
          if (trickHeldByTeammate && !teammateHoldsStrong && opp1Active) {
            const isSmallMatePlay =
              target !== null &&
              ((target.type === 'single' && target.primaryRank <= 9) ||
                (target.type === 'pair' && target.primaryRank <= 8));
            if (
              isSmallMatePlay &&
              !breaksOptimalBomb &&
              !breaksNaturalGroup &&
              wildsUsed === 0 &&
              turnDelta >= 1 &&
              cand.primaryRank >= 11 &&
              cand.primaryRank <= 15
            ) {
              score += opp1Count <= 7 ? 38 : 20;
              reason = '对家出小牌，顺势顶大防下家！';
            }
          }

          // Block 1-card / 2-card 下家 with BIG card when following!
          if (opp1Count === 1 && cand.type === 'single' && !trickHeldByTeammate) {
            if (topControl || cand.primaryRank >= 14) {
              score += 56;
              reason = '下家报单，大单顶牌防走牌！';
            } else if (cand.primaryRank <= 11) {
              score -= 42;
            }
          } else if (opp1Count === 2 && cand.type === 'pair' && !trickHeldByTeammate) {
            if (topControl || cand.primaryRank >= 13) {
              score += 42;
              reason = '下家报双，大对顶牌防走牌！';
            } else if (cand.primaryRank <= 10) {
              score -= 30;
            }
          }

          // Grandmaster Lead-Capture Bonus ("抢牌权过桥" & "抢权送报单/报双队友"!)
          if (!trickHeldByTeammate && topControl && !breaksOptimalBomb) {
            const canFeedMate =
              teammateActive &&
              ((teammateCount === 1 && opp1Count > 1 && hasLowSingleFeed) ||
                (teammateCount === 2 && opp1Count > 2 && hasLowPairFeed));
            if (canFeedMate) {
              score += 56;
              reason = '记牌顶张抢权，下轮送队友抢头游！';
            } else if (remSol!.multiCombos.length >= 1 || remSol!.turns <= 4) {
              score += 22;
              reason = '记牌顶张稳抢牌权，顺势走连牌！';
            }
          }

          // Don't waste Jokers early on a tiny single when opponents still have plenty of cards
          if (
            cand.type === 'single' &&
            cand.primaryRank >= 16 &&
            target &&
            target.primaryRank <= 11 &&
            actorCount >= 6 &&
            opp1Count >= 4 &&
            !isSprintRole &&
            !(teammateActive && teammateCount <= 2)
          ) {
            score -= 28;
          }
        }
      }
    }

    const dedupKey = `${cand.type}:${cand.cards.length}:${cand.primaryRank}:${cand.bombTier}`;
    scoredAll.push({
      combo: cand,
      score,
      reason,
      breaksOptimalBomb,
      breaksNaturalGroup,
      wildsUsed,
      turnDelta,
      dedupKey,
      guaranteedWinSteps,
      isTopControl: topControl,
      isExactPlanned,
    });
  }

  // Deduplicate equivalent plays, keeping the cleanest/highest-scored card selection
  const bestByKey = new Map<string, ScoredDecision>();
  for (const item of scoredAll) {
    const prev = bestByKey.get(item.dedupKey);
    if (!prev || item.score > prev.score) {
      bestByKey.set(item.dedupKey, item);
    }
  }

  let deduped = Array.from(bestByKey.values()).sort((a, b) => b.score - a.score);

  // Filter out bomb-breaking non-bomb plays whenever safe non-bomb plays or actual bombs exist
  const safe = deduped.filter((d) => !d.breaksOptimalBomb);
  if (safe.length > 0) {
    deduped = safe;
  }

  return {
    isLeading,
    trickHeldByTeammate,
    teammateHoldsStrong,
    isSupportRole,
    isSprintRole,
    roundState,
    minOppCount,
    opp1Count,
    actorCount,
    teammateCount,
    teammateActive,
    baseSol,
    counter,
    scored: deduped,
  };
}

/**
 * Computes the Bot's next action: returns HandCombo to play, or null to PASS.
 */
export function decideBotPlay(ctx: BotContext): HandCombo | null {
  const {
    seat,
    difficulty,
    hand,
    levelRank,
    lastCombo,
    lastComboSeat,
    seatCardCounts,
    seatFinished,
    playedCards,
    finishOrder,
    trickHistory,
  } = ctx;
  if (hand.length === 0) return null;

  // ==================== EASY (初级：休闲陪练，基础出牌，不精算不记牌) ====================
  if (difficulty === 'easy') {
    const isLeading = lastCombo === null || lastComboSeat === seat;
    const target = isLeading ? null : lastCombo;
    const raw = findBeatingPlays(hand, target, levelRank);
    if (raw.length === 0) return null;

    // Take immediate 1-shot win
    const winNow = raw.find((c) => c.cards.length === hand.length);
    if (winNow) return winNow;

    const teammate = getTeammateSeat(seat);
    const trickHeldByTeammate = !isLeading && lastComboSeat === teammate;
    if (trickHeldByTeammate && Math.random() < 0.72) {
      return null;
    }

    const nonBombs = raw.filter((c) => c.bombTier === 0);
    if (isLeading) {
      // Casual play: pick loosely among smaller non-bomb plays (doesn't optimize global turns)
      const pool = nonBombs.length > 0 ? nonBombs : raw;
      const slice = pool.slice(0, Math.min(6, pool.length));
      return slice[Math.floor(Math.random() * slice.length)];
    }
    if (nonBombs.length > 0) {
      if (Math.random() < 0.18 && target && target.primaryRank >= 13) return null;
      return nonBombs[Math.floor(Math.random() * Math.min(2, nonBombs.length))];
    }
    const bombs = raw.filter((c) => c.bombTier > 0);
    if (bombs.length > 0 && !trickHeldByTeammate && Math.random() < 0.35) {
      return bombs[0];
    }
    return null;
  }

  // ==================== MEDIUM (中级：强力茶社老手) ====================
  // ==================== HARD (大师/托管：极致记牌 + 连控绝杀 + 团队战术) ====================
  const isHard = difficulty === 'hard';
  const analysis = evaluateCandidatesMaster({
    seat,
    hand,
    levelRank,
    lastCombo,
    lastComboSeat,
    seatCardCounts,
    seatFinished,
    playedCards,
    finishOrder,
    trickHistory: isHard ? trickHistory : undefined,
    useCardCounting: isHard,
  });

  if (analysis.scored.length === 0) return null;
  const best = analysis.scored[0];

  // 1. Always execute guaranteed 1..5-step checkmates!
  // (Only avoid bombing our own teammate unless we win immediately in 1 step!)
  if (best.guaranteedWinSteps === 1) {
    return best.combo;
  }
  if (
    best.guaranteedWinSteps >= 2 &&
    !(analysis.trickHeldByTeammate && best.combo.bombTier > 0) &&
    !(analysis.trickHeldByTeammate && analysis.teammateCount <= 2 && best.guaranteedWinSteps >= 3)
  ) {
    return best.combo;
  }

  // 2. Team Discipline when teammate currently holds the trick
  if (analysis.trickHeldByTeammate) {
    if (analysis.teammateHoldsStrong || analysis.isSupportRole) {
      return null;
    }
    // Against teammate's TINY card (e.g., 单4 / 对5) with 下家 still active:
    // Grandmaster (hard) smoothly blocks 下家 ("对家出小我顶大") with a clean mid-high card!
    const canSmartBlockNextOpp =
      isHard &&
      analysis.opp1Count < 99 &&
      best.combo.bombTier === 0 &&
      !best.breaksOptimalBomb &&
      !best.breaksNaturalGroup &&
      best.wildsUsed === 0 &&
      best.turnDelta >= 1 &&
      best.combo.primaryRank >= 11 &&
      best.combo.primaryRank <= 15 &&
      (analysis.opp1Count <= 7 || best.score >= 28);

    if (canSmartBlockNextOpp) {
      return best.combo;
    }
    return null;
  }

  // 3. Leading a fresh trick
  if (analysis.isLeading) {
    if (!isHard && analysis.scored.length >= 2) {
      const second = analysis.scored[1];
      if (second.combo.bombTier === 0 && best.score - second.score <= 4 && Math.random() < 0.2) {
        return second.combo;
      }
    }
    return best.combo;
  }

  // 4. Following an opponent — Bomb decision
  if (best.combo.bombTier > 0) {
    if (
      analysis.actorCount <= 2 ||
      (analysis.actorCount <= 4 && best.score >= 4) ||
      best.score >= 12
    ) {
      return best.combo;
    }
    return null;
  }

  // 5. Following an opponent — Normal pass ("忍一手") vs beat threshold
  const urgentBlock =
    analysis.actorCount <= 2 ||
    (analysis.opp1Count === 1 && lastCombo?.type === 'single') ||
    (analysis.opp1Count === 2 && lastCombo?.type === 'pair');

  const passThreshold = urgentBlock
    ? -95
    : analysis.actorCount <= 4 || analysis.roundState !== 'all_active'
    ? -38
    : analysis.isSprintRole
    ? -18
    : isHard
    ? -6
    : -12;

  if (best.score >= passThreshold) {
    return best.combo;
  }

  return null;
}

/**
 * Grandmaster Smart Hint Recommender:
 * Powered by the full global optimal solver, live 记牌器 card counting (incl. wildcards & bomb ceiling),
 * multi-step checkmate detection, and round-state (冲双下/防双下) team tactics!
 */
export function getSmartHints(ctx: SmartHintContext): SmartHint[] {
  if (ctx.hand.length === 0) return [];

  const analysis = evaluateCandidatesMaster({
    seat: ctx.seat,
    hand: ctx.hand,
    levelRank: ctx.levelRank,
    lastCombo: ctx.lastCombo,
    lastComboSeat: ctx.lastComboSeat,
    seatCardCounts: ctx.seatCardCounts,
    seatFinished: ctx.seatFinished,
    playedCards: ctx.playedCards,
    remainingRankCounts: ctx.remainingRankCounts,
    finishOrder: ctx.finishOrder,
    trickHistory: ctx.trickHistory,
    useCardCounting: true,
  });

  if (analysis.scored.length === 0) return [];

  const top = analysis.scored[0];
  const winNow = top.guaranteedWinSteps === 1;
  const forcedWin = top.guaranteedWinSteps >= 2;

  const advisePass =
    !analysis.isLeading &&
    !winNow &&
    !forcedWin &&
    (analysis.teammateHoldsStrong ||
      (analysis.trickHeldByTeammate && top.score < 22) ||
      (top.combo.bombTier > 0 && analysis.actorCount > 4 && top.score < 8) ||
      (top.score < -14 && analysis.actorCount > 4 && analysis.opp1Count > 2));

  // Build diverse top 8 recommendations so repeated taps cycle through genuinely distinct tactical plans!
  const picked: ScoredDecision[] = [];
  const seenTypes = new Map<string, number>();

  for (const item of analysis.scored) {
    if (picked.length >= 8) break;
    // Skip awful bomb-breaking or reckless wildcard-wasting suggestions after we already have 2+ clean hints
    if (picked.length >= 2 && item.score < -85 && analysis.isLeading) continue;

    const typeKey = item.combo.bombTier > 0 ? `bomb_${item.combo.bombTier}` : item.combo.type;
    const cnt = seenTypes.get(typeKey) ?? 0;
    if (analysis.isLeading && cnt >= 2 && analysis.scored.length > 6) continue;
    seenTypes.set(typeKey, cnt + 1);
    picked.push(item);
  }

  return picked.map((item, idx) => {
    let reason = item.reason;
    if (idx === 0 && advisePass) {
      if (analysis.teammateHoldsStrong || analysis.trickHeldByTeammate) {
        reason = '队友已控场，建议点「不出」让牌';
      } else if (item.combo.bombTier > 0) {
        reason = '对手牌还多，建议留炸弹先过';
      } else {
        reason = '压牌会拆好牌，建议先「不出」忍一手';
      }
    }
    return {
      combo: item.combo,
      reason,
      preferPass: advisePass,
    };
  });
}

/**
 * Grandmaster Tribute Selection (进贡 - highest eligible non-wildcard):
 * When multiple cards share the highest power (e.g., ♠A completing a Royal Straight Flush vs ♣A single),
 * evaluates `solveOptimalHand` on each removal so we NEVER break a Straight Flush or strong structure!
 */
export function decideBotTributeCard(hand: Card[], levelRank: number): string {
  const eligibleIds = getEligibleTributeCardIds(hand, levelRank);
  if (eligibleIds.length <= 1) return eligibleIds[0];

  const eligibleCards = hand.filter((c) => eligibleIds.includes(c.id));
  let bestId = eligibleCards[0].id;
  let bestScore = -Infinity;

  for (const card of eligibleCards) {
    const rem = removeCards(hand, [card]);
    const sol = solveOptimalHand(rem, levelRank);
    if (sol.score > bestScore) {
      bestScore = sol.score;
      bestId = card.id;
    }
  }
  return bestId;
}

/**
 * Grandmaster Return Tribute Selection (还贡 - <= 10 non-wildcard):
 * Evaluates exact remaining global hand quality via `solveOptimalHand`, AND avoids gifting
 * Guandan straight-pivot ranks (`5` and `10`, required by EVERY straight!) when an equally clean card exists!
 */
export function decideBotReturnCard(
  hand: Card[],
  levelRank: number,
  difficulty: BotDifficulty
): string {
  const eligibleIds = getEligibleReturnCardIds(hand, levelRank);
  const eligibleCards = hand.filter((c) => eligibleIds.includes(c.id));

  if (difficulty === 'easy') {
    return eligibleCards[Math.floor(Math.random() * eligibleCards.length)].id;
  }

  let bestId = eligibleCards[0].id;
  let bestScore = -Infinity;
  for (const card of eligibleCards) {
    const rem = removeCards(hand, [card]);
    const sol = solveOptimalHand(rem, levelRank);
    // Avoid gifting 5 or 10 (universal straight pivots in Guandan!) when a 2/3/4/6/7/8/9 keeps the same hand value
    const pivotPenalty = card.rank === 5 || card.rank === 10 ? 7.5 : 0;
    const score = sol.score - getCardPower(card, levelRank) * 1.45 - pivotPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestId = card.id;
    }
  }
  return bestId;
}
