// Machine-readable run-metrics.json generator and CI/PR regression diff engine (diff_runs).
import fs from 'node:fs';
import path from 'node:path';
import { people, facts, agreement, divergence, panelDiversity } from './dialogue.mjs';
import { atomicWrite } from './migrate.mjs';

const FEEL_RANK = { 'not seen': 0, breaks: 1, slips: 2, holds: 3 };

function fingerprintFinding(f) {
  const normTitle = String(f.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 5).join('-');
  return `${f.kind || 'works'}:${normTitle}`;
}

export function computeRunMetrics(run, findingsObj = null) {
  const P = people(run).filter(p => !p.j.control);
  const fPath = path.join(run, 'findings.json');
  const F = findingsObj || (fs.existsSync(fPath) ? JSON.parse(fs.readFileSync(fPath, 'utf8')) : null);

  let finished = 0;
  let deadClicks = 0;
  let patienceExhausted = 0;
  let a11yUnlabeled = 0;
  const answerTimes = [];
  const surfaces = new Set();

  for (const p of P) {
    surfaces.add(p.j.surface || 'web');
    const st = facts(p.j);
    deadClicks += st.dead;
    if (st.out) patienceExhausted++;
    if (p.j.exit?.did_it && /^yes|done|finished|got it|found/i.test(String(p.j.exit.did_it).trim())) finished++;
    for (const s of p.j.steps || []) {
      if (typeof s.measured?.real_answer_ms === 'number') answerTimes.push(s.measured.real_answer_ms);
      if (typeof s.a11y?.unlabeled_interactive === 'number') a11yUnlabeled = Math.max(a11yUnlabeled, s.a11y.unlabeled_interactive);
    }
  }
  answerTimes.sort((a, b) => a - b);
  const p95 = answerTimes.length ? answerTimes[Math.floor(answerTimes.length * 0.95)] : null;

  const ag = agreement(run);
  const div = divergence(run);
  const diversity = panelDiversity(run);
  const totalChecked = Object.values(div.byPerson).reduce((s, x) => s + x.steps_checked, 0);
  const totalDiv = div.polite_masking.length + div.unfounded_criticism.length;

  const feelVerdicts = {};
  if (F?.feel) {
    for (const [k, v] of Object.entries(F.feel)) feelVerdicts[k] = v?.verdict || 'not seen';
  }

  const metrics = {
    version: 1,
    generated_at: new Date().toISOString(),
    run: path.resolve(run),
    product: F?.product || '',
    surfaces: [...surfaces],
    personas: P.length,
    completion_rate: P.length ? +(finished / P.length).toFixed(3) : null,
    dead_clicks: deadClicks,
    patience_exhausted: patienceExhausted,
    p95_real_answer_ms: p95,
    a11y_unlabeled_controls: a11yUnlabeled,
    feel_verdicts: feelVerdicts,
    krippendorff_alpha: ag ? {
      about: ag.alpha_about,
      about_set: ag.alpha_about_set,
      mood: ag.alpha_mood,
      hollow_ac1: ag.ac1_hollow,
    } : null,
    divergence_ratio: totalChecked ? +(totalDiv / totalChecked).toFixed(3) : 0,
    panel_diversity: diversity,
    finding_fingerprints: (F?.findings || []).map(f => ({
      fp: fingerprintFinding(f),
      title: f.title,
      kind: f.kind,
      weight: f.weight,
      who: f.who || [],
    })),
  };

  atomicWrite(path.join(run, 'run-metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
  return metrics;
}

function loadOrComputeMetrics(runDir) {
  const mPath = path.join(runDir, 'run-metrics.json');
  if (fs.existsSync(mPath)) return JSON.parse(fs.readFileSync(mPath, 'utf8'));
  return computeRunMetrics(runDir);
}

/**
 * Compares baseline run vs candidate/PR run and emits structured regressions + GitHub PR Markdown.
 */
export function diffRuns({ baseline_run, candidate_run } = {}) {
  const base = loadOrComputeMetrics(path.resolve(baseline_run));
  const cand = loadOrComputeMetrics(path.resolve(candidate_run));

  const regressions = [];
  const improvements = [];

  // 1. Completion & exhaustion regressions.
  if (base.completion_rate !== null && cand.completion_rate !== null) {
    if (cand.completion_rate < base.completion_rate - 0.05) {
      regressions.push(`Completion dropped: ${(base.completion_rate * 100).toFixed(0)}% -> ${(cand.completion_rate * 100).toFixed(0)}%`);
    } else if (cand.completion_rate > base.completion_rate + 0.05) {
      improvements.push(`Completion improved: ${(base.completion_rate * 100).toFixed(0)}% -> ${(cand.completion_rate * 100).toFixed(0)}%`);
    }
  }
  if (cand.patience_exhausted > base.patience_exhausted) {
    regressions.push(`More visitors ran out of patience: ${base.patience_exhausted} -> ${cand.patience_exhausted}`);
  }
  if (cand.dead_clicks > base.dead_clicks) {
    regressions.push(`Dead clicks increased: ${base.dead_clicks} -> ${cand.dead_clicks}`);
  } else if (cand.dead_clicks < base.dead_clicks) {
    improvements.push(`Dead clicks reduced: ${base.dead_clicks} -> ${cand.dead_clicks}`);
  }

  // 2. Latency p95 regression (>25% slower and >200ms delta).
  if (base.p95_real_answer_ms != null && cand.p95_real_answer_ms != null) {
    if (cand.p95_real_answer_ms > base.p95_real_answer_ms * 1.25 && cand.p95_real_answer_ms - base.p95_real_answer_ms > 200) {
      regressions.push(`p95 answer latency regressed: ${base.p95_real_answer_ms}ms -> ${cand.p95_real_answer_ms}ms`);
    } else if (cand.p95_real_answer_ms < base.p95_real_answer_ms * 0.75 && base.p95_real_answer_ms - cand.p95_real_answer_ms > 200) {
      improvements.push(`p95 answer latency improved: ${base.p95_real_answer_ms}ms -> ${cand.p95_real_answer_ms}ms`);
    }
  }

  // 3. Feel verdict diffs.
  const feelKeys = new Set([...Object.keys(base.feel_verdicts || {}), ...Object.keys(cand.feel_verdicts || {})]);
  for (const k of feelKeys) {
    const bv = base.feel_verdicts?.[k] || 'not seen';
    const cv = cand.feel_verdicts?.[k] || 'not seen';
    if (bv !== 'not seen' && cv !== 'not seen' && FEEL_RANK[cv] < FEEL_RANK[bv]) {
      regressions.push(`Feel "${k}" regressed: ${bv} -> ${cv}`);
    } else if (bv !== 'not seen' && cv !== 'not seen' && FEEL_RANK[cv] > FEEL_RANK[bv]) {
      improvements.push(`Feel "${k}" improved: ${bv} -> ${cv}`);
    }
  }

  // 4. Finding fingerprint diffs.
  const baseFps = new Map((base.finding_fingerprints || []).map(f => [f.fp, f]));
  const candFps = new Map((cand.finding_fingerprints || []).map(f => [f.fp, f]));
  for (const [fp, f] of candFps) {
    if (!baseFps.has(fp) && f.weight >= 2) {
      regressions.push(`New weight-${f.weight} ${f.kind} finding: "${f.title}" (${(f.who || []).join(', ')})`);
    }
  }
  for (const [fp, f] of baseFps) {
    if (!candFps.has(fp) && f.weight >= 2) {
      improvements.push(`Resolved weight-${f.weight} ${f.kind} finding: "${f.title}"`);
    }
  }

  // 5. Accessibility regression.
  if (cand.a11y_unlabeled_controls > base.a11y_unlabeled_controls) {
    regressions.push(`Unlabeled screen-reader controls increased: ${base.a11y_unlabeled_controls} -> ${cand.a11y_unlabeled_controls}`);
  }

  const status = regressions.length ? 'REGRESSED' : improvements.length ? 'IMPROVED' : 'UNCHANGED';
  const md = [
    `## User Stage PR Diff — ${status}`,
    `- **Baseline:** \`${path.basename(base.run)}\` (${base.personas} personas, p95 ${base.p95_real_answer_ms ?? 'n/a'}ms)`,
    `- **Candidate:** \`${path.basename(cand.run)}\` (${cand.personas} personas, p95 ${cand.p95_real_answer_ms ?? 'n/a'}ms)`,
    '',
    regressions.length ? `### Regressions (${regressions.length})\n` + regressions.map(r => `- ❌ ${r}`).join('\n') : '### Regressions\n- None detected.',
    '',
    improvements.length ? `### Improvements (${improvements.length})\n` + improvements.map(i => `- ✅ ${i}`).join('\n') : '',
  ].filter(Boolean).join('\n');

  return { status, regressions, improvements, baseline: base, candidate: cand, markdown: md, text: md };
}
