import { create } from 'zustand'
import {
  cacheRemoteWorkspaces,
  getOfflineWorkspace,
  listOfflineWorkspaces,
  loadOfflineProfile,
  offlineDb,
  pendingOperationCount,
  persistWorkspaceCapture,
  persistWorkspaceUpdate,
  recoverSendingOperations,
  removeOfflineWorkspace,
  removeOfflineProfile,
  requestPersistentStorage,
  saveOfflineProfile,
  scheduleOutboxSync,
  subscribeNetwork,
  syncOutbox,
} from '../services/offlineDatabase.js'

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
  sessionReady: false,
  setSessionReady: (value) => set({ sessionReady: value }),
  workspaces: [],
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
      set({ workspaces, loading: false, online: true })
      void get().syncPending()
      return workspaces
    } catch (error) {
      const workspaces = await listOfflineWorkspaces(ownerId).catch(() => [])
      set({ workspaces, loading: false, online: globalThis.navigator?.onLine !== false, syncStatus: globalThis.navigator?.onLine === false ? 'offline' : get().syncStatus })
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
  updateWorkspace: async (workspaceId, changes) => {
    const result = await persistWorkspaceUpdate({ ownerId: get().user.id, workspaceId, changes })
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
    set((state) => ({
      syncStatus,
      pendingOperations,
      online: globalThis.navigator?.onLine !== false,
      workspaces: state.workspaces.map((workspace) => {
        const local = cached.find((item) => item._id === workspace._id)
        return local ? { ...workspace, localSyncStatus: local.localSyncStatus } : workspace
      }),
    }))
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
