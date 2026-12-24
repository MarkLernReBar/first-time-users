---
name: reality-check
description: >-
  Compares what synthetic users found with what real people did, keeps score, and improves the cast from it. Use when the user says "how right were they", "we tested with real users", "here's a real user session", "compare with our support tickets", "calibrate the synthetic users", "can I trust these", or shares a recording transcript, interview notes, reviews, tickets or analytics about a product that was tested.
---

# Reality check

Simulated people earn trust by being checked. This is where they are.

1. **Take the real evidence** in whatever form it comes: a session transcript, notes, tickets, reviews, a funnel. One real session is worth doing this for. Leave out names and private details.
2. **Fix the prediction first.** List what the synthetic run said, from its `findings.json`, before reading the real material closely. If there was no run, do one now and don't let anything from the real material reach the briefs.
3. **List what really happened** in the same shape: the moment, what the person did, their words.
4. **Match them**, by moment and cause, not by wording:
   - Both found it.
   - Only real people hit it. This is the important column. Why was it missed: nobody like them in the cast, a setting too kind, something that can't be simulated, or you had it as a doubt and didn't report it?
   - Only simulated people hit it. Either nobody real got that far, or it was invented.
5. **Compare the dialogue.** Put a few real remarks beside simulated ones about the same moment. What do real people talk about that these never do? How do they say it?
6. **Improve the cast.** Change people in `first-time-users.md` from what you learned: their patience, how they talk, what they bring from other tools, someone who was missing. Add short phrases in the real people's manner, never their actual identity. Don't add the missed problem itself to anyone's brief; that would be teaching to the test.
7. **Keep score** in `track-record.md` in the user's folder: date, product, how many real people, found by both, missed, invented, and one line on why. From then on, quote it in the limits of every report: "Checked against 6 real people so far: found 7 of the 11 problems they hit, and 3 that nobody hit."

Tell the user the score plainly, including when it's poor. If it's poor on one kind of thing, say to stop using it for that.

No real evidence yet? Offer a one-page guide for watching three to five people for twenty minutes each: the same errands from the briefs, what to say (almost nothing), what to write down, and the questions from the last report's "Ask a real person".
