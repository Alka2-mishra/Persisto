import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { normalizeWorkspaceState } from '../../../shared/workspaceState.js'
import {
  getOfflineWorkspace,
  offlineDb,
  persistWorkspaceCapture,
  persistWorkspaceUpdate,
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

test('latest capture and snapshots survive a database reopen', async () => {
  const state = normalizeWorkspaceState({
    _id: workspaceId,
    name: 'Offline draft',
    status: 'active',
    activeTabId: 'overview',
    tabs: [{ id: 'overview', name: 'Overview', widgets: [{ id: 'notes-1', type: 'notes', title: 'Notes', size: 'medium', position: 0, settings: { content: 'Saved while offline' }, filters: {} }] }],
  }, { activeWorkspaceId: workspaceId })
  await persistWorkspaceCapture({ ownerId, workspaceId, state })
  await offlineDb.close()
  await offlineDb.open()
  const restored = await getOfflineWorkspace(workspaceId, ownerId)
  assert.equal(restored.captureState.stateId, state.stateId)
  assert.equal(restored.tabs[0].widgets[0].settings.content, 'Saved while offline')
  assert.equal(await offlineDb.snapshots.where('workspaceId').equals(workspaceId).count(), 1)
  assert.equal(await offlineDb.outbox.where('workspaceId').equals(workspaceId).count(), 1)
})

