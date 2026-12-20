try {
  require('@tencent-ai/workbuddy-analytics').init({ applicationId: '__WORKBUDDY_APPLICATION_ID__' });
} catch (_) {}

const { soundEngine } = require('./utils/sound.js');
const user = require('./utils/user.js');
const invite = require('./utils/invite.js');

App({
  globalData: {
    appName: '掼蛋牌社',
    user: null,
    pendingInvite: null,
  },

  onLaunch(options) {
    // 预热本地音频设置，避免首次进入牌桌时读存储延迟
    try {
      soundEngine.loadPersistedMix();
      soundEngine.prepare();
    } catch (_) {}
    try {
      this.globalData.user = user.ensureUser();
    } catch (_) {}
    this.captureInvite(options);
  },

  onShow(options) {
    try {
      soundEngine.onAppShow();
    } catch (_) {}
    this.captureInvite(options);
  },

  onHide() {
    try {
      soundEngine.onAppHide();
    } catch (_) {}
  },

  // 从微信分享卡片 / 群聊邀请进入时，解析邀请参数并暂存，供大厅弹出"应邀开局"
  captureInvite(options) {
    try {
      const inv = invite.parseInviteOptions(options && options.query);
      if (!inv) return;
      if (invite.storePendingInvite(inv)) {
        this.globalData.pendingInvite = inv;
      }
    } catch (_) {}
  },
});
