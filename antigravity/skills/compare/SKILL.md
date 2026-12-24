---
name: compare
description: >-
  Compares two versions of a product, or a product and a rival, with the same synthetic users, blind. Use when the user says "which version is better", "before and after", "A/B this with synthetic users", "did the redesign help", "test the new one against the old one", or "how do we feel next to" a competitor.
---

# Compare

People are poor at scoring and good at choosing. So are these ones.

1. Call `context_load` to reuse any saved cast, prior baseline run, or product notes from `~/.first-time-users/context/`, then call `context_new_run` (with `label: "compare"`) for the run folder. Follow the visit skill for the stage, the answer key and the cast. The same people and the same errands go to both versions.
2. **Strangers both times.** Each person visits each version as a separate new agent with the same brief: `marisol-a` and `marisol-b`. Neither knows there is another version. Use `label` to keep track; the label is never shown to them.
3. **Choose the moments.** From the journals, pick three to six moments that happen in both: landing, the first press, the wait, the answer. Prefer ones where the film differs.
4. **Choose blind.** For each moment, make a `pair` with a neutral line such as "She pressed the first row". The order is random and hidden. Send each person as another new agent: their brief, the pair names, and "for each, look, then pick the one you'd rather live with and say why". They use `see_pair` and `pick_one`, with their own name as visitor (`marisol-a`). "Neither" is allowed.
   In the shell version, give them the command for those two tools only. Do not open the pair's `.json` file until everyone has picked. Make each pair twice (the second comes out in the opposite order), so that a habit of picking the top one shows up; if someone's choice flips with the order, it doesn't count.
5. **Sort what they said** on both versions with two listeners, as in the visit skill. Compare the kinds: did "finding the way" shrink? Did anything new start bothering people?
6. **Then the errands.** Who finished, in how many steps, who left, and where.
7. Say which won, on what, and by how much: "All four preferred the new opening. The old search was quicker for three of them." If it's a tie, say it's a tie. Point out anything the old one did better; it is about to be lost.

Report as in `../visit/references/report.md`, with version B as the subject and the choices in the summary. For a small comparison, the chat is enough. Record the comparison outcome in shared product notes via `context_save` (`append_notes`).

When comparing with someone else's product, use only what the public can open.
