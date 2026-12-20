/**
 * 牌友身份与微信登录（云端版）：
 * - 登录：wx.login 获取 code，再通过 WorkBuddy 云服务 cloud.auth.signInWithWechat 换取真实会话；
 * - 档案：昵称、专属邀请码、战绩、分享次数持久化在云数据库 player_profiles，按用户隔离；
 * - 本机仅保留一份缓存（游客也能离线玩），登录后以云端档案为准并与本机战绩合并；
 * - 昵称通过 <input type="nickname">、头像通过 <button open-type="chooseAvatar"> 由用户授权填写。
 * 头像文件仅保存在本机，不上传云端。
 */
const { cloud } = require('./cloud.js');

const STORAGE_KEY = 'guandan_user';
const LEGACY_NAME_KEY = 'guandan_player_name';
const STATS_KEY = 'guandan_stats';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_AVATAR_TEXT = '牌';

function readRaw(key) {
  try {
    return wx.getStorageSync(key);
  } catch (e) {
    return '';
  }
}

function saveRaw(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {}
}

function hashString(str) {
  let h = 2166136261;
  const text = String(str || '');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function randomUid() {
  return 'gd' + Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36);
}

/** 由 uid 稳定派生 6 位专属邀请码（去掉易混淆字符） */
function codeFromUid(uid) {
  let seed = hashString('guandan-invite:' + uid) || 1;
  let out = '';
  for (let i = 0; i < 6; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    out += CODE_CHARS[seed % CODE_CHARS.length];
  }
  return out;
}

function inviteCodeFor(uid, attempt) {
  const seed = attempt ? `${uid}:${attempt}` : String(uid || '');
  return codeFromUid(seed || randomUid());
}

function randomSuffix() {
  return String(Math.floor(100 + Math.random() * 900));
}

function normalize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const uid = String(raw.uid || '').trim() || randomUid();
  const nickName = String(raw.nickName || '').trim().slice(0, 12) || `牌友${randomSuffix()}`;
  const loginType = raw.loginType === 'wechat' || raw.loginType === 'local' ? raw.loginType : 'guest';
  return {
    uid,
    inviteCode: String(raw.inviteCode || '').trim() || codeFromUid(uid),
    nickName,
    avatarUrl: String(raw.avatarUrl || ''),
    avatarData: sanitizeAvatarData(raw.avatarData),
    loginType,
    loggedIn: Boolean(raw.loggedIn),
    cloudUid: String(raw.cloudUid || ''),
    cloudRowId: Number(raw.cloudRowId) || 0,
    cloudSynced: Boolean(raw.cloudSynced),
    cloudSyncedAt: Number(raw.cloudSyncedAt) || 0,
    createdAt: Number(raw.createdAt) || Date.now(),
    lastLoginAt: Number(raw.lastLoginAt) || Date.now(),
    loginCount: Number(raw.loginCount) || 0,
    wxCodeAt: Number(raw.wxCodeAt) || 0,
  };
}

/** 头像 data URI 校验（兼容旧缓存中的异常数据） */
function sanitizeAvatarData(value) {
  const s = typeof value === 'string' ? value : '';
  return s.indexOf('data:image/') === 0 && s.length <= 90000 ? s : '';
}

function readUser() {
  const raw = readRaw(STORAGE_KEY);
  return normalize(raw);
}

function saveUser(user) {
  const normalized = normalize(user);
  saveRaw(STORAGE_KEY, normalized);
  // 兼容旧版本：同步昵称到牌桌引擎读取的 key
  saveRaw(LEGACY_NAME_KEY, normalized.nickName);
  return normalized;
}

/** 读取或初始化本机牌友档案（不会标记为已登录） */
function ensureUser() {
  const existing = readUser();
  if (existing) return existing;
  let nickName = '';
  const legacyName = readRaw(LEGACY_NAME_KEY);
  if (legacyName && String(legacyName).trim()) nickName = String(legacyName).trim().slice(0, 12);
  return saveUser({
    uid: randomUid(),
    nickName: nickName || `牌友${randomSuffix()}`,
    avatarUrl: '',
    loginType: 'guest',
    loggedIn: false,
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
    loginCount: 0,
  });
}

function isCloudLoggedIn() {
  const profile = readUser();
  return !!(profile && profile.loggedIn && profile.cloudUid);
}

// ==================== 战绩（本机缓存 + 云端同步） ====================

function readStats() {
  const raw = readRaw(STATS_KEY);
  if (raw && typeof raw === 'object') {
    return {
      rounds: Math.max(0, Number(raw.rounds) || 0),
      wins: Math.max(0, Number(raw.wins) || 0),
      matches: Math.max(0, Number(raw.matches) || 0),
      matchWins: Math.max(0, Number(raw.matchWins) || 0),
    };
  }
  return { rounds: 0, wins: 0, matches: 0, matchWins: 0 };
}

function writeStatsLocal(stats) {
  const clean = {
    rounds: Math.max(0, Number(stats && stats.rounds) || 0),
    wins: Math.max(0, Number(stats && stats.wins) || 0),
    matches: Math.max(0, Number(stats && stats.matches) || 0),
    matchWins: Math.max(0, Number(stats && stats.matchWins) || 0),
  };
  saveRaw(STATS_KEY, clean);
  return clean;
}

// ==================== 错误文案 ====================

function friendlyError(err, fallback) {
  if (!err) return fallback || '操作失败，请稍后重试';
  const kind = err.kind || '';
  const msg = typeof err === 'string' ? err : String(err.message || err.msg || '').trim();
  if (kind === 'network' || kind === 'backend-unavailable' || kind === 'timeout') {
    return '网络异常，请检查网络后重试';
  }
  if (kind === 'unauthenticated' || kind === 'invalid_grant' || err.status === 401) {
    return '登录状态已失效，请重新登录';
  }
  if (kind === 'forbidden' || err.status === 403) {
    return msg ? msg.slice(0, 80) : '没有权限执行该操作';
  }
  return msg ? msg.slice(0, 80) : fallback || '操作失败，请稍后重试';
}

function getRuntimeAppId() {
  try {
    const info = wx.getAccountInfoSync();
    return (info && info.miniProgram && info.miniProgram.appId) || '';
  } catch (e) {
    return '';
  }
}

function attachSessionLocal(session, base) {
  const now = Date.now();
  const sessionUid = session && session.user && session.user.id ? String(session.user.id) : '';
  return saveUser(
    Object.assign({}, base || ensureUser(), {
      cloudUid: sessionUid,
      loggedIn: Boolean(sessionUid),
      loginType: 'wechat',
      lastLoginAt: now,
      loginCount: base && base.loggedIn && base.loginType === 'wechat' ? base.loginCount : (base ? base.loginCount : 0) + 1,
      cloudSynced: false,
      wxCodeAt: now,
    })
  );
}

// ==================== 云数据库：牌友档案 ====================

/** 查询当前登录用户自己的档案（RLS 只返回本人行） */
async function selectOwnProfile() {
  const res = await cloud.database.from('player_profiles').select('*').maybeSingle();
  if (res.error) throw new Error(friendlyError(res.error, '读取云端档案失败'));
  return res.data || null;
}

/** 新建本人档案；邀请码唯一冲突时换一个邀请码重试 */
async function insertCloudProfile(profile, stats) {
  let inviteCode = profile.inviteCode || inviteCodeFor(profile.cloudUid || profile.uid, 0);
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = attempt === 0 ? inviteCode : inviteCodeFor(profile.cloudUid || profile.uid, attempt + 1);
    const res = await cloud.database
      .from('player_profiles')
      .insert({
        nick_name: profile.nickName,
        avatar_data: sanitizeAvatarData(profile.avatarData),
        invite_code: code,
        rounds: stats.rounds,
        wins: stats.wins,
        matches: stats.matches,
        match_wins: stats.matchWins,
      })
      .select();
    if (!res.error) {
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      if (row && row.id) return row;
      throw new Error('云端档案创建失败，请稍后重试');
    }
    if (res.error.code === '23505') {
      // 并发下可能已生成本人档案；否则是邀请码碰撞，换码重试
      const existing = await selectOwnProfile();
      if (existing) return existing;
      inviteCode = code;
      continue;
    }
    throw new Error(friendlyError(res.error, '云端档案创建失败'));
  }
  throw new Error('云端档案创建失败：邀请码生成冲突，请重试');
}

/** 登录成功后：读取/创建云端档案，合并本机战绩，并写回本机缓存 */
async function ensureCloudProfile(session) {
  if (!session || !session.user || !session.user.id) throw new Error('登录状态无效，请重新登录');
  const uid = String(session.user.id);
  const base = attachSessionLocal(session, ensureUser());
  let row = null;
  try {
    row = await selectOwnProfile();
    const localStats = readStats();
    if (!row) {
      row = await insertCloudProfile(base, localStats);
    }
    const cloudStats = {
      rounds: Math.max(0, Number(row.rounds) || 0),
      wins: Math.max(0, Number(row.wins) || 0),
      matches: Math.max(0, Number(row.matches) || 0),
      matchWins: Math.max(0, Number(row.match_wins) || 0),
    };
    const mergedStats = {
      rounds: Math.max(localStats.rounds, cloudStats.rounds),
      wins: Math.max(localStats.wins, cloudStats.wins),
      matches: Math.max(localStats.matches, cloudStats.matches),
      matchWins: Math.max(localStats.matchWins, cloudStats.matchWins),
    };
    const nickName = String(row.nick_name || '').trim().slice(0, 12) || base.nickName;
    const inviteCode = String(row.invite_code || '').trim() || base.inviteCode;
    // 头像：本机刚换的头像优先；本机没有时沿用云端头像（换设备也能显示）
    const cloudAvatar = sanitizeAvatarData(row.avatar_data);
    const localAvatar = sanitizeAvatarData(base.avatarData);
    const avatarData = localAvatar || cloudAvatar;
    const statsNeedPush =
      mergedStats.rounds !== cloudStats.rounds ||
      mergedStats.wins !== cloudStats.wins ||
      mergedStats.matches !== cloudStats.matches ||
      mergedStats.matchWins !== cloudStats.matchWins;
    const nickNeedPush = nickName !== row.nick_name;
    const avatarNeedPush = Boolean(localAvatar) && localAvatar !== cloudAvatar;
    let synced = true;
    let rowId = row.id;
    if (statsNeedPush || nickNeedPush || avatarNeedPush) {
      const upd = await cloud.database
        .from('player_profiles')
        .update({
          nick_name: nickName,
          avatar_data: avatarData,
          rounds: mergedStats.rounds,
          wins: mergedStats.wins,
          matches: mergedStats.matches,
          match_wins: mergedStats.matchWins,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id)
        .select();
      if (upd.error || !Array.isArray(upd.data) || upd.data.length === 0) {
        synced = false;
      }
    }
    const saved = saveUser(
      Object.assign({}, base, {
        cloudUid: uid,
        cloudRowId: rowId,
        nickName,
        avatarData,
        inviteCode,
        cloudSynced: synced,
        cloudSyncedAt: synced ? Date.now() : 0,
      })
    );
    if (synced) {
      writeStatsLocal(mergedStats);
      return saved;
    }
    const err = new Error(friendlyError(null, '云端档案同步失败，请稍后重试'));
    err.profile = saved;
    throw err;
  } catch (e) {
    const attached =
      e && e.profile
        ? e.profile
        : saveUser(
            Object.assign({}, base, {
              cloudRowId: row ? row.id : 0,
              inviteCode: row && row.invite_code ? row.invite_code : base.inviteCode,
              cloudSynced: false,
            })
          );
    const err = e instanceof Error ? e : new Error(friendlyError(e, '云端档案同步失败'));
    if (!err.profile) err.profile = attached;
    throw err;
  }
}

/** 把本机档案与战绩写入云端（需已登录） */
async function pushLocalProfileToCloud(profile, stats) {
  const sess = await cloud.auth.getSession();
  if (sess.error) throw new Error(friendlyError(sess.error, '登录状态已失效，请重新登录'));
  const session = sess.data;
  if (!session || !session.user || !session.user.id) throw new Error('登录状态已失效，请重新登录');
  const uid = String(session.user.id);
  let row = await selectOwnProfile();
  if (!row) {
    row = await insertCloudProfile(Object.assign({}, profile, { cloudUid: uid }), stats);
    return saveUser(
      Object.assign({}, profile, {
        cloudUid: uid,
        cloudRowId: row.id,
        inviteCode: row.invite_code || profile.inviteCode,
        cloudSynced: true,
        cloudSyncedAt: Date.now(),
      })
    );
  }
  const updatePayload = {
    nick_name: profile.nickName,
    rounds: stats.rounds,
    wins: stats.wins,
    matches: stats.matches,
    match_wins: stats.matchWins,
    updated_at: new Date().toISOString(),
  };
  const avatarData = sanitizeAvatarData(profile.avatarData);
  if (avatarData) updatePayload.avatar_data = avatarData;
  const upd = await cloud.database
    .from('player_profiles')
    .update(updatePayload)
    .eq('id', row.id)
    .select();
  if (upd.error) throw new Error(friendlyError(upd.error, '云端同步失败'));
  if (!Array.isArray(upd.data) || upd.data.length === 0) {
    throw new Error('云端同步失败：云端档案不存在或无权修改');
  }
  return saveUser(
    Object.assign({}, profile, {
      cloudUid: uid,
      cloudRowId: row.id,
      inviteCode: row.invite_code || profile.inviteCode,
      cloudSynced: true,
      cloudSyncedAt: Date.now(),
    })
  );
}

// ==================== 登录 / 恢复会话 / 退出 ====================

/**
 * 微信登录：
 * 1) wx.login 取 code；2) cloud.auth.signInWithWechat 换取云服务会话；
 * 3) 读取或创建云端档案并同步本机战绩。
 * 返回 Promise<{ profile, error, warning? }>；失败时不伪造登录态。
 */
function wechatLogin() {
  return new Promise((resolve) => {
    const fail = (message) => resolve({ profile: ensureUser(), error: new Error(message) });
    if (typeof wx === 'undefined' || typeof wx.login !== 'function') {
      fail('当前环境不支持微信登录');
      return;
    }
    try {
      wx.login({
        success(res) {
          const code = res && res.code ? String(res.code) : '';
          if (!code) {
            fail('微信登录失败：未获取到登录凭证，请重试');
            return;
          }
          const appid = getRuntimeAppId();
          cloud.auth
            .signInWithWechat(code, appid)
            .then(async (sign) => {
              if (sign.error || !sign.data) {
                fail(friendlyError(sign.error, '微信登录失败，请重试'));
                return;
              }
              const session = sign.data;
              try {
                const profile = await ensureCloudProfile(session);
                resolve({ profile, error: null });
              } catch (e) {
                const attached =
                  e && e.profile
                    ? e.profile
                    : saveUser(
                        Object.assign({}, ensureUser(), {
                          cloudUid: session.user && session.user.id ? String(session.user.id) : '',
                          loggedIn: true,
                          loginType: 'wechat',
                          cloudSynced: false,
                        })
                      );
                resolve({
                  profile: attached,
                  error: null,
                  warning: friendlyError(e, '登录成功，但云端档案同步失败，请稍后重试'),
                });
              }
            })
            .catch((err) => {
              console.error(
                '[WorkBuddy Cloud] login failed',
                JSON.stringify({ stage: 'signInWithWechat', message: friendlyError(err, '微信登录失败') })
              );
              fail(friendlyError(err, '微信登录失败，请重试'));
            });
        },
        fail(err) {
          console.error(
            '[WorkBuddy Cloud] login failed',
            JSON.stringify({ stage: 'wx.login', message: err && err.errMsg ? err.errMsg : 'wx.login failed' })
          );
          fail('微信登录失败，请重试');
        },
      });
    } catch (e) {
      console.error(
        '[WorkBuddy Cloud] login failed',
        JSON.stringify({ stage: 'wx.login', message: friendlyError(e, '微信登录失败') })
      );
      fail('微信登录失败，请重试');
    }
  });
}

/** 启动/回到大厅时恢复云端会话并拉取档案 */
async function restoreSession() {
  try {
    const sess = await cloud.auth.getSession();
    if (sess.error) {
      return { profile: ensureUser(), error: null, warning: friendlyError(sess.error, '恢复登录状态失败') };
    }
    const session = sess.data;
    if (!session || !session.user || !session.user.id) {
      const current = readUser();
      if (current && current.loggedIn) {
        const profile = saveUser(
          Object.assign({}, current, {
            loggedIn: false,
            loginType: 'guest',
            cloudUid: '',
            cloudRowId: 0,
            cloudSynced: false,
          })
        );
        return { profile, error: null, loggedOut: true };
      }
      return { profile: ensureUser(), error: null };
    }
    try {
      const profile = await ensureCloudProfile(session);
      return { profile, error: null };
    } catch (e) {
      const attached =
        e && e.profile
          ? e.profile
          : saveUser(
              Object.assign({}, ensureUser(), {
                cloudUid: String(session.user.id),
                loggedIn: true,
                loginType: 'wechat',
                cloudSynced: false,
              })
            );
      return { profile: attached, error: null, warning: friendlyError(e, '云端档案同步失败，请稍后重试') };
    }
  } catch (e) {
    return { profile: ensureUser(), error: null, warning: friendlyError(e, '恢复登录状态失败，请稍后重试') };
  }
}

/** 退出登录：同时清理云服务会话；失败时保留当前状态并提示 */
async function logout() {
  const current = ensureUser();
  try {
    const res = await cloud.auth.signOut();
    if (res && res.error) {
      return { profile: current, error: new Error(friendlyError(res.error, '退出登录失败，请稍后重试')) };
    }
    const profile = saveUser(
      Object.assign({}, current, {
        loggedIn: false,
        loginType: 'guest',
        cloudUid: '',
        cloudRowId: 0,
        cloudSynced: false,
      })
    );
    return { profile, error: null };
  } catch (e) {
    return { profile: current, error: new Error(friendlyError(e, '退出登录失败，请稍后重试')) };
  }
}

/** 更新昵称/头像：先写本机缓存，已登录时异步同步云端 */
function updateProfile(patch) {
  const base = ensureUser();
  const next = Object.assign({}, base);
  if (patch && typeof patch.nickName === 'string') {
    const name = patch.nickName.trim().slice(0, 12);
    if (name) next.nickName = name;
  }
  if (patch && typeof patch.avatarUrl === 'string') {
    next.avatarUrl = patch.avatarUrl;
  }
  if (patch && typeof patch.avatarData === 'string') {
    next.avatarData = sanitizeAvatarData(patch.avatarData);
  }
  const saved = saveUser(next);
  if (!saved.loggedIn || !saved.cloudUid) {
    return Promise.resolve({ profile: saved, error: null, localOnly: true });
  }
  return pushLocalProfileToCloud(saved, readStats())
    .then((profile) => ({ profile, error: null }))
    .catch((e) => {
      const failed = saveUser(Object.assign({}, saved, { cloudSynced: false }));
      return { profile: failed, error: new Error(friendlyError(e, '云端同步失败，已先保存在本机')) };
    });
}

/** 保存一局战绩：先写本机，已登录时同步到云端档案 */
function saveStats(stats) {
  writeStatsLocal(stats);
  const profile = ensureUser();
  if (!profile.loggedIn || !profile.cloudUid) {
    return Promise.resolve({ profile, error: null, localOnly: true });
  }
  return pushLocalProfileToCloud(profile, readStats())
    .then((updated) => ({ profile: updated, error: null }))
    .catch((e) => {
      const failed = saveUser(Object.assign({}, profile, { cloudSynced: false }));
      return { profile: failed, error: new Error(friendlyError(e, '战绩云端同步失败，已保存在本机')) };
    });
}

/** 生成页面展示用的纯数据视图模型 */
function buildUserVM(user) {
  const u = user || null;
  if (!u) {
    return {
      loggedIn: false,
      nickName: '',
      avatarUrl: '',
      avatarText: DEFAULT_AVATAR_TEXT,
      inviteCode: '',
      uid: '',
      isWechat: false,
      typeLabel: '未登录',
      typeClass: 'type-guest',
      loginCount: 0,
      cloudSynced: false,
      cloudText: '',
    };
  }
  const name = u.nickName || '牌友';
  let typeLabel = '游客';
  let typeClass = 'type-guest';
  if (u.loggedIn && u.loginType === 'wechat') {
    typeLabel = '微信已登录';
    typeClass = 'type-wechat';
  } else if (u.loggedIn) {
    typeLabel = '本机牌友';
    typeClass = 'type-local';
  }
  return {
    loggedIn: Boolean(u.loggedIn),
    nickName: name,
    avatarUrl: u.avatarData || u.avatarUrl || '',
    avatarText: name.slice(0, 1),
    inviteCode: u.inviteCode || '',
    uid: u.cloudUid || u.uid || '',
    isWechat: u.loginType === 'wechat',
    typeLabel,
    typeClass,
    loginCount: u.loginCount || 0,
    cloudSynced: Boolean(u.loggedIn && u.cloudSynced),
    cloudText: u.loggedIn ? (u.cloudSynced ? '云端档案已同步' : '云端待同步') : '',
  };
}

module.exports = {
  readUser,
  saveUser,
  ensureUser,
  isCloudLoggedIn,
  wechatLogin,
  restoreSession,
  logout,
  updateProfile,
  saveStats,
  readStats,
  writeStatsLocal,
  buildUserVM,
  codeFromUid,
  friendlyError,
};
