// Pure OCC / Scherer Cognitive Appraisal + Kano Asymmetry Affect State Machine.
// Replaces flat scalar patience with continuous 5D affect tracking and behavioral proxy detection.

export function createAppraisalState({ patience = 4, lifecycle = 'cold_stranger', risk_aversion = 'medium' } = {}) {
  const p = Math.max(1, Math.min(6, Number(patience || 4)));
  const threshold = 3.5 + p * 1.1; // patience 1 -> 4.6, patience 6 -> 10.1
  return {
    patience_max: p,
    patience_left: p,
    abandon_threshold: +threshold.toFixed(2),
    lifecycle,
    risk_aversion,
    frustration: 0,
    confusion: 0,
    trust: lifecycle === 'power_user' ? 6.5 : 5.0, // 0..10 scale
    cognitive_load: 0,
    momentum: 0,
    low_scent_streak: 0,
    history: [], // recent lightweight step markers for proxy detection
  };
}

function dist(a, b) {
  if (!a || !b) return Infinity;
  return Math.hypot((a[0] || 0) - (b[0] || 0), (a[1] || 0) - (b[1] || 0));
}

export function detectBehavioralProxies(history, step) {
  const proxies = [];
  const prev1 = history.at(-1);
  const prev2 = history.at(-2);

  // 1. Rage-click: clicking within 30px of previous click when prior produced no/weak change.
  if (step.kind === 'click' && step.at && prev1?.kind === 'click' && dist(step.at, prev1.at) <= 30 && (prev1.dead || prev1.slow)) {
    proxies.push('rage_click');
  }

  // 2. Pogo-sticking: navigating to a page and immediately backing out to the prior page.
  if (step.kind === 'go_back' && prev1 && prev2 && step.page && prev2.page && step.page === prev2.page && prev1.page !== step.page) {
    proxies.push('pogo_stick');
  }

  // 3. Hesitation cluster: 3+ consecutive passive inspections (look_closer/hover/wait) without committing.
  const passive = k => ['hover', 'wait', 'look_closer'].includes(k);
  if (passive(step.kind) && prev1 && passive(prev1.kind) && prev2 && passive(prev2.kind)) {
    proxies.push('hesitation_cluster');
  }

  // 4. Scroll thrashing: reversing scroll direction twice on the same screen.
  if (step.kind === 'scroll' && prev1?.kind === 'scroll' && prev1.page === step.page && Math.sign(step.down || 0) !== Math.sign(prev1.down || 0)) {
    proxies.push('scroll_thrash');
  }

  // 5. Power-user shortcut dead-end: pressing Meta/Control shortcut or Escape with zero visual change.
  if (step.kind === 'press' && /^(Meta\+|Control\+|Escape)/i.test(step.key || '') && step.measured?.changed === false) {
    proxies.push('shortcut_dead_end');
  }

  return proxies;
}

const clamp = (v, lo = 0, hi = 10) => +Math.max(lo, Math.min(hi, v)).toFixed(2);

/**
 * Pure reducer: (state, step, opts) => { state, proxies, reasons, somaticCue, shouldAbandon, patience_left }
 */
export function reduceAppraisal(prev, step, { activeInput = false } = {}) {
  const s = { ...prev, history: [...(prev.history || [])] };
  const proxies = detectBehavioralProxies(s.history, step);
  const reasons = [];

  if (['arrive'].includes(step.kind) || step.closer) {
    return { state: s, proxies, reasons, somaticCue: null, shouldAbandon: false, patience_left: s.patience_left };
  }

  const m = step.measured || {};
  const isPower = s.lifecycle === 'power_user' || s.lifecycle === 'logged_in_operator';
  const riskMult = s.risk_aversion === 'high' ? 1.4 : s.risk_aversion === 'low' ? 0.7 : 1.0;

  let dFrust = 0;
  let dConf = 0;
  let dTrust = 0;
  let dLoad = 0;
  let dMom = 0;
  let hitMustBeBreak = false;

  // --- Kano Must-Be Failures (steep nonlinear negative impact; working basics add 0 delight) ---
  const deadClick = !step.held && step.kind === 'click' && m.changed === false && !activeInput && !(step.told || []).some(t => /list dropped|new tab|small box/.test(t));
  if (deadClick) {
    hitMustBeBreak = true;
    dFrust += isPower ? 2.4 : 1.8;
    dConf += 1.2;
    reasons.push('you pressed something and nothing came of it');
  }

  if (m.real_answer_ms > 2500) {
    hitMustBeBreak = true;
    dFrust += isPower ? 2.2 : 1.6;
    dMom -= 1.0;
    reasons.push('you were kept waiting');
  } else if (m.real_answer_ms > 1000 && isPower) {
    dFrust += 0.7;
  }

  if (step.error) {
    hitMustBeBreak = true;
    dFrust += 2.2;
    dTrust -= 1.2 * riskMult;
    reasons.push('something broke in front of you');
  }

  const maxJump = Math.max(0, ...(m.jumps || []).map(j => Number(j.size || 0)));
  if (maxJump > 0.12) {
    dFrust += 0.9;
    dLoad += 0.8;
    reasons.push('the page shifted under you');
  }

  // --- Epistemic / Coping Appraisal ---
  if (step.sure === 'lost') {
    hitMustBeBreak = true;
    dConf += 2.2;
    dFrust += 1.5;
    dLoad += 1.2;
    reasons.push('you were lost');
  } else if (step.sure === 'guessing') {
    dConf += 0.6;
    dLoad += 0.5;
  }

  // --- Trust / Norm Appraisal (asymmetric slow recovery) ---
  if (step.held && /pay|card|password|subscribe|upgrade|trial|buy/i.test(step.held)) {
    dTrust -= 2.0 * riskMult;
    dFrust += 0.8;
  }

  // --- Behavioral Proxies ---
  if (proxies.includes('rage_click')) { dFrust += 1.4; reasons.push('you clicked the same dead spot again'); }
  if (proxies.includes('pogo_stick')) { dConf += 1.0; dFrust += 0.8; s.low_scent_streak += 1; }
  if (proxies.includes('hesitation_cluster')) { dLoad += 0.9; dConf += 0.7; }
  if (proxies.includes('scroll_thrash')) { dConf += 0.8; s.low_scent_streak += 1; }
  if (proxies.includes('shortcut_dead_end')) { dFrust += isPower ? 1.5 : 0.4; reasons.push('your keyboard shortcut did nothing'); }

  // --- Information Foraging Patch-Leaving Pressure ---
  if (m.changed === false || step.kind === 'go_back' || step.sure === 'lost') {
    s.low_scent_streak += 1;
  } else if (m.changed && !step.error && !step.held && (m.real_answer_ms ?? 0) < 1200) {
    s.low_scent_streak = 0;
    // Kano Performance / Attractive micro-delight recovery (smooth fast handoff).
    if ((m.real_answer_ms ?? 999) < 250 && !m.one_frame_switch && maxJump === 0) {
      dMom += 1.0;
      dFrust -= 0.45;
      dConf -= 0.4;
      dTrust += 0.15; // trust recovers slowly
    } else {
      dMom += 0.3;
      dConf -= 0.2;
    }
  }

  if (s.low_scent_streak >= 3) {
    dFrust += 1.0;
    reasons.push('several tries in a row got you nowhere');
  }

  s.frustration = clamp(s.frustration + dFrust);
  s.confusion = clamp(s.confusion + dConf);
  s.trust = clamp(s.trust + dTrust);
  s.cognitive_load = clamp(s.cognitive_load + dLoad);
  s.momentum = clamp(s.momentum + dMom);

  if (hitMustBeBreak && !['scroll', 'hover', 'wait'].includes(step.kind) && !step.kind.startsWith('probe')) {
    s.patience_left = Math.max(0, s.patience_left - 1);
  }

  // Push compact history entry.
  s.history.push({
    n: step.n,
    kind: step.kind,
    at: step.at || null,
    page: step.page || '',
    down: step.down || 0,
    dead: deadClick,
    slow: (m.real_answer_ms || 0) > 2500,
  });
  if (s.history.length > 10) s.history.shift();

  const effectiveStrain = s.frustration + 0.4 * s.confusion + (s.trust < 2.5 ? 1.5 : 0) - 0.2 * s.momentum;
  const shouldAbandon = s.patience_left <= 0 || effectiveStrain >= s.abandon_threshold;

  let somaticCue = null;
  if (shouldAbandon) {
    somaticCue = `That was the last of your patience${reasons.length ? ': ' + reasons.join(', and ') : ''}. Leave now, unless you can see the finish right in front of you.`;
  } else if (reasons.length) {
    somaticCue = `That wore on you a little: ${reasons.join(', and ')}. You have ${s.patience_left} of those left in you.`;
  } else if (s.trust < 3.0 && dTrust < 0) {
    somaticCue = 'Your guard just went up; it is asking a lot before earning your trust.';
  }

  return {
    state: s,
    dead: deadClick,
    proxies,
    reasons,
    somaticCue,
    shouldAbandon,
    patience_left: s.patience_left,
    snapshot: {
      frustration: s.frustration,
      confusion: s.confusion,
      trust: s.trust,
      cognitive_load: s.cognitive_load,
      momentum: s.momentum,
      low_scent_streak: s.low_scent_streak,
    },
  };
}
