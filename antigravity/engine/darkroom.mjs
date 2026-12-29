// Native-first media & perceptual Darkroom (works across Web, CLI/TUI, Mobile, Desktop without requiring Chromium).
// Priority: sharp (if installed) -> ffmpeg raw RGBA bridge (installed on macOS/Linux) -> pure fallback.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { homeDir } from './migrate.mjs';
import { predictFixations } from './saliency.mjs';
import {
  applyCvdRgba,
  applyGlareRgba,
  applyCataractRgba,
  applyFoveationRgba,
  applySoftKeyboardOverlayRgba,
} from './perception.mjs';

let cachedSharp = undefined;
export function findSharp() {
  if (cachedSharp !== undefined) return cachedSharp;
  const roots = [path.join(homeDir(), 'x.js'), path.join(process.cwd(), 'x.js')];
  for (const r of roots) {
    try {
      cachedSharp = createRequire(r)('sharp');
      return cachedSharp;
    } catch {}
  }
  cachedSharp = null;
  return null;
}

let cachedFfmpeg = undefined;
export function findFfmpeg() {
  if (cachedFfmpeg !== undefined) return cachedFfmpeg;
  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(os.homedir(), '.local', 'bin', 'ffmpeg'),
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg',
    'ffmpeg',
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['-version'], { stdio: 'ignore' });
      cachedFfmpeg = bin;
      return bin;
    } catch {}
  }
  cachedFfmpeg = null;
  return null;
}

/**
 * Pure-JS zero-subprocess JPEG/PNG dimension parser (0.01ms) with ffmpeg stderr fallback.
 */
function readImageDims(b) {
  // PNG: 8-byte signature + IHDR chunk (width at 16..19, height at 20..23 big-endian).
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  // JPEG: scan SOF0..SOF3 / SOF5..SOF7 / SOF9..SOF11 / SOF13..SOF15 markers.
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      while (i < b.length && b[i] === 0xff) i++;
      if (i >= b.length) break;
      const marker = b[i++];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 2 > b.length) break;
      const len = b.readUInt16BE(i);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (i + 7 <= b.length) {
          return { height: b.readUInt16BE(i + 3), width: b.readUInt16BE(i + 5) };
        }
      }
      if (len < 2) break;
      i += len;
    }
  }
  return null;
}

/**
 * Decodes JPEG/PNG buffer -> { rgba: Uint8ClampedArray, width, height } via sharp or ffmpeg.
 */
export async function decodeImageRgba(buf, targetWidth = null) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'base64');
  const sharp = findSharp();
  if (sharp) {
    let pipe = sharp(b).ensureAlpha();
    if (targetWidth) pipe = pipe.resize({ width: targetWidth, withoutEnlargement: false });
    const { data, info } = await pipe.raw().toBuffer({ resolveWithObject: true });
    return { rgba: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height };
  }

  const ff = findFfmpeg();
  if (ff) {
    let dims = readImageDims(b);
    const tmp = path.join(os.tmpdir(), `us-dec-${process.pid}-${crypto.randomBytes(4).toString('hex')}.img`);
    fs.writeFileSync(tmp, b);
    try {
      if (!dims) {
        const res = spawnSync(ff, ['-i', tmp, '-f', 'null', '-'], { encoding: 'utf8' });
        dims = parseDimsFromFfmpegStderr(res.stderr || '');
      }
      let { width, height } = dims;
      const args = ['-v', 'error', '-i', tmp];
      if (targetWidth && targetWidth !== width) {
        height = Math.max(1, Math.round((height * targetWidth) / width));
        width = targetWidth;
        args.push('-vf', `scale=${width}:${height}`);
      }
      args.push('-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1');
      const raw = execFileSync(ff, args, { maxBuffer: 64 * 1024 * 1024 });
      return { rgba: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength), width, height };
    } finally {
      try { fs.unlinkSync(tmp); } catch {}
    }
  }
  throw new Error('Neither sharp nor ffmpeg is available to decode images.');
}

function parseDimsFromFfmpegStderr(stderr) {
  const m = String(stderr).match(/Video:.*?(\d{2,5})x(\d{2,5})/);
  if (!m) throw new Error('Could not determine image dimensions via ffmpeg.');
  return { width: Number(m[1]), height: Number(m[2]) };
}

/**
 * Encodes raw RGBA buffer -> JPEG Buffer via sharp or ffmpeg.
 */
export async function encodeRgbaToJpeg(rgba, width, height, quality = 84) {
  const sharp = findSharp();
  if (sharp) {
    return sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
      raw: { width, height, channels: 4 },
    }).jpeg({ quality }).toBuffer();
  }
  const ff = findFfmpeg();
  if (ff) {
    const q = Math.max(2, Math.min(31, Math.round((100 - quality) / 3.2) + 2));
    return execFileSync(ff, [
      '-v', 'error',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgba',
      '-s', `${width}x${height}`,
      '-i', 'pipe:0',
      '-frames:v', '1',
      '-q:v', String(q),
      '-f', 'image2',
      '-vcodec', 'mjpeg',
      'pipe:1',
    ], { input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), maxBuffer: 32 * 1024 * 1024 });
  }
  throw new Error('Neither sharp nor ffmpeg is available to encode JPEG.');
}

/**
 * Computes fast 200px RGB diff between two raw RGBA buffers of equal dimensions.
 */
export function diffRgba(a, b, w, h) {
  let n = 0, sum = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  const L = w * h;
  if (a.length !== b.length) return { area: 1, sum: 1, box: [0, 0, 1, 1] };
  for (let k = 0; k < L; k++) {
    const i = k * 4;
    const v = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
    if (v > 5) {
      n++;
      sum += v;
      const x = k % w;
      const y = (k / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return {
    area: n / L,
    sum: sum / L / 255,
    box: n ? [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h] : null,
  };
}

export async function apartBuffers(bufA, bufB) {
  const [a, b] = await Promise.all([decodeImageRgba(bufA, 200), decodeImageRgba(bufB, 200)]);
  if (a.width !== b.width || a.height !== b.height) return 1;
  return diffRgba(a.rgba, b.rgba, a.width, a.height).area;
}

/**
 * Crops and shrinks an image buffer to maxWidth for report clips and thumbnails.
 */
export async function cropBuffer(buf, [a, b, c, d], maxWidth = 760, quality = 76) {
  const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'base64');
  const sharp = findSharp();
  if (sharp) {
    const meta = await sharp(raw).metadata();
    const left = Math.max(0, Math.round(a * meta.width));
    const top = Math.max(0, Math.round(b * meta.height));
    const width = Math.max(1, Math.min(meta.width - left, Math.round((c - a) * meta.width)));
    const height = Math.max(1, Math.min(meta.height - top, Math.round((d - b) * meta.height)));
    const k = Math.min(1, maxWidth / width);
    const outW = Math.max(1, Math.round(width * k));
    const outH = Math.max(1, Math.round(height * k));
    const out = await sharp(raw).extract({ left, top, width, height }).resize(outW, outH).jpeg({ quality }).toBuffer();
    return { b: out.toString('base64'), w: outW, h: outH };
  }

  const decoded = await decodeImageRgba(raw);
  const left = Math.max(0, Math.round(a * decoded.width));
  const top = Math.max(0, Math.round(b * decoded.height));
  const cw = Math.max(1, Math.min(decoded.width - left, Math.round((c - a) * decoded.width)));
  const ch = Math.max(1, Math.min(decoded.height - top, Math.round((d - b) * decoded.height)));
  const k = Math.min(1, maxWidth / cw);
  const outW = Math.max(1, Math.round(cw * k));
  const outH = Math.max(1, Math.round(ch * k));

  const outRgba = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(decoded.height - 1, top + Math.floor(y / k));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(decoded.width - 1, left + Math.floor(x / k));
      const si = (sy * decoded.width + sx) * 4;
      const di = (y * outW + x) * 4;
      outRgba[di] = decoded.rgba[si];
      outRgba[di + 1] = decoded.rgba[si + 1];
      outRgba[di + 2] = decoded.rgba[si + 2];
      outRgba[di + 3] = 255;
    }
  }
  const jpg = await encodeRgbaToJpeg(outRgba, outW, outH, quality);
  return { b: jpg.toString('base64'), w: outW, h: outH };
}

/**
 * Applies full perceptual realism stack (saliency -> 3-ring foveation -> Machado CVD -> glare -> cataract -> soft keyboard)
 * directly on any surface's screenshot buffer.
 */
export async function renderPerceivedView(buf, {
  eyes = 'skims',
  spot = null,
  priorFixations = [],
  habitAnchors = [],
  isGlance = false,
  perception = {},
  softKeyboard = false,
} = {}) {
  const { rgba: fullRgba, width, height } = await decodeImageRgba(buf);
  let rgba = fullRgba;
  let fixations = [];
  let imeRect = null;

  // 1. Soft-keyboard occlusion overlay (before foveation so user sees keyboard covering bottom controls).
  if (softKeyboard) {
    const kb = applySoftKeyboardOverlayRgba(rgba, width, height);
    rgba = kb.rgba;
    imeRect = kb.imeRect;
  }

  // 2. Determine saliency fixations if skims or glance.
  if (isGlance || (eyes === 'skims' && !spot)) {
    const small = await decodeImageRgba(buf, 160);
    fixations = predictFixations({
      rgba: small.rgba,
      width: small.width,
      height: small.height,
      priorFixations,
      habitAnchors,
      count: isGlance ? 3 : 1,
    });
  } else if (spot) {
    fixations = [{ x: spot[0], y: spot[1], score: 1 }];
  }

  // 3. Apply 3-ring non-recoverable eccentric foveation.
  const phone = height > width;
  if (isGlance) {
    const spots = fixations.slice(0, 3).map(f => [f.x, f.y, phone ? 0.36 : 0.16, phone ? 0.13 : 0.16]);
    rgba = applyFoveationRgba(rgba, width, height, spots);
  } else if (eyes === 'skims') {
    const f = fixations[0] || { x: 0.35, y: 0.25 };
    rgba = applyFoveationRgba(rgba, width, height, [[f.x, f.y, phone ? 0.48 : 0.22, phone ? 0.18 : 0.24]]);
  }

  // 4. Physiological Machado (2009) linear-RGB CVD, cataract haze, and sunlight glare.
  if (perception?.cvd) {
    rgba = applyCvdRgba(rgba, perception.cvd, perception.cvd_severity ?? 1.0);
  }
  if (perception?.cataract) {
    rgba = applyCataractRgba(rgba);
  }
  if (perception?.glare) {
    rgba = applyGlareRgba(rgba, width, height);
  }

  const outJpg = await encodeRgbaToJpeg(rgba, width, height, isGlance ? 74 : 84);
  return {
    base64: outJpg.toString('base64'),
    width,
    height,
    fixations,
    imeRect,
  };
}

/**
 * Pure RGBA contact-strip composer (no Chromium needed!). Draws cropped panels with optional red pointer ring.
 */
export async function composeStripNative({ shots, box, cols, cell, mark }) {
  const decoded = await Promise.all(shots.map(s => decodeImageRgba(s.b)));
  const iw = decoded[0].width;
  const ih = decoded[0].height;
  const x0 = Math.max(0, Math.round(box[0] * iw));
  const y0 = Math.max(0, Math.round(box[1] * ih));
  const x1 = Math.min(iw, Math.round(box[2] * iw));
  const y1 = Math.min(ih, Math.round(box[3] * ih));
  const cw = Math.max(1, x1 - x0);
  const ch = Math.max(1, y1 - y0);
  const scale = cell / cw;
  const cellH = Math.max(1, Math.round(ch * scale));
  const cap = 20;
  const gap = 8;
  const rows = Math.ceil(shots.length / cols);
  const outW = cols * cell + (cols + 1) * gap;
  const outH = rows * (cellH + cap) + (rows + 1) * gap;

  const canvas = new Uint8ClampedArray(outW * outH * 4);
  for (let i = 0; i < canvas.length; i += 4) {
    canvas[i] = 27; canvas[i + 1] = 27; canvas[i + 2] = 26; canvas[i + 3] = 255;
  }

  decoded.forEach((im, idx) => {
    const ox = gap + (idx % cols) * (cell + gap);
    const oy = gap + ((idx / cols) | 0) * (cellH + cap + gap) + cap;
    for (let y = 0; y < cellH; y++) {
      const sy = Math.min(im.height - 1, y0 + Math.floor(y / scale));
      for (let x = 0; x < cell; x++) {
        const sx = Math.min(im.width - 1, x0 + Math.floor(x / scale));
        const si = (sy * im.width + sx) * 4;
        const di = ((oy + y) * outW + (ox + x)) * 4;
        canvas[di] = im.rgba[si];
        canvas[di + 1] = im.rgba[si + 1];
        canvas[di + 2] = im.rgba[si + 2];
        canvas[di + 3] = 255;
      }
    }
    if (mark) {
      const mx = Math.round(ox + (mark[0] * iw - x0) * scale);
      const my = Math.round(oy + (mark[1] * ih - y0) * scale);
      for (let dy = -11; dy <= 11; dy++) {
        for (let dx = -11; dx <= 11; dx++) {
          const r = Math.hypot(dx, dy);
          if (r >= 6.5 && r <= 10.5) {
            const px = mx + dx, py = my + dy;
            if (px >= ox && px < ox + cell && py >= oy && py < oy + cellH) {
              const di = (py * outW + px) * 4;
              const isInner = r >= 7.5 && r <= 9.5;
              canvas[di] = isInner ? 228 : 255;
              canvas[di + 1] = isInner ? 72 : 255;
              canvas[di + 2] = isInner ? 43 : 255;
              canvas[di + 3] = 255;
            }
          }
        }
      }
    }
  });

  const jpg = await encodeRgbaToJpeg(canvas, outW, outH, 84);
  return jpg.toString('base64');
}

export async function composeSideBySideNative(bufA, bufB) {
  const [a, b] = await Promise.all([decodeImageRgba(bufA), decodeImageRgba(bufB)]);
  const w = Math.max(a.width, b.width);
  const pad = 32;
  const h = a.height + b.height + pad * 2;
  const canvas = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < canvas.length; i += 4) {
    canvas[i] = 18; canvas[i + 1] = 18; canvas[i + 2] = 18; canvas[i + 3] = 255;
  }
  const blit = (im, topY) => {
    for (let y = 0; y < im.height; y++) {
      for (let x = 0; x < im.width; x++) {
        const si = (y * im.width + x) * 4;
        const di = ((topY + y) * w + x) * 4;
        canvas[di] = im.rgba[si];
        canvas[di + 1] = im.rgba[si + 1];
        canvas[di + 2] = im.rgba[si + 2];
        canvas[di + 3] = 255;
      }
    }
  };
  blit(a, pad);
  blit(b, a.height + pad * 2);
  const jpg = await encodeRgbaToJpeg(canvas, w, h, 86);
  return jpg.toString('base64');
}
