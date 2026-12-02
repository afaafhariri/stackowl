import { incidentTools } from '../incident/correlate'
import type { ToolRegistry } from '../tools'
import { GitHubApi, githubTools } from './github'
import { SentryApi, sentryTools } from './sentry'

export { correlateStackWithCommits, incidentTools } from '../incident/correlate'
export {
  GITHUB_ALLOWED_WRITE_REPOS_KEY,
  GITHUB_TOKEN,
  GitHubApi,
  readAllowedWriteRepos,
  validateAllowedWriteRepos
} from './github'
export {
  DEFAULT_SENTRY_HOST,
  SENTRY_CONFIG_KEY,
  SENTRY_DEFAULT_HOSTS,
  SENTRY_TOKEN,
  SentryApi,
  readSentryConfig,
  validateSentryConfig,
  type SentryConfig
} from './sentry'

/** Registers every tool. Pass `github` or `sentry` to point tools at fake servers in tests. */
export function registerTools(
  registry: ToolRegistry,
  github: GitHubApi = new GitHubApi(),
  sentry: SentryApi = new SentryApi()
): ToolRegistry {
  return registry.register(...githubTools(github), ...sentryTools(sentry), ...incidentTools())
}
