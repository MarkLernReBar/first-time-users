# First-Time Users

![A project tool, dark except for where Marcus is looking: an upgrade message. "The one thing I came for."](docs/cover.jpg)

**See your product like you've never seen it.** A free plugin for Claude and Antigravity, with shared persistent context across projects.

Give it a link. A few simulated people turn up, each with an errand, some patience and their own taste. None of them has heard of your features. You get back what worked, what lost them and how it felt, with film of each moment and everything they said along the way.

**[How it works, what it won't do, and what it can't tell you](plugin/README.md)**

## Install

### Claude Code

```
/plugin marketplace add MarkLernReBar/first-time-users
/plugin install first-time-users@first-time-users
```

### Antigravity

Clone this repo and install the Antigravity plugin (syncs shared files into `~/.gemini/config/plugins/first-time-users`):

```
node scripts/sync-plugins.mjs --install-agy
```

You need Node 18 or later and Chrome, Edge or Chromium.

Then say **"send some first-time users to localhost:3000"**.

## Shared persistent context

Casts, product profiles, house words, durable product notes, runs, reports, saved sign-ins, and your real-user calibration `track-record.md` are stored in `~/.first-time-users/context/` (overridable via `FIRST_TIME_USERS_HOME`). Both Claude and Antigravity read fresh from disk and write atomically, so switching projects or switching between Claude and Antigravity carries the same people and history forward.

## See a report

[`docs/sample-report.html`](docs/sample-report.html) is a real run on Halden, an invented project tool. Download it and open it in a browser to play the clips. Halden was built with rough edges that are common in tools like it, so this shows what a report looks like. It doesn't prove how much the plugin finds.

## What is proven, and what isn't yet

- **Tested:** the browser, the camera, the stops before real buttons, the timing of slow answers, and the check that refuses invented quotes. The full method has been run on two small invented products.
- **Not proven yet:** a real product, a signed-in product, and how its findings compare with real people on the same product. If you have notes from real users, the `reality-check` skill keeps score. Please share what you find.
- **Pictures only:** the visitor agent is given only the tools for looking and clicking. That lock hasn't been confirmed in an installed copy. Where those tools aren't available, a second version of the agent is told not to look at anything else.

It is no substitute for real people. In [one study](https://arxiv.org/abs/2512.03568), AI walkthroughs finished nearly every task and found 3 trouble spots where people found 10. This plugin takes away some of those advantages, and every report ends with what to ask a few real people.

Found something wrong? [Open an issue](https://github.com/MarkLernReBar/first-time-users/issues). Leave private screens out of it.

## What is where

| Folder | |
|---|---|
| `plugin` | The Claude plugin |
| `antigravity` | The Antigravity plugin (`plugin.json`, `mcp_config.json`, `rules/`, `agents/`, synced `skills/` & `engine/`) |
| `plugin/engine` | The browser, camera, shared context store, and report builder |
| `scripts` | `node scripts/sync-plugins.mjs [--check \| --install-agy \| --sync-claude-local \| --pack]` |
| `docs` | The sample report |
| `tests` | `node --test tests/*.test.mjs` |

MIT license.
