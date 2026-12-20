/**
 * 玩家头像工具：
 * - 微信头像（chooseAvatar）拿到的是本机临时/本地路径，其他设备无法访问；
 * - 这里把它压缩成小尺寸 base64 data URI，随云端档案 / 牌桌座位保存，
 *   让联机时房主与好友都能在牌桌上看到彼此的微信头像；
 * - 压缩或读取失败时优雅返回空字符串，页面自动回退为昵称首字头像。
 */

// 压缩后 base64 上限（约 68KB 原图），在云端字段里保持足够轻量
const MAX_DATA_LENGTH = 90000;

function detectMime(base64) {
  const head = String(base64 || '').slice(0, 16);
  if (head.indexOf('/9j/') === 0) return 'image/jpeg';
  if (head.indexOf('iVBORw0KGgo') === 0) return 'image/png';
  if (head.indexOf('R0lGOD') === 0) return 'image/gif';
  if (head.indexOf('UklGR') === 0) return 'image/webp';
  return 'image/jpeg';
}

function readBase64(filePath) {
  return new Promise((resolve) => {
    try {
      wx.getFileSystemManager().readFile({
        filePath,
        encoding: 'base64',
        success: (res) => resolve(String((res && res.data) || '')),
        fail: () => resolve(''),
      });
    } catch (e) {
      resolve('');
    }
  });
}

function toDataUri(base64) {
  const b64 = String(base64 || '');
  if (!b64 || b64.length > MAX_DATA_LENGTH) return '';
  return 'data:' + detectMime(b64) + ';base64,' + b64;
}

function compressWithWx(src, size, quality) {
  return new Promise((resolve) => {
    if (typeof wx === 'undefined' || typeof wx.compressImage !== 'function') {
      resolve('');
      return;
    }
    try {
      wx.compressImage({
        src,
        quality,
        compressedWidth: size,
        compressedHeight: size,
        success: (res) => resolve(String((res && res.tempFilePath) || '')),
        fail: () => resolve(''),
      });
    } catch (e) {
      resolve('');
    }
  });
}

/** 把本地图片路径压缩为小巧的 data URI（适合存云数据库） */
async function compressToDataUrl(srcPath, size) {
  const src = String(srcPath || '');
  if (!src) return '';
  if (src.indexOf('data:image/') === 0) {
    return src.length <= MAX_DATA_LENGTH ? src : '';
  }
  const px = Number(size) > 0 ? Math.min(256, Math.max(32, Math.round(Number(size)))) : 96;
  const compressed = await compressWithWx(src, px, 55);
  if (compressed) {
    const data = toDataUri(await readBase64(compressed));
    if (data) return data;
  }
  const raw = await readBase64(src);
  const fallback = toDataUri(raw);
  if (fallback) return fallback;
  // 原图过大时再尝试更小尺寸的压缩
  const smaller = await compressWithWx(src, Math.min(64, px), 35);
  if (smaller) return toDataUri(await readBase64(smaller));
  return '';
}

function isValidAvatarData(value) {
  const s = typeof value === 'string' ? value : '';
  return s.indexOf('data:image/') === 0 && s.length <= MAX_DATA_LENGTH;
}

/** 取档案中最适合展示的头像：优先可跨设备使用的 avatarData，其次本机路径 */
function avatarOfProfile(profile) {
  const p = profile || {};
  if (isValidAvatarData(p.avatarData)) return p.avatarData;
  return String(p.avatarUrl || '');
}

module.exports = {
  compressToDataUrl,
  isValidAvatarData,
  avatarOfProfile,
  MAX_DATA_LENGTH,
};
