import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { TOOLS } from '../plugin/engine/stage.mjs';
import { loadContext, saveContext, newRun } from '../plugin/engine/context.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLAUDE_SERVER = path.join(ROOT, 'plugin', 'engine', 'server.mjs');
const AGY_SERVER = path.join(ROOT, 'antigravity', 'engine', 'server.mjs');

function startMcp(serverPath, env) {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let nextId = 1;
  const pending = new Map();
  readline.createInterface({ input: child.stdout }).on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const p = pending.get(msg.id);
    if (p) {
      pending.delete(msg.id);
      p.resolve(msg);
    }
  });
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`RPC timeout for ${method}`));
    }, 10000);
    pending.set(id, {
      resolve: msg => { clearTimeout(timer); resolve(msg); },
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const close = () => new Promise(resolve => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.stdin.end();
  });
  return { rpc, close };
}

test('live Claude and Antigravity MCP servers share persistent context across projects without restart', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ftu-shared-'));
  const wsA = path.join(home, 'ws-project-a');
  const wsB = path.join(home, 'ws-project-b');
  fs.mkdirSync(wsA, { recursive: true });
  fs.mkdirSync(wsB, { recursive: true });

  // Start BOTH hosts concurrently before any context is written.
  const claude = startMcp(CLAUDE_SERVER, { FIRST_TIME_USERS_HOME: home, FIRST_TIME_USERS_CLIENT: 'claude' });
  const agy = startMcp(AGY_SERVER, { FIRST_TIME_USERS_HOME: home, FIRST_TIME_USERS_CLIENT: 'antigravity' });

  try {
    const [initC, initA] = await Promise.all([claude.rpc('initialize', {}), agy.rpc('initialize', {})]);
    assert.equal(initC.result.serverInfo.name, 'first-time-users-stage');
    assert.equal(initA.result.serverInfo.name, 'first-time-users-stage');

    // 1. Claude saves a cast, product profile, house words, and creates a run in Project A.
    const saved = await claude.rpc('tools/call', {
      name: 'context_save',
      arguments: {
        product: 'Halden',
        url: 'http://localhost:3000',
        workspace: wsA,
        house_words: ['Workspace', 'Lane'],
        cast_name: 'default',
        cast_content: '## Marisol\nRuns a six-person roofing office in Waco. Patience: 3.',
        append_notes: 'First look: upgrade banner blocks search.',
      },
    });
    assert.equal(saved.result.isError, undefined);
    assert.match(saved.result.content[0].text, /via claude/);

    const runRes = await claude.rpc('tools/call', {
      name: 'context_new_run',
      arguments: { product: 'Halden', url: 'http://localhost:3000', workspace: wsA, label: 'baseline' },
    });
    assert.equal(runRes.result.isError, undefined);
    const runPath = runRes.result.content[0].text.match(/Run folder: (.+)/)[1].trim();
    assert.ok(fs.existsSync(path.join(runPath, 'run.json')));

    // Simulate a finished report from Claude.
    fs.writeFileSync(path.join(runPath, 'findings.json'), JSON.stringify({
      product: 'Halden',
      date: '24 December 2026',
      headline: 'Everyone stalled on the hidden search box',
      summary: 'Three of four visitors missed the search icon.',
      findings: [{ title: 'Hidden search icon', weight: 3 }],
    }));
    fs.mkdirSync(path.join(runPath, 'report'), { recursive: true });
    fs.writeFileSync(path.join(runPath, 'report', 'index.html'), '<html>report</html>');

    // 2. Antigravity (already running!) queries from a DIFFERENT project (wsB) by URL.
    const loadedInAgy = await agy.rpc('tools/call', {
      name: 'context_load',
      arguments: { url: 'http://localhost:3000/boards', workspace: wsB },
    });
    assert.equal(loadedInAgy.result.isError, undefined);
    const agyText = loadedInAgy.result.content[0].text;
    assert.match(agyText, /Matched product: Halden \(halden\)/);
    assert.match(agyText, /House words: Workspace, Lane/);
    assert.match(agyText, /Runs a six-person roofing office in Waco/);
    assert.match(agyText, /Everyone stalled on the hidden search box/);
    assert.match(agyText, /via claude/);

    // 3. Antigravity appends notes + calibration track record entry, and opens a follow-up run.
    const agySave = await agy.rpc('tools/call', {
      name: 'context_save',
      arguments: {
        product: 'halden',
        workspace: wsB,
        append_notes: 'Moved search box to top bar; retesting.',
        track_record_entry: '- 2026-12-24 | Halden | 3 real users | 4/5 found | 1 missed | 0 invented | missed mobile keyboard overlap',
      },
    });
    assert.equal(agySave.result.isError, undefined);
    assert.match(agySave.result.content[0].text, /via antigravity/);

    // 4. Claude immediately reads Antigravity's updates from disk.
    const loadedInClaude = await claude.rpc('tools/call', {
      name: 'context_load',
      arguments: { product: 'halden' },
    });
    const claudeText = loadedInClaude.result.content[0].text;
    assert.match(claudeText, /Moved search box to top bar/);
    assert.match(claudeText, /4\/5 found.*\[antigravity\]/);
    assert.match(claudeText, new RegExp(wsB.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  } finally {
    await Promise.all([claude.close(), agy.close()]);
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('cross-project default cast reuse and legacy workspace file detection', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ftu-ws-'));
  const ws = path.join(home, 'legacy-project');
  fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'first-time-users.md'), '## Local Dana\nLegacy cast');
  fs.writeFileSync(path.join(ws, 'track-record.md'), '# Track record\nLegacy row');

  try {
    saveContext({ cast_name: 'default', cast_content: '## Shared Sam\nCross-project default', source: 'claude', home });
    const res = loadContext({ workspace: ws, home });
    assert.equal(res.data.activeCast.name, 'default');
    assert.match(res.data.activeCast.content, /Shared Sam/);
    assert.equal(res.data.workspaceFiles.cast.path, path.join(ws, 'first-time-users.md'));
    assert.equal(res.data.workspaceFiles.trackRecord.path, path.join(ws, 'track-record.md'));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('collision-free run folders and path traversal confinement', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ftu-safe-'));
  const ctxRoot = path.join(home, 'context');
  try {
    const r1 = newRun({ product: '../../etc/passwd', label: '../evil', source: 'antigravity', home });
    const r2 = newRun({ product: '../../etc/passwd', label: '../evil', source: 'claude', home });
    assert.notEqual(r1.run, r2.run);
    assert.ok(r1.run.startsWith(ctxRoot + path.sep));
    assert.ok(r2.run.startsWith(ctxRoot + path.sep));

    const s = saveContext({ cast_name: '../../../tmp/pwn', cast_content: '## Safe', source: 'antigravity', home });
    assert.ok(s.saved[0].includes(path.join(ctxRoot, 'casts')));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('visitor isolation: context tools are orchestrator-only and absent from visitor agents', () => {
  const ctxTools = TOOLS.filter(t => t.name.startsWith('context_'));
  assert.deepEqual(ctxTools.map(t => t.name).sort(), ['context_load', 'context_new_run', 'context_save']);
  for (const t of ctxTools) assert.equal(t.side, 'run');

  const visitorTools = new Set(TOOLS.filter(t => t.side === 'visitor').map(t => t.name));
  const claudeAgent = fs.readFileSync(path.join(ROOT, 'plugin', 'agents', 'first-time-user.md'), 'utf8');
  const claudeTools = [...claudeAgent.matchAll(/mcp__plugin_first-time-users_stage__(\w+)/g)].map(m => m[1]);
  assert.equal(claudeTools.length, visitorTools.size);
  for (const name of claudeTools) assert.ok(visitorTools.has(name), `Non-visitor tool in Claude agent: ${name}`);

  const agyAgent = fs.readFileSync(path.join(ROOT, 'antigravity', 'agents', 'first-time-user.md'), 'utf8');
  const fm = agyAgent.match(/^---\n([\s\S]*?)\n---/)[1];
  assert.match(fm, /- call_mcp_tool/);
  assert.match(fm, /- send_message/);
  assert.doesNotMatch(fm, /- (read_file|write_file|edit_file|run_command|search_web)/);
});
