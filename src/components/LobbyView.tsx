import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  DoorOpen,
  Music,
  Plus,
  RefreshCw,
  Users,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import {
  BOT_DIFFICULTY_LABELS,
  BotDifficulty,
  LanInfo,
  RoomSummary,
  formatRankLabel,
} from '../shared/types.ts';
import { soundEngine } from '../client/sound.ts';

const TABLE_FELT_IMAGE = '/src/assets/images/guandan_table_felt_1797678506981.jpg';

interface LobbyViewProps {
  playerName: string;
  onChangePlayerName: (name: string) => void;
  rooms: RoomSummary[];
  lanInfo: LanInfo | null;
  connected: boolean;
  errorMessage: string | null;
  onCreateRoom: (opts: {
    roomName: string;
    botDifficulty: BotDifficulty;
    enableTribute: boolean;
    startingLevel: number;
  }) => void;
  onJoinRoom: (roomId: string) => void;
  onRefreshRooms: () => void;
  onOpenRules: () => void;
}

const DIFFICULTIES: BotDifficulty[] = ['easy', 'medium', 'hard'];
const START_LEVELS = [2, 5, 10, 14];

export const LobbyView: React.FC<LobbyViewProps> = ({
  playerName,
  onChangePlayerName,
  rooms,
  lanInfo,
  connected,
  errorMessage,
  onCreateRoom,
  onJoinRoom,
  onRefreshRooms,
  onOpenRules,
}) => {
  const [roomName, setRoomName] = useState('');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('medium');
  const [enableTribute, setEnableTribute] = useState(true);
  const [startingLevel, setStartingLevel] = useState(2);
  const [joinCode, setJoinCode] = useState('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [audioMix, setAudioMix] = useState(() => soundEngine.getMixState());
  const bgmOn = audioMix.bgmEnabled;
  const sfxOn = audioMix.sfxEnabled || audioMix.voiceEnabled;

  const shareUrls = (() => {
    const set = new Set<string>();
    if (typeof window !== 'undefined') {
      set.add(window.location.origin);
    }
    if (lanInfo?.urls) {
      for (const u of lanInfo.urls) set.add(u);
    }
    return Array.from(set);
  })();

  const handleCopy = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedUrl(text);
    setTimeout(() => setCopiedUrl((cur) => (cur === text ? null : cur)), 1800);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.unlockAudio();
    onCreateRoom({
      roomName: roomName.trim() || `${playerName || '牌友'}的掼蛋桌`,
      botDifficulty,
      enableTribute,
      startingLevel,
    });
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    soundEngine.unlockAudio();
    onJoinRoom(joinCode.trim());
  };

  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col bg-[#0b1713] text-[#f5f1e8]">
      <div className="fixed inset-0 pointer-events-none z-0">
        <img
          src={TABLE_FELT_IMAGE}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-35"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b1713]/92 via-[#0d221b]/82 to-[#091310]/96" />
      </div>

      {/* Top Bar */}
      <header className="relative z-10 w-full border-b border-amber-200/10 bg-[#0b1713]/80 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto safe-px py-3 flex items-center justify-between gap-3">
          <div className="text-lg sm:text-xl font-display font-bold tracking-wide text-amber-100 whitespace-nowrap shrink-0">
            局域网掼蛋牌社
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAudioMix(soundEngine.toggleBgm())}
              className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap ${
                bgmOn
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                  : 'bg-white/5 border-white/10 text-stone-400'
              }`}
              title={bgmOn ? '关闭背景音乐' : '开启背景音乐'}
            >
              <Music className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{bgmOn ? '音乐开' : '音乐关'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAudioMix(soundEngine.toggleSfx())}
              className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap ${
                sfxOn
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-white/5 border-white/10 text-stone-400'
              }`}
              title={sfxOn ? '关闭语音和音效' : '开启语音和音效'}
            >
              {sfxOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{sfxOn ? '声音开' : '声音关'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              className="px-2.5 py-1.5 rounded-lg text-xs text-stone-200 hover:text-white border border-white/12 hover:bg-white/8 transition-colors cursor-pointer whitespace-nowrap"
            >
              规则
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.unlockAudio();
                onCreateRoom({
                  roomName: `${playerName || '牌友'}的牌桌`,
                  botDifficulty,
                  enableTribute,
                  startingLevel,
                });
              }}
              className="px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-amber-500 text-[#1b1206] hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              快速建桌
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto safe-px py-5 sm:py-8 flex flex-col gap-5 sm:gap-7 pb-10">
        {/* Intro + Nickname */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-[#faf6ee] tracking-tight text-balance">
              四方落座，对家搭档，局域网随时开局
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-stone-300 leading-relaxed">
              手机横竖屏皆已适配 · 支持自动/手动理牌、古风配乐与多档机器人补位。
            </p>
          </div>

          <div className="w-full sm:w-56 shrink-0">
            <label htmlFor="player-name-input" className="block text-xs text-stone-400 mb-1">
              我的牌桌昵称
            </label>
            <input
              id="player-name-input"
              type="text"
              value={playerName}
              maxLength={14}
              onChange={(e) => onChangePlayerName(e.target.value)}
              placeholder="输入您的昵称"
              className="w-full px-3 py-2 rounded-lg bg-[#12221c] border border-amber-200/20 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {errorMessage && (
          <div className="px-4 py-3 rounded-lg bg-red-950/70 border border-red-400/40 text-red-200 text-sm">
            {errorMessage}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-7 items-start">
          {/* Active Rooms First on Mobile so joining friend's room is instant! */}
          <div className="lg:col-span-7 lg:order-2 space-y-5">
            <section className="p-4 sm:p-6 rounded-xl bg-[#111d18]/92 border border-white/10 shadow-xl">
              <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-white/10">
                <div>
                  <h2 className="text-base sm:text-lg font-display font-bold text-amber-100">
                    局域网在线牌桌
                  </h2>
                  <p className="text-xs text-stone-400 mt-0.5">
                    同一 Wi-Fi 下的房间实时同步，点击直接进入选座
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRefreshRooms}
                  className="px-3 py-1.5 rounded-lg text-xs text-stone-300 hover:text-white bg-white/6 hover:bg-white/10 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  刷新
                </button>
              </div>

              {rooms.length === 0 ? (
                <div className="py-8 sm:py-10 text-center space-y-1.5">
                  <Users className="w-7 h-7 text-stone-500 mx-auto" />
                  <p className="text-sm text-stone-300">当前暂无活跃牌桌</p>
                  <p className="text-xs text-stone-500">点击下方「创建房间」开一桌，好友刷新即可加入</p>
                </div>
              ) : (
                <div className="divide-y divide-white/8 mt-1">
                  {rooms.map((r) => {
                    const isSeating = r.phase === 'seating';
                    return (
                      <div
                        key={r.roomId}
                        className="py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num text-sm font-bold text-amber-300">
                              #{r.roomId}
                            </span>
                            <span className="text-sm sm:text-base font-semibold text-white truncate">
                              {r.roomName}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-400">
                            <span>{isSeating ? '选座中' : '对战中'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num text-stone-300">真人 {r.humanCount}/4</span>
                            <span aria-hidden="true">·</span>
                            <span>打 {formatRankLabel(r.currentLevelRank)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{BOT_DIFFICULTY_LABELS[r.defaultBotDifficulty].short}AI</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlockAudio();
                            onJoinRoom(r.roomId);
                          }}
                          className={[
                            'px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
                            isSeating
                              ? 'bg-amber-500 hover:bg-amber-400 text-[#1b1206] font-semibold'
                              : 'bg-white/10 hover:bg-white/15 text-stone-100',
                          ].join(' ')}
                        >
                          {isSeating ? '加入选座' : '观战/接管'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Join by Room Code */}
            <form
              onSubmit={handleJoinSubmit}
              className="p-4 sm:p-5 rounded-xl bg-[#111d18]/92 border border-white/10 space-y-2.5"
            >
              <h3 className="text-sm font-semibold text-stone-200">输入 4 位房间号加入</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="例如 4821"
                  className="flex-1 px-3.5 py-2 rounded-lg bg-[#0b1511] border border-white/12 text-sm font-mono-num tracking-wider text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={!connected || !joinCode.trim()}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-sm font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <DoorOpen className="w-4 h-4" />
                  加入
                </button>
              </div>
            </form>

            {/* LAN Address */}
            <section className="p-4 sm:p-5 rounded-xl bg-[#111d18]/85 border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-stone-200">
                  <Wifi className="w-4 h-4 text-emerald-400" />
                  <span>局域网访问地址</span>
                </div>
                <span className="text-xs text-stone-400">
                  {connected ? '联机已连接' : '连接中...'}
                </span>
              </div>
              <div className="space-y-1.5">
                {shareUrls.map((url) => (
                  <div
                    key={url}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0b1511] border border-white/10"
                  >
                    <code className="text-xs font-mono-num text-amber-200 truncate">{url}</code>
                    <button
                      type="button"
                      onClick={() => handleCopy(url)}
                      className="px-2 py-1 rounded text-xs text-stone-300 hover:text-white hover:bg-white/10 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedUrl === url ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          复制
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Create Room Form */}
          <div className="lg:col-span-5 lg:order-1">
            <form
              onSubmit={handleCreateSubmit}
              className="p-4 sm:p-6 rounded-xl bg-[#111d18]/92 border border-amber-300/15 shadow-xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base sm:text-lg font-display font-bold text-amber-100">创建新牌桌</h2>
                <span className="text-xs text-stone-400">2副牌 · 含逢人配</span>
              </div>

              <div>
                <label htmlFor="room-name" className="block text-xs text-stone-400 mb-1">
                  房间名称（选填）
                </label>
                <input
                  id="room-name"
                  type="text"
                  value={roomName}
                  maxLength={18}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={`${playerName || '牌友'}的掼蛋桌`}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b1511] border border-white/12 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-stone-400">默认机器人级别</span>
                  <span className="text-[11px] text-amber-300/90">
                    {BOT_DIFFICULTY_LABELS[botDifficulty].desc}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#0b1511] border border-white/10">
                  {DIFFICULTIES.map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() => setBotDifficulty(diff)}
                      className={[
                        'py-2 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                        botDifficulty === diff
                          ? 'bg-amber-500 text-[#1b1206] font-semibold'
                          : 'text-stone-300 hover:text-white hover:bg-white/5',
                      ].join(' ')}
                    >
                      {BOT_DIFFICULTY_LABELS[diff].short}AI
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs text-stone-400 mb-1">起始级牌</span>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#0b1511] border border-white/10">
                    {START_LEVELS.map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setStartingLevel(lvl)}
                        className={[
                          'py-1.5 rounded text-xs font-mono-num font-semibold transition-colors cursor-pointer',
                          startingLevel === lvl
                            ? 'bg-emerald-700 text-white'
                            : 'text-stone-400 hover:text-white',
                        ].join(' ')}
                      >
                        {formatRankLabel(lvl)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs text-stone-400 mb-1">进贡 / 还贡</span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0b1511] border border-white/10">
                    <button
                      type="button"
                      onClick={() => setEnableTribute(true)}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer transition-colors ${
                        enableTribute ? 'bg-emerald-700 text-white' : 'text-stone-400 hover:text-white'
                      }`}
                    >
                      开启
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnableTribute(false)}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer transition-colors ${
                        !enableTribute ? 'bg-emerald-700 text-white' : 'text-stone-400 hover:text-white'
                      }`}
                    >
                      关闭
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={!connected}
                className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#1b1206] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                创建房间并进入选座
              </button>

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={onOpenRules}
                  className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  查看掼蛋完整规则
                </button>
              </div>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
};
