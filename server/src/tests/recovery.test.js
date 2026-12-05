import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'

process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/persisto_recovery_${randomUUID().replaceAll('-', '')}`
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

test('recovery timeline is owner-scoped and available to another authenticated device session', async () => {
  const email = `recover-${randomUUID()}@example.test`
  const password = 'correct horse battery'
  const signup = await request('/api/auth/register', { method: 'POST', body: { email, name: 'Recovery user', password } })
  assert.equal(signup.response.status, 201)
  const deviceA = signup.cookie
  const created = await request('/api/workspaces', { cookie: deviceA, method: 'POST', body: { name: 'Planning room' } })
  const workspace = created.payload.workspace

  const activated = await request(`/api/workspaces/${workspace._id}/activate`, { cookie: deviceA, method: 'POST' })
  assert.equal(activated.response.status, 204)
  const active = await request('/api/workspaces/recovery/last-active', { cookie: deviceA })
  assert.equal(active.payload.workspaceId, workspace._id)

  const edit = {
    operationId: randomUUID(), workspaceId: workspace._id, deviceId: randomUUID(), baseVersion: 0,
    operationType: 'workspace.update', payload: { changes: { name: 'Recovered planning room' }, baseWorkspace: workspace },
    createdAt: new Date().toISOString(), status: 'pending',
  }
  assert.equal((await request(`/api/workspaces/${workspace._id}/operations`, { cookie: deviceA, method: 'POST', body: edit })).response.status, 200)

  const login = await request('/api/auth/login', { method: 'POST', body: { email, password } })
  assert.equal(login.response.status, 200)
  const deviceB = login.cookie
  const recovery = await request(`/api/workspaces/${workspace._id}/recovery`, { cookie: deviceB })
  assert.equal(recovery.response.status, 200)
  assert.equal(recovery.payload.workspace.name, 'Recovered planning room')
  assert.deepEqual(recovery.payload.snapshots.map((snapshot) => snapshot.version), [1, 0])

  const unauthorized = await request('/api/auth/register', { method: 'POST', body: { email: `other-${randomUUID()}@example.test`, name: 'Other', password } })
  const forbidden = await request(`/api/workspaces/${workspace._id}/recovery`, { cookie: unauthorized.cookie })
  assert.equal(forbidden.response.status, 404)

  // Restore the previous version from Device B as a new, authenticated durable operation.
  const previous = recovery.payload.snapshots[1].workspace
  const restore = {
    ...edit,
    operationId: randomUUID(),
    deviceId: randomUUID(),
    baseVersion: 1,
    payload: { changes: { name: previous.name, status: previous.status, tabs: previous.tabs, activeTabId: previous.activeTabId }, baseWorkspace: recovery.payload.workspace },
  }
  const restored = await request(`/api/workspaces/${workspace._id}/operations`, { cookie: deviceB, method: 'POST', body: restore })
  assert.equal(restored.response.status, 200)
  assert.equal(restored.payload.workspace.name, 'Planning room')
})
