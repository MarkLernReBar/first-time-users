// Fast local UI visual saliency + F-pattern + banner-blindness + Inhibition of Return (IOR)
// + optional UMSI++ ONNX model hook when installed in ~/.user-stage/models/umsi.onnx.
import fs from 'node:fs';
import path from 'node:path';
import { homeDir } from './migrate.mjs';

/**
 * Computes UI saliency fixations over a downsampled RGB/RGBA buffer (e.g. 160x100).
 * Combines local luminance/chromatic contrast, high-contrast edge density (headings/CTAs),
 * top-left F-pattern reading prior, banner-blindness suppression, and Gaussian IOR over prior looks.
 */
export function predictFixations({
  rgba,
  width,
  height,
  channels = 4,
  priorFixations = [],
  habitAnchors = [],
  count = 3,
} = {}) {
  if (!rgba || !width || !height) {
    return [{ x: 0.35, y: 0.25, score: 1 }];
  }

  const N = width * height;
  const lum = new Float32Array(N);
  const sat = new Float32Array(N);
  let lumSum = 0;

  for (let i = 0; i < N; i++) {
    const r = rgba[i * channels] / 255;
    const g = rgba[i * channels + 1] / 255;
    const b = rgba[i * channels + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    lum[i] = l;
    sat[i] = mx > 0 ? (mx - mn) / mx : 0;
    lumSum += l;
  }
  const meanLum = lumSum / N;

  const map = new Float32Array(N);
  for (let y = 1; y < height - 1; y++) {
    const ny = y / height;
    for (let x = 1; x < width - 1; x++) {
      const nx = x / width;
      const idx = y * width + x;

      // Local edge + luminance contrast (text headings & buttons pop strongly).
      const gx = Math.abs(lum[idx + 1] - lum[idx - 1]);
      const gy = Math.abs(lum[idx + width] - lum[idx - width]);
      const edge = gx + gy;
      const globalContrast = Math.abs(lum[idx] - meanLum);
      const colorPop = sat[idx] * 0.65;

      // F-pattern reading prior (upper-left to mid-center).
      const fPrior = Math.exp(-((nx - 0.28) ** 2 / 0.22 + (ny - 0.26) ** 2 / 0.16));

      // Banner blindness: damp thin promo bars at very top (<6%) and far-right rail (>84%).
      let bannerFactor = 1.0;
      if (ny < 0.055) bannerFactor *= 0.45;
      if (nx > 0.85 && ny > 0.15 && ny < 0.85) bannerFactor *= 0.6;

      // Power-user spatial habit anchors boost learned coordinates.
      let habitBoost = 0;
      for (const a of habitAnchors) {
        const ax = a[0] > 1 ? a[0] / 1280 : a[0];
        const ay = a[1] > 1 ? a[1] / 800 : a[1];
        habitBoost += 0.9 * Math.exp(-((nx - ax) ** 2 + (ny - ay) ** 2) / 0.02);
      }

      map[idx] = ((edge * 1.8 + globalContrast * 0.7 + colorPop) * (0.55 + 0.75 * fPrior) + habitBoost) * bannerFactor;
    }
  }

  // Apply Inhibition of Return (IOR) over already-inspected fixation spots.
  const applyIOR = (fx, fy, radius = 0.14) => {
    const r2 = radius * radius;
    for (let y = 0; y < height; y++) {
      const ny = y / height;
      for (let x = 0; x < width; x++) {
        const nx = x / width;
        const d2 = (nx - fx) ** 2 + (ny - fy) ** 2;
        if (d2 < r2 * 4) {
          map[y * width + x] *= 1 - 0.88 * Math.exp(-d2 / (2 * r2));
        }
      }
    }
  };

  for (const p of priorFixations) {
    const fx = Array.isArray(p) ? p[0] : p.x;
    const fy = Array.isArray(p) ? p[1] : p.y;
    if (fx != null && fy != null) applyIOR(fx, fy, 0.13);
  }

  const fixations = [];
  for (let k = 0; k < count; k++) {
    // 5x5 windowed peak search avoids locking onto single-pixel noise.
    let bestScore = -1, bestX = Math.floor(width * 0.35), bestY = Math.floor(height * 0.25);
    for (let y = 2; y < height - 2; y += 2) {
      for (let x = 2; x < width - 2; x += 2) {
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            sum += map[(y + dy) * width + (x + dx)];
          }
        }
        if (sum > bestScore) {
          bestScore = sum;
          bestX = x;
          bestY = y;
        }
      }
    }
    const fx = +(bestX / width).toFixed(3);
    const fy = +(bestY / height).toFixed(3);
    fixations.push({ x: fx, y: fy, score: +(bestScore / 25).toFixed(4) });
    applyIOR(fx, fy, 0.16);
  }

  return fixations;
}

export function hasNeuralSaliencyModel(home = homeDir()) {
  return fs.existsSync(path.join(home, 'models', 'umsi.onnx'));
}
