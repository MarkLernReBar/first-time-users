# Judging feel

People have spent their lives with real things, and expect certain behaviour from anything that moves. When a screen keeps to it, nobody notices. When it breaks it for a tenth of a second, they feel "app" and can't say why. Six qualities cover it. Each is a question the mind is asking.

You judge these from film. The people supply the reactions; you supply the cause. A visitor will say "it sort of jumped at me". You find the frame.

## The six

**Natural. Did it come from somewhere, and settle?**
- Test: open and close everything that opens: panels, menus, cards, dialogs. Watch both directions.
- Good film: the thing starts where its cause was (the row you pressed, the edge it lives behind), slows as it lands, and goes back the way it came.
- Bad film: it's absent in one frame and complete in the next. It opens with care and closes with a blink. It overshoots and wobbles for no reason. It fades in from nowhere in the middle.
- Numbers: `one_frame_switch` on a large area, `share_in_one_frame` above .7.

**Native. Did it answer the hand as it touched?**
- Test: press things. `probe` with `hold_down`: press, hold, slide off, let go. Drag anything that looks draggable. Type fast.
- Good film: the pressed thing changes at once, even when the result is still coming. A dragged edge stays under the pointer.
- Bad film: nothing for half a second, so you press twice. The control reacts only on release. Sliding off still fires.
- Numbers: `first_change_ms` under 100 reads as touch, over 300 as delay. `real_answer_ms` is when the thing they asked for began. A quick highlight and a slow answer are two separate facts.

**Smooth. Is the pace steady even when the work isn't?**
- Test: whatever streams, loads or fills in. Lists arriving, answers being written, long scrolls.
- Good film: steady arrival. Space already held for what's coming. Each fact lands when it's ready, and a slow one doesn't hold up the rest. A missing one says why.
- Bad film: bursts and stalls. A spinner, then everything at once. Content landing and pushing what you were reading.
- Numbers: `jumps` (what moved by itself, and when), `longest_still_ms` in the middle of a movement, `frames_over_50ms`. Compare with the machine at rest in the journal; a slow machine is not the product's fault.

**Flowing. Did one movement hand over to the next?**
- Test: a whole errand, end to end, especially from one kind of screen to another: question to answer, list to detail, chat to side panel.
- Good film: the same object crosses over. The card becomes the first row. The name in the row becomes the title of the page. The search box travels to its new place. The second movement starts before the first has quite stopped.
- Bad film: one screen thrown away and another put down. Movements queued up, each finishing and resting before the next begins. The thing you pressed vanishes and a copy appears elsewhere.
- Numbers: `longest_still_ms` between two movements that belong together.

**Liquid. Can I change my mind halfway?**
- Test: `probe` with `change_of_mind`: open, then close (or press something else) about 150 ms later. Again at 80 and 250. Then type while something is opening. Undo, then redo.
- Good film: it turns round from where it is. Nothing is lost.
- Bad film: it finishes opening first, then closes. It jumps to an end and starts over. It ignores the second press. It gets stuck.

**Alive. Does it notice me, and can I see what it's attending to?**
- Test: make it work on something. Watch where it says it's looking. Pause. Come back after a while. Interrupt.
- Good film: it says in a few plain words what it is doing now, and points at the thing. It waits when you're typing. It never opens something over what you're reading. When you return, what changed is marked and the old value is still there to compare.
- Bad film: a spinner that means nothing. Messages that are clearly theatre. A pop-up while you're busy. Constant movement that isn't about anything.
- Alive is not lively. Movement with no reason behind it counts against.

## Eleven moments worth hunting for

If the product has these, film each one. They are where feel is won or lost.

| Moment | What right looks like |
|---|---|
| It thinks | One short line for each real step, then it folds away and can be reopened |
| An answer arrives | It takes its place and nothing around it moves |
| Facts fill in | Each lands when found; a missing one says why |
| Something opens in place | It opens right there and everything below makes room |
| Something moves beside | The thing itself crosses over and becomes part of the new view |
| You correct it | The fix lands on the thing you corrected, and the same mistake elsewhere follows |
| You undo | One press puts it all back; pressing again redoes it |
| The layout changes | New and old make room for each other in one movement |
| It asks you something | It waits for a pause and shows what the question is about |
| You step back | You go back to where you were, at the same place in the list |
| You return tomorrow | Nothing jumps out; what's new is marked beside what it was |

## Vibe is wider than movement

Before you look at any film, write one sentence: **if this were a room, whose is it, and would this person stay?** Then ask what makes it so.

- **First two seconds.** What did they compare it with? A product compared with a tax form and one compared with a good shop have both told you everything.
- **Voice.** Read the buttons, errors and empty states aloud. One person talking, or a committee? Does it still sound like itself when something goes wrong?
- **Look.** What is the loudest thing on the screen, and should it be? Does each colour mean one thing? Is the type calm? Is there room to breathe, or just emptiness?
- **Care in the corners.** Empty states, long names, zero results, plurals ("1 results", "You has"), the loading screen, the phone. People can't name these and always feel them.
- **Trust.** When does it first ask for something, and has it given anything yet? Does it say where things come from?
- **Its own character.** Cover the logo. Could this be any of fifty products?
- **Agreement.** Do the look, the words and the movement belong to the same thing? A warm page that snaps shut like a filing cabinet is not one thing.

## Verdicts

- **Holds**: nothing broke it in what was filmed.
- **Slips**: breaks in places. Say where.
- **Breaks**: breaks on the main path.
- **Not seen**: no film, or the moment never came up. Always better than a guess.

No scores out of ten. A number invites arguing about the number.
