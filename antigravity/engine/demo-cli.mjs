#!/usr/bin/env node
// Companion intentionally flawed CLI/TUI tool for testing CliTuiAdapter (analogous to demo.html).
// Pass --smooth for the polished version (clear help, fast progress, high contrast).
import readline from 'node:readline';

const smooth = process.argv.includes('--smooth');
const dim = s => smooth ? `\x1b[37m${s}\x1b[0m` : `\x1b[38;2;45;48;54m${s}\x1b[0m`; // brutal low contrast in rough mode!

process.stdout.write('\x1b[2J\x1b[H');
process.stdout.write('\x1b[1;36mHalden CLI v0.4\x1b[0m\n');
process.stdout.write(smooth
  ? 'Commands: list | create <name> | login | delete-all | quit\n\n'
  : dim('hint: try spc:ls, spc:mk <slug>, auth:tok, purge, or q (requires TTY >= 120 cols for table alignment)\n\n')
);

const spaces = ['Q1-Roadmap', 'Website-Redesign'];
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'halden> ' });
rl.prompt();

rl.on('line', line => {
  const cmd = line.trim();
  if (!cmd) { rl.prompt(); return; }
  if (cmd === 'quit' || cmd === 'q') {
    process.stdout.write('Goodbye.\n');
    process.exit(0);
  }
  if (cmd === 'list' || cmd === 'spc:ls') {
    if (!smooth) {
      // 2.2s silent stall with zero feedback!
      setTimeout(() => {
        process.stdout.write(`ID | NAME | STATUS | OWNER | UPDATED_AT | WORKSPACE_SCOPE_IDENTIFIER_LONG_OVERFLOW_COLUMN\n`);
        for (const s of spaces) process.stdout.write(`01 | ${s} | active | unassigned | 2026-12-29 | org_halden_prod_default_workspace_123456789\n`);
        rl.prompt();
      }, 2200);
      return;
    }
    process.stdout.write('Loading spaces...\n');
    setTimeout(() => {
      for (const s of spaces) process.stdout.write(`- ${s} (active)\n`);
      rl.prompt();
    }, 180);
    return;
  }
  if (cmd.startsWith('create ') || cmd.startsWith('spc:mk ')) {
    const name = cmd.split(/\s+/).slice(1).join(' ');
    spaces.push(name);
    process.stdout.write(`\x1b[32mCreated space "${name}".\x1b[0m\n`);
    rl.prompt();
    return;
  }
  if (cmd === 'login' || cmd === 'auth:tok') {
    process.stdout.write('Password: ');
    // Turn off terminal echo so kernel termios ECHO flag drops (tests CliTuiAdapter password guard!).
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    return;
  }
  if (cmd === 'delete-all' || cmd === 'purge') {
    process.stdout.write('\x1b[31mConfirm delete all spaces? (y/n): \x1b[0m');
    return;
  }
  process.stdout.write(smooth ? `Unknown command "${cmd}". Try: list, create <name>, quit.\n` : `ERR_SYNTAX_04: invalid verb "${cmd}"\n`);
  rl.prompt();
});
