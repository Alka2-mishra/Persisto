import assert from 'node:assert/strict'
import test from 'node:test'
import { StateCaptureService } from '../client/src/services/stateCapture.js'
import {
  deserializeWorkspaceState,
  normalizeWorkspaceState,
  reconstructWorkspaceState,
  serializeWorkspaceState,
} from './workspaceState.js'

const workspace = {
  _id: 'workspace-1',
  name: 'Launch planning',
  status: 'paused',
  activeTabId: 'overview',
  tabs: [{ id: 'overview', name: 'Overview', widgets: [
    { id: 'notes-1', type: 'notes', title: 'Working notes', size: 'wide', position: 0, settings: { content: 'Unsaved note text' }, filters: {} },
    { id: 'tasks-1', type: 'taskChecklist', title: 'Next up', size: 'medium', position: 1, settings: { items: [{ id: 'task-1', label: 'Finish draft', done: false }] }, filters: {} },
    { id: 'chart-1', type: 'revenueChart', title: 'Revenue', size: 'medium', position: 2, settings: { range: '30d' }, filters: { region: 'west' } },
  ] }],
}

test('serialization round trip reconstructs normalized workspace and UI state', () => {
  const original = normalizeWorkspaceState(workspace, {
    activeWorkspaceId: 'workspace-1', selectedWidgetIds: ['overview:notes-1'], searchQuery: 'launch',
    scrollPositions: { window: 240, sidebar: 18 }, sidebarOpen: false,
  })
  const restored = reconstructWorkspaceState(serializeWorkspaceState(original))
  assert.equal(restored.workspace.activeTabId, 'overview')
  assert.equal(restored.workspace.tabs[0].widgets[0].settings.content, 'Unsaved note text')
  assert.deepEqual(restored.workspace.tabs[0].widgets[1].settings.items[0], { id: 'task-1', label: 'Finish draft', done: false })
  assert.equal(restored.workspace.tabs[0].widgets[2].filters.region, 'west')
  assert.equal(restored.workspace.tabs[0].widgets[0].size, 'wide')
  assert.deepEqual(restored.ui.scrollPositions, { window: 240, sidebar: 18 })
  assert.equal(restored.ui.searchQuery, 'launch')
  assert.equal(restored.ui.sidebarOpen, false)
})

test('deserialization rejects unknown schema versions and malformed state', () => {
  assert.throws(() => deserializeWorkspaceState('{"schemaVersion":99}'), /Unsupported workspace state schema version/)
  assert.throws(() => deserializeWorkspaceState('{"schemaVersion":1}'), /malformed/)
})

test('capture service debounces, tracks dirty state, and skips unchanged snapshots', async () => {
  const writes = []
  const dirtyChanges = []
  const service = new StateCaptureService({
    delay: 10,
    onCapture: async (serialized, state) => writes.push({ serialized, state }),
    onDirtyChange: (dirty) => dirtyChanges.push(dirty),
  })
  service.schedule(workspace, { searchQuery: 'old' })
  assert.equal(dirtyChanges.at(-1), true)
  service.schedule(workspace, { searchQuery: 'latest' })
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(writes.length, 1)
  assert.equal(writes[0].state.ui.searchQuery, 'latest')
  assert.ok(writes[0].state.stateId)
  assert.ok(Number.isFinite(Date.parse(writes[0].state.capturedAt)))
  assert.deepEqual(dirtyChanges, [true, false])

  service.schedule(workspace, { searchQuery: 'latest' })
  await service.flush()
  assert.equal(writes.length, 1)
  service.dispose()
})

