/* 联机牌桌端到端冒烟：建房 → 好友入座 → 房主开局 → 双向同步出牌/托管/聊天 → 掉线托管 → 离开/解散 */
const path = require('path');
const Module = require('module');

const storage = {};
const calls = [];

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}
function nowIso() {
  return new Date().toISOString();
}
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

// ---------- 带 RLS 的云端模拟（内存表 + 多用户会话） ----------
function createFakeCloud() {
  const state = {
    session: null,
    rooms: [],
    seats: [],
    views: [],
    actions: [],
    profiles: [],
    accepts: [],
    nextRoomId: 1,
    nextSeatId: 1,
    nextActionId: 1,
  };
  const STORE = {
    game_rooms: 'rooms',
    game_room_seats: 'seats',
    game_room_views: 'views',
    game_room_actions: 'actions',
    player_profiles: 'profiles',
    invite_accepts: 'accepts',
  };
  const store = (table) => state[STORE[table] || table];
  const rls = () => ({ code: '42501', message: 'permission denied by row level security' });
  const dup = () => ({ code: '23505', message: 'duplicate key value violates unique constraint' });
  const uid = () => (state.session && state.session.user ? state.session.user.id : '');
  const roomOf = (roomId) => state.rooms.find((r) => r.id === roomId) || null;
  const hostOf = (roomId) => {
    const r = roomOf(roomId);
    return r ? r.host_id : '';
  };

  function matchFilters(row, q) {
    return q.filters.every((fn) => fn(row));
  }

  function pickRows(table, q) {
    const cur = uid();
    let rows = store(table).filter((row) => matchFilters(row, q));
    if (table === 'game_room_seats') rows = rows;
    if (table === 'game_room_views') {
      rows = rows.filter(
        (row) =>
          hostOf(row.room_id) === cur ||
          state.seats.some(
            (s) => s.room_id === row.room_id && s.seat_index === row.seat_index && s.owner_id === cur
          )
      );
    }
    if (table === 'game_room_actions') {
      rows = rows.filter((row) => row.owner_id === cur || hostOf(row.room_id) === cur);
    }
    return rows;
  }

  function sortRows(rows, q) {
    let out = rows.slice();
    if (q.order) {
      const col = q.order.col;
      const dir = q.order.asc ? 1 : -1;
      out.sort((a, b) => (a[col] > b[col] ? dir : a[col] < b[col] ? -dir : 0));
    }
    if (q.limitN !== null) out = out.slice(0, q.limitN);
    return out;
  }

  function runInsert(table, payload) {
    const cur = uid();
    if (!cur) return { error: rls() };
    const row = Object.assign({}, payload);
    if (table === 'game_rooms') {
      row.id = state.nextRoomId++;
      row.host_id = cur;
      row.host_name = row.host_name || '牌友';
      row.status = row.status || 'waiting';
      row.settings = row.settings || {};
      row.created_at = nowIso();
      row.updated_at = row.created_at;
      row.closed_at = row.closed_at || null;
      if (state.rooms.some((r) => r.code === row.code)) return { error: dup() };
      state.rooms.push(row);
      return { rows: [row] };
    }
    if (table === 'game_room_seats') {
      const room = roomOf(row.room_id);
      if (!room || (room.status !== 'waiting' && room.status !== 'playing')) return { error: rls() };
      row.id = state.nextSeatId++;
      row.owner_id = cur;
      row.joined_at = nowIso();
      row.last_seen_at = row.last_seen_at || row.joined_at;
      if (state.seats.some((s) => s.room_id === row.room_id && s.owner_id === cur)) return { error: dup() };
      if (state.seats.some((s) => s.room_id === row.room_id && s.seat_index === row.seat_index)) {
        return { error: dup() };
      }
      state.seats.push(row);
      return { rows: [row] };
    }
    if (table === 'game_room_views') {
      if (hostOf(row.room_id) !== cur) return { error: rls() };
      if (
        state.views.some((v) => v.room_id === row.room_id && v.seat_index === row.seat_index)
      ) {
        return { error: dup() };
      }
      row.updated_at = row.updated_at || nowIso();
      state.views.push(row);
      return { rows: [row] };
    }
    if (table === 'game_room_actions') {
      if (row.owner_id && row.owner_id !== cur) return { error: rls() };
      const isMember = state.seats.some(
        (s) => s.room_id === row.room_id && s.owner_id === cur && s.seat_index === row.seat_index
      );
      if (!isMember) return { error: rls() };
      row.id = state.nextActionId++;
      row.owner_id = cur;
      row.created_at = nowIso();
      row.processed_at = row.processed_at || null;
      row.payload = row.payload || {};
      state.actions.push(row);
      return { rows: [row] };
    }
    if (table === 'player_profiles' || table === 'invite_accepts') {
      const arr = store(table);
      arr.push(Object.assign({ id: arr.length + 1, owner_id: cur, created_at: nowIso() }, row));
      return { rows: [arr[arr.length - 1]] };
    }
    return { error: { code: '42P01', message: 'unknown table ' + table } };
  }

  function canUpdateOrDelete(table, row, cur) {
    if (!cur) return false;
    if (table === 'game_rooms') return row.host_id === cur;
    if (table === 'game_room_seats') return row.owner_id === cur;
    if (table === 'game_room_views') return hostOf(row.room_id) === cur;
    if (table === 'game_room_actions') return hostOf(row.room_id) === cur;
    if (table === 'player_profiles') return row.owner_id === cur;
    return false;
  }
  function canDelete(table, row, cur) {
    if (table === 'game_room_seats') return row.owner_id === cur || hostOf(row.room_id) === cur;
    if (table === 'game_room_actions') return row.owner_id === cur || hostOf(row.room_id) === cur;
    return canUpdateOrDelete(table, row, cur);
  }

  function from(table) {
    const q = { table, action: 'select', payload: null, filters: [], order: null, limitN: null, single: false };
    const running = table !== 'game_rooms'; // no unused var lint here
    void running;

    function applyUpdate() {
      const cur = uid();
      if (!cur) return { error: rls() };
      const candidates = store(table).filter((row) => matchFilters(row, q));
      const rows = candidates.filter((row) => canUpdateOrDelete(table, row, cur));
      rows.forEach((row) => {
        const patch = table === 'game_rooms' && q.payload.status === 'playing' ? Object.assign({}, q.payload) : q.payload;
        Object.assign(row, patch);
        if (table === 'game_rooms') row.updated_at = q.payload.updated_at || nowIso();
        if (table === 'game_room_seats' && q.payload.last_seen_at === undefined) row.last_seen_at = row.last_seen_at;
      });
      return { rows };
    }
    function applyDelete() {
      const cur = uid();
      if (!cur) return { error: rls() };
      const matches = store(table).filter((row) => matchFilters(row, q));
      const remove = matches.filter((row) => canDelete(table, row, cur));
      const key = STORE[table] || table;
      state[key] = store(table).filter((row) => remove.indexOf(row) === -1);
      return { rows: remove };
    }
    function applyUpsert() {
      const cur = uid();
      if (!cur) return { error: rls() };
      const rows = Array.isArray(q.payload) ? q.payload : [q.payload];
      const keys = String(q.conflict || 'room_id,seat_index')
        .split(',')
        .map((s) => s.trim());
      const out = [];
      for (let i = 0; i < rows.length; i++) {
        const item = rows[i];
        if (table === 'game_room_views' && hostOf(item.room_id) !== cur) return { error: rls() };
        const existing = state.views.find((v) => keys.every((k) => v[k] === item[k]));
        if (existing) {
          // PostgreSQL: INSERT ... ON CONFLICT DO UPDATE 需要冲突行对当前角色 SELECT 可见
          const visible =
            hostOf(existing.room_id) === cur ||
            state.seats.some(
              (st) =>
                st.room_id === existing.room_id &&
                st.seat_index === existing.seat_index &&
                st.owner_id === cur
            );
          if (!visible) return { error: rls() };
          Object.assign(existing, item, { updated_at: item.updated_at || nowIso() });
          out.push(existing);
        } else {
          const r = runInsert(table, item);
          if (r.error) return r;
          out.push(r.rows[0]);
        }
      }
      return { rows: out };
    }

    function exec() {
      if (q.action === 'insert') {
        const r = runInsert(table, q.payload);
        if (r.error) return { data: null, error: r.error };
        return { data: r.rows.map(clone), error: null };
      }
      if (q.action === 'update') {
        const r = applyUpdate();
        if (r.error) return { data: null, error: r.error };
        return { data: r.rows.map(clone), error: null };
      }
      if (q.action === 'delete') {
        const r = applyDelete();
        if (r.error) return { data: null, error: r.error };
        return { data: r.rows.map(clone), error: null };
      }
      if (q.action === 'upsert') {
        const r = applyUpsert();
        if (r.error) return { data: null, error: r.error };
        return { data: r.rows.map(clone), error: null };
      }
      // select
      if (!uid()) return { data: null, error: rls() };
      let rows = pickRows(table, q);
      rows = sortRows(rows, q);
      const data = rows.map(clone);
      if (q.single) return { data: data[0] || null, error: null };
      return { data, error: null };
    }

    const api = {
      select() {
        return api;
      },
      insert(payload) {
        q.action = 'insert';
        q.payload = payload;
        return api;
      },
      update(payload) {
        q.action = 'update';
        q.payload = payload;
        return api;
      },
      upsert(rows, opts) {
        q.action = 'upsert';
        q.payload = rows;
        q.conflict = (opts && (opts.onConflict || opts.on_conflict)) || 'room_id,seat_index';
        return api;
      },
      delete() {
        q.action = 'delete';
        return api;
      },
      eq(col, val) {
        q.filters.push((r) => r[col] === val);
        return api;
      },
      gt(col, val) {
        q.filters.push((r) => r[col] > val);
        return api;
      },
      in(col, list) {
        q.filters.push((r) => Array.isArray(list) && list.indexOf(r[col]) !== -1);
        return api;
      },
      is(col, val) {
        q.filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return api;
      },
      order(col, opts) {
        q.order = { col, asc: !opts || opts.ascending !== false };
        return api;
      },
      limit(n) {
        q.limitN = Number(n);
        return api;
      },
      maybeSingle() {
        q.single = true;
        return api;
      },
      then(onFulfilled, onRejected) {
        return Promise.resolve()
          .then(() => exec())
          .then(onFulfilled, onRejected);
      },
    };
    return api;
  }

  const cloud = {
    auth: {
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
      async rpc(name) {
        const cur = uid();
        if (!cur) return { data: null, error: rls() };
        if (name === 'get_my_invite_accepts') return { data: [], error: null };
        if (name === 'bump_my_share_count') return { data: 1, error: null };
        return { data: null, error: { message: 'unknown rpc ' + name } };
      },
    },
  };
  return { cloud, state, moduleExports: { cloud, publicConfig: { endpoint: 'https://mock.local', publishableKey: 'k' } } };
}

const fakeCloud = createFakeCloud();
const origLoad = Module._load;
Module._load = function (request, parent) {
  if (request === './cloud.js' && parent && /utils[\\/](user|invite|room)\.js$/.test(parent.filename)) {
    return fakeCloud.moduleExports;
  }
  return origLoad.apply(this, arguments);
};

const mockWindow = { windowWidth: 375, windowHeight: 667, statusBarHeight: 20 };
const rawWx = {
  getStorageSync: (k) => (k in storage ? storage[k] : ''),
  setStorageSync: (k, v) => {
    storage[k] = v;
  },
  removeStorageSync: (k) => {
    delete storage[k];
  },
  login: (o) => setTimeout(() => o.success({ code: 'mock' }), 0),
  createInnerAudioContext: () => makeAudioCtx(),
  createWebAudioContext: () => undefined,
  setInnerAudioOption: () => {},
  navigateTo: (o) => calls.push('navigateTo:' + o.url),
  redirectTo: (o) => {
    calls.push('redirectTo:' + o.url);
    if (o && typeof o.success === 'function') o.success({});
  },
  reLaunch: (o) => calls.push('reLaunch:' + o.url),
  navigateBack: () => calls.push('navigateBack'),
  showToast: (o) => calls.push('toast:' + o.title),
  showModal: (o) => o.success && o.success({ confirm: true }),
  setClipboardData: (o) => o.success && o.success(),
  getFileSystemManager: () => ({ saveFile: (o) => o.success({ savedFilePath: '/saved/avatar.png' }) }),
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
  getWindowInfo: () => ({
    windowWidth: mockWindow.windowWidth,
    windowHeight: mockWindow.windowHeight,
    statusBarHeight: mockWindow.statusBarHeight,
  }),
};
global.wx = new Proxy(rawWx, {
  get(target, prop) {
    if (prop in target) return target[prop];
    return () => {};
  },
});
global.getApp = () => ({ globalData: { pendingInvite: null } });

let pageCfg = null;
global.Page = (cfg) => {
  pageCfg = cfg;
};
function setData(patch) {
  for (const k of Object.keys(patch)) this.data[k] = patch[k];
}
function instantiate(cfg) {
  const inst = Object.assign({}, cfg);
  inst.data = clone(cfg.data || {});
  inst.setData = setData;
  return inst;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const assert = (cond, msg) => {
  if (!cond) {
    failed += 1;
    console.error('  ✗', msg);
  } else {
    console.log('  ✓', msg);
  }
};

const AVATAR_HOST = 'data:image/png;base64,aG9zdGF2YXRhcg==';
const AVATAR_GUEST = 'data:image/png;base64,Z3Vlc3RhdmF0YXI=';
const PROFILE_HOST = {
  uid: 'local_host',
  cloudUid: 'uid_host',
  nickName: '房主阿明',
  avatarData: AVATAR_HOST,
  avatarUrl: '/saved/host.png',
  inviteCode: 'HOSTAA',
  loginType: 'wechat',
  loggedIn: true,
  cloudSynced: true,
  createdAt: Date.now(),
  lastLoginAt: Date.now(),
  loginCount: 1,
};
const PROFILE_GUEST = {
  uid: 'local_guest',
  cloudUid: 'uid_guest',
  nickName: '好友小周',
  avatarData: AVATAR_GUEST,
  avatarUrl: '/saved/guest.png',
  inviteCode: 'GUESTB',
  loginType: 'wechat',
  loggedIn: true,
  cloudSynced: true,
  createdAt: Date.now(),
  lastLoginAt: Date.now(),
  loginCount: 1,
};

function actAs(profile) {
  storage.guandan_user = Object.assign({}, profile);
  fakeCloud.state.session = {
    accessToken: 'mock-token',
    user: { id: profile.cloudUid, provider: 'wechat', isAnonymous: false },
  };
}


(async () => {
  const MP = path.join(__dirname, '..', 'miniprogram');
  const roomApi = require(path.join(MP, 'utils', 'room.js'));
  const { GameEngine } = require(path.join(MP, 'utils', 'gameEngine.js'));
  const resetCalls = () => {
    calls.length = 0;
  };
  const lastCallOf = (prefix) => {
    for (let i = calls.length - 1; i >= 0; i--) {
      if (calls[i].indexOf(prefix) === 0) return calls[i];
    }
    return '';
  };

  console.log('[规则页] 横屏规则设置与创建房间');
  Object.keys(storage).forEach((k) => delete storage[k]);
  actAs(PROFILE_HOST);
  require(path.join(MP, 'pages', 'rule', 'rule.js'));
  const ruleCfg = pageCfg;
  const rule = instantiate(ruleCfg);
  resetCalls();
  rule.onLoad({});
  await wait(50);
  assert(
    rule.data.groups.length === 7 &&
      rule.data.groups.map((g) => g.label).join('/') === '规则/进贡/升级/出牌时间/观战/发牌类型/翻倍',
    '规则页展示 7 组规则: ' + rule.data.groups.map((g) => g.label).join('/')
  );
  assert(
    rule.data.sel.winRule === 'passA' && rule.data.sel.enableTribute === 'on' && rule.data.sel.turnSeconds === '30',
    '默认选中 过A / 进贡 / 出牌时间30s'
  );
  assert(
    rule.data.selectionSummary.indexOf('过A') !== -1 && rule.data.selectionSummary.indexOf('出牌时间30s') !== -1,
    '规则摘要: ' + rule.data.selectionSummary
  );
  rule.onPickRule({ currentTarget: { dataset: { key: 'winRule', value: 'pass10' } } });
  assert(
    rule.data.sel.winRule === 'pass10' && storage.guandan_rule_settings && storage.guandan_rule_settings.winRule === 'pass10',
    '切换规则为过10并写入本地设置'
  );
  resetCalls();
  rule.onPickRule({ currentTarget: { dataset: { key: 'spectate', value: 'live' } } });
  assert(
    rule.data.sel.spectate === 'off' && lastCallOf('toast:').indexOf('未开放') !== -1,
    '未开放规则（实时观战）不可选并提示: ' + lastCallOf('toast:')
  );
  rule.onPickRule({ currentTarget: { dataset: { key: 'doubleDownDelta', value: '4' } } });
  rule.onPickRule({ currentTarget: { dataset: { key: 'turnSeconds', value: '0' } } });
  rule.onPickRule({ currentTarget: { dataset: { key: 'enableTribute', value: 'off' } } });
  assert(
    rule.data.selectionSummary.indexOf('过10') !== -1 &&
      rule.data.selectionSummary.indexOf('双上升4级') !== -1 &&
      rule.data.selectionSummary.indexOf('出牌不限时') !== -1 &&
      rule.data.selectionSummary.indexOf('不进贡') !== -1,
    '摘要同步更新: ' + rule.data.selectionSummary
  );
  resetCalls();
  rule.onCreateRoom();
  await wait(240);
  const hostRoom = fakeCloud.state.rooms[fakeCloud.state.rooms.length - 1];
  assert(Boolean(hostRoom) && hostRoom.status === 'waiting' && String(hostRoom.host_id) === 'uid_host', '创建房间成功并处于等待状态');
  const hs = roomApi.normalizeSettings(hostRoom.settings);
  assert(
    hs.winRule === 'pass10' && hs.doubleDownDelta === 4 && hs.turnSeconds === 0 && hs.enableTribute === false,
    '房间设置带入规则页选择: ' + JSON.stringify({ winRule: hs.winRule, delta: hs.doubleDownDelta, turn: hs.turnSeconds, tribute: hs.enableTribute })
  );
  assert(
    fakeCloud.state.seats.some((s) => s.room_id === hostRoom.id && s.owner_id === 'uid_host' && s.seat_index === 0),
    '房主自动坐 0 位'
  );
  const roomId = hostRoom.id;
  const hostCode = hostRoom.code;
  const roomUrl = `/pages/room/room?room=${roomId}&code=${encodeURIComponent(hostCode)}`;
  assert(lastCallOf('redirectTo:') === 'redirectTo:' + roomUrl, '创建后进入横屏房间页: ' + lastCallOf('redirectTo:'));

  console.log('[房间页] 座位默认 AI 补位、邀请好友与开始');
  require(path.join(MP, 'pages', 'room', 'room.js'));
  const roomCfg = pageCfg;
  const hostRoomPage = instantiate(roomCfg);
  hostRoomPage.onLoad({ room: String(roomId), code: hostCode });
  await wait(160);
  hostRoomPage.stopPolling();
  assert(hostRoomPage.data.loading === false, '房间页加载完成');
  assert(hostRoomPage.data.isHost === true && hostRoomPage.data.primaryLabel === '开始', '房主看到「开始」按钮: ' + hostRoomPage.data.primaryLabel);
  assert(
    hostRoomPage.data.goalLabel === '过10' && hostRoomPage.data.summaryText.indexOf('出牌不限时') !== -1,
    '房间页展示规则目标与摘要: ' + hostRoomPage.data.goalLabel + ' / ' + hostRoomPage.data.summaryText
  );
  assert(
    hostRoomPage.data.ruleLines.length === 6 && hostRoomPage.data.ruleLines.join('|').indexOf('双上升4级') !== -1,
    '房间页规则明细随房间设置变化: ' + hostRoomPage.data.ruleLines.join(' | ')
  );
  const hostSeatVm = [hostRoomPage.data.seatLeft, hostRoomPage.data.seatTop, hostRoomPage.data.seatRight];
  assert(
    hostSeatVm.every((s) => s.isBot === true && s.name === 'AI 牌友' && s.statusLabel === 'AI 补位'),
    '其余三个座位默认由 AI 补位'
  );
  assert(hostRoomPage.data.primarySub.indexOf('AI 自动补位') !== -1, '房主副文案提示空位 AI 补位: ' + hostRoomPage.data.primarySub);
  const hostShare = hostRoomPage.onShareAppMessage();
  assert(
    hostShare.path.indexOf('/pages/rule/rule?invite=') === 0 && hostShare.path.indexOf('room=' + hostCode) !== -1,
    '房间页邀请卡片走规则页并携带房间号: ' + hostShare.path
  );

  console.log('[规则页] 好友点开邀请卡片自动入座');
  actAs(PROFILE_GUEST);
  resetCalls();
  const ruleGuest = instantiate(ruleCfg);
  ruleGuest.onLoad({ invite: 'GUESTB', from: encodeURIComponent('房主阿明'), room: hostCode, scene: 'lobby' });
  await wait(320);
  const guestSeatRow = fakeCloud.state.seats.find((s) => s.room_id === roomId && s.owner_id === 'uid_guest');
  assert(Boolean(guestSeatRow) && guestSeatRow.seat_index === 1, '好友点开邀请卡片直接入座空位 1 位');
  assert(ruleGuest.data.invitePrompt === null, '入座成功后关闭应邀弹窗');
  assert(
    lastCallOf('redirectTo:') === 'redirectTo:' + roomUrl,
    '应邀后进入房间页: ' + lastCallOf('redirectTo:')
  );

  console.log('[房间页] 好友视角、准备、AI 位换座与开局');
  const guestRoomPage = instantiate(roomCfg);
  guestRoomPage.onLoad({ room: String(roomId), code: hostCode });
  await wait(180);
  guestRoomPage.stopPolling();
  assert(
    guestRoomPage.data.isHost === false && guestRoomPage.data.primaryLabel === '准备',
    '好友看到「准备」按钮: ' + guestRoomPage.data.primaryLabel
  );
  const guestSeats = [guestRoomPage.data.seatLeft, guestRoomPage.data.seatTop, guestRoomPage.data.seatRight];
  const hostSlot = guestSeats.find((s) => s.name === '房主阿明');
  assert(
    Boolean(hostSlot) && hostSlot.isHost === true && hostSlot.occupied === true && hostSlot.isBot === false,
    '好友视角看到房主已入座并带房主标记'
  );
  assert(guestSeats.filter((s) => s.isBot).length === 2, '好友视角其余两席为 AI 补位');

  guestRoomPage.onSeatTap({ currentTarget: { dataset: { seat: 2, bot: 1, role: '队友' } } });
  await wait(200);
  const movedRow = fakeCloud.state.seats.find((s) => s.room_id === roomId && s.owner_id === 'uid_guest');
  assert(Boolean(movedRow) && movedRow.seat_index === 2, '点击 AI 空位可坐下换座到 2 位');
  assert(
    guestRoomPage.data.seatTop.name === '房主阿明' && guestRoomPage.data.seatTop.role === '队友',
    '换座后队友位显示房主（座位相对视角更新）: ' + guestRoomPage.data.seatTop.name + '/' + guestRoomPage.data.seatTop.role
  );
  guestRoomPage.onSeatTap({ currentTarget: { dataset: { seat: 1, bot: '1', role: '对手' } } });
  await wait(200);
  const backRow = fakeCloud.state.seats.find((s) => s.room_id === roomId && s.owner_id === 'uid_guest');
  assert(Boolean(backRow) && backRow.seat_index === 1, '好友可再换回 1 位');

  resetCalls();
  guestRoomPage.onSeatTap({ currentTarget: { dataset: { seat: 1, bot: '0', role: '对手' } } });
  await wait(80);
  assert(lastCallOf('toast:').indexOf('已有牌友入座') !== -1, '点击自己所在座位不会重复换座: ' + lastCallOf('toast:'));

  guestRoomPage.onPrimary();
  await wait(140);
  assert(
    guestRoomPage.data.myReady === true && guestRoomPage.data.primaryLabel === '已准备' && guestRoomPage.data.primaryReady === true,
    '好友点击准备后按钮变为已准备: ' + guestRoomPage.data.primaryLabel
  );
  const readyRow = fakeCloud.state.seats.find((s) => s.room_id === roomId && s.owner_id === 'uid_guest');
  assert(Boolean(readyRow) && readyRow.ready === true, '准备状态写入云端座位 ready=true');

  actAs(PROFILE_HOST);
  hostRoomPage.poll();
  await wait(180);
  assert(hostRoomPage.data.primarySub.indexOf('好友均已准备') !== -1, '房主端看到好友已准备: ' + hostRoomPage.data.primarySub);
  const guestVmOnHost = [hostRoomPage.data.seatLeft, hostRoomPage.data.seatTop, hostRoomPage.data.seatRight].find((s) => s.name === '好友小周');
  assert(
    Boolean(guestVmOnHost) && guestVmOnHost.ready === true && guestVmOnHost.statusLabel === '已准备',
    '房主席位徽标显示好友已准备: ' + (guestVmOnHost && guestVmOnHost.statusLabel)
  );

  resetCalls();
  hostRoomPage.onPrimary();
  await wait(180);
  assert(fakeCloud.state.rooms.find((r) => r.id === roomId).status === 'playing', '房主点击「开始」后牌桌置为 playing');
  assert(
    lastCallOf('redirectTo:') === `redirectTo:/pages/game/game?room=${roomId}&code=${encodeURIComponent(hostCode)}`,
    '房主开始后进入牌桌页: ' + lastCallOf('redirectTo:')
  );
  assert(
    fakeCloud.state.rooms.find((r) => r.id === roomId).settings.turnSeconds === 0 &&
      fakeCloud.state.rooms.find((r) => r.id === roomId).settings.winRule === 'pass10',
    '开局时把房间规则原样写入牌桌设置'
  );

  resetCalls();
  guestRoomPage.poll();
  await wait(160);
  assert(
    lastCallOf('redirectTo:') === `redirectTo:/pages/game/game?room=${roomId}&code=${encodeURIComponent(hostCode)}`,
    '牌局已开始后好友房间页自动跳转牌桌: ' + lastCallOf('redirectTo:')
  );

  console.log('[联机牌桌] 一局结束后留在房间：准备下一局 → 全员准备自动开局');
  require(path.join(MP, 'pages', 'game', 'game.js'));
  const gameCfg = pageCfg;
  actAs(PROFILE_HOST);
  resetCalls();
  const gHost = instantiate(gameCfg);
  gHost.onLoad({ room: String(roomId), code: hostCode });
  await wait(350);
  gHost.clearOnlineTimers();
  const eng = gHost._engine;
  assert(
    Boolean(eng) && gHost.data.onlineMode === true && gHost.data.onlineRole === 'host',
    '房主牌桌联机引擎启动'
  );
  assert(eng && eng.humanSeats.length === 2 && eng.humanSeats.indexOf(0) !== -1 && eng.humanSeats.indexOf(1) !== -1, '真人座位 2 个: ' + (eng && eng.humanSeats.join(',')));
  assert(
    eng && eng.room.settings.winLevel === 10 && eng.room.settings.doubleDownDelta === 4 && eng.room.settings.turnSeconds === 0,
    '房主引擎应用房间规则：过10 / 双上+4 / 出牌不限时'
  );
  assert(
    gHost.turnLimitOf({ settings: { turnSeconds: 0 } }) === 0 &&
      gHost.turnLimitOf({ settings: { turnSeconds: 15 } }) === 15 &&
      gHost.turnLimitOf({ settings: {} }) === 30,
    '出牌倒计时上限读取设置（0 表示不限时、不自动托管）'
  );
  await wait(320);
  actAs(PROFILE_GUEST);
  resetCalls();
  const gGuest = instantiate(gameCfg);
  gGuest.onLoad({ room: String(roomId), code: hostCode });
  await wait(320);
  gGuest.clearOnlineTimers();
  assert(
    gGuest.data.onlineMode === true && gGuest.data.onlineRole === 'guest' && gGuest.data.onlineLoading === false && !gGuest.data.onlineError,
    '好友牌桌进入联机模式'
  );

  actAs(PROFILE_HOST);
  eng.clearBotTimer();
  eng.room.phase = 'round_over';
  eng.room.finishOrder = [0, 1, 2, 3];
  eng.room.lastRoundResult = {
    roundNumber: eng.room.roundNumber,
    finishOrder: [0, 1, 2, 3],
    winningTeam: 'red',
    resultLabel: '单下 (+2级)',
    levelDelta: 2,
    newLevels: { red: eng.room.teamLevels.red, blue: eng.room.teamLevels.blue },
    matchWinner: null,
  };
  eng.broadcast();
  await wait(80);
  assert(
    gHost.data.roundResult && gHost.data.roundResult.btnLabel === '准备下一局',
    '房主端结算按钮显示「准备下一局」: ' + (gHost.data.roundResult && gHost.data.roundResult.btnLabel)
  );
  assert(
    gHost.data.roundResult && gHost.data.roundResult.readyText.indexOf('点击准备下一局') !== -1,
    '房主端结算弹窗展示准备说明: ' + (gHost.data.roundResult && gHost.data.roundResult.readyText)
  );

  await wait(340);
  actAs(PROFILE_GUEST);
  resetCalls();
  gGuest.pollGuestView();
  await wait(180);
  assert(
    gGuest.data.roundResult && gGuest.data.roundResult.btnLabel === '准备下一局',
    '好友端结算按钮显示「准备下一局」: ' + (gGuest.data.roundResult && gGuest.data.roundResult.btnLabel)
  );
  gGuest.onNextRound();
  await wait(120);
  const readyAct = fakeCloud.state.actions[fakeCloud.state.actions.length - 1];
  assert(
    Boolean(readyAct) &&
      readyAct.kind === 'ready' &&
      readyAct.owner_id === 'uid_guest' &&
      readyAct.seat_index === 1 &&
      readyAct.payload.ready === true,
    '好友点准备提交 ready 动作: ' + JSON.stringify(readyAct && { kind: readyAct.kind, seat: readyAct.seat_index, payload: readyAct.payload })
  );

  actAs(PROFILE_HOST);
  await wait(20);
  gHost.pollHostActions();
  await wait(320);
  assert(
    eng.room.readySeats[1] === true && eng.room.readySeats[0] !== true,
    '房主引擎记录好友已准备、房主尚未准备'
  );
  assert(
    gHost.data.roundResult && gHost.data.roundResult.btnLabel === '准备下一局' && gHost.data.roundResult.readyText.indexOf('已有 1/2 人准备') !== -1,
    '房主端提示已有 1/2 人准备: ' + (gHost.data.roundResult && gHost.data.roundResult.readyText)
  );

  actAs(PROFILE_GUEST);
  await wait(20);
  gGuest.pollGuestView();
  await wait(180);
  assert(
    gGuest.data.roundResult && gGuest.data.roundResult.btnLabel === '已准备 1/2 · 等牌友',
    '好友端按钮变为「已准备 1/2 · 等牌友」: ' + (gGuest.data.roundResult && gGuest.data.roundResult.btnLabel)
  );
  assert(
    gGuest.data.myReady === true && gGuest.data.readyCount === 1 && gGuest.data.readyTotal === 2,
    '好友端准备计数 1/2'
  );

  // 取消准备 → 再准备一次，确认可以来回切换且不会提前开局
  gGuest.onNextRound();
  await wait(100);
  const cancelAct = fakeCloud.state.actions[fakeCloud.state.actions.length - 1];
  assert(cancelAct && cancelAct.kind === 'ready' && cancelAct.payload.ready === false, '再次点击可取消准备');
  actAs(PROFILE_HOST);
  await wait(20);
  gHost.pollHostActions();
  await wait(60);
  assert(eng.room.readySeats[1] === false && eng.room.readySeats[0] !== true, '取消准备后房主引擎同步撤销准备状态');
  actAs(PROFILE_GUEST);
  gGuest.onNextRound();
  await wait(100);
  actAs(PROFILE_HOST);
  await wait(20);
  gHost.pollHostActions();
  await wait(60);
  assert(eng.room.readySeats[1] === true, '再次准备后房主引擎重新记为已准备');

  const rnBefore = eng.room.roundNumber;
  gHost.onNextRound();
  await wait(60);
  assert(
    eng.room.readySeats[0] === true && eng.room.readySeats[1] === true && gHost.data.roundResult && gHost.data.roundResult.btnLabel === '全员已准备 · 即将开局',
    '全员已准备，结算按钮显示「全员已准备 · 即将开局」: ' + (gHost.data.roundResult && gHost.data.roundResult.btnLabel)
  );
  await wait(1250);
  eng.clearBotTimer();
  assert(eng.room.roundNumber === rnBefore + 1, '准备 900ms 后自动开下一局: 第 ' + eng.room.roundNumber + ' 局');
  assert(Object.keys(eng.room.readySeats).length === 0, '开新局后清空准备状态');
  assert(gHost.data.roundResult === null && gHost.data.roundNumber === rnBefore + 1, '房主端回到牌桌并进入下一局');

  await wait(420);
  actAs(PROFILE_GUEST);
  gGuest.pollGuestView();
  await wait(180);
  assert(
    gGuest.data.roundNumber === rnBefore + 1 && gGuest.data.phase === 'playing' && !gGuest.data.roundResult,
    '好友端同步进入下一局牌桌: 第 ' + gGuest.data.roundNumber + ' 局 / ' + gGuest.data.phase
  );
  gGuest.onUnload();
  gHost.onUnload();
  await wait(80);

  console.log('[引擎] 新规则：过几 / 升4级 / 过A翻山 / 无托管倒计时');
  const makeLocal = (opts) => new GameEngine(Object.assign({ humanSeat: 0, difficulty: 'easy', speed: 1, enableTribute: false }, opts));
  const e6 = makeLocal({ winRule: 'pass6' });
  e6.clearBotTimer();
  const e10 = makeLocal({ winRule: 'pass10' });
  e10.clearBotTimer();
  const eA2 = makeLocal({ winRule: 'passA2', doubleDownDelta: 4, turnSeconds: 0 });
  eA2.clearBotTimer();
  assert(e6.room.settings.winLevel === 6 && e10.room.settings.winLevel === 10, '过6 / 过10 的通关目标级牌分别为 6 / 10');
  assert(
    eA2.room.settings.winLevel === 14 && eA2.room.settings.bounceBackAtA === true && eA2.room.settings.doubleDownDelta === 4 && eA2.room.settings.turnSeconds === 0,
    '过A翻山开启、双上升4级、出牌不限时设置生效'
  );
  e6.destroy();
  e10.destroy();
  eA2.destroy();

  const ed = makeLocal({ winRule: 'pass10', doubleDownDelta: 4 });
  ed.clearBotTimer();
  ed.room.teamLevels = { red: 2, blue: 2 };
  ed.room.bankerTeam = 'red';
  ed.room.phase = 'playing';
  ed.room.finishOrder = [0, 2, 1, 3];
  ed.room.seats.forEach((s, i) => {
    s.finishedOrder = i + 1;
  });
  ed.checkAndFinalizeRound();
  ed.clearBotTimer();
  assert(
    ed.room.phase === 'round_over' && ed.room.teamLevels.red === 6 && ed.room.lastRoundResult.resultLabel.indexOf('+4级') !== -1,
    '双上按设置升 4 级: ' + ed.room.lastRoundResult.resultLabel + ' → 打 ' + ed.room.teamLevels.red
  );
  ed.destroy();

  const ep = makeLocal({ winRule: 'pass10', doubleDownDelta: 3 });
  ep.clearBotTimer();
  ep.room.teamLevels = { red: 10, blue: 5 };
  ep.room.bankerTeam = 'red';
  ep.room.phase = 'playing';
  ep.room.finishOrder = [0, 1, 2, 3];
  ep.room.seats.forEach((s) => {
    s.finishedOrder = 1;
  });
  ep.checkAndFinalizeRound();
  ep.clearBotTimer();
  assert(
    ep.room.phase === 'match_over' && ep.room.lastRoundResult.matchWinner === 'red' && ep.room.lastRoundResult.resultLabel.indexOf('过10') !== -1,
    '过10规则：打 10 成功通关: ' + ep.room.lastRoundResult.resultLabel
  );
  ep.destroy();

  const eb = makeLocal({ winRule: 'passA2', startingLevel: 2 });
  eb.clearBotTimer();
  const loseAtA = () => {
    eb.clearBotTimer();
    eb.room.phase = 'playing';
    eb.room.teamLevels = { red: 14, blue: 5 };
    eb.room.bankerTeam = 'red';
    eb.room.finishOrder = [1, 3, 0, 2];
    eb.room.seats.forEach((s) => {
      s.finishedOrder = 1;
    });
    eb.checkAndFinalizeRound();
  };
  loseAtA();
  assert(eb.room.teamLevels.red === 14 && eb.room.aFailByTeam.red === 1, '过A翻山：打A方未过第 1 次记 1');
  loseAtA();
  assert(eb.room.aFailByTeam.red === 2, '过A翻山：第 2 次记 2');
  loseAtA();
  eb.clearBotTimer();
  assert(
    eb.room.teamLevels.red === 2 && eb.room.aFailByTeam.red === 0,
    '过A翻山：第 3 次退回起始级牌 2: 打 ' + eb.room.teamLevels.red
  );
  eb.destroy();

  console.log('[引擎] 每局结束准备下一局');
  const er = makeLocal({ enableTribute: false });
  er.clearBotTimer();
  er.room.phase = 'round_over';
  const rn0 = er.room.roundNumber;
  const notHuman = er.setReady(true, 1);
  assert(notHuman.ok === false, 'AI 座位不能调用准备');
  const r1 = er.setReady(true, 0);
  assert(r1.ok && r1.allReady === true && er.room.readySeats[0] === true, '单机（仅自己真人）准备后立即满足全员准备');
  const stBeforeReady = er.buildState(0);
  assert(stBeforeReady.readySeats[0] === true && stBeforeReady.humanSeats.indexOf(0) !== -1, '牌局状态广播携带 humanSeats / readySeats');
  await wait(1150);
  er.clearBotTimer();
  assert(er.room.roundNumber === rn0 + 1 && er.room.readySeats[0] !== true, '准备后自动开下一局并清空准备状态: 第 ' + er.room.roundNumber + ' 局');
  er.destroy();

  const en = new GameEngine({ humanSeats: [0, 1], network: true, enableTribute: false, speed: 1 });
  en.clearBotTimer();
  en.room.phase = 'round_over';
  const rnN = en.room.roundNumber;
  const a1 = en.setReady(true, 0);
  assert(a1.ok && a1.allReady === false, '联机两人桌：只有房主准备时尚未全员准备');
  await wait(1050);
  assert(en.room.roundNumber === rnN, '未全员准备时不会自动开下一局');
  const a2 = en.setReady(true, 1);
  en.clearBotTimer();
  assert(a2.ok && a2.allReady === true, '好友也准备后满足全员准备');
  await wait(1150);
  en.clearBotTimer();
  assert(en.room.roundNumber === rnN + 1 && Object.keys(en.room.readySeats).length === 0, '全员准备后自动开下一局: 第 ' + en.room.roundNumber + ' 局');
  en.room.phase = 'round_over';
  en.room.teamLevels = { red: 2, blue: 2 };
  en.clearBotTimer();
  const rr = en.applyRemoteAction({ seatIndex: 1, kind: 'ready', payload: { ready: true } });
  assert(rr.ok && en.room.readySeats[1] === true, '房主引擎通过 applyRemoteAction 处理好友 ready 动作');
  const rr0 = en.applyRemoteAction({ seatIndex: 0, kind: 'ready', payload: { ready: true } });
  assert(rr0.ok && en.room.readySeats[0] === true, '房主座位也能通过统一接口准备');
  en.destroy();

  // 清理联机测试房间
  actAs(PROFILE_HOST);
  await roomApi.closeRoom(roomId, true);

  if (failed > 0) {
    console.error(`入口与房间冒烟失败 ${failed} 项`);
    process.exitCode = 1;
  } else {
    console.log('入口与房间冒烟全部通过');
  }
})().catch((e) => {
  console.error('入口与房间冒烟异常', e);
  process.exitCode = 1;
});
