// Live Observation Room Theater: zero-dependency HTTP + RFC 6455 WebSocket live streaming UI.
// Broadcasts synchronized multi-surface frames (raw + perceived), perception filter metadata,
// gaze fixations, step history, inline H.264 MP4 step replay, rescaled frustration sparkline,
// and live director hold-approval controls.
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_HISTORY_STEPS = 30;
const SAFE_VISITOR_RE = /^[a-z0-9._-]+$/i;

function encodeWsFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

/**
 * Formats a concise human-readable label for a visitor's active perceptual filter stack.
 * Examples: "skims + deuteranopia", "skims", "sharp (same as raw)", "sharp + protanopia + glare".
 */
export function describePerceptionFilter({ eyes = 'skims', perception = {}, softKeyboard = false } = {}) {
  const mode = String(eyes || 'skims');
  if (mode === 'blind_screen_reader') return 'blind screen reader (zero pixels)';
  const filters = [];
  if (perception?.cvd) filters.push(String(perception.cvd).toLowerCase());
  if (perception?.cataract) filters.push('cataract');
  if (perception?.glare) filters.push('glare');
  if (softKeyboard || perception?.soft_keyboard) filters.push('soft keyboard');
  if (mode === 'sharp') {
    return filters.length ? `sharp + ${filters.join(' + ')}` : 'sharp (same as raw)';
  }
  return [mode, ...filters].join(' + ');
}

function parseByteRange(rangeHeader, totalSize) {
  const m = String(rangeHeader || '').match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return null;
  const [, rawStart, rawEnd] = m;
  if (rawStart === '' && rawEnd === '') return null;
  let start, end;
  if (rawStart === '') {
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return { invalid: true };
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === '' ? totalSize - 1 : Math.min(totalSize - 1, Number(rawEnd));
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || start > end) {
    return { invalid: true };
  }
  return { start, end };
}

function isReadableFile(p) {
  if (!p || typeof p !== 'string') return false;
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function extractHeldLabel(held) {
  const s = String(held || '').trim();
  const m = s.match(/about to press\s+"([^"]+)"/i);
  return m ? m[1] : s;
}

export class ObservationTheater {
  constructor({ onApprove, resolveClip } = {}) {
    this.token = crypto.randomBytes(16).toString('hex');
    this.server = null;
    this.port = null;
    this.clients = new Set();
    this.stateByVisitor = new Map();
    this.clips = new Map();
    this.onApprove = onApprove || (() => {});
    this.resolveClip = resolveClip || (() => null);
  }

  getClipPath(visitor, step) {
    const key = `${visitor}:${step}`;
    const direct = this.clips.get(key);
    if (isReadableFile(direct)) return direct;
    const resolved = this.resolveClip(visitor, step);
    return isReadableFile(resolved) ? resolved : null;
  }

  broadcast(payload) {
    if (!this.clients.size) return;
    const frame = encodeWsFrame(JSON.stringify(payload));
    for (const sock of [...this.clients]) {
      try { sock.write(frame); } catch { this.clients.delete(sock); }
    }
  }

  markApproved(visitor, allowLabel) {
    const cur = this.stateByVisitor.get(visitor);
    if (cur) {
      cur.approvedLabel = allowLabel || cur.held || 'Approved';
      const last = cur.steps.at(-1);
      if (last && last.held) last.approvedLabel = cur.approvedLabel;
      cur.updatedAt = Date.now();
    }
    this.broadcast({ type: 'approved', visitor, allow_label: allowLabel || cur?.held || 'Approved' });
  }

  serveClip(req, res, u) {
    const visitor = (u.searchParams.get('visitor') || '').trim();
    const stepRaw = (u.searchParams.get('step') || '').trim();
    if (!visitor || !SAFE_VISITOR_RE.test(visitor) || !/^\d+$/.test(stepRaw)) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ error: 'Invalid visitor or step parameter' }));
    }
    const clipPath = this.getClipPath(visitor, Number(stepRaw));
    if (!clipPath) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ error: 'Clip not found' }));
    }
    const stat = fs.statSync(clipPath);
    const total = stat.size;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const parsed = parseByteRange(rangeHeader, total);
      if (parsed?.invalid) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${total}`);
        return res.end();
      }
      if (parsed) {
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`);
        res.setHeader('Content-Length', parsed.end - parsed.start + 1);
        if (req.method === 'HEAD') return res.end();
        const stream = fs.createReadStream(clipPath, { start: parsed.start, end: parsed.end });
        stream.on('error', () => { if (!res.headersSent) res.statusCode = 500; res.end(); });
        return stream.pipe(res);
      }
    }

    res.statusCode = 200;
    res.setHeader('Content-Length', total);
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(clipPath);
    stream.on('error', () => { if (!res.headersSent) res.statusCode = 500; res.end(); });
    return stream.pipe(res);
  }

  async ensureStarted() {
    if (this.server) return this.url;
    this.server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/favicon.ico') {
        res.statusCode = 204;
        return res.end();
      }
      if (u.searchParams.get('token') !== this.token && req.headers['x-theater-token'] !== this.token) {
        res.statusCode = 403;
        return res.end('Forbidden: invalid theater token');
      }
      if (req.method === 'GET' && u.pathname === '/theater') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.end(THEATER_HTML.replace('__TOKEN__', this.token));
      }
      if (req.method === 'GET' && u.pathname === '/api/state') {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ visitors: [...this.stateByVisitor.values()] }));
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && u.pathname === '/api/clip') {
        return this.serveClip(req, res, u);
      }
      if (req.method === 'POST' && u.pathname === '/api/approve') {
        let body = '';
        req.on('data', c => (body += c));
        req.on('end', () => {
          try {
            const { visitor, allow_label } = JSON.parse(body || '{}');
            this.onApprove(visitor, allow_label);
            if (visitor) this.markApproved(visitor, allow_label);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, visitor, allow_label }));
          } catch (e) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: e.message }));
          }
        });
        return;
      }
      res.statusCode = 404;
      res.end('Not found');
    });

    this.server.on('upgrade', (req, socket) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/ws' || u.searchParams.get('token') !== this.token) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const key = req.headers['sec-websocket-key'];
      if (!key) { socket.destroy(); return; }
      const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
      );
      this.clients.add(socket);
      try {
        socket.write(encodeWsFrame(JSON.stringify({ type: 'snapshot', visitors: [...this.stateByVisitor.values()] })));
      } catch {}
      socket.on('close', () => this.clients.delete(socket));
      socket.on('error', () => this.clients.delete(socket));
    });

    await new Promise(resolve => {
      this.server.listen(0, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve();
      });
    });
    return this.url;
  }

  get url() {
    return this.port ? `http://127.0.0.1:${this.port}/theater?token=${this.token}` : null;
  }

  publish(event) {
    const id = event.visitor;
    const { clipPath, ...wireEvent } = event;
    if (id) {
      const cur = this.stateByVisitor.get(id) || {
        visitor: id,
        surface: event.surface || 'web',
        lifecycle: event.lifecycle || 'cold_stranger',
        eyes: event.eyes || 'skims',
        perception: event.perception || {},
        filterLabel: describePerceptionFilter({ eyes: event.eyes, perception: event.perception, softKeyboard: event.softKeyboard }),
        step: 0,
        steps: [],
        ecg: [],
      };

      const stepNum = event.step != null ? Number(event.step) : (cur.step || 0);
      if (clipPath && isReadableFile(clipPath) && stepNum > 0) {
        this.clips.set(`${id}:${stepNum}`, clipPath);
      }
      const hasClip = Boolean(event.hasClip ?? (stepNum > 0 && this.getClipPath(id, stepNum)));
      const eyes = event.eyes ?? cur.eyes ?? 'skims';
      const perception = event.perception ?? cur.perception ?? {};
      const softKeyboard = event.softKeyboard ?? cur.softKeyboard ?? false;
      const filterLabel = event.filterLabel ?? describePerceptionFilter({ eyes, perception, softKeyboard });
      const held = 'held' in event ? (event.held ?? null) : (event.step != null && event.step !== cur.step ? null : (cur.held ?? null));
      const heldLabel = held ? (event.heldLabel || extractHeldLabel(held)) : null;
      const approvedLabel = 'approvedLabel' in event
        ? event.approvedLabel
        : (held && held !== cur.held ? null : (!held ? null : (cur.approvedLabel ?? null)));

      Object.assign(cur, {
        surface: event.surface || cur.surface,
        lifecycle: event.lifecycle || cur.lifecycle,
        eyes,
        perception,
        softKeyboard,
        filterLabel,
        step: stepNum,
        action: event.action || cur.action,
        caption: event.caption ?? cur.caption,
        held,
        heldLabel,
        approvedLabel,
        rawImage: event.rawImage ?? cur.rawImage,
        perceivedImage: event.perceivedImage ?? cur.perceivedImage,
        fixation: event.fixation ?? cur.fixation,
        appraisal: event.appraisal ?? cur.appraisal,
        hasClip,
        updatedAt: Date.now(),
      });

      if (event.appraisal) {
        cur.ecg = [...(cur.ecg || []), { step: stepNum, frustration: event.appraisal.frustration, trust: event.appraisal.trust }].slice(-25);
      }

      if (stepNum > 0 || cur.steps.length === 0) {
        const idx = cur.steps.findIndex(st => st.step === stepNum);
        const existing = idx >= 0 ? cur.steps[idx] : null;
        const stepHeld = 'held' in event ? (event.held ?? null) : (existing?.held ?? null);
        const stepEntry = {
          step: stepNum,
          action: event.action ?? existing?.action ?? cur.action ?? 'look',
          caption: event.caption ?? existing?.caption ?? cur.caption ?? '',
          held: stepHeld,
          heldLabel: stepHeld ? (event.heldLabel || extractHeldLabel(stepHeld)) : null,
          approvedLabel: 'approvedLabel' in event
            ? event.approvedLabel
            : (stepHeld && stepHeld !== existing?.held ? null : (existing?.approvedLabel ?? approvedLabel)),
          rawImage: event.rawImage ?? existing?.rawImage ?? cur.rawImage ?? null,
          perceivedImage: event.perceivedImage ?? existing?.perceivedImage ?? cur.perceivedImage ?? null,
          fixation: event.fixation ?? existing?.fixation ?? cur.fixation ?? null,
          appraisal: event.appraisal ?? existing?.appraisal ?? cur.appraisal ?? null,
          hasClip: Boolean(hasClip || existing?.hasClip),
          updatedAt: cur.updatedAt,
        };
        if (idx >= 0) cur.steps[idx] = stepEntry;
        else cur.steps.push(stepEntry);
        if (cur.steps.length > MAX_HISTORY_STEPS) {
          cur.steps = cur.steps.slice(-MAX_HISTORY_STEPS);
        }
      }

      this.stateByVisitor.set(id, cur);

      Object.assign(wireEvent, {
        surface: cur.surface,
        lifecycle: cur.lifecycle,
        eyes: cur.eyes,
        perception: cur.perception,
        filterLabel: cur.filterLabel,
        step: stepNum,
        held: cur.held,
        heldLabel: cur.heldLabel,
        approvedLabel: cur.approvedLabel,
        hasClip,
        updatedAt: cur.updatedAt,
      });
    }

    this.broadcast({ type: 'event', ...wireEvent });
  }

  async close() {
    for (const s of this.clients) { try { s.destroy(); } catch {} }
    this.clients.clear();
    if (this.server) {
      await new Promise(r => this.server.close(() => r()));
      this.server = null;
      this.port = null;
    }
  }
}

const THEATER_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,">
<title>User Stage — Live Observation Room</title>
<style>
:root{--bg:#0e1215;--card:#171d22;--ink:#ebf0f2;--soft:#8d9ca4;--line:#28333b;--bad:#ff6b5b;--good:#5fd194;--accent:#5ec2e6;--warn:#f5b95b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,sans-serif}
header{display:flex;align-items:center;gap:14px;padding:12px 22px;border-bottom:1px solid var(--line);flex-wrap:wrap}
header h1{font-size:17px;margin:0}
.pill{font-size:12px;padding:3px 10px;border-radius:99px;background:#1e2a30;color:var(--accent);font-weight:500}
.pill.live{background:#142c22;color:var(--good)}
.pill.warn{background:#332613;color:var(--warn)}
.seg{margin-left:auto;display:inline-flex;background:#0c1013;border:1px solid var(--line);border-radius:9px;padding:3px;gap:3px}
.seg button{background:transparent;color:var(--soft);border:0;border-radius:6px;padding:5px 12px;font-size:13px;font-weight:500;cursor:pointer}
.seg button:hover{color:var(--ink)}
.seg button.active{background:var(--accent);color:#061217;font-weight:600}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(440px,1fr));gap:16px;padding:18px 22px}
.v{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.vh{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.vh-left{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.vh b{font-size:15px}.meta{color:var(--soft);font-size:12px}
.badge{font-size:11.5px;padding:2px 8px;border-radius:99px;background:#1c2c34;color:var(--accent);border:1px solid #2b4450}
.badge.same{background:#1d2328;color:var(--soft);border-color:var(--line)}
.frame{position:relative;background:#080a0c;min-height:220px;display:flex;align-items:center;justify-content:center}
.frame img,.frame video{display:block;width:100%;height:auto;max-height:540px}
.gaze{position:absolute;width:24px;height:24px;border:2.5px solid var(--bad);border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 0 0 2px rgba(255,255,255,.7)}
.controls{display:flex;align-items:center;gap:6px;padding:8px 14px;background:#12171c;border-top:1px solid var(--line);flex-wrap:wrap}
.controls button{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:4px 9px;font-size:12px;cursor:pointer}
.controls button:hover:not(:disabled){border-color:var(--accent)}
.controls button:disabled{opacity:.42;cursor:default}
.controls button.on{background:var(--accent);color:#061217;border-color:var(--accent);font-weight:600}
.controls .step-label{font-size:12px;color:var(--soft);margin:0 4px}
.controls .clip-btn{margin-left:auto}
.cap{padding:10px 14px;font-size:13.5px;min-height:46px;border-top:1px solid var(--line)}
.bar{display:flex;gap:14px;align-items:center;padding:8px 14px;font-size:12px;color:var(--soft);border-top:1px solid var(--line)}
.ecg-wrap{margin-left:auto;display:flex;align-items:center;gap:6px}
.ecg-scale{font-size:10.5px;color:var(--soft);opacity:.8}
.hold{background:#3a1d1a;color:#ffd0ca;padding:8px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px;border-top:1px solid #592b26}
.hold.approved{background:#142d22;color:#b8f0d0;border-top-color:#24543d}
.hold button{background:var(--accent);color:#061217;border:0;border-radius:6px;padding:5px 11px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0}
.hold button:disabled{opacity:.65;cursor:default}
.approved-tag{font-size:12px;font-weight:600;color:var(--good)}
</style></head><body>
<header>
  <h1>User Stage — Live Observation Room</h1>
  <span class="pill warn" id="st">Connecting…</span>
  <div class="seg" id="mode-toggle" role="group" aria-label="View mode">
    <button type="button" id="mode-perceived" data-mode="perceived" class="active" aria-pressed="true">Perceived</button>
    <button type="button" id="mode-raw" data-mode="raw" aria-pressed="false">Raw</button>
  </div>
</header>
<main id="grid"><p style="color:var(--soft)">Waiting for visitors to arrive on stage…</p></main>
<script>
const TOKEN='__TOKEN__';
let showRaw=false;
const S=new Map();
const UI=new Map();

function esc(s){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function uiOf(id){if(!UI.has(id))UI.set(id,{selectedStep:null,playClip:false});return UI.get(id);}

function setMode(raw){
  showRaw=Boolean(raw);
  document.body.dataset.mode=showRaw?'raw':'perceived';
  const pBtn=document.getElementById('mode-perceived');
  const rBtn=document.getElementById('mode-raw');
  pBtn.classList.toggle('active',!showRaw);
  pBtn.setAttribute('aria-pressed',String(!showRaw));
  rBtn.classList.toggle('active',showRaw);
  rBtn.setAttribute('aria-pressed',String(showRaw));
  for(const u of UI.values())u.playClip=false;
  render();
}
document.body.dataset.mode='perceived';
document.getElementById('mode-perceived').onclick=()=>setMode(false);
document.getElementById('mode-raw').onclick=()=>setMode(true);

function ecgSvg(pts){
  if(!pts||!pts.length)return '';
  const w=148,h=32,pad=4;
  const peak=Math.max(4,...pts.map(p=>Number(p.frustration||0)));
  const x=i=>pts.length<2?w/2:pad+i*(w-pad*2)/(pts.length-1);
  const y=v=>h-pad-(Math.min(peak,Math.max(0,Number(v||0)))/peak)*(h-pad*2);
  const last=pts[pts.length-1];
  const lx=x(pts.length-1).toFixed(1),ly=y(last.frustration||0).toFixed(1);
  const d=pts.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(p.frustration||0).toFixed(1)).join('');
  return '<span class="ecg-wrap"><span class="ecg-scale">0–'+peak+'</span><svg class="ecg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" data-scale="0..'+peak+'">'+
    '<line x1="'+pad+'" y1="'+(h-pad)+'" x2="'+(w-pad)+'" y2="'+(h-pad)+'" stroke="#28333b" stroke-width="1"/>'+
    (pts.length>1?'<path fill="none" stroke="#ff6b5b" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="'+d+'"/>':'')+
    '<circle cx="'+lx+'" cy="'+ly+'" r="2.8" fill="#ff6b5b"/></svg></span>';
}

function upsertStep(cur,m){
  cur.steps=cur.steps||[];
  const stepNum=m.step!=null?Number(m.step):(cur.step||0);
  if(stepNum<=0&&cur.steps.length>0)return;
  const idx=cur.steps.findIndex(st=>st.step===stepNum);
  const prev=idx>=0?cur.steps[idx]:null;
  const entry={
    step:stepNum,
    action:m.action??prev?.action??cur.action??'look',
    caption:m.caption??prev?.caption??cur.caption??'',
    held:'held' in m?(m.held??null):(prev?.held??null),
    heldLabel:'heldLabel' in m?(m.heldLabel??null):(prev?.heldLabel??null),
    approvedLabel:'approvedLabel' in m?m.approvedLabel:(prev?.approvedLabel??cur.approvedLabel??null),
    rawImage:m.rawImage??prev?.rawImage??cur.rawImage??null,
    perceivedImage:m.perceivedImage??prev?.perceivedImage??cur.perceivedImage??null,
    fixation:m.fixation??prev?.fixation??cur.fixation??null,
    appraisal:m.appraisal??prev?.appraisal??cur.appraisal??null,
    hasClip:Boolean(m.hasClip||prev?.hasClip),
  };
  if(idx>=0)cur.steps[idx]=entry;else cur.steps.push(entry);
  if(cur.steps.length>30)cur.steps=cur.steps.slice(-30);
}

function activeStepOf(v,u){
  const list=v.steps&&v.steps.length?v.steps:[{
    step:v.step||0,action:v.action||'look',caption:v.caption||'',held:v.held||null,
    heldLabel:v.heldLabel||null,
    approvedLabel:v.approvedLabel||null,rawImage:v.rawImage||null,perceivedImage:v.perceivedImage||null,
    fixation:v.fixation||null,appraisal:v.appraisal||null,hasClip:Boolean(v.hasClip),
  }];
  let idx=list.length-1;
  if(u.selectedStep!=null){
    const found=list.findIndex(s=>s.step===u.selectedStep);
    if(found>=0)idx=found;else u.selectedStep=null;
  }
  return {list,idx,cur:list[idx],isLive:u.selectedStep==null||idx===list.length-1};
}

function render(){
  const g=document.getElementById('grid');
  if(!S.size)return;
  g.innerHTML='';
  for(const v of S.values()){
    const u=uiOf(v.visitor);
    const {list,idx,cur,isLive}=activeStepOf(v,u);
    if(u.playClip&&!cur.hasClip)u.playClip=false;
    const img=showRaw?(cur.rawImage||cur.perceivedImage):(cur.perceivedImage||cur.rawImage);
    const filterText=v.filterLabel||'skims';
    const isSameAsRaw=/same as raw/i.test(filterText);
    const clipUrl='/api/clip?visitor='+encodeURIComponent(v.visitor)+'&step='+encodeURIComponent(cur.step)+'&token='+encodeURIComponent(TOKEN);
    const el=document.createElement('section');
    el.className='v';
    el.dataset.visitor=v.visitor;

    const frameHtml=u.playClip&&cur.hasClip
      ?'<video class="clip" controls autoplay loop muted playsinline src="'+clipUrl+'"></video>'
      :((img?'<img src="data:image/jpeg;base64,'+img+'" alt="'+esc(v.visitor)+' step '+cur.step+'">':'<span class="meta">No visual frame</span>')+
        (cur.fixation?'<i class="gaze" style="left:'+(cur.fixation[0]*100)+'%;top:'+(cur.fixation[1]*100)+'%"></i>':''));

    let holdHtml='';
    if(cur.held){
      const actionLabel=cur.heldLabel||cur.held;
      if(cur.approvedLabel){
        holdHtml='<div class="hold approved" data-state="approved"><span>Approved: '+esc(cur.approvedLabel)+'</span><span class="approved-tag">Approved ✓</span></div>';
      }else{
        holdHtml='<div class="hold" data-state="held"><span>Held: '+esc(cur.held)+'</span><button type="button" class="approve-btn" data-v="'+esc(v.visitor)+'" data-step="'+cur.step+'" data-l="'+esc(actionLabel)+'">Approve action</button></div>';
      }
    }

    el.innerHTML=
      '<div class="vh"><div class="vh-left"><b>'+esc(v.visitor)+'</b> <span class="meta">('+esc(v.surface)+' · '+esc(v.lifecycle)+')</span>'+
      '<span class="badge'+(isSameAsRaw?' same':'')+'" data-filter-badge>'+esc(filterText)+'</span></div>'+
      '<span class="meta">'+(isLive?'Live · ':'History · ')+'Step '+cur.step+(cur.action?' ('+esc(cur.action)+')':'')+'</span></div>'+
      '<div class="frame">'+frameHtml+'</div>'+
      '<div class="controls">'+
        '<button type="button" class="prev-btn"'+(idx<=0?' disabled':'')+'>&lt; Prev</button>'+
        '<span class="step-label">'+(idx+1)+' / '+list.length+'</span>'+
        '<button type="button" class="next-btn"'+(idx>=list.length-1?' disabled':'')+'>Next &gt;</button>'+
        '<button type="button" class="live-btn'+(isLive?' on':'')+'">Live</button>'+
        (cur.hasClip?'<button type="button" class="clip-btn'+(u.playClip?' on':'')+'">'+(u.playClip?'Show still':'Play clip')+'</button>':'')+
      '</div>'+
      holdHtml+
      '<div class="cap">'+esc(cur.caption||'Looking…')+'</div>'+
      '<div class="bar"><span>Frustration: '+(cur.appraisal?.frustration??v.appraisal?.frustration??0)+'</span><span>Trust: '+(cur.appraisal?.trust??v.appraisal?.trust??5)+'</span>'+ecgSvg(v.ecg)+'</div>';

    el.querySelector('.prev-btn').onclick=()=>{if(idx>0){u.selectedStep=list[idx-1].step;render();}};
    el.querySelector('.next-btn').onclick=()=>{if(idx<list.length-1){const nxt=list[idx+1];u.selectedStep=(idx+1===list.length-1)?null:nxt.step;render();}};
    el.querySelector('.live-btn').onclick=()=>{u.selectedStep=null;render();};
    const clipBtn=el.querySelector('.clip-btn');
    if(clipBtn)clipBtn.onclick=()=>{u.playClip=!u.playClip;render();};

    const approveBtn=el.querySelector('.approve-btn');
    if(approveBtn){
      approveBtn.onclick=async ()=>{
        const label=approveBtn.dataset.l;
        cur.approvedLabel=label;
        v.approvedLabel=label;
        render();
        try{
          const resp=await fetch('/api/approve?token='+encodeURIComponent(TOKEN),{
            method:'POST',
            headers:{'content-type':'application/json'},
            body:JSON.stringify({visitor:v.visitor,allow_label:label}),
          });
          if(!resp.ok)throw new Error('HTTP '+resp.status);
        }catch{
          cur.approvedLabel=null;
          v.approvedLabel=null;
          render();
        }
      };
    }
    g.appendChild(el);
  }
}

let ws=null,reconnectDelay=500,reconnectTimer=null;
function setStatus(text,kind){
  const st=document.getElementById('st');
  st.textContent=text;
  st.className='pill'+(kind?' '+kind:'');
}
function connectWs(){
  if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null;}
  const proto=location.protocol==='https:'?'wss://':'ws://';
  ws=new WebSocket(proto+location.host+'/ws?token='+encodeURIComponent(TOKEN));
  ws.onopen=()=>{reconnectDelay=500;setStatus('Live','live');};
  ws.onerror=()=>{try{ws.close();}catch{}};
  ws.onclose=()=>{
    setStatus('Reconnecting…','warn');
    reconnectTimer=setTimeout(connectWs,reconnectDelay);
    reconnectDelay=Math.min(5000,Math.round(reconnectDelay*1.7));
  };
  ws.onmessage=e=>{
    const m=JSON.parse(e.data);
    if(m.type==='snapshot'){
      for(const v of m.visitors)S.set(v.visitor,v);
      render();
    }else if(m.type==='approved'&&m.visitor){
      const cur=S.get(m.visitor);
      if(cur){
        cur.approvedLabel=m.allow_label||'Approved';
        const last=(cur.steps||[]).at(-1);
        if(last&&last.held)last.approvedLabel=cur.approvedLabel;
        render();
      }
    }else if(m.type==='event'&&m.visitor){
      const cur=S.get(m.visitor)||{visitor:m.visitor,ecg:[],steps:[]};
      const prevStep=cur.step;
      Object.assign(cur,m);
      if(m.step!=null&&m.step!==prevStep&&!('held' in m))cur.held=null;
      if(m.appraisal)cur.ecg=[...(cur.ecg||[]),{step:cur.step||0,frustration:m.appraisal.frustration,trust:m.appraisal.trust}].slice(-25);
      upsertStep(cur,m);
      S.set(m.visitor,cur);
      render();
    }
  };
}
connectWs();
</script></body></html>`;
