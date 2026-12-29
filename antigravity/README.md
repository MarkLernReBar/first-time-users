# User Stage (Antigravity Plugin)

Native Antigravity plugin for **User Stage** (`user-stage`) — Interactive Synthetic User Testing across **Web, CLI/TUI, Mobile (iOS/Android), and Desktop (Linux/macOS/Windows)** for cold-start, logged-in, returning, and power-user scenarios.

## Hardened Dual-MCP Architecture

- **`user-stage_stage-visitor`** (`engine/mcp-visitor.mjs`): Visitor-only tools (`glance`, `click`, `type`, `gesture`, `sr_navigate`, `check_inbox`, `check_desk`, etc.) protected by per-visitor capability tokens.
- **`user-stage_stage-director`** (`engine/mcp-director.mjs`): Director and listener tools (`open`, `resume_interrupted`, `film`, `probe`, `recall`, `dialogue`, `sort`, `adjudicate`, `report`, `diff_runs`, `export_repro`, `theater_url`, `context_*`, `calibration_*`) gated by `~/.user-stage/runtime/director.key` + `hooks.json` `PreToolUse` defense-in-depth.

## Shared Persistent Context (Claude + Antigravity)

All casts, product profiles, scenarios, returning-user memory ledgers, persistent runs, encrypted AES-256-GCM sign-ins, `calibration.json`, and `track-record.md` live at `~/.user-stage/` (override via `USER_STAGE_HOME`). Existing `~/.first-time-users/` data migrates automatically and non-destructively on first launch.

## Bundled Components

- **MCP Servers**: `stage-visitor` and `stage-director` backed by shared `StageDaemon`
- **Hooks**: `hooks.json` (`PreToolUse` visitor isolation guard)
- **Skills**: `visit`, `feel`, `people`, `compare`, `reality-check`
- **Subagents**: `synthetic-user`, `synthetic-user-on-trust`, `listener`
- **Rules**: `rules/AGENTS.md`
