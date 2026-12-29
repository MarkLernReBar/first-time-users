// User Stage: unified multi-surface, full-lifecycle synthetic user testing orchestrator.
// Visitors perceive rendered frames (or zero-pixel screen-reader speech) only; never DOM, code, or director state.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homeDir, safeSlug, atomicWrite, ensureMigrated } from './migrate.mjs';
import { ALL_TOOLS, VISITOR_TOOL_NAMES, DIRECTOR_TOOL_NAMES } from './tools-schema.mjs';
import { createWebAdapter, installWebDriver, launchChromium } from './adapters/web.mjs';
import { createCliTuiAdapter } from './adapters/cli-tui.mjs';
import { createIosAdapter, createAndroidAdapter } from './adapters/mobile.mjs';
import { createLinuxDesktopAdapter, createMacOsDesktopAdapter, createWindowsDesktopAdapter } from './adapters/desktop.mjs';
import { createScreenReaderDriver } from './adapters/screen-reader.mjs';
import {
  decodeImageBatchRgba,
  diffRgba,
  apartBuffers,
  cropBuffer,
  renderPerceivedView,
  composeStripNative,
  composeSideBySideNative,
} from './darkroom.mjs';
import { muxStepMp4, summarizeAudioEvents, selectVisitorMedia } from './media.mjs';
import { resolveAuth, saveEncryptedSignin } from './auth.mjs';
import { fetchMailpitInbox, buildDeskState, describeDesk } from './world.mjs';
import { createAppraisalState, reduceAppraisal } from './appraisal.mjs';
import { createWorkingMemory, rememberChunk, buildInterruptionHandoff, scanIndirectPromptInjection, tagUntrustedObservation } from './cognitive.mjs';
import { computeMotorAction } from './motor.mjs';
import { buildOrSaveRecall } from './recall.mjs';
import { ObservationTheater } from './theater.mjs';

export const HOME = homeDir();
export const TOOLS = ALL_TOOLS;
export { VISITOR_TOOL_NAMES, DIRECTOR_TOOL_NAMES };

export class Say extends Error {
  constructor(msg) { super(msg); this.plain = true; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const slug = s => safeSlug(s, 'visitor').slice(0, 40);
const secs = ms => (ms / 1000).toFixed(2) + 's';
const waitWords = ms => ms < 130 ? 'straight away' : ms < 350 ? 'a beat later' : ms < 1000 ? 'after a pause you noticed' : ms < 2500 ? `after about ${Math.round(ms / 500) / 2} seconds of nothing, long enough to wonder` : `after about ${Math.round(ms / 1000)} seconds of nothing, long enough to doubt it or drift off`;

function frameBox([x0, y0, x1, y1]) {
  const p = 0.03;
  const g = (a, b, m) => {
    a = Math.max(0, a - p);
    b = Math.min(1, b + p);
    if (b - a < m) {
      const c = (a + b) / 2;
      a = Math.max(0, Math.min(1 - m, c - m / 2));
      b = a + m;
    }
    return [a, b];
  };
  const [a, b] = g(x0, x1, 0.34);
  const [c, d] = g(y0, y1, 0.3);
  return [a, c, b, d];
}

export function setup({ surface = 'web' } = {}) {
  ensureMigrated();
  const h = homeDir();
  fs.mkdirSync(h, { recursive: true });
  const msgs = [];
  if (surface === 'web' || surface === 'all') {
    msgs.push(installWebDriver());
  }
  if (surface === 'perception' || surface === 'all') {
    try {
      execFileSync('npm', ['install', '--prefix', h, '--no-audit', '--no-fund', 'sharp', '@guidepup/virtual-screen-reader'], { stdio: 'ignore' });
      msgs.push(`Installed sharp + @guidepup/virtual-screen-reader into ${h}.`);
    } catch {
      msgs.push('Optional native perception packages skipped (ffmpeg + built-in ARIA speech walker remain active).');
    }
  }
  if (surface === 'cli' || surface === 'all') {
    msgs.push('CLI/TUI surface uses built-in Python POSIX PTY + ANSI rasterizer (ready with zero extra npm install).');
  }
  return msgs.join('\n') || 'Setup complete.';
}

export class Stage {
  constructor({ requireVisitorToken = false } = {}) {
    this.visits = new Map();
    this.browser = null;
    this.pairs = {};
    this.order = new Map();
    this.requireVisitorToken = requireVisitorToken;
    this.theater = new ObservationTheater({
      onApprove: (visitor, label) => {
        const v = this.visits.get(slug(visitor));
        if (v) v.adapter.allowLabel?.(label);
      },
      resolveClip: (visitor, step) => {
        const v = this.visits.get(slug(visitor));
        if (!v) return null;
        const p = path.join(v.dir, 'step-' + String(step).padStart(2, '0'), 'clip.mp4');
        return fs.existsSync(p) ? p : null;
      },
    });
  }

  publishTheater(v, payload = {}) {
    this.theater.publish({
      visitor: v.id,
      surface: v.surface,
      lifecycle: v.j.lifecycle,
      eyes: v.eyes,
      perception: v.perception,
      ...payload,
    });
  }

  async ensureBrowser() {
    if (this.browser?.isConnected()) return this.browser;
    if (!this._browserPromise) {
      this._browserPromise = launchChromium(false)
        .then(b => {
          this.browser = b;
          this._browserPromise = null;
          return b;
        })
        .catch(err => {
          this._browserPromise = null;
          throw err;
        });
    }
    return this._browserPromise;
  }

  createAdapter(surface) {
    if (surface === 'web') return createWebAdapter({ browserProvider: () => this.ensureBrowser() });
    if (surface === 'cli_tui') return createCliTuiAdapter();
    if (surface === 'mobile_ios') return createIosAdapter();
    if (surface === 'mobile_android') return createAndroidAdapter();
    if (surface === 'desktop_linux') return createLinuxDesktopAdapter();
    if (surface === 'desktop_macos') return createMacOsDesktopAdapter();
    if (surface === 'desktop_windows') return createWindowsDesktopAdapter();
    throw new Say(`Unknown surface "${surface}".`);
  }

  get(name, token = null, { checkToken = false } = {}) {
    const v = this.visits.get(slug(name)) || (!name && this.visits.size === 1 ? [...this.visits.values()][0] : null);
    if (!v) throw new Say(`Nobody called "${name || ''}" is on the stage. Open a visit for them first.`);
    if (this.requireVisitorToken && checkToken && !v.id.startsWith('closer-look')) {
      if (!token || token !== v.token) {
        throw new Say('Invalid or missing visitor capability token. Use only the token from your own brief.');
      }
    }
    return v;
  }

  write(v) {
    atomicWrite(path.join(v.dir, 'journal.json'), JSON.stringify(v.j, null, 1));
  }

  /* ---------- Director Lifecycle ---------- */

  async open({
    visitor,
    surface = 'web',
    url,
    command,
    cwd,
    run = 'user-stage-run',
    lifecycle = 'cold_stranger',
    role = '',
    device = 'desktop',
    dark,
    less_motion = false,
    slow_network = false,
    dull = false,
    signed_in,
    auth,
    mutation_policy,
    allowed_write_hosts = [],
    scenario = {},
    memory_snapshot = null,
    eyes = 'skims',
    perception = {},
    hand = 'steady',
    patience = 4,
    wander = 0.35,
    interrupt_at = 0,
    cognitive = {},
    think_aloud_mode = 'system1',
    video_native = false,
    hold = [],
    allow = [],
    hosts = [],
    label = '',
  } = {}) {
    ensureMigrated();
    if (!visitor) throw new Say('Give the visitor a name.');
    if (surface === 'web' && !url) throw new Say('Give the visitor a url to start at.');
    if (surface === 'cli_tui' && !command && !url) throw new Say('Give cli_tui a command or url to start.');

    const id = slug(visitor);
    const dir = path.resolve(run, id);
    if (this.visits.has(id)) await this.shut(id);
    if (fs.existsSync(path.join(dir, 'journal.json'))) fs.renameSync(dir, dir + '-before-' + Date.now());
    fs.mkdirSync(dir, { recursive: true });

    const resolvedAuth = resolveAuth({ signed_in, auth, visitor: id, role });
    const desk = buildDeskState(scenario);
    const adapter = this.createAdapter(surface);
    const tracePath = surface === 'web' ? path.join(dir, 'trace.zip') : null;

    const isDark = dark ?? (surface === 'cli_tui');
    const info = await adapter.open({
      url, command, cwd, device, dark: isDark, less_motion, slow_network, dull,
      signed_in, auth, resolvedAuth, mutation_policy, allowed_write_hosts,
      scenario, desk, memory_snapshot, perception, hold, allow, hosts, tracePath,
    });

    const token = crypto.randomBytes(16).toString('hex');
    const appraisal = createAppraisalState({ patience, lifecycle, risk_aversion: cognitive?.risk_aversion || 'medium' });
    const workingMem = createWorkingMemory(cognitive?.working_memory_slots || 4);

    const v = {
      id,
      token,
      dir,
      surface,
      adapter,
      sr: eyes === 'blind_screen_reader' && surface === 'web' ? createScreenReaderDriver(adapter) : null,
      w: info.width,
      h: info.height,
      k: info.dpr || 1,
      isMobile: device === 'phone',
      eyes,
      perception: perception || {},
      hand,
      wander: Math.max(0, Math.min(1, +wander)),
      appraisal,
      workingMem,
      over: 0,
      interrupt_at: +interrupt_at,
      pausedForInterrupt: false,
      handoff: null,
      thinkAloudMode: think_aloud_mode,
      videoNative: Boolean(video_native),
      cognitive: cognitive || {},
      desk,
      prevPointer: null,
      seen: null,
      n: 0,
      left: false,
      j: {
        visitor,
        surface,
        lifecycle,
        role,
        label,
        url: info.url,
        device,
        picture: info.picture,
        dark: isDark,
        less_motion,
        slow_network,
        control: dull,
        eyes,
        perception,
        hand,
        patience: +patience,
        wander: +wander,
        think_aloud_mode,
        machine_frame_ms: info.machineFrameMs ?? null,
        started: new Date().toISOString(),
        steps: [],
        first: null,
        exit: null,
        picks: [],
        security_events: [],
      },
    };
    this.visits.set(id, v);

    // Navigate / initial arrival capture.
    let bad = null;
    const s = await this.act(
      v,
      { kind: 'arrive', ...(id.startsWith('closer-look') ? { closer: true } : {}) },
      async () => {
        if (surface === 'web') {
          const nav = await adapter.navigate(info.url);
          if (nav?.error) bad = nav.error;
        }
      },
      { min: surface === 'web' ? 1200 : 300, max: surface === 'web' ? 9000 : 2500 }
    );

    if (bad) {
      await this.shut(id);
      throw new Say(`Could not open ${info.url}. ${bad}`);
    }

    const warnLine = resolvedAuth.warnings.length ? `\nWarnings: ${resolvedAuth.warnings.join(' ')}` : '';
    return {
      text: `${visitor} is at the door (${surface}, ${lifecycle}${role ? ', role=' + role : ''}).\nVisitor name: ${id}\nVisitor token (pass ONLY to this visitor): ${token}\nJournal: ${path.join(dir, 'journal.json')}\nLoad: ${JSON.stringify(s.measured)}${warnLine}`,
      id,
      token,
    };
  }

  async act(v, note, go, { min = 400, max = 5000, quiet = 600, mark = null, patient = true } = {}) {
    if (v.left) throw new Say('This person has already left.');
    if (v.pausedForInterrupt) {
      throw new Say('This visitor was interrupted by a phone call and is paused for a real context-reset handoff. Director must call resume_interrupted.');
    }

    const dir = path.join(v.dir, 'step-' + String(++v.n).padStart(2, '0'));
    fs.mkdirSync(dir, { recursive: true });
    const stepNotes = [];

    // Detect late screen changes while visitor was deciding.
    const prev = v.j.steps.at(-1);
    if (prev && v.seen && prev.kind !== 'arrive' && !['scroll', 'hover'].includes(prev.kind) && v.eyes !== 'blind_screen_reader') {
      const curShot = await v.adapter.screenshot();
      if (await apartBuffers(v.seen, curShot.buffer) > 0.02) {
        prev.late = true;
        if (prev.dead) {
          prev.dead = false;
          v.appraisal.patience_left = Math.min(v.appraisal.patience_max, v.appraisal.patience_left + 1);
          delete prev.cost;
          delete prev.patience_left;
        }
        stepNotes.push('While you were still deciding, the screen changed by itself. What you pressed before had been slow, not dead.');
      }
    }

    await v.adapter.startCapture({ fps: v.surface === 'cli_tui' ? 30 : 60, audio: true });
    const t0 = Date.now();
    let err = null;
    let held = null;
    let pressedAt = null;
    try {
      const res = await go();
      if (res && typeof res === 'string') held = res;
      else if (res?.pressedAt) pressedAt = res.pressedAt;
      if (res?.held) held = res.held;
    } catch (e) {
      if (e instanceof Say || e?.plain) held = e.message;
      else err = String(e.message).split('\n')[0];
    }

    const tStart = pressedAt || t0;
    const t1 = Date.now();
    const initFrames = v.adapter.captureFrames?.() || [];
    const startFrame = initFrames.filter(f => f.t <= tStart + 4).at(-1) || initFrames[0] || null;
    let answered = !patient;
    while (Date.now() - t1 < max) {
      if (Date.now() - t1 < min || Date.now() - v.adapter.lastFrameAt < quiet || (patient && v.adapter.busy > 0)) {
        await sleep(40);
        continue;
      }
      // A highlight under the finger is not the real answer: keep filming up to 2.6s until meaningful screen change occurs.
      if (!answered && Date.now() - t1 < 2600) {
        const curFrames = v.adapter.captureFrames?.() || [];
        const endFrame = curFrames.at(-1);
        if (startFrame && endFrame && endFrame !== startFrame && await apartBuffers(startFrame.b, endFrame.b) > 0.015) {
          answered = true;
        } else {
          await sleep(120);
          continue;
        }
      }
      break;
    }

    const captured = await v.adapter.stopCapture();
    await v.adapter.checkNewTab?.();
    stepNotes.push(...(v.adapter.consumeNotes?.() || []));

    const shot = await v.adapter.screenshot();
    const afterB64 = shot.buffer.toString('base64');
    fs.writeFileSync(path.join(dir, 'after.jpg'), shot.buffer);

    const pageLoc = await v.adapter.currentLocation();
    const s = {
      n: v.n,
      ...note,
      held: held || undefined,
      error: err || undefined,
      page: pageLoc,
    };

    const dev = await this.develop(v, captured.frames || [], tStart, dir, mark);
    Object.assign(s, dev.save);
    v.seen = shot.buffer;

    const tel = await v.adapter.telemetry(tStart);
    const audioSummary = summarizeAudioEvents(tel.audio_events || []);
    s.measured = { ...dev.measured, ...tel, audio: audioSummary };
    s.told = stepNotes;

    // Out-of-band IPI scan over visible screen text and utterances.
    const visibleSample = await v.adapter.readVisibleTextSample?.() || '';
    const ipiHits = scanIndirectPromptInjection([visibleSample, note.thinking, note.reaction]);
    if (ipiHits.length) {
      v.j.security_events.push({ step: v.n, type: 'indirect_prompt_injection', hits: ipiHits });
    }

    // Update OCC/Scherer + Kano appraisal engine & bounded working memory.
    const guardNow = await v.adapter.inspectGuard?.().catch(() => ({ activeInput: false }));
    const app = reduceAppraisal(v.appraisal, s, { activeInput: Boolean(guardNow?.activeInput) });
    v.appraisal = app.state;
    if (app.dead) s.dead = true;
    if (app.proxies.length) s.proxies = app.proxies;
    if (app.reasons.length) s.cost = app.reasons;
    s.patience_left = app.patience_left;
    s.appraisal = app.snapshot;
    if (app.shouldAbandon) s.should_abandon = true;
    if (app.somaticCue) s.told.push(app.somaticCue);

    v.workingMem = rememberChunk(v.workingMem, note.thinking || note.reaction || `${s.kind} on ${s.page}`, v.n);
    if (v.adapter.errors?.length) v.j.errors = v.adapter.errors.slice(-30);

    v.j.steps.push(s);
    this.write(v);

    return { ...s, after: afterB64, strip: dev.strip, mp4: dev.mp4, words: dev.words, audioSummary, activeInput: Boolean(guardNow?.activeInput) };
  }

  async develop(v, film, t0, dir, mark) {
    const none = { save: { film: null }, measured: { changed: false }, strip: null, mp4: null, words: 'Nothing you could see changed.' };
    if (!film || film.length < 2) return none;

    const before = film.filter(f => f.t <= t0 + 4).at(-1) || film[0];
    const run = [before, ...film.filter(f => f.t > before.t)];
    const every = Math.max(1, Math.ceil(run.length / 120));
    const F = run.filter((_, i) => i % every === 0 || i === run.length - 1);

    // Single batched ffmpeg/sharp decode for all sampled frames (replaces N serial subprocess spawns!).
    const decoded = await decodeImageBatchRgba(F.map(f => f.b), 200);
    const firstSmall = decoded[0];
    let prevSmall = firstSmall;
    let u = [1, 1, 0, 0];
    let tot = 0;

    for (let i = 1; i < F.length; i++) {
      const f = F[i];
      const cur = decoded[i];
      const stepD = diffRgba(prevSmall.rgba, cur.rgba, firstSmall.width, firstSmall.height);
      const allD = diffRgba(firstSmall.rgba, cur.rgba, firstSmall.width, firstSmall.height);
      prevSmall = cur;
      f.d = stepD.sum;
      f.area = stepD.area;
      f.all = allD;
      tot += f.d;
      if (stepD.box) {
        u = [Math.min(u[0], stepD.box[0]), Math.min(u[1], stepD.box[1]), Math.max(u[2], stepD.box[2]), Math.max(u[3], stepD.box[3])];
      }
    }

    const mv = F.slice(1).filter(f => f.area > 0.0004);
    if (!mv.length) return none;

    const a = mv[0];
    const z = mv.at(-1);
    const first = Math.max(0, a.t - t0);
    const len = z.t - a.t;
    let big = mv[0];
    for (const f of mv) if (f.d > big.d) big = f;

    let hang = 0, hangAt = 0;
    for (let i = 1; i < mv.length; i++) {
      if (mv[i].t - mv[i - 1].t > hang) {
        hang = mv[i].t - mv[i - 1].t;
        hangAt = mv[i - 1].t - t0;
      }
    }

    let acc = 0;
    const cum = mv.map(f => (acc += f.d));
    const pick = [before];
    for (let i = 0; i < 7; i++) {
      const q = i / 6;
      const byChange = mv[Math.max(0, cum.findIndex(c => c >= q * acc - 1e-12))];
      const T = a.t + q * len;
      const byTime = mv.reduce((m, f) => Math.abs(f.t - T) < Math.abs(m.t - T) ? f : m);
      pick.push(i % 2 ? byTime : byChange);
    }
    const S = [...new Set([...pick, z])].sort((x, y) => x.t - y.t).slice(-8);
    const box = frameBox(u);
    const rel = f => f === before ? 'before' : secs(Math.max(0, f.t - t0));

    const strip = S.length < 3 && first < 350 && len < 60
      ? null
      : await this.layStrip(S.map(f => ({ b: f.b, t: rel(f) })), box, mark && [mark[0] / v.w, mark[1] / v.h], v);

    const fd = path.join(dir, 'film');
    fs.mkdirSync(fd, { recursive: true });
    const keepN = 64;
    const st = Math.max(1, Math.ceil(F.length / keepN));
    const kept = F.filter((f, i) => i % st === 0 || S.includes(f));
    const list = kept.map((f, i) => {
      const n = String(i).padStart(3, '0') + '.jpg';
      fs.writeFileSync(path.join(fd, n), Buffer.from(f.b, 'base64'));
      return { f: n, t: f === before ? 0 : Math.max(0, Math.round(f.t - t0)) };
    });
    if (strip) fs.writeFileSync(path.join(dir, 'strip.jpg'), Buffer.from(strip, 'base64'));

    // Mux H.264 MP4 micro-clip when ffmpeg is available.
    const mp4 = muxStepMp4({ filmDir: fd, frames: list, outPath: path.join(dir, 'clip.mp4') });

    const endAs = z.all.sum;
    let run0 = 0;
    let main = mv.find(f => (run0 += f.d) >= tot * 0.2) || a;
    if (endAs > 0.002) {
      let i = F.indexOf(z);
      while (i > 1 && F[i - 1].all.sum >= endAs * 0.25) i--;
      main = F[i];
    }

    const late = main.t - a.t;
    const small = late > 300;
    const cut = tot > 0 && big.d / tot > 0.7 && big.area > 0.02;
    const stop = !small && hang > 450 && mv.length > 4;
    const words =
      (small ? `Something small stirred ${waitWords(first)}, but what you were waiting for came ${waitWords(main.t - t0)}. ` : `Something changed ${waitWords(first)}. `) +
      (z.t - main.t < 60 ? (big.area > 0.25 ? 'The whole screen switched at once.' : 'It switched at once.') : cut ? 'Most of it switched in one go.' : `It kept moving for ${len < 350 ? 'a moment' : len < 900 ? 'under a second' : 'about ' + Math.round(len / 500) / 2 + ' seconds'}.`) +
      (stop ? ' Partway through, everything stood still for a bit.' : '');

    return {
      save: { film: list, box, strip: Boolean(strip), mp4: Boolean(mp4) },
      strip,
      mp4,
      words,
      measured: {
        changed: true,
        first_change_ms: Math.round(first),
        real_answer_ms: Math.max(0, Math.round(main.t - t0)),
        moving_ms: Math.round(len),
        painted_frames: mv.length * every,
        share_in_one_frame: tot > 0 ? +(big.d / tot).toFixed(2) : 0,
        one_frame_switch: cut,
        longest_still_ms: Math.round(hang),
        still_at_ms: Math.round(hangAt),
        biggest_area_changed: +Math.max(...mv.map(f => f.all.area)).toFixed(3),
      },
    };
  }

  async layStrip(shots, box, mark, v) {
    const ar = (box[2] - box[0]) * v.w / Math.max(1, (box[3] - box[1]) * v.h);
    const n = shots.length;
    const cols = Math.min(n, ar < 0.75 ? 8 : ar < 1.3 ? 4 : ar < 3.2 ? 4 : 2);
    const cell = Math.floor((cols === 8 ? 1440 : cols === 2 ? 1280 : 1400) / cols);
    return composeStripNative({ shots, box, cols, cell, mark });
  }

  async see(v, buf, spot = null, { isGlance = false, softKeyboard = false } = {}) {
    const prior = (v.j.looked || []).slice(-6).map(x => [x[1], x[2]]);
    const res = await renderPerceivedView(buf, {
      eyes: v.eyes,
      spot,
      priorFixations: prior,
      habitAnchors: v.cognitive?.habit_anchors || [],
      isGlance,
      perception: v.perception,
      softKeyboard,
    });
    const fix = res.fixations[0] || { x: 0.35, y: 0.25 };
    (v.j.looked ||= []).push([v.n, +fix.x.toFixed(3), +fix.y.toFixed(3)]);
    return res;
  }

  async back(v, s, extra = '') {
    // Blind Screen-Reader mode: ZERO PIXELS delivered!
    if (v.eyes === 'blind_screen_reader' && v.sr) {
      const srRes = await v.sr.announceCurrent();
      s.a11y = srRes.a11y;
      this.write(v);
      this.publishTheater(v, {
        step: s.n,
        action: s.kind,
        caption: s.reaction || s.thinking || s.muttered?.at(-1) || srRes.text.slice(0, 140),
        held: s.held || null,
        appraisal: v.appraisal,
      });
      const text = tagUntrustedObservation([s.held || (s.error && `That did not work: ${s.error}`), ...(s.told || []), extra, srRes.text].filter(Boolean).join('\n'));
      return { text, images: [] };
    }

    const b = s.box;
    const small = b && (b[2] - b[0]) * (b[3] - b[1]) < 0.5;
    const spot = small ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : s.hit ? [s.hit[0] / v.w, s.hit[1] / v.h] : null;
    const softKb = Boolean((v.isMobile || v.perception?.soft_keyboard) && s.activeInput);

    // Real context-reset interruption: pauses visit & generates lossy handoff packet for a fresh subagent!
    if (v.interrupt_at && v.n >= v.interrupt_at && !v.id.startsWith('closer-look')) {
      v.interrupt_at = 0;
      s.interrupted = true;
      v.pausedForInterrupt = true;
      v.handoff = buildInterruptionHandoff(v.j, v.n);
      v.token = crypto.randomBytes(16).toString('hex'); // rotate token so pre-interruption agent cannot continue
      this.write(v);
      return {
        text: '[INTERRUPTED] Your phone rang for ten minutes and pulled you away. Stop here; a fresh session will resume after the call.',
        images: [],
        interrupted: true,
      };
    }

    const perceived = await this.see(v, Buffer.from(s.after, 'base64'), spot, { softKeyboard: softKb });
    const media = selectVisitorMedia({
      videoNative: v.videoNative,
      mp4Path: s.mp4,
      stripBase64: s.strip,
      afterBase64: perceived.base64,
      audioSummary: s.audioSummary,
    });

    // Publish live state to Observation Room theater.
    this.publishTheater(v, {
      step: s.n,
      action: s.kind,
      caption: s.reaction || s.thinking || s.muttered?.at(-1) || s.words,
      held: s.held || null,
      rawImage: s.after,
      perceivedImage: perceived.base64,
      fixation: perceived.fixations[0] ? [perceived.fixations[0].x, perceived.fixations[0].y] : null,
      appraisal: v.appraisal,
      clipPath: s.mp4 || null,
      hasClip: Boolean(s.mp4 && fs.existsSync(s.mp4)),
      softKeyboard: softKb,
    });

    const memHint = v.workingMem.evicted_count > 0
      ? `Earlier details have faded (${v.workingMem.evicted_count} older screen note(s) forgotten); go by what you see now.`
      : '';

    const rawText = [
      s.held || (s.error && `That did not work: ${s.error}`),
      s.held ? '' : s.words,
      ...media.notes,
      ...(s.told || []),
      memHint,
      extra,
      `Picture ${media.images.length > 1 ? '1 is the film of what just happened. Picture 2' : '1'} is the screen now, ${v.w * v.k} by ${v.h * v.k}.${v.eyes === 'skims' ? ' Sharp where your eyes landed and coarse where you have not looked. Use look_closer to read another spot.' : ''}`,
    ].filter(Boolean).join('\n');

    return { text: tagUntrustedObservation(rawText), images: media.images };
  }

  mind(v, { thinking, expect, reaction, sure, nearly }) {
    if (v.id.startsWith('closer-look')) {
      return { closer: true, thinking: String(thinking || ''), expect: String(expect || '') };
    }
    if (v.over > 1) throw new Say('You have run out of patience and you know it. Leave now, and say how it was.');

    const validSure = ['auto', 'sure', 'guessing', 'lost'];
    if (!validSure.includes(sure)) {
      throw new Say('How sure are you about this? Set sure to: auto, sure, guessing, or lost.');
    }

    const classic = v.thinkAloudMode === 'classic';
    const needsThought = classic || sure !== 'auto';
    if (needsThought && (!thinking || String(thinking).trim().length < 2)) {
      throw new Say('Say briefly what is going through your head first (thinking), or use sure="auto" for a fast habitual step.');
    }

    const last = v.j.steps.at(-1);
    if (classic && last && last.kind !== 'arrive' && !reaction && !last.reaction) {
      throw new Say('First, what did you make of what just happened? Put it in reaction. "Fine" will do if it was fine.');
    }
    if (reaction && last) last.reaction = String(reaction);
    if (v.appraisal.patience_left <= 0) v.over++;

    return {
      thinking: String(thinking || ''),
      expect: String(expect || ''),
      sure,
      ...(nearly ? { nearly: String(nearly) } : {}),
    };
  }

  at(v, x, y) {
    x = +x; y = +y;
    if (!(x >= 0 && y >= 0 && x <= v.w * v.k && y <= v.h * v.k)) {
      throw new Say(`Point inside the picture: across 0 to ${v.w * v.k}, down 0 to ${v.h * v.k}.`);
    }
    return [x / v.k, y / v.k];
  }

  async guardPoint(v, px, py) {
    const g = await v.adapter.inspectGuard(px == null ? undefined : [px, py]);
    if (g?.isDestructive) {
      throw new Say(`You were about to press "${g.label}". It would do something real, so this session stops your hand here. Say whether you would have pressed it, and carry on as if it's not for today.`);
    }
    return g;
  }

  /* ---------- Visitor Tools ---------- */

  async glance({ visitor, token }) {
    const v = this.get(visitor, token, { checkToken: true });
    if (v.left) throw new Say('This person has already left.');
    if (v.eyes === 'blind_screen_reader' && v.sr) {
      const sr = await v.sr.navigate('headings');
      return { text: tagUntrustedObservation(`First quick scan by screen reader (ZERO pixels).\n${sr.text}\nSay what you make of it with first_impression.`), images: [] };
    }
    const shot = await v.adapter.screenshot();
    const viewed = await this.see(v, shot.buffer, null, { isGlance: true });
    v.glanced = true;
    this.publishTheater(v, {
      step: v.n,
      action: 'glance',
      caption: 'First 2-second glance…',
      rawImage: shot.buffer.toString('base64'),
      perceivedImage: viewed.base64,
      fixation: viewed.fixations[0] ? [viewed.fixations[0].x, viewed.fixations[0].y] : null,
      appraisal: v.appraisal,
    });
    return {
      text: tagUntrustedObservation('This is about two seconds of looking: only the largest, highest-contrast spots register. Say what you make of it with first_impression before you look properly.'),
      images: [viewed.base64],
    };
  }

  async first_impression({ visitor, token, what_is_it, for_me, feels_like, gut }) {
    const v = this.get(visitor, token, { checkToken: true });
    v.j.first = { what_is_it, for_me, feels_like, gut };
    this.write(v);
    if (v.eyes === 'blind_screen_reader' && v.sr) {
      const sr = await v.sr.announceCurrent();
      this.publishTheater(v, {
        step: v.n,
        action: 'first_impression',
        caption: gut || what_is_it || 'First impression recorded.',
        appraisal: v.appraisal,
      });
      return { text: tagUntrustedObservation(`Now you begin navigating.\n${sr.text}`), images: [] };
    }
    const shot = await v.adapter.screenshot();
    const viewed = await this.see(v, shot.buffer, null);
    this.publishTheater(v, {
      step: v.n,
      action: 'first_impression',
      caption: gut || what_is_it || 'Looking properly…',
      rawImage: shot.buffer.toString('base64'),
      perceivedImage: viewed.base64,
      fixation: viewed.fixations[0] ? [viewed.fixations[0].x, viewed.fixations[0].y] : null,
      appraisal: v.appraisal,
    });
    return {
      text: tagUntrustedObservation(`Now you look properly. The screen is ${v.w * v.k} by ${v.h * v.k}.${v.eyes === 'skims' ? ' Sharp where your eyes landed and coarse elsewhere. Use look_closer to read another spot.' : ''}`),
      images: [viewed.base64],
    };
  }

  async look({ visitor, token }) {
    const v = this.get(visitor, token, { checkToken: true });
    if (v.left) throw new Say('This person has already left.');
    if (v.eyes === 'blind_screen_reader' && v.sr) {
      const sr = await v.sr.announceCurrent();
      return { text: tagUntrustedObservation(sr.text), images: [] };
    }
    const shot = await v.adapter.screenshot();
    const lastSpot = v.j.looked?.at(-1)?.slice(1) || null;
    const viewed = await this.see(v, shot.buffer, lastSpot);
    this.publishTheater(v, {
      step: v.n,
      action: 'look',
      rawImage: shot.buffer.toString('base64'),
      perceivedImage: viewed.base64,
      fixation: viewed.fixations[0] ? [viewed.fixations[0].x, viewed.fixations[0].y] : null,
      appraisal: v.appraisal,
    });
    return { text: tagUntrustedObservation(`The screen now, ${v.w * v.k} by ${v.h * v.k}.`), images: [viewed.base64] };
  }

  async look_closer({ visitor, token, x, y, say }) {
    const v = this.get(visitor, token, { checkToken: true });
    if (v.left) throw new Say('This person has already left.');
    if (v.eyes === 'blind_screen_reader') throw new Say('You are using a screen reader with zero pixels; use sr_navigate instead of look_closer.');
    const [a, b] = this.at(v, x, y);
    if (say) (v.j.steps.at(-1).muttered ||= []).push(String(say));
    const shot = await v.adapter.screenshot();
    const viewed = await this.see(v, shot.buffer, [a / v.w, b / v.h]);
    this.write(v);
    this.publishTheater(v, {
      step: v.n,
      action: 'look_closer',
      caption: say ? String(say) : undefined,
      rawImage: shot.buffer.toString('base64'),
      perceivedImage: viewed.base64,
      fixation: viewed.fixations[0] ? [viewed.fixations[0].x, viewed.fixations[0].y] : null,
      appraisal: v.appraisal,
    });
    return { text: tagUntrustedObservation(`Your eyes moved. The screen is ${v.w * v.k} by ${v.h * v.k}.`), images: [viewed.base64] };
  }

  async mutter({ visitor, token, say }) {
    const v = this.get(visitor, token, { checkToken: true });
    if (v.left) throw new Say('You have left.');
    (v.j.steps.at(-1).muttered ||= []).push(String(say));
    this.write(v);
    this.publishTheater(v, { caption: String(say) });
    return { text: 'Mm.' };
  }

  async click({ visitor, token, x, y, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    if (v.hand === 'keyboard_only' || v.eyes === 'blind_screen_reader') {
      throw new Say('You navigate by keyboard only; use press or sr_navigate instead of click.');
    }
    const note = this.mind(v, m);
    let [px, py] = this.at(v, x, y);
    let went = '';
    if (note.sure && !['sure', 'auto'].includes(note.sure) && m.nearly_x != null && Math.random() < v.wander) {
      [px, py] = this.at(v, m.nearly_x, m.nearly_y);
      went = `You wavered, and your hand went to the other one after all${m.nearly ? ' (' + m.nearly + ')' : ''}.`;
      note.wandered = true;
    }

    const preGuard = await v.adapter.inspectGuard([px, py]).catch(() => ({ targetWidth: 44, targetHeight: 44 }));
    const motor = computeMotorAction({
      x: px, y: py,
      prevX: v.prevPointer?.[0] ?? null, prevY: v.prevPointer?.[1] ?? null,
      targetWidth: preGuard.targetWidth, targetHeight: preGuard.targetHeight,
      viewportW: v.w, viewportH: v.h, isMobile: v.isMobile, hand: v.hand,
    });
    if (v.hand === 'hurried' || v.hand === 'tremor') {
      const beforeSig = await v.adapter.elementSignatureAt?.(px, py);
      px = motor.x; py = motor.y;
      const afterSig = await v.adapter.elementSignatureAt?.(px, py);
      if (beforeSig && beforeSig !== afterSig) note.slipped = true;
    }
    v.prevPointer = [px, py];

    const s = await this.act(v, { kind: 'click', at: [x, y], ...note }, async () => {
      if (went) v.j.steps.at(-1);
      await this.guardPoint(v, px, py);
      return v.adapter.act({ kind: 'click', x: px, y: py, trajectory: motor.trajectory });
    }, { mark: [px, py] });
    if (went) s.told.unshift(went);
    s.hit = [px, py];
    return this.back(v, s);
  }

  async type({ visitor, token, text, enter = false, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const s = await this.act(v, { kind: 'type', text, enter, ...note }, async () => {
      if (enter && v.surface === 'web') await this.guardPoint(v, null, null);
      return v.adapter.act({ kind: 'type', text, enter });
    });
    return this.back(v, s);
  }

  async press({ visitor, token, key, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const s = await this.act(v, { kind: 'press', key, ...note }, async () => {
      if (/^(enter|return| |space)$/i.test(key) && v.surface === 'web') await this.guardPoint(v, null, null);
      return v.adapter.act({ kind: 'press', key });
    });
    return this.back(v, s);
  }

  async scroll({ visitor, token, down = 500, x, y, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const p = this.at(v, x ?? (v.w * v.k) / 2, y ?? (v.h * v.k) / 2);
    const s = await this.act(v, { kind: 'scroll', down, ...note }, () =>
      v.adapter.act({ kind: 'scroll', x: p[0], y: p[1], dx: 0, dy: down / v.k }),
      { min: 300, quiet: 350, patient: false }
    );
    s.strip = null;
    return this.back(v, s);
  }

  async hover({ visitor, token, x, y, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const p = this.at(v, x, y);
    const motor = computeMotorAction({ x: p[0], y: p[1], viewportW: v.w, viewportH: v.h, hand: v.hand });
    const s = await this.act(v, { kind: 'hover', at: [x, y], ...note }, () =>
      v.adapter.act({ kind: 'hover', x: motor.x, y: motor.y, trajectory: motor.trajectory }),
      { mark: p, patient: false }
    );
    return this.back(v, s);
  }

  async drag({ visitor, token, x, y, to_x, to_y, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const a = this.at(v, x, y);
    const b = this.at(v, to_x, to_y);
    const s = await this.act(v, { kind: 'drag', at: [x, y], to: [to_x, to_y], ...note }, () =>
      v.adapter.act({ kind: 'drag', from: a, to: b }),
      { mark: a }
    );
    return this.back(v, s);
  }

  async gesture({ visitor, token, kind, x, y, to_x, to_y, scale, duration_ms, width, height, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const p = x != null && y != null ? this.at(v, x, y) : [v.w / 2, v.h / 2];
    const q = to_x != null && to_y != null ? this.at(v, to_x, to_y) : p;
    const s = await this.act(v, { kind: 'gesture', gesture: kind, ...note }, () =>
      v.adapter.act({ kind: 'gesture', gesture: kind, x: p[0], y: p[1], from: p, to: q, scale, durationMs: duration_ms, width, height })
    );
    return this.back(v, s);
  }

  async sr_navigate({ visitor, token, command = 'next', ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    if (!v.sr) throw new Say('sr_navigate is only available when eyes="blind_screen_reader".');
    const note = this.mind(v, m);
    let out = null;
    const s = await this.act(v, { kind: 'sr_navigate', command, ...note }, async () => {
      out = await v.sr.navigate(command);
    }, { min: 150, quiet: 200, patient: false });
    s.a11y = out?.a11y;
    this.write(v);
    return { text: tagUntrustedObservation([out?.text || '', ...(s.told || [])].filter(Boolean).join('\n')), images: [] };
  }

  async wait({ visitor, token, seconds = 3, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const ms = Math.min(20, Math.max(1, +seconds)) * 1000;
    const s = await this.act(v, { kind: 'wait', seconds, ...note }, () => v.adapter.act({ kind: 'wait', ms }), { min: 100, max: 1500, patient: false });
    return this.back(v, s, `You sat there for ${Math.round(ms / 1000)} seconds.`);
  }

  async go_back({ visitor, token, ...m }) {
    const v = this.get(visitor, token, { checkToken: true });
    const note = this.mind(v, m);
    const s = await this.act(v, { kind: 'go_back', ...note }, () => v.adapter.act({ kind: 'go_back' }));
    return this.back(v, s);
  }

  async check_inbox({ visitor, token, message_index }) {
    const v = this.get(visitor, token, { checkToken: true });
    const res = await fetchMailpitInbox({
      mailpitUrl: v.desk.mailpit_url,
      email: v.desk.inbox_email,
      messageIndex: message_index,
    });
    const images = [];
    if (res.selected?.html && v.adapter.renderEmailHtml) {
      const buf = await v.adapter.renderEmailHtml(res.selected.html);
      images.push(buf.toString('base64'));
    }
    return { text: tagUntrustedObservation(res.text), images };
  }

  async check_desk({ visitor, token }) {
    const v = this.get(visitor, token, { checkToken: true });
    return { text: tagUntrustedObservation(describeDesk(v.desk)) };
  }

  async leave({ visitor, token, reaction, ...exit }) {
    const v = this.get(visitor, token, { checkToken: true });
    if (reaction && v.j.steps.at(-1)) v.j.steps.at(-1).reaction = String(reaction);
    for (const k of ['did_it', 'why_leaving', 'how_it_felt', 'tell_a_friend']) {
      if (!exit[k]) throw new Say(`Before you go, answer ${k} in your own words.`);
    }
    v.j.exit = exit;
    v.j.ended = new Date().toISOString();
    v.left = true;
    this.write(v);
    await v.adapter.close().catch(() => {});
    return { text: 'You closed the app. Done. Finish with a short message in your own voice; no summary for a product team.' };
  }

  async see_pair({ pair }) {
    const p = this.pairs?.[pair];
    if (!p) throw new Say('No such pair.');
    return { text: tagUntrustedObservation(`The same moment, two ways. ONE is on top, TWO is underneath.\n${p.moment}`), images: [p.img] };
  }

  async pick_one({ pair, visitor, pick, why }) {
    const p = this.pairs?.[pair];
    if (!p) throw new Say('No such pair.');
    if (!/^(one|two|neither)$/i.test(pick)) throw new Say('Pick one, two or neither.');
    p.votes.push({ who: visitor, pick: pick.toLowerCase(), chose: p.key[pick.toLowerCase()] || 'neither', why });
    atomicWrite(p.file, JSON.stringify({ id: pair, moment: p.moment, key: p.key, votes: p.votes }, null, 1));
    return { text: 'Noted.' };
  }

  /* ---------- Director Tools ---------- */

  async resume_interrupted({ visitor }) {
    const v = this.get(visitor);
    if (!v.pausedForInterrupt) throw new Say(`${visitor} is not paused for an interruption.`);
    v.pausedForInterrupt = false;
    const shot = await v.adapter.screenshot();
    const viewed = await this.see(v, shot.buffer, null);
    return {
      text: `Resumed ${visitor} after real context-reset interruption.\nNew visitor token: ${v.token}\nPass ONLY this fuzzy handoff + their original brief to a FRESH synthetic-user subagent:\n${v.handoff.fuzzy_summary}`,
      token: v.token,
      handoff: v.handoff,
      images: [viewed.base64],
    };
  }

  async probe({ visitor, kind = 'change_of_mind', x, y, then_x, then_y, after_ms = 140, thinking = 'probe' }) {
    const v = this.get(visitor);
    const p = this.at(v, x, y);
    const q = then_x == null ? p : this.at(v, then_x, then_y);
    if (!['change_of_mind', 'hold_down'].includes(kind)) throw new Say('Kind is change_of_mind or hold_down.');
    const s = await this.act(v, { kind: 'probe:' + kind, at: [x, y], thinking, closer: true }, async () => {
      await this.guardPoint(v, ...p);
      await this.guardPoint(v, ...q);
      return v.adapter.act({ kind: 'probe', probeKind: kind, from: p, to: q, afterMs: after_ms });
    }, { mark: p });
    const r = await this.back(v, s);
    r.text += '\nMeasured: ' + JSON.stringify(s.measured);
    return r;
  }

  journalOf(person, run) {
    const live = this.visits.get(slug(person));
    const f = live ? path.join(live.dir, 'journal.json') : path.resolve(run || 'user-stage-run', slug(person), 'journal.json');
    if (!fs.existsSync(f)) throw new Say(`No journal for ${person} in ${path.dirname(path.dirname(f))}.`);
    return { dir: path.dirname(f), j: JSON.parse(fs.readFileSync(f, 'utf8')) };
  }

  stills({ visitor, run, step, from_ms = 0, to_ms = 1e9, frames = 8, box }) {
    const { dir, j } = this.journalOf(visitor, run);
    const s = j.steps.find(st => st.n === +step);
    if (!s?.film) throw new Say('That step has no film. Nothing moved, or it was a still look.');
    let F = s.film.filter(f => f.t >= from_ms && f.t <= to_ms);
    if (!F.length) throw new Say(`Nothing was painted between ${from_ms} and ${to_ms} ms.`);
    const n = Math.min(16, Math.max(2, frames));
    if (F.length > n) F = Array.from({ length: n }, (_, i) => F[Math.round(i * (F.length - 1) / (n - 1))]);
    const [pw, ph] = j.picture || [1280, 800];
    return {
      s,
      j,
      shots: F.map(f => ({ t: secs(f.t), b: fs.readFileSync(path.join(dir, 'step-' + String(s.n).padStart(2, '0'), 'film', f.f)).toString('base64') })),
      box: box ? frameBox([box[0] / pw, box[1] / ph, box[2] / pw, box[3] / ph]) : s.box,
      v: { w: pw, h: ph },
    };
  }

  async film(a) {
    const o = this.stills(a);
    return { text: `Step ${o.s.n}, ${o.s.kind}. Measured: ${JSON.stringify(o.s.measured)}`, images: [await this.layStrip(o.shots, o.box, null, o.v)] };
  }

  async pair({ run, a, b, moment }) {
    const p = this.stills({ run, frames: 8, ...a });
    const q = this.stills({ run, frames: 8, ...b });
    const box = [0, 1].map(i => Math.min(p.box[i], q.box[i])).concat([2, 3].map(i => Math.max(p.box[i], q.box[i])));
    const A = await this.layStrip(p.shots, box, null, p.v);
    const B = await this.layStrip(q.shots, box, null, q.v);
    const sig = JSON.stringify([a, b]);
    const was = this.order.get(sig);
    const flip = was == null ? Math.random() < 0.5 : !was;
    this.order.set(sig, flip);
    const id = 'pair-' + Math.random().toString(36).slice(2, 7);
    const img = await composeSideBySideNative(flip ? B : A, flip ? A : B);
    const dir = path.resolve(run || 'user-stage-run', 'pairs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id + '.jpg'), Buffer.from(img, 'base64'));
    this.pairs[id] = { img, moment: moment || '', key: flip ? { one: 'b', two: 'a' } : { one: 'a', two: 'b' }, votes: [], file: path.join(dir, id + '.json') };
    return { text: `Made ${id}. Which is which stays hidden until people have picked; then read ${path.join(dir, id + '.json')}.` };
  }

  async journal({ visitor, run }) {
    const { dir, j } = this.journalOf(visitor, run);
    const q = s => s ? `"${s}"` : '-';
    return {
      text: [
        `${j.visitor}, ${j.surface || 'web'} (${j.device}), ${j.lifecycle || 'cold_stranger'}${j.control ? ', CONTROL (feel removed)' : ''}. Machine at rest: ${j.machine_frame_ms} ms/frame.`,
        'First impression: ' + JSON.stringify(j.first),
        ...(j.steps || []).map(s => `\n#${s.n} ${s.kind}${s.at ? ' at ' + s.at : ''}${s.text ? ' ' + q(s.text) : ''} on ${s.page}\n  thinking: ${q(s.thinking)}\n  expected: ${q(s.expect)}${s.sure ? '\n  sure: ' + s.sure + (s.nearly ? ', nearly ' + s.nearly : '') + (s.wandered ? ' (WANDERED)' : '') + (s.slipped ? ' (SLIPPED)' : '') : ''}${s.proxies?.length ? '\n  proxies: ' + s.proxies.join(', ') : ''}${s.appraisal ? '\n  appraisal: ' + JSON.stringify(s.appraisal) : ''}${s.reaction ? '\n  afterwards: ' + q(s.reaction) : ''}${s.recall ? '\n  retrospective recall: ' + q(s.recall) : ''}${s.muttered ? '\n  muttered: ' + s.muttered.map(q).join(' ') : ''}${s.held ? '\n  stopped: ' + s.held : ''}${s.told?.length ? '\n  told: ' + s.told.join(' ') : ''}\n  measured: ${JSON.stringify(s.measured)}`),
        '\nExit: ' + JSON.stringify(j.exit, null, 1),
        j.security_events?.length ? 'Security events (IPI): ' + JSON.stringify(j.security_events) : '',
        j.errors?.length ? 'Errors: ' + JSON.stringify(j.errors.slice(0, 20)) : '',
        'Files: ' + dir,
      ].filter(Boolean).join('\n'),
    };
  }

  async signin({ name, url, ttl_hours = 24 }) {
    if (!name || !url) throw new Say('Give the sign-in a name and the url of the sign-in page.');
    let b;
    try { b = await launchChromium(true); } catch { throw new Say('A headed browser window could not be opened on this machine.'); }
    const c = await b.newContext({ viewport: null });
    const p = await c.newPage();
    await p.goto(url);
    const end = Date.now() + 10 * 60e3;
    let st = null;
    while (Date.now() < end && b.isConnected() && c.pages().length) {
      try { st = await c.storageState({ indexedDB: true }); } catch {
        try { st = await c.storageState(); } catch { break; }
      }
      await sleep(700);
    }
    await b.close().catch(() => {});
    if (!st) throw new Say('Nothing was saved.');
    const file = saveEncryptedSignin({ name, storageState: st, ttl_hours });
    return { text: `Saved encrypted sign-in "${name}" (AES-256-GCM, TTL ${ttl_hours}h) at ${file}. Use signed_in: "${name}" in open.` };
  }

  async theater_url() {
    const url = await this.theater.ensureStarted();
    return { text: `Live Observation Room: ${url}`, url };
  }

  async theater_approve({ visitor, allow_label }) {
    const v = this.get(visitor);
    v.adapter.allowLabel?.(allow_label);
    this.theater.markApproved(v.id, allow_label);
    return { text: `Approved "${allow_label}" for ${visitor}.` };
  }

  async shut(name, snapshot_to = null) {
    const v = this.visits.get(slug(name));
    if (v) {
      if (snapshot_to) await v.adapter.snapshotState(path.resolve(snapshot_to)).catch(() => {});
      this.visits.delete(slug(name));
      await v.adapter.close().catch(() => {});
    }
  }

  async close({ visitor, snapshot_to } = {}) {
    if (visitor) {
      await this.shut(visitor, snapshot_to);
      return { text: 'Closed.' };
    }
    for (const k of [...this.visits.keys()]) await this.shut(k);
    await this.theater.close().catch(() => {});
    await this.browser?.close().catch(() => {});
    this.browser = null;
    return { text: 'Everyone has gone home.' };
  }

  async recall(a) { return buildOrSaveRecall(a); }
  async dialogue({ run }) { const { transcript } = await import('./dialogue.mjs'); return { text: transcript(run) }; }
  async sort(a) { const { sort } = await import('./dialogue.mjs'); try { return { text: sort(a) }; } catch (e) { throw e.plain ? new Say(e.message) : e instanceof SyntaxError ? new Say('Invalid JSON: ' + e.message) : e; } }
  async adjudicate(a) { const { adjudicate } = await import('./dialogue.mjs'); try { return { text: adjudicate(a) }; } catch (e) { throw e.plain ? new Say(e.message) : e; } }
  async report(a) {
    const { build } = await import('./report.mjs');
    try { return { text: await build({ ...a, shrink: (b, box, w) => cropBuffer(b, box, w) }) }; }
    catch (e) { throw e.plain ? new Say(e.message) : e instanceof SyntaxError ? new Say('findings.json is not valid JSON: ' + e.message) : e.code === 'ENOENT' ? new Say('File not found: ' + e.path) : e; }
  }
  async diff_runs(a) { const { diffRuns } = await import('./diff.mjs'); return diffRuns(a); }
  async export_repro(a) { const { exportRepro } = await import('./repro.mjs'); return exportRepro(a); }
  async context_load(a) { const { loadContext } = await import('./context.mjs'); return loadContext(a); }
  async context_save(a) { const { saveContext } = await import('./context.mjs'); return saveContext(a); }
  async context_new_run(a) { const { newRun } = await import('./context.mjs'); return newRun(a); }
  async context_decay(a) { const { contextDecay } = await import('./memory.mjs'); return contextDecay(a); }
  async calibration_record(a) { const { recordCalibration } = await import('./calibration.mjs'); return recordCalibration(a); }
  async calibration_funnel(a) { const { recordFunnelConcordance } = await import('./calibration.mjs'); return recordFunnelConcordance(a); }
  async setup(a) { return { text: setup(a) }; }
}

const queues = new Map();
export async function call(stage, name, args = {}) {
  if (args.nearly_x != null && args.nearly_y == null) delete args.nearly_x;
  if (!ALL_TOOLS.some(t => t.name === name) && name !== 'resume_interrupted') {
    throw new Say(`There is no tool called ${name}.`);
  }
  const k = name.startsWith('context_') || name.startsWith('calibration_')
    ? 'context'
    : ['open', 'close', 'setup', 'theater_url'].includes(name) ? '*' : slug(args.visitor || '*');
  const prev = queues.get(k) || Promise.resolve();
  const p = prev.catch(() => {}).then(() => stage[name](args));
  queues.set(k, p);
  return p;
}
