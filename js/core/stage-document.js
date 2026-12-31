import { getObjectDimensions, isKnownObjectType } from './object-catalog.js';
import { normalizeActorAbilities } from './actor-abilities.js';
import { normalizeObjectGraphicFit } from './object-graphics.js';

export const STAGE_FORMAT = 'possession-runner-level';
export const STAGE_VERSION = 1;

const DEFAULT_HERO_ASSET_ID = 'builtin-hero-traveler';
const DEFAULT_HERO_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAABcCAYAAADpn75PAAAFV0lEQVR42u2dT2gTQRjFv9UWA4p6UBBSC2nEKiiNf3oo1BJF0JOIeBBFilS8ieBVUQQ9CaJ4K0oRKXgQkd4EKUWEHlqlRUUrxoDakxctCpUe1kPdbRI3yW46O/Nm834gNEmLL++bb2Z2s9knQgghhBBCCCEaccL8Uroj53auXZCdbesCX3/z7af/88xcq8x+nnJoLf0LQwsLTEz6F2kAlgoh0aF/DQ7AzrUL4p4/t7Ru3x2s+buzLDD9i3MJnplrDTSOBaZ/sQ3AL6OvRURkfnwaflpHKzD9UzgDztw7Uy7s7BCEabYUmP4l8CjYhgLTv2BWqBBcKZrQv1hnwPcvpsoeb+/Lycitc9J5dgjuHJtX3CMXB2E00b+IA3B06p2Tnmt1PTHb+3LQXYVWYPqnaAZcaNtQ9bUdh28aM8yWAtO/BgZguiPn1vudt5MT8uh6/t+jvCsisu/kbYcFDudfMzdIqBlw9fGD8vvxc0jTbGiQsP4tasz770eHRtP+RVqCq3XBkjgzIDcIyjKL6l+kAfhy7H7g899ePoQusOkGqecfio8m/As1AL3u6M0P1DWxdGrXfcSJ2iCN+IfUIHH61xJFWG9+QNbPf/jv9fV7u/0OWnoTY9AF1tkg9fzzC21Rg6jyLxEfxaE3SFhOXB4rey/N4F/Nj+Kyp/pdIQ1D/2KaAd9OTpRvXvd2+xtYnZ2bPdXv2nB5E/3TtARfPbTK//nasz9NX2D6F8MA/JHaJiITAc+JHD22WUREnj75ygLTP/0zIIJxNhe4Gf0LNQCRly0bCkz/ljEAUz1dIrJ4qbZ3CN7WexrKGOQC0z+NS7CJfZUNBaZ/igZgmE7JZrJSKBYg7z5g8siS/ikYgNlMtuxxoVgIfJ4Fpn9KBmBh+IGT7si5q48ftGIJQyuwTf6lerpkfnw60MM4/Qv1rTjUa+0Kww+c+fFpWZneCF1cG/wz5WHdJdibapEvLUe+GDWMf/1bvpc9nhSREdF3tU6pf5VarhQtOgpGLTA6k5/mjPvneahbS6QBGNipRfMdbLu+kSJOM+jW0qKiU012cBL0oZxyCdKR7si5cTZwi4ruQOlgW/U18xaBt6olNam1t+atjgkhhBBCCCGEEEIIIYTAk4i0TOqzV98K9iAxSaLSMqnPPn2JSMukPnv1JSItk/rs1ZeYtEzqs1NfYtIyqc9OfTwKJkZJfFom9WHrS2RaJvXZoy8RaZnUZ68+a9Myi19elX1Zpjc/EEpf5d9l2vdom3FQ0zJN6lOSlolOadiel/qj8x549TzUHab4a/SOG+VIN0jfrk0Z//U1By44sQ1AEey0R7J8rAkrRE17rKcPJayQ+pY5ANHTHtHTPNHDFE3oi3R/wKTc7V0npfu/KP4lYe+tbAZETHvMtO9xKotUTVtp2N4SY4KSlokSphjWP5UnppXeH9BU2iOJhnfU2ugs6x01q2hgpmUS/CW4EvQwwFr6EKB/MS3BusMAZz9POfvvL55U/XhjCE4fun+pni5pP7BbTPoX+WoYL7gu6Lmjxzb7gXYm+JHaBq2P/sU8A6KmUFIfrr6mSss0BbJ/3qX4sAchNoYBIunbeumMv8eifzEvwYgbe+rD1lfzRGLpecCw35YyEQYY5YQq9WHVN1FpmdRnn76ap2FsCQOs1439W76X/TuS0fthP2qcAUJ9Q82AyGGAlQOtFC8KCyUpCRWT9Y2UllmtwChUG2i2JhTpnJ1NXf6lJCsOhWoDjYk+uCjJikNIo+Qgi28LAxFWWO0/M5ExywLr3cLEWV8lJ6K5x8ItsIo6xllfLluaaGSTz20FIYQQQghJIn8Bz/2zInaSFlgAAAAASUVORK5CYII=';
const DEFAULT_STAGE_METADATA = {
  assets: [{ id: DEFAULT_HERO_ASSET_ID, name: 'default-hero.png', type: 'image', category: 'sprite', mime: 'image/png', width: 160, height: 92, dataUrl: DEFAULT_HERO_DATA_URL }],
  actorAbilities: {},
  sprites: {
    player: { assetId: DEFAULT_HERO_ASSET_ID, frameWidth: 40, frameHeight: 46, frameRate: 7, animations: { idle: [0, 1], walk: [2, 3, 4], jump: [5], fall: [6], damage: [7] } }
  },
  tilemap: { tilesetId: null, tileWidth: 40, tileHeight: 40, tileProperties: {}, layers: [{ id: 'ground', name: '地形', depth: 'ground', visible: true, cells: [] }] },
  settings: {
    background: { assetId: null, fit: 'cover', scrollX: 0.18, scrollY: 0, mode: 'overlay', color: '#08111f' },
    audio: { bgmAssetId: null, bgmByContext: { opening: null, bossRoom: null, clear: null, ending: null }, bgmVolume: 0.65, seVolume: 0.8, masterVolume: 0.8, events: {} },
    scenes: { opening: [], clear: [], ending: [] }
  }
};

function cloneJson(value, fallback) {
  try { return value == null ? fallback : JSON.parse(JSON.stringify(value)); }
  catch { return JSON.parse(JSON.stringify(fallback)); }
}

function normalizeMetadata(raw) {
  const metadata = cloneJson(raw || {}, {});
  const assets = Array.isArray(metadata.assets) ? metadata.assets : DEFAULT_STAGE_METADATA.assets;
  const cleanAssets = assets.filter(asset => asset && typeof asset === 'object' && typeof asset.id === 'string'
    && (typeof asset.dataUrl === 'string' || (asset.type === 'audio' && (asset.storage === 'indexeddb' || asset.storage === 'bundle' || asset.bundlePath))))
    .map(asset => ({
      ...asset,
      id: asset.id.slice(0, 100),
      name: String(asset.name || 'asset').slice(0, 120),
      type: asset.type === 'audio' ? 'audio' : 'image',
      ...(asset.type === 'audio' ? { category: asset.category === 'se' ? 'se' : 'bgm' } : {})
    }));
  const sprites = metadata.sprites && typeof metadata.sprites === 'object' && !Array.isArray(metadata.sprites) ? metadata.sprites : DEFAULT_STAGE_METADATA.sprites;
  const cleanSprites = {};
  for (const [key, config] of Object.entries(sprites)) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) continue;
    const fw = Math.max(1, Math.min(2048, Math.round(Number(config.frameWidth) || 40)));
    const fh = Math.max(1, Math.min(2048, Math.round(Number(config.frameHeight) || 46)));
    const animationAssets = {};
    if (config.animationAssets && typeof config.animationAssets === 'object' && !Array.isArray(config.animationAssets)) {
      for (const [animationName, rawBinding] of Object.entries(config.animationAssets)) {
        if (!rawBinding || typeof rawBinding !== 'object' || typeof rawBinding.assetId !== 'string' || !rawBinding.assetId) continue;
        const frames = Array.isArray(rawBinding.frames)
          ? rawBinding.frames.map(Number).filter(frame => Number.isInteger(frame) && frame >= 0).slice(0, 256)
          : [];
        animationAssets[animationName.slice(0, 40)] = {
          assetId: rawBinding.assetId.slice(0, 100),
          frameWidth: Math.max(1, Math.min(2048, Math.round(Number(rawBinding.frameWidth) || fw))),
          frameHeight: Math.max(1, Math.min(2048, Math.round(Number(rawBinding.frameHeight) || fh))),
          frameRate: Math.max(1, Math.min(30, Number(rawBinding.frameRate) || Number(config.frameRate) || 8)),
          frames
        };
      }
    }
    cleanSprites[key.slice(0, 80)] = { ...config, frameWidth: fw, frameHeight: fh, frameRate: Math.max(1, Math.min(30, Number(config.frameRate) || 8)), animations: config.animations && typeof config.animations === 'object' ? config.animations : {}, animationAssets };
  }
  const sourceTilemap = metadata.tilemap && typeof metadata.tilemap === 'object' ? metadata.tilemap : {};
  const sourceLayers = Array.isArray(sourceTilemap.layers) ? sourceTilemap.layers : DEFAULT_STAGE_METADATA.tilemap.layers;
  const layers = sourceLayers.slice(0, 16).map((layer, index) => ({
    id: String(layer?.id || `layer-${index + 1}`).slice(0, 80),
    name: String(layer?.name || `レイヤー${index + 1}`).slice(0, 60),
    visible: layer?.visible !== false,
    depth: ['background', 'ground', 'foreground'].includes(layer?.depth) ? layer.depth : 'ground',
    cells: (Array.isArray(layer?.cells) ? layer.cells : []).slice(0, 20000).filter(cell => cell && Number.isInteger(Number(cell.x)) && Number.isInteger(Number(cell.y)) && Number.isInteger(Number(cell.index)) && Number(cell.x) >= 0 && Number(cell.y) >= 0 && Number(cell.index) >= 0).map(cell => { const collision = ['solid', 'top', 'wisp', 'none'].includes(cell.collision) ? cell.collision : (cell.solid === false ? 'none' : 'solid'); return { x: Number(cell.x), y: Number(cell.y), index: Number(cell.index), collision, solid: collision !== 'none', hazard: cell.hazard === true, ...(Array.isArray(cell.interactionTags) && cell.interactionTags.length ? { interactionTags: [...new Set(cell.interactionTags.map(String).filter(Boolean))].slice(0, 24) } : {}) }; })
  }));
  if (!layers.length) layers.push({ ...DEFAULT_STAGE_METADATA.tilemap.layers[0], cells: [] });
  // Collision and hazard belong to a tileset tile definition, not each placed cell.
  // Keep the legacy per-cell fields for backwards compatibility, but prefer this map.
  const sourceTileProperties = sourceTilemap.tileProperties && typeof sourceTilemap.tileProperties === 'object' && !Array.isArray(sourceTilemap.tileProperties)
    ? sourceTilemap.tileProperties : {};
  const tileProperties = {};
  for (const [rawIndex, rawProperties] of Object.entries(sourceTileProperties)) {
    const index = Number(rawIndex);
    if (!Number.isInteger(index) || index < 0 || index > 100000 || !rawProperties || typeof rawProperties !== 'object') continue;
    const collision = ['solid', 'top', 'wisp', 'none'].includes(rawProperties.collision) ? rawProperties.collision : 'solid';
    const interactionTags = Array.isArray(rawProperties.interactionTags) ? [...new Set(rawProperties.interactionTags.map(String).filter(Boolean))].slice(0, 24) : [];
    tileProperties[String(index)] = { collision, hazard: rawProperties.hazard === true, ...(Array.isArray(rawProperties.interactionTags) ? { interactionTags } : {}) };
  }
  const sourceSettings = metadata.settings && typeof metadata.settings === 'object' ? metadata.settings : {};
  const background = { ...DEFAULT_STAGE_METADATA.settings.background, ...(sourceSettings.background || {}) };
  const audio = { ...DEFAULT_STAGE_METADATA.settings.audio, ...(sourceSettings.audio || {}) };
  audio.bgmVolume = Math.max(0, Math.min(1, Number(audio.bgmVolume) || 0));
  audio.seVolume = Math.max(0, Math.min(1, Number(audio.seVolume) || 0));
  audio.masterVolume = Math.max(0, Math.min(1, Number(audio.masterVolume) || 0));
  audio.events = audio.events && typeof audio.events === 'object' ? audio.events : {};
  const bgmByContext = audio.bgmByContext && typeof audio.bgmByContext === 'object' ? audio.bgmByContext : {};
  audio.bgmByContext = Object.fromEntries(['opening', 'bossRoom', 'clear', 'ending'].map(name => [name, typeof bgmByContext[name] === 'string' ? bgmByContext[name] : null]));
  const scenesSource = sourceSettings.scenes && typeof sourceSettings.scenes === 'object' ? sourceSettings.scenes : {};
  const scenes = {};
  for (const name of ['opening', 'clear', 'ending']) {
    scenes[name] = (Array.isArray(scenesSource[name]) ? scenesSource[name] : []).slice(0, 200).map(line => ({
      speaker: String(line?.speaker || '').slice(0, 40),
      text: String(line?.text || '').slice(0, 2000),
      portraitAssetId: line?.portraitAssetId ? String(line.portraitAssetId) : null
    })).filter(line => line.text.trim());
  }
  return {
    assets: cleanAssets,
    sprites: cleanSprites,
    actorAbilities: normalizeActorAbilities(metadata.actorAbilities),
    tilemap: { tilesetId: sourceTilemap.tilesetId ? String(sourceTilemap.tilesetId) : null, tileWidth: Math.max(1, Math.min(512, Math.round(Number(sourceTilemap.tileWidth) || 40))), tileHeight: Math.max(1, Math.min(512, Math.round(Number(sourceTilemap.tileHeight) || 40))), tileProperties, layers },
    settings: { background, audio, scenes }
  };
}
export const STAGE_HEIGHT = 14;
export const MIN_STAGE_WIDTH = 30;
export const MAX_STAGE_WIDTH = 150;

export function cloneStageDocument(stage) {
  return {
    format: stage.format,
    version: stage.version,
    name: stage.name,
    width: stage.width,
    height: stage.height,
    objects: stage.objects.map(object => ({ ...object })),
    ...cloneJson({ assets: stage.assets, sprites: stage.sprites, actorAbilities: stage.actorAbilities, tilemap: stage.tilemap, settings: stage.settings }, DEFAULT_STAGE_METADATA)
  };
}

/**
 * Parse and normalize a stage document without silently discarding objects.
 * Coordinates remain grid-aligned and legacy v1 files keep their original shape.
 */
export function createStageDocument(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('ステージJSONのルートはオブジェクトである必要があります');
  }
  if (raw.format !== STAGE_FORMAT) {
    throw new Error(`ステージ形式が違います: ${String(raw.format ?? '(未指定)')}`);
  }

  const version = raw.version == null ? STAGE_VERSION : Number(raw.version);
  if (!Number.isInteger(version) || version !== STAGE_VERSION) {
    throw new Error(`未対応のステージバージョンです: ${String(raw.version)}`);
  }

  const widthValue = raw.width == null ? 150 : Number(raw.width);
  if (!Number.isFinite(widthValue)) throw new Error('ステージ幅が数値ではありません');
  const width = Math.max(MIN_STAGE_WIDTH, Math.min(MAX_STAGE_WIDTH, Math.round(widthValue)));

  const height = raw.height == null ? STAGE_HEIGHT : Number(raw.height);
  if (height !== STAGE_HEIGHT) {
    throw new Error(`ステージ高さは${STAGE_HEIGHT}マスに固定されています`);
  }
  if (!Array.isArray(raw.objects)) throw new Error('objectsが配列ではありません');

  const ids = new Set();
  const objects = raw.objects.map((source, index) => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      throw new Error(`${index + 1}番目のパーツがオブジェクトではありません`);
    }
    if (!isKnownObjectType(source.type)) {
      throw new Error(`${index + 1}番目のパーツの種類が未対応です: ${String(source.type)}`);
    }

    const fallbackId = index + 1;
    const idValue = source.id == null ? fallbackId : Number(source.id);
    const id = Number.isSafeInteger(idValue) && idValue > 0 ? idValue : fallbackId;
    if (ids.has(id)) throw new Error(`パーツIDが重複しています: ${id}`);
    ids.add(id);

    const readGridValue = (value, fallback, field) => {
      const number = value == null ? fallback : Number(value);
      if (!Number.isFinite(number)) throw new Error(`${id}番の${field}が数値ではありません`);
      return Math.round(number);
    };

    const provisional = {
      id,
      type: source.type,
      x: readGridValue(source.x, 0, 'X座標'),
      y: readGridValue(source.y, 0, 'Y座標'),
      w: readGridValue(source.w, 1, '横幅'),
      h: readGridValue(source.h, 1, '高さ'),
      ...(Array.isArray(source.interactionTags)
        ? { interactionTags: [...new Set(source.interactionTags.map(String).map(tag => tag.trim()).filter(Boolean))].slice(0, 24) }
        : {}),
      ...(typeof source.spritePaletteId === 'string' && source.spritePaletteId.trim()
        ? { spritePaletteId: source.spritePaletteId.trim().slice(0, 100) }
        : {}),
      ...(typeof source.graphicAssetId === 'string' && source.graphicAssetId.trim()
        ? { graphicAssetId: source.graphicAssetId.trim().slice(0, 100) }
        : {}),
      ...(typeof source.graphicFit === 'string' && ['stretch', 'native', 'contain', 'cover', 'tile'].includes(source.graphicFit)
        ? { graphicFit: normalizeObjectGraphicFit(source.graphicFit) }
        : {}),
      ...(Number.isFinite(Number(source.graphicScale)) && Number(source.graphicScale) > 0
        ? { graphicScale: Math.max(0.1, Math.min(8, Number(source.graphicScale))) }
        : {}),
      ...(typeof source.graphicFlipWithFacing === 'boolean' ? { graphicFlipWithFacing: source.graphicFlipWithFacing } : {})
    };
    const dimensions = getObjectDimensions(provisional);
    provisional.w = dimensions.w;
    provisional.h = dimensions.h;

    if (provisional.w > width || provisional.h > STAGE_HEIGHT) {
      throw new Error(`${id}番のパーツがステージより大きくなっています`);
    }
    provisional.x = Math.max(0, Math.min(width - provisional.w, provisional.x));
    provisional.y = Math.max(0, Math.min(STAGE_HEIGHT - provisional.h, provisional.y));
    return provisional;
  });

  const name = String(raw.name ?? '無題のステージ').trim().slice(0, 40) || '無題のステージ';
  return { format: STAGE_FORMAT, version: STAGE_VERSION, name, width, height: STAGE_HEIGHT, objects, ...normalizeMetadata(raw) };
}

export function createBlankStage(name = '無題のステージ', width = 150) {
  return createStageDocument({
    format: STAGE_FORMAT,
    version: STAGE_VERSION,
    name,
    width,
    height: STAGE_HEIGHT,
    objects: [],
    ...cloneJson(DEFAULT_STAGE_METADATA, {})
  });
}
