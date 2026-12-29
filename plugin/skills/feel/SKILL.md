---
name: feel
description: >-
  Judges how a screen, flow, component, animation, or CLI/TUI interaction feels: natural, native, smooth, flowing, liquid, alive. Captures 60 fps film + H.264 MP4 + audio telemetry, runs interruption probes, and pins exact failing frames and fixes.
---

# Feel

A close inspection of one interaction across Web, CLI/TUI, Mobile, or Desktop.

1. Call `context_load` and `context_new_run` (`label: "feel"`, `surface`) on `stage-director`. Read `../visit/references/feel.md`.
2. Open a visit named `closer-look`. Try the interaction once as a human and write your first gut impression before reading telemetry.
3. Evaluate the six feel qualities (`natural`, `native`, `smooth`, `flowing`, `liquid`, `alive`). Watch both directions (open and close). Call `film` at 12–16 frames cropped tight, inspect `clip.mp4` + audio telemetry (autoplay/latency), and run `probe` (`change_of_mind` at 80/150/250 ms and `hold_down`).
4. Retest on `phone` (checking soft-keyboard occlusion and thumb targets), with `less_motion: true`, and optionally with `perception: { glare: true }` or `cvd`.
5. For a second opinion, run two opposite-taste `synthetic-user` agents plus a `dull: true` control visit.

Lead with one sentence on how it feels, the exact failing frame or telemetry number, and the concrete code/timing fix. Say plainly when it already feels right.
