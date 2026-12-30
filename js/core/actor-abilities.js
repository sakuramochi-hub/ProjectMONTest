/**
 * Declarative character ability presets. Gameplay code reads these profiles instead
 * of checking a character's object/type name for special behavior.
 */
export const ACTOR_ABILITY_PRESETS = Object.freeze({
  standard: Object.freeze({
    movementMode: 'ground', moveSpeed: 7, jumpVelocity: -11.5, spaceAction: 'jump',
    phaseTag: null, phaseFlightInside: false, projectileImmunityTags: [],
    flightAutoFire: null, stomp: { canStompFlying: false, bounceVelocity: -9, blockedBounceVelocity: -8, armoredDamage: 0 },
    repel: null, description: '通常移動・ジャンプ'
  }),
  highJump: Object.freeze({
    movementMode: 'ground', moveSpeed: 6, jumpVelocity: -20.25, spaceAction: 'jump',
    phaseTag: null, phaseFlightInside: false, projectileImmunityTags: [], flightAutoFire: null,
    stomp: { canStompFlying: true, bounceVelocity: -15, blockedBounceVelocity: -12, armoredDamage: 1 },
    repel: null, description: '高くジャンプできる'
  }),
  phase: Object.freeze({
    movementMode: 'phase', moveSpeed: 7.6, jumpVelocity: -11.5, spaceAction: 'jump',
    phaseTag: 'phaseable:wisp', phaseFlightInside: true, projectileImmunityTags: ['projectile:stone'], flightAutoFire: null,
    stomp: { canStompFlying: false, bounceVelocity: -9, blockedBounceVelocity: -8, armoredDamage: 0 },
    repel: null, description: '指定地形をすり抜け、内部で自由飛行'
  }),
  flight: Object.freeze({
    movementMode: 'flight', moveSpeed: 7, jumpVelocity: -11.5, spaceAction: 'lockFacing',
    // Freely flying actors may descend to the floor without triggering the pit reset.
    // Explicit hazard tiles still damage them through the normal hazard system.
    fallZoneImmune: true,
    phaseTag: null, phaseFlightInside: false, projectileImmunityTags: [],
    flightAutoFire: { intervalFrames: 30, speed: 8, spreadRadians: [-0.785398, 0, 0.785398], radius: 8, life: 150 },
    stomp: { canStompFlying: false, bounceVelocity: -9, blockedBounceVelocity: -8, armoredDamage: 0 },
    repel: null, description: '方向キーで自由飛行・Spaceで向きを固定'
  }),
  repel: Object.freeze({
    movementMode: 'ground', moveSpeed: 4.6, jumpVelocity: -11.5, spaceAction: 'repel',
    phaseTag: null, phaseFlightInside: false, projectileImmunityTags: [], flightAutoFire: null,
    stomp: { canStompFlying: false, bounceVelocity: -9, blockedBounceVelocity: -8, armoredDamage: 0 },
    repel: {
      cooldownFrames: 28, activeFrames: 9, invulnerabilityFrames: 8,
      radiusCells: 3, reflectableTag: 'reflectable', projectileReflectTag: 'projectile:reflectable', reflectedSpeed: 8,
      reflectedLife: 100, reflectedMaxDistanceCells: 10, removeReflectableSurface: true,
      pushEnemies: true, enemyForwardCells: 2, enemyVerticalRange: 58
    },
    description: '周囲の反射可能な攻撃・地形を跳ね返す'
  })
});

/**
 * Default assignments are project data, not branches in gameplay code.
 * Every actor can be reassigned to any preset in the project studio.
 */
export const DEFAULT_ACTOR_ABILITY_ASSIGNMENTS = Object.freeze({
  player: Object.freeze({ preset: 'standard' }),
  beetle: Object.freeze({ preset: 'highJump' }),
  mage: Object.freeze({ preset: 'repel' }),
  wisp: Object.freeze({ preset: 'phase' }),
  bird: Object.freeze({ preset: 'flight' })
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function mergeProfile(base, overrides) {
  const result = { ...clone(base), ...(overrides && typeof overrides === 'object' ? overrides : {}) };
  for (const key of ['stomp', 'repel', 'flightAutoFire']) {
    if (base[key] && overrides?.[key] && typeof overrides[key] === 'object') {
      result[key] = { ...clone(base[key]), ...clone(overrides[key]) };
    }
  }
  if (Array.isArray(overrides?.projectileImmunityTags)) result.projectileImmunityTags = [...new Set(overrides.projectileImmunityTags.map(String))];
  return result;
}

export function normalizeActorAbilities(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const normalized = {};
  for (const [actorId, config] of Object.entries(source)) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) continue;
    const fallbackPreset = DEFAULT_ACTOR_ABILITY_ASSIGNMENTS[actorId]?.preset || 'standard';
    const preset = ACTOR_ABILITY_PRESETS[config.preset] ? config.preset : fallbackPreset;
    const overrides = config.overrides && typeof config.overrides === 'object' ? config.overrides : {};
    normalized[actorId] = { preset, overrides: clone(overrides) };
  }
  return normalized;
}

export function getActorAbility(actorAbilities, actorId) {
  const configActorId = actorId === 'human' ? 'player' : actorId;
  const config = actorAbilities?.[configActorId] || DEFAULT_ACTOR_ABILITY_ASSIGNMENTS[configActorId];
  const presetName = ACTOR_ABILITY_PRESETS[config?.preset] ? config.preset : 'standard';
  return mergeProfile(ACTOR_ABILITY_PRESETS[presetName] || ACTOR_ABILITY_PRESETS.standard, config?.overrides);
}

export function hasInteractionTag(target, tag) {
  if (!target || !tag) return false;
  const tags = Array.isArray(target.interactionTags) ? target.interactionTags : [];
  return tags.includes(tag);
}
