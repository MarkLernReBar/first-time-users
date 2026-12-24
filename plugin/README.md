# First-Time Users

Simulated people who use your product for the first time and tell you what it was like.

Give it a link. A handful of strangers turn up, each with an errand, a level of patience and their own taste. They have never heard of your features. You get back what worked, what lost them, and what it felt like to be there, with film.

## What to say

- "Send first-time users to localhost:3000"
- "What would a first-time user make of this prototype?"
- "How does opening this panel feel?"
- "Did the redesign help? Old is here, new is here."
- "Make me a panel of roofing company office managers"
- "Here are notes from two real users. How right were the synthetic ones?"

## The running dialogue

Everyone talks to themselves the whole way through. Every remark is kept beside the screen it was about, and sorted by two separate readers: finding the way, making sense, does it work, not what I expected, how it moves, how it looks, how it talks, trust, is it for me, wishing. Each gets a mood. The report shows the full dialogue for each person, how their mood moved, and lets you pick out one kind across everyone. Filler that could be said about any product is set aside and counted.

## What makes it different

- **They only see pictures.** No page code, no labels hidden from view, no menu of features. If an icon makes no sense by eye, it makes no sense to them.
- **They can see movement.** Every press is filmed at up to 60 frames a second and laid out as a strip. They are also told how long they waited, because an AI doesn't feel three seconds go by.
- **They can leave.** Each has a set amount of patience, and the browser keeps the count.
- **They're not too good at it.** Left alone, AI users read everything, never miss and always guess right. Here only the spot they look at is sharp, hurried hands miss small targets, and when they're unsure they sometimes take the wrong turn.
- **They get checked.** Bring notes from real people and it scores itself, then improves the cast.
- **Feel has a vocabulary.** Natural, native, smooth, flowing, liquid, alive. Each has a test, and a verdict of "slips" or "breaks" needs film behind it.
- **There's a control.** One person gets your product with its feel stripped out. If they don't mind, the panel's opinions on feel are worth less, and the report says so.
- **No invented quotes.** The report won't build if someone is quoted saying something they didn't.

## What it needs

Node 18 or later and Chrome, Edge or Chromium. The first run installs a small browser driver (playwright-core) from npm if there isn't one. No account, no key. Sessions, film, saved sign-ins, casts, product notes, and the shared track record stay on your machine under `~/.first-time-users/` (override with `FIRST_TIME_USERS_HOME`), shared across projects and across both Claude and Antigravity. What the people see goes to the model, as in any chat.

In Claude's cloud workspace, outside websites have to be allowed first (Settings, Capabilities). Local addresses and HTML files work without that. If the plugin's own browser can't reach your product it uses the session's browser, where movement can't always be filmed.

## What it won't do

It doesn't type passwords or card numbers. It stops before buttons that look like paying, sending, inviting, publishing or deleting, unless you've said yes to that button. This goes by the words on the button, so for a live product with real data, use a test account.

## What it can't tell you

Whether people will love it, pay for it or come back. It can't tell you what share of people will succeed either: AI users finish more than real ones do. Simulated people are good at finding confusion and rough edges. Every report ends with what to ask a few real ones.
