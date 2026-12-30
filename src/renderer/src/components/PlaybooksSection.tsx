import { BookOpen, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { defaultPlaybooks } from '../../../core/playbooks'
import type { TriagePlaybook } from '../../../shared/ipc-contract'
import type { SettingsState } from '../state/useSettings'
import { Badge } from './ui/badge'

function slugifyId(name: string, existingIds: Set<string>): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  const root = base || 'playbook'
  if (!existingIds.has(root)) return root
  let n = 2
  while (existingIds.has(`${root}-${n}`)) n += 1
  return `${root}-${n}`
}

export function PlaybooksSection({
  state,
  playbooks
}: {
  state: SettingsState
  playbooks: TriagePlaybook[]
}): React.JSX.Element {
  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [name, setName] = useState('')
  const [tag, setTag] = useState('Runbook')
  const [description, setDescription] = useState('')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)

  const nameId = useId()
  const tagId = useId()
  const descId = useId()
  const promptId = useId()

  const startNew = (): void => {
    setEditingId('new')
    setName('')
    setTag('Custom')
    setDescription('')
    setPrompt('')
    setMessage(null)
  }

  const startEdit = (pb: TriagePlaybook): void => {
    setEditingId(pb.id)
    setName(pb.name)
    setTag(pb.tag)
    setDescription(pb.description)
    setPrompt(pb.prompt)
    setMessage(null)
  }

  const cancelEdit = (): void => {
    setEditingId(null)
    setMessage(null)
  }

  const persist = async (next: TriagePlaybook[], okText: string): Promise<boolean> => {
    setBusy(true)
    const error = await state.setPlaybooks(next)
    setBusy(false)
    if (error) {
      setMessage({ error: true, text: error })
      return false
    }
    setMessage({ error: false, text: okText })
    return true
  }

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const cleanName = name.trim()
    const cleanPrompt = prompt.trim()
    if (!cleanName || !cleanPrompt) {
      setMessage({ error: true, text: 'Enter both a playbook name and prompt.' })
      return
    }
    const existingIds = new Set(playbooks.map((p) => p.id))
    let next: TriagePlaybook[]
    if (editingId === 'new') {
      const id = slugifyId(cleanName, existingIds)
      next = [
        ...playbooks,
        {
          id,
          name: cleanName,
          tag: tag.trim() || 'Runbook',
          description: description.trim(),
          prompt: cleanPrompt
        }
      ]
    } else {
      next = playbooks.map((p) =>
        p.id === editingId
          ? {
              ...p,
              name: cleanName,
              tag: tag.trim() || 'Runbook',
              description: description.trim(),
              prompt: cleanPrompt
            }
          : p
      )
    }
    const ok = await persist(next, editingId === 'new' ? 'Playbook added.' : 'Playbook updated.')
    if (ok) setEditingId(null)
  }

  const handleDelete = async (id: string): Promise<void> => {
    const next = playbooks.filter((p) => p.id !== id)
    if (editingId === id) setEditingId(null)
    await persist(next, 'Playbook deleted.')
  }

  const handleResetDefaults = async (): Promise<void> => {
    setEditingId(null)
    await persist(defaultPlaybooks(), 'Restored default playbooks.')
  }

  return (
    <div className="aui-card flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="size-4 text-purple" aria-hidden />
          <span className="text-title-md text-on-surface">Saved runbooks ({playbooks.length})</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleResetDefaults()}
            className="btn-secondary px-2.5 py-1.5 text-xs"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            <span>Reset defaults</span>
          </button>
          <button
            type="button"
            disabled={busy || editingId === 'new'}
            onClick={startNew}
            className="btn-primary px-3 py-1.5 text-xs"
          >
            <Plus className="size-3.5" aria-hidden />
            <span>New playbook</span>
          </button>
        </div>
      </div>

      {editingId !== null && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="flex flex-col gap-3 rounded-[10px] border border-outline-variant bg-surface-low p-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor={nameId} className="text-label-lg text-on-surface">
                Playbook name
              </label>
              <input
                id={nameId}
                type="text"
                value={name}
                disabled={busy}
                placeholder="e.g. Post-deploy rollback check"
                onChange={(e) => setName(e.target.value)}
                className="input-field"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={tagId} className="text-label-lg text-on-surface">
                Tag
              </label>
              <input
                id={tagId}
                type="text"
                value={tag}
                disabled={busy}
                placeholder="Deploy"
                onChange={(e) => setTag(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={descId} className="text-label-lg text-on-surface">
              Short summary
            </label>
            <input
              id={descId}
              type="text"
              value={description}
              disabled={busy}
              placeholder="When should on-call run this playbook?"
              onChange={(e) => setDescription(e.target.value)}
              className="input-field"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={promptId} className="text-label-lg text-on-surface">
              Prompt template
            </label>
            <textarea
              id={promptId}
              rows={4}
              value={prompt}
              disabled={busy}
              placeholder="Instructions for StackOwl. Optional placeholders for Incident Inspector: {{issue}}, {{title}}, {{project}}, {{culprit}}."
              onChange={(e) => setPrompt(e.target.value)}
              className="input-field resize-y font-mono text-xs"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button type="button" disabled={busy} onClick={cancelEdit} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {editingId === 'new' ? 'Add playbook' : 'Save changes'}
            </button>
          </div>
        </form>
      )}

      {playbooks.length === 0 ? (
        <p className="text-body-sm text-on-surface-variant">
          No playbooks saved. Add one above or restore the built-in templates.
        </p>
      ) : (
        <ul className="divide-y divide-outline-variant rounded-[10px] border border-outline-variant bg-surface">
          {playbooks.map((pb) => (
            <li key={pb.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-title-md text-on-surface">{pb.name}</span>
                  <Badge tone="purple">{pb.tag}</Badge>
                </div>
                {pb.description && (
                  <p className="mt-0.5 text-body-sm text-on-surface-variant">{pb.description}</p>
                )}
                <p className="mt-1 line-clamp-2 font-mono text-[11.5px] text-on-surface-variant">
                  {pb.prompt}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Edit playbook ${pb.name}`}
                  onClick={() => startEdit(pb)}
                  className="btn-icon size-8"
                >
                  <Pencil className="size-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Delete playbook ${pb.name}`}
                  onClick={() => void handleDelete(pb.id)}
                  className="btn-icon size-8 hover:bg-error-container hover:text-on-error-container"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}
