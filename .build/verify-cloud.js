/**
 * 云服务接入验证脚本（Node，加载 miniprogram_npm 中的最终 SDK 产物 + 真实云服务网关）。
 * 覆盖：
 * 1) SDK 最终产物可加载并初始化；
 * 2) 未登录时数据面请求被 RLS / 权限拒绝（不会泄露数据）；
 * 3) 微信登录走真实网关：无效 code 时返回明确错误且不伪造登录态；
 * 4) 游客状态下的邀请/分享本机兜底与提示。
 * 注意：真实微信登录与云端数据读写仍需在已绑定小程序与真机上验证（需要真实 wx.login code）。
 */
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const Module = require('module');

const root = path.resolve(__dirname, '..', 'miniprogram');
const builtSdk = path.join(root, 'miniprogram_npm', '@tencent-ai', 'workbuddy-cloud-sdk', 'miniprogram.js');

if (!fs.existsSync(builtSdk)) {
  console.error('missing built SDK:', builtSdk);
  process.exit(1);
}

// 让 require('@tencent-ai/workbuddy-cloud-sdk/miniprogram') 解析到小程序构建产物
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === '@tencent-ai/workbuddy-cloud-sdk/miniprogram') return builtSdk;
  return origResolve.call(this, request, parent, isMain, options);
};

// 内存 storage
const storage = new Map();
let requestCount = 0;

function nodeRequest(options) {
  requestCount += 1;
  const url = new URL(options.url);
  const body = options.data === undefined || options.data === null
    ? null
    : (typeof options.data === 'string' || Buffer.isBuffer(options.data) || options.data instanceof ArrayBuffer
        ? options.data
        : JSON.stringify(options.data));
  const headers = Object.assign({}, options.header || {});
  if (body !== null && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-length')) {
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  const lib = url.protocol === 'http:' ? http : https;
  let settled = false;
  let req = null;
  const task = {
    abort() {
      if (req) req.destroy();
    },
    onChunkReceived() {},
    offChunkReceived() {},
    onHeadersReceived() {},
  };
  try {
    req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'http:' ? 80 : 443),
        path: url.pathname + url.search,
        method: (options.method || 'GET').toUpperCase(),
        headers,
        timeout: 15000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (settled) return;
          settled = true;
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let data = text;
          if (options.responseType !== 'arraybuffer') {
            try {
              data = JSON.parse(text);
            } catch (e) {
              data = text;
            }
          } else {
            data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
          }
          const header = {};
          Object.keys(res.headers || {}).forEach((k) => {
            const v = res.headers[k];
            header[k] = Array.isArray(v) ? v.join(', ') : String(v);
          });
          if (options.success) options.success({ data, statusCode: res.statusCode, header });
          if (options.complete) options.complete();
        });
      }
    );
    req.on('timeout', () => {
      if (!settled) {
        settled = true;
        req.destroy(new Error('request timeout'));
        if (options.fail) options.fail({ errMsg: 'request:fail timeout' });
        if (options.complete) options.complete();
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      if (options.fail) options.fail({ errMsg: 'request:fail ' + (err && err.message ? err.message : 'error') });
      if (options.complete) options.complete();
    });
    if (body !== null) req.write(body);
    req.end();
  } catch (err) {
    if (options.fail) options.fail({ errMsg: 'request:fail ' + (err && err.message ? err.message : 'error') });
  }
  return task;
}

global.wx = {
  getAccountInfoSync() {
    return { miniProgram: { appId: 'touristappid', envVersion: 'develop' } };
  },
  getStorageSync(key) {
    return storage.has(key) ? storage.get(key) : '';
  },
  setStorageSync(key, value) {
    storage.set(key, value);
  },
  removeStorageSync(key) {
    storage.delete(key);
  },
  request(options) {
    return nodeRequest(options);
  },
  login(options) {
    if (options && options.success) options.success({ code: 'fake_code_for_offline_verification' });
  },
  getRandomValues(options) {
    const buf = Buffer.alloc(options.length || 16);
    for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
    if (options.success) options.success({ randomValues: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) });
  },
};

(async () => {
  const results = [];
  const push = (name, ok, detail) => {
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
  };

  // 1) 加载最终 SDK 产物并初始化
  let sdk;
  try {
    sdk = require(builtSdk);
  } catch (e) {
    push('load built SDK', false, e.message);
    process.exit(1);
  }
  const hasFactory = typeof sdk.createMiniProgramWorkBuddyCloud === 'function';
  push('load built SDK', hasFactory, `exports=${Object.keys(sdk).slice(0, 8).join(',')}`);
  if (!hasFactory) process.exit(1);

  // 2) 加载应用云客户端
  const { cloud, publicConfig } = require(path.join(root, 'utils', 'cloud.js'));
  const hasAuth = !!(cloud.auth && typeof cloud.auth.signInWithWechat === 'function' && typeof cloud.auth.getSession === 'function');
  const hasDb = !!(cloud.database && typeof cloud.database.from === 'function');
  const hasRpc = !!(cloud.database && typeof cloud.database.rpc === 'function');
  push('cloud client init', hasAuth && hasDb && hasRpc, `endpoint=${publicConfig.endpoint}`);
  if (!hasAuth || !hasDb) process.exit(1);

  // 3) 未登录恢复会话：应为空且不伪造登录
  const user = require(path.join(root, 'utils', 'user.js'));
  const invite = require(path.join(root, 'utils', 'invite.js'));
  const restore = await user.restoreSession();
  push('restore without session', !!restore && !restore.error && restore.profile && !restore.profile.loggedIn,
    `loggedIn=${restore && restore.profile ? restore.profile.loggedIn : 'n/a'} warning=${(restore && restore.warning) || 'none'}`);

  // 4) 未登录查询受保护表：必须被拒绝 / 无数据
  let dbReached = false;
  let denied = false;
  let dbDetail = '';
  try {
    const res = await cloud.database.from('player_profiles').select('*');
    dbReached = true;
    if (res.error) {
      denied = true;
      dbDetail = `error code=${res.error.code || res.error.kind || '?'} message=${String(res.error.message || '').slice(0, 80)}`;
    } else {
      const rows = Array.isArray(res.data) ? res.data : [];
      denied = rows.length === 0;
      dbDetail = `rows=${rows.length}`;
    }
  } catch (e) {
    dbReached = true;
    denied = true;
    dbDetail = `threw ${String(e.message || e).slice(0, 80)}`;
  }
  push('anon denied by RLS', dbReached && denied, dbDetail);

  // 5) 真实网关登录：假 code 必须失败，且不产生登录态
  const login = await user.wechatLogin();
  const afterLogin = user.ensureUser();
  push('wechat login rejects invalid code', !!login.error && !afterLogin.loggedIn,
    `error=${login.error ? String(login.error.message).slice(0, 80) : 'none'} loggedIn=${afterLogin.loggedIn} requests=${requestCount}`);

  // 6) 游客邀请：本机记录 + 明确提示未同步
  const acc = await invite.acceptInvite({ invite: 'ABC234', from: '测试牌友' });
  const acceptedLocal = !!acc.accepted && Array.isArray(acc.vmLog) && acc.vmLog.length > 0;
  push('guest accept local fallback', acceptedLocal && acc.synced === false && !!acc.warning,
    `accepted=${acc.accepted} synced=${acc.synced} warning=${acc.warning || 'none'}`);

  // 7) 游客分享：本机计数 + 跳过云端
  const share = await invite.recordShare();
  push('guest share local count', share.count === 1 && share.skipped === true, `count=${share.count} skipped=${share.skipped}`);

  // 8) 未登录不能拉云端应邀列表
  const cloudLog = await invite.fetchCloudInviteLog();
  push('guest no cloud invite log', cloudLog.items === null && cloudLog.skipped === true,
    `items=${cloudLog.items === null ? 'null' : 'array'} skipped=${cloudLog.skipped}`);

  console.log('\nSUMMARY', JSON.stringify({ passed: results.filter((r) => r.ok).length, total: results.length, requests: requestCount }));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch((e) => {
  console.error('VERIFY ERROR', e && e.stack ? e.stack : e);
  process.exit(1);
});
