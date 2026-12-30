/**
 * Hides secrets (always) and optionally PII (emails, IP addresses) from the model.
 * Saved keys and tokens, and anything shaped like a credential or production secret, are
 * replaced with a label such as `[hidden: GitHub token]` before user messages and tool results
 * reach the model or conversation history.
 */
import { isIPv6 } from 'node:net'
import type { JsonValue } from '../json'
import type { SecretStore } from '../ports'

export interface KnownSecret {
  /** Shown to the user, e.g. "GitHub token". Never the value. */
  label: string
  key: string
}

export interface RedactorOptions {
  /** When true, also masks emails and IP addresses found in messages and logs. */
  maskPii?: boolean
}

interface PatternRule {
  label: string
  pattern: RegExp
  /** Optional custom replacement; return `null` to skip a match without recording it. */
  replace?: (match: string, ...groups: string[]) => string | null
}

/** Always-on credential and production log secret patterns. Order matters (most specific first). */
const SECRET_PATTERNS: ReadonlyArray<PatternRule> = [
  {
    label: 'private key',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
  },
  {
    label: 'database URL',
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s"'<>:@/]*:[^\s"'<>@/]+@[^\s"'<>]+/gi
  },
  {
    label: 'Sentry DSN',
    pattern: /\bhttps?:\/\/[a-f0-9]{16,}(?::[a-f0-9]{16,})?@[^\s"'<>/]+\/\d+\b/gi
  },
  { label: 'Sentry token', pattern: /\bsntry[sua]_[A-Za-z0-9_=-]{20,}\b/g },
  {
    label: 'GitHub token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g
  },
  { label: 'Anthropic API key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { label: 'OpenAI API key', pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g },
  { label: 'Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { label: 'AWS access key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { label: 'Slack token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { label: 'Linear API key', pattern: /\blin_api_[A-Za-z0-9]{20,}\b/g },
  {
    label: 'JWT',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g
  },
  {
    label: 'auth token',
    pattern:
      /\b(Bearer)\s+((?=[A-Za-z0-9._~+/=-]*[0-9._+/=-])[A-Za-z0-9._~+/=-]{12,}|[A-Za-z0-9._~+/=-]{24,})/gi,
    replace: (_match, scheme) => `${scheme} [hidden: auth token]`
  },
  {
    label: 'auth token',
    pattern: /\b(Authorization\s*[:=]\s*Basic)\s+([A-Za-z0-9+/]{8,}={0,2})/gi,
    replace: (_match, prefix) => `${prefix} [hidden: auth token]`
  },
  {
    label: 'session cookie',
    pattern:
      /\b((?:session(?:_?id)?|connect\.sid|JSESSIONID|PHPSESSID|csrftoken|csrf_token|_session|sid|auth_token)\s*=\s*)([^\s;,"']{12,})/gi,
    replace: (_match, prefix) => `${prefix}[hidden: session cookie]`
  }
]

/** Toggleable PII patterns (emails and IP addresses). */
const PII_PATTERNS: ReadonlyArray<PatternRule> = [
  {
    label: 'email address',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
  },
  {
    label: 'IP address',
    // Validate IPv6 candidates with node:net so timestamps (12:34:56) and code colons are ignored.
    pattern: /(?<![A-Za-z0-9._:-])[0-9a-fA-F:]{2,}(?:\d+\.\d+\.\d+\.\d+)?(?![A-Za-z0-9._:-])/g,
    replace: (match) => {
      if (!match.includes(':') || !isIPv6(match)) return null
      if (match !== '::1' && match.replace(/:/g, '').length < 5) return null
      return '[hidden: IP address]'
    }
  },
  {
    label: 'IP address',
    pattern:
      /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w.])/g
  }
]

/** Saved values shorter than this aren't matched, so a tiny test value can't eat normal text. */
const MIN_KNOWN_LENGTH = 8

export class Redactor {
  private constructor(
    private readonly known: ReadonlyArray<{ label: string; value: string }>,
    private readonly maskPii: boolean
  ) {}

  /** Reads the saved secrets once; build a new one per run so changed keys are picked up. */
  static async fromStore(
    secrets: SecretStore,
    known: KnownSecret[],
    options: RedactorOptions = {}
  ): Promise<Redactor> {
    const values: Array<{ label: string; value: string }> = []
    for (const { label, key } of known) {
      const value = await secrets.get(key)
      if (value && value.length >= MIN_KNOWN_LENGTH) values.push({ label, value })
    }
    // Longest first, so a value that contains another is replaced whole.
    values.sort((a, b) => b.value.length - a.value.length)
    return new Redactor(values, options.maskPii ?? false)
  }

  /** Only pattern matching; for tests and hosts without a secret store. */
  static patternsOnly(options: RedactorOptions = {}): Redactor {
    return new Redactor([], options.maskPii ?? false)
  }

  /** Returns the text with secrets (and optionally PII) replaced, and the labels hidden. */
  text(input: string): { text: string; hidden: string[] } {
    const hidden = new Set<string>()
    let text = input
    for (const { label, value } of this.known) {
      if (text.includes(value)) {
        text = text.split(value).join(`[hidden: ${label}]`)
        hidden.add(label)
      }
    }
    const rules = this.maskPii ? [...SECRET_PATTERNS, ...PII_PATTERNS] : SECRET_PATTERNS
    for (const rule of rules) {
      text = text.replace(rule.pattern, (match, ...args: unknown[]) => {
        if (rule.replace) {
          const offsetIndex = args.findIndex((a) => typeof a === 'number')
          const groups = (offsetIndex === -1 ? [] : args.slice(0, offsetIndex)) as string[]
          const replaced = rule.replace(match, ...groups)
          if (replaced === null) return match
          hidden.add(rule.label)
          return replaced
        }
        hidden.add(rule.label)
        return `[hidden: ${rule.label}]`
      })
    }
    return { text, hidden: [...hidden] }
  }

  /** The same for every string (keys included) in a JSON value. */
  json(input: JsonValue): { value: JsonValue; hidden: string[] } {
    const hidden = new Set<string>()
    const walk = (value: JsonValue): JsonValue => {
      if (typeof value === 'string') {
        const result = this.text(value)
        result.hidden.forEach((label) => hidden.add(label))
        return result.text
      }
      if (Array.isArray(value)) return value.map(walk)
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => [walk(key) as string, walk(item)])
        )
      }
      return value
    }
    return { value: walk(input), hidden: [...hidden] }
  }
}
