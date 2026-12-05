import Dexie from 'dexie'
import { deserializeWorkspaceState, reconstructWorkspaceState } from '../../../shared/workspaceState.js'
import { sendRealtimeOperation } from './realtimeChannel.js'

class PersistoDatabase extends Dexie {
  constructor() {
    super('persisto-offline')
    this.version(1).stores({
      workspaces: '&id, ownerId, updatedAt, syncStatus',
      snapshots: '&snapshotId, workspaceId, createdAt',
      outbox: '&operationId, workspaceId, status, createdAt, [workspaceId+status+createdAt]',
      meta: '&key',
    })
  }
}

export const offlineDb = new PersistoDatabase()

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function localWorkspaceShape(workspace) {
  const { _id, name, status, tabs, activeTabId, createdAt, updatedAt, syncVersion } = workspace
  return { _id, name, status, tabs, activeTabId, createdAt, updatedAt, syncVersion }
}

export async function getDeviceId() {
  const key = 'device-id'
  return offlineDb.transaction('rw', offlineDb.meta, async () => {
    const existing = await offlineDb.meta.get(key)
    if (existing?.value) return existing.value
    const value = makeId()
    await offlineDb.meta.put({ key, value })
    return value
  })
}

export async function setLastActiveWorkspace(ownerId, workspaceId) {
  if (!ownerId || !workspaceId) return
  await offlineDb.meta.put({ key: `last-active-workspace:${ownerId}`, value: workspaceId })
}

export async function getLastActiveWorkspace(ownerId) {
  if (!ownerId) return null
  return (await offlineDb.meta.get(`last-active-workspace:${ownerId}`))?.value ?? null
}

async function nextSequence() {
  const key = 'outbox-sequence'
  const current = await offlineDb.meta.get(key)
  const sequence = Number(current?.value ?? 0) + 1
  await offlineDb.meta.put({ key, value: sequence })
  return sequence
}

export async function saveOfflineProfile(user) {
  if (!user?.id) return
  const value = { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt }
  await offlineDb.meta.bulkPut([{ key: `profile:${user.id}`, value }, { key: 'offline-profile-latest', value }])
}

export async function removeOfflineProfile(userId) {
  if (userId) {
    await offlineDb.meta.delete(`profile:${userId}`)
    const latest = await offlineDb.meta.get('offline-profile-latest')
    if (latest?.value?.id === userId) await offlineDb.meta.delete('offline-profile-latest')
  }
}

export async function loadOfflineProfile() {
  return (await offlineDb.meta.get('offline-profile-latest'))?.value ?? null
}

export async function requestPersistentStorage() {
  try {
    return await globalThis.navigator?.storage?.persist?.() ?? false
  } catch {
    return false
  }
}

export async function cacheRemoteWorkspaces(ownerId, workspaces) {
  await offlineDb.transaction('rw', offlineDb.workspaces, offlineDb.outbox, async () => {
    for (const workspace of workspaces) {
      const existing = await offlineDb.workspaces.get(workspace._id)
      const hasPending = await offlineDb.outbox.where('workspaceId').equals(workspace._id).count() > 0
      await offlineDb.workspaces.put({
        id: workspace._id,
        ownerId,
        workspace: hasPending ? existing.workspace : localWorkspaceShape(workspace),
        captureState: hasPending ? existing.captureState : workspace.captureState ?? existing?.captureState ?? null,
        serverVersion: hasPending ? existing.serverVersion : workspace.syncVersion ?? 0,
        syncStatus: hasPending ? existing.syncStatus : 'synced',
        updatedAt: Date.now(),
      })
    }
  })
  return listOfflineWorkspaces(ownerId)
}

export async function listOfflineWorkspaces(ownerId) {
  const records = await offlineDb.workspaces.where('ownerId').equals(ownerId).toArray()
  return records.sort((a, b) => b.updatedAt - a.updatedAt).map((record) => ({ ...record.workspace, captureState: record.captureState, syncVersion: record.serverVersion, localSyncStatus: record.syncStatus }))
}

export async function getOfflineWorkspace(workspaceId, ownerId) {
  const record = await offlineDb.workspaces.get(workspaceId)
  if (!record || record.ownerId !== ownerId) return null
  return { ...record.workspace, captureState: record.captureState, syncVersion: record.serverVersion, localSyncStatus: record.syncStatus }
}

export async function reconcileRealtimeWorkspace(ownerId, remoteWorkspace) {
  const workspaceId = remoteWorkspace?._id
  if (!workspaceId) return { workspace: null, conflict: false }
  return offlineDb.transaction('rw', offlineDb.workspaces, offlineDb.outbox, async () => {
    const local = await offlineDb.workspaces.get(workspaceId)
    if (local && local.ownerId !== ownerId) return { workspace: null, conflict: false }
    const remoteVersion = remoteWorkspace.syncVersion ?? 0
    if (local && remoteVersion <= (local.serverVersion ?? 0)) {
      return { workspace: getLocalWorkspaceValue(local), conflict: local.syncStatus === 'conflict' }
    }
    const pending = await offlineDb.outbox.where('workspaceId').equals(workspaceId).toArray()
    const workspaceEdits = pending.filter((operation) => operation.operationType === 'workspace.update')
    if (workspaceEdits.length) {
      await offlineDb.workspaces.update(workspaceId, { syncStatus: 'conflict', remoteVersion, updatedAt: Date.now() })
      return { workspace: getLocalWorkspaceValue(local), conflict: true }
    }
    const workspace = { ...(local?.workspace ?? {}), ...remoteWorkspace }
    const record = {
      id: workspaceId,
      ownerId,
      workspace,
      captureState: local?.captureState ?? null,
      serverVersion: remoteVersion,
      syncStatus: pending.length ? 'pending' : 'synced',
      updatedAt: Date.now(),
    }
    for (const operation of pending) {
      if (operation.status === 'pending') await offlineDb.outbox.update(operation.operationId, { baseVersion: remoteVersion })
    }
    await offlineDb.workspaces.put(record)
    return { workspace: getLocalWorkspaceValue(record), conflict: false }
  })
}

function getLocalWorkspaceValue(record) {
  if (!record) return null
  return { ...record.workspace, captureState: record.captureState, syncVersion: record.serverVersion, localSyncStatus: record.syncStatus }
}

export async function removeOfflineWorkspace(workspaceId) {
  await offlineDb.transaction('rw', offlineDb.workspaces, offlineDb.snapshots, offlineDb.outbox, async () => {
    const operations = await offlineDb.outbox.where('workspaceId').equals(workspaceId).toArray()
    if (operations.some((operation) => ['pending', 'sending', 'conflict'].includes(operation.status))) {
      throw new Error('This workspace still has unsynchronized changes. Sync them before deleting it.')
    }
    await offlineDb.workspaces.delete(workspaceId)
    await offlineDb.snapshots.where('workspaceId').equals(workspaceId).delete()
    await offlineDb.outbox.where('workspaceId').equals(workspaceId).delete()
  })
}

export async function hasUnsynchronizedWorkspaceOperations(workspaceId) {
  const operations = await offlineDb.outbox.where('workspaceId').equals(workspaceId).toArray()
  return operations.some((operation) => ['pending', 'sending', 'conflict'].includes(operation.status))
}

export async function listWorkspaceSnapshots(workspaceId) {
  return (await offlineDb.snapshots.where('workspaceId').equals(workspaceId).toArray()).sort((a, b) => b.createdAt - a.createdAt)
}

export async function listValidWorkspaceSnapshots(workspaceId) {
  const snapshots = await listWorkspaceSnapshots(workspaceId)
  const valid = []
  for (const snapshot of snapshots) {
    try {
      const state = deserializeWorkspaceState(snapshot.state)
      if (state.workspace.id !== workspaceId) continue
      const restored = reconstructWorkspaceState(state)
      valid.push({
        snapshotId: snapshot.snapshotId,
        version: snapshot.version ?? null,
        createdAt: snapshot.createdAt,
        source: snapshot.source ?? 'this device',
        state,
        workspace: restored.workspace,
        ui: restored.ui,
      })
    } catch {
      // Invalid or unsupported snapshots are left intact for diagnostics and skipped during recovery.
    }
  }
  return valid.sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
}

export async function listRecoverableOperations(workspaceId) {
  const operations = await offlineDb.outbox.where('workspaceId').equals(workspaceId).toArray()
  return operations.filter((operation) => ['pending', 'sending', 'conflict'].includes(operation.status))
    .sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0))
}

async function trimSnapshots(workspaceId, keep = 30) {
  const snapshots = await offlineDb.snapshots.where('workspaceId').equals(workspaceId).toArray()
  snapshots.sort((a, b) => b.createdAt - a.createdAt)
  const obsolete = snapshots.slice(keep)
  if (obsolete.length) await offlineDb.snapshots.bulkDelete(obsolete.map((snapshot) => snapshot.snapshotId))
}

async function retryAfterQuota(write) {
  try {
    return await write()
  } catch (error) {
    if (error?.name !== 'QuotaExceededError') throw error
    const all = await offlineDb.snapshots.orderBy('createdAt').toArray()
    await offlineDb.snapshots.bulkDelete(all.slice(0, Math.max(1, Math.ceil(all.length / 2))).map((snapshot) => snapshot.snapshotId))
    return write()
  }
}

export async function persistWorkspaceUpdate({ ownerId, workspaceId, changes, coalesce = true }) {
  const deviceId = await getDeviceId()
  return retryAfterQuota(() => offlineDb.transaction('rw', offlineDb.workspaces, offlineDb.outbox, offlineDb.meta, async () => {
    const previous = await offlineDb.workspaces.get(workspaceId)
    const workspace = { ...(previous?.workspace ?? {}), ...changes, _id: workspaceId }
    const operation = {
      operationId: makeId(),
      workspaceId,
      deviceId,
      baseVersion: previous?.serverVersion ?? workspace.syncVersion ?? 0,
      operationType: 'workspace.update',
      payload: { changes, baseWorkspace: previous?.workspace ? structuredClone(previous.workspace) : undefined },
      createdAt: new Date().toISOString(),
      status: 'pending',
      sequence: await nextSequence(),
    }
    const queued = await offlineDb.outbox.where('workspaceId').equals(workspaceId).toArray()
    const latestPending = queued.filter((item) => item.status === 'pending' && item.operationType === 'workspace.update').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    if (coalesce && latestPending) {
      operation.operationId = latestPending.operationId
      operation.baseVersion = latestPending.baseVersion
      operation.createdAt = latestPending.createdAt
      operation.sequence = latestPending.sequence
      operation.payload = {
        changes: { ...latestPending.payload.changes, ...changes },
        baseWorkspace: latestPending.payload.baseWorkspace ?? operation.payload.baseWorkspace,
      }
    }
    await offlineDb.workspaces.put({
      id: workspaceId,
      ownerId,
      workspace,
      captureState: previous?.captureState ?? null,
      serverVersion: previous?.serverVersion ?? workspace.syncVersion ?? 0,
      syncStatus: 'pending',
      updatedAt: Date.now(),
    })
    await offlineDb.outbox.put(operation)
    return { workspace, operation }
  }))
}

export async function persistWorkspaceCapture({ ownerId, workspaceId, state }) {
  const deviceId = await getDeviceId()
  const reconstructed = reconstructWorkspaceState(state).workspace
  const snapshotId = state.stateId
  return retryAfterQuota(() => offlineDb.transaction('rw', offlineDb.workspaces, offlineDb.outbox, offlineDb.snapshots, offlineDb.meta, async () => {
    const previous = await offlineDb.workspaces.get(workspaceId)
    const operation = {
      operationId: makeId(),
      workspaceId,
      deviceId,
      baseVersion: previous?.serverVersion ?? reconstructed.syncVersion ?? 0,
      operationType: 'capture.update',
      payload: { state },
      createdAt: new Date().toISOString(),
      status: 'pending',
      sequence: await nextSequence(),
    }
    const queued = await offlineDb.outbox.where('workspaceId').equals(workspaceId).toArray()
    const latestPending = queued.filter((item) => item.status === 'pending' && item.operationType === 'capture.update').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    if (latestPending) {
      operation.operationId = latestPending.operationId
      operation.baseVersion = latestPending.baseVersion
      operation.createdAt = latestPending.createdAt
      operation.sequence = latestPending.sequence
    }
    await offlineDb.workspaces.put({
      id: workspaceId,
      ownerId,
      workspace: { ...(previous?.workspace ?? {}), ...reconstructed },
      captureState: state,
      serverVersion: previous?.serverVersion ?? reconstructed.syncVersion ?? 0,
      syncStatus: 'pending',
      updatedAt: Date.now(),
    })
    await offlineDb.outbox.put(operation)
    const workspaceSnapshots = await offlineDb.snapshots.where('workspaceId').equals(workspaceId).toArray()
    const previousSnapshot = workspaceSnapshots.reduce((latest, item) => !latest || item.createdAt > latest.createdAt ? item : latest, null)
    if (!previousSnapshot || Date.now() - previousSnapshot.createdAt >= 5000) {
      await offlineDb.snapshots.put({ snapshotId, workspaceId, state, createdAt: Date.now() })
    }
    await trimSnapshots(workspaceId)
    return operation
  }))
}

export async function pendingOperationCount(ownerWorkspaceIds = null) {
  let operations = await offlineDb.outbox.where('status').anyOf('pending', 'sending', 'conflict').toArray()
  if (ownerWorkspaceIds) operations = operations.filter((operation) => ownerWorkspaceIds.has(operation.workspaceId))
  return operations.length
}

export function subscribeNetwork(callback) {
  const update = () => callback(globalThis.navigator?.onLine !== false)
  globalThis.addEventListener?.('online', update)
  globalThis.addEventListener?.('offline', update)
  update()
  return () => {
    globalThis.removeEventListener?.('online', update)
    globalThis.removeEventListener?.('offline', update)
  }
}

async function sendOperation(operation) {
  const realtimeReply = await sendRealtimeOperation(operation)
  if (realtimeReply) {
    return {
      response: { status: realtimeReply.status ?? (realtimeReply.ok ? 200 : 500), ok: realtimeReply.ok === true },
      payload: realtimeReply,
    }
  }
  const apiBaseUrl = import.meta.env?.VITE_API_URL ?? ''
  const send = () => fetch(`${apiBaseUrl}/api/workspaces/${operation.workspaceId}/operations`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(operation),
  })
  let response = await send()
  if (response.status === 401) {
    const refreshed = await fetch(`${apiBaseUrl}/api/auth/refresh`, { method: 'POST', credentials: 'include' })
    if (refreshed.ok) response = await send()
  }
  const payload = response.status === 204 ? {} : await response.json().catch(() => ({}))
  return { response, payload }
}

let syncPromise = null
const syncTimers = new Map()
export function syncOutbox({ ownerId, onStatus = () => {} }) {
  if (syncPromise) return syncPromise
  syncPromise = doSync({ ownerId, onStatus }).finally(() => { syncPromise = null })
  return syncPromise
}

export function scheduleOutboxSync(options, delay = 500) {
  const existing = syncTimers.get(options.ownerId)
  if (existing) clearTimeout(existing)
  syncTimers.set(options.ownerId, setTimeout(() => {
    syncTimers.delete(options.ownerId)
    void syncOutbox(options)
  }, delay))
}

async function doSync({ ownerId, onStatus }) {
  if (globalThis.navigator?.onLine === false) {
    onStatus('offline')
    return
  }
  const workspaces = await offlineDb.workspaces.where('ownerId').equals(ownerId).toArray()
  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id))
  let operations = await offlineDb.outbox.where('status').anyOf('pending', 'sending', 'conflict').toArray()
  operations = operations.filter((operation) => workspaceIds.has(operation.workspaceId)).sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0) || a.createdAt.localeCompare(b.createdAt))
  const blockedWorkspaces = new Set()
  for (const original of operations) {
    if (original.status === 'conflict') {
      blockedWorkspaces.add(original.workspaceId)
      continue
    }
    if (blockedWorkspaces.has(original.workspaceId)) continue
    if (globalThis.navigator?.onLine === false) { onStatus('offline'); break }
    const operation = { ...original, status: 'sending' }
    const currentWorkspace = await offlineDb.workspaces.get(operation.workspaceId)
    operation.baseVersion = currentWorkspace?.serverVersion ?? operation.baseVersion
    await offlineDb.outbox.put(operation)
    if (currentWorkspace) await offlineDb.workspaces.update(operation.workspaceId, { syncStatus: 'syncing' })
    onStatus('syncing')
    try {
      const { response, payload } = await sendOperation(operation)
      if ([400, 404, 409].includes(response.status)) {
        await offlineDb.outbox.update(operation.operationId, {
          status: 'conflict',
          conflict: payload.conflict ?? {
            message: payload.error,
            currentVersion: payload.currentVersion ?? operation.baseVersion,
            currentWorkspace: operation.payload.baseWorkspace ?? currentWorkspace?.workspace,
            localWorkspace: currentWorkspace?.workspace,
            conflicts: [{ path: '/workspace', reason: payload.error ?? 'operation-rejected' }],
            history: [],
          },
        })
        await offlineDb.workspaces.update(operation.workspaceId, { syncStatus: 'conflict' })
        blockedWorkspaces.add(operation.workspaceId)
        onStatus('conflict')
        continue
      }
      if (!response.ok || payload.acknowledged !== true || !Number.isInteger(payload.version)) {
        await offlineDb.outbox.update(operation.operationId, { status: 'pending' })
        if (currentWorkspace) await offlineDb.workspaces.update(operation.workspaceId, { syncStatus: response.status === 401 ? 'auth-required' : 'pending' })
        onStatus(response.status === 401 ? 'auth-required' : 'pending')
        break
      }
      // Delete only after an explicit server acknowledgement.
      await offlineDb.transaction('rw', offlineDb.outbox, offlineDb.workspaces, async () => {
        await offlineDb.outbox.delete(operation.operationId)
        const remaining = await offlineDb.outbox.where('workspaceId').equals(operation.workspaceId).count()
        const local = await offlineDb.workspaces.get(operation.workspaceId)
        const workspace = payload.workspace && !remaining ? { ...payload.workspace } : local?.workspace
        await offlineDb.workspaces.update(operation.workspaceId, {
          ...(workspace ? { workspace } : {}),
          serverVersion: payload.version,
          syncStatus: remaining ? 'pending' : 'synced',
        })
      })
    } catch {
      await offlineDb.outbox.update(operation.operationId, { status: 'pending' })
      if (currentWorkspace) await offlineDb.workspaces.update(operation.workspaceId, { syncStatus: 'pending' })
      onStatus(globalThis.navigator?.onLine === false ? 'offline' : 'pending')
      break
    }
  }
  const pending = await offlineDb.outbox.where('status').anyOf('pending', 'sending', 'conflict').toArray()
  const hasConflict = pending.some((operation) => workspaceIds.has(operation.workspaceId) && operation.status === 'conflict')
  const hasPending = pending.some((operation) => workspaceIds.has(operation.workspaceId))
  if (!hasConflict && !hasPending) onStatus('synced')
  else if (!hasConflict && globalThis.navigator?.onLine !== false) onStatus('pending')
}

export async function listOfflineConflicts(ownerId) {
  const workspaces = await offlineDb.workspaces.where('ownerId').equals(ownerId).primaryKeys()
  const owned = new Set(workspaces)
  return (await offlineDb.outbox.where('status').equals('conflict').toArray())
    .filter((operation) => owned.has(operation.workspaceId))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
}

export async function resolveOfflineConflict({ ownerId, operationId, workspace: resolvedWorkspace, resolution }) {
  const deviceId = await getDeviceId()
  return offlineDb.transaction('rw', offlineDb.workspaces, offlineDb.outbox, offlineDb.meta, async () => {
    const original = await offlineDb.outbox.get(operationId)
    const record = original && await offlineDb.workspaces.get(original.workspaceId)
    if (!original || original.status !== 'conflict' || !record || record.ownerId !== ownerId) throw new Error('This conflict is no longer available.')
    const conflict = original.conflict
    const serverWorkspace = conflict?.currentWorkspace
    if (!serverWorkspace || !Number.isInteger(conflict.currentVersion)) throw new Error('The latest server version is unavailable. Reconnect and sync again.')
    const allowed = ['name', 'status', 'tabs', 'activeTabId']
    if (!resolvedWorkspace || allowed.some((key) => !(key in resolvedWorkspace))) throw new Error('The resolved workspace is incomplete.')
    const changes = Object.fromEntries(allowed.map((key) => [key, resolvedWorkspace[key]]))
    const resolutionOperation = {
      operationId: makeId(), workspaceId: original.workspaceId, deviceId,
      baseVersion: conflict.currentVersion, operationType: 'workspace.update',
      payload: { changes, baseWorkspace: serverWorkspace, resolution },
      createdAt: new Date().toISOString(), status: 'pending', sequence: await nextSequence(),
    }
    await offlineDb.outbox.update(operationId, { status: 'resolved', resolvedBy: resolutionOperation.operationId, resolution })
    await offlineDb.outbox.add(resolutionOperation)
    await offlineDb.workspaces.put({
      ...record, workspace: { ...resolvedWorkspace, _id: original.workspaceId },
      serverVersion: conflict.currentVersion, syncStatus: 'pending', updatedAt: Date.now(),
    })
    return { operation: resolutionOperation, workspace: { ...resolvedWorkspace, _id: original.workspaceId } }
  })
}

export async function recoverSendingOperations() {
  const sending = await offlineDb.outbox.where('status').equals('sending').toArray()
  await Promise.all(sending.map((operation) => offlineDb.outbox.update(operation.operationId, { status: 'pending' })))
}

