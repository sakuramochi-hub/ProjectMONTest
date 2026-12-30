/** Helpers shared by the editor preview and in-game sprite renderer. */
export function resolveSpriteAnimationBinding(config, animationName) {
  if (!config || typeof config !== 'object') return null;
  const separate = config.animationAssets && typeof config.animationAssets === 'object'
    ? config.animationAssets[animationName]
    : null;
  if (separate && typeof separate.assetId === 'string' && separate.assetId) {
    return normalizeBinding(separate, config, 'separate');
  }

  // Legacy format: one image shared by all animations, with frame-index arrays.
  if (typeof config.assetId === 'string' && config.assetId) {
    const legacyFrames = config.animations?.[animationName];
    const fallbackFrames = config.animations?.idle;
    return normalizeBinding({
      assetId: config.assetId,
      frameWidth: config.frameWidth,
      frameHeight: config.frameHeight,
      frameRate: config.frameRate,
      frames: Array.isArray(legacyFrames) && legacyFrames.length ? legacyFrames : (Array.isArray(fallbackFrames) && fallbackFrames.length ? fallbackFrames : [0])
    }, config, 'legacy');
  }

  // If an animation file has not been assigned yet, keep the idle image visible.
  const idle = config.animationAssets?.idle;
  if (idle && typeof idle.assetId === 'string' && idle.assetId) {
    return normalizeBinding(idle, config, 'idle-fallback');
  }
  return null;
}

function normalizeBinding(binding, config, source) {
  const frames = Array.isArray(binding.frames)
    ? binding.frames.map(Number).filter(frame => Number.isInteger(frame) && frame >= 0)
    : [];
  return {
    assetId: binding.assetId,
    frameWidth: Math.max(1, Math.round(Number(binding.frameWidth) || Number(config.frameWidth) || 40)),
    frameHeight: Math.max(1, Math.round(Number(binding.frameHeight) || Number(config.frameHeight) || 46)),
    frameRate: Math.max(1, Math.min(30, Number(binding.frameRate) || Number(config.frameRate) || 8)),
    frames,
    source
  };
}


/**
 * Return the shared world-space size for a sprite frame.
 * One source pixel equals one game pixel at scale 1. This is deliberately
 * independent of the actor hitbox, so small collision boxes cannot shrink art.
 */
export function calculateSpriteDrawSize(frameWidth, frameHeight, displayScale = 1) {
  const sourceWidth = Math.max(1, Number(frameWidth) || 1);
  const sourceHeight = Math.max(1, Number(frameHeight) || 1);
  const scale = Math.max(0.1, Math.min(8, Number(displayScale) || 1));
  return { width: sourceWidth * scale, height: sourceHeight * scale, scale };
}

/**
 * Calculate one common sprite rectangle for every actor (player, enemies and
 * bosses). The actor box supplies only the bottom-center anchor; its size is
 * never used to stretch or shrink the image. Use displayScale to tune a
 * character's art size without changing its physics hitbox.
 */
export function calculateSpriteDisplayRect(x, y, actorWidth, actorHeight, frameWidth, frameHeight, displayScale = 1) {
  const boxX = Number(x) || 0;
  const boxY = Number(y) || 0;
  const boxWidth = Math.max(0, Number(actorWidth) || 0);
  const boxHeight = Math.max(0, Number(actorHeight) || 0);
  const size = calculateSpriteDrawSize(frameWidth, frameHeight, displayScale);
  return {
    x: boxX + (boxWidth - size.width) / 2,
    y: boxY + boxHeight - size.height,
    width: size.width,
    height: size.height
  };
}

/** Empty frame lists mean "use every complete cell in row-major order". */
export function resolveSpriteFrameSequence(binding, imageWidth, imageHeight) {
  if (Array.isArray(binding?.frames) && binding.frames.length) return binding.frames.slice();
  const fw = Math.max(1, Number(binding?.frameWidth) || 1);
  const fh = Math.max(1, Number(binding?.frameHeight) || 1);
  const columns = Math.max(0, Math.floor(Number(imageWidth) / fw));
  const rows = Math.max(0, Math.floor(Number(imageHeight) / fh));
  const count = columns * rows;
  return Array.from({ length: count || 1 }, (_, index) => index);
}

export function inferSpriteAnimationName(vx, vy, onGround, previousAnimation = null) {
  // Grounded movement selects Idle/Walk. While airborne, use the vertical
  // velocity sign rather than a dead zone around zero: that dead zone caused
  // one or more Idle frames at the jump apex before Fall began.
  if (onGround) return Math.abs(Number(vx) || 0) > .35 ? 'walk' : 'idle';

  const verticalVelocity = Number(vy) || 0;
  if (verticalVelocity < 0) return 'jump';
  if (verticalVelocity > 0) return 'fall';

  // At the exact apex, preserve the jump arc by switching directly to Fall
  // when the last displayed airborne animation was Jump. Neutral hovering
  // actors that were already Idle remain Idle.
  if (previousAnimation === 'jump' || previousAnimation === 'fall') return 'fall';
  return 'idle';
}
