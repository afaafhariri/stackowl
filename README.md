<div align="center">
  <img src="resources/icon.png" alt="StackOwl" width="96" height="96" />
  <h1>StackOwl</h1>
  <p><strong>Local-First, Security-Hardened Incident Triage Console</strong> for <strong>Sentry</strong>, <strong>GitHub</strong>, <strong>Slack</strong>, <strong>Linear</strong>, and <strong>Gemini</strong>.</p>
  <p>
    <a href="https://github.com/afaafhariri/stackowl/actions/workflows/ci.yml">
      <img src="https://github.com/afaafhariri/stackowl/actions/workflows/ci.yml/badge.svg" alt="CI" />
    </a>
  </p>
</div>

StackOwl pulls active Sentry errors, correlates stack traces to recent GitHub commits, checks Slack and Linear context, gates every external write behind taint-aware human approval, and exports auditable Markdown postmortems—entirely from a local Electron desktop workbench.

---

## Screenshots

### Triage Chat & Playbooks

![StackOwl Chat Home](docs/screenshots/chat-home.png)

### Incidents Queue & Inspector

![StackOwl Incidents Queue](docs/screenshots/incidents-queue.png)

### Live Redaction & Tainted Approval Card

![StackOwl Approval Card](docs/screenshots/triage-approval.png)

### Root-Cause Report & Postmortem Export

![StackOwl Investigation and Postmortem](docs/screenshots/investigation-postmortem.png)

---

## Highlights

- **Incident Queue & Inspector** — Filter Sentry issues, inspect stack metadata, and launch triage or custom playbooks in one click.
- **Command Palette (`⌘K`)** — Jump across views, run playbooks, search/triage Sentry issues (`Shift+Enter`), reopen saved runs, or export postmortems.
- **Triage Playbooks** — Customizable local runbooks with optional `{{issue}}`, `{{title}}`, `{{project}}`, and `{{culprit}}` placeholders.
- **Sentry Watchdog & Tray** — Optional background polling with fatal/spike alerts, quiet hours, dock/sidebar badges, and native notifications.
- **Voice Typing** — Built-in mic button in Chat using Gemini audio transcription with Web Speech fallback.
- **Resizable Workbench** — VS Code-style resizable panes, Light/Dark modes, Agent Logs timeline, and local Markdown postmortem export.

---

## Security Model

| Risk                  | Defense                                                                                                           |
| :-------------------- | :---------------------------------------------------------------------------------------------------------------- |
| **Secret / PII leak** | Pre-model `Redactor` scrubs tokens, keys, DB URIs, JWTs, cookies, and keychain values; optional email/IP masking. |
| **Prompt injection**  | External tool outputs are wrapped in `untrusted_content` and taint-tracked, forcing one-off approval on writes.   |
| **SSRF / exfil**      | `guardedFetch` enforces HTTPS-only, exact host allowlists, private-IP DNS blocking, and credential stripping.     |
| **Unintended writes** | Every write tool is Zod-validated, approval-gated, and supports repo/channel/team allowlists in Settings.         |
| **Key storage**       | Secrets live in OS keychain (`safeStorage`), never in `.env` or exposed to the sandboxed React renderer.          |
| **Runaway spend**     | Local daily token cap, step/timeout bounds, and deterministic payload trimming (`< 15k` tokens/run).              |

---

## Integrations & Tools

| Integration | Read Tools                                                                                                                             | Approval-Gated Write Tools                                               |
| :---------- | :------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------- |
| **Sentry**  | `sentry_list_issues`, `sentry_get_issue_details`                                                                                       | `sentry_update_issue`                                                    |
| **GitHub**  | `github_list_recent_commits`, `github_get_commit_diff`, `github_list_workflow_runs`, `github_list_pull_requests`, `github_list_issues` | `github_create_issue`, `github_post_comment` _(optional repo allowlist)_ |
| **Slack**   | `slack_list_channels`, `slack_read_channel`                                                                                            | `slack_post_message` _(optional channel allowlist)_                      |
| **Linear**  | `linear_list_teams`, `linear_search_issues`                                                                                            | `linear_create_issue`, `linear_add_comment` _(optional team allowlist)_  |
| **Local**   | `correlate_stack_with_commits`                                                                                                         | —                                                                        |

---

## Quickstart

Requires **Node.js `22.22.2+` or `24.15+`**.

```bash
npm install
npm run dev
```

- **Offline Demo Mode (default, zero keys):** Open **Triage queue** and click **Investigate** on `CHECKOUT-412`, or try Slack/Linear demo prompts in Chat.
- **Live Mode:** Open **Settings** (`⌘,`), save your **Gemini API key**, **Sentry auth token** + org slug, **GitHub token** (plus optional **Slack** / **Linear** keys), and switch **Model** to **Gemini**.

### Keyboard Shortcuts

`⌘K` Command Palette · `⌘N` New triage · `⌘I` Triage queue · `⌘L` Agent logs · `⌘,` Settings · `Esc` Stop / Close

---

## Commands

```bash
npm run dev              # launch Electron app with hot reload
npm test                 # run 304 unit, security, E2E, and UI tests (offline)
npm run lint             # ESLint (enforces zero Electron imports in src/core/)
npm run typecheck        # Node + Web TypeScript checks
npx prettier --check .   # verify formatting
npm run build            # typecheck + production electron-vite build
```

See [DEVELOPMENT.md](DEVELOPMENT.md) for token scopes, `.env` dev options, and sandbox testing.
