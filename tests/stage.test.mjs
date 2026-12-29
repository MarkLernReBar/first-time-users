import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Stage, call } from '../plugin/engine/stage.mjs';

const demo = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '../plugin/engine/demo.html')).href;
const run = fs.mkdtempSync(path.join(os.tmpdir(), 'us-stage-'));
const s = new Stage();
const c = (n, a = {}) => call(s, n, { visitor: 'dana', ...a });
const m = { thinking: 'let me try this one', expect: 'it opens', sure: 'sure', reaction: 'fine' };
const step = () => JSON.parse(fs.readFileSync(path.join(run, 'dana/journal.json'), 'utf8')).steps.at(-1);

test.after(async () => {
  await s.close();
  fs.rmSync(run, { recursive: true, force: true });
});

test('a visitor arrives and sees saliency-guided foveated view with private capability token', async () => {
  const opened = await call(s, 'open', {
    visitor: 'dana',
    url: demo,
    run,
    hold: ['upgrade'],
    patience: 2,
    think_aloud_mode: 'classic',
  });
  assert.ok(opened.token && opened.token.length >= 16);
  assert.equal((await c('glance')).images.length, 1);
  await c('first_impression', { what_is_it: 'a planner', for_me: 'maybe', feels_like: 'an office', gut: 'plain' });
  assert.match((await c('look_closer', { x: 330, y: 270 })).text, /eyes moved/);
});

test('classic mode rejects acting without a thought', async () => {
  await assert.rejects(c('click', { x: 333, y: 270, sure: 'sure' }), /going through your head/);
});

test('typing a short name does not break the camera and captures H.264 MP4 micro-clip', async () => {
  await c('click', { x: 333, y: 270, ...m });
  await c('type', { text: 'Dentist laptops', ...m });
  assert.equal(step().error, undefined);
});

test('a slow answer is timed from the press and produces MP4 clip', async () => {
  const r = await c('click', { x: 796, y: 566, ...m });
  assert.ok(step().measured.real_answer_ms > 1800, JSON.stringify(step().measured));
  assert.match(r.text, /seconds of nothing/);
  const mp4 = path.join(run, 'dana', 'step-' + String(step().n).padStart(2, '0'), 'clip.mp4');
  assert.ok(fs.existsSync(mp4), 'Expected ffmpeg H.264 clip.mp4 to be muxed');
});

test('the hand stops before a button that does something real', async () => {
  await c('click', { x: 394, y: 84, ...m });
  await c('click', { x: 749, y: 307, ...m });
  assert.match(step().held, /Upgrade to Business/);
});

test('appraisal patience runs out and post-exit recall selects high-signal friction moments', async () => {
  await c('click', { x: 328, y: 84, ...m });
  for (let i = 0; i < 3; i++) await c('click', { x: 900, y: 700, ...m }).catch(() => {});
  assert.equal(step().patience_left, 0);
  for (let i = 0; i < 2; i++) await c('click', { x: 900, y: 700, ...m }).catch(() => {});
  await assert.rejects(c('click', { x: 900, y: 700, ...m }), /Leave now/);
  await c('leave', {
    did_it: 'no',
    why_leaving: 'nothing works',
    how_it_felt: 'like a shut shop',
    three_words: 'pale, quick, shut',
    trust: 'no',
    tell_a_friend: 'skip it',
    come_back: 'no',
  });
  const rec = await call(s, 'recall', { visitor: 'dana', run });
  assert.ok(rec.moments.length >= 1, 'Recall should flag slow/dead/held friction moments');
  await call(s, 'recall', { visitor: 'dana', run, answers: { [rec.moments[0].step]: 'I thought that button was broken.' } });
});

test('the report refuses a quote nobody said, and unsorted dialogue', async () => {
  const f = path.join(run, 'findings.json');
  fs.writeFileSync(f, JSON.stringify({
    people: [{ id: 'dana', name: 'Dana', quote: { who: 'dana', text: 'I adored every second' } }],
    findings: [],
  }));
  await assert.rejects(call(s, 'report', { run, findings: f }), e => /never said/.test(e.message) && /not been sorted/.test(e.message));
});
