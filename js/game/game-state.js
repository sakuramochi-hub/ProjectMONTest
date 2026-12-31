/** Shared runtime-state predicates for editor test play and exported games. */
export function isGameplayActive(state) {
  return Boolean(state && (state.test === true || state.gameRunning === true));
}

/** Fit the fixed internal game canvas into a viewport without changing its aspect ratio. */
export function calculateGameViewportSize(availableWidth, availableHeight, gameWidth = 960, gameHeight = 540) {
  const width = Math.max(1, Number(availableWidth) || 1);
  const height = Math.max(1, Number(availableHeight) || 1);
  const internalWidth = Math.max(1, Number(gameWidth) || 960);
  const internalHeight = Math.max(1, Number(gameHeight) || 540);
  const scale = Math.min(width / internalWidth, height / internalHeight);
  return { width: internalWidth * scale, height: internalHeight * scale, scale };
}


/**
 * Choose a high-DPI backing bitmap while keeping gameplay coordinates unchanged.
 * The pixel budget prevents very large displays from allocating an excessive canvas.
 */
export function calculateGameCanvasBackingSize(
  displayWidth, displayHeight, devicePixelRatio = 1, gameWidth = 960, gameHeight = 540,
  maxPixels = 16_777_216
) {
  const cssWidth = Math.max(1, Number(displayWidth) || 1);
  const cssHeight = Math.max(1, Number(displayHeight) || 1);
  const logicalWidth = Math.max(1, Number(gameWidth) || 960);
  const logicalHeight = Math.max(1, Number(gameHeight) || 540);
  const requestedRatio = Math.max(1, Math.min(2, Number(devicePixelRatio) || 1));
  const safePixelBudget = Math.max(1, Number(maxPixels) || 16_777_216);
  const budgetRatio = Math.sqrt(safePixelBudget / (cssWidth * cssHeight));
  const rasterRatio = Math.min(requestedRatio, budgetRatio);
  const width = Math.max(1, Math.round(cssWidth * rasterRatio));
  const height = Math.max(1, Math.round(cssHeight * rasterRatio));
  return {
    width,
    height,
    scaleX: width / logicalWidth,
    scaleY: height / logicalHeight,
    pixelRatio: rasterRatio
  };
}
