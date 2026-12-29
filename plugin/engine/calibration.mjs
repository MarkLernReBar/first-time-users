// Stratified sim-to-real calibration scorecard and Spearman funnel concordance.
import fs from 'node:fs';
import path from 'node:path';
import { homeDir, contextDir, clientTag, atomicWrite, safeSlug } from './migrate.mjs';

const CATEGORIES = ['way', 'sense', 'works', 'feel', 'look', 'voice', 'trust', 'worth'];

function calibrationPath(home = homeDir()) {
  return path.join(contextDir(home), 'calibration.json');
}

function readCalibration(home = homeDir()) {
  const p = calibrationPath(home);
  if (!fs.existsSync(p)) return { version: 1, records: [], funnels: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return { version: 1, records: parsed.records || [], funnels: parsed.funnels || [] };
  } catch {
    return { version: 1, records: [], funnels: [] };
  }
}

function ratio(num, den) {
  return den > 0 ? +(num / den).toFixed(3) : null;
}

function badge(precision, recall, support) {
  if (support < 3 || precision === null || recall === null) return 'untested';
  if (precision >= 0.7 && recall >= 0.6) return 'calibrated';
  if (precision >= 0.5 && recall >= 0.4) return 'caution';
  return 'unreliable';
}

/**
 * Computes tie-adjusted Spearman rank correlation rho_s in [-1, 1].
 */
export function spearmanRankCorrelation(xs, ys) {
  if (!Array.isArray(xs) || !Array.isArray(ys) || xs.length !== ys.length || xs.length < 2) return null;
  const rank = arr => {
    const idx = arr.map((v, i) => ({ v: +v, i })).sort((a, b) => a.v - b.v);
    const out = new Array(arr.length);
    for (let i = 0; i < idx.length;) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1].v === idx[i].v) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) out[idx[k].i] = avg;
      i = j + 1;
    }
    return out;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = rx.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const a = rx[i] - mx;
    const b = ry[i] - my;
    num += a * b;
    dx2 += a * a;
    dy2 += b * b;
  }
  const den = Math.sqrt(dx2 * dy2);
  return den === 0 ? 0 : +(num / den).toFixed(3);
}

export function summarizeCalibration(home = homeDir()) {
  const data = readCalibration(home);
  const byCategory = {};
  const bySeverity = { 1: { tp: 0, fp: 0, fn: 0 }, 2: { tp: 0, fp: 0, fn: 0 }, 3: { tp: 0, fp: 0, fn: 0 } };
  let totalTp = 0, totalFp = 0, totalFn = 0, totalRealUsers = 0;

  for (const c of CATEGORIES) byCategory[c] = { tp: 0, fp: 0, fn: 0 };

  for (const rec of data.records) {
    totalRealUsers += Number(rec.real_n || 0);
    for (const e of rec.entries || []) {
      const tp = Math.max(0, Number(e.tp || 0));
      const fp = Math.max(0, Number(e.fp || 0));
      const fn = Math.max(0, Number(e.fn || 0));
      totalTp += tp; totalFp += fp; totalFn += fn;
      const cat = String(e.category || 'works').toLowerCase();
      if (!byCategory[cat]) byCategory[cat] = { tp: 0, fp: 0, fn: 0 };
      byCategory[cat].tp += tp; byCategory[cat].fp += fp; byCategory[cat].fn += fn;
      const sev = [1, 2, 3].includes(Number(e.severity)) ? Number(e.severity) : 2;
      bySeverity[sev].tp += tp; bySeverity[sev].fp += fp; bySeverity[sev].fn += fn;
    }
  }

  const fmt = ({ tp, fp, fn }) => {
    const precision = ratio(tp, tp + fp);
    const recall = ratio(tp, tp + fn);
    const fdr = ratio(fp, tp + fp);
    const f1 = precision !== null && recall !== null && (precision + recall) > 0
      ? +(2 * precision * recall / (precision + recall)).toFixed(3)
      : null;
    const support = tp + fn;
    return { tp, fp, fn, precision, recall, fdr, f1, support, badge: badge(precision, recall, support) };
  };

  const categories = {};
  for (const [k, v] of Object.entries(byCategory)) {
    if (v.tp + v.fp + v.fn > 0) categories[k] = fmt(v);
  }
  const severities = {
    1: fmt(bySeverity[1]),
    2: fmt(bySeverity[2]),
    3: fmt(bySeverity[3]),
  };
  const overall = fmt({ tp: totalTp, fp: totalFp, fn: totalFn });
  const latestFunnel = data.funnels.at(-1) || null;

  return {
    sessions: data.records.length,
    real_users: totalRealUsers,
    overall,
    categories,
    severities,
    latest_funnel: latestFunnel,
  };
}

export function recordCalibration({ product, real_n, entries = [], note = '', source, home = homeDir() } = {}) {
  const data = readCalibration(home);
  const by = clientTag(source);
  const date = new Date().toISOString().slice(0, 10);
  const normalized = (entries || []).map(e => ({
    category: String(e.category || 'works').toLowerCase(),
    severity: [1, 2, 3].includes(Number(e.severity)) ? Number(e.severity) : 2,
    tp: Math.max(0, Number(e.tp || 0)),
    fp: Math.max(0, Number(e.fp || 0)),
    fn: Math.max(0, Number(e.fn || 0)),
  }));
  data.records.push({
    date,
    product: safeSlug(product, 'general'),
    productName: String(product || 'general'),
    real_n: Math.max(1, Number(real_n || 1)),
    entries: normalized,
    note: String(note || '').trim(),
    source: by,
  });
  atomicWrite(calibrationPath(home), JSON.stringify(data, null, 2) + '\n');

  // Mirror human-readable line to track-record.md for backward visibility.
  const tp = normalized.reduce((s, e) => s + e.tp, 0);
  const fp = normalized.reduce((s, e) => s + e.fp, 0);
  const fn = normalized.reduce((s, e) => s + e.fn, 0);
  const trackPath = path.join(contextDir(home), 'track-record.md');
  const prev = fs.existsSync(trackPath) ? fs.readFileSync(trackPath, 'utf8').trimEnd() + '\n' : '# Track record\n\nShared real-user calibration across projects (Claude and Antigravity).\n\n';
  const line = `- ${date} | ${product} | ${real_n} real user(s) | ${tp}/${tp + fn} found (recall ${ratio(tp, tp + fn) ?? 'n/a'}) | ${fp} invented (precision ${ratio(tp, tp + fp) ?? 'n/a'})${note ? ' | ' + note : ''} [${by}]`;
  atomicWrite(trackPath, prev + line + '\n');

  const summary = summarizeCalibration(home);
  return {
    text: `Recorded calibration for ${product} (${real_n} real users: ${tp} caught, ${fn} missed, ${fp} invented).\nOverall precision=${summary.overall.precision ?? 'n/a'}, recall=${summary.overall.recall ?? 'n/a'} across ${summary.real_users} real users.`,
    summary,
  };
}

export function recordFunnelConcordance({ product, steps = [], home = homeDir() } = {}) {
  if (!Array.isArray(steps) || steps.length < 2) {
    const err = new Error('Pass at least 2 funnel steps with synthetic_friction and real_dropoff.');
    err.plain = true;
    throw err;
  }
  const rho = spearmanRankCorrelation(
    steps.map(s => Number(s.synthetic_friction || 0)),
    steps.map(s => Number(s.real_dropoff || 0))
  );
  const data = readCalibration(home);
  const entry = {
    date: new Date().toISOString().slice(0, 10),
    product: safeSlug(product, 'general'),
    steps: steps.length,
    spearman_rho: rho,
  };
  data.funnels.push(entry);
  atomicWrite(calibrationPath(home), JSON.stringify(data, null, 2) + '\n');
  const verdict = rho === null ? 'insufficient' : rho >= 0.7 ? 'strong' : rho >= 0.4 ? 'moderate' : 'weak';
  return {
    text: `Funnel concordance for ${product}: Spearman rho_s = ${rho} (${verdict}) across ${steps.length} steps.`,
    entry,
  };
}
