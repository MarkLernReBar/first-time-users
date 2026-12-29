---
name: people
description: >-
  Creates, grounds, or updates reusable panels of synthetic users across cold-start, returning, logged-in operator, and power-user roles, with structured cognitive, perception, and motor sidecars.
---

# People

Read `../visit/references/casting.md` and follow it.

1. Call `context_load` on `stage-director` to inspect existing casts in `~/.user-stage/context/casts/` (and any local `user-stage.md` or `first-time-users.md`).
2. **Interview & Telemetry Grounding (Preferred):** When the user supplies customer call transcripts (e.g., Fathom recordings), support tickets, session notes, or CRM notes, follow [Park et al. (2024)](https://arxiv.org/abs/2411.10109): extract real workflows, idioms, mental-model quirks, rival-tool habits, and abandonment triggers into composite personas (never copying real names or private data).
3. **Full-Lifecycle Spread:** Unless the user requests cold-start only, spread the cast across lifecycle tiers (`cold_stranger`, `returning_user`, `logged_in_operator`, `power_user`), accessibility/perception needs (`cvd`, `glare`, `zoom_scale`, `blind_screen_reader`), devices/surfaces (`web`, `cli_tui`, `phone`, `desktop`), patience (1–6), and taste.
4. **Structured Sidecar:** Keep each visitor's narrative brief under 300 words, and attach a director-only JSON/YAML cognitive sidecar (`lifecycle`, `role`, `working_memory_slots`, `satisficing_threshold`, `rival_tool_schemas`, `risk_aversion`, `perception`, `hand`, `model_slot`) that `open` enforces mechanically without exposing raw numbers to the visitor.
5. Check tenure-scoped house words (strip all product jargon for Day-0 strangers; strip only *new/unreleased* terms for returning and power users).
6. Save via `context_save` (`cast_name`, `cast_content`, `product`/`url`/`workspace`). Offer to run them on stage.
