// Longitudinal returning-user memory compiler with differential Ebbinghaus decay.
// Episodic UI locations decay rapidly; repeated procedural habits and Peak-End emotional/trust scars persist.
import fs from 'node:fs';
import path from 'node:path';
import { homeDir, contextDir, atomicWrite, safeSlug } from './migrate.mjs';

const HALF_LIFE_DAYS = {
  episodic: 3,    // exact menu paths, secondary button labels
  procedural: 30, // repeated core workflows & spatial muscle memory
  affective: 45,  // trust scars, Peak-End emotional impressions
};

export const retention = (days, halfLife) => Math.pow(0.5, Math.max(0, Number(days || 0)) / halfLife);

function memoryPath(product, persona, home = homeDir()) {
  return path.join(contextDir(home), 'products', safeSlug(product, 'general'), 'memory', safeSlug(persona, 'visitor') + '.json');
}

export function extractMemoryFromJournal(journal, sessionDate = new Date().toISOString()) {
  const episodic = [];
  const procedural = [];
  const affective = [];

  for (const s of journal.steps || []) {
    if (s.kind === 'arrive' || s.closer) continue;
    const actionLabel = s.kind === 'type'
      ? `typed "${String(s.text || '').slice(0, 32)}"`
      : s.kind === 'click'
        ? `clicked around (${s.at?.[0] ?? '?'},${s.at?.[1] ?? '?'}) on ${s.page || 'screen'}`
        : `${s.kind} on ${s.page || 'screen'}`;

    if (s.dead || s.error || s.held || s.measured?.real_answer_ms > 2500) {
      affective.push({
        kind: s.held ? 'trust_or_gate' : s.dead ? 'dead_end' : 'wait',
        summary: s.reaction || s.thinking || actionLabel,
        valence: -1,
        page: s.page || '',
        at: sessionDate,
      });
    } else if (s.measured?.changed !== false && s.sure !== 'lost') {
      episodic.push({
        summary: s.thinking ? `${s.thinking} (${actionLabel})` : actionLabel,
        fuzzy: `something related to ${s.page ? s.page.split('/').filter(Boolean).at(-1) || 'the main screen' : 'that screen'}`,
        page: s.page || '',
        at: sessionDate,
      });
      if (s.sure === 'sure' || s.sure === 'auto') {
        procedural.push({
          habit: s.thinking || actionLabel,
          anchor: s.at || null,
          page: s.page || '',
          reinforcements: 1,
          at: sessionDate,
        });
      }
    }
  }

  if (journal.exit) {
    if (journal.exit.worst_moment && !/^none$/i.test(journal.exit.worst_moment.trim())) {
      affective.push({ kind: 'peak_negative', summary: journal.exit.worst_moment, valence: -2, at: sessionDate });
    }
    if (journal.exit.best_moment && !/^none$/i.test(journal.exit.best_moment.trim())) {
      affective.push({ kind: 'peak_positive', summary: journal.exit.best_moment, valence: 2, at: sessionDate });
    }
    if (journal.exit.trust) {
      affective.push({ kind: 'trust', summary: journal.exit.trust, valence: /no|don't|not|sketchy|wary/i.test(journal.exit.trust) ? -1 : 1, at: sessionDate });
    }
  }

  return {
    sessionDate,
    did_it: journal.exit?.did_it || '',
    three_words: journal.exit?.three_words || '',
    episodic: episodic.slice(0, 12),
    procedural: procedural.slice(0, 8),
    affective: affective.slice(0, 8),
  };
}

export function mergeLedger(existing, extracted) {
  const base = existing || { sessions: 0, lastVisitAt: null, episodic: [], procedural: [], affective: [], snapshots: [] };
  const procMap = new Map(base.procedural.map(p => [p.habit.toLowerCase().slice(0, 60), { ...p }]));
  for (const p of extracted.procedural) {
    const k = p.habit.toLowerCase().slice(0, 60);
    if (procMap.has(k)) {
      const cur = procMap.get(k);
      cur.reinforcements = (cur.reinforcements || 1) + 1;
      cur.at = p.at;
      if (p.anchor) cur.anchor = p.anchor;
    } else {
      procMap.set(k, { ...p });
    }
  }
  return {
    sessions: base.sessions + 1,
    lastVisitAt: extracted.sessionDate,
    lastOutcome: extracted.did_it,
    lastWords: extracted.three_words,
    episodic: [...base.episodic, ...extracted.episodic].slice(-24),
    procedural: [...procMap.values()].slice(-16),
    affective: [...base.affective, ...extracted.affective].slice(-16),
    snapshots: base.snapshots || [],
  };
}

export function decayMemory(ledger, elapsedDays = 7) {
  const days = Math.max(0, Number(elapsedDays || 0));
  const rEp = retention(days, HALF_LIFE_DAYS.episodic);
  const rAff = retention(days, HALF_LIFE_DAYS.affective);

  const exactEpisodic = [];
  const fuzzyEpisodic = [];
  for (const e of ledger.episodic || []) {
    if (rEp >= 0.6) exactEpisodic.push(e.summary);
    else if (rEp >= 0.2) fuzzyEpisodic.push(e.fuzzy || 'you vaguely recall seeing a button for that somewhere');
  }

  const habits = [];
  const anchors = [];
  for (const p of ledger.procedural || []) {
    // Reinforced actions decay much slower than single-exposure steps.
    const effectiveHalfLife = HALF_LIFE_DAYS.procedural * Math.min(3, Math.max(0.5, (p.reinforcements || 1) * 0.75));
    const r = retention(days, effectiveHalfLife);
    if (r >= 0.35 && ((p.reinforcements || 1) >= 2 || days <= 7)) {
      habits.push(p.habit);
      if (p.anchor) anchors.push(p.anchor);
    }
  }

  const feelings = [];
  for (const a of ledger.affective || []) {
    // Negativity bias / Peak-End rule: strong negative moments persist longer.
    const boost = Math.abs(a.valence || 0) >= 2 ? 1.5 : 1;
    if (retention(days, HALF_LIFE_DAYS.affective * boost) >= 0.25) {
      feelings.push(a.summary);
    }
  }

  return {
    elapsed_days: days,
    retention: {
      episodic: +rEp.toFixed(3),
      affective: +rAff.toFixed(3),
    },
    remembered_clearly: [...new Set(exactEpisodic)].slice(-4),
    vague_recollections: [...new Set(fuzzyEpisodic)].slice(-3),
    habits: [...new Set(habits)].slice(-4),
    habit_anchors: anchors.slice(-4),
    emotional_residue: [...new Set(feelings)].slice(-4),
  };
}

export function compileReturningBriefFragment(decayed, ledger) {
  const lines = [];
  lines.push(`You used this product ${ledger.sessions || 1} time(s) before, last about ${decayed.elapsed_days} day(s) ago.`);
  if (ledger.lastWords) lines.push(`Your lingering impression from last time: "${ledger.lastWords}".`);
  if (decayed.emotional_residue.length) {
    lines.push(`What stuck with you emotionally: ${decayed.emotional_residue.join('; ')}.`);
  }
  if (decayed.habits.length) {
    lines.push(`Habits you still expect to work: ${decayed.habits.join('; ')}.`);
  }
  if (decayed.remembered_clearly.length) {
    lines.push(`You still recall: ${decayed.remembered_clearly.join('; ')}.`);
  } else if (decayed.vague_recollections.length) {
    lines.push(`Details have faded — you only vaguely remember: ${decayed.vague_recollections.join('; ')}.`);
  } else {
    lines.push('Most exact menu locations and labels have faded since your last visit.');
  }
  return lines.join('\n');
}

export function contextDecay({ product, persona, run, visitor, elapsed_days = 7, home = homeDir() } = {}) {
  const file = memoryPath(product, persona, home);
  let ledger = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;

  if (run) {
    const vId = safeSlug(visitor || persona, 'visitor');
    const jPath = path.resolve(run, vId, 'journal.json');
    if (!fs.existsSync(jPath)) {
      const err = new Error(`No journal found at ${jPath}`);
      err.plain = true;
      throw err;
    }
    const j = JSON.parse(fs.readFileSync(jPath, 'utf8'));
    ledger = mergeLedger(ledger, extractMemoryFromJournal(j, j.ended || new Date().toISOString()));
    atomicWrite(file, JSON.stringify(ledger, null, 2) + '\n');
  }

  if (!ledger) {
    const err = new Error(`No prior memory ledger exists for ${persona} on ${product}. Pass a completed run first.`);
    err.plain = true;
    throw err;
  }

  const decayed = decayMemory(ledger, elapsed_days);
  const brief_fragment = compileReturningBriefFragment(decayed, ledger);
  return {
    text: `Compiled Day +${decayed.elapsed_days} memory for ${persona} on ${product} (${ledger.sessions} prior visit(s), episodic retention ${decayed.retention.episodic}, affective retention ${decayed.retention.affective}):\n\n${brief_fragment}`,
    ledger_path: file,
    decayed,
    brief_fragment,
  };
}
