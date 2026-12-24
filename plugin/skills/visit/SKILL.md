---
name: visit
description: >-
  Sends synthetic first-time users to a product, website, app, prototype or HTML file to try their own errands with no idea how it works, and reports what worked, what confused them, and how it felt, with film of each moment. Use when the user says "test my product", "run synthetic users", "what would a new user think", "user test this", "send some first-time users", "is this confusing", "does this feel good", or gives a link and wants a stranger's reaction.
---

# Visit

Strangers with real errands meet the product through pictures alone. Find out where they get lost and what it is like to be there.

There are two kinds of knowing here, and they must not mix. You will learn the product. The people must not. Everything below protects that.

## 1. Settle the visit

First call `context_load` (passing the product name, URL, or current workspace path) to pull the shared context from `~/.first-time-users/context/`: saved casts, prior runs, product notes, house words, saved sign-ins, and the shared `track-record.md`. This store persists across projects and across Claude and Antigravity.

You need where to land and who it is for. Take what the user has said and what `context_load` returned, and work out the rest yourself. Ask one question only if you cannot tell what the product is or where it lives. Say in a line what you are about to do and how many people are going. Default to 4 people; 3 for one small flow. Each person is a separate agent looking at many pictures, so say so before sending more than 6.

Never create accounts, spend money or credits, or message real people unless the user has said yes to that. If a sample search costs credits, ask.

## 2. Set the stage

Read `references/stage.md` and pick the best way to see. In short: the `stage` tools if they are listed (on Antigravity: MCP server `first-time-users_stage` via `call_mcp_tool`), otherwise the same stage from the shell, otherwise the session's own browser. Tell the user plainly if feel cannot be filmed.

Create a persistent run folder with `context_new_run` (passing `product`, `url`, `workspace`, and an optional short `label`) and use its returned path as `<run>` for every step below so Claude and Antigravity both see the run later.

## 3. Learn the product (you only)

Use it yourself for a few minutes. Write `<run>/answer-key.md`: what it is for, the paths it intends for the main errands with step counts, and a list called **House words**: every feature name, menu label and coined term it uses. Nobody else ever sees this file. Save the product URL, workspace, and house words with `context_save` so later runs reuse them.

## 4. Cast the people

If `context_load` returned a saved cast (in `~/.first-time-users/context/casts/` or a local `first-time-users.md`), use it. Otherwise follow `references/casting.md`. Write each brief to `<run>/briefs/<name>.md`.

Then check every brief against the house words. If a word is in both, and this person would not have used it before today, rewrite it. "Find a plumber's phone number" is an errand. "Run an enrichment" is a leak.

## 5. Send them

For each person: `open` a visit with their device, `eyes`, `hand`, `patience`, `wander` and `interrupt_at` from their casting, then start a **new** agent with their brief as the whole message, plus their visitor name. Use `first-time-user` when the stage tools exist, `first-time-user-on-trust` when they don't. Never fork yourself, never add "for context", never pass shared product notes or prior findings, never tell one about another, never hint at what you suspect. Run them side by side, up to 4 at once.

Add one more person to every run where feel matters: **the control**. Open a second visit for one of the cast with `dull: true` and start a fresh agent with the same brief under a different visitor name. The stage removes the movement and makes the page stutter. If this person's account of the feel is no worse than their twin's, the panel is not sensitive to feel on this product, and the report has to say so.

If agents cannot be started in this session, stop and say so. Do not play the people yourself: you have read the answer key. You can still do the closer look in step 7.

## 6. Sort what they said

Everyone talks to themselves the whole way through, and every word is kept. Start two `listener` agents, each new and separate, with only this: the run folder, their name (`listener-1`, `listener-2`), and how to reach the `dialogue` and `sort` tools. Don't tell them your suspicions. The second sorting measures how far the sorting can be trusted; where they split, read the remark yourself.

Do this before you form your own view, then read the dialogue in full, one person at a time, start to finish. The counts tell you where to look. The remarks tell you what happened.

## 7. Look closer (you)

Read every `journal`. Judge feel with `references/feel.md`, which has six qualities, how to test each, and what good and bad look like on film. Use `film` on every moment someone reacted to, and `probe` for things no polite visitor does, like changing their mind mid-movement. For that, open a visit of your own named `closer-look`.

Compare paths with the answer key: where did they leave it, and what did the screen say at that moment?

## 8. Fill the gaps people would have filled

Simulated people are too good at using things. In one study they finished every task where real people managed 88%, and found 3 of 10 trouble spots. `references/gaps.md` lists the known gaps and what this plugin does about each. Before you conclude anything:

- **Collect every "guessing" and "lost", even where they then got it right.** Someone real will take the other turn. Doubt predicts trouble better than failure does here.
- **Walk the road not taken.** For the two or three strongest second guesses, open a visit, and send a new person whose brief is the same. If they don't take that turn by themselves, follow it yourself and see how hard it is to get back.
- **Hold what they said against what they did.** Pleasant words after three dead presses are politeness. The doing wins.
- **Check it happens again.** For each finding of weight 3, send one more new person through that stretch. Put "It happened again to a second person" or "It didn't happen again" in `again`.
- **Doubt agreement.** If everybody said the same thing in the same way, that is the model talking, not four people. Count it once.

## 9. Decide what is true

- **Three layers, kept apart.** What happened (film, measurements), what someone felt (their words), what you think caused it.
- A finding needs a moment behind it. A feeling with no film and no quote is not a finding.
- Rank by what it did to a person: made them leave or nearly (3), made them wince (2), noticed in passing (1). One person nearly leaving outranks four who noticed a grey.
- Separate broken from taste. If people with opposite tastes both stumbled, it is broken. If only the minimalist minded, say it's taste and say whose.
- Look at what nobody mentioned. If film shows a two second wait that no one remarked on, report the wait and say no one remarked.
- Keep a list of what worked. Teams sand off the good parts by accident.
- If it is good, say it is good. Do not fill a quota.

## 10. Report

Write `<run>/findings.json` as described in `references/report.md` and run `report`. It refuses quotes nobody said and film that does not exist: fix the claim, never the check. Open the page and look at it, then hand it over the way this session shares pages (a private page if there is one, otherwise the file). Signed-in screens can hold private data, so look at the film before sharing it wider.

In the chat, give the headline, the one or two things to fix first, the one thing to protect, one remark worth hearing in full, and what to ask a real person. Nothing else.

Finish with `close`. Save a concise summary of the headline, top fixes, and open questions to shared product notes with `context_save` (`append_notes`), and save or update the cast in `~/.first-time-users/context/casts/` (`cast_content`) so the same people can come back from any project in Claude or Antigravity.
