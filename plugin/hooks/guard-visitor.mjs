#!/usr/bin/env node
// Claude Code PreToolUse defense-in-depth hook:
// Blocks any call to stage-director carrying a visitor capability `token` argument.
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => (raw += c));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const toolName = String(input.tool_name || '');
    const args = input.tool_input || {};
    if (/stage-director/i.test(toolName) && args && typeof args === 'object' && 'token' in args) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: 'Visitor subagents cannot invoke stage-director tools. Use stage-visitor only.',
        },
      }) + '\n');
      return;
    }
  } catch {}
  process.stdout.write('{}\n');
});
