import { getObjectSpec } from './object-catalog.js';

/** Shared object-art settings and layout helpers. Gameplay dimensions are never changed here. */
export const OBJECT_GRAPHIC_FITS = Object.freeze(['native', 'contain', 'cover', 'tile']);

/** Convert the pre-R8.4 'stretch' setting to the new intrinsic-size mode. */
export function normalizeObjectGraphicFit(value, fallback = 'native') {
  if (value === 'stretch') return 'native';
  return OBJECT_GRAPHIC_FITS.includes(value) ? value : fallback;
}

export function normalizeObjectGraphics(source, assetIds = null) {
  const result = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) return result;
  for (const [type, raw] of Object.entries(source)) {
    if (!type || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const assetId = typeof raw.assetId === 'string' ? raw.assetId.trim().slice(0, 100) : '';
    if (!assetId || (assetIds && !assetIds.has(assetId))) continue;
    const fit = normalizeObjectGraphicFit(raw.fit);
    const scaleValue = Number(raw.scale);
    const scale = Math.max(0.1, Math.min(8, Number.isFinite(scaleValue) && scaleValue > 0 ? scaleValue : 1));
    result[type.slice(0, 80)] = {
      assetId,
      fit,
      scale,
      ...(raw.flipWithFacing === true ? { flipWithFacing: true } : {})
    };
  }
  return result;
}

/**
 * Resolve the image source and display settings independently.
 * An instance may keep the shared image while overriding only its fit/scale/flip.
 */
export function resolveObjectGraphic(projectSettings, type, instance = null) {
  const defaults = projectSettings?.objectGraphics?.[type] || null;
  const instanceAssetId = typeof instance?.graphicAssetId === 'string' && instance.graphicAssetId.trim()
    ? instance.graphicAssetId.trim() : null;
  const assetId = instanceAssetId || defaults?.assetId || null;
  if (!assetId) return null;

  const defaultFit = normalizeObjectGraphicFit(defaults?.fit);
  const fit = normalizeObjectGraphicFit(instance?.graphicFit, defaultFit);
  const rawScale = Number(instance?.graphicScale ?? defaults?.scale ?? 1);
  const flipWithFacing = typeof instance?.graphicFlipWithFacing === 'boolean'
    ? instance.graphicFlipWithFacing : defaults?.flipWithFacing === true;
  const scale = Math.max(0.1, Math.min(8, Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1));

  const anchor = instance?.graphicAnchor || getObjectSpec(type)?.graphicAnchor || null;
  return {
    ...(defaults || {}),
    assetId,
    fit,
    scale,
    flipWithFacing,
    ...(anchor ? { anchor } : {})
  };
}

/**
 * Calculate artwork from the source image's intrinsic pixel dimensions. The object's
 * gameplay rectangle is only an anchor for native mode; it is not a sizing constraint.
 * contain/cover/tile deliberately use that rectangle as a viewport.
 */
export function calculateObjectGraphicLayout(imageWidth, imageHeight, x, y, width, height, config = {}) {
  const iw = Math.max(1, Number(imageWidth) || 1);
  const ih = Math.max(1, Number(imageHeight) || 1);
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const scaleValue = Number(config.scale);
  const scale = Math.max(0.1, Math.min(8, Number.isFinite(scaleValue) && scaleValue > 0 ? scaleValue : 1));
  const fit = normalizeObjectGraphicFit(config.fit);

  const anchor = config.anchor === 'bottom-center' ? 'bottom-center' : 'center';
  if (fit === 'tile') {
    const tileWidth = Math.max(1, iw * scale);
    const tileHeight = Math.max(1, ih * scale);
    return {
      fit, anchor, clip: true, viewportX: x, viewportY: y, viewportWidth: w, viewportHeight: h,
      x, y, width: w, height: h, tileWidth, tileHeight,
      tileOriginY: anchor === 'bottom-center' ? y + h - tileHeight : y
    };
  }

  let drawWidth;
  let drawHeight;
  if (fit === 'native') {
    // 1.0 means exactly the source image's pixel dimensions in game-world units.
    drawWidth = iw * scale;
    drawHeight = ih * scale;
  } else {
    const baseRatio = fit === 'contain'
      ? Math.min(w / iw, h / ih)
      : Math.max(w / iw, h / ih);
    drawWidth = iw * baseRatio * scale;
    drawHeight = ih * baseRatio * scale;
  }

  return {
    fit,
    anchor,
    clip: fit === 'cover',
    viewportX: x, viewportY: y, viewportWidth: w, viewportHeight: h,
    x: x + (w - drawWidth) / 2,
    y: anchor === 'bottom-center' ? y + h - drawHeight : y + (h - drawHeight) / 2,
    width: drawWidth,
    height: drawHeight
  };
}

/** Draw one configured image without mutating its source or the target's hitbox. */
export function drawImageInObjectRect(ctx, image, x, y, width, height, config = {}, facing = 1) {
  if (!ctx || !image || !image.complete || !(image.naturalWidth || image.width) || !(image.naturalHeight || image.height)) return false;
  const iw = image.naturalWidth || image.width;
  const ih = image.naturalHeight || image.height;
  const layout = calculateObjectGraphicLayout(iw, ih, x, y, width, height, config);
  const flip = config.flipWithFacing === true && Number(facing) < 0;

  ctx.save();
  if (layout.clip) {
    ctx.beginPath();
    ctx.rect(layout.viewportX, layout.viewportY, layout.viewportWidth, layout.viewportHeight);
    ctx.clip();
  }
  if (flip) {
    ctx.translate(x + Math.max(1, Number(width) || 1) / 2, 0);
    ctx.scale(-1, 1);
    ctx.translate(-(x + Math.max(1, Number(width) || 1) / 2), 0);
  }

  if (layout.fit === 'tile') {
    const firstY = layout.tileOriginY ?? y;
    const minY = y - layout.tileHeight;
    const maxY = y + layout.viewportHeight;
    const stepY = layout.anchor === 'bottom-center' ? -layout.tileHeight : layout.tileHeight;
    for (let ty = firstY; stepY < 0 ? ty > minY : ty < maxY; ty += stepY) {
      for (let tx = x; tx < x + layout.viewportWidth; tx += layout.tileWidth) {
        ctx.drawImage(image, tx, ty, layout.tileWidth, layout.tileHeight);
      }
    }
  } else {
    ctx.drawImage(image, layout.x, layout.y, layout.width, layout.height);
  }
  ctx.restore();
  return true;
}
