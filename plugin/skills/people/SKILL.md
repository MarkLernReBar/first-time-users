---
name: people
description: >-
  Creates, shows or changes the cast of synthetic users: who they are, what they need to get done, how patient they are, and their taste. Use when the user says "create personas for testing", "make me some synthetic users", "add a user who", "change Marisol", "who's on the panel", "turn these customers into test users", or wants a cast to reuse across tests.
---

# People

Read `../visit/references/casting.md` and follow it.

- First call `context_load` to check existing casts in `~/.first-time-users/context/casts/` (and any local `first-time-users.md` in the workspace) so you build on what already exists across projects, Claude, and Antigravity.
- If the user has real material (interviews, call transcripts, support tickets, a CRM), build from that. Take situations, habits, phrases and complaints. Make a new person out of several; never copy a real customer, their name or their company.
- With nothing to go on, look at what the product is for and cast four who differ in ways that matter.
- Show each in a few lines: who, this morning's errand, patience, what they love, what makes them itch. Ask whether anyone is missing. One question, then save.
- Save to the shared context store using `context_save` (`cast_name` set to the product slug or `"default"`, plus `cast_content`, and `product`/`url`/`workspace` if known). That persists the cast across projects and across Claude and Antigravity (`~/.first-time-users/context/casts/`). If the user also wants a copy committed in their project folder, write `first-time-users.md` there too.
- Keep product words out of every brief. Check before saving.

Then offer to send them.
