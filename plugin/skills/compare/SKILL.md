---
name: compare
description: >-
  Compares two versions of a product (baseline vs PR/redesign, or rival comparison) with blind synthetic users, order-swapped side-by-side pairs, Krippendorff-coded dialogue, and diff_runs regression checks.
---

# Compare

People are poor at absolute scoring and strong at blind pairwise choice. So are synthetic users.

1. Call `context_load` and `context_new_run` (`label: "compare"`) on `stage-director`. Follow `visit` for the answer key, cast, lifecycle mix, and auth fixtures.
2. **Strangers to the comparison:** Send each persona to Version A (`marisol-a`) and Version B (`marisol-b`) as fresh isolated `synthetic-user` subagents with identical briefs and scenario fixtures. Neither knows another version exists.
3. **Order-swapped blind pairs:** Pick 3–6 matched moments (`pair` with neutral description). Generate each pair twice so order flips (`ONE`/`TWO`); discard votes that flip with display order.
4. **Cross-family coding & adjudication:** Sort both versions blindly with two cross-family `listener` agents, adjudicate splits into `consensus.json`, and run `diff_runs` to surface quantitative completion, latency, dead-click, feel, and accessibility deltas.
5. Report clearly what won, where it tied, and anything Version A did better that Version B risks losing. Record summary via `context_save` (`append_notes`).
