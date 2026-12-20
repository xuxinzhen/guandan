/**
 * 页面布局指标：窗口尺寸、状态栏、胶囊按钮位置。
 * 用于全屏沉浸式页面（custom 导航栏）的顶部安全距离与横屏适配。
 */
function getWindowMetrics(overrides) {
  let info = null;
  try {
    if (typeof wx !== 'undefined') {
      if (typeof wx.getWindowInfo === 'function') info = wx.getWindowInfo();
      else if (typeof wx.getSystemInfoSync === 'function') info = wx.getSystemInfoSync();
    }
  } catch (e) {
    info = null;
  }
  info = info || {};
  let windowWidth = Number(info.windowWidth) || 375;
  let windowHeight = Number(info.windowHeight) || 667;
  if (overrides && Number(overrides.windowWidth) > 0) windowWidth = Number(overrides.windowWidth);
  if (overrides && Number(overrides.windowHeight) > 0) windowHeight = Number(overrides.windowHeight);
  const statusBarHeight = Math.max(0, Number(info.statusBarHeight) || 0);

  let capsule = null;
  try {
    if (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function') {
      capsule = wx.getMenuButtonBoundingClientRect();
    }
  } catch (e) {
    capsule = null;
  }
  let capsuleTop = statusBarHeight > 0 ? statusBarHeight + 4 : 4;
  let capsuleHeight = 32;
  let capsuleLeft = windowWidth - 100;
  // 旋转/全屏过渡的第一帧里胶囊坐标可能还是旋转前的旧值（如竖屏 left=280 用在 844 宽横屏上），
  // 这时会把 HUD 右侧留白撑得过大导致页面显示不全，这里校验后回退到安全默认值。
  const capW = capsule ? Number(capsule.width) || 0 : 0;
  const capH = capsule ? Number(capsule.height) || 0 : 0;
  const capLeft = capsule ? Number(capsule.left) || 0 : 0;
  const capTop = capsule ? Number(capsule.top) || 0 : 0;
  const capsuleValid =
    capW > 0 &&
    capH >= 20 &&
    capH <= 80 &&
    capLeft > 0 &&
    capLeft >= windowWidth * 0.5 &&
    capLeft < windowWidth &&
    capTop >= 0 &&
    capTop < windowHeight * 0.5;
  if (capsuleValid) {
    capsuleTop = Math.max(0, capTop);
    capsuleHeight = Math.max(20, capH);
    capsuleLeft = capLeft;
  }
  const capsuleBottom = capsuleTop + capsuleHeight;
  const rawInset = Math.max(0, Math.round(windowWidth - capsuleLeft + 8));
  const capsuleInsetRight = Math.min(rawInset, Math.round(windowWidth * 0.35));
  const isLandscape = windowWidth > windowHeight;

  return {
    windowWidth,
    windowHeight,
    isLandscape,
    statusBarHeight,
    capsuleTop,
    capsuleBottom,
    capsuleHeight,
    capsuleLeft,
    capsuleInsetRight,
    // 自定义导航栏内容起始位置（与胶囊按钮同一行对齐）
    navTop: Math.max(4, Math.round(capsuleTop)),
    navRowHeight: Math.max(32, Math.round(capsuleHeight)),
  };
}

module.exports = {
  getWindowMetrics,
};
