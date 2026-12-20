/**
 * 好友同玩 · 横屏房间等待页：
 * - 展示四个座位：自己（左下，带房主标记）、队友（上）、对手（左右）；空位默认由 AI 补位；
 * - 好友点开邀请卡片或输入房间号进来即自动入座，替换对应 AI 位；
 * - 房主点「开始」发牌；好友点「准备」切换准备状态；牌桌开局后自动进入牌局；
 * - 牌局进行中再次进入本页时直接跳转牌桌。
 */
const { soundEngine } = require('../../utils/sound.js');
const user = require('../../utils/user.js');
const invite = require('../../utils/invite.js');
const room = require('../../utils/room.js');
const ui = require('../../utils/ui.js');

const POLL_MS = 1200;
const GOAL_BY_RULE = { pass6: '过6', pass10: '过10', passA: '过A', passA2: '过A翻山' };

function settingLabels(settings) {
  const s = room.normalizeSettings(settings);
  const goalLabel = GOAL_BY_RULE[s.winRule] || '过A';
  const turnLabel = s.turnSeconds === 0 ? '出牌不限时' : '出牌时间：' + s.turnSeconds + 's';
  const summaryParts = ['经典', '随机发牌', turnLabel];
  const goalSuffix =
    s.winRule === 'passA2' ? '（3把不过回2）' : '（必打）';
  const ruleLines = [
    '规则：' + goalLabel + goalSuffix,
    '进贡：' + (s.enableTribute ? '进贡 / 还贡' : '不进贡'),
    '升级：' + (s.doubleDownDelta === 4 ? '双上升4级' : '双上升3级'),
    '出牌时间：' + (s.turnSeconds === 0 ? '无托管（不限时）' : s.turnSeconds + 's，超时自动托管'),
    '发牌：随机发牌（不洗牌 / AI精选牌局待开放）',
    '翻倍：炸弹不翻倍（4炸起翻倍 / 同花顺起翻倍待开放）',
  ];
  return { settings: s, goalLabel, summaryParts, ruleLines };
}

function buildSeatVm(def, row, info, uid) {
  if (row && row.ownerId !== uid) {
    const isHost = Boolean(info && row.ownerId === info.hostId);
    const name = String(row.name || '牌友').slice(0, 6);
    return {
      slot: def.slot,
      seatIndex: def.seatIndex,
      role: def.role,
      roleClass: def.role === '队友' ? 'ally' : 'rival',
      occupied: true,
      isBot: false,
      isHost,
      name,
      avatar: typeof row.avatar === 'string' ? row.avatar : '',
      initial: name.slice(0, 1) || '友',
      ready: Boolean(row.ready),
      statusLabel: isHost ? '房主' : row.ready ? '已准备' : '未准备',
      statusClass: isHost ? 'host' : row.ready ? 'ready' : 'idle',
      hint: isHost ? '房主' : row.ready ? '已准备' : '',
    };
  }
  return {
    slot: def.slot,
    seatIndex: def.seatIndex,
    role: def.role,
    roleClass: def.role === '队友' ? 'ally' : 'rival',
    occupied: false,
    isBot: true,
    isHost: false,
    name: 'AI 牌友',
    avatar: '',
    initial: 'AI',
    ready: false,
    statusLabel: 'AI 补位',
    statusClass: 'ai',
    hint: '点击坐下换到此位',
  };
}

Page({
  data: {
    loading: true,
    navTop: 6,
    capsuleInset: 100,
    safeBottom: 0,
    roomCode: '',
    hostName: '',
    goalLabel: '过A',
    summaryText: '',
    ruleLines: [],
    humanCount: 1,
    seatLeft: {},
    seatTop: {},
    seatRight: {},
    me: { name: '我', avatar: '', initial: '我', isHost: false },
    isHost: false,
    myReady: false,
    primaryLabel: '准备',
    primarySub: '',
    primaryReady: false,
    busy: false,
    leaving: false,
    panelOpen: true,
    moreOpen: false,
    infoOpen: false,
    audioPanelOpen: false,
  },

  onLoad(query) {
    this._pollTimer = null;
    this._polling = false;
    this._navigating = false;
    this._moving = false;
    this._gone = false;
    this._uid = room.currentUid();
    this._seats = [];
    this._roomInfo = null;
    this._lastTouchAt = 0;
    this._roomId = Number(query && query.room) || 0;
    this._roomCode = String((query && query.code) || '').toUpperCase();
    const layout = ui.getWindowMetrics();
    this.setData({
      navTop: Math.max(4, layout.navTop || 6),
      capsuleInset: layout.capsuleInsetRight,
      safeBottom: layout.bottomOverlap || 0,
      roomCode: this._roomCode,
    });
    try {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {}
    if (!this._roomId || !this._uid) {
      wx.showToast({ title: '房间信息失效，请重新进入', icon: 'none' });
      setTimeout(() => this.backToRule(), 700);
      return;
    }
    // 网络极差时也不让同步遮罩一直挡住页面
    this._loadTimer = setTimeout(() => {
      this._loadTimer = null;
      if (this.data.loading) this.setData({ loading: false });
    }, 6000);
    this.startPolling();
  },

  onShow() {
    if (this._roomId && !this._navigating && !this._gone && !this._pollTimer) {
      this.startPolling();
    }
  },

  onHide() {
    this.stopPolling();
  },

  onUnload() {
    this.stopPolling();
    if (this._loadTimer) {
      clearTimeout(this._loadTimer);
      this._loadTimer = null;
    }
  },

  onResize() {
    const layout = ui.getWindowMetrics();
    this.setData({
      navTop: Math.max(4, layout.navTop || 6),
      capsuleInset: layout.capsuleInsetRight,
      safeBottom: layout.bottomOverlap || 0,
    });
  },

  // ==================== 轮询同步 ====================

  startPolling() {
    if (this._pollTimer) return;
    this._lastTouchAt = 0;
    this._pollTimer = setInterval(() => this.poll(), POLL_MS);
    this.poll();
  },

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    this._polling = false;
  },

  poll() {
    if (this._polling || !this._roomId || this._gone) return;
    const roomId = this._roomId;
    this._polling = true;
    Promise.all([room.fetchRoomById(roomId), room.fetchSeats(roomId)])
      .then((results) => {
        this._polling = false;
        if (!this._roomId || this._roomId !== roomId || this._gone) return;
        const infoRes = results[0] || {};
        const seatRes = results[1] || {};
        if (!infoRes.ok) return;
        const info = infoRes.room;
        if (!info || info.status === 'closed') {
          this.handleGone(info && info.hostId === this._uid ? '' : '房主已解散房间');
          return;
        }
        const seats = seatRes.ok ? seatRes.seats : this._seats;
        const mine = (seats || []).find((s) => s.ownerId === this._uid);
        if (!mine) {
          this.handleGone('你已不在该房间中');
          return;
        }
        this._roomInfo = info;
        this._seats = seats || [];
        if (info.status === 'playing') {
          this.goGame(info);
          return;
        }
        this.applyVm(info, this._seats);
        if (Date.now() - (this._lastTouchAt || 0) > 5000) {
          this._lastTouchAt = Date.now();
          room.touchSeat(roomId);
        }
      })
      .catch(() => {
        this._polling = false;
      });
  },

  applyVm(info, seats) {
    const uid = this._uid;
    const safeInfo = info || this._roomInfo || {};
    const list = Array.isArray(seats) ? seats : [];
    const labels = settingLabels(safeInfo.settings);
    const mine = list.find((s) => s.ownerId === uid) || null;
    const mySeat = mine ? room.normalizeSeat(mine.seatIndex) : 0;
    const bySeat = {};
    list.forEach((s) => {
      bySeat[room.normalizeSeat(s.seatIndex)] = s;
    });
    const isHost = Boolean(mine) && safeInfo.hostId === uid;
    const leftDef = { slot: 'left', seatIndex: (mySeat + 3) % 4, role: '对手' };
    const topDef = { slot: 'top', seatIndex: (mySeat + 2) % 4, role: '队友' };
    const rightDef = { slot: 'right', seatIndex: (mySeat + 1) % 4, role: '对手' };
    const others = list.filter((s) => s.ownerId !== uid);
    const othersReady = others.filter((s) => Boolean(s.ready)).length;
    const allReady = others.length === 0 || othersReady >= others.length;
    const myReady = Boolean(mine && mine.ready);
    const profile = user.ensureUser();
    const myAvatar = mine && mine.avatar ? mine.avatar : profile.avatarUrl || profile.avatarData || '';
    const myName = String((mine && mine.name) || profile.nickName || '我').slice(0, 6);

    let primaryLabel = myReady ? '已准备' : '准备';
    let primarySub = myReady ? '已准备，等房主开始牌局' : '点击「准备」，房主看到后即可开局';
    if (isHost) {
      primaryLabel = this.data.busy ? '开始中…' : '开始';
      if (others.length === 0) primarySub = '当前没有其他真人，空位由 AI 自动补位，点击直接开局';
      else if (allReady) primarySub = '好友均已准备，点击「开始」立即发牌';
      else primarySub = `还有 ${others.length - othersReady} 位好友未准备，也可直接开始`;
    }

    const patch = {
      loading: false,
      roomCode: safeInfo.code || this._roomCode,
      hostName: safeInfo.hostName || '房主',
      goalLabel: labels.goalLabel,
      summaryText: labels.summaryParts.join(' · '),
      ruleLines: labels.ruleLines,
      humanCount: list.length,
      isHost,
      myReady,
      primaryLabel,
      primarySub,
      primaryReady: !isHost && myReady,
      seatLeft: buildSeatVm(leftDef, bySeat[leftDef.seatIndex], safeInfo, uid),
      seatTop: buildSeatVm(topDef, bySeat[topDef.seatIndex], safeInfo, uid),
      seatRight: buildSeatVm(rightDef, bySeat[rightDef.seatIndex], safeInfo, uid),
      me: {
        name: myName,
        avatar: myAvatar,
        initial: myName.slice(0, 1) || '我',
        isHost,
      },
    };
    this.setData(patch);
    this._roomCode = patch.roomCode;
  },

  // ==================== 准备 / 开始 ====================

  onPrimary() {
    if (this.data.busy) return;
    soundEngine.unlockAudio();
    soundEngine.playButtonTap();
    if (this.data.isHost) this.hostStart();
    else this.toggleReady();
  },

  hostStart() {
    if (!this._roomInfo) {
      wx.showToast({ title: '房间信息同步中，请稍候', icon: 'none' });
      return;
    }
    this.setData({ busy: true });
    const settings = room.normalizeSettings(this._roomInfo.settings);
    room
      .startRoom(this._roomId, settings)
      .then((res) => {
        if (!this._navigating) this.setData({ busy: false });
        if (!res || !res.ok) {
          wx.showToast({ title: (res && res.error) || '开始失败，请重试', icon: 'none' });
          return;
        }
        this.goGame(res.room || this._roomInfo);
      })
      .catch(() => {
        this.setData({ busy: false });
        wx.showToast({ title: '网络异常，请检查网络后重试', icon: 'none' });
      });
  },

  toggleReady() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    const nextReady = !this.data.myReady;
    room
      .setSeatReady(this._roomId, nextReady)
      .then((res) => {
        this.setData({ busy: false });
        if (!res || !res.ok) {
          wx.showToast({ title: (res && res.error) || '操作失败，请重试', icon: 'none' });
          return;
        }
        this._seats = (this._seats || []).map((s) =>
          s.ownerId === this._uid ? Object.assign({}, s, { ready: nextReady }) : s
        );
        this.applyVm(this._roomInfo, this._seats);
      })
      .catch(() => {
        this.setData({ busy: false });
        wx.showToast({ title: '网络异常，请检查网络后重试', icon: 'none' });
      });
  },

  // ==================== 座位交互 ====================

  onSeatTap(e) {
    const ds = e.currentTarget.dataset || {};
    const seatIndex = Number(ds.seat);
    const isBot = ds.bot === '1' || ds.bot === 1 || ds.bot === true || ds.bot === 'true';
    if (!isBot) {
      wx.showToast({ title: ds.role === '队友' ? '这是你的队友位，已有牌友入座' : '该位置已有牌友入座', icon: 'none' });
      return;
    }
    if (this._moving || this.data.busy) return;
    const mine = (this._seats || []).find((s) => s.ownerId === this._uid);
    if (mine && room.normalizeSeat(mine.seatIndex) === seatIndex) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this._moving = true;
    wx.showLoading({ title: '换座中…', mask: true });
    const profile = user.ensureUser();
    room
      .moveSeat(this._roomId, seatIndex, profile.nickName, profile.avatarData || '')
      .then((res) => {
        this._moving = false;
        wx.hideLoading();
        if (!res || !res.ok) {
          wx.showToast({ title: (res && res.error) || '换座失败，请重试', icon: 'none' });
          return;
        }
        this.poll();
      })
      .catch(() => {
        this._moving = false;
        wx.hideLoading();
        wx.showToast({ title: '网络异常，请检查网络后重试', icon: 'none' });
      });
  },

  // ==================== 顶栏 / 菜单 ====================

  onWatch() {
    soundEngine.unlockAudio();
    wx.showToast({ title: '观战功能暂未开放，敬请期待', icon: 'none' });
  },

  onStandUp() {
    if (this.data.leaving) return;
    soundEngine.unlockAudio();
    const isHost = this.data.isHost;
    wx.showModal({
      title: isHost ? '解散房间' : '离开房间',
      content: isHost
        ? '你是房主，离开后房间将解散，其他牌友会被请回首页。'
        : '离开后你的座位会让出，可点邀请卡片或输入房间号重新入座。',
      confirmText: isHost ? '解散' : '离开',
      cancelText: '留下',
      success: (r) => {
        if (r && r.confirm) this.doLeave();
      },
    });
  },

  doLeave() {
    if (this.data.leaving) return;
    this.setData({ leaving: true, moreOpen: false });
    this.stopPolling();
    const rid = this._roomId;
    const isHost = this.data.isHost;
    const finish = () => {
      room.clearActiveRoom();
      this.backToRule();
    };
    if (isHost) {
      room
        .closeRoom(rid, true)
        .then(finish)
        .catch(finish);
    } else {
      room
        .leaveRoom(rid)
        .then(finish)
        .catch(finish);
    }
  },

  onOpenRules() {
    soundEngine.unlockAudio();
    this.setData({ moreOpen: false });
    wx.navigateTo({ url: '/pages/rules/rules' });
  },

  onOpenInfo() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ infoOpen: true, moreOpen: false });
  },

  onCloseInfo() {
    this.setData({ infoOpen: false });
  },

  onToggleMore() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ moreOpen: !this.data.moreOpen });
  },

  onCloseMore() {
    if (!this.data.moreOpen) return;
    this.setData({ moreOpen: false });
  },

  onMoreAudio() {
    this.setData({ moreOpen: false, audioPanelOpen: true });
  },

  onMoreRules() {
    this.setData({ moreOpen: false });
    this.onOpenRules();
  },

  onMoreExit() {
    this.setData({ moreOpen: false });
    this.onStandUp();
  },

  onOpenAudio() {
    soundEngine.unlockAudio();
    this.setData({ audioPanelOpen: true });
  },

  onCloseAudio() {
    this.setData({ audioPanelOpen: false });
  },

  onTogglePanel() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ panelOpen: !this.data.panelOpen });
  },

  noop() {},

  // ==================== 跳转 ====================

  goGame(info) {
    if (this._navigating) return;
    this._navigating = true;
    this.stopPolling();
    const rid = (info && info.id) || this._roomId;
    const code = (info && info.code) || this._roomCode || '';
    wx.redirectTo({
      url: `/pages/game/game?room=${rid}&code=${encodeURIComponent(code)}`,
      fail: () => {
        this._navigating = false;
        wx.reLaunch({ url: '/pages/rule/rule' });
      },
    });
  },

  backToRule() {
    this.stopPolling();
    wx.redirectTo({
      url: '/pages/rule/rule',
      fail: () => {
        wx.reLaunch({ url: '/pages/rule/rule' });
      },
    });
  },

  handleGone(message) {
    if (this._gone) return;
    this._gone = true;
    this.stopPolling();
    if (message) wx.showToast({ title: message, icon: 'none' });
    setTimeout(() => this.backToRule(), message ? 900 : 0);
  },

  onShareAppMessage() {
    const profile = user.ensureUser();
    return {
      title: `${profile.nickName || '牌友'} 邀你加入掼蛋房间 ${this._roomCode || ''}`.trim(),
      path: invite.buildSharePath('/pages/rule/rule', profile, 'lobby', this._roomCode || ''),
    };
  },

  onShareTimeline() {
    const profile = user.ensureUser();
    return {
      title: `${profile.nickName || '牌友'} 邀你加入掼蛋房间`,
      query: invite.buildShareQuery(profile, 'lobby', this._roomCode || ''),
    };
  },
});
