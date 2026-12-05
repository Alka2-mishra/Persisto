import { AlertTriangle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

function WorkspaceDialog({ mode, workspace, busy, error, onClose, onSubmit }) {
  const [name, setName] = useState(workspace?.name ?? '')
  const firstAction = useRef(null)
  const isDelete = mode === 'delete'

  useEffect(() => {
    firstAction.current?.focus()
  }, [])

  function submit(event) {
    event.preventDefault()
    onSubmit(isDelete ? null : name.trim())
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className={`workspace-dialog ${isDelete ? 'workspace-dialog-danger' : ''}`} role="dialog" aria-modal="true" aria-labelledby="workspace-dialog-title">
        <button ref={firstAction} className="dialog-close" type="button" aria-label="Close dialog" onClick={onClose}><X size={18} /></button>
        <span className="dialog-mark">{isDelete ? <AlertTriangle size={18} /> : <span className="dialog-mark-pip" />}</span>
        <h2 id="workspace-dialog-title">{isDelete ? 'Delete this workspace?' : mode === 'rename' ? 'Rename workspace' : 'Create a workspace'}</h2>
        <p>{isDelete ? `“${workspace?.name}” and its dashboard state will be permanently removed.` : mode === 'rename' ? 'Choose a name that makes this workspace easy to find.' : 'Start with a clean dashboard and add the widgets you need.'}</p>
        <form onSubmit={submit}>
          {!isDelete && (
            <label className="dialog-field"><span>Workspace name</span><input autoFocus maxLength={80} required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Product operations" /></label>
          )}
          {error && <p className="dialog-error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="dialog-cancel" onClick={onClose}>Cancel</button>
            <button type="submit" className={isDelete ? 'dialog-confirm dialog-confirm-danger' : 'dialog-confirm'} disabled={busy}>
              {busy ? 'Please wait...' : isDelete ? 'Delete workspace' : mode === 'rename' ? 'Save name' : 'Create workspace'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default WorkspaceDialog