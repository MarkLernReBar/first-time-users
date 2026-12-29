// WebAdapter: Playwright + CDP implementation of SurfaceAdapter.
// Supports 60fps screencasts, Web Audio capture, indexedDB storageState, WebAuthn, mutation firewall,
// route fault injection, Virtual Desk filechooser uploads, CDP vision deficiency, touch gestures, and trace capture.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homeDir, legacyHomeDir, safeSlug } from '../migrate.mjs';
import { evaluateMutationPolicy } from '../auth.mjs';
import { matchRouteFault } from '../world.mjs';
import { assertAdapterContract } from './types.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const WEB_SIZES = {
  desktop: [1280, 800, 1],
  laptop: [1280, 720, 1],
  wide: [1512, 900, 1],
  phone: [390, 844, 2],
  tablet: [820, 1100, 1],
};

export const HOLD_RE = /\b(pay|buy|purchase|place (your |my )?order|complete order|checkout now|subscribe|start (my |your |free )*trial|upgrade now|confirm (payment|order|booking)|delete|remove account|close account|deactivate|send (email|message|invite|invites|now|it)|invite|publish|post now|book now|transfer|withdraw)\b/i;

// Telemetry injected inside the page (never exposed to visitors).
// Captures rAF frame gaps, CSS transitions/animations, layout shifts, long tasks, and Web Audio / media playback events.
const PULSE = `(()=>{if(window.__pulse)return;const P=window.__pulse={g:[],s:[],a:[],l:[],au:[]};let p=0;
const f=t=>{if(p)P.g.push([Math.round(performance.timeOrigin+t),+(t-p).toFixed(1)]);p=t;if(P.g.length>2400)P.g.splice(0,1200);requestAnimationFrame(f)};requestAnimationFrame(f);
const now=()=>Math.round(performance.timeOrigin+performance.now()),nm=e=>e&&e.tagName?(e.tagName.toLowerCase()+(e.id?'#'+e.id:typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\\s+/)[0]:'')):'';
addEventListener('transitionrun',e=>{let ms=0;try{ms=Math.max(...getComputedStyle(e.target).transitionDuration.split(',').map(parseFloat))*1000}catch{}P.a.push([now(),nm(e.target),e.propertyName,Math.round(ms)])},true);
addEventListener('animationstart',e=>{let ms=0,n='';try{const c=getComputedStyle(e.target);ms=parseFloat(c.animationDuration)*1000;n=c.animationIterationCount}catch{}P.a.push([now(),nm(e.target),'@'+e.animationName,Math.round(ms),n])},true);
addEventListener('play',e=>{const t=e.target;if(t&&(t.tagName==='AUDIO'||t.tagName==='VIDEO')){P.au.push([now(),t.autoplay?'autoplay':'media_play',nm(t),t.muted?-60:-14]);}},true);
try{const origAC=window.AudioContext||window.webkitAudioContext;if(origAC){const origCreateOsc=origAC.prototype.createOscillator;origAC.prototype.createOscillator=function(){P.au.push([now(),'web_audio','oscillator',-12]);return origCreateOsc.apply(this,arguments);};}}catch{}
try{new PerformanceObserver(l=>{for(const e of l.getEntries())P.s.push([Math.round(performance.timeOrigin+e.startTime),+e.value.toFixed(4),(e.sources||[]).slice(0,3).map(x=>nm(x.node)).filter(Boolean),e.hadRecentInput])}).observe({type:'layout-shift',buffered:true})}catch{}
try{new PerformanceObserver(l=>{for(const e of l.getEntries())P.l.push([Math.round(performance.timeOrigin+e.startTime),Math.round(e.duration)])}).observe({type:'longtask',buffered:true})}catch{}})()`;

// Control visit injection: strips motion & adds periodic 130ms main-thread stutter.
const DULL = `(()=>{const go=()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{transition:none!important;animation-duration:1ms!important;animation-delay:0s!important}';(document.head||document.documentElement).append(s)};document.documentElement?go():addEventListener('DOMContentLoaded',go);setInterval(()=>{const t=performance.now();while(performance.now()-t<130);},230)})()`;

export function findPlaywright() {
  const roots = [
    path.join(homeDir(), 'x.js'),
    path.join(os.homedir(), '.user-stage', 'x.js'),
    path.join(legacyHomeDir(), 'x.js'),
    path.join(process.cwd(), 'x.js'),
    path.join(HERE, 'x.js'),
  ];
  try {
    roots.push(path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), 'x.js'));
  } catch {}
  for (const r of roots) {
    for (const n of ['playwright', 'playwright-core']) {
      try { return createRequire(r)(n); } catch {}
    }
  }
  return null;
}

export function installWebDriver() {
  if (findPlaywright()) return 'Playwright browser driver is already installed.';
  const h = homeDir();
  fs.mkdirSync(h, { recursive: true });
  execFileSync('npm', ['install', '--prefix', h, '--no-audit', '--no-fund', 'playwright-core@1'], { stdio: 'ignore' });
  return `Installed playwright-core into ${h}.`;
}

export async function launchChromium(headed = false) {
  const pw = findPlaywright();
  if (!pw) {
    const err = new Error('The browser driver is missing. Run setup first (installs playwright-core from npm).');
    err.plain = true;
    throw err;
  }
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const base = {
    headless: !headed,
    args: ['--hide-scrollbars=false'],
    ...(proxy ? { proxy: { server: proxy, bypass: 'localhost,127.0.0.1,[::1]' } } : {}),
  };
  let last;
  for (const o of [{}, { channel: 'chrome' }, { channel: 'msedge' }, { channel: 'chromium' }]) {
    try { return await pw.chromium.launch({ ...base, ...o }); } catch (e) { last = e; }
  }
  const err = new Error('No Chrome, Edge or Chromium could be started on this machine.\n' + String(last?.message || '').split('\n')[0]);
  err.plain = true;
  throw err;
}

export function createWebAdapter({ browserProvider }) {
  const state = {
    ctx: null,
    page: null,
    cdp: null,
    nextPage: null,
    film: null,
    lastFrameAt: 0,
    busy: 0,
    notes: [],
    errors: [],
    sel: null,
    w: 1280,
    h: 800,
    k: 1,
    isMobile: false,
    hosts: new Set(),
    origin: null,
    mutationPolicy: 'sandbox_full',
    allowedWriteHosts: [],
    faults: [],
    deskFiles: [],
    hold: [],
    allow: [],
    tracing: false,
    tracePath: null,
  };

  async function wirePage(page) {
    state.page = page;
    state.cdp = await state.ctx.newCDPSession(page);
    await state.cdp.send('Page.enable');
    await state.cdp.send('Network.enable').catch(() => {});

    state.cdp.on('Page.screencastFrame', e => {
      state.cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
      if (state.film) {
        state.film.push({ t: e.metadata.timestamp * 1000, b: e.data });
        state.lastFrameAt = Date.now();
      }
    });

    state.busy = 0;
    const live = new Set();
    const isSlowType = q => ['document', 'fetch', 'xhr', 'script', 'stylesheet'].includes(q.resourceType());
    page.on('request', q => { if (isSlowType(q)) { live.add(q); state.busy = live.size; } });
    for (const ev of ['requestfinished', 'requestfailed']) {
      page.on(ev, q => { live.delete(q); state.busy = live.size; });
    }
    page.on('dialog', d => {
      state.notes.push(`A small box from the browser said: "${d.message()}". You pressed ${d.type() === 'alert' ? 'OK' : 'Cancel'}.`);
      d.type() === 'alert' ? d.accept() : d.dismiss();
    });
    page.on('download', d => state.notes.push(`A file called ${d.suggestedFilename()} started to download.`));
    page.on('filechooser', async fc => {
      const existing = state.deskFiles.filter(f => f.exists);
      if (existing.length) {
        const chosen = existing[0];
        await fc.setFiles(chosen.path).catch(() => {});
        state.notes.push(`It asked for a file, so you picked "${chosen.name}" from your desk.`);
      } else {
        state.notes.push('It asked you to pick a file from your computer. You have none ready.');
      }
    });
    page.on('pageerror', e => state.errors.push({ at: Date.now(), error: String(e.message).slice(0, 300) }));
    page.on('response', r => {
      if (r.status() >= 500) {
        let p = r.url();
        try { p = new URL(r.url()).pathname; } catch {}
        state.errors.push({ at: Date.now(), error: `${r.status()} from ${p}` });
      }
    });

    await page.route('**/*', async r => {
      const q = r.request();
      const url = q.url();
      const method = q.method();

      // 1. Deterministic scenario fault injection.
      const fault = matchRouteFault(state.faults, url, method);
      if (fault) {
        if (fault.delay_ms) await sleep(Number(fault.delay_ms));
        if (fault.status) {
          return r.fulfill({
            status: Number(fault.status),
            contentType: 'application/json',
            body: fault.body || JSON.stringify({ error: `Injected ${fault.status} fault` }),
          });
        }
      }

      // 2. Network mutation firewall (protects logged-in/staging targets & blocks third-party side effects).
      const mutCheck = evaluateMutationPolicy({
        method,
        url,
        policy: state.mutationPolicy,
        originHost: state.origin?.host || '',
        allowedWriteHosts: state.allowedWriteHosts,
      });
      if (!mutCheck.allow) {
        state.notes.push(`Blocked a real write action (${mutCheck.reason}).`);
        return r.abort('blockedbyclient');
      }

      // 3. Cross-origin main-frame navigation confinement (allows declared OAuth/IdP hops in hosts).
      if (!q.isNavigationRequest() || q.frame() !== page.mainFrame()) return r.fallback();
      let u;
      try { u = new URL(url); } catch { return r.fallback(); }
      const base = h => h.split(':')[0].split('.').slice(-2).join('.');
      if (
        !/^https?:/.test(u.protocol) ||
        state.hosts.has(u.host) ||
        [...state.hosts].some(h => base(h) === base(u.host) && !/^\d+$/.test(base(h).split('.')[1] || ''))
      ) {
        return r.fallback();
      }
      state.notes.push(`That link goes to another site, ${u.host}. You stay with this product for now.`);
      return r.abort('aborted');
    });
  }

  const adapter = {
    surface: 'web',

    get page() { return state.page; },
    get cdp() { return state.cdp; },
    get viewport() { return { width: state.w, height: state.h, dpr: state.k, isMobile: state.isMobile }; },
    get busy() { return state.busy; },
    get lastFrameAt() { return state.lastFrameAt; },
    captureFrames() { return state.film || []; },
    get errors() { return state.errors; },
    consumeNotes() { const out = [...state.notes]; state.notes = []; return out; },

    async open(spec = {}) {
      const device = spec.device || 'desktop';
      if (!WEB_SIZES[device]) {
        const err = new Error('Device is one of: ' + Object.keys(WEB_SIZES).join(', '));
        err.plain = true;
        throw err;
      }
      let url = spec.url;
      if (!url) {
        const err = new Error('Web surface requires a url.');
        err.plain = true;
        throw err;
      }
      if (!/^(https?|file):/i.test(url)) url = (/^(localhost|127\.|\[::1\])/.test(url) ? 'http://' : 'https://') + url;

      const [w, h, k] = WEB_SIZES[device];
      state.w = w; state.h = h; state.k = k;
      state.isMobile = device === 'phone';
      state.origin = new URL(url);
      state.hosts = new Set([state.origin.host, ...(spec.hosts || [])]);
      state.mutationPolicy = spec.mutation_policy || (spec.signed_in || spec.auth ? 'tenant_jailed' : 'sandbox_full');
      state.allowedWriteHosts = spec.allowed_write_hosts || [];
      state.faults = (spec.scenario?.faults || []).map(f => ({ ...f }));
      state.deskFiles = spec.desk?.files || [];
      state.hold = (spec.hold || []).map(x => String(x).toLowerCase());
      state.allow = (spec.allow || []).map(x => String(x).toLowerCase());

      const browser = await browserProvider();
      let storageState = spec.resolvedAuth?.storageState || null;
      if (!storageState && spec.memory_snapshot && fs.existsSync(spec.memory_snapshot)) {
        storageState = JSON.parse(fs.readFileSync(spec.memory_snapshot, 'utf8'));
      }

      const ctxOpts = {
        viewport: { width: w, height: h },
        deviceScaleFactor: k,
        isMobile: device === 'phone',
        hasTouch: device === 'phone' || device === 'tablet',
        colorScheme: spec.dark ? 'dark' : 'light',
        reducedMotion: spec.less_motion ? 'reduce' : 'no-preference',
        acceptDownloads: false,
        extraHTTPHeaders: spec.resolvedAuth?.headers || undefined,
        ...(storageState ? { storageState } : {}),
      };
      state.ctx = await browser.newContext(ctxOpts);
      await state.ctx.addInitScript(PULSE);
      if (spec.dull) await state.ctx.addInitScript(DULL);
      if (spec.perception?.zoom_scale && Number(spec.perception.zoom_scale) > 1) {
        const z = Math.min(4, Math.max(1, Number(spec.perception.zoom_scale)));
        await state.ctx.addInitScript(`addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom='${z}';});`);
      }

      if (spec.tracePath) {
        state.tracePath = spec.tracePath;
        await state.ctx.tracing.start({ screenshots: true, snapshots: true }).catch(() => {});
        state.tracing = true;
      }

      state.ctx.on('page', p => { if (state.page && p !== state.page) state.nextPage = p; });
      await wirePage(await state.ctx.newPage());

      if (spec.slow_network) {
        await state.cdp.send('Network.emulateNetworkConditions', {
          offline: false,
          latency: 400,
          downloadThroughput: 50e3,
          uploadThroughput: 25e3,
        });
      }
      if (spec.perception?.cvd && ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia', 'blurredVision'].includes(spec.perception.cvd)) {
        // Only apply CDP CVD natively if severity === 1; partial severities run through linear-RGB Machado in Darkroom.
        if ((spec.perception.cvd_severity ?? 1) >= 0.99) {
          await state.cdp.send('Emulation.setEmulatedVisionDeficiency', { type: spec.perception.cvd }).catch(() => {});
        }
      }
      if (spec.resolvedAuth?.webauthn) {
        await state.cdp.send('WebAuthn.enable').catch(() => {});
        await state.cdp.send('WebAuthn.addVirtualAuthenticator', {
          options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
        }).catch(() => {});
      }

      // Baseline machine frame pacing on blank page.
      await state.page.goto('about:blank');
      await state.page.evaluate(PULSE);
      await sleep(350);
      const machineFrameMs = await state.page.evaluate(() => {
        const g = (window.__pulse?.g || []).map(x => x[1]).sort((a, b) => a - b);
        return g[Math.floor(g.length * 0.95)] || null;
      }).catch(() => null);

      return { url, width: w, height: h, dpr: k, picture: [w * k, h * k], machineFrameMs };
    },

    async navigate(url) {
      let bad = null;
      try {
        const r = await state.page.goto(url, { waitUntil: 'commit', timeout: 45000 });
        if (r && r.status() >= 400) bad = `The site answered with ${r.status()}.`;
      } catch (e) {
        bad = String(e.message).split('\n')[0];
      }
      return { error: bad };
    },

    async checkNewTab() {
      if (state.nextPage && !state.nextPage.isClosed()) {
        const p = state.nextPage;
        state.nextPage = null;
        await wirePage(p);
        await p.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
        await sleep(400);
        state.notes.push('It opened in a new tab, and you are looking at that tab now.');
        return true;
      }
      return false;
    },

    async currentLocation() {
      try { return state.page.url().replace(/[?#].*/, ''); } catch { return ''; }
    },

    async snapshotState(destPath) {
      if (!state.ctx) return;
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      // Playwright >=1.51 supports indexedDB: true for modern SPA tokens!
      try {
        await state.ctx.storageState({ path: destPath, indexedDB: true });
      } catch {
        await state.ctx.storageState({ path: destPath });
      }
    },

    async restoreState(srcPath) {
      // Applied on open() via storageState; runtime cookie merge supported if needed.
      if (!state.ctx || !fs.existsSync(srcPath)) return;
      const st = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
      if (Array.isArray(st.cookies) && st.cookies.length) {
        await state.ctx.addCookies(st.cookies).catch(() => {});
      }
    },

    async startCapture({ fps = 60 } = {}) {
      state.film = [];
      state.lastFrameAt = Date.now();
      const everyNth = fps <= 15 ? 4 : fps <= 30 ? 2 : 1;
      await state.cdp.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 72,
        maxWidth: state.w * state.k,
        maxHeight: state.h * state.k,
        everyNthFrame: everyNth,
      }).catch(() => {});
      for (let i = 0; i < 12 && !state.film.length; i++) await sleep(25);
    },

    async stopCapture() {
      const frames = state.film || [];
      state.film = null;
      await state.cdp.send('Page.stopScreencast').catch(() => {});
      return { frames };
    },

    async screenshot() {
      const buffer = await state.page.screenshot({ type: 'jpeg', quality: 82, animations: 'allow', caret: 'initial', timeout: 20000 });
      return { buffer, width: state.w * state.k, height: state.h * state.k, dpr: state.k };
    },

    async inspectGuard(point) {
      const coords = point ? [point[0], point[1]] : [null, null];
      const info = await state.page.evaluate(([x, y]) => {
        let e = x == null ? document.activeElement : document.elementFromPoint(x, y);
        while (e?.shadowRoot) {
          const n = x == null ? e.shadowRoot.activeElement : e.shadowRoot.elementFromPoint(x, y);
          if (!n || n === e) break;
          e = n;
        }
        const active = document.activeElement;
        const activeInput = /^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName || '') || Boolean(active?.isContentEditable);
        const isPassword = active?.type === 'password' || e?.type === 'password';
        const isPayment = /^cc-|card/.test(active?.autocomplete || '') || /^cc-|card/.test(e?.autocomplete || '');

        let label = '';
        let role = e?.getAttribute?.('role') || e?.tagName?.toLowerCase() || '';
        let rect = { width: 44, height: 44 };
        if (x == null) {
          const f = e?.form || e?.closest?.('form');
          const b = f?.querySelector('button:not([type=button]),input[type=submit]');
          label = b ? (b.innerText || b.value || b.getAttribute('aria-label') || '') : '';
        } else {
          const c = e?.closest?.('button,a,[role=button],input[type=submit],input[type=button],[role=menuitem],input,select,textarea');
          if (c) {
            label = (c.innerText || c.value || c.getAttribute('aria-label') || '').slice(0, 80);
            role = c.getAttribute('role') || c.tagName.toLowerCase();
            const r = c.getBoundingClientRect();
            rect = { width: Math.round(r.width), height: Math.round(r.height) };
          }
        }
        return {
          label: label.trim().replace(/\s+/g, ' '),
          role,
          origin: location.origin,
          isPassword: Boolean(isPassword),
          isPayment: Boolean(isPayment),
          activeInput,
          targetWidth: rect.width,
          targetHeight: rect.height,
        };
      }, coords).catch(() => ({
        label: '', role: '', origin: '', isPassword: false, isPayment: false, activeInput: false, targetWidth: 44, targetHeight: 44,
      }));

      const low = info.label.toLowerCase();
      const explicitlyAllowed = state.allow.some(a => low.includes(a));
      const matchesHold = Boolean(low) && !explicitlyAllowed && (HOLD_RE.test(low) || state.hold.some(a => low.includes(a)));
      // In sandbox_full mode, allow ordinary destructive actions unless explicitly placed in custom `hold`.
      const isDestructive = state.mutationPolicy === 'sandbox_full'
        ? Boolean(low) && !explicitlyAllowed && (state.hold.some(a => low.includes(a)) || HOLD_RE.test(low))
        : matchesHold;

      return { ...info, isDestructive };
    },

    allowLabel(label) {
      if (label) state.allow.push(String(label).toLowerCase());
    },

    async elementSignatureAt(px, py) {
      return state.page.evaluate(([x, y]) => {
        const e = document.elementFromPoint(x, y)?.closest('button,a,input,select,textarea,label,[role=button]');
        if (!e) return 0;
        window.__ids ||= new WeakMap();
        if (!window.__ids.has(e)) window.__ids.set(e, Math.random());
        return window.__ids.get(e);
      }, [px, py]).catch(() => 0);
    },

    async readVisibleTextSample() {
      return state.page.evaluate(() => (document.body?.innerText || '').slice(0, 4000)).catch(() => '');
    },

    async renderEmailHtml(html) {
      const p = await state.ctx.newPage();
      try {
        await p.setContent(html, { waitUntil: 'domcontentloaded' });
        const buf = await p.screenshot({ type: 'jpeg', quality: 82 });
        return buf;
      } finally {
        await p.close().catch(() => {});
      }
    },

    async act(action) {
      let pressedAt = null;
      if (action.kind === 'click') {
        const [px, py] = [action.x, action.y];
        if (action.trajectory?.length > 1) {
          for (const [tx, ty] of action.trajectory) {
            await state.page.mouse.move(tx, ty);
            await sleep(16);
          }
        } else {
          await state.page.mouse.move(px, py, { steps: 4 });
        }
        await sleep(60);
        const sel = await state.page.evaluate(([x, y]) => {
          const e = document.elementFromPoint(x, y)?.closest('select');
          return e && !e.disabled ? [...e.options].map(o => o.text.trim()) : null;
        }, [px, py]).catch(() => null);
        if (sel) {
          state.sel = [px, py];
          state.notes.push('A list dropped down: ' + sel.slice(0, 40).join(' / ') + '. To pick one, type its words.');
          return { pressedAt };
        }
        state.sel = null;
        await sleep(160);
        pressedAt = Date.now();
        if (state.k > 1) await state.page.touchscreen.tap(px, py);
        else await state.page.mouse.click(px, py, { delay: 70 });
        return { pressedAt };
      }

      if (action.kind === 'type') {
        if (state.sel) {
          const [x, y] = state.sel;
          state.sel = null;
          const ok = await state.page.evaluate(([x, y, t]) => {
            const e = document.elementFromPoint(x, y)?.closest('select');
            const o = e && [...e.options].find(o => o.text.trim().toLowerCase() === t.trim().toLowerCase())
              || e && [...e.options].find(o => o.text.toLowerCase().includes(t.trim().toLowerCase()));
            if (!o) return false;
            e.value = o.value;
            e.dispatchEvent(new Event('input', { bubbles: true }));
            e.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          }, [x, y, action.text]);
          if (!ok) {
            const err = new Error('Nothing in that list matches.');
            err.plain = true;
            throw err;
          }
          return { pressedAt };
        }
        const f = await state.page.evaluate(() => {
          let e = document.activeElement;
          while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
          return { t: e?.tagName, p: e?.type === 'password', c: /^cc-|card/.test(e?.autocomplete || '') };
        });
        if (f.p) { const err = new Error('That box wants a password. You do not type passwords here. If you cannot get further without one, that is as far as you get today.'); err.plain = true; throw err; }
        if (f.c) { const err = new Error('That box wants a payment card. You do not type one here. Say how you feel about being asked now.'); err.plain = true; throw err; }
        if (f.t === 'BODY') state.notes.push('Nothing was ready to be typed in, so the letters went nowhere. Click a box first.');
        await state.page.keyboard.type(String(action.text), { delay: action.delayMs ?? 45 });
        if (action.enter) {
          pressedAt = Date.now();
          await state.page.keyboard.press('Enter');
        }
        return { pressedAt };
      }

      if (action.kind === 'press') {
        pressedAt = Date.now();
        await state.page.keyboard.press(action.key);
        return { pressedAt };
      }

      if (action.kind === 'scroll') {
        await state.page.mouse.move(action.x, action.y);
        const n = 8;
        for (let i = 0; i < n; i++) {
          await state.page.mouse.wheel(action.dx ? action.dx / n : 0, action.dy / n);
          await sleep(28);
        }
        return { pressedAt };
      }

      if (action.kind === 'hover') {
        if (action.trajectory?.length > 1) {
          for (const [tx, ty] of action.trajectory) {
            await state.page.mouse.move(tx, ty);
            await sleep(16);
          }
        } else {
          await state.page.mouse.move(action.x, action.y, { steps: 8 });
        }
        return { pressedAt };
      }

      if (action.kind === 'drag') {
        const [ax, ay] = action.from;
        const [bx, by] = action.to;
        await state.page.mouse.move(ax, ay, { steps: 4 });
        await state.page.mouse.down();
        for (let i = 1; i <= 24; i++) {
          await state.page.mouse.move(ax + (bx - ax) * i / 24, ay + (by - ay) * i / 24);
          await sleep(18);
        }
        await state.page.mouse.up();
        return { pressedAt };
      }

      if (action.kind === 'gesture') {
        const g = action.gesture;
        if (g === 'double_tap') {
          pressedAt = Date.now();
          await state.page.mouse.dblclick(action.x, action.y);
        } else if (g === 'long_press') {
          pressedAt = Date.now();
          await state.page.mouse.move(action.x, action.y);
          await state.page.mouse.down();
          await sleep(action.durationMs || 650);
          await state.page.mouse.up();
        } else if (g === 'swipe') {
          const [ax, ay] = action.from;
          const [bx, by] = action.to;
          pressedAt = Date.now();
          await state.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ax, y: ay }] }).catch(() => {});
          const steps = 10;
          for (let i = 1; i <= steps; i++) {
            await state.cdp.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{ x: ax + (bx - ax) * i / steps, y: ay + (by - ay) * i / steps }],
            }).catch(() => {});
            await sleep(Math.max(12, Math.round((action.durationMs || 220) / steps)));
          }
          await state.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
        } else if (g === 'pinch') {
          const cx = action.x ?? state.w / 2;
          const cy = action.y ?? state.h / 2;
          const scale = action.scale || 1.5;
          const d0 = 40, d1 = Math.max(12, Math.round(d0 * scale));
          pressedAt = Date.now();
          await state.cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: cx - d0, y: cy, id: 1 }, { x: cx + d0, y: cy, id: 2 }],
          }).catch(() => {});
          for (let i = 1; i <= 8; i++) {
            const d = d0 + (d1 - d0) * i / 8;
            await state.cdp.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }],
            }).catch(() => {});
            await sleep(24);
          }
          await state.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
        } else if (g === 'resize' && action.width && action.height) {
          state.w = Math.max(320, Math.round(action.width));
          state.h = Math.max(320, Math.round(action.height));
          await state.page.setViewportSize({ width: state.w, height: state.h });
        } else if (g === 'ime_dismiss') {
          await state.page.evaluate(() => document.activeElement?.blur?.()).catch(() => {});
        } else if (g === 'back') {
          await state.page.goBack({ timeout: 8000, waitUntil: 'commit' }).catch(() => null);
        }
        return { pressedAt };
      }

      if (action.kind === 'go_back') {
        const r = await state.page.goBack({ timeout: 8000, waitUntil: 'commit' }).catch(() => null);
        if (!r) state.notes.push('Back did nothing you could see.');
        return { pressedAt };
      }

      if (action.kind === 'wait') {
        await sleep(action.ms || 2000);
        return { pressedAt };
      }

      if (action.kind === 'probe') {
        const [px, py] = action.from;
        const [qx, qy] = action.to;
        await state.page.mouse.move(px, py);
        await sleep(200);
        pressedAt = Date.now();
        if (action.probeKind === 'hold_down') {
          await state.page.mouse.down();
          await sleep(700);
          await state.page.mouse.move(2, 2);
          await state.page.mouse.up();
        } else {
          await state.page.mouse.click(px, py);
          await sleep(action.afterMs || 140);
          await state.page.mouse.click(qx, qy);
        }
        return { pressedAt };
      }

      return { pressedAt };
    },

    async telemetry(sinceMs) {
      try {
        const p = await state.page.evaluate(() => window.__pulse && ({
          g: window.__pulse.g,
          s: window.__pulse.s,
          a: window.__pulse.a,
          l: window.__pulse.l,
          au: window.__pulse.au,
        }));
        if (!p) return {};
        const g = p.g.filter(x => x[0] >= sinceMs).map(x => x[1]);
        const so = [...g].sort((a, b) => a - b);
        const an = new Map();
        for (const a of p.a.filter(x => x[0] >= sinceMs)) {
          an.set(a.slice(1).join(' '), { at: a[0] - sinceMs, what: a[1], kind: a[2], ms: a[3], ...(a[4] === 'infinite' ? { loops: true } : {}) });
        }
        const sh = p.s.filter(x => x[0] >= sinceMs);
        const au = (p.au || []).filter(x => x[0] >= sinceMs).map(x => ({ at: x[0] - sinceMs, kind: x[1], label: x[2], db: x[3] }));
        return {
          frame_ms_p95: so[Math.floor(so.length * 0.95)] ?? null,
          worst_frame_ms: so.at(-1) ?? null,
          frames_over_50ms: g.filter(x => x > 50).length,
          jumps: sh.map(x => ({ at: x[0] - sinceMs, size: x[1], what: x[2], right_after_input: x[3] })).slice(0, 12),
          animations: [...an.values()].slice(0, 24),
          long_tasks: p.l.filter(x => x[0] >= sinceMs).map(x => ({ at: x[0] - sinceMs, ms: x[1] })).slice(0, 10),
          audio_events: au.slice(0, 12),
        };
      } catch {
        return {};
      }
    },

    async close() {
      if (state.tracing && state.ctx && state.tracePath) {
        await state.ctx.tracing.stop({ path: state.tracePath }).catch(() => {});
        state.tracing = false;
      }
      await state.ctx?.close().catch(() => {});
      state.ctx = null;
      state.page = null;
      state.cdp = null;
    },
  };

  return assertAdapterContract(adapter);
}
