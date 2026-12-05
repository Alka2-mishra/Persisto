import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'

process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/persisto_e2e_${randomUUID().replaceAll('-', '')}`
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
  const startedAt = performance.now()
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const durationMs = performance.now() - startedAt
  const payload = response.status === 204 ? null : await response.json()
  return { response, payload, durationMs, cookie: response.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ') }
}

test('end-to-end account, workspace edit, recovery, cross-device restore, and access checks', async () => {
  const email = `e2e-${randomUUID()}@example.test`
  const password = 'correct horse battery'
  const signup = await request('/api/auth/register', { method: 'POST', body: { email, name: 'E2E user', password } })
  assert.equal(signup.response.status, 201)
  const deviceA = signup.cookie
  assert.equal((await request('/api/auth/me', { cookie: deviceA })).response.status, 200)

  const created = await request('/api/workspaces', { cookie: deviceA, method: 'POST', body: { name: 'End-to-end project' } })
  assert.equal(created.response.status, 201)
  const initialWorkspace = created.payload.workspace
  assert.equal((await request(`/api/workspaces/${initialWorkspace._id}/activate`, { cookie: deviceA, method: 'POST' })).response.status, 204)

  const workingTabs = [{
    id: 'overview', name: 'Overview', widgets: [
      { id: 'notes', type: 'notes', title: 'Working notes', size: 'wide', position: 0, settings: { content: 'Draft saved before interruption' }, filters: {} },
      { id: 'tasks', type: 'taskChecklist', title: 'Next task', size: 'medium', position: 1, settings: { items: [{ id: 'task-a', label: 'Send first draft', done: false }] }, filters: {} },
    ],
  }]
  const operation = {
    operationId: randomUUID(), workspaceId: initialWorkspace._id, deviceId: randomUUID(), baseVersion: 0,
    operationType: 'workspace.update', payload: { changes: { name: 'Draft in progress', status: 'paused', tabs: workingTabs, activeTabId: 'overview' }, baseWorkspace: initialWorkspace },
    createdAt: new Date().toISOString(), status: 'sending',
  }
  const accepted = await request(`/api/workspaces/${initialWorkspace._id}/operations`, { cookie: deviceA, method: 'POST', body: operation })
  assert.equal(accepted.response.status, 200)
  assert.equal(accepted.payload.workspace.tabs[0].widgets[0].settings.content, 'Draft saved before interruption')
  const duplicate = await request(`/api/workspaces/${initialWorkspace._id}/operations`, { cookie: deviceA, method: 'POST', body: operation })
  assert.equal(duplicate.payload.duplicate, true)
  assert.equal(duplicate.payload.version, accepted.payload.version)

  const login = await request('/api/auth/login', { method: 'POST', body: { email, password } })
  assert.equal(login.response.status, 200)
  const deviceB = login.cookie
  const recovery = await request(`/api/workspaces/${initialWorkspace._id}/recovery`, { cookie: deviceB })
  assert.equal(recovery.response.status, 200)
  assert.equal(recovery.payload.workspace.tabs[0].widgets[0].settings.content, 'Draft saved before interruption')
  assert.equal(recovery.payload.snapshots.some((snapshot) => snapshot.version === accepted.payload.version), true)

  const previous = recovery.payload.snapshots.find((snapshot) => snapshot.version === 0).workspace
  const restore = {
    ...operation,
    operationId: randomUUID(),
    deviceId: randomUUID(),
    baseVersion: accepted.payload.version,
    payload: { changes: { name: previous.name, status: previous.status, tabs: previous.tabs, activeTabId: previous.activeTabId }, baseWorkspace: recovery.payload.workspace },
  }
  const restored = await request(`/api/workspaces/${initialWorkspace._id}/operations`, { cookie: deviceB, method: 'POST', body: restore })
  assert.equal(restored.response.status, 200)
  assert.equal(restored.payload.workspace.name, 'End-to-end project')
  assert.equal(restored.payload.version, accepted.payload.version + 1)

  const otherUser = await request('/api/auth/register', { method: 'POST', body: { email: `unauthorized-${randomUUID()}@example.test`, name: 'Other user', password } })
  assert.equal((await request(`/api/workspaces/${initialWorkspace._id}/recovery`, { cookie: otherUser.cookie })).response.status, 404)
  const logout = await request('/api/auth/logout', { method: 'POST', cookie: deviceA })
  assert.equal(logout.response.status, 204)
  assert.equal((await request('/api/auth/me', { cookie: logout.cookie })).response.status, 401)

  console.log(`QA_E2E_METRICS ${JSON.stringify({
    runtime: process.version,
    operationCommitLatencyMs: Number(accepted.durationMs.toFixed(3)),
    crossDeviceRecoveryLatencyMs: Number(recovery.durationMs.toFixed(3)),
    workspaceRestoreLatencyMs: Number(restored.durationMs.toFixed(3)),
    duplicateOperationVersionStable: duplicate.payload.version === accepted.payload.version,
    restoredNoteExact: accepted.payload.workspace.tabs[0].widgets[0].settings.content === 'Draft saved before interruption',
  })}`)
})
