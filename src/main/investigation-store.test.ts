import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { InvestigationRecord } from '../core/ports'
import { JsonInvestigationStore } from './investigation-store'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function makeDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'stackowl-inv-'))
  dirs.push(dir)
  return join(dir, 'investigations')
}

function sample(overrides: Partial<InvestigationRecord> = {}): InvestigationRecord {
  return {
    id: 'inv-1',
    title: 'Investigate CHECKOUT-412',
    createdAt: '2026-12-01T14:00:00.000Z',
    updatedAt: '2026-12-01T14:05:00.000Z',
    sentryIssue: 'CHECKOUT-412',
    repo: 'acme-shop/checkout-api',
    model: 'Offline demo',
    redactedCount: 2,
    redactedLabels: ['auth token', 'database URL'],
    untrustedSources: ['sentry_get_issue_details'],
    messageCount: 2,
    messages: [
      { role: 'user', content: 'Investigate CHECKOUT-412' },
      { role: 'assistant', content: [{ type: 'text', text: 'Found root cause in charge.ts.' }] }
    ],
    ...overrides
  }
}

describe('JsonInvestigationStore', () => {
  it('saves, loads, lists newest first, and persists across store instances', async () => {
    const dir = await makeDir()
    const store = new JsonInvestigationStore(dir)

    await store.save(sample({ id: 'inv-older', updatedAt: '2026-12-01T13:00:00.000Z' }))
    await store.save(sample({ id: 'inv-newer', updatedAt: '2026-12-01T15:00:00.000Z' }))

    const reopened = new JsonInvestigationStore(dir)
    const listed = await reopened.list()
    expect(listed.map((i) => i.id)).toEqual(['inv-newer', 'inv-older'])
    expect(listed[0]?.sentryIssue).toBe('CHECKOUT-412')
    expect(listed[0]?.redactedCount).toBe(2)

    const loaded = await reopened.get('inv-older')
    expect(loaded).toEqual(sample({ id: 'inv-older', updatedAt: '2026-12-01T13:00:00.000Z' }))

    // Respects limit
    expect((await reopened.list(1)).map((i) => i.id)).toEqual(['inv-newer'])
  })

  it('writes files atomically with owner-only 0600 permissions on POSIX and leaves no .tmp files', async () => {
    const dir = await makeDir()
    const store = new JsonInvestigationStore(dir)
    await store.save(sample({ id: 'inv-perm' }))

    const files = await readdir(dir)
    expect(files).toEqual(['inv-perm.json'])

    if (process.platform !== 'win32') {
      const info = await stat(join(dir, 'inv-perm.json'))
      expect(info.mode & 0o777).toBe(0o600)
    }
  })

  it('serialises rapid concurrent saves without corrupting JSON', async () => {
    const dir = await makeDir()
    const store = new JsonInvestigationStore(dir)
    await Promise.all([
      store.save(sample({ id: 'inv-race', title: 'v1', updatedAt: '2026-12-01T14:01:00.000Z' })),
      store.save(sample({ id: 'inv-race', title: 'v2', updatedAt: '2026-12-01T14:02:00.000Z' })),
      store.save(sample({ id: 'inv-race', title: 'v3', updatedAt: '2026-12-01T14:03:00.000Z' }))
    ])
    const loaded = await store.get('inv-race')
    expect(loaded?.title).toBe('v3')
  })

  it('deletes investigations and treats missing deletes as a no-op', async () => {
    const dir = await makeDir()
    const store = new JsonInvestigationStore(dir)
    await store.save(sample({ id: 'inv-del' }))
    await store.delete('inv-del')
    await store.delete('does-not-exist')
    expect(await store.get('inv-del')).toBeUndefined()
    expect(await store.list()).toEqual([])
  })

  it('ignores corrupt JSON, mismatched IDs, and stray files in the storage directory', async () => {
    const dir = await makeDir()
    const store = new JsonInvestigationStore(dir)
    await store.save(sample({ id: 'inv-good' }))
    await writeFile(join(dir, 'corrupt.json'), '{not valid json')
    await writeFile(join(dir, 'wrong-id.json'), JSON.stringify(sample({ id: 'other-id' })))
    await writeFile(join(dir, 'leftover.json.tmp'), '{}')
    await writeFile(join(dir, 'README.txt'), 'ignore me')

    const listed = await store.list()
    expect(listed.map((i) => i.id)).toEqual(['inv-good'])
    expect(await store.get('corrupt')).toBeUndefined()
    expect(await store.get('wrong-id')).toBeUndefined()
  })

  it('rejects path-traversal or invalid investigation IDs', async () => {
    const dir = await makeDir()
    const store = new JsonInvestigationStore(dir)

    await expect(store.save(sample({ id: '../escape' }))).rejects.toThrow(
      /Invalid investigation id/
    )
    await expect(store.save(sample({ id: 'a/b' }))).rejects.toThrow(/Invalid investigation id/)
    expect(await store.get('../escape')).toBeUndefined()
    expect(await store.get('foo.bar')).toBeUndefined()
  })
})
