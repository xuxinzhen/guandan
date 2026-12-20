/**
 * 好友同玩 · 横屏规则设置页（小程序入口页）：
 * - 选择规则（过几 / 进贡 / 升级 / 出牌时间 / 观战 / 发牌类型 / 翻倍）→ 创建房间；
 * - 好友点开邀请卡片直接入座；也可输入房间号加入；退出后可从「回到刚才牌桌」重进。
 */
const { soundEngine } = require('../../utils/sound.js');
const user = require('../../utils/user.js');
const invite = require('../../utils/invite.js');
const room = require('../../utils/room.js');
const ui = require('../../utils/ui.js');
const version = require('../../utils/version.js');

const RULE_KEY = 'guandan_rule_settings';
const RECENT_TTL_MS = 2 * 3600 * 1000;

const DEFAULT_SEL = {
  winRule: 'passA',
  enableTribute: 'on',
  doubleDownDelta: '3',
  turnSeconds: '30',
  spectate: 'off',
  dealMode: 'random',
  doubleMode: 'none',
};

const GROUP_DEFS = [
  {
    key: 'winRule',
    label: '规则',
    options: [
      { value: 'pass6', label: '过6（6必打）' },
      { value: 'pass10', label: '过10（10必打）' },
      { value: 'passA', label: '过A（A必打）' },
      { value: 'passA2', label: '过A翻山（3把不过回2）' },
    ],
  },
  {
    key: 'enableTribute',
    label: '进贡',
    options: [
      { value: 'on', label: '进贡' },
      { value: 'off', label: '不进贡' },
    ],
  },
  {
    key: 'doubleDownDelta',
    label: '升级',
    options: [
      { value: '3', label: '双上升3级' },
      { value: '4', label: '双上升4级' },
    ],
  },
  {
    key: 'turnSeconds',
    label: '出牌时间',
    options: [
      { value: '15', label: '15s' },
      { value: '30', label: '30s' },
      { value: '0', label: '无托管' },
    ],
  },
  {
    key: 'spectate',
    label: '观战',
    options: [
      { value: 'off', label: '禁止观战' },
      { value: 'live', label: '实时观战', disabled: true },
      { value: 'delay', label: '延迟1局观战', disabled: true },
    ],
  },
  {
    key: 'dealMode',
    label: '发牌类型',
    options: [
      { value: 'random', label: '随机发牌' },
      { value: 'noShuffle', label: '不洗牌', disabled: true },
      { value: 'ai', label: 'AI精选牌局', disabled: true },
    ],
  },
  {
    key: 'doubleMode',
    label: '翻倍',
    options: [
      { value: 'none', label: '炸弹不翻倍' },
      { value: 'four', label: '4炸起翻倍', disabled: true },
      { value: 'sf', label: '同花顺起翻倍', disabled: true },
    ],
  },
];

const GOAL_LABELS = { pass6: '过6', pass10: '过10', passA: '过A', passA2: '过A翻山' };

function buildGroups(sel) {
  return GROUP_DEFS.map((g) => ({
    key: g.key,
    label: g.label,
    options: g.options.map((o) => ({
      value: o.value,
      label: o.label,
      disabled: Boolean(o.disabled),
      on: sel[g.key] === o.value,
    })),
  }));
}

function loadSel() {
  let raw = null;
  try {
    raw = wx.getStorageSync(RULE_KEY);
  } catch (e) {
    raw = null;
  }
  const saved = raw && typeof raw === 'object' ? raw : {};
  const sel = Object.assign({}, DEFAULT_SEL);
  GROUP_DEFS.forEach((g) => {
    const v = saved[g.key] === undefined || saved[g.key] === null ? '' : String(saved[g.key]);
    const ok = g.options.some((o) => !o.disabled && o.value === v);
    if (ok) sel[g.key] = v;
  });
  return sel;
}

function toSettings(sel, base) {
  const src = base && typeof base === 'object' ? base : {};
  return room.normalizeSettings({
    difficulty: src.difficulty || 'medium',
    startingLevel: src.startingLevel || 2,
    enableTribute: sel.enableTribute !== 'off',
    winRule: sel.winRule,
    doubleDownDelta: Number(sel.doubleDownDelta),
    turnSeconds: Number(sel.turnSeconds),
    spectate: sel.spectate,
    dealMode: sel.dealMode,
    doubleMode: sel.doubleMode,
  });
}

function summarize(sel) {
  const parts = ['经典'];
  parts.push(GOAL_LABELS[sel.winRule] || '过A');
  parts.push(sel.enableTribute === 'off' ? '不进贡' : '进贡');
  parts.push(sel.doubleDownDelta === '4' ? '双上升4级' : '双上升3级');
  parts.push(sel.turnSeconds === '0' ? '出牌不限时' : `出牌时间${sel.turnSeconds}s`);
  parts.push(sel.dealMode === 'random' ? '随机发牌' : '经典发牌');
  return parts.join(' · ');
}

function readBaseOptions() {
  let difficulty = 'medium';
  let startingLevel = 2;
  try {
    const d = wx.getStorageSync('guandan_difficulty');
    if (d === 'easy' || d === 'hard') difficulty = d;
    const lv = Number(wx.getStorageSync('guandan_start_level'));
    if ([2, 5, 10, 14].indexOf(lv) !== -1) startingLevel = lv;
  } catch (e) {}
  return { difficulty, startingLevel };
}

function readStats() {
  let raw = null;
  try {
    raw = wx.getStorageSync('guandan_stats');
  } catch (e) {
    raw = null;
  }
  if (raw && typeof raw === 'object') {
    return {
      rounds: Number(raw.rounds) || 0,
      wins: Number(raw.wins) || 0,
      matches: Number(raw.matches) || 0,
      matchWins: Number(raw.matchWins) || 0,
    };
  }
  return { rounds: 0, wins: 0, matches: 0, matchWins: 0 };
}

Page({
  data: {
    navTop: 6,
    capsuleInset: 100,
    safeBottom: 0,
    sel: DEFAULT_SEL,
    groups: buildGroups(DEFAULT_SEL),
    selectionSummary: '',
    user: user.buildUserVM(null),
    roomBusy: false,
    panelOpen: true,
    joinDialog: false,
    joinCode: '',
    joinBusy: false,
    loginDialog: { show: false, text: '', busy: false, allowGuest: false },
    invitePrompt: null,
    statsDialog: false,
    detailDialog: false,
    audioPanelOpen: false,
    stats: { rounds: 0, wins: 0, matches: 0, matchWins: 0 },
    winRate: 0,
    recentRoom: null,
    versionText: version.getVersionText(),
  },

  onLoad(query) {
    this._creating = false;
    this._joining = false;
    this._invite = null;
    this._afterLogin = null;
    const layout = ui.getWindowMetrics();
    const sel = loadSel();
    this.setData({
      navTop: Math.max(4, layout.navTop || 6),
      capsuleInset: layout.capsuleInsetRight,
      safeBottom: layout.bottomOverlap || 0,
      sel,
      groups: buildGroups(sel),
      selectionSummary: summarize(sel),
      user: user.buildUserVM(user.ensureUser()),
    });
    this._baseOptions = readBaseOptions();
    try {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {}
    this.handleQuery(query);
  },

  onShow() {
    const profile = user.ensureUser();
    this.setData({ user: user.buildUserVM(profile) });
    this.refreshStats();
    this.refreshRecentRoom();
  },

  onResize() {
    const layout = ui.getWindowMetrics();
    this.setData({
      navTop: Math.max(4, layout.navTop || 6),
      capsuleInset: layout.capsuleInsetRight,
      safeBottom: layout.bottomOverlap || 0,
    });
  },

  // ==================== 邀请入座 / 房间号加入 ====================

  /** 解析分享卡片参数：带牌桌号的邀请直接入座（未登录时先弹登录） */
  handleQuery(query) {
    const inv = invite.parseInviteOptions(query);
    if (!inv || !inv.room) return;
    this._invite = inv;
    room.clearRecentRoom();
    if (this.data.recentRoom) this.setData({ recentRoom: null });
    if (room.isLoggedIn()) {
      this.joinInviteRoom();
      return;
    }
    this.setData({
      invitePrompt: { from: inv.from, room: inv.room, busy: false, error: '', needLogin: true },
    });
  },

  joinInviteRoom() {
    const inv = this._invite;
    if (!inv || !inv.room || this._joining) return;
    if (!room.isLoggedIn()) {
      this._afterLogin = () => this.joinInviteRoom();
      this.setData({ loginDialog: { show: true, text: '微信登录后即可应邀入座', busy: false, allowGuest: false } });
      return;
    }
    this._joining = true;
    const prev = this.data.invitePrompt || { from: inv.from, room: inv.room };
    const prompt = Object.assign({}, prev, { busy: true, error: '', needLogin: false });
    this.setData({ invitePrompt: prompt });
    const profile = user.ensureUser();
    room
      .joinRoomByCode(inv.room, -1, profile.nickName)
      .then((res) => {
        this._joining = false;
        if (!res.ok) {
          if (res.needLogin) {
            this.setData({ invitePrompt: null });
            this._afterLogin = () => this.joinInviteRoom();
            this.setData({ loginDialog: { show: true, text: '微信登录后即可应邀入座', busy: false, allowGuest: false } });
            return;
          }
          const msg = res.error || '入座失败，请稍后重试';
          this.setData({ invitePrompt: Object.assign({}, prompt, { busy: false, error: msg }) });
          return;
        }
        this.setData({ invitePrompt: null });
        try {
          invite.acceptInvite(inv);
        } catch (e) {}
        this.goRoom(res.room);
      })
      .catch(() => {
        this._joining = false;
        this.setData({ invitePrompt: Object.assign({}, prompt, { busy: false, error: '网络异常，请检查网络后重试' }) });
      });
  },

  onInviteRetry() {
    this.joinInviteRoom();
  },

  onInviteDismiss() {
    this._invite = null;
    this.setData({ invitePrompt: null });
    this.refreshRecentRoom();
  },

  goRoom(roomInfo) {
    if (!roomInfo || !roomInfo.id) return;
    wx.redirectTo({
      url: `/pages/room/room?room=${roomInfo.id}&code=${encodeURIComponent(roomInfo.code || '')}`,
      fail: () => {
        wx.reLaunch({ url: '/pages/rule/rule' });
      },
    });
  },

  // ==================== 规则选择 ====================

  onPickCategory(e) {
    const key = e.currentTarget.dataset.key;
    if (key === 'classic') return;
    soundEngine.unlockAudio();
    wx.showToast({ title: '复式 / 转蛋 / 三人玩法敬请期待，当前仅支持经典掼蛋', icon: 'none' });
  },

  onPickRule(e) {
    const ds = e.currentTarget.dataset || {};
    const key = ds.key;
    const value = String(ds.value);
    const group = GROUP_DEFS.find((g) => g.key === key);
    if (!group) return;
    const opt = group.options.find((o) => o.value === value);
    if (!opt) return;
    if (opt.disabled) {
      wx.showToast({ title: '该选项暂未开放，敬请期待', icon: 'none' });
      return;
    }
    if (this.data.sel[key] === value) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    const sel = Object.assign({}, this.data.sel, { [key]: value });
    this.setData({ sel, groups: buildGroups(sel), selectionSummary: summarize(sel) });
    this.saveSel();
  },

  saveSel() {
    const sel = this.data.sel;
    try {
      wx.setStorageSync(RULE_KEY, sel);
    } catch (e) {}
    try {
      wx.setStorageSync('guandan_enable_tribute', sel.enableTribute !== 'off');
    } catch (e) {}
  },

  // ==================== 创建房间 ====================

  onCreateRoom() {
    if (this.data.roomBusy) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    if (!room.isLoggedIn()) {
      this._afterLogin = () => this.doCreateRoom();
      this.setData({ loginDialog: { show: true, text: '微信登录后即可创建房间、邀请好友入座', busy: false, allowGuest: true } });
      return;
    }
    this.doCreateRoom();
  },

  doCreateRoom() {
    if (this._creating) return;
    this._creating = true;
    this.setData({ roomBusy: true });
    this.saveSel();
    const profile = user.ensureUser();
    const settings = toSettings(this.data.sel, this._baseOptions);
    this._baseOptions = { difficulty: settings.difficulty, startingLevel: settings.startingLevel };
    room
      .createRoom({
        name: profile.nickName || '牌友',
        seatIndex: 0,
        settings,
      })
      .then((res) => {
        this._creating = false;
        this.setData({ roomBusy: false });
        if (!res.ok) {
          if (res.needLogin) {
            this._afterLogin = () => this.doCreateRoom();
            this.setData({ loginDialog: { show: true, text: '微信登录后即可创建房间、邀请好友入座', busy: false, allowGuest: true } });
            return;
          }
          wx.showToast({ title: res.error || '创建房间失败，请稍后重试', icon: 'none' });
          return;
        }
        room.clearRecentRoom();
        this.setData({ recentRoom: null });
        this.goRoom(res.room);
      })
      .catch(() => {
        this._creating = false;
        this.setData({ roomBusy: false });
        wx.showToast({ title: '创建房间失败，请检查网络后重试', icon: 'none' });
      });
  },

  // ==================== 加入房间 ====================

  onOpenJoin() {
    if (this.data.joinBusy) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ joinDialog: true, joinCode: '' });
  },

  onCloseJoin() {
    if (this.data.joinBusy) return;
    this.setData({ joinDialog: false });
  },

  onJoinCodeInput(e) {
    const raw = String((e.detail && e.detail.value) || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
    this.setData({ joinCode: raw });
  },

  onConfirmJoin() {
    if (this.data.joinBusy) return;
    const code = String(this.data.joinCode || '').trim().toUpperCase();
    if (code.length < 4) {
      wx.showToast({ title: '请输入房间号', icon: 'none' });
      return;
    }
    soundEngine.unlockAudio();
    this.requestJoin(code);
  },

  requestJoin(code) {
    if (!room.isLoggedIn()) {
      this._afterLogin = () => this.confirmJoinCode(code);
      this.setData({ joinDialog: false, loginDialog: { show: true, text: '微信登录后即可加入好友房间', busy: false, allowGuest: false } });
      return;
    }
    this.confirmJoinCode(code);
  },

  confirmJoinCode(code) {
    if (this.data.joinBusy) return;
    this.setData({ joinBusy: true });
    const profile = user.ensureUser();
    room
      .joinRoomByCode(code, -1, profile.nickName)
      .then((res) => {
        this.setData({ joinBusy: false });
        if (!res.ok) {
          wx.showToast({ title: res.error || '加入房间失败', icon: 'none' });
          return;
        }
        this.setData({ joinDialog: false });
        this.goRoom(res.room);
      })
      .catch(() => {
        this.setData({ joinBusy: false });
        wx.showToast({ title: '网络异常，请检查网络后重试', icon: 'none' });
      });
  },

  onJoinCodeTap() {
    // 兼容输入框点击聚焦（无额外逻辑）
  },

  // ==================== 登录 ====================

  onWechatLogin() {
    if (this.data.loginDialog.busy) return;
    soundEngine.unlockAudio();
    this.setData({ loginDialog: Object.assign({}, this.data.loginDialog, { busy: true }) });
    user
      .wechatLogin()
      .then((res) => {
        const app = getApp();
        if (app && app.globalData) app.globalData.user = res.profile;
        this.setData({
          user: user.buildUserVM(res.profile),
          loginDialog: Object.assign({}, this.data.loginDialog, { busy: false }),
        });
        if (res.error) {
          wx.showToast({ title: (res.error && res.error.message) || '微信登录失败，请重试', icon: 'none' });
          return;
        }
        this.finishLogin();
      })
      .catch(() => {
        this.setData({ loginDialog: Object.assign({}, this.data.loginDialog, { busy: false }) });
        wx.showToast({ title: '微信登录失败，请稍后重试', icon: 'none' });
      });
  },

  finishLogin() {
    const fn = this._afterLogin;
    this._afterLogin = null;
    this.setData({
      loginDialog: { show: false, text: '', busy: false, allowGuest: false },
      user: user.buildUserVM(user.ensureUser()),
    });
    this.refreshStats();
    this.refreshRecentRoom();
    if (typeof fn === 'function') fn();
  },

  onLoginCancel() {
    this._afterLogin = null;
    this.setData({ loginDialog: { show: false, text: '', busy: false, allowGuest: false } });
    this.refreshRecentRoom();
  },

  /** 游客单机试玩：不登录也能和 3 个 AI 打一局 */
  onGuestLocal() {
    this._afterLogin = null;
    this.setData({ loginDialog: { show: false, text: '', busy: false, allowGuest: false } });
    this.saveSel();
    try {
      wx.setStorageSync('guandan_my_seat', 0);
    } catch (e) {}
    soundEngine.unlockAudio();
    wx.navigateTo({ url: '/pages/game/game' });
  },

  // ==================== 最近牌桌 / 战绩 / 详情 ====================

  refreshRecentRoom() {
    if (!room.isLoggedIn()) {
      if (this.data.recentRoom) this.setData({ recentRoom: null });
      return;
    }
    const recent = room.readRecentRoom();
    if (!recent || !recent.code) {
      if (this.data.recentRoom) this.setData({ recentRoom: null });
      return;
    }
    if (recent.savedAt && Date.now() - recent.savedAt > RECENT_TTL_MS) {
      room.clearRecentRoom();
      this.setData({ recentRoom: null });
      return;
    }
    this.setData({ recentRoom: { code: recent.code, seatIndex: recent.seatIndex } });
  },

  onRejoinRecent() {
    const rec = this.data.recentRoom;
    if (!rec || this._joining) return;
    soundEngine.unlockAudio();
    this._joining = true;
    wx.showLoading({ title: '正在回到牌桌…', mask: true });
    const profile = user.ensureUser();
    room
      .joinRoomByCode(rec.code, rec.seatIndex, profile.nickName)
      .then((res) => {
        this._joining = false;
        wx.hideLoading();
        if (!res.ok) {
          wx.showToast({ title: res.error || '牌桌已不存在', icon: 'none' });
          if (!/网络/.test(String(res.error || ''))) {
            room.clearRecentRoom();
            this.setData({ recentRoom: null });
          }
          return;
        }
        room.clearRecentRoom();
        this.goRoom(res.room);
      })
      .catch(() => {
        this._joining = false;
        wx.hideLoading();
        wx.showToast({ title: '网络异常，请检查网络后重试', icon: 'none' });
      });
  },

  onDismissRecent() {
    room.clearRecentRoom();
    this.setData({ recentRoom: null });
  },

  refreshStats() {
    const stats = readStats();
    const winRate = stats.rounds > 0 ? Math.round((stats.wins / stats.rounds) * 100) : 0;
    this.setData({ stats, winRate });
  },

  onOpenStats() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.refreshStats();
    this.setData({ statsDialog: true });
  },

  onCloseStats() {
    this.setData({ statsDialog: false });
  },

  onOpenDetail() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ detailDialog: true });
  },

  onCloseDetail() {
    this.setData({ detailDialog: false });
  },

  onOpenAudio() {
    soundEngine.unlockAudio();
    this.setData({ audioPanelOpen: true });
  },

  onCloseAudio() {
    this.setData({ audioPanelOpen: false });
  },

  onGoRules() {
    wx.navigateTo({ url: '/pages/rules/rules' });
  },

  onTogglePanel() {
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ panelOpen: !this.data.panelOpen });
  },

  noop() {},

  onShareAppMessage() {
    const profile = user.ensureUser();
    return {
      title: `${profile.nickName || '牌友'} 邀你来打掼蛋 · 好友同玩`,
      path: invite.buildSharePath('/pages/rule/rule', profile, 'lobby', ''),
    };
  },

  onShareTimeline() {
    const profile = user.ensureUser();
    return {
      title: `${profile.nickName || '牌友'} 邀你来打掼蛋 · 好友同玩`,
      query: invite.buildShareQuery(profile, 'lobby', ''),
    };
  },
});
