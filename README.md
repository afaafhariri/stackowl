<div align="center">
  <img src="resources/icon.png" alt="StackOwl" width="96" height="96" />
  <h1>StackOwl</h1>
  <p><strong>Local-First, Security-Hardened Incident Triage Agent</strong> powered by <strong>Sentry</strong>, <strong>GitHub</strong>, and <strong>Gemini</strong>.</p>
  <p>
    <a href="https://github.com/afaafhariri/stackowl/actions/workflows/ci.yml">
      <img src="https://github.com/afaafhariri/stackowl/actions/workflows/ci.yml/badge.svg" alt="CI" />
    </a>
  </p>
</div>

StackOwl is a cross-platform desktop workbench for on-call engineers and backend/platform developers. It pulls active Sentry production errors, deterministically correlates stack frames to recent GitHub commits and diffs, gates every external write behind a taint-aware approval flow, and exports an auditable Markdown postmortem—without sending raw credentials or untrusted prompts unchecked to an LLM.

---

## See It in Action

### 1. Incidents Queue (One-Click Triage)

Browse active Sentry issues (or zero-config Offline Demo incidents) with severity, event count, affected users, and age badges, and launch a structured investigation in one click.

![StackOwl Incidents Queue](docs/screenshots/incidents-queue.png)

### 2. Live Secret Redaction & Tainted One-Off Approval Card

Before any Sentry stack trace or HTTP header reaches the model, `Redactor` scrubs credentials and database URIs (`Hid sensitive data from the model` in the Activity log). Because the run read untrusted external data, `TaskSafety` automatically revokes `task`/`always` write permissions and forces a rich one-off approval preview for `github_create_issue`.

![StackOwl Live Redaction and Tainted Approval Card](docs/screenshots/triage-approval.png)

### 3. Persisted Investigations, Audit Trail & Markdown Postmortem Export

Every run is persisted locally (`0o600` JSON files) alongside a chronological `activity.jsonl` audit log and daily token meter. Click **Export Postmortem** to save or copy a timestamped Markdown incident report containing root cause findings, correlated artifacts, redaction counts, and the audit timeline.

![StackOwl Completed Investigation and Postmortem Export](docs/screenshots/investigation-postmortem.png)

---

## Threat Model & Security Defenses

Production stack traces and request logs are both **sensitive** (leaked tokens/PII) and **hostile** (attacker-controlled headers and payloads). StackOwl enforces security invariants in code rather than relying on prompt instructions alone:

| Enterprise Incident Risk                                  | Built-In Defense in StackOwl                                                                                                                                                                                                                                                                                             |
| :-------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Secrets or PII in stack traces leak to the LLM**        | Pre-model `Redactor` (`src/core/safety/redact.ts`) always scrubs JWTs, Bearer/Basic auth headers, database URIs, Sentry DSN/tokens, GitHub/AWS/API keys, PEM private keys, session cookies, and all saved keychain values before model calls or disk history. Email and IPv4/IPv6 PII masking is toggleable in Settings. |
| **Prompt injection in logs (`User-Agent`, request body)** | Untrusted tool outputs are wrapped in `untrusted_content` envelopes and tracked by `TaskSafety` (`src/core/tools/approvals.ts`), which revokes `task` and `always` write grants for the rest of the run and forces explicit one-off human approval with a rendered preview.                                              |
| **SSRF or uncontrolled outbound network calls**           | Every external call routes through `guardedFetch` (`src/core/safety/network.ts`): HTTPS-only, default port `443`, strict exact-host allowlists per integration, DNS resolution checks blocking private/loopback/link-local IPv4 & IPv6 CIDRs, and manual redirect hops with cross-host credential stripping.             |
| **Unintended repository mutations**                       | Write tools (`github_create_issue`, `github_post_comment`, `sentry_update_issue`) are strictly Zod-validated and approval-gated. An optional **Allowed write repositories** allowlist in Settings deterministically blocks GitHub writes to unlisted repos.                                                              |
| **Plaintext API keys on disk or exposed to renderer**     | Keys live exclusively in OS keychain encryption (`SafeStorageSecretStore` via Electron `safeStorage`), never in `.env`, and are never returned over IPC to the sandboxed React renderer (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`).                                                           |
| **Missing compliance trail during an outage**             | `JsonlActivityStore` records every read, redaction category, approval, rejection, and write into `activity.jsonl`, which feeds directly into exported Markdown postmortems (`src/core/incident/postmortem.ts`).                                                                                                          |
| **Runaway token spend or hung streams**                   | `UsageMeter` enforces a configurable daily token cap (default `1M`/day), bounded by `DEFAULT_MAX_STEPS` (`8`), `MODEL_RESPONSE_TIMEOUT_MS` (`60s`), `IDLE_TIMEOUT_MS` (`90s`), and deterministic Sentry/GitHub payload trimmers (tested `< 15k` tokens/investigation).                                                   |

---

## Architecture

```mermaid
flowchart LR
    UI["Renderer UI (React, Sandboxed)<br/>Incidents Queue · Chat · Rich Approval Cards · Postmortem Export"]
    IPC["Preload + Zod-Validated IPC<br/>(src/preload, src/main/handlers.ts)"]
    Core["Host-Agnostic Agent Core (src/core)<br/>AgentService · runAgent · Correlator · Postmortem Builder"]
    Safety["Safety Layer<br/>Redactor · TaskSafety Taint Gate · UsageMeter · guardedFetch"]
    Local["Local Storage (src/main)<br/>OS Keychain (safeStorage) · preferences.json · activity.jsonl · investigations/"]
    Ext["Allowlisted External APIs<br/>generativelanguage.googleapis.com · api.github.com · sentry.io (or custom host)"]

    UI <--> IPC
    IPC <--> Core
    Core --> Safety
    Core <--> Local
    Safety --> Ext
```

The agent core (`src/core/`) has **zero Electron imports** (enforced by an ESLint rule), keeping orchestration, integrations, redaction, correlation, and postmortem generation host-agnostic and fast to test offline.

### Tool Surface

| Integration       | Tool                                               | Effect           | Purpose                                                                                                                                                           |
| :---------------- | :------------------------------------------------- | :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sentry**        | `sentry_list_issues`                               | Read (untrusted) | List unresolved/recent issues filtered by query, environment, or time window                                                                                      |
| **Sentry**        | `sentry_get_issue_details`                         | Read (untrusted) | Fetch latest event trimmed deterministically to `in_app` frames, release SHA, top 10 breadcrumbs, tags, and request metadata                                      |
| **Sentry**        | `sentry_update_issue`                              | Write (gated)    | Resolve, ignore, reopen, or assign an issue after explicit user approval                                                                                          |
| **GitHub**        | `github_list_recent_commits`                       | Read (untrusted) | Fetch recent commits (SHA, message, author, timestamp, changed files)                                                                                             |
| **GitHub**        | `github_get_commit_diff`                           | Read (untrusted) | Fetch bounded patch hunks, automatically skipping lockfiles and minified bundles                                                                                  |
| **GitHub**        | `github_list_workflow_runs`                        | Read (untrusted) | Inspect recent GitHub Actions deploy/CI runs and failures                                                                                                         |
| **GitHub**        | `github_list_pull_requests` / `github_list_issues` | Read (untrusted) | Correlate open hotfixes, PRs, and existing incident tickets                                                                                                       |
| **GitHub**        | `github_create_issue` / `github_post_comment`      | Write (gated)    | Open an incident tracking ticket or post root-cause updates (enforces Allowed Write Repos)                                                                        |
| **Deterministic** | `correlate_stack_with_commits`                     | Read (local)     | Pure TypeScript engine normalizing compiled stack-frame paths (`/app/`, `dist/`, webpack) and ranking candidate commits by file overlap, release SHA, and recency |

---

## 30-Second Quickstart

### Prerequisites

- **Node.js** `22.22.2+` or `24.15+` (comes with `npm`; `.nvmrc` selects Node 22)

### Option A: Offline Demo Mode (Zero API Keys)

Try the full incident triage, live secret redaction, prompt-injection defense, and postmortem export workflow immediately with no accounts or network calls:

```bash
npm install
npm run dev
```

1. Click **Incidents** (siren icon) in the left rail—StackOwl loads realistic offline fixtures (`CHECKOUT-412` and `CHECKOUT-409`).
2. Click **Investigate** on `CHECKOUT-412` (or pick _"Run offline incident demo"_ from Chat).
3. Watch StackOwl scrub a leaked `Bearer` token + `postgres://` URI, ignore a hostile `User-Agent` prompt injection, correlate compiled stack frames to the culprit commit, and pause on a **tainted one-off approval card** for `github_create_issue`.
4. Click **Approve once** (or **Reject**), then click **Export Postmortem** in the right panel.

### Option B: Live Mode (Sentry + GitHub + Gemini)

1. Launch `npm run dev` and open **Settings** (gear icon in the left rail).
2. Under **Keys**, save your:
   - **Gemini API key** (from [Google AI Studio](https://aistudio.google.com))
   - **Sentry auth token** (`project:read`, `event:read`, optional `event:write`)
   - **GitHub token** (fine-grained PAT with read access to Contents, Actions, Pull requests, Issues, and optional Issues write)
3. Under **Sentry**, set your Organization slug, default Project slug, and Host (`sentry.io` or custom HTTPS host).
4. Under **GitHub**, optionally restrict writes to an **Allowed write repositories** list.
5. Under **Model**, switch from **Offline demo** to **Gemini** and pick a model from the live dropdown.

See [DEVELOPMENT.md](DEVELOPMENT.md) for detailed token permissions, live sandbox testing with `scripts/trigger-sentry-sample.mjs`, and troubleshooting.

---

## Repository Layout

| Folder          | Role                                                                                                                                                                                                                                                                                                       |
| :-------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/`     | Host-agnostic agent core: loop (`agent/`), Sentry & GitHub integrations (`integrations/`), deterministic correlator & postmortem builder (`incident/`), redactor, SSRF network guard & token meter (`safety/`), Gemini & mock models (`llm/`), approval-gated tool registry (`tools/`), and `AgentService` |
| `src/main/`     | Electron main process: window hardening, Zod-validated IPC handlers, OS keychain secret store, JSONL activity log, atomic `0o600` investigation store, and preferences                                                                                                                                     |
| `src/preload/`  | Minimal typed `window.agent` IPC bridge                                                                                                                                                                                                                                                                    |
| `src/renderer/` | Sandboxed React + Tailwind UI: Incidents Queue, Chat & investigation switcher, rich domain Approval/Tool cards, Settings, and Agent Panel                                                                                                                                                                  |
| `src/shared/`   | Shared IPC channels and TypeScript contracts                                                                                                                                                                                                                                                               |
| `scripts/`      | `trigger-sentry-sample.mjs` — zero-dependency script to emit realistic sample errors to a sandbox Sentry project                                                                                                                                                                                           |

---

## Commands

```bash
npm install              # install dependencies and download Electron
npm run dev              # launch StackOwl with hot reload (defaults to Offline Demo Mode)
npm test                 # run 272 unit, fake-server, adversarial security, E2E, and UI tests (offline)
npm run lint             # ESLint (including zero Electron imports in src/core/)
npm run typecheck        # Node + Web TypeScript checks
npx prettier --check .   # verify formatting
npm run build            # typecheck + production electron-vite build
```

### Environment Variables (Dev Only)

`npm run dev` optionally loads a git-ignored `.env` file at the repository root (see [.env.example](.env.example)). Secrets never go in `.env`.

| Variable                     | Effect                                                                                 |
| :--------------------------- | :------------------------------------------------------------------------------------- |
| `LLM_PROVIDER`               | Starting default: `mock` (offline demo) or `gemini`; **Settings → Model** overrides it |
| `LLM_MODEL_ID`               | Gemini model ID; required when `LLM_PROVIDER=gemini`                                   |
| `LOG_LEVEL`                  | `info` (default) or `debug` for verbose logs on stderr                                 |
| `PRODUCTIVITY_AGENT_SECRETS` | Set to `memory` to keep keys in memory only (nothing written to disk)                  |
