import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import net from 'node:net';
import { ObservationTheater, describePerceptionFilter, extractHeldLabel } from '../plugin/engine/theater.mjs';
import { computeRunMetrics, diffRuns } from '../plugin/engine/diff.mjs';
import { exportRepro } from '../plugin/engine/repro.mjs';

test('describePerceptionFilter and extractHeldLabel format filter badges and hold action labels cleanly', () => {
  assert.equal(describePerceptionFilter({ eyes: 'skims', perception: { cvd: 'deuteranopia' } }), 'skims + deuteranopia');
  assert.equal(describePerceptionFilter({ eyes: 'skims', perception: {} }), 'skims');
  assert.equal(describePerceptionFilter({ eyes: 'sharp', perception: {} }), 'sharp (same as raw)');
  assert.equal(describePerceptionFilter({ eyes: 'sharp', perception: { cvd: 'protanopia', glare: true } }), 'sharp + protanopia + glare');
  assert.equal(describePerceptionFilter({ eyes: 'blind_screen_reader' }), 'blind screen reader (zero pixels)');

  assert.equal(
    extractHeldLabel('You were about to press "Upgrade to Business". It would do something real, so this session stops your hand here.'),
    'Upgrade to Business'
  );
  assert.equal(extractHeldLabel('Delete workspace'), 'Delete workspace');
});

test('Live Observation Room serves upgraded UI, broadcasts WS events/approvals, tracks step history, and streams /api/clip with Range support', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'us-theater-'));
  const clipStep2 = path.join(tmp, 'step-02-clip.mp4');
  const clipStep3 = path.join(tmp, 'step-03-clip.mp4');
  const fakeMp4A = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');
  const fakeMp4B = Buffer.from('000000186674797069736f6d0000020069736f6d61766331', 'hex');
  fs.writeFileSync(clipStep2, fakeMp4A);
  fs.writeFileSync(clipStep3, fakeMp4B);

  let approved = null;
  const theater = new ObservationTheater({
    onApprove: (v, l) => { approved = { v, l }; },
    resolveClip: (visitor, step) => (visitor === 'marisol' && step === 3 ? clipStep3 : null),
  });
  try {
    const url = await theater.ensureStarted();
    const u = new URL(url);
    const token = u.searchParams.get('token');

    // 1. Forbidden without token across /theater and /api/clip.
    const noTok = await fetch(`http://127.0.0.1:${u.port}/theater`);
    assert.equal(noTok.status, 403);
    const noTokClip = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=marisol&step=2`);
    assert.equal(noTokClip.status, 403);

    // 2. HTML serves upgraded Observation Room controls cleanly with token.
    const okHtml = await fetch(url);
    assert.equal(okHtml.status, 200);
    const html = await okHtml.text();
    assert.match(html, /Live Observation Room/);
    assert.match(html, /id="mode-perceived"/);
    assert.match(html, /id="mode-raw"/);
    assert.doesNotMatch(html, /id="mode"/);
    assert.match(html, /Approve action/);
    assert.doesNotMatch(html, /Approve button/);
    assert.match(html, /data-state="approved"/);
    assert.match(html, /data-filter-badge/);
    assert.match(html, /\/api\/clip\?visitor=/);
    assert.match(html, /Math\.max\(4,/);
    assert.match(html, /Reconnecting…/);
    assert.match(html, /prev-btn/);
    assert.match(html, /next-btn/);
    assert.match(html, /live-btn/);

    // 3. Publish multi-step history with perception badges, clipPath, and held action.
    theater.publish({
      visitor: 'marisol',
      surface: 'web',
      lifecycle: 'cold_stranger',
      eyes: 'skims',
      perception: { cvd: 'deuteranopia' },
      step: 1,
      action: 'glance',
      caption: 'First glance at pricing',
      appraisal: { frustration: 0, trust: 5 },
    });
    theater.publish({
      visitor: 'marisol',
      surface: 'web',
      lifecycle: 'cold_stranger',
      eyes: 'skims',
      perception: { cvd: 'deuteranopia' },
      step: 2,
      action: 'click',
      caption: 'Tried clicking Upgrade',
      held: 'You were about to press "Upgrade to Business". It would do something real, so this session stops your hand here.',
      clipPath: clipStep2,
      appraisal: { frustration: 0.7, trust: 4.5 },
    });
    theater.publish({
      visitor: 'devon',
      surface: 'web',
      lifecycle: 'power_user',
      eyes: 'sharp',
      perception: {},
      step: 1,
      action: 'glance',
      caption: 'Scanning dashboard',
      appraisal: { frustration: 0, trust: 6.5 },
    });

    // Verify /api/state exposes filterLabel, step history, hasClip, heldLabel, and never leaks clipPath.
    const stateResp = await fetch(`http://127.0.0.1:${u.port}/api/state?token=${token}`);
    assert.equal(stateResp.status, 200);
    const state = await stateResp.json();
    const marisol = state.visitors.find(v => v.visitor === 'marisol');
    const devon = state.visitors.find(v => v.visitor === 'devon');
    assert.equal(marisol.filterLabel, 'skims + deuteranopia');
    assert.equal(devon.filterLabel, 'sharp (same as raw)');
    assert.equal(marisol.steps.length, 2);
    assert.equal(marisol.steps[1].hasClip, true);
    assert.equal(marisol.steps[1].heldLabel, 'Upgrade to Business');
    assert.equal('clipPath' in marisol, false);
    assert.equal('clipPath' in marisol.steps[1], false);

    // 4. /api/clip validates parameters, handles 404, serves full 200 MP4, and supports 206 Byte Range + 416.
    const badPath = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=../etc/passwd&step=2&token=${token}`);
    assert.equal(badPath.status, 400);
    const badStep = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=marisol&step=abc&token=${token}`);
    assert.equal(badStep.status, 400);
    const missingClip = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=marisol&step=1&token=${token}`);
    assert.equal(missingClip.status, 404);

    const fullClip = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=marisol&step=2&token=${token}`);
    assert.equal(fullClip.status, 200);
    assert.equal(fullClip.headers.get('content-type'), 'video/mp4');
    assert.equal(fullClip.headers.get('accept-ranges'), 'bytes');
    assert.deepEqual(Buffer.from(await fullClip.arrayBuffer()), fakeMp4A);

    const partialClip = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=marisol&step=2&token=${token}`, {
      headers: { Range: 'bytes=0-7' },
    });
    assert.equal(partialClip.status, 206);
    assert.equal(partialClip.headers.get('content-range'), `bytes 0-7/${fakeMp4A.length}`);
    assert.deepEqual(Buffer.from(await partialClip.arrayBuffer()), fakeMp4A.subarray(0, 8));

    const oobRange = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=marisol&step=2&token=${token}`, {
      headers: { Range: 'bytes=999-1200' },
    });
    assert.equal(oobRange.status, 416);

    // resolveClip fallback serves step 3 MP4 even without clipPath passed in publish().
    const resolvedClip = await fetch(`http://127.0.0.1:${u.port}/api/clip?visitor=marisol&step=3&token=${token}`);
    assert.equal(resolvedClip.status, 200);
    assert.deepEqual(Buffer.from(await resolvedClip.arrayBuffer()), fakeMp4B);

    // 5. Connect raw RFC 6455 WebSocket client and verify live event + approval broadcast.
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
      let pushedEvent = false;
      let pushedApprove = false;
      sock.on('data', chunk => {
        acc = Buffer.concat([acc, chunk]);
        const s = acc.toString('utf8');
        if (s.includes('"type":"snapshot"') && !pushedEvent) {
          pushedEvent = true;
          theater.publish({ visitor: 'marisol', surface: 'web', step: 3, caption: 'Stuck on search', appraisal: { frustration: 3.5, trust: 4 } });
        }
        if (s.includes('"caption":"Stuck on search"') && !pushedApprove) {
          pushedApprove = true;
          fetch(`http://127.0.0.1:${u.port}/api/approve?token=${token}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ visitor: 'marisol', allow_label: 'Upgrade to Business' }),
          }).catch(reject);
        }
        if (s.includes('"type":"approved"') && s.includes('Upgrade to Business')) {
          sock.destroy();
          resolve(s);
        }
      });
      sock.on('error', reject);
      setTimeout(() => { sock.destroy(); reject(new Error('WS timeout')); }, 5000);
    });
    assert.match(wsReceived, /Stuck on search/);
    assert.match(wsReceived, /"type":"approved"/);
    assert.deepEqual(approved, { v: 'marisol', l: 'Upgrade to Business' });

    // Confirm server state updated approvedLabel immediately.
    const stateAfter = await (await fetch(`http://127.0.0.1:${u.port}/api/state?token=${token}`)).json();
    const marisolAfter = stateAfter.visitors.find(v => v.visitor === 'marisol');
    assert.equal(marisolAfter.approvedLabel, 'Upgrade to Business');
  } finally {
    await theater.close();
    fs.rmSync(tmp, { recursive: true, force: true });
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
