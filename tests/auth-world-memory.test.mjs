import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { saveEncryptedSignin, loadSignin, resolveAuth, evaluateMutationPolicy } from '../plugin/engine/auth.mjs';
import { fetchMailpitInbox, buildDeskState, describeDesk, matchRouteFault } from '../plugin/engine/world.mjs';
import { extractMemoryFromJournal, mergeLedger, decayMemory, contextDecay } from '../plugin/engine/memory.mjs';

test('encrypted AES-256-GCM vault signins, API mint auth, and network mutation firewall', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'us-auth-'));
  try {
    const file = saveEncryptedSignin({
      name: 'staging-admin',
      storageState: { cookies: [{ name: 'sid', value: 'secret-jwt' }], origins: [{ origin: 'https://app.test', indexedDB: [] }] },
      ttl_hours: 12,
      home,
    });
    assert.ok(fs.existsSync(file));
    const rawOnDisk = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(rawOnDisk, /secret-jwt/); // Must be encrypted on disk!
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);

    const loaded = loadSignin('staging-admin', home);
    assert.equal(loaded.encrypted, true);
    assert.equal(loaded.expired, false);
    assert.equal(loaded.storageState.cookies[0].value, 'secret-jwt');

    // Tier-1 api_mint hook test.
    const minted = resolveAuth({
      visitor: 'marisol',
      role: 'admin',
      auth: {
        tier: 'api_mint',
        command: `node -e 'console.log(JSON.stringify({ headers: { "x-role": process.env.USER_STAGE_ROLE }, env: { USER: process.env.USER_STAGE_VISITOR } }))'`,
      },
      home,
    });
    assert.equal(minted.headers['x-role'], 'admin');
    assert.equal(minted.env.USER, 'marisol');

    // Mutation firewall rules.
    assert.equal(evaluateMutationPolicy({ method: 'GET', url: 'https://app.test/items', policy: 'read_only' }).allow, true);
    assert.equal(evaluateMutationPolicy({ method: 'POST', url: 'https://app.test/items', policy: 'read_only' }).allow, false);
    assert.equal(evaluateMutationPolicy({ method: 'POST', url: 'https://app.test/items', policy: 'tenant_jailed', originHost: 'app.test' }).allow, true);
    assert.equal(evaluateMutationPolicy({ method: 'POST', url: 'https://api.stripe.com/v1/charges', policy: 'tenant_jailed', originHost: 'app.test' }).allow, false);
    assert.equal(evaluateMutationPolicy({ method: 'DELETE', url: 'https://app.test/space/1', policy: 'sandbox_full', originHost: 'app.test' }).allow, true);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('Mailpit visual inbox fetcher, Virtual Desk props, and deterministic fault matching', async () => {
  const srv = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/api/v1/search') || req.url === '/api/v1/messages') {
      res.end(JSON.stringify({ messages: [{ ID: 'msg-1', From: { Address: 'no-reply@app.test' }, Subject: 'Your code is 482910', Snippet: 'Enter 482910' }] }));
    } else if (req.url === '/api/v1/message/msg-1') {
      res.end(JSON.stringify({ ID: 'msg-1', From: { Address: 'no-reply@app.test' }, Subject: 'Your code is 482910', HTML: '<h1>482910</h1>' }));
    }
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'us-world-'));
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const list = await fetchMailpitInbox({ mailpitUrl: base, email: 'marisol@test.local' });
    assert.match(list.text, /482910/);
    const openMsg = await fetchMailpitInbox({ mailpitUrl: base, email: 'marisol@test.local', messageIndex: 0 });
    assert.match(openMsg.selected.html, /<h1>482910<\/h1>/);

    const csv = path.join(tmp, 'expenses.csv');
    fs.writeFileSync(csv, 'item,amount\nroof,400\n');
    const desk = buildDeskState({ desk_files: [csv], desk_note: 'PO #9941 for D. Cole', inbox_email: 'marisol@test.local' });
    const desc = describeDesk(desk);
    assert.match(desc, /PO #9941/);
    assert.match(desc, /expenses\.csv/);

    const faults = [{ match: '/api/save', method: 'POST', status: 500, once: true }];
    assert.equal(matchRouteFault(faults, 'https://app.test/api/save', 'POST')?.status, 500);
    assert.equal(matchRouteFault(faults, 'https://app.test/api/save', 'POST'), null); // once consumed
  } finally {
    srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('longitudinal returning-user memory exhibits differential Ebbinghaus decay (episodic fast, emotional/procedural slow)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'us-mem-'));
  const run = path.join(home, 'run1');
  try {
    fs.mkdirSync(path.join(run, 'marisol'), { recursive: true });
    const journal = {
      visitor: 'Marisol',
      steps: [
        { n: 1, kind: 'arrive', page: 'https://app.test/home', measured: { changed: true } },
        { n: 2, kind: 'click', at: [100, 200], page: 'https://app.test/projects', thinking: 'Open left Projects sidebar', sure: 'sure', measured: { changed: true, real_answer_ms: 140 } },
        { n: 3, kind: 'click', at: [800, 120], page: 'https://app.test/export', thinking: 'Export CSV', reaction: 'Export froze forever', dead: true, measured: { changed: false, real_answer_ms: 4000 } },
      ],
      exit: { did_it: 'partly', three_words: 'fast, cluttered, flaky', worst_moment: 'Export froze and lost my selection', best_moment: 'Sidebar was quick', trust: 'Not sure I trust exports' },
    };
    fs.writeFileSync(path.join(run, 'marisol', 'journal.json'), JSON.stringify(journal));

    // Reinforce procedural habit across two visits.
    const ext = extractMemoryFromJournal(journal);
    let ledger = mergeLedger(null, ext);
    ledger = mergeLedger(ledger, ext);

    const day1 = decayMemory(ledger, 1);
    const day21 = decayMemory(ledger, 21);

    // Day 1 retains clear episodic recall; Day 21 forgets exact episodic paths while retaining habits & emotional trust scars!
    assert.ok(day1.remembered_clearly.length > 0);
    assert.equal(day21.remembered_clearly.length, 0);
    assert.ok(day21.habits.length > 0, 'Reinforced procedural habit should survive Day 21');
    assert.ok(day21.emotional_residue.length > 0, 'Peak-End emotional scar should survive Day 21');

    const res = contextDecay({ product: 'Halden', persona: 'marisol', run, elapsed_days: 14, home });
    assert.match(res.brief_fragment, /14 day/);
    assert.match(res.brief_fragment, /Export froze/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
