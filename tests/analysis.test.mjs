import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  krippendorffAlpha,
  krippendorffOrdinalAlpha,
  masiSetDistSq,
  gwetsAC1,
  sort,
  adjudicate,
  agreement,
  divergence,
  panelDiversity,
} from '../plugin/engine/dialogue.mjs';
import { build as buildReport } from '../plugin/engine/report.mjs';
import { recordCalibration, summarizeCalibration, recordFunnelConcordance, spearmanRankCorrelation } from '../plugin/engine/calibration.mjs';

test('Krippendorff alpha (nominal, MASI set, ordinal) and Gwet AC1 match mathematical expectations', () => {
  // Perfect nominal agreement -> alpha = 1.
  assert.equal(krippendorffAlpha([['way', 'way'], ['feel', 'feel'], ['trust', 'trust']], (a, b) => a === b ? 0 : 1), 1);
  // Complete disagreement on balanced binary labels -> alpha <= 0.
  const neg = krippendorffAlpha([['way', 'feel'], ['feel', 'way'], ['way', 'feel'], ['feel', 'way']], (a, b) => a === b ? 0 : 1);
  assert.ok(neg <= 0, `Expected <=0, got ${neg}`);

  // MASI partial overlap gets partial distance (0 < d < 1), not 0!
  const dPartial = masiSetDistSq(['way', 'feel'], ['way']);
  assert.ok(dPartial > 0 && dPartial < 1, `Expected partial MASI distance, got ${dPartial}`);
  assert.equal(masiSetDistSq(['way'], ['way']), 0);
  assert.equal(masiSetDistSq(['way'], ['trust']), 1);

  // Ordinal alpha penalizes extreme polarity flips far more than adjacent -1 vs -2.
  const ordClose = krippendorffOrdinalAlpha([[-2, -1], [0, 0], [1, 2], [-1, -1], [2, 2]]);
  const ordFlip = krippendorffOrdinalAlpha([[-2, 2], [2, -2], [1, -1], [-1, 1], [0, 0]]);
  assert.ok(ordClose > 0.7 && ordFlip < 0, `Expected close (${ordClose}) >> flip (${ordFlip})`);

  // Gwet's AC1 handles skewed sparse true flags cleanly without collapsing to NaN/0.
  const ac1 = gwetsAC1([[false, false], [false, false], [false, false], [false, false], [true, true]]);
  assert.equal(ac1, 1);
});

test('report merges both listeners via consensus.json (never drops listener-2) and detects behavioral-verbal divergence', async () => {
  const run = fs.mkdtempSync(path.join(os.tmpdir(), 'us-ana-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'us-cal-'));
  try {
    // Seed two visitors (one with polite masking on a dead click, one with unfounded criticism on a clean step).
    const mkVisitor = (id, steps, exitText) => {
      const dir = path.join(run, id);
      fs.mkdirSync(path.join(dir, 'step-01'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'step-02'), { recursive: true });
      // Minimal valid 1x1 JPEG stub isn't needed if shrink is mocked.
      fs.writeFileSync(path.join(dir, 'step-02', 'after.jpg'), Buffer.from('fakeimg'));
      fs.writeFileSync(path.join(dir, 'journal.json'), JSON.stringify({
        visitor: id, surface: 'web', lifecycle: 'cold_stranger', device: 'desktop', picture: [1280, 800],
        first: { gut: 'Looks okay', what_is_it: 'A tool', for_me: 'Maybe', feels_like: 'An office' },
        steps,
        exit: { did_it: 'no', why_leaving: exitText, how_it_felt: 'Odd', three_words: 'plain, slow, flat', trust: 'no', tell_a_friend: 'skip', come_back: 'no' },
      }));
    };

    mkVisitor('dana', [
      { n: 1, kind: 'arrive', page: 'http://app/home', measured: { changed: true, real_answer_ms: 150 } },
      { n: 2, kind: 'click', page: 'http://app/home', thinking: 'Trying Filter', reaction: 'Seems fine!', dead: true, measured: { changed: false, real_answer_ms: 0 } },
    ], 'Filter was dead');

    mkVisitor('sam', [
      { n: 1, kind: 'arrive', page: 'http://app/home', measured: { changed: true, real_answer_ms: 120 } },
      { n: 2, kind: 'click', page: 'http://app/board', thinking: 'Opening board', reaction: 'Felt super sluggish and broken', measured: { changed: true, real_answer_ms: 90, jumps: [] } },
    ], 'Done here');

    // Submit listener-1 and listener-2 (cross-family) with a deliberate split on dana:2-react.
    const l1 = {};
    const l2 = {};
    const ids = [
      'dana:0-gut', 'dana:0-what_is_it', 'dana:0-for_me', 'dana:0-feels_like', 'dana:2-think', 'dana:2-react',
      'dana:exit-why_leaving', 'dana:exit-how_it_felt', 'dana:exit-trust', 'dana:exit-tell_a_friend', 'dana:exit-come_back',
      'sam:0-gut', 'sam:0-what_is_it', 'sam:0-for_me', 'sam:0-feels_like', 'sam:2-think', 'sam:2-react',
      'sam:exit-why_leaving', 'sam:exit-how_it_felt', 'sam:exit-trust', 'sam:exit-tell_a_friend', 'sam:exit-come_back',
    ];
    for (const id of ids) {
      l1[id] = { rationale: 'neutral', about: 'doing', mood: 0, hollow: false };
      l2[id] = { rationale: 'neutral', about: 'doing', mood: 0, hollow: false };
    }
    l1['dana:2-react'] = { rationale: 'polite', about: 'works', mood: 1, hollow: false };
    l2['dana:2-react'] = { rationale: 'dead click brushed off', about: 'feel', mood: 0, hollow: false };
    l1['sam:2-react'] = { rationale: 'complains of lag', about: 'feel', mood: -2, hollow: false };
    l2['sam:2-react'] = { rationale: 'complains of lag', about: 'feel', mood: -2, hollow: false };

    const f1 = path.join(run, 'l1.json');
    const f2 = path.join(run, 'l2.json');
    fs.writeFileSync(f1, JSON.stringify(l1));
    fs.writeFileSync(f2, JSON.stringify(l2));

    sort({ run, by: 'listener-1', model: 'gemini', file: f1 });
    const s2 = sort({ run, by: 'listener-2', model: 'claude', file: f2 });
    assert.match(s2, /Krippendorff alpha/);
    assert.ok(fs.existsSync(path.join(run, 'sorted', 'splits.json')));

    const ag = agreement(run);
    assert.equal(ag.same_model_warning, false);
    assert.ok(ag.splits.some(s => s.id === 'dana:2-react'));

    // Adjudicate the split explicitly to listener-2's choice ("feel", mood 0) — proving listener-2 is NOT discarded!
    const adjFile = path.join(run, 'adj.json');
    fs.writeFileSync(adjFile, JSON.stringify({
      'dana:2-react': { about: 'feel', mood: 0, hollow: false, note: 'confirmed dead click polite masking' },
    }));
    const adjOut = adjudicate({ run, file: adjFile });
    assert.match(adjOut, /1 adjudicated/);

    // Divergence audit catches BOTH polite_masking (dana step 2) AND unfounded_criticism (sam step 2)!
    const div = divergence(run);
    assert.equal(div.polite_masking.length, 1);
    assert.equal(div.polite_masking[0].who, 'dana');
    assert.equal(div.unfounded_criticism.length, 1);
    assert.equal(div.unfounded_criticism[0].who, 'sam');

    // Panel diversity calculates N_eff.
    const pd = panelDiversity(run);
    assert.equal(pd.n, 2);
    assert.ok(pd.n_eff > 0 && pd.n_eff <= 2);

    // Record calibration and build report.
    recordCalibration({
      product: 'Halden', real_n: 5, home,
      entries: [{ category: 'feel', severity: 3, tp: 4, fp: 1, fn: 1 }],
      note: 'Good feel precision',
    });
    const findingsPath = path.join(run, 'findings.json');
    fs.writeFileSync(findingsPath, JSON.stringify({
      product: 'Halden', date: '29 Dec 2026', headline: 'Filter button does nothing',
      summary: 'Two synthetic users tested Halden.',
      people: [
        { id: 'dana', name: 'Dana', who: 'Ops', came_to: 'Filter', outcome: 'Left', words: 'plain, slow, flat', quote: { who: 'dana', text: 'Seems fine!' } },
        { id: 'sam', name: 'Sam', who: 'Lead', came_to: 'Open board', outcome: 'Left', words: 'plain, slow, flat' },
      ],
      findings: [{ title: 'Dead filter button', kind: 'works', weight: 3, who: ['dana'], happened: 'Click did nothing', quote: { who: 'dana', text: 'Trying Filter' }, fix: 'Wire handler' }],
      feel: {
        natural: { verdict: 'not seen', why: 'still' }, native: { verdict: 'holds', why: 'ok' },
        smooth: { verdict: 'holds', why: 'ok' }, flowing: { verdict: 'not seen', why: 'still' },
        liquid: { verdict: 'not seen', why: 'still' }, alive: { verdict: 'holds', why: 'ok' },
      },
      ask: ['Watch if real users click Filter'],
      limits: ['Simulated panel'],
    }));

    const out = await buildReport({ run, findings: findingsPath, shrink: async () => ({ b: 'AA==', w: 100, h: 60 }), home });
    assert.match(out, /run-metrics\.json/);
    const html = fs.readFileSync(path.join(run, 'report', 'index.html'), 'utf8');
    assert.match(html, /Krippendorff α/);
    assert.match(html, /adjudicated/);
    assert.match(html, /polite-masking/);
    assert.match(html, /calibrated/);
    assert.ok(fs.existsSync(path.join(run, 'run-metrics.json')));
  } finally {
    fs.rmSync(run, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('stratified calibration scorecard and Spearman funnel concordance', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'us-cal2-'));
  try {
    recordCalibration({
      product: 'App', real_n: 4, home,
      entries: [
        { category: 'way', severity: 3, tp: 4, fp: 0, fn: 1 },
        { category: 'trust', severity: 2, tp: 1, fp: 4, fn: 3 },
      ],
    });
    const sum = summarizeCalibration(home);
    assert.equal(sum.categories.way.badge, 'calibrated');
    assert.equal(sum.categories.trust.badge, 'unreliable');

    assert.equal(spearmanRankCorrelation([1, 2, 3, 4], [10, 20, 30, 40]), 1);
    assert.equal(spearmanRankCorrelation([1, 2, 3, 4], [40, 30, 20, 10]), -1);

    const fun = recordFunnelConcordance({
      product: 'App', home,
      steps: [
        { step: 'landing', synthetic_friction: 0.1, real_dropoff: 0.12 },
        { step: 'signup', synthetic_friction: 0.45, real_dropoff: 0.50 },
        { step: 'checkout', synthetic_friction: 0.80, real_dropoff: 0.72 },
      ],
    });
    assert.equal(fun.entry.spearman_rho, 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
