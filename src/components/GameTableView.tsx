import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Copy,
  Crown,
  Eye,
  FastForward,
  Grid2x2,
  Layers,
  LogOut,
  Maximize2,
  Megaphone,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Music,
  Play,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BOT_DIFFICULTY_LABELS,
  BotDifficulty,
  ChatBubble,
  ChatMood,
  FUNNY_VOICE_LINES,
  FunnyVoiceLine,
  LanInfo,
  PublicRoomState,
  SeatIndex,
  SeatInfo,
  Suit,
  formatRankLabel,
  getSeatTeam,
  getTeammateSeat,
} from '../shared/types.ts';
import {
  canBeat,
  evaluateCombo,
  getEligibleReturnCardIds,
  getEligibleTributeCardIds,
  sortHand,
} from '../shared/guandanRules.ts';
import { getSmartHints } from '../shared/botAI.ts';
import {
  AUTO_GROUP_MODES,
  AutoGroupMode,
  CardColumn,
  buildHandColumns,
  findAllStraightFlushes,
} from '../shared/handGrouping.ts';
import { CardSize, PlayingCard } from './PlayingCard.tsx';
import { TableEffectsOverlay, TableVfxEvent, VictoryConfetti } from './TableEffectsOverlay.tsx';
import { AudioMixState, soundEngine } from '../client/sound.ts';

const DIFFICULTIES: BotDifficulty[] = ['easy', 'medium', 'hard'];

const FINISH_LABELS: Record<number, string> = {
  1: '头游',
  2: '二游',
  3: '三游',
  4: '末游',
};

// Display order for 记牌器 (same as 边锋掼蛋: 大 小 2 A K Q J 10 9 8 7 6 5 4 3)
const COUNTER_RANKS: { rank: number; label: string }[] = [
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

const SUIT_DOTS: { suit: Suit; sym: string; red: boolean }[] = [
  { suit: 'spades', sym: '♠', red: false },
  { suit: 'hearts', sym: '♥', red: true },
  { suit: 'clubs', sym: '♣', red: false },
  { suit: 'diamonds', sym: '♦', red: true },
];

interface GameTableViewProps {
  state: PublicRoomState;
  lanInfo: LanInfo | null;
  toastError: string | null;
  onSit: (seatIndex: SeatIndex) => void;
  onStand: () => void;
  onSetBotDifficulty: (opts: { seatIndex?: SeatIndex; difficulty: BotDifficulty; applyAll?: boolean }) => void;
  onUpdateSettings: (opts: { enableTribute?: boolean; startingLevel?: number; defaultBotDifficulty?: BotDifficulty }) => void;
  onStartGame: () => void;
  onReturnToSeating: () => void;
  onPlayCards: (cardIds: string[]) => void;
  onPass: () => void;
  onTributeAction: (cardId: string) => void;
  onQuickChat: (payload: { text: string; voiceKey?: string; mood?: ChatMood }) => void;
  onSetManaged: (managed: boolean) => void;
  onLeaveRoom: () => void;
  onOpenRules: () => void;
}

export const GameTableView: React.FC<GameTableViewProps> = ({
  state,
  lanInfo,
  toastError,
  onSit,
  onStand,
  onSetBotDifficulty,
  onUpdateSettings,
  onStartGame,
  onReturnToSeating,
  onPlayCards,
  onPass,
  onTributeAction,
  onQuickChat,
  onSetManaged,
  onLeaveRoom,
  onOpenRules,
}) => {
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [forceLandscape, setForceLandscape] = useState(false);

  // Card selection & Vertical-Column Grouping state (Auto + Manual)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [autoGroupMode, setAutoGroupMode] = useState<AutoGroupMode>('rank');
  const [manualColumns, setManualColumns] = useState<string[][]>([]);
  const [hintIndex, setHintIndex] = useState(0);
  const [sfIndex, setSfIndex] = useState(0);

  // Audio Mixer, Card Counter, Auto-Pass & Overlays
  const [audioMix, setAudioMix] = useState<AudioMixState>(() => soundEngine.getMixState());
  const [audioPanelOpen, setAudioPanelOpen] = useState(false);
  const [showCounter, setShowCounter] = useState(() =>
    typeof window !== 'undefined' ? !(window.innerWidth < 680 && window.innerHeight >= window.innerWidth) : true
  );
  const [autoPass, setAutoPass] = useState<boolean>(() => {
    try {
      return localStorage.getItem('guandan_auto_pass') === '1';
    } catch {
      return false;
    }
  });
  const [confirmModal, setConfirmModal] = useState<'leave' | 'reseat' | null>(null);
  const [showLevelIntro, setShowLevelIntro] = useState(false);
  const [tableVfx, setTableVfx] = useState<TableVfxEvent | null>(null);
  const [isTableShaking, setIsTableShaking] = useState<boolean>(false);
  const [chatCooldownUntil, setChatCooldownUntil] = useState<number>(0);
  const [chatClock, setChatClock] = useState<number>(() => Date.now());
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Touch & pointer drag-select + double-tap column select refs
  const dragModeRef = useRef<'select' | 'deselect' | null>(null);
  const dragEndedAtRef = useRef<number>(0);
  const lastTouchCardRef = useRef<string | null>(null);
  const lastTapRef = useRef<{
    cardId: string;
    colId: string;
    ts: number;
    wasAllSelected: boolean;
  } | null>(null);
  const lastHintTapRef = useRef<number>(0);
  const hintActiveRef = useRef<boolean>(false);

  // State change trackers for sound & voice callouts
  const prevTurnRef = useRef<SeatIndex | null>(null);
  const prevActionTsRef = useRef<number>(0);
  const prevPhaseRef = useRef(state.phase);
  const prevRoundRef = useRef(state.roundNumber);
  const prevFinishLenRef = useRef(state.finishOrder.length);
  const prevJiefengRef = useRef<string | null>(null);
  const lastPlayedChatIdRef = useRef<string | null>(
    state.recentChats.length > 0 ? state.recentChats[state.recentChats.length - 1].id : null
  );

  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewport({ w, h });
      if (w > h) setForceLandscape(false);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  useEffect(() => {
    const handlePointerUp = () => {
      if (dragModeRef.current !== null) {
        dragEndedAtRef.current = Date.now();
      }
      dragModeRef.current = null;
      lastTouchCardRef.current = null;
    };
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('touchend', handlePointerUp);
    window.addEventListener('touchcancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('touchend', handlePointerUp);
      window.removeEventListener('touchcancel', handlePointerUp);
    };
  }, []);

  // New round: reset manual columns, show brief Level Card intro ("2 级牌"), play deal shimmer!
  useEffect(() => {
    if (state.roundNumber !== prevRoundRef.current) {
      prevRoundRef.current = state.roundNumber;
      setManualColumns([]);
      setAutoGroupMode('rank');
      setSelectedIds(new Set());
      if (state.roundNumber > 0) {
        soundEngine.playDealChime();
        setShowLevelIntro(true);
        const t = setTimeout(() => setShowLevelIntro(false), 1850);
        return () => clearTimeout(t);
      }
    }
  }, [state.roundNumber]);

  // Prune played cards from selectedIds & manualColumns
  useEffect(() => {
    const handIds = new Set(state.myHand.map((c) => c.id));
    setSelectedIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (handIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
    setManualColumns((prev) => {
      const cleaned = prev
        .map((col) => col.filter((id) => handIds.has(id)))
        .filter((col) => col.length > 0);
      return cleaned.length === prev.length &&
        cleaned.every((g, i) => g.length === prev[i].length)
        ? prev
        : cleaned;
    });
    setHintIndex(0);
    setSfIndex(0);
    hintActiveRef.current = false;
    lastHintTapRef.current = 0;
  }, [state.myHand, state.lastComboSeat, state.currentTurn]);

  // Turn audio cue & "要不起" alert
  const isMyTurn = state.phase === 'playing' && state.mySeat !== null && state.currentTurn === state.mySeat;
  const isLeading =
    state.lastCombo === null || (state.mySeat !== null && state.lastComboSeat === state.mySeat);

  const smartHints = useMemo(() => {
    if (!isMyTurn || state.myHand.length === 0 || state.mySeat === null) return [];
    const seatCardCounts = {
      0: state.seats[0].cardCount,
      1: state.seats[1].cardCount,
      2: state.seats[2].cardCount,
      3: state.seats[3].cardCount,
    } as Record<SeatIndex, number>;
    const seatFinished = {
      0: state.seats[0].finishedOrder !== null,
      1: state.seats[1].finishedOrder !== null,
      2: state.seats[2].finishedOrder !== null,
      3: state.seats[3].finishedOrder !== null,
    } as Record<SeatIndex, boolean>;

    return getSmartHints({
      seat: state.mySeat,
      hand: state.myHand,
      levelRank: state.currentLevelRank,
      lastCombo: isLeading ? null : state.lastCombo,
      lastComboSeat: isLeading ? null : state.lastComboSeat,
      seatCardCounts,
      seatFinished,
      remainingRankCounts: state.remainingRankCounts,
      finishOrder: state.finishOrder,
    });
  }, [
    isMyTurn,
    isLeading,
    state.mySeat,
    state.myHand,
    state.lastCombo,
    state.lastComboSeat,
    state.currentLevelRank,
    state.seats,
    state.remainingRankCounts,
    state.finishOrder,
  ]);

  const cannotBeatTrick = isMyTurn && !isLeading && smartHints.length === 0;
  const isMyManaged = Boolean(state.mySeat !== null && state.seats[state.mySeat]?.isManaged);

  useEffect(() => {
    if (isMyTurn && prevTurnRef.current !== state.mySeat && !isMyManaged) {
      if (cannotBeatTrick) {
        soundEngine.playCannotBeat();
        soundEngine.playPassVoice(true);
      } else {
        soundEngine.playTurnAlert();
      }
    }
    prevTurnRef.current = state.currentTurn;
  }, [isMyTurn, cannotBeatTrick, isMyManaged, state.currentTurn, state.mySeat]);

  // Auto-pass when player cannot beat the table and has enabled "要不起自动过"
  useEffect(() => {
    if (!autoPass || !cannotBeatTrick || isMyManaged || state.phase !== 'playing') return;
    const timer = setTimeout(() => {
      setSelectedIds(new Set());
      hintActiveRef.current = false;
      onPass();
    }, 900);
    return () => clearTimeout(timer);
  }, [autoPass, cannotBeatTrick, isMyManaged, state.phase, state.currentTurn, state.lastComboSeat, onPass]);

  // Dismiss active-game confirmation modal automatically if phase returns to seating
  useEffect(() => {
    if (state.phase === 'seating') {
      setConfirmModal(null);
    }
  }, [state.phase]);

  // Helper to fire transient table combo VFX + optional micro-shake (without remounting hand DOM)
  const triggerTableVfx = (vfx: TableVfxEvent, durationMs = 980, shake = false) => {
    setTableVfx(vfx);
    if (shake) {
      setIsTableShaking(false);
      requestAnimationFrame(() => setIsTableShaking(true));
      setTimeout(() => setIsTableShaking(false), 360);
    }
    setTimeout(() => {
      setTableVfx((cur) => (cur?.key === vfx.key ? null : cur));
    }, durationMs);
  };

  // Play action SFX + Real Sweet Female Voice Callout + rich card combo VFX!
  useEffect(() => {
    let newestTs = prevActionTsRef.current;
    let newestSeat: SeatInfo | null = null;
    for (const s of state.seats) {
      if (s.lastAction && s.lastAction.timestamp > newestTs) {
        newestTs = s.lastAction.timestamp;
        newestSeat = s;
      }
    }
    if (newestSeat?.lastAction && newestTs > prevActionTsRef.current) {
      prevActionTsRef.current = newestTs;
      const act = newestSeat.lastAction;
      const actorName = newestSeat.name.replace(/\s*\(.*?\)/, '');

      if (act.type === 'play' && act.combo) {
        const combo = act.combo;
        if (combo.type === 'four_jokers') {
          soundEngine.playFourJokersBlast();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
          triggerTableVfx(
            { key: newestTs, kind: 'four_jokers', title: '天王炸', subtitle: `${actorName} 霸气清场` },
            1150,
            true
          );
        } else if (combo.type === 'straight_flush') {
          soundEngine.playStraightFlushFanfare();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
          triggerTableVfx(
            { key: newestTs, kind: 'straight_flush', title: '同花顺', subtitle: `${actorName} 绝杀同花` },
            1050,
            true
          );
        } else if (combo.type === 'bomb') {
          soundEngine.playBomb();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
          triggerTableVfx(
            { key: newestTs, kind: 'bomb', title: `${combo.cards.length}炸`, subtitle: `${actorName} 炸翻全场` },
            980,
            true
          );
        } else if (combo.type === 'straight') {
          soundEngine.playStraightSweep();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
          triggerTableVfx({ key: newestTs, kind: 'straight', title: '顺子' }, 860, false);
        } else if (combo.type === 'tube') {
          soundEngine.playStraightSweep();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
          triggerTableVfx({ key: newestTs, kind: 'tube', title: '三连对' }, 860, false);
        } else if (combo.type === 'plate') {
          soundEngine.playStraightSweep();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
          triggerTableVfx({ key: newestTs, kind: 'plate', title: '钢板' }, 860, false);
        } else if (combo.type === 'full_house') {
          soundEngine.playCardSnap();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
          triggerTableVfx({ key: newestTs, kind: 'full_house', title: '三带二' }, 760, false);
        } else {
          soundEngine.playCardSnap();
          soundEngine.playComboVoice(combo, state.currentLevelRank);
        }
      } else if (act.type === 'pass') {
        soundEngine.playPass();
        soundEngine.playPassVoice(false);
      }
    }
  }, [state.seats, state.currentLevelRank]);

  // Play hilarious QQ-DouDiZhu-style funny voices & auto-expire speech bubbles for everyone in room
  useEffect(() => {
    if (state.recentChats.length === 0) return;
    const latest = state.recentChats[state.recentChats.length - 1];
    if (latest.id !== lastPlayedChatIdRef.current) {
      lastPlayedChatIdRef.current = latest.id;
      setChatClock(Date.now());
      if (latest.voiceKey) {
        soundEngine.playFunnyVoice(latest.voiceKey);
      } else {
        soundEngine.playChatPop();
      }
    }
    const timer = setTimeout(() => {
      setChatClock(Date.now());
    }, 4800);
    return () => clearTimeout(timer);
  }, [state.recentChats]);

  // 头游 & 接风 real sweet female voice callouts + 接风 VFX
  useEffect(() => {
    if (state.finishOrder.length > prevFinishLenRef.current) {
      if (state.finishOrder.length === 1) {
        soundEngine.playEventVoice('first_out');
      }
    }
    prevFinishLenRef.current = state.finishOrder.length;
  }, [state.finishOrder]);

  useEffect(() => {
    if (state.jiefengNotice && state.jiefengNotice !== prevJiefengRef.current) {
      soundEngine.playJiefengChime();
      soundEngine.playEventVoice('jiefeng');
      triggerTableVfx(
        { key: Date.now(), kind: 'jiefeng', title: '接风成功', subtitle: state.jiefengNotice },
        1050,
        false
      );
    }
    prevJiefengRef.current = state.jiefengNotice;
  }, [state.jiefengNotice]);

  useEffect(() => {
    if ((state.phase === 'round_over' || state.phase === 'match_over') && prevPhaseRef.current === 'playing') {
      soundEngine.playWin();
    }
    prevPhaseRef.current = state.phase;
  }, [state.phase]);

  const showTempNotice = (msg: string) => {
    setLocalNotice(msg);
    setTimeout(() => setLocalNotice((cur) => (cur === msg ? null : cur)), 2000);
  };

  // Layout mode detection
  const effectiveW = forceLandscape ? viewport.h : viewport.w;
  const effectiveH = forceLandscape ? viewport.w : viewport.h;
  const isCompactLandscape = effectiveH <= 540 && effectiveW > effectiveH;
  const isMobilePortrait = !forceLandscape && viewport.w < 680 && viewport.h >= viewport.w;

  const handleToggleLandscape = async () => {
    soundEngine.unlockAudio();
    if (forceLandscape) {
      setForceLandscape(false);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      return;
    }

    if (viewport.w > viewport.h) {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
      return;
    }

    let nativeLocked = false;
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      const orientation = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      if (orientation?.lock) {
        await orientation.lock('landscape');
        nativeLocked = true;
      }
    } catch {
      nativeLocked = false;
    }

    if (!nativeLocked) {
      setForceLandscape(true);
      showTempNotice('已切换为横屏模式');
    }
  };

  // Relative compass seats
  const anchorSeat: SeatIndex = state.mySeat ?? 0;
  const bottomSeatIdx = anchorSeat;
  const rightSeatIdx = ((anchorSeat + 1) % 4) as SeatIndex;
  const topSeatIdx = ((anchorSeat + 2) % 4) as SeatIndex;
  const leftSeatIdx = ((anchorSeat + 3) % 4) as SeatIndex;

  const bottomSeat = state.seats[bottomSeatIdx];
  const viewingTeammateHand = state.mySeat !== null && state.myHand.length === 0 && state.teammateHand.length > 0;
  const displayedHandCards = viewingTeammateHand ? state.teammateHand : state.myHand;

  // Build Vertical Columns (Manual columns on left + Auto-sorted vertical rank/bomb/combo columns!)
  const handColumns = useMemo(
    () =>
      buildHandColumns(
        displayedHandCards,
        state.currentLevelRank,
        viewingTeammateHand ? [] : manualColumns,
        viewingTeammateHand ? 'rank' : autoGroupMode
      ),
    [displayedHandCards, state.currentLevelRank, viewingTeammateHand, manualColumns, autoGroupMode]
  );

  // Straight flushes in hand (for bottom "同花顺" button & suit indicators like the video!)
  const availableStraightFlushes = useMemo(
    () => (viewingTeammateHand ? [] : findAllStraightFlushes(state.myHand, state.currentLevelRank)),
    [state.myHand, state.currentLevelRank, viewingTeammateHand]
  );

  const straightFlushSuits = useMemo(
    () => new Set(availableStraightFlushes.map((sf) => sf.suit)),
    [availableStraightFlushes]
  );

  // Tribute obligation detection
  const myTributeRole = useMemo(() => {
    if (state.phase !== 'tribute' || !state.tribute || state.tribute.resisted || state.mySeat === null) {
      return null;
    }
    const payReq = state.tribute.requirements.find(
      (r) => r.fromSeat === state.mySeat && r.status === 'waiting_tribute'
    );
    if (payReq) {
      return {
        mode: 'tribute' as const,
        eligibleIds: new Set(getEligibleTributeCardIds(state.myHand, state.currentLevelRank)),
      };
    }
    const allTributed = state.tribute.requirements.every((r) => r.tributeCard !== undefined);
    if (allTributed) {
      const returnReq = state.tribute.requirements.find(
        (r) => r.toSeat === state.mySeat && r.status === 'waiting_return'
      );
      if (returnReq) {
        return {
          mode: 'return' as const,
          eligibleIds: new Set(getEligibleReturnCardIds(state.myHand, state.currentLevelRank)),
        };
      }
    }
    return null;
  }, [state.phase, state.tribute, state.mySeat, state.myHand, state.currentLevelRank]);

  const selectedCards = useMemo(
    () => state.myHand.filter((c) => selectedIds.has(c.id)),
    [state.myHand, selectedIds]
  );

  const evaluatedSelection = useMemo(() => {
    if (selectedCards.length === 0) return null;
    return evaluateCombo(selectedCards, state.currentLevelRank);
  }, [selectedCards, state.currentLevelRank]);

  const canSubmitPlay = useMemo(() => {
    if (!isMyTurn || !evaluatedSelection) return false;
    return isLeading || canBeat(evaluatedSelection, state.lastCombo);
  }, [isMyTurn, evaluatedSelection, isLeading, state.lastCombo]);

  // ==================== GROUPING & SELECTION ACTIONS ====================

  const handleOneTapSmartSort = () => {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const curIdx = AUTO_GROUP_MODES.findIndex((m) => m.mode === autoGroupMode);
    const next = AUTO_GROUP_MODES[(curIdx + 1) % AUTO_GROUP_MODES.length];
    setAutoGroupMode(next.mode);
    showTempNotice(`智能理牌成功 · ${next.label}`);
  };

  const handleManualGroupColumn = () => {
    if (selectedIds.size === 0) {
      showTempNotice('先点选几张牌，再点「理牌」可手动组成独立一列');
      return;
    }
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const pickedIds = Array.from(selectedIds);
    const pickedSet = new Set(pickedIds);
    setManualColumns((prev) => {
      const cleaned = prev
        .map((c) => c.filter((id) => !pickedSet.has(id)))
        .filter((c) => c.length > 0);
      return [pickedIds, ...cleaned];
    });
    setSelectedIds(new Set());
    const combo = evaluateCombo(selectedCards, state.currentLevelRank);
    showTempNotice(combo ? `已理成一列：${combo.label}` : `已将 ${pickedIds.length} 张牌理成一列`);
  };

  const handleDissolveManualColumn = (manualIdx: number) => {
    soundEngine.playSelect();
    setManualColumns((prev) => prev.filter((_, i) => i !== manualIdx));
  };

  const handleRestoreSort = () => {
    soundEngine.playSelect();
    setManualColumns([]);
    setAutoGroupMode('rank');
    setSelectedIds(new Set());
    showTempNotice('已恢复默认点数竖排');
  };

  const handleSelectColumn = (col: CardColumn) => {
    if (viewingTeammateHand || myTributeRole) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const ids = col.cards.map((c) => c.id);
    const allSel = ids.every((id) => selectedIds.has(id));
    if (allSel) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedIds(new Set(ids));
    }
  };

  const handlePickStraightFlush = () => {
    soundEngine.unlockAudio();
    if (availableStraightFlushes.length === 0) {
      showTempNotice('当前手牌暂无法组成同花顺');
      return;
    }
    const pick = availableStraightFlushes[sfIndex % availableStraightFlushes.length];
    setSelectedIds(new Set(pick.cards.map((c) => c.id)));
    setSfIndex((i) => i + 1);
    soundEngine.playSelect();
    showTempNotice(`已选中同花顺（可点「理牌」独立成列或直接出牌）`);
  };

  const applyCardSelection = (cardId: string, mode: 'select' | 'deselect') => {
    setSelectedIds((prev) => {
      const has = prev.has(cardId);
      if (mode === 'select' && !has) {
        const next = new Set(prev);
        next.add(cardId);
        return next;
      }
      if (mode === 'deselect' && has) {
        const next = new Set(prev);
        next.delete(cardId);
        return next;
      }
      return prev;
    });
  };

  const handleCardPointerDown = (cardId: string, col: CardColumn, e: React.PointerEvent) => {
    if (viewingTeammateHand) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    soundEngine.unlockAudio();
    if (myTributeRole) {
      if (!myTributeRole.eligibleIds.has(cardId)) return;
      soundEngine.playSelect();
      setSelectedIds((prev) => (prev.has(cardId) ? new Set() : new Set([cardId])));
      return;
    }

    const now = Date.now();
    const prevTap = lastTapRef.current;

    // Double-tap on a multi-card column (e.g., top/first card of a group) selects/deselects the entire column!
    if (
      col.cards.length >= 2 &&
      prevTap &&
      prevTap.cardId === cardId &&
      prevTap.colId === col.id &&
      now - prevTap.ts <= 360
    ) {
      lastTapRef.current = null;
      dragModeRef.current = null;
      lastTouchCardRef.current = null;
      soundEngine.playSelect();

      const colIds = col.cards.map((c) => c.id);
      if (prevTap.wasAllSelected) {
        // Column was already fully selected before tap 1 -> deselect entire column
        setSelectedIds((prev) => {
          const next = new Set(prev);
          colIds.forEach((id) => next.delete(id));
          return next;
        });
      } else if (col.kind === 'bomb' || col.kind === 'combo' || col.kind === 'manual') {
        // Complete self-contained group (四炸/同花顺/顺子/三带二/自组) -> cleanly select the whole group
        setSelectedIds(new Set(colIds));
      } else {
        // Rank/suit group (对子/三张) -> union into selection so double-tapping Triple + Pair forms 三带二!
        setSelectedIds((prev) => {
          const next = new Set(prev);
          colIds.forEach((id) => next.add(id));
          return next;
        });
      }
      return;
    }

    const wasAllSelected =
      col.cards.length >= 2 && col.cards.every((c) => selectedIds.has(c.id));
    lastTapRef.current = { cardId, colId: col.id, ts: now, wasAllSelected };

    const alreadySelected = selectedIds.has(cardId);
    const mode = alreadySelected ? 'deselect' : 'select';
    dragModeRef.current = mode;
    lastTouchCardRef.current = cardId;
    soundEngine.playSelect();
    applyCardSelection(cardId, mode);
  };

  const handleCardPointerEnter = (cardId: string) => {
    if (viewingTeammateHand || !dragModeRef.current || myTributeRole) return;
    if (lastTouchCardRef.current === cardId) return;
    lastTapRef.current = null;
    lastTouchCardRef.current = cardId;
    applyCardSelection(cardId, dragModeRef.current);
  };

  const handleHandTouchMove = (e: React.TouchEvent) => {
    if (viewingTeammateHand || !dragModeRef.current || myTributeRole) return;
    const touch = e.touches[0];
    if (!touch) return;
    const el = document.elementFromPoint(touch.clientX, touch.clientY) as HTMLElement | null;
    const cardEl = el?.closest?.('[data-card-id]') as HTMLElement | null;
    const cardId = cardEl?.dataset?.cardId;
    if (cardId && cardId !== lastTouchCardRef.current) {
      lastTapRef.current = null;
      lastTouchCardRef.current = cardId;
      soundEngine.playSelect();
      applyCardSelection(cardId, dragModeRef.current);
    }
  };

  const handleHint = () => {
    if (!isMyTurn) return;
    soundEngine.unlockAudio();
    if (smartHints.length === 0) {
      soundEngine.playCannotBeat();
      soundEngine.playPassVoice(true);
      showTempNotice('没有大过上家的牌，请点「要不起」');
      return;
    }

    const now = Date.now();
    // Double-tap Hint while recommending -> cancel recommendation & clear selection!
    if (hintActiveRef.current && selectedIds.size > 0 && now - lastHintTapRef.current <= 360) {
      lastHintTapRef.current = 0;
      hintActiveRef.current = false;
      setSelectedIds(new Set());
      setHintIndex(0);
      soundEngine.playSelect();
      showTempNotice('已取消推荐');
      return;
    }

    lastHintTapRef.current = now;
    hintActiveRef.current = true;
    const idx = hintIndex % smartHints.length;
    const pick = smartHints[idx];
    setSelectedIds(new Set(pick.combo.cards.map((c) => c.id)));
    setHintIndex((i) => i + 1);
    soundEngine.playSelect();
    showTempNotice(`推荐(${idx + 1}/${smartHints.length})：${pick.combo.label} · ${pick.reason}`);
  };

  const handleSubmitPlay = () => {
    if (!canSubmitPlay) return;
    soundEngine.unlockAudio();
    hintActiveRef.current = false;
    onPlayCards(Array.from(selectedIds));
    setSelectedIds(new Set());
  };

  const handleSubmitTribute = () => {
    if (!myTributeRole || selectedIds.size !== 1) return;
    soundEngine.unlockAudio();
    const [cardId] = Array.from(selectedIds);
    onTributeAction(cardId);
    setSelectedIds(new Set());
  };

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${state.roomId}`
      : `/?room=${state.roomId}`;

  const lanInviteUrls = (lanInfo?.urls ?? []).map((u) => `${u}/?room=${state.roomId}`);

  const copyInvite = (url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 1800);
  };

  const cycleBotDifficulty = (seat: SeatInfo) => {
    soundEngine.unlockAudio();
    const idx = DIFFICULTIES.indexOf(seat.botDifficulty);
    const next = DIFFICULTIES[(idx + 1) % DIFFICULTIES.length];
    onSetBotDifficulty({ seatIndex: seat.seatIndex, difficulty: next });
  };

  const handleToggleAutoPass = () => {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    setAutoPass((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('guandan_auto_pass', next ? '1' : '0');
      } catch {
        // ignore
      }
      showTempNotice(next ? '已开启：要不起自动过牌' : '已关闭：要不起自动过牌');
      return next;
    });
  };

  const handleToggleManaged = () => {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const next = !isMyManaged;
    if (next) {
      setSelectedIds(new Set());
      hintActiveRef.current = false;
    }
    onSetManaged(next);
    showTempNotice(next ? '已开启 AI 托管代打' : '已取消托管，恢复手动出牌');
  };

  const handleRequestLeave = () => {
    soundEngine.unlockAudio();
    if (state.phase === 'playing' || state.phase === 'tribute') {
      setConfirmModal('leave');
      return;
    }
    onLeaveRoom();
  };

  const handleRequestReseat = () => {
    soundEngine.unlockAudio();
    if (state.phase === 'playing' || state.phase === 'tribute') {
      setConfirmModal('reseat');
      return;
    }
    onReturnToSeating();
  };

  const handleFeltClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - dragEndedAtRef.current < 260) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, a, [data-card-id], [data-no-felt-deselect]')) {
      return;
    }

    // Dismiss open popovers first on felt tap
    if (audioPanelOpen || shareOpen || chatOpen || (isMobilePortrait && showCounter)) {
      setAudioPanelOpen(false);
      setShareOpen(false);
      setChatOpen(false);
      if (isMobilePortrait && showCounter) setShowCounter(false);
      return;
    }

    // Tap empty felt to drop all raised cards & cancel active recommendation
    if ((state.phase === 'playing' || state.phase === 'tribute') && selectedIds.size > 0) {
      setSelectedIds(new Set());
      hintActiveRef.current = false;
      lastHintTapRef.current = 0;
      setHintIndex(0);
      soundEngine.playSelect();
    }
  };

  const bgmOn = audioMix.bgmEnabled;
  const soundQuickOn = audioMix.voiceEnabled || audioMix.sfxEnabled;

  const handleSendFunnyVoice = (line: FunnyVoiceLine) => {
    soundEngine.unlockAudio();
    const now = Date.now();
    if (now < chatCooldownUntil) return;
    setChatCooldownUntil(now + 1150);
    onQuickChat({ text: line.text, voiceKey: line.voiceKey, mood: line.mood });
    setChatOpen(false);
  };

  const latestChatBySeat = useMemo(() => {
    const map = new Map<SeatIndex, ChatBubble>();
    const now = Math.max(Date.now(), chatClock);
    for (const msg of state.recentChats) {
      if (now - msg.timestamp < 4600) {
        map.set(msg.seatIndex, msg);
      }
    }
    return map;
  }, [state.recentChats, chatClock]);

  const humanSeatedCount = state.seats.filter((s) => s.occupiedBy === 'human').length;
  const activeAutoMeta = AUTO_GROUP_MODES.find((m) => m.mode === autoGroupMode)!;
  const bottomChat = latestChatBySeat.get(bottomSeatIdx);
  const canRestore = manualColumns.length > 0 || autoGroupMode !== 'rank';

  const getMoodBubbleClass = (mood?: ChatMood) => {
    if (mood === 'hype') return 'bg-rose-50 text-rose-950 border-rose-400/80';
    if (mood === 'cry') return 'bg-sky-50 text-sky-950 border-sky-400/80';
    if (mood === 'coop') return 'bg-emerald-50 text-emerald-950 border-emerald-400/80';
    return 'bg-amber-50 text-amber-950 border-amber-400/80';
  };

  const getMoodTagClass = (mood: ChatMood) => {
    if (mood === 'hype') return 'text-rose-300';
    if (mood === 'cry') return 'text-sky-300';
    if (mood === 'coop') return 'text-emerald-300';
    return 'text-amber-300';
  };

  const renderVoiceWaveIcon = () => (
    <span className="inline-flex items-end gap-[2px] h-2.5 shrink-0" aria-hidden="true">
      <span className="w-[2px] h-full rounded-full bg-current animate-voice-bar" style={{ animationDelay: '0ms' }} />
      <span className="w-[2px] h-full rounded-full bg-current animate-voice-bar" style={{ animationDelay: '160ms' }} />
      <span className="w-[2px] h-full rounded-full bg-current animate-voice-bar" style={{ animationDelay: '320ms' }} />
    </span>
  );

  // ==================== RENDER SUB-COMPONENTS ====================

  /** Played Cards Display with Combo / Bomb Banner (just like 边锋掼蛋!) */
  const renderPlayedZone = (seat: SeatInfo, align: 'center' | 'left' | 'right') => {
    const action = seat.lastAction;
    if (!action) return null;

    if (action.type === 'pass') {
      return (
        <div className="px-2.5 py-0.5 text-sm sm:text-base font-display font-bold text-white/90 drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)] whitespace-nowrap">
          不出
        </div>
      );
    }

    if (action.type === 'tribute' || action.type === 'return_tribute' || action.type === 'resist_tribute') {
      return (
        <div className="px-2.5 py-0.5 rounded bg-amber-950/85 border border-amber-300/50 text-xs font-medium text-amber-200 whitespace-nowrap">
          {action.text}
        </div>
      );
    }

    if (action.type === 'play' && action.combo) {
      const isBomb = action.combo.bombTier > 0;
      const ordered = sortHand(action.combo.cards, state.currentLevelRank, 'rank');
      const cardSz: CardSize = isCompactLandscape || isMobilePortrait ? 'xs' : 'sm';
      const overlap = isCompactLandscape || isMobilePortrait ? '-ml-4' : '-ml-5';

      const bannerText =
        action.combo.type === 'four_jokers'
          ? '天王炸'
          : action.combo.type === 'straight_flush'
          ? '同花顺'
          : action.combo.type === 'bomb'
          ? `${action.combo.cards.length}炸`
          : action.combo.type === 'full_house'
          ? '三带二'
          : action.combo.type === 'straight'
          ? '顺子'
          : action.combo.type === 'tube'
          ? '三连对'
          : action.combo.type === 'plate'
          ? '钢板'
          : '';

      return (
        <div
          className={[
            'relative flex flex-col gap-0.5',
            align === 'left' ? 'items-start' : align === 'right' ? 'items-end' : 'items-center',
            isBomb ? 'animate-bomb-burst' : 'animate-card-pop',
          ].join(' ')}
        >
          <div className="flex items-center">
            {ordered.map((c, idx) => (
              <div key={c.id} className={idx > 0 ? overlap : ''}>
                <PlayingCard card={c} levelRank={state.currentLevelRank} size={cardSz} />
              </div>
            ))}
          </div>
          {bannerText && (
            <div
              className={[
                'absolute -bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded font-display font-black whitespace-nowrap shadow-md',
                isBomb
                  ? 'bg-gradient-to-b from-amber-300 via-orange-400 to-red-600 text-white text-xs sm:text-sm tracking-wider ring-1 ring-amber-200'
                  : 'bg-gradient-to-r from-amber-500/95 to-orange-500/95 text-white text-[11px] tracking-wide',
              ].join(' ')}
            >
              {bannerText}
            </div>
          )}
        </div>
      );
    }
    return null;
  };

  /** Compact Opponent / Teammate Avatar Plate (matching the video's clean corner cards!) */
  const renderPlayerPlate = (seatIdx: SeatIndex) => {
    const seat = state.seats[seatIdx];
    const isTeammate = state.mySeat !== null && getTeammateSeat(state.mySeat) === seatIdx;
    const isTurn = state.phase === 'playing' && state.currentTurn === seatIdx;
    const isRed = seat.team === 'red';
    const chat = latestChatBySeat.get(seatIdx);
    const canTakeOverBot = state.mySeat === null && seat.occupiedBy === 'bot';
    const shortName = seat.name.replace(/\s*\(.*?\)/, '');

    return (
      <div className="relative flex items-center gap-1.5">
        {chat && (
          <div
            key={chat.id}
            className={`absolute -top-8 left-1/2 -translate-x-1/2 z-30 px-2.5 py-1 rounded-xl border text-[11px] font-bold shadow-xl whitespace-nowrap flex items-center gap-1.5 animate-bubble-pop ${getMoodBubbleClass(
              chat.mood
            )}`}
          >
            {chat.voiceKey && renderVoiceWaveIcon()}
            <span>{chat.text}</span>
          </div>
        )}

        <div className="relative">
          {isTurn && (
            <div
              className="absolute -inset-1 rounded-2xl pointer-events-none animate-turn-aura"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(251,191,36,0.42) 0%, rgba(251,191,36,0) 72%)',
              }}
            />
          )}
          <div
            data-no-felt-deselect="true"
            className={[
              'relative flex items-center gap-2 px-2 py-1.5 rounded-xl border backdrop-blur-xs transition-all',
              isTurn
                ? 'bg-[#1e3a5f]/95 border-amber-300 ring-2 ring-amber-400/70 shadow-[0_0_20px_rgba(251,191,36,0.5)]'
                : 'bg-[#1a2b44]/82 border-white/18',
            ].join(' ')}
          >
          {/* Compact Avatar + Role Ribbon */}
          <div className="relative flex flex-col items-center shrink-0">
            <div
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center font-display font-bold text-sm text-white shadow-inner ${
                isTeammate
                  ? 'bg-gradient-to-br from-amber-500 to-orange-600'
                  : isRed
                  ? 'bg-gradient-to-br from-rose-500 to-red-700'
                  : 'bg-gradient-to-br from-sky-500 to-blue-700'
              }`}
            >
              {seat.compassLabel}
            </div>
            <span
              className={`-mt-1.5 px-1 rounded text-[9px] font-bold leading-tight text-white shadow ${
                isTeammate ? 'bg-amber-600' : 'bg-sky-700'
              }`}
            >
              {isTeammate ? '队友' : '对手'}
            </span>
          </div>

          {/* Info Column */}
          <div className="min-w-0 max-w-[82px] sm:max-w-[104px]">
            <div className="text-[11px] sm:text-xs font-semibold text-white truncate leading-tight">
              {shortName}
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[10px] leading-tight">
              {seat.occupiedBy === 'bot' ? (
                <button
                  type="button"
                  onClick={() => cycleBotDifficulty(seat)}
                  className="text-amber-300/95 hover:text-amber-200 underline decoration-dotted cursor-pointer whitespace-nowrap"
                  title="点击切换机器人难度"
                >
                  {BOT_DIFFICULTY_LABELS[seat.botDifficulty].short}AI
                </button>
              ) : seat.isManaged ? (
                <span className="text-amber-300 font-semibold whitespace-nowrap">托管中</span>
              ) : (
                <span className="text-emerald-300 whitespace-nowrap">
                  {seat.connected ? '在线' : '离线'}
                </span>
              )}
              {canTakeOverBot && (
                <button
                  type="button"
                  onClick={() => onSit(seatIdx)}
                  className="px-1 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-bold cursor-pointer"
                >
                  接管
                </button>
              )}
            </div>
          </div>

          {/* Remaining Card Counter Badge (highlighted amber when <= 10, just like video!) */}
          <div className="shrink-0">
            {seat.finishedOrder !== null ? (
              <div className="px-1.5 py-1 rounded-md bg-amber-400 text-slate-950 font-display font-black text-[11px] leading-none">
                {FINISH_LABELS[seat.finishedOrder]}
              </div>
            ) : (
              <div
                className={`min-w-[26px] h-7 px-1 rounded-md flex items-center justify-center font-mono-num font-extrabold text-xs shadow-inner ${
                  seat.cardCount <= 10
                    ? 'bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950'
                    : 'bg-[#2a4369] border border-sky-300/30 text-white'
                }`}
              >
                {seat.cardCount}
              </div>
            )}
          </div>
          </div>
        </div>
      </div>
    );
  };

  /** Seat picker card for Seating Phase */
  const renderSeatingSeatBox = (seatIdx: SeatIndex) => {
    const seat = state.seats[seatIdx];
    const isMe = state.mySeat === seatIdx;
    const isTeammate = state.mySeat !== null && getTeammateSeat(state.mySeat) === seatIdx;
    const isRed = seat.team === 'red';

    return (
      <div
        key={seatIdx}
        className={[
          'p-3 sm:p-4 rounded-xl border transition-all backdrop-blur-sm flex flex-col justify-between gap-2.5',
          isMe
            ? 'bg-[#1c3557]/95 border-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.28)]'
            : seat.occupiedBy === 'human'
            ? 'bg-[#1a2e4c]/90 border-white/25'
            : 'bg-[#15253d]/85 border-white/15 hover:border-amber-300/60',
        ].join(' ')}
      >
        <div className="flex items-center justify-between gap-1 text-xs">
          <span className={`font-semibold ${isRed ? 'text-rose-300' : 'text-sky-300'}`}>
            {isRed ? '红队' : '蓝队'} · {seat.compassLabel}位
            {isTeammate ? ' (队友)' : isMe ? ' (我)' : ''}
          </span>
          {seat.isHost && seat.occupiedBy === 'human' && (
            <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          )}
        </div>

        {seat.occupiedBy === 'human' ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm sm:text-base font-semibold text-white truncate">{seat.name}</span>
              <span className="text-[11px] text-emerald-300 whitespace-nowrap">已入座</span>
            </div>
            {isMe ? (
              <button
                type="button"
                onClick={onStand}
                className="w-full py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-xs text-slate-100 cursor-pointer"
              >
                离座 / 换位
              </button>
            ) : (
              <div className="text-[11px] text-slate-300">
                {isTeammate ? '您的对家搭档' : '局域网在线玩家'}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                soundEngine.unlockAudio();
                onSit(seatIdx);
              }}
              className="w-full py-2 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs sm:text-sm cursor-pointer"
            >
              {state.mySeat !== null ? '换到此位' : '点击入座'}
            </button>
            <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/12">
              <span className="text-[10px] text-slate-300 flex items-center gap-0.5 shrink-0">
                <Bot className="w-3 h-3" />
                AI
              </span>
              <div className="grid grid-cols-3 gap-1 flex-1">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onSetBotDifficulty({ seatIndex: seatIdx, difficulty: d })}
                    className={[
                      'py-0.5 rounded text-[10px] font-medium cursor-pointer',
                      seat.botDifficulty === d
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white/8 text-slate-300 hover:text-white',
                    ].join(' ')}
                  >
                    {BOT_DIFFICULTY_LABELS[d].short}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  /**
   * Signature Vertical-Column Card Hand (exactly like 边锋掼蛋 in the user's video!):
   * Same-rank / grouped cards stack vertically with a crystal-clear horizontal top bar showing Rank + Suit,
   * and bomb/combo columns display a clickable bottom pill ("五炸", "四炸", "同花顺", "顺子", "自组")!
   */
  const renderVerticalColumnsHand = () => {
    if (handColumns.length === 0) {
      return (
        <div className="py-5 text-xs sm:text-sm font-display text-amber-200 flex items-center justify-center gap-1.5">
          <Sparkles className="w-4 h-4" />
          手牌已出完，等待本局结算...
        </div>
      );
    }

    const colCount = handColumns.length;
    const cardSz: CardSize = isCompactLandscape
      ? 'stack_sm'
      : isMobilePortrait
      ? colCount > 9
        ? 'stack_sm'
        : 'stack_md'
      : 'stack_lg';

    // Tight vertical overlap exposing ~22-28px of the crisp top Rank+Suit strip on every stacked card
    const verticalOverlap =
      cardSz === 'stack_sm'
        ? '-mt-[44px]'
        : cardSz === 'stack_md'
        ? '-mt-[53px]'
        : '-mt-[65px]';

    // Horizontal spacing between adjacent columns (slight overlap only if >11 columns on narrow phone)
    const colGap =
      isCompactLandscape || isMobilePortrait
        ? colCount > 11
          ? '-space-x-2'
          : colCount > 9
          ? '-space-x-0.5'
          : 'gap-1'
        : 'gap-1.5';

    return (
      <div
        className="w-full flex flex-col items-center justify-end overflow-x-auto overflow-y-visible pt-2 pb-1 px-2 touch-none"
        onTouchMove={handleHandTouchMove}
      >
        {viewingTeammateHand && (
          <div className="mb-1 px-3 py-0.5 rounded-full bg-slate-900/75 border border-amber-400/40 text-[11px] font-semibold text-amber-300 flex items-center gap-1">
            <Eye className="w-3 h-3" />
            对家手牌（实时观战队友）
          </div>
        )}

        <div className={`flex items-end justify-center ${colGap}`}>
          {handColumns.map((col) => {
            const isManual = col.kind === 'manual';
            const manualIdx = isManual ? Number(col.id.replace('manual_', '')) : -1;
            const allColSelected =
              !viewingTeammateHand &&
              col.cards.length > 0 &&
              col.cards.every((c) => selectedIds.has(c.id));

            return (
              <div key={col.id} className="relative flex flex-col items-center shrink-0">
                {/* Vertical Stack of Cards (top to bottom) */}
                <div className="flex flex-col items-center">
                  {col.cards.map((card, cIdx) => {
                    const isSelected = !viewingTeammateHand && selectedIds.has(card.id);
                    const isTributeDisabled =
                      myTributeRole !== null && !myTributeRole.eligibleIds.has(card.id);
                    const isTributeHighlight =
                      myTributeRole !== null && myTributeRole.eligibleIds.has(card.id);

                    return (
                      <div key={card.id} className={cIdx > 0 ? verticalOverlap : ''}>
                        <PlayingCard
                          card={card}
                          levelRank={state.currentLevelRank}
                          selected={isSelected}
                          disabled={isTributeDisabled}
                          highlighted={isTributeHighlight}
                          size={cardSz}
                          verticalHeader={true}
                          onPointerDown={(e) => handleCardPointerDown(card.id, col, e)}
                          onPointerEnter={() => handleCardPointerEnter(card.id)}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Bottom Column Badge (五炸 / 四炸 / 同花顺 / 顺子 / 自组 — tap to select whole column!) */}
                {col.badge && (
                  <div className="-mt-2.5 z-40 flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleSelectColumn(col)}
                      className={[
                        'px-1.5 py-0.5 rounded text-[10px] font-extrabold leading-none shadow-md transition-transform active:scale-95 cursor-pointer whitespace-nowrap',
                        allColSelected
                          ? 'bg-amber-300 text-slate-950 ring-1 ring-white'
                          : col.kind === 'bomb'
                          ? 'bg-gradient-to-b from-[#2f5ea8] to-[#1e3d73] text-amber-200 border border-sky-300/60'
                          : isManual
                          ? 'bg-gradient-to-b from-amber-500 to-orange-600 text-white border border-amber-200/70'
                          : col.kind === 'combo'
                          ? 'bg-gradient-to-b from-emerald-600 to-emerald-800 text-white border border-emerald-300/60'
                          : 'bg-slate-800/90 text-amber-200 border border-white/25',
                      ].join(' ')}
                      title="点击一键全选整列"
                    >
                      {col.badge}
                    </button>
                    {isManual && (
                      <button
                        type="button"
                        onClick={() => handleDissolveManualColumn(manualIdx)}
                        className="p-0.5 rounded bg-slate-900/90 text-slate-200 hover:text-white border border-white/25 cursor-pointer"
                        title="拆散该手动列"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const rootContainerClass = forceLandscape
    ? 'virtual-landscape-root flex flex-col bg-[#385785] text-white select-none'
    : 'relative h-[100dvh] w-full overflow-hidden flex flex-col bg-[#385785] text-white select-none';

  const spotlightCoords =
    state.phase !== 'playing' || state.currentTurn === null
      ? '50% 44%'
      : state.currentTurn === topSeatIdx
      ? '50% 15%'
      : state.currentTurn === leftSeatIdx
      ? '14% 48%'
      : state.currentTurn === rightSeatIdx
      ? '86% 48%'
      : '50% 78%';

  return (
    <div className={rootContainerClass} onClick={handleFeltClick}>
      {/* Classic Royal Slate-Blue Card Table Felt with Club Rail Frame & Dynamic Turn Spotlight */}
      <div
        className="absolute inset-0 pointer-events-none z-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 42%, #5d84bd 0%, #44689c 52%, #263f64 100%)',
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none z-0 transition-opacity duration-500"
        style={{
          background: `radial-gradient(circle at ${spotlightCoords}, rgba(253,224,71,0.16) 0%, rgba(125,211,252,0.06) 28%, rgba(15,23,42,0) 58%)`,
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none z-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.65) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />
      {/* Subtle Brass-Gold Inner Table Rail Accent */}
      <div className="absolute inset-2 sm:inset-3 rounded-2xl border border-amber-200/14 pointer-events-none z-0" />
      <div className="absolute inset-3 sm:inset-4 rounded-xl border border-white/6 pointer-events-none z-0" />

      {/* Subtle Center Emblem */}
      {state.phase === 'playing' && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0 opacity-[0.11]">
          <div className="text-center">
            <div className="text-3xl sm:text-5xl font-display font-black tracking-widest text-slate-950">
              局域网掼蛋
            </div>
            <div className="text-xs sm:text-sm font-mono-num tracking-wider text-slate-950 mt-1">
              房号 #{state.roomId} · 当前打 {formatRankLabel(state.currentLevelRank)}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TOP HUD BAR ==================== */}
      <header
        className={`relative z-30 w-full safe-px ${
          isCompactLandscape ? 'py-1' : 'py-1.5'
        } flex items-start justify-between gap-2 pointer-events-none`}
      >
        {/* Top-Left: Level Badge + Room Info + Quick Assist Toggles (托管 / 自动过) */}
        <div className="pointer-events-auto flex flex-col items-start gap-1" data-no-felt-deselect="true">
          <div className="flex items-center gap-1.5 bg-[#122138]/82 border border-white/15 rounded-lg px-2.5 py-1 backdrop-blur-xs shadow">
            <span className="px-1.5 py-0.5 rounded bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 text-[11px] font-extrabold font-mono-num whitespace-nowrap">
              本局打 {formatRankLabel(state.currentLevelRank)}
            </span>
            <span className="text-[11px] font-mono-num whitespace-nowrap">
              <span className="text-rose-300 font-bold">红{formatRankLabel(state.teamLevels.red)}</span>
              <span className="text-white/40 mx-1">/</span>
              <span className="text-sky-300 font-bold">蓝{formatRankLabel(state.teamLevels.blue)}</span>
            </span>
            <span className="text-[11px] font-mono-num text-amber-200/90 hidden sm:inline whitespace-nowrap">
              · #{state.roomId}
            </span>
          </div>

          {(state.phase === 'playing' || state.phase === 'tribute') &&
            state.mySeat !== null &&
            !viewingTeammateHand && (
              <div className="flex items-center gap-1 bg-[#122138]/82 border border-white/15 rounded-lg p-0.5 backdrop-blur-xs shadow">
                <button
                  type="button"
                  onClick={handleToggleManaged}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                    isMyManaged
                      ? 'bg-amber-400 text-slate-950 font-bold'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                  title={isMyManaged ? '点击取消托管' : '开启 AI 代打托管'}
                >
                  <Bot className="w-3.5 h-3.5 shrink-0" />
                  <span>{isMyManaged ? '托管中' : '托管'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleAutoPass}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                    autoPass
                      ? 'bg-emerald-500/85 text-white font-bold'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                  title={autoPass ? '关闭要不起自动过牌' : '开启要不起自动过牌'}
                >
                  <FastForward className="w-3.5 h-3.5 shrink-0" />
                  <span>自动过</span>
                </button>
              </div>
            )}
        </div>

        {/* Top-Right: Collapsible 记牌器 + Audio/Mixer/Landscape/Utility Buttons */}
        <div className="pointer-events-auto flex flex-col items-end gap-1" data-no-felt-deselect="true">
          <div className="flex items-center gap-1 bg-[#122138]/82 border border-white/15 rounded-lg px-1.5 py-1 backdrop-blur-xs shadow">
            {state.phase === 'playing' && (
              <button
                type="button"
                onClick={() => {
                  setShowCounter((v) => {
                    const next = !v;
                    if (next && isMobilePortrait) {
                      setAudioPanelOpen(false);
                      setShareOpen(false);
                    }
                    return next;
                  });
                }}
                className={`px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  showCounter ? 'bg-amber-400/25 text-amber-200' : 'text-slate-300 hover:text-white'
                }`}
                title="显示/隐藏记牌器"
              >
                <Grid2x2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">记牌器</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setAudioMix(soundEngine.toggleBgm())}
              className={`p-1 rounded cursor-pointer ${
                bgmOn ? 'bg-amber-400/25 text-amber-200' : 'text-slate-400 hover:text-white'
              }`}
              title={bgmOn ? '快捷关闭背景音乐' : '快捷开启背景音乐'}
            >
              <Music className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setAudioMix(soundEngine.toggleSfx())}
              className={`p-1 rounded cursor-pointer ${
                soundQuickOn ? 'bg-emerald-400/25 text-emerald-200' : 'text-slate-400 hover:text-white'
              }`}
              title={soundQuickOn ? '快捷关闭语音与音效' : '快捷开启语音与音效'}
            >
              {soundQuickOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.unlockAudio();
                setAudioPanelOpen((v) => {
                  const next = !v;
                  if (next) {
                    setShareOpen(false);
                    if (isMobilePortrait) setShowCounter(false);
                  }
                  return next;
                });
              }}
              className={`p-1 rounded cursor-pointer ${
                audioPanelOpen ? 'bg-sky-400/30 text-sky-200' : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
              title="音乐、语音、音效独立音量设置"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleToggleLandscape}
              className={`px-1.5 py-1 rounded text-[11px] flex items-center gap-0.5 cursor-pointer whitespace-nowrap ${
                forceLandscape
                  ? 'bg-amber-400 text-slate-950 font-bold'
                  : 'bg-white/10 text-amber-200 hover:bg-white/18'
              }`}
              title={forceLandscape ? '切回竖屏' : '一键横屏 / 全屏'}
            >
              {forceLandscape ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>竖屏</span>
                </>
              ) : isMobilePortrait ? (
                <>
                  <Smartphone className="w-3.5 h-3.5 rotate-90" />
                  <span>横屏</span>
                </>
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setShareOpen((v) => {
                  const next = !v;
                  if (next) {
                    setAudioPanelOpen(false);
                    if (isMobilePortrait) setShowCounter(false);
                  }
                  return next;
                });
              }}
              className={`p-1 rounded cursor-pointer ${
                shareOpen ? 'bg-amber-400/25 text-amber-200' : 'text-amber-200 hover:bg-white/12'
              }`}
              title="邀请好友"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              className="p-1 rounded text-slate-200 hover:bg-white/12 cursor-pointer"
              title="规则"
            >
              <BookOpen className="w-3.5 h-3.5" />
            </button>

            {state.phase !== 'seating' && (
              <button
                type="button"
                onClick={handleRequestReseat}
                className="p-1 rounded text-slate-200 hover:bg-white/12 cursor-pointer"
                title="重新选座"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleRequestLeave}
              className="p-1 rounded text-slate-200 hover:text-rose-300 hover:bg-rose-950/40 cursor-pointer"
              title="退出房间"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Compact 记牌器 Grid (Landscape & Desktop inline strip) */}
          {state.phase === 'playing' && showCounter && !isMobilePortrait && (
            <div className="bg-[#111f35]/85 border border-sky-200/20 rounded-lg px-2 py-1 backdrop-blur-xs shadow-lg">
              <div className="flex items-center gap-1 text-center font-mono-num tabular-nums">
                {COUNTER_RANKS.map((item) => {
                  const cnt = state.remainingRankCounts?.[item.rank] ?? 0;
                  const isLevel = item.rank === state.currentLevelRank;
                  return (
                    <div key={item.rank} className="w-4 flex flex-col items-center leading-tight">
                      <span
                        className={`text-[9px] font-bold ${
                          isLevel ? 'text-amber-300' : 'text-sky-200/90'
                        }`}
                      >
                        {item.label}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold ${
                          cnt === 0
                            ? 'text-slate-500'
                            : cnt >= 4
                            ? 'text-amber-300'
                            : 'text-white'
                        }`}
                      >
                        {cnt}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Mobile Portrait 记牌器 Floating Popover */}
      {state.phase === 'playing' && showCounter && isMobilePortrait && (
        <div
          data-no-felt-deselect="true"
          className="absolute top-12 left-2.5 right-2.5 z-40 max-w-sm ml-auto p-3 rounded-xl bg-[#101e34]/95 border border-sky-200/25 shadow-2xl backdrop-blur-sm space-y-2 animate-card-pop"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-sky-100">
              剩余牌统计 · 不含手牌
            </span>
            <button
              type="button"
              onClick={() => setShowCounter(false)}
              className="px-2 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              关闭
            </button>
          </div>
          <div className="space-y-1.5 font-mono-num tabular-nums">
            <div className="grid grid-cols-8 gap-1 text-center">
              {COUNTER_RANKS.slice(0, 8).map((item) => {
                const cnt = state.remainingRankCounts?.[item.rank] ?? 0;
                const isLevel = item.rank === state.currentLevelRank;
                return (
                  <div
                    key={item.rank}
                    className={`py-1 rounded-md border ${
                      isLevel
                        ? 'bg-amber-400/15 border-amber-300/45'
                        : 'bg-[#0b1626]/85 border-white/10'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-bold leading-none ${
                        isLevel ? 'text-amber-300' : 'text-sky-200/90'
                      }`}
                    >
                      {item.label}
                    </div>
                    <div
                      className={`mt-1 text-xs font-extrabold leading-none ${
                        cnt === 0 ? 'text-slate-500' : cnt >= 4 ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {cnt}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {COUNTER_RANKS.slice(8).map((item) => {
                const cnt = state.remainingRankCounts?.[item.rank] ?? 0;
                const isLevel = item.rank === state.currentLevelRank;
                return (
                  <div
                    key={item.rank}
                    className={`py-1 rounded-md border ${
                      isLevel
                        ? 'bg-amber-400/15 border-amber-300/45'
                        : 'bg-[#0b1626]/85 border-white/10'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-bold leading-none ${
                        isLevel ? 'text-amber-300' : 'text-sky-200/90'
                      }`}
                    >
                      {item.label}
                    </div>
                    <div
                      className={`mt-1 text-xs font-extrabold leading-none ${
                        cnt === 0 ? 'text-slate-500' : cnt >= 4 ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {cnt}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Independent 3-Channel Audio Mixer Popover */}
      {audioPanelOpen && (
        <div
          data-no-felt-deselect="true"
          className="absolute top-12 right-3 z-50 w-72 sm:w-80 p-3.5 rounded-xl bg-[#101e34]/96 border border-white/18 shadow-2xl backdrop-blur-sm space-y-3 animate-card-pop"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-100">音量设置</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAudioMix(soundEngine.resetAudioDefaults())}
                className="text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer whitespace-nowrap"
              >
                恢复默认
              </button>
              <button
                type="button"
                onClick={() => setAudioPanelOpen(false)}
                className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="关闭音量设置"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {/* BGM Channel */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setAudioMix(soundEngine.setBgmEnabled(!audioMix.bgmEnabled))}
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  audioMix.bgmEnabled
                    ? 'bg-amber-400/20 text-amber-200 border border-amber-300/35'
                    : 'bg-white/8 text-slate-400 border border-white/10'
                }`}
                title={audioMix.bgmEnabled ? '静音背景音乐' : '开启背景音乐'}
              >
                <Music className="w-4 h-4" />
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-slate-100 font-medium">背景音乐</span>
                  <span className="font-mono-num tabular-nums text-slate-300">
                    {audioMix.bgmEnabled ? `${Math.round(audioMix.bgmVolume * 100)}%` : '静音'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioMix.bgmVolume * 100)}
                  onChange={(e) => setAudioMix(soundEngine.setBgmVolume(Number(e.target.value) / 100))}
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                  aria-label="背景音乐音量"
                />
              </div>
            </div>

            {/* Sweet Female Voice Channel */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = soundEngine.setVoiceEnabled(!audioMix.voiceEnabled);
                  setAudioMix(next);
                  if (next.voiceEnabled) soundEngine.previewVoice();
                }}
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  audioMix.voiceEnabled
                    ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/35'
                    : 'bg-white/8 text-slate-400 border border-white/10'
                }`}
                title={audioMix.voiceEnabled ? '静音真人语音' : '开启真人语音'}
              >
                {audioMix.voiceEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-slate-100 font-medium">真人语音</span>
                  <span className="font-mono-num tabular-nums text-slate-300">
                    {audioMix.voiceEnabled ? `${Math.round(audioMix.voiceVolume * 100)}%` : '静音'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioMix.voiceVolume * 100)}
                  onChange={(e) => setAudioMix(soundEngine.setVoiceVolume(Number(e.target.value) / 100))}
                  onPointerUp={() => soundEngine.previewVoice()}
                  onKeyUp={() => soundEngine.previewVoice()}
                  className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                  aria-label="真人语音音量"
                />
              </div>
            </div>

            {/* Card & Bomb SFX Channel */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setAudioMix(soundEngine.setSfxEnabled(!audioMix.sfxEnabled))}
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  audioMix.sfxEnabled
                    ? 'bg-sky-400/20 text-sky-200 border border-sky-300/35'
                    : 'bg-white/8 text-slate-400 border border-white/10'
                }`}
                title={audioMix.sfxEnabled ? '静音牌桌音效' : '开启牌桌音效'}
              >
                {audioMix.sfxEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-slate-100 font-medium">牌桌音效</span>
                  <span className="font-mono-num tabular-nums text-slate-300">
                    {audioMix.sfxEnabled ? `${Math.round(audioMix.sfxVolume * 100)}%` : '静音'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioMix.sfxVolume * 100)}
                  onChange={(e) => setAudioMix(soundEngine.setSfxVolume(Number(e.target.value) / 100))}
                  onPointerUp={() => soundEngine.playSelect()}
                  onKeyUp={() => soundEngine.playSelect()}
                  className="w-full h-1.5 accent-sky-400 cursor-pointer"
                  aria-label="牌桌音效音量"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Share Popover */}
      {shareOpen && (
        <div
          data-no-felt-deselect="true"
          className="absolute top-12 right-3 z-50 w-72 sm:w-88 p-3.5 rounded-xl bg-[#132238] border border-amber-400/40 shadow-2xl space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-200">邀请局域网好友（房号 {state.roomId}）</span>
            <button
              type="button"
              onClick={() => setShareOpen(false)}
              className="text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              关闭
            </button>
          </div>
          <div className="space-y-1.5">
            {[inviteUrl, ...lanInviteUrls.filter((u) => u !== inviteUrl)].map((url) => (
              <div
                key={url}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0b1626] border border-white/12"
              >
                <code className="text-[11px] font-mono-num text-amber-100 truncate">{url}</code>
                <button
                  type="button"
                  onClick={() => copyInvite(url)}
                  className="px-2 py-0.5 rounded text-[11px] text-amber-300 hover:bg-white/10 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedInvite ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  复制
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Center Level Card Reveal Intro (like 00:12 in video!) */}
      {showLevelIntro && state.phase === 'playing' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none">
          <div className="animate-bomb-burst px-6 py-4 rounded-2xl bg-gradient-to-b from-[#fffaf0] to-[#f4dfb0] border-2 border-amber-400 shadow-[0_14px_40px_rgba(0,0,0,0.45)] text-center">
            <div className="text-4xl font-mono-num font-black text-amber-600 leading-none">
              {formatRankLabel(state.currentLevelRank)}
            </div>
            <div className="mt-1 text-sm font-display font-bold text-amber-900">
              本局级牌 · ♥{formatRankLabel(state.currentLevelRank)} 逢人配
            </div>
          </div>
        </div>
      )}

      {/* Rich GPU-Accelerated Card Combo & Event VFX Overlay */}
      <TableEffectsOverlay event={tableVfx} />

      {/* Center Toast Notice (like "智能理牌成功" in video!) */}
      {(toastError || localNotice || state.jiefengNotice) && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
          <div className="px-4 py-1.5 rounded-full bg-slate-950/80 border border-amber-300/40 text-amber-100 text-xs font-semibold shadow-xl whitespace-nowrap">
            {toastError || localNotice || state.jiefengNotice}
          </div>
        </div>
      )}

      {/* ==================== SEATING PHASE ==================== */}
      {state.phase === 'seating' ? (
        <main className="relative z-10 flex-1 overflow-y-auto safe-px py-3 sm:py-5">
          <div
            className={`max-w-5xl mx-auto h-full flex ${
              isCompactLandscape
                ? 'flex-row items-center gap-4'
                : 'flex-col lg:flex-row items-center justify-center gap-4 lg:gap-6'
            }`}
          >
            <div className="w-full flex-1 grid grid-cols-2 gap-2.5 sm:gap-3.5">
              {renderSeatingSeatBox(topSeatIdx)}
              {renderSeatingSeatBox(rightSeatIdx)}
              {renderSeatingSeatBox(leftSeatIdx)}
              {renderSeatingSeatBox(bottomSeatIdx)}
            </div>

            <div
              className={`${
                isCompactLandscape ? 'w-72 shrink-0' : 'w-full lg:w-88 shrink-0'
              } p-4 sm:p-5 rounded-2xl bg-[#13233b]/92 border border-amber-300/30 shadow-2xl text-center space-y-3`}
            >
              <div>
                <h2 className="text-base sm:text-lg font-display font-bold text-amber-100 truncate">
                  {state.roomName}
                </h2>
                <p className="text-[11px] text-slate-200 mt-0.5">
                  <span className="text-rose-300">南北红队</span> · <span className="text-sky-300">东西蓝队</span> · 对家为队友
                </p>
                <p className="text-[11px] text-slate-300 mt-0.5 font-mono-num">
                  已入座 {humanSeatedCount}/4 人（空位由机器人补位）
                </p>
              </div>

              <div className="pt-2 border-t border-white/12">
                <div className="text-[11px] text-slate-300 mb-1.5 text-left">一键设置全桌机器人难度</div>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0c1728] border border-white/12">
                  {DIFFICULTIES.map((diff) => {
                    const active = state.settings.defaultBotDifficulty === diff;
                    return (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => onSetBotDifficulty({ difficulty: diff, applyAll: true })}
                        className={[
                          'py-1.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap',
                          active ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-300 hover:text-white',
                        ].join(' ')}
                      >
                        {BOT_DIFFICULTY_LABELS[diff].short}AI
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-200 px-0.5">
                <span>进贡 / 还贡</span>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ enableTribute: !state.settings.enableTribute })}
                  className="text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                >
                  {state.settings.enableTribute ? '已开启' : '已关闭'}
                </button>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlockAudio();
                    onStartGame();
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-b from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {humanSeatedCount < 4 ? '机器人补位并开局' : '立即开始牌局'}
                </button>
                <button
                  type="button"
                  onClick={() => copyInvite(inviteUrl)}
                  className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/16 text-xs font-medium text-amber-100 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedInvite ? '已复制邀请链接' : '复制链接邀好友'}
                </button>
              </div>
            </div>
          </div>
        </main>
      ) : (
        /* ==================== ACTIVE GAMEPLAY TABLE ==================== */
        <main
          className={`relative z-10 flex-1 w-full max-w-[1440px] mx-auto safe-px flex flex-col justify-between min-h-0 ${
            isTableShaking ? 'animate-table-shake' : ''
          }`}
        >
          {/* TOP + SIDES + CENTER PLAYED CARDS */}
          <div className="flex-1 flex flex-col justify-between min-h-0 relative">
            {/* Top Teammate (pulled up slightly to sit cleanly between top-left & top-right bars on landscape!) */}
            <div className={`flex flex-col items-center ${isCompactLandscape ? '-mt-7' : 'mt-0'}`}>
              {renderPlayerPlate(topSeatIdx)}
              <div className="mt-1 min-h-[26px] flex items-center justify-center">
                {renderPlayedZone(state.seats[topSeatIdx], 'center')}
              </div>
            </div>

            {/* Middle Row: Left Opponent — Center Arena — Right Opponent */}
            <div className="flex-1 flex items-center justify-between gap-2 min-h-0">
              {/* Left Opponent */}
              <div className={`flex ${isMobilePortrait ? 'flex-col items-start' : 'items-center'} gap-2`}>
                {renderPlayerPlate(leftSeatIdx)}
                <div className="min-w-[42px] flex items-center justify-start">
                  {renderPlayedZone(state.seats[leftSeatIdx], 'left')}
                </div>
              </div>

              {/* Center Arena: Tribute prompt OR Bottom Player's Played Cards */}
              <div className="flex-1 flex flex-col items-center justify-center min-w-0">
                {state.phase === 'tribute' && state.tribute ? (
                  <div className="max-w-xs sm:max-w-sm px-4 py-2.5 rounded-xl bg-[#13233b]/95 border border-amber-400/50 text-center space-y-1 shadow-xl">
                    <div className="text-xs font-bold text-amber-300">
                      {state.tribute.resisted ? '抗贡成功' : '进贡 / 还贡阶段'}
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-100">{state.tribute.message}</p>
                  </div>
                ) : (
                  <div className="min-h-[38px] flex items-center justify-center">
                    {renderPlayedZone(bottomSeat, 'center')}
                  </div>
                )}
              </div>

              {/* Right Opponent */}
              <div className={`flex ${isMobilePortrait ? 'flex-col-reverse items-end' : 'items-center'} gap-2`}>
                <div className="min-w-[42px] flex items-center justify-end">
                  {renderPlayedZone(state.seats[rightSeatIdx], 'right')}
                </div>
                {renderPlayerPlate(rightSeatIdx)}
              </div>
            </div>
          </div>

          {/* ==================== FLOATING TURN ACTION PILLS (directly above vertical card stacks!) ==================== */}
          {state.mySeat !== null && !viewingTeammateHand && (
            <div className="relative z-30 flex flex-col items-center justify-center gap-1 -mb-1">
              {isMyManaged && (state.phase === 'playing' || state.phase === 'tribute') ? (
                <div
                  data-no-felt-deselect="true"
                  className="flex items-center gap-3 px-4 py-1.5 rounded-full bg-[#101e34]/92 border border-amber-300/50 shadow-xl"
                >
                  <span className="text-xs sm:text-sm font-semibold text-amber-100 flex items-center gap-1.5 whitespace-nowrap">
                    <Bot className="w-4 h-4 text-amber-300" />
                    AI 托管代打中
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleManaged}
                    className="min-h-[36px] px-4 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs sm:text-sm shadow cursor-pointer active:scale-95 transition-transform whitespace-nowrap"
                  >
                    取消托管
                  </button>
                </div>
              ) : myTributeRole ? (
                <button
                  type="button"
                  disabled={selectedIds.size !== 1}
                  onClick={handleSubmitTribute}
                  className="px-7 py-2 rounded-full bg-gradient-to-b from-amber-400 to-orange-500 hover:from-amber-300 disabled:opacity-40 text-slate-950 font-extrabold text-sm shadow-lg cursor-pointer"
                >
                  {myTributeRole.mode === 'tribute' ? '确认进贡' : '确认还贡'}
                </button>
              ) : isMyTurn ? (
                cannotBeatTrick ? (
                  <div className="flex flex-col items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.unlockAudio();
                        setSelectedIds(new Set());
                        onPass();
                      }}
                      className="px-8 py-2 rounded-full bg-gradient-to-b from-amber-400 to-orange-500 hover:from-amber-300 text-white font-extrabold text-sm shadow-[0_4px_14px_rgba(245,158,11,0.45)] cursor-pointer active:scale-95 transition-transform"
                    >
                      要不起
                    </button>
                    <div className="px-4 py-0.5 rounded-full bg-black/55 text-[11px] text-amber-100">
                      {autoPass ? '没有大过上家的牌 · 即将自动过牌' : '没有大过上家的牌'}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5 sm:gap-4">
                    {!isLeading && (
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlockAudio();
                          setSelectedIds(new Set());
                          onPass();
                        }}
                        className="px-5 sm:px-7 py-1.5 sm:py-2 rounded-full bg-gradient-to-b from-amber-400 to-orange-500 hover:from-amber-300 text-white font-extrabold text-xs sm:text-sm shadow-lg cursor-pointer active:scale-95 transition-transform whitespace-nowrap"
                      >
                        不出
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleHint}
                      className="px-5 sm:px-7 py-1.5 sm:py-2 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 hover:from-sky-300 text-white font-extrabold text-xs sm:text-sm shadow-lg cursor-pointer active:scale-95 transition-transform whitespace-nowrap touch-manipulation"
                      title="单击切换推荐，推荐中双击取消"
                    >
                      提示
                    </button>

                    <button
                      type="button"
                      disabled={!canSubmitPlay}
                      onClick={handleSubmitPlay}
                      className={[
                        'px-6 sm:px-8 py-1.5 sm:py-2 rounded-full font-extrabold text-xs sm:text-sm shadow-lg transition-all whitespace-nowrap',
                        canSubmitPlay
                          ? 'bg-gradient-to-b from-emerald-400 to-green-600 hover:from-emerald-300 text-white cursor-pointer active:scale-95 shadow-[0_4px_16px_rgba(16,185,129,0.5)]'
                          : 'bg-slate-600/75 text-slate-300 cursor-not-allowed',
                      ].join(' ')}
                    >
                      出牌
                      {evaluatedSelection && canSubmitPlay
                        ? `·${evaluatedSelection.label.split(' ')[0]}`
                        : ''}
                    </button>
                  </div>
                )
              ) : null}
            </div>
          )}

          {/* ==================== VERTICAL COLUMN HAND AREA ==================== */}
          <div className="relative z-20 w-full flex flex-col items-center shrink-0">
            {state.mySeat === null ? (
              <div className="my-3 px-4 py-2 rounded-xl bg-[#13233b]/90 border border-amber-300/30 text-xs text-slate-100 flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-amber-300 shrink-0" />
                <span>旁观中 · 点击任意机器人头像上的「接管」即可立即上桌出牌</span>
              </div>
            ) : (
              renderVerticalColumnsHand()
            )}
          </div>

          {/* ==================== SIGNATURE BOTTOM CONTROL DOCK (matching 边锋掼蛋 bottom bar!) ==================== */}
          {state.mySeat !== null && (
            <div
              data-no-felt-deselect="true"
              className="relative z-30 w-full bg-[#0f1d33]/92 border-t border-white/15 backdrop-blur-sm -mx-3 px-3 sm:px-5 py-1.5 safe-pb flex items-center justify-between gap-2"
            >
              {/* Left: Player Seat Badge + QQ-DouDiZhu Funny Voice Chat */}
              <div className="relative flex items-center gap-2 min-w-0">
                {bottomChat && (
                  <div
                    key={bottomChat.id}
                    className={`absolute -top-11 left-0 z-40 px-3 py-1 rounded-xl border text-xs font-bold shadow-xl whitespace-nowrap flex items-center gap-1.5 animate-bubble-pop ${getMoodBubbleClass(
                      bottomChat.mood
                    )}`}
                  >
                    {bottomChat.voiceKey && renderVoiceWaveIcon()}
                    <span>{bottomChat.text}</span>
                  </div>
                )}

                <div
                  className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-display font-bold text-white shrink-0 ${
                    bottomSeat.team === 'red' ? 'bg-rose-600' : 'bg-sky-600'
                  }`}
                >
                  {bottomSeat.compassLabel}
                </div>
                <span className="text-xs font-semibold text-white truncate max-w-[70px] sm:max-w-[110px]">
                  {bottomSeat.name}
                </span>
                <span className="font-mono-num text-xs font-bold text-amber-300 whitespace-nowrap">
                  {bottomSeat.cardCount}张
                </span>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlockAudio();
                    setChatOpen((v) => !v);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                    chatOpen
                      ? 'bg-amber-400 text-slate-950 font-bold shadow'
                      : 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border border-amber-300/35'
                  }`}
                  title="发送搞笑真人语音（全桌可听见）"
                >
                  <Megaphone className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden xs:inline sm:inline">语音</span>
                </button>

                {chatOpen && (
                  <div className="absolute bottom-10 left-0 z-50 w-72 sm:w-88 max-h-72 overflow-y-auto p-2 rounded-xl bg-[#101e34]/96 border border-amber-300/40 shadow-2xl backdrop-blur-sm space-y-1 animate-card-pop">
                    <div className="px-2 py-1 flex items-center justify-between border-b border-white/10">
                      <span className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        搞笑语音 · 全桌播报
                      </span>
                      <button
                        type="button"
                        onClick={() => setChatOpen(false)}
                        className="text-[11px] text-slate-300 hover:text-white cursor-pointer"
                      >
                        关闭
                      </button>
                    </div>
                    <div className="space-y-0.5 pt-0.5">
                      {FUNNY_VOICE_LINES.map((line) => (
                        <button
                          key={line.voiceKey}
                          type="button"
                          onClick={() => handleSendFunnyVoice(line)}
                          className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-slate-100 hover:bg-white/12 active:scale-[0.99] transition-all cursor-pointer flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`text-[10px] font-bold shrink-0 w-9 ${getMoodTagClass(line.mood)}`}
                            >
                              {line.tag}
                            </span>
                            <span className="truncate">{line.text}</span>
                          </div>
                          <Volume2 className="w-3.5 h-3.5 text-amber-300/80 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Center: 同花顺 Quick Finder Bar (with ♠ ♥ ♣ ♦ suit indicators like the video!) */}
              {!viewingTeammateHand && (
                <button
                  type="button"
                  onClick={handlePickStraightFlush}
                  className={`flex items-center gap-1 px-2 sm:px-3 py-1 rounded-full border text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    availableStraightFlushes.length > 0
                      ? 'bg-amber-400/20 border-amber-300/60 text-amber-200 hover:bg-amber-400/30'
                      : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                  title="一键选中手牌中的同花顺"
                >
                  <span>同花顺</span>
                  <span className="hidden xs:flex sm:flex items-center gap-0.5 text-sm leading-none">
                    {SUIT_DOTS.map((s) => {
                      const has = straightFlushSuits.has(s.suit);
                      return (
                        <span
                          key={s.suit}
                          className={
                            has
                              ? s.red
                                ? 'text-rose-400 drop-shadow'
                                : 'text-white drop-shadow'
                              : 'text-slate-600'
                          }
                        >
                          {s.sym}
                        </span>
                      );
                    })}
                  </span>
                </button>
              )}

              {/* Right: Manual 理牌 / 恢复 / 一键理牌 (matching bottom-right of video!) */}
              {!viewingTeammateHand && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="px-2 py-1 rounded-full bg-white/10 text-[11px] text-slate-200 hover:bg-white/18 cursor-pointer whitespace-nowrap"
                    >
                      取消
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleManualGroupColumn}
                    className={`px-2.5 sm:px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      selectedIds.size > 0
                        ? 'bg-amber-400 text-slate-950 shadow'
                        : 'bg-white/12 text-slate-200 hover:bg-white/20'
                    }`}
                    title="将选中的牌手动理成独立一列"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>理牌</span>
                  </button>

                  {canRestore && (
                    <button
                      type="button"
                      onClick={handleRestoreSort}
                      className="px-2.5 py-1 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 hover:from-sky-300 text-white text-xs font-bold shadow cursor-pointer whitespace-nowrap"
                      title="恢复默认点数竖排"
                    >
                      恢复
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleOneTapSmartSort}
                    className="px-3 py-1 rounded-full bg-gradient-to-b from-emerald-400 to-green-600 hover:from-emerald-300 text-white text-xs font-extrabold shadow cursor-pointer whitespace-nowrap"
                    title="一键循环切换：点数 / 智能炸弹置左 / 连牌三带二 / 按花色"
                  >
                    {autoGroupMode === 'rank' ? '一键理牌' : activeAutoMeta.short}
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* ==================== VICTORY / ROUND SETTLEMENT MODAL ==================== */}
      {(state.phase === 'round_over' || state.phase === 'match_over') && state.lastRoundResult && (
        <div
          data-no-felt-deselect="true"
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 overflow-hidden"
        >
          <VictoryConfetti />
          <div className="relative z-10 w-full max-w-md max-h-[92%] overflow-y-auto rounded-2xl bg-[#13233b] border border-amber-400/50 shadow-2xl animate-card-pop">
            <div className="px-5 py-4 bg-gradient-to-b from-[#1f3b63] to-[#13233b] border-b border-white/12 text-center">
              <div className="text-xs text-amber-300 font-semibold">
                第 {state.lastRoundResult.roundNumber} 局结算
              </div>
              <h2 className="mt-1 text-3xl font-display font-black text-amber-300 drop-shadow">
                {state.lastRoundResult.winningTeam === 'red' ? '红队胜利' : '蓝队胜利'}
              </h2>
              <p className="mt-0.5 text-sm text-white font-semibold">
                {state.lastRoundResult.resultLabel}
              </p>
            </div>

            <div className="p-4 space-y-3.5">
              <div className="divide-y divide-white/10 rounded-xl bg-[#0c1728] border border-white/12">
                {state.lastRoundResult.finishOrder.map((seatIdx, pos) => {
                  const s = state.seats[seatIdx];
                  const isRed = getSeatTeam(seatIdx) === 'red';
                  return (
                    <div key={seatIdx} className="px-3.5 py-2 flex items-center justify-between text-xs sm:text-sm">
                      <div className="flex items-center gap-2.5">
                        <span className={`font-display font-bold w-9 ${pos === 0 ? 'text-amber-300' : 'text-slate-400'}`}>
                          {FINISH_LABELS[pos + 1]}
                        </span>
                        <span className="text-white font-medium">{s.name}</span>
                      </div>
                      <span className={`text-xs ${isRed ? 'text-rose-300' : 'text-sky-300'}`}>
                        {isRed ? '红队' : '蓝队'} · {s.compassLabel}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-rose-950/45 border border-rose-400/30">
                  <div className="text-[11px] text-rose-200">红队当前级别</div>
                  <div className="text-xl font-mono-num font-bold text-white">
                    打 {formatRankLabel(state.lastRoundResult.newLevels.red)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-950/45 border border-sky-400/30">
                  <div className="text-[11px] text-sky-200">蓝队当前级别</div>
                  <div className="text-xl font-mono-num font-bold text-white">
                    打 {formatRankLabel(state.lastRoundResult.newLevels.blue)}
                  </div>
                </div>
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlockAudio();
                    onStartGame();
                  }}
                  className="flex-1 py-2.5 px-4 rounded-full bg-gradient-to-b from-amber-400 to-orange-500 hover:from-amber-300 text-slate-950 font-extrabold text-sm shadow-lg cursor-pointer"
                >
                  {state.phase === 'match_over' ? '再来一场新赛' : '继续游戏'}
                </button>
                <button
                  type="button"
                  onClick={onReturnToSeating}
                  className="py-2.5 px-4 rounded-full bg-white/12 hover:bg-white/20 text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
                >
                  返回选座
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ==================== EXIT / RESEAT CONFIRMATION MODAL ==================== */}
      {confirmModal && (
        <div
          data-no-felt-deselect="true"
          onClick={() => setConfirmModal(null)}
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#13233b] border border-white/18 p-5 shadow-2xl space-y-4 animate-card-pop"
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-display font-bold text-white">
                {confirmModal === 'leave' ? '确认退出当前牌局？' : '确认重新选座？'}
              </h3>
              <p className="text-xs leading-relaxed text-slate-300">
                {confirmModal === 'leave'
                  ? '本局正在进行中，返回大厅后您仍可随时通过房号重新连回当前座位。'
                  : '重新选座将结束当前牌局并清空本局出牌进度，所有玩家将回到选座界面。'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white/12 hover:bg-white/20 text-sm font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                继续打牌
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmModal;
                  setConfirmModal(null);
                  if (action === 'leave') onLeaveRoom();
                  else onReturnToSeating();
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-bold text-white shadow cursor-pointer whitespace-nowrap"
              >
                {confirmModal === 'leave' ? '确认退出' : '确认重选'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
