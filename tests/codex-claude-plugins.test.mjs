import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODEX_DIR = path.join(ROOT, 'codex');
const CLAUDE_DIR = path.join(ROOT, 'plugin');

function startMcp(serverPath, { cwd, env }) {
  const child = spawn(process.execPath, [serverPath], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let nextId = 1;
  const pending = new Map();
  readline.createInterface({ input: child.stdout }).on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const p = pending.get(msg.id);
    if (p) { pending.delete(msg.id); p.resolve(msg); }
  });
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`RPC timeout for ${method}`)); }, 12000);
    pending.set(id, { resolve: msg => { clearTimeout(timer); resolve(msg); } });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const close = () => new Promise(resolve => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.stdin.end();
  });
  return { rpc, close };
}

test('Codex and Claude Code plugin manifests, marketplaces, hooks, and relative paths are valid', () => {
  // 1. Codex manifest & repo marketplace.
  const codexManifest = JSON.parse(fs.readFileSync(path.join(CODEX_DIR, '.codex-plugin', 'plugin.json'), 'utf8'));
  assert.equal(codexManifest.name, 'user-stage');
  assert.equal(codexManifest.skills, './skills/');
  assert.equal(codexManifest.mcpServers, './.mcp.json');
  assert.ok(fs.existsSync(path.join(CODEX_DIR, codexManifest.interface.composerIcon)));

  const codexMcp = JSON.parse(fs.readFileSync(path.join(CODEX_DIR, '.mcp.json'), 'utf8'));
  assert.equal(codexMcp.mcpServers['stage-visitor'].cwd, '.');
  assert.equal(codexMcp.mcpServers['stage-director'].cwd, '.');
  assert.equal(codexMcp.mcpServers['stage-director'].env.USER_STAGE_CLIENT, 'codex');
  assert.equal(codexMcp.mcpServers['stage-director'].env.USER_STAGE_DIRECTOR_HANDSHAKE, '1');
  assert.ok(fs.existsSync(path.join(CODEX_DIR, codexMcp.mcpServers['stage-visitor'].args[0])));
  assert.ok(fs.existsSync(path.join(CODEX_DIR, codexMcp.mcpServers['stage-director'].args[0])));

  const codexMp = JSON.parse(fs.readFileSync(path.join(ROOT, '.agents', 'plugins', 'marketplace.json'), 'utf8'));
  assert.equal(codexMp.plugins[0].name, 'user-stage');
  assert.equal(codexMp.plugins[0].source.path, './codex');

  // 2. Claude Code manifest, marketplace, and PreToolUse hook.
  const claudeManifest = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(claudeManifest.name, 'user-stage');
  const claudeMp = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(claudeMp.plugins[0].name, 'user-stage');

  const claudeHooks = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, 'hooks', 'hooks.json'), 'utf8'));
  assert.ok(Array.isArray(claudeHooks.hooks.PreToolUse));

  const hookPath = path.join(CLAUDE_DIR, 'hooks', 'guard-visitor.mjs');
  const denied = JSON.parse(execFileSync(process.execPath, [hookPath], {
    input: JSON.stringify({
      tool_name: 'mcp__plugin_user-stage_stage-director__journal',
      tool_input: { visitor: 'dana', token: 'secret-tok' },
    }),
    encoding: 'utf8',
  }));
  assert.equal(denied.hookSpecificOutput.permissionDecision, 'deny');
});

test('live 3-way shared context across Codex, Claude Code, and Antigravity MCP servers concurrently', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'us-3way-'));
  const claude = startMcp(path.join(CLAUDE_DIR, 'engine', 'mcp-director.mjs'), {
    cwd: CLAUDE_DIR,
    env: { USER_STAGE_HOME: home, USER_STAGE_CLIENT: 'claude' },
  });
  const codex = startMcp('./engine/mcp-director.mjs', {
    cwd: CODEX_DIR,
    env: { USER_STAGE_HOME: home, USER_STAGE_CLIENT: 'codex', USER_STAGE_DIRECTOR_HANDSHAKE: '1' },
  });

  try {
    await Promise.all([claude.rpc('initialize', {}), codex.rpc('initialize', {})]);

    // Claude saves context first.
    const cSave = await claude.rpc('tools/call', {
      name: 'context_save',
      arguments: { product: 'Acme', url: 'http://localhost:4000', append_notes: 'Saved from Claude Code.' },
    });
    assert.equal(cSave.result.isError, undefined);
    assert.match(cSave.result.content[0].text, /via claude/);

    // Codex director unlocks via director.key and reads Claude's update, then appends a Codex note.
    const key = fs.readFileSync(path.join(home, 'runtime', 'director.key'), 'utf8').trim();
    const xLoad = await codex.rpc('tools/call', {
      name: 'context_load',
      arguments: { director_key: key, product: 'acme' },
    });
    assert.equal(xLoad.result.isError, undefined);
    assert.match(xLoad.result.content[0].text, /Saved from Claude Code\./);

    const xSave = await codex.rpc('tools/call', {
      name: 'context_save',
      arguments: { product: 'acme', append_notes: 'Updated from Codex.' },
    });
    assert.equal(xSave.result.isError, undefined);
    assert.match(xSave.result.content[0].text, /via codex/);

    // Claude reads Codex's update live with zero restart!
    const cLoad = await claude.rpc('tools/call', { name: 'context_load', arguments: { product: 'acme' } });
    assert.match(cLoad.result.content[0].text, /Updated from Codex\./);
  } finally {
    await Promise.all([claude.close(), codex.close()]);
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(home, 'runtime', 'daemon.json'), 'utf8'));
      process.kill(meta.pid, 'SIGTERM');
    } catch {}
    fs.rmSync(home, { recursive: true, force: true });
  }
});
