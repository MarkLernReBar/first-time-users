# User Stage (Codex Plugin)

Native OpenAI Codex plugin for **User Stage** (`user-stage`) — Interactive Synthetic User Testing across **Web, CLI/TUI, Mobile, and Desktop** for cold-start, logged-in, returning, and power-user scenarios.

## Install in Codex

### Option 1: From this repository marketplace
Open this repository in Codex (discovered via `.agents/plugins/marketplace.json`) and install **User Stage** from the Plugins drawer.

### Option 2: Install to your personal Codex plugin store (`~/.agents/plugins/`)
```bash
node scripts/sync-plugins.mjs --install-codex
```

Then invoke `$visit`, `$feel`, `$people`, `$compare`, or `$reality-check` in Codex.

## Shared Persistent Context

All casts, product profiles, scenarios, returning-user memory ledgers, runs, encrypted sign-ins, and `calibration.json` live at `~/.user-stage/` (override via `USER_STAGE_HOME`), shared live across **Codex, Claude Code, and Antigravity** with automatic migration from `~/.first-time-users/`.
