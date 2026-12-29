#!/usr/bin/env node
// StageDaemon: shared local coordinator enforcing hard capability separation between:
//   - POST /visitor  (VISITOR_TOOL_NAMES only + per-visitor cryptographic token)
//   - POST /director (DIRECTOR_TOOL_NAMES only + 32-byte director.key stored mode 0600 on disk)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homeDir, runtimeDir, atomicWrite, ensureMigrated } from './migrate.mjs';
import { Stage, call, Say, VISITOR_TOOL_NAMES, DIRECTOR_TOOL_NAMES } from './stage.mjs';

const HERE = fileURLToPath(import.meta.url);

export function daemonMetaPath(home = homeDir()) {
  return path.join(runtimeDir(home), 'daemon.json');
}

export function directorKeyPath(home = homeDir()) {
  return path.join(runtimeDir(home), 'director.key');
}

export function postDaemon(meta, endpoint, headers, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: meta.port,
      path: endpoint,
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', c => (data += c));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data || '{}');
          if (res.statusCode >= 400 && !parsed.error) parsed.error = `Daemon HTTP ${res.statusCode}`;
          resolve(parsed);
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

function pingHealth(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

export async function findRunningDaemon(home = homeDir()) {
  const metaFile = daemonMetaPath(home);
  try {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    process.kill(meta.pid, 0);
    if (await pingHealth(meta.port)) return meta;
    // Process alive or PID recycled, but daemon not healthy: clean stale metadata so ensureDaemon respawns cleanly.
    try { fs.unlinkSync(metaFile); } catch {}
    return null;
  } catch {
    try { if (fs.existsSync(metaFile)) fs.unlinkSync(metaFile); } catch {}
    return null;
  }
}

export async function ensureDaemon(home = homeDir()) {
  ensureMigrated({ home });
  let meta = await findRunningDaemon(home);
  if (meta) return meta;
  fs.mkdirSync(runtimeDir(home), { recursive: true, mode: 0o700 });
  const child = spawn(process.execPath, [HERE, '--serve'], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, USER_STAGE_HOME: home },
  });
  child.unref();
  for (let i = 0; i < 80; i++) {
    meta = await findRunningDaemon(home);
    if (meta) return meta;
    await new Promise(r => setTimeout(r, 75));
  }
  throw new Say('User Stage daemon failed to start.');
}

async function runServer() {
  const home = homeDir();
  ensureMigrated({ home });
  const rtDir = runtimeDir(home);
  fs.mkdirSync(rtDir, { recursive: true, mode: 0o700 });

  const stage = new Stage({ requireVisitorToken: true });
  const directorKey = crypto.randomBytes(32).toString('hex');
  const visitorBridgeKey = crypto.randomBytes(16).toString('hex');
  let last = Date.now();
  let busy = 0;

  const end = async () => {
    try { fs.unlinkSync(daemonMetaPath(home)); } catch {}
    await stage.close().catch(() => {});
    process.exit(0);
  };

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && u.pathname === '/health') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ ok: true, pid: process.pid, visits: stage.visits.size }));
    }
    if (req.method !== 'POST') {
      res.statusCode = 405;
      return res.end('{"error":"Method not allowed"}');
    }
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', async () => {
      last = Date.now();
      busy++;
      let out;
      try {
        const { tool, args = {} } = JSON.parse(body || '{}');

        if (u.pathname === '/visitor') {
          if (req.headers['x-visitor-bridge'] !== visitorBridgeKey) {
            res.statusCode = 403;
            return res.end('{"error":"Unauthorized visitor bridge"}');
          }
          if (!VISITOR_TOOL_NAMES.has(tool)) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: `Tool "${tool}" is forbidden on the visitor endpoint.` }));
          }
          out = await call(stage, tool, args);
        } else if (u.pathname === '/director') {
          if (req.headers['x-director-key'] !== directorKey) {
            res.statusCode = 403;
            return res.end('{"error":"Unauthorized director key"}');
          }
          if (tool === 'stop') {
            res.end('{"text":"Stopped."}');
            busy--;
            return end();
          }
          if (!DIRECTOR_TOOL_NAMES.has(tool) && tool !== 'resume_interrupted') {
            res.statusCode = 403;
            return res.end(JSON.stringify({ error: `Tool "${tool}" is not a director tool.` }));
          }
          out = await call(stage, tool, args);
        } else {
          res.statusCode = 404;
          return res.end('{"error":"Unknown endpoint"}');
        }
      } catch (e) {
        out = { error: e instanceof Say || e?.plain ? e.message : String(e.message || e).split('\n')[0] };
      } finally {
        busy--;
        last = Date.now();
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(out));
    });
  });

  server.requestTimeout = 0;
  server.listen(0, '127.0.0.1', () => {
    atomicWrite(directorKeyPath(home), directorKey + '\n', 0o600);
    atomicWrite(daemonMetaPath(home), JSON.stringify({
      port: server.address().port,
      pid: process.pid,
      visitorBridgeKey,
      startedAt: new Date().toISOString(),
    }, null, 2) + '\n', 0o600);
  });

  setInterval(() => {
    if (!busy && Date.now() - last > 30 * 60e3) end();
  }, 60e3).unref();
  process.on('SIGTERM', end);
  process.on('SIGINT', end);
}

if (process.argv.includes('--serve')) {
  runServer();
}
