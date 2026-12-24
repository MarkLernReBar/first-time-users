// Speaks MCP over stdin and stdout, so visitors can be given these tools and nothing else.
import readline from 'node:readline';
import { Stage, TOOLS, call, Say } from './stage.mjs';
const stage = new Stage(), out = o => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
let busy = 0, ended = false; const bye = async () => { await stage.close().catch(() => {}); process.exit(0); };
readline.createInterface({ input: process.stdin }).on('line', async l => {
  let m; try { m = JSON.parse(l); } catch { return; } const { id, method, params } = m; if (id === undefined) return; busy++;
  try {
    if (method === 'initialize') out({ id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'first-time-users-stage', version: '0.1.0' } } });
    else if (method === 'ping') out({ id, result: {} });
    else if (method === 'tools/list') out({ id, result: { tools: TOOLS.map(({ side, ...t }) => t) } });
    else if (method === 'tools/call') { try { const r = await call(stage, params.name, params.arguments || {}); out({ id, result: { content: [{ type: 'text', text: r.text }, ...(r.images || []).map(d => ({ type: 'image', data: d, mimeType: 'image/jpeg' }))] } }); } catch (e) { out({ id, result: { isError: true, content: [{ type: 'text', text: e instanceof Say ? e.message : 'Something broke: ' + String(e.message).split('\n')[0] }] } }); } }
    else out({ id, error: { code: -32601, message: 'Not supported' } });
  } finally { busy--; if (ended && !busy) bye(); }
}).on('close', () => { ended = true; if (!busy) bye(); });
process.on('SIGTERM', bye); process.on('SIGINT', bye);
