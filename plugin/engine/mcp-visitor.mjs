#!/usr/bin/env node
// Capability-scoped VISITOR MCP server (stage-visitor).
// Exposes ONLY VISITOR_TOOLS and forwards ONLY to StageDaemon /visitor (zero director/context access!).
import readline from 'node:readline';
import { VISITOR_TOOLS, VISITOR_TOOL_NAMES } from './tools-schema.mjs';
import { ensureDaemon, postDaemon } from './daemon.mjs';

const out = o => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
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
          serverInfo: { name: 'user-stage-visitor', version: '1.0.0' },
        },
      });
    } else if (method === 'ping') {
      out({ id, result: {} });
    } else if (method === 'tools/list') {
      out({ id, result: { tools: VISITOR_TOOLS.map(({ side, ...t }) => t) } });
    } else if (method === 'tools/call') {
      const toolName = params?.name;
      if (!VISITOR_TOOL_NAMES.has(toolName)) {
        out({
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Access denied: "${toolName}" is not a visitor tool.` }],
          },
        });
      } else {
        try {
          const meta = await ensureDaemon();
          const r = await postDaemon(
            meta,
            '/visitor',
            { 'x-visitor-bridge': meta.visitorBridgeKey },
            { tool: toolName, args: params?.arguments || {} }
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
