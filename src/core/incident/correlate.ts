/**
 * Deterministic stack-trace to GitHub commit correlation engine.
 *
 * Pure TypeScript, zero network calls: normalizes Sentry stack-frame paths (stripping container,
 * bundler, webpack, URL, and build-output prefixes) and ranks candidate GitHub commits by
 * overlapping modified files, release SHA match, and recency relative to the error event.
 */
import { z } from 'zod'
import type { JsonValue } from '../json'
import { defineTool, type AgentTool } from '../tools'

export type PathMatchType = 'exact' | 'compiled_exact' | 'suffix' | 'basename'
export type CorrelationConfidence = 'high' | 'medium' | 'low'

export interface StackFrameInput {
  filename: string
  function?: string | null
  line?: number | null
  inApp?: boolean
}

export interface CommitCandidateInput {
  sha: string
  message?: string | null
  author?: string | null
  timestamp?: string | null
  files?: string[]
  url?: string | null
}

export interface CorrelationInput {
  stackFrames: StackFrameInput[]
  commits: CommitCandidateInput[]
  releaseSha?: string | null
  eventTimestamp?: string | null
  maxCandidates?: number
}

export interface MatchedFile {
  commit_file: string
  frame_file: string
  match_type: PathMatchType
}

export interface RankedCommitCandidate {
  sha: string
  short_sha: string
  message: string | null
  author: string | null
  timestamp: string | null
  url: string | null
  score: number
  confidence: CorrelationConfidence
  release_match: boolean
  matched_files: MatchedFile[]
  reasons: string[]
}

export interface CorrelationResult {
  normalized_frames: string[]
  release_sha: string | null
  candidates: RankedCommitCandidate[]
  summary: string
}

const MAX_CANDIDATES = 15
const MAX_FILE_OVERLAP_SCORE = 80
const SHA_PATTERN = /^[0-9a-f]{7,40}$/i

const CONTAINER_PREFIXES = [
  /^home\/runner\/work\/[^/]+\/[^/]+\//i,
  /^github\/workspace\//i,
  /^workspaces\/[^/]+\//i,
  /^workspace\//i,
  /^usr\/src\/app\//i,
  /^usr\/local\/app\//i,
  /^var\/task\//i,
  /^var\/www\/html\//i,
  /^var\/www\//i,
  /^srv\/app\//i,
  /^srv\//i,
  /^opt\/app\//i,
  /^app\//i,
  /^code\//i,
  /^repo\//i
]

const BUILD_PREFIXES = [
  /^\.next\/server\/chunks\//i,
  /^\.next\/server\/app\//i,
  /^\.next\/server\//i,
  /^\.next\/static\/chunks\//i,
  /^\.next\//i,
  /^dist\//i,
  /^build\//i,
  /^out\//i
]

const JS_TS_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'])

const GENERIC_BASENAMES = new Set([
  'index',
  'main',
  'app',
  'server',
  'client',
  'utils',
  'util',
  'helper',
  'helpers',
  'types',
  'type',
  'constants',
  'config',
  'init',
  '__init__',
  'mod',
  'lib',
  'error',
  'errors',
  'route',
  'page',
  'layout'
])

/**
 * Normalizes a raw stack-frame path (URL, webpack/Vite URI, container path, or build output path)
 * into a clean repository-relative forward-slash path for matching against git diffs.
 */
export function normalizeStackPath(rawPath: string): string {
  let value = rawPath.trim()
  if (!value) return ''
  if (
    value === '<unknown>' ||
    value === '<anonymous>' ||
    value === 'native' ||
    value.startsWith('node:') ||
    value.startsWith('internal/')
  ) {
    return ''
  }

  value = value.replace(/\\/g, '/')
  // Strip query strings and hash fragments (e.g. ?v=123#L4) before line:col trimming.
  value = value.replace(/[?#].*$/, '')
  // Strip trailing :line or :line:col suffixes.
  value = value.replace(/:\d+(?::\d+)?$/, '')

  // Unwrap bundler / runtime URI schemes.
  value = value.replace(/^rsc:\/\/[^/]+\/[^/]+\//i, '')
  value = value.replace(/^webpack-internal:\/\/\/(?:\([^)]+\)\/)?/i, '')
  value = value.replace(/^webpack:\/\/[^/]*\//i, '')
  value = value.replace(/^app:\/\/\//i, '')
  value = value.replace(/^vite:\/\/\//i, '')
  value = value.replace(/^file:\/\/\/?/i, '')
  value = value.replace(/^https?:\/\/[^/]+\//i, '')
  value = value.replace(/^\/@fs\//i, '')
  // Strip Windows drive letter (e.g. C:/...).
  value = value.replace(/^[A-Za-z]:\//, '')

  // Resolve dot segments and collapse duplicate slashes.
  value = collapseDotSegments(value)

  // Repeatedly strip container roots and build output directories.
  let changed = true
  while (changed) {
    changed = false
    value = value.replace(/^(?:\.\/|\/)+/, '')
    for (const pattern of [...CONTAINER_PREFIXES, ...BUILD_PREFIXES]) {
      const next = value.replace(pattern, '')
      if (next !== value) {
        value = next
        changed = true
      }
    }
  }

  return value.replace(/^(?:\.\/|\/)+/, '')
}

function collapseDotSegments(input: string): string {
  const parts = input.split('/')
  const stack: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (stack.length > 0) stack.pop()
      continue
    }
    stack.push(part)
  }
  return stack.join('/')
}

function normalizeCommitFile(file: string): string {
  return collapseDotSegments(
    file
      .trim()
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/|\/)+/, '')
  )
}

function splitExt(path: string): { stem: string; ext: string } {
  const slash = path.lastIndexOf('/')
  const dot = path.lastIndexOf('.')
  if (dot <= slash + 1) return { stem: path, ext: '' }
  return { stem: path.slice(0, dot), ext: path.slice(dot).toLowerCase() }
}

function stripLeadingSrc(path: string): string {
  return path.replace(/^src\//i, '')
}

function toJsTsComparable(path: string): string | null {
  const { stem, ext } = splitExt(path.toLowerCase())
  if (!JS_TS_EXTENSIONS.has(ext)) return null
  return stem
}

function basenameOf(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? path : path.slice(slash + 1)
}

function segmentCount(path: string): number {
  return path ? path.split('/').length : 0
}

function isSuffixMatch(longer: string, shorter: string): boolean {
  if (!longer || !shorter || segmentCount(shorter) < 2) return false
  return longer.endsWith(`/${shorter}`)
}

/**
 * Compares a normalized stack-frame path against a normalized commit file path.
 * Returns the match type and base score, or null if they do not match.
 */
export function matchNormalizedPaths(
  framePath: string,
  commitPath: string
): { matchType: PathMatchType; score: number } | null {
  if (!framePath || !commitPath) return null

  const frameLower = framePath.toLowerCase()
  const commitLower = commitPath.toLowerCase()

  if (frameLower === commitLower) {
    return { matchType: 'exact', score: 40 }
  }

  // Handle compiled output vs src/ TypeScript (e.g. services/checkout/charge.js <-> src/services/checkout/charge.ts).
  const frameNoSrc = stripLeadingSrc(frameLower)
  const commitNoSrc = stripLeadingSrc(commitLower)
  if (frameNoSrc === commitNoSrc) {
    return { matchType: 'compiled_exact', score: 36 }
  }

  const frameJsStem = toJsTsComparable(frameLower)
  const commitJsStem = toJsTsComparable(commitLower)
  if (frameJsStem && commitJsStem) {
    if (
      frameJsStem === commitJsStem ||
      stripLeadingSrc(frameJsStem) === stripLeadingSrc(commitJsStem)
    ) {
      return { matchType: 'compiled_exact', score: 34 }
    }
  }

  // Multi-segment suffix match (handles monorepo prefixes like packages/api/src/...).
  if (isSuffixMatch(commitLower, frameLower) || isSuffixMatch(frameLower, commitLower)) {
    return { matchType: 'suffix', score: 28 }
  }
  if (isSuffixMatch(commitNoSrc, frameNoSrc) || isSuffixMatch(frameNoSrc, commitNoSrc)) {
    return { matchType: 'suffix', score: 26 }
  }
  if (
    frameJsStem &&
    commitJsStem &&
    (isSuffixMatch(commitJsStem, frameJsStem) ||
      isSuffixMatch(frameJsStem, commitJsStem) ||
      isSuffixMatch(stripLeadingSrc(commitJsStem), stripLeadingSrc(frameJsStem)) ||
      isSuffixMatch(stripLeadingSrc(frameJsStem), stripLeadingSrc(commitJsStem)))
  ) {
    return { matchType: 'suffix', score: 24 }
  }

  // Basename fallback for distinctive filenames only (skip index.ts, utils.ts, etc.).
  const frameBase = basenameOf(frameLower)
  const commitBase = basenameOf(commitLower)
  const frameBaseSplit = splitExt(frameBase)
  const commitBaseSplit = splitExt(commitBase)
  const sameExactBase = frameBase === commitBase
  const sameJsTsBase =
    JS_TS_EXTENSIONS.has(frameBaseSplit.ext) &&
    JS_TS_EXTENSIONS.has(commitBaseSplit.ext) &&
    frameBaseSplit.stem === commitBaseSplit.stem

  if (
    (sameExactBase || sameJsTsBase) &&
    frameBaseSplit.stem.length >= 4 &&
    !GENERIC_BASENAMES.has(frameBaseSplit.stem)
  ) {
    return { matchType: 'basename', score: 12 }
  }

  return null
}

function extractNormalizedSha(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (SHA_PATTERN.test(trimmed)) return trimmed.toLowerCase()
  const suffix = trimmed.match(/[@+_-]([0-9a-f]{7,40})$/i)?.[1]
  return suffix ? suffix.toLowerCase() : null
}

function shasMatch(commitSha: string, releaseSha: string | null): boolean {
  if (!releaseSha) return false
  const c = commitSha.trim().toLowerCase()
  if (c.length < 7 || releaseSha.length < 7) return false
  return c.startsWith(releaseSha) || releaseSha.startsWith(c)
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

function recencySignal(
  commitMs: number | null,
  eventMs: number | null,
  hasDirectSignal: boolean
): { delta: number; reason: string | null } {
  if (commitMs === null || eventMs === null) return { delta: 0, reason: null }
  const diffMs = eventMs - commitMs
  const hour = 3_600_000
  const day = 24 * hour

  if (diffMs < -5 * 60_000) {
    return hasDirectSignal
      ? { delta: -15, reason: 'Committed after the error event' }
      : { delta: 0, reason: null }
  }

  if (hasDirectSignal) {
    if (diffMs <= 2 * hour) return { delta: 20, reason: 'Committed within 2h before event' }
    if (diffMs <= day) return { delta: 14, reason: 'Committed within 24h before event' }
    if (diffMs <= 3 * day) return { delta: 8, reason: 'Committed within 3d before event' }
    if (diffMs <= 7 * day) return { delta: 4, reason: 'Committed within 7d before event' }
    return { delta: 0, reason: null }
  }

  // Without a direct file/release match, only surface very recent commits as low-confidence context.
  if (diffMs <= 2 * hour) {
    return { delta: 10, reason: 'Recent commit within 2h before event (no stack-frame overlap)' }
  }
  if (diffMs <= day) {
    return { delta: 6, reason: 'Recent commit within 24h before event (no stack-frame overlap)' }
  }
  return { delta: 0, reason: null }
}

/**
 * Ranks candidate GitHub commits against normalized Sentry stack frames, release SHA, and timing.
 */
export function correlateStackWithCommits(input: CorrelationInput): CorrelationResult {
  const maxCandidates = Math.min(Math.max(1, input.maxCandidates ?? 5), MAX_CANDIDATES)
  const releaseSha = extractNormalizedSha(input.releaseSha)
  const eventMs = parseTimestamp(input.eventTimestamp)

  // Deduplicate normalized frames while preserving in-app priority.
  const frameByKey = new Map<string, { path: string; inApp: boolean }>()
  for (const frame of input.stackFrames) {
    const normalized = normalizeStackPath(frame.filename)
    if (!normalized) continue
    const key = normalized.toLowerCase()
    const inApp = frame.inApp !== false
    const existing = frameByKey.get(key)
    if (!existing || (!existing.inApp && inApp)) {
      frameByKey.set(key, { path: normalized, inApp })
    }
  }
  const normalizedFrames = [...frameByKey.values()]

  const scored: Array<{
    candidate: RankedCommitCandidate
    commitMs: number | null
    order: number
  }> = []

  input.commits.forEach((commit, order) => {
    const sha = commit.sha.trim()
    if (!sha) return
    const shortSha = sha.slice(0, 7)
    const reasons: string[] = []
    let score = 0

    const releaseMatch = shasMatch(sha, releaseSha)
    if (releaseMatch) {
      score += 50
      reasons.push(`Matches event release SHA ${shortSha}`)
    }

    // Match each unique commit file against the best normalized stack frame.
    const seenCommitFiles = new Set<string>()
    const fileHits: Array<{ matched: MatchedFile; points: number }> = []

    for (const rawFile of commit.files ?? []) {
      const commitFile = normalizeCommitFile(rawFile)
      if (!commitFile) continue
      const fileKey = commitFile.toLowerCase()
      if (seenCommitFiles.has(fileKey)) continue
      seenCommitFiles.add(fileKey)

      let best: { matched: MatchedFile; points: number } | null = null
      for (const frame of normalizedFrames) {
        const hit = matchNormalizedPaths(frame.path, commitFile)
        if (!hit) continue
        const points = frame.inApp ? hit.score : Math.round(hit.score * 0.5)
        if (!best || points > best.points) {
          best = {
            matched: {
              commit_file: commitFile,
              frame_file: frame.path,
              match_type: hit.matchType
            },
            points
          }
        }
      }
      if (best) fileHits.push(best)
    }

    fileHits.sort((a, b) => b.points - a.points)
    let fileOverlapScore = 0
    fileHits.forEach((hit, index) => {
      fileOverlapScore += index === 0 ? hit.points : Math.round(hit.points * 0.45)
    })
    fileOverlapScore = Math.min(fileOverlapScore, MAX_FILE_OVERLAP_SCORE)
    score += fileOverlapScore

    if (fileHits.length > 0) {
      const names = fileHits
        .slice(0, 3)
        .map((h) => h.matched.commit_file)
        .join(', ')
      const extra = fileHits.length > 3 ? ` (+${fileHits.length - 3} more)` : ''
      reasons.push(`Touches ${fileHits.length} stack-frame file(s): ${names}${extra}`)
    }

    const hasDirectSignal = releaseMatch || fileHits.length > 0
    const commitMs = parseTimestamp(commit.timestamp)
    const recency = recencySignal(commitMs, eventMs, hasDirectSignal)
    score += recency.delta
    if (recency.reason) reasons.push(recency.reason)

    if (score <= 0) return

    const confidence: CorrelationConfidence =
      score >= 55 && hasDirectSignal ? 'high' : score >= 25 && hasDirectSignal ? 'medium' : 'low'

    scored.push({
      candidate: {
        sha,
        short_sha: shortSha,
        message: commit.message ?? null,
        author: commit.author ?? null,
        timestamp: commit.timestamp ?? null,
        url: commit.url ?? null,
        score,
        confidence,
        release_match: releaseMatch,
        matched_files: fileHits.map((h) => h.matched),
        reasons
      },
      commitMs,
      order
    })
  })

  scored.sort((a, b) => {
    if (b.candidate.score !== a.candidate.score) return b.candidate.score - a.candidate.score
    if (b.candidate.release_match !== a.candidate.release_match) {
      return Number(b.candidate.release_match) - Number(a.candidate.release_match)
    }
    if (b.candidate.matched_files.length !== a.candidate.matched_files.length) {
      return b.candidate.matched_files.length - a.candidate.matched_files.length
    }
    const aMs = a.commitMs ?? Number.NEGATIVE_INFINITY
    const bMs = b.commitMs ?? Number.NEGATIVE_INFINITY
    if (bMs !== aMs) return bMs - aMs
    return a.order - b.order
  })

  const candidates = scored.slice(0, maxCandidates).map((entry) => entry.candidate)
  const top = candidates[0]
  const summary = top
    ? `Top candidate ${top.short_sha} (${top.confidence} confidence, score ${top.score}): ${top.reasons.join('; ')}.`
    : 'No candidate commits matched the stack frames, release SHA, or recent event window.'

  return {
    normalized_frames: normalizedFrames.map((f) => f.path),
    release_sha: releaseSha,
    candidates,
    summary
  }
}

const StackFrameArgSchema = z.object({
  filename: z.string().min(1).max(300).describe('Stack-frame file path from Sentry.'),
  function: z.string().max(120).nullish(),
  line: z.number().int().nullish(),
  in_app: z.boolean().optional()
})

const CommitArgSchema = z.object({
  sha: z
    .string()
    .regex(/^[0-9a-fA-F]{7,40}$/, 'must be a 7-40 character hex commit SHA')
    .describe('Commit SHA.'),
  message: z.string().max(300).nullish(),
  author: z.string().max(100).nullish(),
  timestamp: z.string().max(64).nullish(),
  files: z.array(z.string().min(1).max(300)).max(50).default([]),
  url: z.string().max(300).nullish()
})

/** Deterministic incident analysis tools (local-only, zero network calls). */
export function incidentTools(): AgentTool[] {
  return [
    defineTool({
      name: 'correlate_stack_with_commits',
      description:
        'Deterministically normalize Sentry stack-frame paths (stripping /app/, dist/, webpack, and URL prefixes) and rank candidate GitHub commits by overlapping modified files, release SHA match, and recency relative to the error timestamp. Use this after reading Sentry issue details and recent GitHub commits (with include_files: true) before forming a root-cause hypothesis.',
      inputSchema: z.object({
        stack_frames: z
          .array(StackFrameArgSchema)
          .min(1, 'provide at least one stack frame')
          .max(50)
          .describe('Stack frames from sentry_get_issue_details.'),
        commits: z
          .array(CommitArgSchema)
          .min(1, 'provide at least one candidate commit')
          .max(30)
          .describe('Recent commits (including changed files) from github_list_recent_commits.'),
        release_sha: z
          .string()
          .max(120)
          .nullish()
          .describe('Optional release version or commit SHA from the Sentry event.'),
        event_timestamp: z
          .string()
          .max(64)
          .nullish()
          .describe('Optional ISO-8601 timestamp of the Sentry error event.'),
        max_candidates: z.number().int().min(1).max(MAX_CANDIDATES).default(5)
      }),
      effect: 'read',
      // Pure local transformation over inputs already in the model's context; introduces no new
      // external content, so untrustedSources stays accurate to real outside sources.
      trustedOutput: true,
      networkHosts: [],
      execute: async (input) => {
        const result = correlateStackWithCommits({
          stackFrames: input.stack_frames.map((frame) => ({
            filename: frame.filename,
            function: frame.function,
            line: frame.line,
            inApp: frame.in_app
          })),
          commits: input.commits.map((commit) => ({
            sha: commit.sha,
            message: commit.message,
            author: commit.author,
            timestamp: commit.timestamp,
            files: commit.files,
            url: commit.url
          })),
          releaseSha: input.release_sha,
          eventTimestamp: input.event_timestamp,
          maxCandidates: input.max_candidates
        })
        return result as unknown as JsonValue
      }
    })
  ]
}
