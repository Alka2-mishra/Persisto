import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import { normalizeWorkspaceState } from '../../../shared/workspaceState.js'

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

async function request(path, { token, cookie, method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const payload = response.status === 204 ? null : await response.json()
  return { response, payload, cookie: response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') }
}

test('authenticated owners can create, edit, search, restore, and delete serialized workspaces', async () => {
  const rejected = await request('/api/workspaces')
  assert.equal(rejected.response.status, 401)
  const malformedAccessCookie = await request('/api/workspaces', { cookie: 'persisto_access=%E0%A4%A' })
  assert.equal(malformedAccessCookie.response.status, 401)
  const malformedSessionCookie = await request('/api/auth/session', { cookie: 'persisto_access=%E0%A4%A; persisto_refresh=%E0%A4%A' })
  assert.equal(malformedSessionCookie.response.status, 200)
  assert.equal(malformedSessionCookie.payload.user, null)
  const anonymousSession = await request('/api/auth/session')
  assert.equal(anonymousSession.response.status, 200)
  assert.equal(anonymousSession.payload.user, null)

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
  const ownerCookie = firstSignup.cookie
  const activeSession = await request('/api/auth/session', { cookie: ownerCookie })
  assert.equal(activeSession.response.status, 200)
  assert.equal(activeSession.payload.user.id, firstSignup.payload.user.id)
  const badLogin = await request('/api/auth/login', { method: 'POST', body: { email: `owner-${randomUUID()}@example.test`, password: 'wrong password' } })
  assert.equal(badLogin.response.status, 401)
  const invalidLogin = await request('/api/auth/login', { method: 'POST', body: { email: firstSignup.payload.user.email, password: 'wrong password' } })
  assert.equal(invalidLogin.response.status, 401)
  const login = await request('/api/auth/login', { method: 'POST', body: { email: firstSignup.payload.user.email, password: 'correct horse battery' } })
  assert.equal(login.response.status, 200)
  assert.equal('passwordHash' in login.payload.user, false)
  const ownerCookieForLogin = login.cookie
  const refreshed = await request('/api/auth/refresh', { method: 'POST', cookie: ownerCookie })
  assert.equal(refreshed.response.status, 200)
  assert.notEqual(refreshed.cookie, ownerCookie)
  const activeOwnerCookie = refreshed.cookie
  const reusedRefresh = await request('/api/auth/refresh', { method: 'POST', cookie: ownerCookie })
  assert.equal(reusedRefresh.response.status, 401)
  const profile = await request('/api/auth/me', { cookie: refreshed.cookie })
  assert.equal(profile.response.status, 200)
  assert.equal('passwordHash' in profile.payload.user, false)

  const initialList = await request('/api/workspaces', { cookie: activeOwnerCookie })
  assert.equal(initialList.response.status, 200)
  assert.equal(initialList.payload.workspaces.length, 1)
  const demo = initialList.payload.workspaces[0]
  assert.equal(demo.tabs[0].widgets.length, 6)

  const search = await request('/api/workspaces?q=product', { cookie: activeOwnerCookie })
  assert.equal(search.payload.workspaces.length, 1)
  const emptySearch = await request('/api/workspaces?q=missing', { cookie: activeOwnerCookie })
  assert.equal(emptySearch.payload.workspaces.length, 0)

  const invalidCreate = await request('/api/workspaces', {
    cookie: activeOwnerCookie,
    method: 'POST',
    body: { name: '   ' },
  })
  assert.equal(invalidCreate.response.status, 400)

  const created = await request('/api/workspaces', {
    cookie: activeOwnerCookie,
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
    cookie: activeOwnerCookie,
    method: 'PATCH',
    body: { name: 'Research sprint', status: 'paused', tabs: [serializedTab], activeTabId: 'notes' },
  })
  assert.equal(updated.response.status, 200)
  assert.equal(updated.payload.workspace.name, 'Research sprint')
  assert.equal(updated.payload.workspace.status, 'paused')

  const restored = await request(`/api/workspaces/${workspaceId}`, { cookie: activeOwnerCookie })
  assert.equal(restored.payload.workspace.activeTabId, 'notes')
  assert.equal(restored.payload.workspace.tabs[0].widgets[0].settings.content, 'Interview findings\nNext: share synthesis')

  const captureState = normalizeWorkspaceState(restored.payload.workspace, {
    activeWorkspaceId: workspaceId,
    selectedWidgetIds: ['notes:notes-one'],
    searchQuery: 'research',
    scrollPositions: { window: 80 },
    sidebarOpen: false,
  })
  const captured = await request(`/api/workspaces/${workspaceId}/state`, { cookie: activeOwnerCookie, method: 'PUT', body: { state: captureState } })
  assert.equal(captured.response.status, 204, JSON.stringify(captured.payload))
  const restoredCapture = await request(`/api/workspaces/${workspaceId}`, { cookie: activeOwnerCookie })
  assert.equal(restoredCapture.payload.workspace.captureState.stateId, captureState.stateId)
  assert.equal(restoredCapture.payload.workspace.captureState.ui.searchQuery, 'research')
  const invalidCapture = await request(`/api/workspaces/${workspaceId}/state`, {
    cookie: activeOwnerCookie,
    method: 'PUT',
    body: { state: { ...captureState, schemaVersion: 7 } },
  })
  assert.equal(invalidCapture.response.status, 400)

  const operation = {
    operationId: randomUUID(),
    workspaceId,
    deviceId: randomUUID(),
    baseVersion: restoredCapture.payload.workspace.syncVersion,
    operationType: 'workspace.update',
    payload: { changes: { status: 'active' } },
    createdAt: new Date().toISOString(),
    status: 'sending',
  }
  const operationResult = await request(`/api/workspaces/${workspaceId}/operations`, { cookie: activeOwnerCookie, method: 'POST', body: operation })
  assert.equal(operationResult.response.status, 200)
  assert.equal(operationResult.payload.acknowledged, true)
  assert.equal(operationResult.payload.version, operation.baseVersion + 1)
  const operationRetry = await request(`/api/workspaces/${workspaceId}/operations`, { cookie: activeOwnerCookie, method: 'POST', body: operation })
  assert.equal(operationRetry.response.status, 200)
  assert.equal(operationRetry.payload.duplicate, true)
  assert.equal(operationRetry.payload.version, operationResult.payload.version)
  const staleOperation = await request(`/api/workspaces/${workspaceId}/operations`, {
    cookie: activeOwnerCookie,
    method: 'POST',
    body: { ...operation, operationId: randomUUID(), baseVersion: 0 },
  })
  assert.equal(staleOperation.response.status, 409)

  const invalidWidget = await request(`/api/workspaces/${workspaceId}`, {
    cookie: activeOwnerCookie,
    method: 'PATCH',
    body: { tabs: [{ ...serializedTab, widgets: [{ ...serializedTab.widgets[0], type: 'unknown' }] }] },
  })
  assert.equal(invalidWidget.response.status, 400)

  const secondSignup = await request('/api/auth/register', {
    method: 'POST',
    body: { email: `other-${randomUUID()}@example.test`, displayName: 'Other User', password: 'another safe password' },
  })
  assert.equal(secondSignup.response.status, 201)
  const forbiddenRead = await request(`/api/workspaces/${workspaceId}`, { cookie: secondSignup.cookie })
  assert.equal(forbiddenRead.response.status, 404)
  const forbiddenDelete = await request(`/api/workspaces/${workspaceId}`, { cookie: secondSignup.cookie, method: 'DELETE' })
  assert.equal(forbiddenDelete.response.status, 404)

  const deleted = await request(`/api/workspaces/${workspaceId}`, { cookie: activeOwnerCookie, method: 'DELETE' })
  assert.equal(deleted.response.status, 204)
  const missingAfterDelete = await request(`/api/workspaces/${workspaceId}`, { cookie: activeOwnerCookie })
  assert.equal(missingAfterDelete.response.status, 404)

  const logout = await request('/api/auth/logout', { method: 'POST', cookie: ownerCookieForLogin })
  assert.equal(logout.response.status, 204)
  const protectedAfterLogout = await request('/api/auth/me', { cookie: logout.cookie })
  assert.equal(protectedAfterLogout.response.status, 401)
})
