/* 背景音乐连续性单元测试：重复 unlock 不重播、不因音效/语音操作重播、后台/系统中断后可续播 */
const contexts = [];
let audioOption = null;
const interruptions = {};

global.wx = {
  getStorageSync: () => '',
  setStorageSync: () => {},
  setInnerAudioOption: (opts) => {
    audioOption = opts;
  },
  onAudioInterruptionBegin: (fn) => {
    interruptions.begin = fn;
  },
  onAudioInterruptionEnd: (fn) => {
    interruptions.end = fn;
  },
  createWebAudioContext: () => undefined,
  createInnerAudioContext: () => {
    const ctxx = {
      src: '',
      loop: false,
      volume: 1,
      paused: true,
      playCalls: 0,
      pauseCalls: 0,
      stopCalls: 0,
      _onPlay: null,
      _onPause: null,
      _onEnded: null,
      _onError: null,
      _onStop: null,
      play() {
        this.playCalls += 1;
        this.paused = false;
        if (this._onPlay) this._onPlay();
      },
      pause() {
        this.pauseCalls += 1;
        this.paused = true;
        if (this._onPause) this._onPause();
      },
      stop() {
        this.stopCalls += 1;
        this.paused = true;
        if (this._onStop) this._onStop();
      },
      onPlay(cb) {
        this._onPlay = cb;
      },
      onPause(cb) {
        this._onPause = cb;
      },
      onEnded(cb) {
        this._onEnded = cb;
      },
      onError(cb) {
        this._onError = cb;
      },
      onStop(cb) {
        this._onStop = cb;
      },
      destroy() {},
    };
    contexts.push(ctxx);
    return ctxx;
  },
};

const { soundEngine } = require('../miniprogram/utils/sound.js');
const bgmCtx = () => contexts.find((c) => c.src && c.src.indexOf('bgm_guandan') !== -1);
const voiceCtxs = () => contexts.filter((c) => c.src && c.src.indexOf('/voice/') !== -1);

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('  ✗', msg);
  } else {
    console.log('  ✓', msg);
  }
}

console.log('[音频选项]');
assert(audioOption && audioOption.mixWithOther === true && audioOption.obeyMuteSwitch === false, '已设置混播与忽略静音开关');

console.log('[背景音乐连续性]');
soundEngine.unlockAudio();
const bgm = bgmCtx();
assert(Boolean(bgm), '已创建背景音乐上下文');
assert(bgm.loop === true, '背景音乐循环播放');
assert(bgm.playCalls === 1, '首次交互开始播放背景音乐: ' + bgm.playCalls);

// 连续操作：每次点牌/出牌/提示都会调用 unlockAudio
for (let i = 0; i < 8; i++) soundEngine.unlockAudio();
assert(bgm.playCalls === 1, '重复 unlockAudio 不会重复 play 打断音乐: ' + bgm.playCalls);

soundEngine.playSelect();
soundEngine.playComboVoice({ type: 'single', cards: [{ suit: 'spades', rank: 14 }] }, 2);
soundEngine.playPassVoice(false);
soundEngine.playFunnyVoice('n_01');
const vcs = voiceCtxs();
assert(vcs.length >= 1 && vcs.some((c) => c.playCalls >= 1), '语音包独立上下文正常播报');
assert(bgm.playCalls === 1, '播报语音/音效不会重播或打断背景音乐: ' + bgm.playCalls);
assert(bgm.pauseCalls === 0, '语音/音效播放期间背景音乐未被暂停');

console.log('[后台与系统中断续播]');
soundEngine.onAppHide();
assert(bgm.pauseCalls === 1, '切后台暂停背景音乐');
soundEngine.onAppShow();
assert(bgm.playCalls === 2, '回到前台继续播放背景音乐: ' + bgm.playCalls);
soundEngine.onAppShow();
assert(bgm.playCalls === 2, '重复 onAppShow 不重复起播');

assert(typeof interruptions.begin === 'function' && typeof interruptions.end === 'function', '已监听系统音频中断事件');
interruptions.begin();
soundEngine.unlockAudio();
assert(bgm.playCalls === 2, '系统中断期间不会强行起播');
interruptions.end();
assert(bgm.playCalls === 3, '系统中断结束后自动续播: ' + bgm.playCalls);

console.log('[开关切换]');
soundEngine.toggleBgm();
assert(bgm.pauseCalls === 2 && soundEngine.getMixState().bgmEnabled === false, '关闭音乐暂停播放');
soundEngine.toggleBgm();
assert(soundEngine.getMixState().bgmEnabled === true && bgm.playCalls === 4, '重新开启音乐恢复播放: ' + bgm.playCalls);

console.log('[多风格女声切换]');
soundEngine.setVoicePack('taiwan', true);
assert(soundEngine.getVoicePack() === 'taiwan', '切换至软萌台妹语音包');
const vAfterTaiwan = voiceCtxs();
assert(vAfterTaiwan.some((c) => c.src.indexOf('/voice/taiwan/') !== -1), '语音路径指向 taiwan 目录');
soundEngine.setVoicePack('cantonese', true);
const vAfterCant = voiceCtxs();
assert(vAfterCant.some((c) => c.src.indexOf('/voice/cantonese/') !== -1), '语音路径指向 cantonese 目录');
assert(bgm.playCalls === 4 && bgm.pauseCalls === 2, '切换女声语音包不会打断背景音乐');

console.log('[异常自愈：语音卡死 / 出错重建 / BGM 失效重建]');
soundEngine.stopActiveVoice();
// 模拟上一条语音 onEnded 丢失、activeVoiceKey 长期占位
soundEngine.activeVoiceKey = 'bomb_4';
soundEngine.voiceStartedAt = Date.now() - 9000;
soundEngine.playVoiceKey('p_2');
assert(soundEngine.activeVoiceKey === 'p_2', '语音卡死超时后可继续播报新语音: ' + soundEngine.activeVoiceKey);
const vLatest = voiceCtxs().pop();
assert(vLatest && vLatest.src.indexOf('/p_2.mp3') !== -1, '新语音已重新设置播放源');
// 语音报错后销毁并重建上下文
const brokenVoice = soundEngine.voiceCtx;
brokenVoice._onError && brokenVoice._onError();
assert(soundEngine.voiceCtx === null, '语音播放异常后销毁失效上下文');
soundEngine.playEventVoice('p_14');
assert(
  soundEngine.voiceCtx && soundEngine.voiceCtx !== brokenVoice && soundEngine.voiceCtx.src.indexOf('/p_14.mp3') !== -1,
  '语音异常后自动重建上下文并继续播报'
);
// BGM 报错：旧实例销毁，退避后自动重建续播
const oldBgm = soundEngine.bgmCtx;
const bgmCountBefore = contexts.filter((c) => c.src && c.src.indexOf('bgm_guandan') !== -1).length;
oldBgm._onError && oldBgm._onError();
assert(soundEngine.bgmCtx === null && Boolean(soundEngine.bgmRetryTimer || soundEngine.bgmPlaying === false), 'BGM 异常后丢弃失效实例并进入恢复流程');

setTimeout(() => {
  const bgms = contexts.filter((c) => c.src && c.src.indexOf('bgm_guandan') !== -1);
  const newBgm = bgms[bgms.length - 1];
  assert(bgms.length === bgmCountBefore + 1, 'BGM 异常后已重建新的音频实例: ' + bgms.length);
  assert(newBgm && newBgm !== oldBgm, '重建的是全新 BGM 实例');
  assert(newBgm && newBgm.playCalls >= 1 && soundEngine.bgmPlaying === true, 'BGM 重建后自动续播');
  soundEngine.stopActiveVoice();
  if (failed) {
    console.log('背景音乐测试存在失败项');
    process.exit(1);
  } else {
    console.log('背景音乐测试全部通过');
    process.exit(0);
  }
}, 800);
