import { useCallback, useEffect, useState } from 'react'
import type {
  AgentApi,
  ModelList,
  Provider,
  SecretName,
  SentryConfig,
  Settings,
  TriagePlaybook,
  WatchdogConfig
} from '../../../shared/ipc-contract'

export interface SettingsState {
  settings: Settings | null
  /** Why settings couldn't be loaded (for example an invalid configuration). */
  loadError: string | null
  /** Resolves to an error message, or null on success. The value is never kept or read back. */
  save(name: SecretName, value: string): Promise<string | null>
  remove(name: SecretName): Promise<string | null>
  /** Makes an always-allowed tool ask for approval again. */
  revoke(toolName: string): Promise<string | null>
  /** Loads settings again (runs can change them, e.g. an "Always allow"). */
  refresh(): Promise<void>
  /** Sets the daily token limit; `null` turns it off. */
  setTokenLimit(limit: number | null): Promise<string | null>
  /** Turns PII masking (emails and IP addresses) on or off. */
  setPiiMasking(enabled: boolean): Promise<string | null>
  /** Saves Sentry organization, project, and HTTPS hostname. */
  setSentryConfig(config: SentryConfig): Promise<string | null>
  /** Saves the optional allowlist of `owner/name` repos GitHub write tools may target. */
  setGithubAllowedWriteRepos(repos: string[]): Promise<string | null>
  /** Saves the optional allowlist of Slack channels (`#name` or ID) write tools may target. */
  setSlackAllowedWriteChannels(channels: string[]): Promise<string | null>
  /** Saves the optional allowlist of Linear team keys (e.g. `ENG`, `OPS`) write tools may target. */
  setLinearAllowedWriteTeams(teams: string[]): Promise<string | null>
  /** Saves reusable local triage playbooks. */
  setPlaybooks(playbooks: TriagePlaybook[]): Promise<string | null>
  /** Saves background Sentry watchdog settings. */
  setWatchdogConfig(config: WatchdogConfig): Promise<string | null>
  /** Switches provider and model for the next message. */
  setModel(provider: Provider, modelId: string | null): Promise<string | null>
  /** The models a provider offers to the saved key. */
  listModels(provider: Provider): Promise<ModelList>
}

export function useSettings(agent: AgentApi): SettingsState {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const refresh = useCallback(
    () =>
      agent.settings().then((result) => {
        if (result.ok) {
          setSettings(result.value)
          setLoadError(null)
        } else {
          setLoadError(result.error.message)
        }
      }),
    [agent]
  )

  useEffect(() => {
    void refresh()
  }, [refresh])

  const save = useCallback(
    async (name: SecretName, value: string): Promise<string | null> => {
      const result = await agent.setSecret(name, value)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const remove = useCallback(
    async (name: SecretName): Promise<string | null> => {
      const result = await agent.deleteSecret(name)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const revoke = useCallback(
    async (toolName: string): Promise<string | null> => {
      const result = await agent.revokeAlways(toolName)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setTokenLimit = useCallback(
    async (limit: number | null): Promise<string | null> => {
      const result = await agent.setTokenLimit(limit)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setPiiMasking = useCallback(
    async (enabled: boolean): Promise<string | null> => {
      const result = await agent.setPiiMasking(enabled)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setSentryConfig = useCallback(
    async (config: SentryConfig): Promise<string | null> => {
      const result = await agent.setSentryConfig(config)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setGithubAllowedWriteRepos = useCallback(
    async (repos: string[]): Promise<string | null> => {
      const result = await agent.setGithubAllowedWriteRepos(repos)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setSlackAllowedWriteChannels = useCallback(
    async (channels: string[]): Promise<string | null> => {
      const result = await agent.setSlackAllowedWriteChannels(channels)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setLinearAllowedWriteTeams = useCallback(
    async (teams: string[]): Promise<string | null> => {
      const result = await agent.setLinearAllowedWriteTeams(teams)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setPlaybooks = useCallback(
    async (playbooks: TriagePlaybook[]): Promise<string | null> => {
      const result = await agent.setPlaybooks(playbooks)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setWatchdogConfig = useCallback(
    async (config: WatchdogConfig): Promise<string | null> => {
      const result = await agent.setWatchdogConfig(config)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const setModel = useCallback(
    async (provider: Provider, modelId: string | null): Promise<string | null> => {
      const result = await agent.setModel(provider, modelId)
      await refresh()
      return result.ok ? null : result.error.message
    },
    [agent, refresh]
  )

  const listModels = useCallback(
    async (provider: Provider): Promise<ModelList> => {
      const result = await agent.listModels(provider)
      return result.ok ? result.value : { status: 'error', message: result.error.message }
    },
    [agent]
  )

  return {
    settings,
    loadError,
    save,
    remove,
    revoke,
    refresh,
    setTokenLimit,
    setPiiMasking,
    setSentryConfig,
    setGithubAllowedWriteRepos,
    setSlackAllowedWriteChannels,
    setLinearAllowedWriteTeams,
    setPlaybooks,
    setWatchdogConfig,
    setModel,
    listModels
  }
}
