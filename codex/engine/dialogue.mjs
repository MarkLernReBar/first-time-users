// Running dialogue extraction, Krippendorff's alpha, listener consensus/adjudication,
// behavioral-vs-verbal divergence detection, and inter-persona panel diversity (N_eff).
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './migrate.mjs';

const bad = m => Object.assign(new Error(m), { plain: true });

export const ABOUT = {
  doing: ['Narrating', 'Saying what they are doing. Usually tells you little'],
  way: ['Finding the way', 'Where is it, where am I, what do I press, how do I get back'],
  sense: ['Making sense', 'What does this word, number or picture mean'],
  works: ['Does it work', 'It did or did not do its job, was right or wrong, let them finish or not'],
  surprise: ['Not what I expected', 'It behaved differently from what they were braced for, good or bad'],
  feel: ['How it moves', 'Waiting, speed, jumps, how things open, close and answer the hand'],
  look: ['How it looks', 'Colour, type, space, pictures, what it resembles'],
  voice: ['How it talks', 'Tone of the words: warm, pushy, robotic, funny'],
  trust: ['Trust', 'Do I believe it, is it safe, what does it want from me'],
  worth: ['Is it for me', 'Whether it is useful, meant for them, worth the time or money'],
  wish: ['Wishing', 'What they wanted it to do or have'],
};

export const people = run =>
  fs.readdirSync(run)
    .filter(d => !/-before-\d+$/.test(d) && !d.startsWith('closer-look') && fs.existsSync(path.join(run, d, 'journal.json')))
    .sort()
    .map(d => ({ id: d, dir: path.join(run, d), j: JSON.parse(fs.readFileSync(path.join(run, d, 'journal.json'), 'utf8')) }));

export function remarks(run) {
  const out = [];
  for (const { id, j } of people(run)) {
    const add = (k, step, when, text) => {
      if (text && String(text).trim()) out.push({ id: `${id}:${k}`, who: id, step, when, text: String(text).trim() });
    };
    for (const [k, w] of [['gut', 'first glance'], ['what_is_it', 'first glance'], ['for_me', 'first glance'], ['feels_like', 'first glance']]) {
      add('0-' + k, 1, w, j.first?.[k]);
    }
    for (const s of j.steps || []) {
      if (s.closer) continue;
      add(s.n + '-think', s.n, 'before', s.thinking);
      add(s.n + '-react', s.n, 'after', s.reaction);
      (s.muttered || []).forEach((m, i) => add(`${s.n}-mutter${i + 1}`, s.n, 'muttering', m));
      if (s.recall) add(`${s.n}-recall`, s.n, 'recall', s.recall);
    }
    for (const k of ['why_leaving', 'nearly_quit', 'how_it_felt', 'best_moment', 'worst_moment', 'trust', 'tell_a_friend', 'come_back']) {
      add('exit-' + k, (j.steps || []).length || 1, 'leaving', j.exit?.[k]);
    }
  }
  return out;
}

const did = s => `${s.kind}${s.text ? ` "${s.text}"` : ''}`;

export function transcript(run) {
  const R = remarks(run);
  const P = people(run);
  if (!R.length) throw bad('Nobody has said anything yet in ' + run);
  const L = P.map(p => {
    const mine = R.filter(r => r.who === p.id);
    return `== ${p.id} (${p.j.lifecycle || 'cold_stranger'}, ${p.j.surface || 'web'})\n` + mine.map(r => {
      const s = (p.j.steps || []).find(st => st.n === r.step);
      const about = r.when === 'after' && s
        ? ` (after: ${did(s)}; ${s.late ? 'the answer came late, after they looked away' : s.measured?.changed === false ? 'nothing changed' : `answer in ${s.measured?.real_answer_ms} ms`})`
        : r.when === 'before' && s
          ? ` (about to ${did(s)})`
          : '';
      return `[${r.id}] ${r.when}${about}: ${r.text}`;
    }).join('\n');
  });
  return `${R.length} remarks from ${P.length} people.\nKinds:\n${Object.entries(ABOUT).map(([k, [n, d]]) => `  ${k}: ${n}. ${d}.`).join('\n')}\n\nInclude a brief 1-clause "rationale" before labels for each remark.\n\n${L.join('\n\n')}`;
}

/* ---------- Pure Inter-Rater Reliability: Krippendorff's alpha & Gwet's AC1 ---------- */

/**
 * General Krippendorff's alpha over M >= 2 raters with a custom squared distance metric deltaSq(u, v).
 * units: Array of Arrays, where units[i] contains the non-missing ratings for unit i.
 */
export function krippendorffAlpha(units, deltaSq) {
  const valid = units.filter(u => Array.isArray(u) && u.length >= 2);
  if (!valid.length) return null;

  let DoNum = 0;
  let totalPairable = 0;
  const pooled = [];

  for (const vals of valid) {
    const m = vals.length;
    totalPairable += m;
    for (const v of vals) pooled.push(v);
    let unitSum = 0;
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        unitSum += deltaSq(vals[i], vals[j]);
      }
    }
    // Weight by 2 / (m - 1) so each unit contributes m pairable values symmetrically.
    DoNum += (2 * unitSum) / (m - 1);
  }

  const Do = DoNum / totalPairable;
  const n = pooled.length;
  if (n < 2) return null;

  let DeSum = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      DeSum += deltaSq(pooled[i], pooled[j]);
    }
  }
  const De = (2 * DeSum) / (n * (n - 1));
  if (De === 0) return Do === 0 ? 1 : 0;
  return +(1 - Do / De).toFixed(3);
}

const nominalDistSq = (a, b) => (a === b ? 0 : 1);

/**
 * MASI-weighted Jaccard distance squared for set-valued {about, also} coding (Passonneau 2006).
 * Partial overlap earns partial credit rather than false 100% agreement.
 */
export function masiSetDistSq(setA, setB) {
  const a = new Set(setA.filter(Boolean));
  const b = new Set(setB.filter(Boolean));
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  if (union === 0) return 0;
  const jaccard = inter / union;
  let monotonicity = 0;
  if (inter === a.size && inter === b.size) monotonicity = 1;
  else if (inter === a.size || inter === b.size) monotonicity = 2 / 3;
  else if (inter > 0) monotonicity = 1 / 3;
  const dist = 1 - jaccard * monotonicity;
  return dist * dist;
}

/**
 * Ordinal Krippendorff's alpha for discrete ordered scale (mood: -2, -1, 0, +1, +2).
 */
export function krippendorffOrdinalAlpha(units) {
  const valid = units.filter(u => Array.isArray(u) && u.length >= 2);
  if (!valid.length) return null;
  const counts = new Map();
  for (const vals of valid) for (const v of vals) counts.set(v, (counts.get(v) || 0) + 1);
  const keys = [...counts.keys()].sort((a, b) => a - b);
  const cumBetween = (a, b) => {
    if (a === b) return 0;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    let sum = 0;
    for (const k of keys) {
      if (k > lo && k < hi) sum += counts.get(k);
    }
    const d = sum + (counts.get(lo) + counts.get(hi)) / 2;
    return d * d;
  };
  return krippendorffAlpha(valid, cumBetween);
}

/**
 * Gwet's AC1 for binary/categorical ratings (robust against extreme prevalence skew such as sparse hollow flags).
 */
export function gwetsAC1(pairs) {
  if (!pairs.length) return null;
  let agree = 0;
  let pTrue = 0;
  for (const [a, b] of pairs) {
    if (a === b) agree++;
    if (a) pTrue++;
    if (b) pTrue++;
  }
  const pa = agree / pairs.length;
  const pi = pTrue / (2 * pairs.length);
  const pe = 2 * pi * (1 - pi);
  if (1 - pe === 0) return 1;
  return +((pa - pe) / (1 - pe)).toFixed(3);
}

/* ---------- Listener Storage, Agreement, Consensus & Adjudication ---------- */

export function sorted(run) {
  const d = path.join(run, 'sorted');
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d)
    .filter(f => f.endsWith('.json') && f !== 'consensus.json' && f !== 'splits.json')
    .sort()
    .map(f => {
      const raw = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
      const meta = raw.__meta || {};
      const ratings = raw.__meta ? raw.ratings : raw;
      return { by: f.slice(0, -5), model: meta.model || '', s: ratings };
    });
}

export function agreement(run) {
  const list = sorted(run);
  const R = remarks(run);
  if (list.length < 2 || !R.length) return null;

  const primaryUnits = [];
  const setUnits = [];
  const moodUnits = [];
  const hollowUnits = [];
  const hollowPairs = [];
  const splits = [];
  let rawKind = 0;
  let rawMoodSign = 0;

  for (const r of R) {
    const entries = list.map(l => ({ by: l.by, v: l.s[r.id] })).filter(e => e.v);
    if (entries.length < 2) continue;
    primaryUnits.push(entries.map(e => e.v.about));
    setUnits.push(entries.map(e => [e.v.about, e.v.also].filter(Boolean)));
    moodUnits.push(entries.map(e => Number(e.v.mood)));
    hollowUnits.push(entries.map(e => Boolean(e.v.hollow)));
    hollowPairs.push([Boolean(entries[0].v.hollow), Boolean(entries[1].v.hollow)]);

    const a = entries[0].v;
    const b = entries[1].v;
    const exactOrOverlap = a.about === b.about || a.also === b.about || b.also === a.about;
    if (exactOrOverlap) rawKind++;
    if (Math.sign(a.mood) === Math.sign(b.mood)) rawMoodSign++;

    const aboutDisjoint = !exactOrOverlap;
    const moodFlip = Math.abs(a.mood - b.mood) >= 2 || Math.sign(a.mood) !== Math.sign(b.mood);
    const hollowDiff = Boolean(a.hollow) !== Boolean(b.hollow);
    if (aboutDisjoint || moodFlip || hollowDiff) {
      splits.push({
        id: r.id,
        who: r.who,
        step: r.step,
        text: r.text,
        reasons: [aboutDisjoint && 'about', moodFlip && 'mood', hollowDiff && 'hollow'].filter(Boolean),
        ratings: Object.fromEntries(entries.map(e => [e.by, e.v])),
      });
    }
  }

  const models = [...new Set(list.map(l => l.model).filter(Boolean))];
  const alpha_about = krippendorffAlpha(primaryUnits, nominalDistSq);
  const alpha_about_set = krippendorffAlpha(setUnits, masiSetDistSq);
  const alpha_mood = krippendorffOrdinalAlpha(moodUnits);
  const alpha_hollow = krippendorffAlpha(hollowUnits, nominalDistSq);
  const ac1_hollow = gwetsAC1(hollowPairs);

  const low_reliability = [];
  if (alpha_about !== null && alpha_about < 0.67) low_reliability.push(`about (alpha=${alpha_about})`);
  if (alpha_mood !== null && alpha_mood < 0.67) low_reliability.push(`mood (alpha=${alpha_mood})`);
  if (ac1_hollow !== null && ac1_hollow < 0.67) low_reliability.push(`hollow (AC1=${ac1_hollow})`);

  return {
    raters: list.length,
    models,
    same_model_warning: list.length >= 2 && models.length === 1,
    alpha_about,
    alpha_about_set,
    alpha_mood,
    alpha_hollow,
    ac1_hollow,
    low_reliability,
    // Keep legacy fields for concise display alongside alpha.
    kind: Math.round((rawKind / R.length) * 100),
    mood: Math.round((rawMoodSign / R.length) * 100),
    split: splits.map(s => `${s.id} (${s.reasons.join('/')}): ${Object.entries(s.ratings).map(([by, v]) => `${by}=${v.about}/${v.mood}${v.hollow ? '/hollow' : ''}`).join(' vs ')}`),
    splits,
  };
}

export function buildConsensus(run, resolved = {}) {
  const list = sorted(run);
  const R = remarks(run);
  if (!list.length) return null;

  const consensus = {};
  const unresolved = [];

  for (const r of R) {
    if (resolved[r.id]) {
      consensus[r.id] = { ...resolved[r.id], adjudicated: true };
      continue;
    }
    const entries = list.map(l => l.s[r.id]).filter(Boolean);
    if (!entries.length) continue;
    if (entries.length === 1) {
      consensus[r.id] = { ...entries[0], source: list[0].by };
      continue;
    }

    // Majority / conservative consensus across all listeners (never silently throwing away listener-2!).
    const aboutVotes = new Map();
    for (const e of entries) aboutVotes.set(e.about, (aboutVotes.get(e.about) || 0) + 1);
    const rankedAbout = [...aboutVotes.entries()].sort((a, b) => b[1] - a[1]);
    const primary = rankedAbout[0][0];
    const unanimousAbout = rankedAbout[0][1] === entries.length;
    const secondary = !unanimousAbout
      ? rankedAbout[1]?.[0]
      : (entries.find(e => e.also)?.also || undefined);

    const moods = entries.map(e => Number(e.mood));
    const avgMood = Math.round(moods.reduce((a, b) => a + b, 0) / moods.length);
    const moodSplit = Math.max(...moods) - Math.min(...moods) >= 2 || Math.sign(moods[0]) !== Math.sign(moods[1]);

    const hollowCount = entries.filter(e => Boolean(e.hollow)).length;
    const hollow = hollowCount >= Math.ceil(entries.length / 2);
    const hollowSplit = hollowCount > 0 && hollowCount < entries.length;

    const isSplit = (!unanimousAbout && !entries.some(e => e.also === primary)) || moodSplit || hollowSplit;
    if (isSplit) unresolved.push(r.id);

    consensus[r.id] = {
      about: primary,
      ...(secondary && secondary !== primary ? { also: secondary } : {}),
      mood: avgMood,
      hollow,
      split: isSplit || undefined,
      rationale: entries.map(e => e.rationale).filter(Boolean).join(' | ') || undefined,
    };
  }

  return { ratings: consensus, unresolved, raters: list.map(l => l.by) };
}

export function loadConsensus(run) {
  const cPath = path.join(run, 'sorted', 'consensus.json');
  if (fs.existsSync(cPath)) {
    const parsed = JSON.parse(fs.readFileSync(cPath, 'utf8'));
    return parsed.ratings || parsed;
  }
  const built = buildConsensus(run);
  return built?.ratings || null;
}

export function sort({ run, by, model = '', file }) {
  const R = remarks(run);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const S = raw.__meta ? raw.ratings : raw;
  const wrong = [];
  for (const r of R) {
    const x = S[r.id];
    if (!x) { wrong.push(`${r.id} is not sorted.`); continue; }
    if (!ABOUT[x.about]) wrong.push(`${r.id}: "${x.about}" is not a kind.`);
    if (x.also && !ABOUT[x.also]) wrong.push(`${r.id}: "${x.also}" is not a kind.`);
    if (![-2, -1, 0, 1, 2].includes(Number(x.mood))) wrong.push(`${r.id}: mood must be an integer from -2 to 2.`);
  }
  for (const k of Object.keys(S)) {
    if (!R.some(r => r.id === k)) wrong.push(`${k} is not a remark anyone made.`);
  }
  if (wrong.length) throw bad(`Not accepted. ${wrong.length} to fix:\n- ` + wrong.slice(0, 40).join('\n- '));

  const d = path.join(run, 'sorted');
  fs.mkdirSync(d, { recursive: true });
  const payload = model ? { __meta: { by, model, at: new Date().toISOString() }, ratings: S } : S;
  atomicWrite(path.join(d, String(by).replace(/[^\w-]/g, '-') + '.json'), JSON.stringify(payload, null, 1));

  const ag = agreement(run);
  if (ag) {
    atomicWrite(path.join(d, 'splits.json'), JSON.stringify(ag.splits, null, 2));
    const merged = buildConsensus(run);
    atomicWrite(path.join(d, 'consensus.json'), JSON.stringify(merged, null, 1));
  }

  const lines = [`Accepted: ${R.length} remarks sorted by ${by}${model ? ` (${model})` : ''}.`];
  if (ag) {
    lines.push(`Krippendorff alpha — about: ${ag.alpha_about} (set-MASI: ${ag.alpha_about_set}), mood (ordinal): ${ag.alpha_mood}, hollow: ${ag.alpha_hollow} (Gwet AC1: ${ag.ac1_hollow}). Raw overlap: ${ag.kind}% kind, ${ag.mood}% mood sign.`);
    if (ag.same_model_warning) lines.push(`Warning: both listeners used the same model (${ag.models[0]}). Use cross-family listeners to avoid correlated bias.`);
    if (ag.low_reliability.length) lines.push(`Low reliability (<0.67) on: ${ag.low_reliability.join(', ')}. Review sorted/splits.json and run adjudicate.`);
    if (ag.split.length) lines.push(`Splits (${ag.split.length}) written to sorted/splits.json:\n` + ag.split.slice(0, 20).join('\n'));
  }
  return lines.join('\n');
}

export function adjudicate({ run, file, auto_merge_unanimous = false } = {}) {
  const list = sorted(run);
  if (!list.length) throw bad('No listener sortings found. Run sort first.');
  let resolved = {};
  if (file) {
    resolved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [id, x] of Object.entries(resolved)) {
      if (!ABOUT[x.about]) throw bad(`Adjudication ${id}: "${x.about}" is not a valid kind.`);
      if (x.also && !ABOUT[x.also]) throw bad(`Adjudication ${id}: "${x.also}" is not a valid kind.`);
      if (![-2, -1, 0, 1, 2].includes(Number(x.mood))) throw bad(`Adjudication ${id}: mood must be -2..2.`);
    }
  }
  const merged = buildConsensus(run, resolved);
  if (merged.unresolved.length && !auto_merge_unanimous && !file) {
    throw bad(`${merged.unresolved.length} split remarks still need resolution (see sorted/splits.json), or pass auto_merge_unanimous: true.`);
  }
  const outPath = path.join(run, 'sorted', 'consensus.json');
  atomicWrite(outPath, JSON.stringify({ ...merged, adjudicatedAt: new Date().toISOString() }, null, 1));
  return `Saved consensus sorting -> ${outPath} (${Object.keys(merged.ratings).length} remarks, ${Object.keys(resolved).length} adjudicated, ${merged.unresolved.length} remaining splits).`;
}

/* ---------- Behavioral Facts, Divergence Engine & Panel Diversity (N_eff) ---------- */

export function facts(j) {
  const S = (j.steps || []).filter(s => s.kind !== 'arrive' && !s.closer);
  const n = f => S.filter(f).length;
  return {
    steps: S.length,
    dead: n(s => s.dead),
    waited: +(S.reduce((a, s) => a + (s.measured?.real_answer_ms > 1000 ? s.measured.real_answer_ms : 0), 0) / 1000).toFixed(1),
    unsure: n(s => s.sure && s.sure !== 'sure' && s.sure !== 'auto'),
    wandered: n(s => s.wandered),
    slipped: n(s => s.slipped),
    rage: n(s => s.proxies?.includes('rage_click')),
    pogo: n(s => s.proxies?.includes('pogo_stick')),
    back: n(s => s.kind === 'go_back'),
    out: S.some(s => s.patience_left === 0 || s.should_abandon),
  };
}

/**
 * Automated Behavioral-vs-Verbal Divergence Engine.
 * Detects polite LLM masking (objective friction + non-negative mood) and unfounded criticism (negative works/feel mood with zero objective fault).
 */
export function divergence(run, ratingsMap = null) {
  const P = people(run).filter(p => !p.j.control);
  const R = remarks(run);
  const C = ratingsMap || loadConsensus(run) || {};

  const polite_masking = [];
  const unfounded_criticism = [];
  const byPerson = {};

  for (const p of P) {
    let checked = 0;
    let masked = 0;
    let unfounded = 0;
    for (const s of p.j.steps || []) {
      if (s.kind === 'arrive' || s.closer) continue;
      const stepRemarks = R.filter(r => r.who === p.id && r.step === s.n && r.when !== 'leaving');
      const coded = stepRemarks.map(r => ({ r, c: C[r.id] })).filter(x => x.c && !x.c.hollow);
      if (!coded.length) continue;
      checked++;

      const jumpsMax = Math.max(0, ...(s.measured?.jumps || []).map(j => Number(j.size || 0)));
      const frictionSignals = [
        s.dead && 'dead_click',
        s.slipped && 'missed_tap',
        s.measured?.real_answer_ms > 2500 && `wait_${s.measured.real_answer_ms}ms`,
        jumpsMax > 0.1 && `cls_${jumpsMax}`,
        s.error && 'error',
        s.sure === 'lost' && 'lost',
        ...(s.proxies || []),
      ].filter(Boolean);

      const minMood = Math.min(...coded.map(x => Number(x.c.mood)));
      if (frictionSignals.length > 0 && minMood >= 0) {
        masked++;
        polite_masking.push({
          who: p.id,
          step: s.n,
          friction: frictionSignals,
          mood: minMood,
          text: coded[0].r.text,
        });
      }

      const negWorksOrFeel = coded.find(x => x.c.mood <= -1 && ['works', 'feel'].includes(x.c.about));
      const cleanStep = frictionSignals.length === 0 && s.measured?.changed !== false && (s.measured?.real_answer_ms ?? 0) < 350 && !s.late && !s.held;
      if (negWorksOrFeel && cleanStep) {
        unfounded++;
        unfounded_criticism.push({
          who: p.id,
          step: s.n,
          remarkId: negWorksOrFeel.r.id,
          about: negWorksOrFeel.c.about,
          mood: negWorksOrFeel.c.mood,
          text: negWorksOrFeel.r.text,
        });
      }
    }
    byPerson[p.id] = {
      steps_checked: checked,
      polite_masking: masked,
      unfounded_criticism: unfounded,
      divergence_ratio: checked ? +((masked + unfounded) / checked).toFixed(3) : 0,
    };
  }

  return {
    polite_masking,
    unfounded_criticism,
    byPerson,
  };
}

function editDistance(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

/**
 * Measures Inter-Persona Path Divergence & lexical diversity to detect single-model persona collapse
 * and estimate effective independent sample size N_eff = N / (1 + (N - 1) * rho).
 */
export function panelDiversity(run) {
  const P = people(run).filter(p => !p.j.control);
  const N = P.length;
  if (N < 2) return { n: N, path_divergence: null, lexical_divergence: null, estimated_rho: null, n_eff: N, collapsed: false };

  const seqs = P.map(p => (p.j.steps || []).filter(s => s.kind !== 'arrive' && !s.closer).map(s => `${s.kind}:${s.page || ''}`));
  const lex = P.map(p => new Set(
    (p.j.steps || [])
      .flatMap(s => [s.thinking, s.reaction, ...(s.muttered || [])])
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(w => w.length > 3)
  ));

  let pathSum = 0, lexSum = 0, pairs = 0;
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      pairs++;
      const maxLen = Math.max(1, seqs[i].length, seqs[j].length);
      pathSum += editDistance(seqs[i], seqs[j]) / maxLen;
      let inter = 0;
      for (const w of lex[i]) if (lex[j].has(w)) inter++;
      const union = lex[i].size + lex[j].size - inter;
      lexSum += union ? 1 - inter / union : 0;
    }
  }

  const pathDiv = +(pathSum / pairs).toFixed(3);
  const lexDiv = +(lexSum / pairs).toFixed(3);
  // Higher similarity implies higher intra-panel correlation rho.
  const rho = +Math.max(0, Math.min(0.95, 1 - (0.5 * pathDiv + 0.5 * lexDiv))).toFixed(3);
  const nEff = +(N / (1 + (N - 1) * rho)).toFixed(2);
  return {
    n: N,
    path_divergence: pathDiv,
    lexical_divergence: lexDiv,
    estimated_rho: rho,
    n_eff: nEff,
    collapsed: rho > 0.65,
  };
}
