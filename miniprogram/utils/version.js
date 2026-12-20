/**
 * 应用版本号（与 miniprogram/package.json 的 version 保持一致）。
 * 线上版本优先读取微信返回的线上版本号，开发/预览环境回退到这里的常量。
 */
const APP_VERSION = '1.0.0';

function getVersionText() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getAccountInfoSync === 'function') {
      const info = wx.getAccountInfoSync();
      const online = info && info.miniProgram && info.miniProgram.version;
      if (online) return 'v' + String(online).replace(/^v/i, '');
    }
  } catch (e) {}
  return 'v' + APP_VERSION;
}

module.exports = {
  APP_VERSION,
  getVersionText,
};
