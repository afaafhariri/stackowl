import { incidentTools } from '../incident/correlate'
import type { ToolRegistry } from '../tools'
import { GitHubApi, githubTools } from './github'
import { LinearApi, linearTools } from './linear'
import { SentryApi, sentryTools } from './sentry'
import { SlackApi, slackTools } from './slack'

export { correlateStackWithCommits, incidentTools } from '../incident/correlate'
export {
  GITHUB_ALLOWED_WRITE_REPOS_KEY,
  GITHUB_TOKEN,
  GitHubApi,
  readAllowedWriteRepos,
  validateAllowedWriteRepos
} from './github'
export {
  LINEAR_ALLOWED_WRITE_TEAMS_KEY,
  LINEAR_HOSTS,
  LINEAR_TOKEN,
  LinearApi,
  isLinearTeamAllowed,
  readAllowedLinearTeams,
  validateAllowedLinearTeams
} from './linear'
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
export {
  SLACK_ALLOWED_WRITE_CHANNELS_KEY,
  SLACK_HOSTS,
  SLACK_TOKEN,
  SlackApi,
  isSlackChannelAllowed,
  readAllowedSlackChannels,
  validateAllowedSlackChannels
} from './slack'

/** Registers every tool. Pass fake API clients to point tools at mock servers in tests. */
export function registerTools(
  registry: ToolRegistry,
  github: GitHubApi = new GitHubApi(),
  sentry: SentryApi = new SentryApi(),
  slack: SlackApi = new SlackApi(),
  linear: LinearApi = new LinearApi()
): ToolRegistry {
  return registry.register(
    ...githubTools(github),
    ...sentryTools(sentry),
    ...slackTools(slack),
    ...linearTools(linear),
    ...incidentTools()
  )
}
