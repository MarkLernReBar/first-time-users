import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureMigrated } from '../plugin/engine/migrate.mjs';

test('atomic one-time migration copies context, signins (0600), and packages without touching legacy dir', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'us-mig-'));
  const legacy = path.join(tmp, '.first-time-users');
  const next = path.join(tmp, '.user-stage');
  try {
    fs.mkdirSync(path.join(legacy, 'context', 'casts'), { recursive: true });
    fs.mkdirSync(path.join(legacy, 'context', 'products', 'enreached'), { recursive: true });
    fs.mkdirSync(path.join(legacy, 'signins'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(legacy, 'context', 'casts', 'enreached.md'), '## Marisol\nRoofing ops');
    fs.writeFileSync(path.join(legacy, 'context', 'products', 'enreached', 'profile.json'), '{"slug":"enreached"}');
    fs.writeFileSync(path.join(legacy, 'signins', 'staging.json'), '{"cookies":[]}', { mode: 0o600 });
    fs.writeFileSync(path.join(legacy, 'package.json'), '{"dependencies":{"playwright-core":"^1"}}');

    const r1 = ensureMigrated({ home: next, legacyFrom: legacy });
    assert.equal(r1.migrated, true);
    assert.equal(fs.readFileSync(path.join(next, 'context', 'casts', 'enreached.md'), 'utf8'), '## Marisol\nRoofing ops');
    assert.ok(fs.existsSync(path.join(next, 'signins', 'staging.json')));
    assert.equal(fs.statSync(path.join(next, 'signins', 'staging.json')).mode & 0o777, 0o600);
    // Legacy directory stays intact.
    assert.ok(fs.existsSync(path.join(legacy, 'context', 'casts', 'enreached.md')));

    // Idempotent second call does nothing.
    const r2 = ensureMigrated({ home: next, legacyFrom: legacy });
    assert.equal(r2.migrated, false);
    assert.equal(r2.reason, 'already-migrated');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
