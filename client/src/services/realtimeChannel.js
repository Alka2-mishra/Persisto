let activeSocket = null
let activeWorkspaceId = null

export function setRealtimeSocket(socket, workspaceId) {
  activeSocket = socket
  activeWorkspaceId = workspaceId
}

export function clearRealtimeSocket(socket) {
  if (activeSocket !== socket) return
  activeSocket = null
  activeWorkspaceId = null
}

export function sendRealtimeOperation(operation) {
  if (!activeSocket?.connected || activeWorkspaceId !== operation.workspaceId) return null
  return new Promise((resolve) => {
    activeSocket.timeout(7000).emit('workspace:update', operation, (error, reply) => {
      if (error) return resolve(null)
      resolve(reply ?? null)
    })
  })
}
