/** Utilities for exact-color sprite palette replacement. */


/** Extract the exact opaque RGB palette from image pixels, sorted by usage. */
export function extractSpritePaletteFromRgba(data) {
  if (!data || typeof data.length !== 'number' || data.length % 4 !== 0) {
    throw new TypeError('RGBA pixel data must contain four values per pixel');
  }
  const counts = new Map();
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) continue;
    const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({
      hex: `#${value.toString(16).padStart(6, '0')}`,
      count
    }))
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));
}

/** Read all non-transparent colors from an image without modifying the image. */
export function extractSpritePalette(image, documentRef = globalThis.document) {
  const width = Number(image?.naturalWidth || image?.width) || 0;
  const height = Number(image?.naturalHeight || image?.height) || 0;
  if (!image || !width || !height || !documentRef?.createElement) return [];
  const canvas = documentRef.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return [];
  try {
    context.drawImage(image, 0, 0);
    return extractSpritePaletteFromRgba(context.getImageData(0, 0, width, height).data);
  } catch (error) {
    console.warn('スプライトのパレットを取得できませんでした:', error);
    return [];
  }
}

export function normalizeHexColor(value, fallback = null) {
  const raw = String(value || '').trim();
  const match = raw.match(/^#?([0-9a-f]{6})$/i);
  return match ? `#${match[1].toLowerCase()}` : fallback;
}

export function normalizeSpritePalettes(input) {
  if (!Array.isArray(input)) return [];
  const ids = new Set();
  return input.slice(0, 100).flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object') return [];
    const id = String(raw.id || '').trim().slice(0, 100);
    if (!id || ids.has(id)) return [];
    ids.add(id);
    const usedSources = new Set();
    const replacements = (Array.isArray(raw.replacements) ? raw.replacements : [])
      .slice(0, 65536)
      .flatMap(pair => {
        const from = normalizeHexColor(pair?.from);
        const to = normalizeHexColor(pair?.to);
        if (!from || !to || usedSources.has(from)) return [];
        usedSources.add(from);
        return [{ from, to }];
      });
    return [{
      id,
      name: String(raw.name || `色替え ${index + 1}`).trim().slice(0, 40) || `色替え ${index + 1}`,
      replacements
    }];
  });
}

function colorToRgb(hex) {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const value = Number.parseInt(normalized.slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

/** Mutates and returns RGBA pixel data. Alpha and unmatched colors are untouched. */
export function recolorRgbaPixels(data, replacements) {
  if (!data || typeof data.length !== 'number' || data.length % 4 !== 0) {
    throw new TypeError('RGBA pixel data must contain four values per pixel');
  }
  const lookup = new Map();
  for (const pair of Array.isArray(replacements) ? replacements : []) {
    const from = colorToRgb(pair?.from);
    const to = colorToRgb(pair?.to);
    if (!from || !to) continue;
    lookup.set((from.r << 16) | (from.g << 8) | from.b, to);
  }
  if (!lookup.size) return data;
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) continue;
    const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
    const replacement = lookup.get(key);
    if (!replacement) continue;
    data[offset] = replacement.r;
    data[offset + 1] = replacement.g;
    data[offset + 2] = replacement.b;
  }
  return data;
}

/** Build a cached-ready canvas without modifying the source image. */
export function createSpritePaletteCanvas(image, replacements, documentRef = globalThis.document) {
  const width = Number(image?.naturalWidth || image?.width) || 0;
  const height = Number(image?.naturalHeight || image?.height) || 0;
  if (!image || !width || !height || !documentRef?.createElement) return null;
  const canvas = documentRef.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  try {
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height);
    recolorRgbaPixels(pixels.data, replacements);
    context.putImageData(pixels, 0, 0);
    return canvas;
  } catch (error) {
    console.warn('スプライトの色替えを生成できませんでした:', error);
    return null;
  }
}

export function getSpritePalette(palettes, paletteId) {
  if (!paletteId) return null;
  return (Array.isArray(palettes) ? palettes : []).find(palette => palette.id === paletteId) || null;
}

export function getSpritePaletteCacheKey(assetId, palette) {
  if (!assetId || !palette?.id) return '';
  return `${assetId}::${palette.id}::${JSON.stringify(palette.replacements || [])}`;
}
