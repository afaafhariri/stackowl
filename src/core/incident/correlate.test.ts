import { describe, expect, it } from 'vitest'
import { FakeConfirmation, runtime } from '../testing'
import { TaskSafety, ToolInputError, ToolRegistry } from '../tools'
import {
  correlateStackWithCommits,
  incidentTools,
  matchNormalizedPaths,
  normalizeStackPath
} from './correlate'

describe('normalizeStackPath', () => {
  it('strips container, build output, bundler, URL, and line/column prefixes', () => {
    expect(normalizeStackPath('/app/dist/services/checkout/charge.js:142:18')).toBe(
      'services/checkout/charge.js'
    )
    expect(normalizeStackPath('app:///src/services/checkout/charge.ts')).toBe(
      'src/services/checkout/charge.ts'
    )
    expect(normalizeStackPath('webpack-internal:///(app-pages-browser)/./src/cart/pay.tsx')).toBe(
      'src/cart/pay.tsx'
    )
    expect(normalizeStackPath('webpack://checkout-web/./src/cart/pay.ts?v=42#L9')).toBe(
      'src/cart/pay.ts'
    )
    expect(normalizeStackPath('file:///usr/src/app/build/workers/billing.mjs:29')).toBe(
      'workers/billing.mjs'
    )
    expect(normalizeStackPath('/home/runner/work/acme/shop/packages/api/src/orders.ts')).toBe(
      'packages/api/src/orders.ts'
    )
    expect(normalizeStackPath('/var/task/.next/server/app/api/checkout/route.js')).toBe(
      'api/checkout/route.js'
    )
    expect(normalizeStackPath('https://cdn.acme.test/assets/checkout/widget.js?h=99')).toBe(
      'assets/checkout/widget.js'
    )
    expect(normalizeStackPath('C:\\app\\src\\checkout\\retry.ts')).toBe('src/checkout/retry.ts')
  })

  it('ignores unknown, anonymous, and runtime-internal frames', () => {
    expect(normalizeStackPath('')).toBe('')
    expect(normalizeStackPath('<unknown>')).toBe('')
    expect(normalizeStackPath('<anonymous>')).toBe('')
    expect(normalizeStackPath('node:internal/process/task_queues')).toBe('')
    expect(normalizeStackPath('internal/modules/cjs/loader.js')).toBe('')
  })
})

describe('matchNormalizedPaths', () => {
  it('matches exact, compiled JS/TS, monorepo suffix, and distinctive basenames', () => {
    expect(
      matchNormalizedPaths('src/services/checkout/charge.ts', 'src/services/checkout/charge.ts')
    ).toEqual({ matchType: 'exact', score: 40 })

    expect(
      matchNormalizedPaths('services/checkout/charge.js', 'src/services/checkout/charge.ts')
    ).toEqual({ matchType: 'compiled_exact', score: 34 })

    expect(
      matchNormalizedPaths('checkout/charge.ts', 'packages/api/src/checkout/charge.ts')
    ).toEqual({ matchType: 'suffix', score: 28 })

    expect(matchNormalizedPaths('legacy/chargeCustomer.ts', 'src/chargeCustomer.ts')).toEqual({
      matchType: 'basename',
      score: 12
    })
  })

  it('does not false-match generic filenames like index.ts or utils.ts by basename alone', () => {
    expect(matchNormalizedPaths('billing/index.ts', 'auth/index.ts')).toBeNull()
    expect(matchNormalizedPaths('checkout/utils.js', 'payments/utils.ts')).toBeNull()
    expect(matchNormalizedPaths('a/foo.ts', 'b/bar.ts')).toBeNull()
  })
})

describe('correlateStackWithCommits', () => {
  it('ranks the commit matching compiled stack frames, release SHA, and recency first', () => {
    const result = correlateStackWithCommits({
      releaseSha: 'checkout-api@e4f9a21b8c7d',
      eventTimestamp: '2026-12-01T14:30:00Z',
      stackFrames: [
        { filename: '/app/dist/services/checkout/retry.js', inApp: true },
        { filename: '/app/dist/services/checkout/charge.js:142:13', inApp: true },
        { filename: 'node:internal/timers', inApp: false }
      ],
      commits: [
        {
          sha: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          message: 'docs: update runbook',
          author: 'bob',
          timestamp: '2026-12-01T14:25:00Z',
          files: ['docs/runbook.md']
        },
        {
          sha: 'e4f9a21b8c7d3f10a9e2b4c5d6f7a8b9c0d1e2f3',
          message: 'refactor(checkout): attach idempotency key on payment retry',
          author: 'maya',
          timestamp: '2026-12-01T13:55:00Z',
          files: ['src/services/checkout/charge.ts', 'src/services/checkout/retry.ts']
        },
        {
          sha: '2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          message: 'chore(checkout): tweak retry logging',
          author: 'dan',
          timestamp: '2026-11-25T10:00:00Z',
          files: ['src/services/checkout/retry.ts']
        }
      ]
    })

    expect(result.normalized_frames).toEqual([
      'services/checkout/retry.js',
      'services/checkout/charge.js'
    ])
    expect(result.release_sha).toBe('e4f9a21b8c7d')
    expect(result.candidates).toHaveLength(3)

    const top = result.candidates[0]
    expect(top.short_sha).toBe('e4f9a21')
    expect(top.confidence).toBe('high')
    expect(top.release_match).toBe(true)
    expect(top.matched_files).toHaveLength(2)
    expect(top.matched_files.map((m) => m.match_type)).toEqual(['compiled_exact', 'compiled_exact'])
    expect(top.score).toBeGreaterThan(result.candidates[1].score)
    expect(result.summary).toContain('e4f9a21')

    // Older single-file match ranks second (medium confidence); recency-only docs commit is low.
    expect(result.candidates[1].short_sha).toBe('2222222')
    expect(result.candidates[1].confidence).toBe('medium')
    expect(result.candidates[2].short_sha).toBe('1111111')
    expect(result.candidates[2].confidence).toBe('low')
  })

  it('penalizes commits made after the error event', () => {
    const result = correlateStackWithCommits({
      eventTimestamp: '2026-12-01T12:00:00Z',
      stackFrames: [{ filename: 'src/billing/invoice.ts', inApp: true }],
      commits: [
        {
          sha: 'aaaaaaa111111111111111111111111111111111',
          message: 'fix: hotfix after outage',
          timestamp: '2026-12-01T12:45:00Z',
          files: ['src/billing/invoice.ts']
        },
        {
          sha: 'bbbbbbb222222222222222222222222222222222',
          message: 'feat: change invoice totals',
          timestamp: '2026-12-01T11:30:00Z',
          files: ['src/billing/invoice.ts']
        }
      ]
    })

    expect(result.candidates[0].short_sha).toBe('bbbbbbb')
    expect(result.candidates[1].short_sha).toBe('aaaaaaa')
    expect(result.candidates[1].reasons).toContain('Committed after the error event')
    expect(result.candidates[0].score).toBeGreaterThan(result.candidates[1].score)
  })

  it('weights in-app frames higher than non-in-app frames and caps candidates', () => {
    const result = correlateStackWithCommits({
      maxCandidates: 1,
      stackFrames: [
        { filename: 'src/app/handler.ts', inApp: true },
        { filename: 'vendor/sdk/wrapper.ts', inApp: false }
      ],
      commits: [
        {
          sha: 'ccccccc111111111111111111111111111111111',
          files: ['vendor/sdk/wrapper.ts']
        },
        {
          sha: 'ddddddd222222222222222222222222222222222',
          files: ['src/app/handler.ts']
        }
      ]
    })

    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0].short_sha).toBe('ddddddd')
  })

  it('returns an empty candidate list with a clear summary when nothing matches', () => {
    const result = correlateStackWithCommits({
      eventTimestamp: '2026-12-01T12:00:00Z',
      stackFrames: [{ filename: 'src/checkout/charge.ts', inApp: true }],
      commits: [
        {
          sha: 'eeeeeee111111111111111111111111111111111',
          timestamp: '2026-11-01T00:00:00Z',
          files: ['README.md']
        }
      ]
    })

    expect(result.candidates).toEqual([])
    expect(result.summary).toContain('No candidate commits matched')
  })
})

describe('correlate_stack_with_commits tool', () => {
  it('runs deterministically through ToolRegistry without tainting clean tasks', async () => {
    const registry = new ToolRegistry().register(...incidentTools())
    const spec = registry.specs().find((s) => s.name === 'correlate_stack_with_commits')
    expect(spec).toMatchObject({ effect: 'read', networkHosts: [] })

    const task = new TaskSafety()
    const result = (await registry.call(
      'correlate_stack_with_commits',
      {
        stack_frames: [{ filename: '/app/dist/checkout/charge.js', in_app: true }],
        commits: [
          {
            sha: 'e4f9a21b8c7d',
            message: 'refactor checkout',
            files: ['src/checkout/charge.ts']
          }
        ],
        release_sha: 'e4f9a21b8c7d'
      },
      'tc-1',
      { ...runtime(new FakeConfirmation()), task }
    )) as { candidates: Array<{ short_sha: string; confidence: string }> }

    expect(result.candidates[0]).toMatchObject({ short_sha: 'e4f9a21', confidence: 'high' })
    expect(task.tainted).toBe(false)
  })

  it('rejects invalid SHAs or empty inputs via zod validation', async () => {
    const registry = new ToolRegistry().register(...incidentTools())
    await expect(
      registry.call(
        'correlate_stack_with_commits',
        { stack_frames: [], commits: [] },
        'tc-bad',
        runtime(new FakeConfirmation())
      )
    ).rejects.toThrow(ToolInputError)
  })
})
