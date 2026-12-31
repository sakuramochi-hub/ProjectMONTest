import { buildRuntimeStage } from './stage-builder.js';
import { cloneStageDocument } from '../core/stage-document.js';
import { advanceCampaign } from '../core/stage-campaign.js';
import { createGamePhysics } from './game-physics.js';
import { createGameCombat } from './game-combat.js';
import { createGameSimulation } from './game-simulation.js';
import { createGameRenderer } from './game-renderer.js';
import { createGameAudio } from './game-audio.js';
import { getActorAbility } from '../core/actor-abilities.js';
import { calculateGameViewportSize, calculateGameCanvasBackingSize, isGameplayActive } from './game-state.js';

/** Gameplay lifecycle, canvas sizing, animation scheduling and input wiring. */
export function createGameRuntime(dependencies) {
  const { state, $, cv, wrap, CELL, GAME_W, GAME_H, GAME_FALL_ZONE_Y, draw, msg, refreshEditorView, dragonBossSprite, restoreEditorStage = (stage, index) => { state.stage = stage; state.campaignIndex = index; } } = dependencies;
  let fittedGameSize = '';
  let gameFrameRequest = null;
  let editorStageBeforeTest = null;
  let campaignIndexBeforeTest = 0;
  const isGameActive = () => isGameplayActive(state);

  const audio = createGameAudio(state);
  const physics = createGamePhysics({ state, CELL, GAME_H });
  function showDialogue(sceneName) {
    const lines = state.stage?.settings?.scenes?.[sceneName] || [];
    if (!lines.length) return false;
    audio.setContext(sceneName);
    state.gameDialogue = { lines: lines.map(line => ({ ...line })), index: 0, active: true, sceneName };
    return true;
  }

  function restoreSituationBgm() {
    const context = state.gameCampaignComplete ? 'ending'
      : state.gameWon ? 'clear'
      : state.gameInBossRoom ? 'bossRoom' : 'normal';
    audio.setContext(context);
  }

  function advanceDialogue() {
    const dialogue = state.gameDialogue;
    if (!dialogue?.active) return false;
    audio.playSound('confirm');
    dialogue.index++;
    if (dialogue.index >= dialogue.lines.length) {
      state.gameDialogue = null;
      restoreSituationBgm();
    }
    return true;
  }

  function advanceCampaignStage() {
    const nextStage = advanceCampaign(state);
    if (!nextStage) return false;
    initGameFromEditor();
    msg(`次のステージ「${state.stage.name}」へ！`);
    return true;
  }
  const combat = createGameCombat({ state, CELL, GAME_H, physics, playSound: audio.playSound });
  const simulation = createGameSimulation({
    state, CELL, GAME_W, GAME_H, GAME_FALL_ZONE_Y, physics, combat, msg, initGameFromEditor, advanceCampaignStage,
    playSound: audio.playSound, showDialogue, setAudioContext: audio.setContext
  });

  function initGameFromEditor() {
    const built = buildRuntimeStage(state.stage, CELL, state.projectSettings);
    state.gameWorldW = built.worldWidth;
    state.gameTiles = built.tiles || [];
    state.gameAssets = built.assets || state.stage.assets || [];
    state.gameSprites = built.sprites || state.stage.sprites || {};
    state.gameSpritePalettes = built.spritePalettes || [];
    state.gamePaletteImages = {}; // Palette canvases are regenerated from the current project settings on each play session.
    state.gameActorAbilities = built.actorAbilities || state.projectSettings?.actorAbilities || {};
    state.gameObjectGraphics = built.objectGraphics || state.projectSettings?.objectGraphics || {};
    state.gameSettings = built.settings || state.stage.settings || {};
    state.gameAssetImages = state.gameAssetImages || {};
    for (const asset of state.gameAssets) {
      if (asset.type !== 'image' || !asset.dataUrl || state.gameAssetImages[asset.id]?.src === asset.dataUrl) continue;
      const image = new Image();
      image.src = asset.dataUrl;
      state.gameAssetImages[asset.id] = image;
      image.onload = () => { if (isGameActive()) drawGame(); };
    }
    audio.setStage(state.stage, state.projectSettings);
    state.refreshAudioSettings = () => {
      // Project-studio controls remain available in the editor. They must not
      // restart game BGM unless a gameplay session is currently active.
      if (!isGameActive()) return;
      audio.refreshStageSettings(state.stage, state.projectSettings);
      audio.refreshVolumes();
    };
    state.gameDialogue = null;
    state.gamePlatforms = built.platforms;
    state.gameBlocks = built.blocks;
    state.gameTiles = built.tiles || [];
    state.gameBackgroundTiles = state.gameTiles.filter(tile => tile.depth === 'background');
    state.gameForegroundTiles = state.gameTiles.filter(tile => tile.depth === 'foreground');
    state.gameDecorations = built.decorations;
    state.gamePickups = built.pickups;
    state.gameNurses = built.nurses;
    state.gameEnemies = built.enemies;
    if (state.gameEnemies.some(enemy => ['boss', 'armorBoss', 'dragonBoss'].includes(enemy.type))) audio.playSound('boss');
    state.gameStart = built.start;
    state.gameGoal = built.goal;
    state.gameBossDoors = built.bossDoors;
    state.gameBossBounds = built.bossBounds;
    state.gameInBossRoom = false;
    state.gameRoomEntryTimer = 0;
    state.gamePlayer = { x: state.gameStart.x, y: state.gameStart.y, w: 30, h: 46, vx: 0, vy: 0, onGround: false, form: 'human', facing: 1, hp: 5, maxHp: 5, invuln: 0, jumpBuffer: 0 };
    state.gamePossessed = null;
    state.gameShots = [];
    state.gameEnemyShots = [];
    state.gameBlastEffects = [];
    state.gameFireTimer = 0;
    state.gameCamera = 0;
    state.gameWon = false;
    state.gameCampaignComplete = false;
    state.gameNextStageTimer = 0;
    state.gameHintTimer = 0;
    state.gameMessage = '味方の近くで E / 憑依・ナースで回復';
    showDialogue('opening');

    const spawnSolids = physics.gameSolids();
    const playerSpawnOverlap = spawnSolids.some(surface => physics.gameOverlap(state.gamePlayer, surface));
    if (playerSpawnOverlap) {
      const clearSpawn = physics.findFreePosition(state.gamePlayer, spawnSolids, CELL * 4);
      state.gamePlayer.x = clearSpawn.x;
      state.gamePlayer.y = clearSpawn.y;
      if (spawnSolids.some(surface => physics.gameOverlap(state.gamePlayer, surface))) {
        throw new Error('スタート地点に地形が重なっています。スタートマーカーと足場の配置を確認してください。');
      }
    }
    state.gamePlayer.onGround = physics.isActorSupported(state.gamePlayer, spawnSolids);
    if (state.gamePlayer.onGround) state.gamePlayer.vy = 0;
    for (const enemy of state.gameEnemies) {
      if (!['boss', 'armorBoss', 'dragonBoss'].includes(enemy.type)) {
        const clear = physics.findFreePosition(enemy, spawnSolids, 128);
        enemy.x = clear.x;
        enemy.y = clear.y;
        enemy.homeX = enemy.x;
        enemy.homeY = enemy.y;
        if (enemy.type === 'bird' || enemy.type === 'wisp') {
          enemy.range = [Math.max(0, enemy.x - 70), Math.min(state.gameWorldW - enemy.w, enemy.x + 70)];
        }
      }
      // Ground state is initialized for every actor, including bosses and
      // stationary companions, using the same support test as runtime updates.
      enemy.onGround = physics.isActorSupported(enemy, spawnSolids);
    }
  }

  function fitGameCanvas() {
    const availableWidth = Math.max(1, wrap.clientWidth);
    const availableHeight = Math.max(1, wrap.clientHeight);
    const fitted = calculateGameViewportSize(availableWidth, availableHeight, GAME_W, GAME_H);
    const width = Math.max(1, fitted.width);
    const height = Math.max(1, fitted.height);
    const size = width.toFixed(2) + 'x' + height.toFixed(2);
    if (size !== fittedGameSize) {
      cv.style.width = width + 'px';
      cv.style.height = height + 'px';
      cv.style.marginTop = '0';
      cv.style.marginLeft = '0';
      fittedGameSize = size;
    }
    const dpr = Number(globalThis.devicePixelRatio || 1);
    const backing = calculateGameCanvasBackingSize(width, height, dpr, GAME_W, GAME_H);
    if (cv.width !== backing.width) cv.width = backing.width;
    if (cv.height !== backing.height) cv.height = backing.height;
    // All game coordinates remain in the fixed logical 960x540 world.
    // Only the backing bitmap is enlarged, so canvas text receives real pixels
    // while imageSmoothingEnabled=false continues to preserve crisp pixel art.
    if (state.ctx?.setTransform) state.ctx.setTransform(backing.scaleX, 0, 0, backing.scaleY, 0, 0);
    if (state.ctx) {
      state.ctx.imageSmoothingEnabled = false;
      try { state.ctx.textRendering = 'optimizeLegibility'; } catch { /* optional Canvas API */ }
      try { state.ctx.fontKerning = 'normal'; } catch { /* optional Canvas API */ }
    }
    state.gameCanvasBacking = backing;
  }

  const renderer = createGameRenderer({ state, CELL, GAME_W, GAME_H, dragonBossSprite, fitGameCanvas, isBossType: combat.isBossType });
  const drawGame = renderer.drawGame;
  const { possessGame, activateActorAbility } = combat;

  function startSession(testMode) {
    if (testMode) {
      editorStageBeforeTest = cloneStageDocument(state.stage);
      campaignIndexBeforeTest = state.campaignIndex;
    } else {
      editorStageBeforeTest = null;
      state.test = false;
      state.gameRunning = true;
    }
    try {
      initGameFromEditor();
    } catch (error) {
      state.test = false;
      state.gameRunning = false;
      audio.dispose();
      editorStageBeforeTest = null;
      msg(error.message);
      return false;
    }
    state.test = testMode;
    state.gameRunning = !testMode;
    wrap.classList.toggle('test-mode', testMode);
    wrap.classList.toggle('game-running', !testMode);
    if (testMode) document.body.classList.remove('settings-open', 'inspector-open');
    try { state.ctx = cv.getContext('2d'); } catch (error) { state.ctx = null; }
    if (!state.ctx) {
      state.test = false;
      state.gameRunning = false;
      audio.dispose();
      editorStageBeforeTest = null;
      wrap.classList.remove('test-mode', 'game-running');
      msg(testMode
        ? 'この環境ではテストプレイ用Canvasを利用できません。ステージ編集は引き続き利用できます。'
        : 'この環境ではゲーム画面を利用できません。');
      return false;
    }
    $('testBtn')?.classList.add('hidden');
    // The stop control belongs to the editor's test harness, never to a shipped game.
    if (testMode) $('stopTestBtn')?.classList.remove('hidden');
    else $('stopTestBtn')?.classList.add('hidden');
    $('touchControls')?.classList.remove('hidden');
    state.gameAccumulator = 0;
    state.gamePreviousTimestamp = null;
    state.gameShots = [];
    state.keys = {};
    audio.unlock();
    cv.setAttribute('tabindex', '0');
    cv.focus({ preventScroll: true });
    msg(testMode ? 'テストプレイ中：矢印キー / Space / E' : '← → 移動　Space ジャンプ／能力　E 憑依');
    fitGameCanvas();
    drawGame();
    if (gameFrameRequest !== null) cancelAnimationFrame(gameFrameRequest);
    gameFrameRequest = requestAnimationFrame(gameLoop);
    return true;
  }

  function beginTest() {
    if (state.test) return;
    startSession(true);
  }

  function beginGame() {
    if (state.gameRunning) return;
    startSession(false);
  }

  function restartCampaign() {
    if (!state.campaignStages?.length) return false;
    state.campaignIndex = 0;
    state.stage = state.campaignStages[0];
    state.gameRunning = true;
    state.test = false;
    state.keys = {};
    state.gameAccumulator = 0;
    state.gamePreviousTimestamp = null;
    try {
      initGameFromEditor();
    } catch (error) {
      msg(`再スタートできませんでした：${error.message}`);
      return false;
    }
    const restart = $('restartBtn');
    restart?.classList.add('hidden');
    document.title = String(state.projectSettings?.gameTitle || 'ゲーム').trim() || 'ゲーム';
    msg('← → 移動　Space ジャンプ／能力　E 憑依');
    fitGameCanvas();
    drawGame();
    if (gameFrameRequest === null) gameFrameRequest = requestAnimationFrame(gameLoop);
    return true;
  }

  function endTest() {
    state.test = false;
    state.gameRunning = false;
    if (gameFrameRequest !== null) {
      cancelAnimationFrame(gameFrameRequest);
      gameFrameRequest = null;
    }
    state.keys = {};
    state.gamePlayer = null;
    state.gamePossessed = null;
    state.gameDialogue = null;
    // Returning to the editor ends the entire gameplay audio session. Do not
    // leave a BGM fade, a crossfading track, or a delayed sound alive.
    audio.dispose();
    wrap.classList.remove('test-mode', 'game-running');
    $('testBtn')?.classList.remove('hidden');
    $('stopTestBtn')?.classList.add('hidden');
    $('touchControls')?.classList.add('hidden');
    state.gameAccumulator = 0;
    state.gamePreviousTimestamp = null;
    if (editorStageBeforeTest) {
      restoreEditorStage(editorStageBeforeTest, campaignIndexBeforeTest);
      editorStageBeforeTest = null;
    }
    msg('編集モードに戻りました');
    draw();
  }

  const GAME_STEP = 1000 / 60;
  const GAME_MAX_ELAPSED = 100;
  const INPUT_CODE_BY_KEY = { ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ' ': 'Space', Space: 'Space', e: 'KeyE', E: 'KeyE' };

  function gameLoop(timestamp = performance.now()) {
    if (!isGameActive()) {
      state.gamePreviousTimestamp = null;
      state.gameAccumulator = 0;
      gameFrameRequest = null;
      return;
    }
    if (state.gamePreviousTimestamp === null) state.gamePreviousTimestamp = timestamp;
    const elapsed = Math.min(Math.max(0, timestamp - state.gamePreviousTimestamp), GAME_MAX_ELAPSED);
    state.gamePreviousTimestamp = timestamp;
    state.gameAccumulator += elapsed;
    while (state.gameAccumulator >= GAME_STEP) {
      simulation.updateGame();
      state.gameAccumulator -= GAME_STEP;
    }
    drawGame();
    const restart = $('restartBtn');
    if (restart) restart.classList.toggle('hidden', !state.gameCampaignComplete);
    gameFrameRequest = requestAnimationFrame(gameLoop);
  }

function setInputState(e, pressed) { const code = INPUT_CODE_BY_KEY[e.key] || e.code;
  if (pressed && isGameActive()) audio.unlock();
  if (pressed && isGameActive() && state.gameDialogue?.active && ['Space', 'Enter', 'ArrowRight'].includes(code)) { e.preventDefault(); advanceDialogue(); return; } if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code))
    e.preventDefault(); if (pressed) {
    if (!state.keys[code] && isGameActive() && code === 'KeyE')
        possessGame();
    if (!state.keys[code] && isGameActive() && code === 'Space' && state.gamePlayer) {
        const action = getActorAbility(state.gameActorAbilities, state.gamePlayer.form).spaceAction;
        if (action === 'repel') activateActorAbility();
        else if (action === 'jump') state.gamePlayer.jumpBuffer = 8;
    }
    state.keys[code] = true;
}
else
    state.keys[code] = false; }

function pressTestKey(key) { audio.unlock(); if (state.gameDialogue?.active) { if (key === 'Space' || key === 'ArrowRight') advanceDialogue(); return; } if (key === 'KeyE') {
    possessGame();
    return;
} if (key === 'Space' && !state.keys[key] && state.gamePlayer) {
    const action = getActorAbility(state.gameActorAbilities, state.gamePlayer.form).spaceAction;
    if (action === 'repel') activateActorAbility();
    else if (action === 'jump') state.gamePlayer.jumpBuffer = 8;
} state.keys[key] = true; }

  cv.addEventListener('pointerdown', () => { if (isGameActive() && state.gameDialogue?.active) advanceDialogue(); });
  if ($('testBtn')) $('testBtn').onclick = beginTest;
  if ($('stopTestBtn')) $('stopTestBtn').onclick = endTest;
  if ($('restartBtn')) $('restartBtn').onclick = restartCampaign;
  cv.addEventListener('contextlost', event => {
    if (isGameActive()) { event.preventDefault(); msg('描画を復旧しています…'); }
  });
  cv.addEventListener('contextrestored', () => { if (state.test) refreshEditorView(false); else if (state.gameRunning) drawGame(); });
  document.addEventListener('keydown', event => setInputState(event, true), { capture: true });
  document.addEventListener('keyup', event => setInputState(event, false), { capture: true });
  window.addEventListener('blur', () => { state.keys = {}; });
  document.querySelectorAll('.touch-controls button').forEach(button => {
    const key = button.dataset.key;
    const down = event => { event.preventDefault(); pressTestKey(key); };
    const up = event => { event.preventDefault(); state.keys[key] = false; };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointerleave', up);
    button.addEventListener('pointercancel', up);
  });

  return {
    initGameFromEditor, fitGameCanvas, beginTest, beginGame, endTest, restartCampaign,
    updateGame: simulation.updateGame, drawGame, gameLoop,
    setInputState, pressTestKey
  };
}
