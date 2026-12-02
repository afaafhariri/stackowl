/**
 * Deterministic Markdown postmortem builder and investigation transcript extractor.
 *
 * Pure TypeScript with zero host/Electron dependencies: converts a persisted
 * `InvestigationRecord` + filtered `ActivityEntry[]` into a clean, auditable Markdown
 * incident report, and hydrates stored `ModelMessage[]` back into UI-ready messages.
 */
import type { ModelMessage } from 'ai'
import type { ActivityEntry } from '../activity'
import type { JsonValue } from '../json'
import type { InvestigationRecord, InvestigationSummary } from '../ports'

export interface RestoredToolCall {
  id: string
  name: string
  input: JsonValue
  result: JsonValue
  rejected: boolean
}

export interface RestoredMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  tools: RestoredToolCall[]
}

export interface PostmortemDocument {
  investigationId: string
  title: string
  filename: string
  markdown: string
}

interface CorrelatedArtifact {
  commitSha?: string
  commitMessage?: string
  commitConfidence?: string
  createdIssues: Array<{ repo: string; number?: number; url?: string }>
  postedComments: Array<{ repo: string; issueNumber?: number; url?: string }>
  updatedSentryIssues: Array<{ issueId: string; status?: string; assignedTo?: string | null }>
  rejectedWrites: Array<{ toolName: string; reason?: string }>
}

/**
 * Unwraps AI SDK tool outputs (`{ type: 'json', value: { tool, untrusted_content } }`)
 * into the plain JSON result seen by the UI.
 */
export function unwrapToolOutput(output: unknown): JsonValue {
  let value: unknown = output
  if (isRecord(value) && 'type' in value && 'value' in value) {
    value = value['value']
  }
  if (isRecord(value) && 'untrusted_content' in value) {
    value = value['untrusted_content']
  }
  return toJsonValue(value)
}

/**
 * Converts persisted AI SDK `ModelMessage[]` into UI-ready user/assistant turns,
 * grouping intermediate tool-call / tool-result steps under their assistant reply.
 */
export function extractInvestigationTranscript(messages: ModelMessage[]): RestoredMessage[] {
  const result: RestoredMessage[] = []
  let currentAssistant: RestoredMessage | null = null
  const toolsById = new Map<string, RestoredToolCall>()
  let userIndex = 0
  let assistantIndex = 0

  const ensureAssistant = (): RestoredMessage => {
    if (!currentAssistant) {
      assistantIndex += 1
      currentAssistant = {
        id: `restored-a-${assistantIndex}`,
        role: 'assistant',
        text: '',
        tools: []
      }
      result.push(currentAssistant)
    }
    return currentAssistant
  }

  for (const message of messages) {
    if (message.role === 'user') {
      userIndex += 1
      currentAssistant = null
      result.push({
        id: `restored-u-${userIndex}`,
        role: 'user',
        text: extractTextContent(message.content),
        tools: []
      })
      continue
    }

    if (message.role === 'assistant') {
      const target = ensureAssistant()
      if (typeof message.content === 'string') {
        target.text = appendText(target.text, message.content)
      } else if (Array.isArray(message.content)) {
        for (const rawPart of message.content as unknown[]) {
          if (!isRecord(rawPart)) continue
          if (rawPart['type'] === 'text' && typeof rawPart['text'] === 'string') {
            target.text = appendText(target.text, rawPart['text'])
          } else if (
            rawPart['type'] === 'tool-call' &&
            typeof rawPart['toolCallId'] === 'string' &&
            typeof rawPart['toolName'] === 'string'
          ) {
            const tool: RestoredToolCall = {
              id: rawPart['toolCallId'],
              name: rawPart['toolName'],
              input: toJsonValue(rawPart['input']),
              result: null,
              rejected: false
            }
            target.tools.push(tool)
            toolsById.set(tool.id, tool)
          }
        }
      }
      continue
    }

    if (message.role === 'tool' && Array.isArray(message.content)) {
      const target = ensureAssistant()
      for (const rawPart of message.content as unknown[]) {
        if (!isRecord(rawPart) || rawPart['type'] !== 'tool-result') continue
        const id = typeof rawPart['toolCallId'] === 'string' ? rawPart['toolCallId'] : ''
        const name = typeof rawPart['toolName'] === 'string' ? rawPart['toolName'] : 'tool'
        const unwrapped = unwrapToolOutput(rawPart['output'])
        const rejected = isRecord(unwrapped) && unwrapped['status'] === 'rejected'
        const existing = id ? toolsById.get(id) : undefined
        if (existing) {
          existing.result = unwrapped
          existing.rejected = rejected
        } else if (id) {
          const tool: RestoredToolCall = {
            id,
            name,
            input: null,
            result: unwrapped,
            rejected
          }
          target.tools.push(tool)
          toolsById.set(id, tool)
        }
      }
    }
  }

  return result
}

/**
 * Selects activity entries belonging to an investigation, sorted oldest → newest.
 * Prefers explicit `investigationId` matches; falls back to the investigation's time window
 * for older logs that predate `investigationId`.
 */
export function filterInvestigationActivity(
  entries: ActivityEntry[],
  summary: Pick<InvestigationSummary, 'id' | 'createdAt' | 'updatedAt'>
): ActivityEntry[] {
  // `ActivityStore.recent()` returns newest-first; reversing first preserves chronological
  // order when multiple events share the same millisecond timestamp.
  const chronological = [...entries].reverse()
  const byId = chronological.filter((entry) => entry.investigationId === summary.id)
  if (byId.length > 0) {
    return byId.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }
  const startMs = Date.parse(summary.createdAt) - 1_000
  const endMs = Date.parse(summary.updatedAt) + 1_000
  return chronological
    .filter((entry) => {
      if (entry.investigationId) return false
      const at = Date.parse(entry.at)
      return !Number.isNaN(at) && at >= startMs && at <= endMs
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** Builds a filesystem-safe Markdown filename for a postmortem report. */
export function postmortemFilename(summary: InvestigationSummary, exportedAt: Date): string {
  const datePart = exportedAt.toISOString().slice(0, 10)
  const rawSlug = (summary.sentryIssue ?? summary.title ?? summary.id)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  const slug = rawSlug || summary.id.toLowerCase().replace(/[^a-z0-9_-]+/g, '')
  return `postmortem-${datePart}-${slug}.md`
}

/**
 * Assembles a clean, auditable Markdown postmortem document from a persisted investigation
 * and its chronological activity timeline.
 */
export function buildPostmortem(
  record: InvestigationRecord,
  activityEntries: ActivityEntry[],
  exportedAt: Date = new Date()
): PostmortemDocument {
  const transcript = extractInvestigationTranscript(record.messages)
  const artifacts = extractArtifacts(transcript)
  const timeline = filterInvestigationActivity(activityEntries, record)
  const filename = postmortemFilename(record, exportedAt)

  const assistantFindings = transcript
    .filter((m) => m.role === 'assistant' && m.text.trim().length > 0)
    .map((m) => m.text.trim())
  const userPrompts = transcript
    .filter((m) => m.role === 'user' && m.text.trim().length > 0)
    .map((m) => m.text.trim())

  const lines: string[] = [
    `# Incident Postmortem: ${sanitizeInline(record.title)}`,
    '',
    '## Incident Metadata',
    '',
    '| Field | Value |',
    '| :--- | :--- |',
    `| **Investigation ID** | \`${escapeCell(record.id)}\` |`,
    `| **Created (UTC)** | ${escapeCell(record.createdAt)} |`,
    `| **Last Updated (UTC)** | ${escapeCell(record.updatedAt)} |`,
    `| **Exported (UTC)** | ${escapeCell(exportedAt.toISOString())} |`,
    `| **Sentry Issue** | ${record.sentryIssue ? `\`${escapeCell(record.sentryIssue)}\`` : 'None linked'} |`,
    `| **GitHub Repository** | ${record.repo ? `\`${escapeCell(record.repo)}\`` : 'None linked'} |`,
    `| **Model** | ${escapeCell(record.model ?? 'Unknown')} |`
  ]

  if (artifacts.commitSha) {
    const shortSha = artifacts.commitSha.slice(0, 7)
    const parts = [`\`${escapeCell(shortSha)}\``]
    if (artifacts.commitConfidence)
      parts.push(`(${escapeCell(artifacts.commitConfidence)} confidence)`)
    if (artifacts.commitMessage) parts.push(`— ${escapeCell(artifacts.commitMessage)}`)
    lines.push(`| **Top Correlated Commit** | ${parts.join(' ')} |`)
  }

  lines.push('', '## Root Cause & Findings', '')
  if (assistantFindings.length > 0) {
    lines.push(assistantFindings.at(-1)!)
    if (assistantFindings.length > 1) {
      lines.push('', '### Earlier Investigation Notes', '')
      assistantFindings.slice(0, -1).forEach((note, index) => {
        const prompt = userPrompts[index]
        if (prompt) lines.push(`#### Prompt ${index + 1}: ${sanitizeInline(clip(prompt, 120))}`, '')
        lines.push(note, '')
      })
    }
  } else {
    lines.push('_No assistant summary was recorded for this investigation yet._')
  }

  // Correlated Actions & Artifacts
  const actionLines: string[] = []
  for (const issue of artifacts.createdIssues) {
    const ref = issue.number ? `#${issue.number}` : 'issue'
    const link = issue.url ? ` (${issue.url})` : ''
    actionLines.push(`- **GitHub Issue Created:** \`${issue.repo}\` ${ref}${link}`)
  }
  for (const comment of artifacts.postedComments) {
    const ref = comment.issueNumber ? `#${comment.issueNumber}` : 'thread'
    const link = comment.url ? ` (${comment.url})` : ''
    actionLines.push(`- **GitHub Comment Posted:** \`${comment.repo}\` ${ref}${link}`)
  }
  for (const update of artifacts.updatedSentryIssues) {
    const parts = [
      update.status ? `status=\`${update.status}\`` : null,
      update.assignedTo ? `assigned=\`${update.assignedTo}\`` : null
    ].filter(Boolean)
    actionLines.push(
      `- **Sentry Issue Updated:** \`${update.issueId}\`${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`
    )
  }
  for (const rejected of artifacts.rejectedWrites) {
    const reason = rejected.reason ? ` — ${rejected.reason}` : ''
    actionLines.push(`- **Rejected Write Action:** \`${rejected.toolName}\`${reason}`)
  }
  if (actionLines.length > 0) {
    lines.push('', '## Actions & Correlated Artifacts', '', ...actionLines)
  }

  // Security & Privacy Summary
  lines.push('', '## Security & Privacy Summary', '')
  if (record.redactedCount > 0 || record.redactedLabels.length > 0) {
    const categories =
      record.redactedLabels.length > 0
        ? record.redactedLabels.map((label) => `\`${label}\``).join(', ')
        : 'sensitive values'
    lines.push(
      `- **Pre-Model Redaction:** Scrubbed **${record.redactedCount}** sensitive item${record.redactedCount === 1 ? '' : 's'} before sending context to the model (${categories}).`
    )
  } else {
    lines.push(
      '- **Pre-Model Redaction:** No secrets or PII were detected in inputs or tool outputs.'
    )
  }

  if (record.untrustedSources.length > 0) {
    lines.push(
      `- **Untrusted External Sources Read:** ${record.untrustedSources.map((s) => `\`${s}\``).join(', ')}.`,
      '- **Taint-Tracking Enforcement:** Because untrusted external data was read, `TaskSafety` restricted every external write to explicit one-off (`once`) user approval.'
    )
  } else {
    lines.push('- **Untrusted External Sources Read:** None.')
  }

  const allTools = transcript.flatMap((m) => m.tools)
  lines.push(
    `- **Tool Executions:** ${allTools.length} total (${artifacts.rejectedWrites.length} rejected by operator).`
  )

  // Chronological Audit Timeline
  lines.push('', '## Audit Timeline', '')
  if (timeline.length > 0) {
    lines.push('| Time (UTC) | Event | Detail |', '| :--- | :--- | :--- |')
    for (const entry of timeline) {
      lines.push(
        `| ${escapeCell(entry.at)} | ${escapeCell(entry.label)} | ${escapeCell(entry.detail ?? '—')} |`
      )
    }
  } else {
    lines.push('_No activity log entries were recorded for this investigation._')
  }

  lines.push('', '---', '_Generated locally by StackOwl._', '')

  return {
    investigationId: record.id,
    title: record.title,
    filename,
    markdown: lines.join('\n')
  }
}

function extractArtifacts(transcript: RestoredMessage[]): CorrelatedArtifact {
  const artifacts: CorrelatedArtifact = {
    createdIssues: [],
    postedComments: [],
    updatedSentryIssues: [],
    rejectedWrites: []
  }

  for (const message of transcript) {
    for (const tool of message.tools) {
      const res = isRecord(tool.result) ? tool.result : null
      if (tool.rejected || res?.['status'] === 'rejected') {
        artifacts.rejectedWrites.push({
          toolName: tool.name,
          reason: typeof res?.['reason'] === 'string' ? res['reason'] : undefined
        })
        continue
      }
      if (!res) continue

      if (tool.name === 'correlate_stack_with_commits' && Array.isArray(res['candidates'])) {
        const top = res['candidates'][0]
        if (isRecord(top) && typeof top['sha'] === 'string') {
          artifacts.commitSha = top['sha']
          if (typeof top['message'] === 'string') artifacts.commitMessage = top['message']
          if (typeof top['confidence'] === 'string') artifacts.commitConfidence = top['confidence']
        }
      } else if (tool.name === 'github_create_issue' && res['status'] === 'created') {
        const repo =
          typeof res['repo'] === 'string'
            ? res['repo']
            : isRecord(tool.input) && typeof tool.input['repo'] === 'string'
              ? tool.input['repo']
              : 'unknown'
        artifacts.createdIssues.push({
          repo,
          number: typeof res['number'] === 'number' ? res['number'] : undefined,
          url: typeof res['url'] === 'string' ? res['url'] : undefined
        })
      } else if (tool.name === 'github_post_comment' && res['status'] === 'commented') {
        const repo =
          typeof res['repo'] === 'string'
            ? res['repo']
            : isRecord(tool.input) && typeof tool.input['repo'] === 'string'
              ? tool.input['repo']
              : 'unknown'
        artifacts.postedComments.push({
          repo,
          issueNumber: typeof res['issue_number'] === 'number' ? res['issue_number'] : undefined,
          url: typeof res['url'] === 'string' ? res['url'] : undefined
        })
      } else if (tool.name === 'sentry_update_issue' && res['status'] === 'updated') {
        const issueId =
          typeof res['short_id'] === 'string'
            ? res['short_id']
            : typeof res['issue_id'] === 'string'
              ? res['issue_id']
              : 'unknown'
        artifacts.updatedSentryIssues.push({
          issueId,
          status: typeof res['issue_status'] === 'string' ? res['issue_status'] : undefined,
          assignedTo: typeof res['assigned_to'] === 'string' ? res['assigned_to'] : null
        })
      }
    }
  }

  return artifacts
}

function extractTextContent(content: ModelMessage['content']): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return (content as unknown[])
    .map((part) =>
      isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string'
        ? part['text']
        : ''
    )
    .join('')
}

function appendText(current: string, addition: string): string {
  if (!addition) return current
  if (!current) return addition
  return `${current}\n\n${addition}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toJsonValue(value: unknown): JsonValue {
  if (value === undefined) return null
  try {
    return JSON.parse(JSON.stringify(value)) as JsonValue
  } catch {
    return String(value)
  }
}

function sanitizeInline(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim()
}

function escapeCell(text: string): string {
  return sanitizeInline(text).replace(/\|/g, '\\|')
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
