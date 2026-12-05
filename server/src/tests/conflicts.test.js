import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import { normalizeWorkspaceState } from '../../../shared/workspaceState.js'

process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/persisto_conflicts_${randomUUID().replaceAll('-', '')}`
process.env.JWT_SECRET = randomBytes(32).toString('hex')

let server
let baseUrl

before(async () => {
  const { default: app } = await import('../app.js')
  await mongoose.connect(process.env.MONGODB_URI)
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  if (mongoose.connection.readyState) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

async function request(path, { cookie, method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { response, payload: response.status === 204 ? null : await response.json(), cookie: response.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ') }
}

async function setupWorkspace() {
  const signup = await request('/api/auth/register', {
    method: 'POST', body: { email: `conflict-${randomUUID()}@example.test`, name: 'Conflict tester', password: 'correct horse battery' },
  })
  assert.equal(signup.response.status, 201)
  const created = await request('/api/workspaces', { cookie: signup.cookie, method: 'POST', body: { name: 'Conflict demo' } })
  return { cookie: signup.cookie, workspace: created.payload.workspace }
}

function operation(workspace, changes, { operationId = randomUUID(), baseVersion = workspace.syncVersion ?? 0, deviceId = randomUUID(), baseWorkspace = workspace } = {}) {
  return {
    operationId, workspaceId: workspace._id, deviceId, baseVersion,
    operationType: 'workspace.update', payload: { changes, baseWorkspace },
    createdAt: new Date().toISOString(), status: 'pending',
  }
}

async function send(cookie, op) {
  return request(`/api/workspaces/${op.workspaceId}/operations`, { cookie, method: 'POST', body: op })
}

test('automatically merges independent edits, tracks history, and retries duplicate operations idempotently', async () => {
  const { cookie, workspace } = await setupWorkspace()
  const deviceA = operation(workspace, { name: 'Device A title' })
  const acceptedA = await send(cookie, deviceA)
  assert.equal(acceptedA.response.status, 200)
  assert.equal(acceptedA.payload.version, 1)

  const deviceB = operation(workspace, { status: 'paused' })
  const acceptedB = await send(cookie, deviceB)
  assert.equal(acceptedB.response.status, 200)
  assert.equal(acceptedB.payload.merged, true)
  assert.equal(acceptedB.payload.workspace.name, 'Device A title')
  assert.equal(acceptedB.payload.workspace.status, 'paused')

  const repeated = await send(cookie, deviceB)
  assert.equal(repeated.response.status, 200)
  assert.equal(repeated.payload.duplicate, true)
  assert.equal(repeated.payload.version, 2)

  const history = await request(`/api/workspaces/${workspace._id}/history`, { cookie })
  assert.equal(history.payload.history.length, 2)
  assert.equal(history.payload.history[1].operationId, deviceB.operationId)
  assert.equal(history.payload.history[1].baseVersion, 0)
  assert.equal(history.payload.history[1].changedPaths.includes('/status'), true, JSON.stringify(history.payload.history[1].changedPaths))
})

test('reports overlapping edits with explicit choices and never overwrites the newer version', async () => {
  const { cookie, workspace } = await setupWorkspace()
  const deviceA = operation(workspace, { name: 'Device A title' })
  const acceptedA = await send(cookie, deviceA)
  assert.equal(acceptedA.response.status, 200, JSON.stringify(acceptedA.payload))
  const deviceB = operation(workspace, { name: 'Device B title' })
  const conflict = await send(cookie, deviceB)
  assert.equal(conflict.response.status, 409)
  assert.deepEqual(conflict.payload.conflict.conflicts.map((item) => item.path), ['/name'])
  assert.equal(conflict.payload.conflict.localWorkspace.name, 'Device B title')
  assert.equal(conflict.payload.conflict.currentWorkspace.name, 'Device A title')

  const unchanged = await request(`/api/workspaces/${workspace._id}`, { cookie })
  assert.equal(unchanged.payload.workspace.name, 'Device A title')
  assert.equal(unchanged.payload.workspace.syncVersion, 1)

  // Reconnection retries return the same durable conflict until an explicit resolution operation is sent.
  const repeated = await send(cookie, deviceB)
  assert.equal(repeated.response.status, 409)
  assert.equal(repeated.payload.conflict.currentVersion, 1)
})

test('merges independent widget configuration paths and reports the exact overlapping field', async () => {
  const { cookie, workspace: created } = await setupWorkspace()
  const seeded = await request(`/api/workspaces/${created._id}`, {
    cookie, method: 'PATCH', body: { tabs: [{ id: 'overview', name: 'Overview', widgets: [{ id: 'chart', type: 'revenueChart', title: 'Revenue', size: 'wide', position: 0, settings: { range: '7d' }, filters: {} }] }] },
  })
  assert.equal(seeded.response.status, 200, JSON.stringify(seeded.payload))
  const workspace = seeded.payload.workspace
  const baseTab = workspace.tabs[0]
  const baseWidget = baseTab.widgets[0]
  const editTabs = (widget) => workspace.tabs.map((tab) => tab.id === baseTab.id
    ? { ...tab, widgets: tab.widgets.map((item) => item.id === baseWidget.id ? widget : item) }
    : tab)
  const titleWidget = { ...baseWidget, title: 'Device A revenue' }
  const deviceA = operation(workspace, { tabs: editTabs(titleWidget) })
  const acceptedWidgetA = await send(cookie, deviceA)
  assert.equal(acceptedWidgetA.response.status, 200, JSON.stringify(acceptedWidgetA.payload))

  const configWidget = { ...baseWidget, settings: { ...(baseWidget.settings ?? {}), range: '30d' } }
  const deviceB = operation(workspace, { tabs: editTabs(configWidget) })
  const independent = await send(cookie, deviceB)
  assert.equal(independent.response.status, 200)
  assert.equal(independent.payload.workspace.tabs[0].widgets[0].title, 'Device A revenue')
  assert.equal(independent.payload.workspace.tabs[0].widgets[0].settings.range, '30d')

  const sameFieldWidget = { ...baseWidget, title: 'Device B revenue' }
  const collision = await send(cookie, operation(workspace, { tabs: editTabs(sameFieldWidget) }))
  assert.equal(collision.response.status, 409)
  assert.equal(collision.payload.conflict.conflicts.some((item) => item.path.endsWith('/title')), true)
})

test('rebases stale capture operations onto committed workspace data', async () => {
  const { cookie, workspace } = await setupWorkspace()
  const edit = operation(workspace, { name: 'Committed name' })
  assert.equal((await send(cookie, edit)).response.status, 200)
  const capturedState = normalizeWorkspaceState(workspace, { searchQuery: 'offline query', sidebarOpen: false })
  const captureOperation = {
    operationId: randomUUID(), workspaceId: workspace._id, deviceId: randomUUID(), baseVersion: 0,
    operationType: 'capture.update', payload: { state: capturedState },
    createdAt: new Date().toISOString(), status: 'pending',
  }
  const saved = await send(cookie, captureOperation)
  assert.equal(saved.response.status, 200)
  assert.equal(saved.payload.merged, true)
  assert.equal(saved.payload.version, 2)
  const latest = await request(`/api/workspaces/${workspace._id}`, { cookie })
  assert.equal(latest.payload.workspace.name, 'Committed name')
  assert.equal(latest.payload.workspace.captureState.workspace.name, 'Committed name')
  assert.equal(latest.payload.workspace.captureState.ui.searchQuery, 'offline query')
})

test('merges concurrent updates with compare-and-swap retries and rejects stale bases when history is unavailable', async () => {
  const { cookie, workspace } = await setupWorkspace()
  const first = operation(workspace, { name: 'Concurrent name' })
  const second = operation(workspace, { status: 'paused' })
  const results = await Promise.all([send(cookie, first), send(cookie, second)])
  assert.equal(results.every((result) => result.response.status === 200), true)
  const finalState = await request(`/api/workspaces/${workspace._id}`, { cookie })
  assert.equal(finalState.payload.workspace.name, 'Concurrent name')
  assert.equal(finalState.payload.workspace.status, 'paused')
  assert.equal(finalState.payload.workspace.syncVersion, 2)

  const { default: Workspace } = await import('../models/Workspace.js')
  await Workspace.updateOne({ _id: workspace._id }, { $set: { operationHistory: [] } })
  const oldBase = operation(workspace, { status: 'syncing' }, { baseVersion: 0 })
  const stale = await send(cookie, oldBase)
  assert.equal(stale.response.status, 409)
  assert.equal(stale.payload.conflict.conflicts[0].reason, 'base-version-unavailable')
  const futureBase = await send(cookie, operation(workspace, { status: 'syncing' }, { baseVersion: 99 }))
  assert.equal(futureBase.response.status, 409)
})
