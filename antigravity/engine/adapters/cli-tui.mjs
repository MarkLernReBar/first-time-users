// CliTuiAdapter (Priority #1 Non-Web Surface):
// Runs live CLI/TUI tools inside an isolated PTY (Python POSIX pty+termios bridge or node-pty),
// parses ANSI SGR/cursor streams into a cols x rows visual grid, renders crisp raster frames via Darkroom (zero Chromium!),
// and provides a hidden kernel-level inspectGuard (termios ECHO-off password detector + destructive command guard).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { encodeRgbaToJpeg } from '../darkroom.mjs';
import { assertAdapterContract } from './types.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));

const DESTRUCTIVE_CLI_RE = /\b(rm\s+-rf|drop\s+table|drop\s+database|terraform\s+destroy|kubectl\s+delete|git\s+push\s+.*--force|delete\s+account|delete\s+workspace|confirm\s+delete|pay\s+now|stripe\s+charge|publish\s+to\s+prod|deploy\s+--prod)\b/i;

// Minimal 5x7 crisp bitmap font for ASCII 32..126 so terminal rasterization has ZERO system-font or Chromium dependencies!
const FONT_5X7 = {
  ' ': [0,0,0,0,0,0,0], '!': [4,4,4,4,4,0,4], '"': [10,10,0,0,0,0,0], '#': [10,31,10,10,31,10,0],
  '$': [4,15,20,14,5,30,4], '%': [24,25,2,4,8,19,3], '&': [12,18,20,8,21,18,13], "'": [4,4,0,0,0,0,0],
  '(': [2,4,8,8,8,4,2], ')': [8,4,2,2,2,4,8], '*': [0,4,21,14,21,4,0], '+': [0,4,4,31,4,4,0],
  ',': [0,0,0,0,0,4,8], '-': [0,0,0,31,0,0,0], '.': [0,0,0,0,0,0,4], '/': [1,2,2,4,8,8,16],
  '0': [14,17,19,21,25,17,14], '1': [4,12,4,4,4,4,14], '2': [14,17,1,6,8,16,31], '3': [14,17,1,6,1,17,14],
  '4': [2,6,10,18,31,2,2], '5': [31,16,30,1,1,17,14], '6': [6,8,16,30,17,17,14], '7': [31,1,2,4,8,8,8],
  '8': [14,17,17,14,17,17,14], '9': [14,17,17,15,1,2,12], ':': [0,0,4,0,0,4,0], ';': [0,0,4,0,0,4,8],
  '<': [2,4,8,16,8,4,2], '=': [0,0,31,0,31,0,0], '>': [8,4,2,1,2,4,8], '?': [14,17,1,2,4,0,4],
  '@': [14,17,23,21,23,16,14], 'A': [14,17,17,31,17,17,17], 'B': [30,17,17,30,17,17,30], 'C': [14,17,16,16,16,17,14],
  'D': [30,17,17,17,17,17,30], 'E': [31,16,16,30,16,16,31], 'F': [31,16,16,30,16,16,16], 'G': [14,17,16,23,17,17,14],
  'H': [17,17,17,31,17,17,17], 'I': [14,4,4,4,4,4,14], 'J': [7,2,2,2,2,18,12], 'K': [17,18,20,24,20,18,17],
  'L': [16,16,16,16,16,16,31], 'M': [17,27,21,21,17,17,17], 'N': [17,25,21,19,17,17,17], 'O': [14,17,17,17,17,17,14],
  'P': [30,17,17,30,16,16,16], 'Q': [14,17,17,17,21,18,13], 'R': [30,17,17,30,20,18,17], 'S': [15,16,16,14,1,1,30],
  'T': [31,4,4,4,4,4,4], 'U': [17,17,17,17,17,17,14], 'V': [17,17,17,17,17,10,4], 'W': [17,17,17,21,21,27,17],
  'X': [17,17,10,4,10,17,17], 'Y': [17,17,10,4,4,4,4], 'Z': [31,1,2,4,8,16,31], '[': [14,8,8,8,8,8,14],
  '\\': [16,8,8,4,2,2,1], ']': [14,2,2,2,2,2,14], '^': [4,10,17,0,0,0,0], '_': [0,0,0,0,0,0,31],
  '`': [8,4,0,0,0,0,0], 'a': [0,0,14,1,15,17,15], 'b': [16,16,30,17,17,17,30], 'c': [0,0,14,16,16,17,14],
  'd': [1,1,15,17,17,17,15], 'e': [0,0,14,17,31,16,14], 'f': [6,8,28,8,8,8,8], 'g': [0,0,15,17,15,1,14],
  'h': [16,16,30,17,17,17,17], 'i': [4,0,12,4,4,4,14], 'j': [2,0,6,2,2,18,12], 'k': [16,16,18,20,24,20,18],
  'l': [12,4,4,4,4,4,14], 'm': [0,0,26,21,21,21,17], 'n': [0,0,30,17,17,17,17], 'o': [0,0,14,17,17,17,14],
  'p': [0,0,30,17,30,16,16], 'q': [0,0,15,17,15,1,1], 'r': [0,0,22,24,16,16,16], 's': [0,0,14,16,14,1,30],
  't': [8,8,28,8,8,9,6], 'u': [0,0,17,17,17,19,13], 'v': [0,0,17,17,17,10,4], 'w': [0,0,17,17,21,21,10],
  'x': [0,0,17,10,4,10,17], 'y': [0,0,17,17,15,1,14], 'z': [0,0,31,2,4,8,31], '{': [6,8,8,16,8,8,6],
  '|': [4,4,4,4,4,4,4], '}': [12,2,2,1,2,2,12], '~': [0,0,8,21,2,0,0],
};

const ANSI_DARK = [
  [24,26,31], [224,108,117], [152,195,121], [229,192,123], [97,175,239], [198,120,221], [86,182,194], [220,223,228],
  [92,99,112], [244,135,143], [176,220,146], [245,212,146], [130,196,252], [218,148,240], [116,208,218], [255,255,255],
];
const ANSI_LIGHT = [
  [36,41,47], [207,34,46], [17,99,41], [154,103,0], [9,105,218], [130,80,223], [27,124,131], [110,119,129],
  [87,96,106], [164,14,38], [26,127,55], [191,135,0], [33,139,255], [164,117,249], [49,146,170], [250,251,252],
];

// Embedded POSIX PTY bridge using Python 3 stdlib (pty + termios + select + fcntl) — zero C++ build failures on Node 26!
const PTY_HELPER_PY = `
import os, sys, pty, json, select, signal, struct, fcntl, termios, base64

cols = int(sys.argv[1])
rows = int(sys.argv[2])
cwd = sys.argv[3]
cmd = sys.argv[4:]

pid, fd = pty.fork()
if pid == 0:
    os.chdir(cwd)
    os.execvp(cmd[0], cmd)

def set_size(r, c):
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
    except Exception:
        pass

def termios_flags():
    try:
        attrs = termios.tcgetattr(fd)
        return (bool(attrs[3] & termios.ECHO), bool(attrs[3] & termios.ICANON))
    except Exception:
        return (True, True)

set_size(rows, cols)
os.set_blocking(fd, False)
os.set_blocking(sys.stdin.fileno(), False)

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\\n")
    sys.stdout.flush()

send({"type": "ready", "pid": pid})
stdin_buf = b""
last_flags = (True, True)

while True:
    rlist, _, _ = select.select([fd, sys.stdin.fileno()], [], [], 0.05)
    cur_flags = termios_flags()
    if cur_flags != last_flags:
        last_flags = cur_flags
        send({"type": "termios", "echo": cur_flags[0], "icanon": cur_flags[1]})
    if fd in rlist:
        try:
            data = os.read(fd, 8192)
            if not data:
                break
            send({"type": "out", "b64": base64.b64encode(data).decode("ascii"), "echo": cur_flags[0], "icanon": cur_flags[1]})
        except OSError:
            break
    if sys.stdin.fileno() in rlist:
        chunk = os.read(sys.stdin.fileno(), 8192)
        if not chunk:
            break
        stdin_buf += chunk
        while b"\\n" in stdin_buf:
            line, stdin_buf = stdin_buf.split(b"\\n", 1)
            if not line.strip():
                continue
            msg = json.loads(line.decode("utf-8"))
            if msg.get("op") == "write":
                os.write(fd, base64.b64decode(msg["b64"]))
            elif msg.get("op") == "resize":
                set_size(int(msg["rows"]), int(msg["cols"]))
                try: os.kill(pid, signal.SIGWINCH)
                except Exception: pass
            elif msg.get("op") == "kill":
                try: os.kill(pid, signal.SIGTERM)
                except Exception: pass
                sys.exit(0)
    wpid, status = os.waitpid(pid, os.WNOHANG)
    if wpid == pid:
        code = os.WEXITSTATUS(status) if os.WIFEXITED(status) else -1
        send({"type": "exit", "code": code})
        break
`;

class TerminalGrid {
  constructor(cols = 80, rows = 24, dark = true) {
    this.cols = cols;
    this.rows = rows;
    this.dark = dark;
    this.cx = 0;
    this.cy = 0;
    this.fg = dark ? [220, 223, 228] : [36, 41, 47];
    this.bg = dark ? [20, 23, 28] : [250, 251, 252];
    this.bold = false;
    this.scrollback = [];
    this.wraps = 0;
    this.lowContrastChars = 0;
    this.resetGrid();
  }

  resetGrid() {
    const defBg = this.dark ? [20, 23, 28] : [250, 251, 252];
    const defFg = this.dark ? [220, 223, 228] : [36, 41, 47];
    this.cells = Array.from({ length: this.rows }, () =>
      Array.from({ length: this.cols }, () => ({ ch: ' ', fg: defFg, bg: defBg }))
    );
  }

  resize(cols, rows) {
    const old = this.cells;
    this.cols = Math.max(20, Math.min(200, cols));
    this.rows = Math.max(8, Math.min(80, rows));
    this.resetGrid();
    for (let y = 0; y < Math.min(this.rows, old.length); y++) {
      for (let x = 0; x < Math.min(this.cols, old[y].length); x++) {
        this.cells[y][x] = old[y][x];
      }
    }
    this.cx = Math.min(this.cx, this.cols - 1);
    this.cy = Math.min(this.cy, this.rows - 1);
  }

  scrollUp() {
    this.scrollback.push(this.cells[0].map(c => c.ch).join('').trimEnd());
    if (this.scrollback.length > 500) this.scrollback.shift();
    this.cells.shift();
    const defBg = this.dark ? [20, 23, 28] : [250, 251, 252];
    const defFg = this.dark ? [220, 223, 228] : [36, 41, 47];
    this.cells.push(Array.from({ length: this.cols }, () => ({ ch: ' ', fg: defFg, bg: defBg })));
  }

  feed(str) {
    const pal = this.dark ? ANSI_DARK : ANSI_LIGHT;
    const defFg = this.dark ? [220, 223, 228] : [36, 41, 47];
    const defBg = this.dark ? [20, 23, 28] : [250, 251, 252];
    let i = 0;
    while (i < str.length) {
      const ch = str[i];
      if (ch === '\x1b' && str[i + 1] === '[') {
        let j = i + 2;
        while (j < str.length && !/[A-Za-z]/.test(str[j])) j++;
        const params = str.slice(i + 2, j).split(';').map(x => Number(x || 0));
        const code = str[j];
        if (code === 'm') {
          for (let k = 0; k < params.length; k++) {
            const p = params[k];
            if (p === 0) { this.fg = defFg; this.bg = defBg; this.bold = false; }
            else if (p === 1) this.bold = true;
            else if (p >= 30 && p <= 37) this.fg = pal[p - 30 + (this.bold ? 8 : 0)];
            else if (p >= 90 && p <= 97) this.fg = pal[p - 90 + 8];
            else if (p >= 40 && p <= 47) this.bg = pal[p - 40];
            else if (p === 39) this.fg = defFg;
            else if (p === 49) this.bg = defBg;
            else if (p === 38 && params[k + 1] === 2) { this.fg = [params[k + 2] || 0, params[k + 3] || 0, params[k + 4] || 0]; k += 4; }
          }
        } else if (code === 'J' && (params[0] === 2 || params[0] === 3)) {
          this.resetGrid(); this.cx = 0; this.cy = 0;
        } else if (code === 'K') {
          for (let x = this.cx; x < this.cols; x++) this.cells[this.cy][x] = { ch: ' ', fg: defFg, bg: defBg };
        } else if (code === 'H' || code === 'f') {
          this.cy = Math.max(0, Math.min(this.rows - 1, (params[0] || 1) - 1));
          this.cx = Math.max(0, Math.min(this.cols - 1, (params[1] || 1) - 1));
        } else if (code === 'A') this.cy = Math.max(0, this.cy - (params[0] || 1));
        else if (code === 'B') this.cy = Math.min(this.rows - 1, this.cy + (params[0] || 1));
        else if (code === 'C') this.cx = Math.min(this.cols - 1, this.cx + (params[0] || 1));
        else if (code === 'D') this.cx = Math.max(0, this.cx - (params[0] || 1));
        i = j + 1;
        continue;
      }
      if (ch === '\r') { this.cx = 0; i++; continue; }
      if (ch === '\n') {
        this.cy++;
        if (this.cy >= this.rows) { this.scrollUp(); this.cy = this.rows - 1; }
        i++; continue;
      }
      if (ch === '\b' || ch === '\x7f') { this.cx = Math.max(0, this.cx - 1); i++; continue; }
      if (ch.charCodeAt(0) >= 32) {
        if (this.cx >= this.cols) {
          this.wraps++;
          this.cx = 0;
          this.cy++;
          if (this.cy >= this.rows) { this.scrollUp(); this.cy = this.rows - 1; }
        }
        // Track low-contrast ANSI rendering (e.g., dark grey on dark bg or yellow on light bg).
        const fgLum = 0.2126 * this.fg[0] + 0.7152 * this.fg[1] + 0.0722 * this.fg[2];
        const bgLum = 0.2126 * this.bg[0] + 0.7152 * this.bg[1] + 0.0722 * this.bg[2];
        if (ch !== ' ' && Math.abs(fgLum - bgLum) < 42) this.lowContrastChars++;
        this.cells[this.cy][this.cx] = { ch, fg: this.fg, bg: this.bg };
        this.cx++;
      }
      i++;
    }
  }

  plainText() {
    return this.cells.map(row => row.map(c => c.ch).join('').trimEnd()).join('\n');
  }

  activeLine() {
    return this.cells[this.cy]?.map(c => c.ch).join('').trimEnd() || '';
  }

  renderRgba() {
    const scale = 2; // 2x pixel scale -> crisp 12x18 cells
    const cw = 6 * scale;
    const ch = 9 * scale;
    const pad = 16;
    const width = this.cols * cw + pad * 2;
    const height = this.rows * ch + pad * 2;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const bg0 = this.dark ? [20, 23, 28] : [250, 251, 252];
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = bg0[0]; rgba[i + 1] = bg0[1]; rgba[i + 2] = bg0[2]; rgba[i + 3] = 255;
    }

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.cells[r][c];
        const ox = pad + c * cw;
        const oy = pad + r * ch;
        const isCursor = r === this.cy && c === this.cx;
        const bg = isCursor ? cell.fg : cell.bg;
        const fg = isCursor ? cell.bg : cell.fg;

        // Fill cell background.
        for (let py = 0; py < ch; py++) {
          for (let px = 0; px < cw; px++) {
            const idx = ((oy + py) * width + (ox + px)) * 4;
            rgba[idx] = bg[0]; rgba[idx + 1] = bg[1]; rgba[idx + 2] = bg[2]; rgba[idx + 3] = 255;
          }
        }
        // Draw 5x7 glyph at 2x scale.
        const glyph = FONT_5X7[cell.ch] || (cell.ch !== ' ' ? FONT_5X7['?'] : null);
        if (glyph) {
          for (let gy = 0; gy < 7; gy++) {
            const bits = glyph[gy];
            for (let gx = 0; gx < 5; gx++) {
              if (bits & (1 << (4 - gx))) {
                for (let sy = 0; sy < scale; sy++) {
                  for (let sx = 0; sx < scale; sx++) {
                    const idx = ((oy + (gy + 1) * scale + sy) * width + (ox + gx * scale + sx)) * 4;
                    rgba[idx] = fg[0]; rgba[idx + 1] = fg[1]; rgba[idx + 2] = fg[2]; rgba[idx + 3] = 255;
                  }
                }
              }
            }
          }
        }
      }
    }
    return { rgba, width, height };
  }
}

const KEY_SEQUENCES = {
  Enter: '\r', Return: '\r', Tab: '\t', Escape: '\x1b', Backspace: '\x7f',
  ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D',
  'Control+c': '\x03', 'Control+d': '\x04', 'Control+l': '\x0c', 'Control+z': '\x1a',
  Space: ' ',
};

export function createCliTuiAdapter() {
  const state = {
    proc: null,
    grid: null,
    cols: 80,
    rows: 24,
    echo: true,
    icanon: true,
    exited: false,
    exitCode: null,
    capturing: false,
    frames: [],
    lastFrameAt: 0,
    lastRenderAt: 0,
    notes: [],
    errors: [],
    sandboxHome: null,
    hold: [],
    allow: [],
    command: '',
    outputBytes: 0,
  };

  async function captureFrameNow() {
    if (!state.grid) return;
    const { rgba, width, height } = state.grid.renderRgba();
    const jpg = await encodeRgbaToJpeg(rgba, width, height, 82);
    state.lastFrameAt = Date.now();
    state.frames.push({ t: state.lastFrameAt, b: jpg.toString('base64') });
  }

  function sendPty(obj) {
    if (state.proc && !state.exited && state.proc.stdin?.writable && !state.proc.stdin.destroyed) {
      try { state.proc.stdin.write(JSON.stringify(obj) + '\n'); } catch {}
    }
  }

  const adapter = {
    surface: 'cli_tui',
    get busy() { return 0; },
    get lastFrameAt() { return state.lastFrameAt; },
    captureFrames() { return state.frames || []; },
    get errors() { return state.errors; },
    consumeNotes() { const out = [...state.notes]; state.notes = []; return out; },

    async open(spec = {}) {
      const m = String(spec.device || '80x24').match(/^(\d+)x(\d+)$/i);
      state.cols = m ? Number(m[1]) : 80;
      state.rows = m ? Number(m[2]) : 24;
      state.grid = new TerminalGrid(state.cols, state.rows, spec.dark !== false);
      state.hold = (spec.hold || []).map(x => String(x).toLowerCase());
      state.allow = (spec.allow || []).map(x => String(x).toLowerCase());

      // Isolated sandbox $HOME so CLI tools cannot clobber real host dotfiles.
      state.sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), 'us-cli-home-'));
      if (spec.memory_snapshot && fs.existsSync(spec.memory_snapshot)) {
        fs.cpSync(spec.memory_snapshot, state.sandboxHome, { recursive: true });
      }

      const rawCmd = spec.command || spec.url;
      if (!rawCmd) {
        const err = new Error('cli_tui surface requires a command (e.g. "node demo-cli.mjs") or url.');
        err.plain = true;
        throw err;
      }
      state.command = String(rawCmd).replace(/^cli:\/\//i, '');
      const cwd = spec.cwd ? path.resolve(spec.cwd) : process.cwd();
      const shellCmd = ['/bin/sh', '-c', state.command];

      state.proc = spawn('python3', ['-u', '-c', PTY_HELPER_PY, String(state.cols), String(state.rows), cwd, ...shellCmd], {
        env: {
          ...process.env,
          HOME: state.sandboxHome,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          ...(spec.less_motion ? { NO_COLOR: '1' } : {}),
          ...(spec.resolvedAuth?.env || {}),
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      state.proc.stdin.on('error', () => {});
      state.proc.on('exit', () => { state.exited = true; });

      let buf = '';
      let renderTimer = null;
      await new Promise((resolve, reject) => {
        const to = setTimeout(() => reject(new Error('CLI PTY failed to start within 5s')), 5000);
        state.proc.stdout.setEncoding('utf8');
        state.proc.stdout.on('data', chunk => {
          buf += chunk;
          let nl;
          while ((nl = buf.indexOf('\n')) !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            let msg;
            try { msg = JSON.parse(line); } catch { continue; }
            if (msg.type === 'ready') { clearTimeout(to); resolve(); }
            else if (msg.type === 'termios') { state.echo = Boolean(msg.echo); state.icanon = Boolean(msg.icanon); }
            else if (msg.type === 'out') {
              if (typeof msg.echo === 'boolean') state.echo = msg.echo;
              if (typeof msg.icanon === 'boolean') state.icanon = msg.icanon;
              const raw = Buffer.from(msg.b64, 'base64').toString('utf8');
              state.outputBytes += raw.length;
              state.grid.feed(raw);
              state.lastFrameAt = Date.now();
              if (state.capturing && !renderTimer) {
                renderTimer = setTimeout(() => {
                  renderTimer = null;
                  captureFrameNow().catch(() => {});
                }, 33); // 30 fps cap on PTY flush
              }
            } else if (msg.type === 'exit') {
              state.exited = true;
              state.exitCode = msg.code;
              if (msg.code !== 0) state.errors.push({ at: Date.now(), error: `CLI exited with code ${msg.code}` });
            }
          }
        });
        state.proc.on('error', e => { clearTimeout(to); reject(e); });
      });

      // Wait until initial CLI output arrives (up to 1500ms) then settle briefly.
      const waitEnd = Date.now() + 1500;
      while (state.outputBytes === 0 && !state.exited && Date.now() < waitEnd) await sleep(30);
      await sleep(150);
      const { width, height } = state.grid.renderRgba();
      return { url: `cli://${state.command}`, width, height, dpr: 1, picture: [width, height], machineFrameMs: 16.7 };
    },

    async navigate() { return { error: null }; },
    async checkNewTab() { return false; },
    async currentLocation() { return `cli://${state.command.split(' ')[0]}`; },
    async readVisibleTextSample() { return state.grid ? state.grid.plainText() : ''; },

    async snapshotState(destPath) {
      if (!state.sandboxHome || !fs.existsSync(state.sandboxHome)) return;
      fs.rmSync(destPath, { recursive: true, force: true });
      fs.cpSync(state.sandboxHome, destPath, { recursive: true });
    },

    async restoreState(srcPath) {
      if (!state.sandboxHome || !fs.existsSync(srcPath)) return;
      fs.cpSync(srcPath, state.sandboxHome, { recursive: true });
    },

    async startCapture() {
      state.frames = [];
      state.capturing = true;
      await captureFrameNow();
    },

    async stopCapture() {
      state.capturing = false;
      await captureFrameNow();
      return { frames: state.frames };
    },

    async screenshot() {
      const { rgba, width, height } = state.grid.renderRgba();
      const buffer = await encodeRgbaToJpeg(rgba, width, height, 84);
      return { buffer, width, height, dpr: 1 };
    },

    async inspectGuard(_point, pendingInput = '') {
      const active = state.grid ? state.grid.activeLine() : '';
      const screenTail = state.grid ? state.grid.plainText().split('\n').slice(-4).join(' ') : '';
      const combined = `${active} ${pendingInput}`.trim();
      const low = combined.toLowerCase();
      const isPassword = (!state.echo && state.icanon) || /password|passphrase|secret key|api token|passcode/i.test(active);
      const explicitlyAllowed = state.allow.some(a => low.includes(a));
      const isDestructive = !explicitlyAllowed && (
        DESTRUCTIVE_CLI_RE.test(combined) ||
        state.hold.some(h => low.includes(h)) ||
        (/\b(delete|destroy|drop|purge|pay)\b/i.test(screenTail) && /\(y\/n\)|confirm/i.test(screenTail) && /^y(es)?$/i.test(String(pendingInput).trim()))
      );
      return {
        label: combined.slice(0, 80),
        role: 'terminal',
        origin: 'cli_tui',
        isPassword,
        isPayment: /card number|cvv|stripe/i.test(active),
        isDestructive,
        activeInput: true,
        targetWidth: 120,
        targetHeight: 24,
      };
    },

    allowLabel(label) {
      if (label) state.allow.push(String(label).toLowerCase());
    },

    async act(action) {
      let pressedAt = Date.now();
      if (action.kind === 'type') {
        const guard = await adapter.inspectGuard(null, action.text);
        if (guard.isPassword) {
          const err = new Error('The terminal turned off echo (password prompt). You do not type passwords here.');
          err.plain = true;
          throw err;
        }
        if (guard.isDestructive && action.enter) {
          const err = new Error(`You were about to run "${guard.label}". It would do something real, so this session stops your hand here.`);
          err.plain = true;
          throw err;
        }
        for (const ch of String(action.text)) {
          sendPty({ op: 'write', b64: Buffer.from(ch).toString('base64') });
          await sleep(action.delayMs ?? 20);
        }
        if (action.enter) {
          pressedAt = Date.now();
          sendPty({ op: 'write', b64: Buffer.from('\r').toString('base64') });
        }
        return { pressedAt };
      }

      if (action.kind === 'press') {
        const seq = KEY_SEQUENCES[action.key] || action.key;
        if (seq === '\r') {
          const guard = await adapter.inspectGuard(null, '');
          if (guard.isDestructive) {
            const err = new Error(`You were about to run "${guard.label}". It would do something real, so this session stops your hand here.`);
            err.plain = true;
            throw err;
          }
        }
        pressedAt = Date.now();
        sendPty({ op: 'write', b64: Buffer.from(seq).toString('base64') });
        return { pressedAt };
      }

      if (action.kind === 'gesture' && action.gesture === 'resize' && action.width && action.height) {
        const cols = Math.round(action.width);
        const rows = Math.round(action.height);
        state.cols = cols;
        state.rows = rows;
        state.grid.resize(cols, rows);
        sendPty({ op: 'resize', cols, rows });
        await sleep(120);
        return { pressedAt };
      }

      if (action.kind === 'wait') {
        await sleep(action.ms || 1500);
        return { pressedAt };
      }

      if (action.kind === 'click') {
        // SGR mouse press/release for mouse-enabled TUIs (convert pixel coords -> 1-based col/row).
        const col = Math.max(1, Math.min(state.cols, Math.floor((action.x - 16) / 12) + 1));
        const row = Math.max(1, Math.min(state.rows, Math.floor((action.y - 16) / 18) + 1));
        sendPty({ op: 'write', b64: Buffer.from(`\x1b[<0;${col};${row}M\x1b[<0;${col};${row}m`).toString('base64') });
        return { pressedAt };
      }

      return { pressedAt };
    },

    async telemetry() {
      return {
        terminal_size: `${state.cols}x${state.rows}`,
        line_wraps: state.grid?.wraps || 0,
        low_contrast_chars: state.grid?.lowContrastChars || 0,
        echo_enabled: state.echo,
        exited: state.exited,
        exit_code: state.exitCode,
      };
    },

    async close() {
      const p = state.proc;
      if (p) {
        try { sendPty({ op: 'kill' }); } catch {}
        state.exited = true;
        state.proc = null;
        try { p.stdin?.end(); } catch {}
        try { p.kill('SIGTERM'); } catch {}
      }
      if (state.sandboxHome) {
        fs.rmSync(state.sandboxHome, { recursive: true, force: true });
        state.sandboxHome = null;
      }
    },
  };

  return assertAdapterContract(adapter);
}
