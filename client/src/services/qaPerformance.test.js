import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { after, test } from 'node:test'
import { normalizeWorkspaceState, reconstructWorkspaceState, serializeWorkspaceState } from '../../../shared/workspaceState.js'
import { StateCaptureService } from './stateCapture.js'
import {
  getOfflineWorkspace,
  listRecoverableOperations,
  listValidWorkspaceSnapshots,
  offlineDb,
  persistWorkspaceCapture,
  persistWorkspaceUpdate,
  syncOutbox,
} from './offlineDatabase.js'

const workspaceId = 'qa-workspace-performance'
const ownerId = 'qa-owner-performance'

function sampleWorkspace() {
  const tabs = Array.from({ length: 2 }, (_, tabIndex) => ({
    id: `tab-${tabIndex}`,
    name: `View ${tabIndex + 1}`,
    widgets: Array.from({ length: 8 }, (_, widgetIndex) => ({
      id: `widget-${tabIndex}-${widgetIndex}`,
      type: widgetIndex === 0 ? 'notes' : widgetIndex === 1 ? 'taskChecklist' : 'revenueChart',
      title: `Widget ${tabIndex}-${widgetIndex}`,
      size: widgetIndex % 2 ? 'medium' : 'wide',
      position: widgetIndex,
      settings: widgetIndex === 0
        ? { content: 'A recoverable note '.repeat(20) }
        : widgetIndex === 1
          ? { items: Array.from({ length: 8 }, (_item, index) => ({ id: `task-${index}`, label: `Finish task ${index}`, done: index % 3 === 0 })) }
          : { range: '30d', values: Array.from({ length: 24 }, (_value, index) => index * 3) },
      filters: { period: '30d', region: 'west' },
    })),
  }))
  return { _id: workspaceId, name: 'QA recovery workspace', status: 'paused', activeTabId: 'tab-1', tabs }
}

function setOnline(value) {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: value } })
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.floor(sorted.length / 2)]
}

after(async () => {
  await offlineDb.delete()
})

test('measures capture, local persistence, simulated sync, recovery, and restoration on a representative state', async () => {
  await offlineDb.delete()
  await offlineDb.open()
  const workspace = sampleWorkspace()
  const ui = {
    activeWorkspaceId: workspaceId,
    selectedWidgetIds: ['tab-1:widget-1-0'],
    searchQuery: 'quarterly launch',
    scrollPositions: { window: 812, sidebar: 40 },
    sidebarOpen: false,
  }

  const transformSamples = []
  let state
  let serialized
  for (let index = 0; index < 11; index += 1) {
    const started = performance.now()
    state = normalizeWorkspaceState(workspace, ui)
    serialized = serializeWorkspaceState(state)
    reconstructWorkspaceState(serialized)
    transformSamples.push(performance.now() - started)
  }
  const stateCaptureMs = median(transformSamples)

  const captureService = new StateCaptureService({
    delay: 60_000,
    onSchedule: (snapshot) => persistWorkspaceCapture({ ownerId, workspaceId, state: snapshot }),
    onCapture: async () => {},
  })
  let started = performance.now()
  captureService.schedule(workspace, ui)
  await captureService.flush()
  const stateCapturePipelineMs = performance.now() - started
  captureService.dispose()

  const localCaptureSamples = []
  for (let index = 0; index < 7; index += 1) {
    started = performance.now()
    await persistWorkspaceCapture({ ownerId, workspaceId, state })
    localCaptureSamples.push(performance.now() - started)
  }
  const localCapturePersistenceMs = median(localCaptureSamples)

  const operationPersistenceSamples = []
  for (let index = 0; index < 7; index += 1) {
    started = performance.now()
    await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { status: index % 2 ? 'active' : 'paused' } })
    operationPersistenceSamples.push(performance.now() - started)
  }
  const workspaceOperationPersistenceMs = median(operationPersistenceSamples)

  // Simulate abrupt browser termination: close the database with pending work, then reopen it.
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  setOnline(false)
  const offlineOperation = await persistWorkspaceUpdate({ ownerId, workspaceId, changes: { name: 'Recovered after interruption' } })
  await syncOutbox({ ownerId })
  assert.equal((await offlineDb.outbox.get(offlineOperation.operation.operationId)).status, 'pending')
  await offlineDb.close()
  started = performance.now()
  await offlineDb.open()
  const reopenedWorkspace = await getOfflineWorkspace(workspaceId, ownerId)
  const reopenedOperations = await listRecoverableOperations(workspaceId)
  const recoveryMs = performance.now() - started
  const synchronizationOperationCount = reopenedOperations.length
  const offlineRecoverySuccess = reopenedWorkspace?.name === 'Recovered after interruption'
    && reopenedOperations.some((operation) => operation.operationId === offlineOperation.operation.operationId)

  const restored = reconstructWorkspaceState(serialized)
  const restorationAccuracy = restored.workspace.name === workspace.name
    && restored.workspace.status === workspace.status
    && restored.workspace.activeTabId === workspace.activeTabId
    && restored.workspace.tabs[0].widgets[0].settings.content === workspace.tabs[0].widgets[0].settings.content
    && restored.workspace.tabs[0].widgets[1].settings.items[4].done === workspace.tabs[0].widgets[1].settings.items[4].done
    && restored.workspace.tabs[1].widgets[2].filters.region === 'west'
    && restored.ui.searchQuery === ui.searchQuery
    && restored.ui.selectedWidgetIds[0] === ui.selectedWidgetIds[0]
    && restored.ui.scrollPositions.window === ui.scrollPositions.window
    && restored.ui.sidebarOpen === ui.sidebarOpen

  const snapshots = await listValidWorkspaceSnapshots(workspaceId)
  const recoverySnapshotCount = snapshots.length
  assert.ok(recoverySnapshotCount >= 1)
  assert.equal(restorationAccuracy, true)
  assert.equal(offlineRecoverySuccess, true)

  // A fixed 30 ms delay makes this a controlled simulated-network measurement.
  setOnline(true)
  let acknowledgedVersion = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_url, options) => {
    await new Promise((resolve) => setTimeout(resolve, 30))
    const operation = JSON.parse(options.body)
    acknowledgedVersion += 1
    return new Response(JSON.stringify({ acknowledged: true, version: acknowledgedVersion, operationId: operation.operationId }), { status: 200 })
  }
  started = performance.now()
  let simulatedSyncMs
  try {
    await syncOutbox({ ownerId })
    simulatedSyncMs = performance.now() - started
  } finally {
    globalThis.fetch = originalFetch
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor)
    else delete globalThis.navigator
  }
  assert.equal(await offlineDb.outbox.where('status').anyOf('pending', 'sending').count(), 0)

  console.log(`QA_BENCHMARK ${JSON.stringify({
    runtime: process.version,
    dataset: { tabs: workspace.tabs.length, widgets: workspace.tabs.reduce((count, tab) => count + tab.widgets.length, 0), serializedBytes: Buffer.byteLength(serialized) },
    stateCaptureMs: Number(stateCaptureMs.toFixed(3)),
    stateCapturePipelineMs: Number(stateCapturePipelineMs.toFixed(3)),
    localCapturePersistenceMs: Number(localCapturePersistenceMs.toFixed(3)),
    workspaceOperationPersistenceMs: Number(workspaceOperationPersistenceMs.toFixed(3)),
    simulatedSyncMs: Number(simulatedSyncMs.toFixed(3)),
    synchronizationOperationCount,
    simulatedRequestDelayMs: 30,
    recoveryMs: Number(recoveryMs.toFixed(3)),
    recoverySnapshotCount,
    restorationAccuracy,
    offlineRecoverySuccess,
  })}`)
})
