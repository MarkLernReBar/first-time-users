# Authenticated Workspaces, Scenario Fixtures & World Props

Use declarative `scenario` specs (persisted via `context_save` with `scenario_name` + `scenario_spec`) to test real logged-in, populated, error-prone, and returning-user environments safely.

## 4-Tier `AuthProvider` (`auth` / `signed_in` in `open`)
1. **Tier 1 (`api_mint` — Best for Local/Staging/CI):** `{ tier: "api_mint", command: "./scripts/mint-test-user.sh" }`. Receives `USER_STAGE_VISITOR` and `USER_STAGE_ROLE` env vars and outputs JSON `{ storageState, headers, env }` for one isolated worker account.
2. **Tier 2 (`rbac_role`):** Pass `role: "owner" | "admin" | "editor" | "viewer" | "guest" | "revoked"` alongside `lifecycle: "logged_in_operator"` for multi-role collaborative runs.
3. **Tier 3 (`webauthn` / OAuth / Mailpit):** Set `auth: { webauthn: true }`, add IdP hosts in `hosts: [...]`, and pass `scenario: { mailpit_url, inbox_email }` so visitors inspect OTP/magic-link emails visually via `check_inbox`.
4. **Tier 4 (`vault`):** Call `signin` (`name`, `url`, `ttl_hours`) to capture an **AES-256-GCM encrypted** `storageState` (including IndexedDB) under `~/.user-stage/signins/<name>.enc.json`.

## Production-Data Safety (`mutation_policy`)
- **`sandbox_full`**: Local dev, Neon/Supabase Copy-on-Write DB branches, or disposable VMs. Permits writes and lets visitors test destructive flows when approved.
- **`tenant_jailed`** *(default when signed in)*: Permits writes only to allowlisted sandbox origins; hard-blocks external third-party side effects (Stripe, SendGrid, Twilio, Slack webhooks).
- **`read_only`**: Blocks all mutating HTTP methods (`POST`/`PUT`/`PATCH`/`DELETE`) at the network boundary.

## Workspace State Presets & External World Props
- `desk_files`: Real uploadable files (`Q3_expenses.csv`, `invoice.pdf`, `oversized.png`) wired automatically into Playwright `filechooser` and visible via `check_desk`.
- `desk_note`: Reference sticky note (PO number, invite code, colleague request).
- `faults`: Deterministic route fault injection (`[{ match: "/api/save", method: "POST", status: 500, delay_ms: 3000, once: true }]`).
- `memory_snapshot`: Restores a previous visit's `storageState`/IDB or CLI `$HOME` snapshot for `returning_user` continuity.
