import type { Server, Socket } from 'socket.io';
import {
  BOT_DIFFICULTY_LABELS,
  type BotDifficulty,
  type Card,
  type ChatBubble,
  type HandCombo,
  type PublicRoomState,
  type RoomPhase,
  type RoomSettings,
  type RoomSummary,
  type RoundResult,
  SEAT_COMPASS,
  type SeatIndex,
  type SeatInfo,
  type TeamId,
  type TributeRequirement,
  type TributeState,
  formatRankLabel,
  getSeatTeam,
  getTeammateSeat,
} from '../shared/types.ts';
import {
  canBeat,
  createGuandanDeck,
  evaluateCombo,
  getCardPower,
  getEligibleReturnCardIds,
  getEligibleTributeCardIds,
  shuffleCards,
  sortHand,
} from '../shared/guandanRules.ts';
import {
  type TrickHistoryEntry,
  decideBotPlay,
  decideBotReturnCard,
  decideBotTributeCard,
} from '../shared/botAI.ts';

interface ConnectedClient {
  socketId: string;
  playerId: string;
  name: string;
  roomId: string | null;
}

interface InternalRoom {
  roomId: string;
  roomName: string;
  phase: RoomPhase;
  roundNumber: number;
  settings: RoomSettings;
  seats: [SeatInfo, SeatInfo, SeatInfo, SeatInfo];
  hands: Record<SeatIndex, Card[]>;
  teamLevels: Record<TeamId, number>;
  bankerTeam: TeamId;
  currentLevelRank: number;
  currentTurn: SeatIndex | null;
  trickLeader: SeatIndex | null;
  lastCombo: HandCombo | null;
  lastComboSeat: SeatIndex | null;
  passCountSinceLastPlay: number;
  finishOrder: SeatIndex[];
  lastRoundFinishOrder: SeatIndex[];
  jiefengNotice: string | null;
  tribute: TributeState | null;
  lastRoundResult: RoundResult | null;
  playedCards: Card[];
  trickHistory: TrickHistoryEntry[];
  recentChats: ChatBubble[];
  spectators: Set<string>; // playerIds
  botTimer: ReturnType<typeof setTimeout> | null;
  lastActivityAt: number;
}

const BOT_NAMES: Record<BotDifficulty, string[]> = {
  easy: ['新手小陈', '练习阿明', '休闲小林', '萌新小赵'],
  medium: ['茶社老周', '熟手阿强', '牌友老吴', '雀坛小郑'],
  hard: ['金陵大师', '淮安棋圣', '宗师老沈', '冠军阿哲'],
};

function generateRoomCode(existing: Set<string>): string {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!existing.has(code)) return code;
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

function createInitialSeat(seatIndex: SeatIndex, defaultDiff: BotDifficulty): SeatInfo {
  return {
    seatIndex,
    team: getSeatTeam(seatIndex),
    compassLabel: SEAT_COMPASS[seatIndex],
    occupiedBy: 'empty',
    playerId: null,
    name: '',
    connected: false,
    isHost: false,
    botDifficulty: defaultDiff,
    isManaged: false,
    cardCount: 0,
    finishedOrder: null,
    lastAction: null,
  };
}

export class GameRoomManager {
  private io: Server;
  private rooms = new Map<string, InternalRoom>();
  private clients = new Map<string, ConnectedClient>(); // socketId -> client

  constructor(io: Server) {
    this.io = io;
    // Periodically clean up completely empty inactive rooms (> 15 mins idle)
    setInterval(() => {
      const now = Date.now();
      for (const [roomId, room] of this.rooms.entries()) {
        const hasHumans = room.seats.some((s) => s.occupiedBy === 'human' && s.connected) || room.spectators.size > 0;
        if (!hasHumans && now - room.lastActivityAt > 15 * 60 * 1000) {
          this.clearBotTimer(room);
          this.rooms.delete(roomId);
          this.broadcastLobbyList();
        }
      }
    }, 60 * 1000);
  }

  public getRoomSummaries(): RoomSummary[] {
    const list: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      const humanCount = room.seats.filter((s) => s.occupiedBy === 'human').length;
      const botCount = room.seats.filter((s) => s.occupiedBy === 'bot').length;
      const hostSeat = room.seats.find((s) => s.isHost && s.occupiedBy === 'human') ?? room.seats.find((s) => s.occupiedBy === 'human');
      list.push({
        roomId: room.roomId,
        roomName: room.roomName,
        phase: room.phase,
        humanCount,
        botCount,
        currentLevelRank: room.currentLevelRank,
        defaultBotDifficulty: room.settings.defaultBotDifficulty,
        hostName: hostSeat?.name || '大厅牌桌',
      });
    }
    return list.sort((a, b) => (a.phase === 'seating' ? -1 : 1) - (b.phase === 'seating' ? -1 : 1));
  }

  public handleConnection(socket: Socket) {
    const client: ConnectedClient = {
      socketId: socket.id,
      playerId: `p_${socket.id.slice(0, 8)}`,
      name: '牌友',
      roomId: null,
    };
    this.clients.set(socket.id, client);

    socket.emit('lobby:list', this.getRoomSummaries());

    socket.on('player:identify', (payload: { playerId?: string; name?: string }) => {
      if (payload?.playerId && typeof payload.playerId === 'string' && payload.playerId.trim().length >= 4) {
        client.playerId = payload.playerId.trim().slice(0, 40);
      }
      if (payload?.name && typeof payload.name === 'string') {
        const cleanName = payload.name.trim().slice(0, 16);
        if (cleanName) client.name = cleanName;
      }
      // If this playerId was seated in an existing room, update their name & connection state
      for (const room of this.rooms.values()) {
        const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
        if (seat) {
          seat.name = client.name;
          seat.connected = true;
          if (client.roomId === room.roomId) {
            this.broadcastRoomState(room);
          }
        }
      }
    });

    socket.on('lobby:refresh', () => {
      socket.emit('lobby:list', this.getRoomSummaries());
    });

    socket.on(
      'room:create',
      (
        payload: { roomName?: string; botDifficulty?: BotDifficulty; enableTribute?: boolean; startingLevel?: number },
        ack?: (res: { ok: boolean; roomId?: string; error?: string }) => void
      ) => {
        this.leaveCurrentRoom(socket, client);

        const existingIds = new Set(this.rooms.keys());
        const roomId = generateRoomCode(existingIds);
        const diff: BotDifficulty = payload?.botDifficulty ?? 'medium';
        const startingLevel = Math.min(14, Math.max(2, Number(payload?.startingLevel) || 2));
        const roomName = (payload?.roomName?.trim().slice(0, 20)) || `${client.name}的牌桌`;

        const room: InternalRoom = {
          roomId,
          roomName,
          phase: 'seating',
          roundNumber: 0,
          settings: {
            defaultBotDifficulty: diff,
            enableTribute: payload?.enableTribute !== false,
            startingLevel,
          },
          seats: [
            createInitialSeat(0, diff),
            createInitialSeat(1, diff),
            createInitialSeat(2, diff),
            createInitialSeat(3, diff),
          ],
          hands: { 0: [], 1: [], 2: [], 3: [] },
          teamLevels: { red: startingLevel, blue: startingLevel },
          bankerTeam: 'red',
          currentLevelRank: startingLevel,
          currentTurn: null,
          trickLeader: null,
          lastCombo: null,
          lastComboSeat: null,
          passCountSinceLastPlay: 0,
          finishOrder: [],
          lastRoundFinishOrder: [],
          jiefengNotice: null,
          tribute: null,
          lastRoundResult: null,
          playedCards: [],
          trickHistory: [],
          recentChats: [],
          spectators: new Set([client.playerId]),
          botTimer: null,
          lastActivityAt: Date.now(),
        };

        this.rooms.set(roomId, room);
        client.roomId = roomId;
        socket.join(roomId);

        this.broadcastRoomState(room);
        this.broadcastLobbyList();
        ack?.({ ok: true, roomId });
      }
    );

    socket.on(
      'room:join',
      (
        payload: { roomId: string },
        ack?: (res: { ok: boolean; roomId?: string; error?: string }) => void
      ) => {
        const roomId = String(payload?.roomId || '').trim();
        const room = this.rooms.get(roomId);
        if (!room) {
          ack?.({ ok: false, error: '未找到该房间号，请确认房间号是否正确' });
          return;
        }

        this.leaveCurrentRoom(socket, client);
        client.roomId = roomId;
        socket.join(roomId);
        room.lastActivityAt = Date.now();

        // Check if player is reconnecting to their previous seat
        const existingSeat = room.seats.find(
          (s) => s.occupiedBy === 'human' && s.playerId === client.playerId
        );
        if (existingSeat) {
          existingSeat.connected = true;
          existingSeat.name = client.name;
          room.spectators.delete(client.playerId);
        } else {
          room.spectators.add(client.playerId);
        }

        this.broadcastRoomState(room);
        this.broadcastLobbyList();
        ack?.({ ok: true, roomId });
      }
    );

    socket.on('room:leave', () => {
      this.leaveCurrentRoom(socket, client);
      socket.emit('lobby:list', this.getRoomSummaries());
    });

    socket.on(
      'seat:sit',
      (
        payload: { seatIndex: SeatIndex },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const room = this.getClientRoom(client);
        if (!room) return ack?.({ ok: false, error: '不在房间内' });

        const seatIdx = payload?.seatIndex;
        if (![0, 1, 2, 3].includes(seatIdx)) {
          return ack?.({ ok: false, error: '无效的座位号' });
        }

        const targetSeat = room.seats[seatIdx];

        // Allow taking over a disconnected human or bot seat mid-game only if seating phase, or taking over disconnected own seat
        if (room.phase !== 'seating') {
          if (targetSeat.occupiedBy === 'human' && targetSeat.playerId === client.playerId) {
            targetSeat.connected = true;
            this.broadcastRoomState(room);
            return ack?.({ ok: true });
          }
          // Also allow a human joining mid-game to take over a bot seat if they aren't already seated!
          const alreadySeated = room.seats.find(
            (s) => s.occupiedBy === 'human' && s.playerId === client.playerId
          );
          if (!alreadySeated && targetSeat.occupiedBy === 'bot') {
            targetSeat.occupiedBy = 'human';
            targetSeat.playerId = client.playerId;
            targetSeat.name = client.name;
            targetSeat.connected = true;
            targetSeat.isManaged = false;
            room.spectators.delete(client.playerId);
            this.ensureHost(room);
            this.scheduleBotIfNeeded(room);
            this.broadcastRoomState(room);
            this.broadcastLobbyList();
            return ack?.({ ok: true });
          }
          return ack?.({ ok: false, error: '牌局已开始，可点击机器人座位接管或等待本局结束' });
        }

        if (targetSeat.occupiedBy === 'human' && targetSeat.playerId !== client.playerId) {
          return ack?.({ ok: false, error: '该位置已有其他玩家入座' });
        }

        // Vacate any previous seat held by this player
        for (const s of room.seats) {
          if (s.occupiedBy === 'human' && s.playerId === client.playerId) {
            s.occupiedBy = 'empty';
            s.playerId = null;
            s.name = '';
            s.connected = false;
            s.isHost = false;
            s.isManaged = false;
          }
        }

        targetSeat.occupiedBy = 'human';
        targetSeat.playerId = client.playerId;
        targetSeat.name = client.name;
        targetSeat.connected = true;
        targetSeat.isManaged = false;
        room.spectators.delete(client.playerId);
        room.lastActivityAt = Date.now();
        this.ensureHost(room);

        this.broadcastRoomState(room);
        this.broadcastLobbyList();
        ack?.({ ok: true });
      }
    );

    socket.on('seat:stand', () => {
      const room = this.getClientRoom(client);
      if (!room || room.phase !== 'seating') return;

      for (const s of room.seats) {
        if (s.occupiedBy === 'human' && s.playerId === client.playerId) {
          s.occupiedBy = 'empty';
          s.playerId = null;
          s.name = '';
          s.connected = false;
          s.isHost = false;
          s.isManaged = false;
        }
      }
      room.spectators.add(client.playerId);
      this.ensureHost(room);
      this.broadcastRoomState(room);
      this.broadcastLobbyList();
    });

    socket.on(
      'seat:setBotDifficulty',
      (payload: { seatIndex?: SeatIndex; difficulty: BotDifficulty; applyAll?: boolean }) => {
        const room = this.getClientRoom(client);
        if (!room) return;
        const diff = payload?.difficulty;
        if (diff !== 'easy' && diff !== 'medium' && diff !== 'hard') return;

        room.lastActivityAt = Date.now();
        if (payload.applyAll) {
          room.settings.defaultBotDifficulty = diff;
          for (const s of room.seats) {
            s.botDifficulty = diff;
            if (s.occupiedBy === 'bot') {
              s.name = this.makeBotName(diff, s.seatIndex);
            }
          }
        } else if (payload.seatIndex !== undefined && [0, 1, 2, 3].includes(payload.seatIndex)) {
          const s = room.seats[payload.seatIndex];
          s.botDifficulty = diff;
          if (s.occupiedBy === 'bot') {
            s.name = this.makeBotName(diff, s.seatIndex);
          }
        }

        this.broadcastRoomState(room);
        this.broadcastLobbyList();
      }
    );

    socket.on(
      'room:updateSettings',
      (payload: { enableTribute?: boolean; startingLevel?: number; defaultBotDifficulty?: BotDifficulty }) => {
        const room = this.getClientRoom(client);
        if (!room || room.phase !== 'seating') return;
        if (typeof payload.enableTribute === 'boolean') {
          room.settings.enableTribute = payload.enableTribute;
        }
        if (typeof payload.startingLevel === 'number') {
          const lvl = Math.min(14, Math.max(2, Math.floor(payload.startingLevel)));
          room.settings.startingLevel = lvl;
          room.teamLevels = { red: lvl, blue: lvl };
          room.currentLevelRank = lvl;
        }
        if (
          payload.defaultBotDifficulty === 'easy' ||
          payload.defaultBotDifficulty === 'medium' ||
          payload.defaultBotDifficulty === 'hard'
        ) {
          room.settings.defaultBotDifficulty = payload.defaultBotDifficulty;
          for (const s of room.seats) {
            s.botDifficulty = payload.defaultBotDifficulty;
          }
        }
        this.broadcastRoomState(room);
        this.broadcastLobbyList();
      }
    );

    socket.on('game:start', (ack?: (res: { ok: boolean; error?: string }) => void) => {
      const room = this.getClientRoom(client);
      if (!room) return ack?.({ ok: false, error: '不在房间内' });
      if (room.phase !== 'seating' && room.phase !== 'round_over' && room.phase !== 'match_over') {
        return ack?.({ ok: false, error: '牌局正在进行中' });
      }

      // Auto-sit the starter if nobody has sat down yet
      const humanSeated = room.seats.some((s) => s.occupiedBy === 'human');
      if (!humanSeated) {
        const s0 = room.seats[0];
        s0.occupiedBy = 'human';
        s0.playerId = client.playerId;
        s0.name = client.name;
        s0.connected = true;
        s0.isHost = true;
        room.spectators.delete(client.playerId);
      }

      // If match_over, reset levels back to startingLevel
      if (room.phase === 'match_over') {
        room.teamLevels = {
          red: room.settings.startingLevel,
          blue: room.settings.startingLevel,
        };
        room.bankerTeam = 'red';
        room.currentLevelRank = room.settings.startingLevel;
        room.roundNumber = 0;
        room.lastRoundFinishOrder = [];
      }

      // Fill any empty seats with AI bots using each seat's configured difficulty
      for (const s of room.seats) {
        s.isManaged = false;
        if (s.occupiedBy === 'empty') {
          s.occupiedBy = 'bot';
          s.playerId = `bot_${room.roomId}_${s.seatIndex}`;
          s.name = this.makeBotName(s.botDifficulty, s.seatIndex);
          s.connected = true;
          s.isHost = false;
        }
      }

      this.startNewRound(room);
      ack?.({ ok: true });
    });

    socket.on('game:returnToSeating', () => {
      const room = this.getClientRoom(client);
      if (!room) return;
      this.clearBotTimer(room);
      room.phase = 'seating';
      room.roundNumber = 0;
      room.teamLevels = { red: room.settings.startingLevel, blue: room.settings.startingLevel };
      room.currentLevelRank = room.settings.startingLevel;
      room.bankerTeam = 'red';
      room.currentTurn = null;
      room.trickLeader = null;
      room.lastCombo = null;
      room.lastComboSeat = null;
      room.finishOrder = [];
      room.lastRoundFinishOrder = [];
      room.tribute = null;
      room.lastRoundResult = null;
      room.jiefengNotice = null;
      room.playedCards = [];
      room.trickHistory = [];

      for (const s of room.seats) {
        s.cardCount = 0;
        s.finishedOrder = null;
        s.lastAction = null;
        s.isManaged = false;
        if (s.occupiedBy === 'bot') {
          s.occupiedBy = 'empty';
          s.playerId = null;
          s.name = '';
          s.connected = false;
        }
      }
      room.hands = { 0: [], 1: [], 2: [], 3: [] };
      this.broadcastRoomState(room);
      this.broadcastLobbyList();
    });

    socket.on(
      'game:play',
      (
        payload: { cardIds: string[] },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const room = this.getClientRoom(client);
        if (!room || room.phase !== 'playing') {
          return ack?.({ ok: false, error: '当前不在出牌阶段' });
        }
        const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
        if (!seat) return ack?.({ ok: false, error: '您当前处于旁观模式' });
        if (room.currentTurn !== seat.seatIndex) {
          return ack?.({ ok: false, error: '还没轮到您出牌' });
        }

        const cardIds = Array.isArray(payload?.cardIds) ? payload.cardIds : [];
        if (cardIds.length === 0) {
          return ack?.({ ok: false, error: '请选择要出的牌' });
        }

        const hand = room.hands[seat.seatIndex];
        const cardMap = new Map(hand.map((c) => [c.id, c]));
        const selectedCards: Card[] = [];
        const uniqueIds = new Set(cardIds);
        if (uniqueIds.size !== cardIds.length) {
          return ack?.({ ok: false, error: '重复的卡牌选择' });
        }
        for (const id of cardIds) {
          const c = cardMap.get(id);
          if (!c) return ack?.({ ok: false, error: '手牌中不存在所选牌' });
          selectedCards.push(c);
        }

        const combo = evaluateCombo(selectedCards, room.currentLevelRank);
        if (!combo) {
          return ack?.({ ok: false, error: '所选牌型不合法，请重新选牌' });
        }

        const isLeading = room.lastCombo === null || room.lastComboSeat === seat.seatIndex;
        if (!isLeading && !canBeat(combo, room.lastCombo)) {
          return ack?.({ ok: false, error: '所选牌型管不上当前桌面上的牌' });
        }

        if (seat.isManaged) {
          seat.isManaged = false;
        }
        this.executePlay(room, seat.seatIndex, combo);
        ack?.({ ok: true });
      }
    );

    socket.on('game:pass', (ack?: (res: { ok: boolean; error?: string }) => void) => {
      const room = this.getClientRoom(client);
      if (!room || room.phase !== 'playing') {
        return ack?.({ ok: false, error: '当前不在出牌阶段' });
      }
      const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
      if (!seat) return ack?.({ ok: false, error: '您当前处于旁观模式' });
      if (room.currentTurn !== seat.seatIndex) {
        return ack?.({ ok: false, error: '还没轮到您出牌' });
      }
      const isLeading = room.lastCombo === null || room.lastComboSeat === seat.seatIndex;
      if (isLeading) {
        return ack?.({ ok: false, error: '您当前拥有出牌权，必须出牌' });
      }

      if (seat.isManaged) {
        seat.isManaged = false;
      }
      this.executePass(room, seat.seatIndex);
      ack?.({ ok: true });
    });

    socket.on(
      'game:setManaged',
      (
        payload: { managed: boolean },
        ack?: (res: { ok: boolean; managed?: boolean; error?: string }) => void
      ) => {
        const room = this.getClientRoom(client);
        if (!room || (room.phase !== 'playing' && room.phase !== 'tribute')) {
          return ack?.({ ok: false, error: '当前阶段无需托管' });
        }
        const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
        if (!seat) return ack?.({ ok: false, error: '您未入座' });

        seat.isManaged = Boolean(payload?.managed);
        room.lastActivityAt = Date.now();
        this.broadcastRoomState(room);
        this.scheduleBotIfNeeded(room);
        ack?.({ ok: true, managed: seat.isManaged });
      }
    );

    socket.on(
      'game:tributeAction',
      (
        payload: { cardId: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const room = this.getClientRoom(client);
        if (!room || room.phase !== 'tribute' || !room.tribute) {
          return ack?.({ ok: false, error: '当前不在进贡/还贡阶段' });
        }
        const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
        if (!seat) return ack?.({ ok: false, error: '您未入座' });

        if (seat.isManaged) {
          seat.isManaged = false;
        }
        const res = this.handleTributeCard(room, seat.seatIndex, payload.cardId);
        ack?.(res);
      }
    );

    socket.on(
      'chat:quick',
      (payload: { text?: string; voiceKey?: string; mood?: ChatBubble['mood'] }) => {
        const room = this.getClientRoom(client);
        if (!room) return;
        const text = String(payload?.text || '').trim().slice(0, 40);
        if (!text) return;
        const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
        if (!seat) return;

        // Gentle 1.1s per-seat cooldown so funny audio never gets spammed over itself
        const now = Date.now();
        const prevFromSeat = [...room.recentChats]
          .reverse()
          .find((c) => c.seatIndex === seat.seatIndex);
        if (prevFromSeat && now - prevFromSeat.timestamp < 1100) {
          return;
        }

        const rawKey = typeof payload?.voiceKey === 'string' ? payload.voiceKey.trim() : '';
        const voiceKey = /^chat_[a-z_]{2,24}$/.test(rawKey) ? rawKey : undefined;
        const validMoods = new Set(['tease', 'hype', 'cry', 'coop']);
        const mood = payload?.mood && validMoods.has(payload.mood) ? payload.mood : undefined;

        const bubble: ChatBubble = {
          id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
          seatIndex: seat.seatIndex,
          senderName: seat.name,
          text,
          voiceKey,
          mood,
          timestamp: now,
        };
        room.recentChats = [...room.recentChats.slice(-11), bubble];
        room.lastActivityAt = now;
        this.broadcastRoomState(room);
      }
    );

    socket.on('disconnect', () => {
      const room = this.getClientRoom(client);
      if (room) {
        room.spectators.delete(client.playerId);
        const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
        if (seat) {
          if (room.phase === 'seating') {
            // Free the seat cleanly in seating lobby
            seat.occupiedBy = 'empty';
            seat.playerId = null;
            seat.name = '';
            seat.connected = false;
            seat.isHost = false;
            this.ensureHost(room);
          } else {
            // Mark disconnected during active game so player can reconnect seamlessly
            seat.connected = false;
          }
        }
        this.broadcastRoomState(room);
        this.broadcastLobbyList();
      }
      this.clients.delete(socket.id);
    });
  }

  private makeBotName(diff: BotDifficulty, seatIndex: SeatIndex): string {
    const names = BOT_NAMES[diff];
    return `${names[seatIndex % names.length]} (${BOT_DIFFICULTY_LABELS[diff].short}AI)`;
  }

  private getClientRoom(client: ConnectedClient): InternalRoom | null {
    if (!client.roomId) return null;
    return this.rooms.get(client.roomId) ?? null;
  }

  private leaveCurrentRoom(socket: Socket, client: ConnectedClient) {
    const room = this.getClientRoom(client);
    if (!room) return;

    socket.leave(room.roomId);
    room.spectators.delete(client.playerId);

    const seat = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === client.playerId);
    if (seat) {
      if (room.phase === 'seating') {
        seat.occupiedBy = 'empty';
        seat.playerId = null;
        seat.name = '';
        seat.connected = false;
        seat.isHost = false;
      } else {
        // Convert vacated mid-game seat into a bot so the game never stalls for remaining LAN friends!
        seat.occupiedBy = 'bot';
        seat.playerId = `bot_${room.roomId}_${seat.seatIndex}`;
        seat.name = this.makeBotName(seat.botDifficulty, seat.seatIndex);
        seat.connected = true;
        seat.isHost = false;
      }
      this.ensureHost(room);
    }

    client.roomId = null;

    // If room has no connected humans and no spectators left, remove if in seating phase
    const anyHuman = room.seats.some((s) => s.occupiedBy === 'human' && s.connected) || room.spectators.size > 0;
    if (!anyHuman && room.phase === 'seating') {
      this.clearBotTimer(room);
      this.rooms.delete(room.roomId);
    } else {
      this.broadcastRoomState(room);
      if (room.phase === 'playing' || room.phase === 'tribute') {
        this.scheduleBotIfNeeded(room);
      }
    }
    this.broadcastLobbyList();
  }

  private ensureHost(room: InternalRoom) {
    const hasHost = room.seats.some((s) => s.occupiedBy === 'human' && s.isHost);
    if (!hasHost) {
      const firstHuman = room.seats.find((s) => s.occupiedBy === 'human');
      if (firstHuman) firstHuman.isHost = true;
    }
  }

  private clearBotTimer(room: InternalRoom) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  private startNewRound(room: InternalRoom) {
    this.clearBotTimer(room);
    room.roundNumber += 1;
    room.currentLevelRank = room.teamLevels[room.bankerTeam];
    room.lastCombo = null;
    room.lastComboSeat = null;
    room.passCountSinceLastPlay = 0;
    room.finishOrder = [];
    room.jiefengNotice = null;
    room.tribute = null;
    room.lastRoundResult = null;
    room.playedCards = [];
    room.trickHistory = [];
    room.lastActivityAt = Date.now();

    const deck = shuffleCards(createGuandanDeck());
    for (let i = 0; i < 4; i++) {
      const seatIdx = i as SeatIndex;
      const dealt = sortHand(deck.slice(i * 27, (i + 1) * 27), room.currentLevelRank, 'rank');
      room.hands[seatIdx] = dealt;
      room.seats[seatIdx].cardCount = dealt.length;
      room.seats[seatIdx].finishedOrder = null;
      room.seats[seatIdx].lastAction = null;
    }

    // Check Tribute phase if enabled and this is round >= 2 with prior finish order
    if (room.settings.enableTribute && room.roundNumber > 1 && room.lastRoundFinishOrder.length === 4) {
      const tributeSetup = this.setupTributePhase(room);
      if (tributeSetup) {
        room.phase = 'tribute';
        room.tribute = tributeSetup;
        this.broadcastRoomState(room);
        this.broadcastLobbyList();
        this.scheduleBotIfNeeded(room);
        return;
      }
    }

    // Otherwise start playing immediately
    const starter: SeatIndex =
      room.lastRoundFinishOrder.length === 4
        ? room.lastRoundFinishOrder[0]
        : ((Math.floor(Math.random() * 4)) as SeatIndex);

    room.phase = 'playing';
    room.currentTurn = starter;
    room.trickLeader = starter;
    this.broadcastRoomState(room);
    this.broadcastLobbyList();
    this.scheduleBotIfNeeded(room);
  }

  private setupTributePhase(room: InternalRoom): TributeState | null {
    const [first, second, third, fourth] = room.lastRoundFinishOrder;
    const isDoubleDown = getSeatTeam(first) === getSeatTeam(second);

    // Check 抗贡 (Resist Tribute):
    // Double down: losing team (third + fourth) has 2 Big Jokers total
    // Single down: fourth seat alone has 2 Big Jokers
    const countBigJokers = (seat: SeatIndex) =>
      room.hands[seat].filter((c) => c.suit === 'joker' && c.rank === 16).length;

    if (isDoubleDown) {
      const losingBigJokers = countBigJokers(third) + countBigJokers(fourth);
      if (losingBigJokers >= 2) {
        const losingTeam = getSeatTeam(fourth);
        // Resisted! First seat leads directly after brief notice
        room.seats[third].lastAction = { type: 'resist_tribute', text: '抗贡成功！', timestamp: Date.now() };
        room.seats[fourth].lastAction = { type: 'resist_tribute', text: '抗贡成功！', timestamp: Date.now() };
        // Start play after 2.2s notice
        room.tribute = {
          resisted: true,
          resistedByTeam: losingTeam,
          requirements: [],
          message: `${losingTeam === 'red' ? '红队' : '蓝队'}手握双大王，抗贡成功！由头游先出牌。`,
        };
        room.botTimer = setTimeout(() => {
          room.tribute = null;
          room.phase = 'playing';
          room.currentTurn = first;
          room.trickLeader = first;
          for (const s of room.seats) s.lastAction = null;
          this.broadcastRoomState(room);
          this.scheduleBotIfNeeded(room);
        }, 2200);
        return room.tribute;
      }

      // Double tribute: third -> second, fourth -> first (or sorted by tribute card power)
      const reqs: TributeRequirement[] = [
        { fromSeat: fourth, toSeat: first, status: 'waiting_tribute' },
        { fromSeat: third, toSeat: second, status: 'waiting_tribute' },
      ];
      return {
        resisted: false,
        requirements: reqs,
        message: '上局双下！末游与三游请向头游与二游进贡最大非逢人配牌。',
      };
    } else {
      // Single tribute: fourth -> first
      if (countBigJokers(fourth) >= 2) {
        const losingTeam = getSeatTeam(fourth);
        room.seats[fourth].lastAction = { type: 'resist_tribute', text: '抗贡成功！', timestamp: Date.now() };
        room.tribute = {
          resisted: true,
          resistedByTeam: losingTeam,
          requirements: [],
          message: `${room.seats[fourth].name}手握双大王，抗贡成功！由头游先出牌。`,
        };
        room.botTimer = setTimeout(() => {
          room.tribute = null;
          room.phase = 'playing';
          room.currentTurn = first;
          room.trickLeader = first;
          for (const s of room.seats) s.lastAction = null;
          this.broadcastRoomState(room);
          this.scheduleBotIfNeeded(room);
        }, 2200);
        return room.tribute;
      }

      return {
        resisted: false,
        requirements: [{ fromSeat: fourth, toSeat: first, status: 'waiting_tribute' }],
        message: `请末游 ${room.seats[fourth].name} 向头游 ${room.seats[first].name} 进贡一张最大非逢人配牌。`,
      };
    }
  }

  private handleTributeCard(
    room: InternalRoom,
    seatIndex: SeatIndex,
    cardId: string
  ): { ok: boolean; error?: string } {
    if (!room.tribute || room.tribute.resisted) return { ok: false, error: '当前无需进贡' };

    // 1. Check if this seat owes a tribute card
    const tributeReq = room.tribute.requirements.find(
      (r) => r.fromSeat === seatIndex && r.status === 'waiting_tribute'
    );
    if (tributeReq) {
      const hand = room.hands[seatIndex];
      const eligible = getEligibleTributeCardIds(hand, room.currentLevelRank);
      if (!eligible.includes(cardId)) {
        return { ok: false, error: '进贡必须选择手中最大的非逢人配牌' };
      }
      const card = hand.find((c) => c.id === cardId)!;
      room.hands[seatIndex] = hand.filter((c) => c.id !== cardId);
      tributeReq.tributeCard = card;
      tributeReq.status = 'waiting_return';
      room.seats[seatIndex].cardCount = room.hands[seatIndex].length;
      room.seats[seatIndex].lastAction = {
        type: 'tribute',
        text: `进贡 ${formatRankLabel(card.rank)}`,
        timestamp: Date.now(),
      };

      // If all tributes are submitted in double-tribute, assign bigger tribute card to First seat!
      const allTributed = room.tribute.requirements.every((r) => r.tributeCard !== undefined);
      if (allTributed) {
        if (room.tribute.requirements.length === 2) {
          const [r0, r1] = room.tribute.requirements;
          const p0 = getCardPower(r0.tributeCard!, room.currentLevelRank);
          const p1 = getCardPower(r1.tributeCard!, room.currentLevelRank);
          // r0.toSeat is First, r1.toSeat is Second. Ensure First receives the bigger card.
          if (p1 > p0) {
            const tmpTo = r0.toSeat;
            r0.toSeat = r1.toSeat;
            r1.toSeat = tmpTo;
          }
        }
        // Deliver tribute cards to recipients' hands
        for (const r of room.tribute.requirements) {
          if (r.tributeCard) {
            room.hands[r.toSeat] = sortHand(
              [...room.hands[r.toSeat], r.tributeCard],
              room.currentLevelRank,
              'rank'
            );
            room.seats[r.toSeat].cardCount = room.hands[r.toSeat].length;
          }
        }
        room.tribute.message = '进贡完成！请收贡方各还贡一张点数 ≤ 10 的牌。';
      }

      this.broadcastRoomState(room);
      this.scheduleBotIfNeeded(room);
      return { ok: true };
    }

    // 2. Check if this seat owes a return tribute card (only after all tributes are delivered)
    const allTributed = room.tribute.requirements.every((r) => r.tributeCard !== undefined);
    if (!allTributed) {
      return { ok: false, error: '请等待所有进贡牌提交后再还贡' };
    }

    const returnReq = room.tribute.requirements.find(
      (r) => r.toSeat === seatIndex && r.status === 'waiting_return'
    );
    if (returnReq) {
      const hand = room.hands[seatIndex];
      const eligible = getEligibleReturnCardIds(hand, room.currentLevelRank);
      if (!eligible.includes(cardId)) {
        return { ok: false, error: '还贡请选择一张 10 及以下的非逢人配牌' };
      }
      const card = hand.find((c) => c.id === cardId)!;
      room.hands[seatIndex] = hand.filter((c) => c.id !== cardId);
      room.hands[returnReq.fromSeat] = sortHand(
        [...room.hands[returnReq.fromSeat], card],
        room.currentLevelRank,
        'rank'
      );
      room.seats[seatIndex].cardCount = room.hands[seatIndex].length;
      room.seats[returnReq.fromSeat].cardCount = room.hands[returnReq.fromSeat].length;
      returnReq.returnCard = card;
      returnReq.status = 'done';

      room.seats[seatIndex].lastAction = {
        type: 'return_tribute',
        text: `还贡 ${formatRankLabel(card.rank)}`,
        timestamp: Date.now(),
      };

      // Check if all returns are done -> begin play!
      const allDone = room.tribute.requirements.every((r) => r.status === 'done');
      if (allDone) {
        // Starter is the player who paid the largest tribute card
        let starter = room.tribute.requirements[0].fromSeat;
        let maxP = -1;
        for (const r of room.tribute.requirements) {
          const p = getCardPower(r.tributeCard!, room.currentLevelRank);
          if (p > maxP) {
            maxP = p;
            starter = r.fromSeat;
          }
        }

        room.tribute.message = `还贡完成！由进贡大牌方 ${room.seats[starter].name} 率先出牌。`;
        this.broadcastRoomState(room);

        this.clearBotTimer(room);
        room.botTimer = setTimeout(() => {
          room.tribute = null;
          room.phase = 'playing';
          room.currentTurn = starter;
          room.trickLeader = starter;
          for (const s of room.seats) s.lastAction = null;
          this.broadcastRoomState(room);
          this.scheduleBotIfNeeded(room);
        }, 1200);
        return { ok: true };
      }

      this.broadcastRoomState(room);
      this.scheduleBotIfNeeded(room);
      return { ok: true };
    }

    return { ok: false, error: '当前无需您进行进贡或还贡操作' };
  }

  private executePlay(room: InternalRoom, seatIndex: SeatIndex, combo: HandCombo) {
    this.clearBotTimer(room);
    room.lastActivityAt = Date.now();
    room.jiefengNotice = null;

    // If starting a new trick, clear previous table action badges for clean visual state
    const isFreshTrick = room.lastCombo === null || room.lastComboSeat === seatIndex;
    if (isFreshTrick) {
      for (const s of room.seats) {
        s.lastAction = null;
      }
    }

    // Remove played cards from hand
    const playedIds = new Set(combo.cards.map((c) => c.id));
    room.hands[seatIndex] = room.hands[seatIndex].filter((c) => !playedIds.has(c.id));
    room.playedCards.push(...combo.cards);
    room.trickHistory.push({
      seat: seatIndex,
      type: 'play',
      comboType: combo.type,
      primaryRank: combo.primaryRank,
      bombTier: combo.bombTier,
      cardCount: combo.cards.length,
    });
    if (room.trickHistory.length > 48) room.trickHistory.shift();

    const seat = room.seats[seatIndex];
    seat.cardCount = room.hands[seatIndex].length;
    seat.lastAction = {
      type: 'play',
      combo,
      timestamp: Date.now(),
    };

    room.lastCombo = combo;
    room.lastComboSeat = seatIndex;
    room.trickLeader = seatIndex;
    room.passCountSinceLastPlay = 0;

    // Check if player just finished all cards
    if (seat.cardCount === 0 && seat.finishedOrder === null) {
      room.finishOrder.push(seatIndex);
      seat.finishedOrder = room.finishOrder.length;
    }

    // Check round end condition:
    // Ends when both members of one team have finished (1st & 2nd = 双下), OR when 3 players have finished.
    if (this.checkAndFinalizeRound(room)) {
      return;
    }

    // Advance turn to next active (unfinished) player counterclockwise (0 -> 1 -> 2 -> 3 -> 0)
    room.currentTurn = this.findNextActiveSeat(room, seatIndex);
    this.broadcastRoomState(room);
    this.scheduleBotIfNeeded(room);
  }

  private executePass(room: InternalRoom, seatIndex: SeatIndex) {
    this.clearBotTimer(room);
    room.lastActivityAt = Date.now();
    room.jiefengNotice = null;

    room.seats[seatIndex].lastAction = {
      type: 'pass',
      text: '不出',
      timestamp: Date.now(),
    };
    room.passCountSinceLastPlay += 1;
    room.trickHistory.push({ seat: seatIndex, type: 'pass' });
    if (room.trickHistory.length > 48) room.trickHistory.shift();

    // Determine how many OTHER active players exist besides lastComboSeat
    const activeSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
      (idx) => room.seats[idx].finishedOrder === null
    );
    const leaderFinished =
      room.lastComboSeat !== null && room.seats[room.lastComboSeat].finishedOrder !== null;

    const requiredPasses = leaderFinished ? activeSeats.length : activeSeats.length - 1;

    if (room.passCountSinceLastPlay >= requiredPasses) {
      // Trick is won!
      if (leaderFinished && room.lastComboSeat !== null) {
        // 接风 (Jiefeng)! The leader finished their hand and everyone else passed -> teammate leads!
        const teammate = getTeammateSeat(room.lastComboSeat);
        const nextLeader =
          room.seats[teammate].finishedOrder === null
            ? teammate
            : this.findNextActiveSeat(room, room.lastComboSeat);

        room.jiefengNotice = `${room.seats[nextLeader].name} 接风出牌！`;
        room.lastCombo = null;
        room.lastComboSeat = null;
        room.passCountSinceLastPlay = 0;
        room.trickLeader = nextLeader;
        room.currentTurn = nextLeader;
      } else {
        // Normal trick win: lastComboSeat leads fresh trick
        const nextLeader = room.lastComboSeat!;
        room.lastCombo = null;
        room.lastComboSeat = null;
        room.passCountSinceLastPlay = 0;
        room.trickLeader = nextLeader;
        room.currentTurn = nextLeader;
      }
    } else {
      room.currentTurn = this.findNextActiveSeat(room, seatIndex);
    }

    this.broadcastRoomState(room);
    this.scheduleBotIfNeeded(room);
  }

  private findNextActiveSeat(room: InternalRoom, fromSeat: SeatIndex): SeatIndex {
    for (let step = 1; step <= 4; step++) {
      const candidate = ((fromSeat + step) % 4) as SeatIndex;
      if (room.seats[candidate].finishedOrder === null) {
        return candidate;
      }
    }
    return fromSeat;
  }

  private checkAndFinalizeRound(room: InternalRoom): boolean {
    const redFinished = room.finishOrder.filter((s) => getSeatTeam(s) === 'red').length;
    const blueFinished = room.finishOrder.filter((s) => getSeatTeam(s) === 'blue').length;

    const isDone = redFinished === 2 || blueFinished === 2 || room.finishOrder.length >= 3;
    if (!isDone) return false;

    // Assign remaining players into finishOrder by remaining card count ascending
    const remaining = ([0, 1, 2, 3] as SeatIndex[])
      .filter((idx) => !room.finishOrder.includes(idx))
      .sort((a, b) => room.seats[a].cardCount - room.seats[b].cardCount);

    for (const r of remaining) {
      room.finishOrder.push(r);
      room.seats[r].finishedOrder = room.finishOrder.length;
    }

    const first = room.finishOrder[0];
    const winningTeam = getSeatTeam(first);
    const teammate = getTeammateSeat(first);
    const teammatePos = room.finishOrder.indexOf(teammate) + 1; // 2, 3, or 4

    let levelDelta = 1;
    let resultLabel = '保级 (+1级)';
    if (teammatePos === 2) {
      levelDelta = 3;
      resultLabel = '双下 (+3级)';
    } else if (teammatePos === 3) {
      levelDelta = 2;
      resultLabel = '单下 (+2级)';
    }

    const prevLevel = room.teamLevels[winningTeam];
    let matchWinner: TeamId | null = null;

    // Passing A (14) wins the match if teammate is not 4th (classic Guandan rule: 过A不能末游; or simplify if >= 14 and teammate <= 3)
    if (prevLevel >= 14 && teammatePos <= 3) {
      matchWinner = winningTeam;
    } else {
      room.teamLevels[winningTeam] = Math.min(14, prevLevel + levelDelta);
    }

    room.bankerTeam = winningTeam;
    room.lastRoundFinishOrder = [...room.finishOrder];
    room.currentTurn = null;
    room.phase = matchWinner ? 'match_over' : 'round_over';

    const roundResult: RoundResult = {
      roundNumber: room.roundNumber,
      finishOrder: [...room.finishOrder],
      winningTeam,
      resultLabel: matchWinner ? `成功过A，赢得整场胜利！` : resultLabel,
      levelDelta: matchWinner ? 0 : levelDelta,
      newLevels: { ...room.teamLevels },
      matchWinner,
    };

    room.lastRoundResult = roundResult;
    this.broadcastRoomState(room);
    this.broadcastLobbyList();
    return true;
  }

  private scheduleBotIfNeeded(room: InternalRoom) {
    this.clearBotTimer(room);

    const isAiControlled = (seat: SeatInfo) =>
      seat.occupiedBy === 'bot' || (seat.occupiedBy === 'human' && Boolean(seat.isManaged));

    if (room.phase === 'tribute' && room.tribute && !room.tribute.resisted) {
      // Find a bot or managed human that needs to tribute or return tribute
      const waitingTributeBot = room.tribute.requirements.find(
        (r) => r.status === 'waiting_tribute' && isAiControlled(room.seats[r.fromSeat])
      );
      if (waitingTributeBot) {
        room.botTimer = setTimeout(() => {
          const cardId = decideBotTributeCard(room.hands[waitingTributeBot.fromSeat], room.currentLevelRank);
          this.handleTributeCard(room, waitingTributeBot.fromSeat, cardId);
        }, 700);
        return;
      }

      const allTributed = room.tribute.requirements.every((r) => r.tributeCard !== undefined);
      if (allTributed) {
        const waitingReturnBot = room.tribute.requirements.find(
          (r) => r.status === 'waiting_return' && isAiControlled(room.seats[r.toSeat])
        );
        if (waitingReturnBot) {
          room.botTimer = setTimeout(() => {
            const seatInfo = room.seats[waitingReturnBot.toSeat];
            const aiDiff: BotDifficulty = seatInfo.occupiedBy === 'human' ? 'hard' : seatInfo.botDifficulty;
            const cardId = decideBotReturnCard(
              room.hands[waitingReturnBot.toSeat],
              room.currentLevelRank,
              aiDiff
            );
            this.handleTributeCard(room, waitingReturnBot.toSeat, cardId);
          }, 700);
        }
      }
      return;
    }

    if (room.phase !== 'playing' || room.currentTurn === null) return;

    const currentSeat = room.seats[room.currentTurn];
    if (!isAiControlled(currentSeat)) return;

    // Compute natural pacing delay so the previous player's voice callout & animation always finish cleanly!
    let newestActionTs = 0;
    let newestAction: SeatInfo['lastAction'] = null;
    let newestActionSeat: SeatIndex | null = null;
    for (const s of room.seats) {
      if (s.lastAction && s.lastAction.timestamp > newestActionTs) {
        newestActionTs = s.lastAction.timestamp;
        newestAction = s.lastAction;
        newestActionSeat = s.seatIndex;
      }
    }

    let delayMs = 1350;
    if (!newestAction) {
      // Fresh round lead after deal shimmer
      delayMs = 1600;
    } else if (
      room.finishOrder.length === 1 &&
      newestActionSeat !== null &&
      room.finishOrder[0] === newestActionSeat
    ) {
      // Let "不好意思，我先头游啦！" finish cleanly
      delayMs = 2300;
    } else if (room.jiefengNotice) {
      delayMs = 1750;
    } else if (newestAction.type === 'play' && newestAction.combo) {
      if (newestAction.combo.bombTier > 0) {
        // Let fiery bomb animation + explosion + voice finish completely
        delayMs = 1950;
      } else if (newestAction.combo.cards.length >= 3) {
        // Multi-card combos ("三带二", "三连对", "三个老K", "顺子")
        delayMs = 1450;
      } else {
        delayMs = 1300;
      }
    } else if (newestAction.type === 'pass') {
      delayMs = 1050;
    }

    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.currentTurn !== currentSeat.seatIndex) return;
      if (!isAiControlled(currentSeat)) return;

      const seatCardCounts: Record<SeatIndex, number> = {
        0: room.seats[0].cardCount,
        1: room.seats[1].cardCount,
        2: room.seats[2].cardCount,
        3: room.seats[3].cardCount,
      };
      const seatFinished: Record<SeatIndex, boolean> = {
        0: room.seats[0].finishedOrder !== null,
        1: room.seats[1].finishedOrder !== null,
        2: room.seats[2].finishedOrder !== null,
        3: room.seats[3].finishedOrder !== null,
      };

      const aiDifficulty: BotDifficulty =
        currentSeat.occupiedBy === 'human' ? 'hard' : currentSeat.botDifficulty;

      const chosen = decideBotPlay({
        seat: currentSeat.seatIndex,
        difficulty: aiDifficulty,
        hand: room.hands[currentSeat.seatIndex],
        levelRank: room.currentLevelRank,
        lastCombo: room.lastCombo,
        lastComboSeat: room.lastComboSeat,
        seatCardCounts,
        seatFinished,
        playedCards: room.playedCards,
        finishOrder: room.finishOrder,
        trickHistory: room.trickHistory,
      });

      if (chosen) {
        this.executePlay(room, currentSeat.seatIndex, chosen);
      } else {
        const isLeading = room.lastCombo === null || room.lastComboSeat === currentSeat.seatIndex;
        if (isLeading && room.hands[currentSeat.seatIndex].length > 0) {
          // Safety fallback: never pass when leading
          const fallbackCard = room.hands[currentSeat.seatIndex][room.hands[currentSeat.seatIndex].length - 1];
          const fallbackCombo = evaluateCombo([fallbackCard], room.currentLevelRank)!;
          this.executePlay(room, currentSeat.seatIndex, fallbackCombo);
        } else {
          this.executePass(room, currentSeat.seatIndex);
        }
      }
    }, delayMs);
  }

  private buildStateForPlayer(room: InternalRoom, playerId: string): PublicRoomState {
    const mySeatObj = room.seats.find((s) => s.occupiedBy === 'human' && s.playerId === playerId);
    const mySeat = mySeatObj ? mySeatObj.seatIndex : null;
    const myHand = mySeat !== null ? room.hands[mySeat] : [];

    // Show teammate's live hand once this player has finished all their own cards (classic Guandan rule)
    let teammateHand: Card[] = [];
    if (mySeat !== null && room.seats[mySeat].finishedOrder !== null) {
      const mateSeat = getTeammateSeat(mySeat);
      teammateHand = room.hands[mateSeat];
    }

    // Build 记牌器 (remaining cards held by all seats OTHER than mySeat)
    const remainingRankCounts: Record<number, number> = {};
    for (let r = 2; r <= 16; r++) remainingRankCounts[r] = 0;
    if (room.phase === 'playing' || room.phase === 'tribute') {
      for (const idx of [0, 1, 2, 3] as SeatIndex[]) {
        if (idx === mySeat) continue;
        for (const c of room.hands[idx]) {
          remainingRankCounts[c.rank] = (remainingRankCounts[c.rank] ?? 0) + 1;
        }
      }
    }

    return {
      roomId: room.roomId,
      roomName: room.roomName,
      phase: room.phase,
      roundNumber: room.roundNumber,
      settings: { ...room.settings },
      seats: [
        { ...room.seats[0] },
        { ...room.seats[1] },
        { ...room.seats[2] },
        { ...room.seats[3] },
      ],
      teamLevels: { ...room.teamLevels },
      bankerTeam: room.bankerTeam,
      currentLevelRank: room.currentLevelRank,
      currentTurn: room.currentTurn,
      trickLeader: room.trickLeader,
      lastCombo: room.lastCombo,
      lastComboSeat: room.lastComboSeat,
      passCountSinceLastPlay: room.passCountSinceLastPlay,
      finishOrder: [...room.finishOrder],
      jiefengNotice: room.jiefengNotice,
      tribute: room.tribute,
      lastRoundResult: room.lastRoundResult,
      mySeat,
      myHand,
      teammateHand,
      remainingRankCounts,
      spectatorCount: room.spectators.size,
      recentChats: room.recentChats,
      playedCardCount: room.playedCards.length,
    };
  }

  private broadcastRoomState(room: InternalRoom) {
    const socketsInRoom = this.io.sockets.adapter.rooms.get(room.roomId);
    if (!socketsInRoom) return;
    for (const socketId of socketsInRoom) {
      const client = this.clients.get(socketId);
      if (!client) continue;
      const sock = this.io.sockets.sockets.get(socketId);
      if (sock) {
        sock.emit('room:state', this.buildStateForPlayer(room, client.playerId));
      }
    }
  }

  private broadcastLobbyList() {
    this.io.emit('lobby:list', this.getRoomSummaries());
  }
}
