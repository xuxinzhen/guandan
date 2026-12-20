/**
 * 页面布局指标：窗口尺寸、状态栏、胶囊按钮位置。
 * 用于全屏沉浸式页面（custom 导航栏）的顶部安全距离与横屏适配。
 */
function getWindowMetrics() {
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
  const windowWidth = Number(info.windowWidth) || 375;
  const windowHeight = Number(info.windowHeight) || 667;
  const statusBarHeight = Math.max(0, Number(info.statusBarHeight) || 0);

  let capsule = null;
  try {
    if (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function') {
      capsule = wx.getMenuButtonBoundingClientRect();
    }
  } catch (e) {
    capsule = null;
  }
  let capsuleTop = statusBarHeight + 4;
  let capsuleHeight = 32;
  let capsuleLeft = windowWidth - 100;
  if (capsule && capsule.width > 0 && capsule.height > 0) {
    capsuleTop = Math.max(0, Number(capsule.top) || capsuleTop);
    capsuleHeight = Math.max(20, Number(capsule.height) || capsuleHeight);
    capsuleLeft = Number(capsule.left) || capsuleLeft;
  }
  const capsuleBottom = capsuleTop + capsuleHeight;
  const capsuleInsetRight = Math.max(0, Math.round(windowWidth - capsuleLeft + 8));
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
