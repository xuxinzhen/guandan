Page({
  data: {
    navTop: 20,
    capsuleInset: 100,
  },

  onLoad() {
    const layout = require('../../utils/ui.js').getWindowMetrics();
    this.setData({
      navTop: Math.max(4, layout.statusBarHeight + 6),
      capsuleInset: layout.capsuleInsetRight,
    });
    try {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {}
  },

  onShareAppMessage() {
    return {
      title: '掼蛋核心规则速查：两副牌 108 张，从 2 打到 A',
      path: '/pages/index/index',
    };
  },

  onShareTimeline() {
    return {
      title: '掼蛋核心规则速查：两副牌 108 张，从 2 打到 A',
    };
  },

  goBack() {
    wx.navigateBack({
      fail: () => {
        wx.reLaunch({ url: '/pages/index/index' });
      },
    });
  },
});
