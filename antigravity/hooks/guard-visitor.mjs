#!/usr/bin/env node
// Antigravity PreToolUse defense-in-depth hook:
// Blocks any call to stage-director that carries a visitor `token` argument (signal of a confused or prompt-injected visitor).
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => (raw += c));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const toolInput = input.toolInput || input.arguments || {};
    const server = String(toolInput.ServerName || toolInput.serverName || '');
    const args = toolInput.Arguments || toolInput.arguments || {};
    if (/stage-director/i.test(server) && args && typeof args === 'object' && 'token' in args && !('director_key' in args)) {
      process.stdout.write(JSON.stringify({
        decision: 'deny',
        reason: 'Visitor subagents cannot invoke stage-director tools. Use user-stage_stage-visitor only.',
      }) + '\n');
      return;
    }
  } catch {}
  process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
});
