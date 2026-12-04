import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'

process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/persisto_test_${randomUUID().replaceAll('-', '')}`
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

async function request(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const payload = response.status === 204 ? null : await response.json()
  return { response, payload }
}

test('authenticated owners can create, edit, search, restore, and delete serialized workspaces', async () => {
  const rejected = await request('/api/workspaces')
  assert.equal(rejected.response.status, 401)

  const invalidRegistration = await request('/api/auth/register', {
    method: 'POST',
    body: { email: 'bad-email', displayName: 'Demo', password: 'short' },
  })
  assert.equal(invalidRegistration.response.status, 400)

  const firstSignup = await request('/api/auth/register', {
    method: 'POST',
    body: { email: `owner-${randomUUID()}@example.test`, displayName: 'Workspace Owner', password: 'correct horse battery' },
  })
  assert.equal(firstSignup.response.status, 201)
  assert.equal('passwordHash' in firstSignup.payload.user, false)
  const ownerToken = firstSignup.payload.token

  const initialList = await request('/api/workspaces', { token: ownerToken })
  assert.equal(initialList.response.status, 200)
  assert.equal(initialList.payload.workspaces.length, 1)
  const demo = initialList.payload.workspaces[0]
  assert.equal(demo.tabs[0].widgets.length, 6)

  const search = await request('/api/workspaces?q=product', { token: ownerToken })
  assert.equal(search.payload.workspaces.length, 1)
  const emptySearch = await request('/api/workspaces?q=missing', { token: ownerToken })
  assert.equal(emptySearch.payload.workspaces.length, 0)

  const invalidCreate = await request('/api/workspaces', {
    token: ownerToken,
    method: 'POST',
    body: { name: '   ' },
  })
  assert.equal(invalidCreate.response.status, 400)

  const created = await request('/api/workspaces', {
    token: ownerToken,
    method: 'POST',
    body: { name: 'Research lab' },
  })
  assert.equal(created.response.status, 201)
  const workspaceId = created.payload.workspace._id

  const serializedTab = {
    id: 'notes',
    name: 'Notes',
    widgets: [{
      id: 'notes-one',
      type: 'notes',
      title: 'Field notes',
      size: 'medium',
      position: 0,
      settings: { content: 'Interview findings\nNext: share synthesis' },
      filters: {},
    }],
  }
  const updated = await request(`/api/workspaces/${workspaceId}`, {
    token: ownerToken,
    method: 'PATCH',
    body: { name: 'Research sprint', status: 'paused', tabs: [serializedTab], activeTabId: 'notes' },
  })
  assert.equal(updated.response.status, 200)
  assert.equal(updated.payload.workspace.name, 'Research sprint')
  assert.equal(updated.payload.workspace.status, 'paused')

  const restored = await request(`/api/workspaces/${workspaceId}`, { token: ownerToken })
  assert.equal(restored.payload.workspace.activeTabId, 'notes')
  assert.equal(restored.payload.workspace.tabs[0].widgets[0].settings.content, 'Interview findings\nNext: share synthesis')

  const invalidWidget = await request(`/api/workspaces/${workspaceId}`, {
    token: ownerToken,
    method: 'PATCH',
    body: { tabs: [{ ...serializedTab, widgets: [{ ...serializedTab.widgets[0], type: 'unknown' }] }] },
  })
  assert.equal(invalidWidget.response.status, 400)

  const secondSignup = await request('/api/auth/register', {
    method: 'POST',
    body: { email: `other-${randomUUID()}@example.test`, displayName: 'Other User', password: 'another safe password' },
  })
  assert.equal(secondSignup.response.status, 201)
  const forbiddenRead = await request(`/api/workspaces/${workspaceId}`, { token: secondSignup.payload.token })
  assert.equal(forbiddenRead.response.status, 404)
  const forbiddenDelete = await request(`/api/workspaces/${workspaceId}`, { token: secondSignup.payload.token, method: 'DELETE' })
  assert.equal(forbiddenDelete.response.status, 404)

  const deleted = await request(`/api/workspaces/${workspaceId}`, { token: ownerToken, method: 'DELETE' })
  assert.equal(deleted.response.status, 204)
  const missingAfterDelete = await request(`/api/workspaces/${workspaceId}`, { token: ownerToken })
  assert.equal(missingAfterDelete.response.status, 404)
})