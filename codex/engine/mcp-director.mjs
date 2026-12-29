#!/usr/bin/env node
// Capability-scoped DIRECTOR MCP server (stage-director).
// Exposes ONLY DIRECTOR_TOOLS. When USER_STAGE_DIRECTOR_HANDSHAKE=1 (Antigravity mode),
// requires the caller to present the 32-byte key from ~/.user-stage/runtime/director.key
// (proving filesystem read_file access, which synthetic-user subagents lack).
import fs from 'node:fs';
import readline from 'node:readline';
import { DIRECTOR_TOOLS, DIRECTOR_TOOL_NAMES } from './tools-schema.mjs';
import { ensureDaemon, postDaemon, directorKeyPath } from './daemon.mjs';
import { homeDir, clientTag } from './migrate.mjs';

const out = o => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
const requireHandshake = process.env.USER_STAGE_DIRECTOR_HANDSHAKE === '1';
let handshakeVerified = false;
let busy = 0;
let ended = false;
const bye = () => process.exit(0);

readline.createInterface({ input: process.stdin }).on('line', async line => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return;
  busy++;
  try {
    if (method === 'initialize') {
      out({
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'user-stage-director', version: '1.0.0' },
        },
      });
    } else if (method === 'ping') {
      out({ id, result: {} });
    } else if (method === 'tools/list') {
      out({ id, result: { tools: DIRECTOR_TOOLS.map(({ side, ...t }) => t) } });
    } else if (method === 'tools/call') {
      const toolName = params?.name;
      const args = { ...(params?.arguments || {}) };

      if (!DIRECTOR_TOOL_NAMES.has(toolName) && toolName !== 'resume_interrupted') {
        out({
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Tool "${toolName}" is not available on stage-director.` }],
          },
        });
      } else {
        try {
          const home = homeDir();
          const meta = await ensureDaemon(home);
          const keyFile = directorKeyPath(home);
          const realKey = fs.readFileSync(keyFile, 'utf8').trim();

          if (requireHandshake && !handshakeVerified) {
            const supplied = String(args.director_key || '').trim();
            if (!supplied || supplied !== realKey) {
              out({
                id,
                result: {
                  isError: true,
                  content: [{
                    type: 'text',
                    text: `Director handshake required. Read the coordinator key from ${keyFile} using read_file and pass it as director_key. (Visitor subagents have no read_file access and cannot unlock stage-director.)`,
                  }],
                },
              });
              return;
            }
            handshakeVerified = true;
          }
          delete args.director_key;
          if ((toolName.startsWith('context_') || toolName === 'calibration_record') && !args.source) {
            args.source = clientTag();
          }

          const r = await postDaemon(
            meta,
            '/director',
            { 'x-director-key': realKey },
            { tool: toolName, args }
          );
          if (r.error) {
            out({ id, result: { isError: true, content: [{ type: 'text', text: r.error }] } });
          } else {
            out({
              id,
              result: {
                content: [
                  { type: 'text', text: r.text || '' },
                  ...(r.images || []).map(d => ({ type: 'image', data: d, mimeType: 'image/jpeg' })),
                ],
              },
            });
          }
        } catch (e) {
          out({ id, result: { isError: true, content: [{ type: 'text', text: String(e.message || e).split('\n')[0] }] } });
        }
      }
    } else {
      out({ id, error: { code: -32601, message: 'Not supported' } });
    }
  } finally {
    busy--;
    if (ended && !busy) bye();
  }
}).on('close', () => {
  ended = true;
  if (!busy) bye();
});

process.on('SIGTERM', bye);
process.on('SIGINT', bye);
