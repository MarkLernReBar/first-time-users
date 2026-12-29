#!/usr/bin/env node
// Keeps shared engine/, skills/, LICENSE, and icon in sync across ALL THREE host plugins:
//   - repo/plugin/           (Canonical Claude Code plugin source)
//   - repo/antigravity/      (Antigravity plugin target)
//   - repo/codex/            (OpenAI Codex plugin target)
// Optional flags:
//   --check                  Verify zero drift across plugin/, antigravity/, and codex/
//   --install-agy            Install antigravity/ into ~/.gemini/config/plugins/user-stage/
//   --install-codex          Install codex/ into ~/.agents/plugins/plugins/user-stage/ & register in ~/.agents/plugins/marketplace.json
//   --sync-claude-local      Sync plugin/ into local Claude Desktop plugin_* directories
//   --pack                   Pack dist/user-stage.plugin (Claude) and dist/user-stage-codex.zip (Codex)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLAUDE_SRC = path.join(ROOT, 'plugin');
const AGY_SRC = path.join(ROOT, 'antigravity');
const CODEX_SRC = path.join(ROOT, 'codex');

const SHARED_PAIRS = [
  ['engine', 'engine'],
  ['skills', 'skills'],
  ['LICENSE', 'LICENSE'],
  [path.join('.claude-plugin', 'icon.png'), path.join('assets', 'icon.png')],
];

const SYNC_TARGETS = [
  { name: 'antigravity', dir: AGY_SRC },
  { name: 'codex', dir: CODEX_SRC },
];

function walkFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const stat = fs.statSync(dir);
  if (stat.isFile()) return [''];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === '.DS_Store') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, base));
    else out.push(path.relative(base, full));
  }
  return out;
}

const sha256 = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function mirrorPath(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isFile()) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return;
  }
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, filter: p => path.basename(p) !== '.DS_Store' });
}

function comparePair(src, dst, targetName, label) {
  const errs = [];
  if (!fs.existsSync(src)) return [`Missing source: ${src}`];
  if (!fs.existsSync(dst)) return [`Missing target ${targetName}/${label}: ${dst}`];
  const srcStat = fs.statSync(src);
  if (srcStat.isFile()) {
    if (!fs.statSync(dst).isFile() || sha256(src) !== sha256(dst)) errs.push(`Drift in ${targetName}/${label}`);
    return errs;
  }
  const sf = walkFiles(src);
  const df = walkFiles(dst);
  const sSet = new Set(sf);
  const dSet = new Set(df);
  for (const f of sf) {
    if (!dSet.has(f)) errs.push(`Missing in ${targetName}/${label}: ${f}`);
    else if (sha256(path.join(src, f)) !== sha256(path.join(dst, f))) errs.push(`Content drift in ${targetName}/${label}/${f}`);
  }
  for (const f of df) {
    if (!sSet.has(f)) errs.push(`Extra file in ${targetName}/${label}: ${f}`);
  }
  return errs;
}

function findLocalClaudePluginDirs() {
  const base = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions');
  const hits = [];
  if (!fs.existsSync(base)) return hits;
  const stack = [{ dir: base, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    if (depth > 4) continue;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const full = path.join(dir, e.name);
      if (e.name.startsWith('plugin_')) {
        const manifest = path.join(full, '.claude-plugin', 'plugin.json');
        if (fs.existsSync(manifest)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(manifest, 'utf8'));
            if (parsed.name === 'user-stage' || parsed.name === 'first-time-users') hits.push(full);
          } catch {}
        }
      } else {
        stack.push({ dir: full, depth: depth + 1 });
      }
    }
  }
  return hits;
}

function installCodexLocal() {
  const agentsPluginsRoot = path.join(os.homedir(), '.agents', 'plugins');
  const dest = path.join(agentsPluginsRoot, 'plugins', 'user-stage');
  mirrorPath(CODEX_SRC, dest);

  const mpPath = path.join(agentsPluginsRoot, 'marketplace.json');
  let mp = { name: 'personal', interface: { displayName: 'Personal' }, plugins: [] };
  if (fs.existsSync(mpPath)) {
    try { mp = JSON.parse(fs.readFileSync(mpPath, 'utf8')); } catch {}
  }
  mp.plugins ||= [];
  const entry = {
    name: 'user-stage',
    source: { source: 'local', path: './plugins/user-stage' },
    policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
    category: 'Developer Tools',
  };
  const idx = mp.plugins.findIndex(p => p.name === 'user-stage');
  if (idx >= 0) mp.plugins[idx] = entry;
  else mp.plugins.push(entry);
  fs.mkdirSync(agentsPluginsRoot, { recursive: true });
  fs.writeFileSync(mpPath, JSON.stringify(mp, null, 2) + '\n');
  console.log(`Installed Codex plugin -> ${dest} (registered in ${mpPath})`);
}

const args = new Set(process.argv.slice(2));

if (args.has('--check')) {
  const errors = [];
  for (const target of SYNC_TARGETS) {
    for (const [srcRel, dstRel] of SHARED_PAIRS) {
      errors.push(...comparePair(path.join(CLAUDE_SRC, srcRel), path.join(target.dir, dstRel), target.name, dstRel));
    }
  }
  if (errors.length) {
    console.error('Drift detected between plugin/ and target bundles:');
    for (const e of errors) console.error(' - ' + e);
    process.exit(1);
  }
  console.log('OK: plugin/, antigravity/, and codex/ shared files are identical.');
  process.exit(0);
}

for (const target of SYNC_TARGETS) {
  for (const [srcRel, dstRel] of SHARED_PAIRS) {
    mirrorPath(path.join(CLAUDE_SRC, srcRel), path.join(target.dir, dstRel));
  }
  console.log(`Synced shared engine, skills, LICENSE, and icon -> ${target.dir}`);
}

if (args.has('--install-agy')) {
  const agyDest = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'user-stage');
  mirrorPath(AGY_SRC, agyDest);
  console.log(`Installed Antigravity plugin -> ${agyDest}`);
}

if (args.has('--install-codex')) {
  installCodexLocal();
}

if (args.has('--sync-claude-local')) {
  const hits = findLocalClaudePluginDirs();
  if (!hits.length) {
    console.error('No local Claude Desktop user-stage plugin directory found.');
    process.exit(1);
  }
  for (const dir of hits) {
    for (const entry of fs.readdirSync(CLAUDE_SRC)) {
      if (entry === '.DS_Store') continue;
      mirrorPath(path.join(CLAUDE_SRC, entry), path.join(dir, entry));
    }
    console.log(`Synced local Claude plugin -> ${dir}`);
  }
}

if (args.has('--pack')) {
  const distDir = path.join(ROOT, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const claudeZip = path.join(distDir, 'user-stage.plugin');
  fs.rmSync(claudeZip, { force: true });
  execFileSync('zip', ['-qr', claudeZip, '.'], { cwd: CLAUDE_SRC });
  console.log(`Packed Claude plugin archive -> ${claudeZip}`);

  const codexZip = path.join(distDir, 'user-stage-codex.zip');
  fs.rmSync(codexZip, { force: true });
  execFileSync('zip', ['-qr', codexZip, '.'], { cwd: CODEX_SRC });
  console.log(`Packed Codex plugin archive -> ${codexZip}`);
}
