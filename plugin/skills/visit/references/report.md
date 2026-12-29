# findings.json & Verified Reporting

    {
      "product": "Name", "date": "29 December 2026",
      "headline": "The one thing to know, under 9 words",
      "summary": "Two or three sentences: who came (lifecycle + surface), how it went, what it felt like.",
      "people": [{ "id": "marisol", "name": "Marisol", "who": "Ops admin at a roofing firm",
                   "came_to": "Export last quarter's unpaid invoices", "outcome": "Left after 7 steps blocked by soft keyboard",
                   "words": "Cramped, abrupt, hesitant", "quote": { "who": "marisol", "text": "exact words" } }],
      "findings": [{ "title": "What a person would say went wrong", "kind": "works | look | feel | words | trust | a11y | security",
                     "weight": 3, "who": ["marisol"], "happened": "What was on screen and what it did to them",
                     "quote": { "who": "marisol", "text": "exact words" }, "fix": "One concrete thing to try",
                     "again": "Optional. Happened again to a second person.",
                     "measured": "Optional. Exact latency, frame, or a11y count.",
                     "clip": { "who": "marisol", "step": 6 } }],
      "feel": { "natural": { "verdict": "holds | slips | breaks | not seen", "why": "…", "quote": {}, "clip": {} },
                "native": {}, "smooth": {}, "flowing": {}, "liquid": {}, "alive": {} },
      "keep": [{ "title": "…", "why": "…", "clip": {} }],
      "taste": ["Who liked it, who didn't, and why"],
      "ask": ["3-5 concrete things to test with real people"],
      "control": "Did the dull control visitor notice degraded feel?",
      "limits": ["Simulated panel limits, surface/auth scope, calibration record"]
    }

- `report` merges all listeners via `sorted/consensus.json` (never dropping `listener-2`), embeds Krippendorff's `α`, Behavioral-vs-Verbal Divergence counts, Panel Diversity ($N_{\text{eff}}$), Calibration badges, and H.264 MP4 clips, and emits machine-readable `run-metrics.json` for `diff_runs`.
- Quotes are checked strictly against visitor journals (including retrospective `recall` answers). Missing quotes or film fail the build.
- Keep to 6–10 findings max, merged by root cause.
