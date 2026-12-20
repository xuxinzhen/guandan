/**
 * 右侧邀请面板（规则页 / 房间页共用）：
 * - 微信：转发给微信好友或群聊，附上应邀牌友记录，可逐个再邀请；
 * - 好友：本机应邀过的牌友列表；
 * - 招募：房间号与加入方式说明（招募广场尚未开放）。
 * 小程序无法枚举微信好友列表，这里只展示真实可用的分享入口与应邀记录。
 */
const invite = require('../../utils/invite.js');

Component({
  properties: {
    roomCode: {
      type: String,
      value: '',
    },
  },

  data: {
    tab: 'wechat',
    tabs: [
      { key: 'wechat', label: '微信' },
      { key: 'friends', label: '好友' },
      { key: 'recruit', label: '招募' },
    ],
    friends: [],
    hasFriends: false,
  },

  lifetimes: {
    attached() {
      this.loadFriends();
    },
  },

  pageLifetimes: {
    show() {
      this.loadFriends();
    },
  },

  methods: {
    onPickTab(e) {
      const key = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.key : '';
      if (!key || key === this.data.tab) return;
      this.setData({ tab: key });
      if (key === 'friends' || key === 'wechat') this.loadFriends();
    },

    loadFriends() {
      let list = [];
      try {
        list = invite.buildInviteLogVM(invite.readInviteLog());
      } catch (e) {
        list = [];
      }
      const friends = (Array.isArray(list) ? list : []).slice(0, 10).map((item, idx) => ({
        key: item.key || String(idx),
        name: item.from || '牌友',
        initial: item.initial || String(item.from || '牌').slice(0, 1),
        sub: '已应邀 · ' + (item.timeText || '刚刚'),
      }));
      this.setData({ friends, hasFriends: friends.length > 0 });
    },

    noop() {},
  },
});
