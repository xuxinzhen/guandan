export type Suit = 'spades' | 'hearts' | 'clubs' | 'diamonds' | 'joker';

/**
 * Natural numeric rank:
 * 2..10 = 2..10, J = 11, Q = 12, K = 13, A = 14, Small Joker = 15, Big Joker = 16
 */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16;

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
  deck: 0 | 1;
}

export type SeatIndex = 0 | 1 | 2 | 3;

/**
 * Opposite seats are teammates:
 * - Red Team (南北队): Seat 0 (南) & Seat 2 (北)
 * - Blue Team (东西队): Seat 1 (东) & Seat 3 (西)
 */
export type TeamId = 'red' | 'blue';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export type ComboType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'full_house'
  | 'straight'
  | 'tube'
  | 'plate'
  | 'bomb'
  | 'straight_flush'
  | 'four_jokers';

export interface HandCombo {
  type: ComboType;
  cards: Card[];
  /** Primary comparison value within same type/tier */
  primaryRank: number;
  /** Bomb hierarchy tier: 0 = non-bomb, 4 = 4-bomb, 5 = 5-bomb, 5.5 = straight flush, 6..10 = 6..10-bomb, 100 = 4 jokers */
  bombTier: number;
  label: string;
}

export type RoomPhase = 'seating' | 'tribute' | 'playing' | 'round_over' | 'match_over';

export interface SeatInfo {
  seatIndex: SeatIndex;
  team: TeamId;
  compassLabel: string;
  occupiedBy: 'empty' | 'human' | 'bot';
  playerId: string | null;
  name: string;
  connected: boolean;
  isHost: boolean;
  /** Bot intelligence configured for this seat if unfilled or bot-occupied */
  botDifficulty: BotDifficulty;
  /** Whether a human player has enabled AI trusteeship (托管) */
  isManaged?: boolean;
  cardCount: number;
  finishedOrder: number | null; // 1 = 头游, 2 = 二游, 3 = 三游, 4 = 末游
  lastAction: {
    type: 'play' | 'pass' | 'tribute' | 'return_tribute' | 'resist_tribute';
    combo?: HandCombo;
    text?: string;
    timestamp: number;
  } | null;
}

export interface TributeRequirement {
  fromSeat: SeatIndex;
  toSeat: SeatIndex;
  status: 'waiting_tribute' | 'waiting_return' | 'done';
  tributeCard?: Card;
  returnCard?: Card;
}

export interface TributeState {
  resisted: boolean;
  resistedByTeam?: TeamId;
  requirements: TributeRequirement[];
  message: string;
}

export interface RoundResult {
  roundNumber: number;
  finishOrder: SeatIndex[];
  winningTeam: TeamId;
  resultLabel: string; // e.g. "双下 (+3级)" | "单下 (+2级)" | "保级 (+1级)"
  levelDelta: number;
  newLevels: Record<TeamId, number>;
  matchWinner: TeamId | null;
}

export type ChatMood = 'tease' | 'hype' | 'cry' | 'coop';

export interface FunnyVoiceLine {
  voiceKey: string;
  tag: string;
  text: string;
  mood: ChatMood;
}

export const FUNNY_VOICE_LINES: FunnyVoiceLine[] = [
  { voiceKey: 'chat_flower', tag: '催牌', text: '快点啊，等得我花儿都谢了！', mood: 'tease' },
  { voiceKey: 'chat_tea', tag: '夸奖', text: '你的牌打得也太好了！', mood: 'hype' },
  { voiceKey: 'chat_dont_go', tag: '挑衅', text: '不要走，决战到天亮！', mood: 'hype' },
  { voiceKey: 'chat_hurry', tag: '催牌', text: '大哥别想了，再想天都要黑啦！', mood: 'tease' },
  { voiceKey: 'chat_bomb_warn', tag: '东北味', text: '哎呀妈呀，炸弹留好别乱扔啊！', mood: 'tease' },
  { voiceKey: 'chat_cry', tag: '卖惨', text: '我太难了，手气全被你们吸走了！', mood: 'cry' },
  { voiceKey: 'chat_boss', tag: '得意', text: '哈哈哈哈，这把稳了，看我表演！', mood: 'hype' },
  { voiceKey: 'chat_coop', tag: '配合', text: '合作愉快，给队友点个赞！', mood: 'coop' },
  { voiceKey: 'chat_friend', tag: '社交', text: '交个朋友吧，下把还跟你一伙！', mood: 'coop' },
  { voiceKey: 'chat_jiefeng', tag: '配合', text: '接风成功！这波配合绝了！', mood: 'coop' },
];

export interface ChatBubble {
  id: string;
  seatIndex: SeatIndex;
  senderName: string;
  text: string;
  voiceKey?: string;
  mood?: ChatMood;
  timestamp: number;
}

export interface RoomSettings {
  defaultBotDifficulty: BotDifficulty;
  enableTribute: boolean;
  /** Target winning level (14 = A). If singleRoundOnly is false, teams level up from 2 to A. */
  startingLevel: number;
}

export interface PublicRoomState {
  roomId: string;
  roomName: string;
  phase: RoomPhase;
  roundNumber: number;
  settings: RoomSettings;
  seats: [SeatInfo, SeatInfo, SeatInfo, SeatInfo];
  teamLevels: Record<TeamId, number>;
  bankerTeam: TeamId;
  currentLevelRank: number; // 2..14
  currentTurn: SeatIndex | null;
  trickLeader: SeatIndex | null;
  lastCombo: HandCombo | null;
  lastComboSeat: SeatIndex | null;
  passCountSinceLastPlay: number;
  finishOrder: SeatIndex[];
  jiefengNotice: string | null;
  tribute: TributeState | null;
  lastRoundResult: RoundResult | null;
  /** Only populated for the requesting client's seated hand */
  mySeat: SeatIndex | null;
  myHand: Card[];
  /** Populated once the player finishes their own cards so they can watch teammate's live hand */
  teammateHand: Card[];
  /** Remaining unplayed card counts across the OTHER 3 players (for 记牌器), keyed by natural rank 2..16 */
  remainingRankCounts: Record<number, number>;
  spectatorCount: number;
  recentChats: ChatBubble[];
  playedCardCount: number;
}

export interface RoomSummary {
  roomId: string;
  roomName: string;
  phase: RoomPhase;
  humanCount: number;
  botCount: number;
  currentLevelRank: number;
  defaultBotDifficulty: BotDifficulty;
  hostName: string;
}

export interface LanInfo {
  port: number;
  urls: string[];
}

export const SEAT_COMPASS: Record<SeatIndex, string> = {
  0: '南',
  1: '东',
  2: '北',
  3: '西',
};

export function getSeatTeam(seat: SeatIndex): TeamId {
  return seat === 0 || seat === 2 ? 'red' : 'blue';
}

export function getTeammateSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 2) % 4) as SeatIndex;
}

export const BOT_DIFFICULTY_LABELS: Record<BotDifficulty, { name: string; short: string; desc: string }> = {
  easy: {
    name: '初级机器人',
    short: '初级',
    desc: '出牌随性，适合休闲练手',
  },
  medium: {
    name: '中级机器人',
    short: '中级',
    desc: '注重牌型组合，具备基础配合意识',
  },
  hard: {
    name: '高级机器人',
    short: '大师',
    desc: '精算逢人配与炸弹时机，主动送牌顶牌',
  },
};

export function formatRankLabel(rank: number): string {
  if (rank >= 2 && rank <= 10) return String(rank);
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  if (rank === 14) return 'A';
  if (rank === 15) return '小王';
  if (rank === 16) return '大王';
  return String(rank);
}
