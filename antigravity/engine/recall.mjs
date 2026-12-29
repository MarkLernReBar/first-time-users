// Post-exit Stimulated Retrospective Think-Aloud (RTA) packet builder.
// Selects 3-5 highest-signal friction moments after a visitor leaves so cued recall recovers deep mental models
// without contaminating System-1 live execution with Ericsson & Simon Level-3 reactivity.
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite, safeSlug } from './migrate.mjs';

export function selectRecallMoments(journal, limit = 4) {
  const steps = (journal.steps || []).filter(s => s.kind !== 'arrive' && !s.closer);
  const scored = steps.map(s => {
    let score = 0;
    const cues = [];
    if (s.dead) { score += 5; cues.push('clicked and nothing happened'); }
    if (s.proxies?.includes('rage_click')) { score += 5; cues.push('clicked the same spot repeatedly'); }
    if (s.proxies?.includes('pogo_stick')) { score += 4; cues.push('backed straight out of a screen'); }
    if (s.proxies?.includes('shortcut_dead_end')) { score += 4; cues.push('tried a shortcut that did nothing'); }
    if (s.held) { score += 4; cues.push('stopped before a real-world action'); }
    if (s.measured?.real_answer_ms > 2500) { score += 3.5; cues.push(`waited ${(s.measured.real_answer_ms / 1000).toFixed(1)}s`); }
    if (s.sure === 'lost') { score += 3.5; cues.push('felt lost'); }
    if (s.wandered) { score += 3; cues.push('took a second-guess option'); }
    if (s.slipped) { score += 2.5; cues.push('missed a small target'); }
    if (s.late) { score += 3; cues.push('answer arrived late after looking away'); }
    if (s.interrupted) { score += 3; cues.push('returned after interruption'); }
    if (s.patience_left === 0 || s.should_abandon) { score += 5; cues.push('ran out of patience here'); }
    if (s.error) { score += 4; cues.push('hit an error'); }

    const question = s.dead
      ? `At step ${s.n}, you clicked there and nothing happened — what did you expect to happen?`
      : s.held
        ? `At step ${s.n}, you paused before that button — how did it feel to see that prompt right then?`
        : s.proxies?.includes('pogo_stick')
          ? `At step ${s.n}, you backed right out — what made you turn around?`
          : s.measured?.real_answer_ms > 2500
            ? `At step ${s.n}, there was a long wait — what went through your head while sitting there?`
            : `At step ${s.n}, you paused or wavered — what were you looking for and what threw you off?`;

    return { step: s.n, score, cues, question, kind: s.kind, page: s.page };
  });

  return scored
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.step - b.step)
    .slice(0, limit)
    .sort((a, b) => a.step - b.step);
}

export function buildOrSaveRecall({ run, visitor, answers = null } = {}) {
  const id = safeSlug(visitor, 'visitor');
  const jPath = path.resolve(run, id, 'journal.json');
  if (!fs.existsSync(jPath)) {
    const err = new Error(`No journal found for "${visitor}" in ${run}`);
    err.plain = true;
    throw err;
  }
  const j = JSON.parse(fs.readFileSync(jPath, 'utf8'));

  if (answers && typeof answers === 'object') {
    let saved = 0;
    for (const [stepKey, text] of Object.entries(answers)) {
      const n = Number(stepKey);
      const step = (j.steps || []).find(s => s.n === n);
      if (step && String(text || '').trim()) {
        step.recall = String(text).trim();
        saved++;
      }
    }
    atomicWrite(jPath, JSON.stringify(j, null, 1));
    return { text: `Saved ${saved} stimulated retrospective recall answer(s) into ${jPath}.`, saved };
  }

  const moments = selectRecallMoments(j, 4);
  if (!moments.length) {
    return { text: `No high-friction recall moments flagged for ${visitor}.`, moments: [], images: [] };
  }

  const images = [];
  const lines = [`Stimulated Retrospective Recall packet for ${j.visitor} (${moments.length} moments):`];
  for (const m of moments) {
    const stepDir = path.join(path.dirname(jPath), 'step-' + String(m.step).padStart(2, '0'));
    const stripPath = path.join(stepDir, 'strip.jpg');
    const afterPath = path.join(stepDir, 'after.jpg');
    const imgPath = fs.existsSync(stripPath) ? stripPath : fs.existsSync(afterPath) ? afterPath : null;
    if (imgPath) images.push(fs.readFileSync(imgPath).toString('base64'));
    lines.push(`- Step ${m.step} (${m.cues.join(', ')}): ${m.question}`);
  }
  lines.push('\nShow these moments to the exiting visitor in their own voice, then call recall again with answers: { "<step>": "<their answer>" }.');
  return { text: lines.join('\n'), moments, images };
}
