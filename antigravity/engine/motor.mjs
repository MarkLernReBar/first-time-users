// Motor kinematics: Fitts's Law target-width dispersion, thumb-reach variance, and 4-8 Hz tremor trajectories.

function gaussianRandom() {
  // Box-Muller transform for true 2D Gaussian dispersion.
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Computes Fitts's Law Index of Difficulty: ID = log2(1 + D / W).
 */
export function fittsIndexOfDifficulty(distancePx, targetWidthPx) {
  const d = Math.max(1, Number(distancePx || 1));
  const w = Math.max(8, Number(targetWidthPx || 44));
  return +Math.log2(1 + d / w).toFixed(3);
}

/**
 * Mobile one-handed thumb-reach zone penalty (bottom-center easy = 1.0, top corners stretched = 1.65).
 */
export function thumbReachFactor(x, y, vw, vh) {
  const nx = Math.max(0, Math.min(1, x / Math.max(1, vw)));
  const ny = Math.max(0, Math.min(1, y / Math.max(1, vh)));
  // Natural right-thumb arc centered near (0.65, 0.78).
  const arcDist = Math.hypot((nx - 0.65) * 1.1, (ny - 0.78) * 1.3);
  return +(1.0 + Math.min(0.8, arcDist * 0.75)).toFixed(3);
}

/**
 * Computes realistic landing point and movement duration based on hand profile and target geometry.
 */
export function computeMotorAction({
  x,
  y,
  prevX = null,
  prevY = null,
  targetWidth = 44,
  targetHeight = 44,
  viewportW = 1280,
  viewportH = 800,
  isMobile = false,
  hand = 'steady',
} = {}) {
  const startX = prevX ?? viewportW / 2;
  const startY = prevY ?? viewportH / 2;
  const dist = Math.hypot(x - startX, y - startY);
  const minDim = Math.max(10, Math.min(targetWidth || 44, targetHeight || 44));
  const id = fittsIndexOfDifficulty(dist, minDim);
  const movementMs = Math.round(80 + 95 * id);

  if (hand === 'steady') {
    return { x, y, movementMs, id, trajectory: [[x, y]], smallTarget: isMobile && minDim < 44 };
  }

  if (hand === 'hurried') {
    // Endpoint sigma scales inversely with target width and increases in stretched mobile thumb zones.
    const reach = isMobile ? thumbReachFactor(x, y, viewportW, viewportH) : 1.0;
    const baseSigma = (isMobile ? 6.5 : 4.0) * reach;
    const widthPenalty = minDim < 32 ? 1.45 : minDim < 44 ? 1.15 : 0.85;
    const sigma = baseSigma * widthPenalty;
    const lx = Math.max(1, Math.min(viewportW - 2, x + gaussianRandom() * sigma));
    const ly = Math.max(1, Math.min(viewportH - 2, y + gaussianRandom() * sigma));
    return {
      x: +lx.toFixed(1),
      y: +ly.toFixed(1),
      movementMs: Math.round(movementMs * 0.7),
      id,
      sigma: +sigma.toFixed(2),
      trajectory: [[+lx.toFixed(1), +ly.toFixed(1)]],
      smallTarget: minDim < (isMobile ? 44 : 28),
    };
  }

  if (hand === 'tremor') {
    // 4-8 Hz sinusoidal tremor path + endpoint scatter (exposes brittle hover menus and tiny drag handles).
    const steps = 10;
    const freqHz = 5.5;
    const amp = isMobile ? 7.5 : 5.5;
    const trajectory = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const bx = startX + (x - startX) * t;
      const by = startY + (y - startY) * t;
      const phase = 2 * Math.PI * freqHz * (t * (movementMs / 1000));
      const tx = Math.max(1, Math.min(viewportW - 2, bx + Math.sin(phase) * amp));
      const ty = Math.max(1, Math.min(viewportH - 2, by + Math.cos(phase * 1.15) * amp));
      trajectory.push([+tx.toFixed(1), +ty.toFixed(1)]);
    }
    const end = trajectory.at(-1);
    return {
      x: end[0],
      y: end[1],
      movementMs: Math.round(movementMs * 1.35),
      id,
      trajectory,
      smallTarget: minDim < 44,
    };
  }

  return { x, y, movementMs, id, trajectory: [[x, y]], smallTarget: false };
}
