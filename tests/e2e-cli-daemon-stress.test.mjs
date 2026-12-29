import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureDaemon, findRunningDaemon, daemonMetaPath, postDaemon, directorKeyPath } from '../plugin/engine/daemon.mjs';
import { Stage } from '../plugin/engine/stage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '../plugin/engine/cli.mjs');
const DEMO_URL = 'file://' + path.resolve(HERE, '../plugin/engine/demo.html');
const DEMO_CLI = `node ${JSON.stringify(path.resolve(HERE, '../plugin/engine/demo-cli.mjs'))}`;

function runCli(args, env) {
  return execFileSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 45000,
  });
}

test('cli.mjs shell binary end-to-end: tools, director-key, open, glance (writes JPEG), first_impression, close, stop', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'us-e2e-cli-'));
  const runDir = path.join(home, 'run-cli');
  const env = { USER_STAGE_HOME: home };

  try {
    const toolsOut = runCli(['tools'], env);
    assert.match(toolsOut, /\[director\] open/);
    assert.match(toolsOut, /\[visitor\] glance/);

    const dirKey = runCli(['director-key'], env).trim();
    assert.equal(dirKey.length, 64, 'director-key must be 32-byte hex string');

    const openOut = runCli(['open', JSON.stringify({
      visitor: 'cli-user',
      url: DEMO_URL,
      run: runDir,
      eyes: 'skims',
      hand: 'steady',
    })], env);
    const token = openOut.match(/Visitor token \(pass ONLY to this visitor\): ([a-f0-9]+)/)?.[1];
    assert.ok(token, 'cli open must output private visitor token');

    const glanceOut = runCli(['glance', JSON.stringify({ visitor: 'cli-user', token })], env);
    const picPath = glanceOut.match(/Picture 1: (.+\.jpg)/)?.[1];
    assert.ok(picPath && fs.existsSync(picPath), 'cli glance must save JPEG picture to disk');
    const picBuf = fs.readFileSync(picPath);
    assert.equal(picBuf[0], 0xff);
    assert.equal(picBuf[1], 0xd8);

    const fiOut = runCli(['first_impression', JSON.stringify({
      visitor: 'cli-user',
      token,
      what_is_it: 'Demo signup',
      for_me: 'Yes',
      feels_like: 'Clean',
      gut: 'Curiosity',
    })], env);
    assert.match(fiOut, /Picture 1:/);

    runCli(['close', JSON.stringify({ visitor: 'cli-user' })], env);
    const stopOut = runCli(['stop'], env);
    assert.match(stopOut, /Stopped/i);

    // Wait briefly for daemon process exit and confirm daemon.json is gone.
    await new Promise(r => setTimeout(r, 250));
    assert.equal(await findRunningDaemon(home), null);
  } finally {
    try { runCli(['stop'], env); } catch {}
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('StageDaemon crash recovery: SIGKILL cleans stale daemon.json and ensureDaemon respawns healthy daemon', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'us-e2e-crash-'));
  try {
    const meta1 = await ensureDaemon(home);
    assert.ok(meta1.pid > 0 && meta1.port > 0);

    // Verify /health responds OK.
    const h1 = await fetch(`http://127.0.0.1:${meta1.port}/health`);
    assert.equal(h1.status, 200);
    const body1 = await h1.json();
    assert.equal(body1.ok, true);
    assert.equal(body1.pid, meta1.pid);

    // Simulate hard crash (SIGKILL leaves daemon.json behind on disk!).
    process.kill(meta1.pid, 'SIGKILL');
    await new Promise(r => setTimeout(r, 200));
    assert.ok(fs.existsSync(daemonMetaPath(home)), 'SIGKILL should leave stale daemon.json on disk');

    // findRunningDaemon must detect dead process, delete stale daemon.json, and return null.
    const afterCrash = await findRunningDaemon(home);
    assert.equal(afterCrash, null);
    assert.equal(fs.existsSync(daemonMetaPath(home)), false, 'findRunningDaemon must clean stale daemon.json');

    // ensureDaemon must transparently respawn a fresh healthy daemon with a new PID.
    const meta2 = await ensureDaemon(home);
    assert.notEqual(meta2.pid, meta1.pid);
    const h2 = await fetch(`http://127.0.0.1:${meta2.port}/health`);
    assert.equal(h2.status, 200);

    // Clean stop.
    const key = fs.readFileSync(directorKeyPath(home), 'utf8').trim();
    await postDaemon(meta2, '/director', { 'x-director-key': key }, { tool: 'stop', args: {} });
  } finally {
    try {
      const m = await findRunningDaemon(home);
      if (m) process.kill(m.pid, 'SIGTERM');
    } catch {}
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('8-visitor parallel concurrency stress test (4 Web + 4 CLI/TUI) with zero journal/frame cross-contamination', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'us-e2e-stress-'));
  const runDir = path.join(tmp, 'run');
  const stage = new Stage({ requireVisitorToken: true });

  const webSpecs = [
    { visitor: 'web-1', device: 'desktop', eyes: 'skims', perception: { cvd: 'deuteranopia' } },
    { visitor: 'web-2', device: 'phone', eyes: 'skims', perception: { glare: true } },
    { visitor: 'web-3', device: 'desktop', eyes: 'sharp', perception: {} },
    { visitor: 'web-4', device: 'laptop', eyes: 'skims', perception: { cataract: true } },
  ];
  const cliSpecs = [
    { visitor: 'cli-1' },
    { visitor: 'cli-2' },
    { visitor: 'cli-3' },
    { visitor: 'cli-4' },
  ];

  try {
    const t0 = Date.now();

    // Open all 8 visitors in parallel.
    const [webOpened, cliOpened] = await Promise.all([
      Promise.all(webSpecs.map(s => stage.open({
        ...s, url: DEMO_URL, run: runDir, hand: 'steady', wander: 0,
      }))),
      Promise.all(cliSpecs.map(s => stage.open({
        visitor: s.visitor, surface: 'cli_tui', command: DEMO_CLI, run: runDir, eyes: 'sharp',
      }))),
    ]);

    // Execute full concurrent mini-sessions across all 8 visitors simultaneously.
    await Promise.all([
      ...webSpecs.map(async (s, idx) => {
        const tok = webOpened[idx].token;
        const g = await stage.glance({ visitor: s.visitor, token: tok });
        assert.equal(g.images.length, 1);
        await stage.first_impression({
          visitor: s.visitor, token: tok,
          what_is_it: `Impression from ${s.visitor}`, for_me: 'Yes', feels_like: 'Fast', gut: 'Ready',
        });
        await stage.mutter({ visitor: s.visitor, token: tok, say: `Unique thought by ${s.visitor}` });
        await stage.leave({
          visitor: s.visitor, token: tok,
          did_it: 'yes', why_leaving: `Done ${s.visitor}`, how_it_felt: 'Fine', tell_a_friend: `From ${s.visitor}`,
        });
      }),
      ...cliSpecs.map(async (s, idx) => {
        const tok = cliOpened[idx].token;
        const g = await stage.glance({ visitor: s.visitor, token: tok });
        assert.equal(g.images.length, 1);
        await stage.first_impression({
          visitor: s.visitor, token: tok,
          what_is_it: `CLI impression from ${s.visitor}`, for_me: 'Yes', feels_like: 'Terminal', gut: 'Ready',
        });
        await stage.type({
          visitor: s.visitor, token: tok, text: 'help', enter: true,
          thinking: `Checking commands as ${s.visitor}`, expect: 'Help output', sure: 'sure',
        });
        await stage.leave({
          visitor: s.visitor, token: tok,
          did_it: 'yes', why_leaving: `Done ${s.visitor}`, how_it_felt: 'Fine', tell_a_friend: `CLI ${s.visitor}`,
        });
      }),
    ]);

    const elapsedMs = Date.now() - t0;

    // Verify zero cross-visitor corruption across all 8 journals!
    for (const s of [...webSpecs, ...cliSpecs]) {
      const jf = path.join(runDir, s.visitor, 'journal.json');
      assert.ok(fs.existsSync(jf), `journal missing for ${s.visitor}`);
      const j = JSON.parse(fs.readFileSync(jf, 'utf8'));
      assert.equal(j.visitor, s.visitor);
      assert.equal(j.exit?.why_leaving, `Done ${s.visitor}`);
      assert.match(j.first?.what_is_it || '', new RegExp(s.visitor));
      assert.ok(j.steps.length >= 1);
      // Confirm no other visitor's unique token/name bled into this journal.
      const raw = fs.readFileSync(jf, 'utf8');
      for (const other of [...webSpecs, ...cliSpecs]) {
        if (other.visitor !== s.visitor) {
          assert.equal(raw.includes(`Done ${other.visitor}`), false, `cross-visitor bleed from ${other.visitor} into ${s.visitor}`);
        }
      }
    }

    await stage.close();
    assert.equal(stage.visits.size, 0, 'all visits must be cleaned up after close()');
    assert.ok(elapsedMs < 60000, `8-visitor stress test finished in ${elapsedMs}ms`);
  } finally {
    await stage.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
