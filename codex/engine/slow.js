// For a browser this plugin does not control: paste into the page through that browser's own JavaScript tool, after the page loads.
// It slows the page's time, so an ordinary screenshot tool can catch a movement half way.
//   __slow(0.1)  a tenth of normal speed    __slow(1)  normal    __slow.log()  what moved, in real milliseconds
(() => {
  if (window.__slow) return 'already on'; let k = 1; const rp = performance.now.bind(performance), rd = Date.now.bind(Date), rf = requestAnimationFrame.bind(window), st = setTimeout.bind(window), si = setInterval.bind(window), log = [];
  let r0 = rp(), v0 = r0; const now = () => v0 + (rp() - r0) * k, shift = rd() - rp();
  const tune = () => { for (const a of document.getAnimations()) if (a.playbackRate !== k) try { a.updatePlaybackRate(k); } catch {} };
  performance.now = now; Date.now = () => Math.round(now() + shift); window.requestAnimationFrame = f => rf(() => f(now()));
  window.setTimeout = (f, ms = 0, ...a) => st(f, ms / k, ...a); window.setInterval = (f, ms = 0, ...a) => si(f, ms / k, ...a);
  const nm = e => e?.tagName ? e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') : '';
  for (const e of ['transitionrun', 'animationstart']) addEventListener(e, x => { tune(); const c = getComputedStyle(x.target); log.push({ at: Math.round(now()), what: nm(x.target), kind: x.propertyName || '@' + x.animationName, ms: Math.round(parseFloat(x.propertyName ? c.transitionDuration : c.animationDuration) * 1000) }); }, true);
  const each = () => { if (k !== 1) tune(); rf(each); }; rf(each);
  window.__slow = n => { v0 = now(); r0 = rp(); k = Math.max(.02, Math.min(1, n)); tune(); return 'speed ' + k; }; window.__slow.log = () => log.splice(0); return 'ready';
})();
