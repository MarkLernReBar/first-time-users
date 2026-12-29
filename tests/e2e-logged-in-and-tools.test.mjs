import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { Stage } from '../plugin/engine/stage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEMO_URL = 'file://' + path.resolve(HERE, '../plugin/engine/demo.html');

function startServer(handler) {
  return new Promise(resolve => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, url: `http://127.0.0.1:${port}` });
    });
  });
}

test('live HTTP logged-in flow: mutation_policy (read_only vs tenant_jailed), desk_files upload, route faults, Mailpit visual check_inbox, storageState snapshot/restore, and trace.zip', async () => {
  const hits = { save: 0, external: 0, flaky: 0 };

  // 1. Mock Mailpit + separate-origin external write host.
  const mailpit = await startServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/external-write' && req.method === 'POST') {
      hits.external++;
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ ok: true }));
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
      res.statusCode = 204;
      return res.end();
    }
    if (u.pathname === '/api/v1/search' || u.pathname === '/api/v1/messages') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({
        messages: [{
          ID: 'msg-849',
          From: { Address: 'security@acme.test' },
          Subject: 'Your verification code',
          Snippet: 'Code 849201 expires in 10 min',
        }],
      }));
    }
    if (u.pathname === '/api/v1/message/msg-849') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({
        ID: 'msg-849',
        From: { Address: 'security@acme.test' },
        Subject: 'Your verification code',
        Text: 'Your verification code is 849201.',
        HTML: '<html><body style="font:24px sans-serif;padding:32px;background:#fff;color:#111"><h1>Acme Security</h1><p>Your code is <b>849201</b></p></body></html>',
      }));
    }
    res.statusCode = 404;
    res.end('not found');
  });

  // 2. Real local authenticated web app.
  const app = await startServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const cookie = req.headers.cookie || '';
    const authed = cookie.includes('sid=maya-session-42');

    if (u.pathname === '/login') {
      res.setHeader('set-cookie', 'sid=maya-session-42; Path=/; HttpOnly');
      res.setHeader('content-type', 'text/html');
      return res.end(`<!doctype html><html><body>
        <script>localStorage.setItem('acct_user', 'Maya Chen'); location.href='/app';</script>
        Logging in...
      </body></html>`);
    }

    if (u.pathname === '/api/save' && req.method === 'POST') {
      hits.save++;
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ saved: true, count: hits.save }));
    }

    if (u.pathname === '/api/flaky') {
      hits.flaky++;
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ ok: true, attempt: hits.flaky }));
    }

    if (u.pathname === '/app') {
      res.setHeader('content-type', 'text/html');
      if (!authed) {
        return res.end(`<!doctype html><html><body style="font:20px sans-serif;padding:40px"><h1 id="auth-state">SIGN IN REQUIRED</h1></body></html>`);
      }
      return res.end(`<!doctype html><html><body style="margin:0;font:16px sans-serif;background:#f8fafc;color:#0f172a">
        <div id="auth-state" style="position:fixed;left:40px;top:30px;font-size:22px;font-weight:700">AUTHENTICATED:<span id="who"></span></div>
        <button id="btn-save" style="position:fixed;left:40px;top:110px;width:200px;height:48px;background:#2563eb;color:#fff;border:0;border-radius:6px">Save Note</button>
        <button id="btn-ext" style="position:fixed;left:270px;top:110px;width:200px;height:48px;background:#0f766e;color:#fff;border:0;border-radius:6px">Sync External</button>
        <button id="btn-flaky" style="position:fixed;left:500px;top:110px;width:200px;height:48px;background:#7c3aed;color:#fff;border:0;border-radius:6px">Check Status</button>
        <input id="file-up" type="file" style="position:fixed;left:40px;top:200px;width:280px;height:48px" />
        <div id="out" style="position:fixed;left:40px;top:290px;font-size:18px;font-family:monospace">IDLE</div>
        <div id="up-out" style="position:fixed;left:40px;top:340px;font-size:18px;font-family:monospace">NO_FILE</div>
        <script>
          document.getElementById('who').textContent = localStorage.getItem('acct_user') || 'cookie-only';
          document.getElementById('btn-save').onclick = async () => {
            try {
              const r = await fetch('/api/save', { method: 'POST', body: '{}' });
              document.getElementById('out').textContent = 'SAVE_' + r.status;
            } catch {
              document.getElementById('out').textContent = 'SAVE_BLOCKED';
            }
          };
          document.getElementById('btn-ext').onclick = async () => {
            try {
              const r = await fetch('${mailpit.url}/external-write', { method: 'POST', body: '{}' });
              document.getElementById('out').textContent = 'EXT_' + r.status;
            } catch {
              document.getElementById('out').textContent = 'EXT_BLOCKED';
            }
          };
          document.getElementById('btn-flaky').onclick = async () => {
            const r = await fetch('/api/flaky');
            document.getElementById('out').textContent = 'FLAKY_' + r.status;
          };
          document.getElementById('file-up').onchange = e => {
            const f = e.target.files?.[0];
            document.getElementById('up-out').textContent = f ? ('UPLOADED:' + f.name) : 'NO_FILE';
          };
        </script>
      </body></html>`);
    }

    res.statusCode = 404;
    res.end('not found');
  });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'us-e2e-logged-'));
  const runDir = path.join(tmp, 'run');
  const deskCsv = path.join(tmp, 'invoice-q4.csv');
  const snapshotPath = path.join(tmp, 'maya-state.json');
  fs.writeFileSync(deskCsv, 'item,amount\nCloud Hosting,1240\n');

  const stage = new Stage({ requireVisitorToken: true });
  try {
    // --- Part A: read_only visitor logs in via /login, POST /api/save is BLOCKED, snapshot saved ---
    const ro = await stage.open({
      visitor: 'maya-ro',
      url: `${app.url}/login`,
      run: runDir,
      lifecycle: 'logged_in_operator',
      role: 'billing_admin',
      mutation_policy: 'read_only',
      eyes: 'sharp',
      hand: 'steady',
      wander: 0,
      scenario: {
        desk_note: 'Account ID: ACME-994',
        desk_files: [{ path: deskCsv, name: 'invoice-q4.csv', description: 'Q4 hosting invoice' }],
        inbox_email: 'maya@acme.test',
        mailpit_url: mailpit.url,
        faults: [{ match: '/api/flaky', status: 429, delay_ms: 80, once: true }],
      },
    });
    assert.ok(ro.token);

    // Confirm check_desk returns sticky note, email, and desk file.
    const deskRes = await stage.check_desk({ visitor: 'maya-ro', token: ro.token });
    assert.match(deskRes.text, /ACME-994/);
    assert.match(deskRes.text, /invoice-q4\.csv/);
    assert.match(deskRes.text, /maya@acme\.test/);

    // Confirm check_inbox lists Mailpit messages and renders email HTML to a real JPEG image!
    const inboxList = await stage.check_inbox({ visitor: 'maya-ro', token: ro.token });
    assert.match(inboxList.text, /Your verification code/);
    const inboxOpen = await stage.check_inbox({ visitor: 'maya-ro', token: ro.token, message_index: 0 });
    assert.match(inboxOpen.text, /Your verification code/);
    assert.equal(inboxOpen.images.length, 1);
    const emailJpg = Buffer.from(inboxOpen.images[0], 'base64');
    assert.equal(emailJpg[0], 0xff);
    assert.equal(emailJpg[1], 0xd8);
    assert.ok(emailJpg.length > 2000, 'rendered email JPEG should be non-trivial');

    // Click Save Note under read_only -> network POST must be blocked before hitting server!
    await stage.click({
      visitor: 'maya-ro', token: ro.token, x: 140, y: 134,
      thinking: 'Trying to save a note in read-only mode', expect: 'See whether save works', sure: 'sure',
    });
    assert.equal(hits.save, 0, 'read_only must block POST /api/save at Playwright route layer');
    const outRo = await stage.visits.get('maya-ro').adapter.page.locator('#out').innerText();
    assert.equal(outRo, 'SAVE_BLOCKED');

    // Click Check Status -> deterministic once:true 429 fault fires first, then 200 on second click!
    await stage.click({
      visitor: 'maya-ro', token: ro.token, x: 600, y: 134,
      thinking: 'Checking status', expect: 'Status answer', sure: 'sure',
    });
    assert.equal(await stage.visits.get('maya-ro').adapter.page.locator('#out').innerText(), 'FLAKY_429');
    assert.equal(hits.flaky, 0, 'first call should be intercepted by fault injector');

    await stage.click({
      visitor: 'maya-ro', token: ro.token, x: 600, y: 134,
      thinking: 'Retrying status check', expect: 'It should recover', sure: 'sure',
    });
    assert.equal(await stage.visits.get('maya-ro').adapter.page.locator('#out').innerText(), 'FLAKY_200');
    assert.equal(hits.flaky, 1, 'second call should reach server after once:true fault is consumed');

    // Click <input type="file"> -> Virtual Desk filechooser uploads invoice-q4.csv automatically!
    await stage.click({
      visitor: 'maya-ro', token: ro.token, x: 120, y: 224,
      thinking: 'Uploading Q4 invoice from my desk', expect: 'File name appears', sure: 'sure',
    });
    assert.equal(await stage.visits.get('maya-ro').adapter.page.locator('#up-out').innerText(), 'UPLOADED:invoice-q4.csv');

    // Close with snapshot_to -> writes storageState (cookies + localStorage) and valid trace.zip!
    await stage.close({ visitor: 'maya-ro', snapshot_to: snapshotPath });
    assert.ok(fs.existsSync(snapshotPath), 'storageState snapshot must be saved');
    const snap = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    assert.ok(snap.cookies.some(c => c.name === 'sid' && c.value === 'maya-session-42'));

    const traceZip = path.join(runDir, 'maya-ro', 'trace.zip');
    assert.ok(fs.existsSync(traceZip), 'Playwright trace.zip must be saved on close');
    const zipBytes = fs.readFileSync(traceZip);
    assert.equal(zipBytes[0], 0x50); // 'P'
    assert.equal(zipBytes[1], 0x4b); // 'K'
    assert.ok(zipBytes.length > 1000);

    // --- Part B: returning_user opens /app directly with memory_snapshot & tenant_jailed ---
    const ret = await stage.open({
      visitor: 'maya-return',
      url: `${app.url}/app`,
      run: runDir,
      lifecycle: 'returning_user',
      memory_snapshot: snapshotPath,
      mutation_policy: 'tenant_jailed',
      eyes: 'sharp',
      hand: 'steady',
      wander: 0,
    });
    const authHeader = await stage.visits.get('maya-return').adapter.page.locator('#auth-state').innerText();
    assert.equal(authHeader, 'AUTHENTICATED:Maya Chen', 'returning_user must restore cookie + localStorage without re-login');

    // Same-origin POST /api/save is ALLOWED under tenant_jailed.
    await stage.click({
      visitor: 'maya-return', token: ret.token, x: 140, y: 134,
      thinking: 'Saving note in my own tenant', expect: 'Save succeeds', sure: 'sure',
    });
    assert.equal(hits.save, 1);
    assert.equal(await stage.visits.get('maya-return').adapter.page.locator('#out').innerText(), 'SAVE_200');

    // Cross-origin POST to mailpit port is BLOCKED under tenant_jailed.
    await stage.click({
      visitor: 'maya-return', token: ret.token, x: 370, y: 134,
      thinking: 'Clicking sync external', expect: 'See what happens', sure: 'sure',
    });
    assert.equal(hits.external, 0, 'tenant_jailed must block cross-origin POST');
    assert.equal(await stage.visits.get('maya-return').adapter.page.locator('#out').innerText(), 'EXT_BLOCKED');

    await stage.close();
  } finally {
    await stage.close().catch(() => {});
    app.server.close();
    mailpit.server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('live web interaction & director tool suite: hover, scroll, drag, gestures, look_closer, mutter, probe, film, pair/see_pair/pick_one, and journal', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'us-e2e-tools-'));
  const runDir = path.join(tmp, 'run');
  const stage = new Stage({ requireVisitorToken: true });

  try {
    // Open A (rough demo) and B (smooth demo) for pair comparison + full tool exercise.
    const a = await stage.open({ visitor: 'alex-rough', url: DEMO_URL, run: runDir, eyes: 'skims', hand: 'steady', wander: 0 });
    const b = await stage.open({ visitor: 'alex-smooth', url: `${DEMO_URL}?smooth=1`, run: runDir, eyes: 'skims', hand: 'steady', wander: 0 });

    await stage.glance({ visitor: 'alex-rough', token: a.token });
    await stage.first_impression({ visitor: 'alex-rough', token: a.token, what_is_it: 'Signup page', for_me: 'Yes', feels_like: 'Basic', gut: 'Curiosity' });

    const lookRes = await stage.look({ visitor: 'alex-rough', token: a.token });
    assert.equal(lookRes.images.length, 1);

    const closerRes = await stage.look_closer({ visitor: 'alex-rough', token: a.token, x: 400, y: 300, say: 'Checking details closely' });
    assert.equal(closerRes.images.length, 1);

    const mutterRes = await stage.mutter({ visitor: 'alex-rough', token: a.token, say: 'Hmm, let me inspect the form.' });
    assert.ok(mutterRes.text);

    // Exercise hover, scroll, drag, gestures (double_tap, long_press, swipe, pinch, resize, ime_dismiss), wait, go_back.
    await stage.hover({ visitor: 'alex-rough', token: a.token, x: 400, y: 240, thinking: 'Hovering near header', expect: 'Tooltip or hover state', sure: 'auto' });
    await stage.scroll({ visitor: 'alex-rough', token: a.token, down: 240, thinking: 'Scrolling down', expect: 'More form fields', sure: 'auto' });
    await stage.drag({ visitor: 'alex-rough', token: a.token, x: 300, y: 300, to_x: 420, to_y: 300, thinking: 'Testing drag', expect: 'Slider or text drag', sure: 'auto' });
    await stage.gesture({ visitor: 'alex-rough', token: a.token, kind: 'double_tap', x: 300, y: 200, thinking: 'Double tap test', expect: 'Highlight', sure: 'auto' });
    await stage.gesture({ visitor: 'alex-rough', token: a.token, kind: 'long_press', x: 300, y: 200, duration_ms: 200, thinking: 'Long press', expect: 'Context menu', sure: 'auto' });
    await stage.gesture({ visitor: 'alex-rough', token: a.token, kind: 'swipe', x: 400, y: 400, to_x: 400, to_y: 220, duration_ms: 150, thinking: 'Swipe up', expect: 'Scroll', sure: 'auto' });
    await stage.gesture({ visitor: 'alex-rough', token: a.token, kind: 'pinch', x: 400, y: 300, scale: 1.2, thinking: 'Pinch zoom', expect: 'Zoom', sure: 'auto' });
    await stage.gesture({ visitor: 'alex-rough', token: a.token, kind: 'resize', width: 1024, height: 700, thinking: 'Resizing window', expect: 'Responsive layout', sure: 'auto' });
    await stage.gesture({ visitor: 'alex-rough', token: a.token, kind: 'ime_dismiss', thinking: 'Dismiss keyboard', expect: 'Blur input', sure: 'auto' });
    await stage.wait({ visitor: 'alex-rough', token: a.token, seconds: 1, thinking: 'Pausing briefly', expect: 'Settle', sure: 'auto' });

    // Click #new ("New space") on both A and B so both open the modal with filmed frames.
    const btnPosA = await stage.visits.get('alex-rough').adapter.page.evaluate(() => {
      const el = document.querySelector('#new');
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    await stage.click({ visitor: 'alex-rough', token: a.token, x: btnPosA.x, y: btnPosA.y, thinking: 'Trying New space on rough version', expect: 'Dialog opens', sure: 'sure' });
    await stage.go_back({ visitor: 'alex-rough', token: a.token, thinking: 'Trying back', expect: 'Previous page', sure: 'auto' });

    const btnPosB = await stage.visits.get('alex-smooth').adapter.page.evaluate(() => {
      const el = document.querySelector('#new');
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    await stage.click({ visitor: 'alex-smooth', token: b.token, x: btnPosB.x, y: btnPosB.y, thinking: 'Trying New space on smooth version', expect: 'Dialog opens smoothly', sure: 'sure' });

    // Director probe tools on smooth version (close dialog first or probe Cancel button).
    const cancelPosB = await stage.visits.get('alex-smooth').adapter.page.evaluate(() => {
      const el = document.querySelector('#no');
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    const probe1 = await stage.probe({ visitor: 'alex-smooth', kind: 'change_of_mind', x: cancelPosB.x, y: cancelPosB.y, then_x: btnPosB.x, then_y: btnPosB.y, after_ms: 100 });
    assert.match(probe1.text, /Measured:/);
    const probe2 = await stage.probe({ visitor: 'alex-smooth', kind: 'hold_down', x: btnPosB.x, y: btnPosB.y });
    assert.match(probe2.text, /Measured:/);

    // Find a filmed step number for A and B to test film() and pair().
    const jA = JSON.parse(fs.readFileSync(path.join(runDir, 'alex-rough', 'journal.json'), 'utf8'));
    const jB = JSON.parse(fs.readFileSync(path.join(runDir, 'alex-smooth', 'journal.json'), 'utf8'));
    const filmedA = jA.steps.find(s => s.film?.length >= 2);
    const filmedB = jB.steps.find(s => s.film?.length >= 2);
    assert.ok(filmedA && filmedB, 'both visits must have filmed steps');

    // Director film() returns a contact strip JPEG.
    const filmRes = await stage.film({ visitor: 'alex-rough', run: runDir, step: filmedA.n, frames: 4 });
    assert.equal(filmRes.images.length, 1);
    assert.equal(Buffer.from(filmRes.images[0], 'base64')[0], 0xff);

    // Director pair() -> visitor see_pair() -> visitor pick_one() -> persisted pair JSON.
    const pairRes = await stage.pair({
      run: runDir,
      a: { visitor: 'alex-rough', step: filmedA.n },
      b: { visitor: 'alex-smooth', step: filmedB.n },
      moment: 'Clicking the main button',
    });
    const pairId = pairRes.text.match(/pair-[a-z0-9]+/i)?.[0];
    assert.ok(pairId, 'pair() must return pair id');

    const seenPair = await stage.see_pair({ pair: pairId });
    assert.equal(seenPair.images.length, 1);
    assert.equal(Buffer.from(seenPair.images[0], 'base64')[0], 0xff);

    await stage.pick_one({ pair: pairId, visitor: 'judge-1', pick: 'one', why: 'Top strip felt much crisper.' });
    const pairJson = JSON.parse(fs.readFileSync(path.join(runDir, 'pairs', `${pairId}.json`), 'utf8'));
    assert.equal(pairJson.votes.length, 1);
    assert.equal(pairJson.votes[0].who, 'judge-1');
    assert.ok(['a', 'b'].includes(pairJson.votes[0].chose));

    // Director journal() returns readable transcript with steps and mutters.
    const jText = await stage.journal({ visitor: 'alex-rough', run: runDir });
    assert.match(jText.text, /alex-rough/);
    assert.match(jText.text, /Hmm, let me inspect the form/);

    await stage.close();
  } finally {
    await stage.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
