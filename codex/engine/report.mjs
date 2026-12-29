// Turns findings.json into a verified HTML report + run-metrics.json.
// Refuses invented quotes, missing film, and unsorted dialogue.
// Uses adjudicated consensus (never silently discards listener-2), Krippendorff's alpha,
// Behavioral-vs-Verbal Divergence, Panel Diversity (N_eff), Calibration badges, and embedded MP4 clips.
import fs from 'node:fs';
import path from 'node:path';
import { ABOUT, people as everyone, remarks, sorted, agreement, loadConsensus, facts, divergence, panelDiversity } from './dialogue.mjs';
import { summarizeCalibration } from './calibration.mjs';
import { computeRunMetrics } from './diff.mjs';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const flat = s => String(s).toLowerCase().replace(/[\u2018\u2019\u201c\u201d'"]/g, '').replace(/\s+/g, ' ').trim();

export const FEEL = [
  ['natural', 'Natural', 'Things come from somewhere, and settle'],
  ['native', 'Native', 'It answers the hand, not after it'],
  ['smooth', 'Smooth', 'The pace stays even when the work doesn’t'],
  ['flowing', 'Flowing', 'One movement hands over to the next'],
  ['liquid', 'Liquid', 'You can change your mind halfway'],
  ['alive', 'Alive', 'It notices you, and shows what it’s attending to'],
];
const VERDICT = { holds: 'Holds', slips: 'Slips', breaks: 'Breaks', 'not seen': 'Not seen' };
const KIND = { works: 'Function', look: 'Look', feel: 'Feel', words: 'Words', trust: 'Trust', a11y: 'Accessibility', security: 'Security' };
const WEIGHT = { 3: 'Made someone leave, or nearly', 2: 'Made someone wince', 1: 'Noticed in passing' };

export async function build({ run, findings, shrink, home }) {
  const R = JSON.parse(fs.readFileSync(findings, 'utf8'));
  const wrong = [];
  const J = {};

  for (const d of fs.readdirSync(run)) {
    const f = path.join(run, d, 'journal.json');
    if (!/-before-\d+$/.test(d) && fs.existsSync(f)) {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      J[d] = {
        j,
        dir: path.join(run, d),
        all: flat([
          ...Object.values(j.first || {}),
          ...(j.steps || []).flatMap(s => [s.thinking, s.expect, s.reaction, s.recall, ...(s.muttered || [])]),
          ...Object.values(j.exit || {}),
        ].join(' \n ')),
      };
    }
  }
  const pairsDir = path.join(run, 'pairs');
  if (fs.existsSync(pairsDir)) {
    for (const f of fs.readdirSync(pairsDir).filter(f => f.endsWith('.json'))) {
      for (const v of JSON.parse(fs.readFileSync(path.join(pairsDir, f), 'utf8')).votes || []) {
        if (J[v.who]) J[v.who].all += ' ' + flat(v.why);
      }
    }
  }

  const need = (o, k, at) => { for (const x of k) if (!o?.[x]) wrong.push(`${at} is missing "${x}".`); };
  need(R, ['product', 'date', 'headline', 'summary', 'people', 'findings', 'feel', 'ask', 'limits'], 'The report');
  const name = id => (R.people || []).find(p => p.id === id)?.name || (id === 'closer-look' ? 'Closer look' : id);

  const said = (q, at) => {
    if (!q) return '';
    if (!J[q.who]) { wrong.push(`${at}: there is no journal for "${q.who}".`); return ''; }
    for (const part of flat(q.text).split(/\s*(?:\.\.\.|…)\s*/)) {
      if (part && !J[q.who].all.includes(part)) wrong.push(`${at}: ${q.who} never said "${q.text}".`);
    }
    return `<blockquote><p>${esc(q.text)}</p><cite>${esc(name(q.who))}</cite></blockquote>`;
  };

  const clips = [];
  const clip = async (c, at) => {
    if (!c) return '';
    const v = J[c.who];
    const s = v?.j.steps?.find(s => s.n === +c.step);
    if (!s) { wrong.push(`${at}: ${c.who} has no step ${c.step}.`); return ''; }
    const dir = path.join(v.dir, 'step-' + String(s.n).padStart(2, '0'));
    const [pw, ph] = v.j.picture || [1280, 800];
    const mp4Path = path.join(dir, 'clip.mp4');

    // Prefer native H.264 MP4 when available and no custom crop/still override is requested.
    if (!c.still && !c.box && !c.from_ms && !c.to_ms && fs.existsSync(mp4Path)) {
      const mp4B64 = fs.readFileSync(mp4Path).toString('base64');
      return `<figure class="film"><video controls loop playsinline preload="metadata" src="data:video/mp4;base64,${mp4B64}"></video><figcaption><span>${esc(name(c.who))}, step ${s.n} (MP4)</span></figcaption></figure>`;
    }

    let F = s.film;
    let box = s.box || [0, 0, 1, 1];
    const still = !F || c.still;
    if (still) {
      F = [{ p: path.join(dir, 'after.jpg'), t: 0 }];
      box = [0, 0, 1, 1];
    } else {
      F = F.filter(f => f.t >= (c.from_ms ?? 0) && f.t <= (c.to_ms ?? 1e9));
      if (!F.length) { wrong.push(`${at}: that stretch of film is empty.`); return ''; }
      if (F.length > 26) F = Array.from({ length: 26 }, (_, i) => F[Math.round(i * (F.length - 1) / 25)]);
      F = F.map(f => ({ p: path.join(dir, 'film', f.f), t: f.t }));
    }
    if (c.box) box = [c.box[0] / pw, c.box[1] / ph, c.box[2] / pw, c.box[3] / ph];
    else if (!still && pw > ph && (box[2] - box[0]) * pw < (box[3] - box[1]) * ph * 1.05) box = [0, 0, 1, 1];
    const imgs = [];
    for (const f of F) imgs.push(await shrink(fs.readFileSync(f.p).toString('base64'), box, 760));
    clips.push({ t: F.map(f => f.t), i: imgs.map(x => x.b) });
    const n = clips.length - 1;
    const r = imgs[0];
    return `<figure class="film${r.h > r.w * 1.05 ? ' tall' : ''}" data-n="${n}"><button aria-label="${still ? 'A still from the visit' : 'Play the film'}" ${still ? 'disabled' : ''}><img alt="${esc(c.alt || 'What the person saw')}" width="${r.w}" height="${r.h}"></button><figcaption>${still ? '' : `<span class="t">Click to play</span><button class="slow" aria-pressed="false">Quarter speed</button>`}<span>${esc(name(c.who))}, step ${s.n}</span></figcaption></figure>`;
  };

  const peopleHtml = (R.people || []).map((p, i) => {
    need(p, ['id', 'name', 'who', 'came_to', 'outcome', 'words'], `Person ${i + 1}`);
    const meta = J[p.id]?.j ? `${J[p.id].j.surface || 'web'} · ${J[p.id].j.lifecycle || 'cold_stranger'}${J[p.id].j.role ? ' · ' + J[p.id].j.role : ''}` : '';
    return `<li><h3>${esc(p.name)}</h3><p class="who">${esc(p.who)}${meta ? ` <small>(${esc(meta)})</small>` : ''}</p><dl><dt>Came to</dt><dd>${esc(p.came_to)}</dd><dt>Result</dt><dd>${esc(p.outcome)}</dd><dt>In three words</dt><dd>${esc(p.words)}</dd>${J[p.id] ? `<dt>What they did</dt><dd>${esc(told(facts(J[p.id].j)))}</dd>` : ''}</dl>${said(p.quote, p.name)}</li>`;
  }).join('');

  // ---- Running dialogue using Consensus (merges listener-1 + listener-2, never discards listener-2!) ----
  const P = everyone(run);
  const RM = remarks(run);
  const SO = sorted(run);
  const consensus = loadConsensus(run) || {};
  const un = RM.filter(r => !consensus[r.id]);
  let talk = '';

  if (RM.length && un.length) {
    wrong.push(`${un.length} of ${RM.length} remarks have not been sorted. Hand in a sorting first (the sort tool).`);
  }

  const ag = agreement(run);
  const div = !un.length ? divergence(run, consensus) : null;
  const diversity = panelDiversity(run);
  const cal = summarizeCalibration(home);

  if (RM.length && !un.length) {
    const label = p => (R.people || []).find(x => x.id === p.id)?.name || p.j.visitor + (p.j.control ? ' (control)' : '');
    const solid = RM.filter(r => !consensus[r.id].hollow);
    const has = (r, k) => consensus[r.id].about === k || consensus[r.id].also === k;
    const real = P.filter(p => !p.j.control);
    const use = Object.keys(ABOUT).filter(k => solid.some(r => has(r, k)));

    const rows = use.map(k => {
      const all = solid.filter(r => has(r, k) && real.some(p => p.id === r.who));
      const neg = all.filter(r => consensus[r.id].mood < 0).length;
      const pos = all.filter(r => consensus[r.id].mood > 0).length;
      const calBadge = cal.categories?.[k]?.badge;
      return {
        k,
        n: all.length,
        h: `<tr><th scope="row"><button data-k="${k}" aria-pressed="false">${ABOUT[k][0]}</button>${calBadge ? ` <span class="badge ${calBadge}">${calBadge}</span>` : ''}</th>${real.map(p => `<td>${all.filter(r => r.who === p.id).length || ''}</td>`).join('')}<td class="bar"><div><i class="neg" style="flex:${neg}"></i><i class="neu" style="flex:${all.length - neg - pos}"></i><i class="pos" style="flex:${pos}"></i><i style="flex:${Math.max(0, solid.length / 3 - all.length)}"></i></div></td><td class="cnt">${neg ? neg + ' unhappy' : ''}${neg && pos ? ', ' : ''}${pos ? pos + ' happy' : ''}</td></tr>`,
      };
    }).sort((a, b) => b.n - a.n);

    const hollow = RM.length - solid.length;
    let runs = '';
    for (const p of P) {
      const mine = RM.filter(r => r.who === p.id);
      let li = '';
      for (const st of p.j.steps || []) {
        const rs = mine.filter(r => r.step === st.n && r.when !== 'leaving');
        if (!rs.length) continue;
        const pic = path.join(p.dir, 'step-' + String(st.n).padStart(2, '0'), 'after.jpg');
        const im = fs.existsSync(pic)
          ? await shrink(fs.readFileSync(pic).toString('base64'), [0, 0, 1, 1], (p.j.picture?.[0] || 1280) < (p.j.picture?.[1] || 800) ? 200 : 380)
          : null;
        li += `<li>${im ? `<img loading="lazy" alt="The screen after step ${st.n}" width="${im.w}" height="${im.h}" src="data:image/jpeg;base64,${im.b}">` : '<span></span>'}<div><p class="act">${st.kind === 'arrive' ? 'Arrives' : `${st.n}. ${esc(deed(st))}`}</p>${rs.sort((a, b) => (ORDER[a.when] ?? 3) - (ORDER[b.when] ?? 3)).map(say).join('')}</div></li>`;
      }
      const last = mine.filter(r => r.when === 'leaving');
      if (last.length) li += `<li><span></span><div><p class="act">Leaves</p>${last.map(say).join('')}</div></li>`;
      const pDiv = div?.byPerson?.[p.id];
      const divNote = pDiv && (pDiv.polite_masking || pDiv.unfounded_criticism)
        ? ` · ${pDiv.polite_masking} polite-masking, ${pDiv.unfounded_criticism} unfounded`
        : '';
      runs += `<details class="run"><summary><b>${esc(label(p))}</b><span>${mine.length} remarks${esc(divNote)}</span>${moodSvg(p, mine)}</summary><ol>${li}</ol></details>`;
    }

    function say(r) {
      const x = consensus[r.id];
      return `<p class="r m${Math.sign(x.mood)}${x.hollow ? ' hollow' : ''}${x.split ? ' split' : ''}" data-a="${x.about} ${x.also || ''}"><span>${esc(r.text)}</span><small>${ABOUT[x.about][0]}${x.also ? ' and ' + ABOUT[x.also][0].toLowerCase() : ''}${x.hollow ? ', set aside as filler' : ''}${x.adjudicated ? ', adjudicated' : x.split ? ', listener split' : ''}</small></p>`;
    }

    function moodSvg(p, mine) {
      const pts = [];
      for (const s of p.j.steps || []) {
        const m = mine.filter(r => r.step === s.n && !consensus[r.id].hollow && r.when !== 'leaving').map(r => consensus[r.id].mood);
        if (m.length) pts.push(m.reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a));
      }
      const w = 220;
      const x = i => pts.length < 2 ? w / 2 : 6 + i * (w - 12) / (pts.length - 1);
      const y = v => 22 - v * 8;
      return `<svg viewBox="0 0 ${w} 44" width="${w}" height="44" role="img" aria-label="Mood through the visit, high is happy"><path d="M0 22H${w}" class="z"/><path d="${pts.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v)).join('')}" class="l"/>${pts.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v)}" r="3.5" class="${v < 0 ? 'n' : v > 0 ? 'p' : 'o'}"/>`).join('')}</svg>`;
    }

    const irrLine = ag
      ? `Consensus across ${SO.length} listeners — Krippendorff α: about ${ag.alpha_about} (set-MASI ${ag.alpha_about_set}), mood ${ag.alpha_mood}, hollow AC1 ${ag.ac1_hollow}.` +
        (ag.low_reliability.length ? ` Low reliability on ${ag.low_reliability.join(', ')}.` : '') +
        (ag.same_model_warning ? ` Both listeners shared model ${ag.models[0]}; prefer cross-family models.` : '')
      : 'One listener sorted these; add a second cross-family listener to measure reliability.';

    const divLine = div && (div.polite_masking.length || div.unfounded_criticism.length)
      ? ` Behavioral-vs-verbal audit: ${div.polite_masking.length} polite-masking step(s) (real friction brushed off positively), ${div.unfounded_criticism.length} unfounded negative remark(s).`
      : '';

    const effLine = diversity.n >= 2
      ? ` Panel diversity: path divergence ${diversity.path_divergence}, estimated effective sample size N_eff = ${diversity.n_eff} of ${diversity.n}${diversity.collapsed ? ' (WARNING: high persona collapse — diversify models/archetypes)' : ''}.`
      : '';

    talk = `<section id="talk"><h2>What they said as they went</h2><p class="lead2">${solid.length} remarks, merged across ${SO.length} listener(s). Press a kind to filter everyone’s dialogue below.</p><div class="scroll"><table><thead><tr><th>About</th>${real.map(p => `<th>${esc(label(p))}</th>`).join('')}<th colspan="2">Mood</th></tr></thead><tbody>${rows.map(r => r.h).join('')}</tbody></table></div><p class="m">${hollow ? `${hollow} filler remark(s) set aside. ` : ''}${esc(irrLine + divLine + effLine)}</p>${runs}</section>`;
  }

  let feelHtml = '';
  for (const [k, t, d] of FEEL) {
    const f = (R.feel || {})[k];
    if (!f) { wrong.push(`Feel is missing "${k}". If it could not be judged, say "not seen" and why.`); continue; }
    if (!VERDICT[f.verdict]) wrong.push(`Feel, ${k}: verdict is one of ${Object.keys(VERDICT).join(', ')}.`);
    if (['slips', 'breaks'].includes(f.verdict) && !f.clip) wrong.push(`Feel, ${k}: "${f.verdict}" needs a clip that shows it.`);
    feelHtml += `<li class="${esc(f.verdict).replace(' ', '-')}"><div><h3>${t}</h3><p class="is">${d}</p></div><p class="v">${esc(VERDICT[f.verdict] || '')}</p><div class="why"><p>${esc(f.why)}</p>${said(f.quote, 'Feel, ' + k)}${await clip(f.clip, 'Feel, ' + k)}</div></li>`;
  }

  let findsHtml = '';
  const L = [...(R.findings || [])].sort((a, b) => b.weight - a.weight);
  for (const f of L) {
    const at = `Finding "${f.title}"`;
    need(f, ['title', 'kind', 'weight', 'who', 'happened', 'fix'], at);
    if (!KIND[f.kind]) wrong.push(`${at}: kind is one of ${Object.keys(KIND).join(', ')}.`);
    if (!WEIGHT[f.weight]) wrong.push(`${at}: weight is 1, 2 or 3.`);
    if (!f.clip && !f.quote) wrong.push(`${at} needs a clip or a quote behind it.`);
    findsHtml += `<li><div class="tx"><h3>${esc(f.title)}</h3><p class="tag">${KIND[f.kind] || ''}. ${WEIGHT[f.weight] || ''}. ${(f.who || []).length} of ${(R.people || []).length} people.${f.again ? ' ' + esc(f.again) : ''}</p><p>${esc(f.happened)}</p>${said(f.quote, at)}<p class="fix"><b>Try</b> ${esc(f.fix)}</p>${f.measured ? `<p class="m">${esc(f.measured)}</p>` : ''}</div>${await clip(f.clip, at)}</li>`;
  }

  let keepHtml = '';
  for (const k of R.keep || []) {
    keepHtml += `<li><div class="tx"><h3>${esc(k.title)}</h3><p>${esc(k.why)}</p>${said(k.quote, k.title)}</div>${await clip(k.clip, k.title)}</li>`;
  }

  const list = a => (a || []).map(x => `<li>${esc(x)}</li>`).join('');
  if (wrong.length) {
    const e = new Error('The report was not built. Fix these first:\n- ' + [...new Set(wrong)].join('\n- '));
    e.plain = true;
    throw e;
  }

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(R.product)} — User Stage Report</title><style>${CSS}</style></head><body><main>
<header><p class="k">${esc(R.product)}, ${esc(R.date)}</p><h1>${esc(R.headline)}</h1><p class="lead">${esc(R.summary)}</p></header>
<section><h2>Who came</h2><ul class="people">${peopleHtml}</ul></section>
${talk}
<section><h2>What to fix, worst first</h2><ol class="finds">${findsHtml || '<li><p>Nobody hit anything worth fixing.</p></li>'}</ol></section>
<section><h2>How it feels</h2><ul class="feel">${feelHtml}</ul></section>
${keepHtml ? `<section><h2>Don’t lose these</h2><ul class="finds">${keepHtml}</ul></section>` : ''}
<section><h2>Ask a real person</h2><ul class="plain">${list(R.ask)}</ul></section>
${R.taste?.length ? `<section><h2>Where it’s a matter of taste</h2><ul class="plain">${list(R.taste)}</ul></section>` : ''}
<section><h2>How far to trust this</h2><ul class="plain">${R.control ? `<li>${esc(R.control)}</li>` : ''}${cal.sessions ? `<li>Empirical calibration (${cal.real_users} real users): overall precision ${cal.overall.precision ?? 'n/a'}, recall ${cal.overall.recall ?? 'n/a'}.</li>` : ''}${list(R.limits)}</ul></section></main>
<script>const C=${JSON.stringify(clips)};${JS}</script></body></html>`;

  const out = path.join(run, 'report', 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  computeRunMetrics(run, R);
  return `Built ${out} (${(html.length / 1e6).toFixed(2)} MB) + run-metrics.json. Open it and look before you hand it over.`;
}

const ORDER = { 'first glance': 0, before: 1, after: 2, muttering: 3, recall: 4, leaving: 5 };
const deed = s => ({ click: 'Presses', type: `Types “${s.text}”`, press: `Presses ${s.key}`, scroll: 'Scrolls', hover: 'Points', drag: 'Drags', gesture: `Gesture ${s.gesture || ''}`, sr_navigate: `Screen reader: ${s.command || ''}`, wait: `Waits ${s.seconds} seconds`, go_back: 'Goes back' }[s.kind] || s.kind) +
  (s.wandered ? ', by second guess' : '') + (s.slipped ? ', and misses' : '') +
  (s.late ? '. The answer comes later, after they’d stopped watching' : s.dead ? '. Nothing happens' : s.measured?.real_answer_ms > 1000 ? `. ${(s.measured.real_answer_ms / 1000).toFixed(1)} seconds pass` : '');
const told = f => [
  `${f.steps} steps`,
  f.dead && `${f.dead} dead ${f.dead > 1 ? 'presses' : 'press'}`,
  f.waited && `${f.waited}s of long waits`,
  f.unsure && `unsure ${f.unsure}x`,
  f.wandered && `second-guessed ${f.wandered}x`,
  f.slipped && `${f.slipped} missed ${f.slipped > 1 ? 'taps' : 'tap'}`,
  f.rage && `${f.rage} rage-click(s)`,
  f.pogo && `${f.pogo} pogo-stick(s)`,
  f.back && `went back ${f.back}x`,
  f.out && 'ran out of patience',
].filter(Boolean).join(', ');

const CSS = `:root{color-scheme:light dark;--bg:light-dark(#f2f5f6,#14191b);--card:light-dark(#fff,#1d2427);--ink:light-dark(#142024,#eaf0f1);--soft:light-dark(#4d5d63,#a9b8bd);--line:light-dark(#d5dee1,#334045);--blue:light-dark(#0b5e78,#7fcbe4);--good:light-dark(#1d6b45,#7fd3a5);--mid:light-dark(#7a5600,#e5bf62);--bad:light-dark(#a72c22,#ff9d90)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.55 "Avenir Next",Avenir,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}main{max-width:1080px;margin:auto;padding:clamp(28px,6vw,72px) max(18px,3vw) 80px}
h1{font-size:clamp(32px,5.2vw,56px);line-height:1.06;letter-spacing:-.03em;font-weight:650;margin:0 0 20px;max-width:20ch;text-wrap:balance}h2{font-size:26px;letter-spacing:-.015em;margin:0 0 20px}h3{font-size:19px;line-height:1.3;margin:0 0 4px}p{margin:0 0 12px}.k{color:var(--soft)}.lead{font-size:20px;max-width:62ch}section{margin-top:64px}ul,ol{list-style:none;padding:0;margin:0}
.people{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:14px}.people>li{background:var(--card);border-radius:14px;padding:20px 22px}.who{color:var(--soft)}dl{margin:0 0 14px;display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:15px}dt{color:var(--soft)}dd{margin:0}
blockquote{margin:0 0 14px;padding:0;font-size:18px;line-height:1.45}blockquote p{margin:0;quotes:"\\201c" "\\201d"}blockquote p:before{content:open-quote}blockquote p:after{content:close-quote}cite{font-style:normal;font-size:14px;color:var(--soft)}
.finds>li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:24px 34px;padding:28px 0;border-top:1px solid var(--line);align-items:start}.finds h3{font-size:22px;letter-spacing:-.01em}.tx{max-width:60ch}.tag,.m{font-size:15px;color:var(--soft)}.fix b{color:var(--blue)}
.feel>li{display:grid;grid-template-columns:minmax(0,250px) 92px minmax(0,1fr);gap:6px 24px;padding:22px 0;border-top:1px solid var(--line)}.is{font-size:15px;color:var(--soft);margin:0}.v{font-weight:650}.holds .v{color:var(--good)}.slips .v{color:var(--mid)}.breaks .v{color:var(--bad)}.not-seen .v{color:var(--soft)}.why{max-width:640px}
.film{margin:0}.film>button,.film>video{display:block;width:100%;border:0;padding:0;background:none;border-radius:12px;overflow:hidden;cursor:pointer;outline:1px solid var(--line)}.film>button:disabled{cursor:default}.film img{display:block;width:100%;height:auto}.film.tall>button{max-width:300px}figcaption{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;font-size:14px;color:var(--soft);padding-top:8px;font-variant-numeric:tabular-nums}.slow{font:inherit;color:var(--ink);background:none;border:1px solid var(--line);border-radius:8px;min-height:32px;padding:2px 10px;cursor:pointer}.slow[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.badge{font-size:11px;padding:2px 6px;border-radius:6px;text-transform:uppercase;letter-spacing:.03em;margin-left:4px}.badge.calibrated{background:color-mix(in srgb,var(--good) 18%,transparent);color:var(--good)}.badge.caution{background:color-mix(in srgb,var(--mid) 18%,transparent);color:var(--mid)}.badge.unreliable{background:color-mix(in srgb,var(--bad) 18%,transparent);color:var(--bad)}
.plain li{max-width:70ch;padding:10px 0;border-top:1px solid var(--line)}.lead2{max-width:62ch}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;margin:8px 0 14px;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:7px 14px 7px 0;border-top:1px solid var(--line);white-space:nowrap}thead th{border:0;font-size:14px;font-weight:500;color:var(--soft)}th button{font:inherit;font-weight:600;color:var(--ink);background:none;border:1px solid transparent;border-radius:8px;padding:5px 9px;min-height:34px;cursor:pointer}th button:hover{border-color:var(--line)}th button[aria-pressed=true]{background:var(--ink);color:var(--bg)}.bar{display:table-cell;width:30%;min-width:130px}.bar div{display:flex;height:12px;gap:2px}.bar i{border-radius:3px}.bar .neg{background:var(--bad)}.bar .neu{background:var(--line)}.bar .pos{background:var(--good)}.cnt{font-size:14px;color:var(--soft)}
.run{border-top:1px solid var(--line)}.run summary{display:flex;flex-wrap:wrap;gap:4px 18px;align-items:center;padding:12px 0;cursor:pointer;min-height:56px}.run summary span{color:var(--soft);font-size:15px}.run summary:before{content:"";width:8px;height:8px;border:solid var(--soft);border-width:0 2px 2px 0;transform:rotate(-45deg)}.run[open] summary:before{transform:rotate(45deg)}.run svg{margin-left:auto}.z{stroke:var(--line)}.l{fill:none;stroke:var(--soft);stroke-width:1.5}.n{fill:var(--bad)}.p{fill:var(--good)}.o{fill:var(--soft)}
.run ol>li{display:grid;grid-template-columns:200px minmax(0,1fr);gap:6px 24px;padding:14px 0 18px}.run img{width:100%;max-width:200px;height:auto;border-radius:8px;outline:1px solid var(--line)}.act{font-size:14px;color:var(--soft);margin:0 0 8px}.r{margin:0 0 10px;max-width:62ch;transition:opacity .2s}.r small{display:block;font-size:13px;color:var(--soft)}.m-1 small{color:var(--bad)}.m1 small{color:var(--good)}.hollow{opacity:.55}.split{border-left:3px solid var(--mid);padding-left:10px}#talk[data-k] .r:not(.hit){opacity:.22}`;
const JS = `const K=document.querySelector('#talk');K&&K.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{const on=b.getAttribute('aria-pressed')!=='true',k=b.dataset.k;K.querySelectorAll('button[data-k]').forEach(x=>x.setAttribute('aria-pressed',x===b&&on));on?K.dataset.k=k:delete K.dataset.k;K.querySelectorAll('.r').forEach(r=>r.classList.toggle('hit',r.dataset.a.split(' ').includes(k)));if(on)K.querySelectorAll('.run').forEach(d=>d.open=!!d.querySelector('.hit'))});document.querySelectorAll('.film').forEach(f=>{const n=f.dataset.n;if(n==null)return;const c=C[n],im=f.querySelector('img'),t=f.querySelector('.t'),s=f.querySelector('.slow'),src=c.i.map(b=>'data:image/jpeg;base64,'+b);im.src=src[src.length-1];if(!t)return;let k=1,run=0;const play=()=>{const me=++run,t0=performance.now(),off=c.t[0],end=c.t[c.t.length-1];const go=()=>{if(me!==run)return;const now=(performance.now()-t0)*k+off;let i=0;while(i<c.t.length-1&&c.t[i+1]<=now)i++;if(im.dataset.i!=i){im.src=src[i];im.dataset.i=i}t.textContent=(Math.min(now,end)/1000).toFixed(2)+'s';if(now<end+400)requestAnimationFrame(go);else t.textContent='Click to play again'};go()};f.firstElementChild.onclick=play;s.onclick=()=>{k=k===1?.25:1;s.setAttribute('aria-pressed',k!==1);play()}});`;
