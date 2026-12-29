#!/usr/bin/env node
// Shell interface to StageDaemon for environments without MCP or CI pipelines.
//   node cli.mjs <tool> '{"visitor":"dana", ...}'
//   node cli.mjs tools | stop | director-key
import fs from 'node:fs';
import path from 'node:path';
import { homeDir, ensureMigrated } from './migrate.mjs';
import { ALL_TOOLS, VISITOR_TOOL_NAMES } from './tools-schema.mjs';
import { setup } from './stage.mjs';
import { ensureDaemon, findRunningDaemon, postDaemon, directorKeyPath } from './daemon.mjs';

const [cmd, raw] = process.argv.slice(2);
const home = homeDir();
ensureMigrated({ home });

if (!cmd || cmd === 'tools') {
  for (const t of ALL_TOOLS) {
    console.log(`[${t.side}] ${t.name}  ${t.description}\n    ${Object.entries(t.inputSchema.properties).map(([k, p]) => k + (t.inputSchema.required.includes(k) ? '*' : '') + ': ' + p.description).join('\n    ')}`);
  }
  process.exit(0);
}

if (cmd === 'setup') {
  let args = {};
  if (raw) { try { args = JSON.parse(raw); } catch {} }
  console.log(setup(args));
  process.exit(0);
}

if (cmd === 'director-key') {
  await ensureDaemon(home);
  console.log(fs.readFileSync(directorKeyPath(home), 'utf8').trim());
  process.exit(0);
}

if (cmd === 'stop') {
  const meta = await findRunningDaemon(home);
  if (!meta) { console.log('Nothing was running.'); process.exit(0); }
  const key = fs.readFileSync(directorKeyPath(home), 'utf8').trim();
  const r = await postDaemon(meta, '/director', { 'x-director-key': key }, { tool: 'stop', args: {} });
  console.log(r.text || 'Stopped.');
  process.exit(0);
}

let args = {};
if (raw) {
  try {
    args = JSON.parse(raw === '-' ? fs.readFileSync(0, 'utf8') : raw);
  } catch {
    console.error('The second argument must be JSON (or - to read from stdin).');
    process.exit(2);
  }
}

for (const k of ['run', 'baseline_run', 'candidate_run', 'findings', 'file', 'workspace', 'out_dir', 'snapshot_to', 'memory_snapshot']) {
  if (args[k]) args[k] = path.resolve(args[k]);
}

const meta = await ensureDaemon(home);
const isVisitor = VISITOR_TOOL_NAMES.has(cmd);
const endpoint = isVisitor ? '/visitor' : '/director';
const headers = isVisitor
  ? { 'x-visitor-bridge': meta.visitorBridgeKey }
  : { 'x-director-key': fs.readFileSync(directorKeyPath(home), 'utf8').trim() };

const r = await postDaemon(meta, endpoint, headers, { tool: cmd, args });
if (r.error) {
  console.error(r.error);
  process.exit(1);
}
console.log(r.text || '');
if (r.images?.length) {
  const d = path.join(home, 'pictures');
  fs.mkdirSync(d, { recursive: true });
  r.images.forEach((b, i) => {
    const f = path.join(d, `${args.visitor || args.pair || 'x'}-${Date.now()}-${i + 1}.jpg`);
    fs.writeFileSync(f, Buffer.from(b, 'base64'));
    console.log(`Picture ${i + 1}: ${f}`);
  });
}
