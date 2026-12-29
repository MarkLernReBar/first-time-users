// Live Observation Room Theater: zero-dependency HTTP + RFC 6455 WebSocket live streaming UI.
// Broadcasts synchronized multi-surface frames (raw + perceived), gaze fixations, live muttering,
// 5D appraisal ECG, and director hold-approval controls.
import http from 'node:http';
import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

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

export class ObservationTheater {
  constructor({ onApprove } = {}) {
    this.token = crypto.randomBytes(16).toString('hex');
    this.server = null;
    this.port = null;
    this.clients = new Set();
    this.stateByVisitor = new Map();
    this.onApprove = onApprove || (() => {});
  }

  async ensureStarted() {
    if (this.server) return this.url;
    this.server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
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
      if (req.method === 'POST' && u.pathname === '/api/approve') {
        let body = '';
        req.on('data', c => (body += c));
        req.on('end', () => {
          try {
            const { visitor, allow_label } = JSON.parse(body || '{}');
            this.onApprove(visitor, allow_label);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true }));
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
      // Send initial snapshot immediately.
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
    if (id) {
      const cur = this.stateByVisitor.get(id) || {
        visitor: id,
        surface: event.surface || 'web',
        lifecycle: event.lifecycle || 'cold_stranger',
        steps: [],
        ecg: [],
      };
      Object.assign(cur, {
        surface: event.surface || cur.surface,
        lifecycle: event.lifecycle || cur.lifecycle,
        step: event.step ?? cur.step,
        action: event.action || cur.action,
        caption: event.caption ?? cur.caption,
        held: event.held ?? null,
        rawImage: event.rawImage ?? cur.rawImage,
        perceivedImage: event.perceivedImage ?? cur.perceivedImage,
        fixation: event.fixation ?? cur.fixation,
        appraisal: event.appraisal ?? cur.appraisal,
        updatedAt: Date.now(),
      });
      if (event.appraisal) {
        cur.ecg = [...(cur.ecg || []), { step: cur.step || 0, frustration: event.appraisal.frustration, trust: event.appraisal.trust }].slice(-25);
      }
      this.stateByVisitor.set(id, cur);
    }

    if (!this.clients.size) return;
    const frame = encodeWsFrame(JSON.stringify({ type: 'event', ...event }));
    for (const sock of [...this.clients]) {
      try { sock.write(frame); } catch { this.clients.delete(sock); }
    }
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
<title>User Stage — Live Observation Room</title>
<style>
:root{--bg:#0e1215;--card:#171d22;--ink:#ebf0f2;--soft:#8d9ca4;--line:#28333b;--bad:#ff6b5b;--good:#5fd194;--accent:#5ec2e6}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,sans-serif}
header{display:flex;align-items:center;gap:16px;padding:14px 22px;border-bottom:1px solid var(--line)}
header h1{font-size:17px;margin:0}header .pill{font-size:12px;padding:3px 9px;border-radius:99px;background:#1e2a30;color:var(--accent)}
header button{margin-left:auto;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:6px 12px;cursor:pointer}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;padding:18px 22px}
.v{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.vh{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line)}
.vh b{font-size:15px}.meta{color:var(--soft);font-size:12px}
.frame{position:relative;background:#080a0c;min-height:220px}.frame img{display:block;width:100%;height:auto}
.gaze{position:absolute;width:24px;height:24px;border:2.5px solid var(--bad);border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 0 0 2px rgba(255,255,255,.7)}
.cap{padding:10px 14px;font-size:13.5px;min-height:46px;border-top:1px solid var(--line)}
.bar{display:flex;gap:12px;align-items:center;padding:8px 14px;font-size:12px;color:var(--soft);border-top:1px solid var(--line)}
.hold{background:#3a1d1a;color:#ffd0ca;padding:8px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px}
.hold button{background:var(--accent);color:#061217;border:0;border-radius:6px;padding:5px 10px;font-weight:600;cursor:pointer}
</style></head><body>
<header><h1>User Stage — Live Observation Room</h1><span class="pill" id="st">Connecting…</span>
<button id="mode">View: Perceived (Fovea/CVD)</button></header>
<main id="grid"><p style="color:var(--soft)">Waiting for visitors to arrive on stage…</p></main>
<script>
const TOKEN='__TOKEN__';let showRaw=false;const S=new Map();
const modeBtn=document.getElementById('mode');
modeBtn.onclick=()=>{showRaw=!showRaw;modeBtn.textContent=showRaw?'View: Raw Screen':'View: Perceived (Fovea/CVD)';render()};
function ecgSvg(pts){if(!pts||!pts.length)return '';const w=140,h=28,x=i=>pts.length<2?w/2:4+i*(w-8)/(pts.length-1),y=v=>h-4-(Math.min(10,v)/10)*(h-8);return '<svg width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><path fill="none" stroke="#ff6b5b" stroke-width="1.8" d="'+pts.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(p.frustration||0).toFixed(1)).join('')+'"/></svg>';}
function render(){const g=document.getElementById('grid');if(!S.size)return;g.innerHTML='';for(const v of S.values()){
  const img=showRaw?(v.rawImage||v.perceivedImage):(v.perceivedImage||v.rawImage);
  const el=document.createElement('section');el.className='v';
  el.innerHTML='<div class="vh"><div><b>'+v.visitor+'</b> <span class="meta">('+v.surface+' · '+v.lifecycle+')</span></div><span class="meta">Step '+(v.step||0)+'</span></div>'+
    '<div class="frame">'+(img?'<img src="data:image/jpeg;base64,'+img+'">':'')+(v.fixation?'<i class="gaze" style="left:'+(v.fixation[0]*100)+'%;top:'+(v.fixation[1]*100)+'%"></i>':'')+'</div>'+
    (v.held?'<div class="hold"><span>Held: '+v.held+'</span><button data-v="'+v.visitor+'" data-l="'+v.held.replace(/"/g,'&quot;')+'">Approve button</button></div>':'')+
    '<div class="cap">'+(v.caption||'Looking…')+'</div>'+
    '<div class="bar"><span>Frustration: '+(v.appraisal?.frustration??0)+'</span><span>Trust: '+(v.appraisal?.trust??5)+'</span><span style="margin-left:auto">'+ecgSvg(v.ecg)+'</span></div>';
  el.querySelectorAll('.hold button').forEach(b=>b.onclick=()=>fetch('/api/approve?token='+TOKEN,{method:'POST',body:JSON.stringify({visitor:b.dataset.v,allow_label:b.dataset.l})}));
  g.appendChild(el);
}}
const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?token='+TOKEN);
ws.onopen=()=>document.getElementById('st').textContent='Live';
ws.onclose=()=>document.getElementById('st').textContent='Disconnected';
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==='snapshot'){for(const v of m.visitors)S.set(v.visitor,v);render();}else if(m.type==='event'&&m.visitor){const cur=S.get(m.visitor)||{visitor:m.visitor,ecg:[]};Object.assign(cur,m);if(m.appraisal)cur.ecg=[...(cur.ecg||[]),{frustration:m.appraisal.frustration}].slice(-25);S.set(m.visitor,cur);render();}};
</script></body></html>`;
