import { useMemo, useState } from 'react'
import { ArchiveRestore, ArrowDownToLine, Clock3, GitCompareArrows, Laptop, RotateCcw, X } from 'lucide-react'
import { workspaceChangedPaths } from '../../../../shared/workspaceMerge.js'

function formatDate(value) {
  if (!value) return 'Time unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function unfinishedTask(workspace) {
  for (const tab of workspace?.tabs ?? []) {
    for (const widget of tab.widgets ?? []) {
      if (widget.type !== 'taskChecklist') continue
      const item = (widget.settings?.items ?? []).find((task) => !task.done)
      if (item) return item.label || 'Untitled task'
    }
  }
  return 'No unfinished checklist items'
}

function compareWorkspace(left, right) {
  const select = (workspace) => ({ name: workspace.name, status: workspace.status, tabs: workspace.tabs, activeTabId: workspace.activeTabId })
  return workspaceChangedPaths(select(left), select(right))
}

function fieldValue(workspace, path) {
  const parts = path.split('/').slice(1)
  let value = { name: workspace.name, status: workspace.status, tabs: workspace.tabs, activeTabId: workspace.activeTabId }
  for (const part of parts) {
    if (part === '@order' && Array.isArray(value)) return value.map((item) => item.id).join(', ') || 'empty'
    if (part.startsWith('@') && Array.isArray(value)) value = value.find((item) => item.id === part.slice(1))
    else if (value && typeof value === 'object') value = value[part.replaceAll('~1', '/').replaceAll('~0', '~')]
    else value = undefined
  }
  if (value === undefined) return 'not present'
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.length > 100 ? `${text.slice(0, 97)}…` : text
}

function RecoveryScreen({ recovery, workspaceName, onContinue, onRestore, onClose }) {
  const [selectedSnapshotId, setSelectedSnapshotId] = useState(recovery.snapshots[0]?.snapshotId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = recovery.snapshots.find((snapshot) => snapshot.snapshotId === selectedSnapshotId) ?? recovery.snapshots[0]
  const latest = recovery.snapshots[0]
  const differences = useMemo(() => selected && latest ? compareWorkspace(latest.workspace, selected.workspace) : [], [latest, selected])
  const comparisonRows = differences.map((path) => ({
    path,
    latest: fieldValue(latest.workspace, path),
    selected: fieldValue(selected.workspace, path),
  }))
  const recoveredCount = Math.max(0, recovery.pendingOperations.length) + differences.length
  const task = unfinishedTask(selected?.workspace ?? recovery.workspace)

  async function restore() {
    if (!selected) return
    setBusy(true)
    setError('')
    try { await onRestore(selected) } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }

  async function continueLatest() {
    setBusy(true)
    setError('')
    try { await onContinue(latest) } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }

  return (
    <div className="recovery-backdrop" role="presentation">
      <section className="recovery-screen" role="dialog" aria-modal="true" aria-labelledby="recovery-title">
        <header className="recovery-header"><div><span className="recovery-mark"><ArchiveRestore size={19} /></span><div><p>WORKSPACE RECOVERY</p><h1 id="recovery-title">Welcome back.</h1></div></div><button type="button" aria-label="Close recovery" onClick={onClose}><X size={18} /></button></header>
        <div className="recovery-summary">
          <div><span>Previous workspace</span><strong>{workspaceName}</strong></div>
          <div><span>Last saved</span><strong>{formatDate(recovery.lastSavedAt)}</strong></div>
          <div><span>Recovered changes</span><strong>{recoveredCount} item{recoveredCount === 1 ? '' : 's'}</strong></div>
          <div><span>Pending synchronization</span><strong>{recovery.pendingOperations.length} operation{recovery.pendingOperations.length === 1 ? '' : 's'}</strong></div>
          <div><span>Unfinished task</span><strong>{task}</strong></div>
          <div><span>Recovery status</span><strong className="recovery-status"><i />{recovery.status}</strong></div>
        </div>

        <div className="recovery-body">
          <section className="recovery-timeline" aria-label="Workspace version timeline">
            <div className="recovery-section-title"><div><Clock3 size={15} /><strong>Recovery timeline</strong></div><span>{recovery.snapshots.length} versions</span></div>
            <div className="recovery-timeline-list">
              {recovery.snapshots.map((snapshot, index) => (
                <button type="button" key={snapshot.snapshotId} className={snapshot.snapshotId === selected?.snapshotId ? 'recovery-timeline-item recovery-selected' : 'recovery-timeline-item'} onClick={() => setSelectedSnapshotId(snapshot.snapshotId)}>
                  <span className="recovery-timeline-dot">{index === 0 ? <Laptop size={12} /> : <Clock3 size={12} />}</span>
                  <span><strong>{index === 0 ? 'Latest saved state' : `Version ${snapshot.version ?? 'local'}`}</strong><small>{formatDate(snapshot.createdAt)} · {snapshot.source}</small></span>
                </button>
              ))}
            </div>
          </section>
          <section className="recovery-compare" aria-label="Snapshot comparison">
            <div className="recovery-section-title"><div><GitCompareArrows size={15} /><strong>Snapshot comparison</strong></div><span>{selected?.version == null ? 'Local snapshot' : `Version ${selected.version}`}</span></div>
            <p className="recovery-compare-note">{selectedSnapshotId === latest?.snapshotId ? 'This is the latest valid state for this workspace.' : `${differences.length} field${differences.length === 1 ? '' : 's'} changed from the latest version.`}</p>
            <ul className="recovery-diff-list">
              {selectedSnapshotId === latest?.snapshotId ? <li>No differences</li> : comparisonRows.length ? comparisonRows.map((row) => <li key={row.path}><code>{row.path}</code><small>Latest: {row.latest} → Selected: {row.selected}</small></li>) : <li>No workspace fields differ</li>}
            </ul>
            {recovery.pendingOperations.length > 0 && <div className="recovery-pending"><strong>Unsynchronized work stays queued</strong>{recovery.pendingOperations.slice(0, 4).map((operation) => <span key={operation.operationId}>{operation.operationType.replace('.', ' ')} · {operation.status}</span>)}</div>}
          </section>
        </div>
        {error && <p className="recovery-error" role="alert">{error}</p>}
        <footer className="recovery-footer"><span>Snapshots are schema-checked. Workspace ownership is checked again before a restore is saved.</span><div><button type="button" className="secondary-action" disabled={busy || selectedSnapshotId === latest?.snapshotId} onClick={() => void restore()}><RotateCcw size={15} /> Restore this snapshot</button><button type="button" className="primary-action" disabled={busy} onClick={() => void continueLatest()}><ArrowDownToLine size={15} />{busy ? 'Restoring…' : 'Continue with latest'}</button></div></footer>
      </section>
    </div>
  )
}

export default RecoveryScreen
