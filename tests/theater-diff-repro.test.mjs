import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import net from 'node:net';
import { ObservationTheater } from '../plugin/engine/theater.mjs';
import { computeRunMetrics, diffRuns } from '../plugin/engine/diff.mjs';
import { exportRepro } from '../plugin/engine/repro.mjs';

test('Live Observation Room serves theater UI, broadcasts WebSocket events, and handles live hold approvals', async () => {
  let approved = null;
  const theater = new ObservationTheater({
    onApprove: (v, l) => { approved = { v, l }; },
  });
  try {
    const url = await theater.ensureStarted();
    const u = new URL(url);
    const token = u.searchParams.get('token');

    // 1. Forbidden without token.
    const noTok = await fetch(`http://127.0.0.1:${u.port}/theater`);
    assert.equal(noTok.status, 403);

    // 2. HTML serves cleanly with token.
    const okHtml = await fetch(url);
    assert.equal(okHtml.status, 200);
    assert.match(await okHtml.text(), /Live Observation Room/);

    // 3. Connect raw RFC 6455 WebSocket client and verify live event stream.
    const wsReceived = await new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const sock = net.connect(Number(u.port), '127.0.0.1', () => {
        sock.write(
          `GET /ws?token=${token} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${u.port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      let acc = Buffer.alloc(0);
      sock.on('data', chunk => {
        acc = Buffer.concat([acc, chunk]);
        const s = acc.toString('utf8');
        if (s.includes('"type":"snapshot"') && !s.includes('"caption":"Stuck on search"')) {
          theater.publish({ visitor: 'marisol', surface: 'web', step: 3, caption: 'Stuck on search', appraisal: { frustration: 3.5, trust: 4 } });
        }
        if (s.includes('"caption":"Stuck on search"')) {
          sock.destroy();
          resolve(s);
        }
      });
      sock.on('error', reject);
      setTimeout(() => { sock.destroy(); reject(new Error('WS timeout')); }, 5000);
    });
    assert.match(wsReceived, /Stuck on search/);

    // 4. Live director approve POST endpoint works.
    const appr = await fetch(`http://127.0.0.1:${u.port}/api/approve?token=${token}`, {
      method: 'POST',
      body: JSON.stringify({ visitor: 'marisol', allow_label: 'Upgrade to Business' }),
    });
    assert.equal(appr.status, 200);
    assert.deepEqual(approved, { v: 'marisol', l: 'Upgrade to Business' });
  } finally {
    await theater.close();
  }
});

test('diff_runs detects UX/feel/latency regressions and export_repro generates Playwright, VHS, and Maestro stubs', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'us-diff-'));
  const base = path.join(tmp, 'baseline');
  const cand = path.join(tmp, 'candidate');
  try {
    const seedRun = (dir, { didIt, dead, ms, feelNative, findings, surface = 'web', url = 'http://localhost:3000' }) => {
      fs.mkdirSync(path.join(dir, 'marisol'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'marisol', 'journal.json'), JSON.stringify({
        visitor: 'Marisol', surface, url, device: 'desktop', picture: [1280, 800],
        steps: [
          { n: 1, kind: 'arrive', page: url, measured: { changed: true } },
          { n: 2, kind: 'click', at: [240, 180], page: url, dead, measured: { changed: !dead, real_answer_ms: ms } },
          { n: 3, kind: 'type', text: 'list', enter: true, page: url, measured: { changed: true, real_answer_ms: 120 } },
        ],
        exit: { did_it: didIt },
      }));
      fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify({
        product: 'Halden',
        feel: { native: { verdict: feelNative } },
        findings,
      }));
      computeRunMetrics(dir);
    };

    seedRun(base, { didIt: 'yes', dead: false, ms: 220, feelNative: 'holds', findings: [] });
    seedRun(cand, {
      didIt: 'no', dead: true, ms: 2400, feelNative: 'breaks',
      findings: [{ title: 'Create button stalls', kind: 'works', weight: 3, who: ['marisol'], happened: 'Stalled 2.4s', fix: 'Show loading state', clip: { who: 'marisol', step: 2 } }],
    });

    const diff = diffRuns({ baseline_run: base, candidate_run: cand });
    assert.equal(diff.status, 'REGRESSED');
    assert.ok(diff.regressions.some(r => /Completion dropped/.test(r)));
    assert.ok(diff.regressions.some(r => /Dead clicks increased/.test(r)));
    assert.ok(diff.regressions.some(r => /p95 answer latency regressed/.test(r)));
    assert.ok(diff.regressions.some(r => /Feel "native" regressed/.test(r)));
    assert.ok(diff.regressions.some(r => /Create button stalls/.test(r)));

    // Export Playwright .spec.ts for Web finding.
    const webRepro = exportRepro({ run: cand });
    assert.ok(webRepro.files.some(f => f.endsWith('.spec.ts')));
    assert.match(fs.readFileSync(webRepro.files.find(f => f.endsWith('.spec.ts')), 'utf8'), /page\.mouse\.click\(240, 180\)/);

    // Export VHS .tape for CLI finding.
    const cliRun = path.join(tmp, 'cli-run');
    seedRun(cliRun, {
      surface: 'cli_tui', url: 'cli://node demo-cli.mjs', didIt: 'no', dead: false, ms: 2200, feelNative: 'slips',
      findings: [{ title: 'CLI list stalls', kind: 'feel', weight: 3, who: ['marisol'], happened: 'No spinner', fix: 'Add spinner' }],
    });
    const cliRepro = exportRepro({ run: cliRun });
    assert.ok(cliRepro.files.some(f => f.endsWith('.tape')));

    // Export Maestro .yaml for Mobile finding.
    const mobRun = path.join(tmp, 'mob-run');
    seedRun(mobRun, {
      surface: 'mobile_ios', url: 'ios://com.acme.app', didIt: 'no', dead: true, ms: 300, feelNative: 'slips',
      findings: [{ title: 'Keyboard hides Save', kind: 'works', weight: 3, who: ['marisol'], happened: 'Blocked', fix: 'Scroll into view' }],
    });
    const mobRepro = exportRepro({ run: mobRun });
    assert.ok(mobRepro.files.some(f => f.endsWith('.yaml')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
