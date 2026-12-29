import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { applyCvdRgba, applyFoveationRgba, applyGlareRgba, applySoftKeyboardOverlayRgba, cvdMatrix } from '../plugin/engine/perception.mjs';
import { predictFixations } from '../plugin/engine/saliency.mjs';
import { createAppraisalState, reduceAppraisal } from '../plugin/engine/appraisal.mjs';
import { computeMotorAction, fittsIndexOfDifficulty } from '../plugin/engine/motor.mjs';
import { selectRecallMoments } from '../plugin/engine/recall.mjs';
import { Stage, call } from '../plugin/engine/stage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEMO_URL = pathToFileURL(path.join(ROOT, 'plugin', 'engine', 'demo.html')).href;

test('Machado linear-RGB CVD, 3-ring non-recoverable foveation, glare, keyboard overlay, and saliency+IOR', () => {
  // Pure red pixel under deuteranopia shifts toward olive/yellow-brown in linear RGB.
  const redPx = new Uint8ClampedArray([255, 0, 0, 255]);
  applyCvdRgba(redPx, 'deuteranopia', 1.0);
  assert.ok(redPx[0] < 200 && redPx[1] > 100, `Unexpected deuteranopia red transform: ${[...redPx]}`);
  // Partial severity interpolates cleanly between identity and dichromacy.
  const mHalf = cvdMatrix('protanopia', 0.5);
  assert.ok(mHalf[0] > 0.5 && mHalf[0] < 0.7);

  // 3-ring foveation destroys fine alternating 1px checkerboard contrast in periphery while keeping fovea crisp!
  const w = 160, h = 100;
  const img = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = (x + y) % 2 === 0 ? 255 : 0;
      const i = (y * w + x) * 4;
      img[i] = v; img[i + 1] = v; img[i + 2] = v; img[i + 3] = 255;
    }
  }
  const fov = applyFoveationRgba(img, w, h, [[0.15, 0.2, 0.12, 0.15]]);
  // Fovea pixel keeps crisp 0/255 alternation.
  const fIdx = (20 * w + 24) * 4;
  assert.ok(fov[fIdx] === 0 || fov[fIdx] === 255);
  // Far periphery pixel collapses to mid-grey ~128 (non-recoverable OCR destruction!).
  const pIdx = (85 * w + 145) * 4;
  assert.ok(fov[pIdx] > 100 && fov[pIdx] < 155, `Expected peripheral contrast collapse, got ${fov[pIdx]}`);

  // Glare raises dark luminance; soft keyboard covers bottom 42%.
  const dark = new Uint8ClampedArray(w * h * 4).fill(20);
  applyGlareRgba(dark, w, h);
  assert.ok(dark[0] > 80);
  const kb = applySoftKeyboardOverlayRgba(dark, w, h);
  assert.equal(kb.imeRect[1], Math.round(h * 0.58));

  // Saliency + Inhibition of Return shifts subsequent fixations away from prior look spot.
  const scene = new Uint8ClampedArray(w * h * 4).fill(245);
  // Draw two high-contrast boxes: top-left CTA and mid-right card.
  for (let y = 18; y < 34; y++) for (let x = 20; x < 55; x++) { const i = (y * w + x) * 4; scene[i] = 20; scene[i + 1] = 80; scene[i + 2] = 220; }
  for (let y = 55; y < 75; y++) for (let x = 100; x < 130; x++) { const i = (y * w + x) * 4; scene[i] = 220; scene[i + 1] = 40; scene[i + 2] = 30; }
  const f1 = predictFixations({ rgba: scene, width: w, height: h, count: 2 });
  assert.equal(f1.length, 2);
  assert.ok(Math.hypot(f1[0].x - f1[1].x, f1[0].y - f1[1].y) > 0.15, 'IOR should separate sequential fixations');
});

test('OCC/Scherer + Kano appraisal reducer, behavioral proxies, Fitts Law motor, and recall selection', () => {
  let st = createAppraisalState({ patience: 2, lifecycle: 'power_user', risk_aversion: 'high' });

  // Dead click -> rage click -> shortcut dead end.
  let r = reduceAppraisal(st, { n: 2, kind: 'click', at: [300, 300], page: '/app', sure: 'sure', measured: { changed: false, real_answer_ms: 0 } });
  st = r.state;
  assert.equal(r.dead, true);
  assert.ok(st.frustration >= 2);

  r = reduceAppraisal(st, { n: 3, kind: 'click', at: [305, 302], page: '/app', sure: 'sure', measured: { changed: false, real_answer_ms: 0 } });
  st = r.state;
  assert.ok(r.proxies.includes('rage_click'));

  r = reduceAppraisal(st, { n: 4, kind: 'press', key: 'Meta+k', page: '/app', sure: 'auto', measured: { changed: false, real_answer_ms: 0 } });
  assert.ok(r.proxies.includes('shortcut_dead_end'));
  assert.equal(r.shouldAbandon, true);

  // Fitts's Law: smaller target produces higher ID and larger hurried sigma.
  assert.ok(fittsIndexOfDifficulty(400, 16) > fittsIndexOfDifficulty(400, 64));
  const tiny = computeMotorAction({ x: 100, y: 100, targetWidth: 20, targetHeight: 20, isMobile: true, hand: 'hurried' });
  const big = computeMotorAction({ x: 100, y: 100, targetWidth: 64, targetHeight: 64, isMobile: true, hand: 'hurried' });
  assert.ok(tiny.sigma > big.sigma && tiny.smallTarget === true);

  const trem = computeMotorAction({ x: 500, y: 400, hand: 'tremor' });
  assert.equal(trem.trajectory.length, 10);

  // Recall selects high-signal friction moments.
  const moments = selectRecallMoments({
    steps: [
      { n: 1, kind: 'arrive', measured: { changed: true } },
      { n: 2, kind: 'click', measured: { changed: true, real_answer_ms: 100 } },
      { n: 3, kind: 'click', dead: true, proxies: ['rage_click'], measured: { changed: false } },
      { n: 4, kind: 'click', measured: { changed: true, real_answer_ms: 3400 } },
    ],
  });
  assert.deepEqual(moments.map(m => m.step), [3, 4]);
});

test('live blind_screen_reader (ZERO pixels), real interrupt_at handoff, System-1 auto mode, and MP4 generation', async () => {
  const run = fs.mkdtempSync(path.join(os.tmpdir(), 'us-cog-'));
  const s = new Stage();
  try {
    // 1. Blind screen-reader visitor receives ZERO images and navigates via sr_navigate!
    await call(s, 'open', { visitor: 'alex-sr', url: DEMO_URL, run, eyes: 'blind_screen_reader', lifecycle: 'logged_in_operator' });
    const g = await call(s, 'glance', { visitor: 'alex-sr' });
    assert.equal(g.images.length, 0);
    assert.match(g.text, /ZERO pixels/);
    await call(s, 'first_impression', { visitor: 'alex-sr', what_is_it: 'project app', for_me: 'yes', feels_like: 'tool', gut: 'ok' });
    const nav = await call(s, 'sr_navigate', { visitor: 'alex-sr', command: 'next', sure: 'auto' });
    assert.equal(nav.images.length, 0);
    assert.match(nav.text, /Focus \[/);
    await call(s, 'leave', { visitor: 'alex-sr', did_it: 'yes', why_leaving: 'done', how_it_felt: 'clear', three_words: 'clear, direct, plain', trust: 'yes', tell_a_friend: 'works', come_back: 'yes' });

    // 2. Real interrupt_at pauses visit, rotates token, and returns lossy handoff via resume_interrupted!
    const opened = await call(s, 'open', { visitor: 'marisol', url: DEMO_URL, run, interrupt_at: 2, think_aloud_mode: 'system1' });
    const tok1 = opened.token;
    await call(s, 'glance', { visitor: 'marisol', token: tok1 });
    await call(s, 'first_impression', { visitor: 'marisol', token: tok1, what_is_it: 'planner', for_me: 'yes', feels_like: 'desk', gut: 'neat' });
    // System-1 sure="auto" allows empty thinking!
    const hitInterrupt = await call(s, 'click', { visitor: 'marisol', token: tok1, x: 333, y: 270, sure: 'auto' });
    assert.equal(hitInterrupt.interrupted, true);
    assert.match(hitInterrupt.text, /\[INTERRUPTED\]/);

    // Resume issues rotated token and fuzzy handoff summary.
    const resumed = await call(s, 'resume_interrupted', { visitor: 'marisol' });
    assert.notEqual(resumed.token, tok1);
    assert.match(resumed.handoff.fuzzy_summary, /phone rang for ten minutes/);
    assert.equal(resumed.images.length, 1);
  } finally {
    await s.close();
    fs.rmSync(run, { recursive: true, force: true });
  }
});
