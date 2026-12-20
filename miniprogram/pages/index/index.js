const { soundEngine, VOICE_PACKS } = require('../../utils/sound.js');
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
    voicePack: 'sweet',
    voicePacks: VOICE_PACKS,
    audioPanelOpen: false,
    stats: { rounds: 0, wins: 0, matches: 0, matchWins: 0 },
    winRate: 0,
    pageTop: 24,
    capsuleInset: 100,
    versionText: version.getVersionText(),
  },

  onLoad() {
    const layout = ui.getWindowMetrics();
    const pageTop = Math.max(24, layout.statusBarHeight + 12);
    const savedDiff = readOption('guandan_difficulty', 'medium');
    const difficulty = DIFFICULTIES.indexOf(savedDiff) !== -1 ? savedDiff : 'medium';
    let startingLevel = Number(readOption('guandan_start_level', 2));
    if (!LEVEL_OPTIONS.some((l) => l.value === startingLevel)) startingLevel = 2;
    const tributeRaw = readOption('guandan_enable_tribute', true);
    const enableTribute = tributeRaw !== false && tributeRaw !== '0';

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
    });
    this.refreshUser();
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
  },

  applyProfileResult(res, okTitle) {
    const app = getApp();
    if (app && app.globalData) app.globalData.user = res.profile;
    this.setData({ user: user.buildUserVM(res.profile) });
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
    this.setData({
      inviteBanner: banner,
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
        this.setData({
          inviteBanner: { show: false, from: '', invite: '' },
          inviteLog: accepted.vmLog || invite.buildInviteLogVM(),
        });
        if (accepted.warning) this.setCloudNotice(accepted.warning);
        wx.showToast({ title: `已应邀，与${banner.from}隔空切磋`, icon: 'none' });
        this.saveOptions();
        wx.navigateTo({ url: '/pages/game/game' });
      })
      .catch(() => {
        this.setData({ inviteBanner: { show: false, from: '', invite: '' } });
        this.setCloudNotice('应邀记录同步失败，已按本机记录开局');
        this.saveOptions();
        wx.navigateTo({ url: '/pages/game/game' });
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
      voicePack: mix.voicePack,
    });
  },

  onPickVoicePack(e) {
    const packId = e.currentTarget.dataset.pack;
    if (!packId) return;
    soundEngine.setVoicePack(packId, true);
    this.refreshAudio();
  },

  onPickDifficulty(e) {
    const key = e.currentTarget.dataset.key;
    if (DIFFICULTIES.indexOf(key) === -1) return;
    soundEngine.unlockAudio();
    soundEngine.playSelect();
    this.setData({ difficulty: key, diffDesc: DIFF_META[key].desc });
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
    // 主动开局：清除上一局遗留的"应邀"标记
    invite.clearInvitedBy();
    this.saveOptions();
    wx.navigateTo({ url: '/pages/game/game' });
  },
});
