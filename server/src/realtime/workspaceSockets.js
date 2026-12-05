import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { Server } from 'socket.io'
import Workspace from '../models/Workspace.js'
import { processWorkspaceOperation } from '../routes/workspaces.js'
import { readCookie } from '../utils/cookies.js'

const workspaceRoom = (workspaceId) => `workspace:${workspaceId}`

function publicWorkspace(workspace) {
  return {
    _id: String(workspace._id),
    name: workspace.name,
    status: workspace.status,
    tabs: workspace.tabs,
    activeTabId: workspace.activeTabId,
    syncVersion: workspace.syncVersion ?? 0,
    updatedAt: workspace.updatedAt,
  }
}

function acknowledgement(callback, payload) {
  if (typeof callback === 'function') callback(payload)
}

function onSocketEvent(socket, eventName, handler) {
  socket.on(eventName, (...args) => {
    Promise.resolve().then(() => handler(...args)).catch(() => {
      const input = args[0] ?? {}
      const reply = { ok: false, status: 500, error: 'Workspace synchronization failed.' }
      if (eventName === 'workspace:update') {
        socket.emit('workspace:sync:ack', { kind: 'operation', operationId: input.operationId, ...reply })
      } else if (eventName === 'workspace:sync') {
        socket.emit('workspace:sync:ack', reply)
      }
      acknowledgement(args.at(-1), reply)
    })
  })
}

export function configureWorkspaceSockets(httpServer, app) {
  const allowedOrigins = (process.env.CORS_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean)
  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true)
        return callback(new Error('Origin is not allowed.'))
      },
      credentials: true,
    },
  })
  app.set('io', io)

  io.use(async (socket, next) => {
    try {
      const accessToken = readCookie(socket.handshake.headers.cookie, 'persisto_access')
      if (!accessToken || !process.env.JWT_SECRET) return next(new Error('Authentication required.'))
      const token = jwt.verify(accessToken, process.env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'persisto' })
      if (!mongoose.isValidObjectId(token.sub)) return next(new Error('Authentication required.'))
      const deviceId = socket.handshake.auth?.deviceId
      const sessionId = socket.handshake.auth?.sessionId
      if (typeof deviceId !== 'string' || deviceId.length < 1 || deviceId.length > 120
        || typeof sessionId !== 'string' || sessionId.length < 1 || sessionId.length > 120) {
        return next(new Error('A valid device session is required.'))
      }
      socket.data.userId = token.sub
      socket.data.deviceId = deviceId
      socket.data.sessionId = sessionId
      socket.data.joinedWorkspaces = new Set()
      return next()
    } catch {
      return next(new Error('Authentication required.'))
    }
  })

  io.on('connection', (socket) => {
    onSocketEvent(socket, 'workspace:join', async (input, callback) => {
      const workspaceId = input?.workspaceId
      if (typeof workspaceId !== 'string' || !mongoose.isValidObjectId(workspaceId)) {
        acknowledgement(callback, { ok: false, error: 'Workspace not found.' })
        return
      }
      const workspace = await Workspace.findOne({ _id: workspaceId, owner: socket.data.userId }).select('syncVersion')
      if (!workspace) {
        acknowledgement(callback, { ok: false, error: 'Workspace not found.' })
        return
      }
      const room = workspaceRoom(workspaceId)
      const alreadyJoined = socket.data.joinedWorkspaces.has(workspaceId)
      await socket.join(room)
      socket.data.joinedWorkspaces.add(workspaceId)
      if (!alreadyJoined) {
        socket.to(room).emit('device:connected', {
          workspaceId,
          deviceId: socket.data.deviceId,
          sessionId: socket.data.sessionId,
          connectedAt: new Date().toISOString(),
        })
      }
      const devices = await io.in(room).fetchSockets()
      acknowledgement(callback, {
        ok: true,
        workspaceId,
        version: workspace.syncVersion ?? 0,
        devices: devices.map((device) => ({ deviceId: device.data.deviceId, sessionId: device.data.sessionId })),
      })
    })

    onSocketEvent(socket, 'workspace:leave', async (input, callback) => {
      const workspaceId = input?.workspaceId
      if (typeof workspaceId !== 'string' || !socket.data.joinedWorkspaces.has(workspaceId)) {
        acknowledgement(callback, { ok: false, error: 'Workspace room is not joined.' })
        return
      }
      const room = workspaceRoom(workspaceId)
      await socket.leave(room)
      socket.data.joinedWorkspaces.delete(workspaceId)
      socket.to(room).emit('device:disconnected', {
        workspaceId,
        deviceId: socket.data.deviceId,
        sessionId: socket.data.sessionId,
        disconnectedAt: new Date().toISOString(),
      })
      acknowledgement(callback, { ok: true, workspaceId })
    })

    onSocketEvent(socket, 'workspace:sync', async (input, callback) => {
      const workspaceId = input?.workspaceId
      if (typeof workspaceId !== 'string' || !socket.data.joinedWorkspaces.has(workspaceId)) {
        acknowledgement(callback, { ok: false, error: 'Join the workspace before syncing.' })
        return
      }
      const workspace = await Workspace.findOne({ _id: workspaceId, owner: socket.data.userId }).select('-appliedOperations')
      if (!workspace) {
        await socket.leave(workspaceRoom(workspaceId))
        socket.data.joinedWorkspaces.delete(workspaceId)
        acknowledgement(callback, { ok: false, error: 'Workspace not found.' })
        return
      }
      const snapshot = {
        ok: true,
        kind: 'snapshot',
        workspaceId,
        version: workspace.syncVersion ?? 0,
        workspace: publicWorkspace(workspace),
      }
      socket.emit('workspace:sync:ack', snapshot)
      acknowledgement(callback, snapshot)
    })

    onSocketEvent(socket, 'workspace:update', async (operation, callback) => {
      const workspaceId = operation?.workspaceId
      if (typeof workspaceId !== 'string' || !socket.data.joinedWorkspaces.has(workspaceId)) {
        const rejected = { ok: false, status: 403, error: 'Join the workspace before updating it.' }
        socket.emit('workspace:sync:ack', { ...rejected, operationId: operation?.operationId })
        acknowledgement(callback, rejected)
        return
      }
      if (operation.deviceId !== socket.data.deviceId) {
        const rejected = { ok: false, status: 400, error: 'Operation device does not match this session.' }
        socket.emit('workspace:sync:ack', { ...rejected, operationId: operation?.operationId })
        acknowledgement(callback, rejected)
        return
      }
      // Recheck owner access for every write, even after joining the room.
      const result = await processWorkspaceOperation(workspaceId, socket.data.userId, operation)
      const reply = { ok: result.status === 200, status: result.status, ...result.payload }
      if (result.accepted) {
        socket.to(workspaceRoom(workspaceId)).emit('workspace:updated', {
          workspaceId,
          operationId: operation.operationId,
          deviceId: socket.data.deviceId,
          sessionId: socket.data.sessionId,
          version: result.payload.version,
          workspace: result.workspace,
        })
      }
      socket.emit('workspace:sync:ack', { kind: 'operation', operationId: operation.operationId, ...reply })
      acknowledgement(callback, reply)
    })

    socket.on('disconnecting', () => {
      for (const room of socket.rooms) {
        if (!room.startsWith('workspace:')) continue
        socket.to(room).emit('device:disconnected', {
          workspaceId: room.slice('workspace:'.length),
          deviceId: socket.data.deviceId,
          sessionId: socket.data.sessionId,
          disconnectedAt: new Date().toISOString(),
        })
      }
    })
  })

  return io
}
