# First-Time Users Plugin Rules

- **MCP Stage Server**: The bundled `stage` MCP server registers in Antigravity as `first-time-users_stage` (call via `call_mcp_tool`). If MCP tools are unavailable, fall back to the shell CLI at `node ~/.gemini/config/plugins/first-time-users/engine/cli.mjs`.
- **Shared Persistent Context (`~/.first-time-users/context/`)**: Casts, product profiles, house words, durable product notes, persistent runs, saved sign-ins, and the shared `track-record.md` persist across all projects and across both Claude and Antigravity.
  - Before starting a `visit`, `people`, `compare`, `feel`, or `reality-check` workflow, call `context_load` (passing `product`, `url`, or `workspace`) so you pick up casts, prior runs, and calibration history from previous Claude or Antigravity sessions.
  - Create every run folder with `context_new_run` and pass its absolute path as `run` to `open`, `dialogue`, `sort`, and `report`.
  - After creating or updating a cast, completing a run, or finishing a reality check, persist the cast, product notes, house words, or calibration entry with `context_save`.
- **Strict Visitor Isolation**: Synthetic visitors must stay naive. Launch each visitor as a fresh subagent (`invoke_subagent` with `TypeName: "first-time-user"`, or `"first-time-user-on-trust"` only when the MCP stage server is unavailable). Pass ONLY their brief and visitor name. Never pass `answer-key.md`, house words, product notes, prior findings, other visitors' reactions, or `context_*` data to a visitor.
- **Blind Dialogue Sorting**: Launch two separate `listener` subagents (`invoke_subagent` with `TypeName: "listener"`) to sort the running dialogue before forming your own conclusions.
- **Safety Boundaries**: Never type real passwords or payment card details. Honor `hold` stops before real-world actions (paying, sending, inviting, publishing, deleting) unless the user explicitly approves that specific button.
