// Split tool schemas for hard capability separation:
//   - VISITOR_TOOLS: served exclusively by mcp-visitor.mjs (requires per-visitor capability token)
//   - DIRECTOR_TOOLS: served exclusively by mcp-director.mjs (requires director.key handshake on Antigravity)

const S = d => ({ type: 'string', description: d });
const N = d => ({ type: 'number', description: d });
const B = d => ({ type: 'boolean', description: d });
const A = d => ({ type: 'array', items: { type: 'string' }, description: d });
const O = d => ({ type: 'object', description: d });

const who = {
  visitor: S('Your visitor name, as you were given it'),
  token: S('Your private visitor capability token from your brief (enforced by stage-visitor)'),
};

// Lightweight System-1 default: mutter or brief thinking, certainty tag, optional expect/nearly on System-2 escalation.
const mind = {
  reaction: S('What you made of what just happened. Optional if unremarkable; "Fine" is a real answer'),
  thinking: S('Brief thought in your own voice (1-15 words). Optional when acting on fast habit (sure="auto")'),
  expect: S('What you think will happen (required in classic mode or when sure is guessing/lost)'),
  sure: S('auto (fast habit), sure, guessing, or lost. Use guessing if anything else looked nearly as likely'),
  nearly: S('What else you nearly went for, if anything'),
};

const side2 = {
  nearly_x: N('Where that other thing is, across'),
  nearly_y: N('Where that other thing is, down'),
};

const T = (name, description, properties, required = [], side = 'director') => ({
  name,
  side,
  description,
  inputSchema: { type: 'object', properties, required },
});

export const VISITOR_TOOLS = [
  T('glance', 'The first two seconds: a quick saliency-weighted view where only the biggest things register. Do this once when you arrive.', who, ['visitor'], 'visitor'),
  T('first_impression', 'Say what you made of the glance before you look closely.', {
    ...who,
    what_is_it: S('What do you think this is?'),
    for_me: S('Is it for someone like you? Why?'),
    feels_like: S('What place, shop, person or object does it remind you of?'),
    gut: S('Your gut reaction, honestly'),
  }, ['visitor', 'what_is_it', 'for_me', 'feels_like', 'gut'], 'visitor'),
  T('look', 'Look at the screen as it is now (or hear current focus in blind screen-reader mode).', who, ['visitor'], 'visitor'),
  T('look_closer', 'Move your sharp gaze to a spot in the picture to read what is there.', {
    ...who,
    x: N('Across, in picture pixels'),
    y: N('Down, in picture pixels'),
    say: S('What you mutter, if anything'),
  }, ['visitor', 'x', 'y'], 'visitor'),
  T('mutter', 'Say something out loud without acting: a doubt, a laugh, a memory, a complaint.', {
    ...who,
    say: S('What you say'),
  }, ['visitor', 'say'], 'visitor'),
  T('click', 'Click or tap a spot in the picture. Returns film/video of what happened and the current screen.', {
    ...who,
    x: N('Pixels across, from the left of the picture'),
    y: N('Pixels down, from the top'),
    ...mind,
    ...side2,
  }, ['visitor', 'x', 'y', 'sure'], 'visitor'),
  T('type', 'Type into the focused input or terminal.', {
    ...who,
    text: S('What you type'),
    enter: B('Press Enter at the end'),
    ...mind,
  }, ['visitor', 'text', 'sure'], 'visitor'),
  T('press', 'Press a key or shortcut, such as Enter, Escape, Tab, ArrowDown, Control+c, Meta+k.', {
    ...who,
    key: S('The key or chord'),
    ...mind,
  }, ['visitor', 'key', 'sure'], 'visitor'),
  T('scroll', 'Scroll the view. Positive down scrolls downward.', {
    ...who,
    down: N('How far, in picture pixels (or terminal lines)'),
    x: N('Pointer across, if it matters'),
    y: N('Pointer down, if it matters'),
    ...mind,
  }, ['visitor', 'down', 'sure'], 'visitor'),
  T('hover', 'Rest the pointer on a spot without clicking.', {
    ...who,
    x: N('Across'),
    y: N('Down'),
    ...mind,
  }, ['visitor', 'x', 'y', 'sure'], 'visitor'),
  T('drag', 'Press, move, and let go.', {
    ...who,
    x: N('From, across'),
    y: N('From, down'),
    to_x: N('To, across'),
    to_y: N('To, down'),
    ...mind,
  }, ['visitor', 'x', 'y', 'to_x', 'to_y', 'sure'], 'visitor'),
  T('gesture', 'Perform a mobile/desktop/terminal physical gesture: double_tap, long_press, swipe, pinch, resize, back, home, ime_dismiss.', {
    ...who,
    kind: S('double_tap | long_press | swipe | pinch | resize | back | home | ime_dismiss'),
    x: N('Start or center across'),
    y: N('Start or center down'),
    to_x: N('End across (for swipe)'),
    to_y: N('End down (for swipe)'),
    scale: N('Pinch scale (>1 zoom in, <1 zoom out)'),
    duration_ms: N('Gesture duration in ms'),
    width: N('Target width or terminal cols (for resize)'),
    height: N('Target height or terminal rows (for resize)'),
    ...mind,
  }, ['visitor', 'kind', 'sure'], 'visitor'),
  T('sr_navigate', 'Screen-reader navigation (used when eyes="blind_screen_reader"): next, prev, activate, headings, landmarks, links, forms, read_all.', {
    ...who,
    command: S('next | prev | activate | headings | landmarks | links | forms | read_all'),
    ...mind,
  }, ['visitor', 'command', 'sure'], 'visitor'),
  T('wait', 'Sit and wait.', {
    ...who,
    seconds: N('1 to 20'),
    ...mind,
  }, ['visitor', 'seconds', 'sure'], 'visitor'),
  T('go_back', 'Press the browser/app back button.', {
    ...who,
    ...mind,
  }, ['visitor', 'sure'], 'visitor'),
  T('check_inbox', 'Check your email inbox (when your scenario has one) and see any received messages as pictures.', {
    ...who,
    message_index: N('Optional 0-based message index to open as a picture'),
  }, ['visitor'], 'visitor'),
  T('check_desk', 'Look at the files and sticky notes sitting on your desk for this task.', who, ['visitor'], 'visitor'),
  T('leave', 'Close the tab/app when finished or when you would genuinely give up.', {
    ...who,
    reaction: S('What you made of the last thing that happened'),
    did_it: S('Did you get done what you came for?'),
    why_leaving: S('Why are you leaving now?'),
    nearly_quit: S('When did you come closest to giving up?'),
    how_it_felt: S('How did it feel to use? Not what it does: what it was like'),
    best_moment: S('A moment you liked and why, or none'),
    worst_moment: S('A moment that bothered you and why, or none'),
    three_words: S('Three words for its character'),
    trust: S('Would you trust it with something that matters to you? Why?'),
    tell_a_friend: S('What would you say to a friend about it?'),
    come_back: S('Would you come back? Be honest'),
  }, ['visitor', 'did_it', 'why_leaving', 'how_it_felt', 'three_words', 'trust', 'tell_a_friend', 'come_back'], 'visitor'),
  T('see_pair', 'See the same moment done two ways (blind comparison).', {
    pair: S('The pair ID you were given'),
    ...who,
  }, ['pair'], 'visitor'),
  T('pick_one', 'Say which of the two versions you would rather live with.', {
    pair: S('The pair ID'),
    ...who,
    pick: S('one, two or neither'),
    why: S('Why, in your own words'),
  }, ['pair', 'visitor', 'pick', 'why'], 'visitor'),
];

const directorKeyProp = {
  director_key: S('Coordinator handshake key read once from ~/.user-stage/runtime/director.key (required when handshake mode is active)'),
};

export const DIRECTOR_TOOLS = [
  T('setup', 'Install missing runtime dependencies into ~/.user-stage (web Playwright, sharp/guidepup perception, or cli PTY/xterm).', {
    ...directorKeyProp,
    surface: S('web | perception | cli | all (default: web)'),
  }, [], 'director'),
  T('open', 'Put a synthetic user on any surface (web, cli_tui, mobile_ios, mobile_android, desktop_linux, desktop_macos, desktop_windows) with lifecycle, auth, cognitive, perception, motor, and scenario settings. Returns a private VISITOR_TOKEN for that visitor only.', {
    ...directorKeyProp,
    visitor: S('Visitor name'),
    surface: S('web (default) | cli_tui | mobile_ios | mobile_android | desktop_linux | desktop_macos | desktop_windows'),
    url: S('Starting URL (web) or app bundle/package ID (mobile/desktop)'),
    command: S('Command + args to run (for cli_tui surface)'),
    cwd: S('Working directory (for cli_tui surface)'),
    run: S('Absolute run folder path'),
    lifecycle: S('cold_stranger (default) | returning_user | logged_in_operator | power_user'),
    role: S('RBAC role label for logged-in scenarios (e.g. owner, admin, editor, viewer, guest)'),
    device: S('desktop, laptop, wide, tablet, phone (web) or colsxrows like 80x24, 120x36 (cli_tui)'),
    dark: B('Dark mode / dark terminal theme'),
    less_motion: B('Prefers reduced motion'),
    slow_network: B('Throttle to poor network'),
    dull: B('Control visit: strips animations and injects jank to test feel sensitivity'),
    signed_in: S('Saved vault sign-in name (from signin)'),
    auth: O('Tier 1-3 AuthProvider spec: { tier, command, env, storageStatePath, indexedDB, role, webauthn }'),
    mutation_policy: S('sandbox_full | tenant_jailed (default for signed-in) | read_only'),
    allowed_write_hosts: A('Hosts permitted for mutations under tenant_jailed'),
    scenario: O('Optional ScenarioSpec: { fixture, desk_files, desk_note, mailpit_url, inbox_email, faults, branch_provider }'),
    memory_snapshot: S('Path to prior surface state snapshot to restore (returning_user)'),
    eyes: S('skims (default: 3-ring foveated + saliency) | sharp | blind_screen_reader'),
    perception: O('Perceptual filters: { cvd: "protanopia"|"deuteranopia"|"tritanopia"|"achromatopsia", cvd_severity: 0..1, glare: bool, cataract: bool, zoom_scale: 1..4, soft_keyboard: bool }'),
    hand: S('steady | hurried | tremor | keyboard_only'),
    patience: N('Patience budget 1 to 6'),
    wander: N('0 to 1: probability of taking second guess when unsure (default 0.35)'),
    interrupt_at: N('Step number at which real context-reset interruption fires'),
    cognitive: O('Structured CognitiveProfile sidecar: { working_memory_slots, satisficing_threshold, rival_tool_schemas, domain_literacy, ui_literacy, risk_aversion, habit_anchors }'),
    think_aloud_mode: S('system1 (default: lightweight mutter + post-exit recall) | classic (strict every-step fields)'),
    video_native: B('Deliver H.264 MP4 micro-clips + audio to video-capable VLMs (default false -> hybrid contact strip + audio log)'),
    hold: A('Additional destructive button/command words to hold'),
    allow: A('Specific button/command words explicitly approved by the owner'),
    hosts: A('Additional web hosts allowed for navigation / OAuth IdP hops'),
    label: S('Version label for compare runs'),
  }, ['visitor', 'run'], 'director'),
  T('resume_interrupted', 'After interrupt_at pauses a visitor, returns the lossy fuzzy handoff summary, rotated visitor token, and current screenshot for a fresh subagent turn.', {
    ...directorKeyProp,
    visitor: S('Visitor name'),
  }, ['visitor'], 'director'),
  T('journal', "Read a visitor's full session: first impression, steps, appraisal timeline, behavioral proxies, measurements, security events, and exit answers.", {
    ...directorKeyProp,
    visitor: S('Visitor name'),
    run: S('Run folder'),
  }, ['visitor'], 'director'),
  T('film', 'Inspect a stretch of captured film from one step as a high-res contact strip (and MP4 path when available).', {
    ...directorKeyProp,
    visitor: S('Visitor name'),
    run: S('Run folder'),
    step: N('Step number'),
    from_ms: N('From ms'),
    to_ms: N('To ms'),
    frames: N('2 to 16'),
    box: { type: 'array', items: { type: 'number' }, description: 'Crop [left, top, right, bottom] in picture pixels' },
  }, ['visitor', 'step'], 'director'),
  T('probe', 'Actively test micro-interaction physics: change_of_mind (interrupt mid-animation) or hold_down (press, hold, slide off, release).', {
    ...directorKeyProp,
    visitor: S('Visitor name'),
    kind: S('change_of_mind or hold_down'),
    x: N('Across'),
    y: N('Down'),
    then_x: N('Second click across'),
    then_y: N('Second click down'),
    after_ms: N('Gap before second click'),
  }, ['visitor', 'x', 'y'], 'director'),
  T('pair', 'Set two filmed moments side by side in hidden random order for blind A/B preference picking.', {
    ...directorKeyProp,
    run: S('Run folder'),
    moment: S('Neutral description with no hint which is new'),
    a: O('{ visitor, step }'),
    b: O('{ visitor, step }'),
  }, ['a', 'b', 'moment'], 'director'),
  T('recall', 'Select 3-5 highest-signal friction moments after a visitor leaves and build a Stimulated Retrospective Think-Aloud packet (clips + questions), or save their retrospective answers.', {
    ...directorKeyProp,
    visitor: S('Visitor name'),
    run: S('Run folder'),
    answers: O('Optional map of { stepNumber: "visitor retrospective answer" } to persist into journal'),
  }, ['visitor', 'run'], 'director'),
  T('dialogue', 'Export all remarks across visitors in order, plus objective step telemetry for blind listener sorting.', {
    ...directorKeyProp,
    run: S('Run folder'),
  }, ['run'], 'director'),
  T('sort', 'Submit a blind listener sorting JSON (with 1-clause rationale per remark). Computes Krippendorff alpha across listeners, builds splits.json, and checks divergence.', {
    ...directorKeyProp,
    run: S('Run folder'),
    by: S('Listener identifier, e.g. listener-1 or listener-2'),
    model: S('Optional model family tag used by this listener (for cross-family audit)'),
    file: S('Path to listener JSON file'),
  }, ['run', 'by', 'file'], 'director'),
  T('adjudicate', 'Resolve listener disagreements from sorted/splits.json into sorted/consensus.json (never silently discards listener-2).', {
    ...directorKeyProp,
    run: S('Run folder'),
    file: S('Optional JSON file of resolved split decisions { remarkId: { about, also, mood, hollow, note } }'),
    auto_merge_unanimous: B('Build consensus.json automatically when zero substantive splits exist or accept conservative merge'),
  }, ['run'], 'director'),
  T('report', 'Build the verified HTML report and run-metrics.json from findings.json + consensus.json. Refuses invented quotes, missing film, and unsorted dialogue.', {
    ...directorKeyProp,
    run: S('Run folder'),
    findings: S('Path to findings.json'),
  }, ['run', 'findings'], 'director'),
  T('diff_runs', 'Compare a candidate run against a baseline run (run-metrics.json + findings.json) to flag UX, feel, latency, and a11y regressions for CI/PR gates.', {
    ...directorKeyProp,
    baseline_run: S('Baseline run folder path'),
    candidate_run: S('Candidate/PR run folder path'),
  }, ['baseline_run', 'candidate_run'], 'director'),
  T('export_repro', 'Generate runnable regression stubs (Playwright .spec.ts + trace.zip, VHS .tape, or Maestro .yaml) and clipped MP4 for a finding.', {
    ...directorKeyProp,
    run: S('Run folder'),
    finding_index: N('0-based finding index in findings.json (or omit to export all weight-3 findings)'),
    out_dir: S('Optional output directory (defaults to <run>/repro)'),
  }, ['run'], 'director'),
  T('signin', 'Open a headed browser window so the owner signs in manually; saves encrypted storageState (including IndexedDB) under ~/.user-stage/signins/.', {
    ...directorKeyProp,
    name: S('Sign-in profile name'),
    url: S('Sign-in page URL'),
    ttl_hours: N('Optional expected session TTL in hours for expiry warnings'),
  }, ['name', 'url'], 'director'),
  T('theater_url', 'Start or return the authenticated localhost URL for the Live Observation Room WebSocket UI.', {
    ...directorKeyProp,
  }, [], 'director'),
  T('theater_approve', 'Approve or reject a live paused hold action from the director or theater UI.', {
    ...directorKeyProp,
    visitor: S('Visitor name'),
    allow_label: S('Button/command label to allow for this visit'),
  }, ['visitor', 'allow_label'], 'director'),
  T('close', 'Close one visit (optionally snapshotting state for returning-user runs) or shut down all visits.', {
    ...directorKeyProp,
    visitor: S('Visitor name, or omit for all'),
    snapshot_to: S('Optional path to save state snapshot before closing'),
  }, [], 'director'),
  T('context_load', 'Load shared persistent context (~/.user-stage/context): product profile, notes, reusable casts, scenarios, prior runs, calibration scorecard, and saved sign-ins.', {
    ...directorKeyProp,
    product: S('Product name or slug'),
    url: S('Product URL to match'),
    workspace: S('Absolute project workspace directory'),
    cast: S('Specific cast name'),
  }, [], 'director'),
  T('context_save', 'Save casts, product profiles, house words, durable notes, scenario specs, or calibration entries into ~/.user-stage/context.', {
    ...directorKeyProp,
    product: S('Product name or slug'),
    name: S('Display name'),
    url: S('Product URL'),
    workspace: S('Workspace path'),
    house_words: A('Coined product terms'),
    notes: S('Replace durable notes'),
    append_notes: S('Append dated product note'),
    cast_name: S('Cast name'),
    cast_content: S('Cast markdown content'),
    default_cast: S('Default cast for this product'),
    scenario_name: S('Optional scenario fixture name to save'),
    scenario_spec: O('Optional declarative ScenarioSpec JSON to save'),
    track_record_entry: S('Append one calibration entry'),
    track_record_content: S('Replace track-record.md'),
    source: S('Host tag (claude | antigravity)'),
  }, [], 'director'),
  T('context_new_run', 'Create a collision-free persistent run folder under ~/.user-stage/context/products/<slug>/runs/.', {
    ...directorKeyProp,
    product: S('Product name or slug'),
    url: S('Starting URL or target command'),
    workspace: S('Workspace path'),
    label: S('Optional short run label'),
    surface: S('Primary surface (web | cli_tui | mobile_ios | mobile_android | desktop_linux | desktop_macos | desktop_windows)'),
    source: S('Host tag (claude | antigravity)'),
  }, [], 'director'),
  T('context_decay', 'Extract episodic/procedural/affective memory from a completed run and compile a time-decayed returning-user memory brief for Day N.', {
    ...directorKeyProp,
    product: S('Product slug'),
    persona: S('Persona slug'),
    run: S('Optional completed run folder to ingest before decaying'),
    visitor: S('Optional visitor ID in that run (defaults to persona)'),
    elapsed_days: N('Simulated days elapsed since last visit (e.g. 3, 7, 14, 30)'),
  }, ['product', 'persona'], 'director'),
  T('calibration_record', 'Record stratified real-user reality-check confusion metrics (by category & severity) into calibration.json and track-record.md.', {
    ...directorKeyProp,
    product: S('Product name or slug'),
    real_n: N('Number of real users observed'),
    entries: {
      type: 'array',
      description: 'Array of { category, severity, tp, fp, fn } objects',
      items: { type: 'object' },
    },
    note: S('One-line lesson learned'),
    source: S('Host tag'),
  }, ['product', 'real_n', 'entries'], 'director'),
  T('calibration_funnel', 'Compare synthetic step friction/abandonment against real analytics funnel drop-off rates using tie-adjusted Spearman rank correlation.', {
    ...directorKeyProp,
    product: S('Product slug'),
    steps: {
      type: 'array',
      description: 'Array of { step, synthetic_friction, real_dropoff }',
      items: { type: 'object' },
    },
  }, ['product', 'steps'], 'director'),
];

export const ALL_TOOLS = [...VISITOR_TOOLS, ...DIRECTOR_TOOLS];
export const VISITOR_TOOL_NAMES = new Set(VISITOR_TOOLS.map(t => t.name));
export const DIRECTOR_TOOL_NAMES = new Set(DIRECTOR_TOOLS.map(t => t.name));
