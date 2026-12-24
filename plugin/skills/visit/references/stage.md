# Ways to see

Choose the first that works. Say which one you used in the report's limits.

## A. The stage tools
Tools ending in `glance`, `click`, `open`, `journal` and so on, from this plugin's `stage` server. A real browser, filmed at up to 60 frames a second. The `first-time-user` agent is given only the visitor tools, so it cannot read code, search or peek. Run `setup` once if the browser driver is missing.

## B. The same stage from the shell
If those tools are not listed but there is a shell:

    node <plugin folder>/engine/cli.mjs tools
    node <plugin folder>/engine/cli.mjs open '{"visitor":"dana","url":"https://…","run":"/abs/path/run"}'

The plugin folder is two folders above the skill's own folder. Pictures are saved and their paths printed; open them with the file reader. Start people as `first-time-user-on-trust` and put this in their message: the full command for their eyes and hands, their visitor name, the list of visitor tools only (glance, first_impression, look, look_closer, mutter, click, type, press, scroll, hover, drag, wait, go_back, leave, with their arguments), and "open each picture it prints". Leave out `journal`, `film`, `probe` and the run folder.

Cloud workspaces often block outside websites. If `open` says the site could not be reached, do not try other routes from the shell. Tell the user they can add the site's domain under Settings, Capabilities, and go on with C. Local addresses, prototypes and HTML files work without that.

## C. The session's own browser
Claude in Chrome, the built-in browser or a cloud browser. Start `first-time-user-on-trust` agents and tell them to work from screenshots, by position.
- **If that browser can run JavaScript in the page**, feel can still be judged, by you. After the page loads, run the contents of `engine/slow.js`, call `__slow(0.1)`, act, and take five or six screenshots while it moves. `__slow.log()` lists what moved and its real length. Set it back with `__slow(1)`. Some products read the clock before you can slow it; if the movement still runs at full speed, say it wasn't seen.
- **If it cannot**, you have stills only. Judge function, look and words. Mark all six feel qualities "not seen". Never guess at movement from two screenshots.
- Visitors here keep their own diary, and the report's quote check has nothing to check against. Write the findings as a document or in the chat instead, and copy quotes exactly.
- These browsers may be signed in as the user. Nothing here stops a hand before a real button, so the brief must list what not to press.

## Signed-in products
`signin` opens a window where the owner signs in by hand and keeps the session on their computer only. Then `open` with `signed_in`. It needs a screen, so it works on their own computer, not in a cloud workspace. Nobody, including you, ever types a password.

## The hand that stops
The stage will not press buttons that look like paying, sending, inviting, publishing or deleting. Add more with `hold`. Lift one with `allow` only when the owner has said yes to that exact button.

## Trying it with nothing to test
`engine/demo.html` is Halden, an invented project tool with the usual rough edges. Add `?smooth=1` for the version with the rough moments fixed.
