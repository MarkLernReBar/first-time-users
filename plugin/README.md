# User Stage (Claude Code Plugin)

Interactive synthetic users test your web app, CLI/TUI tool, mobile app, or desktop app across cold-start, logged-in, returning, and power-user journeys — perceiving only rendered frames (or zero-pixel screen-reader speech).

## Install in Claude Code

One-step install (Claude Code 2.1.275+):
```bash
/plugin install user-stage --marketplace MarkLernReBar/first-time-users
```

Or add the marketplace and install:
```bash
/plugin marketplace add MarkLernReBar/first-time-users
/plugin install user-stage@user-stage
```

Local development:
```bash
claude --plugin-dir ./plugin
```

## What to say

- "Send synthetic users (newcomer, logged-in admin, power user) to localhost:3000"
- "Run a visual CLI/TUI usability test on `node my-cli.mjs`"
- "Test our checkout with a blind screen-reader user and a deuteranopia user on a phone"
- "Return with Marisol 14 days later using her faded memory ledger"
- "Diff this PR run against our main baseline and export Playwright repros for regressions"
- "Check how calibrated our synthetic panel was against these 4 real user transcripts"

## Shared persistent store

All data lives in `~/.user-stage/` (override via `USER_STAGE_HOME`), shared atomically between **Claude Code, Codex, and Antigravity**. Existing `~/.first-time-users/` casts, product profiles, runs, and sign-ins migrate automatically on first boot.
