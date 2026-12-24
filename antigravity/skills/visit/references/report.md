# findings.json

    {
      "product": "Name", "date": "24 December 2026",
      "headline": "The one thing to know, under 9 words",
      "summary": "Two or three sentences: who came, how it went, what it was like to be there.",
      "people": [{ "id": "marisol", "name": "Marisol", "who": "Runs the office at a roofing firm",
                   "came_to": "Get a phone number", "outcome": "Left after 9 steps without it",
                   "words": "Handsome, quiet, unsure", "quote": { "who": "marisol", "text": "exact words" } }],
      "findings": [{ "title": "What a person would say went wrong", "kind": "works | look | feel | words | trust",
                     "weight": 3, "who": ["marisol"], "happened": "What was on the screen, and what it did to them",
                     "quote": { "who": "marisol", "text": "exact words" }, "fix": "One concrete thing to try",
                     "again": "Optional. It happened again to a second person.",
                     "measured": "Optional. A number in a plain sentence.",
                     "clip": { "who": "marisol", "step": 6 } }],
      "feel": { "natural": { "verdict": "holds | slips | breaks | not seen", "why": "…", "quote": {}, "clip": {} },
                "native": {}, "smooth": {}, "flowing": {}, "liquid": {}, "alive": {} },
      "keep": [{ "title": "…", "why": "…", "clip": {} }],
      "taste": ["Who liked it, who didn't, and what that says about who it's for"],
      "ask": ["What to try with a real person, and what to watch for"],
      "control": "Did the person on the stripped-down copy notice? Say so either way.",
      "limits": ["…"]
    }

- The running dialogue goes in by itself: every remark, in order, beside the screen it was about, sorted by kind and mood, for every person. The report won't build until it has been sorted. Don't retype it.
- What each person did (steps, dead presses, waits, doubts, wrong turns) is counted from the record and shown beside what they said.
- `id` is the visitor name. `who` in findings lists only people who hit it, not the control.
- A clip can take `from_ms`, `to_ms`, `box` (picture pixels: left, top, right, bottom) and `still: true` for a single picture. Trim to the moment.
- "Slips" and "breaks" need a clip. Leave out `quote` or `clip` when there isn't one.
- Six to ten findings at most. Merge those with one cause.
- Write for the person who will fix it: plain words, no jargon, no "users reported".

Always say in the limits:
- These people are simulated. They are good at finding confusion, dead ends and rough moments. They are weaker on whether someone would love it, pay for it or come back. Treat those as questions to put to a few real people.
- How the product was seen, and what was not reached.
- How many people came, and that four agreeing is not a survey.
