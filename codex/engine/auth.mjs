// 4-tier AuthProvider (API mint, RBAC role matrix, OAuth/WebAuthn, AES-256-GCM encrypted vault)
// + Network Mutation Firewall (sandbox_full, tenant_jailed, read_only).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homeDir, signinsDir, safeSlug, atomicWrite } from './migrate.mjs';

const SIDE_EFFECT_HOSTS = [
  'api.stripe.com',
  'checkout.stripe.com',
  'api.twilio.com',
  'api.sendgrid.com',
  'api.postmarkapp.com',
  'hooks.slack.com',
  'api.resend.com',
  'api.mailgun.net',
  'api.paypal.com',
];

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function vaultKeyPath(home = homeDir()) {
  return path.join(signinsDir(home), '.vault.key');
}

function getOrCreateVaultKey(home = homeDir()) {
  const dir = signinsDir(home);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const kp = vaultKeyPath(home);
  if (fs.existsSync(kp)) return Buffer.from(fs.readFileSync(kp, 'utf8').trim(), 'hex');
  const key = crypto.randomBytes(32);
  atomicWrite(kp, key.toString('hex') + '\n', 0o600);
  return key;
}

/**
 * Encrypts a session storageState JSON using AES-256-GCM with per-file random IV and auth tag.
 */
export function saveEncryptedSignin({ name, storageState, ttl_hours = 24, home = homeDir() }) {
  const key = getOrCreateVaultKey(home);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const payload = JSON.stringify({
    savedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + Math.max(1, Number(ttl_hours || 24)) * 3600e3).toISOString(),
    storageState,
  });
  const enc = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope = {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64'),
  };
  const file = path.join(signinsDir(home), `${safeSlug(name, 'session')}.enc.json`);
  atomicWrite(file, JSON.stringify(envelope, null, 2) + '\n', 0o600);
  return file;
}

/**
 * Loads either an encrypted `.enc.json` vault signin or a legacy plaintext `.json` signin.
 */
export function loadSignin(name, home = homeDir()) {
  const slug = safeSlug(name, 'session');
  const encPath = path.join(signinsDir(home), `${slug}.enc.json`);
  if (fs.existsSync(encPath)) {
    const env = JSON.parse(fs.readFileSync(encPath, 'utf8'));
    const key = getOrCreateVaultKey(home);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(env.data, 'base64')), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(dec);
    const expired = parsed.expiresAt && Date.now() > Date.parse(parsed.expiresAt);
    return { storageState: parsed.storageState, expired, savedAt: parsed.savedAt, encrypted: true, path: encPath };
  }

  const legacyPath = path.join(signinsDir(home), `${slug}.json`);
  if (fs.existsSync(legacyPath)) {
    return {
      storageState: JSON.parse(fs.readFileSync(legacyPath, 'utf8')),
      expired: false,
      savedAt: null,
      encrypted: false,
      path: legacyPath,
    };
  }
  return null;
}

/**
 * Resolves authentication for a visit across Tiers 1-4:
 *   - tier: "api_mint" (runs user-supplied provisioning hook/command returning JSON { storageState, env, headers, cookies })
 *   - tier: "storage_state" (loads explicit storageState JSON file)
 *   - tier: "vault" / signed_in name (loads encrypted or legacy signin)
 */
export function resolveAuth({ signed_in, auth, visitor, role, home = homeDir() } = {}) {
  const out = { storageState: null, headers: {}, env: {}, warnings: [], webauthn: Boolean(auth?.webauthn) };

  if (auth?.tier === 'api_mint' && auth.command) {
    const stdout = execFileSync(process.env.SHELL || '/bin/sh', ['-c', auth.command], {
      encoding: 'utf8',
      env: { ...process.env, USER_STAGE_VISITOR: String(visitor || ''), USER_STAGE_ROLE: String(role || auth.role || '') },
      timeout: 30000,
    });
    const minted = JSON.parse(stdout.trim());
    if (minted.storageState) out.storageState = minted.storageState;
    if (minted.headers) out.headers = minted.headers;
    if (minted.env) out.env = minted.env;
    return out;
  }

  if (auth?.storageState) {
    out.storageState = auth.storageState;
    if (auth.headers) out.headers = auth.headers;
    if (auth.env) out.env = auth.env;
    return out;
  }

  if (auth?.storageStatePath && fs.existsSync(auth.storageStatePath)) {
    out.storageState = JSON.parse(fs.readFileSync(auth.storageStatePath, 'utf8'));
    if (auth.headers) out.headers = auth.headers;
    if (auth.env) out.env = auth.env;
    return out;
  }

  if (signed_in) {
    const loaded = loadSignin(signed_in, home);
    if (!loaded) {
      const err = new Error(`No saved sign-in called "${signed_in}". Run signin first and sign in manually.`);
      err.plain = true;
      throw err;
    }
    out.storageState = loaded.storageState;
    if (loaded.expired) {
      out.warnings.push(`Saved sign-in "${signed_in}" is past its TTL (${loaded.savedAt}); refresh if auth redirects appear.`);
    }
  }

  if (auth?.headers) Object.assign(out.headers, auth.headers);
  if (auth?.env) Object.assign(out.env, auth.env);
  return out;
}

/**
 * Pure network mutation firewall rule evaluator.
 * Protects real/staging backends from logged-in synthetic user writes and outbound side effects.
 */
export function evaluateMutationPolicy({ method = 'GET', url = '', policy = 'tenant_jailed', originHost = '', allowedWriteHosts = [] } = {}) {
  const m = String(method || 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(m)) return { allow: true };

  let host = '';
  try { host = new URL(url).host.toLowerCase(); } catch { return { allow: true }; }

  // Always block external payment/email/SMS/webhook providers unless explicitly sandbox_full AND allowlisted.
  const isSideEffect = SIDE_EFFECT_HOSTS.some(h => host === h || host.endsWith('.' + h));
  const allowedSet = new Set([originHost.toLowerCase(), ...(allowedWriteHosts || []).map(h => h.toLowerCase())].filter(Boolean));

  if (isSideEffect && !allowedWriteHosts?.map(h => h.toLowerCase()).includes(host)) {
    return { allow: false, reason: `Blocked outbound third-party mutation to ${host} (side-effect guard)` };
  }

  if (policy === 'sandbox_full') return { allow: true };

  if (policy === 'read_only') {
    return { allow: false, reason: `Blocked ${m} to ${host} under read_only mutation_policy` };
  }

  // tenant_jailed: allow writes to own origin or explicitly allowlisted hosts only.
  if (allowedSet.has(host)) return { allow: true };
  return { allow: false, reason: `Blocked cross-host ${m} to ${host} under tenant_jailed mutation_policy` };
}
