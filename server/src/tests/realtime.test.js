import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import { io as createClient } from 'socket.io-client'
import Workspace from '../models/Workspace.js'

process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/persisto_realtime_${randomUUID().replaceAll('-', '')}`
process.env.JWT_SECRET = randomBytes(32).toString('hex')
process.env.CORS_ORIGINS = 'http://localhost:5173'

let httpServer
let ioServer
let baseUrl

before(async () => {
  const [{ default: app }, { configureWorkspaceSockets }] = await Promise.all([
    import('../app.js'),
    import('../realtime/workspaceSockets.js'),
  ])
  await mongoose.connect(process.env.MONGODB_URI)
  httpServer = createServer(app)
  ioServer = configureWorkspaceSockets(httpServer, app)
  await new Promise((resolve) => httpServer.listen(0, resolve))
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`
})

after(async () => {
  if (ioServer) await ioServer.close()
  if (httpServer?.listening) await new Promise((resolve) => httpServer.close(resolve))
  if (mongoose.connection.readyState) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

async function httpRequest(path, { cookie, method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { response, payload: response.status === 204 ? null : await response.json(), cookie: response.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ') }
}

function connectSocket(cookie, deviceId = randomUUID()) {
  const socket = createClient(baseUrl, {
    autoConnect: false,
    forceNew: true,
    transports: ['websocket'],
    extraHeaders: { cookie },
    auth: { deviceId, sessionId: randomUUID() },
  })
  socket.connect()
  return { socket, deviceId }
}

function waitFor(socket, eventName, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, listener)
      reject(new Error(`Timed out waiting for ${eventName}`))
    }, timeout)
    function listener(payload) {
      clearTimeout(timer)
      resolve(payload)
    }
    socket.once(eventName, listener)
  })
}

function emitAck(socket, eventName, payload, timeout = 3000) {
  return new Promise((resolve, reject) => {
    socket.timeout(timeout).emit(eventName, payload, (error, reply) => error ? reject(error) : resolve(reply))
  })
}

test('authenticated devices join owner-only rooms, sync accepted updates, and safely ignore duplicates', async () => {
  const anonymous = connectSocket('')
  const anonymousError = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for anonymous rejection')), 3000)
    anonymous.socket.once('connect_error', (error) => { clearTimeout(timer); resolve(error) })
  })
  assert.match(anonymousError.message, /Authentication/)
  assert.equal(anonymous.socket.connected, false)
  anonymous.socket.disconnect()

  const registration = await httpRequest('/api/auth/register', {
    method: 'POST',
    body: { email: `realtime-${randomUUID()}@example.test`, name: 'Realtime Owner', password: 'correct horse battery' },
  })
  assert.equal(registration.response.status, 201)
  const ownerCookie = registration.cookie
  const created = await httpRequest('/api/workspaces', { cookie: ownerCookie, method: 'POST', body: { name: 'Realtime demo' } })
  assert.equal(created.response.status, 201)
  const workspaceId = created.payload.workspace._id

  const secondRegistration = await httpRequest('/api/auth/register', {
    method: 'POST',
    body: { email: `other-${randomUUID()}@example.test`, name: 'Other Owner', password: 'another safe password' },
  })
  const first = connectSocket(ownerCookie)
  const second = connectSocket(ownerCookie)
  const unauthorized = connectSocket(secondRegistration.cookie)
  await Promise.all([first, second, unauthorized].map(({ socket }) => waitFor(socket, 'connect')))

  const { socket: firstSocket, deviceId: firstDevice } = first
  const { socket: secondSocket } = second
  const { socket: unauthorizedSocket } = unauthorized
  const unauthorizedJoin = await emitAck(unauthorizedSocket, 'workspace:join', { workspaceId })
  assert.equal(unauthorizedJoin.ok, false)

  const originalFindOne = Workspace.findOne
  Workspace.findOne = () => { throw new Error('simulated database failure') }
  try {
    const failedJoin = await emitAck(first.socket, 'workspace:join', { workspaceId })
    assert.equal(failedJoin.ok, false)
    assert.equal(failedJoin.status, 500)
  } finally {
    Workspace.findOne = originalFindOne
  }

  await emitAck(secondSocket, 'workspace:join', { workspaceId })
  const connectedEvent = waitFor(secondSocket, 'device:connected')
  await emitAck(firstSocket, 'workspace:join', { workspaceId })
  assert.equal((await connectedEvent).deviceId, firstDevice)
  let updateEventCount = 0
  secondSocket.on('workspace:updated', () => { updateEventCount += 1 })

  const syncSnapshot = waitFor(firstSocket, 'workspace:sync:ack')
  await emitAck(firstSocket, 'workspace:sync', { workspaceId, knownVersion: 0 })
  assert.equal((await syncSnapshot).kind, 'snapshot')

  const operation = {
    operationId: randomUUID(),
    workspaceId,
    deviceId: firstDevice,
    baseVersion: 0,
    operationType: 'workspace.update',
    payload: { changes: { tabs: [{ id: 'overview', name: 'Overview', widgets: [{ id: 'chart-1', type: 'revenueChart', title: 'Revenue', size: 'wide', position: 0, settings: { range: '7d' }, filters: {} }] }] } },
    createdAt: new Date().toISOString(),
    status: 'sending',
  }
  const updatedEvent = waitFor(secondSocket, 'workspace:updated')
  const accepted = await emitAck(firstSocket, 'workspace:update', operation)
  assert.equal(accepted.ok, true)
  assert.equal(accepted.version, 1)
  const update = await updatedEvent
  assert.equal(update.operationId, operation.operationId)
  assert.equal(update.workspace.tabs[0].widgets[0].title, 'Revenue')

  const duplicate = await emitAck(firstSocket, 'workspace:update', operation)
  assert.equal(duplicate.ok, true)
  assert.equal(duplicate.duplicate, true)
  const stored = await httpRequest(`/api/workspaces/${workspaceId}`, { cookie: ownerCookie })
  assert.equal(stored.payload.workspace.tabs[0].widgets[0].title, 'Revenue')
  assert.equal(stored.payload.workspace.syncVersion, 1)

  const invalid = await emitAck(firstSocket, 'workspace:update', {
    ...operation,
    operationId: randomUUID(),
    baseVersion: 1,
    payload: { changes: { tabs: [{ id: 'overview', name: 'Overview', widgets: [{ id: 'bad', type: 'unknown', title: 'Bad', size: 'wide', position: 0, settings: {}, filters: {} }] }] } },
  })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.status, 400)

  const restOperation = {
    ...operation,
    operationId: randomUUID(),
    baseVersion: 1,
    payload: { changes: { tabs: [{ id: 'overview', name: 'Overview', widgets: [{ id: 'chart-1', type: 'revenueChart', title: 'Monthly revenue', size: 'wide', position: 0, settings: { range: '30d' }, filters: {} }] }] } },
  }
  const restUpdate = waitFor(secondSocket, 'workspace:updated')
  const restAck = await httpRequest(`/api/workspaces/${workspaceId}/operations`, { cookie: ownerCookie, method: 'POST', body: restOperation })
  assert.equal(restAck.response.status, 200)
  assert.equal((await restUpdate).workspace.tabs[0].widgets[0].title, 'Monthly revenue')
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(updateEventCount, 2)

  const disconnectedEvent = waitFor(secondSocket, 'device:disconnected')
  await emitAck(firstSocket, 'workspace:leave', { workspaceId })
  assert.equal((await disconnectedEvent).sessionId.length > 0, true)
  firstSocket.disconnect()
  secondSocket.disconnect()
  unauthorizedSocket.disconnect()
})
