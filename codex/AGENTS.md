# User Stage (Codex Plugin Rules)

- **Dual Capability-Scoped MCP Servers**:
  - **`stage-director`** (`./engine/mcp-director.mjs`): Coordinator and listener tools (`open`, `resume_interrupted`, `journal`, `film`, `probe`, `pair`, `recall`, `dialogue`, `sort`, `adjudicate`, `report`, `diff_runs`, `export_repro`, `signin`, `theater_url`, `theater_approve`, `close`, `setup`, `context_*`, `calibration_*`). On first call in a session, read `~/.user-stage/runtime/director.key` and pass it as `director_key` to unlock `stage-director`.
  - **`stage-visitor`** (`./engine/mcp-visitor.mjs`): Visitor-only tools (`glance`, `first_impression`, `look`, `look_closer`, `mutter`, `click`, `type`, `press`, `scroll`, `hover`, `drag`, `gesture`, `sr_navigate`, `wait`, `go_back`, `check_inbox`, `check_desk`, `leave`, `see_pair`, `pick_one`). Every visitor call requires the private per-visitor `token` returned by `open`.
- **Shared Persistent Context (`~/.user-stage/context/`)**:
  - Casts, product profiles, scenarios, returning-user memory ledgers, persistent runs, encrypted sign-ins, `calibration.json`, and `track-record.md` persist across projects and across **Codex, Claude Code, and Antigravity**. Existing `~/.first-time-users/` data migrates automatically on first launch.
  - Always call `context_load` before running `$visit`, `$people`, `$compare`, `$feel`, or `$reality-check`, and create runs with `context_new_run`.
- **Two-Axis Epistemic Isolation**:
  - **Axis A (Developer Firewall — ALWAYS BLIND)**: Spawn each visitor as a fresh subagent using `./agents/synthetic-user.md` with ONLY their brief, visitor name, and private `token`. Never pass `answer-key.md`, source code, `director.key`, product notes, other visitors' logs, or `context_*` data.
  - **Axis B (User Lifecycle — CONFIGURABLE)**: Match `lifecycle` (`cold_stranger`, `returning_user` via `context_decay`, `logged_in_operator` with RBAC + `mutation_policy`, or `power_user`).
- **Blind Cross-Family Coding**: Spawn two separate `listener` subagents (`./agents/listener.md`) with 1-clause rationales, resolve `sorted/splits.json` via `adjudicate`, then build the verified report.
- **Safety**: Never type real passwords or payment cards; honor `hold` stops and enforce `mutation_policy` on logged-in targets.
