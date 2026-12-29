// Physiological linear-RGB Color Vision Deficiency (Machado, Oliveira & Fernandes 2009),
// 3-ring non-recoverable eccentric foveation, sunlight glare, cataract haze, and soft-keyboard occlusion.

/* ---------- Linear RGB helpers ---------- */
export function srgbToLinear(c8) {
  const c = c8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(lin) {
  const clamped = Math.max(0, Math.min(1, lin));
  const v = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(255, v * 255)));
}

// Machado, Oliveira & Fernandes (2009) IEEE TVCG full dichromacy (severity = 1.0) matrices in linear RGB.
const CVD_FULL = {
  protanopia: [
    0.152286, 1.052583, -0.204868,
    0.114503, 0.786281, 0.099216,
    -0.003882, -0.048116, 1.051998,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968,
    0.280085, 0.672501, 0.047413,
    -0.011820, 0.042940, 0.968881,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779,
    -0.078411, 0.930809, 0.147602,
    0.004733, 0.691367, 0.303900,
  ],
  achromatopsia: [
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
  ],
};

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function cvdMatrix(type, severity = 1.0) {
  const full = CVD_FULL[String(type || '').toLowerCase()];
  if (!full) return IDENTITY;
  const t = Math.max(0, Math.min(1, Number(severity ?? 1.0)));
  return full.map((v, i) => +(IDENTITY[i] * (1 - t) + v * t).toFixed(6));
}

/**
 * Applies physiological Machado (2009) CVD transform in-place over an RGBA pixel buffer in linear RGB.
 */
export function applyCvdRgba(rgba, type, severity = 1.0) {
  const m = cvdMatrix(type, severity);
  if (m === IDENTITY) return rgba;
  const lutIn = new Float32Array(256);
  for (let i = 0; i < 256; i++) lutIn[i] = srgbToLinear(i);

  for (let i = 0; i < rgba.length; i += 4) {
    const r = lutIn[rgba[i]];
    const g = lutIn[rgba[i + 1]];
    const b = lutIn[rgba[i + 2]];
    rgba[i] = linearToSrgb(m[0] * r + m[1] * g + m[2] * b);
    rgba[i + 1] = linearToSrgb(m[3] * r + m[4] * g + m[5] * b);
    rgba[i + 2] = linearToSrgb(m[6] * r + m[7] * g + m[8] * b);
  }
  return rgba;
}

/**
 * Applies bright-sunlight veiling glare (I' = 0.72*I + 0.28 + diagonal specular wash).
 */
export function applyGlareRgba(rgba, width, height) {
  for (let y = 0; y < height; y++) {
    const ny = y / Math.max(1, height);
    for (let x = 0; x < width; x++) {
      const nx = x / Math.max(1, width);
      const spec = Math.max(0, 1 - Math.abs(nx - ny * 0.85 - 0.1) * 2.4) * 32;
      const idx = (y * width + x) * 4;
      rgba[idx] = Math.min(255, Math.round(rgba[idx] * 0.72 + 71 + spec));
      rgba[idx + 1] = Math.min(255, Math.round(rgba[idx + 1] * 0.72 + 71 + spec));
      rgba[idx + 2] = Math.min(255, Math.round(rgba[idx + 2] * 0.72 + 71 + spec));
    }
  }
  return rgba;
}

/**
 * Applies cataract haze (contrast compression + warm yellowing tint).
 */
export function applyCataractRgba(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = Math.min(255, Math.round(rgba[i] * 0.78 + 46));
    rgba[i + 1] = Math.min(255, Math.round(rgba[i + 1] * 0.74 + 40));
    rgba[i + 2] = Math.min(255, Math.round(rgba[i + 2] * 0.56 + 24));
  }
  return rgba;
}

/**
 * Non-recoverable 3-ring eccentric foveation on an RGBA buffer:
 *  - Fovea (d <= 1): crisp native pixels
 *  - Parafovea (1 < d <= 2.1): 5px box-blurred + slight contrast attenuation (blocks small OCR)
 *  - Periphery (d > 2.1): 7x coarse block-downsampled + averaged (information-theoretically unreadable)
 */
export function applyFoveationRgba(rgba, width, height, spots = [[0.35, 0.25, 0.16, 0.18]]) {
  const out = new Uint8ClampedArray(rgba);
  const block = Math.max(6, Math.round(Math.min(width, height) / 90));

  // Precompute coarse peripheral grid (block-averaged so small body text cannot be reconstructed by any VLM).
  const gw = Math.ceil(width / block);
  const gh = Math.ceil(height / block);
  const coarse = new Uint8ClampedArray(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let r = 0, g = 0, b = 0, c = 0;
      const y0 = gy * block, y1 = Math.min(height, y0 + block);
      const x0 = gx * block, x1 = Math.min(width, x0 + block);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4;
          r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; c++;
        }
      }
      const ci = (gy * gw + gx) * 3;
      coarse[ci] = Math.round(r / c);
      coarse[ci + 1] = Math.round(g / c);
      coarse[ci + 2] = Math.round(b / c);
    }
  }

  for (let y = 0; y < height; y++) {
    const ny = y / height;
    const gy = Math.min(gh - 1, (y / block) | 0);
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      let bestD = Infinity;
      for (const [sx, sy, rx, ry] of spots) {
        const d = Math.hypot((nx - sx) / rx, (ny - sy) / ry);
        if (d < bestD) bestD = d;
      }
      if (bestD <= 0.85) continue; // sharp fovea

      const i = (y * width + x) * 4;
      const gx = Math.min(gw - 1, (x / block) | 0);
      const ci = (gy * gw + gx) * 3;
      if (bestD >= 2.0) {
        // Non-recoverable periphery.
        out[i] = coarse[ci];
        out[i + 1] = coarse[ci + 1];
        out[i + 2] = coarse[ci + 2];
      } else {
        // Smooth blend across parafovea (0.85 .. 2.0).
        const alpha = (bestD - 0.85) / 1.15;
        out[i] = Math.round(rgba[i] * (1 - alpha) + coarse[ci] * alpha);
        out[i + 1] = Math.round(rgba[i + 1] * (1 - alpha) + coarse[ci + 1] * alpha);
        out[i + 2] = Math.round(rgba[i + 2] * (1 - alpha) + coarse[ci + 2] * alpha);
      }
    }
  }
  return out;
}

/**
 * Renders a realistic bottom-42% mobile virtual keyboard occlusion block onto an RGBA buffer
 * so web phone visitors experience covered CTAs and sticky-footer traps.
 */
export function applySoftKeyboardOverlayRgba(rgba, width, height) {
  const top = Math.round(height * 0.58);
  const out = new Uint8ClampedArray(rgba);
  for (let y = top; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const isBorder = y <= top + 2;
      // Subtle grid hinting at key rows.
      const row = Math.floor(((y - top) / (height - top)) * 4);
      const col = Math.floor((x / width) * 10);
      const keyPad = ((y - top) % Math.max(8, Math.floor((height - top) / 4))) > 5 && (x % Math.max(8, Math.floor(width / 10))) > 4;
      const shade = isBorder ? 170 : (row < 4 && col < 10 && keyPad) ? 248 : 210;
      out[i] = shade;
      out[i + 1] = shade;
      out[i + 2] = shade + (isBorder ? 0 : 3);
      out[i + 3] = 255;
    }
  }
  return { rgba: out, imeRect: [0, top, width, height - top] };
}
