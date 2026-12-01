import { describe, expect, it } from 'vitest'
import { MemorySecretStore } from '../ports'
import { Redactor } from './redact'

const GH = `ghp_${'a1B2'.repeat(9)}`
const ANT = `sk-ant-api03-${'x'.repeat(40)}`

async function redactor(): Promise<Redactor> {
  const secrets = new MemorySecretStore()
  await secrets.set('github_token', 'my-custom-token-value')
  await secrets.set('short', 'abc')
  return Redactor.fromStore(secrets, [
    { label: 'GitHub token', key: 'github_token' },
    { label: 'Short', key: 'short' },
    { label: 'Missing', key: 'missing' }
  ])
}

describe('Redactor', () => {
  it('hides saved secrets wherever they appear, and nothing else', async () => {
    const r = await redactor()
    expect(r.text('use my-custom-token-value twice: my-custom-token-value')).toEqual({
      text: 'use [hidden: GitHub token] twice: [hidden: GitHub token]',
      hidden: ['GitHub token']
    })
    // Values too short to match safely are left alone; ordinary text is untouched.
    expect(r.text('abc is fine, as is a normal sentence about sk-rockets')).toEqual({
      text: 'abc is fine, as is a normal sentence about sk-rockets',
      hidden: []
    })
  })

  it('hides credential-shaped strings that were never saved', () => {
    const r = Redactor.patternsOnly()
    const input = [
      `gh: ${GH}`,
      `claude: ${ANT}`,
      `google: AIza${'b'.repeat(35)}`,
      'aws: AKIAABCDEFGHIJKLMNOP',
      'slack: xoxb-1234567890-abcdef',
      '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\ndef\n-----END OPENSSH PRIVATE KEY-----'
    ].join('\n')
    const { text, hidden } = r.text(input)
    expect(text).not.toMatch(/ghp_|sk-ant-|AIza|AKIA|xoxb-|abc\ndef/)
    expect(hidden.sort()).toEqual(
      [
        'AWS access key',
        'Anthropic API key',
        'GitHub token',
        'Google API key',
        'Slack token',
        'private key'
      ].sort()
    )
    // An Anthropic key isn't also reported as an OpenAI key.
    expect(text).toContain('claude: [hidden: Anthropic API key]')
  })

  it('hides production log secrets (JWT, Bearer/Basic, DB URLs, Sentry, cookies) without false positives', () => {
    const r = Redactor.patternsOnly()
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
    const sentryToken = `sntrys_${'aB12'.repeat(8)}`
    const input = [
      `Authorization: Bearer ${jwt}`,
      'Authorization: Bearer tok_live_9876543210abcdef',
      'Authorization: Basic dXNlcjpwYXNzMTIz',
      'db=postgres://app_user:s3cr3tPass@db.prod.internal:5432/checkout',
      'cache=redis://:r3d1sSecret@cache.internal:6379/0',
      'dsn=https://a1b2c3d4e5f60718293a4b5c6d7e8f90@o12345.ingest.sentry.io/987654',
      `sentry_auth=${sentryToken}`,
      'Cookie: theme=dark; session_id=abc123def456ghi789; connect.sid=s%3Axyz9876543210; lang=en'
    ].join('\n')
    const { text, hidden } = r.text(input)
    expect(text).not.toMatch(
      /SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c|tok_live_9876543210abcdef|dXNlcjpwYXNzMTIz|s3cr3tPass|r3d1sSecret|a1b2c3d4e5f60718293a4b5c6d7e8f90|sntrys_|abc123def456ghi789|xyz9876543210/
    )
    expect(text).toContain('Authorization: Bearer [hidden: JWT]')
    expect(text).toContain('Authorization: Bearer [hidden: auth token]')
    expect(text).toContain('Authorization: Basic [hidden: auth token]')
    expect(text).toContain('db=[hidden: database URL]')
    expect(text).toContain('cache=[hidden: database URL]')
    expect(text).toContain('dsn=[hidden: Sentry DSN]')
    expect(text).toContain('sentry_auth=[hidden: Sentry token]')
    expect(text).toContain(
      'Cookie: theme=dark; session_id=[hidden: session cookie]; connect.sid=[hidden: session cookie]; lang=en'
    )
    expect(hidden.sort()).toEqual(
      ['JWT', 'Sentry DSN', 'Sentry token', 'auth token', 'database URL', 'session cookie'].sort()
    )

    // Normal prose and passwordless URLs are left untouched.
    const benign =
      'Basic configuration check for Bearer token handling at postgres://localhost:5432/dev'
    expect(r.text(benign)).toEqual({ text: benign, hidden: [] })
  })

  it('masks PII (emails and IPv4/IPv6) only when maskPii is enabled, without eating timestamps or versions', () => {
    const sample = [
      'User alice.smith+ops@acme.io hit 500 from 203.0.113.42 (via 2001:db8::1 and ::ffff:192.0.2.128 and ::1)',
      'at 12:34:56 on release v1.2.3.4 in std::bad_alloc (foo::bar)'
    ].join(' ')

    // Off: PII stays visible.
    const off = Redactor.patternsOnly({ maskPii: false })
    expect(off.text(sample)).toEqual({ text: sample, hidden: [] })

    // On: emails and IPs are masked; timestamps, version numbers and code colons stay intact.
    const on = Redactor.patternsOnly({ maskPii: true })
    const result = on.text(sample)
    expect(result.hidden.sort()).toEqual(['IP address', 'email address'])
    expect(result.text).toBe(
      'User [hidden: email address] hit 500 from [hidden: IP address] (via [hidden: IP address] and [hidden: IP address] and [hidden: IP address]) at 12:34:56 on release v1.2.3.4 in std::bad_alloc (foo::bar)'
    )
  })

  it('walks JSON values and keys', async () => {
    const r = await redactor()
    const { value, hidden } = r.json({
      items: [{ title: `token ${GH}`, n: 1, ok: true, none: null }],
      [`key-my-custom-token-value`]: 'x'
    })
    expect(value).toEqual({
      items: [{ title: 'token [hidden: GitHub token]', n: 1, ok: true, none: null }],
      'key-[hidden: GitHub token]': 'x'
    })
    expect(hidden).toEqual(['GitHub token'])
  })
})
