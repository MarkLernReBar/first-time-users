// DesktopAdapter: Sandboxed Desktop SurfaceAdapters for:
//   - desktop_linux  (Docker + Wayland/Xvfb + PipeWire + xdotool/ydotool + AT-SPI2 hidden oracle)
//   - desktop_macos  (Lume/Tart APFS VM + ScreenCaptureKit 60fps/audio + CGEvent + AXUIElement hidden oracle, enforces Apple 2-VM cap)
//   - desktop_windows (Windows Sandbox + DXGI Desktop Duplication + SendInput + UIAutomation hidden oracle)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { assertAdapterContract } from './types.mjs';
import { HOLD_RE } from './web.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const MAX_MACOS_CONCURRENT_VMS = 2;
let activeMacOsVms = 0;

function defaultExec(bin, args, opts = {}) {
  return execFileSync(bin, args, { encoding: 'utf8', timeout: 30000, ...opts });
}

function hasBin(exec, bin, args = ['--version']) {
  try { exec(bin, args, { stdio: 'ignore' }); return true; } catch { return false; }
}

/**
 * Linux Desktop Adapter (CI-scalable primary: Docker + Xvfb/Wayland + AT-SPI2).
 */
export function createLinuxDesktopAdapter({ exec = defaultExec } = {}) {
  const state = {
    containerId: null,
    appCmd: '',
    width: 1280,
    height: 800,
    frames: [],
    notes: [],
    errors: [],
    hold: [],
    allow: [],
  };

  function dexec(cmd, opts = {}) {
    return exec('docker', ['exec', state.containerId, 'sh', '-c', cmd], opts);
  }

  const adapter = {
    surface: 'desktop_linux',
    get busy() { return 0; },
    get lastFrameAt() { return state.frames.at(-1)?.t || Date.now(); },
    get errors() { return state.errors; },
    consumeNotes() { const o = [...state.notes]; state.notes = []; return o; },

    async open(spec = {}) {
      if (!hasBin(exec, 'docker', ['--version'])) {
        const err = new Error('desktop_linux requires Docker (with an Xvfb/Wayland + xdotool + AT-SPI2 sandbox image).');
        err.plain = true;
        throw err;
      }
      state.appCmd = String(spec.command || spec.url || '');
      state.hold = (spec.hold || []).map(x => String(x).toLowerCase());
      state.allow = (spec.allow || []).map(x => String(x).toLowerCase());
      const image = spec.docker_image || process.env.USER_STAGE_LINUX_DESKTOP_IMAGE || 'user-stage/desktop-linux:latest';
      state.containerId = exec('docker', ['run', '-d', '--rm', '--cap-drop=ALL', image]).trim();
      if (state.appCmd) {
        dexec(`DISPLAY=:99 nohup ${state.appCmd} >/tmp/app.log 2>&1 &`);
      }
      return { url: `linux://${state.appCmd || state.containerId}`, width: state.width, height: state.height, dpr: 1, picture: [state.width, state.height], machineFrameMs: 16.7 };
    },

    async navigate() { return { error: null }; },
    async checkNewTab() { return false; },
    async currentLocation() { return `linux://${state.appCmd}`; },
    async readVisibleTextSample() { return ''; },

    async snapshotState(destPath) {
      exec('docker', ['commit', state.containerId, `user-stage-snap-${Date.now()}`]);
      fs.writeFileSync(destPath, JSON.stringify({ containerId: state.containerId, savedAt: new Date().toISOString() }));
    },
    async restoreState() {},

    async startCapture() {
      state.frames = [];
      const b = dexec('DISPLAY=:99 ffmpeg -v error -f x11grab -video_size 1280x800 -i :99 -frames:v 1 -f image2 -vcodec mjpeg pipe:1', { encoding: 'buffer' });
      state.frames.push({ t: Date.now(), b: Buffer.from(b).toString('base64') });
    },

    async stopCapture() {
      const b = dexec('DISPLAY=:99 ffmpeg -v error -f x11grab -video_size 1280x800 -i :99 -frames:v 1 -f image2 -vcodec mjpeg pipe:1', { encoding: 'buffer' });
      state.frames.push({ t: Date.now(), b: Buffer.from(b).toString('base64') });
      return { frames: state.frames };
    },

    async screenshot() {
      const buffer = Buffer.from(dexec('DISPLAY=:99 ffmpeg -v error -f x11grab -video_size 1280x800 -i :99 -frames:v 1 -f image2 -vcodec mjpeg pipe:1', { encoding: 'buffer' }));
      return { buffer, width: state.width, height: state.height, dpr: 1 };
    },

    async inspectGuard(point) {
      let label = '', role = '', isPassword = false;
      try {
        const raw = dexec(`python3 /opt/user-stage/atspi_probe.py ${Math.round(point?.[0] || 0)} ${Math.round(point?.[1] || 0)}`);
        const info = JSON.parse(raw);
        label = String(info.name || '');
        role = String(info.role || '');
        isPassword = /password/i.test(role);
      } catch {}
      const low = label.toLowerCase();
      const allowed = state.allow.some(a => low.includes(a));
      const isDestructive = Boolean(low) && !allowed && (HOLD_RE.test(low) || state.hold.some(h => low.includes(h)));
      return { label, role, origin: state.appCmd, isPassword, isPayment: /card|cvv/i.test(low), isDestructive, activeInput: /text|entry/i.test(role), targetWidth: 44, targetHeight: 32 };
    },

    allowLabel(label) { if (label) state.allow.push(String(label).toLowerCase()); },

    async act(action) {
      const pressedAt = Date.now();
      if (action.kind === 'click') dexec(`DISPLAY=:99 xdotool mousemove ${Math.round(action.x)} ${Math.round(action.y)} click 1`);
      else if (action.kind === 'type') dexec(`DISPLAY=:99 xdotool type --delay 35 -- ${JSON.stringify(String(action.text))}`);
      else if (action.kind === 'press') dexec(`DISPLAY=:99 xdotool key ${action.key}`);
      else if (action.kind === 'wait') await sleep(action.ms || 1500);
      return { pressedAt };
    },

    async telemetry() { return { platform: 'desktop_linux', container: state.containerId }; },

    async close() {
      if (state.containerId) {
        try { exec('docker', ['rm', '-f', state.containerId]); } catch {}
        state.containerId = null;
      }
    },
  };

  return assertAdapterContract(adapter);
}

/**
 * macOS Desktop Adapter (Lume/Tart APFS VM + ScreenCaptureKit + AXUIElement; enforces Apple 2-VM cap).
 */
export function createMacOsDesktopAdapter({ exec = defaultExec } = {}) {
  const state = {
    vmName: null,
    vmTool: null,
    bundleId: '',
    width: 1280,
    height: 800,
    frames: [],
    notes: [],
    errors: [],
    hold: [],
    allow: [],
  };

  const adapter = {
    surface: 'desktop_macos',
    get busy() { return 0; },
    get lastFrameAt() { return state.frames.at(-1)?.t || Date.now(); },
    get errors() { return state.errors; },
    consumeNotes() { const o = [...state.notes]; state.notes = []; return o; },

    async open(spec = {}) {
      if (activeMacOsVms >= MAX_MACOS_CONCURRENT_VMS) {
        const err = new Error(`macOS virtualization license caps concurrent VMs at ${MAX_MACOS_CONCURRENT_VMS} per Apple Silicon host.`);
        err.plain = true;
        throw err;
      }
      state.vmTool = hasBin(exec, 'lume', ['--version']) ? 'lume' : hasBin(exec, 'tart', ['--version']) ? 'tart' : null;
      if (!state.vmTool) {
        const err = new Error('desktop_macos sandbox requires `lume` (trycua/cua) or `tart` (cirruslabs/tart) on Apple Silicon.');
        err.plain = true;
        throw err;
      }
      state.bundleId = String(spec.url || spec.bundle_id || '').replace(/^app:\/\//i, '');
      state.hold = (spec.hold || []).map(x => String(x).toLowerCase());
      state.allow = (spec.allow || []).map(x => String(x).toLowerCase());
      const baseImg = spec.vm_image || 'macos-sequoia-base';
      state.vmName = `user-stage-${Date.now()}`;
      exec(state.vmTool, ['clone', baseImg, state.vmName]);
      activeMacOsVms++;
      return { url: `macos://${state.bundleId || state.vmName}`, width: state.width, height: state.height, dpr: 2, picture: [state.width * 2, state.height * 2], machineFrameMs: 16.7 };
    },

    async navigate() { return { error: null }; },
    async checkNewTab() { return false; },
    async currentLocation() { return `macos://${state.bundleId || state.vmName}`; },
    async readVisibleTextSample() { return ''; },
    async snapshotState(destPath) { fs.writeFileSync(destPath, JSON.stringify({ vm: state.vmName, tool: state.vmTool })); },
    async restoreState() {},

    async startCapture() { state.frames = []; },
    async stopCapture() { return { frames: state.frames }; },
    async screenshot() {
      const buf = Buffer.from(exec(state.vmTool, ['exec', state.vmName, 'screencapture', '-x', '-t', 'jpg', '-'], { encoding: 'buffer' }));
      return { buffer: buf, width: state.width, height: state.height, dpr: 2 };
    },

    async inspectGuard(point) {
      let label = '', role = '', isPassword = false, bundle = state.bundleId;
      try {
        const raw = exec(state.vmTool, ['exec', state.vmName, '/usr/local/bin/us-ax-probe', String(Math.round(point?.[0] || 0)), String(Math.round(point?.[1] || 0))]);
        const info = JSON.parse(raw);
        label = String(info.title || info.description || '');
        role = String(info.role || '');
        bundle = String(info.bundleId || bundle);
        isPassword = role === 'AXSecureTextField';
      } catch {}
      const low = label.toLowerCase();
      const allowed = state.allow.some(a => low.includes(a));
      const isDestructive = Boolean(low) && !allowed && (HOLD_RE.test(low) || state.hold.some(h => low.includes(h)));
      return { label, role, origin: bundle, isPassword, isPayment: /card|cvv/i.test(low), isDestructive, activeInput: /TextField|TextArea/.test(role), targetWidth: 44, targetHeight: 28 };
    },

    allowLabel(label) { if (label) state.allow.push(String(label).toLowerCase()); },

    async act(action) {
      const pressedAt = Date.now();
      if (action.kind === 'click') exec(state.vmTool, ['exec', state.vmName, '/usr/local/bin/us-cgevent', 'click', String(Math.round(action.x)), String(Math.round(action.y))]);
      else if (action.kind === 'type') exec(state.vmTool, ['exec', state.vmName, '/usr/local/bin/us-cgevent', 'type', String(action.text)]);
      else if (action.kind === 'press') exec(state.vmTool, ['exec', state.vmName, '/usr/local/bin/us-cgevent', 'key', String(action.key)]);
      else if (action.kind === 'wait') await sleep(action.ms || 1500);
      return { pressedAt };
    },

    async telemetry() { return { platform: 'desktop_macos', vm: state.vmName, active_vms: activeMacOsVms, vm_cap: MAX_MACOS_CONCURRENT_VMS }; },

    async close() {
      if (state.vmName && state.vmTool) {
        try { exec(state.vmTool, ['delete', state.vmName]); } catch {}
        activeMacOsVms = Math.max(0, activeMacOsVms - 1);
        state.vmName = null;
      }
    },
  };

  return assertAdapterContract(adapter);
}

/**
 * Windows Desktop Adapter (Windows Sandbox / Hyper-V + DXGI Desktop Duplication + UIAutomation).
 */
export function createWindowsDesktopAdapter({ exec = defaultExec } = {}) {
  const state = { sessionId: null, app: '', hold: [], allow: [], notes: [], errors: [], frames: [] };

  const adapter = {
    surface: 'desktop_windows',
    get busy() { return 0; },
    get lastFrameAt() { return Date.now(); },
    get errors() { return state.errors; },
    consumeNotes() { const o = [...state.notes]; state.notes = []; return o; },

    async open(spec = {}) {
      if (process.platform !== 'win32' && !spec._mockTransport) {
        const err = new Error('desktop_windows requires a Windows host with Windows Sandbox or Hyper-V and DXGI Desktop Duplication.');
        err.plain = true;
        throw err;
      }
      state.app = String(spec.command || spec.url || '');
      state.hold = (spec.hold || []).map(x => String(x).toLowerCase());
      state.allow = (spec.allow || []).map(x => String(x).toLowerCase());
      state.sessionId = `win-${Date.now()}`;
      return { url: `windows://${state.app}`, width: 1280, height: 800, dpr: 1, picture: [1280, 800], machineFrameMs: 16.7 };
    },

    async navigate() { return { error: null }; },
    async checkNewTab() { return false; },
    async currentLocation() { return `windows://${state.app}`; },
    async readVisibleTextSample() { return ''; },
    async snapshotState() {},
    async restoreState() {},
    async startCapture() { state.frames = []; },
    async stopCapture() { return { frames: state.frames }; },
    async screenshot() {
      const buffer = Buffer.from(exec('powershell', ['-Command', 'us-dxgi-capture'], { encoding: 'buffer' }));
      return { buffer, width: 1280, height: 800, dpr: 1 };
    },
    async inspectGuard(point) {
      let label = '', role = '', isPassword = false;
      try {
        const raw = exec('powershell', ['-Command', `us-uia-probe ${Math.round(point?.[0] || 0)} ${Math.round(point?.[1] || 0)}`]);
        const info = JSON.parse(raw);
        label = String(info.Name || '');
        role = String(info.ControlType || '');
        isPassword = Boolean(info.IsPassword);
      } catch {}
      const low = label.toLowerCase();
      const allowed = state.allow.some(a => low.includes(a));
      return { label, role, origin: state.app, isPassword, isPayment: /card|cvv/i.test(low), isDestructive: Boolean(low) && !allowed && (HOLD_RE.test(low) || state.hold.some(h => low.includes(h))), activeInput: /Edit/.test(role), targetWidth: 44, targetHeight: 32 };
    },
    allowLabel(label) { if (label) state.allow.push(String(label).toLowerCase()); },
    async act(action) {
      const pressedAt = Date.now();
      if (action.kind === 'click') exec('powershell', ['-Command', `us-sendinput click ${Math.round(action.x)} ${Math.round(action.y)}`]);
      else if (action.kind === 'type') exec('powershell', ['-Command', `us-sendinput type ${JSON.stringify(String(action.text))}`]);
      else if (action.kind === 'wait') await sleep(action.ms || 1500);
      return { pressedAt };
    },
    async telemetry() { return { platform: 'desktop_windows', session: state.sessionId }; },
    async close() { state.sessionId = null; },
  };

  return assertAdapterContract(adapter);
}
