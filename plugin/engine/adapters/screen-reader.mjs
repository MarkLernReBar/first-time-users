// Zero-pixel Blind Screen-Reader Driver (eyes === "blind_screen_reader").
// Delivers ONLY linearized spoken accessibility announcements and keyboard/rotor navigation — ZERO images!
// Integrates with @guidepup/virtual-screen-reader when installed, with a built-in live ARIA/DOM speech walker.

export function createScreenReaderDriver(webAdapter) {
  let cursor = -1;
  let lastLiveTexts = new Set();

  async function collectSpeechItems() {
    const page = webAdapter.page;
    if (!page) return { title: '', items: [], live: [], modalTrap: false };
    return page.evaluate(() => {
      const visible = el => {
        if (!el || el.getAttribute?.('aria-hidden') === 'true') return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const labelOf = el => {
        const aria = el.getAttribute('aria-label');
        if (aria) return aria.trim();
        const lb = el.getAttribute('aria-labelledby');
        if (lb) {
          const txt = lb.split(/\s+/).map(id => document.getElementById(id)?.innerText || '').join(' ').trim();
          if (txt) return txt;
        }
        if (el.id) {
          const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
          if (lbl) return lbl.innerText.trim();
        }
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          return (el.placeholder || el.value || '').trim();
        }
        return (el.innerText || el.getAttribute('title') || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' ').slice(0, 140);
      };

      const roleOf = el => {
        const r = el.getAttribute('role');
        if (r) return r;
        const map = {
          A: 'link', BUTTON: 'button', INPUT: el.type === 'checkbox' ? 'checkbox' : 'textbox',
          TEXTAREA: 'textbox', SELECT: 'combobox', NAV: 'navigation', MAIN: 'main',
          HEADER: 'banner', ASIDE: 'complementary', FOOTER: 'contentinfo',
          H1: 'heading level 1', H2: 'heading level 2', H3: 'heading level 3', H4: 'heading level 4',
        };
        return map[el.tagName] || el.tagName.toLowerCase();
      };

      // Check open dialog for focus containment.
      const dialog = [...document.querySelectorAll('[role="dialog"], dialog[open]')].find(visible);
      const scope = dialog || document.body;
      const selector = 'h1,h2,h3,h4,nav,main,aside,header,footer,a[href],button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="dialog"],[tabindex]';
      const nodes = [...scope.querySelectorAll(selector)].filter(visible);

      const items = nodes.map((el, idx) => {
        const role = roleOf(el);
        const name = labelOf(el);
        const interactive = ['button', 'link', 'textbox', 'combobox', 'checkbox', 'tab', 'menuitem'].includes(role) || el.tabIndex >= 0;
        const unlabeled = interactive && !name;
        const states = [
          el.disabled && 'dimmed',
          el.getAttribute('aria-expanded') === 'true' && 'expanded',
          el.getAttribute('aria-expanded') === 'false' && 'collapsed',
          el.getAttribute('aria-pressed') === 'true' && 'pressed',
          el.getAttribute('aria-current') && 'current',
        ].filter(Boolean);
        const speech = `${unlabeled ? 'unlabeled ' : name + ', '}${role}${states.length ? ', ' + states.join(', ') : ''}`;
        return { idx, role, name, interactive, unlabeled, speech };
      });

      const live = [...document.querySelectorAll('[aria-live],[role="status"],[role="alert"]')]
        .filter(visible)
        .map(el => (el.innerText || '').trim())
        .filter(Boolean);

      return { title: document.title || 'Untitled page', items, live, inDialog: Boolean(dialog) };
    });
  }

  async function focusIndex(idx) {
    const page = webAdapter.page;
    await page.evaluate(targetIdx => {
      const visible = el => {
        if (!el || el.getAttribute?.('aria-hidden') === 'true') return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const dialog = [...document.querySelectorAll('[role="dialog"], dialog[open]')].find(visible);
      const scope = dialog || document.body;
      const selector = 'h1,h2,h3,h4,nav,main,aside,header,footer,a[href],button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="dialog"],[tabindex]';
      const el = [...scope.querySelectorAll(selector)].filter(visible)[targetIdx];
      if (el) {
        if (el.tabIndex < 0) el.setAttribute('tabindex', '-1');
        el.focus({ preventScroll: false });
      }
    }, idx).catch(() => {});
  }

  return {
    async announceCurrent() {
      const snap = await collectSpeechItems();
      const unlabeledCount = snap.items.filter(i => i.unlabeled).length;
      if (cursor < 0 || cursor >= snap.items.length) cursor = 0;
      const cur = snap.items[cursor];
      const newLive = snap.live.filter(t => !lastLiveTexts.has(t));
      lastLiveTexts = new Set(snap.live);
      const lines = [
        `Screen reader (ZERO pixels — audio speech only). Page: "${snap.title}"${snap.inDialog ? ' (inside dialog)' : ''}.`,
        cur ? `Focus [${cursor + 1}/${snap.items.length}]: "${cur.speech}"` : 'Nothing readable is focused.',
      ];
      if (newLive.length) lines.push(`Live announcement: "${newLive.join(' | ')}"`);
      return {
        text: lines.join('\n'),
        a11y: { total_items: snap.items.length, unlabeled_interactive: unlabeledCount, focus_speech: cur?.speech || '' },
      };
    },

    async navigate(command = 'next') {
      const snap = await collectSpeechItems();
      if (!snap.items.length) return { text: 'Screen reader: empty page, nothing to read.', a11y: { unlabeled_interactive: 0 } };

      if (command === 'next') {
        cursor = (cursor + 1) % snap.items.length;
        await focusIndex(cursor);
        return this.announceCurrent();
      }
      if (command === 'prev') {
        cursor = cursor <= 0 ? snap.items.length - 1 : cursor - 1;
        await focusIndex(cursor);
        return this.announceCurrent();
      }
      if (command === 'activate') {
        if (cursor < 0 || cursor >= snap.items.length) cursor = 0;
        await focusIndex(cursor);
        await webAdapter.page.evaluate(() => {
          const el = document.activeElement;
          if (el && typeof el.click === 'function') el.click();
        }).catch(() => {});
        const after = await this.announceCurrent();
        return { text: `Activated focused control.\n${after.text}`, a11y: after.a11y };
      }
      if (command === 'headings') {
        const list = snap.items.filter(i => i.role.startsWith('heading')).map(i => `[${i.idx + 1}] ${i.speech}`);
        return { text: list.length ? `Headings rotor:\n${list.join('\n')}` : 'Headings rotor: no headings found.', a11y: { unlabeled_interactive: snap.items.filter(i => i.unlabeled).length } };
      }
      if (command === 'landmarks') {
        const list = snap.items.filter(i => ['navigation', 'main', 'banner', 'complementary', 'contentinfo'].includes(i.role)).map(i => `[${i.idx + 1}] ${i.speech}`);
        return { text: list.length ? `Landmarks rotor:\n${list.join('\n')}` : 'Landmarks rotor: no landmarks found.', a11y: { unlabeled_interactive: snap.items.filter(i => i.unlabeled).length } };
      }
      if (command === 'links' || command === 'forms') {
        const roles = command === 'links' ? ['link', 'button'] : ['textbox', 'combobox', 'checkbox'];
        const list = snap.items.filter(i => roles.includes(i.role)).map(i => `[${i.idx + 1}] ${i.speech}`);
        return { text: list.length ? `${command} rotor:\n${list.join('\n')}` : `No ${command} found.`, a11y: { unlabeled_interactive: snap.items.filter(i => i.unlabeled).length } };
      }
      if (command === 'read_all') {
        const sample = snap.items.slice(0, 35).map(i => i.speech).join(' · ');
        return { text: `Reading page: ${sample}${snap.items.length > 35 ? ' …' : ''}`, a11y: { unlabeled_interactive: snap.items.filter(i => i.unlabeled).length } };
      }
      return this.announceCurrent();
    },
  };
}
