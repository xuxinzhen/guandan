/* 运行时冒烟测试：微信登录（云服务）、邀请分享/应邀、牌桌页加载（用 stub 模拟 wx 与云端） */
const path = require('path');
const Module = require('module');

const storage = {};
const calls = [];
function makeAudioCtx() {
  return new Proxy(
    {},
    {
      get(t, p) {
        if (p in t) return t[p];
        return () => {};
      },
      set(t, p, v) {
        t[p] = v;
        return true;
      },
    }
  );
}

// ---------- 模拟 WorkBuddy 云服务（与 utils/cloud.js 相同的模块形状） ----------
function createFakeCloud() {
  const state = {
    session: null,
    profiles: [],
    accepts: [],
    nextProfileId: 1,
    nextAcceptId: 1,
    rejectLogin: false,
  };
  const uid = () => (state.session && state.session.user ? state.session.user.id : '');
  const myProfile = () => state.profiles.find((p) => p.owner_id === uid()) || null;
  const denied = { code: '42501', message: 'permission denied' };

  function from(table) {
    const ctx = { table, action: 'select', payload: null, filterId: null };
    const exec = () => {
      const cur = uid();
      if (!cur) return { data: null, error: denied };
      if (table === 'player_profiles') {
        if (ctx.action === 'select') return { data: myProfile(), error: null };
        if (ctx.action === 'insert') {
          if (state.profiles.some((p) => p.invite_code === ctx.payload.invite_code)) {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          }
          const row = Object.assign(
            {
              id: state.nextProfileId++,
              owner_id: cur,
              avatar_url: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            ctx.payload
          );
          state.profiles.push(row);
          return { data: [Object.assign({}, row)], error: null };
        }
        if (ctx.action === 'update') {
          const rows = state.profiles.filter((p) => p.id === ctx.filterId && p.owner_id === cur);
          rows.forEach((r) => Object.assign(r, ctx.payload));
          return { data: rows.map((r) => Object.assign({}, r)), error: null };
        }
      }
      if (table === 'invite_accepts') {
        if (ctx.action === 'insert') {
          const row = Object.assign(
            {
              id: state.nextAcceptId++,
              owner_id: cur,
              created_at: new Date().toISOString(),
            },
            ctx.payload
          );
          state.accepts.push(row);
          return { data: [Object.assign({}, row)], error: null };
        }
        return { data: [], error: null };
      }
      if (table === 'game_rooms' || table === 'game_room_seats' || table === 'game_room_views' || table === 'game_room_actions') {
        return { data: [], error: null };
      }
      return { data: null, error: { code: '42P01', message: 'unknown table' } };
    };
    const api = {
      select() {
        return api;
      },
      insert(payload) {
        ctx.action = 'insert';
        ctx.payload = payload;
        return api;
      },
      update(payload) {
        ctx.action = 'update';
        ctx.payload = payload;
        return api;
      },
      upsert(payload) {
        ctx.action = 'update';
        ctx.payload = payload;
        return api;
      },
      delete() {
        ctx.action = 'delete';
        return api;
      },
      eq(col, val) {
        ctx.filterId = val;
        return api;
      },
      gt() {
        return api;
      },
      in() {
        return api;
      },
      is() {
        return api;
      },
      order() {
        return api;
      },
      limit() {
        return api;
      },
      maybeSingle() {
        const r = exec();
        if (r.error) return Promise.resolve(r);
        return Promise.resolve({ data: Array.isArray(r.data) ? r.data[0] || null : r.data, error: null });
      },
      then(onFulfilled, onRejected) {
        return Promise.resolve(exec()).then(onFulfilled, onRejected);
      },
    };
    return api;
  }

  const cloud = {
    auth: {
      async signInWithWechat(code, appid) {
        if (!code) return { data: null, error: { message: '缺少登录凭证' } };
        if (state.rejectLogin) {
          return { data: null, error: { kind: 'forbidden', status: 403, message: '小程序未授权给 WorkBuddy' } };
        }
        state.session = {
          accessToken: 'mock-token',
          user: { id: 'cloud_uid_1', provider: 'wechat', isAnonymous: false },
        };
        return { data: state.session, error: null };
      },
      async getSession() {
        return { data: state.session, error: null };
      },
      async signOut() {
        state.session = null;
        return { data: null, error: null };
      },
    },
    database: {
      from,
      async rpc(name, args) {
        const cur = uid();
        if (!cur) return { data: null, error: denied };
        if (name === 'bump_my_share_count') {
          const p = myProfile();
          if (!p) return { data: null, error: null };
          p.share_count = (Number(p.share_count) || 0) + 1;
          return { data: p.share_count, error: null };
        }
        if (name === 'get_my_invite_accepts') {
          const p = myProfile();
          if (!p) return { data: [], error: null };
          const limit = (args && args.limit_count) || 12;
          const rows = state.accepts
            .filter((a) => a.invite_code === p.invite_code)
            .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
            .slice(0, limit)
            .map((a) => ({
              from_name: a.accepter_name,
              from_code: a.invite_code,
              accepted_at: a.created_at,
            }));
          return { data: rows, error: null };
        }
        return { data: null, error: { message: 'unknown rpc' } };
      },
    },
  };
  return {
    cloud,
    state,
    moduleExports: { cloud, publicConfig: { endpoint: 'https://mock.local', publishableKey: 'mock-key' } },
  };
}

const fakeCloud = createFakeCloud();
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === './cloud.js' && parent && /utils[\\/](user|invite|room)\.js$/.test(parent.filename)) {
    return fakeCloud.moduleExports;
  }
  return origLoad.apply(this, arguments);
};

global.wx = {
  getStorageSync: (k) => (k in storage ? storage[k] : ''),
  setStorageSync: (k, v) => {
    storage[k] = v;
  },
  removeStorageSync: (k) => {
    delete storage[k];
  },
  login: (o) => {
    calls.push('login');
    setTimeout(() => o.success({ code: 'mock_code_123' }), 0);
  },
  createInnerAudioContext: () => makeAudioCtx(),
  createWebAudioContext: () => undefined,
  setInnerAudioOption: () => {},
  navigateTo: (o) => calls.push('navigateTo:' + o.url),
  reLaunch: (o) => calls.push('reLaunch:' + o.url),
  navigateBack: () => calls.push('navigateBack'),
  showToast: (o) => calls.push('toast:' + o.title),
  showModal: (o) => {
    o.success && o.success({ confirm: true });
  },
  setClipboardData: (o) => {
    calls.push('clipboard:' + o.data);
    o.success && o.success();
  },
  getFileSystemManager: () => ({
    saveFile: (o) => o.success({ savedFilePath: '/saved/avatar.png' }),
    readFile: (o) =>
      o.success({
        data: o.filePath === '/tmp/avatar_small.jpg' ? '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==' : '',
      }),
  }),
  compressImage: (o) => {
    if (o.src === '/saved/avatar.png' || o.src === 'wxfile://tmp_avatar') {
      o.success({ tempFilePath: '/tmp/avatar_small.jpg' });
    } else if (o.fail) {
      o.fail({ errMsg: 'compress fail' });
    }
  },
  getSystemInfoSync: () => ({
    platform: 'devtools',
    windowWidth: mockWindow.windowWidth,
    windowHeight: mockWindow.windowHeight,
    statusBarHeight: mockWindow.statusBarHeight,
  }),
  getMenuButtonBoundingClientRect: () => ({
    top: mockWindow.statusBarHeight + 4,
    bottom: mockWindow.statusBarHeight + 36,
    left: mockWindow.windowWidth - 94,
    right: mockWindow.windowWidth - 7,
    width: 87,
    height: 32,
  }),
  onAudioInterruptionBegin: (fn) => {
    audioInterrupt.begin = fn;
  },
  onAudioInterruptionEnd: (fn) => {
    audioInterrupt.end = fn;
  },
};
const mockWindow = { windowWidth: 375, windowHeight: 667, statusBarHeight: 20 };
const audioInterrupt = { begin: null, end: null };

let appInstance = null;
global.App = (cfg) => {
  appInstance = Object.assign({}, cfg);
};
let pageCfg = null;
global.Page = (cfg) => {
  pageCfg = cfg;
};
global.getApp = () => appInstance;

function setData(patch) {
  for (const k of Object.keys(patch)) this.data[k] = patch[k];
}
function instantiate(cfg) {
  const inst = Object.assign({}, cfg);
  inst.data = JSON.parse(JSON.stringify(cfg.data || {}));
  inst.setData = setData;
  return inst;
}
function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
const assert = (cond, msg) => {
  if (!cond) {
    console.error('断言失败:', msg);
    process.exitCode = 1;
  } else {
    console.log('  ✓', msg);
  }
};

(async () => {
  const MP = path.join(__dirname, '..', 'miniprogram');
  require(path.join(MP, 'app.js'));
  assert(Boolean(appInstance), 'App 已注册');
  appInstance.onLaunch({ query: {} });

  // ---------- 大厅页 ----------
  require(path.join(MP, 'pages/index/index.js'));
  const index = instantiate(pageCfg);
  index.onLoad();
  await wait(20);
  console.log('[大厅] 初始状态');
  assert(index.data.user.loggedIn === false, '初始为未登录');
  assert(/^[A-Z2-9]{6}$/.test(index.data.user.inviteCode), '生成 6 位邀请码: ' + index.data.user.inviteCode);
  assert(index.data.user.nickName.length > 0, '已有默认昵称: ' + index.data.user.nickName);
  assert(/^v\d+\.\d+\.\d+$/.test(index.data.versionText), '首页版本号: ' + index.data.versionText);
  assert(index.data.capsuleInset > 0, '首页右上角版本号避让胶囊: ' + index.data.capsuleInset + 'px');
  assert(index.data.seatBoard.length === 4, '四人桌座位已生成: ' + index.data.seatBoard.length + ' 席');
  assert(index.data.mySeat === 0 && index.data.seatBoard[0].isMe === true, '默认入座南位');
  assert(index.data.seatBoard[2].roleLabel === '队友' && index.data.seatBoard[1].roleLabel === '对手', '默认北位为队友、东位为对手');
  assert(index.data.seatBoard.filter((s) => s.occupant === 'AI 补位').length === 3, '其余三席默认显示 AI 补位');
  index.onPickSeat({ currentTarget: { dataset: { index: 1 } } });
  assert(index.data.mySeat === 1 && index.data.mySeatCompass === '东', '可自选入座东位');
  assert(index.data.seatBoard[3].roleLabel === '队友' && index.data.seatBoard[0].roleLabel === '对手', '入座东位后西位为队友、南位为对手');
  assert(storage.guandan_my_seat === 1, '选座结果已保存: guandan_my_seat=' + storage.guandan_my_seat);
  index.onPickSeat({ currentTarget: { dataset: { index: 0 } } });
  assert(index.data.mySeat === 0 && index.data.seatBoard[2].roleLabel === '队友', '可切回南位');

  console.log('[大厅] 微信登录与云端档案');
  index.onWechatLogin();
  assert(index.data.loggingIn === true, '进入登录中状态');
  await wait(40);
  assert(index.data.user.loggedIn === true, '登录成功');
  assert(index.data.user.typeLabel === '微信已登录', '登录类型: ' + index.data.user.typeLabel);
  assert(index.data.user.cloudSynced === true, '云端档案已同步');
  assert(calls.indexOf('login') !== -1, '调用了 wx.login');
  assert(fakeCloud.state.profiles.length === 1, '云端 player_profiles 已创建档案');
  assert(fakeCloud.state.profiles[0].invite_code === index.data.user.inviteCode, '云端邀请码与本机一致');
  assert(fakeCloud.state.profiles[0].owner_id === 'cloud_uid_1', '档案归属云端登录用户');
  index.onChooseAvatar({ detail: { avatarUrl: 'wxfile://tmp_avatar' } });
  await wait(60);
  const chosenAvatar = String(index.data.user.avatarUrl || '');
  assert(chosenAvatar.indexOf('data:image/jpeg;base64,') === 0, '头像已转存并生成可跨设备共享的头像数据');
  assert(storage.guandan_user.avatarUrl === '/saved/avatar.png', '本机保留头像文件路径');
  assert(
    fakeCloud.state.profiles[0].avatar_data &&
      fakeCloud.state.profiles[0].avatar_data.indexOf('data:image/jpeg;base64,') === 0,
    '头像数据同步到云端档案'
  );
  index.onNicknameBlur({ detail: { value: '淮安小牌王' } });
  await wait(20);
  assert(index.data.user.nickName === '淮安小牌王', '昵称已更新');
  assert(fakeCloud.state.profiles[0].nick_name === '淮安小牌王', '昵称已同步到云端');

  console.log('[大厅] 分享邀请');
  const share = index.onShareAppMessage();
  await wait(20);
  assert(share.title.indexOf('淮安小牌王') !== -1, '分享标题带昵称: ' + share.title);
  assert(share.path.indexOf('/pages/index/index?invite=') === 0, '分享路径带邀请参数: ' + share.path);
  assert(share.path.indexOf('from=' + encodeURIComponent('淮安小牌王')) !== -1, 'from 参数已编码');
  assert(index.data.shareCount === 1, '邀请次数 +1');
  assert(fakeCloud.state.profiles[0].share_count === 1, '分享次数已累计到云端档案');
  const timeline = index.onShareTimeline();
  await wait(20);
  assert(timeline.query.indexOf('invite=') === 0, '朋友圈分享参数: ' + timeline.query);
  assert(fakeCloud.state.profiles[0].share_count === 2, '朋友圈分享也累计到云端');

  const codeBefore = index.data.user.inviteCode;
  index.onCopyInviteCode();
  assert(calls.some((c) => c === 'clipboard:' + codeBefore), '复制邀请码');

  console.log('[大厅] 好友应邀流程');
  appInstance.captureInvite({ query: { invite: 'ABC234', from: encodeURIComponent('老周'), scene: 'lobby' } });
  index.onShow();
  await wait(30);
  assert(index.data.inviteBanner.show === true, '弹出应邀横幅');
  assert(index.data.inviteBanner.from === '老周', '横幅显示邀请人: ' + index.data.inviteBanner.from);
  index.onInviteAccept();
  await wait(30);
  assert(index.data.inviteBanner.show === false, '应邀后横幅关闭');
  assert(index.data.invitedBy === '老周', '应邀后留在本页组队并显示邀请人: ' + index.data.invitedBy);
  assert(calls.indexOf('navigateTo:/pages/game/game') === -1, '应邀后不直接跳牌桌，先在本页选座组队');
  assert(index.data.inviteLog.length >= 1 && index.data.inviteLog[0].from === '老周', '应邀记录写入列表');
  assert(fakeCloud.state.accepts.length === 1, '应邀记录写入云端 invite_accepts');
  assert(
    fakeCloud.state.accepts[0].invite_code === 'ABC234' &&
      fakeCloud.state.accepts[0].inviter_name === '老周' &&
      fakeCloud.state.accepts[0].accepter_name === '淮安小牌王',
    '云端应邀记录字段正确'
  );
  index.onShow();
  await wait(30);
  assert(index.data.inviteBanner.show === false, '同一邀请不会再次弹出');
  assert(index.data.inviteLog.some((i) => i.from === '老周'), '合并后仍保留本机应邀记录');

  console.log('[大厅] 联机牌桌邀请退出后可再次进入');
  const inviteApi = require(path.join(MP, 'utils', 'invite.js'));
  appInstance.captureInvite({ query: { invite: 'ABC234', from: encodeURIComponent('老周'), scene: 'lobby', room: 'ROOM88' } });
  index.onShow();
  await wait(30);
  assert(
    index.data.inviteBanner.show === true && index.data.inviteBanner.room === 'ROOM88',
    '带牌桌号的联机邀请弹出横幅'
  );
  index.onInviteDismiss();
  assert(
    inviteApi.isConsumed({ invite: 'ABC234', from: '老周', room: 'ROOM88' }) === false,
    '房间邀请不记为一次性消费'
  );
  appInstance.captureInvite({ query: { invite: 'ABC234', from: encodeURIComponent('老周'), scene: 'lobby', room: 'ROOM88' } });
  index.onShow();
  await wait(30);
  assert(
    index.data.inviteBanner.show === true && index.data.inviteBanner.room === 'ROOM88',
    '退出后再次点开同一张联机邀请卡片仍可入座（不被消费拦下）'
  );
  index.onInviteDismiss();
  inviteApi.dismissInvite();

  console.log('[牌桌] 加载与受邀标识');
  require(path.join(MP, 'pages/game/game.js'));
  const game = instantiate(pageCfg);
  game.onLoad({});
  assert(game.data.ready === true, '牌桌已就绪');
  assert(game.data.invitedBy === '老周', '牌桌显示受邀来源: ' + game.data.invitedBy);
  assert(game.data.columns.length > 0, '手牌已渲染: ' + game.data.columns.length + ' 列');
  assert(game.data.myName === '淮安小牌王', '牌桌玩家昵称来自登录档案: ' + game.data.myName);
  const gameShare = game.onShareAppMessage();
  await wait(20);
  assert(gameShare.path.indexOf('/pages/index/index?invite=') === 0, '牌桌分享路径: ' + gameShare.path);
  assert(gameShare.title.indexOf('淮安小牌王') !== -1, '牌桌分享标题: ' + gameShare.title);
  const gameTimeline = game.onShareTimeline();
  await wait(20);
  assert(gameTimeline.query.indexOf('invite=') === 0, '牌桌朋友圈分享参数');
  assert(fakeCloud.state.profiles[0].share_count === 4, '牌桌分享次数同步云端（累计 4 次）');
  // 战绩保存：本机 + 云端
  game.recordStats({ lastRoundResult: { winningTeam: 'red', matchWinner: null } });
  await wait(20);
  assert(fakeCloud.state.profiles[0].rounds === 1 && fakeCloud.state.profiles[0].wins === 1, '战绩已同步到云端档案');

  console.log('[牌桌] 横屏自适应（全屏）');
  assert(game.data.isLandscape === false, '初始为竖屏布局（模拟器默认）');
  assert(/rpx/.test(game.data.columns[0].style), '竖屏手牌使用 rpx 布局');
  assert(game.data.hudStyle.indexOf('padding-top:') !== -1, 'HUD 已按状态栏/胶囊计算顶部安全间距');
  mockWindow.windowWidth = 844;
  mockWindow.windowHeight = 390;
  mockWindow.statusBarHeight = 0;
  game.onResize({ size: { windowWidth: 844, windowHeight: 390 } });
  assert(game.data.isLandscape === true, '横屏后切换为横屏布局');
  assert(/px/.test(game.data.columns[0].style), '横屏手牌使用 px 布局: ' + game.data.columns[0].style);
  assert(/px$/.test(game.data.columns[0].cards[0].rankFont), '横屏牌面字号为 px: ' + game.data.columns[0].cards[0].rankFont);
  assert(game.data.hudStyle.indexOf('padding-right:') !== -1, '横屏 HUD 右侧避开胶囊按钮');
  const colWidth = Number(String(game.data.columns[0].style).match(/width:([\d.]+)px/)[1]);
  assert(colWidth > 20 && colWidth < 60, '横屏单列宽度适配: ' + colWidth + 'px');

  console.log('[牌桌] 长牌组 / 多列手牌自适应不出屏');
  const gvMod = require(path.join(MP, 'utils/gameView.js'));
  const makeTestCards = (n) =>
    Array.from({ length: n }, (_, i) => ({
      id: 't' + i,
      suit: ['spades', 'hearts', 'clubs', 'diamonds'][i % 4],
      rank: 2 + (i % 13),
    }));
  const parseStyleNum = (style, key, unit) => {
    const m = String(style).match(new RegExp(key + ':(-?[\\d.]+)' + unit));
    return m ? Number(m[1]) : 0;
  };
  const longHand = makeTestCards(27);
  const longIds = longHand.slice(0, 16).map((c) => c.id);
  const longCols = gvMod.buildHandVM(longHand, 2, 'rank', [longIds], new Set(), null, {
    landscape: true,
    windowWidth: 844,
    windowHeight: 390,
  });
  let longMaxH = 0;
  let longTotalW = 0;
  longCols.forEach((col, idx) => {
    const h = parseStyleNum(col.style, 'height', 'px');
    const w = parseStyleNum(col.style, 'width', 'px');
    const ml = parseStyleNum(col.style, 'margin-left', 'px');
    if (h > longMaxH) longMaxH = h;
    longTotalW += idx === 0 ? w : w + ml;
  });
  assert(longCols[0].cards.length >= 10, '存在超长自组列: ' + longCols[0].cards.length + ' 张');
  assert(longMaxH <= Math.round(390 * 0.46), '横屏长牌组高度受控不出屏: ' + longMaxH + 'px');
  assert(longTotalW <= 844, '横屏手牌总宽不超出窗口: ' + Math.round(longTotalW) + 'px');
  const manyIds = longHand.slice(0, 22).map((c) => [c.id]);
  const manyCols = gvMod.buildHandVM(longHand, 2, 'rank', manyIds, new Set(), null, {
    landscape: true,
    windowWidth: 667,
    windowHeight: 375,
  });
  let manyW = 0;
  manyCols.forEach((col, idx) => {
    const w = parseStyleNum(col.style, 'width', 'px');
    const ml = parseStyleNum(col.style, 'margin-left', 'px');
    manyW += idx === 0 ? w : w + ml;
  });
  assert(manyCols.length >= 16, '手动多列手牌已生成: ' + manyCols.length + ' 列');
  assert(manyW <= 667, '小屏横屏多列总宽不超出窗口: ' + Math.round(manyW) + 'px');
  // 复现真机截图：800×360 横屏 14 列（13 个点数 + 王），此前因间距退回默认 gap 导致两端牌被裁
  const suitCycle = ['spades', 'hearts', 'clubs', 'diamonds'];
  const wideHand = [];
  for (let r = 2; r <= 14; r++) {
    wideHand.push({ id: 'w' + r, suit: suitCycle[r % 4], rank: r });
  }
  wideHand.push({ id: 'wj1', suit: 'joker', rank: 16 }, { id: 'wj2', suit: 'joker', rank: 17 });
  for (let i = 0; i < 4; i++) wideHand.push({ id: 'wk' + i, suit: suitCycle[i], rank: 13 });
  for (let i = 0; i < 3; i++) wideHand.push({ id: 'wa' + i, suit: suitCycle[i], rank: 14 });
  const wideCols = gvMod.buildHandVM(wideHand, 4, 'rank', [], new Set(), null, {
    landscape: true,
    windowWidth: 800,
    windowHeight: 360,
  });
  let wideW = 0;
  let wideSpacingMin = 0;
  wideCols.forEach((col, idx) => {
    const w = parseStyleNum(col.style, 'width', 'px');
    const ml = parseStyleNum(col.style, 'margin-left', 'px');
    wideW += idx === 0 ? w : w + ml;
    if (idx > 0 && ml < wideSpacingMin) wideSpacingMin = ml;
  });
  assert(wideCols.length >= 14, '真机 14 列手牌列数正确: ' + wideCols.length);
  assert(
    wideW + 20 <= 800,
    '14 列手牌连同左右 10px 边距不超出 800px 屏幕: ' + Math.round(wideW) + 'px'
  );
  assert(wideSpacingMin >= 0, '列间距按适配步长收紧且不出现异常重叠: ' + wideSpacingMin + 'px');
  const portCols = gvMod.buildHandVM(longHand, 2, 'rank', [longIds], new Set(), null, {
    landscape: false,
    windowWidth: 375,
    windowHeight: 667,
  });
  const portH = Math.max.apply(null, portCols.map((c) => parseStyleNum(c.style, 'height', 'rpx')));
  assert(portH <= Math.round((667 / 375) * 750 * 0.34), '竖屏长牌组高度受控不出屏: ' + portH + 'rpx');

  console.log('[牌桌] 出牌特效定位到出牌座位');
  assert(
    game.seatSlotOf(0, { mySeat: 0 }) === 'bottom' &&
      game.seatSlotOf(1, { mySeat: 0 }) === 'right' &&
      game.seatSlotOf(2, { mySeat: 0 }) === 'top' &&
      game.seatSlotOf(3, { mySeat: 0 }) === 'left',
    '四个座位方位映射正确'
  );
  game.setData({ vfx: null });
  game.triggerVfx({ kind: 'bomb', slot: game.seatSlotOf(3, { mySeat: 0 }), title: '4炸' }, 500, false);
  assert(game.data.vfx && game.data.vfx.slot === 'left', '左侧对手出牌特效定位在左侧出牌区');
  game.setData({ vfx: null });
  game.triggerVfx({ kind: 'bomb', slot: game.seatSlotOf(2, { mySeat: 0 }), title: '4炸' }, 500, false);
  assert(game.data.vfx && game.data.vfx.slot === 'top', '对家出牌特效定位在顶部出牌区');
  game.setData({ vfx: null });
  game.triggerVfx({ kind: 'bomb', title: '4炸' }, 500, false);
  assert(game.data.vfx && game.data.vfx.slot === 'bottom', '未指定座位时默认定位底部出牌区');
  game.setData({ vfx: null });

  console.log('[牌桌] 首次进入横屏的旋转过渡（无 onResize 也能自动校准）');
  mockWindow.windowWidth = 375;
  mockWindow.windowHeight = 667;
  mockWindow.statusBarHeight = 20;
  const gameFirst = instantiate(pageCfg);
  gameFirst.onLoad({});
  assert(gameFirst.data.isLandscape === false, '首帧仍按竖屏指标渲染');
  // 模拟页面旋转完成：窗口指标变为横屏，但不触发 onResize，交给布局校准轮询兜底
  mockWindow.windowWidth = 844;
  mockWindow.windowHeight = 390;
  mockWindow.statusBarHeight = 0;
  await wait(720);
  assert(gameFirst.data.isLandscape === true, '旋转完成后自动切换横屏布局');
  assert(/px/.test(gameFirst.data.columns[0].style), '旋转后手牌自动改用 px 布局: ' + gameFirst.data.columns[0].style);
  const insetMatch = String(gameFirst.data.hudStyle).match(/padding-right:(\d+)px/);
  assert(insetMatch && Number(insetMatch[1]) > 0 && Number(insetMatch[1]) <= 140, '横屏 HUD 右侧安全留白合理: ' + gameFirst.data.hudStyle);
  gameFirst.onUnload();

  console.log('[牌桌] 旋转首帧胶囊坐标滞后保护');
  const origRect = global.wx.getMenuButtonBoundingClientRect;
  global.wx.getMenuButtonBoundingClientRect = () => ({ top: 24, left: 280, right: 367, width: 87, height: 32, bottom: 56 });
  const uiUtil = require(path.join(MP, 'utils/ui.js'));
  const staleMetrics = uiUtil.getWindowMetrics({ windowWidth: 844, windowHeight: 390 });
  assert(staleMetrics.isLandscape === true, '按覆盖后的窗口尺寸判定横屏');
  assert(staleMetrics.capsuleInsetRight > 0 && staleMetrics.capsuleInsetRight <= 140, '旧胶囊坐标被识别并回退为安全留白: ' + staleMetrics.capsuleInsetRight);
  global.wx.getMenuButtonBoundingClientRect = origRect;

  console.log('[牌桌] Android 横屏手势区适配');
  const origGetWindowInfo = global.wx.getWindowInfo;
  global.wx.getWindowInfo = () => ({
    windowWidth: 844,
    windowHeight: 360,
    screenWidth: 844,
    screenHeight: 390,
    statusBarHeight: 0,
    safeArea: { bottom: 366 },
    safeAreaInsets: { bottom: 24 },
  });
  const gestureMetrics = uiUtil.getWindowMetrics();
  assert(
    gestureMetrics.safeBottomInset >= 20 && gestureMetrics.safeBottomInset <= 36,
    '已读取底部手势区高度: ' + gestureMetrics.safeBottomInset + 'px'
  );
  assert(gestureMetrics.screenShortSide === 390, '横屏屏幕短边尺寸正确: ' + gestureMetrics.screenShortSide);
  // 窗口已止于系统导航栏上沿（360 + 24 < 390）：页面再垫一次安全区只会白浪费一条空带
  assert(
    gestureMetrics.bottomOverlap === 0,
    '窗口未压进手势区时重叠高度为 0: ' + gestureMetrics.bottomOverlap
  );
  const gestureDockStyle = game.buildDockStyle(gestureMetrics, true);
  assert(
    gestureDockStyle.indexOf('padding-bottom:2px') !== -1 && gestureDockStyle.indexOf('--dock-safe:0px') !== -1,
    '窗口不含手势区时底栏贴底摆放，不再白白抬高: ' + gestureDockStyle
  );
  const gestureGameStyle = game.buildGameStyle(gestureMetrics, true);
  assert(gestureGameStyle === '', '不再把 .game 拉出手势区（CSS 画不进系统栏）: ' + gestureGameStyle);

  // 另一种机型：页面窗口铺满整屏、手势条压在页面上（windowHeight == screenHeight）
  global.wx.getWindowInfo = () => ({
    windowWidth: 844,
    windowHeight: 390,
    screenWidth: 844,
    screenHeight: 390,
    statusBarHeight: 0,
    safeArea: { bottom: 366 },
    safeAreaInsets: { bottom: 24 },
  });
  const overlayMetrics = uiUtil.getWindowMetrics();
  assert(overlayMetrics.safeBottomInset === 24, '铺满屏机型读取到底部安全区: ' + overlayMetrics.safeBottomInset);
  assert(overlayMetrics.bottomOverlap === 24, '页面压进手势区时重叠高度=24: ' + overlayMetrics.bottomOverlap);
  const overlayDockStyle = game.buildDockStyle(overlayMetrics, true);
  assert(
    overlayDockStyle.indexOf('padding-bottom:26px') !== -1 && overlayDockStyle.indexOf('--dock-safe:24px') !== -1,
    '压进手势区时底栏垫出安全高度并让牌桌透出手势区: ' + overlayDockStyle
  );
  global.wx.getWindowInfo = origGetWindowInfo;

  console.log('[牌桌] 出牌倒计时与超时自动托管');
  const eng = game._engine;
  eng.clearBotTimer();
  eng.room.phase = 'playing';
  eng.room.finishOrder = [];
  eng.room.tribute = null;
  eng.room.lastRoundResult = null;
  eng.room.lastCombo = null;
  eng.room.lastComboSeat = null;
  eng.room.passCountSinceLastPlay = 0;
  eng.room.trickLeader = 0;
  eng.room.currentTurn = 0;
  eng.room.seats[0].isManaged = false;
  eng.broadcast();
  assert(game.data.isMyTurn === true, '轮到真人出牌');
  assert(game.data.turnTimerOn === true, '开始出牌倒计时');
  assert(game.data.turnSec === 30, '倒计时初始 30 秒: ' + game.data.turnSec);
  game._turnDeadline = Date.now() - 1;
  game.tickTurnCountdown();
  assert(game.data.isManaged === true, '超时后自动切换到 AI 托管');
  assert(game.data.turnTimerOn === false, '超时后倒计时关闭');
  assert(String(game.data.notice).indexOf('托管') !== -1, '提示已自动切换托管: ' + game.data.notice);
  assert(eng.room.seats[0].isManaged === true, '引擎座位已托管');
  game.onToggleManaged();
  assert(game.data.isManaged === false, '可手动取消托管');
  assert(game.data.turnTimerOn === true && game.data.turnSec === 30, '取消托管后重新开始 30 秒倒计时');
  assert(Boolean(game.data.seatClocks && game.data.seatClocks.bottom && game.data.seatClocks.bottom.on), '自己回合底部表盘倒计时已开启');
  eng.room.currentTurn = 1;
  eng.broadcast();
  assert(Boolean(game.data.seatClocks && game.data.seatClocks.right && game.data.seatClocks.right.on), '下家回合右侧表盘倒计时已开启');
  game.onPickVoicePack({ currentTarget: { dataset: { pack: 'dongbei' } } });
  assert(game.data.voicePack === 'dongbei', '牌桌内可切换东北女声语音包: ' + game.data.voicePackName);
  game.onPickVoicePack({ currentTarget: { dataset: { pack: 'sweet' } } });
  assert(game.data.voicePackName === '甜美少女', '默认女声名称与语音包配置一致: ' + game.data.voicePackName);

  // 回归验证：进贡/还贡阶段 refreshView 必须同步 _tributeRole 与 _viewingTeammate
  const tributeCardId = eng.room.hands[0][0].id;
  eng.room.phase = 'tribute';
  eng.room.tribute = {
    resisted: false,
    requirements: [{ fromSeat: 0, toSeat: 1, status: 'waiting_tribute' }],
  };
  eng.broadcast();
  assert(Boolean(game._tributeRole && game._tributeRole.mode === 'tribute'), '进贡阶段 refreshView 正确同步 _tributeRole');
  assert(game._viewingTeammate === false, '手牌未出完时 _viewingTeammate 为 false');
  assert(Boolean(tributeCardId), '存在可进贡手牌');
  eng.room.phase = 'playing';
  eng.room.tribute = null;
  eng.broadcast();

  console.log('[牌桌] 自选座位（引擎 + 牌桌视角）');
  const { GameEngine } = require(path.join(MP, 'utils/gameEngine.js'));
  const viewApi = require(path.join(MP, 'utils/gameView.js'));
  const AVATAR_DATA = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
  const engAvatar = new GameEngine({ playerName: '测试牌友', humanSeat: 1, avatar: AVATAR_DATA }, () => {});
  const stAvatar = engAvatar.getState();
  assert(stAvatar.seats[1].avatar === AVATAR_DATA, '真人座位携带头像');
  assert(stAvatar.seats[0].avatar === '' && stAvatar.seats[2].avatar === '', 'AI 座位不带头像');
  const plateHuman = viewApi.buildPlateVM(stAvatar.seats[1], false, true);
  const plateBot = viewApi.buildPlateVM(stAvatar.seats[0], true, false);
  const plateDanger1 = viewApi.buildPlateVM(Object.assign({}, stAvatar.seats[0], { cardCount: 1 }), false, false);
  const plateDanger2 = viewApi.buildPlateVM(Object.assign({}, stAvatar.seats[0], { cardCount: 2 }), false, false);
  assert(plateHuman.avatar === AVATAR_DATA && plateHuman.isBot === false && plateHuman.avatarText === '测', '真人座位头像与昵称首字回退');
  assert(plateBot.avatar === '' && plateBot.isBot === true && plateBot.avatarText === 'AI', 'AI 座位显示 AI 徽标');
  assert(plateDanger1.isDanger === true && plateDanger1.dangerLabel === '报单', '剩1张触发报单高危预警');
  assert(plateDanger2.isDanger === true && plateDanger2.dangerLabel === '报双', '剩2张触发报双高危预警');
  engAvatar.destroy();
  const engEast = new GameEngine({ playerName: '测试牌友', humanSeat: 1 }, () => {});
  const stEast = engEast.getState();
  assert(stEast.mySeat === 1, '引擎按选座把真人放在东位');
  assert(stEast.seats[1].occupiedBy === 'human' && stEast.seats[1].compassLabel === '东', '东位为真人且方位为东');
  assert(
    stEast.seats[0].occupiedBy === 'bot' && stEast.seats[2].occupiedBy === 'bot' && stEast.seats[3].occupiedBy === 'bot',
    '其余三席自动由 AI 补位'
  );
  assert(engEast.room.hands[1].length === 27, '东位手牌 27 张');
  assert(stEast.seats[1].team === 'blue' && stEast.seats[3].team === 'blue', '东位属蓝队，西位为对家队友');
  engEast.destroy();
  storage.guandan_my_seat = 2;
  const gameNorth = instantiate(pageCfg);
  gameNorth.onLoad({});
  assert(gameNorth.data.myCompass === '北', '选北位后牌桌显示方位: ' + gameNorth.data.myCompass);
  assert(gameNorth.data.myTeamClass === 'team-red', '北位属红队: ' + gameNorth.data.myTeamClass);
  assert(gameNorth.data.myName === '淮安小牌王', '北位玩家昵称正确: ' + gameNorth.data.myName);
  assert(
    String(gameNorth.data.myAvatar || '').indexOf('data:image/jpeg;base64,') === 0,
    '牌桌底部显示自己的头像'
  );
  assert(
    gameNorth._engine.room.seats[2].avatar.indexOf('data:image/jpeg;base64,') === 0,
    '本地牌局真人座位带入头像'
  );
  gameNorth.onUnload();
  delete storage.guandan_my_seat;

  game.onUnload();

  console.log('[分享直达] 直接点开牌桌分享卡片');
  const invited2 = game.resolveInvitedBy({ invite: 'ZZZ789', from: encodeURIComponent('小李') });
  assert(invited2 === '小李', '解析直接进入的邀请人: ' + invited2);

  console.log('[退出登录]');
  index.onLogout();
  await wait(20);
  assert(index.data.user.loggedIn === false, '退出后回到游客身份');
  assert(index.data.user.inviteCode === codeBefore, '退出登录不更换邀请码');
  assert(fakeCloud.state.session === null, '云端会话已清除');

  console.log('[登录失败路径]');
  fakeCloud.state.rejectLogin = true;
  index.onWechatLogin();
  await wait(40);
  assert(index.data.user.loggedIn === false, '登录失败不会产生登录态');
  assert(index.data.cloudNotice.indexOf('未授权') !== -1, '登录失败提示云端返回原因: ' + index.data.cloudNotice);

  if (process.exitCode) {
    console.log('冒烟测试存在失败项');
  } else {
    console.log('冒烟测试全部通过');
  }
})();
