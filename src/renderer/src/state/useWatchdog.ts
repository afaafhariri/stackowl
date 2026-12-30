import { useCallback, useEffect, useState } from 'react'
import { initialWatchdogStatus } from '../../../core/watchdog'
import type { AgentApi, WatchdogStatus } from '../../../shared/ipc-contract'

export interface WatchdogState {
  status: WatchdogStatus
  checking: boolean
  checkNow(): Promise<void>
  markRead(issueId?: string): Promise<void>
}

export function useWatchdog(agent: AgentApi): WatchdogState {
  const [status, setStatus] = useState<WatchdogStatus>(() => initialWatchdogStatus(false))
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    let active = true
    void agent.watchdogStatus().then((result) => {
      if (active && result.ok) setStatus(result.value)
    })
    const unsubscribe = agent.onWatchdogStatus?.((next) => {
      if (active) setStatus(next)
    })
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [agent])

  const checkNow = useCallback(async () => {
    setChecking(true)
    try {
      const result = await agent.checkWatchdogNow()
      if (result.ok) setStatus(result.value)
    } finally {
      setChecking(false)
    }
  }, [agent])

  const markRead = useCallback(
    async (issueId?: string) => {
      const result = await agent.markWatchdogRead(issueId)
      if (result.ok) setStatus(result.value)
    },
    [agent]
  )

  return { status, checking, checkNow, markRead }
}
