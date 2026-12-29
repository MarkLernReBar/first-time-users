// MobileAdapter: Unified SurfaceAdapter for iOS Simulator (xcrun simctl + idb/WDA)
// and Android Emulator (adb + scrcpy H.264/Opus + UIAutomator2).
// Accepts an injectable `exec` runner so CI tests verify full SurfaceAdapter conformance without requiring live emulators.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assertAdapterContract } from './types.mjs';
import { HOLD_RE } from './web.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));

function defaultExec(bin, args, opts = {}) {
  return execFileSync(bin, args, { encoding: 'utf8', timeout: 25000, ...opts });
}

function hasBin(exec, bin, probeArgs = ['--version']) {
  try { exec(bin, probeArgs, { stdio: 'ignore' }); return true; } catch { return false; }
}

/**
 * iOS Simulator Adapter (macOS host with Xcode `xcrun simctl` + optional Meta `idb` / WDA).
 */
export function createIosAdapter({ exec = defaultExec } = {}) {
  const state = {
    udid: null,
    cloned: false,
    bundleId: '',
    width: 390,
    height: 844,
    dpr: 3,
    frames: [],
    capturing: false,
    timer: null,
    notes: [],
    errors: [],
    hold: [],
    allow: [],
    imeRect: null,
  };

  async function takePng() {
    const tmp = path.join(os.tmpdir(), `us-ios-${process.pid}-${Date.now()}.png`);
    try {
      exec('xcrun', ['simctl', 'io', state.udid, 'screenshot', '--type=jpeg', tmp]);
      return fs.readFileSync(tmp);
    } finally {
      try { fs.unlinkSync(tmp); } catch {}
    }
  }

  const adapter = {
    surface: 'mobile_ios',
    get busy() { return 0; },
    get lastFrameAt() { return state.frames.at(-1)?.t || Date.now(); },
    get errors() { return state.errors; },
    consumeNotes() { const o = [...state.notes]; state.notes = []; return o; },

    async open(spec = {}) {
      if (!hasBin(exec, 'xcrun', ['simctl', 'help'])) {
        const err = new Error('iOS Simulator testing requires macOS with Xcode Command Line Tools (`xcrun simctl`).');
        err.plain = true;
        throw err;
      }
      state.bundleId = String(spec.url || spec.bundle_id || '').replace(/^app:\/\//i, '');
      state.hold = (spec.hold || []).map(x => String(x).toLowerCase());
      state.allow = (spec.allow || []).map(x => String(x).toLowerCase());
      state.udid = spec.udid || 'booted';

      if (spec.clone_from_udid) {
        state.udid = exec('xcrun', ['simctl', 'clone', spec.clone_from_udid, `user-stage-${Date.now()}`]).trim();
        state.cloned = true;
        exec('xcrun', ['simctl', 'boot', state.udid]);
      }
      if (spec.dark != null) {
        exec('xcrun', ['simctl', 'ui', state.udid, 'appearance', spec.dark ? 'dark' : 'light']);
      }
      if (state.bundleId) {
        exec('xcrun', ['simctl', 'launch', state.udid, state.bundleId]);
      }
      return { url: `ios://${state.bundleId || state.udid}`, width: state.width, height: state.height, dpr: state.dpr, picture: [state.width * state.dpr, state.height * state.dpr], machineFrameMs: 16.7 };
    },

    async navigate() { return { error: null }; },
    async checkNewTab() { return false; },
    async currentLocation() { return `ios://${state.bundleId || state.udid}`; },
    async readVisibleTextSample() { return ''; },

    async snapshotState(destPath) {
      if (!state.bundleId) return;
      const container = exec('xcrun', ['simctl', 'get_app_container', state.udid, state.bundleId, 'data']).trim();
      if (container && fs.existsSync(container)) {
        fs.rmSync(destPath, { recursive: true, force: true });
        fs.cpSync(container, destPath, { recursive: true });
      }
    },

    async restoreState(srcPath) {
      if (!state.bundleId || !fs.existsSync(srcPath)) return;
      const container = exec('xcrun', ['simctl', 'get_app_container', state.udid, state.bundleId, 'data']).trim();
      if (container) fs.cpSync(srcPath, container, { recursive: true });
    },

    async startCapture() {
      state.frames = [];
      state.capturing = true;
      const b = await takePng();
      state.frames.push({ t: Date.now(), b: b.toString('base64') });
    },

    async stopCapture() {
      state.capturing = false;
      const b = await takePng();
      state.frames.push({ t: Date.now(), b: b.toString('base64') });
      return { frames: state.frames };
    },

    async screenshot() {
      const buffer = await takePng();
      return { buffer, width: state.width, height: state.height, dpr: state.dpr };
    },

    async inspectGuard(point) {
      // Uses idb accessibility tree when installed; falls back to conservative empty metadata.
      let label = '', role = '', isPassword = false, imeRect = null;
      if (hasBin(exec, 'idb', ['--help'])) {
        try {
          const raw = exec('idb', ['ui', 'describe-point', '--udid', state.udid, String(Math.round(point?.[0] || 0)), String(Math.round(point?.[1] || 0))]);
          const node = JSON.parse(raw);
          label = String(node.AXLabel || node.AXTitle || '').trim();
          role = String(node.type || node.role || '');
          isPassword = /SecureTextField/i.test(role);
        } catch {}
      }
      const low = label.toLowerCase();
      const allowed = state.allow.some(a => low.includes(a));
      const isDestructive = Boolean(low) && !allowed && (HOLD_RE.test(low) || state.hold.some(h => low.includes(h)));
      return { label, role, origin: state.bundleId, isPassword, isPayment: /card|cvv/i.test(low), isDestructive, imeRect, activeInput: /TextField|TextView/i.test(role), targetWidth: 44, targetHeight: 44 };
    },

    allowLabel(label) { if (label) state.allow.push(String(label).toLowerCase()); },

    async act(action) {
      const pressedAt = Date.now();
      if (!hasBin(exec, 'idb', ['--help'])) {
        const err = new Error('iOS touch/key injection requires Meta `idb` (`brew tap facebook/fb && brew install idb-companion && pip3 install fb-idb`).');
        err.plain = true;
        throw err;
      }
      if (action.kind === 'click') {
        exec('idb', ['ui', 'tap', '--udid', state.udid, String(Math.round(action.x)), String(Math.round(action.y))]);
      } else if (action.kind === 'type') {
        exec('idb', ['ui', 'text', '--udid', state.udid, String(action.text)]);
      } else if (action.kind === 'gesture') {
        if (action.gesture === 'swipe') {
          exec('idb', ['ui', 'swipe', '--udid', state.udid, String(Math.round(action.from[0])), String(Math.round(action.from[1])), String(Math.round(action.to[0])), String(Math.round(action.to[1]))]);
        } else if (action.gesture === 'home') {
          exec('idb', ['ui', 'button', '--udid', state.udid, 'HOME']);
        }
      } else if (action.kind === 'interrupt' && action.channel === 'push_notification') {
        const tmp = path.join(os.tmpdir(), `us-push-${Date.now()}.apns`);
        fs.writeFileSync(tmp, JSON.stringify({ aps: { alert: { title: action.payload?.title || 'Incoming Call', body: action.payload?.body || 'Missed call' } } }));
        try { exec('xcrun', ['simctl', 'push', state.udid, state.bundleId || 'com.apple.Preferences', tmp]); } finally { try { fs.unlinkSync(tmp); } catch {} }
      } else if (action.kind === 'wait') {
        await sleep(action.ms || 1500);
      }
      return { pressedAt };
    },

    async telemetry() { return { platform: 'ios_simulator', udid: state.udid, ime_rect: state.imeRect }; },

    async close() {
      if (state.cloned && state.udid) {
        try { exec('xcrun', ['simctl', 'shutdown', state.udid]); } catch {}
        try { exec('xcrun', ['simctl', 'delete', state.udid]); } catch {}
      }
    },
  };

  return assertAdapterContract(adapter);
}

/**
 * Android Emulator Adapter (`adb` + `scrcpy` H.264/Opus audio + UIAutomator2 hidden oracle).
 */
export function createAndroidAdapter({ exec = defaultExec } = {}) {
  const state = {
    serial: null,
    pkg: '',
    width: 412,
    height: 915,
    dpr: 2.6,
    frames: [],
    notes: [],
    errors: [],
    hold: [],
    allow: [],
  };

  function adb(args, opts = {}) {
    const prefix = state.serial ? ['-s', state.serial] : [];
    return exec('adb', [...prefix, ...args], opts);
  }

  const adapter = {
    surface: 'mobile_android',
    get busy() { return 0; },
    get lastFrameAt() { return state.frames.at(-1)?.t || Date.now(); },
    get errors() { return state.errors; },
    consumeNotes() { const o = [...state.notes]; state.notes = []; return o; },

    async open(spec = {}) {
      if (!hasBin(exec, 'adb', ['version'])) {
        const err = new Error('Android testing requires Android Platform Tools (`adb`, plus `scrcpy` for 60fps capture + Opus audio).');
        err.plain = true;
        throw err;
      }
      state.serial = spec.serial || null;
      state.pkg = String(spec.url || spec.package || '').replace(/^app:\/\//i, '');
      state.hold = (spec.hold || []).map(x => String(x).toLowerCase());
      state.allow = (spec.allow || []).map(x => String(x).toLowerCase());
      if (spec.dark != null) {
        adb(['shell', 'cmd', 'uimode', 'night', spec.dark ? 'yes' : 'no']);
      }
      if (state.pkg) {
        adb(['shell', 'monkey', '-p', state.pkg, '-c', 'android.intent.category.LAUNCHER', '1']);
      }
      return { url: `android://${state.pkg || 'device'}`, width: state.width, height: state.height, dpr: state.dpr, picture: [state.width, state.height], machineFrameMs: 16.7 };
    },

    async navigate() { return { error: null }; },
    async checkNewTab() { return false; },
    async currentLocation() { return `android://${state.pkg || 'device'}`; },
    async readVisibleTextSample() { return ''; },

    async snapshotState(destPath) {
      adb(['emu', 'avd', 'snapshot', 'save', path.basename(destPath)]);
    },
    async restoreState(srcPath) {
      adb(['emu', 'avd', 'snapshot', 'load', path.basename(srcPath)]);
    },

    async startCapture() {
      state.frames = [];
      const buf = adb(['exec-out', 'screencap', '-p'], { encoding: 'buffer' });
      state.frames.push({ t: Date.now(), b: Buffer.from(buf).toString('base64') });
    },

    async stopCapture() {
      const buf = adb(['exec-out', 'screencap', '-p'], { encoding: 'buffer' });
      state.frames.push({ t: Date.now(), b: Buffer.from(buf).toString('base64') });
      return { frames: state.frames };
    },

    async screenshot() {
      const buffer = Buffer.from(adb(['exec-out', 'screencap', '-p'], { encoding: 'buffer' }));
      return { buffer, width: state.width, height: state.height, dpr: state.dpr };
    },

    async inspectGuard(point) {
      let label = '', role = '', isPassword = false, imeVisible = false;
      try {
        const imeOut = adb(['shell', 'dumpsys', 'input_method']);
        imeVisible = /mInputShown=true/.test(imeOut);
        adb(['shell', 'uiautomator', 'dump', '/sdcard/us_ui.xml']);
        const xml = adb(['shell', 'cat', '/sdcard/us_ui.xml']);
        if (point) {
          const [px, py] = point;
          for (const m of xml.matchAll(/text="([^"]*)"[^>]*class="([^"]*)"[^>]*password="(true|false)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)) {
            const [, tx, cls, pw, x0, y0, x1, y1] = m;
            if (px >= +x0 && px <= +x1 && py >= +y0 && py <= +y1) {
              label = tx; role = cls; isPassword = pw === 'true';
            }
          }
        }
      } catch {}
      const low = label.toLowerCase();
      const allowed = state.allow.some(a => low.includes(a));
      const isDestructive = Boolean(low) && !allowed && (HOLD_RE.test(low) || state.hold.some(h => low.includes(h)));
      return {
        label, role, origin: state.pkg, isPassword, isPayment: /card|cvv/i.test(low), isDestructive,
        imeRect: imeVisible ? [0, Math.round(state.height * 0.58), state.width, Math.round(state.height * 0.42)] : null,
        activeInput: imeVisible, targetWidth: 48, targetHeight: 48,
      };
    },

    allowLabel(label) { if (label) state.allow.push(String(label).toLowerCase()); },

    async act(action) {
      const pressedAt = Date.now();
      if (action.kind === 'click') {
        adb(['shell', 'input', 'tap', String(Math.round(action.x)), String(Math.round(action.y))]);
      } else if (action.kind === 'type') {
        adb(['shell', 'input', 'text', String(action.text).replace(/\s/g, '%s')]);
      } else if (action.kind === 'press' && action.key === 'Enter') {
        adb(['shell', 'input', 'keyevent', '66']);
      } else if (action.kind === 'go_back' || (action.kind === 'gesture' && action.gesture === 'back')) {
        adb(['shell', 'input', 'keyevent', '4']);
      } else if (action.kind === 'gesture' && action.gesture === 'swipe') {
        adb(['shell', 'input', 'swipe', String(Math.round(action.from[0])), String(Math.round(action.from[1])), String(Math.round(action.to[0])), String(Math.round(action.to[1])), String(action.durationMs || 250)]);
      } else if (action.kind === 'interrupt' && action.channel === 'push_notification') {
        adb(['shell', 'cmd', 'notification', 'post', 'user-stage', action.payload?.body || 'Incoming message']);
      } else if (action.kind === 'wait') {
        await sleep(action.ms || 1500);
      }
      return { pressedAt };
    },

    async telemetry() { return { platform: 'android', serial: state.serial, scrcpy_available: hasBin(exec, 'scrcpy', ['--version']) }; },
    async close() {},
  };

  return assertAdapterContract(adapter);
}
