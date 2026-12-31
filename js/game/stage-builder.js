import { ENEMY_TYPES, getObjectSpec } from '../core/object-catalog.js';
import { normalizeActorAbilities } from '../core/actor-abilities.js';
import { resolveSpriteAnimationBinding, calculateSpriteDrawSize } from '../core/sprite-animation.js';

function createRuntimeEnemy(object, cell, worldWidth, spriteConfigs = {}) {
  const profile = getObjectSpec(object.type)?.runtime;
  if (!profile || !ENEMY_TYPES.includes(object.type)) return null;

  const tileX = object.x * cell;
  const tileY = object.y * cell;
  const offset = profile.spawnOffset ?? { x: 3, y: 2 };
  let x = tileX + offset.x;
  let y = tileY + offset.y;
  let w = Number(profile.w) || 1;
  let h = Number(profile.h) || 1;
  let playerCollision = profile.playerCollision ? {
    ...profile.playerCollision,
    side: profile.playerCollision.side ? { ...profile.playerCollision.side } : null,
    top: profile.playerCollision.top ? { ...profile.playerCollision.top } : null,
    hurt: profile.playerCollision.hurt ? { ...profile.playerCollision.hurt } : null
  } : null;

  // Boss art is also the boss's gameplay footprint. Match the runtime body to
  // the configured sprite frame and display scale, keeping its bottom-center
  // anchor fixed so changing art never moves the boss's feet or centerline.
  if (['boss', 'armorBoss', 'dragonBoss'].includes(object.type)) {
    const spriteConfig = spriteConfigs?.[object.type];
    const binding = resolveSpriteAnimationBinding(spriteConfig, 'idle')
      || ['walk', 'jump', 'fall'].map(name => resolveSpriteAnimationBinding(spriteConfig, name)).find(Boolean);
    if (binding) {
      const size = calculateSpriteDrawSize(binding.frameWidth, binding.frameHeight, spriteConfig.displayScale ?? 1);
      const baseWidth = w;
      const baseHeight = h;
      const scaleX = size.width / baseWidth;
      const scaleY = size.height / baseHeight;
      x += (baseWidth - size.width) / 2;
      y += baseHeight - size.height;
      w = size.width;
      h = size.height;
      if (playerCollision) {
        for (const key of ['side', 'top', 'hurt']) {
          const shape = playerCollision[key];
          if (!shape) continue;
          playerCollision[key] = {
            x: Number(shape.x || 0) * scaleX,
            y: Number(shape.y || 0) * scaleY,
            w: Number(shape.w || 0) * scaleX,
            h: Number(shape.h || 0) * scaleY
          };
        }
      }
    }
  }
  const stationary = profile.stationary === true;
  const range = stationary
    ? [tileX, tileX]
    : [Math.max(0, tileX - (profile.patrol ?? 70)), Math.min(worldWidth - 50, tileX + (profile.patrol ?? 70))];

  return {
    x,
    y,
    id: object.id,
    type: object.type,
    graphicAssetId: object.graphicAssetId || null,
    graphicFit: object.graphicFit || null,
    graphicScale: object.graphicScale ?? null, graphicFlipWithFacing: object.graphicFlipWithFacing ?? null,
    spritePaletteId: typeof object.spritePaletteId === 'string' ? object.spritePaletteId : null,
    playerCollision,
    w,
    h,
    dir: profile.dir,
    faceMovement: profile.faceMovement === true,
    // Patrol sprites inherit their starting orientation from the same direction
    // that drives their first movement tick, rather than a legacy static facing.
    facing: profile.faceMovement === true
      ? (Math.sign(Number(profile.dir)) || Math.sign(Number(profile.facing)) || 1)
      : profile.facing,
    range,
    alive: true,
    homeX: x,
    homeY: y,
    phase: 0,
    vx: 0,
    vy: 0,
    onGround: false,
    hp: profile.hp,
    maxHp: profile.hp,
    armorInvuln: 0,
    armorAttackTimer: 50,
    armorAttackPattern: 0,
    attackTimer: 0
  };
}

/** Convert the serializable editor document into the runtime's mutable world state. */
export function buildRuntimeStage(stage, cell = 40, projectSettings = null) {
  const objects = stage.objects;
  const byKind = kind => objects.filter(object => getObjectSpec(object.type)?.runtimeKind === kind);
  const start = byKind('start')[0];
  const goal = byKind('goal')[0];
  if (!start || !goal) {
    throw new Error('テストにはスタートとゴールが必要です');
  }

  // The editor canvas may end at the boss-room entrance, but the runtime room
  // needs its own playable space beyond the inner portal.
  let worldWidth = Math.max(1200, Math.min(6000, stage.width * cell));
  const platforms = byKind('platform')
    .map(object => Object.assign([object.x * cell, object.y * cell, object.w * cell, object.h * cell], { id: object.id, graphicAssetId: object.graphicAssetId || null, graphicFit: object.graphicFit || null, graphicScale: object.graphicScale ?? null, graphicFlipWithFacing: object.graphicFlipWithFacing ?? null }));
  const blocks = byKind('block')
    .map(object => ({
      x: object.x * cell,
      y: object.y * cell,
      w: object.w * cell,
      h: object.h * cell,
      id: object.id,
      type: object.type,
      graphicAssetId: object.graphicAssetId || null,
      graphicFit: object.graphicFit || null,
      graphicScale: object.graphicScale ?? null, graphicFlipWithFacing: object.graphicFlipWithFacing ?? null,
      interactionTags: [...new Set(Array.isArray(object.interactionTags) ? object.interactionTags : (getObjectSpec(object.type)?.defaultInteractionTags || []))],
      broken: false
    }));
  const pickups = byKind('pickup')
    .map(object => ({ id: object.id, type: object.type, graphicAssetId: object.graphicAssetId || null, graphicFit: object.graphicFit || null, graphicScale: object.graphicScale ?? null, graphicFlipWithFacing: object.graphicFlipWithFacing ?? null, x: object.x * cell + 5, y: object.y * cell + 5, w: 28, h: 28, alive: true }));
  const nurses = byKind('nurse')
    .map(object => ({ id: object.id, type: object.type, graphicAssetId: object.graphicAssetId || null, graphicFit: object.graphicFit || null, graphicScale: object.graphicScale ?? null, graphicFlipWithFacing: object.graphicFlipWithFacing ?? null, x: object.x * cell + 3, y: object.y * cell + 2, w: 38, h: 38, alive: true, used: false, phase: 0 }));
  const bossDoors = byKind('bossDoor')
    .map(object => ({ id: object.id, type: object.type, graphicAssetId: object.graphicAssetId || null, graphicFit: object.graphicFit || null, graphicScale: object.graphicScale ?? null, graphicFlipWithFacing: object.graphicFlipWithFacing ?? null, x: object.x * cell, y: object.y * cell, w: 2 * cell, h: 3 * cell, active: true }));
  const gameGoal = { id: goal.id, type: goal.type, graphicAssetId: goal.graphicAssetId || null, graphicFit: goal.graphicFit || null, graphicScale: goal.graphicScale ?? null, x: goal.x * cell, y: goal.y * cell, w: goal.w * cell, h: goal.h * cell };

  // Boss rooms are authored entirely by the level designer. Do not infer hidden
  // movement bounds from legacy bossWall columns: the visible room geometry is
  // already represented by platforms, blocks, and tilemap collisions.
  const bossBounds = null;

  const sprites = projectSettings?.sprites && Object.keys(projectSettings.sprites).length
    ? projectSettings.sprites
    : (stage.sprites || {});
  const enemies = byKind('enemy')
    .map(object => createRuntimeEnemy(object, cell, worldWidth, sprites))
    .filter(Boolean);
  const tilemap = stage.tilemap || {};
  const tileLayers = Array.isArray(tilemap.layers) ? tilemap.layers : [];
  const tilesetId = tilemap.tilesetId || projectSettings?.defaultTilesetId || null;
  const sharedTileSet = projectSettings?.tilesets?.[tilesetId] || null;
  const localTileProperties = tilemap.tileProperties && typeof tilemap.tileProperties === 'object' ? tilemap.tileProperties : {};
  const sharedTileProperties = sharedTileSet?.tileProperties && typeof sharedTileSet.tileProperties === 'object' ? sharedTileSet.tileProperties : {};
  const tileSourceWidth = Math.max(1, Number(sharedTileSet?.tileWidth || tilemap.tileWidth) || cell);
  const tileSourceHeight = Math.max(1, Number(sharedTileSet?.tileHeight || tilemap.tileHeight) || cell);
  const tileProperties = { ...localTileProperties };
  for (const [index, sharedDefinition] of Object.entries(sharedTileProperties)) {
    const localDefinition = localTileProperties[index] && typeof localTileProperties[index] === 'object' ? localTileProperties[index] : {};
    tileProperties[index] = {
      ...localDefinition,
      ...sharedDefinition,
      interactionTags: Array.isArray(sharedDefinition?.interactionTags)
        ? sharedDefinition.interactionTags
        : (Array.isArray(localDefinition.interactionTags) ? localDefinition.interactionTags : [])
    };
  }
  const tiles = tileLayers.filter(layer => layer.visible !== false).flatMap(layer => (layer.cells || []).map(tile => {
    const definition = tileProperties[String(tile.index)];
    // New documents use one definition per atlas index. Old documents still
    // retain per-cell values, which are used until that tile is edited once.
    const collision = definition
      ? (['solid', 'top', 'wisp', 'none'].includes(definition.collision) ? definition.collision : 'solid')
      : (tile.collision || (tile.solid === false ? 'none' : 'solid'));
    const hazard = definition ? definition.hazard === true : tile.hazard === true;
    const interactionTags = [...new Set([...(definition?.interactionTags || tile.interactionTags || []), ...(collision === 'wisp' ? ['phaseable:wisp'] : [])])];
    return {
      x: tile.x * cell, y: tile.y * cell, w: cell, h: cell,
      assetId: tilesetId, index: tile.index,
      tileSourceWidth, tileSourceHeight,
      solid: collision !== 'none', collision,
      wispPass: collision === 'wisp', hazard, interactionTags, depth: layer.depth || 'ground', layerId: layer.id
    };
  }));

  return {
    worldWidth,
    stageTitle: String(stage.name || '無題のステージ').slice(0, 40),
    platforms,
    blocks,
    decorations: [],
    pickups,
    nurses,
    enemies,
    start: {
      x: Math.max(0, Math.min(worldWidth - 30, start.x * cell + (start.w * cell - 30) / 2)),
      y: Math.max(0, (start.y + start.h) * cell - 46)
    },
    goal: gameGoal,
    bossDoors,
    bossBounds,
    tiles,
    assets: [...(projectSettings?.assets || []), ...(stage.assets || [])].filter((asset, index, all) => all.findIndex(item => item.id === asset.id) === index),
    sprites,
    objectGraphics: projectSettings?.objectGraphics || {},
    spritePalettes: Array.isArray(projectSettings?.spritePalettes) ? projectSettings.spritePalettes : [],
    actorAbilities: normalizeActorAbilities(projectSettings?.actorAbilities || stage.actorAbilities || {}),
    settings: stage.settings || {}
  };
}
