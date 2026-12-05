export const WORKSPACE_STATE_VERSION = 1

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `capture-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]))
}

export function normalizeWorkspaceState(workspace, uiState = {}) {
  if (!isRecord(workspace) || typeof workspace._id !== 'string') throw new TypeError('A workspace with an id is required.')
  const tabsById = {}
  const tabOrder = []
  const widgetsById = {}

  for (const tab of workspace.tabs ?? []) {
    if (!tab || typeof tab.id !== 'string' || tabOrder.includes(tab.id)) continue
    tabOrder.push(tab.id)
    const widgetIds = []
    for (const widget of tab.widgets ?? []) {
      if (!widget || typeof widget.id !== 'string') continue
      const widgetId = `${tab.id}:${widget.id}`
      widgetIds.push(widgetId)
      widgetsById[widgetId] = {
        ...cloneJson(widget),
        settings: cloneJson(widget.settings ?? {}),
        filters: cloneJson(widget.filters ?? {}),
        sourceId: widget.id,
        tabId: tab.id,
      }
    }
    tabsById[tab.id] = { id: tab.id, name: tab.name, widgetIds }
  }

  const activeTabId = tabsById[workspace.activeTabId] ? workspace.activeTabId : (tabOrder[0] ?? null)
  return {
    schemaVersion: WORKSPACE_STATE_VERSION,
    stateId: createId(),
    capturedAt: new Date().toISOString(),
    workspace: {
      id: workspace._id,
      name: workspace.name,
      status: workspace.status,
      activeTabId,
      tabOrder,
      tabsById,
      widgetsById,
    },
    ui: {
      activeWorkspaceId: uiState.activeWorkspaceId ?? workspace._id,
      selectedWidgetIds: Array.isArray(uiState.selectedWidgetIds) ? [...uiState.selectedWidgetIds] : [],
      searchQuery: typeof uiState.searchQuery === 'string' ? uiState.searchQuery : '',
      scrollPositions: isRecord(uiState.scrollPositions) ? cloneJson(uiState.scrollPositions) : { window: 0 },
      sidebarOpen: uiState.sidebarOpen !== false,
    },
  }
}

export function serializeWorkspaceState(state) {
  return JSON.stringify(canonicalize(state))
}

export function deserializeWorkspaceState(serialized) {
  const state = typeof serialized === 'string' ? JSON.parse(serialized) : cloneJson(serialized)
  if (!isRecord(state) || state.schemaVersion !== WORKSPACE_STATE_VERSION) {
    throw new TypeError(`Unsupported workspace state schema version: ${state?.schemaVersion ?? 'unknown'}`)
  }
  if (typeof state.stateId !== 'string' || typeof state.capturedAt !== 'string' || !isRecord(state.workspace) || !isRecord(state.ui)) {
    throw new TypeError('Workspace capture state is malformed.')
  }
  if (typeof state.workspace.id !== 'string' || !Array.isArray(state.workspace.tabOrder) || !isRecord(state.workspace.tabsById) || !isRecord(state.workspace.widgetsById)) {
    throw new TypeError('Workspace capture data is malformed.')
  }
  return state
}

export function reconstructWorkspaceState(stateInput) {
  const state = deserializeWorkspaceState(stateInput)
  const { workspace: saved } = state
  const tabs = saved.tabOrder.map((tabId) => {
    const tab = saved.tabsById[tabId]
    if (!tab) throw new TypeError(`Captured tab ${tabId} is missing.`)
    const widgets = tab.widgetIds.map((widgetId) => {
      const widget = saved.widgetsById[widgetId]
      if (!widget) throw new TypeError(`Captured widget ${widgetId} is missing.`)
      const { sourceId, tabId: ignoredTabId, ...rest } = widget
      return { ...rest, id: sourceId ?? rest.id }
    })
    return { id: tab.id, name: tab.name, widgets }
  })
  return {
    workspace: {
      _id: saved.id,
      name: saved.name,
      status: saved.status,
      activeTabId: saved.activeTabId,
      tabs,
    },
    ui: cloneJson(state.ui),
  }
}

export function workspaceStateFingerprint(state) {
  const { stateId, capturedAt, ...content } = deserializeWorkspaceState(state)
  return JSON.stringify(canonicalize(content))
}

