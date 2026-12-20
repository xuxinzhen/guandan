# guandan · 掼蛋牌社

微信原生小程序版掼蛋（主目录 `miniprogram/`），并保留了早期网页版（`src/`、`server.ts`）。

## 微信小程序

用微信开发者工具导入 `miniprogram/` 目录即可运行（`project.config.json` 已设置 `miniprogramRoot: ./`）。

- 玩法：1 真人（南位，与北位 AI 为对家）+ 3 AI，两副牌、逢人配、从 2 打到 A、进贡 / 还贡。
- 全屏沉浸式导航，牌桌自动横屏；背景音乐与语音混播不中断；轮到出牌 30 秒倒计时，超时自动切换 AI 托管。
- 微信登录与邀请好友：`wx.login` + 头像昵称、专属邀请码、分享卡片与应邀记录。
- 云服务接入见 `miniprogram/utils/cloud.js` 与 `utils/user.js`、`utils/invite.js`。

## 网页版（早期版本）

```bash
npm install
npm run dev
```

## 本地校验脚本

```bash
node .build/check-mp.js     # 小程序静态检查（JSON / WXML / 事件函数 / 资源路径）
node .build/smoke-mp.js     # 核心流程冒烟测试
node .build/test-sound.js   # 背景音乐连续性测试
```

版本号定义在 `miniprogram/utils/version.js`（与 `miniprogram/package.json` 保持一致）。
