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
  const inviteApi = require(path.join(MP, 'utils', 'invite.js'));

  console.log('[联机] 房间 API 与数据库 RLS 权限');
  actAs(PROFILE_HOST);
  const created = await roomApi.createRoom({ name: '房主阿明', seatIndex: 0, settings: { difficulty: 'medium' } });
  assert(created.ok && created.room && /^[A-Z2-9]{6}$/.test(created.room.code), '房主创建牌桌并生成 6 位牌桌号: ' + (created.room && created.room.code));
  const rid = created.room.id;
  const roomCode = created.room.code;
  assert(created.seat && created.seat.seatIndex === 0 && created.seat.ownerId === 'uid_host', '房主自动入座 0 位');
  assert(created.seat.avatar === AVATAR_HOST, '房主座位携带可跨设备显示的头像');

  const parsed = inviteApi.parseInviteOptions({ invite: 'ABC234', from: encodeURIComponent('房主阿明'), room: roomCode });
  assert(parsed && parsed.room === roomCode, '分享卡片解析带牌桌号: ' + (parsed && parsed.room));
  assert(
    inviteApi.buildSharePath('/pages/index/index', PROFILE_HOST, 'lobby', roomCode).indexOf('room=' + roomCode) !== -1,
    '分享路径带上牌桌号参数'
  );

  actAs(PROFILE_GUEST);
  const joined = await roomApi.joinRoomByCode(roomCode, undefined, '好友小周');
  if (!(joined.ok && joined.room && joined.seat.seatIndex === 1)) {
    console.error('join debug:', JSON.stringify(joined));
  }
  assert(joined.ok && joined.room && joined.seat.seatIndex === 1, '好友凭牌桌号自动入座空位 1 位');
  assert(joined.seats.length === 2, '牌桌共有 2 位真人');
  assert(joined.seat.avatar === AVATAR_GUEST, '好友入座携带自己的头像');
  assert(joined.seats.find((s) => s.seatIndex === 0).avatar === AVATAR_HOST, '好友能读到房主座位头像');
  const dupJoin = await roomApi.joinRoomByCode(roomCode, 2, '好友小周');
  assert(dupJoin.ok && dupJoin.alreadyIn === true && dupJoin.seat.seatIndex === 1, '同一好友重复加入保持原座位');
  const move = await roomApi.moveSeat(rid, 2, '好友小周');
  assert(move.ok && move.seatIndex === 2, '等待开局前好友可自选换到 2 位');
  const movedBack = await roomApi.moveSeat(rid, 1, '好友小周');
  assert(movedBack.ok && movedBack.seatIndex === 1, '好友可再换回 1 位');
  const movedSeats = await roomApi.fetchSeats(rid);
  assert(
    movedSeats.ok && movedSeats.seats.find((s) => s.ownerId === 'uid_guest').avatar === AVATAR_GUEST,
    '换座后头像保留'
  );
  const tmpAvatar = 'data:image/png;base64,dG1wYXZhdGFy';
  const updAvatar = await roomApi.updateMyAvatar(rid, tmpAvatar);
  const afterAvatar = await roomApi.fetchSeats(rid);
  assert(
    updAvatar.ok && afterAvatar.ok && afterAvatar.seats.find((s) => s.ownerId === 'uid_guest').avatar === tmpAvatar,
    '大厅里更换头像同步到牌桌座位'
  );
  await roomApi.updateMyAvatar(rid, AVATAR_GUEST);

  actAs(PROFILE_HOST);
  const started = await roomApi.startRoom(rid, { difficulty: 'medium', startingLevel: 2, enableTribute: true });
  assert(started.ok && started.room.status === 'playing', '房主开始牌局，牌桌置为 playing');

  storage.guandan_user = Object.assign({}, {
    uid: 'local_late',
    cloudUid: 'uid_late',
    nickName: '迟到路人',
    inviteCode: 'LATEZZ',
    loginType: 'wechat',
    loggedIn: true,
    cloudSynced: true,
  });
  fakeCloud.state.session = { accessToken: 'mock-token', user: { id: 'uid_late', provider: 'wechat', isAnonymous: false } };
  const joinAfterStart = await roomApi.joinRoomByCode(roomCode, 3, '迟到路人');
  assert(
    joinAfterStart.ok && joinAfterStart.rejoin === true && joinAfterStart.seat.seatIndex === 3,
    '开局后好友可入座空位（原 AI 座位）中途加入'
  );
  await roomApi.leaveRoom(rid);
  assert(fakeCloud.state.seats.filter((s) => s.room_id === rid).length === 2, '中途入座者离开后座位释放');
  actAs(PROFILE_GUEST);
  const closeByGuest = await roomApi.closeRoom(rid, true);
  assert(!closeByGuest.ok, '非房主不能解散牌桌: ' + closeByGuest.error);

  console.log('[联机] 房主端 / 好友端牌桌页同步');
  actAs(PROFILE_HOST);
  require(path.join(MP, 'pages', 'game', 'game.js'));
  const gameCfg = pageCfg;
  const gameHost = instantiate(gameCfg);
  gameHost.onLoad({ room: String(rid), code: roomCode });
  await wait(80);
  const hostEngine = gameHost._engine;
  assert(Boolean(hostEngine), '房主端创建联机引擎');
  const hostShare = gameHost.onShareAppMessage();
  assert(
    hostShare.path.indexOf('/pages/rule/rule?invite=') === 0 && hostShare.path.indexOf('room=' + roomCode) !== -1,
    '房主牌桌内分享卡片走规则页并携带牌桌号（好友点开自动入座）: ' + hostShare.path
  );
  const hostTimeline = gameHost.onShareTimeline();
  assert(hostTimeline.query.indexOf('room=' + roomCode) !== -1, '房主牌桌朋友圈分享携带牌桌号');
  await wait(320);
  gameHost.clearOnlineTimers();
  await wait(20);
  assert(gameHost.data.onlineMode === true && gameHost.data.onlineRole === 'host', '房主牌桌进入联机模式');
  assert(gameHost.data.onlineLoading === false && gameHost.data.onlineError === '', '房主端连接完成无报错');
  assert(gameHost.data.roomCode === roomCode, '牌桌页显示牌桌号: ' + gameHost.data.roomCode);
  assert(
    hostEngine.humanSeats.length === 2 && hostEngine.humanSeats.indexOf(0) !== -1 && hostEngine.humanSeats.indexOf(1) !== -1,
    '引擎识别 2 个真人座位: ' + hostEngine.humanSeats.join(',')
  );
  assert(hostEngine.room.seats[2].occupiedBy === 'bot' && hostEngine.room.seats[3].occupiedBy === 'bot', '空余 2 席由 AI 自动补位');
  assert(
    hostEngine.room.seats[0].avatar === AVATAR_HOST &&
      hostEngine.room.seats[1].avatar === AVATAR_GUEST &&
      hostEngine.room.seats[2].avatar === '',
    '引擎各真人座位带各自头像，AI 座位留空'
  );
  assert(gameHost.data.myAvatar === AVATAR_HOST, '房主牌桌底部显示自己的头像');
  assert(
    [gameHost.data.top.plate, gameHost.data.left.plate, gameHost.data.right.plate].some((p) => p.avatar === AVATAR_GUEST),
    '房主牌桌座位显示好友头像'
  );
  assert(fakeCloud.state.views.length === 2, '房主向云端发布 2 个座位视图: ' + fakeCloud.state.views.length);

  const viewHost = fakeCloud.state.views.find((v) => v.seat_index === 0);
  const viewGuest = fakeCloud.state.views.find((v) => v.seat_index === 1);
  const hostHandIds = viewHost.state.myHand.map((c) => c.id);
  const guestHandIds = viewGuest.state.myHand.map((c) => c.id);
  assert(viewGuest.state.mySeat === 1 && guestHandIds.length === 27, '好友视图是 1 号位视角且手牌 27 张');
  assert(hostHandIds.every((id) => guestHandIds.indexOf(id) === -1), '好友视图中不含房主手牌（按座位脱敏）');
  assert(viewHost.state.teammateHand.length === 0 && viewGuest.state.teammateHand.length === 0, '联机模式不泄露队友手牌');
  assert(
    viewGuest.state.seats[1].avatar === AVATAR_GUEST &&
      viewHost.state.seats[1].avatar === AVATAR_GUEST &&
      viewHost.state.seats[2].avatar === '',
    '云端视图携带各座位头像（AI 座位为空）'
  );
  assert(viewGuest.state.seats[0].avatar === AVATAR_HOST, '好友视图可读取房主座位头像');

  actAs(PROFILE_GUEST);
  const peekHostSeat = await roomApi.fetchView(rid, 0);
  assert(peekHostSeat.ok && peekHostSeat.view === null, '好友无法读取房主座位的视图（RLS 隔离）');
  const ownView = await roomApi.fetchView(rid, 1);
  assert(ownView.ok && ownView.view && ownView.view.state.mySeat === 1, '好友可读取自己的座位视图');

  const gameGuest = instantiate(gameCfg);
  gameGuest.onLoad({ room: String(rid), code: roomCode });
  await wait(200);
  gameGuest.clearOnlineTimers();
  assert(gameGuest.data.onlineMode === true && gameGuest.data.onlineRole === 'guest', '好友牌桌进入联机模式');
  assert(gameGuest.data.onlineLoading === false && gameGuest.data.onlineError === '', '好友端加载到牌局状态并进入牌桌');
  assert(gameGuest.data.myName === '好友小周', '好友端视角昵称为自己: ' + gameGuest.data.myName);
  assert(gameGuest.data.myAvatar === AVATAR_GUEST, '好友牌桌底部显示自己的头像');
  const guestPlates = [gameGuest.data.top.plate, gameGuest.data.left.plate, gameGuest.data.right.plate];
  assert(guestPlates.some((p) => p.avatar === AVATAR_HOST), '好友牌桌显示房主头像');
  assert(guestPlates.some((p) => p.isBot && p.avatarText === 'AI' && p.avatar === ''), '好友牌桌 AI 座位显示 AI 徽标');
  assert(gameGuest.data.columns.length > 0 && gameGuest.data.myCount === 27, '好友端渲染 27 张手牌');
  assert(gameGuest._engine === null, '好友端不运行权威引擎');

  console.log('[联机] 好友提交动作 → 房主处理 → 状态回传');
  const managedBefore = gameGuest.data.isManaged;
  gameGuest.onToggleManaged();
  await wait(80);
  assert(fakeCloud.state.actions.length === 1, '好友的托管操作已写入 game_room_actions');
  const actManaged = fakeCloud.state.actions[0];
  assert(
    actManaged.kind === 'managed' && actManaged.owner_id === 'uid_guest' && actManaged.seat_index === 1 && actManaged.payload.managed === !managedBefore,
    '动作字段正确: kind=' + actManaged.kind + ', payload=' + JSON.stringify(actManaged.payload)
  );

  actAs(PROFILE_HOST);
  await wait(20);
  gameHost.pollHostActions();
  await wait(120);
  assert(hostEngine.room.seats[1].isManaged === !managedBefore, '房主引擎已应用好友的托管状态');
  assert(Boolean(fakeCloud.state.actions[0].processed_at), '房主已确认动作 processed_at');
  await wait(260);
  assert(fakeCloud.state.views.find((v) => v.seat_index === 1).state.seats[1].isManaged === !managedBefore, '派对视图已更新托管状态');

  actAs(PROFILE_GUEST);
  await wait(20);
  gameGuest.pollGuestView();
  await wait(120);
  assert(gameGuest.data.isManaged === !managedBefore, '好友端收到新 seq 并同步托管状态');

  // 聊天动作
  gameGuest.onSendChat({ currentTarget: { dataset: { idx: 0 } } });
  await wait(80);
  const chatAct = fakeCloud.state.actions[fakeCloud.state.actions.length - 1];
  assert(chatAct.kind === 'chat' && chatAct.payload && chatAct.payload.text, '好友聊天写入动作: ' + chatAct.kind);
  actAs(PROFILE_HOST);
  await wait(20);
  gameHost.pollHostActions();
  await wait(280);
  assert(
    hostEngine.room.recentChats.some((c) => c.seatIndex === 1 && c.text === chatAct.payload.text),
    '房主引擎收到好友快捷语并广播'
  );
  actAs(PROFILE_GUEST);
  gameGuest.pollGuestView();
  await wait(120);
  assert(
    gameGuest._state.recentChats.some((c) => c.seatIndex === 1 && c.text === chatAct.payload.text),
    '好友端视图回传聊天记录'
  );

  // 回归验证：按座位独立聊天冷却（房主与好友 1 秒内同时发言互不吞消息）
  actAs(PROFILE_HOST);
  const chatBeforeHost = hostEngine.room.recentChats.length;
  hostEngine.sendQuickChat({ text: '我也来一句！', mood: 'tease', voiceKey: 'chat_hurry' }, 0);
  assert(hostEngine.room.recentChats.length === chatBeforeHost + 1, '按座位独立冷却：好友刚发言后房主立即发言不被吞掉');

  // 回归验证：heartbeatView(rid) 刷新所有联机成员视图的 updated_at，防止好友长时间思考被误踢
  const guestViewRow = fakeCloud.state.views.find((v) => v.room_id === rid && v.seat_index === 1);
  guestViewRow.updated_at = '2020-01-01T00:00:00.000Z';
  await roomApi.heartbeatView(rid);
  assert(guestViewRow.updated_at !== '2020-01-01T00:00:00.000Z', '房主心跳同步刷新好友座位视图 updated_at 防误踢');

  // 好友真实出牌
  actAs(PROFILE_HOST);
  hostEngine.clearBotTimer();
  hostEngine.room.phase = 'playing';
  hostEngine.room.finishOrder = [];
  hostEngine.room.tribute = null;
  hostEngine.room.lastRoundResult = null;
  hostEngine.room.lastCombo = null;
  hostEngine.room.lastComboSeat = null;
  hostEngine.room.passCountSinceLastPlay = 0;
  hostEngine.room.trickLeader = 1;
  hostEngine.room.currentTurn = 1;
  hostEngine.room.seats[1].isManaged = false;
  hostEngine.room.seats[1].finishedOrder = null;
  hostEngine.room.seats[1].cardCount = hostEngine.room.hands[1].length;
  hostEngine.room.deadlineAt = null;
  if (typeof hostEngine.beginTurn === 'function') hostEngine.beginTurn();
  hostEngine.broadcast();
  await wait(280);

  actAs(PROFILE_GUEST);
  gameGuest.pollGuestView();
  await wait(140);
  assert(gameGuest.data.isMyTurn === true, '轮到好友出牌时好友端进入自己的回合');
  const guestStateNow = gameGuest._state;
  const playCard = guestStateNow.myHand[0];
  gameGuest._selected = new Set([playCard.id]);
  gameGuest.refreshView();
  assert(gameGuest.data.canSubmit === true, '好友选中单张牌可出');
  gameGuest.onPlay();
  await wait(90);
  const playAct = fakeCloud.state.actions[fakeCloud.state.actions.length - 1];
  assert(
    playAct.kind === 'play' && playAct.payload.cardIds && playAct.payload.cardIds[0] === playCard.id,
    '好友出牌动作 cardIds 正确'
  );

  actAs(PROFILE_HOST);
  await wait(20);
  gameHost.pollHostActions();
  await wait(140);
  assert(hostEngine.room.hands[1].length === 26, '房主引擎执行好友出牌，手牌 27→26');
  await wait(280);
  assert(fakeCloud.state.views.find((v) => v.seat_index === 1).state.myHand.length === 26, '云端视图同步好友手牌 26 张');

  actAs(PROFILE_GUEST);
  gameGuest.pollGuestView();
  await wait(140);
  assert(gameGuest.data.myCount === 26, '好友端手牌数更新为 26');

  console.log('[联机] 掉线自动托管');
  actAs(PROFILE_HOST);
  hostEngine.room.seats[1].isManaged = false;
  const guestSeat = fakeCloud.state.seats.find((s) => s.room_id === rid && s.seat_index === 1);
  guestSeat.last_seen_at = new Date(Date.now() - 120000).toISOString();
  gameHost.checkGuestPresence();
  await wait(150);
  assert(hostEngine.room.seats[1].isManaged === true, '好友心跳超时后房主自动切换该座位为 AI 托管');
  assert(String(gameHost.data.notice).indexOf('掉线') !== -1, '房主端提示掉线托管: ' + gameHost.data.notice);

  console.log('[联机] 退出后重回牌桌');
  actAs(PROFILE_GUEST);
  gameGuest.exitToLobby();
  await wait(120);
  assert(fakeCloud.state.seats.some((s) => s.owner_id === 'uid_guest'), '好友在牌局中退出后保留原座位（可重新连接）');
  assert(roomApi.readActiveRoom() === null, '好友退出后本机活动牌桌记录已清理（不会自动拉回牌局）');
  const recentInfo = roomApi.readRecentRoom();
  assert(
    recentInfo && recentInfo.roomId === rid && recentInfo.code === roomCode,
    '好友退出后记录最近牌桌，供大厅「回到牌桌」入口展示'
  );
  const rejoined = await roomApi.joinRoomByCode(roomCode, 1, '好友小周');
  assert(
    rejoined.ok && rejoined.alreadyIn === true && rejoined.rejoin === true && rejoined.seat.seatIndex === 1,
    '好友可重新进入刚才的牌局并回到原座位'
  );
  // 重连后心跳恢复：房主端自动取消掉线托管
  actAs(PROFILE_HOST);
  const guestSeatBack = fakeCloud.state.seats.find((s) => s.room_id === rid && s.seat_index === 1);
  const managedBeforeBack = hostEngine.room.seats[1].isManaged;
  guestSeatBack.last_seen_at = new Date().toISOString();
  gameHost.checkGuestPresence();
  await wait(140);
  assert(
    managedBeforeBack === true && hostEngine.room.seats[1].isManaged === false,
    '好友重新连接后房主自动取消 AI 托管'
  );
  assert(String(gameHost.data.notice).indexOf('重新连接') !== -1, '房主端提示好友重新连接: ' + gameHost.data.notice);

  // 好友重新打开牌桌页（同座位重连）：能读取最新视图并继续对局
  actAs(PROFILE_GUEST);
  const backView = await roomApi.fetchView(rid, 1);
  assert(backView.ok && backView.view && backView.view.state, '好友重连后能读取最新座位视图');
  const gameGuestBack = instantiate(gameCfg);
  gameGuestBack.onLoad({ room: String(rid), code: roomCode });
  await wait(220);
  gameGuestBack.clearOnlineTimers();
  assert(
    gameGuestBack.data.onlineMode === true &&
      gameGuestBack.data.onlineRole === 'guest' &&
      gameGuestBack.data.onlineLoading === false &&
      !gameGuestBack.data.onlineError,
    '好友从牌局退出后可重新进入同一张牌桌继续对局'
  );
  assert(gameGuestBack.data.roomCode === roomCode, '重连后牌桌号一致: ' + gameGuestBack.data.roomCode);
  gameGuestBack.onUnload();
  await wait(60);

  console.log('[联机] 牌局进行中好友中途加入');
  const PROFILE_LATE = {
    uid: 'local_late',
    cloudUid: 'uid_late',
    nickName: '迟到小李',
    avatarData: 'data:image/png;base64,bGF0ZQ==',
    avatarUrl: '/saved/late.png',
    inviteCode: 'LATEEE',
    loginType: 'wechat',
    loggedIn: true,
    cloudSynced: true,
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
    loginCount: 1,
  };
  actAs(PROFILE_LATE);
  const lateJoin = await roomApi.joinRoomByCode(roomCode, 2, '迟到小李');
  assert(
    lateJoin.ok && lateJoin.seat && lateJoin.seat.seatIndex === 2 && lateJoin.rejoin === true,
    '牌局进行中好友可入座空位（原 AI 座位）'
  );
  actAs(PROFILE_HOST);
  const guestSeatAlive = fakeCloud.state.seats.find((s) => s.room_id === rid && s.seat_index === 1);
  if (guestSeatAlive) guestSeatAlive.last_seen_at = new Date().toISOString();
  gameHost.checkGuestPresence();
  await wait(320);
  assert(
    hostEngine.isHumanSeatIndex(2) && hostEngine.room.seats[2].occupiedBy === 'human',
    '房主端把新入座的好友切换为真人接管 AI 座位'
  );
  assert(hostEngine.humanSeats.length === 3, '房主引擎真人座位增至 3 个: ' + hostEngine.humanSeats.join(','));
  assert(String(gameHost.data.notice).indexOf('加入牌桌') !== -1, '房主端提示好友加入牌桌: ' + gameHost.data.notice);
  const lateViewRow = fakeCloud.state.views.find((v) => v.room_id === rid && v.seat_index === 2);
  assert(
    Boolean(lateViewRow) && lateViewRow.state.mySeat === 2 && lateViewRow.state.myHand.length > 0,
    '房主为中途加入的好友发布座位视图'
  );
  actAs(PROFILE_LATE);
  const gameLate = instantiate(gameCfg);
  gameLate.onLoad({ room: String(rid), code: roomCode });
  await wait(220);
  gameLate.clearOnlineTimers();
  assert(
    gameLate.data.onlineMode === true &&
      gameLate.data.onlineRole === 'guest' &&
      gameLate.data.onlineLoading === false &&
      !gameLate.data.onlineError,
    '中途加入的好友进入牌局成功'
  );
  assert(gameLate.data.myName === '迟到小李', '中途加入的好友昵称正确: ' + gameLate.data.myName);
  gameLate.onUnload();
  await wait(60);

  console.log('[联机] 离开与解散');
  actAs(PROFILE_HOST);
  gameHost.exitToLobby();
  await wait(120);
  assert(fakeCloud.state.rooms.find((r) => r.id === rid).status === 'closed', '房主退出后牌桌置为 closed');
  assert(fakeCloud.state.seats.filter((s) => s.room_id === rid).length === 0, '房主解散时清理本桌座位');
  assert(roomApi.readActiveRoom() === null, '房主本机活动牌桌记录已清理');
  assert(roomApi.readRecentRoom() === null, '房主解散后最近牌桌记录一并清除');

  console.log('[联机] 大厅快速开始先创建等待牌桌');
  actAs(PROFILE_HOST);
  require(path.join(MP, 'pages', 'index', 'index.js'));
  const index = instantiate(pageCfg);
  index.onLoad();
  await wait(40);
  const navBefore = calls.filter((c) => c.indexOf('navigateTo:') === 0).length;
  index.onStart();
  await wait(120);
  assert(index.data.inRoom === true && index.data.roomIsHost === true, '登录后点开始先创建联机牌桌并留在大厅组队');
  assert(index.data.roomStatus === 'waiting' && index.data.startMain === '开始牌局', '等待好友入座，按钮变为开始牌局: ' + index.data.startMain);
  assert(calls.filter((c) => c.indexOf('navigateTo:') === 0).length === navBefore, '创建等待牌桌时不直接跳转牌桌页');
  const hostRoomId = index._room ? index._room.id : 0;
  index.onDissolveRoom();
  await wait(60);
  assert(index.data.inRoom === false, '房主解散牌桌后大厅回到未组队状态');
  assert(fakeCloud.state.rooms.find((r) => r.id === hostRoomId).status === 'closed', '大厅解散牌桌置为 closed');

  if (failed > 0) {
    console.error(`联机冒烟失败 ${failed} 项`);
    process.exitCode = 1;
  } else {
    console.log('联机冒烟全部通过');
  }
})().catch((e) => {
  console.error('联机冒烟异常', e);
  process.exitCode = 1;
});
