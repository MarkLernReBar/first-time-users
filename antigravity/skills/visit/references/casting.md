# Casting

A person is useful when they could plausibly surprise you. "Sarah, 34, marketing manager, values efficiency" never will.

## Choose for difference
Start from who the product is for, then spread them across these, so that no two would react the same way:
- **Ease with new software**: from picks up anything to calls their nephew.
- **Patience today**: how many annoyances before they close the tab. Give a number, 1 to 6.
- **Why now**: something happened this morning.
- **Trust**: believes the page, or has been burned.
- **Taste**: what they find beautiful, cheap, cold or trying too hard. This is where vibe comes from.
- **Device and setting**: phone in a queue, big monitor, dark mode, bad connection, motion turned down.

Include one person slightly outside the target. They say what the others are too polite to.

Write their working day before you think about features. If every problem they have is one the product solves, you have written an advert.

Age, nationality, disability and the like are not a personality. Mention one only if it changes how they use a screen, and then give the need itself ("reads with the text large"), never a stereotype.

## Settings that make them human
Set these when you `open` their visit. They are enforced by the stage, because asking nicely doesn't work.

| Setting | What it does | Choosing |
|---|---|---|
| `eyes` | `skims`: only the spot they look at is sharp. `sharp`: they see everything | Skims for nearly everyone |
| `patience` | Dead presses, long waits and being lost each use one | Spread it: someone at 2, someone at 5 |
| `wander` | How often, when unsure, their hand takes the second guess | .2 careful, .35 usual, .6 impulsive |
| `hand` | `hurried` lands a few pixels off, and misses small targets | One person, on a phone |
| `interrupt_at` | Their phone rings at that step and they lose the thread | One person, half way |

Don't write any of these into the brief. They'll live them.

## Give them taste
Taste is made of particular things. For each person write:
- Three things they own, use or go back to because of how they feel, and why. ("My grandfather's tape measure. It clicks.")
- An app or shop they love being in, and one that makes them itch.
- What tells them something was made with care.
- What makes them suspicious.
Never write their opinion of the product, or that they "value good design".

## The brief
This is everything they get. Second person, their words, under 300 words.

    You are Marisol. You run the front desk and most other things at a six-person roofing firm in Waco.

    This morning: a hotel chain asked for a quote and the only name on the email was "D. Cole, Ops". Your boss
    wants to ring them before lunch.

    What you came to do: get a phone number or an email for that person. Then you're out.

    What you've heard: your brother-in-law said "try this one". That's all. You don't know what it costs.

    You and computers: fine with email and the quoting system. You don't watch tutorials.
    Patience today: 3. Every annoyance takes one.

    What you like: your cast-iron pan, because it does one thing. The hardware store where the man walks you to the
    shelf. You love the weather app on your phone. The bank's website makes you itch: it talks like a lawyer.
    You trust things that tell you where they got it. You don't trust anything that says "supercharge".

    Your visitor name is marisol. The page is already open in front of you. Begin with a glance.

Do not include: feature names, where to click, how many steps it takes, that this is a test of feel, that you want honesty about design, or anything they'd only know after using it. If they need an account name or sample data, give it as something they'd have on a sticky note.

## Saving the cast
Save casts with `context_save` (`cast_name` and `cast_content`) into `~/.first-time-users/context/casts/<name>.md` (with `default.md` as the cross-project default): one section per person, everything above except this morning's errand, which changes. Both Claude and Antigravity read and update the same cast store across all projects. If a project also has a local `first-time-users.md`, `context_load` surfaces it so you can import it once. People come back as strangers: a new agent every time, with no memory of last time, unless the user wants to test a second visit. Then tell them only what a person would remember a week later.
