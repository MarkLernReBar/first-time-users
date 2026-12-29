# Stage Architecture & Surfaces

## Dual Capability-Scoped MCP Servers
- **`stage-director`**: Coordinator & listener tools (`open`, `resume_interrupted`, `journal`, `film`, `probe`, `pair`, `recall`, `dialogue`, `sort`, `adjudicate`, `report`, `diff_runs`, `export_repro`, `signin`, `theater_url`, `theater_approve`, `close`, `setup`, `context_*`, `calibration_*`). On Antigravity, read `~/.user-stage/runtime/director.key` once via `read_file` and pass as `director_key`.
- **`stage-visitor`**: Visitor-only tools (`glance`, `first_impression`, `look`, `look_closer`, `mutter`, `click`, `type`, `press`, `scroll`, `hover`, `drag`, `gesture`, `sr_navigate`, `wait`, `go_back`, `check_inbox`, `check_desk`, `leave`, `see_pair`, `pick_one`). Every call requires that visitor's private `token` from `open`.

## Supported Surfaces (`surface` in `open`)
- **`web`** (default): Playwright Chromium + CDP 60 fps + Web Audio + IndexedDB `storageState` + WebAuthn + virtual screen reader + Playwright `trace.zip`.
- **`cli_tui`**: Isolated POSIX PTY + ANSI rasterizer (30 fps, `80x24`/`120x36`, `SIGWINCH` resize, `NO_COLOR=1`) + kernel `termios` `ECHO`-off password guard + destructive command guard. Try `engine/demo-cli.mjs` (add `--smooth` for fixed version).
- **`mobile_ios`**: Ephemeral iOS Simulator (`xcrun simctl` + `idb`/WDA + `simctl push` interrupts + WDA keyboard/password guard).
- **`mobile_android`**: Android Emulator (`adb` + `scrcpy` 60 fps/Opus audio + UIAutomator2 keyboard/password guard).
- **`desktop_linux` / `desktop_macos` / `desktop_windows`**: Sandboxed desktop adapters (Docker+Wayland+`AT-SPI2`, Apple Silicon Lume/Tart+ScreenCaptureKit+`AXUIElement` [2-VM host cap], Windows Sandbox+DXGI+UIA).

## Shell CLI Fallback
`node <plugin>/engine/cli.mjs <tool> '<json>'` speaks directly to `StageDaemon` and prints saved image paths under `~/.user-stage/pictures/`.
