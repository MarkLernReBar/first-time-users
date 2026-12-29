import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createIosAdapter, createAndroidAdapter } from '../plugin/engine/adapters/mobile.mjs';
import {
  createLinuxDesktopAdapter,
  createMacOsDesktopAdapter,
  createWindowsDesktopAdapter,
  MAX_MACOS_CONCURRENT_VMS,
} from '../plugin/engine/adapters/desktop.mjs';

const FAKE_IMG = Buffer.from('FFD8FFE0', 'hex');

test('MobileAdapters (iOS & Android) satisfy SurfaceAdapter contract, inspectGuard holds, and clean errors', async () => {
  const calls = [];
  const iosExec = (bin, args) => {
    calls.push([bin, ...args]);
    if (bin === 'xcrun' && args.includes('screenshot')) {
      fs.writeFileSync(args.at(-1), FAKE_IMG);
      return '';
    }
    if (bin === 'idb' && args.includes('describe-point')) {
      return JSON.stringify({ AXLabel: 'Pay Now', type: 'AXButton' });
    }
    return '';
  };
  const ios = createIosAdapter({ exec: iosExec });
  const opened = await ios.open({ url: 'app://com.acme.app', dark: true });
  assert.equal(opened.url, 'ios://com.acme.app');
  const guard = await ios.inspectGuard([100, 200]);
  assert.equal(guard.isDestructive, true);
  assert.equal(guard.label, 'Pay Now');
  await ios.act({ kind: 'click', x: 100, y: 200 });
  await ios.act({ kind: 'interrupt', channel: 'push_notification', payload: { title: 'Alert' } });
  assert.ok(calls.some(c => c[0] === 'idb' && c.includes('tap')));
  assert.ok(calls.some(c => c[0] === 'xcrun' && c.includes('push')));
  await ios.close();

  const androidExec = (bin, args) => {
    if (bin === 'adb' && args.includes('screencap')) return FAKE_IMG;
    if (bin === 'adb' && args.includes('input_method')) return 'mInputShown=true';
    if (bin === 'adb' && args.join(' ').includes('us_ui.xml')) {
      return '<node text="Delete Account" class="android.widget.EditText" password="true" bounds="[10,10][200,100]" />';
    }
    return '';
  };
  const android = createAndroidAdapter({ exec: androidExec });
  await android.open({ url: 'com.acme.android' });
  const aGuard = await android.inspectGuard([50, 50]);
  assert.equal(aGuard.isPassword, true);
  assert.equal(aGuard.isDestructive, true);
  assert.ok(Array.isArray(aGuard.imeRect));
  await android.close();

  // Missing binary returns plain diagnostic error.
  const failingAndroid = createAndroidAdapter({ exec: () => { throw new Error('ENOENT'); } });
  await assert.rejects(failingAndroid.open({ url: 'com.acme' }), /Android Platform Tools/);
});

test('DesktopAdapters (Linux, macOS 2-VM cap, Windows) satisfy SurfaceAdapter contract and inspectGuard', async () => {
  const linuxExec = (bin, args) => {
    if (bin === 'docker' && args[0] === 'run') return 'cid-123\n';
    if (bin === 'docker' && args.join(' ').includes('atspi_probe')) return JSON.stringify({ name: 'Password', role: 'password text' });
    if (bin === 'docker' && args.join(' ').includes('ffmpeg')) return FAKE_IMG;
    return '';
  };
  const linux = createLinuxDesktopAdapter({ exec: linuxExec });
  await linux.open({ command: 'myapp' });
  const lGuard = await linux.inspectGuard([20, 20]);
  assert.equal(lGuard.isPassword, true);
  await linux.close();

  // macOS adapter enforces Apple's 2-VM concurrent cap!
  const macExec = (bin, args) => {
    if (args.includes('/usr/local/bin/us-ax-probe')) return JSON.stringify({ title: 'Secret', role: 'AXSecureTextField', bundleId: 'com.acme.mac' });
    if (args.includes('screencapture')) return FAKE_IMG;
    return '';
  };
  const m1 = createMacOsDesktopAdapter({ exec: macExec });
  const m2 = createMacOsDesktopAdapter({ exec: macExec });
  const m3 = createMacOsDesktopAdapter({ exec: macExec });
  try {
    await m1.open({ url: 'com.acme.mac' });
    const mg = await m1.inspectGuard([10, 10]);
    assert.equal(mg.isPassword, true);
    await m2.open({ url: 'com.acme.mac' });
    assert.equal(MAX_MACOS_CONCURRENT_VMS, 2);
    await assert.rejects(m3.open({ url: 'com.acme.mac' }), /caps concurrent VMs at 2/);
  } finally {
    await m1.close();
    await m2.close();
  }

  const winExec = (_bin, args) => {
    if (args.join(' ').includes('us-uia-probe')) return JSON.stringify({ Name: 'Purchase Now', ControlType: 'Button', IsPassword: false });
    return FAKE_IMG;
  };
  const win = createWindowsDesktopAdapter({ exec: winExec });
  await win.open({ command: 'app.exe', _mockTransport: true });
  const wGuard = await win.inspectGuard([10, 10]);
  assert.equal(wGuard.isDestructive, true);
  await win.close();
});
