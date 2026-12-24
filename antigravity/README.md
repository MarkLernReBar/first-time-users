# First-Time Users (Antigravity Plugin)

Native Antigravity plugin for [First-Time Users](https://github.com/MarkLernReBar/first-time-users).

Simulated first-time users try your product through pictures only, with 60 fps motion capture, running think-aloud dialogue, blind dual-listener sorting, and strict quote/clip report verification.

## Shared Persistent Context (Claude + Antigravity)

Both the Claude plugin and this Antigravity plugin share one persistent store on disk at `~/.first-time-users/` (override with `FIRST_TIME_USERS_HOME`):

- `~/.first-time-users/context/casts/*.md` — reusable casts shared across projects (`default.md` or product-specific casts)
- `~/.first-time-users/context/products/<slug>/profile.json` — URLs, workspace paths, default cast, and house words
- `~/.first-time-users/context/products/<slug>/notes.md` — durable product learnings and verified fixes
- `~/.first-time-users/context/products/<slug>/runs/<run-id>/` — persistent run journals, film, sorted dialogue, `findings.json`, and HTML reports
- `~/.first-time-users/context/track-record.md` — cross-project calibration score against real users
- `~/.first-time-users/signins/*.json` — saved manual sign-in sessions (mode `0600`)

Every read hits disk fresh and every write is atomic, so switching projects or switching between Claude and Antigravity carries full history without restarts.

## Bundled Components

- **MCP Server**: `first-time-users_stage` (`engine/server.mjs`)
- **Skills**: `visit`, `feel`, `people`, `compare`, `reality-check`
- **Subagents**: `first-time-user`, `first-time-user-on-trust`, `listener`
- **Rules**: `rules/AGENTS.md`
