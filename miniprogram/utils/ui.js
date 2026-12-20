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
  const rawInset = Math.max(0, Math.round(windowWidth - capsuleLeft + 14));
  const capsuleInsetRight = Math.min(rawInset, Math.round(windowWidth * 0.35));
  const isLandscape = windowWidth > windowHeight;

  // 底部手势区/系统导航栏高度（Android 横屏时用于抬高底栏，避免被小白条遮挡）
  let safeBottomInset = 0;
  try {
    const sa = info.safeArea;
    const screenH = Number(info.screenHeight) || 0;
    if (sa && screenH > 0 && Number(sa.bottom) > 0) {
      const raw = Math.round(screenH - Number(sa.bottom));
      if (raw > 0 && raw <= 60) safeBottomInset = raw;
    }
    const insets = info.safeAreaInsets;
    if (insets && Number(insets.bottom) > 0) {
      const b = Math.round(Number(insets.bottom));
      if (b > 0 && b <= 60) safeBottomInset = Math.max(safeBottomInset, b);
    }
  } catch (e) {
    safeBottomInset = 0;
  }

  const screenW = Number(info.screenWidth) || Math.max(windowWidth, windowHeight);
  const screenH = Number(info.screenHeight) || Math.min(windowWidth, windowHeight);

  // 窗口底边实际压进底部安全区（手势条/系统导航栏）多少像素：
  // - >0：页面画到了手势条下面，底栏必须自己垫出这段高度，否则按钮会被小白条压住；
  // - =0：窗口本身已经止于系统导航栏上沿（Android 横屏常见），页面再怎么留白也画不进系统栏，
  //       底栏再垫一次只会白白浪费一条黑带，应贴底摆放。
  let bottomOverlap = 0;
  if (safeBottomInset > 0 && screenH > 0 && windowHeight >= screenH - 8) {
    bottomOverlap = Math.round(windowHeight + safeBottomInset - screenH);
    if (bottomOverlap < 0) bottomOverlap = 0;
    if (bottomOverlap > 40) bottomOverlap = 40;
  }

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
    safeBottomInset,
    bottomOverlap,
    screenShortSide: Math.max(0, Math.round(Math.min(screenW, screenH))),
    // 自定义导航栏内容起始位置（与胶囊按钮同一行对齐）
    navTop: Math.max(4, Math.round(capsuleTop)),
    navRowHeight: Math.max(32, Math.round(capsuleHeight)),
  };
}

module.exports = {
  getWindowMetrics,
};
