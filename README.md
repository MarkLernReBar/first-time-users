# User Stage

**Interactive synthetic user testing across Web, CLI/TUI, Mobile, and Desktop — for cold-start, logged-in, returning, and power-user workflows.**

A free plugin for **Claude Code**, **OpenAI Codex**, and **Antigravity**, sharing one persistent context store (`~/.user-stage/`), automatic migration from `~/.first-time-users/`, pixel-only foveated vision, zero-pixel screen-reader mode, 60 fps H.264 MP4 feel capture, OCC/Scherer emotional appraisal, blind cross-family Krippendorff's `α` coding, Live Observation Room streaming, and CI PR regression diffing.

## Install

### Claude Code
```bash
/plugin install user-stage --marketplace MarkLernReBar/first-time-users
```
*(Or classic two-step: `/plugin marketplace add MarkLernReBar/first-time-users` then `/plugin install user-stage@user-stage`, or local `claude --plugin-dir ./plugin`.)*

### OpenAI Codex
Open this repository in Codex (auto-discovered via `.agents/plugins/marketplace.json`) or install into `~/.agents/plugins/`:
```bash
node scripts/sync-plugins.mjs --install-codex
```

### Antigravity
```bash
node scripts/sync-plugins.mjs --install-agy
```

### Test & Verify
```bash
node scripts/sync-plugins.mjs --check
node --test tests/*.test.mjs
```

## Core Architecture

- **Two-Axis Epistemic Isolation:** Every visitor stays 100% blind to code, DOM internals, `answer-key.md`, and developer intent (Axis A), while inhabiting realistic lifecycle profiles (Axis B: `cold_stranger`, `returning_user` with Ebbinghaus memory decay, `logged_in_operator` with RBAC + mutation firewall, or `power_user` with rival-tool habits).
- **Hard Capability Split:** `stage-visitor` exposes only visitor tools with per-visitor tokens; `stage-director` exposes orchestration/analysis tools gated by `director.key` + `PreToolUse` hooks (`plugin/hooks/hooks.json` and `antigravity/hooks.json`).
- **Multi-Surface `SurfaceAdapter` Layer:** Web (Playwright + CDP + virtual screen reader), CLI/TUI (POSIX PTY + ANSI raster frames + kernel `termios` password guard), Mobile (iOS `simctl`/`idb` + Android `adb`/`scrcpy`), and Desktop (Linux Docker/Wayland/`AT-SPI2`, macOS Lume/ScreenCaptureKit/`AXUIElement`, Windows Sandbox/DXGI/UIA).
- **Analytical Rigor:** Chance-corrected Krippendorff's `α` (nominal, MASI set-valued, ordinal mood, Gwet's AC1), adjudicated dual-listener `consensus.json`, automated Behavioral-vs-Verbal Divergence detection (`polite_masking`, `unfounded_criticism`), Panel Diversity ($N_{\text{eff}}$), and stratified `calibration.json` with Spearman funnel concordance.
- **DevEx & CI Loop:** Live WebSocket Observation Room (`theater_url`), `diff_runs` PR regression gates, and `export_repro` generating Playwright `.spec.ts` + `trace.zip`, VHS `.tape`, or Maestro `.yaml` stubs.

## Repository Layout

| Folder | Role |
| :--- | :--- |
| `plugin/` | Canonical **Claude Code** plugin (`.claude-plugin/plugin.json`, `.mcp.json`, `hooks/hooks.json`, `agents/`, `engine/`, `skills/`) |
| `codex/` | **OpenAI Codex** plugin (`.codex-plugin/plugin.json`, `.mcp.json`, `AGENTS.md`, `agents/`, synced `engine/` & `skills/`) |
| `antigravity/` | **Antigravity** plugin (`plugin.json`, `mcp_config.json`, `hooks.json`, `rules/AGENTS.md`, `agents/`, synced `engine/` & `skills/`) |
| `.claude-plugin/marketplace.json` | Claude Code marketplace catalog |
| `.agents/plugins/marketplace.json` | Codex local/repo marketplace catalog |
| `scripts/sync-plugins.mjs` | Syncs shared files across `plugin/`, `codex/`, and `antigravity/` (`--check`, `--install-agy`, `--install-codex`, `--sync-claude-local`, `--pack`) |
| `tests/` | Automated suite (`node --test tests/*.test.mjs`) |

MIT license.
