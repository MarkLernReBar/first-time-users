// Canonical home directory resolution and atomic one-time migration from ~/.first-time-users -> ~/.user-stage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export function legacyHomeDir() {
  return path.join(os.homedir(), '.first-time-users');
}

export function homeDir() {
  if (process.env.USER_STAGE_HOME) return path.resolve(process.env.USER_STAGE_HOME);
  if (process.env.FIRST_TIME_USERS_HOME) return path.resolve(process.env.FIRST_TIME_USERS_HOME);
  return path.join(os.homedir(), '.user-stage');
}

export const contextDir = (home = homeDir()) => path.join(home, 'context');
export const runtimeDir = (home = homeDir()) => path.join(home, 'runtime');
export const signinsDir = (home = homeDir()) => path.join(home, 'signins');

export function clientTag(source) {
  return String(
    source ||
    process.env.USER_STAGE_CLIENT ||
    process.env.FIRST_TIME_USERS_CLIENT ||
    'unknown'
  ).trim().toLowerCase() || 'unknown';
}

export function safeSlug(input, fallback = '') {
  const s = String(input || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  if (!s || s === '.' || s === '..') return fallback;
  return s;
}

export function atomicWrite(filePath, content, mode) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, mode ? { mode } : undefined);
  fs.renameSync(tmp, filePath);
}

function copyMissingTree(src, dst, preserveSensitiveMode = false) {
  if (!fs.existsSync(src)) return 0;
  let copied = 0;
  const stat = fs.lstatSync(src);
  if (stat.isSymbolicLink()) {
    if (!fs.existsSync(dst)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.symlinkSync(fs.readlinkSync(src), dst);
      copied++;
    }
    return copied;
  }
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true, mode: preserveSensitiveMode ? 0o700 : undefined });
    if (preserveSensitiveMode) {
      try { fs.chmodSync(dst, 0o700); } catch {}
    }
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store') continue;
      copied += copyMissingTree(path.join(src, entry), path.join(dst, entry), preserveSensitiveMode);
    }
    return copied;
  }
  if (!fs.existsSync(dst)) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const data = fs.readFileSync(src);
    atomicWrite(dst, data, preserveSensitiveMode ? 0o600 : undefined);
    copied++;
  }
  return copied;
}

/**
 * Idempotently copies existing ~/.first-time-users data into ~/.user-stage on first boot.
 * Never deletes or mutates the legacy directory.
 */
export function ensureMigrated({ home = homeDir(), legacyFrom = legacyHomeDir() } = {}) {
  const target = path.resolve(home);
  const source = path.resolve(legacyFrom);
  if (target === source) return { migrated: false, reason: 'same-dir' };

  const marker = path.join(target, '.migrated-from-ftu');
  if (fs.existsSync(marker)) return { migrated: false, reason: 'already-migrated' };
  if (!fs.existsSync(source)) return { migrated: false, reason: 'no-legacy-dir' };

  // Only auto-migrate when targeting ~/.user-stage OR when legacyFrom was explicitly passed.
  const isDefaultTarget = target === path.resolve(os.homedir(), '.user-stage');
  const explicitLegacy = arguments[0] && 'legacyFrom' in arguments[0];
  if (!isDefaultTarget && !explicitLegacy) return { migrated: false, reason: 'custom-home' };

  fs.mkdirSync(target, { recursive: true });
  const counts = {
    context: copyMissingTree(path.join(source, 'context'), path.join(target, 'context'), false),
    signins: copyMissingTree(path.join(source, 'signins'), path.join(target, 'signins'), true),
    packages: 0,
  };

  for (const file of ['package.json', 'package-lock.json']) {
    const srcFile = path.join(source, file);
    const dstFile = path.join(target, file);
    if (fs.existsSync(srcFile) && !fs.existsSync(dstFile)) {
      atomicWrite(dstFile, fs.readFileSync(srcFile));
      counts.packages++;
    }
  }
  // Reuse existing installed playwright-core / node_modules without bloating disk or breaking offline runs.
  const srcNm = path.join(source, 'node_modules');
  const dstNm = path.join(target, 'node_modules');
  if (fs.existsSync(srcNm) && !fs.existsSync(dstNm)) {
    try {
      fs.symlinkSync(srcNm, dstNm, 'dir');
      counts.packages++;
    } catch {
      counts.packages += copyMissingTree(srcNm, dstNm, false);
    }
  }

  const receipt = {
    migratedAt: new Date().toISOString(),
    from: source,
    to: target,
    counts,
  };
  atomicWrite(marker, JSON.stringify(receipt, null, 2) + '\n');
  return { migrated: true, receipt };
}
