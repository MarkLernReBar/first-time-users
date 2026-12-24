---
name: feel
description: >-
  Judges how one screen, flow, component or animation feels: natural, native, smooth, flowing, liquid, alive. Films it, tries to break it, and says which frame goes wrong and what to change. Use when the user says "how does this feel", "check the vibe", "is this smooth", "does the animation feel right", "why does this feel off", "make it feel native", or wants feel looked at without a full user test.
---

# Feel

A close look at a small thing. No errands, no journeys.

1. Call `context_load` to check prior feel findings or saved sign-ins for this product, and create a run folder with `context_new_run` (with `label: "feel"`) when filming. Set the stage: `../visit/references/stage.md`. If movement cannot be filmed, say so first and offer what can be judged.
2. Read `../visit/references/feel.md`.
3. Open a visit named `closer-look`. Use the thing as a person would, once, and write down your first feeling before measuring anything.
4. Go through the six, running each test on this thing. For every movement, watch both directions. `film` the interesting stretch at 12 to 16 frames, cropped close. `probe` a change of mind at 80, 150 and 250 ms.
5. Try it again on a phone, and with `less_motion`. With less motion it should change calmly without travelling, not break.
6. If the user wants a second opinion, send two people with opposite tastes on an errand that passes through this moment, following the visit skill from step 4. Don't tell them what you're looking at.

Answer in the chat for something small. Lead with what it feels like in one sentence, then what causes it, with the frame ("at 0.18 s it is half open, at 0.20 s it's gone"), then the change to make. Give real values when you have the code: the property, the curve, the length. If the user has the code open and asked for it to be right, fix it, film it again, and show before and after.

Say when it's already right.
