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
