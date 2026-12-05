import { useState } from 'react'
import { Check, Code2, Laptop, Server } from 'lucide-react'

function ConflictResolution({ conflicts, workspaces, onResolve }) {
  const conflict = conflicts[0]
  const details = conflict?.conflict
  const [choice, setChoice] = useState({ operationId: null, mode: 'local' })
  const [manualDraft, setManualDraft] = useState({ operationId: null, value: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  if (!conflict) return null
  const mode = choice.operationId === conflict.operationId ? choice.mode : 'local'
  const manual = manualDraft.operationId === conflict.operationId
    ? manualDraft.value
    : JSON.stringify(details?.mergedWorkspace ?? details?.localWorkspace ?? {}, null, 2)
  const choose = (nextMode) => { setChoice({ operationId: conflict.operationId, mode: nextMode }); setError('') }
  const workspaceName = workspaces.find((item) => item._id === conflict.workspaceId)?.name ?? 'Workspace'

  async function resolve() {
    let selected = mode === 'server' ? details?.currentWorkspace : details?.localWorkspace
    if (mode === 'manual') {
      try { selected = JSON.parse(manual) } catch { setError('Enter valid JSON for the resolved workspace.'); return }
    }
    if (!selected || !details?.currentWorkspace) { setError('The server version is missing. Reconnect to load it before resolving.'); return }
    if (typeof selected.name !== 'string' || !selected.name.trim() || !['active', 'paused', 'syncing'].includes(selected.status)
      || !Array.isArray(selected.tabs) || !selected.tabs.length || typeof selected.activeTabId !== 'string'
      || !selected.tabs.some((tab) => tab.id === selected.activeTabId)) {
      setError('The resolved workspace needs a name, valid workflow status, tabs, and an active tab.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onResolve(conflict.operationId, selected, mode)
    } catch (reason) {
      setError(reason.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="conflict-panel" aria-label="Workspace conflict resolution">
      <header><div><span className="conflict-icon"><Code2 size={16} /></span><div><strong>Resolve overlapping edits</strong><small>{workspaceName} · base version {details?.baseVersion ?? conflict.baseVersion}, server version {details?.currentVersion ?? conflict.currentVersion}</small></div></div></header>
      <p>Independent changes were merged automatically. These fields overlap and need your choice:</p>
      <ul className="conflict-path-list">{(details?.conflicts ?? []).map((item) => <li key={item.path}>{item.path}</li>)}</ul>
      <div className="conflict-choices" role="group" aria-label="Choose a version">
        <button type="button" className={mode === 'local' ? 'conflict-choice-selected' : ''} onClick={() => choose('local')}><Laptop size={15} /> Keep this device</button>
        <button type="button" className={mode === 'server' ? 'conflict-choice-selected' : ''} onClick={() => choose('server')}><Server size={15} /> Keep server version</button>
        <button type="button" className={mode === 'manual' ? 'conflict-choice-selected' : ''} onClick={() => choose('manual')}><Code2 size={15} /> Manual</button>
      </div>
      {mode === 'manual' && <label className="conflict-manual-label">Resolved workspace JSON<textarea spellCheck="false" value={manual} onChange={(event) => setManualDraft({ operationId: conflict.operationId, value: event.target.value })} /></label>}
      {error && <p className="conflict-error" role="alert">{error}</p>}
      <footer><span>{conflicts.length} unresolved operation{conflicts.length === 1 ? '' : 's'} · originals remain in the local audit history</span><button className="primary-action" type="button" disabled={saving} onClick={() => void resolve()}><Check size={15} />{saving ? 'Saving' : 'Save resolution'}</button></footer>
    </section>
  )
}

export default ConflictResolution
