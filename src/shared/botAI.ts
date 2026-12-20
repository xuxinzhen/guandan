import {
  type BotDifficulty,
  type Card,
  type HandCombo,
  type SeatIndex,
  getTeammateSeat,
} from './types.ts';
import {
  evaluateCombo,
  findBeatingPlays,
  getCardPower,
  getEligibleReturnCardIds,
  getEligibleTributeCardIds,
  getRankPower,
  isWildcard,
} from './guandanRules.ts';
import { type OptimalHandSolution, solveOptimalHand } from './handSolver.ts';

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
}

export interface SmartHint {
  combo: HandCombo;
  reason: string;
  preferPass?: boolean;
}

function removeCards(hand: Card[], toRemove: Card[]): Card[] {
  const removeIds = new Set(toRemove.map((c) => c.id));
  return hand.filter((c) => !removeIds.has(c.id));
}

function usesWildcardCount(cards: Card[], levelRank: number): number {
  return cards.filter((c) => isWildcard(c, levelRank)).length;
}

function cardSetSignature(cards: Card[]): string {
  return cards
    .map((c) => c.id)
    .sort()
    .join(',');
}

/**
 * Computes how many unseen cards of strictly higher rank remain in other players' hands.
 * Works with EITHER server `playedCards` OR client `remainingRankCounts` (记牌器)!
 */
function countUnseenHigherCards(
  rankPower: number,
  hand: Card[],
  levelRank: number,
  playedCards?: Card[],
  remainingRankCounts?: Record<number, number>
): { unseenHigherTotal: number; unseenHigherPairs: number; unseenHigherTriples: number } {
  let unseenHigherTotal = 0;
  let unseenHigherPairs = 0;
  let unseenHigherTriples = 0;

  if (remainingRankCounts) {
    for (let r = 2; r <= 16; r++) {
      if (getRankPower(r, levelRank) > rankPower) {
        const u = Math.max(0, remainingRankCounts[r] ?? 0);
        unseenHigherTotal += u;
        if (u >= 2) unseenHigherPairs++;
        if (u >= 3) unseenHigherTriples++;
      }
    }
    return { unseenHigherTotal, unseenHigherPairs, unseenHigherTriples };
  }

  const seenByRank = new Map<number, number>();
  for (const c of playedCards ?? []) {
    seenByRank.set(c.rank, (seenByRank.get(c.rank) ?? 0) + 1);
  }
  for (const c of hand) {
    seenByRank.set(c.rank, (seenByRank.get(c.rank) ?? 0) + 1);
  }

  for (let r = 2; r <= 16; r++) {
    if (getRankPower(r, levelRank) > rankPower) {
      const maxTotal = r >= 15 ? 2 : 8;
      const u = Math.max(0, maxTotal - (seenByRank.get(r) ?? 0));
      unseenHigherTotal += u;
      if (u >= 2) unseenHigherPairs++;
      if (u >= 3) unseenHigherTriples++;
    }
  }
  return { unseenHigherTotal, unseenHigherPairs, unseenHigherTriples };
}

/** Returns true if `combo` is mathematically unbeatable by any non-bomb play given card counting */
function isTopControlPlay(
  combo: HandCombo,
  hand: Card[],
  levelRank: number,
  playedCards?: Card[],
  remainingRankCounts?: Record<number, number>
): boolean {
  if (combo.bombTier > 0) return true;
  const { unseenHigherTotal, unseenHigherPairs, unseenHigherTriples } = countUnseenHigherCards(
    combo.primaryRank,
    hand,
    levelRank,
    playedCards,
    remainingRankCounts
  );
  if (combo.type === 'single') return unseenHigherTotal === 0;
  if (combo.type === 'pair') return unseenHigherPairs === 0;
  if (combo.type === 'triple' || combo.type === 'full_house') return unseenHigherTriples === 0;
  if (combo.type === 'straight' && combo.primaryRank === 14) return true;
  if (combo.type === 'tube' && combo.primaryRank === 14) return true;
  if (combo.type === 'plate' && combo.primaryRank === 14) return true;
  return false;
}

interface ScoredDecision {
  combo: HandCombo;
  score: number;
  reason: string;
  breaksOptimalBomb: boolean;
  wildsUsed: number;
  turnDelta: number;
  dedupKey: string;
  guaranteedWinSteps: number; // 1 = win now, 2 = win in 2 turns, 3 = win in 3 turns, 0 = normal
}

/**
 * Tournament-Grade Tactical Evaluator powered by `solveOptimalHand`:
 * Evaluates every candidate move by solving the EXACT global optimal partition of the remaining hand,
 * comparing turns saved, bomb preservation, wildcard ROI, team role (主攻/助攻/双下),
 * opponent danger, and exact 1/2/3-step endgame checkmate sequences!
 */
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
  useCardCounting: boolean;
}): {
  isLeading: boolean;
  trickHeldByTeammate: boolean;
  teammateHoldsStrong: boolean;
  isSupportRole: boolean;
  isSprintRole: boolean;
  minOppCount: number;
  opp1Count: number;
  baseSol: OptimalHandSolution;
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
    useCardCounting,
  } = params;

  const isLeading = lastCombo === null || lastComboSeat === seat;
  const target = isLeading ? null : lastCombo;

  const teammate = getTeammateSeat(seat);
  const nextSeat = ((seat + 1) % 4) as SeatIndex;
  const prevSeat = ((seat + 3) % 4) as SeatIndex;
  const teammateActive = !seatFinished[teammate];
  const teammateCount = seatCardCounts[teammate];
  const opp1Count = seatFinished[nextSeat] ? 99 : seatCardCounts[nextSeat];
  const opp2Count = seatFinished[prevSeat] ? 99 : seatCardCounts[prevSeat];
  const minOppCount = Math.min(opp1Count, opp2Count);
  const trickHeldByTeammate = !isLeading && lastComboSeat === teammate;

  // Dynamic Team Role Detection (掼蛋核心：主攻 vs 助攻 vs 争双下!)
  const isSupportRole = teammateActive && teammateCount <= 6 && hand.length >= teammateCount + 4;
  const isSprintRole = !teammateActive || (hand.length <= 8 && hand.length <= teammateCount);

  const teammateHoldsStrong =
    trickHeldByTeammate &&
    target !== null &&
    (target.bombTier > 0 ||
      target.cards.length >= 5 ||
      target.primaryRank >= 11 ||
      teammateCount <= 6 ||
      isSupportRole ||
      (useCardCounting &&
        isTopControlPlay(target, hand, levelRank, playedCards, remainingRankCounts)));

  const baseSol = solveOptimalHand(hand, levelRank);
  const rawCandidates = findBeatingPlays(hand, target, levelRank);

  if (rawCandidates.length === 0) {
    return {
      isLeading,
      trickHeldByTeammate,
      teammateHoldsStrong,
      isSupportRole,
      isSprintRole,
      minOppCount,
      opp1Count,
      baseSol,
      scored: [],
    };
  }

  // Signatures of exact planned combos in the optimal global hand partition
  const plannedNonBombSigs = new Set(
    [...baseSol.multiCombos, ...baseSol.tailCombos].map((c) => cardSetSignature(c.cards))
  );
  const plannedBombSigs = new Set(baseSol.bombs.map((c) => cardSetSignature(c.cards)));

  // Natural rank counts (excluding wildcards) for quick fine-grained tiebreakers
  const rankCounts = new Map<number, number>();
  for (const c of hand) {
    if (!isWildcard(c, levelRank)) {
      rankCounts.set(c.rank, (rankCounts.get(c.rank) ?? 0) + 1);
    }
  }

  const scoredAll: ScoredDecision[] = [];

  for (const cand of rawCandidates) {
    const rem = removeCards(hand, cand.cards);
    const isWinNow = rem.length === 0;
    const remSol = isWinNow ? null : solveOptimalHand(rem, levelRank);

    const wildsUsed = usesWildcardCount(cand.cards, levelRank);
    const candSig = cardSetSignature(cand.cards);
    const isExactPlanned =
      cand.bombTier > 0 ? plannedBombSigs.has(candSig) : plannedNonBombSigs.has(candSig);

    // Did a non-bomb play destroy bomb power that existed in our optimal global partition?
    const bombValueLost = isWinNow
      ? 0
      : cand.bombTier === 0
      ? Math.max(0, baseSol.bombValue - remSol!.bombValue)
      : 0;
    const breaksOptimalBomb = cand.bombTier === 0 && bombValueLost >= 18;

    // Exact global turn delta: positive means we REDUCED remaining turns cleanly!
    const turnDelta = isWinNow ? baseSol.turns : baseSol.turns - remSol!.turns;

    const topControl =
      useCardCounting &&
      isTopControlPlay(cand, hand, levelRank, playedCards, remainingRankCounts);

    // Exact 1 / 2 / 3-step Endgame Checkmate Detection!
    let guaranteedWinSteps = 0;
    if (isWinNow) {
      guaranteedWinSteps = 1;
    } else if (remSol!.turns === 1 && (cand.bombTier > 0 || topControl)) {
      guaranteedWinSteps = 2;
    } else if (
      remSol!.turns === 2 &&
      (cand.bombTier > 0 || topControl) &&
      (remSol!.bombs.length >= 1 ||
        remSol!.combos.some((c) =>
          isTopControlPlay(c, rem, levelRank, playedCards, remainingRankCounts)
        ))
    ) {
      guaranteedWinSteps = 3;
    }

    let score = 0;
    let reason = '推荐出牌';

    if (guaranteedWinSteps === 1) {
      score = 10000;
      reason = '一手出完，直接走牌！';
    } else if (guaranteedWinSteps === 2) {
      // Strongly prefer using a non-bomb top control card over spending a bomb if both win in 2 turns!
      score = 5200 + (cand.bombTier === 0 ? 180 : 0) - cand.bombTier * 8;
      reason = cand.bombTier > 0 ? '炸弹抢权，下轮一手清！' : '绝杀控场，下轮一手赢！';
    } else if (guaranteedWinSteps === 3 && (isSprintRole || minOppCount <= 5 || !isLeading)) {
      score = 2600 + (cand.bombTier === 0 ? 120 : 0) - cand.bombTier * 8;
      reason = cand.bombTier > 0 ? '连环强攻，三手必胜！' : '大牌连控，三手清场！';
    } else {
      // Core Global Delta: how much better is the remaining optimal hand?
      score = remSol!.score - baseSol.score;

      // Exact turn reduction bonus (if turnDelta === 1, we cleanly played 1 planned hand; if <= 0, we fragmented our hand!)
      score += turnDelta * 16;

      // Shedding more cards cleanly while keeping power low
      score += cand.cards.length * 4.2;
      score -= cand.primaryRank * 1.65;

      // Bonus for cleanly executing a combo straight from our global optimal partition!
      if (isExactPlanned && cand.bombTier === 0) {
        score += 18;
      }

      // Hard structural protection: NEVER destroy an optimal bomb or 同花顺 for a normal play!
      if (breaksOptimalBomb) {
        score -= 170 + bombValueLost;
      }

      // Check if single/pair broke a natural pair/triple
      let breaksNaturalGroup = false;
      if (cand.type === 'single' && wildsUsed === 0) {
        const cnt = rankCounts.get(cand.cards[0].rank) ?? 1;
        if (cnt >= 2) {
          breaksNaturalGroup = true;
          score -= cnt === 2 ? 16 : 28;
        }
      } else if (cand.type === 'pair') {
        for (const c of cand.cards) {
          if (!isWildcard(c, levelRank) && (rankCounts.get(c.rank) ?? 0) === 3) {
            breaksNaturalGroup = true;
            score -= 22;
          }
        }
      }

      // Wildcard (逢人配) discipline: preserve wildcards for bombs/同花顺/endgame!
      if (wildsUsed > 0) {
        if (cand.type === 'straight_flush' || cand.bombTier >= 6) {
          score += 18;
        } else if (cand.bombTier >= 4) {
          score += minOppCount <= 4 || remSol!.turns <= 2 ? 10 : -22;
        } else if (remSol!.turns <= 2) {
          score += 12;
        } else {
          score -= wildsUsed * 46;
        }
      }

      if (isLeading) {
        // ===== LEADING STRATEGY =====
        if (cand.bombTier > 0) {
          // Never lead a bomb unless guaranteed checkmate (handled above)
          score -= 125 + cand.bombTier * 6;
          reason = '炸弹备选（建议保留）';
        } else {
          if (cand.cards.length >= 5) {
            score += 28;
            if (cand.type === 'plate') reason = '最优拆牌·钢板高效走牌';
            else if (cand.type === 'tube') reason = '最优拆牌·三连对高效走牌';
            else if (cand.type === 'straight') reason = '最优拆牌·顺子高效走牌';
            else if (cand.type === 'full_house') reason = '最优拆牌·三带二顺手出牌';
          } else if (cand.type === 'triple') {
            score += 10;
            reason = '三张清手牌';
          } else if (cand.type === 'pair') {
            score += isExactPlanned ? 12 : 2;
            reason = isExactPlanned ? '自然对子走牌' : '拆牌出对';
          } else if (cand.type === 'single') {
            if (isExactPlanned && !breaksNaturalGroup && wildsUsed === 0) {
              score += 5;
              reason = '出孤单牌，不拆好牌';
            } else {
              reason = '拆牌出单';
            }
            // Hold onto Big/Small Jokers & Level cards when leading early/midgame unless blocking 1-card opponent!
            if (cand.primaryRank >= 15 && remSol!.turns >= 3 && opp1Count > 1) {
              score -= cand.primaryRank >= 16 ? 32 : 16;
            }
          }

          // Teammate Feeding (送队友!) — top tactical priority when teammate has 1-2 cards left!
          if (teammateActive && teammateCount === 1 && !breaksOptimalBomb && wildsUsed === 0) {
            if (cand.type === 'single' && cand.primaryRank <= 11) {
              score += 240 - cand.primaryRank * 4;
              reason = '队友剩1张，精准送小单！';
            }
          } else if (teammateActive && teammateCount === 2 && !breaksOptimalBomb && wildsUsed === 0) {
            if (cand.type === 'pair' && cand.primaryRank <= 11) {
              score += 230 - cand.primaryRank * 4;
              reason = '队友剩2张，精准送小对！';
            }
          } else if (isSupportRole && !breaksOptimalBomb && wildsUsed === 0) {
            if (cand.cards.length <= 2 && cand.primaryRank <= 10 && turnDelta >= 1) {
              score += 22;
              reason = '助攻掩护，顺手送小牌';
            }
          }

          // Opponent Blocking (顶牌!) when next opponent is dangerously low
          if (opp1Count === 1) {
            if (cand.type === 'single' && cand.primaryRank <= 13 && !topControl) {
              score -= 85; // NEVER feed a small single to a 1-card opponent!
            } else if (cand.cards.length >= 2) {
              score += 40;
              reason = '防下家单张走牌';
            } else if (cand.type === 'single' && (topControl || cand.primaryRank >= 15)) {
              score += 28;
              reason = '大单顶牌防下家';
            }
          } else if (opp1Count === 2) {
            if (cand.type === 'pair' && cand.primaryRank <= 11 && !topControl) {
              score -= 55;
            } else if (cand.cards.length >= 3) {
              score += 24;
            }
          }
        }
      } else {
        // ===== FOLLOWING STRATEGY =====
        if (cand.bombTier > 0) {
          if (trickHeldByTeammate) {
            score -= 260; // Never bomb teammate unless winning immediately!
            reason = '不炸队友牌';
          } else if (minOppCount <= 2) {
            score += 78 - cand.bombTier * 4;
            reason = '对手报危，果断炸弹拦截！';
          } else if (
            minOppCount <= 4 &&
            target &&
            (target.cards.length >= 2 || target.primaryRank >= 11)
          ) {
            score += 42 - cand.bombTier * 4;
            reason = '对手快走完，炸弹拦截！';
          } else if (isSupportRole && teammateCount <= 3 && minOppCount <= 6) {
            score += 36 - cand.bombTier * 4;
            reason = '炸弹保队友抢头游！';
          } else if (target && target.bombTier > 0 && (minOppCount <= 8 || isSprintRole)) {
            score += 22 - cand.bombTier * 3;
            reason = '大炸反压抢牌权';
          } else {
            // Keep bombs cleanly behind normal plays
            score -= 95 + cand.bombTier * 7;
            reason = '炸弹压牌（可先保留）';
          }
        } else {
          // Normal non-bomb follow
          if (turnDelta >= 1 && !breaksOptimalBomb && !breaksNaturalGroup && wildsUsed === 0) {
            score += 30;
            reason = topControl ? '不拆牌型·大牌稳拿牌权' : '不拆牌型，稳健压牌';
          } else if (!breaksOptimalBomb && wildsUsed === 0) {
            score += turnDelta >= 0 ? 6 : -14;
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

          // Block 1-card next opponent with HIGH single when following a single!
          if (opp1Count === 1 && cand.type === 'single' && !trickHeldByTeammate) {
            if (topControl || cand.primaryRank >= 14) {
              score += 38;
              reason = '大单顶牌，防下家走牌';
            } else if (cand.primaryRank <= 10) {
              score -= 26;
            }
          }

          // Don't burn Jokers early against a weak single when a smaller clean card can beat it
          if (
            cand.type === 'single' &&
            cand.primaryRank >= 16 &&
            target &&
            target.primaryRank <= 11 &&
            minOppCount >= 5 &&
            !isSprintRole
          ) {
            score -= 22;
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
      wildsUsed,
      turnDelta,
      dedupKey,
      guaranteedWinSteps,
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

  // Filter out bomb-breaking non-bomb plays whenever clean plays or actual bombs exist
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
    minOppCount,
    opp1Count,
    baseSol,
    scored: deduped,
  };
}

/**
 * Computes the Bot's next action: returns HandCombo to play, or null to PASS.
 */
export function decideBotPlay(ctx: BotContext): HandCombo | null {
  const { seat, difficulty, hand, levelRank, lastCombo, lastComboSeat, seatCardCounts, seatFinished, playedCards } = ctx;
  if (hand.length === 0) return null;

  // ==================== EASY (初级：休闲陪练，但懂基本不拆炸弹) ====================
  if (difficulty === 'easy') {
    const analysis = evaluateCandidatesMaster({
      seat,
      hand,
      levelRank,
      lastCombo,
      lastComboSeat,
      seatCardCounts,
      seatFinished,
      playedCards,
      useCardCounting: false,
    });
    if (analysis.scored.length === 0) return null;
    if (analysis.scored[0].guaranteedWinSteps === 1) return analysis.scored[0].combo;
    if (analysis.trickHeldByTeammate && (analysis.teammateHoldsStrong || Math.random() < 0.55)) {
      return null;
    }
    const nonBombs = analysis.scored.filter((s) => s.combo.bombTier === 0);
    if (analysis.isLeading) {
      const pool = nonBombs.length > 0 ? nonBombs.slice(0, Math.min(3, nonBombs.length)) : analysis.scored;
      return pool[Math.floor(Math.random() * pool.length)].combo;
    }
    if (nonBombs.length > 0 && nonBombs[0].score >= -28) {
      return nonBombs[0].combo;
    }
    const bombs = analysis.scored.filter((s) => s.combo.bombTier > 0);
    if (bombs.length > 0 && !analysis.trickHeldByTeammate && (analysis.minOppCount <= 4 || Math.random() < 0.28)) {
      return bombs[0].combo;
    }
    return null;
  }

  // ==================== MEDIUM (中级：老手级全局拆牌+团队配合) ====================
  // ==================== HARD (高级：大师级记牌+算顶牌+三步杀局) ====================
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
    useCardCounting: isHard,
  });

  if (analysis.scored.length === 0) return null;
  const best = analysis.scored[0];

  // Always execute guaranteed 1/2/3-step checkmates!
  if (best.guaranteedWinSteps > 0) {
    return best.combo;
  }

  // Team discipline: respect teammate's control!
  if (analysis.trickHeldByTeammate) {
    if (analysis.teammateHoldsStrong || analysis.isSupportRole) {
      return null;
    }
    // Only overtake teammate's small card if next opponent is about to finish (<= 2 cards) AND we can block cleanly with high card
    const nextOppDangerous = analysis.opp1Count <= 2;
    if (!nextOppDangerous || best.combo.bombTier > 0 || best.turnDelta < 1 || best.combo.primaryRank < 12) {
      return null;
    }
  }

  if (analysis.isLeading) {
    // Medium occasionally picks between top 2 close clean leads for natural variety; Hard always plays #1 optimal move
    if (!isHard && analysis.scored.length >= 2) {
      const second = analysis.scored[1];
      if (second.combo.bombTier === 0 && best.score - second.score <= 5 && Math.random() < 0.22) {
        return second.combo;
      }
    }
    return best.combo;
  }

  // Following: bomb vs pass decision
  if (best.combo.bombTier > 0) {
    if (analysis.minOppCount <= 3 || best.score >= 8) {
      return best.combo;
    }
    return null;
  }

  // Normal follow threshold: pass ("忍一手") when beating degrades hand structure too much
  const passThreshold =
    analysis.minOppCount <= 2
      ? -65
      : analysis.minOppCount <= 4
      ? -30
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
 * Master-Level Smart Hint Recommender (uses exact same global optimal solver + live 记牌器 card counting!).
 * Diversifies top recommendations so repeated clicks cycle cleanly through distinct strategic choices.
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
    useCardCounting: true,
  });

  if (analysis.scored.length === 0) return [];

  const winNow = analysis.scored[0].guaranteedWinSteps === 1;
  const advisePass =
    !analysis.isLeading &&
    !winNow &&
    analysis.scored[0].guaranteedWinSteps === 0 &&
    (analysis.teammateHoldsStrong ||
      (analysis.scored[0].combo.bombTier > 0 && analysis.minOppCount > 4 && analysis.scored[0].score < 0) ||
      (analysis.scored[0].score < -18 && analysis.minOppCount > 4));

  // Build diverse top 8 recommendations (prioritizing #1 Grandmaster move, then distinct types/ranks)
  const picked: ScoredDecision[] = [];
  const seenTypes = new Map<string, number>();

  for (const item of analysis.scored) {
    if (picked.length >= 8) break;
    const typeKey = item.combo.bombTier > 0 ? `bomb_${item.combo.bombTier}` : item.combo.type;
    const cnt = seenTypes.get(typeKey) ?? 0;
    // Allow at most 3 hints of the same type when leading so user sees e.g. 顺子 -> 三带二 -> 对子 -> 单张!
    if (analysis.isLeading && cnt >= 3 && analysis.scored.length > 8) continue;
    seenTypes.set(typeKey, cnt + 1);
    picked.push(item);
  }

  return picked.map((item, idx) => {
    let reason = item.reason;
    if (idx === 0 && advisePass) {
      if (analysis.teammateHoldsStrong) {
        reason = '队友已控场，建议点「不出」';
      } else if (item.combo.bombTier > 0) {
        reason = '对手牌还多，建议保留炸弹先过';
      } else {
        reason = '压牌代价较大，可考虑先「不出」';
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
 * Bot chooses which card to Tribute (进贡 - must be among highest eligible non-wildcards).
 */
export function decideBotTributeCard(hand: Card[], levelRank: number): string {
  const eligible = getEligibleTributeCardIds(hand, levelRank);
  return eligible[0];
}

/**
 * Bot chooses which card to Return Tribute (还贡 - <= 10 non-wildcard).
 * Evaluates exact remaining hand quality via `solveOptimalHand` so Medium & Hard bots
 * NEVER break a straight, tube, plate, pair, or bomb when returning tribute!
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
    // Maximize remaining global hand score while giving away the weakest possible card
    const score = sol.score - getCardPower(card, levelRank) * 1.4;
    if (score > bestScore) {
      bestScore = score;
      bestId = card.id;
    }
  }
  return bestId;
}
