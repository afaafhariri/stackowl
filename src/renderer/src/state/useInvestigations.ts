import { useCallback, useEffect, useState } from 'react'
import type { AgentApi, InvestigationSummary } from '../../../shared/ipc-contract'

export interface InvestigationsState {
  items: InvestigationSummary[]
  refresh: () => Promise<void>
  remove: (id: string) => Promise<boolean>
}

/** Saved investigations list for the switcher, refreshed on mount and after completed runs. */
export function useInvestigations(agent: AgentApi): InvestigationsState {
  const [items, setItems] = useState<InvestigationSummary[]>([])

  const refresh = useCallback(async () => {
    const result = await agent.listInvestigations()
    if (result.ok) setItems(result.value)
  }, [agent])

  useEffect(() => {
    let active = true
    void agent.listInvestigations().then((result) => {
      if (active && result.ok) setItems(result.value)
    })
    return () => {
      active = false
    }
  }, [agent])

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await agent.deleteInvestigation(id)
      if (!result.ok) return false
      setItems((prev) => prev.filter((item) => item.id !== id))
      return true
    },
    [agent]
  )

  return { items, refresh, remove }
}
