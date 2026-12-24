#!/usr/bin/env node
// The same tools from a shell, for sessions where plugins cannot add their own.
//   node cli.mjs <tool> '{"visitor":"dana", ...}'      pictures are saved and their paths printed
//   node cli.mjs tools | stop
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { Stage, TOOLS, call, Say, HOME, setup } from './stage.mjs';
const me = fileURLToPath(import.meta.url), note = path.join(HOME, 'stage.json'), [cmd, raw] = process.argv.slice(2);
const post = (o, body) => new Promise((y, n) => { const r = http.request({ host: '127.0.0.1', port: o.port, method: 'POST', headers: { 'x-key': o.key } }, s => { let d = ''; s.setEncoding('utf8').on('data', c => d += c).on('end', () => { try { y(JSON.parse(d)); } catch (e) { n(e); } }); }); r.on('error', n); r.end(JSON.stringify(body)); });
if (cmd === '--serve') {
  const stage = new Stage(), key = crypto.randomBytes(16).toString('hex'); let last = Date.now(), busy = 0;
  const end = async () => { try { fs.unlinkSync(note); } catch {} await stage.close().catch(() => {}); process.exit(0); };
  const s = http.createServer((q, r) => { if (q.headers['x-key'] !== key || q.method !== 'POST') { r.statusCode = 403; return r.end('{}'); } let d = ''; q.on('data', c => d += c).on('end', async () => { last = Date.now(); busy++; let o; try { const { tool, args } = JSON.parse(d); if (tool === 'stop') { r.end('{"text":"Stopped."}'); return end(); } o = await call(stage, tool, args); } catch (e) { o = { error: e instanceof Say ? e.message : String(e.stack || e) }; } busy--; last = Date.now(); r.end(JSON.stringify(o)); }); });
  s.requestTimeout = 0; s.listen(0, '127.0.0.1', () => { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(note, JSON.stringify({ port: s.address().port, key, pid: process.pid }), { mode: 0o600 }); });
  setInterval(() => { if (!busy && Date.now() - last > 30 * 60e3) end(); }, 60e3); process.on('SIGTERM', end);
} else if (!cmd || cmd === 'tools') { for (const t of TOOLS) console.log(`${t.name}  ${t.description}\n    ${Object.entries(t.inputSchema.properties).map(([k, p]) => k + (t.inputSchema.required.includes(k) ? '*' : '') + ': ' + p.description).join('\n    ')}`); }
else {
  if (cmd === 'setup') { console.log(setup()); process.exit(0); }
  let args = {}; if (raw) { try { args = JSON.parse(raw === '-' ? fs.readFileSync(0, 'utf8') : raw); } catch { console.error('The second argument must be JSON (or - to read it from standard input).'); process.exit(2); } }
  if (args.run) args.run = path.resolve(args.run); for (const k of ['findings', 'file', 'workspace']) if (args[k]) args[k] = path.resolve(args[k]);
  const find = async () => { try { const o = JSON.parse(fs.readFileSync(note, 'utf8')); process.kill(o.pid, 0); return o; } catch { return null; } };
  let o = await find(); if (!o) { if (cmd === 'stop') { console.log('Nothing was running.'); process.exit(0); } spawn(process.execPath, [me, '--serve'], { detached: true, stdio: 'ignore' }).unref(); for (let i = 0; i < 60 && !(o = await find()); i++) await new Promise(r => setTimeout(r, 100)); }
  if (!o) { console.error('The stage did not start.'); process.exit(1); }
  const r = await post(o, { tool: cmd, args }); if (r.error) { console.error(r.error); process.exit(1); }
  console.log(r.text); if (r.images?.length) { const d = path.join(HOME, 'pictures'); fs.mkdirSync(d, { recursive: true }); r.images.forEach((b, i) => { const f = path.join(d, `${args.visitor || args.pair || 'x'}-${Date.now()}-${i + 1}.jpg`); fs.writeFileSync(f, Buffer.from(b, 'base64')); console.log(`Picture ${i + 1}: ${f}`); }); }
}
