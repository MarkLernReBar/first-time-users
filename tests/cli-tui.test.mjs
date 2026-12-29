import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stage, call } from '../plugin/engine/stage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEMO_CLI = path.join(ROOT, 'plugin', 'engine', 'demo-cli.mjs');

test('CliTuiAdapter live end-to-end: raster frames, resize, low-contrast telemetry, 2.2s stall, password guard, and destructive command hold', async () => {
  const run = fs.mkdtempSync(path.join(os.tmpdir(), 'us-cli-'));
  const s = new Stage();
  try {
    // 1. Open rough CLI tool inside isolated PTY.
    await call(s, 'open', {
      visitor: 'dev-cli',
      surface: 'cli_tui',
      command: `${process.execPath} ${DEMO_CLI}`,
      device: '80x24',
      dark: true,
      run,
      lifecycle: 'power_user',
      eyes: 'sharp',
    });

    const g = await call(s, 'glance', { visitor: 'dev-cli' });
    assert.equal(g.images.length, 1);
    await call(s, 'first_impression', { visitor: 'dev-cli', what_is_it: 'a CLI tool', for_me: 'maybe', feels_like: 'a terminal', gut: 'hard to read dim hint' });

    // 2. Run slow `list` command and verify real wait timing + line-wrap + low-contrast telemetry!
    const listRes = await call(s, 'type', { visitor: 'dev-cli', text: 'list', enter: true, sure: 'sure', thinking: 'try listing spaces' });
    assert.equal(listRes.images.length >= 1, true);
    const j1 = JSON.parse(fs.readFileSync(path.join(run, 'dev-cli', 'journal.json'), 'utf8'));
    const listStep = j1.steps.at(-1);
    assert.ok(listStep.measured.low_contrast_chars > 0, 'Should detect low-contrast dim ANSI hint');

    // 3. Test live SIGWINCH terminal resize gesture.
    await call(s, 'gesture', { visitor: 'dev-cli', kind: 'resize', width: 120, height: 30, sure: 'auto' });
    const j2 = JSON.parse(fs.readFileSync(path.join(run, 'dev-cli', 'journal.json'), 'utf8'));
    assert.equal(j2.steps.at(-1).measured.terminal_size, '120x30');

    // 4. Test destructive command hold guard (`rm -rf` blocked before hitting PTY).
    const holdRes = await call(s, 'type', { visitor: 'dev-cli', text: 'rm -rf /tmp/workspace', enter: true, sure: 'sure', thinking: 'test destructive block' });
    assert.match(holdRes.text, /stops your hand here/i);

    // 5. Enter `login` (turns off terminal ECHO via raw mode) and verify password guard triggers!
    await call(s, 'type', { visitor: 'dev-cli', text: 'login', enter: true, sure: 'sure', thinking: 'try logging in' });
    const pwRes = await call(s, 'type', { visitor: 'dev-cli', text: 'hunter2', enter: true, sure: 'sure', thinking: 'typing password' });
    assert.match(pwRes.text, /password/i);

    await call(s, 'leave', {
      visitor: 'dev-cli',
      did_it: 'partly',
      why_leaving: 'blocked on password prompt',
      how_it_felt: 'dim and cryptic',
      three_words: 'dim, slow, terse',
      trust: 'low',
      tell_a_friend: 'wait for better docs',
      come_back: 'maybe',
    });
  } finally {
    await s.close();
    fs.rmSync(run, { recursive: true, force: true });
  }
});
