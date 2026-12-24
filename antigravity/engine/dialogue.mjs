// The running dialogue: gathered from the journals, sorted by someone who hasn't seen the findings, counted here.
import fs from 'node:fs'; import path from 'node:path';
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
export const people = run => fs.readdirSync(run).filter(d => !/-before-\d+$/.test(d) && !d.startsWith('closer-look') && fs.existsSync(path.join(run, d, 'journal.json'))).map(d => ({ id: d, dir: path.join(run, d), j: JSON.parse(fs.readFileSync(path.join(run, d, 'journal.json'), 'utf8')) }));
export function remarks(run) {
  const out = []; for (const { id, j } of people(run)) {
    const add = (k, step, when, text) => { if (text && String(text).trim()) out.push({ id: `${id}:${k}`, who: id, step, when, text: String(text).trim() }); };
    for (const [k, w] of [['gut', 'first glance'], ['what_is_it', 'first glance'], ['for_me', 'first glance'], ['feels_like', 'first glance']]) add('0-' + k, 1, w, j.first?.[k]);
    for (const s of j.steps) { if (s.closer) continue; add(s.n + '-think', s.n, 'before', s.thinking); add(s.n + '-react', s.n, 'after', s.reaction); (s.muttered || []).forEach((m, i) => add(`${s.n}-mutter${i + 1}`, s.n, 'muttering', m)); }
    for (const k of ['why_leaving', 'nearly_quit', 'how_it_felt', 'best_moment', 'worst_moment', 'trust', 'tell_a_friend', 'come_back']) add('exit-' + k, j.steps.length, 'leaving', j.exit?.[k]);
  } return out;
}
const did = s => `${s.kind}${s.text ? ` "${s.text}"` : ''}`;
export function transcript(run) {
  const R = remarks(run), P = people(run); if (!R.length) throw bad('Nobody has said anything yet in ' + run);
  const L = P.map(p => { const mine = R.filter(r => r.who === p.id); return `== ${p.id}\n` + mine.map(r => { const s = p.j.steps.find(s => s.n === r.step), about = r.when === 'after' ? ` (after: ${did(s)}; ${s.late ? 'the answer came late, after they looked away' : s.measured?.changed === false ? 'nothing changed' : `answer in ${s.measured?.real_answer_ms} ms`})` : r.when === 'before' ? ` (about to ${did(s)})` : ''; return `[${r.id}] ${r.when}${about}: ${r.text}`; }).join('\n'); });
  return `${R.length} remarks from ${P.length} people.\nKinds:\n${Object.entries(ABOUT).map(([k, [n, d]]) => `  ${k}: ${n}. ${d}.`).join('\n')}\n\n${L.join('\n\n')}`;
}
export function sort({ run, by, file }) {
  const R = remarks(run), S = JSON.parse(fs.readFileSync(file, 'utf8')), wrong = [], get = k => S[k];
  for (const r of R) { const x = get(r.id); if (!x) { wrong.push(`${r.id} is not sorted.`); continue; } if (!ABOUT[x.about]) wrong.push(`${r.id}: "${x.about}" is not a kind.`); if (x.also && !ABOUT[x.also]) wrong.push(`${r.id}: "${x.also}" is not a kind.`); if (![-2, -1, 0, 1, 2].includes(x.mood)) wrong.push(`${r.id}: mood is a whole number from -2 to 2.`); }
  for (const k of Object.keys(S)) if (!R.some(r => r.id === k)) wrong.push(`${k} is not a remark anyone made.`);
  if (wrong.length) throw bad(`Not accepted. ${wrong.length} to fix:\n- ` + wrong.slice(0, 40).join('\n- '));
  const d = path.join(run, 'sorted'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, String(by).replace(/[^\w-]/g, '-') + '.json'), JSON.stringify(S, null, 1));
  const a = agreement(run); return `Accepted: ${R.length} remarks sorted by ${by}.` + (a ? ` The two sortings agree on the kind of ${a.kind}% of remarks and on the direction of mood of ${a.mood}%.${a.kind < 65 ? ' That is low: read the ones they split on before leaning on the counts.' : ''}${a.split.length ? '\nSplit on:\n' + a.split.slice(0, 25).join('\n') : ''}` : '');
}
export function sorted(run) { const d = path.join(run, 'sorted'); return fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.json')).sort().map(f => ({ by: f.slice(0, -5), s: JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) })) : []; }
export function agreement(run) { const [a, b] = sorted(run), R = remarks(run); if (!b || !R.length) return null; let k = 0, m = 0; const split = []; for (const r of R) { const x = a.s[r.id], y = b.s[r.id]; if (!x || !y) continue; const same = x.about === y.about || x.also === y.about || y.also === x.about; if (same) k++; else split.push(`${r.id}: ${x.about} or ${y.about}`); if (Math.sign(x.mood) === Math.sign(y.mood)) m++; } return { kind: Math.round(k / R.length * 100), mood: Math.round(m / R.length * 100), split }; }
// What they did, counted, to hold against what they said.
export function facts(j) { const S = j.steps.filter(s => s.kind !== 'arrive' && !s.closer), n = f => S.filter(f).length; return { steps: S.length, dead: n(s => s.dead), waited: +(S.reduce((a, s) => a + (s.measured?.real_answer_ms > 1000 ? s.measured.real_answer_ms : 0), 0) / 1000).toFixed(1), unsure: n(s => s.sure && s.sure !== 'sure'), wandered: n(s => s.wandered), slipped: n(s => s.slipped), back: n(s => s.kind === 'go_back'), out: S.some(s => s.patience_left === 0) }; }
