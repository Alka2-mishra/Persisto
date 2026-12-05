import { create } from 'zustand'
import {
  cacheRemoteWorkspaces,
  getOfflineWorkspace,
  getLastActiveWorkspace,
  listOfflineConflicts,
  listRecoverableOperations,
  listValidWorkspaceSnapshots,
  listOfflineWorkspaces,
  loadOfflineProfile,
  offlineDb,
  pendingOperationCount,
  persistWorkspaceCapture,
  persistWorkspaceUpdate,
  reconcileRealtimeWorkspace,
  recoverSendingOperations,
  removeOfflineWorkspace,
  resolveOfflineConflict,
  removeOfflineProfile,
  setLastActiveWorkspace,
  requestPersistentStorage,
  saveOfflineProfile,
  scheduleOutboxSync,
  subscribeNetwork,
  syncOutbox,
} from '../services/offlineDatabase.js'
import { deserializeWorkspaceState, normalizeWorkspaceState, reconstructWorkspaceState } from '../../../shared/workspaceState.js'

const apiBaseUrl = import.meta.env.VITE_API_URL ?? ''
let sessionRestorePromise = null

async function request(path, { method = 'GET', body, retry = true } = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  if (response.status === 401 && retry && path !== '/api/auth/refresh' && path !== '/api/auth/login' && path !== '/api/auth/register') {
    const refreshed = await fetch(`${apiBaseUrl}/api/auth/refresh`, { method: 'POST', credentials: 'include' })
    if (refreshed.ok) return request(path, { method, body, retry: false })
  }
  const payload = response.status === 204 ? null : await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload?.error ?? 'Something went wrong. Please try again.')
  return payload
}

export const useWorkspaceStore = create((set, get) => ({
  user: null,
  online: globalThis.navigator?.onLine !== false,
  syncStatus: 'synced',
  pendingOperations: 0,
  realtimeStatus: 'disconnected',
  conflicts: [],
  realtimeDevices: [],
  sessionReady: false,
  setSessionReady: (value) => set({ sessionReady: value }),
  workspaces: [],
  preferredWorkspaceId: null,
  loading: false,
  authenticate: async (mode, form) => {
    const payload = await request(`/api/auth/${mode}`, { method: 'POST', body: form })
    await saveOfflineProfile(payload.user)
    set({ user: payload.user })
    return payload.user
  },
  restoreSession: () => {
    if (sessionRestorePromise) return sessionRestorePromise
    sessionRestorePromise = (async () => {
      try {
        const payload = await request('/api/auth/session')
        await saveOfflineProfile(payload.user)
        set({ user: payload.user, online: true })
        return payload.user
      } catch {
        const user = await loadOfflineProfile().catch(() => null)
        set({ user, online: globalThis.navigator?.onLine !== false, syncStatus: globalThis.navigator?.onLine === false ? 'offline' : user ? 'auth-required' : 'synced' })
        return user
      }
    })()
    return sessionRestorePromise
  },
  logout: async () => {
    const userId = get().user?.id
    try { await request('/api/auth/logout', { method: 'POST', retry: false }) } catch { /* Local sign out still works offline. */ }
    await removeOfflineProfile(userId)
    set({ user: null, workspaces: [], loading: false, syncStatus: 'synced', pendingOperations: 0 })
  },
  clearSession: () => set({ user: null, workspaces: [], loading: false }),
  loadWorkspaces: async () => {
    if (!get().user) return []
    const ownerId = get().user.id
    set({ loading: true })
    try {
      const payload = await request('/api/workspaces')
      const workspaces = await cacheRemoteWorkspaces(ownerId, payload.workspaces)
      const recovery = await request('/api/workspaces/recovery/last-active').catch(() => null)
      const localPreferred = await getLastActiveWorkspace(ownerId)
      const preferredWorkspaceId = recovery?.workspaceId && workspaces.some((item) => item._id === recovery.workspaceId)
        ? recovery.workspaceId
        : localPreferred && workspaces.some((item) => item._id === localPreferred) ? localPreferred : workspaces[0]?._id ?? null
      if (preferredWorkspaceId) await setLastActiveWorkspace(ownerId, preferredWorkspaceId)
      set({ workspaces, loading: false, online: true, preferredWorkspaceId })
      void get().syncPending()
      return workspaces
    } catch (error) {
      const workspaces = await listOfflineWorkspaces(ownerId).catch(() => [])
      const localPreferred = await getLastActiveWorkspace(ownerId)
      const preferredWorkspaceId = localPreferred && workspaces.some((item) => item._id === localPreferred) ? localPreferred : workspaces[0]?._id ?? null
      set({ workspaces, loading: false, online: globalThis.navigator?.onLine !== false, syncStatus: globalThis.navigator?.onLine === false ? 'offline' : get().syncStatus, preferredWorkspaceId })
      if (workspaces.length || globalThis.navigator?.onLine === false) return workspaces
      if (/Authentication|required|expired/i.test(error.message)) get().clearSession()
      throw error
    }
  },
  createWorkspace: async (name) => {
    const payload = await request('/api/workspaces', { method: 'POST', body: { name } })
    const ownerId = get().user.id
    await cacheRemoteWorkspaces(ownerId, [payload.workspace])
    set((state) => ({ workspaces: [payload.workspace, ...state.workspaces.filter((item) => item._id !== payload.workspace._id)] }))
    return payload.workspace
  },
  updateWorkspace: async (workspaceId, changes, options = {}) => {
    const result = await persistWorkspaceUpdate({ ownerId: get().user.id, workspaceId, changes, coalesce: options.coalesce !== false })
    const workspace = { ...result.workspace, localSyncStatus: 'pending' }
    set((state) => ({ workspaces: state.workspaces.map((item) => item._id === workspaceId ? workspace : item), syncStatus: 'pending' }))
    get().scheduleSync()
    return workspace
  },
  saveWorkspaceCapture: async (workspaceId, state) => {
    await persistWorkspaceCapture({ ownerId: get().user.id, workspaceId, state })
    set({ syncStatus: 'pending' })
    get().scheduleSync()
  },
  loadWorkspace: async (workspaceId) => {
    const ownerId = get().user.id
    try {
      const payload = await request(`/api/workspaces/${workspaceId}`)
      const workspaces = await cacheRemoteWorkspaces(ownerId, [payload.workspace])
      const workspace = workspaces.find((item) => item._id === workspaceId) ?? payload.workspace
      set((state) => ({ workspaces: state.workspaces.map((item) => item._id === workspaceId ? workspace : item), online: true }))
      void get().syncPending()
      return workspace
    } catch (error) {
      const workspace = await getOfflineWorkspace(workspaceId, ownerId)
      if (workspace) return workspace
      throw error
    }
  },
  activateWorkspace: async (workspaceId) => {
    const ownerId = get().user?.id
    if (!ownerId || !workspaceId) return
    await setLastActiveWorkspace(ownerId, workspaceId)
    set({ preferredWorkspaceId: workspaceId })
    try { await request(`/api/workspaces/${workspaceId}/activate`, { method: 'POST' }) } catch { /* Keep the local preference while offline; the server revalidates it later. */ }
  },
  loadRecovery: async (workspaceId) => {
    const ownerId = get().user?.id
    if (!ownerId || !workspaceId) return null
    const localSnapshots = await listValidWorkspaceSnapshots(workspaceId)
    const pendingOperations = await listRecoverableOperations(workspaceId)
    let serverWorkspace = null
    let serverSnapshots = []
    let online = false
    try {
      const payload = await request(`/api/workspaces/${workspaceId}/recovery`)
      serverWorkspace = payload.workspace
      await cacheRemoteWorkspaces(ownerId, [serverWorkspace])
      online = true
      serverSnapshots = payload.snapshots.flatMap((snapshot) => {
        try {
          if (typeof snapshot.snapshotId !== 'string' || String(snapshot.workspace?._id) !== workspaceId || !Number.isInteger(snapshot.version)) return []
          let ui = { activeWorkspaceId: workspaceId }
          try {
            const capture = deserializeWorkspaceState(snapshot.captureState)
            if (capture.workspace.id === workspaceId) ui = capture.ui
          } catch { /* Rebuild the view from the validated workspace when capture data is unavailable. */ }
          const state = normalizeWorkspaceState(snapshot.workspace, ui)
          state.stateId = snapshot.snapshotId
          state.capturedAt = new Date(snapshot.createdAt).toISOString()
          return [{
            snapshotId: snapshot.snapshotId,
            version: snapshot.version,
            createdAt: snapshot.createdAt,
            source: 'Persisto cloud',
            state,
            workspace: reconstructWorkspaceState(state).workspace,
            ui: state.ui,
          }]
        } catch { return [] }
      })
      await offlineDb.snapshots.bulkPut(serverSnapshots.map((snapshot) => ({
        snapshotId: snapshot.snapshotId, workspaceId, state: snapshot.state,
        createdAt: new Date(snapshot.createdAt).getTime(), version: snapshot.version, source: snapshot.source,
      })))
    } catch {
      serverWorkspace = null
    }
    const cachedWorkspace = await getOfflineWorkspace(workspaceId, ownerId)
    const currentWorkspace = cachedWorkspace ?? serverWorkspace
    if (!currentWorkspace) return null
    const timeline = [...localSnapshots, ...serverSnapshots]
      .filter((snapshot, index, all) => all.findIndex((item) => item.snapshotId === snapshot.snapshotId) === index)
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
    const currentState = (() => {
      try {
        const captured = deserializeWorkspaceState(currentWorkspace.captureState)
        if (captured.workspace.id === workspaceId) {
          const state = normalizeWorkspaceState(currentWorkspace, captured.ui)
          state.stateId = captured.stateId
          state.capturedAt = captured.capturedAt
          return state
        }
      } catch { /* Reconstruct the current cached workspace below. */ }
      return normalizeWorkspaceState(currentWorkspace, { activeWorkspaceId: workspaceId })
    })()
    if (pendingOperations.length || !timeline.length) {
      timeline.unshift({
        snapshotId: `current:${workspaceId}:${currentWorkspace.syncVersion ?? 0}:${currentWorkspace.updatedAt ?? Date.now()}`,
        version: currentWorkspace.syncVersion ?? 0,
        createdAt: currentWorkspace.updatedAt ?? new Date().toISOString(),
        source: pendingOperations.length ? 'This device · unsynchronized' : online ? 'Persisto cloud' : 'This device',
        state: currentState,
        workspace: reconstructWorkspaceState(currentState).workspace,
        ui: currentState.ui,
      })
    }
    if (!timeline.length) {
      const capture = currentWorkspace.captureState
      let state = null
      try {
        const candidate = deserializeWorkspaceState(capture)
        if (candidate.workspace.id === workspaceId) state = candidate
      } catch { /* Fall back to a fresh state from the current owned workspace. */ }
      state ??= normalizeWorkspaceState(currentWorkspace, { activeWorkspaceId: workspaceId })
      timeline.push({
        snapshotId: `current:${currentWorkspace.syncVersion ?? 0}`,
        version: currentWorkspace.syncVersion ?? 0,
        createdAt: currentWorkspace.updatedAt ?? new Date().toISOString(),
        source: online ? 'Persisto cloud' : 'This device',
        state,
        workspace: reconstructWorkspaceState(state).workspace,
        ui: state.ui,
      })
    }
    return {
      workspace: currentWorkspace,
      snapshots: timeline,
      pendingOperations,
      lastSavedAt: timeline[0]?.createdAt ?? currentWorkspace.updatedAt,
      status: online ? pendingOperations.length ? 'Recovered; changes are syncing' : 'Recovered from Persisto cloud' : 'Recovered from this device',
      online,
    }
  },
  restoreRecoverySnapshot: async (workspaceId, snapshot) => {
    const ownerId = get().user?.id
    if (!ownerId) throw new Error('Sign in to restore this workspace.')
    const state = deserializeWorkspaceState(snapshot.state)
    if (state.workspace.id !== workspaceId) throw new Error('This snapshot belongs to a different workspace.')
    const restored = reconstructWorkspaceState(state)
    if (globalThis.navigator?.onLine !== false) {
      // Revalidate ownership before applying a cloud or cached snapshot.
      await request(`/api/workspaces/${workspaceId}`)
    }
    const { name, status, tabs, activeTabId } = restored.workspace
    await get().updateWorkspace(workspaceId, { name, status, tabs, activeTabId }, { coalesce: false })
    return restored
  },
  deleteWorkspace: async (workspaceId) => {
    const remaining = await offlineDb.outbox.where('workspaceId').equals(workspaceId).count()
    if (remaining) throw new Error('This workspace still has unsynchronized changes. Reconnect and sync before deleting it.')
    await request(`/api/workspaces/${workspaceId}`, { method: 'DELETE' })
    await removeOfflineWorkspace(workspaceId)
    set((state) => ({ workspaces: state.workspaces.filter((workspace) => workspace._id !== workspaceId) }))
  },
  searchWorkspaces: async (query) => {
    try {
      const payload = await request(`/api/workspaces?q=${encodeURIComponent(query)}`)
      await cacheRemoteWorkspaces(get().user.id, payload.workspaces)
      return (await listOfflineWorkspaces(get().user.id)).filter((workspace) => workspace.name.toLowerCase().includes(query.toLowerCase()))
    } catch (error) {
      const cached = (await listOfflineWorkspaces(get().user.id)).filter((workspace) => workspace.name.toLowerCase().includes(query.toLowerCase()))
      if (cached.length || globalThis.navigator?.onLine === false) return cached
      throw error
    }
  },
  scheduleSync: () => {
    const ownerId = get().user?.id
    if (ownerId) scheduleOutboxSync({ ownerId, onStatus: (syncStatus) => get().setSyncStatus(syncStatus) })
  },
  setSyncStatus: async (syncStatus) => {
    const ownerId = get().user?.id
    const ids = ownerId ? new Set((await offlineDb.workspaces.where('ownerId').equals(ownerId).primaryKeys()).map(String)) : null
    const pendingOperations = await pendingOperationCount(ids)
    const cached = ownerId ? await listOfflineWorkspaces(ownerId) : []
    const conflicts = ownerId ? await listOfflineConflicts(ownerId) : []
    set((state) => ({
      syncStatus,
      pendingOperations,
      conflicts,
      online: globalThis.navigator?.onLine !== false,
      workspaces: state.workspaces.map((workspace) => {
        const local = cached.find((item) => item._id === workspace._id)
        return local ? { ...workspace, ...local, localSyncStatus: local.localSyncStatus } : workspace
      }),
    }))
  },
  resolveConflict: async (operationId, workspace, resolution) => {
    const ownerId = get().user?.id
    if (!ownerId) throw new Error('Sign in to resolve this workspace conflict.')
    const result = await resolveOfflineConflict({ ownerId, operationId, workspace, resolution })
    set((state) => ({
      conflicts: state.conflicts.filter((item) => item.operationId !== operationId),
      syncStatus: 'pending',
      workspaces: state.workspaces.map((item) => item._id === result.workspace._id ? { ...result.workspace, localSyncStatus: 'pending' } : item),
    }))
    get().scheduleSync()
    return result
  },
  setRealtimeStatus: (realtimeStatus) => set({ realtimeStatus }),
  setRealtimeDevices: (realtimeDevices) => set({ realtimeDevices }),
  updateRealtimeDevice: (device, connected) => set((state) => ({
    realtimeDevices: connected
      ? [...state.realtimeDevices.filter((item) => item.sessionId !== device.sessionId), device]
      : state.realtimeDevices.filter((item) => item.sessionId !== device.sessionId),
  })),
  reconcileRealtimeWorkspace: async (remoteWorkspace) => {
    const ownerId = get().user?.id
    if (!ownerId) return null
    const result = await reconcileRealtimeWorkspace(ownerId, remoteWorkspace)
    if (!result.workspace) return result
    set((state) => ({
      syncStatus: result.conflict ? 'conflict' : state.syncStatus,
      workspaces: state.workspaces.map((workspace) => workspace._id === remoteWorkspace._id ? result.workspace : workspace),
    }))
    if (result.conflict) void get().syncPending()
    return result
  },
  syncPending: async () => {
    const ownerId = get().user?.id
    if (!ownerId) return
    await syncOutbox({ ownerId, onStatus: (syncStatus) => { void get().setSyncStatus(syncStatus) } })
  },
  startOfflineSync: () => {
    const ownerId = get().user?.id
    const stopNetwork = subscribeNetwork((online) => {
      set({ online, syncStatus: online ? get().syncStatus : 'offline' })
      if (online) void get().syncPending()
    })
    if (ownerId) {
      void requestPersistentStorage()
      void recoverSendingOperations().then(() => get().syncPending())
    }
    const retryTimer = globalThis.setInterval?.(() => {
      if (globalThis.navigator?.onLine !== false) void get().syncPending()
    }, 8000)
    return () => {
      stopNetwork()
      if (retryTimer) clearInterval(retryTimer)
    }
  },
}))
