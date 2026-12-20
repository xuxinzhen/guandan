/**
 * 联机牌桌（云端房间）：
 * - game_rooms / game_room_seats：创建牌桌、牌桌号、成员自选座位；
 * - game_room_views：房主把每个真人座位各自的脱敏牌局状态写入云端，好友只能读自己的座位；
 * - game_room_actions：好友把出牌/过牌/进贡/托管/聊天提交到云端，由房主客户端轮询处理。
 * 所有权限由数据库 RLS 约束；本模块只负责调用与错误转换。
 */
const { cloud } = require('./cloud.js');
const user = require('./user.js');

const ACTIVE_KEY = 'guandan_active_room';
const RECENT_KEY = 'guandan_recent_room';
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// 轮询节奏（毫秒）
const ROOM_POLL_MS = 1200;
const VIEW_POLL_MS = 600;
const ACTION_POLL_MS = 400;
const PRESENCE_POLL_MS = 5000;
const HEARTBEAT_MS = 8000;
const OFFLINE_MS = 45000;

function randomCode() {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return out;
}

function normalizeSeat(value) {
  const n = Number(value);
  return n === 1 || n === 2 || n === 3 ? n : 0;
}

/** 规则页可选项（与 pages/rule 页面及引擎保持一致） */
const WIN_RULES = ['pass6', 'pass10', 'passA', 'passA2'];
const DOUBLE_DOWN_OPTIONS = [3, 4];
const TURN_SECONDS_OPTIONS = [15, 30, 0];
const SPECTATE_MODES = ['off', 'live', 'delay'];
const DEAL_MODES = ['random', 'noShuffle', 'ai'];
const DOUBLE_MODES = ['none', 'four', 'sf'];

/** 规则「过几」对应整场通关目标级牌：过 6 / 过 10 / 过 A（翻山同为过 A） */
function winLevelOf(winRule) {
  if (winRule === 'pass6') return 6;
  if (winRule === 'pass10') return 10;
  return 14;
}

function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const difficulty = s.difficulty === 'easy' || s.difficulty === 'hard' ? s.difficulty : 'medium';
  const level = Number(s.startingLevel);
  const startingLevel = [2, 5, 10, 14].indexOf(level) !== -1 ? level : 2;
  const tributeRaw = s.enableTribute;
  const enableTribute = tributeRaw !== false && tributeRaw !== '0' && tributeRaw !== 0;
  const winRule = WIN_RULES.indexOf(s.winRule) !== -1 ? s.winRule : 'passA';
  const doubleDownDelta = Number(s.doubleDownDelta) === 4 ? 4 : 3;
  const turnSeconds = Number(s.turnSeconds) === 15 ? 15 : Number(s.turnSeconds) === 0 ? 0 : 30;
  const spectate = SPECTATE_MODES.indexOf(s.spectate) !== -1 ? s.spectate : 'off';
  const dealMode = DEAL_MODES.indexOf(s.dealMode) !== -1 ? s.dealMode : 'random';
  const doubleMode = DOUBLE_MODES.indexOf(s.doubleMode) !== -1 ? s.doubleMode : 'none';
  return {
    difficulty,
    startingLevel,
    enableTribute,
    winRule,
    doubleDownDelta,
    turnSeconds,
    spectate,
    dealMode,
    doubleMode,
  };
}

function rowsOf(res) {
  if (!res) return [];
  if (Array.isArray(res.data)) return res.data;
  return res.data ? [res.data] : [];
}

function nowIso() {
  return new Date().toISOString();
}

function friendly(err, fallback) {
  if (!err) return fallback || '操作失败，请稍后重试';
  const code = err.code || '';
  if (code === '23505') return '该位置刚被其他牌友占了，请换一个空位';
  if (code === '23514') return '座位号无效，请重试';
  if (code === '42501') return '登录状态已失效或你不在牌桌中，请重新登录后再试';
  if (code === '42P01') return '联机服务尚未初始化，请稍后再试';
  if (err.kind === 'network' || err.kind === 'timeout' || err.status === 0) {
    return '网络异常，请检查网络后重试';
  }
  const msg = String(err.message || '').trim();
  return msg ? msg.slice(0, 80) : fallback || '操作失败，请稍后重试';
}

function currentUid() {
  try {
    const p = user.ensureUser();
    return p && p.loggedIn && p.cloudUid ? String(p.cloudUid) : '';
  } catch (e) {
    return '';
  }
}

function isLoggedIn() {
  return Boolean(currentUid());
}

function normalizeRoom(row) {
  if (!row) return null;
  return {
    id: Number(row.id) || 0,
    code: String(row.code || ''),
    hostId: String(row.host_id || ''),
    hostName: String(row.host_name || '牌友'),
    status: String(row.status || 'waiting'),
    settings: normalizeSettings(row.settings || {}),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    closedAt: row.closed_at ? String(row.closed_at) : '',
  };
}

function normalizeSeatRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id) || 0,
    roomId: Number(row.room_id) || 0,
    ownerId: String(row.owner_id || ''),
    seatIndex: Number(row.seat_index) || 0,
    name: String(row.player_name || '牌友'),
    avatar: String(row.avatar_data || ''),
    ready: Boolean(row.ready),
    joinedAt: String(row.joined_at || ''),
    lastSeenAt: String(row.last_seen_at || ''),
  };
}

/** 本机当前玩家的头像数据（压缩后的 data URI，可随座位同步给其他设备） */
function localAvatarData() {
  try {
    const p = user.ensureUser();
    const data = p && typeof p.avatarData === 'string' ? p.avatarData : '';
    return data.indexOf('data:image/') === 0 && data.length <= 90000 ? data : '';
  } catch (e) {
    return '';
  }
}

// ==================== 本机保存的当前房间 ====================

function saveActiveRoom(info) {
  if (!info || !info.roomId) return;
  const record = {
    roomId: Number(info.roomId) || 0,
    code: String(info.code || ''),
    seatIndex: normalizeSeat(info.seatIndex),
  };
  try {
    wx.setStorageSync(ACTIVE_KEY, record);
  } catch (e) {}
  // 同步记录"最近房间"，好友中途退出后大厅仍可一键回到刚才的牌桌
  saveRecentRoom(record);
}

/** 记录最近进入过的牌桌（退出后用于重新进入） */
function saveRecentRoom(info) {
  if (!info || !info.roomId) return;
  try {
    wx.setStorageSync(RECENT_KEY, {
      roomId: Number(info.roomId) || 0,
      code: String(info.code || ''),
      seatIndex: normalizeSeat(info.seatIndex),
      savedAt: Date.now(),
    });
  } catch (e) {}
}

function readRecentRoom() {
  try {
    const raw = wx.getStorageSync(RECENT_KEY);
    if (!raw || typeof raw !== 'object' || !Number(raw.roomId) || !String(raw.code || '')) return null;
    return {
      roomId: Number(raw.roomId),
      code: String(raw.code || ''),
      seatIndex: normalizeSeat(raw.seatIndex),
      savedAt: Number(raw.savedAt) || 0,
    };
  } catch (e) {
    return null;
  }
}

function clearRecentRoom() {
  try {
    wx.removeStorageSync(RECENT_KEY);
  } catch (e) {}
}

function readActiveRoom() {
  try {
    const raw = wx.getStorageSync(ACTIVE_KEY);
    if (!raw || typeof raw !== 'object' || !Number(raw.roomId)) return null;
    return {
      roomId: Number(raw.roomId),
      code: String(raw.code || ''),
      seatIndex: normalizeSeat(raw.seatIndex),
    };
  } catch (e) {
    return null;
  }
}

function clearActiveRoom() {
  try {
    wx.removeStorageSync(ACTIVE_KEY);
  } catch (e) {}
}

// ==================== 房间 CRUD ====================

/** 房主创建牌桌并自动入座，返回 { ok, room, seat, error } */
async function createRoom(options) {
  const profile = user.ensureUser();
  const uid = currentUid();
  if (!uid) {
    return { ok: false, needLogin: true, error: '请先微信登录，再创建牌桌邀请好友联机' };
  }
  const nick = String((options && options.name) || profile.nickName || '牌友').trim().slice(0, 12) || '牌友';
  const avatar = localAvatarData();
  const seat = normalizeSeat(options && options.seatIndex);
  const settings = normalizeSettings(options && options.settings);
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    let res;
    try {
      res = await cloud.database
        .from('game_rooms')
        .insert({ code, host_name: nick, settings, status: 'waiting' })
        .select();
    } catch (e) {
      return { ok: false, error: friendly(e, '创建牌桌失败，请检查网络后重试') };
    }
    if (res && res.error) {
      if (res.error.code === '23505') {
        lastErr = res.error;
        continue;
      }
      return { ok: false, error: friendly(res.error, '创建牌桌失败，请稍后重试') };
    }
    const row = rowsOf(res)[0];
    if (!row || !row.id) return { ok: false, error: '创建牌桌失败：云端未返回房间信息' };
    let seatRes;
    try {
      seatRes = await cloud.database
        .from('game_room_seats')
        .insert({ room_id: row.id, seat_index: seat, player_name: nick, avatar_data: avatar })
        .select();
    } catch (e) {
      seatRes = { error: e };
    }
    const seatRow = rowsOf(seatRes)[0];
    if (!seatRes || seatRes.error || !seatRow) {
      // 清理未成功入座的空房间
      try {
        await cloud.database
          .from('game_rooms')
          .update({ status: 'closed', closed_at: nowIso(), updated_at: nowIso() })
          .eq('id', row.id);
      } catch (e) {}
      return { ok: false, error: friendly(seatRes && seatRes.error, '入座失败，请稍后重试') };
    }
    const room = normalizeRoom(row);
    const seatInfo = normalizeSeatRow(seatRow);
    saveActiveRoom({ roomId: room.id, code: room.code, seatIndex: seatInfo.seatIndex });
    return { ok: true, room, seat: seatInfo, uid };
  }
  return { ok: false, error: friendly(lastErr, '牌桌号生成冲突，请重试') };
}

async function fetchRoomById(roomId) {
  const id = Number(roomId);
  if (!id) return { ok: false, room: null, error: '牌桌号无效' };
  try {
    const res = await cloud.database.from('game_rooms').select('*').eq('id', id).maybeSingle();
    if (res && res.error) return { ok: false, room: null, error: friendly(res.error, '读取牌桌失败') };
    return { ok: true, room: normalizeRoom(res && res.data), error: '' };
  } catch (e) {
    return { ok: false, room: null, error: friendly(e, '读取牌桌失败') };
  }
}

async function fetchRoomByCode(code) {
  const clean = String(code || '').trim().toUpperCase().slice(0, 12);
  if (!clean) return { ok: false, room: null, error: '牌桌号无效' };
  try {
    const res = await cloud.database.from('game_rooms').select('*').eq('code', clean).maybeSingle();
    if (res && res.error) return { ok: false, room: null, error: friendly(res.error, '读取牌桌失败') };
    return { ok: true, room: normalizeRoom(res && res.data), error: '' };
  } catch (e) {
    return { ok: false, room: null, error: friendly(e, '读取牌桌失败') };
  }
}

async function fetchSeats(roomId) {
  const id = Number(roomId);
  if (!id) return { ok: false, seats: [], error: '牌桌号无效' };
  try {
    const res = await cloud.database
      .from('game_room_seats')
      .select('*')
      .eq('room_id', id)
      .order('seat_index', { ascending: true });
    if (res && res.error) return { ok: false, seats: [], error: friendly(res.error, '读取座位失败') };
    const seats = rowsOf(res)
      .map(normalizeSeatRow)
      .filter(Boolean)
      .sort((a, b) => a.seatIndex - b.seatIndex);
    return { ok: true, seats, error: '' };
  } catch (e) {
    return { ok: false, seats: [], error: friendly(e, '读取座位失败') };
  }
}

/**
 * 好友通过牌桌号加入：自动选 preferredSeat 或第一个空位；已在该房间则直接返回原座位。
 * 等待中与进行中的牌桌都允许入座：进行中入座空位后，房主端会把该 AI 座位切换为真人接管。
 * 返回 { ok, room, seat, seats, alreadyIn?, rejoin?, error }
 */
async function joinRoomByCode(code, preferredSeat, name) {
  const uid = currentUid();
  if (!uid) return { ok: false, needLogin: true, error: '请先微信登录，再加入好友牌桌' };
  const profile = user.ensureUser();
  const nick = String(name || profile.nickName || '牌友').trim().slice(0, 12) || '牌友';
  const avatar = localAvatarData();
  const found = await fetchRoomByCode(code);
  if (!found.ok) return { ok: false, error: found.error || '读取牌桌失败' };
  const room = found.room;
  if (!room) return { ok: false, error: '没有找到这张牌桌，可能房主已解散' };
  if (room.status === 'closed') return { ok: false, error: '这张牌桌已解散，可以让房主重新创建' };
  const pref = preferredSeat === undefined || preferredSeat === null ? -1 : normalizeSeat(preferredSeat);
  let lastError = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const seatsRes = await fetchSeats(room.id);
    if (!seatsRes.ok) return { ok: false, error: seatsRes.error || '读取座位失败' };
    const seats = seatsRes.seats;
    const mine = seats.find((s) => s.ownerId === uid);
    if (mine) {
      // 已在牌桌中：顺手刷新座位上的头像与昵称，方便房主端显示最新头像
      if ((avatar && avatar !== mine.avatar) || (nick && nick !== mine.name)) {
        try {
          const updRes = await cloud.database
            .from('game_room_seats')
            .update({ avatar_data: avatar, player_name: nick, last_seen_at: nowIso() })
            .eq('room_id', room.id)
            .eq('owner_id', uid);
          if (!updRes || !updRes.error) {
            mine.avatar = avatar;
            mine.name = nick;
          }
        } catch (e) {}
      }
      return {
        ok: true,
        room,
        seat: mine,
        seats,
        alreadyIn: true,
        rejoin: room.status === 'playing',
        error: '',
      };
    }
    if (room.status !== 'waiting' && room.status !== 'playing') {
      return { ok: false, error: '这张牌桌已解散，可以让房主重新创建' };
    }
    const occupied = {};
    seats.forEach((s) => {
      occupied[s.seatIndex] = true;
    });
    let target = -1;
    if (attempt === 0 && pref >= 0 && pref <= 3 && !occupied[pref]) target = pref;
    if (target === -1) {
      for (let i = 0; i < 4; i++) {
        if (!occupied[i]) {
          target = i;
          break;
        }
      }
    }
    if (target === -1) return { ok: false, error: '这张牌桌已经坐满 4 人' };
    let res;
    try {
      res = await cloud.database
        .from('game_room_seats')
        .insert({ room_id: room.id, seat_index: target, player_name: nick, avatar_data: avatar })
        .select();
    } catch (e) {
      res = { error: e };
    }
    if (res && res.error) {
      lastError = friendly(res.error, '入座失败，请重试');
      if (res.error.code === '23505') continue; // 座位被抢或已入座，重试
      return { ok: false, error: lastError };
    }
    const seatRow = normalizeSeatRow(rowsOf(res)[0]);
    if (!seatRow) {
      lastError = '入座失败：云端未返回座位信息';
      continue;
    }
    const refreshed = await fetchSeats(room.id);
    const seat = seatRow;
    saveActiveRoom({ roomId: room.id, code: room.code, seatIndex: seat.seatIndex });
    return {
      ok: true,
      room,
      seat,
      seats: refreshed.ok ? refreshed.seats : [seat],
      rejoin: room.status === 'playing',
      error: '',
    };
  }
  return { ok: false, error: lastError || '入座失败，请稍后重试' };
}

/** 在等待开局的牌桌里换座位（RLS 只允许修改自己的座位） */
async function moveSeat(roomId, seatIndex, name, avatar) {
  const uid = currentUid();
  if (!uid) return { ok: false, error: '请先微信登录', needLogin: true };
  const id = Number(roomId);
  const seat = normalizeSeat(seatIndex);
  const profile = user.ensureUser();
  const nick = String(name || profile.nickName || '牌友').trim().slice(0, 12) || '牌友';
  const avatarData = typeof avatar === 'string' && avatar ? avatar : localAvatarData();
  try {
    const res = await cloud.database
      .from('game_room_seats')
      .update({ seat_index: seat, player_name: nick, avatar_data: avatarData, last_seen_at: nowIso() })
      .eq('room_id', id)
      .eq('owner_id', uid)
      .select();
    if (res && res.error) {
      return { ok: false, error: friendly(res.error, '换座失败，请重试') };
    }
    const row = rowsOf(res)[0];
    if (!row) return { ok: false, error: '你不在该牌桌中，或牌桌已解散' };
    const seatsRes = await fetchSeats(id);
    const active = readActiveRoom();
    saveActiveRoom({
      roomId: id,
      code: active && active.roomId === id ? active.code : '',
      seatIndex: seat,
    });
    return { ok: true, seatIndex: seat, seats: seatsRes.ok ? seatsRes.seats : [], error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '换座失败，请重试') };
  }
}

/** 更新自己在牌桌座位上的头像（选完头像后同步到等待中的牌桌） */
async function updateMyAvatar(roomId, avatarData) {
  const uid = currentUid();
  const id = Number(roomId);
  if (!uid || !id) return { ok: false, error: '请先微信登录' };
  const data = typeof avatarData === 'string' && avatarData.indexOf('data:image/') === 0
    ? avatarData.slice(0, 90000)
    : '';
  try {
    const res = await cloud.database
      .from('game_room_seats')
      .update({ avatar_data: data })
      .eq('room_id', id)
      .eq('owner_id', uid);
    if (res && res.error) return { ok: false, error: friendly(res.error, '头像同步到牌桌失败') };
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '头像同步到牌桌失败') };
  }
}

/** 更新自己在牌桌座位上的昵称（在大厅修改昵称后同步到等待中的牌桌） */
async function updateMyName(roomId, name) {
  const uid = currentUid();
  const id = Number(roomId);
  const nick = String(name || '').trim().slice(0, 12);
  if (!uid || !id || !nick) return { ok: false, error: '参数无效' };
  try {
    const res = await cloud.database
      .from('game_room_seats')
      .update({ player_name: nick, last_seen_at: nowIso() })
      .eq('room_id', id)
      .eq('owner_id', uid);
    if (res && res.error) return { ok: false, error: friendly(res.error, '昵称同步到牌桌失败') };
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '昵称同步到牌桌失败') };
  }
}

/** 心跳：更新自己在牌桌的 last_seen_at */
async function touchSeat(roomId) {
  const uid = currentUid();
  const id = Number(roomId);
  if (!uid || !id) return false;
  try {
    await cloud.database
      .from('game_room_seats')
      .update({ last_seen_at: nowIso() })
      .eq('room_id', id)
      .eq('owner_id', uid);
    return true;
  } catch (e) {
    return false;
  }
}

/** 更新自己在牌桌座位上的「准备」状态（等待开局 / 准备下一局时由房间页调用） */
async function setSeatReady(roomId, ready) {
  const uid = currentUid();
  const id = Number(roomId);
  if (!uid || !id) return { ok: false, error: '牌桌信息无效' };
  const flag = Boolean(ready);
  try {
    const res = await cloud.database
      .from('game_room_seats')
      .update({ ready: flag, last_seen_at: nowIso() })
      .eq('room_id', id)
      .eq('owner_id', uid);
    if (res && res.error) return { ok: false, error: friendly(res.error, '更新准备状态失败') };
    return { ok: true, ready: flag, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '更新准备状态失败') };
  }
}

/**
 * 离开牌桌。
 * - 默认删除自己的座位（等待大厅里退出，让出位置）；
 * - options.keepSeatWhenPlaying 为 true 且房间已开局（或状态未知）时保留座位：
 *   好友中途退出牌桌后仍可凭"回到刚才的牌桌"或同一邀请卡片重新进入，房主端会自动托管/恢复；
 * - 同时把房间记为"最近房间"，清掉自动恢复用的 active 标记。
 * 返回 Promise<{ ok, keptSeat, roomStatus, code }>
 */
async function leaveRoom(roomId, options) {
  const uid = currentUid();
  const id = Number(roomId);
  const opts = options && typeof options === 'object' ? options : {};
  const active = readActiveRoom();
  let roomInfo = null;
  if (id) {
    try {
      const info = await fetchRoomById(id);
      if (info && info.ok && info.room) roomInfo = info.room;
    } catch (e) {}
  }
  const status = roomInfo ? roomInfo.status : '';
  const code = roomInfo ? roomInfo.code : active && active.roomId === id ? active.code : '';
  const keepSeat =
    Boolean(opts.keepSeatWhenPlaying) && (status === 'playing' || !roomInfo);
  if (id && status !== 'closed') {
    saveRecentRoom({
      roomId: id,
      code,
      seatIndex: active && active.roomId === id ? active.seatIndex : 0,
    });
  }
  if (id && uid && !keepSeat) {
    try {
      await cloud.database
        .from('game_room_seats')
        .delete()
        .eq('room_id', id)
        .eq('owner_id', uid);
    } catch (e) {}
  }
  const cur = readActiveRoom();
  if (!cur || cur.roomId === id) clearActiveRoom();
  return { ok: true, keptSeat: keepSeat, roomStatus: status, code };
}

/** 房主解散牌桌（置为 closed） */
async function closeRoom(roomId, deleteSeats) {
  const uid = currentUid();
  const id = Number(roomId);
  if (!uid || !id) return { ok: false, error: '牌桌信息无效' };
  try {
    const res = await cloud.database
      .from('game_rooms')
      .update({ status: 'closed', closed_at: nowIso(), updated_at: nowIso() })
      .eq('id', id)
      .eq('host_id', uid)
      .select();
    if (res && res.error) return { ok: false, error: friendly(res.error, '解散牌桌失败') };
    if (!rowsOf(res)[0]) return { ok: false, error: '只有房主可以解散牌桌' };
    if (deleteSeats) {
      // 房主可清理本桌座位；失败不影响解散
      try {
        await cloud.database.from('game_room_seats').delete().eq('room_id', id);
      } catch (e) {}
    }
    const active = readActiveRoom();
    if (!active || active.roomId === id) clearActiveRoom();
    const recent = readRecentRoom();
    if (recent && recent.roomId === id) clearRecentRoom();
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '解散牌桌失败') };
  }
}

/** 房主更新牌局设置（仅等待开局时） */
async function updateSettings(roomId, settings) {
  const uid = currentUid();
  const id = Number(roomId);
  if (!uid || !id) return { ok: false, error: '牌桌信息无效' };
  const clean = normalizeSettings(settings);
  try {
    const res = await cloud.database
      .from('game_rooms')
      .update({ settings: clean, updated_at: nowIso() })
      .eq('id', id)
      .eq('host_id', uid)
      .select();
    if (res && res.error) return { ok: false, error: friendly(res.error, '同步牌局设置失败') };
    if (!rowsOf(res)[0]) return { ok: false, error: '只有房主可以修改牌局设置' };
    return { ok: true, settings: clean, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '同步牌局设置失败') };
  }
}

/** 房主开始牌局：写入最终设置并把牌桌状态置为 playing */
async function startRoom(roomId, settings) {
  const uid = currentUid();
  const id = Number(roomId);
  if (!uid || !id) return { ok: false, error: '牌桌信息无效' };
  const clean = normalizeSettings(settings);
  try {
    // 不依赖 update().select() 的返回行数：只要无报错，再回读确认状态已置为 playing
    const res = await cloud.database
      .from('game_rooms')
      .update({ status: 'playing', settings: clean, updated_at: nowIso() })
      .eq('id', id)
      .eq('host_id', uid);
    if (res && res.error) return { ok: false, error: friendly(res.error, '开始牌局失败，请重试') };
    const check = await fetchRoomById(id);
    if (check.ok && check.room && check.room.status === 'playing') {
      return { ok: true, room: check.room, error: '' };
    }
    if (check.ok && check.room && check.room.hostId && check.room.hostId !== uid) {
      return { ok: false, error: '只有房主可以开始牌局，请刷新大厅后重试' };
    }
    return { ok: false, error: '开始牌局未生效，请检查网络后重试' };
  } catch (e) {
    return { ok: false, error: friendly(e, '开始牌局失败，请重试') };
  }
}

/** 房主清理等待大厅里长时间离线的好友座位 */
async function pruneStaleSeats(roomId, staleBeforeMs) {
  const id = Number(roomId);
  if (!id) return [];
  const seatsRes = await fetchSeats(id);
  if (!seatsRes.ok) return [];
  const uid = currentUid();
  const stale = seatsRes.seats.filter((s) => {
    if (s.ownerId === uid) return false;
    const ts = Date.parse(s.lastSeenAt);
    return Number.isFinite(ts) && Date.now() - ts > staleBeforeMs;
  });
  if (stale.length === 0) return [];
  try {
    const res = await cloud.database
      .from('game_room_seats')
      .delete()
      .eq('room_id', id)
      .in(
        'owner_id',
        stale.map((s) => s.ownerId)
      );
    if (res && res.error) return [];
    return stale;
  } catch (e) {
    return [];
  }
}

// ==================== 联机牌局同步（视图 / 动作） ====================

/** 房主写入/更新真人座位的脱敏视图 */
async function pushViews(roomId, views, seq) {
  const id = Number(roomId);
  if (!id || !Array.isArray(views) || views.length === 0) return { ok: true, error: '' };
  const stamp = nowIso();
  const rows = views.map((v) => ({
    room_id: id,
    seat_index: normalizeSeat(v.seatIndex),
    seq: Number(seq) || 0,
    state: v.state,
    updated_at: stamp,
  }));
  try {
    const res = await cloud.database
      .from('game_room_views')
      .upsert(rows, { onConflict: 'room_id,seat_index' });
    if (res && res.error) return { ok: false, error: friendly(res.error, '同步牌局状态失败') };
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '同步牌局状态失败') };
  }
}

/** 房主心跳：刷新视图的 updated_at（seq 不变；不传 seatIndex 时刷新本桌所有真人座位视图，防止好友端误判房主掉线） */
async function heartbeatView(roomId, seatIndex) {
  const id = Number(roomId);
  if (!id) return false;
  try {
    let query = cloud.database
      .from('game_room_views')
      .update({ updated_at: nowIso() })
      .eq('room_id', id);
    if (seatIndex !== undefined && seatIndex !== null) {
      query = query.eq('seat_index', normalizeSeat(seatIndex));
    }
    await query;
    return true;
  } catch (e) {
    return false;
  }
}

/** 好友读取自己座位的状态视图（RLS 保证只能读到自己的座位） */
async function fetchView(roomId, seatIndex) {
  const id = Number(roomId);
  if (!id) return { ok: false, view: null, error: '牌桌信息无效' };
  try {
    const res = await cloud.database
      .from('game_room_views')
      .select('seq, state, updated_at')
      .eq('room_id', id)
      .eq('seat_index', normalizeSeat(seatIndex))
      .maybeSingle();
    if (res && res.error) return { ok: false, view: null, error: friendly(res.error, '同步牌局失败') };
    const row = res && res.data;
    if (!row || !row.state) return { ok: true, view: null, error: '' };
    return {
      ok: true,
      view: {
        seq: Number(row.seq) || 0,
        state: row.state,
        updatedAt: String(row.updated_at || ''),
      },
      error: '',
    };
  } catch (e) {
    return { ok: false, view: null, error: friendly(e, '同步牌局失败') };
  }
}

/** 好友提交一条动作，等待房主轮询处理 */
async function sendAction(roomId, seatIndex, kind, payload) {
  const id = Number(roomId);
  if (!id) return { ok: false, error: '牌桌信息无效' };
  try {
    const res = await cloud.database
      .from('game_room_actions')
      .insert({
        room_id: id,
        seat_index: normalizeSeat(seatIndex),
        kind: String(kind || ''),
        payload: payload && typeof payload === 'object' ? payload : {},
      })
      .select('id, created_at');
    if (res && res.error) return { ok: false, error: friendly(res.error, '操作提交失败，请重试') };
    const row = rowsOf(res)[0];
    return { ok: true, id: row ? Number(row.id) || 0 : 0, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '操作提交失败，请重试') };
  }
}

/** 房主轮询未处理的成员动作 */
async function pollActions(roomId, afterId) {
  const id = Number(roomId);
  if (!id) return { ok: false, actions: [], error: '' };
  try {
    const res = await cloud.database
      .from('game_room_actions')
      .select('id, owner_id, seat_index, kind, payload, created_at')
      .eq('room_id', id)
      .gt('id', Number(afterId) || 0)
      .is('processed_at', null)
      .order('id', { ascending: true })
      .limit(20);
    if (res && res.error) return { ok: false, actions: [], error: friendly(res.error, '读取好友操作失败') };
    const actions = rowsOf(res).map((r) => ({
      id: Number(r.id) || 0,
      ownerId: String(r.owner_id || ''),
      seatIndex: Number(r.seat_index) || 0,
      kind: String(r.kind || ''),
      payload: r.payload && typeof r.payload === 'object' ? r.payload : {},
      createdAt: String(r.created_at || ''),
    }));
    return { ok: true, actions, error: '' };
  } catch (e) {
    return { ok: false, actions: [], error: friendly(e, '读取好友操作失败') };
  }
}

/** 房主标记动作已处理（仅房主有 UPDATE 权限） */
async function ackActions(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return { ok: true, error: '' };
  try {
    const res = await cloud.database
      .from('game_room_actions')
      .update({ processed_at: nowIso() })
      .in('id', ids);
    if (res && res.error) return { ok: false, error: friendly(res.error, '确认好友操作失败') };
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: friendly(e, '确认好友操作失败') };
  }
}

module.exports = {
  ROOM_POLL_MS,
  VIEW_POLL_MS,
  ACTION_POLL_MS,
  PRESENCE_POLL_MS,
  HEARTBEAT_MS,
  OFFLINE_MS,
  WIN_RULES,
  DOUBLE_DOWN_OPTIONS,
  TURN_SECONDS_OPTIONS,
  SPECTATE_MODES,
  DEAL_MODES,
  DOUBLE_MODES,
  winLevelOf,
  normalizeSeat,
  normalizeSettings,
  normalizeRoom,
  normalizeSeatRow,
  friendly,
  isLoggedIn,
  currentUid,
  saveActiveRoom,
  readActiveRoom,
  clearActiveRoom,
  saveRecentRoom,
  readRecentRoom,
  clearRecentRoom,
  createRoom,
  fetchRoomById,
  fetchRoomByCode,
  fetchSeats,
  joinRoomByCode,
  updateMyAvatar,
  updateMyName,
  moveSeat,
  touchSeat,
  setSeatReady,
  leaveRoom,
  closeRoom,
  updateSettings,
  startRoom,
  pruneStaleSeats,
  pushViews,
  heartbeatView,
  fetchView,
  sendAction,
  pollActions,
  ackActions,
};
