import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  Channels,
  type ActivityEntry,
  type AgentApi,
  type RunEventParams,
  type WatchdogStatus
} from '../shared/ipc-contract'

// The renderer gets exactly one global, `window.agent`. Nothing else from Node or Electron.
const agent: AgentApi = {
  info: () => ipcRenderer.invoke(Channels.info),
  settings: () => ipcRenderer.invoke(Channels.settings),
  setSecret: (name, value) => ipcRenderer.invoke(Channels.setSecret, { name, value }),
  deleteSecret: (name) => ipcRenderer.invoke(Channels.deleteSecret, { name }),
  startRun: (conversationId, text) =>
    ipcRenderer.invoke(Channels.startRun, { conversationId, text }),
  cancelRun: (runId) => ipcRenderer.invoke(Channels.cancelRun, { runId }),
  respond: (runId, toolCallId, decision) =>
    ipcRenderer.invoke(Channels.respond, { runId, toolCallId, decision }),
  revokeAlways: (toolName) => ipcRenderer.invoke(Channels.revokeAlways, { toolName }),
  setTokenLimit: (limit) => ipcRenderer.invoke(Channels.setTokenLimit, { limit }),
  setPiiMasking: (enabled) => ipcRenderer.invoke(Channels.setPiiMasking, { enabled }),
  setSentryConfig: (config) => ipcRenderer.invoke(Channels.setSentryConfig, config),
  setGithubAllowedWriteRepos: (repos) =>
    ipcRenderer.invoke(Channels.setGithubAllowedWriteRepos, { repos }),
  setSlackAllowedWriteChannels: (channels) =>
    ipcRenderer.invoke(Channels.setSlackAllowedWriteChannels, { channels }),
  setLinearAllowedWriteTeams: (teams) =>
    ipcRenderer.invoke(Channels.setLinearAllowedWriteTeams, { teams }),
  setPlaybooks: (playbooks) => ipcRenderer.invoke(Channels.setPlaybooks, { playbooks }),
  setWatchdogConfig: (config) => ipcRenderer.invoke(Channels.setWatchdogConfig, config),
  watchdogStatus: () => ipcRenderer.invoke(Channels.watchdogStatus),
  checkWatchdogNow: () => ipcRenderer.invoke(Channels.checkWatchdogNow),
  markWatchdogRead: (issueId) =>
    ipcRenderer.invoke(Channels.markWatchdogRead, issueId ? { issueId } : undefined),
  listIncidents: (options) => ipcRenderer.invoke(Channels.listIncidents, options),
  listInvestigations: (limit) =>
    ipcRenderer.invoke(Channels.listInvestigations, limit === undefined ? undefined : { limit }),
  getInvestigation: (id) => ipcRenderer.invoke(Channels.getInvestigation, { id }),
  deleteInvestigation: (id) => ipcRenderer.invoke(Channels.deleteInvestigation, { id }),
  exportPostmortem: (conversationId, mode) =>
    ipcRenderer.invoke(Channels.exportPostmortem, {
      conversationId,
      ...(mode ? { mode } : {})
    }),
  activity: () => ipcRenderer.invoke(Channels.activity),
  setModel: (provider, modelId) => ipcRenderer.invoke(Channels.setModel, { provider, modelId }),
  listModels: (provider) => ipcRenderer.invoke(Channels.listModels, { provider }),
  transcribeAudio: (audioBase64, mimeType) =>
    ipcRenderer.invoke(Channels.transcribeAudio, { audioBase64, mimeType }),
  onRunEvent: (listener) => {
    const handler = (_event: IpcRendererEvent, params: RunEventParams): void => listener(params)
    ipcRenderer.on(Channels.runEvent, handler)
    return () => ipcRenderer.removeListener(Channels.runEvent, handler)
  },
  onActivity: (listener) => {
    const handler = (_event: IpcRendererEvent, entry: ActivityEntry): void => listener(entry)
    ipcRenderer.on(Channels.activityEvent, handler)
    return () => ipcRenderer.removeListener(Channels.activityEvent, handler)
  },
  onWatchdogStatus: (listener) => {
    const handler = (_event: IpcRendererEvent, status: WatchdogStatus): void => listener(status)
    ipcRenderer.on(Channels.watchdogEvent, handler)
    return () => ipcRenderer.removeListener(Channels.watchdogEvent, handler)
  },
  onOpenIncident: (listener) => {
    const handler = (_event: IpcRendererEvent, issueId: string | null): void => listener(issueId)
    ipcRenderer.on(Channels.openIncidentEvent, handler)
    return () => ipcRenderer.removeListener(Channels.openIncidentEvent, handler)
  }
}

contextBridge.exposeInMainWorld('agent', Object.freeze(agent))
