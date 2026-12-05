import { io } from 'socket.io-client'
import { getDeviceId } from './offlineDatabase.js'
import { clearRealtimeSocket, setRealtimeSocket } from './realtimeChannel.js'

function makeSessionId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export async function connectWorkspaceRealtime({ workspaceId, knownVersion, onWorkspace, onStatus, onDevices, onDeviceConnected, onDeviceDisconnected }) {
  const deviceId = await getDeviceId()
  const apiBaseUrl = import.meta.env?.VITE_API_URL ?? window.location.origin
  const socket = io(apiBaseUrl, {
    autoConnect: false,
    withCredentials: true,
    auth: { deviceId, sessionId: makeSessionId() },
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
  })
  setRealtimeSocket(socket, workspaceId)

  socket.on('connect', () => {
    onStatus('connected')
    socket.emit('workspace:join', { workspaceId }, (joined) => {
      if (!joined?.ok) {
        onStatus('error')
        return
      }
      onDevices?.(joined.devices ?? [])
      socket.emit('workspace:sync', { workspaceId, knownVersion })
    })
  })
  socket.on('workspace:updated', (event) => {
    if (event?.workspaceId !== workspaceId || event.deviceId === deviceId || !event.workspace) return
    onWorkspace(event.workspace, { source: 'update', operationId: event.operationId })
  })
  socket.on('workspace:sync:ack', (event) => {
    if (event?.kind === 'snapshot' && event.workspaceId === workspaceId && event.workspace) {
      onWorkspace(event.workspace, { source: 'sync' })
    }
  })
  socket.on('device:connected', (device) => onDeviceConnected?.(device))
  socket.on('device:disconnected', (device) => onDeviceDisconnected?.(device))
  socket.on('disconnect', () => onStatus('disconnected'))
  let refreshingAccess = false
  socket.on('connect_error', (error) => {
    onStatus('error')
    if (refreshingAccess || !/Authentication/i.test(error.message)) return
    refreshingAccess = true
    void fetch(`${apiBaseUrl}/api/auth/refresh`, { method: 'POST', credentials: 'include' })
      .then((response) => { if (response.ok) socket.connect() })
      .catch(() => {})
      .finally(() => { refreshingAccess = false })
  })

  socket.connect()
  return () => {
    clearRealtimeSocket(socket)
    if (socket.connected) socket.emit('workspace:leave', { workspaceId }, () => socket.disconnect())
    else socket.disconnect()
  }
}
