/**
 * 微信邀请（云端版）：
 * - 分享卡片 / 朋友圈带上邀请人参数，好友点开即可"应邀开局"；
 * - 应邀记录写入云数据库 invite_accepts，邀请人通过云端函数 get_my_invite_accepts 查看；
 * - 分享次数在登录后通过云端函数 bump_my_share_count 累计；
 * - 本机缓存继续作为游客/离线时的兜底，并在云端失败时给出明确提示。
 */
const { cloud } = require('./cloud.js');
const user = require('./user.js');

const PENDING_KEY = 'guandan_pending_invite';
const CONSUMED_KEY = 'guandan_consumed_invites';
const LOG_KEY = 'guandan_invite_log';
const SHARE_COUNT_KEY = 'guandan_share_count';
const INVITED_BY_KEY = 'guandan_invited_by';

const PENDING_TTL = 7 * 24 * 3600 * 1000;
const LOG_MAX = 12;

function readRaw(key, fallback) {
  try {
    const v = wx.getStorageSync(key);
    if (v === '' || v === undefined || v === null) return fallback;
    return v;
  } catch (e) {
    return fallback;
  }
}

function saveRaw(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {}
}

function safeDecode(text) {
  const raw = String(text || '');
  try {
    return decodeURIComponent(raw);
  } catch (e) {
    return raw;
  }
}

function cleanName(text) {
  const name = safeDecode(text).replace(/\s+/g, ' ').trim().slice(0, 12);
  return name || '一位牌友';
}

function cleanCode(text) {
  return String(text || '').trim().toUpperCase().slice(0, 12);
}

function inviteKey(inv) {
  if (!inv) return '';
  const base = `${cleanCode(inv.invite)}|${cleanName(inv.from)}`;
  // 带牌桌号的分享视为一次新的联机邀请（同一邀请人新开牌桌也能再次弹出横幅）
  const room = cleanCode(inv.room);
  return room ? `${base}|${room}` : base;
}

/** 解析页面 onLoad / App onShow 的 query，识别邀请参数（含联机牌桌号 room） */
function parseInviteOptions(options) {
  if (!options || typeof options !== 'object') return null;
  const rawInvite = options.invite || options.inviterCode || '';
  const rawFrom = options.from || options.inviter || '';
  const rawRoom = options.room || options.roomCode || '';
  const invite = cleanCode(rawInvite);
  const room = cleanCode(rawRoom).slice(0, 12);
  if (!invite && !rawFrom && !room) return null;
  return {
    invite: invite || 'GUANDAN',
    from: rawFrom ? cleanName(rawFrom) : '牌友',
    room,
    scene: String(options.scene || 'lobby'),
    ts: Date.now(),
  };
}

function readConsumed() {
  const raw = readRaw(CONSUMED_KEY, null);
  return Array.isArray(raw) ? raw : [];
}

function isConsumed(inv) {
  const key = inviteKey(inv);
  if (!key) return false;
  // 带牌桌号的联机邀请不做一次性消费：好友退出后再次点开同一张卡片仍可重新入座
  if (inv && cleanCode(inv.room)) return false;
  return readConsumed().indexOf(key) !== -1;
}

function markConsumed(inv) {
  if (!inv || cleanCode(inv.room)) return;
  const key = inviteKey(inv);
  if (!key) return;
  const list = readConsumed().filter((k) => k !== key);
  list.push(key);
  saveRaw(CONSUMED_KEY, list.slice(-30));
}

/** 暂存待处理邀请；已被接受过的同一邀请不再弹出 */
function storePendingInvite(inv) {
  if (!inv || isConsumed(inv)) return false;
  const gift = {
    invite: cleanCode(inv.invite) || 'GUANDAN',
    from: cleanName(inv.from),
    room: cleanCode(inv.room).slice(0, 12),
    scene: String(inv.scene || 'lobby'),
    ts: Date.now(),
  };
  saveRaw(PENDING_KEY, gift);
  return true;
}

function readPendingInvite() {
  const raw = readRaw(PENDING_KEY, null);
  if (!raw || typeof raw !== 'object') return null;
  const ts = Number(raw.ts) || 0;
  if (!raw.from || Date.now() - ts > PENDING_TTL) {
    clearPendingInvite();
    return null;
  }
  const inv = {
    invite: cleanCode(raw.invite) || 'GUANDAN',
    from: cleanName(raw.from),
    room: cleanCode(raw.room).slice(0, 12),
    scene: String(raw.scene || 'lobby'),
    ts,
  };
  if (isConsumed(inv)) {
    clearPendingInvite();
    return null;
  }
  return inv;
}

function clearPendingInvite() {
  try {
    wx.removeStorageSync(PENDING_KEY);
  } catch (e) {}
}

function readInviteLog() {
  const raw = readRaw(LOG_KEY, null);
  return Array.isArray(raw) ? raw : [];
}

/** 把本机应邀记录写入云端（需已登录） */
async function pushCloudAccept(inv) {
  try {
    const sess = await cloud.auth.getSession();
    if (sess.error) {
      return { synced: false, warning: '读取登录状态失败，好友邀请记录暂未同步到云端' };
    }
    if (!sess.data || !sess.data.user) {
      return { synced: false, skipped: true, warning: '当前未登录微信，本次应邀不会同步到好友的云端记录' };
    }
    const profile = user.ensureUser();
    const res = await cloud.database.from('invite_accepts').insert({
      invite_code: cleanCode(inv.invite) || 'GUANDAN',
      inviter_name: cleanName(inv.from),
      accepter_name: profile.nickName || '牌友',
    });
    if (res.error) {
      return {
        synced: false,
        warning: '好友应邀记录云端同步失败：' + user.friendlyError(res.error, '请检查网络后重试'),
      };
    }
    return { synced: true };
  } catch (e) {
    return {
      synced: false,
      warning: '好友应邀记录云端同步失败：' + user.friendlyError(e, '请检查网络后重试'),
    };
  }
}

/** 接受好友邀请：记入本机应战记录并同步云端，返回 Promise<{accepted, vmLog, synced, warning}> */
async function acceptInvite(inv) {
  if (!inv || !inv.from) return { accepted: false, vmLog: [], synced: false, warning: '' };
  const now = Date.now();
  markConsumed(inv);
  clearPendingInvite();
  const log = readInviteLog().filter(
    (item) =>
      !(
        item &&
        item.from === inv.from &&
        (item.room || '') === (cleanCode(inv.room) || '') &&
        now - (Number(item.ts) || 0) < 6 * 3600 * 1000
      )
  );
  log.unshift({
    from: cleanName(inv.from),
    invite: cleanCode(inv.invite) || 'GUANDAN',
    room: cleanCode(inv.room) || '',
    ts: now,
  });
  const trimmed = log.slice(0, LOG_MAX);
  saveRaw(LOG_KEY, trimmed);
  saveRaw(INVITED_BY_KEY, { from: cleanName(inv.from), room: cleanCode(inv.room) || '', ts: now });
  const cloudRes = await pushCloudAccept(inv);
  return {
    accepted: true,
    vmLog: buildInviteLogVM(trimmed),
    synced: Boolean(cloudRes.synced),
    warning: cloudRes.warning || '',
  };
}

/** 放弃本次邀请：仅清理待处理，不消费邀请码 */
function dismissInvite() {
  clearPendingInvite();
}

function readInvitedBy() {
  const raw = readRaw(INVITED_BY_KEY, null);
  if (!raw || typeof raw !== 'object' || !raw.from) return null;
  return {
    from: cleanName(raw.from),
    room: cleanCode(raw.room).slice(0, 12),
    ts: Number(raw.ts) || 0,
  };
}

function clearInvitedBy() {
  try {
    wx.removeStorageSync(INVITED_BY_KEY);
  } catch (e) {}
}

function bumpShareCount() {
  const next = (Number(readRaw(SHARE_COUNT_KEY, 0)) || 0) + 1;
  saveRaw(SHARE_COUNT_KEY, next);
  return next;
}

function readShareCount() {
  return Number(readRaw(SHARE_COUNT_KEY, 0)) || 0;
}

/**
 * 记录一次分享：先累加本机，登录后用云端函数累计到档案；
 * 返回 Promise<{ count, synced, warning, skipped? }>
 */
async function recordShare() {
  const localCount = bumpShareCount();
  const profile = user.ensureUser();
  if (!profile.loggedIn || !profile.cloudUid) {
    return { count: localCount, synced: false, skipped: true, warning: '' };
  }
  try {
    const res = await cloud.database.rpc('bump_my_share_count');
    if (res.error) {
      return {
        count: localCount,
        synced: false,
        warning: '分享次数云端同步失败：' + user.friendlyError(res.error, '请检查网络后重试'),
      };
    }
    const raw = Array.isArray(res.data) ? res.data[0] : res.data;
    const serverCount = Number(raw);
    if (!Number.isFinite(serverCount) || serverCount <= 0) {
      return { count: localCount, synced: false, warning: '分享次数云端同步失败：云端档案尚未建立' };
    }
    saveRaw(SHARE_COUNT_KEY, serverCount);
    return { count: serverCount, synced: true, warning: '' };
  } catch (e) {
    return {
      count: localCount,
      synced: false,
      warning: '分享次数云端同步失败：' + user.friendlyError(e, '请检查网络后重试'),
    };
  }
}

/** 从云端拉取"谁应邀了我的邀请"；未登录时返回 items:null */
async function fetchCloudInviteLog() {
  try {
    const sess = await cloud.auth.getSession();
    if (sess.error) {
      return { items: null, warning: '读取云端应邀记录失败：' + user.friendlyError(sess.error, '请稍后重试') };
    }
    if (!sess.data || !sess.data.user) {
      return { items: null, skipped: true, warning: '' };
    }
    const res = await cloud.database.rpc('get_my_invite_accepts', { limit_count: LOG_MAX });
    if (res.error) {
      return {
        items: null,
        warning: '读取云端应邀记录失败：' + user.friendlyError(res.error, '请稍后重试'),
      };
    }
    const rows = Array.isArray(res.data) ? res.data : [];
    const list = rows.map((r) => ({
      from: cleanName(r.from_name || '牌友'),
      invite: cleanCode(r.from_code || ''),
      ts: r.accepted_at ? Date.parse(r.accepted_at) || Date.now() : Date.now(),
    }));
    return { items: buildInviteLogVM(list), warning: '' };
  } catch (e) {
    return {
      items: null,
      warning: '读取云端应邀记录失败：' + user.friendlyError(e, '请稍后重试'),
    };
  }
}

/** 把分享记录转成展示用列表（相对时间） */
function buildInviteLogVM(list) {
  const source = Array.isArray(list) ? list : readInviteLog();
  const now = Date.now();
  return source.map((item, idx) => {
    const diff = Math.max(0, now - (Number(item.ts) || now));
    const mins = Math.floor(diff / 60000);
    let timeText = '刚刚';
    if (mins >= 1440) timeText = `${Math.floor(mins / 1440)}天前`;
    else if (mins >= 60) timeText = `${Math.floor(mins / 60)}小时前`;
    else if (mins >= 1) timeText = `${mins}分钟前`;
    return {
      key: `${item.ts || idx}_${idx}`,
      from: item.from || '牌友',
      initial: String(item.from || '牌').slice(0, 1),
      invite: item.invite || '',
      timeText,
    };
  });
}

function buildShareQuery(userInfo, scene, roomCode) {
  const code = userInfo && userInfo.inviteCode ? userInfo.inviteCode : 'GUANDAN';
  const name = encodeURIComponent((userInfo && userInfo.nickName) || '牌友');
  const sc = scene === 'game' ? 'game' : 'lobby';
  const room = cleanCode(roomCode).slice(0, 12);
  return `invite=${code}&from=${name}&scene=${sc}${room ? `&room=${encodeURIComponent(room)}` : ''}`;
}

function buildSharePath(basePath, userInfo, scene, roomCode) {
  const path = basePath || '/pages/index/index';
  return `${path}?${buildShareQuery(userInfo, scene, roomCode)}`;
}

module.exports = {
  parseInviteOptions,
  storePendingInvite,
  readPendingInvite,
  clearPendingInvite,
  isConsumed,
  markConsumed,
  acceptInvite,
  dismissInvite,
  readInviteLog,
  buildInviteLogVM,
  readInvitedBy,
  clearInvitedBy,
  bumpShareCount,
  readShareCount,
  recordShare,
  fetchCloudInviteLog,
  buildShareQuery,
  buildSharePath,
};
