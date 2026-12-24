// The stage: a real browser with a film camera on it.
// A visitor sees pictures only. Every action is filmed, and what they thought is kept beside the film.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const HOME = process.env.FIRST_TIME_USERS_HOME || path.join(os.homedir(), '.first-time-users');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'visitor';
export class Say extends Error {}            // a message meant to be read, not a crash

/* ---------- finding a browser ---------- */
function findPlaywright() {
  const roots = [path.join(HOME, 'x.js'), path.join(process.cwd(), 'x.js'), path.join(HERE, 'x.js')];
  try { roots.push(path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), 'x.js')); } catch {}
  for (const r of roots) for (const n of ['playwright', 'playwright-core']) { try { return createRequire(r)(n); } catch {} }
  return null;
}
export function setup() {
  if (findPlaywright()) return 'The browser driver is already here.';
  fs.mkdirSync(HOME, { recursive: true });
  execFileSync('npm', ['install', '--prefix', HOME, '--no-audit', '--no-fund', 'playwright-core@1'], { stdio: 'ignore' });
  return 'Installed the browser driver.';
}
async function launch(headed) {
  const pw = findPlaywright();
  if (!pw) throw new Say('The browser driver is missing. Run setup first (it installs playwright-core from npm, about 10 MB).');
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const base = { headless: !headed, args: ['--hide-scrollbars=false'], ...(proxy ? { proxy: { server: proxy, bypass: 'localhost,127.0.0.1,[::1]' } } : {}) };
  let last;
  for (const o of [{}, { channel: 'chrome' }, { channel: 'msedge' }, { channel: 'chromium' }]) { try { return await pw.chromium.launch({ ...base, ...o }); } catch (e) { last = e; } }
  throw new Say('No Chrome, Edge or Chromium could be started on this machine. Install Chrome, then try again.\n' + String(last?.message || '').split('\n')[0]);
}

/* ---------- what is measured inside the page (never shown to a visitor) ---------- */
const PULSE = `(()=>{if(window.__pulse)return;const P=window.__pulse={g:[],s:[],a:[],l:[]};let p=0;
const f=t=>{if(p)P.g.push([Math.round(performance.timeOrigin+t),+(t-p).toFixed(1)]);p=t;if(P.g.length>2400)P.g.splice(0,1200);requestAnimationFrame(f)};requestAnimationFrame(f);
const now=()=>Math.round(performance.timeOrigin+performance.now()),nm=e=>e&&e.tagName?(e.tagName.toLowerCase()+(e.id?'#'+e.id:typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\\s+/)[0]:'')):'';
addEventListener('transitionrun',e=>{const d=e.elapsedTime;let ms=0;try{ms=Math.max(...getComputedStyle(e.target).transitionDuration.split(',').map(parseFloat))*1000}catch{}P.a.push([now(),nm(e.target),e.propertyName,Math.round(ms)])},true);
addEventListener('animationstart',e=>{let ms=0,n='';try{const c=getComputedStyle(e.target);ms=parseFloat(c.animationDuration)*1000;n=c.animationIterationCount}catch{}P.a.push([now(),nm(e.target),'@'+e.animationName,Math.round(ms),n])},true);
try{new PerformanceObserver(l=>{for(const e of l.getEntries())P.s.push([Math.round(performance.timeOrigin+e.startTime),+e.value.toFixed(4),(e.sources||[]).slice(0,3).map(x=>nm(x.node)).filter(Boolean),e.hadRecentInput])}).observe({type:'layout-shift',buffered:true})}catch{}
try{new PerformanceObserver(l=>{for(const e of l.getEntries())P.l.push([Math.round(performance.timeOrigin+e.startTime),Math.round(e.duration)])}).observe({type:'longtask',buffered:true})}catch{}})()`;
// The control: the same product with its feel removed. If nobody minds, their opinions about feel are worth little.
const DULL = `(()=>{const go=()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{transition:none!important;animation-duration:1ms!important;animation-delay:0s!important}';(document.head||document.documentElement).append(s)};document.documentElement?go():addEventListener('DOMContentLoaded',go);setInterval(()=>{const t=performance.now();while(performance.now()-t<130);},230)})()`;

/* ---------- the darkroom: compares frames and lays out film strips, in a spare tab ---------- */
const DARK = `
const load=s=>new Promise((y,n)=>{const i=new Image;i.onload=()=>y(i);i.onerror=n;i.src='data:image/jpeg;base64,'+s});
const W=200;let first=null,prev=null;const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
const grey=i=>{const h=cv.height=Math.max(1,Math.round(W*i.height/i.width));cv.width=W;cx.drawImage(i,0,0,W,h);const d=cx.getImageData(0,0,W,h).data,o=new Float32Array(W*h*3);for(let k=0,j=0;k<d.length;k+=4){o[j++]=d[k];o[j++]=d[k+1];o[j++]=d[k+2]}return{o,w:W,h}};
const diff=(a,b)=>{let n=0,sum=0,x0=1e9,y0=1e9,x1=-1,y1=-1;const L=a.w*a.h;if(b.o.length!==a.o.length)return{area:1,sum:1,box:[0,0,1,1]};for(let k=0;k<L;k++){const v=(Math.abs(a.o[k*3]-b.o[k*3])+Math.abs(a.o[k*3+1]-b.o[k*3+1])+Math.abs(a.o[k*3+2]-b.o[k*3+2]))/3;if(v>5){n++;sum+=v;const x=k%a.w,y=(k/a.w)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}return{area:n/L,sum:sum/L/255,box:n?[x0/a.w,y0/a.h,(x1+1)/a.w,(y1+1)/a.h]:null}};
window.start=async s=>{first=prev=grey(await load(s))};
window.next=async s=>{const g=grey(await load(s)),r={step:diff(prev,g),all:diff(first,g)};prev=g;return r};
window.strip=async({shots,box,cols,cell,mark,pad})=>{const im=await Promise.all(shots.map(s=>load(s.b)));const iw=im[0].width,ih=im[0].height;let[x0,y0,x1,y1]=box;x0*=iw;x1*=iw;y0*=ih;y1*=ih;const w=x1-x0,h=y1-y0,s=cell/w,ch=Math.round(h*s),cap=26,g=10,rows=Math.ceil(shots.length/cols);
const c=document.createElement('canvas');c.width=cols*cell+(cols+1)*g;c.height=rows*(ch+cap)+(rows+1)*g;const x=c.getContext('2d');x.fillStyle='#1b1b1a';x.fillRect(0,0,c.width,c.height);x.imageSmoothingQuality='high';x.font='600 15px system-ui,sans-serif';x.textBaseline='middle';
im.forEach((m,i)=>{const X=g+(i%cols)*(cell+g),Y=g+((i/cols)|0)*(ch+cap+g);x.fillStyle='#f8f7f4';x.fillText(shots[i].t,X+2,Y+cap/2-1);x.drawImage(m,x0,y0,w,h,X,Y+cap,cell,ch);if(mark){const k=(shots[i].w||iw)/iw,mx=X+(mark[0]*iw-x0)*s,my=Y+cap+(mark[1]*ih-y0)*s;if(mx>X&&mx<X+cell&&my>Y+cap&&my<Y+cap+ch){x.beginPath();x.arc(mx,my,9,0,7);x.lineWidth=5;x.strokeStyle='rgba(255,255,255,.9)';x.stroke();x.lineWidth=2.5;x.strokeStyle='#e4482b';x.stroke()}}});
return c.toDataURL('image/jpeg',.86).split(',')[1]};
window.side=async(a,b)=>{const[p,q]=await Promise.all([load(a),load(b)]),w=Math.max(p.width,q.width),c=document.createElement('canvas'),x=c.getContext('2d');c.width=w;c.height=p.height+q.height+88;x.fillStyle='#111';x.fillRect(0,0,w,c.height);x.fillStyle='#fff';x.font='600 22px system-ui,sans-serif';x.fillText('ONE',12,30);x.drawImage(p,0,44);x.fillText('TWO',12,p.height+74);x.drawImage(q,0,p.height+88);return c.toDataURL('image/jpeg',.88).split(',')[1]};
window.eyes=async(s,spots,px)=>{const i=await load(s),w=i.width,h=i.height,c=document.createElement('canvas'),x=c.getContext('2d');c.width=w;c.height=h;x.filter='blur('+px+'px)';x.drawImage(i,0,0);x.filter='none';
const m=document.createElement('canvas'),y=m.getContext('2d');m.width=w;m.height=h;for(const[a,b,rx,ry]of spots){y.save();y.translate(a*w,b*h);y.scale(rx*w,ry*h);const g=y.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,'#000');g.addColorStop(.72,'#000');g.addColorStop(1,'transparent');y.fillStyle=g;y.fillRect(-1,-1,2,2);y.restore()}y.globalCompositeOperation='source-in';y.drawImage(i,0,0);x.drawImage(m,0,0);return c.toDataURL('image/jpeg',.86).split(',')[1]};
window.apart=async(a,b)=>diff(grey(await load(a)),grey(await load(b))).area;
window.crop=async(s,[a,b,c,d],w)=>{const i=await load(s),W=(c-a)*i.width,H=(d-b)*i.height,k=Math.min(1,w/W),e=document.createElement('canvas');e.width=Math.round(W*k);e.height=Math.round(H*k);const x=e.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(i,a*i.width,b*i.height,W,H,0,0,e.width,e.height);return{b:e.toDataURL('image/jpeg',.74).split(',')[1],w:e.width,h:e.height}};
window.small=async(s,w)=>{const i=await load(s),c=document.createElement('canvas');c.width=w;c.height=Math.round(w*i.height/i.width);const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(i,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.8).split(',')[1]};`;

const HOLD = /\b(pay|buy|purchase|place (your |my )?order|complete order|checkout now|subscribe|start (my |your |free )*trial|upgrade now|confirm (payment|order|booking)|delete|remove account|close account|deactivate|send (email|message|invite|invites|now|it)|invite|publish|post now|book now|transfer|withdraw)\b/i;
const SIZES = { desktop: [1280, 800, 1], laptop: [1280, 720, 1], wide: [1512, 900, 1], phone: [390, 844, 2], tablet: [820, 1100, 1] };
const secs = ms => (ms / 1000).toFixed(2) + 's';
// Time, in the words of someone who has no stopwatch. An agent feels no waiting, so it has to be told.
const wait = ms => ms < 130 ? 'straight away' : ms < 350 ? 'a beat later' : ms < 1000 ? 'after a pause you noticed' : ms < 2500 ? `after about ${Math.round(ms / 500) / 2} seconds of nothing, long enough to wonder` : `after about ${Math.round(ms / 1000)} seconds of nothing, long enough to doubt it or drift off`;

export class Stage {
  constructor() { this.visits = new Map(); this.browser = null; this.dark = null; }
  async lab() { if (!this.dark || this.dark.isClosed()) { const c = await this.browser.newContext(); this.dark = await c.newPage(); await this.dark.setContent('<body></body>'); await this.dark.addScriptTag({ content: DARK }); } return this.dark; }
  get(name) { const v = this.visits.get(slug(name)) || (!name && this.visits.size === 1 ? [...this.visits.values()][0] : null); if (!v) throw new Say(`Nobody called "${name || ''}" is on the stage. Open a visit for them first.`); return v; }

  /* ---------- for whoever runs the test ---------- */
  async open({ visitor, url, run = 'first-time-users-run', device = 'desktop', dark = false, less_motion = false, slow_network = false, dull = false, signed_in, eyes = 'skims', hand = 'steady', patience = 4, wander = .35, interrupt_at = 0, hold = [], allow = [], hosts = [], label } = {}) {
    if (!visitor || !url) throw new Say('Give the visitor a name and a url to start at.');
    if (!/^(https?|file):/i.test(url)) url = (/^(localhost|127\.|\[::1\])/.test(url) ? 'http://' : 'https://') + url;
    if (!SIZES[device]) throw new Say('Device is one of: ' + Object.keys(SIZES).join(', '));
    if (!this.browser?.isConnected()) { this.browser = await launch(false); this.dark = null; }
    const id = slug(visitor), dir = path.resolve(run, id);
    if (this.visits.has(id)) await this.shut(id);
    if (fs.existsSync(path.join(dir, 'journal.json'))) fs.renameSync(dir, dir + '-before-' + Date.now());
    fs.mkdirSync(dir, { recursive: true });
    const [w, h, k] = SIZES[device], state = signed_in ? path.join(HOME, 'signins', slug(signed_in) + '.json') : null;
    if (state && !fs.existsSync(state)) throw new Say(`There is no saved sign-in called "${signed_in}". Run signin first and let the owner sign in by hand.`);
    const ctx = await this.browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: k, isMobile: device === 'phone', hasTouch: device === 'phone' || device === 'tablet', colorScheme: dark ? 'dark' : 'light', reducedMotion: less_motion ? 'reduce' : 'no-preference', acceptDownloads: false, ...(state ? { storageState: state } : {}) });
    await ctx.addInitScript(PULSE); if (dull) await ctx.addInitScript(DULL);
    const v = { id, dir, ctx, w, h, k, page: null, cdp: null, film: null, notes: [], sel: null, eyes, hand, wander: Math.max(0, Math.min(1, +wander)), left_in_them: Math.max(1, +patience), over: 0, interrupt_at: +interrupt_at, hold: hold.map(x => String(x).toLowerCase()), allow: allow.map(x => String(x).toLowerCase()), hosts: new Set(hosts), origin: new URL(url), n: 0, left: false,
      j: { visitor, label: label || '', url, device, picture: [w * k, h * k], dark, less_motion, slow_network, control: dull, eyes, hand, patience: +patience, wander: +wander, started: new Date().toISOString(), steps: [], first: null, exit: null, picks: [] } };
    v.hosts.add(v.origin.host); this.visits.set(id, v);
    ctx.on('page', p => { if (v.page && p !== v.page) { v.next = p; } });
    await this.wire(v, await ctx.newPage()); if (slow_network) await v.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50e3, uploadThroughput: 25e3 });
    // How steady this machine is with nothing on it, so a slow computer isn't blamed on the product.
    await v.page.goto('about:blank'); await v.page.evaluate(PULSE); await sleep(500);
    v.j.machine_frame_ms = await v.page.evaluate(() => { const g = window.__pulse.g.map(x => x[1]).sort((a, b) => a - b); return g[Math.floor(g.length * .95)] || null; });
    let bad = null;
    const s = await this.act(v, { kind: 'arrive', ...(slug(visitor).startsWith('closer-look') ? { closer: true } : {}) }, async () => { try { const r = await v.page.goto(url, { waitUntil: 'commit', timeout: 45000 }); if (r && r.status() >= 400) bad = `The site answered with ${r.status()}.`; } catch (e) { bad = String(e.message).split('\n')[0]; } }, { min: 1500, max: 9000 });
    if (bad) { await this.shut(id); throw new Say(`Could not open ${url}. ${bad}\nIf this is a private cloud workspace, the site may need adding to the allowed domains (Settings, Capabilities), or use one of the session's own browsers instead.`); }
    return { text: `${visitor} is at the door. Visitor name for their tools: ${id}\nJournal: ${path.join(dir, 'journal.json')}\nLoad: ${JSON.stringify(s.measured)}`, id };
  }
  async wire(v, page) {
    v.page = page; v.cdp = await v.ctx.newCDPSession(page); await v.cdp.send('Page.enable'); await v.cdp.send('Network.enable').catch(() => {});
    v.cdp.on('Page.screencastFrame', e => { v.cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); if (v.film) { v.film.push({ t: e.metadata.timestamp * 1000, b: e.data }); v.last = Date.now(); } });
    v.busy = 0; const slow = q => ['document', 'fetch', 'xhr', 'script', 'stylesheet'].includes(q.resourceType()), live = new Set();
    page.on('request', q => { if (slow(q)) { live.add(q); v.busy = live.size; } }); for (const e of ['requestfinished', 'requestfailed']) page.on(e, q => { live.delete(q); v.busy = live.size; });
    page.on('dialog', d => { v.notes.push(`A small box from the browser said: "${d.message()}". You pressed ${d.type() === 'alert' ? 'OK' : 'Cancel'}.`); d.type() === 'alert' ? d.accept() : d.dismiss(); });
    page.on('download', d => v.notes.push(`A file called ${d.suggestedFilename()} started to download.`));
    page.on('filechooser', () => v.notes.push('It asked you to pick a file from your computer. You have none ready.'));
    page.on('pageerror', e => (v.j.errors ||= []).push({ step: v.n, error: String(e.message).slice(0, 300) }));
    page.on('response', r => { if (r.status() >= 500) (v.j.errors ||= []).push({ step: v.n, error: `${r.status()} from ${new URL(r.url()).pathname}` }); });
    await page.route('**/*', r => { const q = r.request(); if (!q.isNavigationRequest() || q.frame() !== page.mainFrame()) return r.fallback(); const u = new URL(q.url()); const base = h => h.split(':')[0].split('.').slice(-2).join('.'); if (!/^https?:/.test(u.protocol) || v.hosts.has(u.host) || [...v.hosts].some(h => base(h) === base(u.host) && !/^\d+$/.test(base(h).split('.')[1] || ''))) return r.fallback(); v.notes.push(`That link goes to another site, ${u.host}. You stay with this product for now.`); return r.abort('aborted'); });
  }
  async shot(v) { return (await v.page.screenshot({ type: 'jpeg', quality: 82, animations: 'allow', caret: 'initial', timeout: 20000 })).toString('base64'); }

  // Everything a visitor does goes through here: film it, see what changed, write it down.
  async act(v, note, go, { min = 450, max = 5000, quiet = 650, mark = null, patient = true } = {}) {
    if (v.left) throw new Say('This person has already left.');
    const dir = path.join(v.dir, 'step-' + String(++v.n).padStart(2, '0')); fs.mkdirSync(dir, { recursive: true });
    v.notes = []; v.next = null; const lab = await this.lab();
    // A page can change while someone is thinking. They'd notice, and the press they gave up on wasn't dead after all.
    const prev = v.j.steps.at(-1); if (prev && v.seen && prev.kind !== 'arrive' && !['scroll', 'hover'].includes(prev.kind) && await lab.evaluate(([a, b]) => apart(a, b), [v.seen, await this.shot(v)]) > .02) {
      prev.late = true; if (prev.dead) { prev.dead = false; if (prev.cost?.length === 1) { v.left_in_them++; delete prev.cost; delete prev.patience_left; } } v.notes.push('While you were still deciding, the screen changed by itself. What you pressed before had been slow, not dead.'); }
    v.film = []; v.last = Date.now();
    await v.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: v.w * v.k, maxHeight: v.h * v.k, everyNthFrame: 1 }).catch(() => {});
    for (let i = 0; i < 12 && !v.film.length; i++) await sleep(25);
    const t0 = Date.now(); let err = null, held = null; v.last = t0;
    try { held = await go(); } catch (e) { if (e instanceof Say) held = e.message; else err = String(e.message).split('\n')[0]; }
    // A highlight under the finger is not the answer. With only a frame or two painted, or the network still busy, keep the camera running.
    if (v.pressed) { v.t0 = v.pressed; v.pressed = 0; } else v.t0 = t0;
    const t1 = Date.now(), start = v.film.filter(f => f.t <= v.t0 + 4).at(-1) || v.film[0]; let answered = !patient;
    while (Date.now() - t1 < max) {
      if (Date.now() - t1 < min || Date.now() - v.last < quiet || patient && v.busy > 0) { await sleep(40); continue; }
      // Settled. Is the screen really different, or was that only a flash under the finger?
      if (!answered && Date.now() - t1 < 2600) { const end = v.film.at(-1); if (start && end && end !== start && await lab.evaluate(([a, b]) => apart(a, b), [start.b, end.b]) > .012) answered = true; else { await sleep(120); continue; } }
      break;
    }
    const film = v.film; v.film = null; await v.cdp.send('Page.stopScreencast').catch(() => {});
    if (v.next && !v.next.isClosed()) { const p = v.next; await this.wire(v, p); await p.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {}); await sleep(500); v.notes.push('It opened in a new tab, and you are looking at that tab now.'); }
    const after = await this.shot(v); fs.writeFileSync(path.join(dir, 'after.jpg'), Buffer.from(after, 'base64'));
    const s = { n: v.n, ...note, held: held || undefined, error: err || undefined, page: v.page.url().replace(/[?#].*/, '') };
    const r = await this.develop(v, film, v.t0, dir, mark); Object.assign(s, r.save); v.seen = after;
    s.measured = { ...r.measured, ...(await this.pulse(v, v.t0)) }; s.told = [...v.notes];
    await this.cost(v, s);
    v.j.steps.push(s); this.write(v); return { ...s, after, strip: r.strip, words: r.words };
  }
  // Patience is kept here, not left to good intentions: simulated people push on long after real ones have gone.
  async cost(v, s) {
    if (['arrive', 'scroll', 'hover', 'wait'].includes(s.kind) || s.kind.startsWith('probe') || s.closer || s.held && !s.sure) return;
    const why = [], m = s.measured, box = await v.page.evaluate(() => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')).catch(() => false);
    if (!s.held && s.kind === 'click' && !m.changed && !box && !s.told.some(t => /list dropped|new tab|small box/.test(t))) { why.push('you pressed something and nothing came of it'); s.dead = true; }
    if (m.real_answer_ms > 2500) why.push('you were kept waiting');
    if (s.sure === 'lost') why.push('you were lost');
    if (!why.length) return; v.left_in_them -= 1; s.cost = why; s.patience_left = v.left_in_them;
    s.told.push(v.left_in_them > 0 ? `That wore on you a little: ${why.join(', and ')}. You have ${v.left_in_them} of those left in you.` : `That was the last of your patience: ${why.join(', and ')}. Leave now, unless you can see the finish from here.`);
  }
  async pulse(v, t0) {
    try { const p = await v.page.evaluate(() => window.__pulse && ({ g: window.__pulse.g, s: window.__pulse.s, a: window.__pulse.a, l: window.__pulse.l })); if (!p) return {};
      const g = p.g.filter(x => x[0] >= t0).map(x => x[1]), so = [...g].sort((a, b) => a - b), an = new Map();
      for (const a of p.a.filter(x => x[0] >= t0)) an.set(a.slice(1).join(' '), { at: a[0] - t0, what: a[1], kind: a[2], ms: a[3], ...(a[4] === 'infinite' ? { loops: true } : {}) });
      const sh = p.s.filter(x => x[0] >= t0);
      return { frame_ms_p95: so[Math.floor(so.length * .95)] ?? null, worst_frame_ms: so.at(-1) ?? null, frames_over_50ms: g.filter(x => x > 50).length, jumps: sh.map(x => ({ at: x[0] - t0, size: x[1], what: x[2], right_after_input: x[3] })).slice(0, 12), animations: [...an.values()].slice(0, 24), long_tasks: p.l.filter(x => x[0] >= t0).map(x => ({ at: x[0] - t0, ms: x[1] })).slice(0, 10) };
    } catch { return {}; }
  }
  async develop(v, film, t0, dir, mark) {
    const none = { save: { film: null }, measured: { changed: false }, strip: null, words: 'Nothing you could see changed.' };
    if (film.length < 2) return none;
    const lab = await this.lab(), before = film.filter(f => f.t <= t0 + 4).at(-1) || film[0], run = [before, ...film.filter(f => f.t > before.t)];
    // A long clip is thinned evenly; four seconds at full rate is plenty to judge a movement.
    const every = Math.max(1, Math.ceil(run.length / 260)), F = run.filter((_, i) => i % every === 0 || i === run.length - 1);
    await lab.evaluate(s => start(s), before.b);
    let u = [1, 1, 0, 0], tot = 0; for (const f of F.slice(1)) { const d = await lab.evaluate(s => next(s), f.b); f.d = d.step.sum; f.area = d.step.area; f.all = d.all; tot += f.d; if (d.step.box) u = [Math.min(u[0], d.step.box[0]), Math.min(u[1], d.step.box[1]), Math.max(u[2], d.step.box[2]), Math.max(u[3], d.step.box[3])]; }
    const mv = F.slice(1).filter(f => f.area > .0004); if (!mv.length) return none;
    const a = mv[0], z = mv.at(-1), first = Math.max(0, a.t - t0), len = z.t - a.t;
    let big = mv[0]; for (const f of mv) if (f.d > big.d) big = f;
    // Longest stillness inside the change: a movement that stops and starts again.
    let hang = 0, hangAt = 0; for (let i = 1; i < mv.length; i++) if (mv[i].t - mv[i - 1].t > hang) { hang = mv[i].t - mv[i - 1].t; hangAt = mv[i - 1].t - t0; }
    // Pick stills by how much had changed, so the strip spends its frames where things move.
    let acc = 0; const cum = mv.map(f => (acc += f.d)); const pick = [before]; for (let i = 0; i < 7; i++) { const q = i / 6, byChange = mv[Math.max(0, cum.findIndex(c => c >= q * acc - 1e-12))], T = a.t + q * len, byTime = mv.reduce((m, f) => Math.abs(f.t - T) < Math.abs(m.t - T) ? f : m); pick.push(i % 2 ? byTime : byChange); }
    const S = [...new Set([...pick, z])].sort((x, y) => x.t - y.t).slice(-8);
    const box = frame(u, v.w / v.h), rel = f => f === before ? 'before' : secs(Math.max(0, f.t - t0));
    const strip = S.length < 3 && first < 350 && len < 60 ? null : await this.lay(S.map(f => ({ b: f.b, t: rel(f) })), box, mark && [mark[0] / v.w, mark[1] / v.h], v);
    const fd = path.join(dir, 'film'); fs.mkdirSync(fd); const keepN = 72, st = Math.max(1, Math.ceil(F.length / keepN)), kept = F.filter((f, i) => i % st === 0 || S.includes(f));
    const list = kept.map((f, i) => { const n = String(i).padStart(3, '0') + '.jpg'; fs.writeFileSync(path.join(fd, n), Buffer.from(f.b, 'base64')); return { f: n, t: f === before ? 0 : Math.max(0, Math.round(f.t - t0)) }; });
    if (strip) fs.writeFileSync(path.join(dir, 'strip.jpg'), Buffer.from(strip, 'base64'));
    // The answer is when the screen starts to look like what it ends up as, and stays that way. A flash that fades again isn't it.
    const endAs = z.all.sum; let run0 = 0, main = mv.find(f => (run0 += f.d) >= tot * .2) || a; if (endAs > .002) { let i = F.indexOf(z); while (i > 1 && F[i - 1].all.sum >= endAs * .25) i--; main = F[i]; }
    const late = main.t - a.t, small = late > 300;
    const cut = big.d / tot > .7 && big.area > .02, stop = !small && hang > 450 && mv.length > 4;
    const words = (small ? `Something small stirred ${wait(first)}, but what you were waiting for came ${wait(main.t - t0)}. ` : `Something changed ${wait(first)}. `) + (z.t - main.t < 60 ? (big.area > .25 ? 'The whole screen switched at once.' : 'It switched at once.') : cut ? 'Most of it switched in one go.' : `It kept moving for ${len < 350 ? 'a moment' : len < 900 ? 'under a second' : 'about ' + Math.round(len / 500) / 2 + ' seconds'}.`) + (stop ? ' Partway through, everything stood still for a bit.' : '');
    return { save: { film: list, box, strip: !!strip }, strip, words, measured: { changed: true, first_change_ms: Math.round(first), real_answer_ms: Math.max(0, Math.round(main.t - t0)), moving_ms: Math.round(len), painted_frames: mv.length * every, share_in_one_frame: +(big.d / tot).toFixed(2), one_frame_switch: cut, longest_still_ms: Math.round(hang), still_at_ms: Math.round(hangAt), biggest_area_changed: +Math.max(...mv.map(f => f.all.area)).toFixed(3) } };
  }
  async lay(shots, box, mark, v) {
    const ar = (box[2] - box[0]) * v.w / ((box[3] - box[1]) * v.h), n = shots.length, cols = Math.min(n, ar < .75 ? 8 : ar < 1.3 ? 4 : ar < 3.2 ? 4 : 2);
    return (await this.lab()).evaluate(o => strip(o), { shots, box, cols, cell: Math.floor((cols === 8 ? 1560 : cols === 2 ? 1400 : 1520) / cols), mark });
  }
  write(v) { fs.writeFileSync(path.join(v.dir, 'journal.json'), JSON.stringify(v.j, null, 1)); }

  /* ---------- for the visitor: pictures in, hands out ---------- */
  async see(v, b, spot) {
    if (v.eyes !== 'skims') return b;
    const S = spot || [.5, .3], phone = v.h > v.w; (v.j.looked ||= []).push([v.n, +S[0].toFixed(2), +S[1].toFixed(2)]);
    return (await this.lab()).evaluate(([b, s, p]) => eyes(b, s, p), [b, [[S[0], S[1], phone ? .62 : .27, phone ? .2 : .3]], 2.3 * v.k]);
  }
  async back(v, s, extra = '') {
    const b = s.box, small = b && (b[2] - b[0]) * (b[3] - b[1]) < .5, spot = small ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : s.film && s.kind !== 'scroll' ? [.5, .3] : s.hit ? [s.hit[0] / v.w, s.hit[1] / v.h] : [.5, .5];
    if (v.interrupt_at && v.n >= v.interrupt_at) { v.interrupt_at = 0; s.interrupted = true; this.write(v); extra += '\nYour phone rang just then, and you dealt with it for ten minutes. You look back at this screen. You only half remember what you were doing here; go by what the screen tells you, not by what you knew before.'; }
    const now = await this.see(v, s.after, spot);
    const text = [s.held || s.error && `That did not work: ${s.error}`, s.held ? '' : s.words, ...(s.told || []), extra, `Picture ${s.strip ? '1 is the film of what just happened, read left to right, top to bottom. Picture 2' : '1'} is the screen now, ${v.w * v.k} by ${v.h * v.k}.${v.eyes === 'skims' ? ' It is sharp where your eyes landed and soft where you have not looked yet. The softness is your eyes, not the product. Use look_closer to read something there.' : ''}`].filter(Boolean).join('\n');
    return { text, images: [s.strip, now].filter(Boolean) };
  }
  mind(v, { thinking, expect, reaction, sure, nearly }) {
    if (v.id.startsWith('closer-look')) return { closer: true, thinking: String(thinking || ''), expect: String(expect || '') };
    if (v.over > 1) throw new Say('You have run out of patience and you know it. Leave now, and say how it was.');
    if (!thinking || String(thinking).trim().length < 4) throw new Say('Say what is going through your head first (thinking), then act.');
    const last = v.j.steps.at(-1); if (last && last.kind !== 'arrive' && !reaction && !last.reaction) throw new Say('First, what did you make of what just happened? Put it in reaction. "Fine" will do if it was fine.');
    if (!['sure', 'guessing', 'lost'].includes(sure)) throw new Say('How sure are you about this? Set sure to: sure, guessing or lost.');
    if (reaction && last) last.reaction = String(reaction); if (v.left_in_them <= 0) v.over++;
    return { thinking: String(thinking), expect: String(expect || ''), sure, ...(nearly ? { nearly: String(nearly) } : {}) };
  }
  async mutter({ visitor, say }) { const v = this.get(visitor); if (v.left) throw new Say('You have left.'); (v.j.steps.at(-1).muttered ||= []).push(String(say)); this.write(v); return { text: 'Mm.' }; }
  async look_closer({ visitor, x, y, say }) { const v = this.get(visitor); if (v.left) throw new Say('This person has already left.'); const [a, b] = this.at(v, x, y); if (say) (v.j.steps.at(-1).muttered ||= []).push(String(say)); const img = await this.see(v, await this.shot(v), [a / v.w, b / v.h]); this.write(v); return { text: `Your eyes moved. The screen is ${v.w * v.k} by ${v.h * v.k}.`, images: [img] }; }
  async glance({ visitor }) {
    const v = this.get(visitor); if (v.left) throw new Say('This person has already left.'); const b = await this.shot(v), s = await (await this.lab()).evaluate(([b, w]) => small(b, w), [b, v.k > 1 ? 230 : 460]);
    v.glanced = true; return { text: 'This is about two seconds of looking, so only the big things register. Say what you make of it with first_impression before you look properly.', images: [s] };
  }
  async first_impression({ visitor, what_is_it, for_me, feels_like, gut }) { const v = this.get(visitor); v.j.first = { what_is_it, for_me, feels_like, gut }; const b = await this.see(v, await this.shot(v)); this.write(v); return { text: `Now you look properly. The screen is ${v.w * v.k} by ${v.h * v.k}.${v.eyes === 'skims' ? ' It is sharp where your eyes are and soft where you have not looked. The softness is your eyes, not the product. Use look_closer to move them.' : ''}`, images: [b] }; }
  async look({ visitor }) { const v = this.get(visitor); if (v.left) throw new Say('This person has already left.'); return { text: `The screen now, ${v.w * v.k} by ${v.h * v.k}.`, images: [await this.see(v, await this.shot(v), v.j.looked?.at(-1)?.slice(1))] }; }
  at(v, x, y) { x = +x; y = +y; if (!(x >= 0 && y >= 0 && x <= v.w * v.k && y <= v.h * v.k)) throw new Say(`Point inside the picture: across 0 to ${v.w * v.k}, down 0 to ${v.h * v.k}.`); return [x / v.k, y / v.k]; }
  async stopHere(v, x, y) {
    const t = await v.page.evaluate(([x, y]) => { let e = x == null ? document.activeElement : document.elementFromPoint(x, y); while (e?.shadowRoot) { const n = x == null ? e.shadowRoot.activeElement : e.shadowRoot.elementFromPoint(x, y); if (!n || n === e) break; e = n; } if (x == null) { const f = e?.form || e?.closest?.('form'); const b = f?.querySelector('button:not([type=button]),input[type=submit]'); return b ? (b.innerText || b.value || b.getAttribute('aria-label') || '') : ''; } const c = e?.closest?.('button,a,[role=button],input[type=submit],input[type=button],[role=menuitem]'); return c ? (c.innerText || c.value || c.getAttribute('aria-label') || '').slice(0, 80) : ''; }, [x ?? null, y ?? null]).catch(() => '');
    const l = t.trim().replace(/\s+/g, ' ').toLowerCase(); if (!l) return;
    if (v.allow.some(a => l.includes(a))) return;
    if (HOLD.test(l) || v.hold.some(a => l.includes(a))) throw new Say(`You were about to press "${t.trim().replace(/\s+/g, ' ')}". It would do something real, so this session stops your hand here. Say whether you would have pressed it, and carry on as if it's not for today.`);
  }
  async click({ visitor, x, y, ...m }) {
    const v = this.get(visitor), note = this.mind(v, m); let [px, py] = this.at(v, x, y), went = '';
    // Real people often take the second-best guess first. A model never does, so the stage does it for them.
    if (note.sure && note.sure !== 'sure' && m.nearly_x != null && Math.random() < v.wander) { const q = this.at(v, m.nearly_x, m.nearly_y); [px, py] = q; went = `You wavered, and your hand went to the other one after all${m.nearly ? ' (' + m.nearly + ')' : ''}.`; note.wandered = true; }
    if (v.hand === 'hurried') { const g = () => (Math.random() + Math.random() + Math.random() - 1.5) * (v.k > 1 ? 11 : 7), hit = (x, y) => v.page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y)?.closest('button,a,input,select,textarea,label,[role=button]'); return e ? (window.__ids ||= new WeakMap, __ids.has(e) || __ids.set(e, Math.random()), __ids.get(e)) : 0; }, [x, y]).catch(() => 0); const was = await hit(px, py); px = Math.max(1, Math.min(v.w - 2, px + g())); py = Math.max(1, Math.min(v.h - 2, py + g())); if (was && was !== await hit(px, py)) note.slipped = true; }
    const s = await this.act(v, { kind: 'click', at: [x, y], ...note }, async () => {
      if (went) v.notes.push(went); await this.stopHere(v, px, py); await v.page.mouse.move(px, py, { steps: 4 }); await sleep(60);
      const sel = await v.page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y)?.closest('select'); return e && !e.disabled ? [...e.options].map(o => o.text.trim()) : null; }, [px, py]).catch(() => null);
      if (sel) { v.sel = [px, py]; v.notes.push('A list dropped down: ' + sel.slice(0, 40).join(' / ') + '. To pick one, type its words.'); return; }
      v.sel = null; await sleep(180); v.pressed = Date.now(); v.k > 1 ? await v.page.touchscreen.tap(px, py) : await v.page.mouse.click(px, py, { delay: 70 });
    }, { mark: [px, py] }); s.hit = [px, py]; return this.back(v, s);
  }
  async type({ visitor, text, enter = false, ...m }) {
    const v = this.get(visitor), note = this.mind(v, m);
    const s = await this.act(v, { kind: 'type', text, enter, ...note }, async () => {
      if (v.sel) { const [x, y] = v.sel; v.sel = null; const ok = await v.page.evaluate(([x, y, t]) => { const e = document.elementFromPoint(x, y)?.closest('select'); const o = e && [...e.options].find(o => o.text.trim().toLowerCase() === t.trim().toLowerCase()) || e && [...e.options].find(o => o.text.toLowerCase().includes(t.trim().toLowerCase())); if (!o) return false; e.value = o.value; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [x, y, text]); if (!ok) throw new Say('Nothing in that list matches.'); return; }
      const f = await v.page.evaluate(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return { t: e?.tagName, p: e?.type === 'password', c: /^cc-|card/.test(e?.autocomplete || '') }; });
      if (f.p) throw new Say('That box wants a password. You do not type passwords here. If you cannot get further without one, that is as far as you get today.');
      if (f.c) throw new Say('That box wants a payment card. You do not type one here. Say how you feel about being asked now.');
      if (f.t === 'BODY') v.notes.push('Nothing was ready to be typed in, so the letters went nowhere. Click a box first.');
      await v.page.keyboard.type(String(text), { delay: 45 }); if (enter) { await this.stopHere(v); v.pressed = Date.now(); await v.page.keyboard.press('Enter'); }
    }); return this.back(v, s);
  }
  async press({ visitor, key, ...m }) { const v = this.get(visitor), note = this.mind(v, m); const s = await this.act(v, { kind: 'press', key, ...note }, async () => { if (/^(enter|return| |space)$/i.test(key)) await this.stopHere(v); await v.page.keyboard.press(key); }); return this.back(v, s); }
  async scroll({ visitor, down = 500, x, y, ...m }) { const v = this.get(visitor), note = this.mind(v, m), p = this.at(v, x ?? v.w * v.k / 2, y ?? v.h * v.k / 2), n = 8; const s = await this.act(v, { kind: 'scroll', down, ...note }, async () => { await v.page.mouse.move(...p); for (let i = 0; i < n; i++) { await v.page.mouse.wheel(0, down / v.k / n); await sleep(28); } }, { min: 350, quiet: 400, patient: false }); s.strip = null; return this.back(v, s); }
  async hover({ visitor, x, y, ...m }) { const v = this.get(visitor), note = this.mind(v, m), p = this.at(v, x, y); const s = await this.act(v, { kind: 'hover', at: [x, y], ...note }, () => v.page.mouse.move(...p, { steps: 8 }), { mark: p, patient: false }); return this.back(v, s); }
  async drag({ visitor, x, y, to_x, to_y, ...m }) { const v = this.get(visitor), note = this.mind(v, m), a = this.at(v, x, y), b = this.at(v, to_x, to_y); const s = await this.act(v, { kind: 'drag', at: [x, y], to: [to_x, to_y], ...note }, async () => { await v.page.mouse.move(...a, { steps: 4 }); await v.page.mouse.down(); for (let i = 1; i <= 24; i++) { await v.page.mouse.move(a[0] + (b[0] - a[0]) * i / 24, a[1] + (b[1] - a[1]) * i / 24); await sleep(18); } await v.page.mouse.up(); }, { mark: a }); return this.back(v, s); }
  async wait({ visitor, seconds = 3, ...m }) { const v = this.get(visitor), note = this.mind(v, m), ms = Math.min(20, Math.max(1, +seconds)) * 1000; const s = await this.act(v, { kind: 'wait', seconds, ...note }, () => sleep(ms), { min: 100, max: 1500, patient: false }); return this.back(v, s, `You sat there for ${Math.round(ms / 1000)} seconds.`); }
  async go_back({ visitor, ...m }) { const v = this.get(visitor), note = this.mind(v, m); const s = await this.act(v, { kind: 'go_back', ...note }, async () => { const r = await v.page.goBack({ timeout: 8000, waitUntil: 'commit' }).catch(() => null); if (!r) v.notes.push('Back did nothing you could see.'); }); return this.back(v, s); }
  async leave({ visitor, reaction, ...exit }) { const v = this.get(visitor); if (reaction) v.j.steps.at(-1).reaction = String(reaction); for (const k of ['did_it', 'why_leaving', 'how_it_felt', 'tell_a_friend']) if (!exit[k]) throw new Say(`Before you go, answer ${k} in your own words.`); v.j.exit = exit; v.j.ended = new Date().toISOString(); v.left = true; this.write(v); await v.ctx.close().catch(() => {}); return { text: 'You closed the tab. Done. Finish with a short message in your own voice; no summary for a product team.' }; }
  async see_pair({ pair }) { const p = this.pairs?.[pair]; if (!p) throw new Say('No such pair.'); return { text: `The same moment, two ways. ONE is on top, TWO is underneath. Each reads left to right.\n${p.moment}`, images: [p.img] }; }
  async pick_one({ pair, visitor, pick, why }) { const p = this.pairs?.[pair]; if (!p) throw new Say('No such pair.'); if (!/^(one|two|neither)$/i.test(pick)) throw new Say('Pick one, two or neither.'); p.votes.push({ who: visitor, pick: pick.toLowerCase(), chose: p.key[pick.toLowerCase()] || 'neither', why }); fs.writeFileSync(p.file, JSON.stringify({ id: pair, moment: p.moment, key: p.key, votes: p.votes }, null, 1)); return { text: 'Noted.' }; }

  /* ---------- for whoever runs the test: closer looks ---------- */
  async probe({ visitor, kind = 'change_of_mind', x, y, then_x, then_y, after_ms = 140, thinking = 'probe' }) {
    const v = this.get(visitor), p = this.at(v, x, y), q = then_x == null ? p : this.at(v, then_x, then_y);
    if (!['change_of_mind', 'hold_down'].includes(kind)) throw new Say('Kind is change_of_mind or hold_down.');
    const s = await this.act(v, { kind: 'probe:' + kind, at: [x, y], thinking }, async () => { await this.stopHere(v, ...p); await this.stopHere(v, ...q); await v.page.mouse.move(...p); await sleep(200); v.pressed = Date.now(); if (kind === 'hold_down') { await v.page.mouse.down(); await sleep(700); await v.page.mouse.move(2, 2); await v.page.mouse.up(); } else { await v.page.mouse.click(...p); await sleep(after_ms); await v.page.mouse.click(...q); } }, { mark: p });
    const r = this.back(v, s); r.text += '\nMeasured: ' + JSON.stringify(s.measured); return r;
  }
  journalOf(person, run) { const live = this.visits.get(slug(person)); const f = live ? path.join(live.dir, 'journal.json') : path.resolve(run || 'first-time-users-run', slug(person), 'journal.json'); if (!fs.existsSync(f)) throw new Say(`No journal for ${person} in ${path.dirname(path.dirname(f))}.`); return { dir: path.dirname(f), j: JSON.parse(fs.readFileSync(f, 'utf8')) }; }
  stills({ visitor, run, step, from_ms = 0, to_ms = 1e9, frames = 8, box }) {
    const { dir, j } = this.journalOf(visitor, run), s = j.steps.find(s => s.n === +step); if (!s?.film) throw new Say('That step has no film. Nothing moved, or it was a still look.');
    let F = s.film.filter(f => f.t >= from_ms && f.t <= to_ms); if (!F.length) throw new Say(`Nothing was painted between ${from_ms} and ${to_ms} ms.`); const n = Math.min(16, Math.max(2, frames)); if (F.length > n) F = Array.from({ length: n }, (_, i) => F[Math.round(i * (F.length - 1) / (n - 1))]);
    const [pw, ph] = j.picture; return { s, j, shots: F.map(f => ({ t: secs(f.t), b: fs.readFileSync(path.join(dir, 'step-' + String(s.n).padStart(2, '0'), 'film', f.f)).toString('base64') })), box: box ? frame([box[0] / pw, box[1] / ph, box[2] / pw, box[3] / ph], pw / ph) : s.box, v: { w: pw, h: ph } };
  }
  async ready() { if (!this.browser?.isConnected()) { this.browser = await launch(false); this.dark = null; } }
  async film(a) { await this.ready(); const o = this.stills(a); return { text: `Step ${o.s.n}, ${o.s.kind}. Measured: ${JSON.stringify(o.s.measured)}`, images: [await this.lay(o.shots, o.box, null, o.v)] }; }
  async pair({ run, a, b, moment }) {
    await this.ready(); const p = this.stills({ run, frames: 8, ...a }), q = this.stills({ run, frames: 8, ...b }); const box = [0, 1].map(i => Math.min(p.box[i], q.box[i])).concat([2, 3].map(i => Math.max(p.box[i], q.box[i]))); const A = await this.lay(p.shots, box, null, p.v), B = await this.lay(q.shots, box, null, q.v), sig = JSON.stringify([a, b]), was = (this.order ||= new Map()).get(sig), flip = was == null ? Math.random() < .5 : !was, id = (this.order.set(sig, flip), 0) || 'pair-' + Math.random().toString(36).slice(2, 7);
    const img = await (await this.lab()).evaluate(([p, q]) => side(p, q), flip ? [B, A] : [A, B]); const dir = path.resolve(run || 'first-time-users-run', 'pairs'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, id + '.jpg'), Buffer.from(img, 'base64'));
    (this.pairs ||= {})[id] = { img, moment: moment || '', key: flip ? { one: 'b', two: 'a' } : { one: 'a', two: 'b' }, votes: [], file: path.join(dir, id + '.json') }; return { text: `Made ${id}. Which is which stays hidden until people have picked; then read ${path.join(dir, id + '.json')}.` };
  }
  async journal({ visitor, run }) {
    const { dir, j } = this.journalOf(visitor, run); const q = s => s ? `"${s}"` : '-';
    return { text: [`${j.visitor}, ${j.device}${j.control ? ', CONTROL (feel removed)' : ''}. This machine at rest: ${j.machine_frame_ms} ms a frame.`, 'First impression: ' + JSON.stringify(j.first), ...j.steps.map(s => `\n#${s.n} ${s.kind}${s.at ? ' at ' + s.at : ''}${s.text ? ' ' + q(s.text) : ''} on ${s.page}\n  thinking: ${q(s.thinking)}\n  expected: ${q(s.expect)}${s.sure ? '\n  how sure: ' + s.sure + (s.nearly ? ', nearly went for ' + s.nearly : '') + (s.wandered ? ' AND WENT THERE' : '') + (s.slipped ? ' (finger slipped off the target)' : '') : ''}${s.reaction ? '\n  afterwards: ' + q(s.reaction) : ''}${s.muttered ? '\n  muttered: ' + s.muttered.map(q).join(' ') : ''}${s.held ? '\n  stopped: ' + s.held : ''}${s.told?.length ? '\n  told: ' + s.told.join(' ') : ''}\n  measured: ${JSON.stringify(s.measured)}`), '\nExit: ' + JSON.stringify(j.exit, null, 1), j.errors ? 'Page errors: ' + JSON.stringify(j.errors.slice(0, 20)) : '', 'Files: ' + dir].join('\n') };
  }
  async signin({ name, url }) {
    if (!name || !url) throw new Say('Give the sign-in a name and the url of the sign-in page.'); let b; try { b = await launch(true); } catch { throw new Say('A window could not be opened here, so nobody can sign in by hand on this machine. Run this on a computer with a screen, or test the signed-out parts.'); }
    const c = await b.newContext({ viewport: null }), p = await c.newPage(); await p.goto(url); const f = path.join(HOME, 'signins', slug(name) + '.json'); fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); const end = Date.now() + 10 * 60e3; let st = null;
    while (Date.now() < end && b.isConnected() && c.pages().length) { try { st = await c.storageState(); } catch { break; } await sleep(700); } await b.close().catch(() => {});
    if (!st) throw new Say('Nothing was saved.'); fs.writeFileSync(f, JSON.stringify(st), { mode: 0o600 }); return { text: `Saved the sign-in "${name}" on this computer. Use signed_in: "${name}" when opening a visit. Delete ${f} to forget it.` };
  }
  async shut(name) { const v = this.visits.get(slug(name)); if (v) { this.visits.delete(slug(name)); await v.ctx.close().catch(() => {}); } }
  async close({ visitor } = {}) { if (visitor) { await this.shut(visitor); return { text: 'Closed.' }; } for (const k of [...this.visits.keys()]) await this.shut(k); await this.browser?.close().catch(() => {}); this.browser = null; return { text: 'Everyone has gone home.' }; }
  async dialogue({ run }) { const { transcript } = await import('./dialogue.mjs'); return { text: transcript(run) }; }
  async sort(a) { const { sort } = await import('./dialogue.mjs'); try { return { text: sort(a) }; } catch (e) { throw e.plain ? new Say(e.message) : e instanceof SyntaxError ? new Say('That file is not valid JSON: ' + e.message) : e; } }
  async report(a) { await this.ready(); const { build } = await import('./report.mjs'), lab = await this.lab(); try { return { text: await build({ ...a, shrink: (b, box, w) => lab.evaluate(([b, x, w]) => crop(b, x, w), [b, box, w]) }) }; } catch (e) { throw e.plain ? new Say(e.message) : e instanceof SyntaxError ? new Say('findings.json is not valid JSON: ' + e.message) : e.code === 'ENOENT' ? new Say('File not found: ' + e.path) : e; } }
  async context_load(a) { const { loadContext } = await import('./context.mjs'); try { return loadContext(a); } catch (e) { throw e.plain ? new Say(e.message) : e; } }
  async context_save(a) { const { saveContext } = await import('./context.mjs'); try { return saveContext(a); } catch (e) { throw e.plain ? new Say(e.message) : e; } }
  async context_new_run(a) { const { newRun } = await import('./context.mjs'); try { return newRun(a); } catch (e) { throw e.plain ? new Say(e.message) : e; } }
  async setup() { return { text: setup() }; }
}
// Crop to what changed, with room around it, never thinner than a third of the screen.
function frame([x0, y0, x1, y1], ar) { const p = .03, g = (a, b, m) => { a = Math.max(0, a - p); b = Math.min(1, b + p); if (b - a < m) { const c = (a + b) / 2; a = Math.max(0, Math.min(1 - m, c - m / 2)); b = a + m; } return [a, b]; }; let [a, b] = g(x0, x1, .34), [c, d] = g(y0, y1, .3); return [a, c, b, d]; }

/* ---------- the list of tools ---------- */
const S = d => ({ type: 'string', description: d }), N = d => ({ type: 'number', description: d }), B = d => ({ type: 'boolean', description: d }), A = d => ({ type: 'array', items: { type: 'string' }, description: d });
const who = { visitor: S('Your visitor name, as you were given it') }, mind = { reaction: S('What you made of what just happened. "Fine" is a real answer'), thinking: S('What is going through your head right now, in your own voice, before you do this'), expect: S('What you think will happen'), sure: S('sure, guessing or lost. Guessing if anything else on the screen looked nearly as likely'), nearly: S('What else you nearly went for, if anything') }, side2 = { nearly_x: N('Where that other thing is, across'), nearly_y: N('Where that other thing is, down') };
const T = (name, description, properties, required = [], side = 'run') => ({ name, side, description, inputSchema: { type: 'object', properties, required } });
export const TOOLS = [
  T('glance', 'The first two seconds: a small, quick picture where only the big things register. Do this once, when you arrive.', who, ['visitor'], 'visitor'),
  T('first_impression', 'Say what you made of the glance. Then you get to look properly.', { ...who, what_is_it: S('What do you think this is?'), for_me: S('Is it for someone like you? Why?'), feels_like: S('What place, shop, person or object does it remind you of?'), gut: S('Your gut reaction, honestly') }, ['visitor', 'what_is_it', 'for_me', 'feels_like', 'gut'], 'visitor'),
  T('look', 'Look at the screen as it is now.', who, ['visitor'], 'visitor'),
  T('click', 'Click or tap a spot in the picture. You get a film strip of what happened, then the screen now.', { ...who, x: N('Pixels across, from the left of the picture'), y: N('Pixels down, from the top'), ...mind, ...side2 }, ['visitor', 'x', 'y', 'thinking', 'expect', 'sure'], 'visitor'),
  T('type', 'Type into whatever box you last clicked.', { ...who, text: S('What you type'), enter: B('Press Enter at the end'), ...mind }, ['visitor', 'text', 'thinking', 'expect', 'sure'], 'visitor'),
  T('press', 'Press one key, such as Enter, Escape, Tab or ArrowDown.', { ...who, key: S('The key'), ...mind }, ['visitor', 'key', 'thinking', 'expect', 'sure'], 'visitor'),
  T('scroll', 'Scroll. A positive number goes down.', { ...who, down: N('How far, in picture pixels'), x: N('Where the pointer is, if it matters'), y: N('Where the pointer is, if it matters'), ...mind }, ['visitor', 'down', 'thinking', 'sure'], 'visitor'),
  T('hover', 'Rest the pointer on something without clicking.', { ...who, x: N('Across'), y: N('Down'), ...mind }, ['visitor', 'x', 'y', 'thinking', 'sure'], 'visitor'),
  T('drag', 'Press, move and let go.', { ...who, x: N('From, across'), y: N('From, down'), to_x: N('To, across'), to_y: N('To, down'), ...mind }, ['visitor', 'x', 'y', 'to_x', 'to_y', 'thinking', 'expect', 'sure'], 'visitor'),
  T('look_closer', 'Move your eyes to a spot and read what is there.', { ...who, x: N('Across'), y: N('Down'), say: S('What you mutter, if anything') }, ['visitor', 'x', 'y'], 'visitor'),
  T('mutter', 'Say something out loud without doing anything: a doubt, a laugh, a memory, a complaint.', { ...who, say: S('What you say') }, ['visitor', 'say'], 'visitor'),
  T('wait', 'Sit and wait.', { ...who, seconds: N('1 to 20'), ...mind }, ['visitor', 'seconds', 'thinking', 'sure'], 'visitor'),
  T('go_back', 'Press the back button.', { ...who, ...mind }, ['visitor', 'thinking', 'expect', 'sure'], 'visitor'),
  T('leave', 'Close the tab. Do this when you are done, or when you would really have given up.', { ...who, reaction: S('What you made of the last thing that happened'), did_it: S('Did you get done what you came for?'), why_leaving: S('Why are you leaving now?'), nearly_quit: S('When did you come closest to giving up?'), how_it_felt: S('How did it feel to use? Not what it does: what it was like'), best_moment: S('A moment you liked, and why, or none'), worst_moment: S('A moment that bothered you, and why, or none'), three_words: S('Three words for its character'), trust: S('Would you trust it with something that matters to you? Why?'), tell_a_friend: S('What would you say to a friend about it?'), come_back: S('Would you come back? Be honest') }, ['visitor', 'did_it', 'why_leaving', 'how_it_felt', 'three_words', 'trust', 'tell_a_friend', 'come_back'], 'visitor'),
  T('see_pair', 'See the same moment done two ways.', { pair: S('The pair you were given') }, ['pair'], 'visitor'),
  T('pick_one', 'Say which of the two you would rather live with.', { pair: S('The pair'), ...who, pick: S('one, two or neither'), why: S('Why, in your own words') }, ['pair', 'visitor', 'pick', 'why'], 'visitor'),
  T('setup', 'Install the browser driver if it is missing.', {}),
  T('open', 'Put a visitor in front of a product. For whoever runs the test, never for a visitor.', { visitor: S('Name'), url: S('Where they land'), run: S('Folder for this run, absolute path'), device: S('desktop, laptop, wide, tablet or phone'), dark: B('Their computer is set to dark'), less_motion: B('Their computer asks for less motion'), slow_network: B('A poor connection'), dull: B('The control: strips the feel out, to check the panel notices'), signed_in: S('A saved sign-in to use'), eyes: S('skims (default: sharp only where they look) or sharp'), hand: S('steady or hurried (misses small targets now and then)'), patience: N('How many annoyances before they go, 1 to 6'), wander: N('0 to 1: how often they take their second guess when unsure. Default 0.35'), interrupt_at: N('Step at which their phone rings and they lose the thread'), hold: A('More button words that must not be pressed'), allow: A('Button words the owner said may be pressed'), hosts: A('Other sites they may go on to'), label: S('Which version this is, when comparing') }, ['visitor', 'url', 'run']),
  T('journal', "Read a visitor's whole session: thoughts, expectations, measurements, exit answers.", { visitor: S('Name'), run: S('Run folder') }, ['visitor']),
  T('film', 'Look closely at a stretch of film from one step.', { visitor: S('Name'), run: S('Run folder'), step: N('Step number'), from_ms: N('From'), to_ms: N('To'), frames: N('2 to 16'), box: { type: 'array', items: { type: 'number' }, description: 'Crop, in picture pixels: left, top, right, bottom' } }, ['visitor', 'step']),
  T('probe', 'Test how something behaves in the hand. change_of_mind clicks, then clicks again (or elsewhere) mid-movement. hold_down presses, holds, slides off and lets go.', { visitor: S('Name'), kind: S('change_of_mind or hold_down'), x: N('Across'), y: N('Down'), then_x: N('Second click, across'), then_y: N('Second click, down'), after_ms: N('Gap before the second click') }, ['visitor', 'x', 'y']),
  T('pair', 'Set two filmed moments side by side in a hidden random order.', { run: S('Run folder'), moment: S('What the person was doing, with no hint which is new'), a: { type: 'object', description: 'visitor and step' }, b: { type: 'object', description: 'visitor and step' } }, ['a', 'b', 'moment']),
  T('dialogue', 'Everything everyone said, in order, numbered, ready to be sorted.', { run: S('Run folder') }, ['run']),
  T('sort', 'Hand in a sorting of the dialogue. Checks that every remark is covered. A second sorting by someone else measures how far they agree.', { run: S('Run folder'), by: S('Who sorted it, such as listener-1'), file: S('Path to the JSON file') }, ['run', 'by', 'file']),
  T('report', 'Build the report page from findings. Refuses quotes nobody said and film that does not exist.', { run: S('Run folder'), findings: S('Path to findings.json') }, ['run', 'findings']),
  T('signin', 'Open a window so the owner can sign in by hand, and keep that sign-in for later visits. They close the window when done.', { name: S('A name for it'), url: S('The sign-in page') }, ['name', 'url']),
  T('close', 'End one visit, or all of them.', { visitor: S('Name, or leave out for all') }),
  T('context_load', 'Load shared persistent context across projects and hosts (Claude and Antigravity): matched product profile, notes, reusable casts, prior runs, shared track record and saved sign-ins. For whoever runs the test, never for a visitor.', { product: S('Product name or slug'), url: S('Product URL to match against saved products'), workspace: S('Current project directory path (absolute) to match products and detect local cast or track-record files'), cast: S('Specific cast name to read (defaults to product cast or "default")') }),
  T('context_save', 'Save casts, product profiles, house words, durable notes or real-user track-record entries into shared persistent storage (~/.first-time-users/context) shared across all projects, Claude and Antigravity. For whoever runs the test, never for a visitor.', { product: S('Product name or slug'), name: S('Human-readable product display name'), url: S('Product URL to associate with this product'), workspace: S('Project directory path to associate with this product'), house_words: A('Product feature names, menu labels and coined terms to keep out of visitor briefs'), notes: S('Replace durable product notes markdown'), append_notes: S('Append a dated note (findings summary, fixes verified, open questions) to product notes'), cast_name: S('Cast name to save (e.g. "default" or product slug)'), cast_content: S('Full markdown content of the reusable cast'), default_cast: S('Cast name to set as this product default'), track_record_entry: S('Append one calibration entry to the shared track-record.md'), track_record_content: S('Replace the full shared track-record.md'), source: S('Optional host tag ("claude" or "antigravity"); auto-detected from environment') }),
  T('context_new_run', 'Create a persistent, collision-free run folder inside ~/.first-time-users/context/products/<product>/runs/ so runs, findings and reports persist across projects, Claude and Antigravity. For whoever runs the test, never for a visitor.', { product: S('Product name or slug'), url: S('Starting URL for this run'), workspace: S('Current project directory path'), label: S('Optional short label such as "redesign" or "compare"'), source: S('Optional host tag ("claude" or "antigravity"); auto-detected from environment') }),
];
const queues = new Map();
export async function call(stage, name, args = {}) {
  if (args.nearly_x != null && args.nearly_y == null) delete args.nearly_x;
  if (!TOOLS.some(t => t.name === name)) throw new Say(`There is no tool called ${name}. There are: ${TOOLS.map(t => t.name).join(', ')}`);
  // One thing at a time per person; different people go side by side.
  const k = name.startsWith('context_') ? 'context' : name === 'open' || name === 'close' || name === 'setup' ? '*' : slug(args.visitor || '*'), prev = queues.get(k) || Promise.resolve(), p = prev.catch(() => {}).then(() => stage[name](args)); queues.set(k, p); return p;
}
