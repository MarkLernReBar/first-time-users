// External World Props: Mailpit visual email inbox (check_inbox), Virtual Desk files/notes (check_desk),
// and deterministic route fault injection for edge-stress scenarios.
import fs from 'node:fs';
import path from 'node:path';

/**
 * Queries a local or staging Mailpit REST API for messages addressed to this visitor.
 */
export async function fetchMailpitInbox({ mailpitUrl, email, messageIndex = null } = {}) {
  if (!mailpitUrl) {
    return { available: false, text: 'You do not have an email inbox set up for this errand.' };
  }
  const base = mailpitUrl.replace(/\/+$/, '');
  const query = email ? `${base}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}` : `${base}/api/v1/messages`;
  const res = await fetch(query, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Mailpit answered with ${res.status}`);
  const data = await res.json();
  const messages = data.messages || [];

  if (!messages.length) {
    return { available: true, messages: [], text: `Your inbox${email ? ` (${email})` : ''} is empty right now.` };
  }

  if (messageIndex != null) {
    const picked = messages[Number(messageIndex)];
    if (!picked) {
      return { available: true, messages, text: `No message at index ${messageIndex}. You have ${messages.length} message(s).` };
    }
    const detailRes = await fetch(`${base}/api/v1/message/${encodeURIComponent(picked.ID)}`, { signal: AbortSignal.timeout(8000) });
    if (!detailRes.ok) throw new Error(`Mailpit message read failed with ${detailRes.status}`);
    const detail = await detailRes.json();
    return {
      available: true,
      selected: {
        id: detail.ID,
        from: detail.From?.Address || '',
        subject: detail.Subject || '(no subject)',
        html: detail.HTML || `<pre style="font:15px system-ui;padding:24px;white-space:pre-wrap">${escapeHtml(detail.Text || '')}</pre>`,
        text: detail.Text || '',
      },
      text: `Opened email "${detail.Subject || '(no subject)'}" from ${detail.From?.Address || 'unknown'}.`,
    };
  }

  const summary = messages.slice(0, 10).map((m, i) =>
    `${i}: From ${m.From?.Address || 'unknown'} — "${m.Subject || '(no subject)'}" (${m.Snippet || ''})`
  ).join('\n');

  return {
    available: true,
    messages,
    text: `Your inbox (${messages.length} message${messages.length === 1 ? '' : 's'}):\n${summary}\nCall check_inbox with message_index to open one.`,
  };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/**
 * Prepares Virtual Desk files & sticky note for a visitor (wired into Playwright filechooser & check_desk).
 */
export function buildDeskState(scenario = {}) {
  const files = (scenario.desk_files || []).map(f => {
    const abs = path.resolve(typeof f === 'string' ? f : f.path);
    const exists = fs.existsSync(abs);
    const size = exists ? fs.statSync(abs).size : 0;
    return {
      name: (typeof f === 'object' && f.name) || path.basename(abs),
      path: abs,
      exists,
      size,
      description: (typeof f === 'object' && f.description) || '',
    };
  });
  return {
    files,
    note: scenario.desk_note ? String(scenario.desk_note) : '',
    inbox_email: scenario.inbox_email || '',
    mailpit_url: scenario.mailpit_url || '',
  };
}

export function describeDesk(desk) {
  const lines = [];
  if (desk.note) lines.push(`Sticky note on your desk:\n${desk.note}`);
  if (desk.inbox_email) lines.push(`Your email address: ${desk.inbox_email}`);
  if (desk.files?.length) {
    lines.push('Files sitting on your desk (ready if the app asks you to upload a file):');
    for (const f of desk.files) {
      lines.push(`- ${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)${f.description ? ': ' + f.description : ''}${f.exists ? '' : ' [missing on disk]'}`);
    }
  }
  return lines.length ? lines.join('\n') : 'Nothing is sitting on your desk for this errand.';
}

/**
 * Matches deterministic scenario fault injection rules against outgoing requests.
 * Fault shape: { match: "/api/save", method?: "POST", status?: 500, delay_ms?: 3000, body?: string, once?: boolean }
 */
export function matchRouteFault(faults = [], url = '', method = 'GET') {
  const m = String(method || 'GET').toUpperCase();
  for (const f of faults) {
    if (f._consumed) continue;
    if (f.method && f.method.toUpperCase() !== m) continue;
    const pat = String(f.match || '');
    const hit = pat.startsWith('/') && pat.endsWith('/') && pat.length > 2
      ? new RegExp(pat.slice(1, -1)).test(url)
      : url.includes(pat);
    if (hit) {
      if (f.once) f._consumed = true;
      return f;
    }
  }
  return null;
}
