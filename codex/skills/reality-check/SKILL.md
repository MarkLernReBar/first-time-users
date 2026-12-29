---
name: reality-check
description: >-
  Calibrates synthetic user panels against real user sessions, support tickets, or funnel analytics (PostHog/Mixpanel/GA4), maintaining stratified precision/recall scores in calibration.json and Spearman funnel concordance.
---

# Reality check

Synthetic panels earn trust only through empirical calibration.

1. Call `context_load` on `stage-director` to pull prior runs (`findings.json`), active cast, `calibration.json`, and `track-record.md`.
2. Ingest real evidence (session transcripts, tickets, reviews, or step-level analytics drop-off/rage-click tables) with PII stripped.
3. **Lock predictions first:** List what the synthetic run predicted before reading the real material closely.
4. Match by moment and root cause across categories (`way`, `sense`, `works`, `feel`, `trust`, `worth`) and severity weights (`1..3`):
   - **True Positive (TP):** Caught by both synthetic and real users.
   - **False Negative (FN):** Real users hit it; synthetic missed it (diagnose: missing lifecycle/persona, mild setting, unmodeled habit, or logged as doubt and dropped).
   - **False Positive (FP):** Synthetic flagged it; real users did not hit it (or didn't reach it).
5. Call `calibration_record` (`product`, `real_n`, `entries: [{ category, severity, tp, fp, fn }]`, `note`) to update `~/.user-stage/context/calibration.json` and `track-record.md`. Every future HTML report will display category calibration badges (`calibrated`, `caution`, `unreliable`) automatically.
6. If real step-level funnel drop-off rates exist, call `calibration_funnel` (`product`, `steps`) to compute tie-adjusted **Spearman rank correlation ($\rho_s$)** and tune `patience`, `wander`, and cognitive profiles empirically.
7. Update the cast via `context_save` (`cast_content`) using real idioms and mental-model patterns — never leaking the missed bug itself into a brief.
