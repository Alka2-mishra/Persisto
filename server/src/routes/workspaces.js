import { Router } from 'express'
import mongoose from 'mongoose'
import { authenticate } from '../middleware/authenticate.js'
import Workspace from '../models/Workspace.js'

const router = Router()
const allowedWidgetTypes = new Set(['revenueChart', 'userAnalytics', 'transactionTable', 'activityFeed', 'notes', 'taskChecklist'])
const allowedStatuses = new Set(['active', 'paused', 'syncing'])
const allowedSizes = new Set(['medium', 'wide'])
const allowedOperationTypes = new Set(['workspace.update', 'capture.update'])

function validCaptureState(state, workspaceId) {
  if (!validObject(state) || state.schemaVersion !== 1 || typeof state.stateId !== 'string' || state.stateId.length > 100) return false
  if (typeof state.capturedAt !== 'string' || !Number.isFinite(Date.parse(state.capturedAt))) return false
  const saved = state.workspace
  const ui = state.ui
  if (!validObject(saved) || saved.id !== workspaceId || typeof saved.name !== 'string' || !allowedStatuses.has(saved.status)) return false
  if (!Array.isArray(saved.tabOrder) || saved.tabOrder.length < 1 || saved.tabOrder.length > 10 || new Set(saved.tabOrder).size !== saved.tabOrder.length) return false
  if (!validObject(saved.tabsById) || !validObject(saved.widgetsById) || !saved.tabsById[saved.activeTabId]) return false
  const referencedWidgets = new Set()
  for (const tabId of saved.tabOrder) {
    const tab = saved.tabsById[tabId]
    if (!validObject(tab) || tab.id !== tabId || typeof tab.name !== 'string' || !Array.isArray(tab.widgetIds) || tab.widgetIds.length > 24) return false
    if (new Set(tab.widgetIds).size !== tab.widgetIds.length) return false
    for (const widgetId of tab.widgetIds) {
      const widget = saved.widgetsById[widgetId]
      if (!validObject(widget) || typeof widget.sourceId !== 'string' || widget.tabId !== tabId || !allowedWidgetTypes.has(widget.type)) return false
      if (!allowedSizes.has(widget.size) || !Number.isInteger(widget.position) || widget.position < 0 || !validObject(widget.settings) || !validObject(widget.filters)) return false
      referencedWidgets.add(widgetId)
    }
  }
  if (referencedWidgets.size !== Object.keys(saved.widgetsById).length) return false
  if (!validObject(ui) || ui.activeWorkspaceId !== workspaceId || typeof ui.searchQuery !== 'string' || ui.searchQuery.length > 500) return false
  if (typeof ui.sidebarOpen !== 'boolean' || !Array.isArray(ui.selectedWidgetIds) || ui.selectedWidgetIds.some((id) => !referencedWidgets.has(id))) return false
  if (!validObject(ui.scrollPositions) || Object.values(ui.scrollPositions).some((position) => !Number.isFinite(position) || position < 0)) return false
  return true
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function validObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function sanitizeTabs(tabs) {
  if (!Array.isArray(tabs) || tabs.length < 1 || tabs.length > 10) return null
  const tabIds = new Set()
  const sanitized = []

  for (const tab of tabs) {
    if (!validObject(tab) || typeof tab.id !== 'string' || tab.id.length > 80 || tab.id.length < 1) return null
    if (typeof tab.name !== 'string' || tab.name.trim().length < 1 || tab.name.trim().length > 50) return null
    if (tabIds.has(tab.id) || !Array.isArray(tab.widgets) || tab.widgets.length > 24) return null
    tabIds.add(tab.id)

    const widgetIds = new Set()
    const widgets = []
    for (const widget of tab.widgets) {
      if (!validObject(widget) || typeof widget.id !== 'string' || widget.id.length < 1 || widget.id.length > 80) return null
      if (widgetIds.has(widget.id) || !allowedWidgetTypes.has(widget.type)) return null
      if (typeof widget.title !== 'string' || widget.title.trim().length < 1 || widget.title.trim().length > 80) return null
      if (!allowedSizes.has(widget.size) || !Number.isInteger(widget.position) || widget.position < 0) return null
      if (!validObject(widget.settings) || !validObject(widget.filters)) return null
      widgetIds.add(widget.id)
      widgets.push({
        id: widget.id,
        type: widget.type,
        title: widget.title.trim(),
        size: widget.size,
        position: widget.position,
        settings: widget.settings,
        filters: widget.filters,
      })
    }

    sanitized.push({ id: tab.id, name: tab.name.trim(), widgets })
  }

  return sanitized
}

async function findOwnedWorkspace(request) {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) return null
  return Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId })
}

router.use(authenticate)

router.get('/', async (request, response) => {
  const query = typeof request.query.q === 'string' ? request.query.q.trim().slice(0, 80) : ''
  const filter = { owner: request.userId }
  if (query) filter.name = { $regex: escapeRegex(query), $options: 'i' }
  const workspaces = await Workspace.find(filter).select('-captureState -appliedOperations').sort({ updatedAt: -1 }).lean()
  response.json({ workspaces })
})

router.post('/', async (request, response) => {
  const name = typeof request.body.name === 'string' ? request.body.name.trim() : 'Untitled workspace'
  if (name.length < 1 || name.length > 80) {
    response.status(400).json({ error: 'Workspace name must be between 1 and 80 characters.' })
    return
  }

  const workspace = await Workspace.create({
    owner: request.userId,
    name,
    activeTabId: 'overview',
    tabs: [{ id: 'overview', name: 'Overview', widgets: [] }],
  })
  response.status(201).json({ workspace })
})

router.get('/:workspaceId', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const workspace = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId }).select('-appliedOperations')
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  response.json({ workspace })
})

router.post('/:workspaceId/operations', async (request, response) => {
  const body = request.body
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  if (!validObject(body) || typeof body.operationId !== 'string' || body.operationId.length < 1 || body.operationId.length > 100
    || body.workspaceId !== request.params.workspaceId || typeof body.deviceId !== 'string' || body.deviceId.length < 1 || body.deviceId.length > 120
    || !Number.isInteger(body.baseVersion) || body.baseVersion < 0 || !allowedOperationTypes.has(body.operationType)
    || !validObject(body.payload) || !['pending', 'sending'].includes(body.status)
    || typeof body.createdAt !== 'string' || !Number.isFinite(Date.parse(body.createdAt))) {
    response.status(400).json({ error: 'Workspace operation is invalid.' })
    return
  }
  const workspace = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId })
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const priorOperation = workspace.appliedOperations.find((operation) => operation.operationId === body.operationId)
  if (priorOperation) {
    response.json({ acknowledged: true, version: priorOperation.version, duplicate: true })
    return
  }
  if ((workspace.syncVersion ?? 0) !== body.baseVersion) {
    response.status(409).json({ error: 'Workspace changed on another device.', currentVersion: workspace.syncVersion ?? 0 })
    return
  }

  const changes = {}
  if (body.operationType === 'workspace.update') {
    const input = body.payload.changes
    const allowedFields = new Set(['name', 'status', 'tabs', 'activeTabId'])
    if (!validObject(input) || Object.keys(input).length === 0 || Object.keys(input).some((key) => !allowedFields.has(key))) {
      response.status(400).json({ error: 'Workspace update operation is invalid.' })
      return
    }
    if ('name' in input) {
      if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.trim().length > 80) {
        response.status(400).json({ error: 'Workspace name must be between 1 and 80 characters.' })
        return
      }
      changes.name = input.name.trim()
    }
    if ('status' in input) {
      if (!allowedStatuses.has(input.status)) {
        response.status(400).json({ error: 'Choose a valid workflow status.' })
        return
      }
      changes.status = input.status
    }
    if ('tabs' in input) {
      const tabs = sanitizeTabs(input.tabs)
      if (!tabs) {
        response.status(400).json({ error: 'Dashboard tabs or widgets are invalid.' })
        return
      }
      changes.tabs = tabs
    }
    if ('activeTabId' in input) {
      if (typeof input.activeTabId !== 'string') {
        response.status(400).json({ error: 'Choose a valid active tab.' })
        return
      }
      changes.activeTabId = input.activeTabId
    }
    const finalTabs = changes.tabs ?? workspace.tabs
    if (!finalTabs.some((tab) => tab.id === (changes.activeTabId ?? workspace.activeTabId))) {
      response.status(400).json({ error: 'The active tab must exist in the workspace.' })
      return
    }
  } else {
    if (!validCaptureState(body.payload.state, request.params.workspaceId)) {
      response.status(400).json({ error: 'Workspace capture state is invalid.' })
      return
    }
    changes.captureState = body.payload.state
  }

  const version = body.baseVersion + 1
  const expectedVersion = body.baseVersion === 0
    ? { $or: [{ syncVersion: 0 }, { syncVersion: { $exists: false } }] }
    : { syncVersion: body.baseVersion }
  const updated = await Workspace.findOneAndUpdate(
    { _id: request.params.workspaceId, owner: request.userId, ...expectedVersion, 'appliedOperations.operationId': { $ne: body.operationId } },
    { $set: changes, $inc: { syncVersion: 1 }, $push: { appliedOperations: { $each: [{ operationId: body.operationId, version }], $slice: -1000 } }, },
    { returnDocument: 'after', projection: { syncVersion: 1 } },
  )
  if (updated) {
    response.json({ acknowledged: true, version: updated.syncVersion })
    return
  }
  const latest = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId }).select('syncVersion appliedOperations')
  const applied = latest?.appliedOperations.find((operation) => operation.operationId === body.operationId)
  if (applied) {
    response.json({ acknowledged: true, version: applied.version, duplicate: true })
    return
  }
  response.status(409).json({ error: 'Workspace changed on another device.', currentVersion: latest?.syncVersion ?? 0 })
})

router.put('/:workspaceId/state', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const state = request.body?.state
  if (!validCaptureState(state, request.params.workspaceId)) {
    response.status(400).json({ error: 'Workspace capture state is invalid.' })
    return
  }
  const updated = await Workspace.findOneAndUpdate(
    { _id: request.params.workspaceId, owner: request.userId },
    { $set: { captureState: state }, $inc: { syncVersion: 1 } },
    { returnDocument: 'after', projection: { _id: 1 } },
  )
  if (!updated) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  response.status(204).end()
})

router.patch('/:workspaceId', async (request, response) => {
  const workspace = await findOwnedWorkspace(request)
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }

  const body = request.body
  const allowedFields = new Set(['name', 'status', 'tabs', 'activeTabId'])
  if (!validObject(body) || Object.keys(body).length === 0 || Object.keys(body).some((key) => !allowedFields.has(key))) {
    response.status(400).json({ error: 'Provide valid workspace fields to update.' })
    return
  }

  if ('name' in body) {
    if (typeof body.name !== 'string' || body.name.trim().length < 1 || body.name.trim().length > 80) {
      response.status(400).json({ error: 'Workspace name must be between 1 and 80 characters.' })
      return
    }
    workspace.name = body.name.trim()
  }

  if ('status' in body) {
    if (!allowedStatuses.has(body.status)) {
      response.status(400).json({ error: 'Choose a valid workflow status.' })
      return
    }
    workspace.status = body.status
  }

  if ('tabs' in body) {
    const tabs = sanitizeTabs(body.tabs)
    if (!tabs) {
      response.status(400).json({ error: 'Dashboard tabs or widgets are invalid.' })
      return
    }
    workspace.tabs = tabs
  }

  if ('activeTabId' in body) {
    if (typeof body.activeTabId !== 'string') {
      response.status(400).json({ error: 'Choose a valid active tab.' })
      return
    }
    workspace.activeTabId = body.activeTabId
  }

  if (!workspace.tabs.some((tab) => tab.id === workspace.activeTabId)) {
    response.status(400).json({ error: 'The active tab must exist in the workspace.' })
    return
  }

  workspace.syncVersion = (workspace.syncVersion ?? 0) + 1
  await workspace.save()
  response.json({ workspace })
})

router.delete('/:workspaceId', async (request, response) => {
  const workspace = await findOwnedWorkspace(request)
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  await workspace.deleteOne()
  response.status(204).end()
})

export default router
