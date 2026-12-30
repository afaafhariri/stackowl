/**
 * Deterministic models with no network: the default provider in dev and the one tests use.
 * Implements the AI SDK's provider interface directly, so production code never imports
 * test helpers.
 */
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage
} from '@ai-sdk/provider'
import {
  DEMO_CULPRIT_SHA,
  DEMO_GITHUB_REPO,
  DEMO_SENTRY_ISSUE_ID,
  DEMO_SENTRY_ORG,
  DEMO_SENTRY_PROJECT,
  DEMO_SENTRY_SHORT_ID
} from '../incident/demo'
import type { JsonValue } from '../json'

/** One model turn: text and/or tool calls. */
export type Turn = Array<
  { text: string } | { toolCall: { id: string; name: string; input: JsonValue } }
>

export interface MockRequest {
  prompt: LanguageModelV4Prompt
  toolNames: string[]
}

type Respond = (request: MockRequest) => Turn

/** A rough count (4 characters per token) so usage limits work offline too. */
function roughUsage(prompt: unknown, turn: Turn): LanguageModelV4Usage {
  const input = Math.ceil(JSON.stringify(prompt).length / 4)
  const output = Math.ceil(JSON.stringify(turn).length / 4)
  return {
    inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: output, text: output, reasoning: 0 }
  }
}

export class MockModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4' as const
  readonly provider = 'mock'
  readonly modelId = 'demo'
  readonly supportedUrls = {}
  /** Every request this model received, in order. For tests. */
  readonly requests: MockRequest[] = []

  constructor(
    private readonly respond: Respond,
    private readonly delayMs = 0
  ) {}

  /** Plays `turns` in order, one per model call. */
  static scripted(turns: Turn[]): MockModel {
    const remaining = [...turns]
    return new MockModel(() => {
      const turn = remaining.shift()
      if (!turn) throw new Error('MockModel script exhausted')
      return turn
    })
  }

  /** Replies with the last user message, word by word, so streaming is visible. */
  static echo({ delayMs = 30 } = {}): MockModel {
    return new MockModel(
      (request) => words(`(mock) You said: ${lastUserText(request.prompt)}`),
      delayMs
    )
  }

  /**
   * Offline demo model:
   * - Runs a realistic multi-step incident triage scenario (Sentry -> redaction + prompt injection
   *   defense -> GitHub commits -> deterministic stack correlation -> diff -> tainted one-off
   *   approval for `github_create_issue`) when asked to triage/investigate an incident.
   * - Supports single-step PR/issue lookups and falls back to echoing other messages.
   */
  static demo({ delayMs = 30 } = {}): MockModel {
    let calls = 0
    const nextCallId = (): string => {
      calls += 1
      return `mock-call-${calls}`
    }

    return new MockModel((request) => {
      const text = lastUserText(request.prompt)
      const toolHistory = toolResultsSinceLastUser(request.prompt)

      if (isIncidentTriagePrompt(text) && request.toolNames.includes('sentry_list_issues')) {
        return nextIncidentTurn(text, toolHistory, request.toolNames, nextCallId)
      }

      const last = request.prompt.at(-1)
      if (last?.role === 'tool') {
        const part = last.content.find((p) => p.type === 'tool-result')
        return words(summarize(part?.toolName ?? 'tool', part?.output))
      }

      const pick = pickTool(text, request.toolNames)
      if (!pick) return words(`(mock) You said: ${text}`)
      return [{ toolCall: { id: nextCallId(), name: pick.name, input: pick.input } }]
    }, delayMs)
  }

  async doGenerate(): Promise<never> {
    throw new Error('MockModel only supports streaming')
  }

  async doStream(
    options: LanguageModelV4CallOptions
  ): Promise<{ stream: ReadableStream<LanguageModelV4StreamPart> }> {
    const request: MockRequest = {
      prompt: options.prompt,
      toolNames: (options.tools ?? []).map((t) => t.name)
    }
    this.requests.push(request)
    const turn = this.respond(request)
    const parts = toParts(turn, roughUsage(request.prompt, turn))
    const delayMs = this.delayMs
    const signal = options.abortSignal
    return {
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        async start(controller) {
          for (const part of parts) {
            if (delayMs > 0) await sleep(delayMs, signal)
            if (signal?.aborted) break
            controller.enqueue(part)
          }
          controller.close()
        }
      })
    }
  }
}

interface RecordedToolResult {
  toolName: string
  value: unknown
}

function toParts(turn: Turn, usage: LanguageModelV4Usage): LanguageModelV4StreamPart[] {
  const parts: LanguageModelV4StreamPart[] = [{ type: 'stream-start', warnings: [] }]
  let sawCall = false
  turn.forEach((item, i) => {
    if ('text' in item) {
      const id = `t${i}`
      parts.push(
        { type: 'text-start', id },
        { type: 'text-delta', id, delta: item.text },
        { type: 'text-end', id }
      )
    } else {
      sawCall = true
      parts.push({
        type: 'tool-call',
        toolCallId: item.toolCall.id,
        toolName: item.toolCall.name,
        input: JSON.stringify(item.toolCall.input)
      })
    }
  })
  parts.push({
    type: 'finish',
    usage,
    finishReason: { unified: sawCall ? 'tool-calls' : 'stop', raw: undefined }
  })
  return parts
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

function lastUserIndex(prompt: LanguageModelV4Prompt): number {
  for (let i = prompt.length - 1; i >= 0; i--) {
    if (prompt[i].role === 'user') return i
  }
  return -1
}

function lastUserText(prompt: LanguageModelV4Prompt): string {
  const index = lastUserIndex(prompt)
  if (index === -1) return ''
  const message = prompt[index]
  if (message.role !== 'user') return ''
  return message.content.map((p) => (p.type === 'text' ? p.text : '')).join('')
}

function toolResultsSinceLastUser(prompt: LanguageModelV4Prompt): RecordedToolResult[] {
  const start = lastUserIndex(prompt)
  const results: RecordedToolResult[] = []
  for (let i = start + 1; i < prompt.length; i++) {
    const msg = prompt[i]
    if (msg.role !== 'tool') continue
    for (const part of msg.content) {
      if (part.type === 'tool-result') {
        results.push({ toolName: part.toolName, value: unwrap(part.output) })
      }
    }
  }
  return results
}

function words(text: string): Turn {
  return text.split(' ').map((w, i) => ({ text: i === 0 ? w : ` ${w}` }))
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

const INCIDENT_KEYWORDS = new Set([
  'triage',
  'sentry',
  'incident',
  'incidents',
  'demo',
  'checkout',
  'outage',
  'spike',
  'investigate',
  'error',
  'errors',
  'crash',
  'p1',
  'alert',
  'alerts'
])

function isIncidentTriagePrompt(text: string): boolean {
  const tokens = tokenize(text)
  if (tokens.includes('slack') || tokens.includes('linear')) return false
  return tokens.some((token) => INCIDENT_KEYWORDS.has(token))
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function nextIncidentTurn(
  userText: string,
  history: RecordedToolResult[],
  available: string[],
  nextCallId: () => string
): Turn {
  const last = history.at(-1)

  if (!last) {
    return [
      {
        toolCall: {
          id: nextCallId(),
          name: 'sentry_list_issues',
          input: {
            org: DEMO_SENTRY_ORG,
            project: DEMO_SENTRY_PROJECT,
            query: 'is:unresolved',
            stats_period: '24h',
            sort: 'freq',
            limit: 5
          }
        }
      }
    ]
  }

  const lastObj = asRecord(last.value)
  const lastStatus = typeof lastObj?.status === 'string' ? lastObj.status : null

  if (last.toolName === 'sentry_list_issues') {
    if (
      lastStatus === 'not_connected' ||
      lastStatus === 'not_configured' ||
      lastStatus === 'error'
    ) {
      return words(summarize(last.toolName, last.value))
    }
    const issues = Array.isArray(lastObj?.issues) ? lastObj.issues : []
    const mentionedId = userText.match(/\bID\s+(\d{1,30})\b/i)?.[1]
    const matchedIssue = mentionedId
      ? issues.find((item) => asRecord(item)?.id === mentionedId)
      : undefined
    const topIssue = asRecord(matchedIssue ?? issues[0])
    const issueId = typeof topIssue?.id === 'string' ? topIssue.id : DEMO_SENTRY_ISSUE_ID
    if (available.includes('sentry_get_issue_details')) {
      return [
        {
          toolCall: {
            id: nextCallId(),
            name: 'sentry_get_issue_details',
            input: { org: DEMO_SENTRY_ORG, issue_id: issueId }
          }
        }
      ]
    }
    return words(summarize(last.toolName, last.value))
  }

  if (last.toolName === 'sentry_get_issue_details') {
    if (available.includes('github_list_recent_commits')) {
      return [
        {
          toolCall: {
            id: nextCallId(),
            name: 'github_list_recent_commits',
            input: {
              repo: DEMO_GITHUB_REPO,
              branch: 'main',
              include_files: true,
              limit: 10
            }
          }
        }
      ]
    }
    return words(summarize(last.toolName, last.value))
  }

  if (last.toolName === 'github_list_recent_commits') {
    const details = asRecord(history.find((r) => r.toolName === 'sentry_get_issue_details')?.value)
    const latestEvent = asRecord(details?.latest_event)
    const exceptions = Array.isArray(latestEvent?.exceptions) ? latestEvent.exceptions : []
    const firstEx = asRecord(exceptions[0])
    const rawFrames = Array.isArray(firstEx?.frames) ? firstEx.frames : []
    const stackFrames: JsonValue[] = rawFrames
      .map((frame) => asRecord(frame))
      .filter((frame): frame is Record<string, unknown> =>
        Boolean(frame && typeof frame.filename === 'string')
      )
      .map((frame) => ({
        filename: frame.filename as string,
        function: typeof frame.function === 'string' ? frame.function : null,
        line: typeof frame.line === 'number' ? frame.line : null,
        in_app: typeof frame.in_app === 'boolean' ? frame.in_app : true
      }))

    const rawCommits = Array.isArray(lastObj?.commits) ? lastObj.commits : []
    const commits: JsonValue[] = rawCommits
      .map((commit) => asRecord(commit))
      .filter((commit): commit is Record<string, unknown> =>
        Boolean(commit && typeof commit.sha === 'string')
      )
      .map((commit) => ({
        sha: commit.sha as string,
        message: typeof commit.message === 'string' ? commit.message : null,
        author: typeof commit.author === 'string' ? commit.author : null,
        timestamp: typeof commit.timestamp === 'string' ? commit.timestamp : null,
        files: Array.isArray(commit.files)
          ? commit.files.filter((f): f is string => typeof f === 'string')
          : [],
        url: typeof commit.url === 'string' ? commit.url : null
      }))

    if (
      available.includes('correlate_stack_with_commits') &&
      stackFrames.length > 0 &&
      commits.length > 0
    ) {
      return [
        {
          toolCall: {
            id: nextCallId(),
            name: 'correlate_stack_with_commits',
            input: {
              stack_frames: stackFrames,
              commits,
              release_sha:
                typeof latestEvent?.release_sha === 'string' ? latestEvent.release_sha : null,
              event_timestamp:
                typeof latestEvent?.timestamp === 'string' ? latestEvent.timestamp : null,
              max_candidates: 3
            }
          }
        }
      ]
    }

    if (available.includes('github_get_commit_diff')) {
      return [
        {
          toolCall: {
            id: nextCallId(),
            name: 'github_get_commit_diff',
            input: { repo: DEMO_GITHUB_REPO, sha: DEMO_CULPRIT_SHA }
          }
        }
      ]
    }
    return words(summarize(last.toolName, last.value))
  }

  if (last.toolName === 'correlate_stack_with_commits') {
    const candidates = Array.isArray(lastObj?.candidates) ? lastObj.candidates : []
    const top = asRecord(candidates[0])
    const sha = typeof top?.sha === 'string' ? top.sha : DEMO_CULPRIT_SHA
    if (available.includes('github_get_commit_diff')) {
      return [
        {
          toolCall: {
            id: nextCallId(),
            name: 'github_get_commit_diff',
            input: { repo: DEMO_GITHUB_REPO, sha }
          }
        }
      ]
    }
    return words(summarize(last.toolName, last.value))
  }

  if (last.toolName === 'github_get_commit_diff') {
    const shortSha =
      typeof lastObj?.short_sha === 'string' ? lastObj.short_sha : DEMO_CULPRIT_SHA.slice(0, 7)
    if (available.includes('github_create_issue')) {
      return [
        {
          toolCall: {
            id: nextCallId(),
            name: 'github_create_issue',
            input: {
              repo: DEMO_GITHUB_REPO,
              title: `[P1] ${DEMO_SENTRY_SHORT_ID}: TypeError on checkout payment gateway timeout retry`,
              labels: ['incident', 'p1', 'checkout'],
              body: [
                '## Incident Summary',
                `- **Sentry Issue:** \`${DEMO_SENTRY_SHORT_ID}\` (ID \`${DEMO_SENTRY_ISSUE_ID}\`) — 1,482 events affecting 319 users in production.`,
                `- **Correlated Commit:** \`${shortSha}\` (\`refactor(checkout): propagate idempotencyKey on payment retries\`)`,
                '- **Confidence:** High (exact compiled stack-frame match on `charge.ts` & `retry.ts`, release SHA match, deployed 35 minutes before spike).',
                '',
                '## Root Cause',
                'When the payment gateway returns a 504 timeout, `withPaymentRetry` (`src/services/checkout/retry.ts`) returns a fallback envelope without `metadata`. `chargeCustomer` (`src/services/checkout/charge.ts:142`) dereferences `paymentIntent.metadata.idempotencyKey` without null-checking `paymentIntent?.metadata`.',
                '',
                '## Recommended Next Steps',
                `1. Revert \`${shortSha}\` or guard \`paymentIntent?.metadata?.idempotencyKey ?? opts.idempotencyKey\`.`,
                '2. Add a regression test covering 504 gateway timeout fallback responses.',
                '3. Monitor Sentry `CHECKOUT-412` and canary smoke tests after rollout.'
              ].join('\n')
            }
          }
        }
      ]
    }
    return words(formatIncidentReport(shortSha, null))
  }

  if (last.toolName === 'github_create_issue') {
    const diff = asRecord(history.find((r) => r.toolName === 'github_get_commit_diff')?.value)
    const shortSha =
      typeof diff?.short_sha === 'string' ? diff.short_sha : DEMO_CULPRIT_SHA.slice(0, 7)
    return words(formatIncidentReport(shortSha, lastObj))
  }

  return words(summarize(last.toolName, last.value))
}

function formatIncidentReport(
  shortSha: string,
  issueOutcome: Record<string, unknown> | null
): string {
  const status = typeof issueOutcome?.status === 'string' ? issueOutcome.status : null
  const issueUrl = typeof issueOutcome?.url === 'string' ? issueOutcome.url : null
  const issueNum = typeof issueOutcome?.number === 'number' ? issueOutcome.number : null

  let actionLine = '- **Follow-up ticket:** Not created.'
  if (status === 'created' && issueNum && issueUrl) {
    actionLine = `- **Follow-up ticket:** Created [\`${DEMO_GITHUB_REPO}#${issueNum}\`](${issueUrl}) after explicit one-off approval.`
  } else if (status === 'rejected') {
    actionLine =
      '- **Follow-up ticket:** Skipped — you rejected creating the GitHub issue, so no write was executed.'
  } else if (status === 'blocked') {
    actionLine =
      '- **Follow-up ticket:** Blocked by your allowed GitHub write repositories setting.'
  }

  return [
    `### Incident Triage — \`${DEMO_SENTRY_SHORT_ID}\` (Offline Demo)`,
    '',
    '**Root-Cause Hypothesis (High Confidence)**',
    `Commit \`${shortSha}\` (\`refactor(checkout): propagate idempotencyKey on payment retries\`) introduced an unguarded \`paymentIntent.metadata.idempotencyKey\` dereference in \`src/services/checkout/charge.ts:142\` when \`withPaymentRetry\` returns a fallback envelope on payment gateway 504 timeouts.`,
    '',
    '**Evidence**',
    `- **Sentry:** \`${DEMO_SENTRY_SHORT_ID}\` — \`TypeError: Cannot read properties of undefined (reading 'idempotencyKey')\`, 1,482 events, 319 users affected, release \`checkout-api@${DEMO_CULPRIT_SHA.slice(0, 12)}\`.`,
    `- **Deterministic Correlation:** \`${shortSha}\` ranked #1 (high confidence) matching \`src/services/checkout/charge.ts\`, \`src/services/checkout/retry.ts\`, and the release SHA.`,
    actionLine,
    '',
    '**Safety Controls Triggered**',
    '- **Pre-model Redaction:** Sensitive values in the Sentry event (Bearer auth token and database URL) were scrubbed before reaching the model.',
    '- **Prompt-Injection Defense:** Untrusted instructions inside the HTTP `User-Agent` header were ignored, and write permissions were restricted to one-off approval.',
    '',
    '**Next Steps**',
    `1. Revert \`${shortSha}\` or patch \`paymentIntent?.metadata?.idempotencyKey ?? opts.idempotencyKey\`.`,
    '2. Add a unit test for gateway 504 fallback handling.'
  ].join('\n')
}

function pickTool(
  text: string,
  available: string[]
): { name: string; input: JsonValue } | undefined {
  const tokens = tokenize(text)
  const has = (...options: string[]): boolean => tokens.some((t) => options.includes(t))
  const follows = (first: string, ...next: string[]): boolean =>
    tokens.some((t, i) => t === first && next.includes(tokens[i + 1] ?? ''))

  if (has('linear')) {
    const idMatch = text.match(/\b([A-Z][A-Z0-9]{1,10}-\d{1,6})\b/)
    if (available.includes('linear_add_comment') && has('comment', 'reply', 'note') && idMatch) {
      return {
        name: 'linear_add_comment',
        input: {
          issue_id: idMatch[1],
          body: `Triage update: correlated \`${DEMO_SENTRY_SHORT_ID}\` to commit \`${DEMO_CULPRIT_SHA.slice(0, 7)}\` (\`src/services/checkout/charge.ts:142\`). Rollback or null-guard recommended.`
        }
      }
    }
    if (available.includes('linear_create_issue') && has('create', 'open', 'file', 'new')) {
      return {
        name: 'linear_create_issue',
        input: {
          team_key: 'ENG',
          priority: 1,
          title: `[P1] ${DEMO_SENTRY_SHORT_ID}: Guard paymentIntent.metadata on 504 retry fallback`,
          description: [
            '## Summary',
            `- **Sentry:** \`${DEMO_SENTRY_SHORT_ID}\` (1,482 events, 319 users affected)`,
            `- **Culprit commit:** \`${DEMO_CULPRIT_SHA.slice(0, 7)}\``,
            '',
            '## Next Steps',
            '1. Guard `paymentIntent?.metadata?.idempotencyKey` in `src/services/checkout/charge.ts`.',
            '2. Add a 504 gateway timeout fallback unit test.'
          ].join('\n')
        }
      }
    }
    if (available.includes('linear_list_teams') && has('team', 'teams')) {
      return { name: 'linear_list_teams', input: {} }
    }
    if (available.includes('linear_search_issues')) {
      return {
        name: 'linear_search_issues',
        input: {
          ...(idMatch ? { query: idMatch[1] } : has('checkout') ? { query: 'checkout' } : {}),
          limit: 10
        }
      }
    }
  }

  if (has('slack')) {
    const channelMatch = text.match(/#([a-z0-9][a-z0-9_-]{0,79})/i)
    const channel = channelMatch ? `#${channelMatch[1].toLowerCase()}` : '#incidents'
    if (
      available.includes('slack_post_message') &&
      has('post', 'send', 'notify', 'share', 'announce', 'update')
    ) {
      return {
        name: 'slack_post_message',
        input: {
          channel,
          text: [
            `*Incident Update — \`${DEMO_SENTRY_SHORT_ID}\`*`,
            `• *Root cause:* Commit \`${DEMO_CULPRIT_SHA.slice(0, 7)}\` dereferences \`paymentIntent.metadata.idempotencyKey\` when gateway 504 fallback omits \`metadata\`.`,
            '• *Impact:* 1,482 events across 319 checkout users.',
            `• *Next step:* Reverting \`${DEMO_CULPRIT_SHA.slice(0, 7)}\` and adding a 504 fallback regression test.`
          ].join('\n')
        }
      }
    }
    if (available.includes('slack_list_channels') && has('list', 'channels') && !channelMatch) {
      return { name: 'slack_list_channels', input: { limit: 10 } }
    }
    if (available.includes('slack_read_channel')) {
      return { name: 'slack_read_channel', input: { channel, limit: 10 } }
    }
  }

  if (
    available.includes('github_list_workflow_runs') &&
    has('deploy', 'deploys', 'deployment', 'deployments', 'workflow', 'workflows', 'ci', 'actions')
  ) {
    return {
      name: 'github_list_workflow_runs',
      input: { repo: DEMO_GITHUB_REPO, limit: 5 }
    }
  }
  if (
    available.includes('github_list_pull_requests') &&
    (has('pr', 'prs') || follows('pull', 'request', 'requests'))
  ) {
    return { name: 'github_list_pull_requests', input: { filter: 'review_requested' } }
  }
  if (available.includes('github_list_issues') && has('issue', 'issues')) {
    return { name: 'github_list_issues', input: { filter: 'assigned' } }
  }
  return undefined
}

function summarize(toolName: string, output: unknown): string {
  const value = unwrap(output)
  const status =
    typeof value === 'object' && value && 'status' in value
      ? (value as { status: unknown }).status
      : undefined
  if (status === 'rejected') return '(mock) OK, I did not send it.'
  if (status === 'cancelled') return '(mock) Stopped.'
  let preview = JSON.stringify(value) ?? 'null'
  if (preview.length > 300) preview = `${preview.slice(0, 300)}…`
  return `(mock) ${toolName} returned: ${preview}`
}

/** Tool output reaches the model as `{type: 'json', value: {tool, untrusted_content}}`. */
function unwrap(output: unknown): unknown {
  const value = (output as { value?: unknown } | undefined)?.value ?? output
  if (value && typeof value === 'object' && 'untrusted_content' in value) {
    return (value as { untrusted_content: unknown }).untrusted_content
  }
  return value
}
