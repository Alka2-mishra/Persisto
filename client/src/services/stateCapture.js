import {
  deserializeWorkspaceState,
  normalizeWorkspaceState,
  reconstructWorkspaceState,
  serializeWorkspaceState,
  workspaceStateFingerprint,
} from '../../../shared/workspaceState.js'

export { deserializeWorkspaceState, normalizeWorkspaceState, reconstructWorkspaceState, serializeWorkspaceState }

export class StateCaptureService {
  constructor({ onCapture, onSchedule = async () => {}, onDirtyChange = () => {}, onError = () => {}, delay = 500 }) {
    this.onCapture = onCapture
    this.onSchedule = onSchedule
    this.onDirtyChange = onDirtyChange
    this.onError = onError
    this.delay = delay
    this.timer = null
    this.pendingSnapshot = null
    this.lastFingerprint = null
    this.dirty = false
    this.localWrite = Promise.resolve()
    this.lastScheduledFingerprint = null
  }

  schedule(workspace, uiState) {
    this.pendingSnapshot = normalizeWorkspaceState(workspace, uiState)
    const fingerprint = workspaceStateFingerprint(this.pendingSnapshot)
    if (fingerprint === this.lastScheduledFingerprint) return
    this.lastScheduledFingerprint = fingerprint
    this.setDirty(fingerprint !== this.lastFingerprint)
    const snapshot = this.pendingSnapshot
    this.localWrite = this.localWrite.then(() => this.onSchedule(snapshot)).then(
      () => ({ ok: true }),
      (error) => {
        this.lastScheduledFingerprint = null
        this.setDirty(true)
        this.onError(error)
        return { ok: false, error }
      },
    )
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.flush().catch(this.onError) }, this.delay)
  }

  async flush() {
    clearTimeout(this.timer)
    this.timer = null
    if (!this.pendingSnapshot) return null
    const snapshot = this.pendingSnapshot
    this.pendingSnapshot = null
    const localResult = await this.localWrite
    if (!localResult.ok) throw localResult.error
    const fingerprint = workspaceStateFingerprint(snapshot)
    if (fingerprint === this.lastFingerprint) {
      this.setDirty(false)
      return null
    }

    const serialized = serializeWorkspaceState(snapshot)
    try {
      await this.onCapture(serialized, snapshot)
      this.lastFingerprint = fingerprint
      this.setDirty(false)
      return snapshot
    } catch (error) {
      this.pendingSnapshot = snapshot
      this.setDirty(true)
      throw error
    }
  }

  restore(serialized) {
    const state = deserializeWorkspaceState(serialized)
    this.lastFingerprint = workspaceStateFingerprint(state)
    this.lastScheduledFingerprint = this.lastFingerprint
    return reconstructWorkspaceState(state)
  }

  setDirty(value) {
    if (this.dirty === value) return
    this.dirty = value
    this.onDirtyChange(value)
  }

  dispose() {
    clearTimeout(this.timer)
    this.timer = null
    this.pendingSnapshot = null
  }
}

