const { soundEngine } = require('../../utils/sound.js');
const user = require('../../utils/user.js');
const invite = require('../../utils/invite.js');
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

/** 生成首页四人桌座位视图：真人只有自己，其余位置自动由 AI 补位 */
function buildSeatBoard(mySeat, nickName, difficulty) {
  const me = normalizeSeat(mySeat);
  const myTeam = SEAT_META[me].team;
  const diffShort = (DIFF_META[difficulty] || DIFF_META.medium).short;
  const name = String(nickName || '我').slice(0, 8);
  return SEAT_META.map((s) => {
    const isMe = s.index === me;
    const isAlly = !isMe && s.team === myTeam;
    return {
      index: s.index,
      compass: s.compass,
      posClass: s.posClass,
      teamClass: s.team === 'red' ? 'seat-team-red' : 'seat-team-blue',
      isMe,
      roleLabel: isMe ? '我' : isAlly ? '队友' : '对手',
      roleClass: isMe ? 'seat-role-me' : isAlly ? 'seat-role-ally' : 'seat-role-rival',
      occupant: isMe ? name : 'AI 补位',
      occupantClass: isMe ? 'seat-occupant-me' : 'seat-occupant-ai',
      subLabel: isMe ? `${s.teamLabel} · 已入座` : `${s.teamLabel} · ${diffShort}AI`,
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
    inviteBanner: { show: false, from: '', invite: '' },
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
  },

  onLoad() {
    this._justAcceptedInvite = false;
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
  },

  onShow() {
    this.refreshUser();
    this.refreshInvite();
    this.refreshAudio();
    this.refreshStats();
    this.restoreCloudSession();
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
  },

  /** 重建首页四人桌座位视图（我的座位、昵称、AI 难度变化时调用） */
  refreshSeatBoard(nextSeat) {
    const mySeat = normalizeSeat(nextSeat !== undefined ? nextSeat : this.data.mySeat);
    const nickName = (this.data.user && this.data.user.nickName) || '我';
    this.setData({
      mySeat,
      mySeatCompass: SEAT_META[mySeat].compass,
      seatBoard: buildSeatBoard(mySeat, nickName, this.data.difficulty),
    });
  },

  onPickSeat(e) {
    const raw = Number(e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index : NaN);
    if (!SEAT_META.some((s) => s.index === raw)) return;
    if (raw === this.data.mySeat) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    save('guandan_my_seat', raw);
    this.refreshSeatBoard(raw);
    const meta = SEAT_META[raw];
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
      wx.showToast({ title: okTitle, icon: 'none' });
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
      user
        .updateProfile({ avatarUrl: savedPath })
        .then((res) => this.applyProfileResult(res, '头像已更新'))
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
      .then((res) => this.applyProfileResult(res, '昵称已更新'))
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
    let banner = { show: false, from: '', invite: '' };
    if (pending && pending.from && !invite.isConsumed(pending)) {
      banner = { show: true, from: pending.from, invite: pending.invite || 'GUANDAN' };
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
    invite
      .acceptInvite({ invite: banner.invite, from: banner.from })
      .then((accepted) => {
        this._justAcceptedInvite = true;
        this.setData({
          inviteBanner: { show: false, from: '', invite: '' },
          invitedBy: banner.from,
          inviteLog: accepted.vmLog || invite.buildInviteLogVM(),
        });
        if (accepted.warning) this.setCloudNotice(accepted.warning);
        wx.showToast({ title: `已应邀入座，选个位置与${banner.from}切磋`, icon: 'none' });
        this.saveOptions();
      })
      .catch(() => {
        this._justAcceptedInvite = true;
        this.setData({
          inviteBanner: { show: false, from: '', invite: '' },
          invitedBy: banner.from,
        });
        this.setCloudNotice('应邀记录同步失败，已按本机记录入座');
      });
  },

  onInviteDismiss() {
    const app = getApp();
    if (app && app.globalData) app.globalData.pendingInvite = null;
    invite.dismissInvite();
    this.setData({ inviteBanner: { show: false, from: '', invite: '' } });
  },

  onCopyInviteCode() {
    const code = this.data.user.inviteCode;
    if (!code) return;
    wx.setClipboardData({
      data: code,
      success: () => {
        wx.showToast({ title: '邀请码已复制', icon: 'none' });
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
    return {
      title: `${profile.nickName} 邀你来掼蛋牌社，从 2 打到 A`,
      query: invite.buildShareQuery(profile, 'lobby'),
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
    this.setData({
      bgmOn: mix.bgmEnabled,
      soundOn: mix.voiceEnabled || mix.sfxEnabled,
      voiceOn: mix.voiceEnabled,
      sfxOn: mix.sfxEnabled,
      bgmPct: Math.round(mix.bgmVolume * 100),
      voicePct: Math.round(mix.voiceVolume * 100),
      sfxPct: Math.round(mix.sfxVolume * 100),
    });
  },

  onPickDifficulty(e) {
    const key = e.currentTarget.dataset.key;
    if (DIFFICULTIES.indexOf(key) === -1) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ difficulty: key, diffDesc: DIFF_META[key].desc });
    this.refreshSeatBoard();
    save('guandan_difficulty', key);
  },

  onPickLevel(e) {
    const value = Number(e.currentTarget.dataset.value);
    if (!LEVEL_OPTIONS.some((l) => l.value === value)) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ startingLevel: value });
    save('guandan_start_level', value);
  },

  onPickTribute(e) {
    const enabled = e.currentTarget.dataset.value === 'on';
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ enableTribute: enabled });
    save('guandan_enable_tribute', enabled);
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
    soundEngine.unlockAudio();
    // 应邀后的第一次开局保留受邀标识，让牌桌显示邀请人；之后主动开局清除上一局遗留的应邀标记
    if (this._justAcceptedInvite) {
      this._justAcceptedInvite = false;
    } else {
      invite.clearInvitedBy();
      if (this.data.invitedBy) this.setData({ invitedBy: '' });
    }
    this.saveOptions();
    wx.navigateTo({ url: '/pages/game/game' });
  },
});
