import { describe, expect, it } from 'vitest'
import type { IncidentSummary } from './integrations/sentry'
import {
  PLAYBOOKS_KEY,
  applyPlaybookToIncident,
  defaultPlaybooks,
  readPlaybooks,
  serializePlaybooks,
  validatePlaybooks
} from './playbooks'
import { MemoryPreferenceStore } from './ports'

const sampleIssue: IncidentSummary = {
  id: '904218',
  shortId: 'CHECKOUT-412',
  title: "TypeError: Cannot read properties of undefined (reading 'idempotencyKey')",
  culprit: 'chargeCustomer (/app/dist/services/checkout/charge.js)',
  level: 'fatal',
  status: 'unresolved',
  count: 1482,
  userCount: 319,
  firstSeen: '2026-12-01T13:58:04Z',
  lastSeen: '2026-12-01T14:28:12Z',
  project: 'checkout-api',
  assignedTo: null,
  permalink: 'https://sentry.io/organizations/acme-shop/issues/904218/',
  unhandled: true,
  errorType: 'TypeError'
}

describe('triage playbooks', () => {
  it('returns built-in defaults when nothing is saved in preferences', async () => {
    const store = new MemoryPreferenceStore()
    const playbooks = await readPlaybooks(store)
    expect(playbooks).toHaveLength(defaultPlaybooks().length)
    expect(playbooks[0]?.id).toBe('post-deploy-rollback')
  })

  it('validates, serializes, and reads back custom playbooks', async () => {
    const store = new MemoryPreferenceStore()
    const custom = [
      {
        id: 'db-pool-exhaustion',
        name: 'DB pool exhaustion',
        description: 'Check connection leaks and slow queries',
        tag: 'Database',
        prompt: 'Check Sentry for DB pool exhaustion errors and inspect recent migrations.'
      }
    ]
    const parsed = validatePlaybooks(custom)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    await store.set(PLAYBOOKS_KEY, serializePlaybooks(parsed.value))
    const loaded = await readPlaybooks(store)
    expect(loaded).toEqual(custom)
  })

  it('rejects duplicate IDs and invalid playbook shapes', () => {
    const dup = validatePlaybooks([
      { id: 'same', name: 'A', description: '', tag: 'Runbook', prompt: 'Do A' },
      { id: 'same', name: 'B', description: '', tag: 'Runbook', prompt: 'Do B' }
    ])
    expect(dup.ok).toBe(false)

    const emptyPrompt = validatePlaybooks([
      { id: 'valid-id', name: 'A', description: '', tag: 'Runbook', prompt: '   ' }
    ])
    expect(emptyPrompt.ok).toBe(false)
  })

  it('applies playbooks to incidents using placeholders or automatic context prefix', () => {
    const plain = applyPlaybookToIncident(
      {
        id: 'rollback',
        name: 'Rollback check',
        description: '',
        tag: 'Deploy',
        prompt: 'Verify whether we should roll back.'
      },
      sampleIssue,
      'acme-shop',
      'checkout-api'
    )
    expect(plain).toContain('Playbook "Rollback check"')
    expect(plain).toContain('CHECKOUT-412 (ID 904218)')
    expect(plain).toContain('acme-shop/checkout-api')
    expect(plain).toContain('Verify whether we should roll back.')

    const templated = applyPlaybookToIncident(
      {
        id: 'templated',
        name: 'Custom template',
        description: '',
        tag: 'Custom',
        prompt: 'Inspect {{issue}} in {{project}} at {{culprit}} ({{title}}).'
      },
      sampleIssue,
      'acme-shop',
      null
    )
    expect(templated).toBe(
      `Inspect CHECKOUT-412 (ID 904218) in acme-shop/checkout-api at chargeCustomer (/app/dist/services/checkout/charge.js) (${sampleIssue.title}).`
    )
  })
})
