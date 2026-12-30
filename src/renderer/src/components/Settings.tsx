import { Check, KeyRound, ShieldCheck } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type {
  ModelList,
  Provider,
  SecretName,
  Settings as SettingsData
} from '../../../shared/ipc-contract'
import type { SettingsState } from '../state/useSettings'
import type { WatchdogState } from '../state/useWatchdog'
import { SelectField } from './Controls'
import { PlaybooksSection } from './PlaybooksSection'
import { WatchdogSection } from './WatchdogSection'
import { Badge } from './ui/badge'
import { Switch } from './ui/switch'

const SECRETS: Array<{
  name: SecretName
  label: string
  help: string
  isSet: (s: SettingsData) => boolean
}> = [
  {
    name: 'gemini_api_key',
    label: 'Gemini API key',
    help: 'From Google AI Studio. Only sent to Google.',
    isSet: (s) => s.geminiApiKeySet
  },
  {
    name: 'github_token',
    label: 'GitHub token',
    help: 'A fine-grained token with Contents, Actions, Pull requests, and Issues read access (plus Issues write for creating tickets or comments). Only sent to GitHub.',
    isSet: (s) => s.githubTokenSet
  },
  {
    name: 'sentry_token',
    label: 'Sentry auth token',
    help: 'A Sentry auth token with event:read, project:read (and event:write for updates). Only sent to your Sentry host.',
    isSet: (s) => s.sentryTokenSet
  },
  {
    name: 'slack_token',
    label: 'Slack bot token',
    help: 'A Slack Bot User OAuth token (xoxb-...) with channels:read, channels:history, groups:read, groups:history, and chat:write. Only sent to slack.com.',
    isSet: (s) => s.slackTokenSet
  },
  {
    name: 'linear_token',
    label: 'Linear API key',
    help: 'A personal Linear API key (lin_api_...) for searching duplicate issues and creating approval-gated incident tickets. Only sent to api.linear.app.',
    isSet: (s) => s.linearTokenSet
  }
]

export function Settings({
  state,
  watchdog
}: {
  state: SettingsState
  watchdog?: WatchdogState
}): React.JSX.Element {
  const { settings, loadError, refresh } = state
  // A run may have changed something since the last load (e.g. an "Always allow").
  useEffect(() => {
    void refresh()
  }, [refresh])
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface">
      <div className="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-8">
        <header className="flex flex-col gap-1">
          <h1 className="text-headline-lg text-on-surface">Settings</h1>
          <p className="text-body-sm text-on-surface-variant">
            Configure sources, credentials, model runtime, and redaction rules. Everything stays on
            your machine.
          </p>
        </header>
        {loadError && (
          <p className="rounded-[8px] border border-error/30 bg-error-container px-4 py-3 text-body-sm text-on-error-container">
            {loadError}
          </p>
        )}
        {settings && (
          <>
            <Section
              title="Model"
              description="Choose the inference provider and active model for triage runs."
            >
              <ModelSection state={state} settings={settings} />
            </Section>
            <Section
              title="Keys"
              description="Keys are encrypted on this computer with your OS keychain. The app never shows them again."
            >
              <div className="flex flex-col gap-3">
                {SECRETS.map((secret) => (
                  <SecretField
                    key={secret.name}
                    name={secret.name}
                    label={secret.label}
                    help={secret.help}
                    isSet={secret.isSet(settings)}
                    state={state}
                  />
                ))}
              </div>
            </Section>
            <Section
              title="Sentry"
              description="Target Sentry organization, optional project scope, and HTTPS host."
            >
              <SentrySection state={state} settings={settings} />
            </Section>
            <Section
              title="Sentry watchdog & notifications"
              description="Optional background queue polling, quiet hours, and menu bar tray alerts."
            >
              <WatchdogSection state={state} config={settings.watchdog} watchdog={watchdog} />
            </Section>
            <Section
              title="Triage playbooks"
              description="Reusable local runbook templates launchable from Chat, Incident Inspector, or Command Palette."
            >
              <PlaybooksSection state={state} playbooks={settings.playbooks} />
            </Section>
            <Section
              title="GitHub"
              description="Control which repositories write tools are allowed to target after approval."
            >
              <GitHubSection state={state} settings={settings} />
            </Section>
            <Section
              title="Slack"
              description="Control which channels StackOwl may post incident updates to after approval."
            >
              <SlackSection state={state} settings={settings} />
            </Section>
            <Section
              title="Linear"
              description="Control which Linear teams StackOwl may create or comment on issues in after approval."
            >
              <LinearSection state={state} settings={settings} />
            </Section>
            <Section
              title="Privacy & redaction"
              description="Pre-model secret scrubbing and optional PII masking rules."
            >
              <RedactionSection state={state} piiMasking={settings.piiMasking} />
            </Section>
            <Section
              title="Daily token limit"
              description="Local guardrail capping token consumption per calendar day."
            >
              <TokenLimit state={state} />
            </Section>
            <Section
              title="Tools"
              description="Registered tools, allowed HTTPS hosts, and approval rules."
            >
              <ul className="aui-card divide-y divide-outline-variant">
                {settings.tools.map((tool) => (
                  <li key={tool.name} className="flex items-start gap-3 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-mono-sm font-medium text-on-surface">{tool.name}</div>
                      <div className="mt-0.5 line-clamp-2 text-body-sm text-on-surface-variant">
                        {tool.description}
                      </div>
                      <div className="mt-1 text-label-sm text-on-surface-variant">
                        {tool.networkHosts.length > 0 ? (
                          <>
                            Can reach{' '}
                            <span className="font-mono text-info">
                              {tool.networkHosts.join(', ')}
                            </span>{' '}
                            over HTTPS
                          </>
                        ) : (
                          'No network access'
                        )}
                      </div>
                    </div>
                    {tool.effect === 'read' ? (
                      <Badge tone="neutral">Read-only</Badge>
                    ) : tool.alwaysAllowed ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge tone="purple" dot>
                          Always allowed
                        </Badge>
                        <button
                          type="button"
                          className="btn-secondary px-2.5 py-1 text-xs"
                          aria-label={`Revoke always allow for ${tool.name}`}
                          onClick={() => void state.revoke(tool.name)}
                        >
                          Revoke
                        </button>
                      </div>
                    ) : (
                      <Badge tone="warning" dot>
                        Asks first
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          </>
        )}
      </div>
    </div>
  )
}

function Section({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section
      className="flex flex-col gap-3.5 rounded-[14px] bg-surface-container/50 p-5"
      aria-label={title}
    >
      <header className="flex flex-col gap-0.5 px-0.5">
        <h2 className="text-headline-md text-on-surface">{title}</h2>
        {description && <p className="text-body-sm text-on-surface-variant">{description}</p>}
      </header>
      {children}
    </section>
  )
}

/** Write-only: the typed value goes to the main process and the field is cleared. */
function SecretField({
  name,
  label,
  help,
  isSet,
  state
}: {
  name: SecretName
  label: string
  help: string
  isSet: boolean
  state: SettingsState
}): React.JSX.Element {
  const inputId = useId()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)

  const run = async (action: () => Promise<string | null>, done: string): Promise<void> => {
    setBusy(true)
    const error = await action()
    setBusy(false)
    if (error) setMessage({ error: true, text: error })
    else {
      setValue('')
      setMessage({ error: false, text: done })
    }
  }

  return (
    <div className="aui-card flex flex-col gap-2.5 p-4">
      <div className="flex items-center gap-2">
        <KeyRound className="size-4 text-info" aria-hidden />
        <label htmlFor={inputId} className="text-title-md text-on-surface">
          {label}
        </label>
        <Badge
          tone={isSet ? 'success' : 'neutral'}
          icon={isSet ? <Check className="size-3" aria-hidden /> : undefined}
          className="ml-auto"
        >
          {isSet ? 'Saved' : 'Not set'}
        </Badge>
      </div>
      <p className="text-body-sm text-on-surface-variant">{help}</p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) void run(() => state.save(name, value), 'Saved.')
        }}
      >
        <input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          disabled={busy}
          placeholder={isSet ? 'Paste a new value to replace it' : 'Paste it here'}
          onChange={(e) => {
            setValue(e.target.value)
            setMessage(null)
          }}
          className="input-field min-w-0 flex-1 font-mono"
        />
        <button type="submit" className="btn-primary" disabled={busy || !value.trim()}>
          {isSet ? 'Replace' : 'Save'}
        </button>
        {isSet && (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => void run(() => state.remove(name), 'Removed.')}
          >
            Remove
          </button>
        )}
      </form>
      {message && (
        <p
          role="status"
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

/** Sentry organization, project, and HTTPS host configuration + connection status. */
function SentrySection({
  state,
  settings
}: {
  state: SettingsState
  settings: SettingsData
}): React.JSX.Element {
  const [message, setMessage] = useState<Message>(null)
  return (
    <div className="aui-card flex flex-col gap-3 p-4">
      <SentryForm
        key={`${settings.sentryOrg}:${settings.sentryProject}:${settings.sentryHost}`}
        state={state}
        settings={settings}
        onMessage={setMessage}
      />
      {message && (
        <p
          role="status"
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

function SentryForm({
  state,
  settings,
  onMessage
}: {
  state: SettingsState
  settings: SettingsData
  onMessage: (message: Message) => void
}): React.JSX.Element {
  const orgId = useId()
  const projectId = useId()
  const hostId = useId()
  const [org, setOrg] = useState(settings.sentryOrg)
  const [project, setProject] = useState(settings.sentryProject)
  const [host, setHost] = useState(settings.sentryHost)
  const [busy, setBusy] = useState(false)

  const connected = settings.sentryTokenSet && Boolean(settings.sentryOrg)
  const statusLabel = connected
    ? 'Connected'
    : settings.sentryTokenSet
      ? 'Needs organization'
      : settings.sentryOrg
        ? 'Needs token'
        : 'Not connected'

  const targetSummary = settings.sentryOrg
    ? settings.sentryProject
      ? `${settings.sentryOrg}/${settings.sentryProject} on ${settings.sentryHost}`
      : `${settings.sentryOrg} (all projects) on ${settings.sentryHost}`
    : `Default host: ${settings.sentryHost}`

  const normalizedHost = host.trim().toLowerCase() || 'sentry.io'
  const unchanged =
    org.trim() === settings.sentryOrg &&
    project.trim() === settings.sentryProject &&
    normalizedHost === settings.sentryHost

  const save = async (): Promise<void> => {
    setBusy(true)
    const error = await state.setSentryConfig({ org, project, host })
    setBusy(false)
    onMessage(
      error ? { error: true, text: error } : { error: false, text: 'Sentry settings saved.' }
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-body-sm">
        <span className="text-on-surface-variant">Target:</span>
        <span className="text-mono-sm text-on-surface">{targetSummary}</span>
        <Badge
          tone={
            connected
              ? 'success'
              : settings.sentryTokenSet || settings.sentryOrg
                ? 'warning'
                : 'neutral'
          }
          icon={connected ? <Check className="size-3" aria-hidden /> : undefined}
          className="ml-auto"
        >
          {statusLabel}
        </Badge>
      </div>
      <p className="text-body-sm text-on-surface-variant">
        Configure your Sentry organization slug, optional default project, and HTTPS hostname (leave
        blank for <span className="font-mono text-on-surface">sentry.io</span>).
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !unchanged) void save()
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={orgId} className="text-label-lg text-on-surface">
              Sentry organization
            </label>
            <input
              id={orgId}
              value={org}
              disabled={busy}
              spellCheck={false}
              autoComplete="off"
              placeholder="e.g. acme"
              onChange={(e) => {
                setOrg(e.target.value)
                onMessage(null)
              }}
              className="input-field font-mono"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={projectId} className="text-label-lg text-on-surface">
              Sentry project
            </label>
            <input
              id={projectId}
              value={project}
              disabled={busy}
              spellCheck={false}
              autoComplete="off"
              placeholder="Optional (all projects)"
              onChange={(e) => {
                setProject(e.target.value)
                onMessage(null)
              }}
              className="input-field font-mono"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={hostId} className="text-label-lg text-on-surface">
              Sentry host
            </label>
            <input
              id={hostId}
              value={host}
              disabled={busy}
              spellCheck={false}
              autoComplete="off"
              placeholder="sentry.io"
              onChange={(e) => {
                setHost(e.target.value)
                onMessage(null)
              }}
              className="input-field font-mono"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-outline-variant pt-3">
          {!settings.sentryTokenSet && settings.sentryOrg ? (
            <p className="text-label-sm text-warning">
              Save your Sentry auth token under Keys above.
            </p>
          ) : (
            <span />
          )}
          <button type="submit" className="btn-primary" disabled={busy || unchanged}>
            Save Sentry settings
          </button>
        </div>
      </form>
    </>
  )
}

function parseRepoList(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/** Optional GitHub write repository allowlist enforced deterministically before any write call. */
function GitHubSection({
  state,
  settings
}: {
  state: SettingsState
  settings: SettingsData
}): React.JSX.Element {
  const [message, setMessage] = useState<Message>(null)
  return (
    <div className="aui-card flex flex-col gap-3 p-4">
      <GitHubWriteAllowlistForm
        key={settings.githubAllowedWriteRepos.join('\n')}
        state={state}
        settings={settings}
        onMessage={setMessage}
      />
      {message && (
        <p
          role="status"
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

function GitHubWriteAllowlistForm({
  state,
  settings,
  onMessage
}: {
  state: SettingsState
  settings: SettingsData
  onMessage: (message: Message) => void
}): React.JSX.Element {
  const fieldId = useId()
  const [text, setText] = useState(settings.githubAllowedWriteRepos.join('\n'))
  const [busy, setBusy] = useState(false)

  const parsed = parseRepoList(text)
  const unchanged =
    parsed.length === settings.githubAllowedWriteRepos.length &&
    parsed.every((repo, idx) => repo === settings.githubAllowedWriteRepos[idx])

  const restricted = settings.githubAllowedWriteRepos.length > 0
  const statusLabel = restricted
    ? `Restricted to ${settings.githubAllowedWriteRepos.length} ${
        settings.githubAllowedWriteRepos.length === 1 ? 'repo' : 'repos'
      }`
    : 'Any repository (asks first)'

  const save = async (): Promise<void> => {
    setBusy(true)
    const error = await state.setGithubAllowedWriteRepos(parsed)
    setBusy(false)
    onMessage(
      error
        ? { error: true, text: error }
        : {
            error: false,
            text:
              parsed.length > 0
                ? 'Allowed GitHub write repositories saved.'
                : 'Cleared allowlist — writes may target any repository after approval.'
          }
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-body-sm">
        <span className="text-on-surface-variant">Write scope:</span>
        <span className="text-mono-sm text-on-surface">{statusLabel}</span>
        <Badge
          tone={settings.githubTokenSet ? 'success' : 'neutral'}
          icon={settings.githubTokenSet ? <Check className="size-3" aria-hidden /> : undefined}
          className="ml-auto"
        >
          {settings.githubTokenSet ? 'Connected' : 'Not connected'}
        </Badge>
      </div>
      <p className="text-body-sm text-on-surface-variant">
        Optionally restrict <span className="font-mono text-on-surface">github_create_issue</span>{' '}
        and <span className="font-mono text-on-surface">github_post_comment</span> to specific{' '}
        <span className="font-mono text-on-surface">owner/name</span> repositories (one per line or
        comma-separated). Leave blank to allow any repository behind approval.
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !unchanged) void save()
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId} className="text-label-lg text-on-surface">
            Allowed write repositories
          </label>
          <textarea
            id={fieldId}
            rows={3}
            value={text}
            disabled={busy}
            spellCheck={false}
            placeholder={'acme/web\nacme/checkout-api'}
            onChange={(e) => {
              setText(e.target.value)
              onMessage(null)
            }}
            className="input-field font-mono"
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="submit" className="btn-primary" disabled={busy || unchanged}>
            Save GitHub settings
          </button>
        </div>
      </form>
    </>
  )
}

/** Optional Slack write channel allowlist enforced deterministically before posting messages. */
function SlackSection({
  state,
  settings
}: {
  state: SettingsState
  settings: SettingsData
}): React.JSX.Element {
  const [message, setMessage] = useState<Message>(null)
  return (
    <div className="aui-card flex flex-col gap-3 p-4">
      <SlackWriteAllowlistForm
        key={settings.slackAllowedWriteChannels.join('\n')}
        state={state}
        settings={settings}
        onMessage={setMessage}
      />
      {message && (
        <p
          role="status"
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

function SlackWriteAllowlistForm({
  state,
  settings,
  onMessage
}: {
  state: SettingsState
  settings: SettingsData
  onMessage: (message: Message) => void
}): React.JSX.Element {
  const fieldId = useId()
  const [text, setText] = useState(settings.slackAllowedWriteChannels.join('\n'))
  const [busy, setBusy] = useState(false)

  const parsed = parseRepoList(text)
  const unchanged =
    parsed.length === settings.slackAllowedWriteChannels.length &&
    parsed.every((ch, idx) => ch === settings.slackAllowedWriteChannels[idx])

  const restricted = settings.slackAllowedWriteChannels.length > 0
  const statusLabel = restricted
    ? `Restricted to ${settings.slackAllowedWriteChannels.length} ${
        settings.slackAllowedWriteChannels.length === 1 ? 'channel' : 'channels'
      }`
    : 'Any channel (asks first)'

  const save = async (): Promise<void> => {
    setBusy(true)
    const error = await state.setSlackAllowedWriteChannels(parsed)
    setBusy(false)
    onMessage(
      error
        ? { error: true, text: error }
        : {
            error: false,
            text:
              parsed.length > 0
                ? 'Allowed Slack write channels saved.'
                : 'Cleared allowlist — updates may target any channel after approval.'
          }
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-body-sm">
        <span className="text-on-surface-variant">Write scope:</span>
        <span className="text-mono-sm text-on-surface">{statusLabel}</span>
        <Badge
          tone={settings.slackTokenSet ? 'success' : 'neutral'}
          icon={settings.slackTokenSet ? <Check className="size-3" aria-hidden /> : undefined}
          className="ml-auto"
        >
          {settings.slackTokenSet ? 'Connected' : 'Not connected'}
        </Badge>
      </div>
      <p className="text-body-sm text-on-surface-variant">
        Optionally restrict <span className="font-mono text-on-surface">slack_post_message</span> to
        specific <span className="font-mono text-on-surface">#channel-name</span> entries or Slack
        channel IDs (one per line or comma-separated). Leave blank to allow any channel behind
        approval.
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !unchanged) void save()
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId} className="text-label-lg text-on-surface">
            Allowed write channels
          </label>
          <textarea
            id={fieldId}
            rows={3}
            value={text}
            disabled={busy}
            spellCheck={false}
            placeholder={'#incidents\n#ops-alerts'}
            onChange={(e) => {
              setText(e.target.value)
              onMessage(null)
            }}
            className="input-field font-mono"
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="submit" className="btn-primary" disabled={busy || unchanged}>
            Save Slack settings
          </button>
        </div>
      </form>
    </>
  )
}

/** Optional Linear write team allowlist enforced deterministically before creating/commenting. */
function LinearSection({
  state,
  settings
}: {
  state: SettingsState
  settings: SettingsData
}): React.JSX.Element {
  const [message, setMessage] = useState<Message>(null)
  return (
    <div className="aui-card flex flex-col gap-3 p-4">
      <LinearWriteAllowlistForm
        key={settings.linearAllowedWriteTeams.join('\n')}
        state={state}
        settings={settings}
        onMessage={setMessage}
      />
      {message && (
        <p
          role="status"
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

function LinearWriteAllowlistForm({
  state,
  settings,
  onMessage
}: {
  state: SettingsState
  settings: SettingsData
  onMessage: (message: Message) => void
}): React.JSX.Element {
  const fieldId = useId()
  const [text, setText] = useState(settings.linearAllowedWriteTeams.join('\n'))
  const [busy, setBusy] = useState(false)

  const parsed = parseRepoList(text).map((t) => t.toUpperCase())
  const unchanged =
    parsed.length === settings.linearAllowedWriteTeams.length &&
    parsed.every((team, idx) => team === settings.linearAllowedWriteTeams[idx])

  const restricted = settings.linearAllowedWriteTeams.length > 0
  const statusLabel = restricted
    ? `Restricted to ${settings.linearAllowedWriteTeams.length} ${
        settings.linearAllowedWriteTeams.length === 1 ? 'team' : 'teams'
      }`
    : 'Any team (asks first)'

  const save = async (): Promise<void> => {
    setBusy(true)
    const error = await state.setLinearAllowedWriteTeams(parsed)
    setBusy(false)
    onMessage(
      error
        ? { error: true, text: error }
        : {
            error: false,
            text:
              parsed.length > 0
                ? 'Allowed Linear write teams saved.'
                : 'Cleared allowlist — tickets may target any Linear team after approval.'
          }
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-body-sm">
        <span className="text-on-surface-variant">Write scope:</span>
        <span className="text-mono-sm text-on-surface">{statusLabel}</span>
        <Badge
          tone={settings.linearTokenSet ? 'success' : 'neutral'}
          icon={settings.linearTokenSet ? <Check className="size-3" aria-hidden /> : undefined}
          className="ml-auto"
        >
          {settings.linearTokenSet ? 'Connected' : 'Not connected'}
        </Badge>
      </div>
      <p className="text-body-sm text-on-surface-variant">
        Optionally restrict <span className="font-mono text-on-surface">linear_create_issue</span>{' '}
        and <span className="font-mono text-on-surface">linear_add_comment</span> to specific Linear
        team keys (for example <span className="font-mono text-on-surface">ENG</span> or{' '}
        <span className="font-mono text-on-surface">OPS</span>, one per line or comma-separated).
        Leave blank to allow any team behind approval.
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !unchanged) void save()
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId} className="text-label-lg text-on-surface">
            Allowed write teams
          </label>
          <textarea
            id={fieldId}
            rows={3}
            value={text}
            disabled={busy}
            spellCheck={false}
            placeholder={'ENG\nOPS'}
            onChange={(e) => {
              setText(e.target.value)
              onMessage(null)
            }}
            className="input-field font-mono"
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="submit" className="btn-primary" disabled={busy || unchanged}>
            Save Linear settings
          </button>
        </div>
      </form>
    </>
  )
}

/** Secret redaction is always on; PII masking (emails and IP addresses) can be toggled. */
function RedactionSection({
  state,
  piiMasking
}: {
  state: SettingsState
  piiMasking: boolean
}): React.JSX.Element {
  const toggleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = async (next: boolean): Promise<void> => {
    setBusy(true)
    const err = await state.setPiiMasking(next)
    setBusy(false)
    setError(err)
  }

  return (
    <div className="aui-card divide-y divide-outline-variant">
      <div className="flex items-start gap-3 px-4 py-3.5">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-title-md text-on-surface">Secret &amp; credential redaction</div>
          <p className="mt-0.5 text-body-sm text-on-surface-variant">
            Saved keys, JWTs, Bearer/Basic auth headers, database URLs, Sentry DSNs, private keys,
            and session cookies are always hidden before messages or tool results reach the model.
          </p>
        </div>
        <Badge tone="success" dot>
          Always on
        </Badge>
      </div>
      <div className="px-4 py-3.5">
        <Switch
          id={toggleId}
          aria-label="Mask PII in logs and messages"
          placement="end"
          checked={piiMasking}
          disabled={busy}
          onChange={(e) => void toggle(e.target.checked)}
          label="Mask PII in logs and messages"
          description="Replaces email addresses and IP addresses before sending data to the model. Turn off temporarily when debugging an IP- or user-specific incident."
        />
        {error && (
          <p role="status" className="mt-1.5 text-label-sm text-error">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}

/** Today's usage and the daily limit. A run won't start, or stops, once the limit is reached. */
function TokenLimit({ state }: { state: SettingsState }): React.JSX.Element {
  const usage = state.settings?.usage
  const inputId = useId()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)
  if (!usage) return <></>

  const apply = async (limit: number | null, done: string): Promise<void> => {
    setBusy(true)
    const error = await state.setTokenLimit(limit)
    setBusy(false)
    setMessage(error ? { error: true, text: error } : { error: false, text: done })
    if (!error) setValue('')
  }
  const format = (n: number): string => n.toLocaleString('en')

  return (
    <div className="aui-card flex flex-col gap-3 p-4">
      <p className="text-body-md text-on-surface tabular-nums">
        Used today: <span className="font-mono font-medium">{format(usage.tokensToday)}</span>{' '}
        tokens
        {usage.limit !== null ? (
          <>
            {' '}
            of <span className="font-mono font-medium">{format(usage.limit)}</span>
          </>
        ) : (
          ' (no limit)'
        )}
      </p>
      <p className="text-body-sm text-on-surface-variant">
        Counts every model step. When today&apos;s total reaches the limit, new tasks won&apos;t
        start and a running task stops after its current step. It resets at midnight.
      </p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const limit = Number(value.replace(/[,_\s]/g, ''))
          if (value.trim()) void apply(limit, 'Saved.')
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          Daily token limit
        </label>
        <input
          id={inputId}
          inputMode="numeric"
          value={value}
          disabled={busy}
          placeholder={
            usage.limit !== null
              ? `New limit (now ${format(usage.limit)})`
              : 'Set a limit, e.g. 1,000,000'
          }
          onChange={(e) => {
            setValue(e.target.value)
            setMessage(null)
          }}
          className="input-field min-w-0 flex-1 font-mono"
        />
        <button type="submit" className="btn-primary" disabled={busy || !value.trim()}>
          Save
        </button>
        {usage.limit !== null && (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => void apply(null, 'Limit turned off.')}
          >
            No limit
          </button>
        )}
      </form>
      {message && (
        <p
          role="status"
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

/** The dropdown entry that switches to typing an ID. Can't clash: IDs never contain spaces. */
const TYPE_AN_ID = 'type an id'

const PROVIDER_OPTIONS: Array<{ id: Provider; name: string; keyFrom?: string }> = [
  { id: 'mock', name: 'Offline demo' },
  { id: 'gemini', name: 'Gemini', keyFrom: 'Google AI Studio' }
]

const keySaved = (settings: SettingsData, provider: Provider): boolean =>
  provider === 'mock' || settings.geminiApiKeySet

const describeChoice = (provider: Provider, modelId: string | null): string => {
  const name = PROVIDER_OPTIONS.find((p) => p.id === provider)?.name ?? provider
  return provider === 'mock' || !modelId ? name : `${name} · ${modelId}`
}

type Message = { error: boolean; text: string } | null

/**
 * The picker restarts from the saved values whenever they change (its `key`); the status
 * message lives here so it survives that reset.
 */
function ModelSection({
  state,
  settings
}: {
  state: SettingsState
  settings: SettingsData
}): React.JSX.Element {
  const [message, setMessage] = useState<Message>(null)
  return (
    <div className="aui-card flex flex-col gap-3 p-4">
      <ModelPicker
        key={`${settings.llmProvider}:${settings.llmModelId}:${settings.modelSource}`}
        state={state}
        settings={settings}
        onMessage={setMessage}
      />
      {message && (
        <p
          role="status"
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

/** Pick the provider and model; the next message uses them, no restart needed. */
function ModelPicker({
  state,
  settings,
  onMessage
}: {
  state: SettingsState
  settings: SettingsData
  onMessage: (message: Message) => void
}): React.JSX.Element {
  const providerId = useId()
  const modelFieldId = useId()
  const [provider, setProvider] = useState<Provider>(settings.llmProvider)
  const [modelId, setModelId] = useState(settings.llmModelId ?? '')
  const [busy, setBusy] = useState(false)
  /** Lists already loaded, per provider. A provider with a key but no entry is loading. */
  const [lists, setLists] = useState<Partial<Record<Provider, ModelList>>>({})
  /** The user chose to type an ID instead of picking from the list. */
  const [typing, setTyping] = useState(false)
  const setMessage = onMessage

  const option = PROVIDER_OPTIONS.find((p) => p.id === provider)
  const needsModel = provider !== 'mock'
  const hasKey = keySaved(settings, provider)
  const { listModels } = state

  useEffect(() => {
    if (!needsModel || !hasKey || lists[provider]) return
    let live = true
    void listModels(provider).then((list) => {
      if (live) setLists((current) => ({ ...current, [provider]: list }))
    })
    return () => {
      live = false
    }
  }, [provider, needsModel, hasKey, lists, listModels])

  const list = lists[provider]
  const models = list?.status === 'ok' ? list.models : []
  const loading = needsModel && hasKey && !list
  const showList = needsModel && !typing && (loading || models.length > 0)
  // With a list and nothing chosen yet, the first (newest) model is selected.
  const selectedId = (showList && !modelId ? (models[0]?.id ?? '') : modelId).trim()
  const listed = models.some((m) => m.id === selectedId)

  const unchanged =
    provider === settings.llmProvider && (!needsModel || selectedId === settings.llmModelId)
  const canSave =
    !busy && hasKey && !loading && !unchanged && (!needsModel || selectedId.length > 0)

  const run = async (action: () => Promise<string | null>, done: string): Promise<void> => {
    setBusy(true)
    const error = await action()
    setBusy(false)
    setMessage(error ? { error: true, text: error } : { error: false, text: done })
  }

  return (
    <>
      <p className="text-body-md text-on-surface">
        Using{' '}
        <span className="font-mono font-medium">
          {describeChoice(settings.llmProvider, settings.llmModelId)}
        </span>
        <span className="text-on-surface-variant">
          {settings.modelSource === 'settings' ? ' (chosen here)' : ' (default from .env)'}
        </span>
      </p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!canSave) return
          void run(
            () => state.setModel(provider, needsModel ? selectedId : null),
            `Switched. Your next message uses ${describeChoice(provider, needsModel ? selectedId : null)}.`
          )
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={providerId} className="text-label-lg text-on-surface">
            Provider
          </label>
          <SelectField
            id={providerId}
            value={provider}
            disabled={busy}
            onChange={(e) => {
              const next = e.target.value as Provider
              setProvider(next)
              setModelId(next === settings.llmProvider ? (settings.llmModelId ?? '') : '')
              setTyping(false)
              setMessage(null)
            }}
          >
            {PROVIDER_OPTIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.id !== 'mock' && !keySaved(settings, p.id) ? ' (no key yet)' : ''}
              </option>
            ))}
          </SelectField>
        </div>
        {needsModel && (
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <label htmlFor={modelFieldId} className="text-label-lg text-on-surface">
              Model
            </label>
            {showList ? (
              <SelectField
                id={modelFieldId}
                wrapperClassName="w-full"
                value={loading ? '' : selectedId}
                disabled={busy || loading}
                onChange={(e) => {
                  if (e.target.value === TYPE_AN_ID) {
                    setTyping(true)
                    setModelId(selectedId)
                  } else {
                    setModelId(e.target.value)
                  }
                  setMessage(null)
                }}
              >
                {loading ? (
                  <option value="">Loading models…</option>
                ) : (
                  <>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name === m.id ? m.id : `${m.name} (${m.id})`}
                      </option>
                    ))}
                    {selectedId && !listed && (
                      <option value={selectedId}>{selectedId} (not in the list)</option>
                    )}
                    <option value={TYPE_AN_ID}>Type an ID…</option>
                  </>
                )}
              </SelectField>
            ) : (
              <input
                id={modelFieldId}
                value={modelId}
                disabled={busy}
                spellCheck={false}
                autoComplete="off"
                placeholder={`A current model ID from ${option?.keyFrom ?? 'the provider'}`}
                onChange={(e) => {
                  setModelId(e.target.value)
                  setMessage(null)
                }}
                className="input-field font-mono"
              />
            )}
          </div>
        )}
        <button type="submit" className="btn-primary" disabled={!canSave}>
          Switch
        </button>
      </form>
      {needsModel && !hasKey && (
        <p className="text-label-sm text-warning">
          Save your {option?.name} API key under Keys below first.
        </p>
      )}
      {needsModel && hasKey && list?.status === 'error' && (
        <p className="text-body-sm text-on-surface-variant">
          {list.message} Type a model ID instead.
        </p>
      )}
      {needsModel && typing && models.length > 0 && (
        <button
          type="button"
          className="self-start text-label-sm text-info hover:underline"
          onClick={() => {
            setTyping(false)
            setModelId('')
          }}
        >
          Pick from the list instead
        </button>
      )}
    </>
  )
}
