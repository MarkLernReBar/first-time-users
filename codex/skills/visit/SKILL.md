---
name: visit
description: >-
  Sends synthetic users across any lifecycle stage (cold stranger, returning user, logged-in operator, power user) to test a web app, CLI/TUI tool, mobile app, or desktop app through pixels (or blind screen-reader speech) only, with 60 fps MP4 feel capture, blind cross-family coding, and verified reporting.
---

# Visit

Synthetic users with real jobs, backstories, and cognitive limits meet your product through rendered frames (or zero-pixel screen-reader speech) alone.

Two axes stay strictly separate:
- **Axis A — Developer Firewall (ALWAYS BLIND):** Visitors never see code, DOM/ARIA internals, `answer-key.md`, `director.key`, product notes, or test hypotheses.
- **Axis B — User Lifecycle (CONFIGURABLE):** Match each visitor to the scenario (`cold_stranger`, `returning_user`, `logged_in_operator`, or `power_user`).

## 1. Settle the visit & unlock `stage-director`

Call `context_load` on `stage-director` (on Antigravity, read `~/.user-stage/runtime/director.key` once with `read_file` and pass it as `director_key`). Pull saved casts, scenarios, returning-user memory ledgers, house words, saved sign-ins, and `calibration.json`.

Determine:
- Target **surface** (`web`, `cli_tui`, `mobile_ios`, `mobile_android`, `desktop_linux`, `desktop_macos`, `desktop_windows`) and entry URL or command.
- **Lifecycle mix & auth** (`cold_stranger`, `returning_user`, `logged_in_operator` with RBAC `role` + `AuthProvider`, `power_user`) plus `mutation_policy` (`sandbox_full`, `tenant_jailed`, `read_only`).
- Panel size: 3–4 heterogeneous personas for fast iteration; 6–8 across lifecycle tiers + accessibility + control for release gating (stop early if 2 consecutive diverse personas find 0 new weight-2/3 issues). Never scale by cloning one model — route across distinct VLM families when possible (lowering $\rho$ to raise $N_{\text{eff}}$).

## 2. Set the stage & open Live Observation Room

Read `references/stage.md` and `references/scenarios.md`. Create a persistent run folder via `context_new_run` (`product`, `url`, `workspace`, `surface`, `label`). Optionally call `theater_url` to give the user a live localhost Observation Room link.

## 3. Learn the product (director only)

Inspect the product yourself and write `<run>/answer-key.md`: intended paths, step counts, and **House words** (splitting core domain nouns vs. *newly shipped / coined* terms). Nobody else ever sees this file. Save metadata via `context_save`.

## 4. Cast & prepare briefs

Reuse or craft the cast (`references/casting.md`), including structured cognitive, perception (`cvd`, `glare`, `zoom_scale`, `blind_screen_reader`), and motor (`hurried`, `tremor`, `keyboard_only`) sidecar settings.
- For **`cold_stranger` (Day 0):** strip all product house words from the brief.
- For **`returning_user`:** run `context_decay` (`elapsed_days: 3 | 7 | 14 | 30`) and include the decayed memory fragment plus `memory_snapshot`; strip only *newly shipped* terms.
- For **`logged_in_operator` / `power_user`:** keep core domain nouns and include explicit rival-tool habits; strip only unreleased feature names.

Write each brief to `<run>/briefs/<name>.md`.

## 5. Send them (hard capability isolation & 3-tier routing)

For each person, call `open` on `stage-director` with their `surface`, `lifecycle`, `role`, `auth` / `signed_in`, `mutation_policy`, `scenario` (`desk_files`, `desk_note`, `mailpit_url`, `faults`), `eyes`, `perception`, `hand`, `patience`, `wander`, `interrupt_at`, `cognitive`, and `video_native`.

`open` returns a private **`token`** for that visitor. Launch a fresh `synthetic-user` subagent (or `synthetic-user-on-trust` if MCP is unavailable) with ONLY their brief, visitor name, and private `token`. Never pass `director.key`, `answer-key.md`, code, or other visitors' logs.
- **Real `interrupt_at` reset:** When a visitor receives `[INTERRUPTED]`, call `resume_interrupted` and launch a **fresh** `synthetic-user` subagent with ONLY their original brief, the lossy fuzzy handoff summary, and the rotated `token`.
- **Control visit:** Where feel matters, open one twin with `dull: true` so the panel's feel sensitivity is measured objectively.
- **3-Tier Model Routing:** Use frontier Video+Audio VLMs for `glance`, `first_impression`, feel review, post-exit recall, and cross-family listeners; use fast multimodal models (`flash`) for routine mid-journey steps when running large panels.

## 6. Stimulated Retrospective Recall

After each visitor calls `leave`, run `recall` (`visitor`, `run`) to select 3–5 high-signal friction moments (dead clicks, rage-clicks, pogo-sticking, >2.5s waits, abandonment). Ask the exiting visitor about those clips in their own voice, then save their answers with `recall` (`answers`).

## 7. Blind Cross-Family Sorting & Adjudication

Launch two separate `listener` subagents — **prefer different model families** (e.g., native Antigravity + OpenRouter or distinct tiers) so same-model bias does not inflate agreement. Each calls `dialogue`, writes rationale-first JSON, and submits via `sort` (`run`, `by`, `model`, `file`).
- Inspect Krippendorff's `α` (`about`, `set-MASI`, `mood ordinal`, `hollow AC1`) and `sorted/splits.json`.
- Resolve every substantive split (via a 3rd cross-family listener or director review) and commit `sorted/consensus.json` via `adjudicate`. Never drop `listener-2`.

## 8. Closer look & gap closure

Read every `journal`, review `film` clips and `probe` micro-interactions (`references/feel.md`), and apply `references/gaps.md` — empirically grounded in [Zhong et al. (arXiv:2512.03568)](https://arxiv.org/abs/2512.03568) (AI walkthroughs over-complete tasks and miss ~7 of 10 human trouble spots unless constrained) and [Panda, PlantedUX (arXiv:2612.36825)](https://arxiv.org/abs/2612.36825) (classic discovery curves overestimate completeness due to invisible-ceiling bias):
- Collect every `guessing`/`lost` doubt, behavioral proxy (`rage_click`, `pogo_stick`, `shortcut_dead_end`), and Behavioral-vs-Verbal Divergence flag (`polite_masking`).
- Walk the road not taken on top second guesses; check repeatability of weight-3 findings with a fresh visitor.
- Surface any `security_events` (Indirect Prompt Injection attempts detected in page text).

## 9. Report, PR Diff & Auto-Repro

Write `<run>/findings.json` (`references/report.md`) and run `report` to generate `report/index.html` and `run-metrics.json`.
- If comparing against a baseline run, call `diff_runs`.
- For weight-3 findings, call `export_repro` to generate Playwright `.spec.ts` + `trace.zip`, VHS `.tape`, or Maestro `.yaml` regression stubs.
- Snapshot returning-user state on `close` (`snapshot_to`) when testing multi-day journeys, update shared notes via `context_save`, and give the user a concise headline, top fixes, one thing to protect, one full quote, and what to ask real people.
