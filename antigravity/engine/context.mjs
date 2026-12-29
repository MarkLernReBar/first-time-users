// Shared persistent context across projects and hosts (Claude & Antigravity) under ~/.user-stage/context/.
// Auto-migrates existing ~/.first-time-users/ data atomically on first access.
import fs from 'node:fs';
import path from 'node:path';
import {
  homeDir,
  contextDir,
  signinsDir,
  clientTag,
  safeSlug,
  atomicWrite,
  ensureMigrated,
} from './migrate.mjs';
import { summarizeCalibration } from './calibration.mjs';

export { homeDir, contextDir, clientTag, safeSlug };

const bad = m => Object.assign(new Error(m), { plain: true });

export function normalizeUrl(raw) {
  if (!raw || !String(raw).trim()) return null;
  let s = String(raw).trim();
  if (!/^(https?|file|cli|app):/i.test(s)) {
    s = (/^(localhost|127\.|\[::1\])/.test(s) ? 'http://' : 'https://') + s;
  }
  try {
    const u = new URL(s);
    const cleaned = ['file:', 'cli:', 'app:'].includes(u.protocol)
      ? u.href
      : `${u.origin}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}`;
    return { raw: cleaned, origin: ['file:', 'cli:', 'app:'].includes(u.protocol) ? u.href : u.origin, host: u.host.toLowerCase() };
  } catch {
    return { raw: s, origin: s, host: '' };
  }
}

function normalizeWorkspace(ws) {
  if (!ws || !String(ws).trim()) return null;
  return path.resolve(String(ws).trim());
}

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function readText(filePath) {
  try { return fs.readFileSync(filePath, 'utf8'); } catch { return null; }
}

function dedupeStrings(items, caseInsensitive = false) {
  const seen = new Set();
  const out = [];
  for (const raw of items || []) {
    const v = String(raw || '').trim();
    if (!v) continue;
    const k = caseInsensitive ? v.toLowerCase() : v;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

function listCasts(ctxRoot) {
  const dir = path.join(ctxRoot, 'casts');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.md') && !f.startsWith('.'))
    .sort()
    .map(f => ({ name: f.slice(0, -3), path: path.join(dir, f) }));
}

function listSignins(home) {
  const dir = signinsDir(home);
  if (!fs.existsSync(dir)) return [];
  const names = new Set();
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('.')) continue;
    if (f.endsWith('.enc.json')) names.add(f.slice(0, -9));
    else if (f.endsWith('.json')) names.add(f.slice(0, -5));
  }
  return [...names].sort();
}

function listScenarios(productDir) {
  const dir = path.join(productDir, 'scenarios');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json') && !f.startsWith('.'))
    .sort()
    .map(f => ({ name: f.slice(0, -5), path: path.join(dir, f), spec: readJson(path.join(dir, f)) }));
}

function listMemories(productDir) {
  const dir = path.join(productDir, 'memory');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json') && !f.startsWith('.'))
    .sort()
    .map(f => {
      const m = readJson(path.join(dir, f)) || {};
      return { persona: f.slice(0, -5), sessions: m.sessions || 0, lastVisitAt: m.lastVisitAt || '' };
    });
}

function scanRuns(productDir, limit = 15) {
  const runsDir = path.join(productDir, 'runs');
  if (!fs.existsSync(runsDir)) return [];
  const entries = fs.readdirSync(runsDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.'))
    .map(d => d.name)
    .sort()
    .reverse();

  return entries.slice(0, limit).map(id => {
    const runPath = path.join(runsDir, id);
    const meta = readJson(path.join(runPath, 'run.json')) || {};
    const findings = readJson(path.join(runPath, 'findings.json'));
    const reportPath = path.join(runPath, 'report', 'index.html');
    const hasReport = fs.existsSync(reportPath);
    const hasAnswerKey = fs.existsSync(path.join(runPath, 'answer-key.md'));
    const visitors = fs.readdirSync(runPath, { withFileTypes: true })
      .filter(d => d.isDirectory() && !/-before-\d+$/.test(d.name) && !d.name.startsWith('closer-look') && fs.existsSync(path.join(runPath, d.name, 'journal.json')))
      .map(d => d.name)
      .sort();
    return {
      id,
      path: runPath,
      label: meta.label || '',
      surface: meta.surface || 'web',
      url: meta.url || '',
      createdAt: meta.createdAt || '',
      createdBy: meta.createdBy || '',
      hasAnswerKey,
      hasFindings: !!findings,
      hasReport,
      reportPath: hasReport ? reportPath : null,
      date: findings?.date || '',
      headline: findings?.headline || '',
      summary: findings?.summary || '',
      findingCount: Array.isArray(findings?.findings) ? findings.findings.length : 0,
      topFindings: Array.isArray(findings?.findings) ? findings.findings.slice(0, 5).map(f => `[w${f.weight}] ${f.title}`) : [],
      visitors,
    };
  });
}

function listProducts(ctxRoot) {
  const dir = path.join(ctxRoot, 'products');
  if (!fs.existsSync(dir)) return [];
  const dirs = fs.readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.'))
    .map(d => d.name)
    .sort();
  return dirs.map(slug => {
    const pDir = path.join(dir, slug);
    const profile = readJson(path.join(pDir, 'profile.json')) || { slug, name: slug, urls: [], workspaces: [], defaultCast: '', houseWords: [] };
    const runs = scanRuns(pDir, 5);
    return {
      slug,
      dir: pDir,
      profile: {
        slug,
        name: profile.name || slug,
        urls: profile.urls || [],
        workspaces: profile.workspaces || [],
        defaultCast: profile.defaultCast || '',
        houseWords: profile.houseWords || [],
        createdAt: profile.createdAt || '',
        updatedAt: profile.updatedAt || '',
        updatedBy: profile.updatedBy || '',
      },
      latestRun: runs[0] || null,
      runCount: fs.existsSync(path.join(pDir, 'runs'))
        ? fs.readdirSync(path.join(pDir, 'runs'), { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).length
        : 0,
    };
  });
}

function matchProduct(products, { product, url, workspace }) {
  if (product) {
    const s = safeSlug(product);
    const hit = products.find(p => p.slug === s || safeSlug(p.profile.name) === s);
    if (hit) return hit;
  }
  const normUrl = normalizeUrl(url);
  if (normUrl) {
    const exact = products.find(p => p.profile.urls.some(u => normalizeUrl(u)?.raw === normUrl.raw));
    if (exact) return exact;
    const byOrigin = products.find(p => p.profile.urls.some(u => normalizeUrl(u)?.origin === normUrl.origin));
    if (byOrigin) return byOrigin;
    const byHost = products.find(p => normUrl.host && p.profile.urls.some(u => normalizeUrl(u)?.host === normUrl.host));
    if (byHost) return byHost;
  }
  const normWs = normalizeWorkspace(workspace);
  if (normWs) {
    const exactWs = products.find(p => p.profile.workspaces.some(w => path.resolve(w) === normWs));
    if (exactWs) return exactWs;
  }
  return null;
}

export function loadContext({ product, url, workspace, cast, home = homeDir() } = {}) {
  ensureMigrated({ home });
  const ctxRoot = contextDir(home);
  const products = listProducts(ctxRoot);
  const casts = listCasts(ctxRoot);
  const signins = listSignins(home);
  const trackRecordPath = path.join(ctxRoot, 'track-record.md');
  const trackRecord = readText(trackRecordPath);
  const calibration = summarizeCalibration(home);

  const matched = matchProduct(products, { product, url, workspace });
  const runs = matched ? scanRuns(matched.dir, 15) : [];
  const scenarios = matched ? listScenarios(matched.dir) : [];
  const memories = matched ? listMemories(matched.dir) : [];
  const notesPath = matched ? path.join(matched.dir, 'notes.md') : null;
  const notes = notesPath ? readText(notesPath) : null;

  const castCandidates = dedupeStrings([
    cast && safeSlug(cast),
    matched?.profile.defaultCast && safeSlug(matched.profile.defaultCast),
    matched?.slug,
    'default',
  ]);
  let activeCast = null;
  for (const name of castCandidates) {
    const found = casts.find(c => c.name === name);
    if (found) {
      activeCast = { ...found, content: readText(found.path) || '' };
      break;
    }
  }

  const normWs = normalizeWorkspace(workspace);
  const workspaceFiles = {};
  if (normWs && fs.existsSync(normWs)) {
    for (const fname of ['user-stage.md', 'first-time-users.md']) {
      const p = path.join(normWs, fname);
      if (fs.existsSync(p)) { workspaceFiles.cast = { path: p, content: readText(p) || '' }; break; }
    }
    const localTrack = path.join(normWs, 'track-record.md');
    if (fs.existsSync(localTrack)) workspaceFiles.trackRecord = { path: localTrack, content: readText(localTrack) || '' };
  }

  const lines = [];
  lines.push(`Shared context root: ${ctxRoot}`);
  lines.push(`Casts (${casts.length}): ${casts.length ? casts.map(c => c.name).join(', ') : 'none yet'}`);
  lines.push(`Saved sign-ins (${signins.length}): ${signins.length ? signins.join(', ') : 'none'}`);

  if (matched) {
    const p = matched.profile;
    lines.push('');
    lines.push(`## Matched product: ${p.name} (${p.slug})`);
    if (p.urls.length) lines.push(`URLs: ${p.urls.join(', ')}`);
    if (p.workspaces.length) lines.push(`Workspaces: ${p.workspaces.join(', ')}`);
    if (p.defaultCast) lines.push(`Default cast: ${p.defaultCast}`);
    if (p.houseWords.length) lines.push(`House words: ${p.houseWords.join(', ')}`);
    if (scenarios.length) lines.push(`Saved scenarios (${scenarios.length}): ${scenarios.map(s => s.name).join(', ')}`);
    if (memories.length) lines.push(`Returning-user memory ledgers: ${memories.map(m => `${m.persona} (${m.sessions} visits)`).join(', ')}`);
    if (p.updatedAt) lines.push(`Last updated: ${p.updatedAt} (by ${p.updatedBy || 'unknown'})`);
    if (notes) {
      lines.push('');
      lines.push(`### Product notes (${notesPath})`);
      lines.push(notes.trim());
    }
    lines.push('');
    lines.push(`### Recent runs (${runs.length})`);
    if (!runs.length) {
      lines.push('No runs recorded yet for this product.');
    } else {
      for (const r of runs) {
        const meta = [r.date || r.createdAt?.slice(0, 10), r.surface, r.createdBy && `via ${r.createdBy}`, r.label && `label:${r.label}`].filter(Boolean).join(', ');
        lines.push(`- ${r.id} (${meta})`);
        lines.push(`  path: ${r.path}`);
        if (r.headline) lines.push(`  headline: ${r.headline}`);
        if (r.summary) lines.push(`  summary: ${r.summary}`);
        if (r.topFindings.length) lines.push(`  findings (${r.findingCount}): ${r.topFindings.join(' | ')}`);
        if (r.reportPath) lines.push(`  report: ${r.reportPath}`);
        if (r.visitors.length) lines.push(`  visitors: ${r.visitors.join(', ')}`);
      }
    }
  } else {
    lines.push('');
    lines.push(`## Known products (${products.length})`);
    if (!products.length) lines.push('No products saved yet.');
    else {
      for (const item of products) {
        const p = item.profile;
        const last = item.latestRun;
        lines.push(`- ${p.name} (${p.slug}) — ${item.runCount} run(s)${p.urls.length ? `, urls: ${p.urls.join(', ')}` : ''}${p.defaultCast ? `, cast: ${p.defaultCast}` : ''}${last?.headline ? ` | latest: "${last.headline}" (${last.id})` : ''}`);
      }
    }
  }

  if (activeCast) {
    lines.push('');
    lines.push(`## Active cast: ${activeCast.name} (${activeCast.path})`);
    lines.push(activeCast.content.trim());
  }

  if (calibration.sessions > 0) {
    lines.push('');
    lines.push(`## Stratified Calibration Scorecard (${calibration.real_users} real users across ${calibration.sessions} check(s))`);
    lines.push(`Overall: precision=${calibration.overall.precision ?? 'n/a'}, recall=${calibration.overall.recall ?? 'n/a'}, F1=${calibration.overall.f1 ?? 'n/a'}`);
    for (const [cat, c] of Object.entries(calibration.categories)) {
      lines.push(`- ${cat}: precision=${c.precision ?? 'n/a'}, recall=${c.recall ?? 'n/a'} [${c.badge}]`);
    }
  }

  if (trackRecord) {
    lines.push('');
    lines.push(`## Shared track record (${trackRecordPath})`);
    lines.push(trackRecord.trim());
  } else {
    lines.push('');
    lines.push(`## Shared track record\nNo real-user calibration entries yet (${trackRecordPath}).`);
  }

  if (workspaceFiles.cast || workspaceFiles.trackRecord) {
    lines.push('');
    lines.push('## Local workspace files detected (can be imported into shared context via context_save)');
    if (workspaceFiles.cast) {
      lines.push(`- Local cast: ${workspaceFiles.cast.path}`);
      if (!activeCast) lines.push(workspaceFiles.cast.content.trim());
    }
    if (workspaceFiles.trackRecord) lines.push(`- Local track record: ${workspaceFiles.trackRecord.path}`);
  }

  return {
    text: lines.join('\n'),
    data: {
      contextRoot: ctxRoot,
      matchedProduct: matched ? { ...matched.profile, notes: notes || '', runs, scenarios, memories } : null,
      products: products.map(p => ({ ...p.profile, runCount: p.runCount, latestRun: p.latestRun })),
      casts: casts.map(c => c.name),
      activeCast,
      calibration,
      trackRecord: trackRecord || '',
      trackRecordPath,
      signins,
      workspaceFiles,
    },
  };
}

export function saveContext({
  product,
  name,
  url,
  workspace,
  house_words,
  notes,
  append_notes,
  cast_name,
  cast_content,
  default_cast,
  scenario_name,
  scenario_spec,
  track_record_entry,
  track_record_content,
  source,
  home = homeDir(),
} = {}) {
  ensureMigrated({ home });
  const ctxRoot = contextDir(home);
  const by = clientTag(source);
  const now = new Date().toISOString();
  const saved = [];

  const hasProductUpdate = !!(product || name || url || workspace || (Array.isArray(house_words) && house_words.length) || notes != null || append_notes || default_cast || (scenario_name && scenario_spec));
  const hasCastUpdate = cast_content != null && String(cast_content).trim().length > 0;
  const hasTrackUpdate = (track_record_content != null && String(track_record_content).trim().length > 0) || (track_record_entry != null && String(track_record_entry).trim().length > 0);

  if (!hasProductUpdate && !hasCastUpdate && !hasTrackUpdate) {
    throw bad('Nothing to save. Pass cast_content, product metadata/notes, scenario_spec, or a track_record entry.');
  }

  let productSlug = product ? safeSlug(product) : '';
  if (!productSlug && (url || workspace)) {
    const matched = matchProduct(listProducts(ctxRoot), { url, workspace });
    if (matched) productSlug = matched.slug;
  }
  if (!productSlug && hasProductUpdate) {
    const normUrl = normalizeUrl(url);
    const normWs = normalizeWorkspace(workspace);
    productSlug = safeSlug(name || normUrl?.host || (normWs && path.basename(normWs)), 'general');
  }

  let savedCastSlug = '';
  if (hasCastUpdate) {
    savedCastSlug = safeSlug(cast_name || productSlug || 'default', 'default');
    const castPath = path.join(ctxRoot, 'casts', `${savedCastSlug}.md`);
    atomicWrite(castPath, String(cast_content).trimEnd() + '\n');
    saved.push(`cast "${savedCastSlug}" -> ${castPath}`);
  }

  if (productSlug) {
    const pDir = path.join(ctxRoot, 'products', productSlug);
    const profilePath = path.join(pDir, 'profile.json');
    const existing = readJson(profilePath) || {};
    const normUrl = normalizeUrl(url);
    const normWs = normalizeWorkspace(workspace);
    const nextProfile = {
      slug: productSlug,
      name: String(name || (product && product !== productSlug ? product : '') || existing.name || product || productSlug).trim(),
      urls: dedupeStrings([...(existing.urls || []), normUrl?.raw]),
      workspaces: dedupeStrings([...(existing.workspaces || []), normWs]),
      defaultCast: safeSlug(default_cast, '') || existing.defaultCast || savedCastSlug || '',
      houseWords: dedupeStrings([...(existing.houseWords || []), ...(Array.isArray(house_words) ? house_words : [])], true),
      createdAt: existing.createdAt || now,
      updatedAt: now,
      updatedBy: by,
    };
    atomicWrite(profilePath, JSON.stringify(nextProfile, null, 2) + '\n');
    saved.push(`product "${productSlug}" -> ${profilePath}`);

    if (scenario_name && scenario_spec) {
      const sSlug = safeSlug(scenario_name, 'default');
      const sPath = path.join(pDir, 'scenarios', `${sSlug}.json`);
      atomicWrite(sPath, JSON.stringify(scenario_spec, null, 2) + '\n');
      saved.push(`scenario "${sSlug}" -> ${sPath}`);
    }

    const notesPath = path.join(pDir, 'notes.md');
    if (notes != null) {
      atomicWrite(notesPath, String(notes).trimEnd() + '\n');
      saved.push(`notes -> ${notesPath}`);
    } else if (append_notes && String(append_notes).trim()) {
      const prev = readText(notesPath);
      const header = prev ? prev.trimEnd() + '\n\n' : `# ${nextProfile.name} — shared product notes\n\n`;
      const block = `## ${now.slice(0, 10)} (${by})\n${String(append_notes).trim()}\n`;
      atomicWrite(notesPath, header + block);
      saved.push(`appended notes -> ${notesPath}`);
    }
  }

  const trackPath = path.join(ctxRoot, 'track-record.md');
  if (track_record_content != null && String(track_record_content).trim()) {
    atomicWrite(trackPath, String(track_record_content).trimEnd() + '\n');
    saved.push(`track record -> ${trackPath}`);
  } else if (track_record_entry != null && String(track_record_entry).trim()) {
    const prev = readText(trackPath);
    const base = prev ? prev.trimEnd() + '\n' : '# Track record\n\nShared real-user calibration across projects (Claude and Antigravity).\n\n';
    const line = String(track_record_entry).trim();
    const tagged = /\b(claude|antigravity|codex)\b/i.test(line) ? line : `${line} [${by}]`;
    atomicWrite(trackPath, base + tagged + '\n');
    saved.push(`track record entry -> ${trackPath}`);
  }

  return {
    text: `Saved to shared context (${ctxRoot}) via ${by}:\n- ${saved.join('\n- ')}`,
    saved,
    productSlug: productSlug || null,
    castSlug: savedCastSlug || null,
  };
}

export function newRun({ product, url, workspace, label, surface = 'web', source, home = homeDir() } = {}) {
  ensureMigrated({ home });
  const ctxRoot = contextDir(home);
  const by = clientTag(source);
  const now = new Date();
  const normUrl = normalizeUrl(url);
  const normWs = normalizeWorkspace(workspace);

  let productSlug = product ? safeSlug(product) : '';
  if (!productSlug) {
    const matched = matchProduct(listProducts(ctxRoot), { url, workspace });
    if (matched) productSlug = matched.slug;
  }
  if (!productSlug) {
    productSlug = safeSlug(normUrl?.host || (normWs && path.basename(normWs)), 'general');
  }

  const pad = n => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  const labelSlug = safeSlug(label);
  const baseId = labelSlug ? `${stamp}-${labelSlug}` : stamp;
  const runsDir = path.join(ctxRoot, 'products', productSlug, 'runs');
  fs.mkdirSync(runsDir, { recursive: true });

  let runId = baseId;
  let runPath = path.join(runsDir, runId);
  let suffix = 2;
  while (fs.existsSync(runPath)) {
    runId = `${baseId}-${suffix++}`;
    runPath = path.join(runsDir, runId);
  }
  fs.mkdirSync(runPath, { recursive: true });

  const meta = {
    id: runId,
    product: productSlug,
    surface,
    url: normUrl?.raw || '',
    workspace: normWs || '',
    label: labelSlug || '',
    createdAt: now.toISOString(),
    createdBy: by,
  };
  atomicWrite(path.join(runPath, 'run.json'), JSON.stringify(meta, null, 2) + '\n');

  saveContext({
    product: productSlug,
    name: product && product !== productSlug ? product : undefined,
    url,
    workspace,
    source: by,
    home,
  });

  return {
    text: `Created shared run "${runId}" for product "${productSlug}" (${surface}, via ${by}).\nRun folder: ${runPath}\nPass this exact path as "run" to open, dialogue, sort, adjudicate, and report.`,
    run: runPath,
    runId,
    product: productSlug,
  };
}
