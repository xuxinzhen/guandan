/**
 * 声音设置弹层（规则页 / 房间页共用）：音乐、语音、音效音量与报牌女声风格。
 */
const { soundEngine, VOICE_PACKS } = require('../../utils/sound.js');

Component({
  properties: {
    open: {
      type: Boolean,
      value: false,
    },
  },

  data: {
    bgmOn: true,
    voiceOn: true,
    sfxOn: true,
    bgmPct: 50,
    voicePct: 92,
    sfxPct: 65,
    voicePack: 'sweet',
    voicePackName: '甜美少女',
    voicePacks: VOICE_PACKS,
  },

  observers: {
    open(val) {
      if (val) this.refreshAudio();
    },
  },

  methods: {
    refreshAudio() {
      const mix = soundEngine.getMixState();
      const packObj = VOICE_PACKS.find((p) => p.id === mix.voicePack) || VOICE_PACKS[0];
      this.setData({
        bgmOn: mix.bgmEnabled,
        voiceOn: mix.voiceEnabled,
        sfxOn: mix.sfxEnabled,
        bgmPct: Math.round(mix.bgmVolume * 100),
        voicePct: Math.round(mix.voiceVolume * 100),
        sfxPct: Math.round(mix.sfxVolume * 100),
        voicePack: packObj.id,
        voicePackName: packObj.name,
      });
    },

    onClose() {
      this.triggerEvent('close');
    },

    onMaskTap() {
      this.triggerEvent('close');
    },

    noop() {},

    onPickChannel(e) {
      const channel = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.channel : '';
      const mix = soundEngine.getMixState();
      if (channel === 'bgm') {
        soundEngine.setBgmEnabled(!mix.bgmEnabled);
      } else if (channel === 'voice') {
        const next = soundEngine.setVoiceEnabled(!mix.voiceEnabled);
        if (next.voiceEnabled) soundEngine.previewVoice();
      } else if (channel === 'sfx') {
        soundEngine.setSfxEnabled(!mix.sfxEnabled);
      }
      this.refreshAudio();
    },

    onSliderChange(e) {
      const channel = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.channel : '';
      const value = Number(e && e.detail ? e.detail.value : 0) / 100;
      if (channel === 'bgm') {
        soundEngine.setBgmVolume(value);
      } else if (channel === 'voice') {
        soundEngine.setVoiceVolume(value);
        soundEngine.previewVoice();
      } else if (channel === 'sfx') {
        soundEngine.setSfxVolume(value);
        soundEngine.playSelect();
      }
      this.refreshAudio();
    },

    onResetAudio() {
      soundEngine.resetAudioDefaults();
      this.refreshAudio();
    },

    onPickVoicePack(e) {
      const packId = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.pack : '';
      if (!packId) return;
      soundEngine.setVoicePack(packId, true);
      this.refreshAudio();
    },
  },
});
