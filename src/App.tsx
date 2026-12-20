/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  BotDifficulty,
  ChatMood,
  LanInfo,
  PublicRoomState,
  RoomSummary,
  SeatIndex,
} from './shared/types.ts';
import { LobbyView } from './components/LobbyView.tsx';
import { GameTableView } from './components/GameTableView.tsx';
import { RulesModal } from './components/RulesModal.tsx';

function getOrCreatePlayerId(): string {
  try {
    const saved = localStorage.getItem('guandan_player_id');
    if (saved && saved.length >= 6) return saved;
    const created = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem('guandan_player_id', created);
    return created;
  } catch {
    return `u_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getInitialPlayerName(): string {
  try {
    const saved = localStorage.getItem('guandan_player_name');
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore
  }
  const suffix = Math.floor(100 + Math.random() * 900);
  return `牌友${suffix}`;
}

export default function App() {
  const [playerId] = useState<string>(() => getOrCreatePlayerId());
  const [playerName, setPlayerName] = useState<string>(() => getInitialPlayerName());
  const [connected, setConnected] = useState(false);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [roomState, setRoomState] = useState<PublicRoomState | null>(null);
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;

  const showError = (msg: string) => {
    setErrorMessage(msg);
    setTimeout(() => {
      setErrorMessage((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  // Fetch server LAN IPv4 addresses for easy LAN sharing
  useEffect(() => {
    fetch('/api/lan-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: LanInfo | null) => {
        if (data) setLanInfo(data);
      })
      .catch(() => {});
  }, []);

  // Connect Socket.IO client
  useEffect(() => {
    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
    });
    socketRef.current = socket;

    const urlParams = new URLSearchParams(window.location.search);
    const initialRoomParam = urlParams.get('room');

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('player:identify', {
        playerId,
        name: playerNameRef.current,
      });

      // Rejoin room from URL parameter if present on first connect
      if (initialRoomParam && !roomState) {
        socket.emit('room:join', { roomId: initialRoomParam }, (res: { ok: boolean; error?: string }) => {
          if (!res?.ok && res?.error) {
            showError(res.error);
          }
        });
      }
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('lobby:list', (list: RoomSummary[]) => {
      setRooms(list);
    });

    socket.on('room:state', (state: PublicRoomState) => {
      setRoomState(state);
      // Sync URL query param smoothly without reloading
      const url = new URL(window.location.href);
      if (url.searchParams.get('room') !== state.roomId) {
        url.searchParams.set('room', state.roomId);
        window.history.replaceState({}, '', url.toString());
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [playerId]);

  const handleChangePlayerName = (name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem('guandan_player_name', name);
    } catch {
      // ignore
    }
    socketRef.current?.emit('player:identify', { playerId, name });
  };

  const handleCreateRoom = (opts: {
    roomName: string;
    botDifficulty: BotDifficulty;
    enableTribute: boolean;
    startingLevel: number;
  }) => {
    socketRef.current?.emit('player:identify', { playerId, name: playerName.trim() || '牌友' });
    socketRef.current?.emit('room:create', opts, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok) showError(res?.error || '创建房间失败');
    });
  };

  const handleJoinRoom = (roomId: string) => {
    socketRef.current?.emit('player:identify', { playerId, name: playerName.trim() || '牌友' });
    socketRef.current?.emit('room:join', { roomId }, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok) showError(res?.error || '加入房间失败');
    });
  };

  const handleLeaveRoom = () => {
    socketRef.current?.emit('room:leave');
    setRoomState(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  };

  const handleSit = (seatIndex: SeatIndex) => {
    socketRef.current?.emit('seat:sit', { seatIndex }, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) showError(res.error);
    });
  };

  const handleStand = () => {
    socketRef.current?.emit('seat:stand');
  };

  const handleSetBotDifficulty = (opts: {
    seatIndex?: SeatIndex;
    difficulty: BotDifficulty;
    applyAll?: boolean;
  }) => {
    socketRef.current?.emit('seat:setBotDifficulty', opts);
  };

  const handleUpdateSettings = (opts: {
    enableTribute?: boolean;
    startingLevel?: number;
    defaultBotDifficulty?: BotDifficulty;
  }) => {
    socketRef.current?.emit('room:updateSettings', opts);
  };

  const handleStartGame = () => {
    socketRef.current?.emit('game:start', (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) showError(res.error);
    });
  };

  const handleReturnToSeating = () => {
    socketRef.current?.emit('game:returnToSeating');
  };

  const handlePlayCards = (cardIds: string[]) => {
    socketRef.current?.emit('game:play', { cardIds }, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) showError(res.error);
    });
  };

  const handlePass = () => {
    socketRef.current?.emit('game:pass', (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) showError(res.error);
    });
  };

  const handleTributeAction = (cardId: string) => {
    socketRef.current?.emit('game:tributeAction', { cardId }, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) showError(res.error);
    });
  };

  const handleQuickChat = (payload: { text: string; voiceKey?: string; mood?: ChatMood }) => {
    socketRef.current?.emit('chat:quick', payload);
  };

  const handleSetManaged = (managed: boolean) => {
    socketRef.current?.emit('game:setManaged', { managed }, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) showError(res.error);
    });
  };

  return (
    <>
      {roomState ? (
        <GameTableView
          state={roomState}
          lanInfo={lanInfo}
          toastError={errorMessage}
          onSit={handleSit}
          onStand={handleStand}
          onSetBotDifficulty={handleSetBotDifficulty}
          onUpdateSettings={handleUpdateSettings}
          onStartGame={handleStartGame}
          onReturnToSeating={handleReturnToSeating}
          onPlayCards={handlePlayCards}
          onPass={handlePass}
          onTributeAction={handleTributeAction}
          onQuickChat={handleQuickChat}
          onSetManaged={handleSetManaged}
          onLeaveRoom={handleLeaveRoom}
          onOpenRules={() => setRulesOpen(true)}
        />
      ) : (
        <LobbyView
          playerName={playerName}
          onChangePlayerName={handleChangePlayerName}
          rooms={rooms}
          lanInfo={lanInfo}
          connected={connected}
          errorMessage={errorMessage}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onRefreshRooms={() => socketRef.current?.emit('lobby:refresh')}
          onOpenRules={() => setRulesOpen(true)}
        />
      )}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </>
  );
}
