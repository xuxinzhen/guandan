const { soundEngine, VOICE_PACKS } = require('../../utils/sound.js');
const user = require('../../utils/user.js');
const invite = require('../../utils/invite.js');
const room = require('../../utils/room.js');
const avatar = require('../../utils/avatar.js');
const ui = require('../../utils/ui.js');
const version = require('../../utils/version.js');

const DIFFICULTIES = ['easy', 'medium', 'hard'];
const DIFF_META = {
  easy: { short: '初级', name: '初级机器人', desc: '出牌随性，适合休闲练手' },
  medium: { short: '中级', name: '中级机器人', desc: '注重牌型组合，具备基础配合意识' },
  hard: { short: '大师', name: '高级机器人', desc: '精算逢人配与炸弹时机，主动送牌顶牌' },
};
const LEVEL_OPTIONS = [
  { value: 2, label: '2' },
  { value: 5, label: '5' },
  { value: 10, label: '10' },
  { value: 14, label: 'A' },
];

// 四个座位：0 南 / 1 东 / 2 北 / 3 西；南、北为红队，东、西为蓝队
const SEAT_META = [
  { index: 0, compass: '南', team: 'red', teamLabel: '红队', posClass: 'seat-south' },
  { index: 1, compass: '东', team: 'blue', teamLabel: '蓝队', posClass: 'seat-east' },
  { index: 2, compass: '北', team: 'red', teamLabel: '红队', posClass: 'seat-north' },
  { index: 3, compass: '西', team: 'blue', teamLabel: '蓝队', posClass: 'seat-west' },
];

function normalizeSeat(value) {
  const n = Number(value);
  return n === 1 || n === 2 || n === 3 ? n : 0;
}

/**
 * 生成首页四人桌座位视图：
 * - members 为云端牌桌的真实入座成员（seat_ index / name / ownerId）；
 * - 其余空位显示「AI 补位」，由 AI 在开局后自动补位。
 */
function buildSeatBoard(mySeat, nickName, difficulty, members, myAvatar) {
  const me = normalizeSeat(mySeat);
  const myTeam = SEAT_META[me].team;
  const diffShort = (DIFF_META[difficulty] || DIFF_META.medium).short;
  const name = String(nickName || '我').slice(0, 6);
  const bySeat = {};
  (Array.isArray(members) ? members : []).forEach((m) => {
    if (m && m.seatIndex >= 0 && m.seatIndex <= 3) bySeat[m.seatIndex] = m;
  });
  return SEAT_META.map((s) => {
    const isMe = s.index === me;
    const isAlly = !isMe && s.team === myTeam;
    const member = bySeat[s.index] || null;
    let occupant = 'AI 补位';
    let occupantClass = 'seat-occupant-ai';
    let subLabel = `${s.teamLabel} · ${diffShort}AI`;
    let seatAvatar = '';
    let seatGlyph = 'AI';
    let isBot = true;
    if (isMe) {
      occupant = name;
      occupantClass = 'seat-occupant-me';
      subLabel = `${s.teamLabel} · 已入座`;
      seatAvatar = typeof myAvatar === 'string' ? myAvatar : '';
      seatGlyph = name.slice(0, 1) || '我';
      isBot = false;
    } else if (member) {
      occupant = String(member.name || '牌友').slice(0, 6);
      occupantClass = 'seat-occupant-friend';
      subLabel = `${s.teamLabel} · 好友`;
      seatAvatar = typeof member.avatar === 'string' ? member.avatar : '';
      seatGlyph = occupant.slice(0, 1) || '友';
      isBot = false;
    }
    return {
      index: s.index,
      compass: s.compass,
      posClass: s.posClass,
      teamClass: s.team === 'red' ? 'seat-team-red' : 'seat-team-blue',
      isMe,
      isBot,
      avatar: seatAvatar,
      glyph: seatGlyph,
      taken: Boolean(member) && !isMe,
      occupied: isMe || Boolean(member),
      roleLabel: isMe ? '我' : isAlly ? '队友' : '对手',
      roleClass: isMe ? 'seat-role-me' : isAlly ? 'seat-role-ally' : 'seat-role-rival',
      occupant,
      occupantClass,
      subLabel,
    };
  });
}

function readOption(key, fallback) {
  try {
    const v = wx.getStorageSync(key);
    if (v === '' || v === undefined || v === null) return fallback;
    return v;
  } catch (e) {
    return fallback;
  }
}

function save(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {}
}

function readStats() {
  const stats = readOption('guandan_stats', null);
  if (stats && typeof stats === 'object') {
    return {
      rounds: Number(stats.rounds) || 0,
      wins: Number(stats.wins) || 0,
      matches: Number(stats.matches) || 0,
      matchWins: Number(stats.matchWins) || 0,
    };
  }
  return { rounds: 0, wins: 0, matches: 0, matchWins: 0 };
}

Page({
  data: {
    user: user.buildUserVM(null),
    loggingIn: false,
    cloudNotice: '',
    cloudSyncing: false,
    inviteBanner: { show: false, from: '', invite: '', room: '' },
    inviteLog: [],
    shareCount: 0,
    difficulty: 'medium',
    diffOptions: DIFFICULTIES.map((d) => ({ key: d, short: DIFF_META[d].short })),
    diffDesc: DIFF_META.medium.desc,
    levelOptions: LEVEL_OPTIONS,
    startingLevel: 2,
    enableTribute: true,
    bgmOn: true,
    soundOn: true,
    bgmPct: 50,
    voicePct: 92,
    sfxPct: 65,
    voiceOn: true,
    sfxOn: true,
    voicePack: 'sweet',
    voicePackName: '甜美少女',
    voicePacks: VOICE_PACKS,
    audioPanelOpen: false,
    stats: { rounds: 0, wins: 0, matches: 0, matchWins: 0 },
    winRate: 0,
    pageTop: 24,
    capsuleInset: 100,
    versionText: version.getVersionText(),
    mySeat: 0,
    mySeatCompass: '南',
    seatBoard: [],
    invitedBy: '',
    // 联机牌桌（等待开局的大厅）
    room: null,
    inRoom: false,
    roomCode: '',
    roomIsHost: false,
    roomStatus: '',
    roomMemberCount: 0,
    roomBusy: false,
    lobbyHint: '',
    recentRoom: null,
    startMain: '开始牌局',
    startSub: '',
  },

  onLoad() {
    this._justAcceptedInvite = false;
    this._room = null;
    this._roomSeats = [];
    this._roomPollTimer = null;
    this._pollingLobby = false;
    this._movingSeat = false;
    this._navigating = false;
    this._pruneCounter = 0;
    this._pruning = false;
    this._lastTouchAt = 0;
    this._settingsTimer = null;
    const layout = ui.getWindowMetrics();
    const pageTop = Math.max(24, layout.statusBarHeight + 12);
    const savedDiff = readOption('guandan_difficulty', 'medium');
    const difficulty = DIFFICULTIES.indexOf(savedDiff) !== -1 ? savedDiff : 'medium';
    let startingLevel = Number(readOption('guandan_start_level', 2));
    if (!LEVEL_OPTIONS.some((l) => l.value === startingLevel)) startingLevel = 2;
    const tributeRaw = readOption('guandan_enable_tribute', true);
    const enableTribute = tributeRaw !== false && tributeRaw !== '0';
    const mySeat = normalizeSeat(readOption('guandan_my_seat', 0));

    // 开启"转发给好友"与"分享到朋友圈"菜单
    try {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {}

    this.setData({
      difficulty,
      diffDesc: DIFF_META[difficulty].desc,
      startingLevel,
      enableTribute,
      pageTop,
      capsuleInset: layout.capsuleInsetRight,
      mySeat,
      mySeatCompass: SEAT_META[mySeat].compass,
    });
    this.refreshUser();
    this.refreshSeatBoard();
    this.refreshInvite();
    this.refreshAudio();
    this.refreshStats();
    this.refreshRecentRoom();
    this.tryResumeRoom();
  },

  onShow() {
    this.refreshUser();
    this.refreshInvite();
    this.refreshAudio();
    this.refreshStats();
    this.restoreCloudSession();
    this.refreshRecentRoom();
    this.tryResumeRoom();
  },

  onHide() {
    this.stopLobbyPolling();
  },

  onUnload() {
    this.stopLobbyPolling();
    if (this._settingsTimer) {
      clearTimeout(this._settingsTimer);
      this._settingsTimer = null;
    }
  },

  onResize() {
    const layout = ui.getWindowMetrics();
    this.setData({
      pageTop: Math.max(24, layout.statusBarHeight + 12),
      capsuleInset: layout.capsuleInsetRight,
    });
  },

  // ==================== 用户 / 微信登录 ====================

  setCloudNotice(text) {
    if (this.data.cloudNotice === (text || '')) return;
    this.setData({ cloudNotice: text || '' });
  },

  onDismissCloudNotice() {
    this.setCloudNotice('');
  },

  /** 恢复云服务会话：已登录则拉取云端档案与战绩，未登录则保持游客状态 */
  restoreCloudSession() {
    if (this._restoring) return;
    this._restoring = true;
    this.setData({ cloudSyncing: true });
    user
      .restoreSession()
      .then((res) => {
        this._restoring = false;
        const app = getApp();
        if (app && app.globalData) app.globalData.user = res.profile;
        this.setData({
          user: user.buildUserVM(res.profile),
          cloudSyncing: false,
        });
        this.refreshSeatBoard();
        this.setCloudNotice(res.warning || '');
        this.refreshStats();
        this.refreshInvite();
      })
      .catch(() => {
        this._restoring = false;
        this.setData({ cloudSyncing: false });
      });
  },

  refreshUser() {
    const profile = user.ensureUser();
    const app = getApp();
    if (app && app.globalData) app.globalData.user = profile;
    this.setData({ user: user.buildUserVM(profile) });
    this.refreshSeatBoard();
    this.ensureAvatarData();
  },

  /** 旧版本只保存了本机头像路径：静默压缩一份可跨设备使用的头像数据 */
  ensureAvatarData() {
    if (this._avatarSyncing || this._avatarChecked) return;
    const profile = user.ensureUser();
    if (!profile || !profile.avatarUrl || profile.avatarData) return;
    this._avatarChecked = true;
    this._avatarSyncing = true;
    avatar
      .compressToDataUrl(profile.avatarUrl, 96)
      .then((dataUrl) => {
        this._avatarSyncing = false;
        if (!dataUrl) return null;
        return user.updateProfile({ avatarData: dataUrl }).then((res) => {
          this.applyProfileResult(res, '');
          this.syncAvatarToRoom(dataUrl);
        });
      })
      .catch(() => {
        this._avatarSyncing = false;
      });
  },

  /** 把最新头像同步到等待中的牌桌座位，开局后其他玩家也能看到 */
  syncAvatarToRoom(dataUrl) {
    const roomInfo = this._room;
    if (!roomInfo || !roomInfo.id || !dataUrl) return;
    room
      .updateMyAvatar(roomInfo.id, dataUrl)
      .then((res) => {
        if (!res || !res.ok) return;
        const uid = room.currentUid();
        if (!uid || !this._roomSeats) return;
        this._roomSeats = this._roomSeats.map((seat) =>
          seat.ownerId === uid ? Object.assign({}, seat, { avatar: dataUrl }) : seat
        );
      })
      .catch(() => {});
  },

  /** 把最新昵称同步到等待中的牌桌座位 */
  syncNameToRoom(nickName) {
    const roomInfo = this._room;
    if (!roomInfo || !roomInfo.id || !nickName) return;
    room
      .updateMyName(roomInfo.id, nickName)
      .then((res) => {
        if (!res || !res.ok) return;
        const uid = room.currentUid();
        if (!uid || !this._roomSeats) return;
        this._roomSeats = this._roomSeats.map((seat) =>
          seat.ownerId === uid ? Object.assign({}, seat, { name: nickName }) : seat
        );
        this.refreshSeatBoard();
      })
      .catch(() => {});
  },

  // ==================== 联机牌桌大厅 ====================

  collectSettings() {
    return {
      difficulty: this.data.difficulty,
      startingLevel: this.data.startingLevel,
      enableTribute: this.data.enableTribute,
    };
  },

  updateStartMeta() {
    const inRoom = Boolean(this.data.inRoom);
    const nick = (this.data.user && this.data.user.nickName) || '牌友';
    const compass = SEAT_META[normalizeSeat(this.data.mySeat)].compass;
    let startMain = '开始牌局';
    let startSub = `${this.data.user && this.data.user.loggedIn ? nick + ' · ' : ''}你坐${compass}位 · 立即发牌 · 27 张上手`;
    if (inRoom) {
      if (this.data.roomStatus === 'playing') {
        startMain = '进入牌桌';
        startSub = '牌局进行中，点击回到牌桌';
      } else if (this.data.roomIsHost) {
        startMain = '开始牌局';
        startSub = `已入座 ${this.data.roomMemberCount} 人 · 空位 AI 补位 · 点击发牌`;
      } else {
        startMain = '等待房主开始';
        startSub = `房主 ${(this._room && this._room.hostName) || '好友'} 点击开始后自动进入牌桌`;
      }
    } else if (this.data.user && this.data.user.loggedIn) {
      // 已登录但还没开桌：先创建联机牌桌，邀请好友入座后再开局
      startMain = '创建牌桌';
      startSub = `${nick} · 先开桌邀请好友入座，再点开始发牌 · 空位 AI 补位`;
    }
    this.setData({ startMain, startSub });
  },

  buildLobbyHint(roomVm, memberCount) {
    if (!roomVm) return '';
    if (roomVm.isHost) {
      return memberCount >= 4
        ? '4 位牌友已全部入座，点下方「开始牌局」发牌'
        : `已有 ${memberCount} 人入座，点「邀请微信好友来入座」发到群聊，空位由 AI 自动补位`;
    }
    return `已入座，等房主 ${roomVm.hostName || '好友'} 点开始；可先点空位换个喜欢的位置`;
  },

  /** 重建首页四人桌座位视图（我的座位、昵称、难度或牌桌成员变化时调用） */
  refreshSeatBoard(nextSeat) {
    const mySeat = normalizeSeat(nextSeat !== undefined ? nextSeat : this.data.mySeat);
    const nickName = (this.data.user && this.data.user.nickName) || '我';
    const myAvatar = (this.data.user && this.data.user.avatarUrl) || '';
    const members = this._room ? this._roomSeats : null;
    this.setData({
      mySeat,
      mySeatCompass: SEAT_META[mySeat].compass,
      seatBoard: buildSeatBoard(mySeat, nickName, this.data.difficulty, members, myAvatar),
    });
    this.updateStartMeta();
  },

  applyRoomState(roomInfo, seats) {
    if (!roomInfo) {
      this.clearRoomState();
      return;
    }
    const uid = room.currentUid();
    const list = Array.isArray(seats) ? seats : [];
    const mine = list.find((s) => s.ownerId === uid) || null;
    const isHost = roomInfo.hostId === uid;
    const mySeat = mine ? normalizeSeat(mine.seatIndex) : normalizeSeat(this.data.mySeat);
    const settings = room.normalizeSettings(roomInfo.settings);
    const vm = {
      id: roomInfo.id,
      code: roomInfo.code,
      hostId: roomInfo.hostId,
      hostName: roomInfo.hostName,
      status: roomInfo.status,
      isHost,
    };
    this._room = roomInfo;
    this._roomSeats = list;
    const patch = {
      room: vm,
      inRoom: true,
      roomCode: roomInfo.code,
      roomIsHost: isHost,
      roomStatus: roomInfo.status,
      roomMemberCount: list.length,
      lobbyHint: this.buildLobbyHint(vm, list.length),
      mySeat,
      mySeatCompass: SEAT_META[mySeat].compass,
      seatBoard: buildSeatBoard(
        mySeat,
        (this.data.user && this.data.user.nickName) || '我',
        settings.difficulty,
        list,
        (this.data.user && this.data.user.avatarUrl) || ''
      ),
    };
    if (isHost || roomInfo.status === 'waiting') {
      patch.difficulty = settings.difficulty;
      patch.diffDesc = DIFF_META[settings.difficulty].desc;
      patch.startingLevel = settings.startingLevel;
      patch.enableTribute = settings.enableTribute;
    }
    if (this.data.inviteBanner && this.data.inviteBanner.show && this.data.inviteBanner.room === roomInfo.code) {
      patch.inviteBanner = { show: false, from: '', invite: '', room: '' };
    }
    patch.recentRoom = null;
    this.setData(patch);
    this.updateStartMeta();
  },

  clearRoomState() {
    this._room = null;
    this._roomSeats = [];
    this.stopLobbyPolling();
    this.setData({
      room: null,
      inRoom: false,
      roomCode: '',
      roomIsHost: false,
      roomStatus: '',
      roomMemberCount: 0,
      lobbyHint: '',
      recentRoom: null,
      roomBusy: false,
    });
    this.refreshSeatBoard();
  },

  /** 读取"最近进入过的牌桌"，用于退出后重新回到刚才的房间 */
  refreshRecentRoom() {
    if (this._room) {
      if (this.data.recentRoom) this.setData({ recentRoom: null });
      return;
    }
    const recent = room.readRecentRoom();
    if (!recent || !room.isLoggedIn()) {
      if (this.data.recentRoom) this.setData({ recentRoom: null });
      return;
    }
    // 超过 2 小时的旧牌桌不再提示
    if (recent.savedAt && Date.now() - recent.savedAt > 2 * 3600 * 1000) {
      room.clearRecentRoom();
      this.setData({ recentRoom: null });
      return;
    }
    this.setData({
      recentRoom: {
        roomId: recent.roomId,
        code: recent.code,
        seatIndex: recent.seatIndex,
        seatLabel: SEAT_META[normalizeSeat(recent.seatIndex)].compass,
      },
    });
  },

  handleRoomGone(message) {
    this.clearRoomState();
    room.clearActiveRoom();
    room.clearRecentRoom();
    if (message) {
      this.setCloudNotice(message);
      wx.showToast({ title: message, icon: 'none' });
    }
  },

  startLobbyPolling() {
    if (this._roomPollTimer) return;
    this._lastTouchAt = 0;
    this._roomPollTimer = setInterval(() => this.pollLobby(), room.ROOM_POLL_MS);
  },

  stopLobbyPolling() {
    if (this._roomPollTimer) {
      clearInterval(this._roomPollTimer);
      this._roomPollTimer = null;
    }
    this._pollingLobby = false;
  },

  pollLobby() {
    if (!this._room || this._pollingLobby) return;
    const roomId = this._room.id;
    this._pollingLobby = true;
    Promise.all([room.fetchRoomById(roomId), room.fetchSeats(roomId)])
      .then((results) => {
        this._pollingLobby = false;
        if (!this._room || this._room.id !== roomId) return;
        const infoRes = results[0] || {};
        const seatRes = results[1] || {};
        if (!infoRes.ok) return;
        if (!infoRes.room) {
          this.handleRoomGone('牌桌已不存在');
          return;
        }
        const uid = room.currentUid();
        if (infoRes.room.status === 'closed') {
          this.handleRoomGone(infoRes.room.hostId === uid ? '' : '房主已解散牌桌');
          return;
        }
        const seats = seatRes.ok ? seatRes.seats : this._roomSeats;
        if (!seats.some((s) => s.ownerId === uid)) {
          this.handleRoomGone('你已不在该牌桌中');
          return;
        }
        if (infoRes.room.status === 'playing') {
          this.applyRoomState(infoRes.room, seats);
          if (!this._navigating) this.enterGameFromLobby();
          return;
        }
        this.applyRoomState(infoRes.room, seats);
        if (Date.now() - (this._lastTouchAt || 0) > 5000) {
          this._lastTouchAt = Date.now();
          room.touchSeat(roomId);
        }
        if (infoRes.room.hostId === uid && !this._pruning) {
          this._pruneCounter += 1;
          if (this._pruneCounter % 15 === 0) {
            this._pruning = true;
            room
              .pruneStaleSeats(roomId, 150000)
              .then((list) => {
                this._pruning = false;
                if (list && list.length > 0) this.pollLobby();
              })
              .catch(() => {
                this._pruning = false;
              });
          }
        }
      })
      .catch(() => {
        this._pollingLobby = false;
      });
  },

  tryResumeRoom() {
    const active = room.readActiveRoom();
    if (!room.isLoggedIn()) {
      if (active) room.clearActiveRoom();
      if (this._room) this.clearRoomState();
      return;
    }
    if (!active) {
      if (this._room) this.clearRoomState();
      else this.stopLobbyPolling();
      return;
    }
    if (this._resumingRoom) return;
    this._resumingRoom = true;
    const roomId = active.roomId;
    Promise.all([room.fetchRoomById(roomId), room.fetchSeats(roomId)])
      .then((results) => {
        this._resumingRoom = false;
        const infoRes = results[0] || {};
        const seatRes = results[1] || {};
        const roomInfo = infoRes.ok ? infoRes.room : null;
        const uid = room.currentUid();
        const seats = seatRes.ok ? seatRes.seats : [];
        const hasSeat = seats.some((s) => s.ownerId === uid);
        if (!roomInfo || roomInfo.status === 'closed' || !hasSeat) {
          room.clearActiveRoom();
          if (this._room) this.clearRoomState();
          return;
        }
        if (roomInfo.status === 'playing') {
          // 牌局进行中：好友回到小程序时自动回到联机牌桌；房主异常退出后旧牌桌直接结束
          if (roomInfo.hostId === uid) {
            room.closeRoom(roomId, true);
            room.clearActiveRoom();
            this.clearRoomState();
            this.setCloudNotice('上一张联机牌桌已结束，可重新创建牌桌邀请好友');
            return;
          }
          this.applyRoomState(roomInfo, seats);
          this.enterGameFromLobby();
          return;
        }
        this.applyRoomState(roomInfo, seats);
        this.startLobbyPolling();
      })
      .catch(() => {
        this._resumingRoom = false;
      });
  },

  enterGameFromLobby() {
    if (this._navigating) return;
    const r = this._room;
    if (!r) return;
    this._navigating = true;
    this.stopLobbyPolling();
    const url = `/pages/game/game?room=${r.id}&code=${encodeURIComponent(r.code)}`;
    wx.navigateTo({
      url,
      complete: () => {
        this._navigating = false;
      },
    });
    setTimeout(() => {
      this._navigating = false;
    }, 900);
  },

  navigateLocalGame() {
    if (this._justAcceptedInvite) {
      this._justAcceptedInvite = false;
    } else {
      invite.clearInvitedBy();
      if (this.data.invitedBy) this.setData({ invitedBy: '' });
    }
    wx.navigateTo({ url: '/pages/game/game' });
  },

  promptLogin(message) {
    this.setCloudNotice(message || '请先微信一键登录');
    wx.showToast({ title: '请先微信登录', icon: 'none' });
  },

  onCreateRoom() {
    if (this.data.roomBusy || this._room) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    if (!room.isLoggedIn()) {
      this.promptLogin('微信登录后才能创建联机牌桌，邀请好友实时入座');
      return;
    }
    this.setData({ roomBusy: true });
    room
      .createRoom({
        name: this.data.user.nickName || user.ensureUser().nickName,
        seatIndex: this.data.mySeat,
        settings: this.collectSettings(),
      })
      .then((res) => {
        if (!res.ok) {
          this.setData({ roomBusy: false });
          if (res.needLogin) this.promptLogin(res.error);
          else {
            this.setCloudNotice(res.error || '创建牌桌失败，请稍后重试');
            wx.showToast({ title: '创建牌桌失败，请稍后重试', icon: 'none' });
          }
          return;
        }
        room.clearRecentRoom();
        this.applyRoomState(res.room, [res.seat]);
        this.setData({ roomBusy: false, recentRoom: null });
        this.startLobbyPolling();
        wx.showToast({ title: '牌桌已创建，邀请好友入座吧', icon: 'none' });
      })
      .catch(() => {
        this.setData({ roomBusy: false });
        this.setCloudNotice('创建牌桌失败，请检查网络后重试');
        wx.showToast({ title: '创建牌桌失败', icon: 'none' });
      });
  },

  onDissolveRoom() {
    if (!this._room || !this.data.roomIsHost) return;
    const roomId = this._room.id;
    wx.showModal({
      title: '解散牌桌',
      content: '解散后已入座的好友会收到提示并返回大厅，需要重新组队。',
      confirmText: '解散',
      success: (res) => {
        if (!res.confirm) return;
        room
          .closeRoom(roomId, true)
          .then((r) => {
            if (!r.ok) {
              this.setCloudNotice(r.error || '解散牌桌失败');
              return;
            }
            this.clearRoomState();
            wx.showToast({ title: '牌桌已解散', icon: 'none' });
          })
          .catch(() => {
            this.setCloudNotice('解散牌桌失败，请稍后重试');
          });
      },
    });
  },

  onLeaveRoom() {
    if (!this._room || this.data.roomIsHost) return;
    const roomId = this._room.id;
    wx.showModal({
      title: '离开牌桌',
      content: '离开后你的座位会空出，可由其他好友或 AI 补位。',
      confirmText: '离开',
      success: (res) => {
        if (!res.confirm) return;
        room.leaveRoom(roomId).then(() => {
          this.clearRoomState();
          this.refreshRecentRoom();
          wx.showToast({ title: '已离开牌桌，可点「回到牌桌」重新进入', icon: 'none' });
        });
      },
    });
  },

  /** 重新进入刚才退出的牌桌（等待中可重新入座；进行中保留座位直接回到牌局） */
  onRejoinRecentRoom() {
    const recent = this.data.recentRoom || room.readRecentRoom();
    if (!recent || !recent.code) {
      this.refreshRecentRoom();
      return;
    }
    if (this.data.roomBusy || this._rejoiningRoom) return;
    if (!room.isLoggedIn()) {
      this.promptLogin('微信登录后才能回到刚才的牌桌');
      return;
    }
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this._rejoiningRoom = true;
    this.setData({ roomBusy: true });
    room
      .joinRoomByCode(recent.code, recent.seatIndex, this.data.user.nickName)
      .then((joined) => {
        this._rejoiningRoom = false;
        this.setData({ roomBusy: false });
        if (!joined.ok) {
          const msg = joined.error || '回到牌桌失败，请稍后重试';
          if (!joined.room || /不存在|解散|开局|坐满|无效/.test(msg)) {
            room.clearRecentRoom();
            this.setData({ recentRoom: null });
          }
          this.setCloudNotice(msg);
          wx.showToast({ title: msg, icon: 'none' });
          return;
        }
        const seatIdx = normalizeSeat(joined.seat ? joined.seat.seatIndex : recent.seatIndex);
        this.applyRoomState(joined.room, joined.seats && joined.seats.length ? joined.seats : [joined.seat]);
        this.setData({ recentRoom: null });
        this.startLobbyPolling();
        if (joined.rejoin || joined.room.status === 'playing') {
          wx.showToast({ title: `已回到牌桌${SEAT_META[seatIdx].compass}位`, icon: 'none' });
          this.enterGameFromLobby();
          return;
        }
        wx.showToast({ title: `已回到牌桌${SEAT_META[seatIdx].compass}位，等房主开局`, icon: 'none' });
      })
      .catch(() => {
        this._rejoiningRoom = false;
        this.setData({ roomBusy: false });
        this.setCloudNotice('回到牌桌失败，请检查网络后重试');
        wx.showToast({ title: '回到牌桌失败', icon: 'none' });
      });
  },

  onDismissRecentRoom() {
    room.clearRecentRoom();
    this.setData({ recentRoom: null });
  },

  cleanupRoomForLogout() {
    if (!this._room) return;
    const roomId = this._room.id;
    if (this.data.roomIsHost) room.closeRoom(roomId, true);
    else room.leaveRoom(roomId);
    this.clearRoomState();
    room.clearActiveRoom();
    room.clearRecentRoom();
    this.setData({ recentRoom: null });
  },

  scheduleSettingsSync() {
    if (!this._room || !this.data.roomIsHost) return;
    if (this._settingsTimer) clearTimeout(this._settingsTimer);
    const roomId = this._room.id;
    this._settingsTimer = setTimeout(() => {
      this._settingsTimer = null;
      if (!this._room || this._room.id !== roomId || !this.data.roomIsHost) return;
      room.updateSettings(roomId, this.collectSettings()).then((res) => {
        if (!res.ok && res.error) this.setCloudNotice(res.error);
      });
    }, 250);
  },

  onPickSeat(e) {
    const raw = Number(e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index : NaN);
    if (!SEAT_META.some((s) => s.index === raw)) return;
    if (raw === this.data.mySeat) return;
    const meta = SEAT_META[raw];
    if (this._room) {
      if (this.data.roomStatus !== 'waiting') {
        wx.showToast({ title: '牌局已开始，不能再换座位', icon: 'none' });
        return;
      }
      const uid = room.currentUid();
      const occupied = (this._roomSeats || []).some((s) => s.seatIndex === raw && s.ownerId !== uid);
      if (occupied) {
        wx.showToast({ title: '这个位置已有牌友，换一个空位吧', icon: 'none' });
        return;
      }
      if (this._movingSeat) return;
      this._movingSeat = true;
      soundEngine.unlockAudio();
      soundEngine.playSelect();
      room
        .moveSeat(this._room.id, raw, this.data.user.nickName)
        .then((res) => {
          this._movingSeat = false;
          if (!res.ok) {
            wx.showToast({ title: res.error || '换座失败，请重试', icon: 'none' });
            this.pollLobby();
            return;
          }
          this.applyRoomState(this._room, res.seats && res.seats.length ? res.seats : this._roomSeats);
          save('guandan_my_seat', raw);
          wx.showToast({ title: `已入座${meta.compass}位 · ${meta.teamLabel}`, icon: 'none' });
        })
        .catch(() => {
          this._movingSeat = false;
          wx.showToast({ title: '换座失败，请重试', icon: 'none' });
        });
      return;
    }
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    save('guandan_my_seat', raw);
    this.refreshSeatBoard(raw);
    wx.showToast({ title: `已入座${meta.compass}位 · ${meta.teamLabel}`, icon: 'none' });
  },

  applyProfileResult(res, okTitle) {
    const app = getApp();
    if (app && app.globalData) app.globalData.user = res.profile;
    this.setData({ user: user.buildUserVM(res.profile) });
    this.refreshSeatBoard();
    if (res.error) {
      this.setCloudNotice(res.error.message || '云端同步失败，已先保存在本机');
      wx.showToast({ title: `${okTitle}，云端待同步`, icon: 'none' });
    } else {
      this.setCloudNotice('');
      if (okTitle) wx.showToast({ title: okTitle, icon: 'none' });
    }
  },

  onWechatLogin() {
    if (this.data.loggingIn) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ loggingIn: true, cloudNotice: '' });
    user
      .wechatLogin()
      .then((res) => {
        const app = getApp();
        if (app && app.globalData) app.globalData.user = res.profile;
        this.setData({ user: user.buildUserVM(res.profile), loggingIn: false });
        this.refreshSeatBoard();
        if (res.error) {
          this.setCloudNotice(res.error.message || '微信登录失败，请重试');
          wx.showToast({ title: '微信登录失败', icon: 'none' });
          return;
        }
        this.refreshStats();
        this.refreshInvite();
        if (res.warning) {
          this.setCloudNotice(res.warning);
          wx.showToast({ title: '已登录，云端同步稍后重试', icon: 'none' });
        } else {
          wx.showToast({ title: '微信登录成功，云端档案已同步', icon: 'none' });
        }
        // 登录前点过“应邀入座”：登录成功后自动加入好友牌桌
        if (this.data.inviteBanner.show && this.data.inviteBanner.room) {
          this.onInviteAccept();
        }
      })
      .catch(() => {
        this.setData({ loggingIn: false, cloudNotice: '微信登录失败，请稍后重试' });
        wx.showToast({ title: '登录失败，请稍后重试', icon: 'none' });
      });
  },

  onGuestPlay() {
    soundEngine.unlockAudio();
    this.onStart();
  },

  onChooseAvatar(e) {
    const avatarUrl = e && e.detail ? e.detail.avatarUrl : '';
    if (!avatarUrl) return;
    soundEngine.unlockAudio();
    const apply = (savedPath) => {
      // 先立刻保存本机头像路径（大厅立即可见），再压缩出可跨设备共享的头像数据同步到云端与牌桌
      user
        .updateProfile({ avatarUrl: savedPath })
        .then((res) => {
          this.applyProfileResult(res, '头像已更新');
          return avatar.compressToDataUrl(savedPath, 96).then((dataUrl) => {
            if (!dataUrl) return null;
            this.syncAvatarToRoom(dataUrl);
            return user
              .updateProfile({ avatarUrl: savedPath, avatarData: dataUrl })
              .then((res2) => {
                this.applyProfileResult(res2, '');
                return null;
              });
          });
        })
        .catch(() => {
          this.refreshUser();
          this.setCloudNotice('头像已保存在本机，云端同步失败');
        });
    };
    // 微信返回的是临时文件路径，尽量转存为永久文件；失败时退回临时路径
    try {
      wx.getFileSystemManager().saveFile({
        tempFilePath: avatarUrl,
        success: (res) => apply(res.savedFilePath || avatarUrl),
        fail: () => apply(avatarUrl),
      });
    } catch (err) {
      apply(avatarUrl);
    }
  },

  onNicknameBlur(e) {
    const raw = String((e && e.detail && e.detail.value) || '').trim().slice(0, 12);
    if (!raw) {
      this.refreshUser();
      return;
    }
    if (raw === this.data.user.nickName) return;
    user
      .updateProfile({ nickName: raw })
      .then((res) => {
        this.applyProfileResult(res, '昵称已更新');
        this.syncNameToRoom(raw);
      })
      .catch(() => {
        this.refreshUser();
        this.setCloudNotice('昵称已保存在本机，云端同步失败');
      });
  },

  onLogout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后将回到游客身份，云端档案与战绩会保留，下次登录仍可找回。',
      confirmText: '退出',
      success: (res) => {
        if (!res.confirm) return;
        user
          .logout()
          .then((out) => {
            const app = getApp();
            if (app && app.globalData) app.globalData.user = out.profile;
            this.setData({ user: user.buildUserVM(out.profile) });
            this.refreshSeatBoard();
            if (out.error) {
              this.setCloudNotice(out.error.message || '退出登录失败，请稍后重试');
              wx.showToast({ title: '退出失败，请稍后重试', icon: 'none' });
              return;
            }
            this.setCloudNotice('');
            this.cleanupRoomForLogout();
            this.refreshInvite();
            wx.showToast({ title: '已退出登录', icon: 'none' });
          })
          .catch(() => {
            this.setCloudNotice('退出登录失败，请稍后重试');
          });
      },
    });
  },

  // ==================== 邀请好友 ====================

  refreshInvite() {
    const app = getApp();
    const pending = (app && app.globalData && app.globalData.pendingInvite) || invite.readPendingInvite();
    let banner = { show: false, from: '', invite: '', room: '' };
    const alreadyInRoom =
      Boolean(this._room && pending && pending.room && this._room.code === pending.room) ||
      Boolean(this.data.inRoom && pending && pending.room && this.data.roomCode === pending.room);
    if (pending && pending.from && !alreadyInRoom && !invite.isConsumed(pending)) {
      banner = {
        show: true,
        from: pending.from,
        invite: pending.invite || 'GUANDAN',
        room: pending.room || '',
      };
    }
    const inviter = invite.readInvitedBy();
    this.setData({
      inviteBanner: banner,
      invitedBy: inviter && inviter.from ? inviter.from : '',
      inviteLog: invite.buildInviteLogVM(),
      shareCount: invite.readShareCount(),
    });
    // 已登录时从云端拉取"最近应邀的牌友"，跨设备可见
    if (user.isCloudLoggedIn()) {
      invite
        .fetchCloudInviteLog()
        .then((res) => {
          if (res.warning) {
            this.setCloudNotice(res.warning);
            return;
          }
          if (Array.isArray(res.items)) {
            // 云端记录（别人应邀我的邀请）与本机记录（我应邀别人）合并展示
            const localLog = invite.buildInviteLogVM();
            const merged = res.items.concat(
              localLog.filter((item) => !res.items.some((c) => c.from === item.from))
            );
            this.setData({ inviteLog: merged.slice(0, 12) });
          }
        })
        .catch(() => {});
    }
  },

  onInviteAccept() {
    const banner = this.data.inviteBanner;
    if (!banner || !banner.show) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const app = getApp();
    if (app && app.globalData) app.globalData.pendingInvite = null;
    if (banner.room && !room.isLoggedIn()) {
      this.promptLogin('微信登录后才能应邀加入好友牌桌');
      return;
    }
    if (banner.room) {
      if (this._joiningRoom) return;
      this._joiningRoom = true;
      room
        .joinRoomByCode(banner.room, undefined, this.data.user.nickName)
        .then((joined) => {
          this._joiningRoom = false;
          if (!joined.ok) {
            this.setCloudNotice(joined.error || '加入牌桌失败，请稍后重试');
            wx.showToast({ title: joined.error ? '未能加入牌桌' : '加入失败', icon: 'none' });
            return;
          }
          this.completeInviteAccept(banner, joined);
        })
        .catch(() => {
          this._joiningRoom = false;
          this.setCloudNotice('加入牌桌失败，请检查网络后重试');
        });
      return;
    }
    this.completeInviteAccept(banner, null);
  },

  completeInviteAccept(banner, joined) {
    const finish = (vmLog, warning) => {
      this._justAcceptedInvite = true;
      this.setData({
        inviteBanner: { show: false, from: '', invite: '', room: '' },
        invitedBy: banner.from,
        inviteLog: vmLog || invite.buildInviteLogVM(),
      });
      if (warning) this.setCloudNotice(warning);
      if (joined && joined.room) {
        this.applyRoomState(joined.room, joined.seats || [joined.seat]);
        this.startLobbyPolling();
        const seatIdx = normalizeSeat(joined.seat ? joined.seat.seatIndex : this.data.mySeat);
        wx.showToast({
          title: joined.alreadyIn ? `已回到牌桌${SEAT_META[seatIdx].compass}位` : `已入座${SEAT_META[seatIdx].compass}位，等房主开局`,
          icon: 'none',
        });
      } else {
        wx.showToast({ title: `已应邀入座，选个位置与${banner.from}切磋`, icon: 'none' });
      }
      this.saveOptions();
    };
    invite
      .acceptInvite({ invite: banner.invite, from: banner.from, room: banner.room || '' })
      .then((accepted) => finish(accepted.vmLog, accepted.warning))
      .catch(() => {
        const fallbackLog = invite.buildInviteLogVM();
        finish(fallbackLog, '应邀记录同步失败，已按本机记录入座');
      });
  },

  onInviteDismiss() {
    const app = getApp();
    if (app && app.globalData) app.globalData.pendingInvite = null;
    invite.dismissInvite();
    this.setData({ inviteBanner: { show: false, from: '', invite: '', room: '' } });
  },

  onCopyInviteCode() {
    const inRoom = Boolean(this.data.inRoom);
    const code = inRoom ? this.data.roomCode : this.data.user.inviteCode;
    if (!code) return;
    wx.setClipboardData({
      data: code,
      success: () => {
        wx.showToast({ title: inRoom ? '牌桌号已复制' : '邀请码已复制', icon: 'none' });
      },
    });
  },

  onShareAppMessage() {
    const profile = user.ensureUser();
    // 先累加本机分享次数，登录后异步同步到云端档案
    invite
      .recordShare()
      .then((res) => {
        this.setData({ shareCount: res.count });
        if (res.warning) this.setCloudNotice(res.warning);
      })
      .catch(() => {});
    if (this._room && this._room.status === 'waiting') {
      return {
        title: `${profile.nickName} 在牌桌 ${this._room.code} 等你入座，四缺一速来`,
        path: invite.buildSharePath('/pages/index/index', profile, 'lobby', this._room.code),
      };
    }
    return {
      title: `${profile.nickName} 邀你来打掼蛋：两副牌逢人配，三缺一就差你`,
      path: invite.buildSharePath('/pages/index/index', profile, 'lobby'),
    };
  },

  onShareTimeline() {
    const profile = user.ensureUser();
    invite
      .recordShare()
      .then((res) => {
        this.setData({ shareCount: res.count });
        if (res.warning) this.setCloudNotice(res.warning);
      })
      .catch(() => {});
    const inRoom = Boolean(this._room && this._room.status === 'waiting');
    return {
      title: inRoom
        ? `${profile.nickName} 在牌桌 ${this._room.code} 等你入座，一起来打掼蛋`
        : `${profile.nickName} 邀你来掼蛋牌社，从 2 打到 A`,
      query: invite.buildShareQuery(profile, 'lobby', inRoom ? this._room.code : ''),
    };
  },

  // ==================== 设置项 ====================

  refreshStats() {
    const stats = readStats();
    const winRate = stats.rounds > 0 ? Math.round((stats.wins / stats.rounds) * 100) : 0;
    this.setData({ stats, winRate });
  },

  refreshAudio() {
    const mix = soundEngine.getMixState();
    const packObj = VOICE_PACKS.find((p) => p.id === mix.voicePack) || VOICE_PACKS[0];
    this.setData({
      bgmOn: mix.bgmEnabled,
      soundOn: mix.voiceEnabled || mix.sfxEnabled,
      voiceOn: mix.voiceEnabled,
      sfxOn: mix.sfxEnabled,
      bgmPct: Math.round(mix.bgmVolume * 100),
      voicePct: Math.round(mix.voiceVolume * 100),
      sfxPct: Math.round(mix.sfxVolume * 100),
      voicePack: packObj.id,
      voicePackName: packObj.name,
    });
  },

  settingsLocked() {
    if (this._room && this.data.roomStatus === 'waiting' && !this.data.roomIsHost) {
      wx.showToast({ title: '牌局设置由房主决定', icon: 'none' });
      return true;
    }
    return Boolean(this._room && this.data.roomStatus !== 'waiting');
  },

  onPickDifficulty(e) {
    const key = e.currentTarget.dataset.key;
    if (DIFFICULTIES.indexOf(key) === -1) return;
    if (this.settingsLocked()) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ difficulty: key, diffDesc: DIFF_META[key].desc });
    this.refreshSeatBoard();
    save('guandan_difficulty', key);
    this.scheduleSettingsSync();
  },

  onPickLevel(e) {
    const value = Number(e.currentTarget.dataset.value);
    if (!LEVEL_OPTIONS.some((l) => l.value === value)) return;
    if (this.settingsLocked()) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ startingLevel: value });
    save('guandan_start_level', value);
    this.scheduleSettingsSync();
  },

  onPickTribute(e) {
    const enabled = e.currentTarget.dataset.value === 'on';
    if (this.settingsLocked()) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ enableTribute: enabled });
    save('guandan_enable_tribute', enabled);
    this.scheduleSettingsSync();
  },

  onToggleBgm() {
    soundEngine.toggleBgm();
    this.refreshAudio();
  },

  onToggleSound() {
    soundEngine.toggleSfx();
    this.refreshAudio();
  },

  onOpenAudioPanel() {
    soundEngine.unlockAudio();
    this.setData({ audioPanelOpen: true });
  },

  onCloseAudioPanel() {
    this.setData({ audioPanelOpen: false });
  },

  noop() {},

  onSliderChange(e) {
    const channel = e.currentTarget.dataset.channel;
    const value = Number(e.detail.value) / 100;
    if (channel === 'bgm') {
      soundEngine.setBgmVolume(value);
    } else if (channel === 'voice') {
      soundEngine.setVoiceVolume(value);
      soundEngine.previewVoice();
    } else if (channel === 'sfx') {
      soundEngine.setSfxVolume(value);
      soundEngine.playSelect();
    }
    this.refreshAudio();
  },

  onToggleChannel(e) {
    const channel = e.currentTarget.dataset.channel;
    const mix = soundEngine.getMixState();
    if (channel === 'bgm') {
      soundEngine.setBgmEnabled(!mix.bgmEnabled);
    } else if (channel === 'voice') {
      const next = soundEngine.setVoiceEnabled(!mix.voiceEnabled);
      if (next.voiceEnabled) soundEngine.previewVoice();
    } else if (channel === 'sfx') {
      soundEngine.setSfxEnabled(!mix.sfxEnabled);
    }
    this.refreshAudio();
  },

  onResetAudio() {
    soundEngine.resetAudioDefaults();
    this.refreshAudio();
  },

  onPickVoicePack(e) {
    const packId = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.pack : '';
    if (!packId) return;
    soundEngine.setVoicePack(packId, true);
    this.refreshAudio();
  },

  goRules() {
    soundEngine.unlockAudio();
    wx.navigateTo({ url: '/pages/rules/rules' });
  },

  saveOptions() {
    save('guandan_difficulty', this.data.difficulty);
    save('guandan_start_level', this.data.startingLevel);
    save('guandan_enable_tribute', this.data.enableTribute);
    const profile = user.ensureUser();
    save('guandan_player_name', profile.nickName);
  },

  onStart() {
    if (this.data.roomBusy) return;
    soundEngine.unlockAudio();
    this.saveOptions();

    // 已在联机牌桌中：房主负责开始，好友等待房主开局后自动进入牌桌
    if (this._room) {
      if (this.data.roomStatus === 'playing') {
        this.enterGameFromLobby();
        return;
      }
      if (!this.data.roomIsHost) {
        wx.showToast({ title: '等待房主开始牌局', icon: 'none' });
        return;
      }
      if (this._justAcceptedInvite) this._justAcceptedInvite = false;
      else invite.clearInvitedBy();
      this.setData({ roomBusy: true });
      room
        .startRoom(this._room.id, this.collectSettings())
        .then((res) => {
          this.setData({ roomBusy: false });
          if (!res.ok) {
            this.setCloudNotice(res.error || '开始牌局失败，请稍后重试');
            wx.showToast({ title: res.error || '开始失败', icon: 'none' });
            return;
          }
          if (res.room) {
            this._room = res.room;
            this.setData({ roomStatus: res.room.status });
          }
          this.enterGameFromLobby();
        })
        .catch(() => {
          this.setData({ roomBusy: false });
          this.setCloudNotice('开始牌局失败，请检查网络后重试');
        });
      return;
    }

    // 登录后未创建牌桌：先创建一张等待中的牌桌并留在组队大厅，邀请好友入座后再点开始发牌
    if (room.isLoggedIn()) {
      this.onCreateRoom();
      return;
    }

    // 游客 / 未登录：单机 3 位 AI 陪打
    this.navigateLocalGame();
  },
});
