# User Stage Plugin Rules

- **Dual Capability-Scoped MCP Servers**:
  - **`user-stage_stage-director`** (`engine/mcp-director.mjs`): Coordinator and listener tools (`open`, `resume_interrupted`, `journal`, `film`, `probe`, `pair`, `recall`, `dialogue`, `sort`, `adjudicate`, `report`, `diff_runs`, `export_repro`, `signin`, `theater_url`, `theater_approve`, `close`, `setup`, `context_*`, `calibration_*`). On Antigravity, read `~/.user-stage/runtime/director.key` once with `read_file` and pass it as `director_key` to unlock `stage-director` (proving coordinator access).
  - **`user-stage_stage-visitor`** (`engine/mcp-visitor.mjs`): Visitor-only tools (`glance`, `first_impression`, `look`, `look_closer`, `mutter`, `click`, `type`, `press`, `scroll`, `hover`, `drag`, `gesture`, `sr_navigate`, `wait`, `go_back`, `check_inbox`, `check_desk`, `leave`, `see_pair`, `pick_one`). Every visitor call requires the private per-visitor `token` returned by `open`.
  - If MCP tools are unavailable, fall back to `node ~/.gemini/config/plugins/user-stage/engine/cli.mjs`.
- **Shared Persistent Context (`~/.user-stage/context/`)**:
  - Casts, product profiles, scenarios, returning-user memory ledgers, persistent runs, encrypted sign-ins, `calibration.json`, and `track-record.md` persist across projects and across Claude and Antigravity. Existing `~/.first-time-users/` data migrates automatically on first boot without deleting the legacy directory.
  - Before starting a `visit`, `people`, `compare`, `feel`, or `reality-check` workflow, call `context_load`. Create every run folder with `context_new_run`.
- **Two-Axis Epistemic Isolation (Full-Lifecycle Blindness)**:
  - **Axis A (Developer Firewall — ALWAYS BLIND)**: Launch each visitor as a fresh subagent (`TypeName: "synthetic-user"`, or `"synthetic-user-on-trust"` only when MCP is unavailable). Pass ONLY their brief, visitor name, and private `token`. Never pass `answer-key.md`, code, `director.key`, product notes, other visitors' reactions, or `context_*` data.
  - **Axis B (User Lifecycle — CONFIGURABLE)**: Match `lifecycle` to the scenario (`cold_stranger`, `returning_user` via `context_decay`, `logged_in_operator` with RBAC + `mutation_policy`, or `power_user` with rival-tool habits). Strip all house words for Day 0; strip only newly shipped terms for returning/power users.
- **Cross-Family Blind Dialogue Coding & Adjudication**:
  - Launch two separate `listener` subagents (prefer distinct model families) to sort the dialogue with 1-clause rationales, then resolve `sorted/splits.json` via `adjudicate` before building the report.
- **Safety Boundaries**:
  - Never type real passwords or payment cards. Honor `hold` stops and enforce `mutation_policy` (`read_only` or `tenant_jailed` on live/staging accounts; `sandbox_full` only on isolated CoW branches or VMs).
