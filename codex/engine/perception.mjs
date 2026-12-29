// Physiological linear-RGB Color Vision Deficiency (Machado, Oliveira & Fernandes 2009),
// 3-ring non-recoverable eccentric foveation, sunlight glare, cataract haze, and soft-keyboard occlusion.
// Optimized with precomputed sRGB/linear LUTs, squared-distance foveation, and zero-subprocess downsampling.

/* ---------- Precomputed Linear RGB LUTs (eliminates millions of Math.pow calls per frame) ---------- */
export function srgbToLinear(c8) {
  const c = c8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(lin) {
  const clamped = Math.max(0, Math.min(1, lin));
  const v = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(255, v * 255)));
}

const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) SRGB_TO_LIN[i] = srgbToLinear(i);

const LIN_LUT_SIZE = 4096;
const LIN_LUT_MAX = LIN_LUT_SIZE - 1;
const LIN_TO_SRGB = new Uint8Array(LIN_LUT_SIZE);
for (let i = 0; i < LIN_LUT_SIZE; i++) LIN_TO_SRGB[i] = linearToSrgb(i / LIN_LUT_MAX);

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
  const m0 = m[0], m1 = m[1], m2 = m[2];
  const m3 = m[3], m4 = m[4], m5 = m[5];
  const m6 = m[6], m7 = m[7], m8 = m[8];
  const len = rgba.length;

  for (let i = 0; i < len; i += 4) {
    const r = SRGB_TO_LIN[rgba[i]];
    const g = SRGB_TO_LIN[rgba[i + 1]];
    const b = SRGB_TO_LIN[rgba[i + 2]];
    let nr = m0 * r + m1 * g + m2 * b;
    let ng = m3 * r + m4 * g + m5 * b;
    let nb = m6 * r + m7 * g + m8 * b;
    if (nr < 0) nr = 0; else if (nr > 1) nr = 1;
    if (ng < 0) ng = 0; else if (ng > 1) ng = 1;
    if (nb < 0) nb = 0; else if (nb > 1) nb = 1;
    rgba[i] = LIN_TO_SRGB[(nr * LIN_LUT_MAX + 0.5) | 0];
    rgba[i + 1] = LIN_TO_SRGB[(ng * LIN_LUT_MAX + 0.5) | 0];
    rgba[i + 2] = LIN_TO_SRGB[(nb * LIN_LUT_MAX + 0.5) | 0];
  }
  return rgba;
}

/**
 * Applies bright-sunlight veiling glare (I' = 0.72*I + 0.28 + diagonal specular wash).
 */
export function applyGlareRgba(rgba, width, height) {
  const invW = 1 / Math.max(1, width);
  const invH = 1 / Math.max(1, height);
  for (let y = 0; y < height; y++) {
    const yTerm = y * invH * 0.85 + 0.1;
    let idx = y * width * 4;
    for (let x = 0; x < width; x++) {
      const d = Math.abs(x * invW - yTerm) * 2.4;
      const bias = 71 + (d < 1 ? (1 - d) * 32 : 0);
      const r = (rgba[idx] * 0.72 + bias) | 0;
      const g = (rgba[idx + 1] * 0.72 + bias) | 0;
      const b = (rgba[idx + 2] * 0.72 + bias) | 0;
      rgba[idx] = r > 255 ? 255 : r;
      rgba[idx + 1] = g > 255 ? 255 : g;
      rgba[idx + 2] = b > 255 ? 255 : b;
      idx += 4;
    }
  }
  return rgba;
}

/**
 * Applies cataract haze (contrast compression + warm yellowing tint).
 */
export function applyCataractRgba(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    const r = (rgba[i] * 0.78 + 46) | 0;
    const g = (rgba[i + 1] * 0.74 + 40) | 0;
    const b = (rgba[i + 2] * 0.56 + 24) | 0;
    rgba[i] = r > 255 ? 255 : r;
    rgba[i + 1] = g > 255 ? 255 : g;
    rgba[i + 2] = b > 255 ? 255 : b;
  }
  return rgba;
}

/**
 * Fast pure-JS RGBA downsampler (sub-1ms for 1280x800 -> 160x100) avoiding redundant ffmpeg decodes.
 */
export function downsampleRgba(rgba, width, height, targetWidth = 160) {
  if (width <= targetWidth) return { rgba, width, height };
  const outW = targetWidth;
  const outH = Math.max(1, Math.round((height * targetWidth) / width));
  const out = new Uint8ClampedArray(outW * outH * 4);
  const scaleX = width / outW;
  const scaleY = height / outH;
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(height - 1, (y * scaleY) | 0);
    const srcRow = sy * width * 4;
    let di = y * outW * 4;
    for (let x = 0; x < outW; x++) {
      const si = srcRow + (((x * scaleX) | 0) << 2);
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = 255;
      di += 4;
    }
  }
  return { rgba: out, width: outW, height: outH };
}

/**
 * Non-recoverable 3-ring eccentric foveation on an RGBA buffer:
 *  - Fovea (d <= 0.85): crisp native pixels (squared-distance fast path, zero sqrt!)
 *  - Parafovea (0.85 < d < 2.0): smooth blend to coarse block grid (blocks small OCR)
 *  - Periphery (d >= 2.0): coarse block-averaged grid (information-theoretically unreadable)
 */
export function applyFoveationRgba(rgba, width, height, spots = [[0.35, 0.25, 0.16, 0.18]]) {
  const out = new Uint8ClampedArray(rgba);
  const block = Math.max(6, Math.round(Math.min(width, height) / 90));
  const gw = Math.ceil(width / block);
  const gh = Math.ceil(height / block);
  const coarse = new Uint8Array(gw * gh * 3);

  for (let gy = 0; gy < gh; gy++) {
    const y0 = gy * block;
    const y1 = Math.min(height, y0 + block);
    for (let gx = 0; gx < gw; gx++) {
      let r = 0, g = 0, b = 0, c = 0;
      const x0 = gx * block;
      const x1 = Math.min(width, x0 + block);
      for (let y = y0; y < y1; y++) {
        let i = (y * width + x0) * 4;
        for (let x = x0; x < x1; x++) {
          r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; c++;
          i += 4;
        }
      }
      const ci = (gy * gw + gx) * 3;
      coarse[ci] = (r / c + 0.5) | 0;
      coarse[ci + 1] = (g / c + 0.5) | 0;
      coarse[ci + 2] = (b / c + 0.5) | 0;
    }
  }

  const invW = 1 / width;
  const invH = 1 / height;
  const invBlock = 1 / block;
  const nSpots = spots.length;
  const sx = new Float32Array(nSpots);
  const sy = new Float32Array(nSpots);
  const irx = new Float32Array(nSpots);
  const iry = new Float32Array(nSpots);
  const dy2Arr = new Float32Array(nSpots);
  for (let k = 0; k < nSpots; k++) {
    sx[k] = spots[k][0];
    sy[k] = spots[k][1];
    irx[k] = 1 / spots[k][2];
    iry[k] = 1 / spots[k][3];
  }

  const FOVEA_SQ = 0.85 * 0.85; // 0.7225
  const PERIPH_SQ = 4.0;        // 2.0^2
  const INV_RING = 256 / 1.15;

  for (let y = 0; y < height; y++) {
    const ny = y * invH;
    const gyRow = Math.min(gh - 1, (y * invBlock) | 0) * gw;
    for (let k = 0; k < nSpots; k++) {
      const dy = (ny - sy[k]) * iry[k];
      dy2Arr[k] = dy * dy;
    }

    let i = y * width * 4;
    for (let x = 0; x < width; x++) {
      const nx = x * invW;
      let bestD2 = 1e9;
      for (let k = 0; k < nSpots; k++) {
        const dx = (nx - sx[k]) * irx[k];
        const d2 = dx * dx + dy2Arr[k];
        if (d2 < bestD2) bestD2 = d2;
      }

      if (bestD2 > FOVEA_SQ) {
        const ci = (gyRow + Math.min(gw - 1, (x * invBlock) | 0)) * 3;
        if (bestD2 >= PERIPH_SQ) {
          out[i] = coarse[ci];
          out[i + 1] = coarse[ci + 1];
          out[i + 2] = coarse[ci + 2];
        } else {
          const a = ((Math.sqrt(bestD2) - 0.85) * INV_RING) | 0;
          const ia = 256 - a;
          out[i] = (rgba[i] * ia + coarse[ci] * a) >> 8;
          out[i + 1] = (rgba[i + 1] * ia + coarse[ci + 1] * a) >> 8;
          out[i + 2] = (rgba[i + 2] * ia + coarse[ci + 2] * a) >> 8;
        }
      }
      i += 4;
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
  const rowH = Math.max(8, Math.floor((height - top) / 4));
  const colW = Math.max(8, Math.floor(width / 10));
  for (let y = top; y < height; y++) {
    const isBorder = y <= top + 2;
    const isKeyY = ((y - top) % rowH) > 5;
    let i = y * width * 4;
    for (let x = 0; x < width; x++) {
      const shade = isBorder ? 170 : (isKeyY && (x % colW) > 4) ? 248 : 210;
      out[i] = shade;
      out[i + 1] = shade;
      out[i + 2] = shade + (isBorder ? 0 : 3);
      out[i + 3] = 255;
      i += 4;
    }
  }
  return { rgba: out, imeRect: [0, top, width, height - top] };
}
