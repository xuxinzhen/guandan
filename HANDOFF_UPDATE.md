# 掼蛋牌社 · 旗舰升级与多 Agent 交接文档 (HANDOFF_UPDATE)

> 本文档面向后续接手维护或继续迭代的工程师 / AI Agent，完整记录本次按**国内一线大厂（腾讯欢乐掼蛋 / 欢乐斗地主）标准**完成的 UI/UE、特效、音效重构、全量 Bug 排查修复、架构边界与自动化验证规范。

---

## 1. 本次旗舰升级总览

| 维度 | 核心升级内容 |
|---|---|
| **视觉与 UI/UE** | 全面确立 **「翠玉鎏金俱乐部」** 视觉语言（深翡翠绒布光影 + 香槟鎏金边框 + 象牙立体牌面 + 3D 质感压感按钮）；大厅四人选座盘接入**真人微信头像与 AI 徽标**；横屏顶栏精简至 8 枚高频控件，彻底告别 8px 挤压与底部黑边；新增选牌**实时牌型可出预览芯片**（`selectedPreview`）、**报单/报双高危脉冲告警**与**胜负双主题结算面板（含全员头像与「我」高亮）**。 |
| **多层 GPU 特效** | 重构 `.vfx` 合成层（纯 `transform` / `opacity` 零重排）：双层冲击波环、8 向高燃星芒粒子（炸弹/四王/同花顺/头游）、疾风扫光带（顺子/连对/钢板/同花顺/接风/头游）、开局打级仪式浮层与震屏反馈，新增「头游报喜」特效。 |
| **音频与触觉反馈** | 升级 WebAudio 合成器：按出牌张数分层声响、炸弹/四王低频雷鸣、同花顺竖琴华彩、接风风铃、发牌洗牌音效、最后 5 秒紧迫滴答声、胜利号角 vs 惜败轻柔小调；新增**播报自动压低 BGM（闪避 Ducking，0.45×）**且不暂停/不打断 BGM；接入分级震动反馈（`wx.vibrateShort`）；完整保留 4 套真人神经女声语音包（甜美少女 / 软萌台妹 / 俏皮东北 / 温柔粤语）。 |
| **Bug 修复（10 项）** | 修复进贡/还贡及队友视角状态未同步的致命交互 Bug、联机房主心跳未刷新好友视图导致好友被误踢的严重联机 Bug、语音包面板方言标签空白、全局共享聊天冷却互吞、离开牌桌胜利语音定时泄漏、败局误播胜利音效等 10 处问题，并全部补齐自动化回归测试。 |

---

## 2. 设计规范与视觉 Token（翠玉鎏金体系）

后续修改样式时请严格复用以下 Token，保持大厅、牌桌、规则页与底部抽屉高度统一：

### 2.1 色彩体系
- **主底色（翡翠深渊）**：`#071510`（大厅/规则页）、`#071b14`（牌桌）
- **牌桌绒布径向渐变**：`#246f52`（中心）→ `#154d38`（中段）→ `#0b2c20` → `#061812`（四角暗角）
- **鎏金主强调**：`#fef08a` → `#f59e0b` → `#d97706`（级牌徽章、出牌倒计时金表、开始牌局/继续下一局 3D 主按钮）
- **翡翠次强调**：`#86efac` → `#10b981` → `#059669`（出牌按钮、微信登录、邀请好友按钮）
- **冰蓝功能色**：`#bae6fd` → `#38bdf8` → `#0284c7`（提示按钮、记牌器、联机标识）
- **告警朱红**：`#f87171` → `#dc2626` → `#991b1b`（报单/报双告警、倒计时最后 5 秒、炸弹特效、退出确认）
- **象牙立体牌面**：`linear-gradient(175deg, #ffffff 0%, #fcf8ee 65%, #ede3cc 100%)`，边框 `#c2b396`；红牌 `#cf1d24`，黑牌 `#182230`；逢人配金箔底色 `#fffdf0` → `#fef08a` → `#f59e0b` + 朱金「配」角标。
- **底部设置抽屉**：统一使用翡翠暗金渐变 `linear-gradient(180deg, #123024 0%, #091a14 100%)`（已淘汰旧版割裂的深蓝 `#101e34`）。

### 2.2 竖屏 `rpx` 与横屏 `px` 双坐标系规范
- **严禁在 `.game.is-landscape` 中依赖未覆盖的 `rpx` 尺寸**：微信横屏时 `750rpx = 短边或长边` 易造成元素放大一倍。横屏牌桌全部在 `.game.is-landscape` 下使用精确 `px` 单位，`page` 与 `.game.is-landscape` 固定 `position: fixed; inset: 0; width: 100%; height: 100%; padding-bottom: 0;`，确保彻底消除底部黑边。
- **横屏顶栏预算**：通过 `.hud-portrait-only { display: none; }` 隐藏横屏冗余按钮（声音总开关与自动过牌收纳入统一的「音色/设置」抽屉顶栏），横屏顶栏维持 8 个清爽控件，在 667px–932px 宽度下保持 `10px–11px` 清晰字号，并通过 `ui.getWindowMetrics()` 动态预留右侧微信胶囊安全距（`hudStyle`）。

---

## 3. 核心模块架构地图

```text
miniprogram/
├── app.js / app.wxss / app.json          # 全局生命周期（前后台 BGM 续播）、全局字体与重置
├── pages/
│   ├── index/                            # 大厅页：微信登录/云同步、4人选座盘(含真实头像)、创建/加入联机桌、牌局设置、音色试听
│   ├── game/                             # 牌桌页：全屏横竖屏自适应、权威/好友双模式、操作栏实时牌型预览、托管遮罩、多层 VFX、结算弹窗
│   └── rules/                            # 规则页：翠玉鎏金卡片式完整掼蛋规则说明
├── utils/
│   ├── core.js                           # 规则引擎、大师级拆牌/理牌/进还贡/出牌 AI（由 src/shared 构建同步）
│   ├── gameEngine.js                     # 权威状态机：发牌、回合、托管、进还贡、接风、按座位独立聊天冷却
│   ├── gameView.js                       # 纯函数 ViewModel：手牌排布(竖rpx/横px)、铭牌(报单/报双)、出牌区、胜负结算 VM
│   ├── sound.js                          # 音频引擎：BGM 连续性+播报自动闪避、WebAudio 分层 SFX、4套女声语音包
│   ├── room.js                           # 联机房间与 RLS 视图/动作同步、全员视图心跳刷新、昵称/头像同步
│   ├── user.js / avatar.js / invite.js   # 用户档案、跨设备可渲染压缩头像(data URL)、微信邀请解析
│   └── ui.js / version.js                # 窗口与胶囊安全指标、旋转稳定器支持、版本号
└── assets/
    ├── bgm/bgm_guandan.mp3               # 背景音乐
    └── voice/{sweet,taiwan,dongbei,cantonese}/ # 4 套真人神经女声 MP3 语音包

.build/
├── check-mp.js                           # WXML/WXSS/JS 静态校验（标签平衡、表达式规范、事件绑定一致性）
├── smoke-mp.js                           # 本地大厅+牌桌全流程冒烟测试（含旋转校准、超时托管、进贡同步、报单预警）
├── smoke-online.js                       # 联机全流程 + 模拟数据库 RLS 隔离测试（含全员心跳、按座冷却、断线托管）
├── test-sound.js                         # 音频专项单测（BGM 连续性、后台中断续播、BGM 闪避恢复、定时器清理）
└── test-ai.js                            # 大师级理牌/进还贡/推荐/AI 40局对抗与耗时基准测试
```

---

## 4. 音频与特效规格说明

### 4.1 音频引擎 (`miniprogram/utils/sound.js`)
- **BGM 连续性铁律**：任何点牌、出牌、切语音包、播报语音操作**绝不调用 `bgmCtx.pause()` 或重复 `bgmCtx.play()`**。
- **BGM 闪避 (Ducking)**：播报真人语音时调用 `duckBgm(true)` 将 `bgmCtx.volume` 平滑降至原音量 × `0.45`，并在 `onEnded` / `onError` / `onStop` / `stopActiveVoice()` 或 3.2s 兜底定时器触发时恢复。
- **WebAudio 分层 SFX 清单**：
  - `playSelect()`：轻脆塑封牌弹起音
  - `playButtonTap()`：UI 轻击确认音
  - `playCardSnap(cardCount)`：按张数分层厚度（单/对/三张/多张顺子）
  - `playBomb(bombSize)` / `playFourJokersBlast()`：次低频冲击 + 爆裂滤波 + 四王雷鸣铜管
  - `playStraightSweep()` / `playStraightFlushFanfare()`：上行扫频 / 金色竖琴华彩
  - `playJiefengChime()` / `playDealChime()`：接风风铃 / 6 音快速洗牌发牌音
  - `playTickUrgent(secLeft)`：倒计时 ≤ 5 秒每跳渐急木鱼/秒针音
  - `playWin()` / `playLose()`：胜利铜管和弦 + 延迟欢呼语音（`winVoiceTimer` 可随时清理）vs 惜败轻柔小调下行音
- **4 套女声语音包**：`sweet`（甜美少女）、`taiwan`（软萌台妹）、`dongbei`（俏皮东北）、`cantonese`（温柔粤语）。

### 4.2 多层特效 (`game.wxml` & `game.wxss`)
- `vfx.kind` 支持：`bomb`、`four_jokers`、`straight_flush`、`straight`、`tube`、`plate`、`full_house`、`jiefeng`、`first_out`。
- 所有动画仅驱动 `transform` 与 `opacity`，确保中低端安卓机流畅 60fps：
  - `.vfx-flash`：主题径向光晕
  - `.vfx-ribbon`：斜向扫光带（顺子/连对/钢板/同花顺/接风/头游）
  - `.vfx-ring` + `.vfx-ring-outer`：双层延时扩散冲击波
  - `.vfx-sparks`（8 道 `.spark-1`~`.spark-8`）：放射状高燃粒子（炸弹/四王/同花顺/头游）
  - `.vfx-crest`（`.vfx-title` + `.vfx-sub`）：鎏金主标题砸入与副标题胶囊

---

## 5. 本次排查与修复的 10 项 Bug 清单

| # | 严重度 | 模块与文件 | 问题根因 | 修复方案与回归测试 |
|---|---|---|---|---|
| 1 | **严重** | `pages/game/game.js` | `this._tributeRole` 与 `this._viewingTeammate` 仅在 `onLoad` 初始化为 `null`/`false`，`refreshView()` 从未回写，导致真人进贡/还贡阶段无法选牌确认，且出完牌看队友手牌时仍可点击选牌。 | 在 `refreshView()` 中同步更新 `this._viewingTeammate = viewingTeammate; this._tributeRole = tributeRole;`；`smoke-mp.js` 新增进贡阶段同步断言。 |
| 2 | **严重** | `utils/room.js` & `pages/game/game.js` | `heartbeatView(roomId, seatIndex)` 仅更新房主自己 1 行 `game_room_views.updated_at`，好友长时间思考或停留在结算页时其自身视图行超过 30s/90s 被判离线误踢。 | `heartbeatView(roomId, seatIndex)` 省略 `seatIndex` 时按 `room_id=eq.${roomId}` 刷新全桌成员视图时间戳，且 `startHostGame()` 改为传参 `room.heartbeatView(this._roomId)`；`smoke-online.js` 新增全员视图刷新断言。 |
| 3 | **中** | `pages/game/game.wxml` | 牌桌内声音面板遍历 `voicePacks` 时误写了 `{{p.tag}}`（实际字段名为 `dialect`），导致 4 个女声卡片的方言标签全部空白。 | 修正为 `{{p.dialect}}`，与大厅页一致。 |
| 4 | **中** | `utils/gameEngine.js` | `this.chatCooldownUntil` 为全桌共享标量，任意玩家发快捷语后 1.1 秒内其他联机玩家发快捷语会被静默吞掉。 | 改为按座位独立映射 `this.chatCooldownBySeat = {}`；`smoke-online.js` 新增房主与好友并发发言断言。 |
| 5 | **中** | `pages/game/game.js` | 初始 `data.voicePackName` 硬编码为 `'甜美娇俏'`，与 `VOICE_PACKS[0].name`（`'甜美少女'`）不一致，导致开局首帧文案闪烁。 | 统一修正为 `'甜美少女'`；`smoke-mp.js` 新增一致性断言。 |
| 6 | **中** | `pages/game/game.js` & `utils/sound.js` | 本局结束时无论胜负都调用 `soundEngine.playWin()`，导致输掉牌局时依然播放欢快胜利语音。 | 依据 `winningTeam === getSeatTeam(anchorSeat)` 区分胜负，败局调用新增的 `soundEngine.playLose()`。 |
| 7 | **中** | `utils/sound.js` | `playWin()` 的 650ms 延迟语音未保存句柄，玩家赢牌后立刻退回大厅仍会凭空播放「太棒了」。 | 保存为 `this.winVoiceTimer`，并在 `stopActiveVoice()` 中 `clearTimeout` 置空；`test-sound.js` 新增清理断言。 |
| 8 | **低** | `pages/game/game.js` | `onSendChat` 回退情绪写为非法值 `'happy'`（合法值为 `tease/hype/cry/coop`），且冷却期内点击无反馈。 | 修正回退值为 `'tease'`，并在冷却期内弹出轻提示「发得太快啦，稍等一秒」。 |
| 9 | **低** | `pages/index/index.js` & `utils/room.js` | 玩家在等待联机大厅里修改昵称后仅更新本地档案，未同步到当前 `game_room_seats` 座位表。 | `room.js` 新增 `updateMyName(roomId, name)`，`index.js` 在 `onNicknameBlur` 时自动同步至当前房间。 |
| 10 | **低** | `pages/game/game.js` & `pages/game/game.wxml` | 好友端点击「继续下一局」等待房主响应时缺少即时反馈；且横屏下部分状态栏与设置项入口分散。 | 好友端点击下一局立即给予清晰等待提示；结算面板补齐玩家头像与「我」高亮，设置抽屉聚合声音/自动过牌/音色切换。 |

---

## 6. 必跑验证命令与关键护栏（Guardrails）

### 6.1 一键全量回归命令
每次修改小程序代码后，**必须**在仓库根目录执行以下全部校验并确保退出码为 `0`：

```bash
node .build/check-mp.js && \
node .build/smoke-mp.js && \
node .build/smoke-online.js && \
node .build/test-sound.js && \
node .build/test-ai.js && \
du -sh miniprogram
```

若同时涉及 Web/TS 代码，请执行：
```bash
npm run build && npm run lint
```

### 6.2 绝对不可触碰的护栏
1. **微信小程序主包体积上限 `2.0 MB`**：当前 `miniprogram/` 约 `1.5M`。新增图片/音频资产前务必评估体积，优先采用 CSS 合成光效、WebAudio 程序化音效与精简 MP3。
2. **WXML 静态语法红线（`check-mp.js` 强校验）**：
   - `{{ }}` 内禁止使用 `?.`、`??`、`=>` 或任何函数调用。
   - 所有 `bind*` / `catch*` 绑定的方法名必须在对应 `Page({...})` 对象中以两格缩进方法定义（`  handlerName(`）。
3. **横屏手牌列宽契约（`smoke-mp.js` 强校验）**：`844×390` 横屏下 `gameView.js` 计算的单列宽 `cw` 必须保持 `20 < cw < 60`，避免改动 `cw` 边界公式。
4. **跨设备头像与旋转校准模块保留**：严禁破坏 `miniprogram/utils/avatar.js`、`game.js` 中的 `bindWindowResize` / `startLayoutSettle` 以及联机头像透传逻辑。
5. **BGM 连续性契约（`test-sound.js` 强校验）**：不要在 `playSelect`/`playComboVoice`/`setVoicePack` 等高频接口中暂停或重启 `bgmCtx`，只允许通过 `bgmCtx.volume` 做闪避调节。

---

## 7. 后续 Agent 扩展建议

1. **云端战绩排行榜 / 段位徽章**：可在 `index.wxml` 的 `.profile-card` 内基于现有 `stats.wins` / `stats.matchWins` 映射「雀神 / 掼蛋宗师 / 牌社常青树」段位徽章，复用鎏金 Token 即可。
2. **发牌逐张入场动效**：当前发牌已有 `playDealChime()` 与开局级牌仪式弹层，若后续希望强化开局动感，可基于 `hcol` 的 CSS `animation-delay` 做纯 GPU 错峰入场，注意仅在 `roundNumber` 变化的首帧触发以免每次选牌闪烁。
3. **联机结算房主重开同步**：`game.js` 已完整支持好友向房主发送 `next_round` 动作并提示等待，可进一步在结算弹窗底部显示「已就绪人数」增强多人开黑氛围。
