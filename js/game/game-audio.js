import { resolveAudioAssetUrl } from '../core/audio-assets.js';

/** Stage/context BGM and event SE router. New BGM starts immediately; the previous track may fade out. */
export function createGameAudio(state) {
  let bgm = null;
  const fadeFrames = new Map();
  const fadingAudios = new Set();
  let activeContext = 'normal';
  let requestSequence = 0;
  let soundSessionSequence = 0;
  let activeAssetId = null;
  const voices = new Set();
  const getAsset = id => (state.gameAssets || []).find(asset => asset.id === id && asset.type === 'audio');
  const audioSettings = () => state.gameSettings?.audio || {};
  const masterVolume = () => Math.max(0, Math.min(1, Number(audioSettings().masterVolume ?? .8)));
  const bgmTargetVolume = () => masterVolume() * Math.max(0, Math.min(1, Number(audioSettings().bgmVolume ?? .65)));
  const seTargetVolume = () => masterVolume() * Math.max(0, Math.min(1, Number(audioSettings().seVolume ?? .8)));

  function assignedBgmId() {
    const audio = audioSettings();
    if (activeContext !== 'normal') {
      const override = audio.bgmByContext?.[activeContext];
      if (override) return override;
    }
    return audio.bgmAssetId || null;
  }

  function cancelFade(audio = null) {
    const targets = audio ? [audio] : [...fadeFrames.keys()];
    for (const target of targets) {
      const frame = fadeFrames.get(target);
      if (frame !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      fadeFrames.delete(target);
    }
  }

  function fadeVolume(audio, target, duration = 260, done = null) {
    if (!audio) { done?.(); return; }
    cancelFade(audio);
    const startVolume = Number(audio.volume) || 0;
    const startTime = globalThis.performance?.now?.() ?? Date.now();
    const tick = now => {
      const progress = Math.min(1, Math.max(0, (now - startTime) / Math.max(1, duration)));
      audio.volume = Math.max(0, Math.min(1, startVolume + (target - startVolume) * progress));
      if (progress >= 1) {
        fadeFrames.delete(audio);
        done?.();
      } else if (typeof requestAnimationFrame === 'function') {
        fadeFrames.set(audio, requestAnimationFrame(tick));
      } else {
        audio.volume = target;
        fadeFrames.delete(audio);
        done?.();
      }
    };
    if (typeof requestAnimationFrame === 'function') fadeFrames.set(audio, requestAnimationFrame(tick));
    else tick(startTime + duration);
  }

  function stopCurrent({ fade = true } = {}) {
    if (!bgm) return;
    const current = bgm;
    bgm = null;
    activeAssetId = null;
    if (fade) {
      fadingAudios.add(current);
      fadeVolume(current, 0, 260, () => {
        current.pause();
        current.currentTime = 0;
        fadingAudios.delete(current);
      });
    } else {
      cancelFade(current);
      current.pause();
      current.currentTime = 0;
      fadingAudios.delete(current);
    }
  }

  function stopBgm({ fade = true } = {}) {
    requestSequence++;
    stopCurrent({ fade });
    if (!fade) {
      for (const current of fadingAudios) {
        cancelFade(current);
        current.pause();
        current.currentTime = 0;
      }
      fadingAudios.clear();
    }
  }

  async function startBgm() {
    const token = ++requestSequence;
    const assetId = assignedBgmId();
    const asset = getAsset(assetId);
    if (!asset) { stopCurrent(); return; }
    try {
      const source = await resolveAudioAssetUrl(asset);
      if (token !== requestSequence) return;
      if (bgm?.src === source && activeAssetId === asset.id) {
        refreshVolumes();
        if (bgm.paused) bgm.play().catch(() => {});
        return;
      }
      // The incoming BGM starts at its configured volume immediately. Only
      // the previous track is allowed to fade out during a situation change.
      stopCurrent({ fade: true });
      const next = new Audio(source);
      next.loop = true;
      next.volume = bgmTargetVolume();
      bgm = next;
      activeAssetId = asset.id;
      const attempt = next.play();
      if (attempt?.catch) attempt.catch(() => { /* Retried after a user gesture. */ });
    } catch (error) {
      if (token === requestSequence) {
        console.warn('BGMを読み込めませんでした:', error);
        stopCurrent();
      }
    }
  }

  function setContext(context) {
    const next = ['opening', 'bossRoom', 'clear', 'ending'].includes(context) ? context : 'normal';
    if (activeContext === next) return;
    activeContext = next;
    startBgm();
  }

  async function playSound(eventName) {
    const session = soundSessionSequence;
    const config = audioSettings();
    const asset = getAsset(config.events?.[eventName]);
    if (!asset) return;
    // Avoid runaway overlapping voices when an event is triggered every frame.
    if (voices.size >= 12) {
      const oldest = voices.values().next().value;
      oldest?.pause();
      voices.delete(oldest);
    }
    try {
      const source = await resolveAudioAssetUrl(asset);
      // Do not allow delayed IndexedDB lookups from a finished test-play session
      // (or a previous campaign stage) to start sounds in the editor/new stage.
      if (session !== soundSessionSequence) return;
      const audio = new Audio(source);
      audio.volume = seTargetVolume();
      voices.add(audio);
      const cleanup = () => voices.delete(audio);
      audio.addEventListener('ended', cleanup, { once: true });
      audio.addEventListener('error', cleanup, { once: true });
      const attempt = audio.play();
      if (attempt?.catch) attempt.catch(cleanup);
    } catch (error) { console.warn('効果音を読み込めませんでした:', error); }
  }

  function setStage(stage, projectSettings = state.projectSettings) {
    soundSessionSequence++;
    stopBgm({ fade: false });
    state.gameAssets = [...(projectSettings?.assets || []), ...(stage?.assets || [])].filter((asset, index, all) => all.findIndex(item => item.id === asset.id) === index);
    state.gameSettings = stage?.settings || {};
    state.gameSprites = projectSettings?.sprites && Object.keys(projectSettings.sprites).length ? projectSettings.sprites : (stage?.sprites || {});
    activeContext = 'normal';
    startBgm();
  }

  function refreshStageSettings(stage, projectSettings = state.projectSettings) {
    state.gameAssets = [...(projectSettings?.assets || []), ...(stage?.assets || [])].filter((asset, index, all) => all.findIndex(item => item.id === asset.id) === index);
    state.gameSettings = stage?.settings || {};
    startBgm();
  }

  function refreshVolumes() {
    if (bgm) bgm.volume = bgmTargetVolume();
    const voiceVolume = seTargetVolume();
    for (const voice of voices) voice.volume = voiceVolume;
  }

  function unlock() {
    if (bgm && bgm.paused) {
      bgm.volume = bgmTargetVolume();
      bgm.play().catch(() => {});
    } else startBgm();
  }

  function dispose() {
    // End the complete game-audio session immediately, including any pending
    // asynchronous SE asset lookups that have not created an Audio element yet.
    soundSessionSequence++;
    stopBgm({ fade: false });
    for (const voice of voices) voice.pause();
    voices.clear();
  }

  return { startBgm, stopBgm, playSound, setStage, refreshStageSettings, setContext, refreshVolumes, unlock, dispose };
}
