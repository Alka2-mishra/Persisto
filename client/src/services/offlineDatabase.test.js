import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { normalizeWorkspaceState } from '../../../shared/workspaceState.js'
import {
  getOfflineWorkspace,
  hasUnsynchronizedWorkspaceOperations,
  listRecoverableOperations,
  listValidWorkspaceSnapshots,
  offlineDb,
  persistWorkspaceCapture,
  persistWorkspaceUpdate,
  resolveOfflineConflict,
  removeOfflineWorkspace,
  syncOutbox,
} from './offlineDatabase.js'

const workspaceId = 'workspace-offline-test'
const ownerId = 'user-offline-test'

beforeEach(async () => {
  await offlineDb.delete()
  await offlineDb.open()
})

after(async () => {
  await offlineDb.delete()
})

test('workspace edits and outbox operations are durable and coalesce only while pending', async () => {
  const first = await persistWorkspaceUpdate({
    ownerId, workspaceId,
    changes: { name: 'Planning', status: 'active', tabs: [{ id: 'overview', name: 'Overview', widgets: [] }], activeTabId: 'overview' },
  })
  const second = await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { name: 'Planning revised' } })
  assert.equal(first.operation.operationId, second.operation.operationId)
  assert.equal(await offlineDb.outbox.where('workspaceId').equals(workspaceId).count(), 1)
  const local = await getOfflineWorkspace(workspaceId, ownerId)
  assert.equal(local.name, 'Planning revised')
  assert.equal(local.localSyncStatus, 'pending')
})

test('outbox operations remain until acknowledgement and retry with the same id', async () => {
  const queued = await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { name: 'Offline draft' } })
  const originalFetch = globalThis.fetch
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } })
  let attempts = 0
  const sentIds = []
  globalThis.fetch = async (_url, options) => {
    attempts += 1
    sentIds.push(JSON.parse(options.body).operationId)
    if (attempts === 1) return new Response(JSON.stringify({ error: 'temporary failure' }), { status: 503 })
    return new Response(JSON.stringify({ acknowledged: true, version: 1 }), { status: 200 })
  }
  try {
    await syncOutbox({ ownerId })
    assert.equal(await offlineDb.outbox.get(queued.operation.operationId).then(Boolean), true)
    assert.equal((await offlineDb.outbox.get(queued.operation.operationId)).status, 'pending')
    await syncOutbox({ ownerId })
    assert.equal(await offlineDb.outbox.get(queued.operation.operationId), undefined)
    assert.deepEqual(sentIds, [queued.operation.operationId, queued.operation.operationId])
    const local = await getOfflineWorkspace(workspaceId, ownerId)
    assert.equal(local.syncVersion, 1)
    assert.equal(local.localSyncStatus, 'synced')
  } finally {
    globalThis.fetch = originalFetch
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else delete globalThis.navigator
  }
})

test('a sending operation is immutable and a later edit receives a new operation id', async () => {
  const first = await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { name: 'First edit' } })
  await offlineDb.outbox.update(first.operation.operationId, { status: 'sending' })
  const next = await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { name: 'Second edit' } })
  assert.notEqual(next.operation.operationId, first.operation.operationId)
  assert.equal((await offlineDb.outbox.get(first.operation.operationId)).payload.changes.name, 'First edit')
  assert.equal((await offlineDb.outbox.get(first.operation.operationId)).status, 'sending')
  assert.equal((await offlineDb.outbox.get(next.operation.operationId)).payload.changes.name, 'Second edit')
})

test('resolving a conflict preserves the original operation and queues an audited resolution', async () => {
  const serverWorkspace = { _id: workspaceId, name: 'Server title', status: 'active', activeTabId: 'overview', tabs: [{ id: 'overview', name: 'Overview', widgets: [] }] }
  const localWorkspace = { ...serverWorkspace, name: 'Local title' }
  const oldOperation = {
    operationId: 'conflicted-operation', workspaceId, deviceId: 'device-a', baseVersion: 0,
    operationType: 'workspace.update', payload: { changes: { name: 'Local title' }, baseWorkspace: { ...serverWorkspace, name: 'Initial title' } },
    createdAt: new Date().toISOString(), status: 'conflict',
    conflict: { currentVersion: 1, currentWorkspace: serverWorkspace, localWorkspace, conflicts: [{ path: '/name' }] },
  }
  await offlineDb.workspaces.put({ id: workspaceId, ownerId, workspace: localWorkspace, serverVersion: 0, syncStatus: 'conflict', updatedAt: Date.now() })
  await offlineDb.outbox.put(oldOperation)
  const resolution = await resolveOfflineConflict({ ownerId, operationId: oldOperation.operationId, workspace: localWorkspace, resolution: 'local' })
  assert.equal((await offlineDb.outbox.get(oldOperation.operationId)).status, 'resolved')
  assert.equal((await offlineDb.outbox.get(resolution.operation.operationId)).status, 'pending')
  assert.equal(resolution.operation.baseVersion, 1)
  assert.equal(resolution.operation.payload.baseWorkspace.name, 'Server title')
  assert.equal(resolution.operation.payload.resolution, 'local')
})

test('resolved conflict history does not block workspace deletion after sync', async () => {
  const workspace = { _id: workspaceId, name: 'Resolved', status: 'active', activeTabId: 'overview', tabs: [{ id: 'overview', name: 'Overview', widgets: [] }] }
  await offlineDb.workspaces.put({ id: workspaceId, ownerId, workspace, serverVersion: 2, syncStatus: 'synced', updatedAt: Date.now() })
  await offlineDb.outbox.put({ operationId: 'resolved-audit', workspaceId, status: 'resolved' })
  assert.equal(await hasUnsynchronizedWorkspaceOperations(workspaceId), false)
  await removeOfflineWorkspace(workspaceId)
  assert.equal(await offlineDb.workspaces.get(workspaceId), undefined)
  assert.equal(await offlineDb.outbox.where('workspaceId').equals(workspaceId).count(), 0)
})

test('pending and conflicted operations continue to block workspace deletion', async () => {
  await offlineDb.outbox.put({ operationId: 'pending-delete', workspaceId, status: 'pending' })
  assert.equal(await hasUnsynchronizedWorkspaceOperations(workspaceId), true)
  await assert.rejects(removeOfflineWorkspace(workspaceId), /unsynchronized changes/)
  await offlineDb.outbox.update('pending-delete', { status: 'conflict' })
  await assert.rejects(removeOfflineWorkspace(workspaceId), /unsynchronized changes/)
})

test('restoring a prior version appends an operation without replacing pending recovery work', async () => {
  const first = await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { name: 'Unfinished notes' } })
  const restored = await persistWorkspaceUpdate({
    ownerId, workspaceId, changes: { name: 'Earlier snapshot', status: 'active' }, coalesce: false,
  })
  assert.notEqual(first.operation.operationId, restored.operation.operationId)
  assert.equal((await offlineDb.outbox.get(first.operation.operationId)).payload.changes.name, 'Unfinished notes')
  assert.equal((await offlineDb.outbox.get(restored.operation.operationId)).payload.changes.name, 'Earlier snapshot')
  assert.equal(await offlineDb.outbox.where('workspaceId').equals(workspaceId).count(), 2)
})

test('latest capture and snapshots survive a database reopen', async () => {
  const state = normalizeWorkspaceState({
    _id: workspaceId,
    name: 'Offline draft',
    status: 'active',
    activeTabId: 'overview',
    tabs: [{ id: 'overview', name: 'Overview', widgets: [{ id: 'notes-1', type: 'notes', title: 'Notes', size: 'medium', position: 0, settings: { content: 'Saved while offline' }, filters: {} }] }],
  }, {
    activeWorkspaceId: workspaceId,
    selectedWidgetIds: [`overview:notes-1`],
    searchQuery: 'launch notes',
    scrollPositions: { window: 245 },
    sidebarOpen: false,
  })
  await persistWorkspaceCapture({ ownerId, workspaceId, state })
  await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { status: 'paused' } })
  await offlineDb.close()
  await offlineDb.open()
  const restored = await getOfflineWorkspace(workspaceId, ownerId)
  assert.equal(restored.captureState.stateId, state.stateId)
  assert.equal(restored.captureState.ui.searchQuery, 'launch notes')
  assert.equal(restored.captureState.ui.selectedWidgetIds[0], 'overview:notes-1')
  assert.equal(restored.captureState.ui.scrollPositions.window, 245)
  assert.equal(restored.captureState.ui.sidebarOpen, false)
  assert.equal(restored.tabs[0].widgets[0].settings.content, 'Saved while offline')
  assert.equal(restored.status, 'paused')
  assert.equal(await offlineDb.snapshots.where('workspaceId').equals(workspaceId).count(), 1)
  assert.equal((await listValidWorkspaceSnapshots(workspaceId))[0].workspace.tabs[0].widgets[0].settings.content, 'Saved while offline')
  assert.equal((await listRecoverableOperations(workspaceId)).length, 2)
})

