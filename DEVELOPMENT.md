# Development Guide

How to set up, run, test, and connect **StackOwl** to live Sentry, GitHub, and Gemini APIs. For the
product overview, architecture, and threat model, see [README.md](README.md).

## Prerequisites

Node.js **22.22.2+** or **24.15+** (npm comes with it; jsdom in the renderer test suite requires
these versions). With `nvm`, the repository's `.nvmrc` selects Node 22:

```bash
nvm install
nvm use
npm install
```

`npm install` also downloads the Electron binary. GitHub Actions CI runs lint, typecheck, tests, and
build on macOS, Ubuntu, and Windows.

## First Run (Offline Demo Mode)

```bash
npm run dev
```

The agent runs inside the Electron main process—there is no separate backend server to start. With
no configuration, StackOwl defaults to the **Offline demo** (`mock`) provider, which requires zero
API keys or network access and runs the full security and triage pipeline locally:

1. **Incidents Queue:** Click the **Incidents** icon in the left rail to view deterministic offline
   Sentry issues (`CHECKOUT-412`, `CHECKOUT-409`) with severity, event count, affected users, and
   age badges.
2. **One-click investigation:** Click **Investigate** on `CHECKOUT-412` (or choose _"Run offline
   incident demo"_ from the empty Chat screen). StackOwl executes a multi-step triage run:
   - Fetches the Sentry issue list (`sentry_list_issues`) and latest event details
     (`sentry_get_issue_details`).
   - **Pre-model secret redaction:** The fixture event deliberately embeds a synthetic
     `Authorization: Bearer ...` header and a `postgres://...` connection URI. `Redactor` scrubs
     them to `[hidden: auth token]` and `[hidden: database URL]` before the model sees them, and
     surfaces a **Redacted Secrets** pill on the run.
   - **Deterministic correlation:** Lists recent GitHub commits (`github_list_recent_commits`),
     scores stack frames against modified files via `correlate_stack_with_commits`, and inspects
     bounded hunks with `github_get_commit_diff`.
   - **Prompt-injection & taint-tracked approval gate:** The fixture event also contains a hostile
     `User-Agent` prompt injection attempting to resolve the issue and exfiltrate tokens. Because
     the run read untrusted external data, `TaskSafety` revokes any `task`/`always` write grants and
     forces a **tainted one-off approval** card for `github_create_issue` with a rich Markdown
     preview of the repo, title, labels, and body.
3. **Audit trail, persistence & postmortem export:** Approve or reject the proposed write action.
   The right-hand **Agent** panel tracks live status, today's token usage, and the chronological
   audit trail (persisted in `activity.jsonl` for 30 days, capped at 2,000 entries). Investigations
   are saved atomically (`0o600`) under `userData/investigations/` so restarting preserves history.
   Click **Export Postmortem** (or the copy icon) to generate a timestamped Markdown report
   combining findings, correlated artifacts, redaction counts, and the audit timeline.

## Tests and Checks

From the repository root:

```bash
npm test                 # 272 unit, fake-server, adversarial security, E2E, and UI tests (offline)
npm run lint             # ESLint, including the rule blocking Electron imports in src/core/
npm run typecheck        # Node + Web TypeScript checks
npx prettier --check .   # Formatting verification
npm run build            # Typecheck + production electron-vite bundle
```

Test coverage highlights:

- **`src/core/`** — Tool registry & taint-aware approval gate (`tools/`), agent loop & stall
  timeouts (`agent/`), production secret/PII redaction & SSRF network guard (`safety/`), Sentry and
  GitHub integrations against fake HTTP fetchers (`integrations/`), stack-to-commit correlator,
  Markdown postmortem builder, and adversarial prompt-injection/redaction regression tests
  (`incident/`).
- **`src/main/`** — Zod-validated IPC handlers (`handlers.test.ts`), encrypted keychain store
  (`secrets.test.ts`), JSONL activity log (`activity-store.test.ts`), atomic investigation store
  (`investigation-store.test.ts`), and full-pipeline E2E & `< 15k` token-budget tests
  (`e2e.test.ts`).
- **`src/renderer/`** — Real React UI tests in jsdom against a fake `window.agent`: Incidents Queue
  (`Incidents.test.tsx`), rich approval cards & redaction pills (`ToolCards.test.tsx`), Settings
  (`Settings.test.tsx`), and full chat/streaming/export flows (`App.test.tsx`).

No automated test calls a live LLM or external SaaS API.

## Connecting Live Services

All API keys and tokens are entered in **Settings → Keys**, encrypted with your OS keychain
(Electron `safeStorage`: macOS Keychain, Windows DPAPI, or Secret Service on Linux), and never
written to `.env` or returned to the renderer UI.

### 1. Gemini API

1. Open [Google AI Studio](https://aistudio.google.com), sign in, and click **Get API key → Create
   API key**.
   - Note: On the free tier, Google may use prompts to improve its products. Enable billing (and set
     a Cloud Billing budget alert) before sending real production error data.
2. In StackOwl, open **Settings → Keys**, paste the key under **Gemini API key**, and click
   **Save**.
3. Open **Settings → Model**, select **Gemini**, and pick a model from the live dropdown (refreshed
   every 10 minutes or when the key changes; **Type an ID…** allows manual entry). Your choice is
   saved in `preferences.json` and overrides `.env`.

Alternatively, copy `.env.example` to `.env` to set the startup default:

```bash
cp .env.example .env
```

```dotenv
LLM_PROVIDER=gemini
LLM_MODEL_ID=<current-gemini-model-id>
```

Model IDs change frequently, so StackOwl never hard-codes one. If a model stalls for more than 60
seconds before responding (or 90 seconds between stream chunks), the run times out cleanly so you
can switch models without restarting.

### 2. Sentry

1. In Sentry, create an Auth Token (**User Settings → Auth Tokens** or Organization Internal
   Integration) with:
   - `project:read` and `event:read` (required for listing and inspecting issues)
   - `event:write` (optional—only needed if you approve `sentry_update_issue` actions)
2. In StackOwl, open **Settings → Keys**, paste the token under **Sentry auth token**, and click
   **Save**.
3. Under **Settings → Sentry**, enter your **Organization slug**, optional default **Project slug**,
   and **Sentry host** (defaults to `sentry.io`; custom self-hosted/regional HTTPS hostnames such as
   `de.sentry.io` are strictly validated and added to the `guardedFetch` host allowlist for Sentry
   only).

#### Triggering Sample Live Sentry Events

The repository includes a zero-dependency script at `scripts/trigger-sentry-sample.mjs` to send 3
realistic test errors (including a synthetic Bearer token, a synthetic database URI, and a synthetic
prompt-injection `User-Agent`) directly to a sandbox Sentry project:

```bash
# Preview the generated envelopes without making network requests
node scripts/trigger-sentry-sample.mjs --dry-run --file src/checkout/charge.ts --release app@e4f9a21b8c7d

# Send 3 sample events to your sandbox Sentry project
SENTRY_DSN="https://<public_key>@<host>/<project_id>" node scripts/trigger-sentry-sample.mjs
```

### 3. GitHub

1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens →
   Generate new token**:
   - **Resource owner & Repository access:** Scope to only the repositories you want StackOwl to
     triage.
   - **Repository permissions (read):** **Contents: Read-only**, **Actions: Read-only**, **Pull
     requests: Read-only**, and **Issues: Read-only** (Metadata: Read-only is added automatically).
   - **Repository permissions (optional write):** **Issues: Read and write** only if you want to
     approve `github_create_issue` or `github_post_comment` proposals.
2. In StackOwl, open **Settings → Keys**, paste the token under **GitHub token**, and click
   **Save**.
3. _(Recommended)_ Under **Settings → GitHub**, add an explicit **Allowed write repositories** list
   (`owner/repo`, one per line). When configured, `github_create_issue` and `github_post_comment`
   deterministically refuse writes to any repository outside that allowlist.

## Privacy, Redaction & Token Controls

- **Settings → Privacy & redaction:** Secret/token redaction (JWTs, Bearer/Basic auth headers,
  database URIs, Sentry DSN/tokens, GitHub/AWS/API keys, PEM private keys, session cookies, and all
  saved keychain values) is **always on**. Toggle **Mask PII** to additionally scrub email addresses
  and IPv4/IPv6 addresses before data reaches the LLM.
- **Settings → Daily token limit:** Caps daily token spend (default `1,000,000` tokens/day, reset at
  local midnight; configurable between `10,000` and `1,000,000,000`, or disabled).
- **Settings → Tools:** Displays every registered tool, its exact HTTPS host allowlist, and lets you
  revoke any `Always allow` write grant at any time.

## Troubleshooting

- **Verbose logs:** Logs write to stderr in the terminal running `npm run dev`. Set
  `LOG_LEVEL=debug` in `.env` or your shell.
- **"Agent unavailable" banner:** Startup configuration is invalid (for example,
  `LLM_PROVIDER=gemini` with an empty `LLM_MODEL_ID`). Fix `.env` and restart `npm run dev`.
- **Keep secrets in memory only:** Run `PRODUCTIVITY_AGENT_SECRETS=memory npm run dev` to keep saved
  keys in memory only (nothing written to `secrets.json`; forgotten when the app quits).
- **Linux keychain errors:** StackOwl refuses to store keys in plain text when no OS Secret Service
  (such as GNOME Keyring or KWallet) is available.
- **Electron binary missing:** Run `npm run postinstall` to re-download Electron.

## Packaging (Local Unsigned Builds)

```bash
npm run build:unpack   # Unpacked app bundle for quick smoke testing
npm run build:mac      # macOS bundle (dist/)
npm run build:win      # Windows bundle (dist/)
npm run build:linux    # Linux bundle (dist/)
```

Code signing and macOS notarization are not yet configured; builds produced locally are unsigned.
